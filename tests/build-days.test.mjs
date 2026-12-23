// Whole builds: busy and quiet days (test A24).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeData, busyDay, ict } from '../scripts/make-fixture.mjs';
import { build, ok, headlines, now } from './build-helpers.mjs';

test('A24: 30 stories on one day', () => {
  const day = ict(now).slice(0, 10);
  const stories = busyDay(30, now);
  stories[20].sources = ['A', 'B'].map((publisher) => ({ publisher, title: 't', url: 'https://example.com/', date: 'unknown' }));
  const settings = (lead_override = []) => ({ front_page_count: 12, lead_override });
  const plain = build('busy', (d) => makeData(d, stories, { settings: settings() }));
  ok(plain.check());
  const shown = headlines(plain.read('index.html'));
  assert.equal(shown.length, 12);
  assert.deepEqual(shown.slice(0, 3), ['fixture-021', 'fixture-001', 'fixture-002']);
  assert.match(plain.read('index.html'), new RegExp(`href="/archive/${day}/">See all today<`));
  assert.equal(headlines(plain.read(`archive/${day}/index.html`)).length, 30);
  const over = settings([{ date: day, slug: 'fixture-009', told_at: ict(now) }]);
  assert.equal(headlines(build('lead', (d) => makeData(d, stories, { settings: over })).read('index.html'))[0], 'fixture-009');
  const pulled = stories.map((s) => (s.slug === 'fixture-009' ? { ...s, withdrawn: ict(now), withdrawn_reason: 'x' } : s));
  assert.equal(headlines(build('pulled', (d) => makeData(d, pulled, { settings: over })).read('index.html'))[0], 'fixture-021');
});

test('an earlier latest day is named, and the list is filled from earlier days', () => {
  const b = build('quiet', (d) => makeData(d, [{ slug: 'newer', published: ict(now - 3 * 86400e3) }, { slug: 'older', headline: 'FIXTURE: an older test story', published: ict(now - 5 * 86400e3) }]));
  ok(b.check());
  assert.match(b.read('index.html'), />See all of \d+(st|nd|rd|th) \w+, \d{4}</);
  assert.deepEqual(headlines(b.read('index.html')), ['newer', 'older']);
});

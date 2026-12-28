// Whole builds before and at launch: what a reader sees, and that every date is right (tests A8, A30, A31).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeData, beforeLaunchDay, ict } from '../scripts/make-fixture.mjs';
import { language, strings, formatIct } from '../src/lib/i18n.mjs';
import { build, ok, headlines, now } from './build-helpers.mjs';

const everything = (b) => fs.readdirSync(b.out, { recursive: true }).filter((f) => /\.(html|xml|txt|js)$/.test(f)).map((f) => [f, b.read(f)]);

test('A31: corrected before launch shows the corrected text only; withdrawn before launch appears nowhere', () => {
  const stories = beforeLaunchDay(now);
  const b = build('early', (d) => makeData(d, stories));
  ok(b.check());
  const page = b.read('stories/fixture-corrected-early/index.html');
  assert.match(page, /class="tick"/);
  assert.doesNotMatch(page, /Updated: |Correction\b|dateModified|class="notice/);
  assert.match(b.read('corrections/index.html'), /No corrections or withdrawals so far/);
  for (const [f, text] of everything(b)) assert.doesNotMatch(text, /fixture-withdrawn-early|withdrawn before launch|nobody ever saw/, f);
  assert.ok(!fs.existsSync(path.join(b.out, 'stories/fixture-withdrawn-early')));
  assert.ok(!fs.existsSync(path.join(b.out, 'archive', stories[2].published.slice(0, 10))), 'its day has no page');
  // A page or link that slips through is caught.
  const home = path.join(b.out, 'index.html');
  fs.writeFileSync(home, b.read('index.html').replace('<main', '<!-- /stories/fixture-withdrawn-early/ FIXTURE: a test story withdrawn before launch --><main'));
  const caught = b.check().stderr;
  assert.match(caught, /links to a story withdrawn before launch/);
  assert.match(caught, /shows the headline of a story withdrawn before launch/);
});

test('A8: at launch every published date is LAUNCHED_AT, is not in the future, and equals the date shown', () => {
  const at = ict(now);
  const b = build('opened', (d) => makeData(d, beforeLaunchDay(now).map((s) => (s.withdrawn ? s : { ...s, published: at }))));
  ok(b.check());
  const shown = formatIct(strings('en'), language('en').lang, at);
  for (const slug of ['fixture-ordinary', 'fixture-corrected-early']) {
    const page = b.read(`stories/${slug}/index.html`);
    assert.ok(page.includes(`Published: <time datetime="${at}">${shown}</time>`), slug);
    assert.equal(JSON.parse(page.match(/ld\+json">([\s\S]*?)<\/script>/)[1]).datePublished, at);
  }
  for (const [f, text] of everything(b))
    for (const m of text.matchAll(/<time[^>]* datetime="([^"]+)"/g)) {
      assert.match(m[1], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/, f);
      assert.ok(Date.parse(m[1]) <= Date.now(), f);
    }
  assert.deepEqual(headlines(b.read('index.html')), ['fixture-corrected-early', 'fixture-ordinary']);
  assert.equal(b.read('news-sitemap.xml').split(`<news:publication_date>${at}<`).length, 3);
  assert.equal(headlines(b.read(`archive/${at.slice(0, 10)}/index.html`)).length, 2);
});

// Whole builds: news sitemap split and the fixture language (tests A22, A23, A25).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeData, addStory, busyDay, ict } from '../scripts/make-fixture.mjs';
import { build, ok, hashes, now } from './build-helpers.mjs';

test('the news sitemap splits above 1,000 stories', () => {
  const b = build('split', (d) => makeData(d, busyDay(1001, now).map((x, i) => (i % 2 ? { ...x, published: ict(now - 25 * 3600e3) } : x))));
  ok(b.check());
  assert.match(b.read('sitemap-index.xml'), /news-sitemap-2\.xml/);
  assert.equal(b.read('news-sitemap-2.xml').split('<news:news>').length, 2);
});

test('A23: a fixture language gets its own addresses and leaves English unchanged', () => {
  const stories = [{ slug: 'live', published: ict(now) }];
  const before = build('en-only', (d) => makeData(d, stories));
  const both = build('two', (d) => {
    makeData(d, stories);
    const file = path.join(d, 'languages.json');
    fs.writeFileSync(file, JSON.stringify([...JSON.parse(fs.readFileSync(file, 'utf8')), { code: 'xx', lang: 'ar', name: 'Fixture', native_name: 'Fixture', dir: 'rtl', script: 'x', wave: 'Later', enabled: true }]));
    fs.writeFileSync(path.join(d, 'i18n/xx.json'), fs.readFileSync(path.join(d, 'i18n/en.json'), 'utf8').replace('"Latest"', '"LATEST-XX"'));
    fs.cpSync(path.join(d, 'content/pages/en'), path.join(d, 'content/pages/xx'), { recursive: true });
    addStory(d, { ...stories[0], lang: 'xx' });
    addStory(d, { slug: 'second', lang: 'xx', published: ict(now) });
  });
  const home = both.read('xx/index.html');
  assert.match(home, /<html lang="ar" dir="rtl"/);
  assert.match(home, /LATEST-XX/);
  assert.match(home, /href="\/xx\/stories\/live\/"/);
  assert.match(both.read('xx/about/index.html'), /href="\/xx\/corrections\/"/);
  assert.match(both.read('xx/news-sitemap.xml'), /<news:language>xx</);
  const a = hashes(before.out);
  const b = hashes(both.out);
  for (const f of Object.keys(a)) if (f !== 'sitemap-index.xml') assert.equal(b[f], a[f], `${f} changed`);
  const after = build('en-again', (d) => makeData(d, stories));
  assert.deepEqual(hashes(after.out), a);
});

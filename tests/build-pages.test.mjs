// Whole builds: empty site, story states, withdrawn-page marker (tests A2, A7, A18).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeData, ict } from '../scripts/make-fixture.mjs';
import { build, ok, now } from './build-helpers.mjs';

test('A18: with no stories, every page shows its empty state', () => {
  const b = build('empty', (d) => makeData(d));
  ok(b.check());
  assert.match(b.read('index.html'), /Coming Soon/);
  assert.match(b.read('index.html'), /will officially launch in early 2027\./);
  assert.doesNotMatch(b.read('index.html'), /See all|Browse the archive/);
  assert.equal(b.read('index.html').split('How we work').length, 2);
  assert.match(b.read('archive/index.html'), /No stories have been published yet/);
});

test('live, corrected and withdrawn pages; a hidden withdrawal is caught', () => {
  const b = build('mixed', (d) => makeData(d, [
    { slug: 'live', published: ict(now) },
    { slug: 'corrected', headline: 'FIXTURE: a corrected test story', published: ict(now - 3600e3), updated: ict(now), correction: 'Fixed.' },
    { slug: 'gone', headline: 'FIXTURE: a withdrawn test story', published: ict(now - 7200e3), withdrawn: ict(now), withdrawn_reason: 'Reason given.' },
  ]));
  ok(b.check());
  const c = b.read('stories/corrected/index.html');
  const order = ['<h1>', 'class="standfirst"', 'Reported by ', 'Published: ', 'Updated: ', 'Where: ', 'class="tick"', 'class="body"', '>Correction ', '>Sources<', 'Brought to you by'];
  assert.deepEqual(order.map((x) => c.indexOf(x)), order.map((x) => c.indexOf(x)).toSorted((a, z) => a - z));
  assert.ok(order.every((x) => c.includes(x)));
  const w = b.read('stories/gone/index.html');
  assert.doesNotMatch(w, /class="tick"|class="standfirst"|Reported by|A heading|Fixture source/);
  assert.doesNotMatch(w, /It is not real news/, 'the standfirst is gone from the description too');
  assert.match(w, /<meta name="description" content="FIXTURE: a withdrawn test story: This story was withdrawn on [^"]+ Reason given\."/);
  assert.doesNotMatch(b.read('sitemap-site.xml') + b.read('news-sitemap.xml'), /stories\/gone/);
  const file = path.join(b.out, 'stories/gone/index.html');
  fs.writeFileSync(file, w.replace(' data-withdrawn', ''));
  assert.match(b.check().stderr, /no withdrawal notice/);
  fs.writeFileSync(file, w.replace('content="noindex, nofollow"', 'content="index"'));
  assert.match(b.check().stderr, /withdrawn page is not noindex/);
  fs.writeFileSync(file, w.replace('<main', '<!-- This is a test story used to check the site (gone). It is not real news. --><main'));
  assert.match(b.check().stderr, /still carries the standfirst/);
  fs.writeFileSync(file, w.replace('<main', '<p style="color:red">x</p><main'));
  assert.match(b.check().stderr, /inline style/);
});

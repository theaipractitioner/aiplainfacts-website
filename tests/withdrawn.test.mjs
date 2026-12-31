// A withdrawn story's slug is retired for ever (test A32), and the gate before launch (A34), on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkOpenLedger, openLedgerPulls } from '../scripts/check-open-ledger.mjs';
import { addStory, ict } from '../scripts/make-fixture.mjs';
import { MIN, now, repo, launched, has, ledgerOf, change } from './launch-helpers.mjs';

// Launched, with one story withdrawn before launch and one after.
function both() {
  const r = launched(); r.branch('withdraw');
  change(r, 'fixture-ordinary', 'Withdrawal', [['where:', `withdrawn: "${ict(now)}"\nwithdrawn_reason: "Test."\nwhere:`]]); r.commit();
  assert.deepEqual(r.check(), []); r.merge('withdraw'); r.branch('pr');
  return r;
}
const reuse = (r, slug, keepOld = true) => {
  const old = fs.readFileSync(path.join(r.root, r.file(slug)), 'utf8'); const name = r.file(slug);
  if (!keepOld) fs.rmSync(path.join(r.root, name));
  addStory(r.root, { slug, headline: 'FIXTURE: a second story at the same address', published: ict(now) });
  if (keepOld) fs.writeFileSync(path.join(r.root, name), old);
  r.commit(); return r;
};

test('A32: a new story with the slug of a withdrawn story fails and names it, whatever its date', () => {
  for (const slug of ['fixture-withdrawn-early', 'fixture-ordinary'])
    for (const keepOld of [true, false]) {
      const errs = reuse(both(), slug, keepOld).check();
      assert.ok(errs.some((e) => e.includes(slug) && e.includes('retired for ever')), errs.join('\n'));
    }
});
test('A32: the slug of a story that is not withdrawn fails too, and a new slug passes', () => {
  const errs = reuse(both(), 'fixture-corrected-early').check();
  has(errs, 'duplicate slug: "fixture-corrected-early"');
  assert.ok(!errs.some((e) => e.includes('retired')));
  const r = both(); addStory(r.root, { slug: 'quite-new', headline: 'FIXTURE: a story with a new slug', published: ict(now) }); r.commit();
  assert.deepEqual(r.check(), []);
});
test('A32: renaming a withdrawn story\'s file or ledger file fails', () => {
  for (const slug of ['fixture-withdrawn-early', 'fixture-ordinary']) {
    const date = both(); const old = date.file(slug); date.git('mv', old, old.replace(/\d{4}-\d{2}-\d{2}/, '2026-01-01')); date.commit();
    has(date.check(), 'the file of a withdrawn story is never renamed');
    const name = both(); const was = name.file(slug); name.git('mv', was, was.replace(slug, 'other')); name.commit();
    has(name.check(), 'file name must be');
    const ledger = both(); ledger.git('mv', ledgerOf(slug), ledgerOf('other')); ledger.commit();
    has(ledger.check(), 'the ledger file of a withdrawn story is never renamed');
  }
});

// GitHub, as the check reads it: { number: [files] }.
const github = (pulls, read = []) => async (url) => {
  read.push(url);
  const n = url.match(/pulls\/(\d+)\/files/)?.[1];
  const page = Number(url.match(/&page=(\d+)|\?per_page=100&page=(\d+)/).slice(1).find(Boolean));
  const list = n ? pulls[n] : Object.keys(pulls).map((k) => ({ number: Number(k), title: `pull ${k}` }));
  return list.slice((page - 1) * 100, page * 100);
};
const files = (...names) => names.map((filename) => ({ filename }));

test('A34: the launch waits while a pull request that changes the ledger is open, and passes once it is merged or closed', async () => {
  const r = repo(); r.branch('launch'); r.prepare();
  const gate = (pulls) => checkOpenLedger({ root: r.root, baseRef: 'main', repo: 'o/r', get: github(pulls) });
  has(await gate({ 7: files('ledger/en/x.json', 'content/stories/en/x.md'), 8: files('wrangler.jsonc') }), 'pull request 7');
  assert.deepEqual(await gate({ 8: files('wrangler.jsonc') }), []);
  // Found on a later page, and when a ledger file is moved away.
  has(await gate({ 7: [...files(...Array.from({ length: 150 }, (_, i) => `docs/${i}`)), ...files('ledger/en/x.json')] }), 'pull request 7');
  has(await gate({ 7: [{ filename: 'x.json', previous_filename: 'ledger/en/x.json' }] }), 'pull request 7');
  assert.equal((await openLedgerPulls('o/r', github(Object.fromEntries(Array.from({ length: 130 }, (_, i) => [i + 1, files('ledger/en/x.json')]))))).length, 130);
  has(await checkOpenLedger({ root: r.root, baseRef: 'main', repo: 'o/r', get: async () => { throw new Error('GitHub answered 403'); } }), 'could not be read');
});
test('A34: only the launch waits; its revert and every other pull request do not read GitHub', async () => {
  const read = []; const get = github({ 7: files('ledger/en/x.json') }, read);
  const story = repo(); story.branch('pr'); addStory(story.root, { slug: 'new', headline: 'FIXTURE: one more test story', published: ict(now - MIN) }); story.commit();
  const back = launched(); back.branch('revert'); back.git('revert', '--no-edit', '-m', '1', 'main');
  for (const r of [story, back, launched()]) assert.deepEqual(await checkOpenLedger({ root: r.root, baseRef: 'main', repo: 'o/r', get }), []);
  assert.equal(read.length, 0);
});
test('A34: a withdrawal merged before launch leaves the launch passing; one closed unmerged changes no ledger file', () => {
  const r = repo(); r.branch('gone'); change(r, 'fixture-ordinary', 'Withdrawal', [['where:', `withdrawn: "${ict(now)}"\nwithdrawn_reason: "Test."\nwhere:`]], { before_launch: true }); r.commit();
  assert.deepEqual(r.check(), []);
  r.branch('closed'); r.prepare(); assert.deepEqual(r.check(), []);
  assert.equal(r.git('diff', '--name-only', 'main', 'HEAD', '--', 'ledger', 'content'), '');
  r.merge('gone'); r.branch('launch'); r.prepare(); assert.deepEqual(r.check(), []);
});

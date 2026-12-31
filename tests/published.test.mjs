// published is the time Tim approved the story (tests A25 and A35), and the date repair (A36), on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { prepareLaunch } from '../scripts/prepare-launch.mjs';
import { addStory, ict } from '../scripts/make-fixture.mjs';
import { contentHash } from '../src/lib/stories.mjs';
import { MIN, now, S, repo, launched, has, publishedOf, setPublished, stampedAtMerge, ledgerOf, change } from './launch-helpers.mjs';

const HOUR = 60 * MIN;
const NEW = { slug: 'new', headline: 'FIXTURE: one newly added test story' };
const withNew = (published, r = repo()) => { r.branch('pr'); addStory(r.root, { ...NEW, published: ict(published) }); r.commit(); return r; };
const hashes = (r) => fs.readdirSync(path.join(r.root, 'content/stories/en')).map((f) => contentHash(fs.readFileSync(path.join(r.root, 'content/stories/en', f), 'utf8')));

test('A25, A35: a new story passes when published equals its approval, however long ago; more than a day is noted', () => {
  for (const [ago, noted] of [[MIN, 0], [5 * HOUR, 0], [23 * HOUR, 0], [72 * HOUR, 1]]) {
    const notes = [];
    assert.deepEqual(withNew(now - ago).check(now, notes), []);
    assert.equal(notes.filter((n) => n.includes('more than 24 hours ago')).length, noted);
  }
});

test('A25, A35: published different from the approval by one second fails, and both times are named', () => {
  for (const off of [-1000, 1000]) {
    const r = withNew(now - HOUR); setPublished(r, 'new', ict(now - HOUR + off)); r.commit();
    const errs = r.check();
    has(errs, ict(now - HOUR + off)); has(errs, ict(now - HOUR)); has(errs, 'must equal decided_at');
  }
});

test('A25, A35: 3 minutes in the future passes and 10 minutes fails', () => {
  assert.deepEqual(withNew(now + 3 * MIN).check(), []);
  has(withNew(now + 10 * MIN).check(), 'more than 5 minutes in the future');
});

test('A25: stories already on main are not failed by a later build, a correction or a withdrawal', () => {
  for (const [kind, lines] of [['Correction', `updated: "${ict(now)}"\ncorrection: "Fixed."\nwhere:`], ['Withdrawal', `withdrawn: "${ict(now)}"\nwithdrawn_reason: "Test."\nwhere:`]]) {
    const r = launched(); r.branch('pr'); change(r, 'fixture-ordinary', kind, [['where:', lines]]); r.commit();
    assert.deepEqual(r.check(), []);
  }
  assert.deepEqual(launched().check(now + 90 * 24 * HOUR), []);
});

test('A35: a new story file needs its New ledger entry in the same pull request', () => {
  const r = repo(); r.branch('pr');
  const old = r.file('fixture-ordinary'); r.git('mv', old, old.replace(/\d{4}-\d{2}-\d{2}/, '2026-01-01')); r.commit();
  has(r.check(), 'is not added in this pull request');
});

test('A35: a batch keeps three approval times after a wait and the merge, and through the launch', () => {
  const r = repo(); r.branch('batch');
  const at = [26, 9, 2].map((h) => ict(now - h * HOUR));
  at.forEach((published, i) => addStory(r.root, { slug: `batch-${i}`, headline: `FIXTURE: test story ${i} of a batch`, published })); r.commit();
  assert.deepEqual(r.check(), []);
  assert.deepEqual(r.check(now + 48 * HOUR), [], 'a batch that waits changes no date');
  r.merge('batch'); r.branch('launch'); r.prepare(); r.merge('launch');
  assert.deepEqual(at.map((_, i) => publishedOf(r, `batch-${i}`)), at);
});

test('A35: no command writes a published time', () => {
  const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(scripts.stamp, undefined);
  const r = withNew(now - HOUR);
  const before = fs.readFileSync(path.join(r.root, r.file('new')), 'utf8');
  spawnSync(process.execPath, [path.resolve('scripts/check-published.mjs'), '--stamp'], { cwd: r.root, env: { ...process.env, AIPF_BASE_REF: 'main' } });
  assert.equal(fs.readFileSync(path.join(r.root, r.file('new')), 'utf8'), before);
  for (const f of ['check-published.mjs', 'prepare-launch.mjs', 'check-launch.mjs']) assert.doesNotMatch(fs.readFileSync(`scripts/${f}`, 'utf8'), /writeFileSync\((?!settings)/, f);
});

test('A36: before launch, a story stamped at its merge can be given back its approval time, and nothing else', () => {
  const { r, approved } = stampedAtMerge();
  const notes = [];
  assert.deepEqual(r.check(now, notes), [], 'it is named and not failed, or nothing could be merged');
  assert.ok(notes.some((n) => n.includes('needs a date repair')));
  const before = hashes(r);
  r.branch('repair'); setPublished(r, 'fixture-ordinary', approved); r.commit();
  assert.deepEqual(r.check(), []);
  assert.equal(r.git('diff', '--name-only', 'main', 'HEAD'), r.file('fixture-ordinary'));
  r.merge('repair');
  assert.deepEqual(hashes(r), before);
  assert.equal(publishedOf(r, 'fixture-ordinary'), approved);
  r.branch('second'); setPublished(r, 'fixture-ordinary', ict(now)); r.commit();
  has(r.check(), 'may only set published to decided_at');
  r.branch('same'); r.edit(r.file('fixture-ordinary'), /^published: "(.*)"$/m, "published: '$1'"); r.commit();
  has(r.check(), 'equals the old one');
});

test('A36: the repair of a story withdrawn before launch follows the same rule', () => {
  const day = 24 * HOUR;
  const { r, approved } = stampedAtMerge('gone', [{ slug: 'gone', published: ict(now - 5 * day), withdrawn: ict(now - day), withdrawn_reason: 'Test.', beforeLaunch: 'Withdrawal' }]);
  r.branch('wrong'); setPublished(r, 'gone', ict(now - 4 * day)); r.commit();
  has(r.check(), 'may only set published to decided_at');
  r.branch('repair'); setPublished(r, 'gone', approved); r.commit();
  assert.deepEqual(r.check(), []);
});

test('A36: a repair with another value, line, file or space fails', () => {
  const f = 'fixture-ordinary';
  const cases = [
    ['one minute off', (r, at) => setPublished(r, f, ict(Date.parse(at) + MIN)), 'may only set published to decided_at'],
    ['another line', (r) => r.edit(r.file(f), 'where:', 'rank: 1\nwhere:'), 'changes only the time'],
    ['a space in another line', (r) => r.edit(r.file(f), 'Nothing here', 'Nothing  here'), 'changes only the time'],
    ['a space in the published line', (r) => r.edit(r.file(f), 'published: ', 'published:  '), 'changes only the time'],
    ['another file', (r) => r.edit('content/front-page.json', '{', '{ '), 'changes nothing else'],
    ['the ledger file', (r) => r.edit(ledgerOf(f), 'NRL-0', 'NRL-1'), 'changes nothing else'],
    ['the file name', (r) => { const old = r.file(f); r.git('mv', old, old.replace(/\d{4}-\d{2}-\d{2}/, '2026-01-01')); }, 'changes nothing else'],
  ];
  for (const [name, edit, message] of cases) {
    const { r, approved } = stampedAtMerge(); r.branch('repair'); setPublished(r, f, approved); edit(r, approved); r.commit();
    assert.doesNotThrow(() => has(r.check(), message), name);
  }
  const { r, approved } = stampedAtMerge();
  r.git('rm', '-q', ledgerOf(f)); r.commit(); r.branch('repair'); setPublished(r, f, approved); r.commit();
  has(r.check(), 'has no ledger file');
});

test('A36: the site cannot launch until the date is repaired, and there is no repair after launch', () => {
  const { r, approved } = stampedAtMerge(); r.branch('launch');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /repair its date first/);
  r.edit(S, '"LAUNCHED": "0"', `"LAUNCHED": "1", "LAUNCHED_AT": "${ict(now)}"`); r.commit();
  has(r.check(), 'must equal decided_at');
  r.merge('launch'); r.branch('repair'); setPublished(r, 'fixture-ordinary', approved); r.commit();
  has(r.check(), 'no date repair after launch');
});

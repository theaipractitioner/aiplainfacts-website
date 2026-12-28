// The launch, its revert, and closing the site again (test A30), on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { prepareLaunch } from '../scripts/prepare-launch.mjs';
import { launchSettings } from '../src/lib/launch.mjs';
import { addStory, ict } from '../scripts/make-fixture.mjs';
import { MIN, now, S, repo, launched, has, publishedOf, ledgerOf, change } from './launch-helpers.mjs';

test('A30: the prepared launch passes and changes only published lines and the two settings', () => {
  const r = repo();
  const early = publishedOf(r, 'fixture-withdrawn-early');
  r.branch('launch');
  const { at, stamped, skipped } = r.prepare();
  assert.deepEqual([at, stamped, skipped.length], [ict(now), 2, 1]);
  assert.deepEqual(r.check(), []);
  assert.deepEqual(r.check(now + 5 * MIN), []);
  assert.deepEqual(launchSettings(fs.readFileSync(path.join(r.root, S), 'utf8')), { launched: '1', launchedAt: at });
  for (const slug of ['fixture-ordinary', 'fixture-corrected-early']) assert.equal(publishedOf(r, slug), at);
  assert.equal(publishedOf(r, 'fixture-withdrawn-early'), early);
  const lines = r.git('diff', '-U0', 'main', 'HEAD', '--', 'content', 'ledger').split('\n').filter((l) => /^[+-][^+-]/.test(l));
  assert.equal(lines.length, 4);
  assert.ok(lines.every((l) => /^[+-]published: /.test(l)));
});

test('A30: the launch fails if it changes anything else', () => {
  const cases = [
    ['a ledger entry', (r) => r.edit(ledgerOf('fixture-ordinary'), 'NRL-0', 'NRL-1'), 'may change only published lines'],
    ['a body line', (r) => r.edit(r.file('fixture-ordinary'), 'Nothing here', 'Something here'), 'may change only the published line'],
    ['a rank line, which the hash leaves out', (r) => r.edit(r.file('fixture-ordinary'), 'where:', 'rank: 1\nwhere:'), 'may change only the published line'],
    ['the withdrawn story', (r) => r.edit(r.file('fixture-withdrawn-early'), /^published: .*$/m, `published: "${ict(now)}"`), 'keeps its published time'],
    ['one different published', (r) => r.edit(r.file('fixture-ordinary'), /^published: .*$/m, `published: "${ict(now - 1000)}"`), 'must equal LAUNCHED_AT'],
    ['another setting', (r) => r.edit(S, '"preview_urls": true', '"preview_urls": false'), 'only LAUNCHED and LAUNCHED_AT'],
    ['a comment in the settings', (r) => r.edit(S, '// ', '// Changed. '), 'only LAUNCHED and LAUNCHED_AT'],
    ['another file', (r) => r.edit('content/front-page.json', '{', '{ '), 'may change only published lines'],
    ['a new story', (r) => addStory(r.root, { slug: 'extra', published: ict(now) }), 'may change only published lines'],
    ['LAUNCHED_AT alone', (r) => r.edit(S, '"LAUNCHED": "1"', '"LAUNCHED": "0"'), 'only together with LAUNCHED'],
    ['LAUNCHED alone', (r) => r.edit(S, /, "LAUNCHED_AT": "[^"]*"/, ''), 'needs LAUNCHED_AT'],
  ];
  for (const [name, edit, message] of cases) {
    const r = repo(); r.branch('launch'); r.prepare(); edit(r); r.commit();
    assert.doesNotThrow(() => has(r.check(), message), name);
  }
  const one = repo(); one.branch('launch'); one.edit(S, '"LAUNCHED": "0"', '"LAUNCHED": "1"'); one.commit();
  has(one.check(), 'LAUNCHED changes only together with LAUNCHED_AT');
});

test('A30: LAUNCHED_AT is never in the future and at most 5 minutes old; it can be stamped again', () => {
  const r = repo(); r.branch('launch'); r.prepare();
  has(r.check(now - 1000), 'in the future');
  has(r.check(now + 5 * MIN + 1000), 'more than 5 minutes old');
  r.prepare(now + 30 * MIN);
  assert.deepEqual(r.check(now + 31 * MIN), []);
  assert.equal(publishedOf(r, 'fixture-ordinary'), ict(now + 30 * MIN));
});

test('A30: a story merged while the launch waits must be brought in and stamped', () => {
  const r = repo(); r.branch('launch'); r.prepare();
  r.branch('story'); addStory(r.root, { slug: 'late', headline: 'FIXTURE: a story merged while the launch waits', published: ict(now - MIN) }); r.commit(); r.merge('story');
  r.git('checkout', '-q', 'launch');
  has(r.check(), 'behind the main branch');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /behind the main branch/);
  r.git('merge', '-q', '--no-edit', 'main');
  has(r.check(), 'must equal LAUNCHED_AT');
  r.prepare(now + MIN);
  assert.deepEqual(r.check(now + MIN), []);
});

test('A30: published on a story already on main never changes outside the launch, before or after it', () => {
  for (const r of [repo(), launched()]) {
    r.branch('pr'); r.edit(r.file('fixture-ordinary'), /^published: .*$/m, `published: "${ict(now - 7 * MIN)}"`); r.commit();
    has(r.check(), 'changes only in the launch pull request');
  }
  // Renaming the file does not get round it.
  const r = launched(); r.branch('pr');
  const old = r.file('fixture-ordinary');
  r.git('mv', old, old.replace(/\d{4}-\d{2}-\d{2}/, '2026-01-01'));
  r.edit(r.file('fixture-ordinary'), /^published: .*$/m, `published: "${ict(now - 7 * MIN)}"`); r.commit();
  has(r.check(), 'changes only in the launch pull request');
});

test('A30: a revert passes whatever the time, and nothing else may ride with it', () => {
  const revert = () => { const r = launched(); r.branch('revert'); r.git('revert', '--no-edit', '-m', '1', 'main'); return r; };
  const good = revert();
  assert.deepEqual(good.check(), []);
  assert.deepEqual(good.check(now + 90 * 86400e3), []);
  good.merge('revert'); good.branch('again'); good.prepare(now + 60 * MIN);
  assert.deepEqual(good.check(now + 60 * MIN), [], 'a new launch makes the one reset that counts');
  const body = revert(); body.edit(body.file('fixture-ordinary'), 'Nothing here', 'Something here'); body.commit();
  has(body.check(), 'may change only the published line');
  const kept = revert(); kept.edit(S, '"LAUNCHED": "0"', `"LAUNCHED": "0", "LAUNCHED_AT": "${ict(now)}"`); kept.commit();
  has(kept.check(), 'changes only in the launch pull request');
});

test('A30: closed again after opening: no new story; dates stay; corrections go on; reopening is allowed', () => {
  const r = launched();
  r.branch('close'); r.edit(S, '"LAUNCHED": "1"', '"LAUNCHED": "0"'); r.commit();
  assert.deepEqual(r.check(), []);
  addStory(r.root, { slug: 'new', headline: 'FIXTURE: a new story in the closing change', published: ict(now) }); r.commit();
  has(r.check(), 'while the site is closed again');
  r.git('reset', '-q', '--hard', 'HEAD~1'); r.merge('close');
  r.branch('story'); addStory(r.root, { slug: 'new', headline: 'FIXTURE: a new story while closed', published: ict(now) }); r.commit();
  has(r.check(), 'while the site is closed again');
  r.branch('correct');
  change(r, 'fixture-ordinary', 'Correction', [['Nothing here', 'Something here'], ['where:', `updated: "${ict(now)}"\ncorrection: "Fixed."\nwhere:`]]); r.commit();
  assert.deepEqual(r.check(), []);
  r.branch('undo'); r.edit(S, /, "LAUNCHED_AT": "[^"]*"/, ''); r.commit();
  has(r.check(), 'LAUNCHED_AT changes only together');
  r.branch('reopen'); r.edit(S, '"LAUNCHED": "0"', '"LAUNCHED": "1"'); r.commit();
  assert.deepEqual(r.check(), []);
});

test('A30: after launch the one-hour check on new stories still applies, and launch cannot be prepared twice', () => {
  const r = launched(); r.branch('story');
  addStory(r.root, { slug: 'new', headline: 'FIXTURE: a new story after launch', published: ict(now) }); r.commit();
  assert.deepEqual(r.check(), []);
  has(r.check(now + 61 * MIN), 'more than one hour old');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /already been launched/);
});

test('the launch script refuses the main branch and uncommitted changes', () => {
  const r = repo();
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /new branch/);
  r.branch('launch'); fs.writeFileSync(path.join(r.root, 'x'), 'x');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /uncommitted/);
});

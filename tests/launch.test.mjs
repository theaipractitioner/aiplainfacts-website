// The launch, its revert, and closing the site again (test A30), on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { prepareLaunch } from '../scripts/prepare-launch.mjs';
import { launchSettings } from '../src/lib/launch.mjs';
import { addStory, ict } from '../scripts/make-fixture.mjs';
import { MIN, now, S, repo, launched, has, publishedOf, setPublished, ledgerOf, change } from './launch-helpers.mjs';

const SLUGS = ['fixture-ordinary', 'fixture-corrected-early', 'fixture-withdrawn-early'];

test('A30: the prepared launch passes and changes only the two settings', () => {
  const r = repo();
  const dates = Object.fromEntries(SLUGS.map((s) => [s, publishedOf(r, s)]));
  assert.equal(new Set(Object.values(dates).map((d) => d.slice(0, 10))).size, 3, 'approved on three different days');
  r.branch('launch');
  assert.deepEqual(r.prepare(), { at: ict(now) });
  assert.deepEqual(r.check(), []);
  assert.deepEqual(r.check(now + 5 * MIN), []);
  assert.deepEqual(launchSettings(fs.readFileSync(path.join(r.root, S), 'utf8')), { launched: '1', launchedAt: ict(now) });
  assert.equal(r.git('diff', '--name-only', 'main', 'HEAD'), S);
  r.merge('launch');
  for (const slug of SLUGS) {
    assert.equal(publishedOf(r, slug), dates[slug]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(r.root, ledgerOf(slug)), 'utf8'))[0].decided_at, dates[slug]);
  }
});

test('A30: the launch fails if it changes anything else', () => {
  const only = 'may change only LAUNCHED and LAUNCHED_AT';
  const cases = [
    ['a ledger entry', (r) => r.edit(ledgerOf('fixture-ordinary'), 'NRL-0', 'NRL-1'), only],
    ['a body line', (r) => r.edit(r.file('fixture-ordinary'), 'Nothing here', 'Something here'), only],
    ['a rank line, which the hash leaves out', (r) => r.edit(r.file('fixture-ordinary'), 'where:', 'rank: 1\nwhere:'), only],
    ['the withdrawn story', (r) => setPublished(r, 'fixture-withdrawn-early', ict(now)), only],
    ['a published line, even to LAUNCHED_AT', (r) => setPublished(r, 'fixture-ordinary', ict(now)), only],
    ['another setting', (r) => r.edit(S, '"preview_urls": true', '"preview_urls": false'), only],
    ['a comment in the settings', (r) => r.edit(S, '// ', '// Changed. '), only],
    ['another file', (r) => r.edit('content/front-page.json', '{', '{ '), only],
    ['a new story', (r) => addStory(r.root, { slug: 'extra', published: ict(now) }), only],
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

test('A30: LAUNCHED_AT is never in the future and at most 5 minutes old; it can be set again', () => {
  const r = repo(); r.branch('launch'); r.prepare();
  has(r.check(now - 1000), 'in the future');
  has(r.check(now + 5 * MIN + 1000), 'more than 5 minutes old');
  r.prepare(now + 30 * MIN);
  assert.deepEqual(r.check(now + 31 * MIN), []);
  assert.equal(publishedOf(r, 'fixture-ordinary'), ict(now - 5 * 86400e3));
});

test('A30: a story merged while the launch waits must be brought in, and keeps its date', () => {
  const r = repo(); r.branch('launch'); r.prepare();
  r.branch('story'); addStory(r.root, { slug: 'late', headline: 'FIXTURE: a story merged while the launch waits', published: ict(now - MIN) }); r.commit(); r.merge('story');
  r.git('checkout', '-q', 'launch');
  has(r.check(), 'behind the main branch');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /behind the main branch/);
  r.git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(r.check(), []);
  r.prepare(now + MIN);
  assert.deepEqual(r.check(now + MIN), []);
  assert.equal(publishedOf(r, 'late'), ict(now - MIN));
});

test('A30: published on a story already on main never changes, before or after the launch', () => {
  for (const r of [repo(), launched()])
    for (const at of [ict(now - 7 * MIN), ict(now)]) { r.git('checkout', '-q', 'main'); r.git('checkout', '-qB', 'pr'); setPublished(r, 'fixture-ordinary', at); r.commit(); has(r.check(), 'never changes'); }
  // Renaming the file does not get round it.
  const r = launched(); r.branch('pr');
  const old = r.file('fixture-ordinary');
  r.git('mv', old, old.replace(/\d{4}-\d{2}-\d{2}/, '2026-01-01'));
  setPublished(r, 'fixture-ordinary', ict(now - 7 * MIN)); r.commit();
  has(r.check(), 'never changes');
});

test('A30: a revert passes whatever the time, and nothing else may ride with it', () => {
  const revert = () => { const r = launched(); r.branch('revert'); r.git('revert', '--no-edit', '-m', '1', 'main'); return r; };
  const good = revert();
  assert.deepEqual(good.check(), []);
  assert.deepEqual(good.check(now + 90 * 86400e3), []);
  good.merge('revert'); good.branch('again'); good.prepare(now + 60 * MIN);
  assert.deepEqual(good.check(now + 60 * MIN), [], 'the site can be launched again');
  const body = revert(); body.edit(body.file('fixture-ordinary'), 'Nothing here', 'Something here'); body.commit();
  has(body.check(), 'no story or ledger file');
  // LAUNCHED_AT left in place fails, whatever time it holds.
  const keep = (at) => { const r = revert(); r.edit(S, '"LAUNCHED": "0"', `"LAUNCHED": "0", "LAUNCHED_AT": "${at}"`); r.commit(); return r; };
  has(keep(ict(now)).check(), 'LAUNCHED_AT is left in place');
  has(keep(ict(now - MIN)).check(), 'LAUNCHED_AT changes only together');
});

test('A30: closing the site has to be declared, and the declaration allows nothing else', () => {
  const close = (message, extra) => { const r = launched(); r.branch('close'); r.edit(S, '"LAUNCHED": "1"', '"LAUNCHED": "0"'); extra?.(r); r.commit(message); return r; };
  for (const message of ['Close the site', 'Close-Site: no', 'Not Close-Site: yes']) has(close(message).check(), 'LAUNCHED_AT is left in place');
  const good = close('Close the site\n\nClose-Site: yes');
  assert.deepEqual(good.check(), []);
  good.git('checkout', '-q', '--detach', 'main'); good.git('merge', '-q', '--no-ff', '--no-edit', 'close');
  assert.deepEqual(good.check(), [], 'also on the merge commit that GitHub checks');
  has(close('Close-Site: yes', (r) => r.edit(S, /"LAUNCHED_AT": "[^"]*"/, `"LAUNCHED_AT": "${ict(now - MIN)}"`)).check(), 'LAUNCHED_AT changes only together');
  has(close('Close-Site: yes', (r) => setPublished(r, 'fixture-ordinary', ict(now))).check(), 'never changes');
});

test('A30: closed again after opening: no new story; dates stay; corrections go on; reopening is allowed', () => {
  const r = launched();
  r.branch('close'); r.edit(S, '"LAUNCHED": "1"', '"LAUNCHED": "0"'); r.commit('Close-Site: yes');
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

test('A30: after launch a new story keeps its approval time, and launch cannot be prepared twice', () => {
  const r = launched(); r.branch('story');
  addStory(r.root, { slug: 'new', headline: 'FIXTURE: a new story after launch', published: ict(now - 5 * 60 * MIN) }); r.commit();
  assert.deepEqual(r.check(), []);
  setPublished(r, 'new', ict(now)); r.commit();
  has(r.check(), 'must equal decided_at');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /already been launched/);
});

test('the launch script refuses the main branch and uncommitted changes', () => {
  const r = repo();
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /new branch/);
  r.branch('launch'); fs.writeFileSync(path.join(r.root, 'x'), 'x');
  assert.throws(() => prepareLaunch({ root: r.root, baseRef: 'main', now }), /uncommitted/);
});

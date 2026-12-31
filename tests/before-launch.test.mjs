// Stories corrected or withdrawn before launch (test A31), and the launch settings, on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runChecks } from '../scripts/check-stories.mjs';
import { launchSettings, openSettings, otherSettings } from '../src/lib/launch.mjs';
import { addStory, closedSettings, ict } from '../scripts/make-fixture.mjs';
import { MIN, now, S, repo, launched, has, ledgerOf, change } from './launch-helpers.mjs';

test('A31: a correction or withdrawal before launch needs before_launch, and shows no note', () => {
  const correct = (over) => { const r = repo(); r.branch('pr'); change(r, 'fixture-ordinary', 'Correction', [['Nothing here', 'Something here']], over); r.commit(); return r; };
  assert.deepEqual(correct({ before_launch: true }).check(), []);
  has(correct({}).check(), 'needs before_launch true');
  for (const v of ['true', false]) has(correct({ before_launch: v }).check(), 'may only be true');
  has(correct({ before_launch: true, decided_at: ict(now + MIN) }).check(), 'later than this build');
  const noted = repo(); noted.branch('pr');
  change(noted, 'fixture-ordinary', 'Correction', [['where:', `updated: "${ict(now)}"\ncorrection: "Fixed."\nwhere:`]], { before_launch: true }); noted.commit();
  has(noted.check(), 'updated requires');
  const lines = [['where:', `withdrawn: "${ict(now)}"\nwithdrawn_reason: "Test."\nwhere:`]];
  const gone = repo(); gone.branch('pr'); change(gone, 'fixture-ordinary', 'Withdrawal', lines, { before_launch: true }); gone.commit();
  assert.deepEqual(gone.check(), []);
  const bare = repo(); bare.branch('pr'); change(bare, 'fixture-ordinary', 'Withdrawal', lines); bare.commit();
  has(bare.check(), 'needs before_launch true');
});

test('A31: before_launch fails on a New entry, and once the site has launched', () => {
  const r = repo(); r.branch('pr'); addStory(r.root, { slug: 'new', headline: 'FIXTURE: one more test story', published: ict(now) });
  r.edit(ledgerOf('new'), '"kind": "New"', '"kind": "New", "before_launch": true'); r.commit();
  has(r.check(), 'only for a Correction or Withdrawal');
  const late = launched(); late.branch('pr'); change(late, 'fixture-ordinary', 'Correction', [['Nothing here', 'Something here']], { before_launch: true }); late.commit();
  has(late.check(), 'cannot be added after launch');
});

test('A31: a correction or withdrawal left open when the launch merges fails, before and after it is brought up to date', () => {
  for (const [kind, edits] of [['Correction', [['Nothing here', 'Something here']]], ['Withdrawal', [['approval:', `withdrawn: "${ict(now)}"\nwithdrawn_reason: "Test."\napproval:`]]]]) {
    const r = repo(); r.branch('pr'); change(r, 'fixture-ordinary', kind, edits, { before_launch: true }); r.commit();
    assert.deepEqual(r.check(), []);
    r.branch('launch'); r.prepare(); r.merge('launch'); r.git('checkout', '-q', 'pr');
    has(r.check(), 'cannot be added after launch');
    r.git('merge', '-q', '--no-edit', 'main');
    has(r.check(), 'cannot be added after launch');
    // A34: made again under the rules that apply after launch, it passes.
    const lines = kind === 'Correction' ? [['Nothing here', 'Something here'], ['where:', `updated: "${ict(now)}"\ncorrection: "Fixed."\nwhere:`]] : edits;
    r.branch('again'); change(r, 'fixture-ordinary', kind, lines); r.commit();
    assert.deepEqual(r.check(), []);
  }
});

test('A31: corrected before and again after launch: only the second shows; a withdrawn slug is never reused', () => {
  const r = launched(); r.branch('pr');
  change(r, 'fixture-corrected-early', 'Correction', [['Nothing here', 'Something here'], ['where:', `updated: "${ict(now)}"\ncorrection: "Second fix."\nwhere:`]]); r.commit();
  assert.deepEqual(r.check(), []);
  const again = repo(); again.branch('pr');
  addStory(again.root, { slug: 'fixture-withdrawn-early', headline: 'FIXTURE: a second story at the same address', published: ict(now) }); again.commit();
  has(again.check(), 'duplicate slug');
  const back = repo(); back.branch('pr');
  change(back, 'fixture-withdrawn-early', 'Correction', [[/^withdrawn.*\n/gm, '']], { before_launch: true }); back.commit();
  has(back.check(), 'nothing may follow a withdrawal before launch');
});

test('withdrawn may be earlier than published only for a withdrawal before launch', () => {
  assert.deepEqual(runChecks({ root: repo().root, now }), []);
  const early = () => { const r = repo(); r.edit(r.file('fixture-withdrawn-early'), /^withdrawn: .*$/m, `withdrawn: "${ict(now - 2 * 86400e3)}"`); return r; };
  assert.ok(!runChecks({ root: early().root, now }).some((e) => e.includes('earlier than published')));
  const r = early(); r.edit(ledgerOf('fixture-withdrawn-early'), /,\s*"before_launch": true/, '');
  has(runChecks({ root: r.root, now }), 'withdrawn is earlier than published');
});

test('an override naming a story withdrawn before launch is ignored and reported', () => {
  const r = repo(); const notes = [];
  fs.writeFileSync(path.join(r.root, 'content/front-page.json'), JSON.stringify({ front_page_count: 10, lead_override: [{ date: ict(now - 3 * 86400e3).slice(0, 10), slug: 'fixture-withdrawn-early', told_at: ict(now) }] }));
  assert.deepEqual(runChecks({ root: r.root, now, notes }).filter((e) => e.includes('override')), []);
  assert.ok(notes.some((n) => n.includes('is ignored')), notes.join('\n'));
});

test('the settings file: LAUNCHED "1" needs LAUNCHED_AT with +07:00, and only the two settings are touched', () => {
  const at = ict(now);
  const closed = closedSettings();
  const open = openSettings(closed, at);
  assert.equal(otherSettings(open), otherSettings(closed));
  assert.equal(openSettings(open, ict(now + MIN)).match(/"LAUNCHED_AT"/g).length, 1);
  assert.throws(() => openSettings('{ "vars": {} }', at), /could not be set/);
  assert.deepEqual(launchSettings('{ /* "LAUNCHED": "1" */ "vars": { "LAUNCHED": "0", "u": "https://x//y", }, }'), { launched: '0', launchedAt: undefined });
  const r = repo([]);
  const put = (t) => { fs.writeFileSync(path.join(r.root, S), t); return runChecks({ root: r.root, now }); };
  assert.deepEqual(put(open), []);
  has(put(closed.replace('"LAUNCHED": "0"', '"LAUNCHED": "1"')), 'needs LAUNCHED_AT');
  has(put(open.replace(at, '2026-12-28T01:00:00Z')), '+07:00');
  has(put('{'), 'missing or unreadable');
});

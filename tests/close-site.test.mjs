// Closing the site again (spec v0.12, I14; test A46, points 1 to 6), on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addStory, ict } from '../scripts/make-fixture.mjs';
import { MIN, now, S, launched, has, setPublished } from './launch-helpers.mjs';

const LINE = 'Close the site\n\nClose-Site: yes';
const close = (r) => r.edit(S, '"LAUNCHED": "1"', '"LAUNCHED": "0"');
const branch = () => { const r = launched(); r.branch('close'); return r; };

test('A46 (1): closing with LAUNCHED_AT left in place and no Close-Site line fails', () => {
  const r = branch(); close(r); r.commit('Close the site');
  has(r.check(), 'LAUNCHED_AT is left in place');
});
test('A46 (2): with the line it passes, and only LAUNCHED changes', () => {
  const r = branch(); close(r); r.commit(LINE);
  assert.deepEqual(r.check(), []);
  const lines = r.git('diff', '-U0', 'main', 'HEAD').split('\n').filter((l) => /^[+-](?![+-]{2})/.test(l));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].slice(1).replace('"LAUNCHED": "1"', '"LAUNCHED": "0"'), lines[1].slice(1));
  assert.match(lines[1], /"LAUNCHED_AT": "/);
});
test('A46 (3): the line on an earlier commit of the branch also counts (a known weak spot, recorded)', () => {
  const r = branch(); r.commit(LINE); close(r); r.commit('Close the site');
  assert.deepEqual(r.check(), []);
});
test('A46 (4): removing LAUNCHED_AT as well is judged as a revert, whatever the commit says', () => {
  const undo = (extra) => { const r = branch(); close(r); r.edit(S, /, "LAUNCHED_AT": "[^"]*"/, ''); extra?.(r); r.commit(LINE); return r; };
  assert.deepEqual(undo().check(), [], 'a clean revert passes under A30');
  has(undo((r) => r.edit(r.file('fixture-ordinary'), 'Nothing here', 'Something here')).check(), 'a revert of the launch may change only');
});
test('A46 (5): the line does not allow a changed published line or LAUNCHED_AT', () => {
  const dated = branch(); close(dated); setPublished(dated, 'fixture-ordinary', ict(now)); dated.commit(LINE);
  has(dated.check(), 'never changes');
  const moved = branch(); close(moved); moved.edit(S, /"LAUNCHED_AT": "[^"]*"/, `"LAUNCHED_AT": "${ict(now - MIN)}"`); moved.commit(LINE);
  has(moved.check(), 'LAUNCHED_AT changes only together');
});
test('A46 (6): after the closure a new story fails', () => {
  const r = branch(); close(r); r.commit(LINE); r.merge('close');
  r.branch('story'); addStory(r.root, { slug: 'new', headline: 'FIXTURE: a new story while closed', published: ict(now) }); r.commit();
  has(r.check(), 'while the site is closed again');
});

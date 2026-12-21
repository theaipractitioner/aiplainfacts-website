import test from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../scripts/check-stories.mjs';
import { storyText, entry, makeRoot, NOW } from './helpers.mjs';

const run = (root, extra = {}) => runChecks({ root, now: NOW, baseLedger: [], ...extra });
const has = (errs, frag) => assert.ok(errs.some((e) => e.includes(frag)), `expected "${frag}" in:\n${errs.join('\n')}`);

test('a valid story with a matching ledger entry passes', () => {
  assert.deepEqual(run(makeRoot()), []);
});
test('empty site passes (A18)', () => {
  assert.deepEqual(run(makeRoot({ text: null, ledger: [] })), []);
});
test('A6: no ledger entry fails', () => {
  has(run(makeRoot({ ledger: [] })), 'no approvals.json entry');
});
test('A6: altered headline, where, description or body after approval fails', () => {
  for (const over of [{ headline: 'FIXTURE: a different headline entirely' }, { where: 'Cambodia' }, { description: 'Changed.' }]) {
    const orig = storyText();
    const root = makeRoot({ text: storyText(over), ledger: [entry(orig)] });
    has(run(root), 'content hash');
  }
  const orig = storyText();
  has(run(makeRoot({ text: storyText({}, 'Changed words.\n'), ledger: [entry(orig)] })), 'content hash');
});
test('changing only published does not break the hash (set at merge)', () => {
  const orig = storyText();
  const t = storyText({ published: '2026-12-20T10:45:00+07:00' });
  assert.deepEqual(run(makeRoot({ text: t, ledger: [entry(orig)] })), []);
});
test('A6: an edited earlier ledger entry fails', () => {
  const t = storyText();
  const root = makeRoot({ text: t });
  const base = [entry(t, { approved_fingerprint: 'a'.repeat(64) })];
  has(run(root, { baseLedger: base }), 'earlier ledger entry was changed');
});
test('A6: a removed earlier ledger entry fails', () => {
  const t = storyText();
  has(run(makeRoot({ text: t }), { baseLedger: [entry(t), entry(t, { kind: 'Correction' })] }), 'earlier ledger entry');
});
test('A6: future published date fails', () => {
  const t = storyText({ published: '2026-12-25T09:30:00+07:00' });
  has(run(makeRoot({ text: t, ledger: [entry(t)], file: '2026-12-25-fixture-story.md' })), 'in the future');
});
test('A7: updated with no correction note fails', () => {
  const t = storyText({ updated: '2026-12-20T12:00:00+07:00' });
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'requires a correction');
});
test('updated needs a Correction ledger entry', () => {
  const t = storyText({ updated: '2026-12-20T12:00:00+07:00', correction: 'Fixed a name.' });
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'Correction ledger entry');
});
test('a correction with its entry passes', () => {
  const t = storyText({ updated: '2026-12-20T12:00:00+07:00', correction: 'Fixed a name.' });
  assert.deepEqual(run(makeRoot({ text: t, ledger: [entry(storyText()), entry(t, { kind: 'Correction' })] }), { baseLedger: [entry(storyText())] }), []);
});
test('withdrawn needs reason and a Withdrawal entry', () => {
  const t = storyText({ withdrawn: '2026-12-20T15:00:00+07:00' });
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'withdrawn_reason');
  const t2 = storyText({ withdrawn: '2026-12-20T15:00:00+07:00', withdrawn_reason: 'Source retracted.' });
  has(run(makeRoot({ text: t2, ledger: [entry(t2)] })), 'Withdrawal');
  assert.deepEqual(run(makeRoot({ text: t2, ledger: [entry(t2, { kind: 'Withdrawal' })] })), []);
});
test('headline length and dates', () => {
  for (const headline of ['Too short', 'x'.repeat(111), 'Result announced on 2026-12-20 by firm', 'Meeting at 10:30 today', 'Launch on 5 December confirmed']) {
    const t = storyText({ headline });
    has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'headline');
  }
});
test('dates need ISO 8601 with +07:00; updated not before published', () => {
  const t = storyText({ published: '2026-12-20T09:30:00Z' });
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), '+07:00');
  const t2 = storyText({ updated: '2026-12-19T09:30:00+07:00', correction: 'x' });
  has(run(makeRoot({ text: t2, ledger: [entry(t2)] })), 'earlier than published');
});
test('sources: required, https only', () => {
  const t = storyText({ sources: [] });
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'source');
});
test('raw HTML, h1 and images without alt in the body fail', () => {
  for (const body of ['<script>alert(1)</script>\n', '# Big heading\n', '![](https://example.com/a.png)\n']) {
    const t = storyText({}, body);
    assert.ok(run(makeRoot({ text: t, ledger: [entry(t)] })).length > 0, body);
  }
});
test('pilot edition, draft marker and wrong publisher fail', () => {
  let t = storyText({ edition_label: 'Pilot Edition' });
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'not published here');
  t = storyText({}, '[DRAFT]\nText.\n');
  has(run(makeRoot({ text: t, ledger: [entry(t)] })), 'draft');
  t = storyText();
  has(run(makeRoot({ text: t, ledger: [entry(t, { publisher: 'Someone Else' })] })), 'publisher');
});
test('decided_at later than published fails; entry for a missing slug fails', () => {
  const t = storyText();
  has(run(makeRoot({ text: t, ledger: [entry(t, { decided_at: '2026-12-21T09:00:00+07:00' })] })), 'decided_at');
  has(run(makeRoot({ text: t, ledger: [entry(t), entry(t, { slug: 'ghost' })] })), 'no story file');
});
test('unreadable base ledger fails when base is required', () => {
  has(run(makeRoot(), { baseLedger: null, baseKnown: false }), 'base branch ledger');
});

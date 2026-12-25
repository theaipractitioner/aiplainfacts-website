// Brand record, launch gate and source scans (spec 1.4, test A26).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRecord, checkSource, scanText, scanWords } from '../scripts/check-brand.mjs';

const copy = (edit) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-brand-'));
  for (const p of ['brand', 'public', 'src']) fs.cpSync(p, path.join(dir, p), { recursive: true });
  const f = path.join(dir, 'brand/brand-source.json');
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  edit(r, dir);
  fs.writeFileSync(f, JSON.stringify(r));
  return dir;
};
const has = (errs, frag) => assert.ok(errs.some((e) => e.includes(frag)), `expected "${frag}" in ${JSON.stringify(errs)}`);

test('the repository passes, on a live build too', () => {
  assert.deepEqual([...checkRecord('.', { indexable: true }), ...checkSource('.')], []);
});
test('a live build fails on a draft book or a different hash', () => {
  has(checkRecord(copy((r) => { r.status = 'DRAFT'; }), { indexable: true }), 'draft or unapproved');
  assert.deepEqual(checkRecord(copy((r) => { r.status = 'DRAFT'; }), { indexable: false }), []);
  has(checkRecord(copy((r) => { r.sha256 = 'a'.repeat(64); }), { indexable: true }), 'does not match the approved');
});
test('the addition, v1.4, is held to the same rule', () => {
  has(checkRecord(copy((r) => { r.addition.status = 'DRAFT'; }), { indexable: true }), 'draft or unapproved');
  has(checkRecord(copy((r) => { r.addition.sha256 = 'a'.repeat(64); }), { indexable: true }), 'does not match the approved');
  has(checkRecord(copy((r) => { delete r.addition; })), 'version and hash (addition)');
  has(checkRecord(copy((r, d) => fs.appendFileSync(`${d}/brand/SHA256SUMS-v1.4.txt`, ' '))), 'does not match the record');
});
test('changed, missing or unlisted artwork fails', () => {
  has(checkRecord(copy((r, d) => fs.appendFileSync(`${d}/public/brand/logo/wordmark.svg`, ' '))), 'approved hash');
  has(checkRecord(copy((r, d) => fs.rmSync(`${d}/src/fonts/LICENSE.txt`))), 'missing');
  has(checkRecord(copy((r, d) => fs.writeFileSync(`${d}/public/brand/logo/new.svg`, 'x'))), 'not listed');
});
test('colours, font names, inline styles and fixed words are caught', () => {
  has(scanText('a.css', 'p{background:#f4f4f4}'), 'colour');
  has(scanText('a.css', 'p{color:white}'), 'named colour');
  has(scanText('a.css', 'p{font-family:Arial}'), 'font-family');
  has(scanText('a.astro', '<p style="x">'), 'inline style');
  has(scanWords('a.astro', '---\n---\n<p>Published</p>'), 'fixed words');
  assert.deepEqual(scanText('a.css', 'p{color:var(--white);white-space:pre}'), []);
});
test('the approved wording is unchanged (book A2, A8, A9)', () => {
  const t = JSON.parse(fs.readFileSync('i18n/en.json', 'utf8'));
  assert.equal(t.strapline, 'AI news, plainly explained.');
  assert.equal(t.checked_sentence, 'Checked against named sources. Approved by the human editorial team before publication.');
  assert.equal(t.ai_use_statement, 'AI Plain Facts stories are prepared with the help of AI tools. Each story is checked against named sources, and the human editorial team approves every story before it is published. We explain what happened and who said it. We do not offer opinion.');
  assert.equal(t.what_next, 'What happens next');
  assert.doesNotMatch(JSON.stringify(t), /top story/i);
  assert.match(fs.readFileSync('content/pages/en/about.md', 'utf8'), /The human editorial team approves the exact version that is published\. Nothing is published without that approval\./);
  assert.equal(t.corrections_empty, 'No corrections or withdrawals so far.');
});

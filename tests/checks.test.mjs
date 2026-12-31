// The checks on story files, ledger, languages and settings (spec 7.2; tests A6, A7, A23, A24).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runChecks } from '../scripts/check-stories.mjs';
import { storyFile, ledgerEntry, makeData } from '../scripts/make-fixture.mjs';
import { contentHash, frontPage, fixedOrder } from '../src/lib/stories.mjs';

const NOW = Date.parse('2026-12-21T12:00:00+07:00');
const BASE = { published: '2026-12-20T09:30:00+07:00' };
const T = '2026-12-20T12:00:00+07:00';
const story = (over = {}, body) => storyFile({ ...BASE, ...over }, body);
const entry = (text, over) => ledgerEntry(text, over); // decided_at of the New entry is published
const slugOf = (t) => t.match(/^slug: "([^"]*)"/m)[1];

// Puts raw story text and ledger entries in a temporary data root.
function root(text = story(), { ledger = text && [entry(text)], file, folder = 'en', edit } = {}) {
  const dir = makeData(fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-')));
  if (text !== null) {
    fs.mkdirSync(path.join(dir, 'content/stories', folder), { recursive: true });
    fs.writeFileSync(path.join(dir, 'content/stories', folder, file ?? `2026-12-20-${slugOf(text)}.md`), text);
    if (ledger) {
      fs.mkdirSync(path.join(dir, 'ledger', folder), { recursive: true });
      fs.writeFileSync(path.join(dir, 'ledger', folder, `${slugOf(text)}.json`), JSON.stringify(ledger));
    }
  }
  edit?.(dir);
  return dir;
}
const run = (r, extra = {}) => runChecks({ root: r, now: NOW, baseLedger: {}, ...extra });
const has = (errs, frag) => assert.ok(errs.some((e) => e.includes(frag)), `expected "${frag}" in:\n${errs.join('\n')}`);
const editJson = (file, fn) => (dir) => { const p = path.join(dir, file); const v = JSON.parse(fs.readFileSync(p, 'utf8')); fs.writeFileSync(p, JSON.stringify(fn(v) ?? v)); };

test('a valid story passes, and so does an empty site (A18)', () => {
  assert.deepEqual(run(root()), []);
  assert.deepEqual(run(root(null)), []);
});
test('A6: no ledger entry fails', () => has(run(root(story(), { ledger: null })), 'no ledger entry'));
test('A6: altered headline, where, description or body after approval fails', () => {
  const ledger = [entry(story())];
  for (const over of [{ headline: 'FIXTURE: a different headline entirely' }, { where: 'Cambodia' }, { description: 'Changed.' }]) has(run(root(story(over), { ledger })), 'content hash');
  has(run(root(story({}, 'Changed words.\n'), { ledger })), 'content hash');
});
test('published, updated and rank do not change the hash; a body line starting "published:" does', () => {
  assert.deepEqual(run(root(story({ published: '2026-12-20T10:45:00+07:00', rank: 3 }), { ledger: [entry(story(), { decided_at: '2026-12-20T10:45:00+07:00' })] })), []);
  assert.notEqual(contentHash(story({}, 'published: one\n')), contentHash(story({}, 'published: two\n')));
  assert.notEqual(contentHash(story({}, 'Text\n---\nrank: 1\n')), contentHash(story({}, 'Text\n---\nrank: 2\n')));
});
test('A6: an edited or removed earlier ledger entry fails', () => {
  const t = story();
  has(run(root(t), { baseLedger: { 'en/fixture-story': [entry(t, { approved_fingerprint: 'a'.repeat(64) })] } }), 'earlier ledger entry');
  has(run(root(t), { baseLedger: { 'en/fixture-story': [entry(t), entry(t, { seq: 2, kind: 'Correction' })] } }), 'earlier ledger entry');
  has(run(root(null), { baseLedger: { 'en/gone': [entry(t)] } }), 'earlier ledger entry');
});
test('A6: future dates fail beyond 5 minutes of clock difference', () => {
  has(run(root(story({ published: '2026-12-21T12:06:00+07:00' }))), 'in the future');
  assert.deepEqual(run(root(story({ published: '2026-12-21T12:04:00+07:00' }))), []);
});
test('the date in the file name is naming only', () => {
  assert.deepEqual(run(root(story(), { file: '2026-12-19-fixture-story.md' })), []);
  has(run(root(story(), { file: '2026-12-20-other.md' })), 'file name');
});
test('A7: a correction needs its note and its entry', () => {
  has(run(root(story({ updated: T }))), 'requires a correction');
  has(run(root(story({ updated: T, correction: 'Fixed a name.' }))), 'Correction ledger entry');
  const t = story({ updated: T, correction: 'Fixed a name.' });
  const first = entry(story());
  // The correction is approved after the story was first published.
  assert.deepEqual(run(root(t, { ledger: [first, entry(t, { seq: 2, kind: 'Correction', decided_at: '2026-12-20T11:00:00+07:00' })] }), { baseLedger: { 'en/fixture-story': [first] } }), []);
  has(run(root(t, { ledger: [first, entry(t, { seq: 2, kind: 'Correction', decided_at: '2026-12-20T13:00:00+07:00' })] })), 'decided_at');
});
test('a withdrawal needs its reason and its entry', () => {
  has(run(root(story({ withdrawn: T }))), 'withdrawn_reason');
  const t = story({ withdrawn: T, withdrawn_reason: 'Source retracted.' });
  has(run(root(t)), 'Withdrawal');
  assert.deepEqual(run(root(t, { ledger: [entry(story()), entry(t, { seq: 2, kind: 'Withdrawal' })] })), []);
});
test('ledger order: seq has no gaps, path matches, first entry is New', () => {
  const t = story();
  has(run(root(t, { ledger: [entry(t, { seq: 2 })] })), 'seq must run');
  has(run(root(t, { ledger: [entry(t, { slug: 'other' })] })), 'equal the path');
  has(run(root(t, { ledger: [entry(t, { kind: 'Correction' })] })), 'must be New');
  for (const publisher of ['Someone Else', 'Claude Code']) has(run(root(t, { ledger: [entry(t, { publisher })] })), 'publisher must be The AI Practitioner');
  has(run(root(t, { ledger: [entry(t, { decided_at: '2026-12-21T09:00:00+07:00' })] })), 'decided_at');
  has(run(root(null, { edit: (d) => { fs.mkdirSync(`${d}/ledger/en`, { recursive: true }); fs.writeFileSync(`${d}/ledger/en/ghost.json`, JSON.stringify([entry(t, { slug: 'ghost' })])); } })), 'no story file');
});
test('headline length and dates', () => {
  for (const headline of ['Too short', 'x'.repeat(111), 'Result announced on 2026-12-20 by firm', 'Meeting at 10:30 today', 'Launch on 5 December confirmed']) has(run(root(story({ headline }))), 'headline');
});
test('dates need +07:00; updated not before published', () => {
  has(run(root(story({ published: '2026-12-20T09:30:00Z' }))), '+07:00');
  has(run(root(story({ updated: '2026-12-19T09:30:00+07:00', correction: 'x' }))), 'earlier than published');
});
test('sources: required, https only, named publisher', () => {
  has(run(root(story({ sources: [] }))), 'source');
  has(run(root(story({ sources: [{ publisher: '  ', title: 'x', url: 'https://example.com', date: 'unknown' }] }))), 'missing publisher');
  has(run(root(story({ sources: [{ publisher: 'P', title: 'x', url: 'http://example.com', date: 'unknown' }] }))), 'https');
});
test('raw HTML, h1, images without alt, drafts and pilot editions fail', () => {
  for (const body of ['<script>alert(1)</script>\n', '# Big heading\n', '![](https://example.com/a.png)\n', '[DRAFT]\nText.\n']) assert.ok(run(root(story({}, body))).length > 0, body);
  has(run(root(story({ edition_label: 'Pilot Edition' }))), 'not published here');
});
test('unreadable base ledger fails when a base is required', () => has(run(root(), { baseLedger: null, baseKnown: false }), 'base branch ledger'));

test('A23: language rules', () => {
  has(run(root(story({ translation_of: 'x' }))), 'reserved');
  has(run(root(story({ lang: 'fr' }), { folder: 'fr' })), 'switched off');
  has(run(root(story({ lang: 'fr' }))), 'lang must equal');
  has(run(root(null, { edit: (d) => { fs.mkdirSync(`${d}/content/stories`, { recursive: true }); fs.writeFileSync(`${d}/content/stories/2026-12-20-x.md`, 'x'); } })), 'language folder');
  has(run(root(null, { edit: editJson('languages.json', (l) => { l[1].enabled = true; }) })), 'i18n/fr.json');
  const partial = (d) => { editJson('languages.json', (l) => { l[1].enabled = true; })(d); const en = JSON.parse(fs.readFileSync(`${d}/i18n/en.json`)); delete en.latest; fs.writeFileSync(`${d}/i18n/fr.json`, JSON.stringify(en)); fs.cpSync(`${d}/content/pages/en`, `${d}/content/pages/fr`, { recursive: true }); };
  has(run(root(null, { edit: partial })), 'missing "latest"');
  has(run(root(null, { edit: (d) => fs.mkdirSync(`${d}/public/fr`, { recursive: true }) })), 'reserved language code');
});
test('rank and front page settings', () => {
  has(run(root(story({ rank: 1.5 }))), 'rank');
  const count = (n) => root(null, { edit: editJson('content/front-page.json', (s) => { s.front_page_count = n; }) });
  has(run(count(9)), 'front_page_count');
  has(run(count(16)), 'front_page_count');
});
test('A24: lead override fails only for a story that never existed or a future date', () => {
  const over = (o, text = story(), ledger) => root(text, { ledger, edit: editJson('content/front-page.json', (s) => { s.lead_override = [{ told_at: T, ...o }]; }) });
  has(run(over({ date: '2026-12-20', slug: 'never' })), 'never existed');
  has(run(over({ date: '2026-12-22', slug: 'fixture-story' })), 'in the future');
  const notes = [];
  assert.deepEqual(run(over({ date: '2026-12-19', slug: 'fixture-story' }), { notes }), []);
  const w = story({ withdrawn: T, withdrawn_reason: 'x' });
  assert.deepEqual(run(over({ date: '2026-12-20', slug: 'fixture-story' }, w, [entry(story()), entry(w, { seq: 2, kind: 'Withdrawal' })]), { notes }), []);
  assert.equal(notes.length, 2);
});
test('A24: one fixed order and the override', () => {
  const src = (...names) => names.map((publisher) => ({ publisher }));
  const mk = (slug, o = {}) => ({ slug, published: '2026-12-20T09:00:00+07:00', sources: src('A'), ...o });
  const list = [mk('b'), mk('a'), mk('two', { sources: src('The Guardian', 'Guardian') }), mk('same', { sources: src(' Guardian', 'guardian ') }), mk('late', { published: '2026-12-20T10:00:00+07:00' }), mk('ranked', { rank: 1 })].sort(fixedOrder);
  assert.deepEqual(list.map((s) => s.slug), ['ranked', 'late', 'two', 'a', 'b', 'same']);
  const settings = { front_page_count: 10, lead_override: [{ date: '2026-12-20', slug: 'b' }] };
  assert.equal(frontPage(list, settings).lead.slug, 'b');
  assert.equal(frontPage(list.map((s) => (s.slug === 'b' ? { ...s, withdrawn: T } : s)), settings).lead.slug, 'ranked');
  assert.equal(frontPage([], settings).lead, null);
});

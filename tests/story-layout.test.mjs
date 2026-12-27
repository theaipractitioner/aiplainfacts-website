// Standfirst, credit line, "What happens next" and Lead Only sources (tests A2, A4, A28, A29).
// The Lead Only names here are invented; the real list is lead_only.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runChecks } from '../scripts/check-stories.mjs';
import { readApproved, Held } from '../scripts/convert-docx.mjs';
import { makeData, source, ict } from '../scripts/make-fixture.mjs';
import { strings } from '../src/lib/i18n.mjs';
import { creditNames, isLeadOnly, leadOnlyInText, leadOnlyInUrl } from '../src/lib/sources.mjs';
import { build, ok, headlines, now } from './build-helpers.mjs';

const LEAD = ['The Rumour', 'The Example Street Journal, Technology', 'TipSheet'];
const t = strings('en');
const errors = (over, leadOnly = LEAD) => {
  const dir = makeData(fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-')), [over], { leadOnly });
  return runChecks({ root: dir, baseLedger: {} });
};
const has = (errs, frag) => assert.ok(errs.some((e) => e.includes(frag)), `expected "${frag}" in:\n${errs.join('\n')}`);
const text = (body) => errors({ body });

test('A29: the credit line names each publisher once, in order', () => {
  const credit = (...names) => creditNames(t, names.map((n) => source(n)));
  assert.equal(credit('A'), 'A');
  assert.equal(credit('A', 'B'), 'A and B');
  assert.equal(credit('A', 'B', 'C'), 'A, B and C');
  assert.equal(credit('B', 'A', ' b '), 'B and A');
});

test('A29: Lead Only sources are caught wherever they are named or linked', () => {
  assert.deepEqual(errors({}), []);
  has(errors({ sources: [source('The Rumour')] }), 'no source is left');
  has(errors({ sources: [source('A'), source('the  rumour')] }), 'sources lists a Lead Only source');
  has(errors({ sources: [source('Example Street Journal')] }), 'sources lists a Lead Only source');
  has(errors({ sources: [source('A', { url: 'https://www.the-rumour.com/x' })] }), 'a source address');
  has(errors({ sources: [source('A', { title: 'As told to TipSheet' })] }), 'a source title');
  has(errors({ headline: 'FIXTURE: TipSheet says a test happened' }), 'headline');
  has(errors({ description: 'Example Street Journal says a test happened.' }), 'description');
  has(text('It was reported by the Rumour today.\n'), 'the body');
  has(text('See [this](https://tipsheet.example/a).\n'), 'a link in the body');
  assert.deepEqual(text('The company heard the rumour and an example in the street.\n'), []);
});
test('a withdrawn story that named a Lead Only source can still be withdrawn', () => {
  const w = { sources: [source('The Rumour')], withdrawn: ict(now) };
  assert.deepEqual(errors({ ...w, withdrawn_reason: 'Its source could not be checked.' }), []);
  has(errors({ ...w, withdrawn_reason: 'The Rumour was its only source.' }), 'withdrawn_reason');
});
test('Lead Only matching', () => {
  assert.ok(isLeadOnly('TIPSHEET', LEAD));
  assert.ok(!isLeadOnly('Tip', LEAD));
  assert.deepEqual(leadOnlyInText('Rumour has it; TipSheets differ.', LEAD), []);
  assert.deepEqual(leadOnlyInUrl('https://examplestreetjournal.com/a', LEAD), [LEAD[1]]);
  assert.deepEqual(leadOnlyInUrl('https://rumour.example.com/', LEAD), []);
});
test('lead_only.json holds names only', () => {
  has(errors({}, ['https://example.com/x']), 'names only');
  has(errors({}, [{ name: 'A' }]), 'names only');
  has(errors({}, ['A Name', 'A Name']), 'twice');
  has(errors({}, {}), 'must be a list');
});

test('A29: headings that explain importance fail, however they are written', () => {
  for (const h of ['## Why it matters', '### WHY IT MATTERS?', '## Key facts:', '## Background', '**Background**', 'Key facts\n---', '## [Background](https://example.com/)']) has(text(`Text.\n\n${h}\n\nMore.\n`), 'is not allowed');
  assert.deepEqual(text('Text.\n\n## Background checks at the firm\n\nMore.\n'), []);
});
test('A29: "What happens next" is optional, exact, once and last', () => {
  const next = '## What happens next\n\nExample Company says it starts on 6th January, 2027.\n';
  assert.deepEqual(text(`Text.\n\n${next}`), []);
  has(text(`Text.\n\n${next}\n## Another heading\n\nMore.\n`), 'must be the last heading');
  has(text(`Text.\n\n${next}\n${next}`), 'only once');
  has(text('Text.\n\n## What happens next\n'), 'no text under it');
  for (const h of ['## What Happens Next', '### What happens next', '## What happens next?', '**What happens next**']) has(text(`Text.\n\n${h}\n\nMore.\n`), 'must be written exactly');
});
test('A29: the standfirst is required, one line and plain; a headline is not a question', () => {
  has(errors({ description: '' }), 'missing description');
  has(errors({ description: undefined }), 'missing description');
  has(errors({ description: 'One.\nTwo.' }), 'one line');
  has(errors({ description: '# One.' }), 'heading marks');
  for (const end of ['?', '?"', '?’ ']) has(errors({ headline: `FIXTURE: is this a test story${end}` }), 'question mark');
});

test('A2, A28, A29: the built story and front pages', () => {
  const stories = [
    { slug: 'three', published: ict(now), description: 'A "quoted" test & a figure of $3.', sources: [source('A & B'), source('$& Co'), source('C'), source('a & b')], body: 'Text.\n\n## What happens next\n\n- C says the test starts on 6th January, 2027.\n- C says it ends on 7th January, 2027.\n' },
    { slug: 'one', headline: 'FIXTURE: an earlier test story', published: ict(now - 60e3) },
  ];
  const b = build('layout', (d) => makeData(d, stories, { leadOnly: LEAD }));
  ok(b.check());
  const three = b.read('stories/three/index.html');
  assert.match(three, /<p class="credit">Reported by <span class="names">A &(amp;|#38;) B, \$&(amp;|#38;) Co and C<\/span><\/p>/);
  assert.match(three, /<div class="next"><h2>What happens next<\/h2>/);
  const one = b.read('stories/one/index.html');
  assert.match(one, /Reported by <span class="names">Fixture Publisher<\/span>/);
  assert.doesNotMatch(one, /class="next"|What happens next/);
  const home = b.read('index.html');
  assert.equal(headlines(home)[0], 'three');
  assert.equal(home.split('class="standfirst"').length, 2);
  assert.doesNotMatch(home, /top story|Reported by/i);
  assert.doesNotMatch(b.read(`archive/${ict(now).slice(0, 10)}/index.html`), /standfirst|Reported by/);

  // The checks on the built pages catch each kind of mistake.
  const spoil = (p, from, to, want) => {
    const file = path.join(b.out, p);
    const good = fs.readFileSync(file, 'utf8');
    assert.ok(good.includes(from), from);
    fs.writeFileSync(file, good.replace(from, () => to));
    assert.match(b.check().stderr, want);
    fs.writeFileSync(file, good);
  };
  const story = 'stories/one/index.html';
  spoil(story, 'Fixture Publisher</span>', 'Someone Else</span>', /differs from the Sources list/);
  spoil(story, '<span class="names">', '<a href="/">x</a><span class="names">', /carry no link/);
  spoil(story, '<p class="standfirst">', '<p class="standfirst">Extra ', /differs from the description/);
  spoil(story, '<div class="body">', '<div class="body">Tim Parkin ', /names Tim Parkin/);
  spoil('index.html', '<article class="lead">', '<article class="lead"><p class="label">X</p>', /carries no label/);
  spoil('about/index.html', '<h1>', '<p class="standfirst">x</p><h1>', /nowhere else/);

  // A newer story takes the lead at the next build.
  const later = build('layout-later', (d) => makeData(d, [...stories, { slug: 'newest', headline: 'FIXTURE: the newest test story', published: ict(now + 60e3) }]));
  ok(later.check());
  assert.equal(headlines(later.read('index.html'))[0], 'newest');
});

// The approved DOCX as the converter reads it.
const li = (p, url) => `<li><a href="${url}">${p}: Title from ${p}</a> (2026-12-24)</li>`;
const docx = ({ body = '<p>Example Corp. said a test ran on Monday &amp; ended. It used 3 parts.</p><h1>A heading</h1><p>Second.</p><h2>What happens next</h2><p>A says it starts soon.</p>', sources = li('A', 'https://example.com/?a=1&amp;b=2') + li('The Rumour', 'https://example.com/r') } = {}) =>
  `<h1>Example Corp runs a test</h1>${body}<h2>Sources</h2><ul>${sources}</ul>`;
const read = (parts, opts) => readApproved(docx(parts), { leadOnly: LEAD, whatNext: t.what_next, ...opts });
const held = (fn, re) => assert.throws(fn, (e) => e instanceof Held && re.test(e.message));

test('A4, A29: the converter keeps the approved words and leaves Lead Only sources out', () => {
  const r = read();
  assert.deepEqual(r.sources, [{ publisher: 'A', title: 'Title from A', url: 'https://example.com/?a=1&b=2', date: '2026-12-24' }]);
  assert.equal(r.leftOut, 1);
  assert.equal(r.body, 'Example Corp. said a test ran on Monday & ended. It used 3 parts.\n\n## A heading\n\nSecond.\n\n## What happens next\n\nA says it starts soon.\n');
  assert.equal(read({}, { description: 'Supplied.' }).description, 'Supplied.');
});
test('F3: without a supplied standfirst, the first sentence is used as plain words', () => {
  assert.equal(read().description, 'Example Corp. said a test ran on Monday & ended.');
  assert.equal(read({ body: '<p><a href="https://example.com/">A firm</a> ran 2*3 <strong>tests</strong>. More.</p>' }).description, 'A firm ran 2*3 tests.');
});
test('The converter reads a Standfirst section, and holds an unclear one', () => {
  const end = (html, opts) => readApproved(docx() + html, { leadOnly: LEAD, whatNext: t.what_next, ...opts });
  const r = end('<h2>Standfirst</h2><p>Example Corp ran a <strong>test</strong> &amp; used 3 parts.</p>');
  assert.equal(r.description, 'Example Corp ran a test & used 3 parts.');
  assert.equal(r.body, read().body);
  assert.deepEqual(r.sources, read().sources);
  const top = read({ body: '<h2>Standfirst</h2><p>Up here.</p><h2>A heading</h2><p>Text.</p>' });
  assert.equal(top.description, 'Up here.');
  assert.equal(top.body, '## A heading\n\nText.\n');
  assert.equal(end('<h2>Standfirst</h2><p>Same.</p>', { description: 'Same.' }).description, 'Same.');
  assert.match(read().from, /no Standfirst section/);
  held(() => end('<h2>Standfirst</h2><p>One.</p>', { description: 'Two.' }), /differs/);
  held(() => end('<h2>Standfirst</h2>'), /exactly one paragraph/);
  held(() => end('<h2>Standfirst</h2><p>One.</p><p>Two.</p>'), /exactly one paragraph/);
  held(() => end('<h2>Standfirst</h2><ul><li>One.</li></ul>'), /exactly one paragraph/);
  held(() => end('<h2>Standfirst</h2><p>One.</p><h2>Standfirst</h2><p>One.</p>'), /more than one/);
  held(() => end('<p><strong>Standfirst</strong></p><p>One.</p>'), /not as a heading/);
  held(() => end('<p>Standfirst: One.</p>'), /not as a heading/);
  held(() => end('<h2>Standfirst</h2><p>The Rumour said so.</p>'), /names a Lead Only source/);
});
test('A29: the converter holds a story it cannot credit', () => {
  held(() => read({ sources: li('The Rumour', 'https://example.com/r') }), /every source is Lead Only/);
  held(() => read({ body: '<p>TipSheet said so.</p>' }), /names a Lead Only source/);
  held(() => read({ body: '' }), /no text/);
});

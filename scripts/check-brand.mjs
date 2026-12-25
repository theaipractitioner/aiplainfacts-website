// Brand checks on the source (spec 1.4 and 7.2, "Brand checks"). The built pages are checked in check-dist.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// The approved copies cited in specification v0.9, 1.4: the main book, and its addition. The record must agree with both.
const APPROVED = {
  main: {
    version: 'v1.3',
    sha256: 'fd732492e7cc3b8562baeb9ea2652c4e3993c9585d72c8d5b68da6da6f2715c7',
    artwork_list_sha256: '2166d72d7f765f2cd4dc60a838685704af214a67d0dd3ff9862a59b1e2ba0ece',
  },
  addition: {
    version: 'v1.4',
    sha256: 'ac83f00a299f28e7cf42d353aff8dc8285c1e7cce5eac1c4f0507f12c9e927cc',
    artwork_list_sha256: '467d6f528830dea8032761fe6db167bc5941a5df2a18f5c7217b390766aabd8a',
  },
};
const THEME = 'src/styles/tokens.css';
const NAMED = 'white|black|red|green|blue|gr[ae]y|silver|navy|teal|orange|yellow|purple|pink|brown|gold';
const FONTS = /IBM Plex|Segoe UI|Helvetica|Arial|Roboto|Menlo|Consolas|system-ui|sans-serif|monospace|-apple-system|BlinkMacSystemFont|Georgia|Times/i;

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
export const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export const loadRecord = (root = process.cwd()) => JSON.parse(fs.readFileSync(path.join(root, 'brand/brand-source.json'), 'utf8'));

export function checkRecord(root = process.cwd(), { indexable = process.env.AIPF_INDEXABLE === '1' } = {}) {
  const errors = [];
  const fail = (w, m) => errors.push(`${w}: ${m}`);
  let r;
  try { r = loadRecord(root); } catch { return ['brand/brand-source.json: missing or unreadable']; }
  const w = 'brand/brand-source.json';
  for (const [part, b] of [['main', r], ['addition', r.addition ?? {}]]) {
    if (!b.version || !/^[0-9a-f]{64}$/.test(b.sha256 ?? '')) fail(w, `must name a brand book version and hash (${part})`);
    if (!String(b.path ?? '').startsWith('Cowork OS/')) fail(w, `the book path must start at Cowork OS/ (${part})`);
    const list = path.join(root, String(b.artwork_list));
    if (!fs.existsSync(list) || sha256(list) !== b.artwork_list_sha256) fail(String(b.artwork_list), 'missing, or does not match the record');
    if (!indexable) continue;
    if (b.status !== 'APPROVED' || /draft/i.test(`${b.version} ${b.path}`)) fail(w, `names a draft or unapproved brand book, so the site cannot go public (${part})`);
    for (const [k, v] of Object.entries(APPROVED[part])) if (b[k] !== v) fail(w, `${k} does not match the approved brand book (${part})`);
  }
  const listFile = path.join(root, 'brand/SHA256SUMS.txt');
  if (!fs.existsSync(listFile)) return errors;
  const book = Object.fromEntries(fs.readFileSync(listFile, 'utf8').trim().split('\n').map((l) => [l.slice(66).trim(), l.slice(0, 64)]));
  for (const { source, file, sha256: want } of r.files ?? []) {
    if (book[source] !== want) fail(file, `recorded hash differs from the book's own list (${source})`);
    if (!fs.existsSync(path.join(root, file))) fail(file, 'listed in the brand record but missing');
    else if (sha256(path.join(root, file)) !== want) fail(file, 'does not match its approved hash');
  }
  const listed = new Set((r.files ?? []).map((x) => x.file));
  for (const dir of ['public/brand', 'src/fonts', 'src/assets'])
    for (const f of fs.existsSync(path.join(root, dir)) ? walk(path.join(root, dir)) : []) {
      const rel = path.relative(root, f);
      if (!listed.has(rel) && path.basename(f) !== '.DS_Store') fail(rel, 'is not listed in the brand record');
    }
  if (!listed.has('src/fonts/LICENSE.txt')) fail('src/fonts/LICENSE.txt', 'the font licence file is missing');
  return errors;
}

export function scanText(rel, raw) {
  const errors = [];
  const text = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  if (/(?<![&\w/])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i.test(text) || /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(/i.test(text)) errors.push(`${rel}: a colour value is written outside the theme file`);
  if (rel.endsWith('.css') && new RegExp(`[:\\s,](?:${NAMED})\\s*[;},]`, 'i').test(text)) errors.push(`${rel}: a named colour is written outside the theme file`);
  if (FONTS.test(text)) errors.push(`${rel}: a font-family name is written outside the theme file`);
  if (/\sstyle=|<style\b/.test(text)) errors.push(`${rel}: inline style`);
  return errors;
}

// Fixed words belong in the strings file: no literal text or alt/label wording in a template.
export function scanWords(rel, raw) {
  const tpl = raw.replace(/^---[\s\S]*?\n---/, '');
  const words = [...tpl.matchAll(/>([^<>{}]*[A-Za-z]{2,}[^<>{}]*)</g)].map((m) => m[1].trim()).filter((s) => !/=>|&&|\?|^\)|\(/.test(s));
  words.push(...[...tpl.matchAll(/\s(?:alt|title|aria-label)="([^"]*[A-Za-z][^"]*)"/g)].map((m) => m[1]));
  return words.map((s) => `${rel}: fixed words outside the strings file: "${s}"`);
}

export function checkSource(root = process.cwd()) {
  return walk(path.join(root, 'src')).filter((f) => /\.(css|astro)$/.test(f)).flatMap((f) => {
    const rel = path.relative(root, f);
    const raw = fs.readFileSync(f, 'utf8');
    return [...(rel === THEME ? [] : scanText(rel, raw)), ...(rel.endsWith('.astro') ? scanWords(rel, raw) : [])];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = [...checkRecord(), ...checkSource()];
  if (errors.length) {
    console.error(`\n${errors.length} brand check(s) failed:\n` + errors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  const r = loadRecord();
  console.log(`brand checks passed (${r.book} ${r.version} ${r.status} with ${r.addition.version} ${r.addition.status}, ${r.files.length} files)`);
}

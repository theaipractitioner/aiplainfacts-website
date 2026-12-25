// Source publishers: the credit line (spec 3.5, item 3) and the Lead Only rule (spec 3.2, 5.3).
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot, fill } from './i18n.mjs';

export const normPublisher = (s) => String(s ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');

// Each publisher once, in the order of the Sources list.
export function publisherNames(sources = []) {
  const seen = new Map();
  for (const { publisher } of sources) if (!seen.has(normPublisher(publisher))) seen.set(normPublisher(publisher), String(publisher).trim());
  return [...seen.values()];
}
// "A", "A and B", "A, B and C". The joining words come from the strings file.
export function creditNames(t, sources) {
  const names = publisherNames(sources);
  return names.length < 2 ? names.join('') : fill(t.names_last, { names: names.slice(0, -1).join(t.names_comma), last: names.at(-1) });
}

// lead_only.json: the names, and only the names, of the sources marked Lead Only in the editorial records.
export const loadLeadOnly = (root) => JSON.parse(fs.readFileSync(path.join(dataRoot(root), 'lead_only.json'), 'utf8'));

// A record may name a section as well ("Example Times, Tech"). The rule covers the publisher, so both forms count.
const forms = (name) => {
  const full = String(name).normalize('NFKC').trim().replace(/\s+/g, ' ');
  return [...new Set([full, full.split(',')[0].trim()])];
};
const noThe = (s) => s.replace(/^the /i, '');
const squash = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Is this publisher Lead Only? Capitals, spacing, a leading "The" and a section after a comma make no difference.
export function isLeadOnly(publisher, list) {
  const mine = forms(publisher).map((f) => noThe(normPublisher(f)));
  return list.some((name) => forms(name).some((f) => mine.includes(noThe(normPublisher(f)))));
}
// Lead Only names written in a piece of text. Capitals matter here, because "the information" is also ordinary English.
export function leadOnlyInText(text, list) {
  const clean = String(text ?? '').normalize('NFKC').replace(/\s+/g, ' ');
  return list.filter((name) => forms(name).some((f) => {
    const bare = noThe(f);
    const the = bare !== f;
    const words = bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const needsThe = the && !bare.includes(' '); // "Decoder" alone is a word; "Example Street Journal" is a name
    return new RegExp(`(?<![\\p{L}\\p{N}])${needsThe ? '[Tt]he ' : ''}${words}(?![\\p{L}\\p{N}])`, 'u').test(clean);
  }));
}
// Lead Only names that an address appears to belong to ("the-example.com" for "The Example").
export function leadOnlyInUrl(url, list) {
  let host;
  try { host = new URL(url).hostname; } catch { return []; }
  const labels = host.split('.').slice(0, -1).map(squash);
  return list.filter((name) => forms(name).some((f) => labels.includes(squash(f)) || (noThe(f).includes(' ') && labels.includes(squash(noThe(f))))));
}

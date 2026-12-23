// Converts an approved DOCX into a story file and its ledger entry (spec 5.2, steps 3 to 5).
// It writes no words of its own: headline, text and sources come from the DOCX only.
// If any of them is missing, it stops and the story is held (F3).
//
// UNVERIFIED: the layout of the approved DOCX comes from News Publications v0.19, which was not
// available when this was written. It expects: the first Title or Heading 1 is the headline; a
// heading called "Sources" starts a list of "Publisher: Title (source date)" items, each a link.
// Run it on the first real approved DOCX and adjust only the parser if the layout differs.
//
// Writes content/stories/<lang>/YYYY-MM-DD-slug.md and ledger/<lang>/<slug>.json (first entry, New).
// Corrections and withdrawals are made by hand from the new approved version (5.4, 5.5).
//
// Usage: node scripts/convert-docx.mjs <approved.docx> --release NRL-n --fingerprint <sha256>
//          --version "<Version Name>" --decided-at <ISO+07:00> --where "<place or places>"
//          [--lang en] [--description "<only if the approved version supplies one>"]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { contentHash } from '../src/lib/stories.mjs';
import { DEFAULT_LANG, dataRoot, enabledLanguages } from '../src/lib/i18n.mjs';

const args = process.argv.slice(2);
const file = args[0];
const opt = (n) => { const i = args.indexOf(`--${n}`); return i > -1 ? args[i + 1] : undefined; };
const hold = (why) => { console.error(`HELD: ${why}. Nothing written. Tell Wile E. Coyote.`); process.exit(2); };

if (!file || !fs.existsSync(file)) hold('approved DOCX not found');
for (const k of ['release', 'fingerprint', 'version', 'decided-at', 'where']) if (!opt(k)) hold(`missing --${k}`);

const lang = opt('lang') ?? DEFAULT_LANG;
if (!enabledLanguages().some((l) => l.code === lang)) hold(`the language ${lang} is not switched on`);

const buf = fs.readFileSync(file);
const docxSha = crypto.createHash('sha256').update(buf).digest('hex');
const { value: html } = await mammoth.convertToHtml({ buffer: buf }, { styleMap: ["p[style-name='Title'] => h1:fresh"] });

const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
if (!h1) hold('no headline (Title or Heading 1) in the approved DOCX');
const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
const headline = plain(h1[1]);

const rest = html.slice(h1.index + h1[0].length);
const srcHead = rest.match(/<h[1-6][^>]*>\s*Sources\s*<\/h[1-6]>/i);
if (!srcHead) hold('no Sources section in the approved DOCX');
const bodyHtml = rest.slice(0, srcHead.index);
const srcHtml = rest.slice(srcHead.index + srcHead[0].length);
if (!plain(bodyHtml)) hold('no text in the approved DOCX');

const sources = [];
for (const li of srcHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
  const url = li[1].match(/href="(https:[^"]+)"/)?.[1];
  const t = plain(li[1]).match(/^(.+?):\s*(.+?)(?:\s*\(([^)]+)\))?$/);
  if (!url || !t) hold(`cannot read source line: ${plain(li[1])}`);
  sources.push({ publisher: t[1].trim(), title: t[2].trim(), url, date: (t[3] || 'unknown').trim() });
}
if (!sources.length) hold('no sources in the approved DOCX');

const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });
// Sub-headings start at level 2, below the headline; their words are untouched.
const levels = [...bodyHtml.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
const shift = levels.length ? 2 - Math.min(...levels) : 0;
const body = td.turndown(bodyHtml.replace(/<(\/?)h([1-6])/g, (m, slash, n) => `<${slash}h${Math.min(Number(n) + shift, 6)}`)).trim() + '\n';
const description = opt('description') || (body.replace(/^#+\s.*$/gm, '').trim().match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0] ?? '').replace(/\s+/g, ' ').trim();
if (!description) hold('no description and no first sentence');

const slug = headline.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
const now = new Date();
const published = new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19) + '+07:00';
const q = (s) => JSON.stringify(s);
const text = [
  '---', `lang: ${lang}`, `slug: ${slug}`, `headline: ${q(headline)}`, `published: ${q(published)}`, `where: ${q(opt('where'))}`,
  `description: ${q(description)}`, `approval: ${q(opt('release'))}`, `version: ${q(opt('version'))}`, 'sources:',
  ...sources.flatMap((s) => [`  - publisher: ${q(s.publisher)}`, `    title: ${q(s.title)}`, `    url: ${q(s.url)}`, `    date: ${q(s.date)}`]),
  '---', body,
].join('\n');

const root = dataRoot();
const storyDir = path.join(root, 'content/stories', lang);
const ledgerDir = path.join(root, 'ledger', lang);
fs.mkdirSync(storyDir, { recursive: true });
fs.mkdirSync(ledgerDir, { recursive: true });
const ledgerFile = path.join(ledgerDir, `${slug}.json`);
if (fs.existsSync(ledgerFile) || fs.readdirSync(storyDir).some((f) => f.slice(11) === `${slug}.md`)) hold('that slug is already used; a slug is never reused');
const out = path.join(storyDir, `${published.slice(0, 10)}-${slug}.md`);
fs.writeFileSync(out, text);
fs.writeFileSync(ledgerFile, JSON.stringify([{
  lang, slug, seq: 1, release_id: opt('release'), approved_fingerprint: opt('fingerprint'), approved_docx_sha256: docxSha,
  content_sha256: contentHash(text), decided_at: opt('decided-at'), publisher: 'Claude Code', kind: 'New',
}], null, 2) + '\n');
console.log(`wrote ${path.relative(root, out)} and ${path.relative(root, ledgerFile)}. Check, then set published in the last commit before merge (npm run stamp).`);

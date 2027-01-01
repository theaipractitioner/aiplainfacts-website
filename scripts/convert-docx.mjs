// Converts an approved DOCX into a story file and its ledger entry (spec 5.2, steps 3 to 5).
// It writes no words of its own: headline, text and sources come from the DOCX only.
// If any of them is missing, it stops and the story is held (F3).
//
// UNVERIFIED: the layout of the approved DOCX comes from News Publications v0.19, which was not
// available when this was written. It expects: the first Title or Heading 1 is the headline; a
// heading called "Sources" starts a list of "Publisher: Title (source date)" items, each a link. A heading
// called "Standfirst", usually after the list, holds the standfirst as one paragraph; it is not story text.
// Run it on the first real approved DOCX and adjust only the parser if the layout differs.
//
// Lead Only sources are left out (spec 5.2, step 4). Bring lead_only.json into step with DB04 first, every time.
// A story with no other source, or whose text names a Lead Only source, is held.
//
// Writes content/stories/<lang>/YYYY-MM-DD-slug.md and ledger/<lang>/<slug>.json (first entry, New).
// Corrections and withdrawals are made by hand from the new approved version (5.4, 5.5).
//
// Usage: node scripts/convert-docx.mjs <approved.docx> --release NRL-n --fingerprint <sha256>
//          --version "<Version Name>" --decided-at <ISO+07:00> --where "<place or places>"
//          [--lang en] [--description "<only if the approved version supplies one>"]
//          [--image <file.webp or .jpg> --image-alt "<words>" --image-credit "<credit line>" --image-category 1-4 --image-record IMG-n]
//
// The image is the approved version's site source file, already cropped to 16:9 (spec v0.12, 5.2). It is copied byte for
// byte, so its SHA-256 stays the one in the manifest. Only while IMAGES is "1".
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { SITE } from '../src/lib/site.mjs';
import { contentHash, ISO_ICT } from '../src/lib/stories.mjs';
import { DEFAULT_LANG, dataRoot, enabledLanguages, strings } from '../src/lib/i18n.mjs';
import { IMAGE_FIELDS, IMAGE_FOLDER, imageFieldProblems, imageFileProblems, imagesOn, sha256 } from '../src/lib/images.mjs';
import { loadLeadOnly, isLeadOnly, leadOnlyInText } from '../src/lib/sources.mjs';

export class Held extends Error {}
const hold = (why) => { throw new Held(why); };
const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();

// Takes the "Standfirst" section out of the document, so it is never read as story text or as a source.
// Anything unclear holds the story: the wrong sentence under a headline would otherwise go unnoticed.
function takeStandfirst(html) {
  const heads = [...html.matchAll(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g)];
  const mine = heads.filter((h) => /^standfirst:?$/i.test(plain(h[2])));
  if (mine.length > 1) hold('more than one Standfirst section');
  if (!mine.length) {
    if (/<(p|li)[^>]*>(?:\s|<[^>]+>)*standfirst\b\s*(?::|<\/)/i.test(html)) hold('"Standfirst" is written as ordinary text, not as a heading');
    return { rest: html, supplied: undefined };
  }
  const start = mine[0].index;
  const from = start + mine[0][0].length;
  const end = heads.find((h) => h.index > start)?.index ?? html.length;
  const section = html.slice(from, end);
  const paras = [...section.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => plain(m[1].replace(/<br\s*\/?>/g, ' ')).replace(/\s+/g, ' ')).filter(Boolean);
  if (paras.length !== 1 || plain(section.replace(/<p[^>]*>[\s\S]*?<\/p>/g, ''))) hold('the Standfirst section must be exactly one paragraph');
  return { rest: html.slice(0, start) + html.slice(end), supplied: paras[0] };
}

// The approved DOCX, as HTML, becomes the parts of a story file. Nothing is reworded.
export function readApproved(html, { description, leadOnly = [], whatNext = '' } = {}) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  if (!h1) hold('no headline (Title or Heading 1) in the approved DOCX');
  const headline = plain(h1[1]);

  const { rest, supplied } = takeStandfirst(html.slice(h1.index + h1[0].length));
  if (supplied && description && description.trim() !== supplied) hold('--description differs from the Standfirst section in the approved DOCX');
  const srcHead = rest.match(/<h[1-6][^>]*>\s*Sources\s*<\/h[1-6]>/i);
  if (!srcHead) hold('no Sources section in the approved DOCX');
  const bodyHtml = rest.slice(0, srcHead.index);
  const srcHtml = rest.slice(srcHead.index + srcHead[0].length);
  if (!plain(bodyHtml)) hold('no text in the approved DOCX');

  const all = [];
  for (const li of srcHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
    const url = li[1].match(/href="(https:[^"]+)"/)?.[1].replace(/&amp;/g, '&');
    const t = plain(li[1]).match(/^(.+?):\s*(.+?)(?:\s*\(([^)]+)\))?$/);
    if (!url || !t) hold(`cannot read source line: ${plain(li[1])}`);
    all.push({ publisher: t[1].trim(), title: t[2].trim(), url, date: (t[3] || 'unknown').trim() });
  }
  if (!all.length) hold('no sources in the approved DOCX');
  const sources = all.filter((s) => !isLeadOnly(s.publisher, leadOnly));
  if (!sources.length) hold('every source is Lead Only, so no source is left to credit');

  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });
  // Sub-headings start at level 2, below the headline; their words are untouched.
  const levels = [...bodyHtml.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
  const shift = levels.length ? 2 - Math.min(...levels) : 0;
  const body = td.turndown(bodyHtml.replace(/<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/g, (m, n, attrs, text) => {
    const level = plain(text) === whatNext ? 2 : Math.min(Number(n) + shift, 6);
    return `<h${level}${attrs}>${text}</h${level}>`;
  })).trim() + '\n';

  // Without a supplied description, the standfirst is the first sentence of the approved text, as plain words.
  const firstPara = [...bodyHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => plain(m[1]).replace(/\s+/g, ' ')).find(Boolean) ?? '';
  const [first] = new Intl.Segmenter('en-GB', { granularity: 'sentence' }).segment(firstPara);
  const standfirst = (supplied || description || first?.segment || '').trim();
  if (!standfirst) hold('no description and no first sentence');
  const named = leadOnlyInText([headline, standfirst, body].join('\n'), leadOnly);
  if (named.length) hold(`the approved text names a Lead Only source (${named.join('; ')})`);
  return { headline, description: standfirst, sources, body, leftOut: all.length - sources.length, from: supplied ? 'the Standfirst section' : description ? '--description' : 'the first sentence of the text, because the document has no Standfirst section' };
}

// The five image fields and the file to copy, or null. Any fault holds the story: it can then be run with a house image.
export async function readImage(opt, { lang, slug, on, leadOnly = [] }) {
  const given = ['image', 'image-alt', 'image-credit', 'image-category', 'image-record'].map(opt);
  if (given.every((v) => v === undefined)) return null;
  if (!on) hold('story images are switched off (IMAGES is "0")');
  const [from, image_alt, image_credit, category, image_record] = given;
  if (!from || !fs.existsSync(from)) hold('image file not found (--image)');
  const fields = { image_file: `${IMAGE_FOLDER}/${lang}/${slug}${path.extname(from)}`, image_alt, image_credit, image_category: Number(category), image_record };
  const named = leadOnlyInText([image_alt, image_credit].join('\n'), leadOnly);
  const problems = [...imageFieldProblems({ slug, ...fields }, lang), ...(await imageFileProblems(from)), ...named.map((n) => `the image names a Lead Only source (${n})`)];
  if (problems.length) hold(problems.join('; '));
  return { fields, data: fs.readFileSync(from) };
}

async function main() {
  const args = process.argv.slice(2);
  const file = args[0];
  const opt = (n) => { const i = args.indexOf(`--${n}`); return i > -1 ? args[i + 1] : undefined; };
  if (!file || !fs.existsSync(file)) hold('approved DOCX not found');
  for (const k of ['release', 'fingerprint', 'version', 'decided-at', 'where']) if (!opt(k)) hold(`missing --${k}`);
  // published is the time Tim approved the story: the DB03 Decided At, to the second, and never the time of this run.
  const published = opt('decided-at');
  if (!ISO_ICT.test(published) || Number.isNaN(Date.parse(published))) hold('--decided-at must be the DB03 Decided At, such as 2026-12-27T15:16:00+07:00');
  if (Date.parse(published) > Date.now()) hold('--decided-at is in the future');
  const lang = opt('lang') ?? DEFAULT_LANG;
  if (!enabledLanguages().some((l) => l.code === lang)) hold(`the language ${lang} is not switched on`);

  const buf = fs.readFileSync(file);
  const docxSha = crypto.createHash('sha256').update(buf).digest('hex');
  const { value: html } = await mammoth.convertToHtml({ buffer: buf }, { styleMap: ["p[style-name='Title'] => h1:fresh"] });
  const { headline, description, sources, body, leftOut, from } = readApproved(html, { description: opt('description'), leadOnly: loadLeadOnly(), whatNext: strings(lang).what_next });

  const slug = headline.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
  const root = dataRoot();
  const image = await readImage(opt, { lang, slug, on: imagesOn(), leadOnly: loadLeadOnly() });
  const q = (s) => JSON.stringify(s);
  const text = [
    '---', `lang: ${lang}`, `slug: ${slug}`, `headline: ${q(headline)}`, `published: ${q(published)}`, `where: ${q(opt('where'))}`,
    `description: ${q(description)}`, `approval: ${q(opt('release'))}`, `version: ${q(opt('version'))}`,
    ...(image ? IMAGE_FIELDS.map((k) => `${k}: ${q(image.fields[k])}`) : []), 'sources:',
    ...sources.flatMap((s) => [`  - publisher: ${q(s.publisher)}`, `    title: ${q(s.title)}`, `    url: ${q(s.url)}`, `    date: ${q(s.date)}`]),
    '---', body,
  ].join('\n');

  const storyDir = path.join(root, 'content/stories', lang);
  const ledgerDir = path.join(root, 'ledger', lang);
  fs.mkdirSync(storyDir, { recursive: true });
  fs.mkdirSync(ledgerDir, { recursive: true });
  const ledgerFile = path.join(ledgerDir, `${slug}.json`);
  if (fs.existsSync(ledgerFile) || fs.readdirSync(storyDir).some((f) => f.slice(11) === `${slug}.md`)) hold('that slug is already used; a slug is never reused');
  const out = path.join(storyDir, `${published.slice(0, 10)}-${slug}.md`);
  fs.writeFileSync(out, text);
  if (image) {
    fs.mkdirSync(path.join(root, IMAGE_FOLDER, lang), { recursive: true });
    fs.writeFileSync(path.join(root, image.fields.image_file), image.data);
  }
  fs.writeFileSync(ledgerFile, JSON.stringify([{
    lang, slug, seq: 1, release_id: opt('release'), approved_fingerprint: opt('fingerprint'), approved_docx_sha256: docxSha,
    content_sha256: contentHash(text), ...(image && { image_sha256: sha256(image.data) }), decided_at: published, publisher: SITE.namedPublisher, kind: 'New',
  }], null, 2) + '\n');
  console.log(`wrote ${path.relative(root, out)} and ${path.relative(root, ledgerFile)}. published is the approval time, ${published}; it is never changed.`);
  console.log(`standfirst, from ${from}: ${description}`);
  if (image) console.log(`image: ${image.fields.image_file}, SHA-256 ${sha256(image.data)}; compare it with the manifest and the image record`);
  if (leftOut) console.log(`left out as Lead Only: ${leftOut} source(s)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((e) => {
    if (!(e instanceof Held)) throw e;
    console.error(`HELD: ${e.message}. Nothing written. Tell Wile E. Coyote.`);
    process.exit(2);
  });

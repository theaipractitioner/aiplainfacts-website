// Story images (spec v0.12, I2, I5 to I7, I10). One image per story, on the story page only, or none.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { dataRoot } from './i18n.mjs';
import { SETTINGS_FILE, imagesSetting } from './launch.mjs';

export const IMAGE_FIELDS = ['image_file', 'image_alt', 'image_credit', 'image_category', 'image_record'];
export const HOUSE = 4;
export const HOUSE_CREDIT = 'Illustration: AI Plain Facts';
export const COPIES = [{ width: 1200, height: 675 }, { width: 600, height: 338 }];
export const COPY_LIMIT = 80 * 1024;
export const IMAGE_FOLDER = 'content/story-images';
const MAX_WIDTH = 1600; // the public repository never holds the full master
const QUALITY = 78; // spec I7: WebP at 75 to 80
const TYPES = { webp: 'webp', jpg: 'jpeg' };

export const imageFields = (fm) => IMAGE_FIELDS.filter((k) => fm?.[k] !== undefined && fm[k] !== null);
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

// Shown only while IMAGES is "1". Fixture content carries its own copy of the settings; the live build never uses fixtures.
export function imagesOn(root) {
  try { return imagesSetting(fs.readFileSync(path.join(dataRoot(root), SETTINGS_FILE), 'utf8')) === '1'; } catch { return false; }
}

// A credit line is plain text, with [words](https://address) links for Wikimedia Commons. Brackets in an address are written %28 and %29.
const LINK = /\[([^[\]]+)\]\((https:\/\/[^\s()]+)\)/g;
export function creditParts(credit) {
  const out = [];
  let at = 0;
  for (const m of credit.matchAll(LINK)) {
    if (m.index > at) out.push({ text: credit.slice(at, m.index) });
    out.push({ text: m[1], href: m[2] });
    at = m.index + m[0].length;
  }
  if (at < credit.length) out.push({ text: credit.slice(at) });
  return out;
}

// Public domain, CC0 and CC BY only, each with its version where it has one.
function licenceProblem({ text, href }) {
  const by = href.match(/^https:\/\/creativecommons\.org\/licenses\/([a-z-]+)\/(\d\.\d)\//);
  if (by) return by[1] !== 'by' ? 'the licence must be public domain, CC0 or CC BY' : text.includes(by[2]) ? null : `the licence must be named with its version (${by[2]})`;
  return /^https:\/\/(creativecommons\.org\/publicdomain\/|commons\.wikimedia\.org\/wiki\/Template:PD)/.test(href) ? null : 'the second link must be the licence';
}
function creditProblem(category, credit) {
  const links = creditParts(credit).filter((p) => p.href);
  if (category !== 2 && /\]\(|https?:/.test(credit)) return 'only a category 2 credit carries links';
  if (category === 1) return /^Image: \S/.test(credit) ? null : 'a category 1 credit must read "Image: [Company]"';
  if (category === 3) return /^Illustrative image: \S.* \/ (Unsplash|Pexels)$/.test(credit) ? null : 'a category 3 credit must read "Illustrative image: [Photographer] / Unsplash" (or / Pexels)';
  if (category === HOUSE) return credit === HOUSE_CREDIT ? null : `a category 4 credit must read "${HOUSE_CREDIT}"`;
  if (!/^Image: \[/.test(credit)) return 'a category 2 credit must begin "Image:" and the linked title';
  if (!/\. Resized( and cropped)?\.$/.test(credit)) return 'a category 2 credit must end "Resized." or "Resized and cropped."';
  if (links.length !== 2) return 'a category 2 credit must link the title and the licence, and nothing else';
  if (!links[0].href.startsWith('https://commons.wikimedia.org/wiki/File:')) return 'the title must link to the file page on Wikimedia Commons';
  if (!/^Image: \[[^[\]]+\]\([^()]+\), [^[\]]*\S, \[[^[\]]+\]\([^()]+\)\. Resized( and cropped)?\.$/.test(credit)) return 'a category 2 credit must read "Image: [Title], [Author], [licence and version, linked]. Resized."';
  return licenceProblem(links[1]);
}

const oneLine = (v) => typeof v === 'string' && v.trim() === v && v !== '' && !/[\r\n]/.test(v);

// What is wrong with the five fields of one story. The image file itself is checked by imageFileProblems.
export function imageFieldProblems(fm, folder) {
  const given = imageFields(fm);
  if (!given.length) return [];
  const out = IMAGE_FIELDS.filter((k) => !given.includes(k)).map((k) => `missing ${k}: the five image fields are all present or all absent`);
  const { image_file: file, image_alt: alt, image_credit: credit, image_category: category, image_record: record } = fm;
  if (given.includes('image_file') && !Object.keys(TYPES).some((ext) => file === `${IMAGE_FOLDER}/${folder}/${fm.slug}.${ext}`)) out.push(`image_file must be ${IMAGE_FOLDER}/${folder}/${fm.slug}.webp or .jpg`);
  if (given.includes('image_alt')) {
    if (!oneLine(alt)) out.push('image_alt must be one line of plain words, and not empty');
    else if (alt.length > 150) out.push('image_alt must be at most 150 characters');
    else if (/^(an? |the )?image of\b/i.test(alt)) out.push('image_alt must not begin "Image of"');
  }
  const known = [1, 2, 3, HOUSE].includes(category);
  if (given.includes('image_category') && !known) out.push('image_category must be 1, 2, 3 or 4');
  if (given.includes('image_credit')) {
    const problem = !oneLine(credit) ? 'must be one line, and not empty' : known ? creditProblem(category, credit) : null;
    if (problem) out.push(`image_credit: ${problem}`);
  }
  if (given.includes('image_record') && !/^IMG-[1-9]\d*$/.test(record)) out.push('image_record must be a Story Images record ID such as IMG-12');
  return out;
}

// The site source file: already cropped to 16:9, large enough for the 1200 px copy, and never the master.
export async function imageFileProblems(file) {
  if (!fs.existsSync(file)) return ['the image file is missing'];
  let m;
  try { m = await sharp(fs.readFileSync(file)).metadata(); } catch { return ['the image file cannot be read']; }
  const out = [];
  const want = TYPES[path.extname(file).slice(1)];
  if (m.format !== want) out.push(`the image file is ${m.format}, not ${want} as its name says`);
  if (m.pages > 1) out.push('the image file must not be animated');
  if ((m.orientation ?? 1) !== 1) out.push('the image file must be saved the right way up, with no orientation mark');
  if (Math.abs((m.width * 9) / 16 - m.height) >= 1) out.push(`the image file must be 16:9 (it is ${m.width} x ${m.height})`);
  if (m.width > MAX_WIDTH) out.push(`the image file must be at most ${MAX_WIDTH} px wide (it is ${m.width})`);
  if (m.width < COPIES[0].width) out.push(`the image file must be at least ${COPIES[0].width} px wide (it is ${m.width})`);
  return out;
}

// One WebP copy. sharp writes no metadata unless it is asked to, so EXIF, location and the rest are left behind.
export const makeCopy = (file, { width, height }) => sharp(file).resize(width, height, { fit: 'cover' }).webp({ quality: QUALITY }).toBuffer();

// What the page shows, or null. The address holds the start of the file's hash, so a replaced image has a new address.
export function storyImage(code, story, root) {
  if (!story.image_file || story.withdrawn || !imagesOn(root)) return null;
  const file = path.join(dataRoot(root), story.image_file);
  const hash = sha256(fs.readFileSync(file)).slice(0, 10);
  const copies = COPIES.map((c) => ({ ...c, name: `${story.slug}-${hash}-${c.width}`, url: `/story-images/${code}/${story.slug}-${hash}-${c.width}.webp` }));
  return { file, copies, src: copies[0].url, srcset: copies.map((c) => `${c.url} ${c.width}w`).join(', '), ...COPIES[0], alt: story.image_alt, credit: story.image_credit };
}

// The image a story's ledger says it has: a SHA-256, or null for none (spec I10). New approves it, and so does a correction
// made before launch, which approves a whole new version. After launch it changes only through an Image entry.
export function ledgerImage(entries) {
  let now = null;
  for (const e of entries ?? []) {
    if (e?.kind === 'New' || (e?.kind === 'Correction' && e.before_launch === true)) now = e.image_sha256 ?? null;
    if (e?.kind === 'Image') now = e.image_sha256_after ?? null;
  }
  return now;
}
export const RIGHTS = 'rights query';

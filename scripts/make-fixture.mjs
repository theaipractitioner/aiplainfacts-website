// Writes clearly marked FIXTURE content to a separate data folder for previews and tests.
// Never used on the live site: check-stories fails an indexable build that uses AIPF_DATA_DIR.
//   npm run build:fixture                           four stories: live (three publishers, "What happens next"), corrected, withdrawn, longest headline (with a plain placeholder image)
//   node scripts/make-fixture.mjs --stories 30      a busy day
//   node scripts/make-fixture.mjs --before-launch   an ordinary story, one corrected and one withdrawn before launch (A31)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { contentHash } from '../src/lib/stories.mjs';
import { SITE } from '../src/lib/site.mjs';
import { SETTINGS_FILE } from '../src/lib/launch.mjs';
import { IMAGE_FOLDER, sha256 } from '../src/lib/images.mjs';

const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const ict = (ms) => new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 19) + '+07:00';
const BODY = '## A heading\n\nNothing here has been approved by anyone. This is [a test link](https://example.com/).\n';

export function storyFile(over = {}, body) {
  const description = `This is a test story used to check the site (${over.slug ?? 'fixture-story'}). It is not real news.`;
  const fm = {
    lang: 'en', slug: 'fixture-story', headline: 'FIXTURE: this is a test story, not real news', published: ict(Date.now() - 3600e3), where: 'Worldwide',
    description, approval: 'NRL-0', version: 'Fixture v1',
    sources: [{ publisher: 'Fixture Publisher', title: 'Fixture source', url: 'https://example.com/fixture', date: 'unknown' }],
    ...over,
  };
  return `---\n${Object.entries(fm).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n${body ?? `${description}\n\n${BODY}`}`;
}
export function ledgerEntry(text, over = {}) {
  const get = (k) => text.match(new RegExp(`^${k}: "([^"]*)"`, 'm'))?.[1];
  return {
    lang: get('lang'), slug: get('slug'), seq: 1, release_id: 'NRL-0', approved_fingerprint: h('fp'), approved_docx_sha256: h('docx'),
    content_sha256: contentHash(text), decided_at: get('published'), publisher: SITE.namedPublisher, kind: 'New', ...over,
  };
}

// Copies the real settings, strings and pages, then writes the given stories.
export const source = (publisher, over = {}) => ({ publisher, title: `Source from ${publisher}`, url: 'https://example.com/fixture', date: 'unknown', ...over });
// The launch settings are written closed, whatever the real file says, so the tests mean the same after launch.
export const closedSettings = () => fs.readFileSync(SETTINGS_FILE, 'utf8').replace(/,\s*"LAUNCHED_AT"\s*:\s*"[^"]*"/, '').replace(/"LAUNCHED"\s*:\s*"[01]"/, '"LAUNCHED": "0"').replace(/"IMAGES"\s*:\s*"[01]"/, '"IMAGES": "0"');
export const withImages = (text) => text.replace('"IMAGES": "0"', '"IMAGES": "1"');
// A plain coloured rectangle for tests: not a photograph, not a house image, and nobody else's work.
export const placeholder = (width = 1600, height = 900, { noise = 0, type = 'webp' } = {}) => {
  const image = sharp({ create: { width, height, channels: 3, background: 'gray', ...(noise && { noise: { type: 'gaussian', mean: 128, sigma: noise } }) } });
  return (type === 'webp' ? image.webp({ quality: 90 }) : image.jpeg({ quality: 90 })).toBuffer();
};
export const CREDITS = {
  1: 'Image: Fixture Company',
  2: 'Image: [Fixture title](https://commons.wikimedia.org/wiki/File:Fixture.jpg), Fixture Author, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Resized.',
  3: 'Illustrative image: Fixture Photographer / Unsplash',
  4: 'Illustration: AI Plain Facts',
};
// The image fields of a fixture story, with its file. Any field can be replaced, or left out with undefined.
export const fixtureImage = (data, { category = 3, type = 'webp', ...over } = {}) => ({ data, type, fields: { image_alt: 'A plain grey test rectangle', image_credit: CREDITS[category], image_category: category, image_record: 'IMG-1', ...over } });
export function makeData(dir, stories = [], { settings, leadOnly, images = false } = {}) {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const p of ['languages.json', 'lead_only.json', 'i18n', 'content/pages', 'content/front-page.json']) fs.cpSync(p, path.join(dir, p), { recursive: true });
  fs.writeFileSync(path.join(dir, SETTINGS_FILE), images ? withImages(closedSettings()) : closedSettings());
  if (leadOnly) fs.writeFileSync(path.join(dir, 'lead_only.json'), JSON.stringify(leadOnly));
  if (settings) fs.writeFileSync(path.join(dir, 'content/front-page.json'), JSON.stringify(settings));
  for (const s of stories) addStory(dir, s);
  return dir;
}
// beforeLaunch: 'Correction' or 'Withdrawal' adds that entry with before_launch true.
export function addStory(dir, over = {}) {
  const { body, beforeLaunch, image, ...fm } = over;
  if (image) {
    const file = `${IMAGE_FOLDER}/${fm.lang ?? 'en'}/${fm.slug ?? 'fixture-story'}.${image.type}`;
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), image.data);
    Object.assign(fm, { image_file: file, ...image.fields });
  }
  const text = storyFile(fm, body);
  const e = ledgerEntry(text);
  const picture = image && { image_sha256: sha256(image.data) };
  const entries = [{ ...e, ...picture }];
  if (beforeLaunch) entries.push({ ...e, seq: 2, kind: beforeLaunch, before_launch: true, decided_at: fm.withdrawn ?? e.decided_at, ...(beforeLaunch === 'Correction' && picture) });
  if (fm.updated) entries.push({ ...e, seq: entries.length + 1, kind: 'Correction' });
  if (fm.withdrawn && beforeLaunch !== 'Withdrawal') entries.push({ ...e, seq: entries.length + 1, kind: 'Withdrawal' });
  fs.mkdirSync(path.join(dir, 'content/stories', e.lang), { recursive: true });
  fs.mkdirSync(path.join(dir, 'ledger', e.lang), { recursive: true });
  fs.writeFileSync(path.join(dir, 'content/stories', e.lang, `${text.match(/^published: "(.{10})/m)[1]}-${e.slug}.md`), text);
  fs.writeFileSync(path.join(dir, 'ledger', e.lang, `${e.slug}.json`), JSON.stringify(entries, null, 2));
}

export function busyDay(n, at = Date.now()) {
  return Array.from({ length: n }, (_, i) => ({ slug: `fixture-${String(i + 1).padStart(3, '0')}`, headline: `FIXTURE: test story number ${i + 1}, not real news`, published: ict(at) }));
}

// Three stories merged before launch, approved two days apart (tests A30 and A31): one ordinary, one corrected, one withdrawn.
export const beforeLaunchDay = (now = Date.now()) => [
  { slug: 'fixture-ordinary', headline: 'FIXTURE: an ordinary test story merged before launch', published: ict(now - 5 * 86400e3) },
  { slug: 'fixture-corrected-early', headline: 'FIXTURE: a test story corrected before launch', published: ict(now - 3 * 86400e3), beforeLaunch: 'Correction' },
  { slug: 'fixture-withdrawn-early', headline: 'FIXTURE: a test story withdrawn before launch', published: ict(now - 86400e3), withdrawn: ict(now - 3600e3), withdrawn_reason: 'Test reason: nobody ever saw this fixture.', beforeLaunch: 'Withdrawal' },
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--stories');
  const now = Date.now();
  const long = 'FIXTURE: the longest headline allowed, one hundred and ten characters, wraps on a small phone without overflow';
  const stories = process.argv.includes('--before-launch') ? beforeLaunchDay(now) : i > -1 ? busyDay(Number(process.argv[i + 1]), now) : [
    { slug: 'fixture-live', published: ict(now - 60e3), sources: ['Fixture Publisher A', 'Fixture Publisher B', 'Fixture Publisher C'].map((p) => source(p)),
      description: 'This is a test story, not real news. Fixture Company said it will release a test update, and gave a sample figure of 3 changes.',
      body: `This is a test story, not real news. Nothing here has been approved by anyone.\n\n## A heading\n\nThis is [a test link](https://example.com/) in a second paragraph.\n\n## What happens next\n\nFixture Company says the test update starts on 6th January, 2027.\n\nFixture Publisher B says a second test step will follow on a date it has not yet given.\n` },
    { slug: 'fixture-longest-headline', headline: long, image: fixtureImage(await placeholder()), published: ict(now - 120e3), where: 'Cambodia', sources: [{ publisher: 'Fixture Publisher With A Long Name', title: 'A very long source title that has to wrap onto several lines, with Averyveryverylongunbrokenwordthatmustnotoverflowthepage', url: 'https://example.com/long', date: '2026-12-22' }] },
    { slug: 'fixture-corrected', headline: 'FIXTURE: a test story that was corrected', sources: [source('Fixture Publisher A'), source('Fixture Publisher B')], published: ict(now - 26 * 3600e3), updated: ict(now - 1800e3), correction: 'Test correction: the first version gave the wrong test figure. The figure has been changed.' },
    { slug: 'fixture-withdrawn', headline: 'FIXTURE: a test story that was withdrawn', published: ict(now - 25 * 3600e3), withdrawn: ict(now - 900e3), withdrawn_reason: 'Test reason: this fixture shows how a withdrawn story looks.' },
  ];
  makeData('.fixture', stories, { images: true });
  console.log(`${stories.length} fixture stories written to .fixture/`);
}

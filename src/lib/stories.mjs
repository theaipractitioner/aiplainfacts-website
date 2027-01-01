import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import YAML from 'yaml';
import { dataRoot, enabledLanguages } from './i18n.mjs';
import { publisherNames } from './sources.mjs';
import { neverPublic } from './launch.mjs';
import { IMAGE_FIELDS } from './images.mjs';

export const ISO_ICT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/;

export function splitFrontMatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  return { fm: YAML.parse(m[1], { schema: 'core' }) ?? {}, body: m[2] };
}

// SHA-256 of the whole story file with only the published, updated, rank and five image lines of the
// front matter left out (spec 3.3; v0.12, I10). The image has its own hash in the ledger. A body line that starts "published:" still counts.
export function contentHash(raw) {
  return crypto.createHash('sha256').update(withoutLines(raw, ['published', 'updated', 'rank', ...IMAGE_FIELDS])).digest('hex');
}
// The file without the front matter lines that start with one of these field names.
export function withoutLines(raw, fields) {
  let fences = 0;
  return raw.split('\n').filter((l) => {
    if (fences < 2 && /^---\r?$/.test(l)) fences += 1;
    return !(fences === 1 && fields.some((k) => l.startsWith(`${k}:`)));
  }).join('\n');
}

const subfolders = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : []);
const filesOf = (dir, ext) => fs.readdirSync(dir).filter((f) => f.endsWith(ext)).sort();

// Every story file under every language folder, valid or not. `folder` is the language folder.
export function loadStories(root = process.cwd()) {
  const dir = path.join(dataRoot(root), 'content/stories');
  return subfolders(dir).flatMap((folder) =>
    filesOf(path.join(dir, folder), '.md').map((file) => {
      const raw = fs.readFileSync(path.join(dir, folder, file), 'utf8');
      const parts = splitFrontMatter(raw);
      return { folder, file, raw, fm: parts?.fm ?? null, body: parts?.body ?? '', hash: contentHash(raw) };
    }),
  );
}
// Story files must sit in a language folder; anything else is reported by the checks.
export function strayStoryFiles(root = process.cwd()) {
  const dir = path.join(dataRoot(root), 'content/stories');
  return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name) : [];
}

// { "en/slug": [entries] }, one file per story and language.
export function loadLedger(root = process.cwd()) {
  const dir = path.join(dataRoot(root), 'ledger');
  const out = {};
  for (const folder of subfolders(dir))
    for (const f of filesOf(path.join(dir, folder), '.json')) out[`${folder}/${f.slice(0, -5)}`] = JSON.parse(fs.readFileSync(path.join(dir, folder, f), 'utf8'));
  return out;
}

// A story stamped at its merge under v0.10, not yet given back the date Tim approved it (spec v0.11, N4).
export const approvedAt = (entries) => (Array.isArray(entries) ? entries.find((e) => e?.kind === 'New')?.decided_at : undefined);
export const awaitsRepair = (story, ledger) => {
  const at = approvedAt(ledger[`${story.folder}/${story.fm?.slug}`]);
  return at !== undefined && story.fm.published !== at;
};

export const loadFrontPage = (root = process.cwd()) => JSON.parse(fs.readFileSync(path.join(dataRoot(root), 'content/front-page.json'), 'utf8'));

export const dayOf = (iso) => iso.slice(0, 10); // stored times are already ICT
export const ictDay = (ms) => new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);

export const publisherCount = (s) => publisherNames(s.sources).length;

// The one fixed order (spec 5.8): rank, newest published, number of source publishers, slug.
export function fixedOrder(a, b) {
  return (
    (b.rank ?? 0) - (a.rank ?? 0) ||
    Date.parse(b.published) - Date.parse(a.published) ||
    publisherCount(b) - publisherCount(a) ||
    (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)
  );
}

// Stories of one language, days newest first, each day in the fixed order.
// Every page, list and sitemap is built from this, so a story withdrawn before launch appears nowhere (spec 5.5).
export function publishedStories(code, root = process.cwd()) {
  const ledger = loadLedger(root);
  return loadStories(root)
    .filter((s) => s.fm && s.folder === code && !neverPublic(ledger[`${code}/${s.fm.slug}`]))
    .map((s) => ({ ...s.fm, body: s.body }))
    .sort((a, b) => (dayOf(a.published) === dayOf(b.published) ? fixedOrder(a, b) : dayOf(a.published) < dayOf(b.published) ? 1 : -1));
}

export function byDay(stories) {
  const days = new Map();
  for (const s of stories) days.set(dayOf(s.published), [...(days.get(dayOf(s.published)) ?? []), s]);
  return [...days].map(([day, items]) => ({ day, items }));
}

// The lead, the list and the latest day (spec 3.9, 5.8). An override that cannot apply is ignored and noted.
export function frontPage(stories, settings) {
  const live = stories.filter((s) => !s.withdrawn);
  const latestDay = live.length ? dayOf(live[0].published) : null;
  const notes = [];
  let ordered = live;
  for (const o of settings.lead_override ?? []) {
    const story = live.find((s) => s.slug === o.slug);
    if (o.date === latestDay && story && dayOf(story.published) === latestDay) ordered = [story, ...ordered.filter((s) => s !== story)];
    else notes.push(`lead override for ${o.date} (${o.slug}) is ignored: ${o.date !== latestDay ? 'not the latest day' : !story ? 'the story is withdrawn or not in English' : 'the story is from a different day'}`);
  }
  const shown = ordered.slice(0, settings.front_page_count);
  return { latestDay, lead: shown[0] ?? null, rest: shown.slice(1), notes };
}

export const allEnabledStories = (root) => enabledLanguages(root).flatMap((l) => publishedStories(l.code, root).map((s) => ({ ...s, code: l.code })));

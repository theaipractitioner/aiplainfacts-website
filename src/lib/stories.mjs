import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import YAML from 'yaml';

export const ISO_ICT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/;

export function contentDir(root = process.cwd()) {
  return path.resolve(root, process.env.AIPF_CONTENT_DIR || 'content/stories');
}
export function ledgerPath(root = process.cwd()) {
  return path.resolve(root, process.env.AIPF_LEDGER || 'approvals.json');
}

export function splitFrontMatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  return { fm: YAML.parse(m[1], { schema: 'core' }) ?? {}, body: m[2] };
}

// SHA-256 of the whole story file with only the published and updated lines left out (spec 3.3).
export function contentHash(raw) {
  const kept = raw
    .split('\n')
    .filter((l) => !/^(published|updated):/.test(l))
    .join('\n');
  return crypto.createHash('sha256').update(kept).digest('hex');
}

export function loadStories(root = process.cwd()) {
  const dir = contentDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((file) => {
      const raw = fs.readFileSync(path.join(dir, file), 'utf8');
      const parts = splitFrontMatter(raw);
      return { file, raw, fm: parts?.fm ?? null, body: parts?.body ?? '', hash: contentHash(raw) };
    });
}

export function loadLedger(root = process.cwd()) {
  const p = ledgerPath(root);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : [];
}

// Valid, publishable stories for the site (checks have already passed by the time pages build).
export function publishedStories(root = process.cwd()) {
  return loadStories(root)
    .filter((s) => s.fm)
    .map((s) => ({ ...s.fm, body: s.body }))
    .sort((a, b) => (a.published < b.published ? 1 : -1));
}

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

// Dates are shown in ICT, taken from the story file's own string, never from a clock.
export function formatIct(iso) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}, ${m[4]}:${m[5]} ICT`;
}
export function monthLabel(iso) {
  const m = iso.match(/^(\d{4})-(\d{2})/);
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
export function storyUrl(slug) {
  return `/stories/${slug}/`;
}

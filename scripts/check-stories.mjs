// Build-time checks (spec 7.2). Every check is an invariant: none depends on a count.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SITE, INDEXABLE } from '../src/lib/site.mjs';
import { loadStories, loadLedger, ISO_ICT } from '../src/lib/stories.mjs';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX64 = /^[0-9a-f]{64}$/;
const RELEASE = /^NRL-\d+$/;
const MONTH = '(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';
const DATE_IN_HEADLINE = [
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/,
  /\b\d{1,2}:\d{2}\b/,
  new RegExp(`\\b${MONTH}\\.? \\d{1,2}\\b`, 'i'),
  new RegExp(`\\b\\d{1,2}(st|nd|rd|th)? ${MONTH}\\b`, 'i'),
];
const REQUIRED = ['slug', 'headline', 'published', 'where', 'description', 'sources', 'approval', 'version'];

export function runChecks({ root = process.cwd(), now = Date.now(), baseLedger = null, baseKnown = true } = {}) {
  const errors = [];
  const fail = (where, msg) => errors.push(`${where}: ${msg}`);
  const stories = loadStories(root);
  const ledger = loadLedger(root);
  const seenSlugs = new Set();

  if (!Array.isArray(ledger)) fail('approvals.json', 'must be a list');

  for (const st of stories) {
    const where = st.file;
    if (!st.fm) { fail(where, 'no front matter'); continue; }
    const f = st.fm;
    for (const k of REQUIRED) if (f[k] === undefined || f[k] === null || f[k] === '') fail(where, `missing ${k}`);

    if (!/^\d{4}-\d{2}-\d{2}-/.test(st.file) || st.file !== `${String(f.published || '').slice(0, 10)}-${f.slug}.md`)
      fail(where, 'file name must be YYYY-MM-DD-slug.md matching published date and slug');
    if (f.slug) {
      if (!SLUG.test(f.slug)) fail(where, 'slug must be lower case letters, digits and hyphens');
      if (seenSlugs.has(f.slug)) fail(where, 'duplicate slug');
      seenSlugs.add(f.slug);
    }
    if (typeof f.headline === 'string') {
      if (f.headline.length < 10 || f.headline.length > 110) fail(where, 'headline must be 10 to 110 characters');
      if (DATE_IN_HEADLINE.some((r) => r.test(f.headline))) fail(where, 'headline must not contain a date or time');
    }
    for (const k of ['published', 'updated', 'withdrawn']) {
      if (f[k] === undefined) continue;
      if (typeof f[k] !== 'string' || !ISO_ICT.test(f[k]) || Number.isNaN(Date.parse(f[k]))) fail(where, `${k} must be ISO 8601 with ${SITE.utcOffset}`);
    }
    if (typeof f.published === 'string' && Date.parse(f.published) > now) fail(where, 'published is in the future');
    if (f.updated && Date.parse(f.updated) > now) fail(where, 'updated is in the future');
    if (f.updated && f.published && Date.parse(f.updated) < Date.parse(f.published)) fail(where, 'updated is earlier than published');
    if (f.withdrawn && f.published && Date.parse(f.withdrawn) < Date.parse(f.published)) fail(where, 'withdrawn is earlier than published');
    if (f.updated && !f.correction) fail(where, 'updated requires a correction note');
    if (f.correction && !f.updated) fail(where, 'correction requires updated');
    if (f.withdrawn && !f.withdrawn_reason) fail(where, 'withdrawn requires withdrawn_reason');
    if (f.withdrawn_reason && !f.withdrawn) fail(where, 'withdrawn_reason requires withdrawn');
    if (f.edition_label) fail(where, `edition_label "${f.edition_label}": such items are not published here`);
    if ('draft' in f || /^\s*(\[DRAFT\]|DRAFT:)/im.test(st.body)) fail(where, 'draft marker present');
    if (f.approval && !RELEASE.test(f.approval)) fail(where, 'approval must be a DB03 Release ID such as NRL-12');

    if (!Array.isArray(f.sources) || f.sources.length < 1) fail(where, 'at least one source is required');
    else
      f.sources.forEach((s, i) => {
        for (const k of ['publisher', 'title', 'url', 'date']) if (!s?.[k]) fail(where, `source ${i + 1} missing ${k}`);
        if (s?.url && !/^https:\/\/[^\s]+$/.test(s.url)) fail(where, `source ${i + 1} url must be https`);
      });

    // Story body: headings, paragraphs and links only.
    const bodyNoCode = st.body.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
    if (/<\/?[a-zA-Z!][^>]*>/.test(bodyNoCode)) fail(where, 'raw HTML is not allowed in a story body');
    if (/^#\s/m.test(bodyNoCode)) fail(where, 'body must not contain an h1 (the headline is the only h1)');
    for (const m of bodyNoCode.matchAll(/!\[([^\]]*)\]\(/g)) if (!m[1].trim()) fail(where, 'image without alt text');
    if (!st.body.trim()) fail(where, 'empty body');

    // Ledger agreement (spec 3.3).
    const entries = ledger.filter((e) => e.slug === f.slug);
    const latest = entries[entries.length - 1];
    if (!latest) { fail(where, 'no approvals.json entry'); continue; }
    if (latest.content_sha256 !== st.hash) fail(where, 'content hash does not match the latest ledger entry');
    if (latest.release_id !== f.approval) fail(where, 'ledger release_id differs from the story approval');
    if (f.withdrawn && !entries.some((e) => e.kind === 'Withdrawal')) fail(where, 'withdrawn requires a Withdrawal ledger entry');
    if (f.withdrawn && latest.kind !== 'Withdrawal') fail(where, 'latest ledger entry for a withdrawn story must be a Withdrawal');
    if (f.updated && !entries.some((e) => e.kind === 'Correction')) fail(where, 'updated requires a Correction ledger entry');
    if (f.published && Date.parse(latest.decided_at) > Date.parse(f.published)) fail(where, 'decided_at is later than published');
  }

  ledger.forEach((e, i) => {
    const w = `approvals.json[${i}]`;
    for (const k of ['slug', 'release_id', 'approved_fingerprint', 'approved_docx_sha256', 'content_sha256', 'decided_at', 'publisher', 'kind'])
      if (!e?.[k]) fail(w, `missing ${k}`);
    if (e.release_id && !RELEASE.test(e.release_id)) fail(w, 'release_id must look like NRL-12');
    for (const k of ['approved_fingerprint', 'approved_docx_sha256', 'content_sha256']) if (e[k] && !HEX64.test(e[k])) fail(w, `${k} must be a SHA-256 in hex`);
    if (e.kind && !['New', 'Correction', 'Withdrawal'].includes(e.kind)) fail(w, 'kind must be New, Correction or Withdrawal');
    if (e.decided_at && (!ISO_ICT.test(e.decided_at) || Number.isNaN(Date.parse(e.decided_at)))) fail(w, `decided_at must be ISO 8601 with ${SITE.utcOffset}`);
    if (e.publisher && e.publisher !== SITE.namedPublisher) fail(w, `publisher must be ${SITE.namedPublisher}, the publisher Tim named`);
    if (e.slug && !stories.some((s) => s.fm?.slug === e.slug)) fail(w, 'names a slug with no story file');
  });

  // Earlier entries must be identical to the base branch.
  if (baseLedger) {
    baseLedger.forEach((b, i) => {
      if (JSON.stringify(ledger[i]) !== JSON.stringify(b)) fail(`approvals.json[${i}]`, 'an earlier ledger entry was changed or removed');
    });
  } else if (!baseKnown) fail('approvals.json', 'base branch ledger could not be read, so earlier entries could not be compared');

  // Fixture content never goes on the live site.
  if (process.env.AIPF_CONTENT_DIR && INDEXABLE) fail('build', 'fixture content directory used on an indexable build');
  return errors;
}

// Secret, Notion page ID and internal-note scan over tracked files.
export function scanRepo(root = process.cwd()) {
  const errors = [];
  let files;
  try {
    files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    console.warn('note: not a git checkout; repository scan skipped (it runs in GitHub Actions)');
    return errors;
  }
  const skip = /(^package-lock\.json$|\.(png|jpg|jpeg|gif|ico|woff2?)$)/;
  const rules = [
    [/notion\.(so|com|site)\b/i, 'Notion link'],
    [/\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b.*notion|notion.*\b[0-9a-f]{32}\b/i, 'Notion page ID'],
    [/\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/, 'GitHub token'],
    [/\bsk-[A-Za-z0-9]{20,}/, 'API key'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
    [/\b(secret|token|password|api[_-]?key)\s*[:=]\s*['"][^'"\s]{8,}['"]/i, 'credential'],
    [/\binternal note\b/i, 'internal note'],
  ];
  for (const f of files) {
    if (skip.test(f) || f === 'scripts/check-stories.mjs' || f.startsWith('tests/')) continue;
    const full = path.join(root, f);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const [re, label] of rules) if (re.test(text)) errors.push(`${f}: possible ${label}`);
  }
  return errors;
}

function readBaseLedger(root) {
  const ref = process.env.AIPF_BASE_REF || 'origin/main';
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: root, stdio: 'ignore' });
  } catch {
    return { baseLedger: null, baseKnown: false };
  }
  try {
    const raw = execFileSync('git', ['show', `${ref}:approvals.json`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return { baseLedger: JSON.parse(raw), baseKnown: true };
  } catch {
    return { baseLedger: [], baseKnown: true }; // ref exists, file does not: empty ledger
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  let { baseLedger, baseKnown } = readBaseLedger(root);
  if (!baseKnown && !process.env.GITHUB_ACTIONS) {
    console.warn('note: no origin/main to compare the ledger with; skipped here (it is enforced in the GitHub Actions check, which gates every merge)');
    baseKnown = true;
  }
  const errors = [...runChecks({ root, baseLedger, baseKnown }), ...scanRepo(root)];
  if (errors.length) {
    console.error(`\n${errors.length} check(s) failed:\n` + errors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log('story checks passed');
}

// Build-time checks (spec 7.2). Every check is an invariant: none depends on a count.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SITE, INDEXABLE } from '../src/lib/site.mjs';
import { loadStories, loadLedger, loadFrontPage, publishedStories, strayStoryFiles, frontPage, ictDay, approvedAt, awaitsRepair, ISO_ICT } from '../src/lib/stories.mjs';
import { DEFAULT_LANG, dataRoot, loadLanguages, strings } from '../src/lib/i18n.mjs';
import { headings } from '../src/lib/pages.mjs';
import { SETTINGS_FILE, launchSettings, imagesSetting, latestEntry, neverPublic } from '../src/lib/launch.mjs';
import { IMAGE_FOLDER, RIGHTS, imageFields, imageFieldProblems, imageFileProblems, imagesOn, ledgerImage, sha256 } from '../src/lib/images.mjs';
import { loadLeadOnly, isLeadOnly, leadOnlyInText, leadOnlyInUrl } from '../src/lib/sources.mjs';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX64 = /^[0-9a-f]{64}$/;
const RELEASE = /^NRL-\d+$/;
const IMAGE_RECORD = /^IMG-[1-9]\d*$/;
const MONTH = '(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';
const DATE_IN_HEADLINE = [
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/,
  /\b\d{1,2}:\d{2}\b/,
  new RegExp(`\\b${MONTH}\\.? \\d{1,2}\\b`, 'i'),
  new RegExp(`\\b\\d{1,2}(st|nd|rd|th)? ${MONTH}\\b`, 'i'),
];
const REQUIRED = ['lang', 'slug', 'headline', 'published', 'where', 'description', 'sources', 'approval', 'version'];

const CLOCK = 5 * 60 * 1000; // allowed clock difference (spec 7.2)
const LANG_FIELDS = ['code', 'lang', 'name', 'native_name', 'dir', 'script', 'wave', 'enabled'];
const TRANSLATION_FIELDS = ['translation_of', 'translation_source_sha256', 'translation_method', 'translation_check'];
const HASHES = ['approved_fingerprint', 'approved_docx_sha256', 'content_sha256'];
const badDate = (v) => typeof v !== 'string' || !ISO_ICT.test(v) || Number.isNaN(Date.parse(v));

// Explaining importance is a view, so these sections do not exist on this site (spec 3.5).
const BANNED_HEADINGS = ['why it matters', 'key facts', 'background'];
const plainHeading = (s) => s.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\s:.!?]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();

export function checkHeadings(body, next, fail) {
  const { list, top } = headings(body);
  for (const h of list) if (BANNED_HEADINGS.includes(plainHeading(h.text))) fail(`the heading "${h.text}" is not allowed (3.5)`);
  const found = list.filter((h) => plainHeading(h.text) === plainHeading(next));
  if (!found.length) return;
  if (found.length > 1) fail(`"${next}" may appear only once`);
  const h = found.at(-1);
  if (h.text !== next || h.depth !== 2 || h.index < 0) fail(`"${next}" must be written exactly so, as a level 2 heading`);
  if (list.at(-1) !== h) fail(`"${next}" must be the last heading`);
  if (h.index > -1 && !top.slice(h.index + 1).some((x) => !['space', 'hr', 'def'].includes(x.type))) fail(`"${next}" has no text under it`);
}

function checkLeadOnlyList(root, fail) {
  const w = 'lead_only.json';
  let list;
  try { list = loadLeadOnly(root); } catch { fail(w, 'missing or unreadable'); return []; }
  if (!Array.isArray(list)) { fail(w, 'must be a list of names'); return []; }
  const good = list.filter((n) => typeof n === 'string' && n.trim() && !/[@/]|https?:|\b[0-9a-f]{32}\b/i.test(n));
  if (good.length !== list.length) fail(w, 'must hold names only: no links, addresses, IDs or notes');
  if (new Set(good).size !== good.length) fail(w, 'names the same source twice');
  return good;
}

const keyPaths = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keyPaths(v, `${p}${k}.`) : [`${p}${k}`]));

function checkLanguages(root, fail) {
  const langs = loadLanguages(root);
  const seen = new Set();
  for (const l of langs) {
    const w = `languages.json (${l.code})`;
    for (const k of LANG_FIELDS) if (l[k] === undefined || l[k] === '') fail(w, `missing ${k}`);
    if (!/^[a-z]{2,3}(-[a-z0-9]+)*$/.test(l.code ?? '')) fail(w, 'code must be lower case, such as fr or pt-br');
    if (seen.has(l.code)) fail(w, 'duplicate code');
    seen.add(l.code);
    if (!['ltr', 'rtl'].includes(l.dir)) fail(w, 'dir must be ltr or rtl');
    if (typeof l.enabled !== 'boolean') fail(w, 'enabled must be true or false');
  }
  const enabled = langs.filter((l) => l.enabled === true).map((l) => l.code);
  if (!enabled.includes(DEFAULT_LANG)) fail('languages.json', 'English must be switched on');
  if (INDEXABLE && enabled.length > 1) fail('languages.json', 'only English may be switched on for the live site in this build (6.4)');

  const data = dataRoot(root);
  const english = keyPaths(strings(DEFAULT_LANG, root));
  for (const code of enabled) {
    if (!fs.existsSync(path.join(data, 'i18n', `${code}.json`))) { fail(`i18n/${code}.json`, 'missing for a language that is switched on'); continue; }
    const have = new Set(keyPaths(strings(code, root)));
    const ordinalOrPlural = /^(ordinals|story_count)\.(?!other$)/; // plural forms differ by language
    for (const k of english) if (!have.has(k) && !(code !== DEFAULT_LANG && ordinalOrPlural.test(k))) fail(`i18n/${code}.json`, `missing "${k}", which English has`);
    for (const p of ['home', 'about', 'contact', 'privacy'])
      if (!fs.existsSync(path.join(data, 'content/pages', code, `${p}.md`))) fail(`content/pages/${code}`, `missing ${p}.md`);
  }
  // No top-level page or folder may take a language code (or a variant of one).
  const codes = langs.map((l) => l.code);
  for (const dir of ['src/pages', 'public']) {
    if (!fs.existsSync(path.join(root, dir))) continue;
    for (const name of fs.readdirSync(path.join(root, dir)).map((n) => n.replace(/\..*$/, '')))
      if (codes.some((c) => name === c || name.startsWith(`${c}-`))) fail(`${dir}/${name}`, 'is named like a reserved language code');
  }
  return enabled;
}

function checkFrontPage(root, stories, now, fail, notes) {
  const w = 'content/front-page.json';
  const s = loadFrontPage(root);
  if (!Number.isInteger(s.front_page_count) || s.front_page_count < 10 || s.front_page_count > 15) fail(w, 'front_page_count must be a whole number from 10 to 15');
  if (s.lead_override !== undefined && !Array.isArray(s.lead_override)) return fail(w, 'lead_override must be a list');
  for (const o of s.lead_override ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o?.date ?? '') || !o?.slug || badDate(o?.told_at)) { fail(w, 'each lead override needs date, slug and told_at (ISO 8601 with +07:00)'); continue; }
    if (!stories.some((x) => x.fm?.slug === o.slug)) fail(w, `lead override names a story that never existed: ${o.slug}`);
    if (o.date > ictDay(now)) fail(w, `lead override date is in the future: ${o.date}`);
  }
  if (stories.every((x) => typeof x.fm?.published === 'string')) notes.push(...frontPage(publishedStories(DEFAULT_LANG, root), { ...s, lead_override: s.lead_override ?? [] }).notes);
}

// LAUNCHED "1" needs the time the site opened (spec 7.2).
function checkLaunchSettings(root, fail) {
  let s;
  let images;
  try {
    const text = fs.readFileSync(path.join(root, SETTINGS_FILE), 'utf8');
    s = launchSettings(text);
    images = imagesSetting(text);
  } catch { return fail(SETTINGS_FILE, 'missing or unreadable'); }
  if (!['0', '1'].includes(images)) fail(SETTINGS_FILE, 'IMAGES must be "0" or "1"');
  if (!['0', '1'].includes(s.launched)) fail(SETTINGS_FILE, 'LAUNCHED must be "0" or "1"');
  if (s.launchedAt !== undefined && badDate(s.launchedAt)) fail(SETTINGS_FILE, `LAUNCHED_AT must be ISO 8601 with ${SITE.utcOffset}`);
  if (s.launched === '1' && s.launchedAt === undefined) fail(SETTINGS_FILE, 'LAUNCHED "1" needs LAUNCHED_AT');
}

// The image file of every story, and nothing else in its folder: the repository is public (spec v0.12, I7).
function checkImageFolder(root, stories, fail) {
  const data = dataRoot(root);
  const used = new Set(stories.map((s) => s.fm?.image_file).filter(Boolean));
  const dir = path.join(data, IMAGE_FOLDER);
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = path.relative(data, path.join(e.parentPath, e.name));
    if (e.isFile() && !['.gitkeep', '.DS_Store'].includes(e.name) && !used.has(file)) fail(file, 'is not the image of any story');
  }
}

// The image fields of one story, and its file against the ledger (spec v0.12, I5, I10).
function checkStoryImage(root, st, entries, on, fail) {
  const given = imageFields(st.fm);
  if (given.length && !on) fail(`story images are switched off (IMAGES is "0" in ${SETTINGS_FILE}), so ${given[0]} must be absent`);
  const problems = imageFieldProblems(st.fm, st.folder);
  problems.forEach(fail);
  if (problems.length || !Array.isArray(entries)) return;
  const file = given.length ? path.join(dataRoot(root), st.fm.image_file) : null;
  if (file && !fs.existsSync(file)) return fail(`the image file is missing (${st.fm.image_file})`);
  const have = file ? sha256(fs.readFileSync(file)) : null;
  if (have !== ledgerImage(entries)) fail(`the image file (${have ?? 'none'}) is not the one in the ledger (${ledgerImage(entries) ?? 'none'})`);
}

const RETIRED = '; its story was withdrawn, so the slug is retired for ever';
// An Image entry: a change of image after launch. null means no image (spec v0.12, I10, I11).
function checkImageEntry(e, was, now, fail) {
  for (const k of ['image_sha256_before', 'image_sha256_after']) if (!(k in e) || (e[k] !== null && !HEX64.test(e[k]))) fail(`${k} must be a SHA-256 in hex, or null for no image`);
  for (const k of ['release_id', 'image_sha256', 'publisher', ...HASHES]) if (k in e) fail(`${k} does not belong on an Image entry`);
  if ((e.image_sha256_before ?? null) !== was) fail('image_sha256_before must be the image the story had');
  if (Date.parse(e.decided_at) > now + CLOCK) fail('decided_at is in the future');
  if (e.reason === RIGHTS ? !IMAGE_RECORD.test(e.reference) : !RELEASE.test(e.reference)) fail(`reference must be ${e.reason === RIGHTS ? 'the Story Images record, such as IMG-12' : `a DB03 Release ID such as NRL-12 (only the reason "${RIGHTS}" refers to a Story Images record)`}`);
}
const launchedAtOf = (root) => { try { return launchSettings(fs.readFileSync(path.join(root, SETTINGS_FILE), 'utf8')).launchedAt; } catch { return undefined; } };

// baseLaunch: { launched, launchedAt } from the base branch, or null when it is not available.
// baseStories: story files on the base branch, such as "en/2026-12-27-slug.md".
// baseLedger: { "en/slug": [entries] } from the base branch, or null when it is not available.
export function runChecks({ root = process.cwd(), now = Date.now(), baseLedger = null, baseStories = [], baseLaunch = null, baseKnown = true, notes = [] } = {}) {
  const errors = [];
  const fail = (where, msg) => { errors.push(`${where}: ${msg}`); };
  const stories = loadStories(root);
  const ledger = loadLedger(root);
  const enabled = checkLanguages(root, fail);
  const known = new Set(loadLanguages(root).map((l) => l.code));
  const seenSlugs = new Map();
  // A slug with a Withdrawal entry, before or after launch, is retired for ever in that language (spec 3.2, 5.5).
  const retired = new Set([ledger, baseLedger ?? {}].flatMap((l) => Object.keys(l).filter((id) => Array.isArray(l[id]) && l[id].some((e) => e?.kind === 'Withdrawal'))));
  const opened = launchedAtOf(root);
  const leadOnly = checkLeadOnlyList(root, fail);
  checkLaunchSettings(root, fail);
  const images = imagesOn(root);
  checkImageFolder(root, stories, fail);

  for (const f of strayStoryFiles(root)) fail(`content/stories/${f}`, 'story files must sit in a language folder, content/stories/<lang>/');

  for (const st of stories) {
    const where = `${st.folder}/${st.file}`;
    if (!st.fm) { fail(where, 'no front matter'); continue; }
    const f = st.fm;
    for (const k of REQUIRED) if (f[k] === undefined || f[k] === null || f[k] === '') fail(where, `missing ${k}`);

    if (f.lang !== st.folder) fail(where, `lang must equal the folder name (${st.folder})`);
    if (!known.has(st.folder)) fail(where, 'the folder is not a language in languages.json');
    else if (!enabled.includes(st.folder)) fail(where, `the language ${st.folder} is switched off`);
    if (st.folder === DEFAULT_LANG || !enabled.includes(st.folder))
      for (const k of TRANSLATION_FIELDS) if (k in f) fail(where, `${k} is reserved and must be absent`);
    if (f.rank !== undefined && !Number.isInteger(f.rank)) fail(where, 'rank must be a whole number');

    // The date in the name is for naming only and need not equal published (spec 3.2).
    if (!/^\d{4}-\d{2}-\d{2}-/.test(st.file) || st.file.slice(11) !== `${f.slug}.md`) fail(where, 'file name must be YYYY-MM-DD-slug.md with the story slug');
    if (f.slug) {
      if (!SLUG.test(f.slug)) fail(where, 'slug must be lower case letters, digits and hyphens');
      const id = `${st.folder}/${f.slug}`;
      if (seenSlugs.has(id)) fail(where, `duplicate slug: "${f.slug}" is also used by ${seenSlugs.get(id)}${retired.has(id) ? RETIRED : ''}`);
      seenSlugs.set(id, where);
    }
    if (typeof f.headline === 'string') {
      if (f.headline.length < 10 || f.headline.length > 110) fail(where, 'headline must be 10 to 110 characters');
      if (DATE_IN_HEADLINE.some((r) => r.test(f.headline))) fail(where, 'headline must not contain a date or time');
      if (/[?\uFF1F]['")\]\u2018\u2019\u201C\u201D\s]*$/.test(f.headline)) fail(where, 'headline must not end in a question mark');
    }
    for (const k of ['published', 'updated', 'withdrawn']) {
      if (f[k] === undefined) continue;
      if (badDate(f[k])) fail(where, `${k} must be ISO 8601 with ${SITE.utcOffset}`);
      else if (Date.parse(f[k]) > now + CLOCK) fail(where, `${k} is in the future`);
    }
    if (f.updated && f.published && Date.parse(f.updated) < Date.parse(f.published)) fail(where, 'updated is earlier than published');
    // Kept for a story withdrawn before launch (spec 5.5); published is now the approval time, so it is not expected.
    if (f.withdrawn && f.published && Date.parse(f.withdrawn) < Date.parse(f.published) && !neverPublic(ledger[`${st.folder}/${f.slug}`])) fail(where, 'withdrawn is earlier than published');
    if (f.updated && !f.correction) fail(where, 'updated requires a correction note');
    if (f.correction && !f.updated) fail(where, 'correction requires updated');
    if (f.withdrawn && !f.withdrawn_reason) fail(where, 'withdrawn requires withdrawn_reason');
    if (f.withdrawn_reason && !f.withdrawn) fail(where, 'withdrawn_reason requires withdrawn');
    if (f.edition_label) fail(where, `edition_label "${f.edition_label}": such items are not published here`);
    if ('draft' in f || /^\s*(\[DRAFT\]|DRAFT:)/im.test(st.body)) fail(where, 'draft marker present');
    if (f.approval && !RELEASE.test(f.approval)) fail(where, 'approval must be a DB03 Release ID such as NRL-12');
    if (typeof f.description === 'string') {
      if (/[\r\n]/.test(f.description)) fail(where, 'description must be one line');
      if (!f.description.trim()) fail(where, 'missing description');
      if (/^\s*#/.test(f.description)) fail(where, 'description must not carry heading marks');
    }

    if (!Array.isArray(f.sources) || f.sources.length < 1) fail(where, 'at least one source is required');
    else
      f.sources.forEach((s, i) => {
        for (const k of ['publisher', 'title', 'url', 'date']) if (!String(s?.[k] ?? '').trim()) fail(where, `source ${i + 1} missing ${k}`);
        if (s?.url && !/^https:\/\/[^\s]+$/.test(s.url)) fail(where, `source ${i + 1} url must be https`);
      });

    // Lead Only sources are never listed, named or linked (spec 5.3). A withdrawn story shows only its headline and reason.
    if (!f.withdrawn) {
      const named = (what, names) => { for (const n of names) fail(where, `${what} names or links a Lead Only source: ${n}`); };
      const listed = Array.isArray(f.sources) ? f.sources : [];
      const lead = listed.filter((s) => isLeadOnly(s?.publisher, leadOnly));
      for (const s of lead) fail(where, `sources lists a Lead Only source: ${s.publisher}`);
      if (listed.length && lead.length === listed.length) fail(where, 'no source is left once Lead Only sources are taken out, so the story is held');
      for (const s of listed) {
        named('a source title', leadOnlyInText(s?.title, leadOnly));
        named('a source address', leadOnlyInUrl(s?.url, leadOnly));
      }
      for (const k of ['headline', 'description', 'correction', 'image_alt', 'image_credit']) named(k, leadOnlyInText(f[k], leadOnly));
      named('the body', leadOnlyInText(st.body, leadOnly));
      for (const m of st.body.matchAll(/https?:\/\/[^\s)>\]"']+/g)) named('a link in the body', leadOnlyInUrl(m[0], leadOnly));
    } else for (const n of leadOnlyInText(f.withdrawn_reason, leadOnly)) fail(where, `withdrawn_reason names a Lead Only source: ${n}`);

    // Story body: headings, paragraphs and links only.
    const bodyNoCode = st.body.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
    if (/<\/?[a-zA-Z!][^>]*>/.test(bodyNoCode)) fail(where, 'raw HTML is not allowed in a story body');
    if (/^#\s/m.test(bodyNoCode)) fail(where, 'body must not contain an h1 (the headline is the only h1)');
    // The one image of a story is set in its image fields, where its source, credit and size are checked (spec v0.12, I1).
    if (/!\[[^\]]*\]/.test(bodyNoCode)) fail(where, 'an image in the story body is not allowed; a story image is set in the image fields');
    if (!st.body.trim()) fail(where, 'empty body');
    if (enabled.includes(st.folder)) checkHeadings(st.body, strings(st.folder, root).what_next ?? '', (m) => fail(where, m));

    // Ledger agreement (spec 3.3).
    const entries = ledger[`${st.folder}/${f.slug}`];
    checkStoryImage(root, st, entries, images, (m) => fail(where, m));
    if (!Array.isArray(entries) || !entries.length) { fail(where, `no ledger entry (ledger/${st.folder}/${f.slug}.json)`); continue; }
    const latest = latestEntry(entries);
    if (latest.content_sha256 !== st.hash) fail(where, 'content hash does not match the latest ledger entry');
    if (latest.release_id !== f.approval) fail(where, 'ledger release_id differs from the story approval');
    if (f.withdrawn && latest.kind !== 'Withdrawal') fail(where, 'withdrawn requires a Withdrawal ledger entry as the latest entry');
    if (!f.withdrawn && latest.kind === 'Withdrawal') fail(where, 'a Withdrawal ledger entry requires withdrawn');
    // A correction made before launch shows no "Updated" and no note (spec 5.4).
    const corrected = entries.some((e) => e.kind === 'Correction' && e.before_launch !== true);
    if (f.updated && !corrected) fail(where, 'updated requires a Correction ledger entry made after launch');
    if (!f.updated && corrected) fail(where, 'a Correction ledger entry requires updated, unless it has before_launch true');
    // A decision comes before the change it approves went live.
    const decidedBy = { Correction: latest.before_launch === true ? undefined : f.updated, Withdrawal: f.withdrawn };
    if (decidedBy[latest.kind] && Date.parse(latest.decided_at) > Date.parse(decidedBy[latest.kind])) fail(where, `decided_at is later than the ${latest.kind} went live`);
    // published is the time Tim approved the story. Before launch only, a story already on the base branch that v0.10
    // stamped at its merge is named, not failed: otherwise nothing could be merged, its own date repair included.
    if (awaitsRepair(st, ledger)) {
      const m = `published (${f.published}) must equal decided_at of its New ledger entry (${approvedAt(entries)})`;
      const waiting = !opened && (!baseLedger || baseLedger[`${st.folder}/${f.slug}`]) && Date.parse(f.published) > Date.parse(approvedAt(entries));
      if (waiting) notes.push(`${where}: ${m}; it needs a date repair before the launch`);
      else fail(where, m);
    }
  }

  for (const [id, entries] of Object.entries(ledger)) {
    const file = `ledger/${id}.json`;
    const [lang, slug] = id.split('/');
    if (!Array.isArray(entries) || !entries.length) { fail(file, 'must be a list with at least one entry'); continue; }
    if (!stories.some((s) => s.folder === lang && s.fm?.slug === slug)) fail(file, 'names a slug with no story file');
    entries.forEach((e, i) => {
      const w = `${file}[${i}]`;
      const needed = e?.kind === 'Image' ? ['decided_at', 'reason', 'reference'] : ['release_id', 'decided_at', 'publisher', ...HASHES];
      for (const k of ['lang', 'slug', 'seq', 'kind', ...needed]) if (!e?.[k]) fail(w, `missing ${k}`);
      if (e.lang !== lang || e.slug !== slug) fail(w, 'lang and slug must equal the path');
      if (e.seq !== i + 1) fail(w, `seq must run 1, 2, 3 with no gaps (expected ${i + 1})`);
      if ((i === 0) !== (e.kind === 'New')) fail(w, 'the first entry, and only the first, must be New');
      if (e.release_id && !RELEASE.test(e.release_id)) fail(w, 'release_id must look like NRL-12');
      for (const k of HASHES) if (e[k] && !HEX64.test(e[k])) fail(w, `${k} must be a SHA-256 in hex`);
      if (e.kind && !['New', 'Correction', 'Withdrawal', 'Image'].includes(e.kind)) fail(w, 'kind must be New, Correction, Withdrawal or Image');
      if (e.kind === 'Image') checkImageEntry(e, ledgerImage(entries.slice(0, i)), now, (m) => fail(w, m));
      else {
        for (const k of ['image_sha256_before', 'image_sha256_after', 'reason', 'reference']) if (k in e) fail(w, `${k} is only for an Image entry`);
        if ('image_sha256' in e && e.kind !== 'New') fail(w, 'image_sha256 is only for the New entry');
        if ('image_sha256' in e && !HEX64.test(e.image_sha256)) fail(w, 'image_sha256 must be a SHA-256 in hex');
      }
      if (e.decided_at && badDate(e.decided_at)) fail(w, `decided_at must be ISO 8601 with ${SITE.utcOffset}`);
      if (e.publisher && e.publisher !== SITE.namedPublisher) fail(w, `publisher must be ${SITE.namedPublisher}, the publisher Tim named`);
      if ('before_launch' in e) {
        if (e.before_launch !== true) fail(w, 'before_launch may only be true, or absent');
        if (!['Correction', 'Withdrawal'].includes(e.kind)) fail(w, 'before_launch is only for a Correction or Withdrawal entry');
        if (Date.parse(e.decided_at) > now) fail(w, 'decided_at is later than this build');
      }
      if (i && neverPublic(entries.slice(0, i))) fail(w, 'nothing may follow a withdrawal before launch; its slug is never reused');
      if ('source_content_sha256' in e) fail(w, 'source_content_sha256 is reserved and must be absent');
    });
  }

  // A new story never takes a slug the base branch already holds, and a withdrawn story's files keep their names.
  if (baseLedger) {
    const slugOfFile = (p) => `${p.split('/')[0]}/${p.split('/')[1].slice(11, -3)}`;
    const held = new Map(baseStories.map((p) => [slugOfFile(p), p]));
    const here = new Set(stories.map((s) => `${s.folder}/${s.file}`));
    for (const id of Object.keys(ledger)) if (!baseLedger[id] && held.has(id)) fail(`ledger/${id}.json`, `duplicate slug: "${id.split('/')[1]}" is already held by ${held.get(id)} on the main branch`);
    for (const [id, entries] of Object.entries(baseLedger)) {
      if (!entries.some((e) => e.kind === 'Withdrawal')) continue;
      if (!ledger[id]) fail(`ledger/${id}.json`, `the ledger file of a withdrawn story is never renamed or removed${RETIRED}`);
      if (held.has(id) && !here.has(held.get(id))) fail(held.get(id), `the file of a withdrawn story is never renamed or removed${RETIRED}`);
    }
  }

  // Earlier entries must be identical to the base branch. One bounded exception (spec v0.12, I10.4): before launch a
  // different image is neither a correction nor an Image entry, so image_sha256 on the New entry follows the file.
  // It must still equal the file's own hash (checkStoryImage), so it cannot change unless the image does.
  if (baseLedger) {
    const closed = baseLaunch && !baseLaunch.launchedAt;
    const fixed = (e) => { if (!closed || e?.kind !== 'New') return JSON.stringify(e); const { image_sha256, ...rest } = e; return JSON.stringify(rest); };
    for (const [id, base] of Object.entries(baseLedger))
      base.forEach((b, i) => {
        if (fixed(ledger[id]?.[i]) !== fixed(b)) fail(`ledger/${id}.json[${i}]`, 'an earlier ledger entry was changed or removed');
      });
  } else if (!baseKnown) fail('ledger', 'base branch ledger could not be read, so earlier entries could not be compared');

  // before_launch is true on exactly the corrections and withdrawals added while no reader could read the story (3.3).
  if (baseLedger && baseLaunch)
    for (const [id, entries] of Object.entries(ledger))
      if (Array.isArray(entries))
        entries.slice(baseLedger[id]?.length ?? 0).forEach((e) => {
          const w = `ledger/${id}.json (seq ${e.seq})`;
          if (baseLaunch.launchedAt && 'before_launch' in e) fail(w, 'before_launch cannot be added after launch; make it again as an ordinary correction or withdrawal (5.4, 5.5)');
          if (!baseLaunch.launchedAt && e.kind === 'Image') fail(w, 'there is no Image entry before launch; a different image comes with a new approved version');
          if (!baseLaunch.launchedAt && ['Correction', 'Withdrawal'].includes(e.kind) && e.before_launch !== true) fail(w, 'a correction or withdrawal made before launch needs before_launch true');
        });

  checkFrontPage(root, stories, now, fail, notes);

  // Fixture content never goes on the live site.
  if (process.env.AIPF_DATA_DIR && INDEXABLE) fail('build', 'fixture content used on an indexable build');
  return errors;
}

// The size, shape and type of every image file that a story names.
export async function checkImageFiles(root = process.cwd()) {
  const errors = [];
  for (const s of loadStories(root)) {
    if (!imageFields(s.fm).length || imageFieldProblems(s.fm, s.folder).length) continue;
    for (const m of await imageFileProblems(path.join(dataRoot(root), s.fm.image_file))) errors.push(`${s.folder}/${s.file}: ${m}`);
  }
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
  const skip = /(^package-lock\.json$|\.(png|jpg|jpeg|webp|gif|ico|woff2?)$)/;
  const rules = [
    [/notion\.(so|com|site)\b/i, 'Notion link'],
    [/\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b.*notion|notion.*\b[0-9a-f]{32}\b/i, 'Notion page ID'],
    [/\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/, 'GitHub token'],
    [/\bsk-[A-Za-z0-9]{20,}/, 'API key'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
    [/\b(secret|token|password|api[_-]?key)\s*[:=]\s*['"][^'"\s]{8,}['"]/i, 'credential'],
    [/\binternal note\b/i, 'internal note'],
    [/\/Users\/[a-z]/i, 'full Mac path'],
    [/\b[\w.+-]+@(gmail|icloud|me|outlook|hotmail)\.com\b/i, 'personal email address'],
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

export function readBase(root, ref = process.env.AIPF_BASE_REF || 'origin/main') {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    git('rev-parse', '--verify', '--quiet', ref);
  } catch {
    return { baseLedger: null, baseStories: [], baseLaunch: null, baseKnown: false };
  }
  const list = (dir, ext) => git('ls-tree', '-r', '--name-only', ref, dir).split('\n').filter((f) => f.endsWith(ext));
  const files = list('ledger/', '.json');
  const baseStories = list('content/stories/', '.md').map((f) => f.slice('content/stories/'.length));
  return { baseLedger: Object.fromEntries(files.map((f) => [f.slice('ledger/'.length, -5), JSON.parse(git('show', `${ref}:${f}`))])), baseStories, baseLaunch: launchSettings(git('show', `${ref}:${SETTINGS_FILE}`)), baseKnown: true };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  let base = { baseKnown: true };
  if (process.env.AIPF_DATA_DIR) console.warn(`note: using fixture content from ${process.env.AIPF_DATA_DIR}; the base branch comparison does not apply`);
  else {
    base = readBase(root);
    if (!base.baseKnown && !process.env.GITHUB_ACTIONS) {
      console.warn('note: no origin/main to compare the ledger with; skipped here (it is enforced in the GitHub Actions check, which gates every merge)');
      base.baseKnown = true;
    }
  }
  const notes = [];
  const errors = [...runChecks({ root, ...base, notes }), ...(await checkImageFiles(root)), ...scanRepo(root)];
  for (const n of notes) console.warn(`note: ${n}`);
  if (errors.length) {
    console.error(`\n${errors.length} check(s) failed:\n` + errors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log('story checks passed');
}

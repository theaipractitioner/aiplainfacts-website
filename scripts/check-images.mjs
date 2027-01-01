// How a story image may change on a pull request (spec v0.12, I10 and I11; test A45). Run by npm run check:published.
// Before launch a different image is a new approved version in an ordinary pull request: no correction and no Image entry,
// only image_sha256 on the New entry (check-stories.mjs). It is named in a note, so that the approval is looked for.
// After launch every image change has its own Image entry. A rights removal changes the five image fields, the image file and the ledger only,
// and may only bring in a house image, or no image where no house image suits the story.
// Who approved a change, and whether Tim was told the same day, is on the pull request; no code can check that.
import { storiesAt, settingsAt, git } from './check-launch.mjs';
import { launchSettings } from '../src/lib/launch.mjs';
import { withoutLines } from '../src/lib/stories.mjs';
import { IMAGE_FIELDS, HOUSE, RIGHTS, imageFields } from '../src/lib/images.mjs';

const show = (root, commit, file) => { try { return git(root, 'show', `${commit}:${file}`); } catch { return null; } };
const blob = (root, commit, file) => (file ? git(root, 'ls-tree', commit, '--', file).split(/\s/)[2] : undefined);
const entriesAt = (root, commit, id) => JSON.parse(show(root, commit, `ledger/${id}.json`) ?? '[]');

function rightsProblems({ id, old, next, entry, added, changed }) {
  const out = [];
  const ledger = `ledger/${id}.json`;
  const may = new Set([old.file, ledger, old.fm.image_file, next.fm.image_file]);
  for (const f of changed) if (!may.has(f)) out.push(`${f}: a rights removal changes only one story's image fields, its image file and its ledger file`);
  if (next.file !== old.file || withoutLines(next.raw, IMAGE_FIELDS) !== withoutLines(old.raw, IMAGE_FIELDS)) out.push(`${next.file}: a rights removal changes only the five image fields`);
  if (added.length !== 1) out.push(`${ledger}: a rights removal adds one Image entry and nothing else`);
  if (imageFields(next.fm).length && next.fm.image_category !== HOUSE) out.push(`${next.file}: a rights removal may only bring in a house image (category ${HOUSE})`);
  if (entry.reference !== old.fm.image_record) out.push(`${ledger}: the reference of a rights removal is the record of the image taken down (${old.fm.image_record})`);
  return out;
}

export function checkImages({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main', notes = [] } = {}) {
  const errors = [];
  const tip = git(root, 'rev-parse', `${baseRef}^{commit}`).trim();
  const base = git(root, 'merge-base', 'HEAD', tip).trim();
  const opened = [tip, base].some((c) => launchSettings(settingsAt(root, c)).launchedAt);
  const changed = git(root, 'diff', '--no-renames', '--name-only', '-z', base, 'HEAD').split('\0').filter(Boolean);
  const after = storiesAt(root, 'HEAD');

  for (const [id, old] of Object.entries(storiesAt(root, base))) {
    const next = after[id];
    if (!next) continue;
    const different = IMAGE_FIELDS.some((k) => next.fm[k] !== old.fm[k]) || blob(root, 'HEAD', next.fm.image_file) !== blob(root, base, old.fm.image_file);
    const [was, is] = [entriesAt(root, base, id), entriesAt(root, 'HEAD', id)];
    const added = is.slice(was.length);
    const images = added.filter((e) => e.kind === 'Image');
    const ledger = `ledger/${id}.json`;

    if (!different) {
      if (images.length) errors.push(`${ledger}: an Image entry was added, but the story's image did not change`);
      continue;
    }
    if (!opened) {
      notes.push(`${next.file}: its image or image fields change before launch; the new approved version (Release ID) must be recorded on the pull request`);
      continue;
    }
    if (images.length !== 1) { errors.push(`${next.file}: after launch an image change needs one Image ledger entry`); continue; }
    const [entry] = images;
    if (entry.reason === RIGHTS) errors.push(...rightsProblems({ id, old, next, entry, added, changed }));
    else if (was.some((e) => e.release_id === entry.reference || e.reference === entry.reference)) errors.push(`${ledger}: an image change needs a new approved version, so its reference must be a new Release ID, not ${entry.reference}`);
  }
  return errors;
}

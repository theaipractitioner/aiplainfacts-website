// The launch checks on a pull request (spec 5.2, 7.2; test A30). Run by npm run check:published.
// On a story already on the base branch, published changes only in the launch pull request or its revert.
// What the branch changed is read against the merge base; whether the site is open is read from the base branch itself.
import { execFileSync } from 'node:child_process';
import { splitFrontMatter } from '../src/lib/stories.mjs';
import { SETTINGS_FILE, launchSettings, otherSettings } from '../src/lib/launch.mjs';

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const STAMP = 5 * 60 * 1000;

// { "en/slug": { file, raw, fm } } at one commit. Matched by slug, so a renamed file is still the same story.
// All files are read in one git call, because there will be thousands.
function storiesAt(root, commit) {
  const files = git(root, 'ls-tree', '-r', '-z', '--name-only', commit, '--', 'content/stories/').split('\0').filter((f) => f.endsWith('.md'));
  const out = files.length ? execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: files.map((f) => `${commit}:${f}\n`).join(''), maxBuffer: 1 << 30 }) : null;
  let at = 0;
  return Object.fromEntries(files.map((file) => {
    const start = out.indexOf(10, at) + 1; // each file follows a line that ends with its size in bytes
    const end = start + Number(out.toString('utf8', at, start).trim().split(' ').at(-1));
    const raw = out.toString('utf8', start, end);
    at = end + 1;
    const fm = splitFrontMatter(raw)?.fm ?? {};
    return [`${file.split('/')[2]}/${fm.slug ?? file}`, { file, raw, fm }];
  }));
}
const settingsAt = (root, commit) => git(root, 'show', `${commit}:${SETTINGS_FILE}`);

// The file with the published line of its front matter left out.
function withoutPublished(raw) {
  let fences = 0;
  return raw.split('\n').filter((l) => {
    if (fences < 2 && /^---\r?$/.test(l)) fences += 1;
    return !(fences === 1 && /^published:/.test(l));
  }).join('\n');
}

export function checkLaunch({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main', now = Date.now() } = {}) {
  const errors = [];
  const fail = (m) => errors.push(m);
  const tip = git(root, 'rev-parse', `${baseRef}^{commit}`).trim();
  const base = git(root, 'merge-base', 'HEAD', tip).trim();
  const [wasText, isText] = [settingsAt(root, base), settingsAt(root, 'HEAD')];
  const [was, is, onMain] = [launchSettings(wasText), launchSettings(isText), launchSettings(settingsAt(root, tip))];
  const [before, after] = [storiesAt(root, base), storiesAt(root, 'HEAD')];

  const launch = was.launched === '0' && !was.launchedAt && is.launched === '1' && Boolean(is.launchedAt);
  const revert = was.launched === '1' && Boolean(was.launchedAt) && is.launched === '0' && !is.launchedAt;

  if (!launch && !revert) {
    if (was.launchedAt !== is.launchedAt) fail(`${SETTINGS_FILE}: LAUNCHED_AT changes only together with LAUNCHED, in the launch pull request or its revert`);
    else if (was.launched !== is.launched && !is.launchedAt) fail(`${SETTINGS_FILE}: LAUNCHED changes only together with LAUNCHED_AT`);
    for (const [id, s] of Object.entries(before))
      if (after[id] && after[id].fm.published !== s.fm.published) fail(`${after[id].file}: published on a story already on the main branch changes only in the launch pull request or its revert`);
    // Its published time could not be true when the site opens again.
    const closed = (onMain.launchedAt && onMain.launched !== '1') || (is.launchedAt && is.launched !== '1');
    if (closed) for (const [id, s] of Object.entries(after)) if (!before[id]) fail(`${s.file}: no new story while the site is closed again after opening`);
    return errors;
  }

  const what = launch ? 'the launch pull request' : 'a revert of the launch';
  if (base !== tip) fail(`${what} is behind the main branch: bring it up to date, and stamp it again`);
  if (otherSettings(wasText) !== otherSettings(isText)) fail(`${SETTINGS_FILE}: ${what} may change only LAUNCHED and LAUNCHED_AT`);
  const byFile = (stories) => new Map(Object.values(stories).map((s) => [s.file, s]));
  const files = { was: byFile(before), is: byFile(after) };
  const changed = git(root, 'diff', '--no-renames', '--name-status', '-z', base, 'HEAD').split('\0').filter(Boolean);
  for (let i = 0; i < changed.length; i += 2) {
    const [status, file] = [changed[i], changed[i + 1]];
    if (file === SETTINGS_FILE) continue;
    const old = files.was.get(file);
    if (status !== 'M' || !old || !files.is.has(file)) { fail(`${file}: ${what} may change only published lines, LAUNCHED and LAUNCHED_AT`); continue; }
    if (withoutPublished(old.raw) !== withoutPublished(files.is.get(file).raw)) fail(`${file}: ${what} may change only the published line`);
    if (launch && old.fm.withdrawn) fail(`${file}: a withdrawn story keeps its published time`);
  }
  if (!launch) return errors;

  const age = now - Date.parse(is.launchedAt);
  if (Number.isNaN(age)) fail(`${SETTINGS_FILE}: LAUNCHED_AT cannot be read`);
  else if (age < 0) fail(`${SETTINGS_FILE}: LAUNCHED_AT is in the future`);
  else if (age > STAMP) fail(`${SETTINGS_FILE}: LAUNCHED_AT is more than 5 minutes old; stamp it again (npm run launch:prepare)`);
  for (const s of Object.values(after)) if (!s.fm.withdrawn && s.fm.published !== is.launchedAt) fail(`${s.file}: published must equal LAUNCHED_AT`);
  return errors;
}

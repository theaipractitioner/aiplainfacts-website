// The launch checks on a pull request (spec 5.2, 7.2; test A30). Run by npm run check:published.
// The launch and its revert change only LAUNCHED and LAUNCHED_AT. On a story already on the base branch, published
// never changes, with one bounded exception before launch: the date repair (test A36).
// What the branch changed is read against the merge base; whether the site is open is read from the base branch itself.
import { execFileSync } from 'node:child_process';
import { splitFrontMatter, approvedAt } from '../src/lib/stories.mjs';
import { SETTINGS_FILE, launchSettings, otherSettings } from '../src/lib/launch.mjs';

export const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const FRESH = 5 * 60 * 1000;

// { "en/slug": { file, raw, fm } } at one commit. Matched by slug, so a renamed file is still the same story.
// All files are read in one git call, because there will be thousands.
export function storiesAt(root, commit) {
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
export const settingsAt = (root, commit) => git(root, 'show', `${commit}:${SETTINGS_FILE}`);

// The published line inside the front matter, or undefined.
function publishedLine(raw) {
  const lines = raw.split('\n');
  const end = lines.findIndex((l, i) => i && /^---\r?$/.test(l));
  return lines.slice(0, end).find((l) => /^published:/.test(l));
}

// 'launch', 'revert', or null for any other change, read from the two settings.
const stepOf = (was, is) =>
  was.launched === '0' && !was.launchedAt && is.launched === '1' && is.launchedAt ? 'launch'
    : was.launched === '1' && was.launchedAt && is.launched === '0' && !is.launchedAt ? 'revert' : null;
export function launchStep({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main' } = {}) {
  const base = git(root, 'merge-base', 'HEAD', baseRef).trim();
  return stepOf(launchSettings(settingsAt(root, base)), launchSettings(settingsAt(root, 'HEAD')));
}

// A date repair (spec 5.2): one story, only the time in its published line, only to its own recorded approval time.
// Tim's words and Tweety's record of DB03 are on the pull request; no code can check those.
function repairProblem(root, old, now, changed) {
  if (changed.length !== 1 || now.file !== old.file) return 'a date repair changes nothing else, in any file';
  const ledger = `ledger/${old.file.split('/')[2]}/${old.fm.slug}.json`;
  if (!git(root, 'ls-tree', '--name-only', 'HEAD', '--', ledger).trim()) return 'the story has no ledger file';
  const decided = approvedAt(JSON.parse(git(root, 'show', `HEAD:${ledger}`)));
  if (now.fm.published === old.fm.published) return 'the new published time equals the old one';
  if (now.fm.published !== decided) return `a date repair may only set published to decided_at of its New ledger entry (${decided}), not ${now.fm.published}`;
  const line = publishedLine(old.raw);
  if (now.raw !== old.raw.replace(line, () => line.replace(old.fm.published, () => decided))) return 'a date repair changes only the time in the published line';
  return null;
}

export function checkLaunch({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main', now = Date.now() } = {}) {
  const errors = [];
  const fail = (m) => errors.push(m);
  const tip = git(root, 'rev-parse', `${baseRef}^{commit}`).trim();
  const base = git(root, 'merge-base', 'HEAD', tip).trim();
  const [wasText, isText] = [settingsAt(root, base), settingsAt(root, 'HEAD')];
  const [was, is, onMain] = [launchSettings(wasText), launchSettings(isText), launchSettings(settingsAt(root, tip))];
  const [before, after] = [storiesAt(root, base), storiesAt(root, 'HEAD')];

  const changed = git(root, 'diff', '--no-renames', '--name-only', '-z', base, 'HEAD').split('\0').filter(Boolean);
  const step = stepOf(was, is);

  if (!step) {
    if (was.launchedAt !== is.launchedAt) fail(`${SETTINGS_FILE}: LAUNCHED_AT changes only together with LAUNCHED, in the launch pull request or its revert`);
    else if (was.launched !== is.launched && !is.launchedAt) fail(`${SETTINGS_FILE}: LAUNCHED changes only together with LAUNCHED_AT`);
    // A revert that leaves LAUNCHED_AT behind looks exactly like closing the site, so closing has to be declared (A30).
    else if (was.launched === '1' && is.launched === '0' && !/^Close-Site: yes\s*$/m.test(git(root, 'log', '--format=%B', `${base}..HEAD`)))
      fail(`${SETTINGS_FILE}: LAUNCHED_AT is left in place. A revert of the launch must remove it; to close the site instead, put the line "Close-Site: yes" in the commit message`);
    const opened = onMain.launchedAt || was.launchedAt || is.launchedAt;
    for (const [id, s] of Object.entries(before)) {
      const next = after[id];
      if (!next || publishedLine(next.raw) === publishedLine(s.raw)) continue;
      const problem = opened ? 'there is no date repair after launch' : repairProblem(root, s, next, changed);
      if (problem) fail(`${next.file}: published on a story already on the main branch never changes: ${problem}`);
    }
    // Whether its later changes came before or after launch would be unclear.
    const closed = (onMain.launchedAt && onMain.launched !== '1') || (is.launchedAt && is.launched !== '1');
    if (closed) for (const [id, s] of Object.entries(after)) if (!before[id]) fail(`${s.file}: no new story while the site is closed again after opening`);
    return errors;
  }

  const what = step === 'launch' ? 'the launch pull request' : 'a revert of the launch';
  if (base !== tip) fail(`${what} is behind the main branch: bring it up to date`);
  if (otherSettings(wasText) !== otherSettings(isText)) fail(`${SETTINGS_FILE}: ${what} may change only LAUNCHED and LAUNCHED_AT`);
  for (const file of changed) if (file !== SETTINGS_FILE) fail(`${file}: ${what} may change only LAUNCHED and LAUNCHED_AT, and no story or ledger file`);
  if (step === 'revert') return errors;

  const age = now - Date.parse(is.launchedAt);
  if (Number.isNaN(age)) fail(`${SETTINGS_FILE}: LAUNCHED_AT cannot be read`);
  else if (age < 0) fail(`${SETTINGS_FILE}: LAUNCHED_AT is in the future`);
  else if (age > FRESH) fail(`${SETTINGS_FILE}: LAUNCHED_AT is more than 5 minutes old; set it again (npm run launch:prepare)`);
  return errors;
}

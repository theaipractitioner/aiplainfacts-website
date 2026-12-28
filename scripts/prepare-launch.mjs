// Prepares the launch change (spec 5.2): one shared time in published of every story that is not withdrawn,
// and in LAUNCHED_AT, with LAUNCHED set to "1". It edits files only; it never commits, pushes or merges.
//   npm run launch:prepare     on a new branch from the updated main, and again to stamp a waiting launch
// Only after the launch tests have passed and Tim has said, in Tim's own words, that the site may open.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadStories } from '../src/lib/stories.mjs';
import { SETTINGS_FILE, launchSettings, openSettings } from '../src/lib/launch.mjs';

export function prepareLaunch({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main', now = Date.now() } = {}) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const stop = (m) => { throw new Error(m); };
  if (process.env.AIPF_DATA_DIR) stop('AIPF_DATA_DIR is set; the launch uses the real stories');
  if (['main', 'HEAD', baseRef].includes(git('rev-parse', '--abbrev-ref', 'HEAD'))) stop('make a new branch first; the launch is a pull request');
  if (git('status', '--porcelain')) stop('there are uncommitted changes');
  const tip = git('rev-parse', `${baseRef}^{commit}`);
  if (git('merge-base', 'HEAD', tip) !== tip) stop('this branch is behind the main branch; bring it up to date first');
  if (launchSettings(git('show', `${tip}:${SETTINGS_FILE}`)).launchedAt) stop('the site has already been launched; published is reset only once');

  const at = new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 19) + '+07:00';
  const settings = path.join(root, SETTINGS_FILE);
  // Work everything out before writing anything, so a problem leaves no half-made change.
  const writes = [[settings, openSettings(fs.readFileSync(settings, 'utf8'), at)]];
  const skipped = [];
  for (const s of loadStories(root)) {
    const file = path.join(root, 'content/stories', s.folder, s.file);
    if (!s.fm) stop(`${s.file}: no front matter`);
    if (s.fm.withdrawn) { skipped.push(s.file); continue; }
    if (!/^published:.*$/m.test(s.raw)) stop(`${s.file}: no published line`);
    writes.push([file, s.raw.replace(/^published:.*$/m, `published: "${at}"`)]);
  }
  for (const [file, text] of writes) fs.writeFileSync(file, text);
  return { at, stamped: writes.length - 1, skipped };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { at, stamped, skipped } = prepareLaunch();
    console.log(`LAUNCHED "1", LAUNCHED_AT ${at}, ${stamped} stories stamped, ${skipped.length} withdrawn left alone.\nCommit, push and merge within 5 minutes. Run npm run check:published immediately before the merge.`);
  } catch (e) { console.error(`launch not prepared: ${e.message}`); process.exit(1); }
}

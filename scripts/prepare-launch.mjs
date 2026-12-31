// Prepares the launch change (spec 5.2): LAUNCHED "1" and LAUNCHED_AT, the time the site opens, in wrangler.jsonc.
// It touches no story and no ledger file: every story keeps the date Tim approved it.
// It edits that one file only; it never commits, pushes or merges.
//   npm run launch:prepare     on a new branch from the updated main, and again if the launch has waited
// Only after the launch tests have passed and Tim has said, in Tim's own words, that the site may open.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadStories, loadLedger, awaitsRepair } from '../src/lib/stories.mjs';
import { SETTINGS_FILE, launchSettings, openSettings } from '../src/lib/launch.mjs';

export function prepareLaunch({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main', now = Date.now() } = {}) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const stop = (m) => { throw new Error(m); };
  if (process.env.AIPF_DATA_DIR) stop('AIPF_DATA_DIR is set; the launch uses the real stories');
  if (['main', 'HEAD', baseRef].includes(git('rev-parse', '--abbrev-ref', 'HEAD'))) stop('make a new branch first; the launch is a pull request');
  if (git('status', '--porcelain')) stop('there are uncommitted changes');
  const tip = git('rev-parse', `${baseRef}^{commit}`);
  if (git('merge-base', 'HEAD', tip) !== tip) stop('this branch is behind the main branch; bring it up to date first');
  if (launchSettings(git('show', `${tip}:${SETTINGS_FILE}`)).launchedAt) stop('the site has already been launched');

  const at = new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 19) + '+07:00';
  const settings = path.join(root, SETTINGS_FILE);
  const ledger = loadLedger(root);
  for (const s of loadStories(root)) if (awaitsRepair(s, ledger)) stop(`${s.file}: published differs from the time Tim approved it; repair its date first (docs/README.md)`);
  fs.writeFileSync(settings, openSettings(fs.readFileSync(settings, 'utf8'), at));
  return { at };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { at } = prepareLaunch();
    console.log(`LAUNCHED "1", LAUNCHED_AT ${at}. No story date changes.\nCommit, push and merge within 5 minutes. Run npm run check:published immediately before the merge.`);
  } catch (e) { console.error(`launch not prepared: ${e.message}`); process.exit(1); }
}

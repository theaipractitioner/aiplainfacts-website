// Pull request check only (spec 3.2, 5.2, 7.2). Never part of npm run build.
// published is the time Tim approved the story (DB03 Decided At). In a story newly added since the merge
// base it must equal the decided_at of the story's New ledger entry, added in the same pull request, and
// must not be more than 5 minutes in the future. Nothing here ever writes a published time.
// Stories already on the base branch are covered by the launch checks (check-launch.mjs), which run with it,
// as do the check that no ledger pull request is open at the launch (check-open-ledger.mjs) and the checks on a
// changed story image (check-images.mjs).
//   npm run check:published    run on every push, and again immediately before the merge
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { splitFrontMatter, approvedAt } from '../src/lib/stories.mjs';
import { checkLaunch } from './check-launch.mjs';
import { checkOpenLedger } from './check-open-ledger.mjs';
import { checkImages } from './check-images.mjs';

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const DAY = 24 * 3600 * 1000;

function added(root, baseRef, folder) {
  const base = git(root, 'merge-base', 'HEAD', baseRef);
  return git(root, 'diff', '--no-renames', '--diff-filter=A', '--name-only', base, 'HEAD', '--', folder).split('\n').filter(Boolean);
}
export const newStories = (root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main') => added(root, baseRef, 'content/stories/').filter((f) => f.endsWith('.md'));

// notes: a story approved more than a day ago is named, never failed, so Tim can see that it waited.
export function checkPublished({ root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main', now = Date.now(), notes = [] } = {}) {
  const ledgers = new Set(added(root, baseRef, 'ledger/'));
  return newStories(root, baseRef).flatMap((f) => {
    const fm = splitFrontMatter(git(root, 'show', `HEAD:${f}`))?.fm ?? {};
    const age = now - Date.parse(fm.published);
    if (Number.isNaN(age)) return [`${f}: published cannot be read`];
    const ledger = `ledger/${f.split('/')[2]}/${fm.slug}.json`;
    if (!ledgers.has(ledger)) return [`${f}: its New ledger entry (${ledger}) is not added in this pull request`];
    const decided = approvedAt(JSON.parse(git(root, 'show', `HEAD:${ledger}`)));
    const errors = [];
    if (fm.published !== decided) errors.push(`${f}: published (${fm.published}) must equal decided_at of its New ledger entry (${decided})`);
    if (age < -5 * 60 * 1000) errors.push(`${f}: published is more than 5 minutes in the future`);
    if (age > DAY) notes.push(`${f}: approved more than 24 hours ago (${fm.published})`);
    return errors;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const notes = [];
  const errors = [...checkPublished({ notes }), ...checkLaunch(), ...checkImages({ notes }), ...(await checkOpenLedger())];
  for (const n of notes) console.warn(`note: ${n}`);
  if (errors.length) { console.error(errors.map((e) => `  - ${e}`).join('\n')); process.exit(1); }
  console.log(`published and launch checks passed (${newStories().length} new)`);
}

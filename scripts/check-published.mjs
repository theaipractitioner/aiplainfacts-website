// Pull request check only (spec 3.2, 5.2, 7.2). Never part of npm run build.
// A story newly added since the merge base must have published no more than one hour before
// now and not more than 5 minutes after it. Stories already on the base branch, corrections,
// withdrawals, scheduled rebuilds and rollbacks are never touched by this check.
// The launch checks (check-launch.mjs) run with it.
//   npm run check:published    run on every push, and again immediately before the merge
//   npm run stamp              set published to the current ICT time in the newly added stories
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { splitFrontMatter } from '../src/lib/stories.mjs';
import { checkLaunch } from './check-launch.mjs';

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

export function newStories(root = process.cwd(), baseRef = process.env.AIPF_BASE_REF || 'origin/main') {
  const base = git(root, 'merge-base', 'HEAD', baseRef);
  return git(root, 'diff', '--no-renames', '--diff-filter=A', '--name-only', base, 'HEAD', '--', 'content/stories/').split('\n').filter((f) => f.endsWith('.md'));
}

export function checkPublished({ root = process.cwd(), baseRef, now = Date.now() } = {}) {
  return newStories(root, baseRef).flatMap((f) => {
    const published = splitFrontMatter(git(root, 'show', `HEAD:${f}`))?.fm?.published;
    const age = now - Date.parse(published);
    if (Number.isNaN(age)) return [`${f}: published cannot be read`];
    if (age > 60 * 60 * 1000) return [`${f}: published is more than one hour old; stamp it again (npm run stamp)`];
    if (age < -5 * 60 * 1000) return [`${f}: published is more than 5 minutes in the future`];
    return [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--stamp')) {
    const at = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 19) + '+07:00';
    for (const f of newStories()) {
      const p = path.resolve(f);
      fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/^published:.*$/m, `published: "${at}"`));
      console.log(`${f}: published ${at}`);
    }
  } else {
    const errors = [...checkPublished(), ...checkLaunch()];
    if (errors.length) { console.error(errors.map((e) => `  - ${e}`).join('\n')); process.exit(1); }
    console.log(`published and launch checks passed (${newStories().length} new)`);
  }
}

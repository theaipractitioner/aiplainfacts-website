// A throwaway repository whose main branch holds stories merged before launch (tests A30 and A31).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkPublished } from '../scripts/check-published.mjs';
import { checkLaunch } from '../scripts/check-launch.mjs';
import { checkImages } from '../scripts/check-images.mjs';
import { prepareLaunch } from '../scripts/prepare-launch.mjs';
import { runChecks, readBase } from '../scripts/check-stories.mjs';
import { contentHash, loadStories } from '../src/lib/stories.mjs';
import { makeData, beforeLaunchDay, ict } from '../scripts/make-fixture.mjs';

process.setMaxListeners(0);
export const MIN = 60e3;
export const now = Math.floor(Date.now() / 1000) * 1000;
export const S = 'wrangler.jsonc';

// A repository whose main branch holds the three stories merged before launch.
export function repo(stories = beforeLaunchDay(now), options) {
  const root = makeData(fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-launch-')), stories, options);
  process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  const r = {
    root, git,
    commit: (message = 'x') => { git('add', '-A'); git('commit', '-qm', message, '--allow-empty'); },
    branch: (name) => git('checkout', '-qb', name, 'main'),
    merge: (name) => { git('checkout', '-q', 'main'); git('merge', '-q', '--no-ff', '--no-edit', name); },
    file: (slug) => path.join('content/stories/en', fs.readdirSync(path.join(root, 'content/stories/en')).find((f) => f.slice(11) === `${slug}.md`)),
    edit: (file, a, b) => {
      const p = path.join(root, file); const old = fs.readFileSync(p, 'utf8'); const next = old.replace(a, b);
      assert.notEqual(next, old, `edit of ${file} changed nothing`); fs.writeFileSync(p, next);
    },
    prepare: (at = now) => { const out = prepareLaunch({ root, baseRef: 'main', now: at }); r.commit(); return out; },
    // Everything the pull request check runs, at a given time, except the reading of GitHub.
    check: (at = now, notes = []) => [...checkPublished({ root, baseRef: 'main', now: at, notes }), ...checkLaunch({ root, baseRef: 'main', now: at }), ...checkImages({ root, baseRef: 'main', notes }), ...runChecks({ root, now: at, notes, ...readBase(root, 'main') })],
  };
  git('init', '-qb', 'main'); r.commit();
  return r;
}
export const launched = (...a) => { const r = repo(...a); r.branch('launch'); r.prepare(); r.merge('launch'); return r; };
export const has = (errs, frag) => assert.ok(errs.some((e) => e.includes(frag)), `expected "${frag}" in:\n${errs.join('\n') || '(no errors)'}`);
export const publishedOf = (r, slug) => loadStories(r.root).find((s) => s.fm.slug === slug).fm.published;
export const setPublished = (r, slug, at) => r.edit(r.file(slug), /^published: .*$/m, `published: "${at}"`);
export const ledgerOf = (slug) => `ledger/en/${slug}.json`;
// A story stamped at its merge two days after its approval, as v0.10 did.
export function stampedAtMerge(slug = 'fixture-ordinary', stories) {
  const r = repo(stories); const approved = publishedOf(r, slug);
  setPublished(r, slug, ict(Date.parse(approved) + 2 * 86400e3 - 3600e3)); r.commit();
  return { r, approved };
}
// Rewrites a story and adds its next ledger entry.
export function change(r, slug, kind, edits, over = {}) {
  for (const [a, b] of edits) r.edit(r.file(slug), a, b);
  const p = path.join(r.root, ledgerOf(slug));
  const entries = JSON.parse(fs.readFileSync(p, 'utf8'));
  const raw = fs.readFileSync(path.join(r.root, r.file(slug)), 'utf8');
  const { image_sha256, ...first } = entries[0]; // the image's hash stays on the New entry
  entries.push({ ...first, seq: entries.length + 1, kind, content_sha256: contentHash(raw), decided_at: ict(now - MIN), ...over });
  fs.writeFileSync(p, JSON.stringify(entries, null, 2));
}

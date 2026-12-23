// The pull request check on newly added stories (test A25), on a throwaway repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkPublished } from '../scripts/check-published.mjs';
import { storyFile, ict } from '../scripts/make-fixture.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-git-'));
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: root, stdio: 'pipe' });
const now = Date.now();
const write = (slug, minutes, extra = {}) => {
  fs.mkdirSync(path.join(root, 'content/stories/en'), { recursive: true });
  fs.writeFileSync(path.join(root, `content/stories/en/2026-12-20-${slug}.md`), storyFile({ slug, published: ict(now + minutes * 60e3), ...extra }));
  git('add', '-A'); git('commit', '-qm', slug);
};
const check = () => checkPublished({ root, baseRef: 'main', now });

test('only newly added stories are checked, within one hour and 5 minutes', () => {
  git('init', '-qb', 'main');
  write('old', -5000);
  git('checkout', '-qb', 'pr');
  write('old', -5000, { updated: ict(now), correction: 'x' });
  assert.deepEqual(check(), [], 'a correction to an older story is not failed');
  write('new', -30);
  assert.deepEqual(check(), []);
  write('new', 3);
  assert.deepEqual(check(), []);
  write('new', 10);
  assert.match(check()[0], /in the future/);
  write('new', -61);
  assert.match(check()[0], /more than one hour/);
});

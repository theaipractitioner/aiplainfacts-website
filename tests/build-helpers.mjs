// Helpers for tests that build the whole site from fixture content.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

// Inside the project: Astro shares one working folder between builds whose output is elsewhere, so they would collide.
fs.mkdirSync('.test', { recursive: true });
const tmp = fs.mkdtempSync(path.join('.test', 'build-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
export const now = Date.now();
const node = (args, env) => spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, AIPF_INDEXABLE: '', ...env } });
export function build(name, prepare, { afterCheck } = {}) {
  const env = { AIPF_DATA_DIR: path.join(tmp, name), AIPF_OUT_DIR: path.join(tmp, `${name}-out`) };
  prepare(env.AIPF_DATA_DIR);
  for (const args of [['scripts/check-stories.mjs'], ['node_modules/astro/bin/astro.mjs', 'build']]) {
    const r = node(args, env);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    if (args[0].endsWith('check-stories.mjs')) afterCheck?.(env.AIPF_DATA_DIR);
  }
  const check = () => node(['scripts/check-dist.mjs'], env);
  const read = (p) => fs.readFileSync(path.join(env.AIPF_OUT_DIR, p), 'utf8');
  return { ...env, check, read, out: env.AIPF_OUT_DIR };
}
export const ok = (r) => assert.equal(r.status, 0, r.stdout + r.stderr);
export const headlines = (html) => [...html.matchAll(/<h[23]><a href="\/stories\/([^/]+)\//g)].map((m) => m[1]);
export const hashes = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')]));


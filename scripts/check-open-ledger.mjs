// The gate before launch (spec 5.2; test A34). While a pull request that changes anything under ledger/ is open,
// the launch pull request fails. Only Tim decides what happens to such a pull request; until then, launch waits.
// It only reads GitHub: it never closes, merges or comments on anything. Any other pull request passes unread.
// If GitHub cannot be read, the launch fails, because the list could not be shown to be empty.
import { execFileSync } from 'node:child_process';
import { launchStep } from './check-launch.mjs';

const MAX_FILES = 3000; // GitHub lists no more files than this for one pull request

export function repoName(root = process.cwd()) {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' }).trim();
  return url.match(/github\.com[:/](.+?)(?:\.git)?$/)?.[1];
}

async function fromGitHub(url) {
  const token = process.env.GITHUB_TOKEN;
  const r = await fetch(`https://api.github.com${url}`, { headers: { Accept: 'application/vnd.github+json', ...(token && { Authorization: `Bearer ${token}` }) }, signal: AbortSignal.timeout(20e3) });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return r.json();
}

async function all(get, url) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const part = await get(`${url}${url.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    out.push(...part);
    if (part.length < 100) return out;
  }
}

// Every open pull request into main that touches ledger/: [{ number, title }].
export async function openLedgerPulls(repo, get = fromGitHub) {
  const out = [];
  for (const { number, title } of await all(get, `/repos/${repo}/pulls?state=open&base=main`)) {
    const files = await all(get, `/repos/${repo}/pulls/${number}/files`);
    if (files.length >= MAX_FILES || files.some((f) => [f.filename, f.previous_filename].some((n) => n?.startsWith('ledger/')))) out.push({ number, title });
  }
  return out;
}

export async function checkOpenLedger({ root = process.cwd(), baseRef, get, repo } = {}) {
  if (launchStep({ root, baseRef }) !== 'launch') return [];
  try {
    const open = await openLedgerPulls(repo ?? repoName(root), get);
    return open.map((p) => `the launch waits: pull request ${p.number} (${p.title}) changes the ledger and is still open; Tim decides whether it is merged, closed or waited for`);
  } catch (e) {
    return [`the launch waits: the open pull requests could not be read (${e.message})`];
  }
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { contentHash } from '../src/lib/stories.mjs';

export const NOW = Date.parse('2026-12-21T12:00:00+07:00');
const h = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function storyText(over = {}, body = 'FIXTURE story text.\n') {
  const fm = {
    slug: 'fixture-story', headline: 'FIXTURE: a test story for the build checks', published: '2026-12-20T09:30:00+07:00',
    where: 'Worldwide', description: 'FIXTURE story text.', approval: 'NRL-0', version: 'Fixture v1', ...over,
  };
  const lines = ['---'];
  for (const [k, v] of Object.entries(fm)) {
    if (v === undefined) continue;
    lines.push(`${k}: ${JSON.stringify(v)}`);
  }
  if (!('sources' in over)) lines.push('sources:', '  - publisher: "Fixture Publisher"', '    title: "Fixture source"', '    url: "https://example.com/fixture"', '    date: "unknown"');
  else if (over.sources) lines.splice(lines.findIndex((l) => l.startsWith('sources:')), 1);
  lines.push('---', body);
  return lines.join('\n');
}

export function entry(text, over = {}) {
  return {
    slug: 'fixture-story', release_id: 'NRL-0', approved_fingerprint: h('fp'), approved_docx_sha256: h('docx'),
    content_sha256: contentHash(text), decided_at: '2026-12-20T09:00:00+07:00', publisher: 'Claude Code', kind: 'New', ...over,
  };
}

// Writes a temporary repository root holding one story and its ledger.
export function makeRoot({ text = storyText(), ledger, file = '2026-12-20-fixture-story.md' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-'));
  fs.mkdirSync(path.join(root, 'content/stories'), { recursive: true });
  if (text !== null) fs.writeFileSync(path.join(root, 'content/stories', file), text);
  fs.writeFileSync(path.join(root, 'approvals.json'), JSON.stringify(ledger ?? (text ? [entry(text)] : []), null, 2));
  return root;
}

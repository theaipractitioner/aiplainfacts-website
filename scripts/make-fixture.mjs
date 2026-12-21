// Writes a clearly marked FIXTURE story and its ledger entry to .fixture/ for preview builds and tests.
// Never used on the live site: check-stories fails an indexable build that uses a fixture directory.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { contentHash } from '../src/lib/stories.mjs';

const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = new Date(Date.now() - 3600 * 1000);
const ict = (d) => new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19) + '+07:00';
const published = ict(now);
const slug = 'fixture-story-not-real-news';
const text = `---
slug: ${slug}
headline: "FIXTURE: this is a test story, not real news"
published: "${published}"
where: "Worldwide"
description: "This is a test story used to check the site. It is not real news."
approval: "NRL-0"
version: "Fixture v1"
sources:
  - publisher: "Fixture Publisher"
    title: "Fixture source"
    url: "https://example.com/fixture"
    date: "unknown"
---
This is a test story used to check the site. It is not real news.

## A heading

Nothing here has been approved by anyone.
`;
fs.rmSync('.fixture', { recursive: true, force: true });
fs.mkdirSync('.fixture/stories', { recursive: true });
fs.writeFileSync(`.fixture/stories/${published.slice(0, 10)}-${slug}.md`, text);
fs.writeFileSync('.fixture/approvals.json', JSON.stringify([{
  slug, release_id: 'NRL-0', approved_fingerprint: h('fixture'), approved_docx_sha256: h('fixture-docx'),
  content_sha256: contentHash(text), decided_at: published, publisher: 'Claude Code', kind: 'New',
}], null, 2));
console.log('fixture written to .fixture/');

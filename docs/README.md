# Operating notes

Built from the AI Plain Facts Website specification v0.9 (approved 25 December 2026), Brand Book v1.3 (approved 23 December 2026) and its addition v1.4 (approved 25 December 2026). Where the books differ, v1.4 wins.

## Where things are
- `content/stories/<lang>/YYYY-MM-DD-slug.md`: one file per story. `ledger/<lang>/<slug>.json`: its approvals, one entry per approved version.
- `content/pages/en/`: fixed page copy. `i18n/en.json`: every other fixed word. `content/front-page.json`: how many stories the front page shows, and Tim's lead for a day.
- `lead_only.json`: the names, and only the names, of sources marked Lead Only in the editorial records (DB04). See below.
- `languages.json`: the only list of languages. Only English is switched on.
- `src/styles/tokens.css`: the only place for colours and font names. `src/styles/global.css`: the brand book's stylesheet.
- `brand/brand-source.json`: which brand books were used, with a hash for every artwork and font file. `brand/SHA256SUMS.txt` and `brand/SHA256SUMS-v1.4.txt` are the books' own lists.

## Commands
- `npm run build`: brand checks, story checks, build, then checks on the built pages.
- `npm run test:checks`: tests of the checks, including whole builds from fixture content.
- `npm run build:fixture`: a preview with marked FIXTURE stories. Never for the live site; an indexable build refuses it.
- `npm run convert -- <approved.docx> ...`: turns an approved DOCX into a story file and ledger file. A "Standfirst" heading, usually after the Sources list, holds the standfirst as one paragraph; without it the first sentence of the text is used. The DOCX layout is unverified until the first real story.
- `npm run stamp`: sets `published` to now in the stories new to this branch. Commit it last.
- `npm run check:published`: new stories must be stamped within the last hour. It runs on every push; run it again immediately before the merge.

## Publisher
The publisher is The AI Practitioner, and every ledger entry says so. Claude Code does the technical steps on its behalf, in Tim's own session. Tim Parkin approves every story.

## Story page
- `description` is the standfirst, shown under the headline and in the front page's lead card.
- The "Reported by" line is built from `sources`. Nobody types it.
- A last section headed exactly "What happens next" is optional. "Why it matters", "Key facts" and "Background" headings fail the build.

## Lead Only sources
A Lead Only source is never listed, credited, quoted or linked. Before converting a story, read the Lead Only checkbox in DB04 Sources (read only, never write) and update `lead_only.json` to match. The converter leaves those sources out, and the build fails if one is named or linked in a story.
- "Example Times, Tech" also covers the publisher "Example Times".
- The build cannot catch short forms such as initials, or an address that does not contain the name. Tweety's check covers those (A28).
- Marking a source Lead Only later makes the build fail for live stories that already name it, until they are corrected or withdrawn.

## Settings
- `AIPF_INDEXABLE=1`: only on the live production build, and only after Tim has said the brand is right. Without it every page is noindex.
- `AIPF_BASE_REF` (default `origin/main`): the branch the ledger is compared with.
- `AIPF_DATA_DIR`, `AIPF_OUT_DIR`: fixture content and output folder, for previews and tests.

## Hosting
Cloudflare Workers static assets, Free plan. Read 23 December 2026: 3,000 build minutes a month, one build at a time, 20 minutes a build, 20,000 files.
Planning default: five batches a day, up to 155 live builds a month, or 310 with one preview each.
`.github/workflows/midnight.yml` asks for a rebuild at 00:07 ICT once the deploy hook is saved as the repository secret `CLOUDFLARE_DEPLOY_HOOK`.

## Domain
`docs/dns-records.txt` holds the DNS records and redirect settings for aiplainfacts.com. Update it after any DNS change.

## Before launch
- Change `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in `public/_headers`.
- HSTS is short on purpose.
- The privacy page has not been reviewed by a lawyer.

## Before launch: what the public sees

- `worker/index.js` runs first on every request. Until launch, aiplainfacts.com shows only Coming Soon (`/`) and Privacy (`/privacy/`). Every other address goes back to `/`.
- The full site is served only on the `workers.dev` test and preview addresses, behind a Cloudflare Access sign-in.
- The words come from the same places as the full site: `empty_*` in `i18n/en.json` and `content/pages/en/privacy.md`.
- To launch, once the launch tests have passed and Tim has said so: set `LAUNCHED` to `"1"` in `wrangler.jsonc`, and set `AIPF_INDEXABLE=1` for the live build.

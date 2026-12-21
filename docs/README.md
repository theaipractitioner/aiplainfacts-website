# Operating notes

Built from the AI Plain Facts Website specification v0.2 (APPROVED 19 December 2026).

## Commands
- `npm run build` runs the story checks, builds the site, then checks the built pages and sitemaps.
- `npm run test:checks` runs the tests for the checks (A6, A7 and others).
- `node scripts/make-fixture.mjs`, then `AIPF_CONTENT_DIR=.fixture/stories AIPF_LEDGER=.fixture/approvals.json npm run build`, builds a preview with a marked FIXTURE story. Never for the live site.
- `node scripts/convert-docx.mjs` turns an approved DOCX into a story file and ledger entry (layout unverified until the first real story).

## Environment
- `AIPF_INDEXABLE=1` is set only on the live production build. Without it every page carries noindex, so a preview cannot be indexed by mistake.
- `AIPF_BASE_REF` (default `origin/main`) is the branch the ledger is compared with.

## Known limits
- The news sitemap window (two days) is measured at build time, so a story leaves it only when the site is next built. Add a daily deploy hook if this matters.
- CSP is report-only in `public/_headers`; make it enforcing before launch. HSTS is short on purpose.
- Privacy page text has not been reviewed by a lawyer.

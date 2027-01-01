# Operating notes

Built from the AI Plain Facts Website specification v0.12 (approved 1 January 2027), a list of changes to v0.11 (approved 30 December 2026) and v0.10 (approved 27 December 2026), Brand Book v1.3 (approved 23 December 2026) and its addition v1.4 (approved 25 December 2026). Where the books differ, v1.4 wins.

## Where things are
- `content/stories/<lang>/YYYY-MM-DD-slug.md`: one file per story. `ledger/<lang>/<slug>.json`: its approvals, one entry per approved version.
- `content/story-images/<lang>/slug.webp` or `.jpg`: the one image of a story, if it has one. See "Story images". The folder does not exist until images start.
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
- `npm run check:published`: `published` of a new story must equal its approval time. It runs on every push; run it again immediately before the merge. The launch checks and the checks on a changed story image run with it.
- `npm run launch:prepare`: prepares the launch change. See "The launch" below.

## Dates
- `published` is the time Tim approved the story: the DB03 Decided At, to the second. `npm run convert` writes it from `--decided-at`, in the story file and in the New ledger entry. The two are always equal.
- It is never the time of the merge, the batch or the launch, and it never changes. A story can carry a date earlier than the first time anyone could read it.
- `updated` is set only when a story the public could already read is corrected.
- A new story approved more than 24 hours before the check gets a note, not a failure, so Tim can see that it waited.
- **News sitemap:** it lists only stories published in the last two days (Google's rule). A story approved more than two days before a build is left out of it for good, though it stays in the site sitemap. It can be empty, at launch too; that is valid. Never add a separate news date: it would be false.

### Date repair, before launch only
Version 0.10 stamped a story at its merge. Until its date is repaired, the build names it in a note, and the site cannot launch.
1. Read Decided At in DB03 (read only). It must equal `decided_at` in the story's ledger file. If not, stop: a ledger entry is never edited, so it is for Tim.
2. On a new branch, change only the time in that story's `published` line to that value. One story, one line, one pull request, headed "Date repair: NRL-n".
3. Tweety records the Decided At read, both values, the one-line diff and that `content_sha256` still matches. Tim says, in Tim's own words, that it may merge.
After launch there is no repair. The build fails any change to `published`.

## Publisher
The publisher is The AI Practitioner, and every ledger entry that approves a story, a correction or a withdrawal says so. Claude Code does the technical steps on its behalf, in Tim's own session. Tim Parkin approves every story.

## Story page
- `description` is the standfirst, shown under the headline and in the front page's lead card.
- The "Reported by" line is built from `sources`. Nobody types it.
- A last section headed exactly "What happens next" is optional. "Why it matters", "Key facts" and "Background" headings fail the build.

## Story images
**Switched off.** `IMAGES` in `wrangler.jsonc` is `"0"`, and a story file with any image field fails the build. It becomes `"1"` only when Tim says, in Tim's own words, that all three are true: specification v0.12 is signed, the brand book's image section is signed, and the house image set is approved. Then change that one value on a branch, record Tim's words on the pull request, and Tim merges it.

One image for each suitable story, on the story page only, directly under the headline. An image problem never holds a story: it gets a house image.

**Where images come from, in this order**

| `image_category` | Source | `image_credit` |
|---|---|---|
| 1 | The company's own press or newsroom image, where its written terms allow editorial use, our resize or crop, and our hosting in a public repository | `Image: [Company]` |
| 2 | Wikimedia Commons: public domain, CC0 or CC BY only | `Image: [Title](file page), [Author], [licence and version](licence page). Resized.` |
| 3 | Unsplash or Pexels: generic scenes only | `Illustrative image: [Photographer] / Unsplash` (or `/ Pexels`) |
| 4 | House topic images, owned by AI Plain Facts | `Illustration: AI Plain Facts` |

In category 2, a cropped image ends `Resized and cropped.` The links are written as Markdown, and brackets inside an address as `%28` and `%29`.

**Never do**
- Use an image from a news outlet, wire service, photo agency, social media, a screenshot, an image search, or a Lead Only source or page.
- Use an image whose licence was not saved on the day it was taken, or load one from another site.
- Present an AI-made image as a photograph.
- Use anything but a house image for a story about allegations, legal action, deaths or harms.
- Add or change an image outside the rules below, or set `IMAGES` to `"1"` without Tim's words.

**The five fields**, all present or all absent: `image_file`, `image_alt` (at most 150 characters, no opinion, not beginning "Image of"), `image_credit`, `image_category`, and `image_record` (the Story Images record, such as `IMG-12`; never a Notion link). `content_sha256` leaves them out. The New ledger entry records the file's hash as `image_sha256`.

**The file** is the site source file, never the master: 16:9, 1200 to 1600 px wide, already cropped. This repository is public, so its licence must allow redistribution. `npm run convert` copies it unchanged (`--image`, `--image-alt`, `--image-credit`, `--image-category`, `--image-record`) and prints its hash, to compare with the manifest. Remove any location from the file before it is committed: the build strips the copies it serves, not this file.

**What the build serves:** two WebP copies, 1200 x 675 and 600 x 338, with no metadata, each at most 80 KB. The share image stays the default one, and no sitemap lists images. A withdrawn story's image is not served.

### Changing an image
An image change is not a correction: `published`, `updated` and the text stay as they are.
- **Before launch:** a new approved version and an ordinary pull request. It changes the image fields, the file, and `image_sha256` on the New entry, which must equal the file's hash. It is not a correction, and there is no Image entry. This is the only change ever made to an earlier ledger entry. Record the new Release ID on the pull request, because the ledger does not hold it.
- **After launch:** add a ledger entry of kind `Image` with `lang`, `slug`, `seq`, `decided_at`, `reason`, `reference`, `image_sha256_before` and `image_sha256_after` (`null` for no image). It is never edited. It needs a new approved version and Tim's words, and `reference` is its Release ID.
- **Someone questions the rights, after launch:** the same day, replace the image with a house image, or remove it if none suits. `reason` is exactly `rights query` and `reference` is the record of the image taken down. One pull request for one story, changing only the five fields, the image file and the ledger. Tim has already approved this one action; tell Tim the same day, and record that on the pull request. Delete the old file from the folder. It stays in the repository's public history.

## Page weight
At most 300 KB for each page over the network, with the brand fonts and one story image included. The build counts uncompressed bytes, which is stricter, and prints the weight of the fonts and the heaviest image. `tests/phone.test.mjs` measures the real figure in Chrome, with the phone layout. Chrome must be installed; `CHROME_PATH` can name another copy.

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
- "Before launch" means that `LAUNCHED_AT` is not yet in `wrangler.jsonc` on the main branch.

## Corrections and withdrawals before launch
Nobody has been able to read the story, so the public sees only the corrected text, or nothing. Tim still approves each one.
- Add a new ledger entry, kind Correction or Withdrawal, with `"before_launch": true`. Never edit an earlier entry (the one exception is an image; see "Changing an image"). The build fails without it before launch, and with it after launch.
- Correction: change the story text only. Leave out `updated` and `correction`.
- Withdrawal: add `withdrawn` and `withdrawn_reason`. The story is left out of every page, list and sitemap, and its address gives the not-found page. The file and its slug stay. No later ledger entry may follow it.
- One still open when the launch merges fails, and is made again as an ordinary correction or withdrawal.

## Withdrawn stories
- The slug of a story ever withdrawn, before or after launch, is retired for ever in that language, whatever the date in the file name. Its story file and ledger file are never renamed or removed.
- It is in no sitemap, whatever its date. After launch its notice stays, marked noindex, and only Corrections and the Archive link to it.
- This site has no feed, and the build fails if one appears. One added later must leave out withdrawn stories.

## The launch
Only after the launch tests have passed and Tim has said, in Tim's own words, that the site may open.
1. Merge the last story to launch with. Set `AIPF_INDEXABLE=1` for the live build, in the host's settings.
2. No pull request that changes anything under `ledger/` may be open. Tweety lists them on the launch pull request; the list must be empty. Only Tim, in Tim's own words, decides about each one: merge it before launch, close it unmerged, or wait. Until then the launch waits. No bot closes or merges one to clear the way.
3. On a new branch from the updated main, run `npm run launch:prepare`. It sets `LAUNCHED` to `"1"` and adds `LAUNCHED_AT`, the time the site opens. No story or ledger file changes. Commit, push and open one pull request that holds nothing else.
4. The time may be at most 5 minutes old when the checks run. If the launch waits, run the script again and commit.
5. Run `npm run check:published` immediately before the merge. It reads GitHub again for open ledger pull requests; a green check from earlier does not show one opened since. Then merge nothing else until Tweety has recorded the first public load.
- Launch failed and no visitor could read a story: once Tweety has recorded that, revert the pull request whole: `LAUNCHED` goes back to `"0"` and `LAUNCHED_AT` is removed. The check fails if `LAUNCHED_AT` is left in place. There is no time limit. If any visitor could read a story, never revert it.
- To close the site later: set only `LAUNCHED` to `"0"`, and put the line `Close-Site: yes` in the commit message. Without that line the check fails, because the change looks the same as a revert that forgot `LAUNCHED_AT`. The line counts on any commit in the branch, and a squash merge can drop it from main's history, so use a merge commit. `LAUNCHED_AT` and every date stay. No new story can be merged while it is closed. To reopen, set only `LAUNCHED` back to `"1"`.

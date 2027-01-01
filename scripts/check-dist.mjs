// Checks on the built site (spec 7.2): structure, links, languages, brand, sitemaps, weight. Run after astro build.
import fs from 'node:fs';
import path from 'node:path';
import { SITE, INDEXABLE, FILE_LIMIT, PAGE_WEIGHT_LIMIT, NEWS_SITEMAP_MAX } from '../src/lib/site.mjs';
import { loadLanguages, enabledLanguages, strings, prefix, storyUrl } from '../src/lib/i18n.mjs';
import { allEnabledStories, loadStories, loadLedger } from '../src/lib/stories.mjs';
import { neverPublic } from '../src/lib/launch.mjs';
import { creditNames } from '../src/lib/sources.mjs';
import sharp from 'sharp';
import { COPY_LIMIT, storyImage, creditParts } from '../src/lib/images.mjs';
import { loadRecord, sha256 } from './check-brand.mjs';

const dist = path.resolve(process.cwd(), process.env.AIPF_OUT_DIR || 'dist');
const errors = [];
const fail = (w, m) => errors.push(`${w}: ${m}`);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(dist);
const rel = (f) => '/' + path.relative(dist, f);
const exists = (u) => {
  const p = path.join(dist, decodeURIComponent(u));
  return (fs.existsSync(p) && fs.statSync(p).isFile()) || (u.endsWith('/') && fs.existsSync(path.join(p, 'index.html')));
};
const count = (s, re) => (s.match(re) || []).length;
const pages = files.filter((f) => f.endsWith('.html')).map((f) => ({ w: rel(f), url: rel(f).replace(/index\.html$/, ''), html: fs.readFileSync(f, 'utf8') }));
const page = (url) => pages.find((p) => p.url === url);
const enabled = enabledLanguages();
const langOf = (url) => enabled.find((l) => prefix(l.code) && url.startsWith(`${prefix(l.code)}/`)) ?? enabled.find((l) => !prefix(l.code));
const stories = allEnabledStories();
const liveUrls = new Set(stories.filter((s) => !s.withdrawn).map((s) => storyUrl(s.code, s.slug)));

// What a reader sees: tags removed, entities decoded.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, n) => (d ? String.fromCodePoint(d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENT[n] ?? m));
const seen = (html) => decode(html.replace(/<[^>]+>/g, ''));
const classed = (html, c) => [...html.matchAll(new RegExp(`<p class="${c}">([\\s\\S]*?)</p>`, 'g'))].map((m) => m[1]);

// Story images (spec v0.12, I6, I7): the image each live story should show, by page address. Empty while IMAGES is "0".
const images = new Map(stories.map((s) => [storyUrl(s.code, s.slug), storyImage(s.code, s)]).filter(([, image]) => image));
const attr = (tag, name) => decode(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '');

const titles = new Map();
const descs = new Map();
const unique = (map, key, w, what) => {
  if (!key) fail(w, `no ${what}`);
  else if (map.has(key)) fail(w, `${what} duplicates ${map.get(key)}`);
  map.set(key, w);
};
for (const { w, url, html } of pages) {
  const lang = langOf(url);
  const t = strings(lang.code);
  const tags = html.match(/<[a-zA-Z][^>]*>/g) ?? [];
  if (count(html, /<h1[\s>]/g) !== 1) fail(w, `expected one h1, found ${count(html, /<h1[\s>]/g)}`);
  const holding = url.startsWith('/coming-soon/'); // stand-ins shown to the public before launch (worker/index.js)
  if (!holding) unique(titles, html.match(/<title>([^<]*)<\/title>/)?.[1], w, 'title');
  if (!holding) unique(descs, html.match(/<meta name="description" content="([^"]*)"/)?.[1], w, 'description');
  if (!html.includes(`<link rel="canonical" href="${SITE.url}/`)) fail(w, `no canonical URL on ${SITE.url}`);
  if (!html.includes(`<html lang="${lang.lang}" dir="${lang.dir}"`)) fail(w, `page must carry lang="${lang.lang}" dir="${lang.dir}"`);
  if (/\shreflang=|rel="alternate"/.test(html)) fail(w, 'alternate-language tag present');
  if (!INDEXABLE && !/<meta name="robots" content="noindex/.test(html)) fail(w, 'a build that is not the live site must be noindex');
  if (/\{\{?\w+\}?\}/.test(html.replace(/<script[\s\S]*?<\/script>/g, ''))) fail(w, 'an unfilled placeholder is showing');

  for (const tag of tags) {
    if (/^<style/i.test(tag) || /\sstyle\s*=/.test(tag)) fail(w, `inline style: ${tag.slice(0, 80)}`);
    if (/=\s*["']?\s*data:/i.test(tag)) fail(w, `data: address: ${tag.slice(0, 80)}`);
    if (/^<img/.test(tag) && !/\balt="[^"]+"/.test(tag)) fail(w, 'image without alt text');
    if (/^<img[^>]*wordmark/.test(tag) && !(tag.includes(`alt="${t.site_name}"`) && /width="\d+"/.test(tag) && /height="\d+"/.test(tag))) fail(w, 'the wordmark needs its alt text, width and height');
    if (/^<(?:link|img|source|iframe|video|audio|embed)/.test(tag) && !/rel="canonical"/.test(tag) && /\s(?:href|src|srcset)="(?:https?:)?\/\//.test(tag)) fail(w, `request to another site: ${tag.slice(0, 100)}`);
    if (/^<script/.test(tag) && !/type="application\/ld\+json"/.test(tag)) {
      const src = tag.match(/src="([^"]+)"/)?.[1];
      if (!src || !(src.startsWith('/_astro/') || src.startsWith('https://static.cloudflareinsights.com/'))) fail(w, `unexpected script: ${tag}`);
    }
  }
  for (const m of html.matchAll(/\s(?:href|src)="(\/[^"#?]*)(?:[#?][^"]*)?"/g)) if (!m[1].startsWith('//') && !exists(m[1])) fail(w, `internal link does not resolve: ${m[1]}`);

  const footer = html.match(/<footer[\s\S]*<\/footer>/)?.[0] ?? '';
  if (holding) for (const m of html.matchAll(/<a [^>]*href="(\/[^"]*)"/g)) if (!['/', '/privacy/'].includes(m[1])) fail(w, `a page shown before launch must not link to ${m[1]}`);
  if (!holding) for (const n of ['/about/', '/corrections/', '/contact/']) if (!footer.includes(`href="${prefix(lang.code)}${n}"`)) fail(w, `footer link to ${n} missing`);
  if (!footer.includes(t.ai_use_statement)) fail(w, 'the footer must carry the full AI-use statement');
  if (html.split(t.brought_by).length !== 2) fail(w, 'the "Brought to you by" line must appear exactly once');
  const ticks = count(html, /class="tick"/g);
  if (ticks !== (liveUrls.has(url) ? 1 : 0)) fail(w, ticks ? 'the Checked tick is only for live story pages' : 'a live story page must show the Checked tick once');
  // Tim's decision of 25 December 2026: public wording says "the human editorial team" (book v1.4, A19 and A20).
  if (html.includes('Tim Parkin')) fail(w, 'names Tim Parkin, which no public page does');

  // The story image: once, under the headline, on its own story page and nowhere else.
  const image = images.get(url);
  const figures = html.match(/<figure[\s\S]*?<\/figure>/g) ?? [];
  const inMain = count(html.slice(html.indexOf('<main'), html.indexOf('</main>')), /<(?:img|picture)\b/g);
  if (figures.length !== (image ? 1 : 0) || inMain !== (image ? 1 : 0)) fail(w, image ? 'the story image must be shown once' : 'shows an image, and only the page of a story with an image may');
  if (!image && html.includes('/story-images/')) fail(w, 'names a story image that it must not show');
  for (const k of ['property="og:image"', 'name="twitter:image"']) if (!html.includes(`<meta ${k} content="${SITE.url}${SITE.shareImage}"`)) fail(w, `${k} must be the default share image`);
  if (image && figures.length === 1) {
    const img = figures[0].match(/<img[^>]*>/)?.[0] ?? '';
    for (const [k, v] of [['src', image.src], ['srcset', image.srcset], ['width', String(image.width)], ['height', String(image.height)], ['alt', image.alt], ['fetchpriority', 'high']]) if (attr(img, k) !== v) fail(w, `the story image has the wrong ${k}`);
    if (/\sloading=/.test(img)) fail(w, 'the story image must not be lazy-loaded');
    const caption = figures[0].match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/)?.[1] ?? '';
    const parts = creditParts(image.credit);
    if (seen(caption) !== parts.map((p) => p.text).join('')) fail(w, 'the caption differs from the credit line');
    if ([...caption.matchAll(/<a [^>]*>/g)].map((m) => attr(m[0], 'href')).join() !== parts.flatMap((p) => p.href ?? []).join()) fail(w, 'the links in the caption differ from the credit line');
    if (!/<\/h1>\s*<figure[\s\S]*?<\/figure>\s*<p class="standfirst"/.test(html)) fail(w, 'the story image belongs directly under the headline, before the standfirst');
    if (!html.includes(`"image":"${SITE.url}${image.src}"`)) fail(w, 'the article markup must name the 1200 px copy of the story image');
  }

  // Standfirst and credit line (spec 3.5, 5.8; book v1.4, A14 and A15).
  const story = stories.find((s) => !s.withdrawn && storyUrl(s.code, s.slug) === url);
  const card = html.match(/<article class="lead">[\s\S]*?<\/article>/)?.[0];
  const stands = classed(html, 'standfirst');
  const credits = classed(html, 'credit');
  if (stands.length !== (story || card ? 1 : 0)) fail(w, 'the standfirst belongs once on a live story page and in the lead card, and nowhere else');
  if (credits.length !== (story ? 1 : 0)) fail(w, 'the "Reported by" line belongs once on a live story page, and nowhere else');
  if (card && (!classed(card, 'standfirst').length || /class="label/.test(card))) fail(w, 'the lead card shows its standfirst and carries no label');
  if (story && stands.length === 1 && credits.length === 1) {
    if (seen(stands[0]) !== story.description) fail(w, 'the standfirst differs from the description');
    if (seen(credits[0]) !== t.reported_by.replace('{names}', () => creditNames(t, story.sources))) fail(w, 'the "Reported by" line differs from the Sources list');
    if (/<a\b/.test(stands[0] + credits[0])) fail(w, 'the standfirst and the "Reported by" line carry no link');
    const at = ['<h1', 'class="standfirst"', 'class="credit"', '<p class="meta"', 'class="tick"', 'class="body"', 'class="sources"'].map((x) => html.indexOf(x, html.indexOf('<main')));
    if (at.some((x, i) => x < 0 || (i && x < at[i - 1]))) fail(w, 'the parts of the story page are out of order (3.5)');
  }
}

// Withdrawn pages are found by a stable marker, and every withdrawn story must be found.
const marked = pages.filter((p) => /<div[^>]*\sdata-withdrawn[\s>=]/.test(p.html));
const sitemapText = files.filter((f) => f.endsWith('.xml')).map((f) => ({ w: rel(f), x: fs.readFileSync(f, 'utf8') })).filter(({ w, x }) => /sitemap[^/]*$/.test(w) || /<(urlset|sitemapindex)[\s>]/.test(x));
for (const s of stories.filter((x) => x.withdrawn)) if (!marked.some((p) => p.url === storyUrl(s.code, s.slug))) fail(storyUrl(s.code, s.slug), 'withdrawn story has no withdrawal notice');
for (const { w, url, html } of marked) {
  if (liveUrls.has(url)) fail(w, 'a live story shows the withdrawal notice');
  if (!/<meta name="robots" content="noindex/.test(html)) fail(w, 'withdrawn page is not noindex');
  if (/application\/ld\+json|class="body"|class="sources"/.test(html)) fail(w, 'withdrawn page still shows text, sources or article markup');
  const gone = stories.find((s) => s.withdrawn && storyUrl(s.code, s.slug) === url);
  if (gone && decode(html).includes(gone.description)) fail(w, 'withdrawn page still carries the standfirst');
}
// A withdrawn story, before or after launch, is in no sitemap, whatever its published date (spec 6.3; A33).
// Its notice is linked only from Corrections and the Archive.
for (const s of stories.filter((x) => x.withdrawn)) {
  const url = storyUrl(s.code, s.slug);
  for (const { w, x } of sitemapText) if (x.includes(url)) fail(w, `lists withdrawn story ${url}`);
  const allowed = [url, `${prefix(s.code)}/corrections/`];
  for (const p of pages) if (!allowed.includes(p.url) && !p.url.startsWith(`${prefix(s.code)}/archive/`) && p.html.includes(`href="${url}"`)) fail(p.w, `links to withdrawn story ${url}`);
}

// This build has no feed (spec 7.8). One added later must leave out withdrawn stories, as the sitemaps do.
for (const f of files) {
  const text = /\.(xml|rss|atom|rdf|json|txt|html)$/.test(f) || !path.extname(f) ? fs.readFileSync(f, 'utf8') : '';
  if (/\.(rss|atom|rdf)$/.test(f) || (!f.endsWith('.html') && /<(rss|feed|rdf:RDF)[\s>]|jsonfeed\.org\/version/.test(text))) fail(rel(f), 'is a feed, and this build has none');
  if (f.endsWith('.html') && /<(?:link|a)\b[^>]*type="application\/(?:rss\+xml|atom\+xml|feed\+json)"/i.test(text)) fail(rel(f), 'links to a feed, and this build has none');
}

// A story withdrawn before launch is in no output at all, and its address is the ordinary not-found page (spec 5.5).
const ledger = loadLedger();
const texts = files.filter((f) => /\.(html|xml|txt|json|js)$/.test(f)).map((f) => ({ w: rel(f), x: fs.readFileSync(f, 'utf8') }));
for (const s of loadStories().filter((x) => x.fm && neverPublic(ledger[`${x.folder}/${x.fm.slug}`]))) {
  const url = storyUrl(s.folder, s.fm.slug);
  if (exists(url)) fail(url, 'a story withdrawn before launch still has a page');
  for (const { w, x } of texts) {
    if (x.includes(url)) fail(w, `links to a story withdrawn before launch: ${url}`);
    if (!stories.some((l) => l.headline === s.fm.headline) && decode(x).includes(s.fm.headline)) fail(w, `shows the headline of a story withdrawn before launch: ${s.fm.slug}`);
  }
}

// Languages: only enabled codes may exist as a top-level address, and English has no prefix.
const on = new Set(enabled.map((l) => l.code).filter((c) => prefix(c)));
for (const name of fs.readdirSync(dist).map((n) => n.replace(/\.html$/, '')))
  for (const { code } of loadLanguages()) if ((name === code && !on.has(code)) || name.startsWith(`${code}-`)) fail(`/${name}`, 'is served under a reserved language code');

// Sitemaps.
for (const { w, x } of sitemapText) {
  if (!x.startsWith('<?xml')) fail(w, 'not well-formed XML');
  for (const tag of ['urlset', 'sitemapindex', 'sitemap', 'url', 'loc', 'lastmod', 'news:news', 'news:publication', 'news:name', 'news:language', 'news:publication_date', 'news:title'])
    if (count(x, new RegExp(`<${tag}[\\s>]`, 'g')) !== count(x, new RegExp(`</${tag}>`, 'g'))) fail(w, `unbalanced <${tag}>`);
  if (count(x, /<loc>/g) > 50000) fail(w, 'more than 50,000 addresses');
  const news = count(x, /<news:news>/g);
  if (news > NEWS_SITEMAP_MAX) fail(w, `more than ${NEWS_SITEMAP_MAX} news entries`);
  for (const m of x.matchAll(/<news:publication_date>([^<]+)</g)) if (Date.now() - Date.parse(m[1]) > 2 * 24 * 3600 * 1000 + 10 * 60 * 1000) fail(w, `story older than two days: ${m[1]}`);
  for (const m of x.matchAll(/<news:title>([^<]*)</g)) if (/\d{4}-\d{2}-\d{2}/.test(m[1])) fail(w, 'news:title carries a date');
  for (const m of x.matchAll(/<loc>([^<]+)</g)) if (!m[1].startsWith(`${SITE.url}/`) || !exists(m[1].slice(SITE.url.length))) fail(w, `address does not resolve: ${m[1]}`);
}
const index = fs.readFileSync(path.join(dist, 'sitemap-index.xml'), 'utf8');
for (const { w } of sitemapText) if (w !== '/sitemap-index.xml' && !index.includes(`${SITE.url}${w}<`)) fail('/sitemap-index.xml', `does not list ${w}`);
if (!fs.readFileSync(path.join(dist, 'robots.txt'), 'utf8').includes(`Sitemap: ${SITE.url}/sitemap-index.xml`)) fail('/robots.txt', 'does not list the sitemap index');

// Styles and brand files: nothing from elsewhere, nothing inlined, bytes unchanged by the build.
const cssFiles = files.filter((f) => f.endsWith('.css'));
for (const f of cssFiles) {
  const css = fs.readFileSync(f, 'utf8');
  if (/@import/.test(css)) fail(rel(f), '@import is not allowed');
  for (const m of css.matchAll(/url\(\s*["']?([^"')]+)/g)) if (!m[1].startsWith('/_astro/')) fail(rel(f), `url() outside /_astro/: ${m[1].slice(0, 80)}`);
}
if (images.size && !cssFiles.some((f) => /\.story-image img\{[^}]*aspect-ratio:\s*16\s*\/\s*9/.test(fs.readFileSync(f, 'utf8')))) fail('styles', 'the story image needs aspect-ratio 16 / 9');

// The copies served: two for each live story with an image, WebP, 16:9, at most 80 KB, and holding no metadata.
const copies = new Map([...images.values()].flatMap((i) => i.copies.map((c) => [c.url, c])));
for (const u of copies.keys()) if (!exists(u)) fail(u, 'the copy of a story image is missing');
for (const f of files.filter((x) => rel(x).startsWith('/story-images/'))) {
  const want = copies.get(rel(f));
  if (!want) { fail(rel(f), 'is not the image of a live story'); continue; }
  const bytes = fs.statSync(f).size;
  if (bytes > COPY_LIMIT) fail(rel(f), `weighs ${(bytes / 1024).toFixed(1)} KB, above ${COPY_LIMIT / 1024} KB`);
  const m = await sharp(f).metadata().catch(() => ({}));
  if (m.format !== 'webp' || m.width !== want.width || m.height !== want.height) fail(rel(f), `must be WebP, ${want.width} x ${want.height}`);
  for (const k of ['exif', 'xmp', 'iptc', 'icc']) if (m[k]) fail(rel(f), `holds ${k.toUpperCase()} metadata`);
}

const built = new Set(files.map((f) => sha256(f)));
const notServed = new Set(['src/fonts/LICENSE.txt', 'src/assets/tick.svg']);
for (const { file, sha256: want } of loadRecord().files) if (!notServed.has(file) && !built.has(want)) fail(file, 'the built site does not serve this file with its approved bytes');
const tick = fs.readFileSync(path.join(process.cwd(), 'src/assets/tick.svg'), 'utf8').trim();
for (const url of liveUrls) if (!page(url)?.html.includes(tick)) fail(url, 'the tick differs from icons/tick.svg');

// Weight per page type, uncompressed: page, styles, the three fonts every page loads, both wordmarks, and the larger
// copy of the story image. What goes over the network is smaller, because text is compressed there.
const size = (f) => fs.statSync(f).size;
const sum = (list) => list.reduce((n, f) => n + size(f), 0);
const fonts = files.filter((f) => /Latin1\.[^/]*woff2$/.test(f));
if (fonts.length !== 3) fail('fonts', `expected three Latin1 font files, found ${fonts.length}`);
const shared = sum(fonts) + sum(cssFiles) + sum(files.filter((f) => /brand\/logo\/|favicon\.svg$/.test(f)));
const type = (u) => (/\/stories\//.test(u) ? 'story' : /\/archive\/\d/.test(u) ? 'day' : u);
const heaviest = new Map();
let heaviestImage = 0;
for (const p of pages) {
  const image = images.get(p.url);
  const picture = image ? Math.max(...image.copies.map((c) => (exists(c.url) ? size(path.join(dist, c.url)) : 0))) : 0;
  heaviestImage = Math.max(heaviestImage, picture);
  const kb = Buffer.byteLength(p.html) + shared + picture;
  const kind = image ? 'story with image' : type(p.url);
  if (kb > (heaviest.get(kind) ?? 0)) heaviest.set(kind, kb);
  if (kb > PAGE_WEIGHT_LIMIT) fail(p.w, `weighs ${Math.round(kb / 1024)} KB, above 300 KB`);
}
console.log(`page weight, uncompressed (fonts ${(sum(fonts) / 1024).toFixed(1)} KB included; heaviest image copy ${heaviestImage ? `${(heaviestImage / 1024).toFixed(1)} KB` : 'none'}): ` + [...heaviest].map(([k, v]) => `${k} ${Math.round(v / 1024)} KB`).join(', '));
console.log(`output files: ${files.length} of ${FILE_LIMIT}`);
if (files.length > FILE_LIMIT) fail('dist', `more than ${FILE_LIMIT} files`);
else if (files.length > FILE_LIMIT * 0.7) console.warn(`WARNING: output is above 70% of the plan's file limit (${FILE_LIMIT}). Tell Tim (spec 7.7).`);

if (errors.length) {
  console.error(`\n${errors.length} dist check(s) failed:\n` + errors.slice(0, 60).map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`dist checks passed (${pages.length} pages)`);

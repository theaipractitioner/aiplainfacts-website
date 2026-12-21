// Checks on the built site (spec 7.2): structure, links, sitemaps. Run after astro build.
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.cwd(), 'dist');
const errors = [];
const fail = (w, m) => errors.push(`${w}: ${m}`);

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
}
const files = walk(dist);
const htmls = files.filter((f) => f.endsWith('.html'));
const rel = (f) => '/' + path.relative(dist, f);
const exists = (u) => {
  const p = path.join(dist, decodeURIComponent(u));
  return (fs.existsSync(p) && fs.statSync(p).isFile()) || fs.existsSync(path.join(p, 'index.html'));
};

const titles = new Map();
const descs = new Map();
for (const f of htmls) {
  const html = fs.readFileSync(f, 'utf8');
  const w = rel(f);
  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) fail(w, `expected one h1, found ${h1}`);
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
  const desc = html.match(/<meta name="description" content="([^"]*)"/)?.[1];
  if (!title) fail(w, 'no title'); else { if (titles.has(title)) fail(w, `title duplicates ${titles.get(title)}`); titles.set(title, w); }
  if (!desc) fail(w, 'no meta description'); else { if (descs.has(desc)) fail(w, `description duplicates ${descs.get(desc)}`); descs.set(desc, w); }
  if (!/<link rel="canonical" href="https:\/\/aiplainfacts\.com\//.test(html) ) fail(w, 'no canonical URL on aiplainfacts.com');
  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\balt="[^"]+"/.test(m[0])) fail(w, 'image without alt text');
  for (const m of html.matchAll(/<script\b([^>]*)>/g)) {
    const a = m[1];
    if (/type="application\/ld\+json"/.test(a)) continue;
    const src = a.match(/src="([^"]+)"/)?.[1];
    if (!src || !(src.startsWith('/_astro/') || src.startsWith('https://static.cloudflareinsights.com/'))) fail(w, `unexpected script: ${a.trim()}`);
  }
  if (/<link[^>]+href="https?:\/\/(?!aiplainfacts\.com)/.test(html.replace(/<link rel="canonical"[^>]*>/, ''))) fail(w, 'third-party stylesheet or link tag');
  for (const m of html.matchAll(/\s(?:href|src)="(\/[^"#?]*)(?:[#?][^"]*)?"/g)) {
    if (m[1].startsWith('//')) continue;
    if (!exists(m[1])) fail(w, `internal link does not resolve: ${m[1]}`);
  }
  const need = ['/about/', '/corrections/', '/contact/'];
  if (w !== '/404.html' || true) for (const n of need) if (!html.includes(`href="${n}"`)) fail(w, `footer link to ${n} missing`);
}

// Sitemaps: well-formed enough to parse, no withdrawn story, news window respected.
const read = (p) => fs.readFileSync(path.join(dist, p), 'utf8');
for (const p of ['sitemap-index.xml', 'sitemap-site.xml', 'news-sitemap.xml']) {
  const x = read(p);
  if (!x.startsWith('<?xml') || (x.match(/<(\w+:)?(\w+)[ >]/g) || []).length === 0) fail(p, 'not well-formed XML');
  const opens = (x.match(/<(urlset|sitemapindex|url|sitemap|news:news)[\s>]/g) || []).length;
  const closes = (x.match(/<\/(urlset|sitemapindex|url|sitemap|news:news)>/g) || []).length;
  if (opens !== closes) fail(p, 'unbalanced tags');
}
if (!read('robots.txt').includes('Sitemap: https://aiplainfacts.com/sitemap-index.xml')) fail('robots.txt', 'does not list the sitemap index');
const withdrawnPages = htmls.filter((f) => /<div class="notice" role="note">\s*<p><strong>This story was withdrawn/.test(fs.readFileSync(f, 'utf8')));
for (const f of withdrawnPages) {
  const html = fs.readFileSync(f, 'utf8');
  const u = rel(f).replace('index.html', '');
  if (!/<meta name="robots" content="noindex/.test(html)) fail(rel(f), 'withdrawn page is not noindex');
  for (const p of ['sitemap-site.xml', 'news-sitemap.xml']) if (read(p).includes(u)) fail(p, `lists withdrawn story ${u}`);
}
const news = read('news-sitemap.xml');
for (const m of news.matchAll(/<news:publication_date>([^<]+)</g))
  if (Date.now() - Date.parse(m[1]) > 2 * 24 * 3600 * 1000) fail('news-sitemap.xml', `story older than two days: ${m[1]}`);
for (const m of news.matchAll(/<news:title>([^<]*)</g)) if (/AI Plain Facts|\d{4}-\d{2}-\d{2}/.test(m[1])) fail('news-sitemap.xml', 'news:title carries a date or publication name');

if (errors.length) {
  console.error(`\n${errors.length} dist check(s) failed:\n` + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`dist checks passed (${htmls.length} pages)`);

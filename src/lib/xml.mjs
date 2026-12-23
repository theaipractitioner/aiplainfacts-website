import { SITE, NEWS_SITEMAP_MAX } from './site.mjs';
import { storyUrl } from './i18n.mjs';
import { publishedStories } from './stories.mjs';

export const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const xml = (body) => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });

// Stories of the last two days, none withdrawn, newest first, in parts of at most 1,000 (spec 6.3).
// The window is measured at build time, so it moves only when the site is rebuilt.
export function newsParts(code) {
  const cutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const rows = publishedStories(code)
    .filter((s) => !s.withdrawn && Date.parse(s.published) >= cutoff)
    .sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const parts = [];
  for (let i = 0; i < rows.length; i += NEWS_SITEMAP_MAX) parts.push(rows.slice(i, i + NEWS_SITEMAP_MAX));
  return parts.length ? parts : [[]];
}
export const newsName = (i) => (i === 0 ? '/news-sitemap.xml' : `/news-sitemap-${i + 1}.xml`);

export function newsXml(code, stories) {
  const rows = stories.map(
    (s) =>
      `  <url>\n    <loc>${SITE.url}${storyUrl(code, s.slug)}</loc>\n    <news:news>\n      <news:publication><news:name>${esc(SITE.name)}</news:name><news:language>${s.lang}</news:language></news:publication>\n      <news:publication_date>${s.published}</news:publication_date>\n      <news:title>${esc(s.headline)}</news:title>\n    </news:news>\n  </url>\n`,
  );
  return xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${rows.join('')}</urlset>`);
}

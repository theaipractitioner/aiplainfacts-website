import { SITE } from '../lib/site.mjs';
import { publishedStories, storyUrl } from '../lib/stories.mjs';

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Only stories published in the last two days, none withdrawn. An empty sitemap is allowed.
// The window is measured against the build time, so it only moves when the site is rebuilt.
export const GET = () => {
  const cutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const rows = publishedStories()
    .filter((s) => !s.withdrawn && Date.parse(s.published) >= cutoff)
    .map(
      (s) =>
        `  <url>\n    <loc>${SITE.url}${storyUrl(s.slug)}</loc>\n    <news:news>\n      <news:publication><news:name>${esc(SITE.name)}</news:name><news:language>en</news:language></news:publication>\n      <news:publication_date>${s.published}</news:publication_date>\n      <news:title>${esc(s.headline)}</news:title>\n    </news:news>\n  </url>`,
    )
    .join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${rows}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
};

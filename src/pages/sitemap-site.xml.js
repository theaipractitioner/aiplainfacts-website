import { SITE } from '../lib/site.mjs';
import { publishedStories, storyUrl } from '../lib/stories.mjs';

// lastmod comes only from real dates in the story files, never the build clock.
export const GET = () => {
  const pages = ['/', '/archive/', '/about/', '/corrections/', '/contact/', '/privacy/'].map((p) => ({ p }));
  const stories = publishedStories()
    .filter((s) => !s.withdrawn)
    .map((s) => ({ p: storyUrl(s.slug), lastmod: s.updated || s.published }));
  const rows = [...pages, ...stories]
    .map((e) => `  <url><loc>${SITE.url}${e.p}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`)
    .join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
};

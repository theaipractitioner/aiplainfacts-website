import { SITE } from '../../lib/site.mjs';
import { languagePaths, localUrl, storyUrl, dayUrl } from '../../lib/i18n.mjs';
import { publishedStories, byDay } from '../../lib/stories.mjs';
import { xml } from '../../lib/xml.mjs';
export const getStaticPaths = languagePaths;
// lastmod comes only from real dates in the story files, never the build clock.
export const GET = ({ props: { code } }) => {
  const stories = publishedStories(code);
  const urls = [
    ...['/', '/archive/', '/about/', '/corrections/', '/contact/', '/privacy/'].map((p) => ({ p: localUrl(code, p) })),
    ...byDay(stories).map(({ day }) => ({ p: dayUrl(code, day) })),
    ...stories.filter((s) => !s.withdrawn).map((s) => ({ p: storyUrl(code, s.slug), lastmod: s.updated || s.published })),
  ];
  const rows = urls.map((e) => `  <url><loc>${SITE.url}${e.p}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`).join('\n');
  return xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>`);
};

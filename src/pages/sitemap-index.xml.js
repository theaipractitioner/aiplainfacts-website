import { SITE } from '../lib/site.mjs';
import { enabledLanguages, localUrl } from '../lib/i18n.mjs';
import { newsParts, newsName, xml } from '../lib/xml.mjs';
export const GET = () => {
  const files = enabledLanguages().flatMap(({ code }) => ['/sitemap-site.xml', ...newsParts(code).map((_, i) => newsName(i))].map((p) => localUrl(code, p)));
  return xml(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((p) => `  <sitemap><loc>${SITE.url}${p}</loc></sitemap>`).join('\n')}\n</sitemapindex>`);
};

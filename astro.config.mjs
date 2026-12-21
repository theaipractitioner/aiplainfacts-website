import { defineConfig } from 'astro/config';

// Static output. No integrations: sitemaps are generated from the story files
// (src/pages/*.xml.js) so lastmod only ever comes from real dates.
export default defineConfig({
  site: 'https://aiplainfacts.com',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never' },
  devToolbar: { enabled: false },
});

import { defineConfig } from 'astro/config';

// Static output. No integrations: sitemaps are generated from the story files, so lastmod
// only ever comes from real dates.
export default defineConfig({
  site: 'https://aiplainfacts.com',
  output: 'static',
  outDir: process.env.AIPF_OUT_DIR || './dist', // tests build elsewhere
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } }, // nothing is ever turned into a data: address (spec 1.4)
  devToolbar: { enabled: false },
});

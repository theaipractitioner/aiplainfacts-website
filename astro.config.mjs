import path from 'node:path';
import { defineConfig } from 'astro/config';

// A build to its own folder (a test) also keeps its caches there. Builds that run at the same time would otherwise empty
// and refill one shared folder, node_modules/.vite, and now and then fail with ENOTEMPTY.
const ownCache = process.env.AIPF_OUT_DIR && path.resolve(`${process.env.AIPF_OUT_DIR}-cache`);

// Static output. No integrations: sitemaps are generated from the story files, so lastmod
// only ever comes from real dates.
export default defineConfig({
  site: 'https://aiplainfacts.com',
  output: 'static',
  outDir: process.env.AIPF_OUT_DIR || './dist', // tests build elsewhere
  ...(ownCache && { cacheDir: path.join(ownCache, 'astro') }),
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never' },
  vite: { ...(ownCache && { cacheDir: path.join(ownCache, 'vite') }), build: { assetsInlineLimit: 0 } }, // nothing is ever turned into a data: address (spec 1.4)
  devToolbar: { enabled: false },
});

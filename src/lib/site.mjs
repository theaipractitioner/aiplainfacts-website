// Site-wide facts that are not wording (wording is in i18n/ and content/pages/) and not brand (src/styles/tokens.css).
import fs from 'node:fs';
import path from 'node:path';

export const SITE = {
  name: 'AI Plain Facts',
  url: 'https://aiplainfacts.com',
  publisherUrl: 'https://theaipractitioner.ai',
  // The publisher Tim named for the "AI Plain Facts website" channel (Q2, 25 December 2026).
  namedPublisher: 'The AI Practitioner',
  utcOffset: '+07:00',
  publisherLogo: '/brand/icons/publisher-logo-512x512.png',
  shareImage: '/brand/share/default-share-1200x630.png',
};

// The plan's file limit (Workers static assets, Free), read 23 December 2026. Re-read it if the plan changes.
export const FILE_LIMIT = 20000;
export const PAGE_WEIGHT_LIMIT = 300 * 1024;
export const NEWS_SITEMAP_MAX = 1000;

// Fail-safe: nothing is indexable unless the build is explicitly marked as the live site.
export const INDEXABLE = process.env.AIPF_INDEXABLE === '1';

// Colours live only in the theme file, so the theme-color tag reads its value from there.
export function themeColor() {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
  return css.match(/--white:\s*(#[0-9A-Fa-f]{6})/)[1];
}

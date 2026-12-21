// Everything the brand will later replace, plus site-wide facts, in one place (spec 1.4).
export const SITE = {
  name: 'AI Plain Facts',
  url: 'https://aiplainfacts.com',
  tagline: 'AI news in plain language: what happened, who said it, and where to check.',
  contactEmail: 'info@theaipractitioner.ai',
  publisherName: 'The AI Practitioner',
  publisherLegal: 'Groundframe Ltd trading as The AI Practitioner',
  publisherUrl: 'https://theaipractitioner.ai',
  country: 'Cambodia',
  // The publisher Tim named for the "AI Plain Facts website" channel (Q2, Option A).
  namedPublisher: 'Claude Code',
  channel: 'AI Plain Facts website',
  utcOffset: '+07:00',
  timeZone: 'Asia/Phnom_Penh',
};

// Wording for Tim to approve or change (spec 3.5, 7.3 step 8).
export const AI_USE_STATEMENT =
  'AI Plain Facts stories are prepared with the help of AI tools. Each story is checked against named sources, and Tim Parkin approves every story before it is published. We explain what happened and who said it. We do not offer opinion.';

// Fail-safe: nothing is indexable unless the build is explicitly marked as the live site.
export const INDEXABLE = process.env.AIPF_INDEXABLE === '1';

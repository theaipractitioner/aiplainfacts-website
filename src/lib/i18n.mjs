// The language list, strings and fixed page copy (spec 3.6 to 3.8). Nothing else names a language.
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_LANG = 'en'; // served at the root, with no prefix (spec 3.7)

// All content is read from one root. A preview or test points AIPF_DATA_DIR at a fixture copy.
export function dataRoot(root = process.cwd()) {
  return path.resolve(root, process.env.AIPF_DATA_DIR || '.');
}
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

export const loadLanguages = (root) => readJson(path.join(dataRoot(root), 'languages.json'));
export const enabledLanguages = (root) => loadLanguages(root).filter((l) => l.enabled === true);
export const language = (code, root) => loadLanguages(root).find((l) => l.code === code);
export const strings = (code, root) => readJson(path.join(dataRoot(root), 'i18n', `${code}.json`));

export const prefix = (code) => (code === DEFAULT_LANG ? '' : `/${code}`);
export const localUrl = (code, p) => `${prefix(code)}${p}`;
export const storyUrl = (code, slug) => localUrl(code, `/stories/${slug}/`);
export const dayUrl = (code, day) => localUrl(code, `/archive/${day}/`);

// One route per enabled language; English has no prefix segment.
export const languagePaths = () =>
  enabledLanguages().map((l) => ({ params: { prefix: l.code === DEFAULT_LANG ? undefined : l.code }, props: { code: l.code } }));

export const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));

export function plural(t, lang, n) {
  const forms = t.story_count;
  const form = n === 0 && forms.zero ? forms.zero : forms[new Intl.PluralRules(lang).select(n)] ?? forms.other;
  return fill(form, { n });
}

// Dates are shown in ICT, taken from the story file's own string, never from a clock.
export function formatDate(t, lang, iso) {
  const [, y, m, d] = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const day = Number(d);
  const ordinal = t.ordinals?.[new Intl.PluralRules(lang, { type: 'ordinal' }).select(day)] ?? t.ordinals?.other ?? '';
  return fill(t.date_pattern, { day, ordinal, month: t.months[Number(m) - 1], year: y });
}
export function formatIct(t, lang, iso) {
  return fill(t.datetime_pattern, { date: formatDate(t, lang, iso), time: iso.slice(11, 16) });
}
export function monthLabel(t, iso) {
  return fill(t.month_pattern, { month: t.months[Number(iso.slice(5, 7)) - 1], year: iso.slice(0, 4) });
}

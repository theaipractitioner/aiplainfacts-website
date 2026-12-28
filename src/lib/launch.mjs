// The launch settings in wrangler.jsonc: LAUNCHED and LAUNCHED_AT (spec 5.2, 7.2).
// "Before launch" means that LAUNCHED_AT is not yet on the main branch.
export const SETTINGS_FILE = 'wrangler.jsonc';

const TOKEN = /("(?:\\.|[^"\\])*")|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g;
const withoutComments = (text) => text.replace(TOKEN, (m, string) => string ?? '');
const parse = (text) => JSON.parse(withoutComments(text).replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (m, string) => string ?? ''));

export function launchSettings(text) {
  const vars = parse(text).vars ?? {};
  return { launched: vars.LAUNCHED, launchedAt: vars.LAUNCHED_AT };
}

// Everything in the file except the two settings, comments included and spacing ignored.
export function otherSettings(text) {
  const { vars: { LAUNCHED, LAUNCHED_AT, ...vars } = {}, ...rest } = parse(text);
  return JSON.stringify([{ ...rest, vars }, [...text.matchAll(TOKEN)].flatMap((m) => (m[2] ? [m[2].trim()] : []))]);
}

// Opens the site at one time. Works on a closed file, and again on one already stamped.
export function openSettings(text, at) {
  const cleared = text.replace(/,\s*"LAUNCHED_AT"\s*:\s*"[^"]*"/, '');
  const out = cleared.replace(/"LAUNCHED"\s*:\s*"[01]"/, `"LAUNCHED": "1", "LAUNCHED_AT": "${at}"`);
  const now = launchSettings(out);
  if (now.launched !== '1' || now.launchedAt !== at || otherSettings(out) !== otherSettings(text)) throw new Error(`${SETTINGS_FILE}: the launch settings could not be set safely`);
  return out;
}

// A story withdrawn before launch appears nowhere (spec 5.5).
export const latestEntry = (entries) => entries.reduce((a, b) => (b.seq > a.seq ? b : a));
export const neverPublic = (entries) => {
  const e = Array.isArray(entries) && entries.length ? latestEntry(entries) : null;
  return e?.kind === 'Withdrawal' && e.before_launch === true;
};

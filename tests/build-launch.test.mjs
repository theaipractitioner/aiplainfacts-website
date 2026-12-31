// Whole builds before and at launch: what a reader sees, and that every date is right (tests A8, A30, A31).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeData, beforeLaunchDay, ict } from '../scripts/make-fixture.mjs';
import { language, strings, formatIct } from '../src/lib/i18n.mjs';
import { openSettings } from '../src/lib/launch.mjs';
import { build, ok, headlines, now } from './build-helpers.mjs';

const everything = (b) => fs.readdirSync(b.out, { recursive: true }).filter((f) => /\.(html|xml|txt|js)$/.test(f)).map((f) => [f, b.read(f)]);

test('A31: corrected before launch shows the corrected text only; withdrawn before launch appears nowhere', () => {
  const stories = beforeLaunchDay(now);
  const b = build('early', (d) => makeData(d, stories));
  ok(b.check());
  const page = b.read('stories/fixture-corrected-early/index.html');
  assert.match(page, /class="tick"/);
  assert.doesNotMatch(page, /Updated: |Correction\b|dateModified|class="notice/);
  assert.match(b.read('corrections/index.html'), /No corrections or withdrawals so far/);
  for (const [f, text] of everything(b)) assert.doesNotMatch(text, /fixture-withdrawn-early|withdrawn before launch|nobody ever saw/, f);
  assert.ok(!fs.existsSync(path.join(b.out, 'stories/fixture-withdrawn-early')));
  assert.ok(!fs.existsSync(path.join(b.out, 'archive', stories[2].published.slice(0, 10))), 'its day has no page');
  // A page or link that slips through is caught.
  const home = path.join(b.out, 'index.html');
  fs.writeFileSync(home, b.read('index.html').replace('<main', '<!-- /stories/fixture-withdrawn-early/ FIXTURE: a test story withdrawn before launch --><main'));
  const caught = b.check().stderr;
  assert.match(caught, /links to a story withdrawn before launch/);
  assert.match(caught, /shows the headline of a story withdrawn before launch/);
});

const lines = (s) => ({ datetime: s.published, shown: formatIct(strings('en'), language('en').lang, s.published) });

test('A8, A30, A35: every page, sitemap and article shows the approval date, and no story carries LAUNCHED_AT', () => {
  const stories = beforeLaunchDay(now);
  const at = ict(now);
  const b = build('opened', (d) => { makeData(d, stories); const p = path.join(d, 'wrangler.jsonc'); fs.writeFileSync(p, openSettings(fs.readFileSync(p, 'utf8'), at)); });
  ok(b.check());
  const [ordinary, corrected, withdrawn] = stories;
  for (const s of [ordinary, corrected]) {
    const { datetime, shown } = lines(s);
    const page = b.read(`stories/${s.slug}/index.html`);
    assert.ok(page.includes(`Published: <time datetime="${datetime}">${shown}</time>`), s.slug);
    assert.equal(JSON.parse(page.match(/ld\+json">([\s\S]*?)<\/script>/)[1]).datePublished, datetime);
    assert.deepEqual(headlines(b.read(`archive/${datetime.slice(0, 10)}/index.html`)), [s.slug]);
    assert.ok(b.read('archive/index.html').includes(`href="/archive/${datetime.slice(0, 10)}/"`));
    assert.ok(b.read('sitemap-site.xml').includes(`/stories/${s.slug}/</loc><lastmod>${datetime}<`));
  }
  assert.ok(!b.read('archive/index.html').includes(`/archive/${withdrawn.published.slice(0, 10)}/`));
  for (const [f, text] of everything(b)) {
    assert.ok(!text.includes(at), `${f} carries LAUNCHED_AT`);
    for (const m of text.matchAll(/<time[^>]* datetime="([^"]+)"/g)) {
      assert.match(m[1], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/, f);
      assert.ok(Date.parse(m[1]) <= Date.now(), f);
    }
  }
  // The front page shows the latest approval day, named, and fills the list from earlier days.
  const home = b.read('index.html');
  assert.deepEqual(headlines(home), ['fixture-corrected-early', 'fixture-ordinary']);
  assert.ok(home.includes(`href="/archive/${corrected.published.slice(0, 10)}/">See all of `));
  // Approved more than two days ago, they are outside the news sitemap for good: an empty one is valid (R2).
  assert.doesNotMatch(b.read('news-sitemap.xml'), /<url>/);
});

test('A35: a story approved within the last two days is in the news sitemap with its approval time', () => {
  const published = ict(now - 20 * 3600e3);
  const b = build('recent', (d) => makeData(d, [{ published }]));
  ok(b.check());
  assert.ok(b.read('news-sitemap.xml').includes(`<news:publication_date>${published}<`));
});

test('A33: a withdrawn story is in no sitemap, whatever its date, and only Corrections and the Archive link to its notice', () => {
  const recent = (slug, h, over) => ({ slug, headline: `FIXTURE: a recent test story called ${slug}`, published: ict(now - h * 3600e3), ...over });
  const gone = { withdrawn: ict(now - 60e3), withdrawn_reason: 'Test.' };
  const xmlOf = (b) => fs.readdirSync(b.out, { recursive: true }).filter((f) => f.endsWith('.xml')).map((f) => b.read(f)).join('\n');
  const before = build('live', (d) => makeData(d, [recent('stays', 3), recent('leaves', 4)]));
  assert.equal(xmlOf(before).split('/stories/leaves/').length, 3, 'in both sitemaps while it is live');
  const b = build('left', (d) => makeData(d, [recent('stays', 3), recent('leaves', 4, gone), recent('never', 5, { ...gone, beforeLaunch: 'Withdrawal' })]));
  ok(b.check());
  assert.doesNotMatch(xmlOf(b), /leaves|never/);
  assert.match(b.read('stories/leaves/index.html'), /<meta name="robots" content="noindex/);
  assert.ok(!fs.existsSync(path.join(b.out, 'stories/never')));
  const linking = everything(b).filter(([, t]) => t.includes('href="/stories/leaves/"')).map(([f]) => f).sort();
  assert.deepEqual(linking, [`archive/${ict(now - 4 * 3600e3).slice(0, 10)}/index.html`, 'corrections/index.html']);

  // What slips through is caught.
  const spoil = (file, text, message) => {
    const p = path.join(b.out, file); const old = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
    fs.writeFileSync(p, text(old)); assert.match(b.check().stderr, message, file);
    if (old === null) fs.rmSync(p); else fs.writeFileSync(p, old);
  };
  const url = '<url><loc>https://aiplainfacts.com/stories/leaves/</loc></url></urlset>';
  for (const f of ['sitemap-site.xml', 'news-sitemap.xml']) spoil(f, (x) => x.replace('</urlset>', url), /lists withdrawn story/);
  spoil('index.html', (x) => x.replace('</main>', '<a href="/stories/leaves/">x</a></main>'), /links to withdrawn story/);
  spoil('feed.xml', () => '<?xml version="1.0"?>\n<rss version="2.0"></rss>', /is a feed/);
  spoil('feed.json', () => '{"version":"https://jsonfeed.org/version/1.1"}', /is a feed/);
  spoil('index.html', (x) => x.replace('</head>', '<link rel="feed" type="application/rss+xml" href="/">$&'), /links to a feed/);
  ok(b.check());
});

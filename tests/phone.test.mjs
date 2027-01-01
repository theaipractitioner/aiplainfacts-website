// Measured in a real Chrome: the phone layout (A42) and the weight over the network (A12, A43).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeData, placeholder, fixtureImage, ict } from '../scripts/make-fixture.mjs';
import { PAGE_WEIGHT_LIMIT } from '../src/lib/site.mjs';
import { build, ok, now } from './build-helpers.mjs';
import { CHROME, browser, serve } from './browser.mjs';

const LONG = 'FIXTURE: the longest headline allowed, one hundred and ten characters, wraps on a small phone without overflow';
// The same words in capitals: wider than any real headline. (110 letters W and M, which no headline has, end at 679 px at 360 x 640.)
const WIDE = LONG.toUpperCase();
const measure = `() => {
  const box = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
  const img = document.querySelector('.story-image img');
  return { h1: box('main h1'), img: box('.story-image img'), caption: box('figcaption'), stand: box('.standfirst'), wide: document.documentElement.scrollWidth, scrolled: scrollY, shift: shifts.reduce((a, b) => a + b, 0), loaded: img && img.complete && img.naturalWidth > 0, ratio: img && getComputedStyle(img).aspectRatio, links: [...document.querySelectorAll('figcaption a')].map((a) => a.getBoundingClientRect().height) };
}`;

test('A42, A43: phone layout and weight over the network', { skip: !CHROME && !process.env.CI && 'no Chrome on this computer' }, async (t) => {
  const data = await placeholder(1600, 900, { noise: 5 });
  const stories = [
    { slug: 'long', headline: LONG, published: ict(now), image: fixtureImage(data, { category: 2 }) },
    { slug: 'wide', headline: WIDE, published: ict(now - 60e3), image: fixtureImage(data) },
    { slug: 'plain', headline: 'FIXTURE: a test story with no image', published: ict(now - 120e3) },
  ];
  assert.deepEqual([LONG.length, WIDE.length], [110, 110]);
  const b = build('phone', (d) => makeData(d, stories, { images: true })); ok(b.check());
  const [site, chrome] = [await serve(b.out), await browser()];
  try {
    for (const [width, height] of [[360, 640], [390, 844]])
      for (const slug of ['long', 'wide']) {
        const { value: v, requests } = await chrome.visit(`${site.url}/stories/${slug}/`, { width, height, measure });
        const at = `${slug} at ${width} px`;
        t.diagnostic(`${at}: headline ends at ${Math.round(v.h1.bottom)} of ${height} px; image ${Math.round(v.img.width)} x ${Math.round(v.img.height)} px; layout shift ${v.shift.toFixed(4)}`);
        assert.ok(v.loaded, `${at}: the image loads`);
        assert.equal(v.scrolled, 0);
        assert.ok(v.h1.top >= 0 && v.h1.bottom <= height, `${at}: the whole headline is visible without scrolling`);
        assert.ok(v.img.top >= v.h1.bottom && v.caption.top >= v.img.bottom && v.stand.top >= v.caption.bottom, `${at}: headline, image, caption, standfirst`);
        assert.ok(v.wide <= width, `${at}: no sideways scrolling (${v.wide})`);
        assert.ok(Math.abs(v.img.width / v.img.height - 16 / 9) < 0.01, `${at}: 16:9`);
        assert.match(v.ratio, /^16 \/ 9$/);
        assert.equal(v.shift, 0, `${at}: nothing moves when the image loads`);
        for (const h of v.links) assert.ok(h >= 24, `${at}: caption link ${h} px high`);
        assert.equal(requests.filter((q) => q.url.includes('/story-images/')).length, 1, `${at}: one copy is fetched`);
        for (const q of requests) assert.ok(q.url.startsWith(site.url), `request to another site: ${q.url}`);
      }
    for (const [name, p] of [['front page', '/'], ['story with image', '/stories/long/'], ['story without image', '/stories/plain/'], ['day page', `/archive/${ict(now).slice(0, 10)}/`], ['Archive', '/archive/']]) {
      const { requests } = await chrome.visit(site.url + p, { width: 390, height: 844, measure });
      const kb = (re) => requests.filter((q) => re.test(q.url)).reduce((n, q) => n + q.bytes, 0) / 1024;
      t.diagnostic(`${name}: ${kb(/./).toFixed(1)} KB over the network (fonts ${kb(/\.woff2$/).toFixed(1)}, story image ${kb(/\/story-images\//).toFixed(1)})`);
      assert.ok(kb(/\.woff2$/) > 0 && kb(/./) * 1024 <= PAGE_WEIGHT_LIMIT, name);
    }
  } finally { await chrome.close(); site.close(); }
});

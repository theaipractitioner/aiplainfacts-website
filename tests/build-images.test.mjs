// Whole builds with story images (spec v0.12; tests A12, A37, A40, A41, A45). Every picture is a plain or noisy rectangle made here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { makeData, placeholder, fixtureImage, closedSettings, CREDITS, ict } from '../scripts/make-fixture.mjs';
import { COPIES, COPY_LIMIT, makeCopy } from '../src/lib/images.mjs';
import { build, ok, now } from './build-helpers.mjs';

// A noisy rectangle whose 1200 px copy weighs between two numbers of KB. More noise, more bytes.
async function weighing(from, to) {
  let [low, high] = [0.1, 60];
  for (let i = 0; i < 16; i += 1) {
    const noise = (low + high) / 2;
    const data = await placeholder(1600, 900, { noise });
    const kb = (await makeCopy(data, COPIES[0])).length / 1024;
    if (kb > from && kb < to) return data;
    if (kb >= to) high = noise; else low = noise;
  }
  throw new Error(`no fixture between ${from} and ${to} KB`);
}
const chunks = (b) => { const out = []; for (let at = 12; at < b.length; at += 8 + b.readUInt32LE(at + 4) + (b.readUInt32LE(at + 4) % 2)) out.push(b.toString('latin1', at, at + 4)); return out; };
const copiesOf = (b) => (fs.existsSync(path.join(b.out, 'story-images/en')) ? fs.readdirSync(path.join(b.out, 'story-images/en')).sort() : []);
const [light, heavy, tooHeavy] = await Promise.all([placeholder(), weighing(66, 74), weighing(81, 95)]);
// A source file that carries a place and an author, as a camera would write them.
const tagged = await sharp(await placeholder()).withExif({ IFD0: { Artist: 'Fixture Author' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '11/1 33/1 0/1' } }).jpeg().toBuffer();
const withdrawn = { withdrawn: ict(now), withdrawn_reason: 'Test.' };
const stories = [
  { slug: 'pictured', headline: 'FIXTURE: a test story with a plain rectangle', published: ict(now), image: fixtureImage(heavy, { category: 2, image_alt: 'A "grey" & plain test rectangle' }) },
  { slug: 'tagged', headline: 'FIXTURE: a test story whose picture holds metadata', published: ict(now - 60e3), image: fixtureImage(tagged, { type: 'jpg', category: 1 }) },
  { slug: 'plain', headline: 'FIXTURE: a test story with no image', published: ict(now - 120e3) },
  { slug: 'gone', headline: 'FIXTURE: a withdrawn test story with an image', published: ict(now - 7200e3), image: fixtureImage(tagged, { type: 'jpg' }), ...withdrawn },
];

test('A12, A40, A41: the image on the page, its two copies, and nowhere else', async () => {
  const b = build('images', (d) => makeData(d, stories, { images: true }));
  const r = b.check(); ok(r);
  assert.match(r.stdout, /story with image \d+ KB/);
  assert.match(r.stdout, /fonts [\d.]+ KB included; heaviest image copy (6[6-9]|7[0-4])\.\d KB/);

  assert.ok((await sharp(tagged).metadata()).exif, 'the source holds metadata');
  const names = copiesOf(b);
  assert.equal(names.length, 4, 'two copies each for the two live stories, none for the withdrawn one');
  for (const name of names) {
    const bytes = fs.readFileSync(path.join(b.out, 'story-images/en', name));
    const m = await sharp(bytes).metadata();
    assert.deepEqual([m.format, m.width, m.height], ['webp', ...(name.endsWith('-600.webp') ? [600, 338] : [1200, 675])], name);
    assert.ok(bytes.length <= COPY_LIMIT, name);
    assert.deepEqual(chunks(bytes), ['VP8 '], `${name} holds the picture and nothing else`);
  }

  const page = b.read('stories/pictured/index.html');
  const figure = page.match(/<\/h1>\s*(<figure[\s\S]*?<\/figure>)\s*<p class="standfirst"/)?.[1];
  assert.ok(figure, 'directly after the headline and before the standfirst');
  const img = figure.match(/<img[^>]*>/)[0];
  for (const a of ['width="1200"', 'height="675"', 'fetchpriority="high"']) assert.ok(img.includes(a), a);
  assert.match(img, /srcset="\/story-images\/en\/pictured-\w+-1200\.webp 1200w, \/story-images\/en\/pictured-\w+-600\.webp 600w"/);
  assert.match(img, /alt="A &(quot|#34);grey&(quot|#34); &(amp|#38); plain test rectangle"/);
  assert.doesNotMatch(img, /loading=|style=/);
  assert.match(figure, /<figcaption class="meta">Image: <a href="https:\/\/commons\.wikimedia\.org\/wiki\/File:Fixture\.jpg">Fixture title<\/a>, Fixture Author, <a href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/">CC BY 4\.0<\/a>\. Resized\.<\/figcaption>/);
  assert.match(JSON.parse(page.match(/ld\+json">([\s\S]*?)<\/script>/)[1]).image, /^https:\/\/aiplainfacts\.com\/story-images\/en\/pictured-\w+-1200\.webp$/);
  assert.match(page, /property="og:image" content="https:\/\/aiplainfacts\.com\/brand\/share\/default-share-1200x630\.png"/);

  for (const f of fs.readdirSync(b.out, { recursive: true }).filter((x) => /\.(html|xml)$/.test(x) && !/stories\/(pictured|tagged)\//.test(x))) assert.doesNotMatch(b.read(f), /story-images|<figure/, f);
  assert.match(fs.readFileSync(path.join(b.out, '_headers'), 'utf8'), /img-src 'self';/);

  // The checks on the built pages catch each kind of mistake.
  const spoil = (p, edit, want) => {
    const file = path.join(b.out, p); const good = fs.readFileSync(file);
    const next = typeof edit === 'function' ? edit(good.toString()) : edit;
    assert.ok(!good.equals(Buffer.from(next)), `${want} changed nothing`);
    fs.writeFileSync(file, next);
    assert.match(b.check().stderr, want);
    fs.writeFileSync(file, good);
  };
  const story = 'stories/pictured/index.html';
  const swap = (from, to) => (s) => s.replace(from, () => to);
  spoil(story, (s) => s.replace(figure, '').replace('<div class="body">', () => `${figure}<div class="body">`), /directly under the headline/);
  const all = (s) => [['height="675"', 'height="600"'], ['fetchpriority="high"', 'loading="lazy"'], ['Resized.</figcaption>', '</figcaption>'], [/"image":"[^"]*-1200/, '"image":"https://aiplainfacts.com/x'], ['licenses/by/4.0/">', 'licenses/by/3.0/">'], [' 600w"', ' 600w, https://example.com/x.webp 300w"']].reduce((x, [from, to]) => x.replace(from, () => to), s);
  fs.writeFileSync(path.join(b.out, story), all(page));
  const caught = b.check().stderr;
  for (const want of [/wrong height/, /wrong fetchpriority/, /wrong srcset/, /lazy-loaded/, /caption differs/, /links in the caption/, /article markup must name/]) assert.match(caught, want);
  fs.writeFileSync(path.join(b.out, story), page);
  spoil('index.html', swap('<article class="lead">', `<article class="lead">${figure}`), /only the page of a story with an image may/);
  spoil('stories/gone/index.html', swap('</article>', `${figure}</article>`), /only the page of a story with an image may/);
  const copy = `story-images/en/${names.find((n) => n.startsWith('pictured') && n.includes('-1200'))}`;
  spoil(copy, await sharp(tagged).resize(1200, 675).keepMetadata().webp().toBuffer(), /holds EXIF metadata/);
  spoil(copy, await sharp(tagged).resize(1200, 700).webp().toBuffer(), /must be WebP, 1200 x 675/);
  spoil(story, swap('</main>', `<!-- ${'x'.repeat(200 * 1024)} --></main>`), /above 300 KB/);
  fs.writeFileSync(path.join(b.out, 'story-images/en/old.webp'), heavy);
  assert.match(b.check().stderr, /old\.webp: is not the image of a live story/);
});

test('A12, A40: an image copy over 80 KB fails the build', () => {
  const b = build('too-heavy', (d) => makeData(d, [{ image: fixtureImage(tooHeavy) }], { images: true }));
  const r = b.check();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /fixture-story-\w+-1200\.webp: weighs 8\d\.\d KB, above 80 KB|fixture-story-\w+-1200\.webp: weighs 9\d\.\d KB, above 80 KB/);
});

test('A37, A45: after a removal the old image is not served and the page is lighter; the gate keeps images off the page', async () => {
  const weight = (r) => Number(r.stdout.match(/story(?: with image)? (\d+) KB/)[1]);
  const one = (image) => [{ slug: 'pictured', headline: 'FIXTURE: a test story with a plain rectangle', published: ict(now), image }];
  const before = build('before', (d) => makeData(d, one(fixtureImage(heavy)), { images: true }));
  const after = build('after', (d) => makeData(d, one(fixtureImage(light, { category: 4 })), { images: true }));
  const [a, z] = [before.check(), after.check()]; ok(a); ok(z);
  assert.ok(weight(z) < weight(a) - 50, `${weight(a)} KB, then ${weight(z)} KB`);
  for (const name of copiesOf(before)) assert.ok(!copiesOf(after).includes(name), name);
  assert.match(after.read('stories/pictured/index.html'), new RegExp(`<figcaption class="meta">${CREDITS[4]}</figcaption>`));
  // Even if a story with an image slipped past the story checks, nothing is shown while IMAGES is "0".
  const shut = build('shut', (d) => makeData(d, one(fixtureImage(heavy)), { images: true }), { afterCheck: (d) => fs.writeFileSync(path.join(d, 'wrangler.jsonc'), closedSettings()) });
  ok(shut.check());
  assert.doesNotMatch(shut.read('stories/pictured/index.html'), /<figure|story-images/);
  assert.deepEqual(copiesOf(shut), []);
});

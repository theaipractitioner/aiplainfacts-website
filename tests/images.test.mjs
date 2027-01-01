// Story images: the gate, fields, credit, alt text, file and converter (spec v0.12; tests A37 to A39).
// Every picture here is a plain rectangle made by the test. None is a photograph or a house image.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runChecks, checkImageFiles } from '../scripts/check-stories.mjs';
import { readImage, Held } from '../scripts/convert-docx.mjs';
import { makeData, placeholder, fixtureImage, CREDITS } from '../scripts/make-fixture.mjs';
import { imageFileProblems, sha256 } from '../src/lib/images.mjs';
import { contentHash } from '../src/lib/stories.mjs';
import { SETTINGS_FILE, imagesSetting } from '../src/lib/launch.mjs';

const pic = await placeholder();
const dirs = [];
process.on('exit', () => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-img-')); dirs.push(d); return d; };
const data = (image, { images = true, ...over } = {}) => makeData(tmp(), [{ image, ...over }], { images });
const errors = (image, options) => runChecks({ root: data(image, options), baseLedger: {} });
const over = (fields, more) => errors(fixtureImage(pic, { ...fields, ...more }));
const has = (errs, frag) => assert.ok(errs.some((e) => e.includes(frag)), `expected "${frag}" in:\n${errs.join('\n') || '(no errors)'}`);
const FIELDS = ['image_alt', 'image_credit', 'image_category', 'image_record'];

test('the real site: IMAGES is "0", no story has an image, and no image file is in the repository', () => {
  assert.equal(imagesSetting(fs.readFileSync(SETTINGS_FILE, 'utf8')), '0');
  assert.ok(!fs.existsSync('content/story-images'));
});
test('A37: with IMAGES "0", any image field fails; without one, a story passes', () => {
  assert.deepEqual(errors(undefined, { images: false }), []);
  has(errors(fixtureImage(pic), { images: false }), 'switched off');
  for (const k of FIELDS) has(runChecks({ root: makeData(tmp(), [{ [k]: 'x' }]), baseLedger: {} }), 'switched off');
});
test('A37: with IMAGES "1", all five fields pass, none passes, and one to four fail', () => {
  assert.deepEqual(errors(fixtureImage(pic)), []);
  assert.deepEqual(errors(undefined), []);
  const all = { image_file: 'content/story-images/en/fixture-story.webp', image_alt: 'x', image_credit: CREDITS[4], image_category: 4, image_record: 'IMG-1' };
  for (let mask = 1; mask < 31; mask += 1) {
    const some = Object.fromEntries(Object.entries(all).filter((_, i) => mask & (1 << i)));
    has(runChecks({ root: makeData(tmp(), [some], { images: true }), baseLedger: {} }), 'all present or all absent');
  }
});
test('A37: IMAGES must be "0" or "1"', () => {
  for (const to of ['"IMAGES": "yes"', '"OTHER": "1"']) {
    const d = data(undefined); const p = path.join(d, SETTINGS_FILE);
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('"IMAGES": "1"', to));
    has(runChecks({ root: d, baseLedger: {} }), 'IMAGES must be');
  }
});

test('A38: each category passes with its credit line, and the failure names the story', () => {
  for (const category of [1, 2, 3, 4]) assert.deepEqual(over({ category }), [], `category ${category}`);
  const by = (a, b) => CREDITS[2].replace(a, b);
  for (const good of [CREDITS[2].replace('Resized.', 'Resized and cropped.'), by('[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)', '[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)'), by('File:Fixture.jpg', 'File:Fixture_%28one%29.jpg')]) assert.deepEqual(over({ category: 2, image_credit: good }), [], good);
  assert.deepEqual(over({ category: 3, image_credit: 'Illustrative image: A Person / Pexels' }), []);
  const bad = [
    [1, 'Fixture Company'], [1, CREDITS[2]], [3, CREDITS[1]], [3, 'Illustrative image: A Person'], [4, CREDITS[1]], [4, 'Illustration: Someone Else'],
    [2, CREDITS[1]], [2, by(' Resized.', '')], [2, by('[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)', 'CC BY 4.0')], [2, by('[Fixture title](https://commons.wikimedia.org/wiki/File:Fixture.jpg)', 'Fixture title')],
    [2, by('licenses/by/', 'licenses/by-sa/')], [2, by('licenses/by/', 'licenses/by-nc/')], [2, by('CC BY 4.0', 'CC BY')], [2, by('https://creativecommons', 'https://example')], [2, by('Fixture Author, ', '')], [2, by('File:Fixture.jpg', 'File:Fixture_(one).jpg')],
  ];
  for (const [category, image_credit] of bad) { const e = over({ category, image_credit }); has(e, 'image_credit'); has(e, 'fixture-story.md'); }
  for (const image_category of [0, 5, 1.5, '4']) has(over({ image_category }), 'image_category must be');
  for (const image_record of ['IMG-0', 'NRL-1', 'IMG-']) has(over({ image_record }), 'image_record must be');
});
test('A39: alt text is present, plain, one line and at most 150 characters', () => {
  has(over({ image_alt: undefined }), 'missing image_alt');
  for (const v of ['', '   ', 'Two\nlines']) has(over({ image_alt: v }), 'image_alt must be one line');
  has(over({ image_alt: 'x'.repeat(151) }), 'at most 150');
  assert.deepEqual(over({ image_alt: 'x'.repeat(150) }), []);
  for (const v of ['Image of a chip', 'image of a chip', 'An image of a chip']) has(over({ image_alt: v }), 'must not begin');
});
test('a Lead Only source in a credit line, and an image in the story body, fail', () => {
  has(runChecks({ root: makeData(tmp(), [{ image: fixtureImage(pic, { category: 1, image_credit: 'Image: TipSheet' }) }], { images: true, leadOnly: ['TipSheet'] }), baseLedger: {} }), 'image_credit names or links a Lead Only source');
  has(errors(undefined, { body: '![Alt](https://example.com/a.png)\n' }), 'an image in the story body');
  has(errors(undefined, { body: '![Alt][a]\n\n[a]: https://example.com/a.png\n' }), 'an image in the story body');
});
test('the image file: its place, its ledger hash, and nothing else in the folder', () => {
  const d = data(fixtureImage(pic)); const file = path.join(d, 'content/story-images/en/fixture-story.webp');
  fs.writeFileSync(path.join(d, 'content/story-images/en/other.webp'), pic);
  has(runChecks({ root: d, baseLedger: {} }), 'is not the image of any story');
  fs.rmSync(path.join(d, 'content/story-images/en/other.webp'));
  fs.appendFileSync(file, 'x'); has(runChecks({ root: d, baseLedger: {} }), 'is not the one in the ledger');
  fs.rmSync(file); has(runChecks({ root: d, baseLedger: {} }), 'the image file is missing');
  has(over({ image_file: '../master.webp' }), 'image_file must be');
});
test('the image file: 16:9, 1200 to 1600 px wide, the type its name says', async () => {
  const dir = tmp();
  const problems = async (buffer, name = 'a.webp') => { const f = path.join(dir, name); fs.writeFileSync(f, buffer); return imageFileProblems(f); };
  for (const [w, h] of [[1600, 900], [1200, 675], [1400, 788]]) assert.deepEqual(await problems(await placeholder(w, h)), []);
  assert.deepEqual(await problems(await placeholder(1600, 900, { type: 'jpg' }), 'a.jpg'), []);
  has(await problems(await placeholder(1600, 1000)), '16:9');
  has(await problems(await placeholder(1920, 1080)), 'at most 1600');
  has(await problems(await placeholder(960, 540)), 'at least 1200');
  has(await problems(await placeholder(1600, 900, { type: 'jpg' })), 'not webp');
  has(await problems('not an image'), 'cannot be read');
  has(await checkImageFiles(data(fixtureImage(await placeholder(1600, 1000)))), 'fixture-story.md: the image file must be 16:9');
});
test('A45: the five image fields do not change content_sha256, and a body line that looks like one does', () => {
  const raw = (fields, body = '') => `---\nslug: a\n${fields}---\n${body}`;
  assert.equal(contentHash(raw('')), contentHash(raw('image_file: a\nimage_alt: b\nimage_credit: c\nimage_category: 1\nimage_record: IMG-1\n')));
  assert.notEqual(contentHash(raw('', 'image_alt: one\n')), contentHash(raw('', 'image_alt: two\n')));
  assert.notEqual(contentHash(raw('')), contentHash(raw('image_other: b\n')));
});

test('the converter copies the approved image unchanged, and holds a story with a faulty one', async () => {
  const from = path.join(tmp(), 'x.webp'); fs.writeFileSync(from, pic);
  const args = { image: from, 'image-alt': 'A grey rectangle', 'image-credit': CREDITS[3], 'image-category': '3', 'image-record': 'IMG-4' };
  const read = (a, more) => readImage((k) => a[k], { lang: 'en', slug: 's', on: true, ...more });
  const r = await read(args);
  assert.deepEqual(r.fields, { image_file: 'content/story-images/en/s.webp', image_alt: 'A grey rectangle', image_credit: CREDITS[3], image_category: 3, image_record: 'IMG-4' });
  assert.equal(sha256(r.data), sha256(pic));
  assert.equal(await read({}), null);
  const held = (a, more, re) => assert.rejects(read(a, more), (e) => e instanceof Held && re.test(e.message));
  await held(args, { on: false }, /switched off/);
  await held({ ...args, 'image-alt': undefined }, {}, /missing image_alt/);
  await held({ ...args, 'image-category': '4' }, {}, /category 4/);
  await held({ ...args, image: 'nowhere.webp' }, {}, /not found/);
  await held(args, { leadOnly: ['Unsplash'] }, /Lead Only/);
});
test('an indexable build refuses fixture content, so fixture settings cannot open the gate on the live site', () => {
  const r = spawnSync(process.execPath, ['scripts/check-stories.mjs'], { encoding: 'utf8', env: { ...process.env, AIPF_DATA_DIR: data(fixtureImage(pic)), AIPF_INDEXABLE: '1' } });
  assert.match(r.stderr, /fixture content used on an indexable build/);
});

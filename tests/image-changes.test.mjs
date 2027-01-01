// Changing and removing a story image (spec v0.12, I10 and I11; test A45), on throwaway repositories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addStory, placeholder, fixtureImage, CREDITS, ict } from '../scripts/make-fixture.mjs';
import { IMAGE_FIELDS, sha256 } from '../src/lib/images.mjs';
import { loadStories } from '../src/lib/stories.mjs';
import { MIN, now, repo, launched, has, ledgerOf, change } from './launch-helpers.mjs';

const [photo, second, house] = await Promise.all([placeholder(1600, 900), placeholder(1440, 810), placeholder(1200, 675, { type: 'jpg' })]);
const SLUG = 'pictured';
const stories = [
  { slug: SLUG, headline: 'FIXTURE: a test story with a plain rectangle', published: ict(now - 86400e3), image: fixtureImage(photo) },
  { slug: 'plain', headline: 'FIXTURE: a test story with no image', published: ict(now - 2 * 86400e3) },
];
const open = () => { const r = launched(stories, { images: true }); r.branch('pr'); return r; };
const ledger = (r, slug = SLUG) => JSON.parse(fs.readFileSync(path.join(r.root, ledgerOf(slug)), 'utf8'));
const save = (r, entries, slug = SLUG) => fs.writeFileSync(path.join(r.root, ledgerOf(slug)), JSON.stringify(entries, null, 2));
const hashOf = (r, slug = SLUG) => loadStories(r.root).find((s) => s.fm.slug === slug).hash;

// Puts another image, or none (data null), on a story. Nothing else in the story file changes.
function swap(r, data, { type = 'jpg', category = 4, record = 'IMG-2', credit = CREDITS[category], slug = SLUG } = {}) {
  const file = path.join(r.root, r.file(slug));
  const kept = fs.readFileSync(file, 'utf8').split('\n').filter((l) => !IMAGE_FIELDS.some((k) => l.startsWith(`${k}:`)));
  const dir = path.join(r.root, 'content/story-images/en');
  for (const ext of ['webp', 'jpg']) fs.rmSync(path.join(dir, `${slug}.${ext}`), { force: true });
  if (data) {
    fs.writeFileSync(path.join(dir, `${slug}.${type}`), data);
    const fields = { image_file: `content/story-images/en/${slug}.${type}`, image_alt: 'A plain test rectangle', image_credit: credit, image_category: category, image_record: record };
    kept.splice(1, 0, ...Object.entries(fields).map(([k, v]) => `${k}: ${JSON.stringify(v)}`));
  }
  fs.writeFileSync(file, kept.join('\n'));
}
const entry = (r, before, after, over = {}) => {
  const list = ledger(r);
  save(r, [...list, { lang: 'en', slug: SLUG, seq: list.length + 1, kind: 'Image', decided_at: ict(now - MIN), reason: 'rights query', reference: 'IMG-1', image_sha256_before: before && sha256(before), image_sha256_after: after && sha256(after), ...over }]);
};

test('A45: a rights removal to a house image passes, changes nothing else, and keeps content_sha256', () => {
  const r = open(); const hash = hashOf(r);
  swap(r, house); entry(r, photo, house); r.commit();
  assert.deepEqual(r.check(), []);
  assert.equal(hashOf(r), hash);
  assert.deepEqual(r.git('diff', '--no-renames', '--name-only', 'main', 'HEAD').split('\n').sort(), [`content/story-images/en/${SLUG}.jpg`, `content/story-images/en/${SLUG}.webp`, r.file(SLUG), ledgerOf(SLUG)].sort());
  const lines = r.git('diff', '-U0', 'main', 'HEAD', '--', r.file(SLUG)).split('\n').filter((l) => /^[+-](?![+-]{2})/.test(l));
  assert.ok(lines.length && lines.every((l) => IMAGE_FIELDS.some((k) => l.slice(1).startsWith(`${k}:`))), lines.join('\n'));
  // It can be changed again later, and the first Image entry stays.
  r.merge('pr'); r.branch('next');
  swap(r, second, { type: 'webp', category: 3, record: 'IMG-3' }); entry(r, house, second, { reason: 'A clearer picture', reference: 'NRL-9' }); r.commit();
  assert.deepEqual(r.check(), []);
});
test('A45: where no house image suits the story, the image is taken off (I11)', () => {
  const r = open(); swap(r, null); entry(r, photo, null); r.commit();
  assert.deepEqual(r.check(), []);
});
test('A45: a rights removal with any other change, or to another photo, fails', () => {
  const only = 'a rights removal changes only';
  const cases = [
    ['another line of the story', (r) => r.edit(r.file(SLUG), 'where:', 'rank: 2\nwhere:'), only],
    ['the words of the story', (r) => r.edit(r.file(SLUG), 'Nothing here', 'Something here'), only],
    ['updated and a correction note', (r) => r.edit(r.file(SLUG), 'where:', `updated: "${ict(now)}"\ncorrection: "x"\nwhere:`), only],
    ['another file', (r) => fs.writeFileSync(path.join(r.root, 'notes.txt'), 'x'), only],
    ['another story', (r) => r.edit(r.file('plain'), 'where:', 'rank: 2\nwhere:'), only],
    ['the wrong record', (r) => r.edit(ledgerOf(SLUG), '"IMG-1"', '"IMG-2"'), 'the record of the image taken down'],
  ];
  for (const [name, edit, message] of cases) {
    const r = open(); swap(r, house); entry(r, photo, house); edit(r); r.commit();
    assert.doesNotThrow(() => has(r.check(), message), name);
  }
  const r = open(); swap(r, second, { type: 'webp', category: 3 }); entry(r, photo, second); r.commit();
  has(r.check(), 'may only bring in a house image');
});
test('I10: after launch every image change needs its entry, and every entry a change', () => {
  const none = open(); swap(none, house); none.commit();
  has(none.check(), 'needs one Image ledger entry'); has(none.check(), 'is not the one in the ledger');
  const words = open(); words.edit(words.file(SLUG), 'A plain grey test rectangle', 'Other words'); words.commit();
  has(words.check(), 'needs one Image ledger entry');
  const idle = open(); entry(idle, photo, photo, { reason: 'x', reference: 'NRL-9' }); idle.commit();
  has(idle.check(), 'did not change');
  const old = open(); swap(old, second, { type: 'webp', category: 3 }); entry(old, photo, second, { reason: 'x', reference: 'NRL-0' }); old.commit();
  has(old.check(), 'must be a new Release ID');
});
test('I10: the shape of an Image entry', () => {
  const bad = [
    [{ reason: undefined }, 'missing reason'], [{ reference: undefined }, 'missing reference'], [{ reference: 'NRL-9' }, 'the Story Images record'],
    [{ reason: 'A clearer picture' }, 'a DB03 Release ID'], [{ image_sha256_before: sha256(second) }, 'the image the story had'], [{ image_sha256_after: 'x' }, 'SHA-256 in hex'],
    [{ decided_at: ict(now + 60 * MIN) }, 'in the future'], [{ before_launch: true }, 'before_launch'], [{ content_sha256: sha256('x') }, 'does not belong'],
  ];
  for (const [over, message] of bad) { const r = open(); swap(r, house); entry(r, photo, house, over); r.commit(); has(r.check(), message); }
  const r = open(); change(r, SLUG, 'Correction', [['Nothing here', 'Something here'], ['where:', `updated: "${ict(now)}"\ncorrection: "x"\nwhere:`]], { image_sha256: sha256(photo) }); r.commit();
  has(r.check(), 'image_sha256 is only for');
});
test('A45: an Image entry is never edited or removed later', () => {
  const r = open(); swap(r, house); entry(r, photo, house); r.commit(); r.merge('pr');
  r.branch('edit'); r.edit(ledgerOf(SLUG), 'rights query', 'another reason'); r.commit();
  has(r.check(), 'an earlier ledger entry was changed or removed');
  r.branch('drop'); save(r, ledger(r).slice(0, 1)); r.commit();
  has(r.check(), 'an earlier ledger entry was changed or removed');
});
test('I10: an Image entry leaves corrections and withdrawals working', () => {
  const r = open(); swap(r, house); entry(r, photo, house); r.commit(); r.merge('pr');
  r.branch('correct');
  change(r, SLUG, 'Correction', [['Nothing here', 'Something here'], ['where:', `updated: "${ict(now)}"\ncorrection: "Fixed."\nwhere:`]], { image_sha256: undefined }); r.commit();
  assert.deepEqual(r.check(), []);
  r.branch('gone');
  change(r, SLUG, 'Withdrawal', [['where:', `withdrawn: "${ict(now)}"\nwithdrawn_reason: "Test."\nwhere:`]], { image_sha256: undefined }); r.commit();
  assert.deepEqual(r.check(), []);
});
test('I10: before launch a different image comes with a new approved version, and there is no Image entry', () => {
  const closed = () => { const r = repo(stories, { images: true }); r.branch('pr'); return r; };
  const r = closed(); swap(r, house); change(r, SLUG, 'Correction', [], { before_launch: true, image_sha256: sha256(house) }); r.commit();
  assert.deepEqual(r.check(), []);
  const silent = closed(); silent.edit(silent.file(SLUG), 'A plain grey test rectangle', 'Other words'); silent.commit();
  has(silent.check(), 'needs a new approved version');
  const early = closed(); swap(early, house); entry(early, photo, house); early.commit();
  has(early.check(), 'there is no Image entry before launch');
  const fresh = closed(); addStory(fresh.root, { slug: 'new', headline: 'FIXTURE: a new test story with an image', published: ict(now - MIN), image: fixtureImage(second) }); fresh.commit();
  assert.deepEqual(fresh.check(), [], 'a new story needs no Image entry');
});
test('A37: the launch pull request cannot switch images on', () => {
  const r = repo(stories.slice(1)); r.branch('launch'); r.prepare(); r.edit('wrangler.jsonc', '"IMAGES": "0"', '"IMAGES": "1"'); r.commit();
  has(r.check(), 'may change only LAUNCHED and LAUNCHED_AT');
});

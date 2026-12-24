// Before launch the public must see only Coming Soon and Privacy.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const TEST = 'https://aiplainfacts-website.example.workers.dev';
const env = (LAUNCHED) => ({ LAUNCHED, ASSETS: { fetch: async (r) => new Response(new URL(r.url).pathname, { status: r.url.includes('missing') ? 404 : 200 }) } });
const get = async (url, { signedIn = false, launched } = {}) => {
  const r = await worker.fetch(new Request(url, { headers: signedIn ? { 'Cf-Access-Jwt-Assertion': 'x' } : {} }), env(launched));
  return r.status === 200 ? r.text() : `${r.status} ${r.headers.get('Location')}`;
};

test('before launch, the public gets Coming Soon, Privacy and nothing else', async () => {
  for (const host of ['https://aiplainfacts.com', TEST]) {
    assert.equal(await get(`${host}/`), '/coming-soon/');
    assert.equal(await get(`${host}/privacy/`), '/coming-soon/privacy/');
    for (const p of ['/_astro/a.css', '/brand/logo/wordmark.svg', '/robots.txt']) assert.equal(await get(host + p), p);
    for (const p of ['/about/', '/about', '/archive/', '/contact/', '/corrections/', '/stories/x/', '/index.html', '/privacy/index.html', '/coming-soon/', '/sitemap-index.xml', '/news-sitemap.xml', '/constructor', '//about/', '/brand/missing.svg', '/_astro/missing.css', '/brand/../about/', '/brand/%2e%2e/about/'])
      assert.equal(await get(host + p), '302 /', host + p);
  }
});

test('the sign-in header opens the full site on test addresses only', async () => {
  assert.equal(await get(`${TEST}/about/`, { signedIn: true }), '/about/');
  assert.equal(await get(`${TEST}/`, { signedIn: true }), '/');
  assert.equal(await get('https://aiplainfacts.com/about/', { signedIn: true }), '302 /');
  assert.equal(await get('https://aiplainfacts.com/', { signedIn: true }), '/coming-soon/');
});

test('after launch, everything is served', async () => {
  assert.equal(await get('https://aiplainfacts.com/about/', { launched: '1' }), '/about/');
  assert.equal(await get('https://aiplainfacts.com/about/', { launched: '0' }), '302 /');
});

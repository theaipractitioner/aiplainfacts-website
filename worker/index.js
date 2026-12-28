// Until launch, the public sees only Coming Soon and Privacy. The full site is served only on the test and
// preview addresses, and only to requests that came through the Cloudflare Access sign-in.
// Cloudflare Access does the real check, before this script runs. The header test below is a second catch: if
// Access is ever switched off, an ordinary visitor to a test address gets Coming Soon, not the full site.
// To launch: see "The launch" in docs/README.md. LAUNCHED and LAUNCHED_AT change together, in one pull request.
const HOLDING = { '/': '/coming-soon/', '/privacy/': '/coming-soon/privacy/' };
const OPEN = /^\/(?:_astro|brand)\/|^\/robots\.txt$/;
const TEST_HOST = /\.workers\.dev$/;

export default {
  async fetch(request, env) {
    if (env.LAUNCHED === '1') return env.ASSETS.fetch(request);
    const url = new URL(request.url);
    const signedIn = TEST_HOST.test(url.hostname) && request.headers.has('Cf-Access-Jwt-Assertion');
    if (signedIn) return env.ASSETS.fetch(request);
    if (OPEN.test(url.pathname)) {
      const file = await env.ASSETS.fetch(request);
      if (file.status !== 404) return file; // the 404 page carries the full menu, so the public never gets it
    }
    const holding = Object.hasOwn(HOLDING, url.pathname) && HOLDING[url.pathname];
    if (holding) return env.ASSETS.fetch(new Request(new URL(holding, url), request));
    // 302, never cached: these addresses must work normally the moment the site launches.
    return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  },
};

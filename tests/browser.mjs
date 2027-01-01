// A real Chrome for the tests that need one (A42, A43), driven over its own debugging socket, so nothing extra is installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';

export const CHROME = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', ico: 'image/x-icon', woff2: 'font/woff2' };

// Serves a built site as the host does: text compressed, pictures and fonts as they are. Pictures come late, so that a shift would show.
export async function serve(dir, { imageDelay = 400 } = {}) {
  const server = http.createServer(async (q, s) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    const file = path.join(dir, p.endsWith('/') ? `${p}index.html` : p);
    if (!fs.existsSync(file)) { s.writeHead(404).end(); return; }
    if (p.startsWith('/story-images/')) await new Promise((r) => setTimeout(r, imageDelay));
    const ext = path.extname(file).slice(1);
    const text = ['html', 'css', 'svg'].includes(ext);
    const body = fs.readFileSync(file);
    s.writeHead(200, { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', ...(text && { 'Content-Encoding': 'gzip' }) }).end(text ? zlib.gzipSync(body) : body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

export async function browser() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aipf-chrome-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((done, fail) => {
    let text = '';
    const timer = setTimeout(() => fail(new Error(`Chrome did not start: ${text}`)), 30e3);
    proc.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/\S+/); if (m) { clearTimeout(timer); done(m[0]); } });
  });
  const ws = new WebSocket(address);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });
  const waiting = new Map(); const listeners = new Set(); let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.fail(new Error(m.error.message)); else w.done(m.result); } else for (const l of listeners) l(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => { id += 1; waiting.set(id, { done, fail }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  // Opens one page at one size with an empty cache. Returns what `measure` (run in the page) gives, and every request with its bytes.
  async function visit(url, { width, height, scale = 3, measure }) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const on = (method, params) => send(method, params, sessionId);
    const requests = new Map(); let loaded; const load = new Promise((r) => { loaded = r; });
    const listen = (m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Network.requestWillBeSent') requests.set(m.params.requestId, { url: m.params.request.url, bytes: 0 });
      if (m.method === 'Network.loadingFinished') requests.get(m.params.requestId).bytes = m.params.encodedDataLength;
      if (m.method === 'Page.loadEventFired') loaded();
    };
    listeners.add(listen);
    await Promise.all([on('Page.enable'), on('Network.enable'), on('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: true })]);
    await on('Page.addScriptToEvaluateOnNewDocument', { source: 'window.shifts=[];new PerformanceObserver(l=>{for(const e of l.getEntries())shifts.push(e.value)}).observe({type:"layout-shift",buffered:true})' });
    await on('Page.navigate', { url });
    await load;
    const { result, exceptionDetails } = await on('Runtime.evaluate', { expression: `(async()=>{await document.fonts.ready;await new Promise(r=>setTimeout(r,300));return (${measure})()})()`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    listeners.delete(listen);
    await send('Target.disposeBrowserContext', { browserContextId });
    return { value: result.value, requests: [...requests.values()] };
  }
  const close = async () => {
    const gone = new Promise((r) => proc.once('exit', r));
    await send('Browser.close').catch(() => {});
    await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
    proc.kill(); ws.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { visit, close };
}

/**
 * Requests, bytes and times up to the title menu, and from there until the car can be driven, on the real map: the plain
 * modules, the package, and the package split at its dynamic imports.
 *   node tools/publish/measure.mjs [--runs 2] [--latency 150] [--mbit 8]
 *
 * HTTP/2 with gzip as a content network serves the page; round trips and bandwidth are slowed
 * by the browser. The times hold this machine's software rendering: compare them only with
 * each other. Needs `openssl` for a throw-away certificate.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createSecureServer } from 'node:http2';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { acquire } from '../../tests/e2e/lib/semaphore.mjs';
import { bundle } from './bundle.mjs';
import { stage } from './stage.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp',
};
const option = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  const value = i < 0 ? fallback : Number(process.argv[i + 1]);
  if (!(value > 0)) throw new Error(`--${name} needs a positive number`);
  return value;
};
const RUNS = option('runs', 2);
const LATENCY = option('latency', 150);
const MBIT = option('mbit', 8);

/** Serve `dir`, noting every request. `overrides`: path → bytes. */
async function serveFast(dir, tls, overrides, log) {
  const cache = new Map();
  const server = createSecureServer({ ...tls, allowHTTP1: true }, async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'https://localhost').pathname);
    try {
      if (!cache.has(path)) {
        const file = normalize(join(dir, path));
        if (!file.startsWith(dir) || !TYPES[extname(file)]) throw new Error('not served');
        const raw = overrides[path] || await readFile(file);
        const zip = /\.(html|js|mjs|json)$/.test(file);
        cache.set(path, { raw: raw.length, body: zip ? gzipSync(raw) : raw, zip });
      }
      const { raw, body, zip } = cache.get(path);
      log.push({ path, raw, sent: body.length });
      res.writeHead(200, { 'content-type': TYPES[extname(path)], 'content-length': body.length, ...(zip ? { 'content-encoding': 'gzip' } : {}) });
      res.end(body);
    } catch {
      log.push({ path, raw: 0, sent: 0, missing: true });
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  return { origin: `https://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => { server.close(done); server.closeAllConnections?.(); }) };
}

/** Runs in the page before its scripts: notes when the code first speaks, when the menu is there, and when a car stands ready after Play. */
function watch() {
  const t = window.__times = {};
  const look = () => {
    const status = document.getElementById('card-percent');
    if (!t.code && status && status.textContent) t.code = performance.now();
    const ctx = window.__game && window.__game.ctx;
    if (!t.title && ctx && ctx.game.phase === 'title') t.title = performance.now();
    if (ctx && ctx.game.phase === 'play' && !ctx.time.paused && (ctx.systems.freedrive.car || ctx.systems.freedrive.waiting)) t.drive = performance.now();
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

async function load(dir, tls, overrides) {
  const log = [];
  const server = await serveFast(dir, tls, overrides, log);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 640, height: 360 }, ignoreHTTPSErrors: true });
    await context.route(/^https:\/\/fonts\./, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await context.addInitScript(watch);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: LATENCY, downloadThroughput: (MBIT * 1e6) / 8, uploadThroughput: (MBIT * 1e6) / 8,
    });
    await page.goto(`${server.origin}/index.html?world=data&quality=low`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__times && window.__times.title, null, { timeout: 300000 });
    const requests = log.slice();
    await page.evaluate(() => {
      window.__times.play = performance.now();
      document.querySelector('#card-menu li:first-child button').click();
    });
    await page.waitForFunction(() => window.__times.drive, null, { timeout: 300000 });
    const later = log.slice(requests.length);
    const times = await page.evaluate(() => ({ paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, ...window.__times }));
    errors.push(...await page.evaluate(() => window.__game.errors.map((e) => e.message)));
    if (errors.length) throw new Error(errors.join('\n'));
    times.drive -= times.play;
    return { requests, later, times };
  } finally {
    await browser.close();
    await server.close();
  }
}

const sum = (list, key) => list.reduce((s, r) => s + r[key], 0);
const share = (list) => ({ requests: list.length, raw: sum(list, 'raw'), gzip: sum(list, 'sent') });

const scratch = await mkdtemp(join(tmpdir(), 'marginal-measure-'));
const { repo, dist, close } = await stage();
let release = async () => {};
try {
  const [key, cert] = [join(scratch, 'key.pem'), join(scratch, 'cert.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const tls = { key: await readFile(key), cert: await readFile(cert) };
  const parts = (await bundle({ root: repo, split: true })).files;
  const split = Object.fromEntries(parts.map((f) => ['/' + f.as, Buffer.from(f.bytes)]));
  const forms = { modules: [repo, {}], package: [dist, {}], split: [dist, split] };
  release = await acquire('dist.measure');
  console.log(`${LATENCY} ms, ${MBIT} Mbit/s, ${RUNS} run(s); times in ms, the least of the runs`);
  const results = {};
  for (let i = 0; i < RUNS; i++) {
    for (const [name, [dir, overrides]] of Object.entries(forms)) (results[name] ||= []).push(await load(dir, tls, overrides));
  }
  for (const [name, runs] of Object.entries(results)) {
    const { requests, later } = runs[0];
    const library = (r) => r.path.startsWith('/node_modules/');
    const data = (r) => r.path.startsWith('/data/');
    const least = (k) => Math.round(Math.min(...runs.map((r) => r.times[k])));
    console.log(name, JSON.stringify({
      code: share(requests.filter((r) => !library(r) && !data(r))), data: share(requests.filter(data)),
      libraries: share(requests.filter(library)), missing: requests.filter((r) => r.missing).map((r) => r.path),
      times: { firstPaint: least('paint'), codeRuns: least('code'), title: least('title'), playToDriving: least('drive') },
      // What `loadRest` had asked for by then; it goes on in the background.
      menuToDriving: share(later), beforeDriving: share([...requests, ...later].filter((r) => !library(r))),
    }));
  }
} finally {
  await release();
  await close();
  await rm(scratch, { recursive: true, force: true });
}

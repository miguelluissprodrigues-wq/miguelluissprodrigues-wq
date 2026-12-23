/**
 * Loads the fixture world in Chromium over HTTP from a plain module script and compares a
 * few answers with Node.   node tests/lib/world-browser-check.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFromDisk } from './node-world.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { js: 'text/javascript', json: 'application/json', png: 'image/png' };
const PAGE = `<!doctype html><meta charset="utf-8"><title>world</title><script type="module">
import { loadWorld } from '/src/world/data/index.js';
const get = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error(path + ' ' + r.status); return r; };
window.result = (async () => {
  const world = await loadWorld({ baseUrl: '/tests/fixtures/world/', fetchJson: async (p) => (await get(p)).json(),
    fetchBytes: async (p) => (await get(p)).arrayBuffer() });
  return (${probe})(world);
})();
</script>`;

/** Runs in the page and in Node; must be self-contained. */
async function probe(world) {
  const before = world.surfaceAt(-300, 160);
  const tile = await world.loadTile(0, 1);
  const chart = await world.loadChart();
  const backdrop = await world.loadBackdrop();
  const route = world.roads.route(16, 11, { metric: 'distance' });
  let sum = 0;
  for (const v of world.heightGrid) sum = (sum * 31 + v) >>> 0;
  return {
    heights: [[-280, -480], [-163.2, -247.6], [350, 150]].map(([x, z]) => world.heightAt(x, z)),
    before, surface: world.surfaceAt(-300, 160), tile: [tile.key, tile.surf.count, tile.props.count],
    route: Array.from(route.edges), length: route.length, chart: [chart.land.count, chart.depth.count, Array.from(chart.land.xz)],
    backdrop: backdrop.height[2000], heightHash: sum, anchor: world.anchor('activity.bridge'), zone: world.zoneAt(350, 150),
  };
}

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
  if (path === '/favicon.ico') return res.writeHead(204).end();
  try {
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) throw new Error('outside');
    const body = await readFile(file);
    return res.writeHead(200, { 'content-type': TYPES[path.split('.').pop()] || 'application/octet-stream' }).end(body);
  } catch {
    return res.writeHead(404).end();
  }
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const got = await page.evaluate(() => window.result);
  assert.deepEqual(problems, []);
  assert.deepEqual(got, await probe(await loadFromDisk()));
  console.log('browser equals Node:', JSON.stringify({ ...got, chart: got.chart.slice(0, 2) }));
} finally {
  await browser.close();
  server.close();
}

/**
 * Script time of every system for the ten densest tiles, best of five, one tile at a time (rings cut down to it):
 *   node tests/perf/stream.cost.mjs [--tier high] [--n 10] [--passes 5] [--slow 1]
 * In Node: reading and decoding the file, the class grid. In the browser, without a frame loop: every scheduler job by label.
 */
import { readFile } from 'node:fs/promises';
import { probe } from './stream.probe.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const { loadFromDisk } = await import(new URL('tests/lib/node-world.mjs', root).href);
const data = await import(new URL('src/world/data/index.js', root).href);
const tier = arg('tier', 'high'); const n = Number(arg('n', 10)); const passes = Number(arg('passes', 5)); const slow = Number(arg('slow', 1));

const dir = new URL('data/', root).pathname;
const world = await loadFromDisk(dir);
const dense = [];
for (const key of world.tileSet) {
  const [ix, iz] = key.split('_').map(Number);
  const t = data.decodeTile(JSON.parse(await readFile(`${dir}tiles/t_${key}.json`, 'utf8')), ix, iz, world);
  dense.push({ key, ix, iz, weight: t.bld.xz.length / 2 + t.surf.count * 8 + t.kerbs.count * 6 + t.barriers.count * 4 + t.props.count * 4 + t.trees.count, bld: t.bld.count, props: t.props.count, trees: t.trees.count });
}
dense.sort((a, b) => b.weight - a.weight);
const list = dense.slice(0, n);
const best = (fn) => { let m = Infinity; for (let i = 0; i < passes; i++) { const t = performance.now(); fn(); m = Math.min(m, performance.now() - t); } return m; };
for (const t of list) {
  const text = await readFile(`${dir}tiles/t_${t.key}.json`, 'utf8');
  await world.loadTile(t.ix, t.iz);
  t.node = { decode: best(() => data.decodeTile(JSON.parse(text), t.ix, t.iz, world)), grid: best(() => data.buildSurfaceGrid(world.getTile(t.ix, t.iz), world)) };
}
console.log('Node, best of', passes, list.map((t) => `${t.key} (${t.bld} houses) decode ${t.node.decode.toFixed(1)} grid ${t.node.grid.toFixed(1)}`).join('; '));

const session = await launch({ task: 'perf.cost', page: 'index', world: 'data', quality: tier, test: true, viewport: { width: 96, height: 54 }, init: `(${probe})()` });
try {
  const { page, game } = session;
  await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
  await game.step(5);
  await game.settle();
  if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  const costs = await game.eval(async ([tiles, times]) => {
    const g = window.__game; const { ctx } = g; const sp = window.__sp;
    sp.draw = false;
    Object.assign(ctx.config.knobs, { lod0Radius: 1, lod1Radius: 1 });
    const { bounds, tileSize } = ctx.world;
    const out = {};
    for (let i = 0; i < times; i++) {
      for (const [ix, iz] of tiles) {
        ctx.stream.setFocus(bounds.xMin + (ix + 0.5) * tileSize, bounds.zMin + (iz + 0.5) * tileSize);
        sp.jobs.length = 0;
        await ctx.stream.settle();
        const key = ix + '_' + iz; const sum = {};
        for (const j of sp.jobs) if (j.k === key && j.end === 'done') { sum[j.l] = (sum[j.l] || 0) + j.ms; sum[j.l + '#'] = Math.max(sum[j.l + '#'] || 0, j.max); }
        const o = out[key] ||= {};
        for (const [l, ms] of Object.entries(sum)) o[l] = Math.min(o[l] ?? Infinity, ms);
      }
    }
    return out;
  }, [list.map((t) => [t.ix, t.iz]), passes]);
  const labels = [...new Set(Object.values(costs).flatMap((o) => Object.keys(o)))].filter((l) => !l.endsWith('#'));
  console.log(`\n${tier}, ${slow}x, best of ${passes}; ms a tile (longest slice)\n${'tile'.padEnd(8)}${labels.map((l) => l.slice(0, 16).padStart(18)).join('')}${'all'.padStart(8)}`);
  const total = {};
  for (const t of list) {
    const o = costs[t.key]; const all = labels.reduce((s, l) => s + (o[l] || 0), 0);
    for (const l of labels) (total[l] ||= []).push(o[l] || 0);
    console.log(t.key.padEnd(8) + labels.map((l) => `${(o[l] || 0).toFixed(0)} (${(o[l + '#'] || 0).toFixed(1)})`.padStart(18)).join('') + all.toFixed(0).padStart(8));
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  console.log('mean    ' + labels.map((l) => mean(total[l]).toFixed(0).padStart(18)).join('') + labels.reduce((s, l) => s + mean(total[l]), 0).toFixed(0).padStart(8));
} finally {
  await session.abort();
}

/**
 * Which functions the tile jobs spend their time in: the densest tiles are built one at a time without a frame loop while the main thread is
 * sampled.   node tests/perf/world.profile.mjs [--tier high] [--n 6] [--passes 2] [--top 40] [--only physics|buildings|terrain|streets|flora] [--system terrain]
 * `--system`: only its jobs run. Prints the time of each job label, then self and total time by function. `PERF_ROOT`: measure a copy of the project.
 */
import { readFile } from 'node:fs/promises';
import { probe } from './stream.probe.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const { loadFromDisk } = await import(new URL('tests/lib/node-world.mjs', root).href);
const { decodeTile } = await import(new URL('src/world/data/index.js', root).href);
const tier = arg('tier', 'high'); const n = Number(arg('n', 6)); const passes = Number(arg('passes', 2)); const top = Number(arg('top', 40)); const only = arg('only', '');

const dir = new URL('data/', root).pathname;
const world = await loadFromDisk(dir);
const list = [];
for (const key of world.tileSet) {
  const [ix, iz] = key.split('_').map(Number);
  const t = decodeTile(JSON.parse(await readFile(`${dir}tiles/t_${key}.json`, 'utf8')), ix, iz, world);
  list.push([ix, iz, t.bld.xz.length / 2 + t.surf.count * 8 + t.kerbs.count * 6 + t.barriers.count * 4 + t.props.count * 4 + t.trees.count]);
}
list.sort((a, b) => b[2] - a[2]);

const session = await launch({ task: 'perf.profile', page: 'index', world: 'data', quality: tier, test: true, viewport: { width: 96, height: 54 }, init: `(${probe})()` });
try {
  const { page, game } = session;
  await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
  await game.step(5);
  await game.settle();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  const run = (times) => game.eval(async ([tiles, count]) => {
    const { ctx } = window.__game; const sp = window.__sp;
    sp.draw = false;
    Object.assign(ctx.config.knobs, { lod0Radius: 1, lod1Radius: 1 });
    const { bounds, tileSize } = ctx.world;
    const sum = {};
    for (let i = 0; i < count; i++) {
      for (const [ix, iz] of tiles) {
        ctx.stream.setFocus(bounds.xMin + (ix + 0.5) * tileSize, bounds.zMin + (iz + 0.5) * tileSize);
        sp.jobs.length = 0;
        await ctx.stream.settle();
        for (const j of sp.jobs) if (j.end === 'done') { const o = sum[j.l] ||= [0, 0]; o[0] += j.ms; o[1] = Math.max(o[1], j.max); }
      }
    }
    return sum;
  }, [list.slice(0, n), times]);
  const system = arg('system', '');
  await game.eval((id) => {
    const s = window.__game.ctx.scheduler; const add = s.add;
    if (id) s.add = function filtered(fn, o = {}) { return o.tile && !(o.label || '').startsWith(id) && !(o.label || '').startsWith('core') ? Promise.resolve() : add.call(this, fn, o); };
  }, system);
  await run(1);
  await cdp.send('Profiler.start');
  const sums = await run(passes);
  const { profile } = await cdp.send('Profiler.stop');
  for (const [label, [ms, max]] of Object.entries(sums).sort((a, b) => b[1][0] - a[1][0])) console.log(label.padEnd(24), (ms / passes / n).toFixed(1).padStart(8), 'ms a tile, longest slice', max.toFixed(1));
  const byId = new Map(profile.nodes.map((x) => [x.id, x]));
  const parent = new Map();
  for (const x of profile.nodes) for (const c of x.children || []) parent.set(c, x.id);
  const name = (x) => `${x.callFrame.functionName || '(anonymous)'} ${x.callFrame.url.split('/src/').pop().split('/node_modules/').pop()}:${x.callFrame.lineNumber + 1}`;
  const self = new Map(); const total = new Map();
  let all = 0;
  profile.samples.forEach((id, k) => {
    const dt = (profile.timeDeltas[k] || 0) / 1000;
    const seen = new Set();
    for (let at = id; at !== undefined; at = parent.get(at)) seen.add(name(byId.get(at)));
    if (only && ![...seen].some((s) => s.includes(only))) return;
    if (!only && ![...seen].some((s) => s.startsWith('_slice'))) return;
    all += dt;
    const s = name(byId.get(id));
    self.set(s, (self.get(s) || 0) + dt);
    for (const f of seen) total.set(f, (total.get(f) || 0) + dt);
  });
  const show = (title, map) => {
    console.log(`\n${title} (ms a tile, share)`);
    for (const [f, ms] of [...map].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log((ms / passes / n).toFixed(1).padStart(8), ((100 * ms) / all).toFixed(1).padStart(6) + ' %', f);
  };
  show('self', self);
  show('total', total);
} finally {
  await session.abort();
}

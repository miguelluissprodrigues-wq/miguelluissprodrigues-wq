/**
 * Processor time (not clock time) that each system's tile jobs take for the densest tiles, so that other work on the machine hardly counts:
 *   node tests/perf/world.cpu.mjs [--tier high] [--n 5] [--passes 3] [--systems terrain,buildings,streets,flora,physics]
 * For one system after the other the tiles are built with only its jobs let through; the main thread's own clock is read before and after
 * (`Performance.setTimeDomain('threadTicks')`), less what a pass without any jobs takes. `PERF_ROOT`: measure a copy of the project.
 */
import { readFile } from 'node:fs/promises';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const { loadFromDisk } = await import(new URL('tests/lib/node-world.mjs', root).href);
const { decodeTile } = await import(new URL('src/world/data/index.js', root).href);
const tier = arg('tier', 'high'); const n = Number(arg('n', 5)); const passes = Number(arg('passes', 3));
const systems = arg('systems', 'terrain,buildings,streets,flora,physics').split(',');

const dir = new URL('data/', root).pathname;
const world = await loadFromDisk(dir);
const list = [];
for (const key of world.tileSet) {
  const [ix, iz] = key.split('_').map(Number);
  const t = decodeTile(JSON.parse(await readFile(`${dir}tiles/t_${key}.json`, 'utf8')), ix, iz, world);
  list.push([ix, iz, t.bld.xz.length / 2 + t.surf.count * 8 + t.kerbs.count * 6 + t.barriers.count * 4 + t.props.count * 4 + t.trees.count]);
}
list.sort((a, b) => b[2] - a[2]);
const session = await launch({ task: 'perf.cpu', page: 'index', world: 'data', quality: tier, test: true, viewport: { width: 96, height: 54 } });
try {
  const { page, game } = session;
  await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
  await game.step(5);
  await game.settle();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.setTimeDomain', { timeDomain: 'threadTicks' }).catch(() => {});
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const cpu = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000;
  await game.eval(() => {
    const { ctx } = window.__game; const s = ctx.scheduler; const add = s.add;
    Object.assign(ctx.config.knobs, { lod0Radius: 1, lod1Radius: 1 });
    window.__only = null;
    s.add = function filtered(fn, o = {}) {
      const id = (o.label || '').split('.')[0];
      if (o.tile && window.__only !== null && id !== 'core' && id !== window.__only) return Promise.resolve();
      return add.call(this, fn, o);
    };
  });
  const run = (only) => game.eval(async ([tiles, o]) => {
    const { ctx } = window.__game; const { bounds, tileSize } = ctx.world;
    window.__only = o;
    for (const [ix, iz] of tiles) {
      ctx.stream.setFocus(bounds.xMin + (ix + 0.5) * tileSize, bounds.zMin + (iz + 0.5) * tileSize);
      await ctx.stream.settle();
    }
  }, [list.slice(0, n), only]);
  const time = async (only) => {
    await run(only);
    let best = Infinity;
    for (let i = 0; i < passes; i++) {
      const t = await cpu();
      await run(only);
      best = Math.min(best, (await cpu()) - t);
    }
    return best / n;
  };
  const none = await time('nothing');
  const out = [];
  for (const id of systems) out.push([id, (await time(id)) - none]);
  console.log(`${tier}, processor ms a tile, best of ${passes} passes over the ${n} densest tiles (LOD1 and four LOD0 quadrants), ${none.toFixed(1)} of stream taken off:`);
  console.log(out.map(([id, ms]) => `${id} ${ms.toFixed(0)}`).join(', ') + `, all ${out.reduce((s, [, ms]) => s + ms, 0).toFixed(0)}`);
} finally {
  await session.abort();
}

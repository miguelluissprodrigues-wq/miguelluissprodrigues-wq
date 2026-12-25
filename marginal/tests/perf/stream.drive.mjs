/**
 * How far streaming is behind the player, in real time on a tiny canvas with a slowed processor. One browser, one tier:
 *   node tests/perf/stream.drive.mjs --tier high --slow 4 [--parts start,walk,town,a5] [--town 50] [--a5 120] [--net] [--out <file.json>]
 * PERF_ROOT: another copy of the project to measure (default: this one). `stream.report.mjs` turns the JSON into tables.
 */
import { writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { probe } from './stream.probe.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const { open } = await import(process.env.PERF_LIB || './lib.mjs');      // the phone session of tests/perf: page, tiny canvas, muted drawing, throttling
const tier = arg('tier', 'high');
const slow = Number(arg('slow', 4));
const parts = arg('parts', 'start,walk,town,a5').split(',');
const out = arg('out', `/tmp/stream-${tier}-${slow}.json`);

const session = await open({ throttle: slow, quality: tier });
const { page } = session;
const game = { eval: session.eval, teleport: (...a) => session.eval((v) => window.__game.teleport(...v), a) };
const load = [];
await game.eval(probe, true);
const calm = await game.eval(() => window.__sp.pace());
await session.throttle(slow);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), tier, slow + 'x', ...a);
const mark = async (name) => {
  const pace = await game.eval(() => window.__sp.pace());
  load.push([name, loadavg()[0], pace]);
  say(name, 'load', loadavg()[0].toFixed(1), 'pace', pace.join('/'));
  return game.eval((n) => window.__sp.mark(n), name);
};
const wait = (s) => new Promise((r) => { setTimeout(r, s * 1000); });
/** Seconds until nothing of a tile is queued any more. */
const drained = (limit = 60) => game.eval(async (most) => {
  const { stream, scheduler } = window.__game.ctx;
  const t0 = performance.now();
  while (performance.now() - t0 < most * 1000) {
    if (stream._wanted === 0 && scheduler.tileJobs() === 0) return (performance.now() - t0) / 1000;
    await new Promise((r) => { requestAnimationFrame(r); });
  }
  return -1;
}, limit);
const go = (from, to, kmh, seconds) => game.eval(async ([a, b, v, s]) => {
  const { ctx } = window.__game;
  const { laneRoute } = await import(window.__MARGINAL_ROOT__ + 'src/vehicles/autodrive.js');
  const points = laneRoute(ctx.world, { x: a[0], z: a[1] }, { x: b[0], z: b[1] });
  if (!points) throw new Error('no route');
  return window.__sp.go(points, v, s);
}, [from, to, kmh, seconds]);
const wheel = async (x, z, h) => {
  await game.teleport(x, z, h);
  await game.eval(async () => {
    const g = window.__game;
    g.ctx.input.releaseAll?.();
    if (!g.ctx.systems.player.vehicle) g.cmd['freedrive.reset']();
  });
  await wait(1);
};

setTimeout(() => { say('gave up'); process.exit(2); }, 1000 * Number(arg('limit', 900))).unref();
const result = { tier, slow, calm, results: {} };
try {
  await mark('title');
  await game.eval(() => window.__sp.addRail());
  result.results.start = await session.play();
  await mark('play');
  if (parts.includes('start')) {
    result.results.startDrained = await drained(90);
    await mark('start drained');
    result.results.farDone = await game.eval(async () => {
      const { ctx } = window.__game; const t0 = performance.now();
      while (!ctx.stream.ready && performance.now() - t0 < 90000) await new Promise((r) => { requestAnimationFrame(r); });
      return (performance.now() - t0) / 1000;
    });
    say('far field after', result.results);
  }
  if (parts.includes('walk')) {
    await game.eval(async () => {
      const g = window.__game; const { ctx } = g;
      const { laneRoute } = await import(window.__MARGINAL_ROOT__ + 'src/vehicles/autodrive.js');
      const p = ctx.systems.player.position;
      const route = laneRoute(ctx.world, { x: p.x, z: p.z }, { x: -330, z: 330 }) || [];
      let i = 1;
      window.__sp.walk = () => {
        const { x, z } = ctx.systems.player.position;
        while (i < route.length - 1 && Math.hypot(route[i][0] - x, route[i][1] - z) < 4) i++;
        if (route[i]) g.cmd['player.look'](Math.atan2(route[i][0] - x, -(route[i][1] - z)));
      };
    });
    await mark('walk');
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await wait(Number(arg('walk', 60)));
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    await game.eval(() => { window.__sp.walk = null; });
    await mark('walk end');
    result.results.walkDrain = await drained();
  }
  const town = Number(arg('town', 50));
  if (parts.includes('town')) {
    await wheel(-13, 188, -0.63);
    await drained();
    await mark('town');
    result.results.town = await go([-13, 188], [1866, -330], town, Number(arg('seconds', 120)));
    await mark('town end');
    result.results.townDrain = await drained();
    await mark('town drained');
  }
  if (parts.includes('a5')) {
    await wheel(-1700, -2465, 1.26);
    await drained();
    await mark('a5');
    result.results.a5 = await go([-1700, -2465], [Number(arg('a5x', 5200)), Number(arg('a5z', -2600))], Number(arg('a5', 120)), Number(arg('seconds', 120)));
    await mark('a5 end');
    result.results.a5Drain = await drained();
    await mark('a5 drained');
  }
} catch (error) {
  result.error = String(error.stack || error);
  console.log(result.error);
}
const data = await game.eval(() => {
  const { jobs, frames, tiles, quads, long, marks, got, park = [], lost = {} } = window.__sp;
  const { bounds, tileSize, tilesX, tilesZ, manifest } = window.__game.ctx.world;
  return JSON.stringify({ jobs, frames, tiles, quads, long, marks, got, park, lost: Object.keys(lost), world: { bounds, tileSize, tilesX, tilesZ, files: [...manifest.tiles] }, knobs: window.__game.ctx.config.knobs, errors: window.__game.errors.map((e) => e.id + ' ' + e.where + ' ' + e.message) });
});
await writeFile(out, JSON.stringify({ ...result, load, problems: session.problems, ...JSON.parse(data) }));
say(JSON.stringify(result.results), 'errors', JSON.parse(data).errors.slice(0, 5));
await session.close();
process.exit(0);

/**
 * What the player sees while the map is being built: plays by the clock on a slowed processor and a tiny canvas, and at given seconds stops
 * everything, draws the picture at the size of the phone as it is (`-late`), then lets the queue run empty and draws it again (`-done`), and goes on.
 *
 *   node tests/perf/look.mjs --part town|a5|walk [--at 25,60,90,120] [--throttle 4] [--quality high] [--view wide] --dir <folder>
 */
import { mkdir } from 'node:fs/promises';
import { open } from './lib.mjs';

const args = process.argv.slice(2);
const value = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
const part = value('part', 'town'); const dir = value('dir', '/tmp'); const tier = value('quality', 'high');
const throttle = Number(value('throttle', 4));
const PARTS = { town: { from: [-13, 188, -0.63], to: [2560, -185], speed: 50 }, a5: { from: [-1700, -2465, 1.26], to: [3400, -3200], speed: 120 }, walk: {} };
const { from, to, speed } = PARTS[part];
await mkdir(dir, { recursive: true });
const s = await open({ throttle, quality: tier, view: value('view', 'wide'), passes: true });
const missing = () => s.eval(() => {
  const { ctx } = window.__game; const by = {}; let near = 0; const p = ctx.systems.player.position;
  for (const j of ctx.scheduler._queue) { by[j.label] = (by[j.label] || 0) + 1; if (j.tile && j.distance < 250) near++; }
  return { x: Math.round(p.x), z: Math.round(p.z), kmh: Math.round(ctx.systems.player.speed * 3.6), queue: ctx.scheduler.pending, near, by, tiles: ctx.stream.active.size, calls: ctx.gfx._counts.calls.main };
});
const shoot = async (name) => {
  await s.eval(async () => {
    window.__perf.size(true);
    for (let i = 0; i < 4; i++) await new Promise((r) => { requestAnimationFrame(r); });
  });
  const file = `${dir}/${tier}-${part}-${name}.png`;
  await s.page.screenshot({ path: file, timeout: 300000 });
  await s.eval(() => window.__perf.size(false));
  console.log(file);
};
try {
  console.log('K6', JSON.stringify(await s.play()));
  const t0 = Date.now();
  if (from) {
    await s.eval(async ([x, z, h]) => { await window.__game.teleport(x, z, h); if (!window.__game.ctx.systems.player.vehicle) window.__game.cmd['freedrive.vehicle']('hatch_a'); }, from);
    await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
    await s.eval(async () => { const { stream } = window.__game.ctx; for (const t = performance.now(); !stream.ready && performance.now() - t < 60000;) await new Promise((r) => { setTimeout(r, 100); }); });
    console.log('ready after', (Date.now() - t0) / 1000);
  }
  let gone = 0;
  for (const at of value('at', '25,60,90,120').split(',').map(Number)) {
    const here = await s.status();
    const o = from ? { drive: to, speed } : { walk: await s.onFoot([here.x, here.z], [-13, 188]), push: 1 };
    await s.segment('look' + at, { ...o, seconds: at - gone });
    gone = at;
    await s.throttle(1);
    const state = await s.eval(() => { const { ctx } = window.__game; ctx.scheduler.manual = true; window.__resume = ctx.game.pause('photo'); return null; });
    console.log(part, at, 's', JSON.stringify(await missing()), state ?? '');
    await shoot(at + '-late');
    await s.eval(async () => {
      const { ctx } = window.__game; ctx.scheduler.manual = false;
      for (const t = performance.now(); ctx.scheduler.pending && performance.now() - t < 90000;) { ctx.scheduler.run(40); await new Promise((r) => { requestAnimationFrame(r); }); }
    });
    await shoot(at + '-done');
    await s.eval(() => { window.__resume(); });
    await s.throttle(throttle);
  }
  const { errors, problems } = await s.collect();
  if (errors.length || problems.length) console.log('PROBLEMS', errors.slice(0, 5), problems.slice(0, 5));
} finally { await s.close(); }

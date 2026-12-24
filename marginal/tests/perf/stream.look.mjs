/**
 * What the player sees when streaming is behind: drives as `stream.drive.mjs` does, stops the scheduler at given seconds, draws the
 * picture at a normal size, lets everything finish and draws it again.
 *   node tests/perf/stream.look.mjs --tier high --quota 30 --part town --at 20,45 --dir <folder>
 */
import { mkdir } from 'node:fs/promises';
import { probe } from './stream.probe.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const { launch } = await import(new URL('tests/e2e/lib/browser.mjs', root).href);
const tier = arg('tier', 'high'); const quota = Number(arg('quota', 30));             // ms of scheduler jobs a second: what a processor four times slower gets done
const part = arg('part', 'town'); const dir = arg('dir', '/tmp');
const PARTS = { town: { at: [-13, 188, -0.63], to: [1866, -330], kmh: 50 }, a5: { at: [-1700, -2465, 1.26], to: [5200, -2600], kmh: 120 } };
const { at, to, kmh } = PARTS[part];
await mkdir(dir, { recursive: true });
const session = await launch({ task: 'perf.look', page: 'index', world: 'data', quality: tier, test: false, viewport: { width: 96, height: 54 }, init: `(${probe})(true)` });
try {
  const { page, game } = session;
    await page.focus('#card-menu li:first-child button');
  await page.keyboard.press('Enter');
  await game.eval(() => { const sp = window.__sp; sp.small = true; sp.draw = false; sp.addRail(); });
  for (const seconds of arg('at', '20').split(',').map(Number)) {
    await game.teleport(...at);
    await game.eval(async () => {
      const g = window.__game;
      if (!g.ctx.systems.player.vehicle) g.cmd['freedrive.reset']();
      await new Promise((r) => { setTimeout(r, 1000); });
      while (!g.ctx.stream.ready) await new Promise((r) => { setTimeout(r, 50); });
    });
    await game.eval((q) => { window.__sp.quota = q; }, quota);
    const state = await game.eval(async ([a, b, v, s]) => {
      const { ctx } = window.__game;
      const { laneRoute } = await import(window.__MARGINAL_ROOT__ + 'src/vehicles/autodrive.js');
      await window.__sp.go(laneRoute(ctx.world, { x: a[0], z: a[1] }, { x: b[0], z: b[1] }), v, s);
      ctx.scheduler.manual = true;
      window.__sp.release = ctx.game.pause('photo');
      const f = window.__sp.frames[window.__sp.frames.length - 1];
      const by = {};
      for (const j of ctx.scheduler._queue) by[j.label] = (by[j.label] || 0) + 1;
      return { x: Math.round(f[9]), z: Math.round(f[10]), queued: f[5], oldest: Math.round(f[7]) / 1000, by };
    }, [at, to, kmh, seconds]);
    await game.eval(() => { window.__sp.quota = 0; });
    console.log(part, seconds, JSON.stringify(state));
    const shoot = async (name) => {
      await page.setViewportSize({ width: 844, height: 390 });
      await game.eval(async () => {
        const g = window.__game;
        window.__sp.draw = true;
        for (let i = 0; i < 3; i++) await new Promise((r) => { requestAnimationFrame(r); });
        document.getElementById('ui').style.visibility = 'hidden';
        g.render();
      });
      const file = `${dir}/${tier}-${part}-${seconds}-${name}.png`;
      await page.screenshot({ path: file, timeout: 120000 });
      console.log(file);
    };
    await shoot('late');
    await page.setViewportSize({ width: 96, height: 54 });
    await game.eval(async () => {
      const { ctx } = window.__game;
      window.__sp.draw = false;                      // or every frame takes seconds and the loop starves
      ctx.scheduler.manual = false;
      for (const t0 = performance.now(); (!ctx.stream.ready || ctx.scheduler.tileJobs()) && performance.now() - t0 < 60000;) { ctx.scheduler.run(50); await new Promise((r) => { requestAnimationFrame(r); }); }
    });
    await shoot('done');
    await game.eval(() => { window.__sp.draw = false; window.__sp.release(); });
    await page.setViewportSize({ width: 96, height: 54 });
  }
} finally {
  await session.abort();
}

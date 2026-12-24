/** Three minutes of simulated driving on the real map with everything that makes sound: the number of nodes stays, the voices keep their limit, the script its time. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

if (!existsSync(join(ROOT, 'data/manifest.json'))) { console.log('audio.drive: SKIPPED, no data'); process.exit(0); }
/** Frames at the pace of the sound: the clock of the context runs by itself, and what is stepped faster piles up in the voices. */
const pace = (game, frames) => game.eval(async (n) => { const { audio } = __game.ctx.systems; const from = audio.now(); for (let i = 1; i <= n; i++) { __game.step(1); while (audio.now() - from < i / 60) await new Promise((r) => setTimeout(r, 4)); if (i % 60 === 0 || i === n) __game.ctx.scheduler.flush(); } }, frames);
const sys = ['physics', 'environment', 'terrain', 'ocean', 'vehicles', 'characters', 'traffic', 'peds', 'audio'];
await run({ task: 'audio.drive', sys, world: 'data', at: 'spawn.default', time: 18, quality: process.argv.includes('--high') ? 'high' : 'low' }, async ({ game, page }) => {
  await page.mouse.click(300, 200); await page.waitForFunction(() => window.__game.ctx.systems.audio.running); await game.settle();
  await game.eval(() => {
    const { ctx } = __game; const { vehicles, audio } = ctx.systems; const a = ctx.world.roads.nearestEdge(140, -55, { connected: true }); const h = ctx.world.roads.lanePoint(2 * a.edge + (ctx.world.roads.isPermitted(2 * a.edge) ? 0 : 1), 0, Math.min(20, ctx.world.roads.edges.length[a.edge] / 2));
    const car = window.car = vehicles.spawn('coupe_a', { x: h[0], z: h[1], heading: h[2] }); car.driver = 'dummy'; audio.attachVehicle(car, { player: true }); ctx.debug.cam.follow(car.object3D, { distance: 7, height: 1.4, pitch: 0.15 });
  });
  await game.step(5); console.log('points', await game.eval(() => __game.cmd['vehicles.driveTo'](window.car.id, 1851, -380, { speed: 70 })));
  const log = []; const t0 = Date.now();
  for (let i = 0; i < 36; i++) {                       // 36 × 5 s
    await pace(game, 300);                              // makes the sounds, too: `test=1` runs no jobs by itself
    if (i === 14) await game.eval(() => { __game.cmd['vehicles.driveTo'](window.car.id, 140, -55, { speed: 70 }); });
    if (i === 24) await game.setWeather('rain');
    log.push(await game.eval(() => { const s = __game.ctx.systems.audio.stats(); return { nodes: s.nodes, sources: s.sources, ms: s.ms, highest: s.highest, started: s.started, made: s.made, v: window.car.state.speed, heap: performance.memory ? performance.memory.usedJSHeapSize / 1e6 : 0 }; }));
  }
  const s = await game.cmd('audio.stats'); console.log(log.map((l) => `${l.nodes}/${l.sources}`).join(' ')); console.log(s, 'wall', ((Date.now() - t0) / 1000).toFixed(0) + ' s', 'v', Math.max(...log.map((l) => l.v)).toFixed(1), await game.cmd('audio.place'));
  assert.ok(Math.max(...log.map((l) => l.v)) > 8, 'it drove'); assert.ok(s.highest <= s.limit, `${s.highest} of ${s.limit} sources`); assert.ok(s.started > 40, 'things were heard');
  assert.ok(s.stolen + s.missed < 0.15 * s.started, `${s.stolen} stolen and ${s.missed} missed of ${s.started}`);
  const mean = (a) => a.reduce((x, l) => x + l.nodes, 0) / a.length; const early = mean(log.slice(6, 14)); const late = mean(log.slice(28)); assert.ok(late < early * 1.35 + 8, `nodes ${early} → ${late}`); assert.ok(Math.max(...log.map((l) => l.nodes)) < 190);
  assert.deepEqual(s.unknown, []); assert.ok(s.ms < 1, `${s.ms} ms a frame`);
  // Put away: nothing is left.
  const rest = await game.eval(() => { const { audio } = __game.ctx.systems; const { nodes } = audio; audio.dispose(); return { live: nodes.live, sources: nodes.sources }; }); assert.deepEqual(rest, { live: 0, sources: 0 });
});
console.log('audio.drive: ok');

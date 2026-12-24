/**
 * Two laps of 8 km (station, Marginal, São João, Estoril and back) on the Low tier of a phone: heap, WebAssembly memory and
 * GPU memory after the second lap are within 5 % of those after the first. PHONEPERF_TIER chooses another tier.
 * Then every system built again, three times low → high → low: what WebGL holds stays the same, to the last buffer.
 * PHONEPERF_PART=laps|tiers runs one part.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { PHONES, memory, needData, pageInit, phonePixels, play } from '../lib/phoneperf.mjs';

const only = process.env.PHONEPERF_PART;

/** `stats().gpuMB` counts what the scene shows; this counts what was given to WebGL and not taken back. */
if (!only || only === 'tiers') {
  await run({ task: 'phoneperf.leak', page: 'index', world: 'fixture', quality: 'low', viewport: PHONES.tall, touch: true, init: pageInit() }, async (session) => {
    const { game } = session;
    await phonePixels(game);
    await play(session);
    const held = [];
    for (let trip = 0; trip <= 3; trip++) {
      for (const tier of trip ? ['high', 'low'] : []) {
        await game.setQuality(tier);
        await game.step(60);
        await game.settle();
        await game.render();
      }
      const gl = await game.eval(() => window.__phoneperf.gl());
      const { geometries, textures } = await game.stats();
      held.push({ ...gl, geometries, textureCount: textures });
      console.log(`low → high → low, ${trip} times: ${JSON.stringify(held.at(-1))}`);
    }
    // The first trip may leave pools of a size of their own; what grows after it is lost.
    for (const k of ['buffers', 'textures', 'renderbuffers', 'geometries', 'textureCount']) {
      const slack = k === 'geometries' || k === 'textureCount' ? 0 : 65536;
      assert.ok(held[3][k] <= held[1][k] + slack, `${k}: ${held[1][k]} after one trip, ${held[3][k]} after three`);
    }
  });
}
if (only && only !== 'laps') process.exit(0);

await needData();
const quality = process.env.PHONEPERF_TIER || 'low';
const ROUND = [[2560, -185], [1911, -475], [139, -45]];

const driveTo = (game, x, z) => game.eval(async ([tx, tz]) => {
  const g = window.__game;
  const { car } = g.ctx.systems.freedrive;
  if (!g.cmd['vehicles.driveTo'](car.id, tx, tz, { speed: 80 })) throw new Error('no route');
  let last = g.cmd['freedrive.state']();
  let metres = 0;
  for (let i = 0; i < 420 * 4; i++) {
    g.step(15);
    if (i % 4 === 3) await g.settle();
    if (i % 40 === 39) g.render();                 // uploads happen when something is drawn
    const s = g.cmd['freedrive.state']();
    metres += Math.hypot(s.x - last.x, s.z - last.z);
    last = s;
    const p = g.cmd['vehicles.progress'](car.id);
    if (!p || p.done) break;
  }
  return { metres, left: Math.hypot(last.x - tx, last.z - tz) };
}, [x, z]);

await run({ task: 'phoneperf.leak', page: 'index', world: 'data', quality, viewport: PHONES.tall, touch: true, init: pageInit() }, async (session) => {
  const { game } = session;
  await phonePixels(game);
  await play(session);
  await game.cmd('freedrive.reset');                 // the game begins on foot, the laps at the wheel
  // The scripted driver sees neither who drives nor who is parked: the streets to himself.
  await game.cmd('traffic.force', 0);
  await game.eval(() => {
    const { ctx, cmd } = window.__game;
    ctx.systems.traffic?.reserve({ x: 0, z: 0, r: 20000 });
    cmd['traffic.clear'](0, 0, 20000);
  });
  const lap = async (n) => {
    let metres = 0;
    for (const [x, z] of ROUND) {
      const r = await driveTo(game, x, z);
      assert.ok(r.left < 60, `lap ${n}: ${r.left} m from ${x}, ${z}`);
      metres += r.metres;
    }
    assert.ok(metres > 6000, `${metres} m`);
    await game.teleport(139, -45, -2.81);
    await game.step(300);                          // staging canvases go after 240 idle frames
    await game.settle();
    await game.render();
    const s = await game.stats();
    const out = { ...(await memory(session)), gpuMB: s.gpuMB, textures: s.textures, geometries: s.geometries, programs: s.programs };
    console.log(`${quality}, after lap ${n} (${Math.round(metres)} m): ${JSON.stringify(out)}`);
    return out;
  };
  const first = await lap(1);
  const second = await lap(2);
  for (const k of ['heap', 'buffers', 'wasm', 'gl', 'gpuMB']) {
    // Heap numbers below 1 MB of difference are noise of the collector.
    assert.ok(second[k] <= first[k] * 1.05 + 1, `${k}: ${first[k]} MB after one lap, ${second[k]} after two`);
  }
  assert.ok(second.textures <= first.textures + 3 && second.geometries <= first.geometries + 3, 'no texture or geometry is leaked');
});

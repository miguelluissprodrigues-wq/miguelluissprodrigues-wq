/**
 * Two laps of 8 km (station, Marginal, São João, Estoril and back) on the Low tier of a phone: heap, WebAssembly memory and
 * GPU memory after the second lap are within 5 % of those after the first. PHONEPERF_TIER chooses another tier.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { PHONES, memory, needData, pageInit, phonePixels, play } from '../lib/phoneperf.mjs';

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

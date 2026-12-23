/**
 * What vehicles cost: 40 driving and 80 parked ones along a street, on Low and High, against
 * their share of DESIGN A.7 (130 draw calls on High, 50 000 triangles on Low); visual API in the
 * page; nothing is left on the GPU afterwards. Pictures: street-<tier>.png.
 */
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { run } from './lib/browser.mjs';

const STAGE = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };

/** Types in proportion to their spawn weight. */
const ids = Object.keys(VEHICLES);
const total = ids.reduce((s, id) => s + VEHICLES[id].spawnWeight, 0);
const pick = (i) => {
  let x = ((i * 0.6180339887) % 1) * total;
  return ids.find((id) => (x -= VEHICLES[id].spawnWeight) < 0) ?? 'hatch_a';
};
const vehicles = Array.from({ length: 40 }, (_, i) => ({ type: pick(i), x: i % 2 ? 1.8 : -1.8, z: 6 - 7.5 * i, heading: i % 2 ? 0 : Math.PI, seed: i, occupants: 1, lights: { brake: i % 5 === 0 } }));
const parked = Array.from({ length: 80 }, (_, i) => ({ type: pick(i + 40), x: i % 2 ? 5.2 : -5.2, z: 8 - 3.2 * i, heading: i % 2 ? 0 : Math.PI, seed: 100 + i }));
for (const p of parked) if (VEHICLES[p.type].class === 'bus') p.type = 'van_a';
const camera = { from: [3.2, 3.1, 16], to: [0, 0.6, -20], fov: 60 };

for (const quality of ['low', 'high']) {
  await run({ task: 'vehiclevisual.street', sys: 'fx', at: '445,-296', quality, viewport: { width: 1280, height: 720 }, files: STAGE }, async ({ game, shot }) => {
    await game.eval(() => { window.__game.ctx.env.key.dir.set(-0.5, 0.6, 0.62).normalize(); });
    await game.cmd('vehiclevisual.show', { vehicles: [], camera });
    await game.step(1);
    await game.render();
    const empty = await game.stats();
    await game.cmd('vehiclevisual.show', { vehicles, parked, camera });
    await game.step(2);
    await game.render();
    await shot('street-' + quality);
    const s = await game.stats();
    const calls = s.calls.main - empty.calls.main; const triangles = s.triangles.main - empty.triangles.main;
    const ms = await game.eval(() => {                         // CPU cost of choosing levels, culling and uploading
      const fx = window.__game.ctx.systems.fx; const t = performance.now();
      for (let i = 0; i < 200; i++) { fx.update(); fx.preRender(); }
      return (performance.now() - t) / 200;
    });
    console.log(`${quality}: ${calls} calls, ${triangles} triangles; shadow ${s.calls.shadow} calls, ${s.triangles.shadow} triangles; ${s.gpuMB} MB in all (${empty.gpuMB} before); ${ms.toFixed(2)} ms`);
    if (quality === 'high') {
      assert.ok(calls <= 130, `${calls} calls`);
      assert.ok(s.triangles.shadow <= 350000 && s.calls.shadow <= 200);
    } else {
      assert.ok(triangles <= 50000, `${triangles} triangles`);
    }
    // One call per driving vehicle, one per (type, level) of the parked ones, and one more for see-through glass.
    const [pools, glass] = await game.eval(() => {
      const { batch, visuals } = window.__game.ctx.systems.fx;
      const drawn = [...batch._pools.values()].flat().filter((p) => p && p.count);
      return [drawn.length, [...drawn, ...visuals].filter((v) => (v.glass ?? v._glass).visible).length];
    });
    assert.ok(calls <= vehicles.length + pools + glass, `${calls} calls, ${pools} pools, ${glass} with clear glass`);
    assert.ok(quality === 'low' ? glass <= 4 : glass <= 16, `${glass} with clear glass`);

    // Every setter, then repair and dispose.
    const result = await game.eval(() => {
      const { ctx } = window.__game; const { fx } = ctx.systems; const v = fx.visuals[0];
      const mesh = v.object3D.children[0];
      const shared = mesh.geometry.attributes.position;
      v.deform({ x: 0.8, y: 0.6, z: 0 }, { x: -1, y: 0, z: 0 }, 0.2);
      const dented = mesh.geometry.attributes.position !== shared;
      v.setDamage(1);
      window.__game.render();
      v.setDamage(0);
      window.__game.render();
      const repaired = mesh.geometry.attributes.position === shared;
      const { batch } = fx; let refused = 0;
      const good = { x: 0, y: 0, z: 0 };
      for (const o of [{ type: 'nope', color: 1, ...good }, { type: 'constructor', ...good }]) try { batch.add(o); } catch (e) { refused += e instanceof RangeError; }
      for (const o of [{ type: 'hatch_a', x: NaN, y: 0, z: 0 }, { type: 'hatch_a', x: 0, z: 0 }]) try { batch.add(o); } catch (e) { refused += e instanceof TypeError; }
      batch.update();
      v.setWheel(0, { steer: 0.3, spin: 7, travel: 0.05 });
      const w = v.wheels[0];
      const out = { dented, repaired, refused, y: w.position.y, steer: w.rotation.y, wheels: v.wheels.length };
      const id = [...fx.batch._items.keys()][0];
      const size = fx.batch.size;
      return { ...out, removed: fx.batch.remove(id) && !fx.batch.remove(id) && fx.batch.size === size - 1 };
    });
    assert.deepEqual([result.dented, result.repaired, result.removed, result.refused], [true, true, true, 4]);
    assert.ok(Math.abs(result.steer + 0.3) < 1e-6 && result.wheels >= 2);
    await game.cmd('vehiclevisual.show', { vehicles: [], camera });
    await game.step(1);
    await game.render();
    const after = await game.stats();
    assert.equal(after.geometries, empty.geometries, 'no geometry is left behind');
  });
}

/**
 * Front doors that open, and a driver who was hit: the car from beside, both doors shut, half open and wide open, its colour and dents as before; the dent
 * comes while a door stands open. Pictures: tests/out/vehiclevisual/doors-<tier>-<type>-*.png, on High and on Low. DOORS_TIER runs one tier.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const { DOORS_TIER } = process.env;
for (const quality of DOORS_TIER ? [DOORS_TIER] : ['high', 'low']) {
  await run({ task: 'vehiclevisual.doors', sys: 'physics,environment,terrain,vehicles', at: '0,0', time: 11, quality, viewport: { width: 844, height: 390 } }, async ({ game, shot }) => {
    await game.settle();
    for (const type of ['hatch_a', 'sedan_a', 'van_a', 'coupe_a']) {
      const n = await game.eval(async (t) => {
        const g = window.__game; const { systems, camera } = g.ctx; for (const v of [...systems.vehicles.list]) v.despawn(); g.step(1);
        const v = window.__v = systems.vehicles.spawn(t, { x: 0, z: 0, heading: 0.4, seed: 5, color: 0x9c2b26 }); v.driver = 'dummy'; v.followed = true; g.step(3);
        const p = v.object3D.position; const h = 0.4; const f = [Math.sin(h), -Math.cos(h)]; const r = [-f[1], f[0]]; const eye = [p.x - r[0] * 4.3 - f[0] * 2.2, p.y + 1.75, p.z - r[1] * 4.3 - f[1] * 2.2]; const to = [p.x - r[0] * 0.5 + f[0] * 0.3 - eye[0], p.y + 0.75 - eye[1], p.z - r[1] * 0.5 + f[1] * 0.3 - eye[2]];
        g.view({ x: eye[0], y: eye[1], z: eye[2], yaw: Math.atan2(to[0], -to[2]), pitch: Math.atan2(to[1], Math.hypot(to[0], to[2])) }); camera.fov = 42; for (let i = 0; i < 40; i++) { g.step(1); g.ctx.scheduler.flush(); }
        return { doors: v.visual.doors, meshes: v.object3D.children.length };
      }, type);
      assert.deepEqual(n.doors, [-1, 1]); await game.render(); await shot(`doors-${quality}-${type}-shut`);
      const put = (l, r) => game.eval(([a, b]) => { const v = window.__v; const ok = v.setDoor(-1, a) && v.setDoor(1, b); window.__game.step(1); return { ok, meshes: v.object3D.children.length, tris: v.visual._mesh.geometry.index.count, whole: v.visual._mesh.geometry === v.visual._geometries[v.visual._drawn] }; }, [l, r]);
      const whole = (await put(0, 0)); assert.ok(whole.whole); const half = await put(0.45, 0); assert.ok(half.ok && !half.whole && half.meshes === n.meshes + 1 && half.tris < whole.tris, JSON.stringify(half)); await game.render(); await shot(`doors-${quality}-${type}-half`);
      const wide = await put(1, 1); assert.equal(wide.meshes, n.meshes + 2); await game.eval(() => { const v = window.__v; v.driver = null; v.visual.deform({ x: -0.8, y: 0.6, z: -1.2 }, { x: 1, y: 0, z: 0 }, 0.12); window.__game.step(2); }); await game.render(); await shot(`doors-${quality}-${type}-wide`);
      const shut = await put(0, 0); assert.ok(shut.whole && shut.meshes === n.meshes, 'in one piece again');
      await game.eval(() => { const v = window.__v; v.driver = 'dummy'; v.slump(); v.setDoor(-1, 1); window.__game.step(2); }); await game.render(); await shot(`doors-${quality}-${type}-slumped`); await put(0, 0);
    }
  });
}

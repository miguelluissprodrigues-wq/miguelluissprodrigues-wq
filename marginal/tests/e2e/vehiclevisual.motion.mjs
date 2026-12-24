/**
 * Reflections of the followed car in motion: a black van passes a striped wall at 14 m/s, the camera beside it. From one frame to
 * the next the image of the wall on its flank must move by the same small step, never back, however far the wall is. MOTION_CODE serves
 * src/vehicles/visual from another folder (to compare with an older state).
 */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const { MOTION_CODE } = process.env;
const files = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
if (MOTION_CODE) for (const name of await readdir(MOTION_CODE)) files['src/vehicles/visual/' + name] = await readFile(`${MOTION_CODE}/${name}`, 'utf8');

await run({ task: 'vehiclevisual.motion', sys: 'environment,post,fx', at: '445,-296', time: 13, quality: 'high', viewport: { width: 640, height: 320 }, files }, async ({ game }) => {
  await game.cmd('vehiclevisual.show', { vehicles: [{ type: 'van_a', x: 0, z: 0, heading: 0, seed: 9, color: 0x101114, dirt: 0 }], camera: { from: [-5, 1.5, 0], to: [0, 1.0, 0], fov: 45 } });
  for (const D of [14, 9, 25]) {
    // Stripes of uneven width, so that the shift can be read off a row of pixels; the name puts them into the cube.
    await game.eval(async (D) => {
      const T = await import('three'); const g = window.__game; const { ctx } = g; const [v] = ctx.systems.fx.visuals; v.followed = true;
      ctx.scene.getObjectByName('buildings')?.removeFromParent();
      const wall = new T.Group(); wall.name = 'buildings'; const root = v.object3D.parent.position;
      for (let i = -40; i < 40; i++) { const m = new T.Mesh(new T.BoxGeometry(0.5, 12, i % 7 ? 0.4 : 1.6), new T.MeshBasicMaterial({ color: 0xffffff })); m.name = 'buildings.near.wall'; m.position.set(root.x - D, 62, root.z + i * 2.5); wall.add(m); }
      ctx.scene.add(wall);
      ctx.systems.physics = { GROUPS: { TERRAIN: 1, STATIC: 2 }, raycast: (o, d, most) => { const t = d.x < 0 ? (o.x - root.x + D) / -d.x : Infinity; return t <= most ? { distance: t } : null; } };   // only the wall
      v.object3D.position.z = 0;
      const S = ctx.systems.fx;
      S.update = () => { const z = root.z + v.object3D.position.z; ctx.camera.position.set(root.x - 5, 61.5, z); ctx.camera.fov = 45; ctx.camera.lookAt(root.x, 61, z); };
      for (let i = 0; i < 6; i++) { g.step(2); ctx.scheduler.flush(); }
    }, D);
    const rows = [];
    for (let i = 0; i < 40; i++) {
      const row = await game.eval((read) => {
        const g = window.__game; const { ctx } = g; const [v] = ctx.systems.fx.visuals;
        v.object3D.position.z -= 14 / 60;
        g.step(1); g.render();
        if (!read) return null;
        const c = ctx.renderer.domElement; const d = document.createElement('canvas'); d.width = c.width; d.height = c.height;
        const q = d.getContext('2d'); q.drawImage(c, 0, 0);
        const im = q.getImageData(0, Math.round(c.height * 0.5) - 6, c.width, 12).data; const out = [];
        for (let x = 0; x < c.width; x++) { let s = 0; for (let r = 0; r < 12; r++) s += im[4 * (r * c.width + x) + 1]; out.push(s / 12); }
        return { out, on: v._lib.street.uniforms.uVehCubeOn.value };
      }, i >= 28);
      if (row) { assert.equal(row.on, 1); rows.push(row.out); }
    }
    const W = rows[0].length; const shifts = [];
    for (let i = 1; i < rows.length; i++) {
      let best = 0; let least = Infinity;
      for (let s = -45; s <= 45; s++) {
        let e = 0;
        for (let x = Math.round(W * 0.42); x < W * 0.66; x++) e += Math.abs(rows[i][x] - rows[i - 1][x - s]);
        if (e < least) { least = e; best = s; }
      }
      shifts.push(best);
    }
    console.log(`wall ${D} m away: the reflection moves by ${shifts.join(' ')} px a frame`);
    if (MOTION_CODE) continue;
    const spread = Math.max(...shifts) - Math.min(...shifts);
    assert.ok(Math.min(...shifts) > 0 && spread <= 4, 'one way, in even steps');
  }
});

/**
 * Thin rims from a few metres away: the upper edge and the lower lip of a bumper are less than a pixel high there, and a surface that is much
 * brighter or darker than what lies beside it would break up into dashes that crawl. A white, a dark and a black car at the scale of a strong phone at
 * 13 m, drawn sixteen times shifted by parts of a pixel: along the upper edge of the bumper little may change. Picture: rims.png.
 * RIMS_CODE serves src/vehicles/visual from another folder.
 */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const { RIMS_CODE, RIMS_NAME = 'rims' } = process.env;
const files = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
if (RIMS_CODE) for (const name of await readdir(RIMS_CODE)) files['src/vehicles/visual/' + name] = await readFile(`${RIMS_CODE}/${name}`, 'utf8');
const CARS = [['hatch_a', 0xeeeeea, -3.1], ['coupe_a', 0x1c4f9c, 0], ['super_a', 0x101012, 3.1]];

await run({ task: 'vehiclevisual.rims', sys: 'environment,post,fx', at: '445,-296', time: 13, quality: 'high', viewport: { width: 1100, height: 520 }, files }, async ({ game, shot }) => {
  const camera = (dx) => ({ from: [dx, 3.6, 13], to: [dx, 0.55, 0], fov: 19.7 });
  const vehicles = CARS.map(([type, color, x], i) => ({ type, color, x, z: 0, heading: Math.PI + 0.55, seed: 5 + i, dirt: 0, distance: 12 }));
  await game.cmd('vehiclevisual.show', { vehicles, camera: camera(0) });
  await game.step(4); await game.render(); await game.render(); await shot(RIMS_NAME);
  const swing = await game.eval(() => {
    const { ctx } = window.__game; const c = ctx.renderer.domElement; const V = ctx.camera.position.constructor;
    const d = document.createElement('canvas'); d.width = c.width; d.height = c.height; const q = d.getContext('2d', { willReadFrequently: true });
    const grab = () => { window.__game.render(); q.drawImage(c, 0, 0); const im = q.getImageData(0, 0, d.width, d.height).data; const g = new Float32Array(d.width * d.height); for (let i = 0; i < g.length; i++) g[i] = 0.3 * im[4 * i] + 0.6 * im[4 * i + 1] + 0.1 * im[4 * i + 2]; return g; };
    const lines = ctx.systems.fx.visuals.map((v) => {         // the upper edge of the front bumper, on the screen
      const m = v._lib.model(v.model, v._drawn); v.object3D.updateWorldMatrix(true, false); const high = new Map();
      for (let i = 0; i < m.tags.length; i++) if (m.tags[i] === 1 && m.mat[4 * i] < 13 && Math.abs(m.position[3 * i]) < 0.8) { const p = [m.position[3 * i], m.position[3 * i + 1], m.position[3 * i + 2]]; const k = Math.round(p[0] * 12); const o = high.get(k); if (!o || p[1] > o[1]) high.set(k, p); }
      return [...high.values()].map((p) => new V(...p).applyMatrix4(v.object3D.matrixWorld).project(ctx.camera)).map((p) => [(p.x + 1) / 2 * d.width, (1 - p.y) / 2 * d.height]).sort((a, b) => a[0] - b[0]);
    });
    // Sixteen pictures shifted by parts of a pixel; what a pixel differs from one to the next is what crawls when the car moves.
    const shots = []; const { camera } = ctx;
    for (let i = 0; i < 16; i++) { camera.setViewOffset(d.width, d.height, (i % 4) / 4 - 0.375, Math.floor(i / 4) / 4 - 0.375, d.width, d.height); shots.push(grab()); }
    camera.clearViewOffset();
    return lines.map((line) => {
      let sum = 0; let n = 0;
      for (let k = 0; k + 1 < line.length; k++) for (let x = Math.max(Math.ceil(line[k][0]), 0); x < Math.min(line[k + 1][0], d.width); x++) {
        const y = line[k][1] + (x - line[k][0]) / (line[k + 1][0] - line[k][0]) * (line[k + 1][1] - line[k][1]);
        for (let r = -4; r <= 4; r++) { const i = Math.round(y + r) * d.width + x; let m = 0; for (const g of shots) m += g[i] / 16; let e = 0; for (const g of shots) e += (g[i] - m) ** 2 / 16; sum += Math.sqrt(e); n++; }
      }
      return +(sum / n).toFixed(2);
    });
  });
  console.log(`unrest along the rim, of 255 (hatch, coupe, super): ${JSON.stringify(swing)}`);
  if (!RIMS_CODE) assert.ok(swing.every((s, i) => s < [6.8, 3.8, 3.7][i]), 'no dashes');
});

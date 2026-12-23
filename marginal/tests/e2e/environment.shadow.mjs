/**
 * Shadows from morning to moonlight: no acne on flat ground, also when the ground casts, and no
 * gap between a box on the ground and its shadow. Low has no shadows.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

/** A floor that casts and receives (one-sided and two-sided), a box on it, and a car-like body on legs. */
const SCENE = `
import * as THREE from 'three';
export default function create(ctx) {
  return {
    id: 'fx',
    init() {
      const lit = (side) => ctx.gfx.litMaterial({ color: 0xc8c8c8, roughness: 0.95, side });
      const add = (geometry, x, y, z, side = THREE.FrontSide) => {
        const m = new THREE.Mesh(geometry, lit(side));
        m.position.set(x, y, z);
        m.castShadow = m.receiveShadow = true;
        ctx.scene.add(m);
      };
      add(new THREE.PlaneGeometry(200, 100).rotateX(-Math.PI / 2), 0, 100, -50, THREE.DoubleSide);
      add(new THREE.PlaneGeometry(200, 100).rotateX(-Math.PI / 2), 0, 100, 50);
      add(new THREE.BoxGeometry(2, 1.4, 2), 0, 100.7, 6);
      add(new THREE.BoxGeometry(1.8, 1.2, 4.2), 8, 100.8, 6);
      for (const [x, z] of [[7.2, 4.6], [8.8, 4.6], [7.2, 7.4], [8.8, 7.4]]) add(new THREE.BoxGeometry(0.2, 0.6, 0.6), x, 100.3, z);
    },
  };
}
`;
const HOURS = [7.2, 13.6, 18.5, 20.3, 0.5];

const png = async (file) => decodePng(await readFile(file));
function luma({ width, channels, data }, x, y) {
  const o = channels * (Math.round(y) * width + Math.round(x));
  return 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
}

for (const quality of ['medium', 'high', 'low']) {
  await run({ task: 'environment.shadow', sys: 'environment,fx', quality, viewport: { width: 640, height: 360 }, files: { 'src/fx/index.js': SCENE } }, async ({ game, shot }) => {
    const draw = async (hour, view) => {
      await game.setTime(hour);
      await game.view(view);
      await game.settle();
      await game.step(1);
      await game.render();
    };
    /** Screen position of a world point. */
    const project = (p) => game.eval(([x, y, z]) => {
      const { camera } = window.__game.ctx;
      const v = camera.position.clone().set(x, y, z).project(camera);
      return [(v.x + 1) * 320, (1 - v.y) * 180];
    }, p);

    if (quality === 'low') {
      assert.equal(await game.eval(() => window.__game.ctx.gfx.lights.sun.castShadow), false);
      await draw(13.6, { x: 0, y: 112, z: 14, yaw: 0, pitch: -1 });
      assert.equal((await game.stats()).calls.shadow, 0);
      return;
    }
    for (const hour of HOURS) {
      // The two empty floors at a slant: near and far cascade.
      const spread = [];
      for (const [z, yaw] of [[-30, 0], [40, Math.PI]]) {
        await draw(hour, { x: 60, y: 102, z, yaw, pitch: -0.12 });
        const image = await png(await shot(`shadow-floor-${quality}`));
        let worst = 0;
        for (let y = 200; y < 352; y += 8) {
          let low = 255;
          let high = 0;
          for (let x = 200; x < 440; x += 3) {
            const l = luma(image, x, y);
            low = Math.min(low, l);
            high = Math.max(high, l);
          }
          worst = Math.max(worst, high - low);
        }
        spread.push(Math.round(worst));
      }
      // Along the shadow of the box, starting at its foot.
      const dir = await game.eval(() => window.__game.ctx.env.key.dir.toArray());
      const flat = Math.hypot(dir[0], dir[2]);
      const away = [-dir[0] / flat, -dir[2] / flat];
      await draw(hour, { x: away[0] * 4, y: 113, z: 6.01 + away[1] * 4, yaw: 0, pitch: -1.5 });
      const image = await png(await shot(`shadow-box-${quality}-${hour}`));
      // The foot of the box in the direction of the shadow, from its middle.
      const foot = 1 / Math.max(Math.abs(away[0]), Math.abs(away[1]));
      const at = async (d) => {
        const [x, y] = await project([away[0] * d, 100, 6 + away[1] * d]);
        return luma(image, x, y);
      };
      const [side, back] = [-away[1], away[0]];
      const [sx, sy] = await project([away[0] * 2 + side * 5, 100, 6 + away[1] * 2 + back * 5]);
      const sunlit = luma(image, sx, sy);
      const length = 1.4 * flat / Math.max(dir[1], 0.05);
      const core = await at(foot + Math.min(length * 0.5, 2));
      let gap = 0;
      while (gap < 1 && await at(foot + gap + 0.02) > (core + sunlit) / 2) gap += 0.04;
      console.log(`${quality} ${hour} h: floor spread ${spread.join(' and ')} of 255, sunlit ${Math.round(sunlit)}, shadow ${Math.round(core)}, gap ${gap.toFixed(2)} m`);
      assert.ok(Math.max(...spread) <= 6, `acne at ${hour}: ${spread}`);
      assert.ok(core < sunlit - 8, `no shadow at ${hour}: ${core} ${sunlit}`);
      assert.ok(gap <= 0.2, `the shadow has come loose at ${hour}: ${gap} m`);
    }
  });
}

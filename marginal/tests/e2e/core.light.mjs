/** Core's own light, before an environment system exists: shadows on pale ground are neutral, not blue. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

const SCENE = `
import * as THREE from 'three';
export default function create(ctx) {
  return {
    id: 'fx',
    init() {
      const lit = () => ctx.gfx.litMaterial({ color: 0xd8d8d8, roughness: 0.9 });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), lit());
      ground.position.set(445, 30, -296);
      ground.receiveShadow = true;
      const box = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), lit());
      box.position.set(445, 32, -296);
      box.castShadow = true;
      ctx.scene.add(ground, box);
    },
  };
}
`;

for (const quality of ['medium', 'high']) {
  await run({ task: 'core.light', sys: 'fx', at: '445,-296', quality, files: { 'src/fx/index.js': SCENE } }, async ({ game, shot }) => {
    // Straight down on a point 2.2 m from the box, away from the sun: inside its shadow of 2.7 m.
    const { x, z } = await game.eval(() => {
      const { sunDir } = window.__game.ctx.env;
      const l = Math.hypot(sunDir.x, sunDir.z);
      return { x: 445 - (2.2 * sunDir.x) / l, z: -296 - (2.2 * sunDir.z) / l };
    });
    await game.view({ x, z, y: 45, yaw: 0, pitch: -1.55 });
    await game.settle();
    await game.step(1);
    await game.render();
    const { width, height, channels, data } = await decodePng(await readFile(await shot('shadow-' + quality)));
    const pixel = (u, v) => Array.from(data.slice(channels * (Math.round(u * width) + Math.round(v * height) * width)).slice(0, 3));
    const [shade, sun] = [pixel(0.5, 0.5), pixel(0.9, 0.5)];
    console.log(quality, 'shadow', shade.join(), 'sunlit', sun.join());
    assert.ok(Math.max(...shade) < Math.min(...sun) - 30, 'the first point is in the shadow, the second is not');
    assert.ok(Math.max(...shade) > 90, 'and the shadow is not black');
    assert.ok(Math.max(...shade) - Math.min(...shade) <= 10, `the shadow has a colour cast: ${shade}`);
  });
}

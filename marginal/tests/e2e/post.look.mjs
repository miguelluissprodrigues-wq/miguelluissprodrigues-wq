/**
 * Pictures for a person to judge: each part of the chain switched off and on, by day and by night.
 *   POST_LOOK=day|night|bird POST_TIER=medium|high|ultra node tests/e2e/post.look.mjs
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const SET = process.env.POST_LOOK || 'day';
const quality = process.env.POST_TIER || 'high';
const STREET = { x: -120, y: 5, z: 161, yaw: 1.5, pitch: -0.05 };
const BIRD = { x: -60, y: 90, z: 400, yaw: -0.15, pitch: -0.3 };

/** Box cars, lamps and a night sky: stand-ins for systems that may not exist. Runs in the page. */
async function props({ night }) {
  const T = await import('three');
  const { ctx } = window.__game;
  const { env, scene, world, gfx } = ctx;
  const group = new T.Group();
  const add = (geometry, material, x, up, z) => {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, world.heightAt(x, z) + up, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  };
  const lit = (color) => gfx.litMaterial({ color, roughness: 0.6 });
  const glow = (r, g, b) => new T.MeshBasicMaterial({ color: new T.Color(r, g, b) });
  for (const [i, x] of [-109, -101, -92, -80].entries()) {
    add(new T.BoxGeometry(4.2, 0.8, 1.8), lit([0xb03020, 0xe8e6df, 0x30507a, 0x777777][i]), x, 0.75, 158.5);
    add(new T.BoxGeometry(2.2, 0.6, 1.6), lit(0x222a30), x, 1.45, 158.5);
    for (const s of [-0.6, 0.6]) add(new T.SphereGeometry(0.11), night ? glow(9, 8.4, 7) : lit(0xdddddd), x - 2.12, 0.8, 158.5 + s);
    for (const s of [-0.7, 0.7]) add(new T.SphereGeometry(0.08), night ? glow(3, 0.08, 0.04) : lit(0x801010), x + 2.12, 0.85, 158.5 + s);
    for (const s of [-1.3, 1.3]) for (const w of [-0.85, 0.85]) add(new T.CylinderGeometry(0.33, 0.33, 0.2, 16).rotateX(Math.PI / 2), lit(0x141414), x + s, 0.33, 158.5 + w);
  }
  for (const x of [-104, -80, -55]) {
    add(new T.CylinderGeometry(0.06, 0.09, 6), lit(0x666a6a), x, 3, 165.5);
    add(new T.SphereGeometry(0.2), night ? glow(7, 5, 2.7) : lit(0xeeeeee), x, 6.1, 165.5);
  }
  scene.add(group);
  if (night) {
    env.night = 1;
    env.key.intensity = 0.25;
    env.key.color.setRGB(0.62, 0.72, 0.95);
    env.skyColor.setRGB(0.012, 0.018, 0.04);
    env.fogColor.setRGB(0.012, 0.018, 0.035);
    env.ambientIntensity = 0.9;
    env.exposure = 1.3;
    scene.environmentIntensity = 0.02;
  }
}

await run({ task: 'post.look', sys: 'physics,debugworld,post', quality, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  const look = async (name, view) => {
    if (view) {
      await game.view(view);
      await game.settle();
      await game.step(1);
    }
    await game.render();
    await shot(`${quality}-${name}`);
  };
  const night = SET === 'night';
  await game.view(STREET);
  await game.settle();
  await game.eval(props, { night });
  await look(SET + '-on', SET === 'bird' ? BIRD : STREET);
  const s = await game.stats();
  console.log(JSON.stringify({ calls: s.calls, triangles: s.triangles, gpuMB: s.gpuMB, ms: s.ms.post }));
  assert.ok(s.calls.post <= 25);
  await game.cmd('post.toggle', 'all', false);
  await look(SET + '-core');
  await game.cmd('post.toggle', 'all', true);
  for (const part of ['ao', 'bloom', 'grade', 'smaa']) {
    await game.cmd('post.toggle', part, false);
    await look(`${SET}-no-${part}`);
    await game.cmd('post.toggle', part, true);
  }
  await game.cmd('post.show', 'ao');
  await look(SET + '-ao-only');
  await game.cmd('post.show');
  await game.cmd('post.set', { blur: 0.8, saturation: 0.3, exposure: 0.6, vignette: 0.5 }, { duration: 0 });
  await look(SET + '-pause');
});

/** The fixture world on Low: viewpoints for a person to judge, overlays, budget, commands. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const VIEWS = {
  bird: { x: -60, y: 330, z: 560, yaw: -0.15, pitch: -0.62 },
  street: { x: -120, y: 5, z: 161, yaw: 1.5, pitch: -0.05 },
  roundabout: { x: -160, y: 30, z: 200, yaw: 0, pitch: -0.65 },
  bridge: { x: 285, y: 17, z: -205, yaw: 0.25, pitch: -0.08 },
  station: { x: 425, y: 18, z: -285, yaw: 0.9, pitch: -0.1 },
  pier: { x: -75, y: 9, z: 250, yaw: 2.6, pitch: -0.12 },
};

await run({ task: 'debugworld.look', sys: 'debugworld', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  await game.cmd('debugworld.far');
  const look = async (name, view) => {
    await game.view(view);
    await game.settle();
    await game.step(1);
    await game.render();
    await shot('low-' + name);
    assert.deepEqual(await game.cmd('debugworld.check'), []);
    const s = await game.stats();
    const calls = s.calls.shadow + s.calls.main + s.calls.post;
    const triangles = s.triangles.shadow + s.triangles.main + s.triangles.post;
    assert.ok(calls > 5 && calls <= 150 && triangles <= 400000 && s.gpuMB <= 160, `${name}: ${JSON.stringify(s)}`);
    console.log(`${name}: ${calls} calls, ${triangles} triangles, ${s.gpuMB} MB`);
  };
  for (const [name, view] of Object.entries(VIEWS)) await look(name, view);

  // Overlays, one after the other, then all off again.
  assert.equal(await game.cmd('debugworld.show', 'roads', true), true);
  await look('overlay-roads', { x: -160, y: 75, z: -165, yaw: 0, pitch: -0.95 });
  await game.cmd('debugworld.show', 'roads', false);
  const before = await game.cmd('debugworld.count');
  for (const name of ['paths', 'places', 'tiles']) await game.cmd('debugworld.show', name, true);
  for (const name of ['paths', 'places', 'tiles']) await game.cmd('debugworld.show', name, false);
  assert.deepEqual(await game.cmd('debugworld.count'), before);
  for (const name of ['paths', 'places', 'tiles']) await game.cmd('debugworld.show', name, true);
  await look('overlay-paths-places-tiles', { x: -60, y: 95, z: 330, yaw: -0.2, pitch: -0.5 });
  for (const name of ['paths', 'places', 'tiles']) await game.cmd('debugworld.show', name, false);
  assert.equal(await game.cmd('debugworld.show', 'colliders', true), false);       // no physics here
  await assert.rejects(game.cmd('debugworld.show', 'nonsense', true), /unknown name/);

  // Raw 1 m classes of world.surfaceAt instead of the painted polygons.
  await game.cmd('debugworld.show', 'grid', true);
  await game.view(VIEWS.roundabout);
  await game.settle();
  await game.step(1);
  await game.render();
  assert.deepEqual(await game.cmd('debugworld.check'), []);
  assert.equal(await shot('low-grid').then((f) => f.endsWith('.png')), true);
});

/** Together with physics: colliders drawn over the view must coincide with it. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

await run({ task: 'debugworld.physics', sys: 'physics,debugworld', at: '-160,-250', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  await game.view({ x: -165, y: 34, z: -212, yaw: 0.35, pitch: -0.5 });
  await game.settle();
  await game.step(2);
  await game.render();
  assert.deepEqual(await game.cmd('debugworld.check'), []);
  await shot('physics-plain');
  assert.equal(await game.cmd('debugworld.show', 'colliders', true), true);
  await game.step(2);
  await game.render();
  await shot('physics-colliders');
  assert.equal(await game.cmd('debugworld.show', 'colliders', false), true);
  await game.teleport(440, -300, 0);
  await game.step(1);
  await game.render();
  assert.deepEqual(await game.cmd('debugworld.check'), []);
});

/** Medium and High pictures (shadows, standard materials), and the real frame loop. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

await run({ task: 'debugworld.tiers', sys: 'debugworld', quality: 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  await game.cmd('debugworld.far');
  for (const [name, view] of Object.entries({
    town: { x: -190, y: 26, z: 215, yaw: 0.85, pitch: -0.28 },
    villas: { x: -190, y: 55, z: -300, yaw: -0.75, pitch: -0.5 },
  })) {
    await game.view(view);
    await game.settle();
    await game.step(1);
    await game.render();
    await shot('high-' + name);
    const s = await game.stats();
    assert.ok(s.triangles.shadow > 1000 && s.calls.main <= 450 && s.calls.shadow <= 200 && s.gpuMB <= 450, JSON.stringify(s));
    assert.deepEqual(await game.cmd('debugworld.check'), []);
    console.log(name, JSON.stringify(s.calls), JSON.stringify(s.triangles), s.gpuMB + ' MB');
  }
});
// With requestAnimationFrame and the 4 ms budget: jobs in slices, `settle` from outside.
await run({ task: 'debugworld.tiers', sys: 'debugworld', test: false, at: '-160,-250' }, async ({ game }) => {
  await game.teleport(440, -300, 1);
  await game.settle();
  assert.deepEqual(await game.cmd('debugworld.check'), []);
  await game.cmd('debugworld.far');
  await game.cmd('debugworld.show', 'roads', true);
  assert.ok((await game.cmd('debugworld.count')).quads > 0);
});

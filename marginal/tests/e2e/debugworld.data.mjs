/** The real world, when `data/` has been assembled: three places to look at, on Low. */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

const there = await access(join(ROOT, 'data/manifest.json')).then(() => true, () => false);
if (!there) {
  console.log('SKIPPED: data/manifest.json does not exist');
} else {
  await run({ task: 'debugworld.data', sys: 'debugworld', world: 'data', at: '0,0', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
    await game.cmd('debugworld.far');
    const start = await game.eval(() => window.__game.ctx.world.anchor('spawn.default'));
    const places = {
      spawn: start ? { x: start.x, z: start.z, yaw: start.heading, pitch: -0.1 } : { x: 185, z: -64, yaw: 3.7, pitch: -0.1 },
      bay: { x: -100, y: 160, z: 900, yaw: 0.1, pitch: -0.2 },
      guincho: { x: -5900, y: 60, z: -3000, yaw: 0.6, pitch: -0.1 },
    };
    for (const [name, view] of Object.entries(places)) {
      await game.view(view);
      await game.settle();
      await game.step(2);
      await game.render();
      await shot('data-' + name);
      const s = await game.stats();
      console.log(name, JSON.stringify(s.calls), JSON.stringify(s.triangles), s.gpuMB + ' MB');
      assert.deepEqual(await game.cmd('debugworld.check'), []);
      assert.ok(s.calls.main <= 150 && s.triangles.main <= 400000 && s.gpuMB <= 160, name);
    }
  });
}

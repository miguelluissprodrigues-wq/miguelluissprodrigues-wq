/**
 * Pictures of the sky for a person to judge, 1280 × 720 in tests/out/environment/: the fixture on
 * High, and Cascais bay on the real world when `data/` exists.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { run } from './lib/browser.mjs';

const CLEAR = [[6.5, 1.1], [13, 5.6], [18.5, 4.9], [20.83, 5.2], [21.67, 5.2], [1, 3.2]];
const OTHER = [[14, 5.6, 'cloudy'], [13, 5.6, 'overcast'], [9, 5.6, 'fog'], [16, 5.6, 'rain']];
const FIXTURE = { world: 'fixture', x: -60, y: 25, z: 330 };
const BAY = { world: 'data', x: 700, y: 25, z: 900 };
const real = existsSync(new URL('../../data/manifest.json', import.meta.url));

async function pictures(name, quality, { world, ...eye }, list) {
  await run({ task: 'environment.look', sys: 'physics,debugworld,environment', world, quality, at: `${eye.x},${eye.z}`, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
    for (const [hour, yaw, kind = 'clear'] of list) {
      await game.setTime(hour);
      await game.setWeather(kind);
      await game.view({ ...eye, yaw, pitch: 0.12 });
      await game.settle();
      await game.step(1);
      await game.render();
      await shot(`${name}-${quality}-${String(hour).replace('.', '_')}-${kind}`);
      const s = await game.stats();
      assert.ok(s.calls.main > 1);
      console.log(`${name} ${quality} ${hour} ${kind}: ${JSON.stringify(s.calls)} ${s.triangles.main} triangles, ${s.gpuMB} MB, ${s.ms.environment} ms`);
    }
  });
}

await pictures('fixture', 'high', FIXTURE, CLEAR);
await pictures('fixture', 'high', FIXTURE, OTHER);
await pictures('fixture', 'low', FIXTURE, [CLEAR[1], CLEAR[2], CLEAR[4], CLEAR[5], OTHER[0], OTHER[3]]);
if (real) {
  await pictures('bay', 'high', BAY, CLEAR);
  await pictures('bay', 'high', BAY, OTHER);
} else {
  console.log('SKIPPED: real world, data/manifest.json does not exist');
}

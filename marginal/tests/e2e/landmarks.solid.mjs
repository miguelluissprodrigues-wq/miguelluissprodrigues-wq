/** What stands in the yards of the venues is solid while the player is near: rays, a car and a way round it; and it is gone with the quadrant. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from './lib/browser.mjs';

if (!existsSync(fileURLToPath(new URL('../../data/manifest.json', import.meta.url)))) {
  console.log('landmarks.solid SKIPPED: no data/');
  process.exit(0);
}

await run({ task: 'landmarks.solid', sys: 'physics,environment,terrain,ocean,buildings,vehicles,streets,landmarks', at: 'venue.bia_yard', world: 'data', quality: 'low', viewport: { width: 640, height: 360 }, time: 11 }, async ({ game, shot }) => {
  const visit = async (id) => {
    const v = await game.cmd('landmarks.venue', id);
    await game.view({ x: v.position.x, y: v.position.y + 25, z: v.position.z + 30, yaw: 0, pitch: -0.7 });
    await game.settle();
    await game.step(3);
    return v;
  };
  // From above, a ray meets every box at its top; what it meets says who made it.
  for (const id of ['venue.bia_yard', 'venue.mare_store', 'venue.quintela', 'venue.site_cabin', 'venue.spray_east', 'venue.boat_shed']) {
    await visit(id);
    const boxes = await game.cmd('landmarks.solids', id);
    assert.ok(boxes.length, id);
    const hits = await game.eval((list) => {
      const { physics } = window.__game.ctx.systems;
      return list.map((b) => {
        const from = b.y + b.h / 2 + 1;
        const hit = physics.raycast({ x: b.x, y: from, z: b.z }, { x: 0, y: -1, z: 0 }, 6);
        return hit && { off: from - 1 - (from - hit.distance), tag: { ...hit.tag } };
      });
    }, boxes);
    hits.forEach((h, k) => {
      assert.ok(h && Math.abs(h.off) < 0.03, `${id} box ${k}: ${JSON.stringify(h)}`);
      assert.deepEqual([h.tag.kind, h.tag.source], ['static', 'venue']);
    });
  }
  // A car at 12 m/s against the front end of the container: it stops there.
  const v = await visit('venue.bia_yard');
  const crash = await game.eval(async ({ box }) => {
    const g = window.__game;
    const { vehicles } = g.ctx.systems;
    const [rx, rz] = [Math.sin(box.heading), -Math.cos(box.heading)];                // from the container towards the gate
    const car = vehicles.spawn('hatch_a', { x: box.x + rx * 11, z: box.z + rz * 11, heading: box.heading + Math.PI, speed: 12 });
    let near = Infinity;
    for (let i = 0; i < 120; i++) {
      g.step(1);
      const p = car.body.translation();
      near = Math.min(near, (p.x - box.x) * rx + (p.z - box.z) * rz);
    }
    const out = { near, side: box.d / 2 };
    car.despawn();
    g.step(1);
    return out;
  }, { box: (await game.cmd('landmarks.solids', 'venue.bia_yard'))[0] });
  assert.ok(crash.near > crash.side + 1 && crash.near < crash.side + 3, `the car came within ${crash.near.toFixed(2)} m of the middle of a box that ends at ${crash.side.toFixed(2)} m`);
  await game.view({ x: v.position.x + 12, y: v.position.y + 6, z: v.position.z + 22, yaw: 0, pitch: -0.2 });
  await game.render();
  await shot('bia-yard');
  // Far away nothing of it is left.
  assert.ok((await game.cmd('landmarks.count')).yards > 0);
  await game.view({ x: 5000, y: 60, z: 1500, yaw: 0, pitch: 0 });
  await game.settle();
  await game.step(3);
  assert.equal((await game.cmd('landmarks.count')).yards, 0);
});
console.log('landmarks.solid ok');

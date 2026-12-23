/** Pool and pond of the fixture: basins come and go with their quadrants, leave nothing behind, survive tier changes. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

await run({ task: 'ocean.pools', sys: 'debugworld,ocean', quality: 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  await game.cmd('debugworld.show', 'sea', false);
  const count = async () => {
    const { quads, polygons } = await game.cmd('ocean.count');
    return { quads, polygons };
  };
  // debugworld paints water flat and leaves no hole, unlike `terrain`: cut its ground open here.
  const open = () => game.eval(() => {
    const { ctx } = window.__game;
    ctx.scene.traverse((o) => {
      if (!/^lod0\./.test(o.name) || o.parent.name !== 'debugworld.terrain' || o.userData.cut) return;
      o.userData.cut = true;
      ctx.gfx.extendMaterial(o.material, {
        key: 'test.cut',
        fragmentColor: `if (vGfxWorldPos.x > -215.0 && vGfxWorldPos.x < -207.0 && vGfxWorldPos.z > -316.0 && vGfxWorldPos.z < -312.0) discard;
if (distance(vGfxWorldPos.xz, vec2(-15.0, 110.0)) < 4.85) discard;`,
      });
    });
  });
  const look = async (name, view) => {
    await game.view(view);
    await game.settle();
    await game.step(20);
    await open();
    await game.render();
    await shot(name);
  };
  await look('pool', { x: -211, y: 30.5, z: -306, yaw: 0.05, pitch: -0.42 });
  assert.equal((await count()).polygons >= 1, true);
  await look('pond', { x: -15, y: 8.5, z: 121, yaw: 0, pitch: -0.4 });

  // Everything goes with the quadrants, and coming back does not pile up.
  const at = async (x, z) => {
    await game.view({ x, y: 30, z, yaw: 0, pitch: -0.5 });
    await game.settle();
    await game.step(2);
    await game.render();
    return { ...(await count()), geometries: (await game.stats()).geometries };
  };
  const near = await at(-100, -100);
  assert.deepEqual([near.quads, near.polygons], [2, 2]);
  const away = await at(1500, 1400);
  assert.deepEqual([away.quads, away.polygons], [0, 0]);
  const shown = await game.eval(() => window.__game.ctx.scene.getObjectByName('ocean.basins').visible);
  assert.equal(shown, false);
  // debugworld keeps geometry of its own from the first visit: compare the visits after that.
  const again = await at(-100, -100);
  for (let i = 0; i < 3; i++) {
    await at(1500, 1400);
    assert.deepEqual(await at(-100, -100), again);
  }

  // Tier changes: in place among medium, high and ultra; Low re-creates the system.
  for (const tier of ['medium', 'ultra', 'low', 'high']) {
    await game.setQuality(tier);
    await game.settle();
    await game.step(2);
    await game.render();
    const { triangles, ...rest } = await game.cmd('ocean.count');
    assert.deepEqual(rest, { quads: 2, polygons: 2 }, tier);
    assert.equal(triangles <= 10000, tier === 'low', `${tier}: ${triangles}`);
    assert.equal(await game.eval(() => {
      let n = 0;
      window.__game.ctx.scene.traverse((o) => { if (o.name === 'ocean.sea' || o.name === 'ocean.pools') n++; });
      return n;
    }), 2);
  }
});

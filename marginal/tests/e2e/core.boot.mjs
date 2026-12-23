/** The harness on the fixture without any system: lit scene, debug camera, statistics. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

for (const quality of ['low', 'medium', 'ultra']) {
  await run({ task: 'core.boot', quality, at: 'spawn.default', viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
    assert.equal(await page.evaluate(() => window.__game.ctx.world.manifest.name), 'fixture');
    const start = await game.eval(() => {
      const { ctx } = window.__game;
      const a = ctx.world.anchor('spawn.default');
      return [ctx.camera.position.x - a.x, ctx.camera.position.z - a.z, ctx.game.phase, ctx.time.paused, ctx.stream.ready, ctx.config.quality];
    });
    assert.deepEqual(start, [0, 0, 'play', false, true, quality]);
    await game.view({ x: 480, y: 70, z: -60, yaw: -0.7, pitch: -0.28 });
    await game.settle();
    await game.step(2);
    await game.render();
    await shot('harness-' + quality);
    const s = await game.stats();
    assert.ok(s.triangles.main > 1000 && s.calls.main >= 2 && s.programs > 0 && s.gpuMB > 0, JSON.stringify(s));
    assert.equal(s.calls.post, quality === 'low' ? 0 : 1);
    console.log(quality, JSON.stringify(s));
    const gfx = await game.eval(() => {
      const { gfx, scene, camera, renderer } = window.__game.ctx;
      return {
        env: scene.environment !== null, rt: gfx.sceneRT ? gfx.sceneRT.samples : null, near: camera.near, far: camera.far,
        sun: gfx.lights.sun.castShadow, fog: scene.fog.density > 0, reversed: renderer.capabilities.reversedDepthBuffer,
        pool: gfx.lights.pool.spot.length + gfx.lights.pool.point.length, ratio: gfx.pixelRatio,
      };
    });
    const low = quality === 'low';
    assert.deepEqual(gfx, {
      env: !low, rt: low ? null : quality === 'ultra' ? 4 : 0, near: low ? 0.5 : 0.3, far: 60000, sun: !low, fog: true,
      reversed: true, pool: { low: 0, medium: 4, ultra: 8 }[quality], ratio: 1,
    });
    // Free flight with real keys: W for 1 s, then turn right with an arrow key.
    if (!low) return;
    const pose = () => game.eval(() => ({ ...window.__game.ctx.debug.cam.pose }));
    const before = await pose();
    await page.keyboard.down('KeyW');
    await game.step(60);
    await page.keyboard.up('KeyW');
    await page.keyboard.down('ArrowRight');
    await game.step(30);
    await page.keyboard.up('ArrowRight');
    const after = await pose();
    assert.ok(Math.abs(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) - 14) < 0.5);
    assert.ok(Math.abs(after.yaw - before.yaw - 1.1) < 0.05);
    // The chase camera sits behind an object that faces east.
    const chase = await game.eval(() => {
      const { ctx } = window.__game;
      const object = ctx.gfx.lights.group.clone(false);
      object.position.set(100, 30, -100);
      object.rotation.y = -Math.PI / 2;
      ctx.scene.add(object);
      ctx.debug.cam.follow(object);
      window.__game.step(5);
      const p = ctx.camera.position;
      const d = ctx.camera.getWorldDirection(p.clone());
      ctx.debug.cam.follow(null);
      ctx.scene.remove(object);
      return [p.x < 94, Math.abs(p.z + 100) < 0.01, p.y > 30, d.x > 0.9];
    });
    assert.deepEqual(chase, [true, true, true, true]);
  });
}
// A start at an anchor carries its height: the deck of the bridge, or the ground.
for (const [at, options] of [['activity.bridge', {}], ['spawn.default', { page: 'index', manifest: [] }]]) {
  await run({ task: 'core.boot', at, ...options }, async ({ game }) => {
    const [start, anchor] = await game.eval((id) => {
      const { ctx } = window.__game;
      const { x, y, z, heading } = ctx.world.anchor(id);
      return [{ ...ctx.game.start }, { x, z, heading, y }];
    }, at);
    assert.deepEqual(start, anchor);
    if (at === 'activity.bridge') assert.ok(Math.abs(start.y - 19.5) < 1e-4);
  });
}
// Any place name works; an unknown one is reported.
await run({ task: 'core.boot', at: 'miradouro', time: 18.5, weather: 'rain' }, async ({ game }) => {
  const [x, z, clock, kind] = await game.eval(() => {
    const { ctx } = window.__game;
    return [ctx.camera.position.x, ctx.camera.position.z, ctx.time.clock, ctx.env.weather.kind];
  });
  assert.deepEqual([Math.round(x), Math.round(z), clock, kind], [-280, -480, 18.5, 'rain']);
});

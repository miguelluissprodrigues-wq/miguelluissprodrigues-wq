/** Physics in the browser: colliders follow the focus, ensureAround, interpolation, reinit, debug lines. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

await run({ task: 'physics.world', sys: 'physics', at: '-60,165', params: { ground: 1 }, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  const stats = () => game.cmd('physics.stats');
  const start = await stats();
  console.log('start', JSON.stringify(start));
  assert.ok(start.statics > 50, 'colliders around the start place');
  assert.equal(start.terrain.mode, 'world');

  // Real frames: a body with an object that follows it, an impact, a safe removal.
  const drop = await game.eval(async () => {
    const { ctx, step } = window.__game;
    const { physics } = ctx.systems;
    const { Object3D } = await import('three');
    const heard = [];
    physics.events.on('impact', (e) => heard.push([e.a.entity, e.b.source, e.impulse]));
    const ground = physics.groundAt(-50, 172);
    const body = physics.createBody({
      kind: 'prop', x: -50, y: ground + 5.5, z: 172, entity: 'crate',
      colliders: physics.RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(100),
    });
    const o = new Object3D();
    physics.addInterpolated(body, o);
    step(30);
    const falling = o.position.y;
    step(150);
    const rest = o.position.y - ground;
    physics.removeBody(body);
    step(1);
    return { heard, falling: ground + 5.5 - falling, rest, valid: body.isValid() };
  });
  console.log('drop', JSON.stringify(drop));
  assert.ok(Math.abs(drop.falling - 1.23) < 0.1 && Math.abs(drop.rest - 0.5) < 0.05 && !drop.valid);
  assert.equal(drop.heard[0][0], 'crate');
  assert.ok(Math.abs(drop.heard[0][2] / (100 * Math.sqrt(2 * 9.81 * 5)) - 1) < 0.1);

  // Teleport away: the town's colliders go, the street under the bridge gets its own.
  const seen = (x, z) => game.eval(([a, b]) => {
    const { physics } = window.__game.ctx.systems;
    const hit = physics.raycast({ x: a, y: 100, z: b }, { x: 0, y: -1, z: 0 }, 200, physics.GROUPS.STATIC);
    return hit && hit.tag.source;
  }, [x, z]);
  assert.equal(await seen(-125, 149), 'building');
  assert.equal(await seen(300, -250), null);
  await game.teleport(300, -300, 0);
  assert.equal(await seen(-125, 149), null);
  assert.equal(await seen(300, -250), 'deck');
  assert.equal(await game.eval(() => window.__game.ctx.systems.physics.ensureAround(300, -300, 80)), true);
  await game.teleport(560, 360, 0);
  const sea = await stats();
  assert.equal(sea.statics, 0);
  assert.equal(sea.colliders, 1);

  // While paused physics stands still; after reinit it is a new, working world.
  const steps = await game.eval(() => {
    const { ctx, step } = window.__game;
    const n = ctx.systems.physics.stats().steps;
    const release = ctx.game.pause('menu');
    step(5);
    release();
    return ctx.systems.physics.stats().steps - n;
  });
  assert.equal(steps, 0);
  await game.eval(() => window.__game.ctx.game.reinit());
  await game.teleport(-60, 165, 0);
  await game.step(3);
  assert.equal((await stats()).statics, start.statics);

  // Step time in the browser: 25 boxes on the ground, kept awake.
  await game.cmd('physics.dropBoxes', -52, 172, 25, 1);
  const boxes = await game.eval(() => {
    const { ctx, step } = window.__game;
    const { physics } = ctx.systems;
    const ms = [];
    step(60);
    for (let i = 0; i < 120; i++) {
      physics.world.forEachRigidBody((b) => b.wakeUp());
      step(1);
      ms.push(physics.stats().lastStepMs);
    }
    ms.sort((a, b) => a - b);
    return { median: ms[60], p95: ms[114], stats: physics.stats() };
  });
  console.log('25 boxes awake', JSON.stringify(boxes));
  assert.equal(boxes.stats.awake, 25);

  // Look at it.
  await game.cmd('physics.debugDraw', true);
  await game.view({ x: -68, y: 22, z: 192, yaw: 0.35, pitch: -0.45 });
  await game.settle();
  await game.step(1);
  await game.render();
  await shot('debug-town');
  await game.view({ x: -56, y: 6, z: 184, yaw: 0.5, pitch: -0.25 });
  await game.step(1);
  await game.render();
  await shot('debug-boxes');
  await game.view({ x: 262, y: 34, z: -222, yaw: 0.85, pitch: -0.42 });
  await game.settle();
  await game.step(1);
  await game.render();
  await shot('debug-bridge');
  await game.cmd('physics.debugDraw', false);
  assert.equal(await game.eval(() => window.__game.ctx.scene.getObjectByName('physics') === undefined), true);
});

// A teleport in test mode ends without a single frame of the loop, on every tier: near by, where quadrants are at LOD0 already, and far away.
for (const quality of ['low', 'medium', 'high', 'ultra']) {
  await run({ task: 'physics.world', sys: 'physics', at: '-60,165', quality, params: { ground: 1 } }, async ({ game }) => {
    const out = await game.eval(async () => {
      const g = window.__game; const { ctx } = g; const { physics } = ctx.systems; const at = []; const frame = ctx.time.frame;
      for (const [x, z] of [[60, -60], [120, -60], [300, -300], [-60, 165]]) {
        const done = await Promise.race([g.teleport(x, z, 0).then(() => true), new Promise((r) => { setTimeout(r, 60000, false); })]); if (!done) return { at, stuck: [x, z] };
        at.push(await physics.ensureAround(x, z, 80));
      }
      return { at, frames: ctx.time.frame - frame };
    });
    console.log(quality, JSON.stringify(out)); assert.ok(!out.stuck, `never arrived at ${out.stuck}`); assert.ok(out.at.every((v) => v === true), JSON.stringify(out)); assert.equal(out.frames, 0);
  });
}

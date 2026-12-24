import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';
import { rig } from '../lib/physics-rig.mjs';

const close = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) < tol, `${what} ${a} != ${b}`);

test('a body dropped on the bridge rests on the deck, one beside it on the terrain below', async () => {
  const r = await rig();
  await r.go(300, -250);
  const { world } = r;
  const deck = r.box(300, 21.5, -250);
  const beside = r.box(300, 21.5, -240);
  r.tick(300);
  close(deck.translation().y, 19.5 + 0.5, 0.02, 'deck');
  close(beside.translation().y, world.heightAt(300, -240) + 0.5, 0.05, 'terrain');
  assert.ok(world.heightAt(300, -240) < 13);
  assert.ok(deck.isSleeping() && beside.isSleeping());
  r.done();
});

test('groundAt: street under the deck, deck from above, pavement, bare terrain', async () => {
  const r = await rig();
  const { world, physics } = r;
  await r.go(300, -250);
  close(physics.groundAt(300, -250), world.heightAt(300, -250), 1e-9);
  close(physics.groundAt(300, -250, 25), 19.5, 0.001);
  close(physics.groundAt(300, -250, 19.6), 19.5, 0.001);
  assert.equal(physics.groundAt(250, -300), world.heightAt(250, -300));
  assert.equal(physics.groundAt(250, -300, -50), world.heightAt(250, -300), 'from below the terrain');
  await r.go(0, 155);
  close(physics.groundAt(6, 155.5), world.heightAt(6, 155.5) + 0.12, 0.001);
  // At the zebra (x = 0) the kerb edge (z = 156.5) is lowered and the pavement, 2 m wide, slopes up from it.
  close(physics.groundAt(0, 156.45), world.heightAt(0, 156.45) + 0.0274, 0.002);
  close(physics.groundAt(0, 155.5), world.heightAt(0, 155.5) + 0.0725, 0.002);
  close(physics.groundAt(-2.3, 156.49), world.heightAt(-2.3, 156.49) + 0.0725, 0.003);
  close(physics.groundAt(0, 160), world.heightAt(0, 160), 0.001);
  close(physics.groundAt(-40, 300, 3), 1.2, 0.001);
  assert.throws(() => physics.groundAt(NaN, 0), TypeError);
  r.done();
});

test('wheel rays see the kerb, a vehicle body does not', async () => {
  const r = await rig();
  await r.go(0, 160);
  const { world, physics, R } = r;
  const { mask, body, VEHICLE } = physics.GROUPS;
  const ground = world.heightAt(6, 155.5);
  const hit = physics.raycast({ x: 6, y: ground + 1, z: 155.5 }, { x: 0, y: -1, z: 0 }, 2, mask.wheel);
  close(hit.point.y, ground + 0.12, 0.005);
  assert.equal(hit.tag.source, 'kerb');
  // A low box of the chassis group swept across the kerb line (z = 156.5) meets nothing.
  const chassis = new R.Cuboid(0.2, 0.02, 0.2);
  const from = { x: 5, y: ground + 0.09, z: 158.5 };
  const north = { x: 0, y: 0, z: -1 };
  assert.equal(physics.shapeCast(chassis, from, null, north, 3, body.vehicle.collision)?.tag, undefined);
  const seen = physics.shapeCast(chassis, from, null, north, 3, mask.wheel);
  assert.equal(seen.tag.source, 'kerb');
  close(seen.distance, 1.8, 0.02);
  assert.equal(body.vehicle.collision >>> 16, VEHICLE);
  // The same in the simulation: a vehicle box slides over the line, a prop stops at it.
  const slide = (kind) => {
    const b = r.box(5, world.heightAt(5, 158.5) + 0.06, 158.5, { kind, hx: 0.3, hy: 0.05, hz: 0.3, mass: 200, friction: 0, linvel: { x: 0, y: 0, z: -5 } });
    r.tick(60, () => { b.setLinvel({ x: 0, y: b.linvel().y, z: Math.min(b.linvel().z, -1) }, true); });
    const { z } = b.translation();
    physics.removeBody(b);
    r.tick(1);
    return z;
  };
  assert.ok(slide('vehicle') < 155);
  assert.ok(slide('prop') > 156.5);
  r.done();
});

test('sync() shows a new collider and a moved body to queries without a step', async () => {
  const r = await rig();
  const { physics } = r;
  const down = { x: 0, y: -1, z: 0 };
  r.tick(3);
  const faller = r.box(50, 150, -300);
  r.tick(5);
  const before = { ...faller.linvel() };
  const b = r.box(0, 100, -300);
  const cast = (x) => physics.raycast({ x, y: 110, z: -300 }, down, 20);
  assert.equal(cast(0), null);
  physics.sync();
  close(cast(0).distance, 9.5, 1e-3);
  assert.equal(cast(0).collider.parent().handle, b.handle);
  physics.setPose(b, { x: 10, y: 100, z: -300 });
  assert.equal(cast(10), null);
  physics.sync();
  close(cast(10).distance, 9.5, 1e-3);
  assert.equal(cast(0), null);
  close(faller.linvel().y, before.y, 1e-5);
  assert.equal(physics.world.timestep.toFixed(5), (1 / 60).toFixed(5));
  assert.equal(cast(10).tag.kind, 'prop');
  assert.equal(physics.raycast({ x: 10, y: 110, z: -300 }, down, 20, undefined, { exclude: b }), null);
  r.done();
});

test('sync() in the middle of a tick does not jump kinematic bodies', async () => {
  const r = await rig();
  const y = r.world.heightAt(0, -300);
  const c = r.physics.createCharacterBody(1.7, { x: 0, y, z: -300 });
  r.tick(2);
  c.setNextKinematicTranslation({ x: 0.1, y, z: -300 });
  r.physics.sync();
  close(c.translation().x, 0, 1e-6);
  r.tick(1);
  close(c.translation().x, 0.1, 1e-6);
  close(c.linvel().x, 6, 0.01);
  r.done();
});

test('removal waits for the end of the tick and is safe from anywhere', async () => {
  const r = await rig();
  const { physics } = r;
  const y = r.world.heightAt(0, -300);
  const boxes = Array.from({ length: 12 }, (_, i) => r.box(i * 0.9, y + 1, -300, { entity: i }));
  let calls = 0;
  physics.events.on('contact:start', ({ a }) => {
    const b = boxes[a.entity];
    physics.removeBody(b);
    physics.removeBody(b);
    physics.removeBody(boxes[(a.entity + 1) % 12]);
    b.applyImpulse({ x: 0, y: 1, z: 0 }, true);                // still usable inside the handler
    calls++;
    assert.ok(b.isValid());
    assert.equal(physics.isAlive(b), false);
  });
  r.tick(60);
  assert.ok(calls > 0);
  assert.ok(boxes.every((b) => !b.isValid()));
  assert.equal(physics.stats().bodies, 0);
  physics.removeBody(boxes[0]);
  physics.removeBody(null);
  // While paused only `frame` runs.
  const last = r.box(0, 100, 0);
  physics.removeBody(last);
  assert.ok(last.isValid());
  physics.frame(0.016);
  assert.equal(last.isValid(), false);
  r.tick(5);
  r.done();
});

test('bad numbers and kinds are refused before they reach Rapier', async () => {
  const r = await rig();
  const { physics, R } = r;
  const colliders = () => R.ColliderDesc.ball(0.5);
  assert.throws(() => physics.createBody({ kind: 'prop', x: NaN, y: 0, z: 0, colliders: colliders() }), /finite/);
  assert.throws(() => physics.createBody({ kind: 'prop', x: 0, y: 0, colliders: colliders() }), /finite/);
  assert.throws(() => physics.createBody({ kind: 'static', x: 0, y: 0, z: 0, colliders: colliders() }), /kind/);
  const b = physics.createBody({ kind: 'prop', x: 0, y: 100, z: 0, colliders: colliders() });
  assert.throws(() => physics.setPose(b, { x: 0, y: undefined, z: 0 }), /finite/);
  assert.throws(() => physics.pushForce(b, { x: 0, y: NaN, z: 0 }), /finite/);
  assert.throws(() => physics.raycast({ x: 0, y: NaN, z: 0 }, { x: 0, y: -1, z: 0 }, 5), /finite/);
  const at = { x: 0, y: 100, z: 0 };
  assert.throws(() => physics.createBody({ kind: 'prop', ...at, heading: NaN, colliders: colliders() }), /finite/);
  assert.throws(() => physics.createBody({ kind: 'prop', ...at, colliders: colliders().setMass(NaN) }), /mass NaN/);
  assert.throws(() => physics.createBody({ kind: 'prop', ...at, colliders: [colliders(), colliders().setTranslation(0, NaN, 0)] }), /y NaN/);
  assert.throws(() => physics.createBody({ kind: 'prop', ...at, colliders: R.ColliderDesc.ball(NaN) }), /radius NaN/);
  assert.throws(() => physics.createCharacterBody(NaN, at), /height/);
  assert.throws(() => physics.createCharacterBody(1.7, { ...at, heading: NaN }), /finite/);
  const down = { x: 0, y: -1, z: 0 };
  for (const d of [NaN, undefined]) {
    assert.throws(() => physics.raycast(at, down, d), /maxDist/);
    assert.throws(() => physics.shapeCast(new R.Ball(0.3), at, null, down, d), /maxDist/);
  }
  assert.ok(physics.raycast(at, down, Infinity));
  assert.equal(physics.stats().bodies, 1);
  r.done();
});

test('helpers refuse a removed body and leave the world working', async () => {
  const r = await rig();
  const { physics } = r;
  const y = r.world.heightAt(0, -300);
  const dead = r.box(0, 100, 0);
  const walker = physics.createCharacterBody(1.7, { x: 0, y, z: -300 });
  const gone = [dead.collider(0), walker.collider(0)];
  physics.removeBody(dead);
  physics.removeBody(walker);
  r.tick(2);
  const v = { x: 0, y: 1, z: 0 };
  for (const call of [
    () => physics.pushForce(dead, v), () => physics.pushForce(dead, v, v), () => physics.pushTorque(dead, v),
    () => physics.setPose(dead, v), () => physics.sleep(dead), () => physics.moveCharacter(walker, v),
    () => physics.addInterpolated(dead, new Object3D()), () => physics.setupBody(dead, 'prop', { kind: 'prop' }),
  ]) assert.throws(call, { name: 'TypeError', message: /the body was removed/ });
  assert.throws(() => physics.pushForce(null, v), /no body/);
  physics.removeInterpolated(dead);
  physics.removeBody(dead);
  assert.equal(physics.isAlive(dead), false);
  for (const c of gone) physics.tagOf(c);
  const b = r.box(5, y + 5, -300);
  r.tick(200);
  close(b.translation().y, r.world.heightAt(5, -300) + 0.5, 0.05);
  r.done();
});

test('pushForce is F·h per tick and never wakes a sleeping body', async () => {
  const r = await rig();
  const { physics } = r;
  const b = r.box(0, 200, 0, { mass: 100 });
  r.tick(30, () => physics.pushForce(b, { x: 200, y: 100 * 9.81, z: 0 }));
  close(b.linvel().x, 1, 0.001);
  close(b.linvel().y, 0, 0.001);
  r.tick(10, () => physics.pushTorque(b, { x: 0, y: 50, z: 0 }));
  assert.ok(b.angvel().y > 0.1);
  const s = r.box(0, r.world.heightAt(0, -300) + 0.5, -300, { sleeping: true });
  r.tick(5, () => physics.pushForce(s, { x: 1e5, y: 0, z: 0 }));
  assert.ok(s.isSleeping());
  r.done();
});

test('interpolation: objects lie between the last two steps, snap on setPose, end with the body', async () => {
  const r = await rig();
  const { physics, ctx } = r;
  const b = r.box(0, 200, 0, { linvel: { x: 60, y: 0, z: 0 }, angvel: { x: 0, y: 6, z: 0 } });
  const o = new Object3D();
  physics.addInterpolated(b, o);
  assert.equal(o.position.y, 200);
  ctx.time.alpha = 0.25;
  r.tick(4);
  close(o.position.x, 3.25, 1e-3);
  close(2 * Math.atan2(o.quaternion.y, o.quaternion.w), 0.325, 2e-3);
  physics.setPose(b, { x: -50, y: 100, z: 5, heading: Math.PI / 2 });
  assert.deepEqual(o.position.toArray(), [-50, 100, 5]);
  close(o.quaternion.y, -Math.SQRT1_2, 1e-6);
  assert.deepEqual([b.linvel().x, b.angvel().y], [0, 0]);
  r.tick(1);
  close(o.position.x, -50, 1e-3);
  physics.removeBody(b);
  r.tick(1);
  assert.equal(physics.stats().interpolated, 0);
  // Resting bodies stop costing anything but stay in place.
  const s = r.box(0, r.world.heightAt(0, -300) + 0.5, -300);
  const p = new Object3D();
  physics.addInterpolated(s, p);
  r.tick(200);
  assert.ok(s.isSleeping());
  close(p.position.y, s.translation().y, 1e-6);
  r.done();
});

test('a box sliding along a guard rail does not catch on its joints', async () => {
  const r = await rig({ lod0: 400 });
  await r.go(300, -250);
  // Rail at z = -254.5, x 320…410, cut at x = 350; the box is pressed against its north side.
  for (const [hy, x0] of [[0.3, 322], [0.4, 326], [0.6, 325]]) {
    const b = r.box(x0, r.world.heightAt(x0, -256) + hy + 0.02, -256, { hx: 1.5, hy, hz: 0.8, mass: 1000, friction: 0 });
    r.tick(2);
    b.setLinvel({ x: 25, y: -2, z: 2 }, true);
    let last = null;
    let loss = 0;
    let kick = 0;
    r.tick(170, () => r.physics.pushForce(b, { x: 0, y: 0, z: 3000 }), (i) => {
      const u = { ...b.linvel() };
      if (i > 40) {                                           // after touching down and meeting the rail
        loss = Math.max(loss, last.x - u.x);
        kick = Math.max(kick, u.y - last.y);
      }
      last = u;
    });
    assert.ok(b.translation().x > 375 && b.translation().z < -255, `ended at ${b.translation().x}, ${b.translation().z}`);
    assert.ok(loss < 0.3 && kick < 0.8, `half height ${hy}: lost ${loss}, thrown up ${kick} m/s in one tick`);
    r.physics.removeBody(b);
    r.tick(1);
  }
  r.done();
});

test('a box sliding along a terrace does not catch on the party walls', async () => {
  const r = await rig({ lod0: 400 });
  await r.go(-160, -100);
  // West fronts of the four houses of mass 4: x = -154, z -118…-86, in two tiles.
  const x = -154 - 0.85;
  const b = r.box(x - 0.1, r.world.heightAt(x, -130) + 0.42, -130, { kind: 'vehicle', hx: 0.8, hy: 0.4, hz: 1.5, mass: 1000, friction: 0 });
  let last = 20;
  let loss = 0;
  r.tick(2);
  b.setLinvel({ x: 0, y: 0, z: 20 }, true);
  const seen = new Set();
  r.physics.events.on('contact:start', (e) => seen.add(e.b.source));
  r.tick(220, () => {
    const { z } = b.translation();
    if (z > -116) r.physics.pushForce(b, { x: 8000, y: 0, z: 0 });
  }, () => {
    const { z } = b.linvel();
    if (b.translation().z > -112 && b.translation().z < -86) loss = Math.max(loss, last - z);
    last = z;
  });
  assert.ok(seen.has('building'));
  assert.ok(loss < 0.5, `lost ${loss} m/s in one tick`);
  assert.ok(b.translation().z > -86, `ended at ${b.translation().z}`);
  r.done();
});

test("Rapier's own lists agree with its world without the search for soft bodies, whatever comes and goes", async () => {
  const r = await rig({ lod0: 200, lod1: 500 });
  const { physics } = r;
  const { world } = physics;
  const same = (when) => {
    const raw = { bodies: [], colliders: [] };
    world.bodies.raw.forEachRigidBodyHandle((h) => raw.bodies.push(h));
    world.colliders.raw.forEachColliderHandle((h) => raw.colliders.push(h));
    for (const [name, handles] of Object.entries(raw)) {
      assert.deepEqual(world[name].getAll().map((o) => o.handle).sort((a, b) => a - b), handles.sort((a, b) => a - b), `${name} ${when}`);
    }
  };
  let bodies = [];
  for (const [x, z] of [[-160, 160], [300, -250], [-160, 160], [900, -900], [-160, 160]]) {
    await r.go(x, z);
    same('after tiles came');
    for (let i = 0; i < 12; i++) {
      bodies.push(physics.createBody({ kind: 'vehicle', x: x + i * 3, y: 40 + i, z, colliders: [physics.RAPIER.ColliderDesc.cuboid(1, 0.4, 2), physics.RAPIER.ColliderDesc.ball(0.4).setTranslation(0, 1, 0)] }));
    }
    r.tick(5);
    same('after bodies came');
    bodies.forEach((b, i) => { if (i % 3) physics.removeBody(b); });
    bodies = bodies.filter((b, i) => i % 3 === 0);
    r.tick(3);
    same('after bodies went');
  }
  for (const b of bodies) physics.removeBody(b);
  r.tick(2);
  assert.equal(world.bodies.len(), 0);
  same('in the end');
  r.done();
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from '../lib/physics-rig.mjs';

const H = 1 / 60;

/** Walk with a constant velocity (m/s) and gravity; returns the last result of moveCharacter. */
function walk(r, body, vx, vz, ticks) {
  let fall = 0;
  let last;
  let grounded = 0;
  r.tick(ticks, () => {
    fall -= 9.81 * H;
    last = r.physics.moveCharacter(body, { x: vx * H, y: fall * H, z: vz * H });
    if (last.grounded) {
      fall = 0;
      grounded++;
    }
  });
  return { ...last, share: grounded / ticks };
}

/** A long ramp rising towards +x at the given angle, high above the ground. */
function ramp(r, degrees) {
  const a = (degrees * Math.PI) / 180;
  const g = r.physics.GROUPS.body.static;
  r.physics.world.createCollider(r.R.ColliderDesc.cuboid(30, 0.5, 5)
    .setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) })
    .setTranslation(0 + 0.5 * Math.sin(a), 200 - 0.5 * Math.cos(a), 0)
    .setCollisionGroups(g.collision).setSolverGroups(g.solver));
  r.physics.sync();
  return (x) => 200 + x * Math.tan(a);
}

test('the body origin is the feet', async () => {
  const r = await rig();
  const y = r.world.heightAt(0, -300);
  const c = r.physics.createCharacterBody(1.7, { x: 0, y, z: -300, heading: 1, entity: 'p' });
  assert.ok(Math.abs(c.collider(0).translation().y - (y + 0.85)) < 1e-4);
  assert.ok(Math.abs(c.collider(0).halfHeight() - 0.55) < 1e-6);
  assert.deepEqual(r.physics.tagOf(c.collider(0)), { kind: 'character', entity: 'p' });
  walk(r, c, 0, 0, 30);
  const gap = c.translation().y - y;
  assert.ok(gap >= 0 && gap < 0.04, `stands ${gap} m above the ground`);
  r.done();
});

test('climbs the kerb and comes down again', async () => {
  const r = await rig();
  await r.go(0, 160);
  const { world } = r;
  const c = r.physics.createCharacterBody(1.7, { x: 5, y: world.heightAt(5, 160), z: 160 });
  const up = walk(r, c, 0, -1.4, 200);
  let p = c.translation();
  assert.ok(Math.abs(p.z - (160 - (1.4 * 200) / 60)) < 0.15, `z ${p.z}`);
  assert.ok(Math.abs(p.y - world.heightAt(p.x, p.z) - 0.12) < 0.04, `y ${p.y - world.heightAt(p.x, p.z)}`);
  assert.ok(up.grounded);
  walk(r, c, 0, 1.4, 200);
  p = c.translation();
  assert.ok(Math.abs(p.z - 160) < 0.3 && p.y - world.heightAt(p.x, p.z) < 0.04);
  r.done();
});

test('walks up a 40° slope, not up a 47° one, and slides down 55°', async () => {
  for (const [angle, check] of [
    [40, (x0, x1) => x1 > x0 + 1.2],
    [47, (x0, x1) => Math.abs(x1 - x0) < 0.3],
    [55, (x0, x1) => x1 < x0 - 1],
  ]) {
    const r = await rig();
    const surface = ramp(r, angle);
    const c = r.physics.createCharacterBody(1.7, { x: 2, y: surface(2.3) + 0.1, z: 0 });
    walk(r, c, 0, 0, 5);
    const x0 = c.translation().x;
    const last = walk(r, c, angle < 50 ? 1.4 : 0, 0, 120);
    const x1 = c.translation().x;
    assert.ok(check(x0, x1), `${angle}°: ${x0.toFixed(2)} -> ${x1.toFixed(2)} ${JSON.stringify(last)}`);
    r.done();
  }
});

test('is stopped by a wall and slides along it, climbs the stairs of the footbridge', async () => {
  const r = await rig();
  await r.go(-60, 160);
  const { world } = r;
  // South wall of the townhouses (z = 154), pushed into it diagonally from the pavement.
  const c = r.physics.createCharacterBody(1.8, { x: -110, y: world.heightAt(-110, 155.6) + 0.12, z: 155.6 });
  walk(r, c, 1, -1, 180);
  const p = c.translation();
  assert.ok(p.z > 154.29 && p.z < 154.4, `z ${p.z}`);
  assert.ok(p.x > -110 + 2, `x ${p.x}`);
  // The south flight runs from the deck end (z = 180, y = 6.2) outwards.
  const d = r.physics.createCharacterBody(1.7, { x: -60, y: world.heightAt(-60, 190), z: 190 });
  walk(r, d, 0, -1.4, 660);
  const q = d.translation();
  assert.ok(Math.abs(q.y - 6.2) < 0.05 && q.z < 178, `at ${q.y.toFixed(2)}, z ${q.z.toFixed(2)}`);
  r.done();
});

test('pushes no vehicle, is blocked by one', async () => {
  const r = await rig();
  const y = r.world.heightAt(0, -300);
  const car = r.box(3, y + 0.8, -300, { kind: 'vehicle', hx: 1, hy: 0.7, hz: 2, mass: 1200 });
  r.tick(60);
  const x0 = car.translation().x;
  const c = r.physics.createCharacterBody(1.7, { x: 0, y, z: -300 });
  walk(r, c, 2, 0, 120);
  assert.ok(c.translation().x < x0 - 1.29 && c.translation().x > x0 - 1.4, `x ${c.translation().x}`);
  assert.ok(Math.abs(car.translation().x - x0) < 1e-3);
  r.done();
});

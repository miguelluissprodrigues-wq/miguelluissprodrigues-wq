/** The box car of `freedrive` on the fixture world, in Node: driving, slopes, walls, input mapping. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOX, BoxCar, driveInput, roadSpot, standHeight } from '../../src/dev/freedrive.js';
import { H, rig } from './physics.rig.test.mjs';

const EAST = Math.PI / 2;
const kmh = (v) => v / 3.6;

async function drive({ x, z, heading, speed = 0, y, wetness = 0 }, fn) {
  const r = await rig({ at: [x, z] });
  r.ctx.env = { weather: { wetness } };
  await r.go(x, z);
  const ground = r.physics.groundAt(x, z, y);
  const car = new BoxCar(r.ctx, { x, y: ground, z, heading });
  car.body.setLinvel({ x: Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed }, true);
  const run = (seconds, input = {}, each = () => {}) => {
    car.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: 0, ...input });
    r.tick(Math.round(seconds / H), () => car.tick(H), () => each(car.body.translation(), car));
    return car.body.translation();
  };
  const heading_ = () => {
    const q = car.body.rotation();
    return Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  };
  await fn({ ...r, car, run, headingOf: heading_ });
  assert.ok(Number.isFinite(car.body.translation().x));
  car.despawn();
  r.tick(1);
  r.done();
}

test('driveInput: brake becomes reverse at a standstill, throttle brakes a rolling-back car', () => {
  const input = (gas, brake, steer = 0, hand = false) => ({
    axis: (n) => ({ throttle: gas, brake, steer })[n], down: (n) => n === 'handbrake' && hand,
  });
  const map = (i, speed) => { const o = driveInput(i, speed); return [o.throttle, o.brake, o.steer, o.handbrake]; };
  assert.deepEqual(map(input(1, 0, -0.5), 10), [1, 0, -0.5, 0]);
  assert.deepEqual(map(input(0, 0.8), 10), [0, 0.8, 0, 0]);
  assert.deepEqual(map(input(0, 0.8), 0.2), [-0.8, 0, 0, 0]);
  assert.deepEqual(map(input(0, 1), -5), [-1, 0, 0, 0]);
  assert.deepEqual(map(input(1, 0), -5), [0, 1, 0, 0]);
  assert.deepEqual(map(input(1, 1, 0, true), 0), [1, 1, 0, 1]);
});

test('stands at its ride height and falls asleep', async () => {
  await drive({ x: -300, z: -250, heading: EAST }, ({ car, run, world }) => {
    const p = run(4);
    assert.ok(Math.abs(p.y - world.heightAt(p.x, p.z)) < 0.03, `ride height ${p.y - world.heightAt(p.x, p.z)}`);
    assert.equal(car.state.onGround, 4);
    assert.ok(car.body.isSleeping());
    run(1, { throttle: 1 });
    assert.ok(car.state.speed > 2, 'the throttle wakes it');
  });
});

test('holds on the hill without any input', async () => {
  await drive({ x: -230, z: -400, heading: 0 }, ({ run, world }) => {
    const n = world.normalAt(-230, -400);
    assert.ok(n[1] < 0.995, 'this is a slope');
    const a = { ...run(1) };
    const b = run(10);
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.02, `slid ${Math.hypot(b.x - a.x, b.z - a.z)} m`);
  });
});

test('accelerates to 100 km/h, brakes to a stop, reverses', async () => {
  await drive({ x: -390, z: -248.2, heading: EAST }, ({ car, run, world }) => {
    let t = 0;
    let low = 0;
    while (car.state.speed < kmh(100) && t < 25) {
      run(0.1, { throttle: 1 }, (p) => { low = Math.max(low, Math.abs(p.y - world.heightAt(p.x, p.z))); });
      t += 0.1;
    }
    assert.ok(t > 5 && t < 14, `0-100 km/h in ${t.toFixed(1)} s`);
    assert.ok(Math.abs(car.body.translation().z + 248.2) < 0.5, 'keeps its lane on a road with cross-fall');
    assert.ok(low < 0.15, `left the ground by ${low}`);
    const from = car.body.translation();
    let s = 0;
    while (car.state.speed > 0.5 && s < 10) { run(0.1, { brake: 1 }); s += 0.1; }
    const distance = car.body.translation().x - from.x;
    assert.ok(distance > 35 && distance < 60, `braking distance ${distance.toFixed(1)} m`);
    run(4, { throttle: -1 });
    assert.ok(car.state.speed < -4 && car.state.speed > -BOX.reverseSpeed - 0.5, `reverse ${car.state.speed}`);
  });
});

for (const v of [15, 50, 120]) {
  test(`steering at ${v} km/h turns right, stays upright and settles straight`, async () => {
    await drive({ x: -370, z: -252, heading: EAST, speed: kmh(v) }, ({ car, run, headingOf }) => {
      let tilt = 1;
      const h0 = headingOf();
      run(1, { steer: 1, throttle: 0.3 }, () => { tilt = Math.min(tilt, car.state.upright); });
      const turned = headingOf() - h0;
      assert.ok(turned > 0.12 && turned < 1.6, `turned ${turned.toFixed(2)} rad in 1 s`);
      run(1, { throttle: 0.2 });
      const w = car.body.angvel();
      assert.ok(Math.abs(w.y) < 0.12, `still turning at ${w.y.toFixed(3)} rad/s`);
      assert.ok(tilt > 0.9, 'did not lean over');
      const p = car.body.linvel();
      const slide = p.x * Math.cos(headingOf()) + p.z * Math.sin(headingOf());
      assert.ok(Math.abs(slide) < 1.5, `sliding sideways at ${slide.toFixed(2)} m/s`);
    });
  });
}

test('rolling slowly the car does not shiver sideways', async () => {
  await drive({ x: -300, z: -250, heading: EAST, speed: 1.5 }, ({ car, run }) => {
    run(0.5, { throttle: 0.05 });
    let flips = 0;
    let last = 0;
    run(2, { throttle: 0.05 }, () => {
      const v = car.body.linvel().z;
      if (Math.abs(v) > 0.02 && Math.sign(v) !== last) { if (last) flips++; last = Math.sign(v); }
    });
    assert.ok(flips <= 1, flips + ' sign changes');
  });
});

test('the handbrake swings the tail round', async () => {
  await drive({ x: -370, z: -252, heading: EAST, speed: kmh(60) }, ({ run, headingOf }) => {
    const h0 = headingOf();
    run(1.2, { steer: 1, handbrake: 1 });
    assert.ok(headingOf() - h0 > 0.9, `turned ${headingOf() - h0}`);
  });
});

test('walls stop it at 130 km/h', async () => {
  // Building mass 2 (x -146…-122, z -280…-256), and the 0.2 m wall at z = 195 from the north.
  await drive({ x: -175, z: -262, heading: EAST, speed: kmh(130) }, ({ run }) => {
    let far = -Infinity;
    run(3, { throttle: 1 }, (p) => { far = Math.max(far, p.x); });
    assert.ok(far < -146, `reached ${far}`);
  });
  await drive({ x: 60, z: 175, heading: Math.PI, speed: kmh(130) }, ({ run }) => {
    let far = -Infinity;
    run(3, { throttle: 1 }, (p) => { if (p.y < 4) far = Math.max(far, p.z); });
    assert.ok(far < 195, `reached ${far}`);
  });
});

test('crosses the bridge on its deck with the grip of the deck', async () => {
  await drive({ x: 255, z: -248.2, heading: EAST, speed: 15 }, ({ car, run }) => {
    let lowest = Infinity;
    run(4, { throttle: 0.2 }, (p) => { if (p.x > 285 && p.x < 315) lowest = Math.min(lowest, p.y); });
    assert.ok(car.body.translation().x > 315);
    assert.ok(Math.abs(lowest - 19.5) < 0.1, `on the bridge at ${lowest}`);
  });
});

test('a wet road needs a longer way to stop', async () => {
  const way = {};
  for (const wetness of [0, 1]) {
    await drive({ x: -300, z: -248.2, heading: EAST, speed: 20, wetness }, ({ car, run }) => {
      while (car.state.speed > 0.5 || !car.state.onGround) run(0.05, { brake: 1 });
      way[wetness] = car.body.translation().x + 300;
    });
  }
  assert.ok(way[1] > way[0] * 1.25, JSON.stringify(way));
});

test('waits where no colliders exist yet', async () => {
  await drive({ x: 60, z: 175, heading: 0 }, async ({ car, run, ctx, go }) => {
    run(1);
    ctx.stream.setFocus(-390, -590);
    await ctx.stream.settle();
    const a = { ...run(0.2, { throttle: 1 }) };
    const b = run(2, { throttle: 1 });
    assert.ok(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 0.01);
    assert.equal(car.state.speed, 0);
    await go(60, 175);
    run(2, { throttle: 1 });
    assert.ok(car.state.speed > 3, 'drives on when they are back');
  });
});

test('roadSpot: right-hand lane, permitted direction, deck or street by height', async () => {
  const r = await rig();
  const { world } = r;
  const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
  let s = roadSpot(world, 0, -240, EAST);
  near(s.heading, EAST);
  assert.ok(s.z > -249, 'eastbound traffic drives on the south side');
  s = roadSpot(world, 100, -249, -1.4);
  near(Math.abs(s.heading), EAST);
  assert.ok(s.heading < 0 && s.z < -250, 'westbound on the north side');
  // The one-way street 14 → 13 runs west whatever the car did.
  s = roadSpot(world, -60, -19, EAST);
  near(s.heading, -EAST);
  // Under and on the bridge.
  near(roadSpot(world, 300, -250, 0, 12.5).y, 12.5, 0.1);
  near(roadSpot(world, 300, -250, EAST, 19.5).y, 19.5);
  // Height only chooses between levels: it does not send the car to a far road that is as high.
  const far = roadSpot(world, 300, -250, EAST, 19.5);
  s = roadSpot(world, 0, -240, EAST, far.y);
  assert.ok(Math.hypot(s.x, s.z + 240) < 30, JSON.stringify(s));
  // Never at the very end of a road, where the world stops.
  assert.ok(roadSpot(world, -399, -250, EAST).x >= -394.01);
  r.done();
});

test('roadSpot: private plots only when there is no public road', async () => {
  const r = await rig();
  const { world } = r;
  const { roads } = world;
  const flagsAt = (s) => roads.edges.flags[roads.nearestEdge(s.x, s.z).edge];
  const closed = roads.flagMask('private', 'garage');
  assert.ok(flagsAt({ x: 40, z: 187.5 }) & closed, 'a private road is the nearest here');
  for (const y of [undefined, world.heightAt(40, 187.5)]) {
    const s = roadSpot(world, 40, 187.5, 0, y);
    assert.equal(flagsAt(s) & closed, 0, JSON.stringify(s));
  }
  // The aisle of the car park is no way out either.
  const { cls, vertStart, xz } = roads.edges;
  const aisle = cls.indexOf(world.ids.roadClass.parkingAisle);
  const v = vertStart[aisle + 1] - 1;
  const s = roadSpot(world, xz[2 * v], xz[2 * v + 1], 0);
  assert.notEqual(cls[roads.nearestEdge(s.x, s.z).edge], world.ids.roadClass.parkingAisle);
  // A world with nothing but private roads.
  const gated = Object.create(roads);
  gated.nearestEdge = (x, z, o, out) => (o && o.excludeFlags ? null : roads.nearestEdge(x, z, o, out));
  assert.ok(flagsAt(roadSpot({ roads: gated, ids: world.ids }, 40, 187.5, 0)) & closed);
  r.done();
});

test('standHeight: street, bridge deck, pier decks of any height', async () => {
  const r = await rig({ at: [300, -250] });
  const { physics, world } = r;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.1, `${a} is not ${b}`);
  await r.go(300, -250);
  near(standHeight(physics, world, 300, -250), world.heightAt(300, -250));
  near(standHeight(physics, world, 300, -250, world.heightAt(300, -250)), world.heightAt(300, -250));
  near(standHeight(physics, world, 300, -250, 19.5), 19.5);
  const pier = world.anchor('meet.pier');
  await r.go(pier.x, pier.z);
  near(standHeight(physics, world, pier.x, pier.z), pier.y);
  // A deck of 8 m over the sea, higher than any in the fixture.
  let asked = null;
  const high = { groundAt: (x, z, y) => { asked = y; return y > 8 ? 8 : -5; } };
  assert.equal(standHeight(high, { heightAt: () => -5 }, 0, 0), 8, 'looked for from ' + asked);
  assert.equal(standHeight(high, { heightAt: () => -5 }, 0, 0, -5), 8, 'the ground height of a teleport is no wish');
  r.done();
});

test('a tick reads the pose of the body into scratch objects', async () => {
  await drive({ x: -300, z: -250, heading: EAST }, ({ car, run }) => {
    run(0.2);
    let fresh = 0;
    for (const name of ['translation', 'rotation', 'linvel', 'angvel', 'worldCom']) {
      const read = car.body[name].bind(car.body);
      car.body[name] = (target) => { if (!target) fresh++; return read(target); };
    }
    car.setInput({ throttle: 1 });
    car.tick(H);
    for (const name of ['translation', 'rotation', 'linvel', 'angvel', 'worldCom']) delete car.body[name];
    assert.equal(fresh, 0);
    assert.equal(car.state.onGround, 4);
  });
});

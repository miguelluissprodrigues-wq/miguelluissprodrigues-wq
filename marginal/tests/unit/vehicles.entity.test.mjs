/** The entity API of DESIGN 6.1 on the fixture world: spawning, state, damage, water, rails, events, cost. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { AutoDrive, laneRoute } from '../../src/vehicles/autodrive.js';
import { resolveSpec } from '../../src/vehicles/index.js';
import { wheelPlaces } from '../../src/vehicles/vehicle.js';
import { loadFromDisk } from '../lib/node-world.mjs';
import { EAST, H, IDS, TEST_VEHICLES, kmh, provingGround, specOf, vehiclesRig } from '../lib/vehicles-rig.mjs';

const flat = await provingGround(() => 5);
const G = 9.81;
const ROAD = { at: [-300, -250] };                       // Estrada Alta

test('spawn, list, nearest, despawn: events and deferred removal', async () => {
  const r = await vehiclesRig(ROAD);
  const { system, world } = r;
  const v = r.spawn('hatch_a', { color: 0x112233, plate: 'CS·0001' });
  assert.equal(r.heard.at(-1)[0], 'vehicle:spawn');
  assert.equal(r.heard.at(-1)[1].vehicle, v);
  assert.deepEqual([v.type, v.color, v.plate, v.alive, v.driver, v.seats.length], ['hatch_a', 0x112233, 'CS·0001', true, null, VEHICLES.hatch_a.seats.length]);
  const p = v.body.translation();
  assert.ok(Math.abs(p.y - world.heightAt(p.x, p.z)) < 0.05, 'y defaults to the ground');
  const w = r.spawn('van_a', { x: -280 });
  assert.equal(system.nearest(-298, -250, 50), v);
  assert.equal(system.nearest(-298, -250, 50, (o) => o.type === 'van_a'), w);
  assert.equal(system.nearest(-298, -200, 5), null);
  const { body } = v;
  v.despawn();
  v.despawn();
  assert.ok(v.alive && system.list.includes(v), 'still there until the end of the tick');
  r.run(null, H);
  assert.ok(!v.alive && v.body === null && !system.list.includes(v));
  assert.equal(r.heard.filter(([t]) => t === 'vehicle:despawn').length, 1);
  r.run(null, H);
  assert.equal(body.isValid(), false);
  v.despawn();
  assert.throws(() => r.spawn('nothing_a'), RangeError);
  assert.throws(() => r.spawn('hatch_a', { x: NaN }), TypeError);
  r.end();
});

test('a service variant takes from its base what it does not say itself', () => {
  const cat = {
    a: { class: 'sedan', service: null, base: null, wheels: 4, dims: { length: 4, width: 2 }, mass: 1000, power: 100 },
    b: { service: 'taxi', base: 'a', dims: { width: 1.9 }, power: undefined },
  };
  const s = resolveSpec(cat, 'b');
  assert.deepEqual([s.class, s.service, s.mass, s.power, s.dims.length, s.dims.width], ['sedan', 'taxi', 1000, 100, 4, 1.9]);
  assert.deepEqual(cat.a.dims, { length: 4, width: 2 });
});

test('six wheels: order, loads, driving', async () => {
  VEHICLES.t_six = { ...TEST_VEHICLES.t_bus };
  const places = wheelPlaces(VEHICLES.t_six);
  assert.deepEqual(places.map(([x, z]) => [Math.sign(x), z > 0]), [[-1, false], [1, false], [-1, true], [1, true], [-1, true], [1, true]]);
  assert.ok(places[2][1] < places[4][1]);
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('t_six', { x: -300 });
  r.run(v, 2, {});
  assert.equal(v.state.onGround, 6);
  const sum = v.wheels.reduce((n, w) => n + w.load, 0);
  assert.ok(Math.abs(sum / (v.mass * G) - 1) < 0.02);
  r.run(v, 12, { throttle: 1 });
  assert.ok(v.state.speed > 9, `${v.state.speed} m/s`);
  r.run(v, 3, { steer: 1, throttle: 0.3 });
  assert.ok(r.upOf(v) > 0.99);
  assert.ok(r.headingOf(v) - EAST > 0.5 || r.headingOf(v) < 0);
  r.run(v, 8, { brake: 1 });
  assert.ok(Math.abs(v.state.speed) < 0.1);
  delete VEHICLES.t_six;
  r.end();
});

test('setInput: reverse, brake instead of reverse at speed, no reverse gear on a scooter', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('hatch_a');
  r.run(v, 4, { throttle: -1 });
  assert.equal(v.state.gear, -1);
  assert.ok(v.state.speed < -4 && v.state.speed > -v.tuning.reverseMax - 0.5, `${v.state.speed}`);
  r.run(v, 4, { throttle: 1 });
  assert.ok(v.state.speed > 5 && v.state.gear > 0);
  const fast = v.state.speed;
  r.run(v, 0.5, { throttle: -1 });
  assert.ok(v.state.speed < fast - 3 && v.state.gear > 0 && v.state.brake > 0.9, 'brakes first');
  const s = r.spawn('scooter_a', { z: 30 });
  r.run(s, 3, { throttle: -1 });
  assert.equal(s.state.gear, 0);
  assert.ok(s.state.speed < -1.8 && s.state.speed > -2.6, `pushed back at ${s.state.speed}`);
  // steering keys build up, a stick passes through
  v.setPose(0, undefined, 0, EAST);
  r.run(v, H, { steer: 1 });
  assert.ok(v.state.steerAngle > 0 && v.state.steerAngle < 0.1);
  r.run(v, H, { steer: 0.8 });
  assert.ok(Math.abs(v.state.steerAngle - 0.8 * v.tuning.lock) < 0.02);
  // Ackermann: the inner wheel turns more
  assert.ok(v.wheels[1].steer > v.wheels[0].steer && v.wheels[0].steer > 0);
  r.end();
});

test('gears go up with speed and down again, with kick-down', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('sedan_a' in VEHICLES ? 'sedan_a' : 'hatch_a', { x: -300 });
  const seen = [];
  let swaps = 0;
  const watch = () => { r.lap(v, 600); if (seen.at(-1) !== v.state.gear) { seen.push(v.state.gear); swaps++; } };
  r.run(v, 25, { throttle: 0.5 }, watch);
  assert.deepEqual([...seen], [...seen].sort((a, b) => a - b), 'only upwards: ' + seen);
  assert.ok(seen.length >= 4);
  // hold 80 km/h, then floor it
  r.run(v, 12, {}, () => { r.lap(v, 600); v.setInput({ throttle: v.state.speed > kmh(80) ? 0.1 : 0.35 }); });
  const cruising = v.state.gear;
  swaps = 0;
  r.run(v, 5, {}, () => { watch(); v.setInput({ throttle: v.state.speed > kmh(80) ? 0.1 : 0.35 }); });
  assert.ok(swaps <= 2, `hunts between gears: ${swaps}`);
  r.run(v, 0.6, { throttle: 1 });
  assert.ok(v.state.gear < cruising, `kick-down from ${cruising} to ${v.state.gear}`);
  r.run(v, 8, { brake: 1 });
  assert.equal(v.state.gear, 1);
  assert.ok(v.state.rpm < 1100);
  r.end();
});

test('two cars at 50 km/h: momentum is kept, both hear of it, both are hurt', async () => {
  const r = await vehiclesRig({ given: flat });
  const a = r.spawn('hatch_a', { x: -12, z: 0.3, speed: kmh(50) });
  const b = r.spawn('sedan_a' in VEHICLES ? 'sedan_a' : 'van_a', { x: 12, z: 0, heading: -EAST, speed: kmh(50) });
  let before = a.mass * a.body.linvel().x + b.mass * b.body.linvel().x;
  let after = null;
  const impulse = [];
  const off = r.ctx.events.on('vehicle:impact', (e) => { if (e.other.kind === 'vehicle') impulse.push(e); });
  r.run(null, 2, null, () => {
    const p = a.mass * a.body.linvel().x + b.mass * b.body.linvel().x;
    if (!impulse.length) before = p;
    else if (after === null) after = p;
  });
  assert.ok(impulse.length >= 2);
  const mine = impulse.find((e) => e.vehicle === a);
  const other = impulse.find((e) => e.vehicle === b);
  assert.equal(mine.other.entity, b);
  assert.equal(other.other.entity, a);
  assert.ok(mine.normal.x > 0.7 && other.normal.x < -0.7, 'the normal points out of the vehicle');
  assert.ok(Math.abs(after - before) < 0.12 * a.mass * kmh(50), `momentum ${before.toFixed(0)} → ${after.toFixed(0)}`);
  assert.ok(mine.impulse > 0.3 * a.mass * kmh(50) && mine.impulse < 3 * a.mass * kmh(50), `${mine.impulse}`);
  for (const v of [a, b]) {
    assert.ok(v.state.health < 0.85 && v.state.health > 0.2, `${v.type} health ${v.state.health.toFixed(2)}`);
    assert.ok(r.upOf(v) > 0.95 && Math.abs(v.state.speed) < 6);
  }
  console.log('head-on 50 + 50 km/h: health', a.state.health.toFixed(2), b.state.health.toFixed(2), 'impulse', Math.round(mine.impulse));
  off();
  r.end();
});

test('a wall: a tap costs nothing, 30 km/h a little, 130 km/h the car', async () => {
  const health = {};
  for (const v0 of [5, 30, 50, 80, 130]) {
    const r = await vehiclesRig({ at: [-175, -262] });
    const v = r.spawn('hatch_a', { x: -150 - v0 * 0.12, speed: kmh(v0) });
    let far = -Infinity;
    r.run(v, 1.5, {}, () => { far = Math.max(far, v.body.translation().x); });
    assert.ok(far < -146, `through the wall at ${v0} km/h: ${far}`);
    health[v0] = +v.state.health.toFixed(2);
    if (v0 === 130) {
      assert.ok(v.state.wrecked);
      assert.equal(r.heard.filter(([t]) => t === 'vehicle:wrecked').length, 1);
      r.run(v, 1, {});
      const x = v.body.translation().x;
      r.run(v, 2, { throttle: -1 });
      assert.ok(Math.abs(v.body.translation().x - x) < 0.3, 'a wreck does not drive');
      assert.equal(v.state.rpm, 0);
      v.repair();
      r.run(v, 2, { throttle: -1 });
      assert.ok(v.state.speed < -1.5, 'repaired it does');
    }
    r.end();
  }
  console.log('wall: health after', JSON.stringify(health));
  assert.equal(health[5], 1);
  assert.ok(health[30] > 0.6 && health[30] < 1 && health[50] < health[30] && health[80] < health[50] && health[130] === 0);
});

test('damage makes it slower', async () => {
  const r = await vehiclesRig({ given: flat });
  const speed = [0, 0.8].map((d) => {
    const v = r.spawn('hatch_a', { x: -300 });
    v.damage(d);
    r.run(v, 6, { throttle: 1 });
    const s = v.state.speed;
    v.despawn();
    r.run(null, H);
    return s;
  });
  assert.ok(speed[1] < speed[0] * 0.85, speed.join());
  r.end();
});

test('into the sea: it stalls, sinks slowly, and drives again once put back', async () => {
  const r = await vehiclesRig({ at: [60, 175] });
  const v = r.spawn('hatch_a', { x: 60, z: 215, heading: Math.PI, y: 1.8 });
  r.run(v, 7, { throttle: 1 });
  assert.ok(v.state.inWater && v.state.stalled, JSON.stringify(v.body.translation()));
  assert.equal(v.state.rpm, 0);
  const y = v.body.translation().y;
  let fast = 0;
  let last = y;
  r.run(v, 20, { throttle: 1 }, () => { const p = v.body.translation().y; fast = Math.max(fast, (last - p) / H); last = p; });
  assert.ok(last < y + 0.05, 'does not climb out');
  assert.ok(fast < 1.2, `sinks at ${fast.toFixed(2)} m/s`);
  v.repair();
  v.setPose(-60, undefined, 160, EAST);
  r.run(v, 2, { throttle: 1 });
  assert.ok(!v.state.inWater && !v.state.stalled && v.state.speed > 3);
  r.end();
});

test('deep water: floats first, then goes under', async () => {
  const r = await vehiclesRig({ at: [60, 330] });
  const depth = r.world.heightAt(60, 330);
  assert.ok(depth < -2.5, `${depth}`);
  const v = r.spawn('hatch_a', { x: 60, z: 330, y: 0.3 });
  r.run(v, 4, {});
  const early = v.body.translation().y;
  assert.ok(early > -1.3, `floats at ${early}`);
  r.run(v, 25, {});
  assert.ok(v.body.translation().y < early - 0.8, `went down to ${v.body.translation().y}`);
  assert.ok(v.state.wrecked && r.upOf(v) > 0.8);
  r.end();
});

test('on its roof: upsideDown after a second, gone when it is put back', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('hatch_a');
  r.physics.setPose(v.body, { x: 0, y: 6.6, z: 0, rotation: { x: 0, y: 0, z: 1, w: 0 } });
  r.run(v, 0.5, {});
  assert.equal(v.state.upsideDown, false);
  r.run(v, 2, {});
  assert.equal(v.state.upsideDown, true);
  v.setPose(0, undefined, 0, EAST);
  r.run(v, 0.1, {});
  assert.equal(v.state.upsideDown, false);
  r.end();
});

test('laid gently on its roof it falls asleep within the second, and upsideDown comes all the same', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    for (const parked of [false, true]) {
      const v = r.spawn(id, { parked });
      r.run(v, 0.1);
      v.body.wakeUp();                                    // as a car that is knocked over is awake
      r.physics.setPose(v.body, { x: 0, y: 5 + v.spec.dims.height + 0.02, z: 0, rotation: { x: 0, y: 0, z: 1, w: 0 } });
      r.run(v, 0.5, {});
      assert.equal(v.state.upsideDown, false, id);
      r.run(v, 2, {});
      assert.ok(v.state.upsideDown && r.upOf(v) < -0.9, `${id}, parked ${parked}: up ${r.upOf(v).toFixed(2)}`);
      v.despawn();
      r.run(null, H);
    }
  }
  r.end();
});

test('two wheels: upright at rest, lean with the turn, fall on a hard hit and get up again', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('scooter_a');
  r.run(v, 3, {});
  assert.ok(Math.abs(v.state.lean) < 0.01 && r.upOf(v) > 0.9999);
  v.setSpeed(12);
  r.run(v, 3, { steer: 1, throttle: 0.4 });
  const w = Math.abs(v.body.angvel().y);
  const { x, z } = v.body.linvel();
  const wanted = Math.atan((Math.hypot(x, z) * w) / G);
  assert.ok(v.state.lean > 0.3 && Math.abs(v.state.lean - wanted) < 0.06, `leans ${v.state.lean.toFixed(2)}, the turn asks for ${wanted.toFixed(2)}`);
  r.run(v, 2, { throttle: 0.3 });
  assert.ok(Math.abs(v.state.lean) < 0.03);
  const { physics } = r;
  v.setPose(0, undefined, 0, EAST);
  physics.world.createCollider(physics.RAPIER.ColliderDesc.cuboid(0.5, 2, 5).setTranslation(12, 5, 0));
  physics.sync();
  v.setSpeed(13);
  r.run(v, 4, {});
  assert.ok(v.state.fallen && r.upOf(v) < 0.6, `up ${r.upOf(v).toFixed(2)}`);
  v.setInput({ throttle: 1, steer: 1 });
  r.run(v, 4);
  assert.ok(!v.state.fallen && r.upOf(v) > 0.7, `up ${r.upOf(v).toFixed(2)}`);
  r.end();
});

test('rails: kinematic, pushes others, hands its speed over; beyond LOD0 a dynamic car waits', async () => {
  const r = await vehiclesRig({ ...ROAD, lod0: 150 });
  const v = r.spawn('hatch_a', { rails: true });
  const y = v.body.translation().y;
  let x = -300;
  r.run(null, 1, null, () => { x += 10 * H; v.rail(x, y, -250, EAST, 0, 10); });
  assert.ok(Math.abs(v.body.translation().x - x) < 0.2 && Math.abs(r.headingOf(v) - EAST) < 1e-3);
  assert.equal(v.state.speed, 10);
  assert.ok(v.wheels[0].spin > 25);
  assert.ok(v.state.gear > 1 && v.state.rpm > 1200 && v.state.rpm < v.spec.redline, `gear ${v.state.gear}, ${v.state.rpm} rpm at 10 m/s`);
  v.setRails(false);
  r.run(v, 0.5, { throttle: 0.2 });
  assert.ok(v.body.isDynamic() && Math.abs(v.state.speed - 10) < 1.5, `${v.state.speed}`);
  // nose up is nose up
  v.setRails(true);
  v.rail(0, 50, 0, 1, 0.2, 0);
  r.run(null, H);
  assert.ok(v.forward.y > 0.19 && Math.abs(r.headingOf(v) - 1) < 1e-3);
  v.setRails(false);
  v.setPose(-300, undefined, -250, EAST);
  r.ctx.stream.setFocus(560, 360);
  await r.ctx.stream.settle();
  const a = { ...r.run(v, 0.2, { throttle: 1 }) };
  const b = r.run(v, 2, { throttle: 1 });
  assert.ok(v.frozen && Math.hypot(b.x - a.x, b.y - a.y) < 0.01);
  await r.go(-300, -250);
  r.run(v, 2, { throttle: 1 });
  assert.ok(!v.frozen && v.state.speed > 4);
  r.end();
});

test('rails: gear and engine speed go with the speed, without hunting', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    const v = r.spawn(id, { rails: true });
    const seen = [];
    const lead = (from, to, seconds) => {
      const n = Math.round(seconds / H);
      for (let i = 0; i < n; i++) {
        const s = from + ((to - from) * i) / n + (i % 2 ? 0.1 : -0.1);           // an uneven leader
        v.rail(0, 5, 0, EAST, 0, s);
        if (seen.at(-1) !== v.state.gear) seen.push(v.state.gear);
        assert.ok(v.state.rpm >= v.tuning.idle * 0.99 && v.state.rpm <= v.spec.redline, `${id}: ${v.state.rpm} rpm`);
        r.run(null, H);
      }
    };
    lead(1, 14, 5);
    const up = seen.splice(0);
    assert.deepEqual(up, [...new Set(up)].sort((a, b) => a - b), `${id} up: ${up}`);
    assert.ok(up.at(-1) > 1 && v.state.rpm > v.tuning.idle * 1.05, `${id}: gear ${up.at(-1)}, ${v.state.rpm} rpm`);
    lead(14, 0.2, 5);
    assert.deepEqual(seen, [...new Set(seen)].sort((a, b) => b - a), `${id} down: ${seen}`);
    assert.equal(seen.at(-1), 1);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('on a bridge a car waits for the deck, not only for quad:lod 0', async () => {
  const r = await vehiclesRig({ at: [300, -250], lod0: 150 });
  const { stream, scheduler } = r.ctx;
  const v = r.spawn('hatch_a', { x: 300, z: -248.2, y: 19.5 });
  r.run(v, 0.5, { throttle: 0.01 });
  const { y } = v.body.translation();
  assert.ok(Math.abs(y - 19.5) < 0.05 && r.system.solidAt(300, -248.2));
  // Away, and back as in the frame loop, but the scheduler gets no time.
  const back = async () => {
    stream.setFocus(300, -250);
    const near = () => { const t = stream.tileAt(300, -248.2); return t && t.qlod.some((l) => l === 0); };
    for (let i = 0; i < 1000 && !near(); i++) {
      stream.update();
      await new Promise((done) => { setTimeout(done, 1); });
    }
    assert.ok(near());
  };
  await r.go(-560, 360);
  r.run(v, 0.2, {});
  assert.ok(v.frozen && !r.system.solidAt(300, -248.2));
  await back();
  for (let i = 0; i < 30; i++) {
    r.run(v, 4 * H, { throttle: 0.01 });
    await null;
    assert.ok(v.frozen && Math.abs(v.body.translation().y - y) < 0.01, `${v.body.translation().y}`);
  }
  // One that arrives meanwhile waits too.
  const w = r.spawn('hatch_a', { x: 306, z: -248.2, y: 19.5 });
  r.run(w, 0.5, {});
  assert.ok(w.frozen && Math.abs(w.body.translation().y - 19.5) < 0.05);
  scheduler.flush();
  await null;
  r.run(v, 1, { throttle: 0.4 });
  for (const c of [v, w]) assert.ok(!c.frozen && Math.abs(c.body.translation().y - 19.5) < 0.05, `${c.body.translation().y}`);
  assert.ok(v.state.speed > 0.5 && v.state.health === 1);
  // Gone and back between two looks of the scheduler: the old promise does not count.
  await r.go(-560, 360);
  await back();
  stream.setFocus(-560, 360);
  stream.update();
  await back();
  r.run(v, 0.5, {});
  assert.ok(v.frozen && v.body.translation().y > 19.4);
  await stream.settle();
  r.run(v, 0.5, {});
  assert.ok(!v.frozen && Math.abs(v.body.translation().y - 19.5) < 0.05);
  r.end();
});

test('on the bridge the wheels feel the deck, not the road below', async () => {
  const r = await vehiclesRig({ at: [300, -250] });
  const v = r.spawn('hatch_a', { x: 262, z: -248.2, speed: 15 });
  let low = Infinity;
  const seen = new Set();
  r.run(v, 4, { throttle: 0.3 }, () => {
    const p = v.body.translation();
    if (p.x > 285 && p.x < 315) { low = Math.min(low, p.y); seen.add(r.world.classes.surface[v.wheels[0].surface].name); }
  });
  assert.ok(v.body.translation().x > 315 && Math.abs(low - 19.5) < 0.05, `${low}`);
  assert.deepEqual([...seen], ['asphalt']);
  r.end();
});

test('a person on the keyboard gets round the fixture: streets, roundabout, bridge', async () => {
  const route = laneRoute(await loadFromDisk(), { x: -380, z: 160 }, { x: 560, z: -250 });
  for (const id of ['hatch_a', 'van_a', 'scooter_a', ...['super_a', 'bus_a', 'moto_a', 'tuk_a'].filter((i) => i in VEHICLES)]) {
    const r = await vehiclesRig({ at: [0, 0] });
    const [sx, sz] = route[0];
    const v = r.spawn(id, { x: sx, z: sz, heading: Math.atan2(route[1][0] - sx, -(route[1][1] - sz)) });
    const auto = new AutoDrive(v, route, { speed: 50 });
    let t = 0;
    let turns = 0;
    const keys = new Set();
    r.run(v, 400, null, () => {
      auto.tick();
      t += H;
      keys.add(v.input.steer);
      if (r.upOf(v) < 0.6) turns++;
      return !auto.done;
    });
    assert.ok(auto.done, `${id} got to point ${auto.next} of ${route.length}: ${JSON.stringify(v.body.translation())}, ${v.state.speed}`);
    assert.deepEqual([...keys].sort(), [-1, 0, 1]);
    assert.ok(auto.worst < (id === 'bus_a' ? 2.6 : 1.75), `${id} was ${auto.worst.toFixed(2)} m off its lane`);
    assert.equal(turns, 0);
    assert.ok(v.state.health > 0.99, `${id} hit something: ${v.state.health}`);
    console.log(`${id}: ${Math.round(t)} s, at most ${auto.worst.toFixed(2)} m off`);
    r.end();
  }
});

test('500 vehicles come and go, some in the middle of things', async () => {
  const r = await vehiclesRig(ROAD);
  const off = r.ctx.events.on('vehicle:impact', ({ vehicle }) => { if (vehicle.id % 3 === 0) vehicle.despawn(); });
  const live = [];
  for (let i = 0; i < 500; i++) {
    const id = IDS[i % IDS.length];
    const v = r.spawn(id, {
      x: -390 + ((i * 37) % 180), z: -256 + ((i * 13) % 12), y: undefined, heading: i, parked: i % 4 === 0, rails: i % 11 === 0, speed: i % 4 ? i % 25 : 0,
    });
    v.setInput(i % 4 ? { throttle: 1, steer: Math.sin(i) } : {});
    live.push(v);
    if (i % 7 === 0) r.physics.sync();
    if (live.length > 12) {
      const o = live.splice((i * 5) % 12, 1)[0];
      o.despawn();
      if (i % 5 === 0) o.despawn();
    }
    r.run(null, H * (1 + (i % 4)));
  }
  for (const v of live) v.despawn();
  r.run(null, 2 * H);
  off();
  assert.equal(r.system.list.length, 0);
  assert.equal(r.physics.stats().bodies, 0);
  r.end();
});

test('40 driving and 80 sleeping parked cars: at most 2 ms a tick', async () => {
  const r = await vehiclesRig({ given: await provingGround((x, z) => 20 + 3 * Math.sin(x / 40) * Math.cos(z / 50)) });
  const cars = IDS.filter((i) => specOf(i).wheels === 4);
  const moving = Array.from({ length: 40 }, (_, i) => r.spawn(cars[i % cars.length], { x: -300 + (i % 8) * 60, z: -250 + Math.floor(i / 8) * 100, speed: 10 }));
  for (let i = 0; i < 80; i++) r.spawn(cars[i % cars.length], { x: -300 + (i % 20) * 28, z: -200 + Math.floor(i / 20) * 100, heading: 0, parked: true });
  const steer = () => moving.forEach((v, i) => v.setInput({ throttle: v.state.speed < 12 ? 0.6 : 0, steer: (i % 3) - 1 }));
  r.run(null, 2, null, steer);
  const ms = [];
  const { system, physics } = r;
  for (let i = 0; i < 600; i++) {
    steer();
    const t0 = performance.now();
    physics.fixedUpdate(H);
    system.fixedUpdate(H);
    physics.step();
    physics.postPhysics(H);
    system.postPhysics(H);
    ms.push(performance.now() - t0);
  }
  // The machine is shared: the quietest of three stretches counts.
  const medians = [0, 200, 400].map((i) => ms.slice(i, i + 200).sort((a, b) => a - b)[100]);
  const best = Math.min(...medians);
  const s = system.stats();
  console.log(`tick of 40 + 80 vehicles: medians ${medians.map((m) => m.toFixed(2)).join(', ')} ms, of it vehicles ${s.tickMs} ms; awake ${s.awake}`);
  assert.ok(s.awake >= 40);
  assert.ok(best <= 2, `median ${best}`);
  r.end();
});

test('a distant car feels the ground every other tick, or every fourth, and drives as one that is near', async () => {
  // Bumps 0.3 m high every 40 m, on a slope.
  const hills = await provingGround((x) => 20 + x * 0.03 + 0.15 * Math.sin((x * Math.PI * 2) / 40));
  const drive = async (distant) => {
    const r = await vehiclesRig({ world: hills, given: hills, at: [-300, 0] });
    const v = r.spawn('hatch_a', { x: -300, z: 0, heading: EAST });
    v.distant = distant;
    let rays = 0; const { wheelRay } = r.physics;
    r.physics.wheelRay = (...a) => { rays++; return wheelRay(...a); };
    const ys = []; let worst = 0; let last = null;
    for (let i = 0; i < 480; i++) {
      r.run(v, H, { throttle: 0.5 });
      const y = v.body.linvel().y; if (last !== null && i > 60) worst = Math.max(worst, Math.abs(y - last)); last = y;
      ys.push(v.body.translation());
    }
    const out = { rays, x: ys.at(-1).x, speed: v.state.speed, worst, high: ys.reduce((m, p) => Math.max(m, Math.abs(p.y - hills.heightAt(p.x, p.z))), 0) };
    r.end();
    return out;
  };
  const near = await drive(0);
  for (const [distant, share] of [[1, 0.6], [2, 0.35]]) {
    const far = await drive(distant);
    assert.ok(far.rays < near.rays * share, `${far.rays} of ${near.rays} rays`);
    assert.ok(near.speed > 10 && Math.abs(far.speed - near.speed) < 0.3 && Math.abs(far.x - near.x) < 1, JSON.stringify([near, far]));
    assert.ok(far.high < near.high + 0.03 && far.worst < near.worst + 0.15, JSON.stringify([near, far]));
  }
});

test('fog lamps: by themselves in heavy rain and fog with the head lamps, or as the driver says', async () => {
  const r = await vehiclesRig({ at: [-300, 0] }); const v = r.spawn('hatch_a', { x: -300, z: 0, heading: 0 }); v.driver = 'dummy'; let seen = {};
  v.visual = { setWheel() {}, setOccupants() {}, dispose() {}, lod() {}, setLights: (l) => { seen = { ...l }; } }; v.object3D = { position: { x: 0, y: 0, z: 0 } }; const { env } = r.ctx;
  const show = (weather, lights, night = 0) => { env.weather = { wetness: 0, rain: 0, fog: 0, ...weather }; v.setInput({ lights }); v.show(1, 0, night); return [seen.head ?? 0, seen.fog ?? 0]; };
  assert.deepEqual(show({}, undefined), [0, 0]); assert.deepEqual(show({ rain: 0.3 }, undefined), [1, 0], 'rain by day: head lamps'); assert.deepEqual(show({ rain: 0.7 }, undefined), [1, 1]); assert.deepEqual(show({ fog: 0.6 }, undefined), [1, 1]);
  assert.deepEqual(show({ fog: 0.6 }, false), [0, 0], 'switched off is off'); assert.deepEqual(show({}, { head: false, fog: true }), [0, 1]); assert.deepEqual(show({ rain: 0.9 }, { head: true, fog: false }), [1, 0]); assert.deepEqual(show({}, undefined, 1), [1, 0]);
  v.visual = null; r.end();
});

test('a spawn costs no extra step of physics, and rays find the vehicle after the next one', async () => {
  const r = await vehiclesRig({ at: [-300, 0] }); const before = r.physics.stats().syncs; const v = r.spawn('hatch_a', { x: -300, z: 20, heading: 0 }); r.system.fixedUpdate(H); r.physics.step(); assert.equal(r.physics.stats().syncs, before);
  const y = r.world.heightAt(-300, 20); const hit = r.physics.raycast({ x: -300, y: y + 5, z: 20 }, { x: 0, y: -1, z: 0 }, 10, r.physics.GROUPS.VEHICLE); assert.equal(hit?.tag.entity, v); r.end();
});

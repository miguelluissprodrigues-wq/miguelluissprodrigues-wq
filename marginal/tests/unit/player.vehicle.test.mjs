/** Getting in and out, driving, being hit, falling off: the whole system on real physics and vehicles. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VEHICLES } from '../../src/content/vehicles.js';
import { doorsOf, wayRound } from '../../src/player/cabin.js';
import { HARM } from '../../src/player/index.js';
import { boxDistance, boxOf } from '../../src/player/util.js';
import { playerRig, provingGround } from '../lib/player-rig.mjs';

const EAST = Math.PI / 2;
const REAL = Object.keys(VEHICLES).filter((id) => !id.startsWith('t_'));
const flat = () => provingGround(() => 5);
const open = { parked: false };
/** A vehicle, standing; `free`: not locked, nobody's. */
function put(s, type, x, z, heading, o = open) { s.cmd['player.place'](25, 25, 0); const v = s.system.spawn(type, { x, z, heading, ...o }); v.free = true; s.physics.sync(); return v; }

test('every vehicle: from beside the door to driving in 1.2 s, from either side, and out again', async () => {
  const s = await playerRig({ given: await flat() });
  for (const type of REAL) {
    for (const door of doorsOf(VEHICLES[type].wheels ? s.system.specOf(type) : VEHICLES[type])) {
      const v = put(s, type, 0, 0, 0);
      s.go(0.4);
      s.cmd['player.place'](door.x + door.side * 0.35, door.z, 0);
      s.go(0.1);
      assert.ok(s.player.prompt, type + ': a prompt');
      s.press('enterExit');
      const t = s.go(4, () => s.player.vehicle !== v);
      assert.ok(s.player.vehicle === v, `${type} ${door.side}: in`);
      assert.ok(t <= 1.2 + (door.seat ? 0.25 : 0), `${type} ${door.side}: ${t.toFixed(2)} s`);
      assert.equal(s.input.base, 'vehicle');
      assert.equal(s.player.state, 'vehicle');
      assert.ok(v.driver);
      s.go(0.3);
      s.press('enterExit');
      const out = s.go(3, () => s.player.state !== 'foot');
      assert.ok(out <= 0.9, `${type}: out after ${out.toFixed(2)} s`);
      const p = v.body.translation();
      const d = boxDistance(boxOf(v.spec.dims), s.player.position.x - p.x, s.player.position.z - p.z);
      assert.ok(d > 0.25 && d < 1, `${type}: stands ${d} m from it`);
      assert.ok(Math.abs(s.player.position.y - 5) < 0.05);
      assert.equal(v.driver, null);
      v.despawn();
      s.go(0.1);
    }
  }
  s.end();
});

test('walks round the car to the other side, never through it', async () => {
  const s = await playerRig({ given: await flat() });
  const v = put(s, 'hatch_a', 0, 0, 0.6);
  const box = boxOf(v.spec.dims);
  s.cmd['player.place'](2.2, 0.8, 0);
  s.go(0.1);
  s.press('enterExit');
  let least = 9;
  s.go(6, () => {
    if (s.cmd['player.state']().cabin === 'walk') {
      const p = v.body.translation(); const { x, z } = s.player.position;
      const dx = x - p.x; const dz = z - p.z;
      least = Math.min(least, boxDistance(box, dx * Math.cos(0.6) + dz * Math.sin(0.6), -(dx * Math.sin(0.6) - dz * Math.cos(0.6))));
    }
    return !s.player.vehicle;
  });
  assert.ok(s.player.vehicle === v);
  assert.ok(least > 0.2, 'kept clear by ' + least);
  s.end();
});

test('the way round a box: straight when free, over one corner or two', () => {
  const box = { w: 0.9, nose: -2, tail: 2 };
  assert.deepEqual(wayRound(box, -2, -3, -1.3, 0), []);
  assert.equal(wayRound(box, 0, 3, -1.3, 0).length, 1);
  const two = wayRound(box, 1.3, 1, -1.3, 0.5);
  assert.equal(two.length, 2);
  assert.ok(two.every((c) => c.z > 2), 'behind, that is shorter');
});

test('a car against a wall: in and out through the passenger’s door', async () => {
  const s = await playerRig({ given: await flat() });
  const { RAPIER, GROUPS } = s.physics;
  const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.2, 1.5, 8).setTranslation(-1.35, 6.5, 0).setCollisionGroups(GROUPS.body.static.collision));
  s.physics.tag(c, { kind: 'static', source: 'building' });
  const v = put(s, 'sedan_a', 0, 0, 0);
  s.cmd['player.place'](0.4, 3.4, 0);
  s.go(0.1);
  s.press('enterExit');
  s.go(5, () => !s.player.vehicle);
  assert.ok(s.player.vehicle === v);
  s.go(0.2);
  s.press('enterExit');
  s.go(2, () => s.player.state !== 'foot');
  assert.ok(s.player.position.x > 1.1, 'on the free side: x ' + s.player.position.x);
  s.end();
});

test('on slopes of 15 %, whichever way the car stands', async () => {
  const s = await playerRig({ given: await provingGround((x) => 40 + x * 0.15) });
  for (const h of [0, EAST, Math.PI, -EAST]) {
    const v = put(s, 'hatch_a', 0, 0, h, { parked: true });
    s.go(0.3);
    s.cmd['player.place'](Math.cos(h) * -1.6, Math.sin(h) * -1.6, h);
    s.go(0.1);
    s.press('enterExit');
    s.go(4, () => !s.player.vehicle);
    assert.ok(s.player.vehicle === v, 'heading ' + h);
    s.go(0.5);
    const p = v.body.translation();
    assert.ok(Math.hypot(p.x, p.z) < 0.15, 'rolled away by ' + Math.hypot(p.x, p.z));
    s.press('enterExit');
    s.go(2, () => s.player.state !== 'foot');
    const q = s.player.position;
    assert.ok(Math.abs(q.y - s.world.heightAt(q.x, q.z)) < 0.1);
    v.despawn(); s.go(0.1);
  }
  s.end();
});

test('drives, brakes, reverses; the vehicle gets the input and the touch buttons the speed', async () => {
  const s = await playerRig({ given: await flat() });
  const v = put(s, 'hatch_a', 0, 0, EAST);
  s.player.enter(v, { now: true });
  s.go(0.2);
  s.input.axes.throttle = 1;
  s.go(3);
  assert.ok(v.state.speed > 8 && Math.abs(s.input.vehicleSpeed - v.state.speed) < 0.3);
  s.input.axes.throttle = 0; s.input.axes.brake = 1;
  s.go(5);
  assert.ok(v.state.speed < -1, 'backwards at ' + v.state.speed);
  s.end();
});

test('out of a moving vehicle: running below 15 km/h, a roll that hurts above, and the car goes on without him', async () => {
  const s = await playerRig({ given: await flat() });
  for (const [speed, state] of [[3, 'foot'], [14, 'down']]) {
    s.cmd['player.place'](-100, 0, 0);
    const v = s.system.spawn('hatch_a', { x: -80, z: 0, heading: EAST, speed });
    s.physics.sync();
    s.player.enter(v, { now: true });
    s.input.axes.throttle = 0.3;
    s.go(0.3);
    s.input.axes.throttle = 0;
    const before = s.player.health;
    s.press('enterExit');
    s.go(0.1);
    assert.ok(!s.player.vehicle);
    assert.equal(s.player.state, state);
    if (state === 'down') {
      assert.ok(s.player.health < before && s.player.health > 60, 'health ' + s.player.health);
      const t = s.go(6, () => s.player.state !== 'foot');
      assert.ok(t < 4.5, `on his feet after ${t} s`);
      assert.ok(v.state.speed > 3, 'the car rolls on');
    } else assert.equal(s.player.health, before);
    s.go(1);
    v.despawn(); s.go(0.1);
  }
  s.end();
});

test('pulls a driver out: crime, the vehicle is his, no driver but him', async () => {
  const s = await playerRig({ given: await flat() });
  const v = put(s, 'taxi_a', 0, 0, 0);
  v.driver = 'dummy'; v.free = false;
  s.cmd['player.place'](-1.5, 0.3, 0);
  s.go(0.1);
  assert.equal(s.player.prompt.key, 'player.stealNamed');
  s.press('enterExit');
  const t = s.go(4, () => !s.player.vehicle);
  assert.ok(t < 2, `${t} s`);
  assert.deepEqual(s.heard('crime').map((c) => [c.kind, c.severity]), [['carjack', 2]]);
  assert.equal(v.owner, 'player');
  s.end();
});

test('parked cars: some are locked, always the same ones; forcing costs 0.7 s and a crime; it is known afterwards', async () => {
  const s = await playerRig({ given: await flat() });
  const v = s.system.spawn('sedan_a', { x: 0, z: 0, heading: 0, parked: true });
  v.locked = true; s.physics.sync();
  s.cmd['player.place'](-1.5, 0.1, 0);
  s.go(0.1);
  s.press('enterExit');
  const t = s.go(4, () => !s.player.vehicle);
  assert.ok(t > 1.5 && t < 2, `${t} s`);
  assert.equal(s.heard('crime')[0].kind, 'carTheft');
  s.press('enterExit'); s.go(1.2);
  s.press('enterExit');
  assert.ok(s.go(3, () => !s.player.vehicle) < 1.2);
  assert.equal(s.heard('crime').length, 1, 'his own by now');
  s.end();
});

test('a car knocks him down according to its speed, and only pushes when it creeps', async () => {
  const s = await playerRig({ given: await flat() });
  const damage = {};
  for (const kmh of [6, 30, 50, 90]) {
    s.player.heal(100);
    s.told.length = 0;
    s.cmd['player.place'](0, 0, 0);
    const v = s.system.spawn('hatch_a', { x: -12, z: 0.2, heading: EAST, speed: kmh / 3.6 });
    s.physics.sync();
    let x0 = 0; let inside = 0;
    s.go(kmh < 10 ? 9 : 2.5, () => {
      v.setInput({ throttle: v.state.speed < kmh / 3.6 ? 0.4 : 0, handbrake: 0 });
      const p = v.body.translation(); const q = s.player.position;
      if (s.player.state !== 'down' && boxDistance(boxOf(v.spec.dims), q.z - p.z, -(q.x - p.x)) === 0) inside++;
      x0 = q.x;
      return s.player.health > 0;
    });
    damage[kmh] = 100 - s.player.health;
    if (kmh < 10) { assert.equal(s.heard('player:knockdown').length, 0); assert.ok(x0 > 0.5 && inside < 6, `pushed to ${x0}, inside for ${inside} ticks`); }
    else { assert.ok(s.heard('player:knockdown').length >= 1, kmh + ' km/h'); assert.equal(s.heard('vehicle:impact')[0].other.kind, 'character'); }
    if (kmh === 90) assert.equal(s.heard('player:down').length, 1);
    v.despawn(); s.go(0.2);
  }
  assert.equal(damage[6], 0);
  assert.ok(damage[30] > 12 && damage[30] < 40, JSON.stringify(damage));
  assert.ok(damage[50] > damage[30] && damage[50] < 90, JSON.stringify(damage));
  assert.equal(damage[90], 100);
  s.go(5);
  await new Promise((done) => { setTimeout(done, 5); });                      // the teleport
  s.go(0.1);
  assert.equal(s.player.state, 'foot', 'wakes');
  assert.equal(s.player.health, 100);
  assert.equal(s.heard('player:respawn').length, 1);
  s.end();
});

test('falls hurt from 3.3 m, and 14 m are too many', async () => {
  const s = await playerRig({ given: await flat() });
  const lost = [];
  for (const h of [2, 5, 8, 14]) {
    s.player.heal(100);
    s.cmd['player.place'](0, 0, 0);
    s.player.body.setTranslation({ x: 0, y: 5 + h, z: 0 }, true);
    s.go(3.2);
    const l = 100 - s.player.health;
    s.go(8);
    lost.push(l);
    await new Promise((done) => { setTimeout(done, 5); });
  }
  assert.equal(lost[0], 0);
  assert.ok(lost[1] > 5 && lost[1] < 30 && lost[2] > lost[1] && lost[2] < 60, JSON.stringify(lost));
  assert.equal(lost[3], 100);
  s.end();
});

test('a motorcycle against a wall throws him off; it can be picked up and ridden again', async () => {
  const s = await playerRig({ given: await flat() });
  const { RAPIER, GROUPS } = s.physics;
  const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 1, 8).setTranslation(12, 6, 0).setCollisionGroups(GROUPS.body.static.collision));
  s.physics.tag(c, { kind: 'static', source: 'building' });
  const v = put(s, 'moto_a', 0, 0, EAST);
  s.player.enter(v, { now: true });
  s.input.axes.throttle = 0.6;
  s.go(6, () => Boolean(s.player.vehicle));
  s.input.axes.throttle = 0;
  assert.equal(s.player.state, 'down');
  assert.ok(s.player.health < 95);
  s.go(5, () => s.player.state !== 'foot');
  s.go(1);
  assert.equal(s.player.enter(v), true);
  s.go(5, () => !s.player.vehicle);
  assert.ok(s.player.vehicle === v);
  s.input.axes.brake = 1;                                                        // back from the wall
  s.go(2.5);
  assert.ok(v.state.speed < -0.4 && !v.state.fallen, `rides at ${v.state.speed}, ${s.player.state}`);
  s.end();
});

test('a car on its roof: he gets out beside it; the interact button puts it back on a road', async () => {
  const s = await playerRig({ given: await flat() });
  const v = put(s, 'hatch_a', 0, 0, 0);
  s.player.enter(v, { now: true });
  v.body.setTranslation({ x: 0, y: 7, z: 0 }, true);
  v.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
  s.go(4);
  assert.equal(s.player.prompt?.key, 'player.reset');
  s.press('enterExit');
  s.go(1);
  assert.equal(s.player.state, 'foot');
  assert.ok(Math.abs(s.player.position.y - 5) < 0.1);
  s.end();
});

test('a sinking car: he comes up and swims', async () => {
  const s = await playerRig({ given: await provingGround((x) => 2 - (x + 10) * 0.12) });
  const v = put(s, 'hatch_a', -10, 0, EAST);
  s.player.enter(v, { now: true });
  s.input.axes.throttle = 1;
  s.go(12, () => Boolean(s.player.vehicle));
  s.input.axes.throttle = 0;
  s.go(3);
  assert.equal(s.player.state, 'swim');
  assert.ok(s.player.position.y > -1.5);
  s.end();
});

test('a vehicle that is taken away under him leaves him standing', async () => {
  const s = await playerRig({ given: await flat() });
  const v = put(s, 'hatch_a', 0, 0, 0);
  s.player.enter(v, { now: true });
  s.go(0.2);
  v.despawn();
  s.go(0.5);
  assert.equal(s.player.state, 'foot');
  assert.ok(!s.player.vehicle);
  s.end();
});

test('locked controls, prompts of others, saving', async () => {
  const s = await playerRig({ given: await flat() });
  let used = 0;
  const handle = s.player.interactables.add({ position: { x: 0.5, y: 5, z: -1 }, prompt: 'x.read', onUse: () => { used++; } });
  s.go(0.1);
  assert.equal(s.player.prompt.key, 'x.read');
  assert.ok(s.input.prompts.has('interact'));
  s.press('interact'); s.go(0.05);
  assert.equal(used, 1);
  const unlock = s.player.lock('scene');
  s.go(0.05);
  assert.equal(s.player.prompt, null);
  assert.equal(s.player.state, 'busy');
  s.walk(1, 0); s.press('interact'); s.go(1);
  assert.ok(used === 1 && s.player.position.x < 0.05);
  unlock();
  s.go(0.5);
  assert.ok(s.player.position.x > 0.8);
  handle.remove();
  s.walk(0, 0, 0);
  const v = put(s, 'van_a', 10, 0, 1);
  s.player.enter(v, { now: true });
  s.player.view({ vehicle: 'bonnet' });
  s.go(0.2);
  const part = JSON.parse(JSON.stringify(s.player.serialize()));
  assert.equal(part.vehicle.type, 'van_a');
  s.end();
  const t = await playerRig({ given: await flat(), at: [10, 0], heading: 1, saved: part });
  t.go(0.2);
  assert.equal(t.player.vehicle.type, 'van_a');
  assert.equal(t.player.view().vehicle, 'bonnet');
  t.end();
});

test('health comes back slowly, to 50 and no further, once nothing has hurt him for a while', async () => {
  const s = await playerRig({ given: await flat() });
  s.player.hurt(60);
  s.go(HARM.calm - 0.5);
  assert.equal(s.player.health, 40);
  s.player.hurt(5);                                                             // begins the wait again
  s.go(HARM.calm - 0.5);
  assert.equal(s.player.health, 35);
  s.go(5.5);
  assert.ok(Math.abs(s.player.health - 40) < 0.2, 'health ' + s.player.health);
  s.go(15);
  assert.equal(s.player.health, 50);
  s.player.heal(20);
  s.go(HARM.calm + 3);
  assert.equal(s.player.health, 70);
  s.end();
});

/** Pure parts: mapping of the pedals, steering assist, reach of the camera, the rig on synthetic casts, prompts, names of streets. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { SteerAssist, driveInput } from '../../src/player/drive.js';
import { Interactables } from '../../src/player/interact.js';
import { Steady, Whereabouts } from '../../src/player/places.js';
import { CameraRig, LENS, Reach, chaseOf } from '../../src/player/cameras.js';
import { STRINGS } from '../../src/player/strings.js';
import { comesBy } from '../../src/player/cabin.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { angleTo } from '../../src/player/util.js';

const pedals = (throttle, brake, speed, more = {}) => driveInput({ axis: (n) => ({ throttle, brake, steer: 0, ...more })[n], down: (n) => Boolean(more[n]), setVehicleSpeed() {} }, speed);

test('pedals: gas, brake, reverse once it stands, gas brakes a car that rolls back', () => {
  assert.deepEqual(pedals(0.7, 0, 5), { throttle: 0.7, brake: 0, steer: 0, handbrake: 0 });
  assert.deepEqual(pedals(0, 1, 5), { throttle: 0, brake: 1, steer: 0, handbrake: 0 });
  assert.deepEqual(pedals(0, 0.6, 0.2), { throttle: -0.6, brake: 0, steer: 0, handbrake: 0 });
  assert.deepEqual(pedals(1, 0, -3), { throttle: 0, brake: 1, steer: 0, handbrake: 0 });
  assert.deepEqual(pedals(1, 1, 0), { throttle: 1, brake: 1, steer: 0, handbrake: 0 }, 'both: a burnout, no reverse');
  assert.equal(pedals(0, 0, 0, { handbrake: true }).handbrake, 1);
  assert.equal(pedals(0, 0, 0, { steer: 0.37 }).steer, 0.37, 'a stick passes unchanged');
});

test('steering assist: keys pass while it grips; in a slide the wheel turns to where the car goes, smoothly', () => {
  const a = new SteerAssist(); const h = 1 / 60;
  for (const k of [-1, 0, 1]) assert.equal(a.tick(k, 0.05, 20, false, h), k);
  assert.equal(a.tick(1, 0.5, 3, false, h), 1, 'not when parking');
  assert.equal(a.tick(1, -0.5, 20, true, h), 1, 'not with the handbrake');
  let last = null;
  for (let i = 0; i < 60; i++) {
    const s = a.tick(1, -0.5, 20, false, h);
    assert.ok(Math.abs(s) < 1 && s !== 0, 'reads as a stick');
    if (last !== null) assert.ok(Math.abs(s - last) < 0.06);
    last = s;
  }
  assert.ok(last < 0.7 && last > 0.4, 'gives way: ' + last);
  let left = 0;
  for (let i = 0; i < 60; i++) left = a.tick(0, 0.4, 20, false, h);
  assert.ok(left > 0.2, 'nobody steers: into the slide, ' + left);
  for (let i = 0; i < 60; i++) left = a.tick(0, 0, 20, false, h);
  assert.equal(left, 0);
});

test('reach: at once in front of a wall, early when one comes near, slowly out, the same at 30 and 120 Hz', () => {
  const r = new Reach();
  assert.equal(r.step(1 / 60, 7, 7), 7);
  assert.equal(r.step(1 / 60, 7, 3), 3);
  const back = r.step(1 / 60, 7, 7);
  assert.ok(back > 3 && back < 3.3);
  const side = new Reach(); side.step(1 / 60, 7, 7);
  const d = side.step(1 / 60, 7, 7, 4);
  assert.ok(d < 7 && d > 6, 'eases in: ' + d);
  const run = (hz) => { const q = new Reach(); q.step(0.1, 7, 3); for (let i = 0; i < hz; i++) q.step(1 / hz, 7, 7); return q.now; };
  assert.ok(Math.abs(run(30) - run(120)) < 1e-9);
});

/** A rig in a world that is flat but for planes `x = wall`. */
function scene({ wall = Infinity, tall = false } = {}) {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.3, 1000);
  const free = (o, d, l, r) => (d.x > 1e-6 ? Math.max(0, Math.min(l, (wall - r - o.x) / d.x)) : d.x < -1e-6 && wall < 0 ? Math.max(0, Math.min(l, (wall + r - o.x) / d.x)) : l);
  const rig = new CameraRig({ camera, fovFor: (v) => v, world: { heightAt: () => 0 }, free, tall: () => tall });
  const subject = { mode: 'foot', x: 0, y: 0, z: 0, heading: 0, speed: 0, look: { dx: 0, dy: 0 }, size: 1.75, recentre: 0, quaternion: new Quaternion(), turn: 0, slide: 0 };
  return { rig, camera, subject, go(s, dt = 1 / 60) { for (let t = 0; t < s; t += dt) rig.update(dt, subject); } };
}

test('on foot: behind the right shoulder, looking where the player looks, never beyond a wall', () => {
  const s = scene();
  s.rig.cut(0); s.go(1);
  assert.ok(s.camera.position.z > 2.5 && s.camera.position.x > 0.2 && s.camera.position.y > 1.4);
  const w = scene({ wall: -1.2 });
  w.rig.cut(Math.PI / 2);                                                         // looks east, the wall behind him in the west
  for (let i = 0; i < 90; i++) { w.rig.update(1 / 60, w.subject); assert.ok(w.camera.position.x > -1.2 + 0.3, 'x ' + w.camera.position.x); }
});

test('on foot: steps aside for a post behind him, looks along the line again when he aims', () => {
  const post = { x: 0.42, z: 2 };                                                 // behind his right shoulder, between him and the camera
  const thin = (o, d, l) => {
    const t = (post.x - o.x) * d.x + (post.z - o.z) * d.z; const h = Math.hypot(d.x, d.z) ** 2; const k = t / h;
    return k > 0 && k < l && Math.hypot(o.x + d.x * k - post.x, o.z + d.z * k - post.z) < 0.3 ? { distance: k } : null;
  };
  const s = scene();
  s.rig.thin = thin;
  s.rig.cut(0); s.go(2);
  const c = s.camera.position;
  const from = new Vector3(0, 1.5, 0); const dir = c.clone().sub(from); const l = dir.length(); dir.divideScalar(l);
  assert.equal(thin(from, dir, l), null, 'he is in sight');
  assert.ok(Math.abs(s.rig.dodge) > 0.08 && Math.abs(s.rig.dodge) < 0.35, 'aside by ' + s.rig.dodge);
  assert.equal(s.rig.yaw, 0, 'he walks as before');
  s.subject.aiming = true; s.go(1);
  assert.ok(Math.abs(s.rig.dodge) < 0.005);
});

test('a look by hand is kept in third person; without a free pointer the view comes round behind him', () => {
  const s = scene();
  s.rig.cut(0);
  s.subject.look = { dx: 0.5, dy: 0 }; s.rig.update(1 / 60, s.subject); s.subject.look = { dx: 0, dy: 0 };
  s.subject.speed = 3; s.subject.heading = 0; s.go(5);
  assert.ok(Math.abs(s.rig.yaw - 0.5) < 1e-9);
  s.subject.recentre = 1; s.go(5);
  assert.ok(Math.abs(s.rig.yaw) < 0.1);
});

test('chase camera: frames every vehicle, draws back with speed, looks back, and is the same at any frame rate', () => {
  for (const [id, v] of Object.entries(VEHICLES)) {
    if (!v.dims) continue;
    const f = chaseOf(v.dims);
    assert.ok(f.distance > v.dims.length * 0.85 + 1.5 && f.distance < v.dims.length * 1.6 + 3, id);
  }
  const drive = (speed, hz) => {
    const s = scene();
    Object.assign(s.subject, { mode: 'vehicle', speed, spec: VEHICLES.hatch_a, seat: VEHICLES.hatch_a.seats[0] });
    s.go(4, 1 / hz);
    return s;
  };
  const still = drive(0, 60).camera.position.z; const fast = drive(41, 60);
  assert.ok(fast.camera.position.z > still + 1.5);
  assert.ok(fast.rig.fov > LENS.chase.fov + 7);
  assert.ok(Math.abs(drive(20, 30).camera.position.z - drive(20, 144).camera.position.z) < 0.02);
  const s = drive(0, 60);
  s.subject.lookBack = true; s.go(0.3);
  assert.ok(s.camera.position.z < -3);
});

test('from one camera to another: no jump, except to the roadside', () => {
  const s = scene();
  Object.assign(s.subject, { spec: VEHICLES.hatch_a, seat: VEHICLES.hatch_a.seats[0] });
  s.rig.cut(0); s.go(1);
  let last = s.camera.position.clone(); let worst = 0;
  const watch = (t) => { for (let i = 0; i < t * 60; i++) { s.rig.update(1 / 60, s.subject); worst = Math.max(worst, last.distanceTo(s.camera.position)); last = s.camera.position.clone(); } };
  s.subject.mode = 'vehicle'; watch(1);
  s.rig.next(true); watch(1);
  s.rig.next(true); watch(1);
  s.subject.mode = 'foot'; watch(1);
  assert.ok(worst < 0.45, 'a step of ' + worst);
  s.subject.mode = 'vehicle'; s.rig.vehicle = 3; s.go(0.1);
  assert.equal(s.rig.vehicleView, 'cinema');
  const to = new Vector3(0, 0, -1).applyQuaternion(s.camera.quaternion);
  assert.ok(to.dot(new Vector3(0, 0.8, 0).sub(s.camera.position).normalize()) > 0.99, 'looks at the vehicle');
});

test('interactables: nearest, facing, priority, reach, height, disabled, from a vehicle', () => {
  const list = new Interactables(); const none = () => {};
  const a = list.add({ position: { x: 1, z: 0 }, prompt: 'a', onUse: none });
  const b = list.add({ position: { x: 0, z: -1.2 }, prompt: 'b', onUse: none });
  const pick = (h, driving) => list.pick(0, 0, 0, h, driving)?.prompt.key ?? null;
  assert.equal(pick(0), 'b', 'the one ahead, though further');
  list.current = null;
  assert.equal(pick(Math.PI / 2), 'a');
  const c = list.add({ position: { x: 0, z: 1.9 }, prompt: 'c', onUse: none, priority: 1 });
  assert.equal(pick(0), 'c', 'priority wins');
  c.remove(); a.remove();
  list.add({ position: { x: 0, y: 6, z: 0 }, prompt: 'above', onUse: none });
  let on = false;
  list.add({ position: { x: 0, z: 0.1 }, prompt: 'off', onUse: none, priority: 5, enabled: () => on });
  assert.equal(pick(0), 'b');
  assert.equal(pick(0, true), null);
  on = true;
  assert.equal(pick(0), 'off');
  b.remove();
  list.add({ position: { x: 0, z: -3 }, radius: 5, prompt: 'drive', onUse: none, vehicle: true });
  assert.equal(pick(0, true), 'drive');
  assert.throws(() => list.add({ position: { x: 0, z: 0 }, onUse: none }), /prompt/);
  assert.throws(() => list.add({ position: { x: NaN, z: 0 }, prompt: 'x', onUse: none }), /position/);
});

test('streets and zones: the first name at once, a new one when it lasts', () => {
  const s = new Steady(0.7);
  assert.equal(s.see('A', 0.25), true);
  assert.equal(s.see('B', 0.25), false);
  assert.equal(s.see('A', 0.25), false);
  for (const _ of [1, 2, 3]) assert.equal(s.see('B', 0.25), false);               // eslint-disable-line no-unused-vars
  assert.equal(s.see('B', 0.25), true);
  const told = [];
  const w = new Whereabouts({ streetAt: (x) => (x < 5 ? 'Rua A' : null), zoneAt: () => 'Alto' }, (t, e) => told.push(t + ':' + e.name));
  for (let i = 0; i < 300; i++) w.update(1 / 60, i < 150 ? 0 : 10, 0);
  assert.deepEqual(told, ['player:zone:Alto', 'player:street:Rua A', 'player:street:null']);
});

test('somebody who drives past the door is seen in time', () => {
  assert.equal(comesBy(-20, 0.5, 14, 0, 2, 1.6), true);
  assert.equal(comesBy(-40, 0.5, 14, 0, 2, 1.6), false, 'too far to matter');
  assert.equal(comesBy(-10, 5, 14, 0, 2, 1.6), false, 'on the other lane');
  assert.equal(comesBy(-3, 0, 0.2, 0, 2, 1.6), false, 'stands');
});

test('both languages say the same things', () => {
  assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.pt).sort());
  assert.ok(Math.abs(angleTo(3, -3) - (2 * Math.PI - 6)) < 1e-9);
});

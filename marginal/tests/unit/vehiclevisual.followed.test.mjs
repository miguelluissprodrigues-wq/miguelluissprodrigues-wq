/** Which vehicle is drawn at its finest: the one that the camera follows, whatever else is near, without flicker. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { BOUNDS } from '../../src/vehicles/visual/bounds.js';
import { Followed, followRange, followScore } from '../../src/vehicles/visual/followed.js';
import { Glare } from '../../src/vehicles/visual/library.js';

const REACH = 2.2;                                            // the knob of the High tier
const chase = (id, far = 1) => (2.6 + 1.2 * VEHICLES[id].dims.length) * far;   // `framing` of the game
const at = (x, z, y = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

/** A camera at a place, looking along −Z and down by `pitch`; 60° high, 2.17 times as wide. */
function camera([x, y, z], pitch = -0.2) {
  const c = Math.cos(pitch); const s = Math.sin(pitch); const p = 1 / Math.tan(Math.PI / 6);
  return { position: { x, y, z }, matrixWorld: { elements: [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, x, y, z, 1] }, projectionMatrix: { elements: [p / 2.17, 0, 0, 0, 0, p] } };
}
/** The chase camera behind a vehicle that stands at the origin. */
const behind = (id, far = 1) => camera([0, 0.35 + 0.72 * VEHICLES[id].dims.height + chase(id, far) * Math.sin(0.2), chase(id, far) * Math.cos(0.2)]);

/** Drive `cars` ({ id, place(t) → matrix }) for a while; who has it at the end, and how often that changed. */
function drive(followed, eye, cars, seconds, start = 0) {
  let changes = 0; let last = followed.owner;
  for (let f = Math.round(start * 60); f < (start + seconds) * 60; f++) {
    for (const car of cars) {
      const m = car.place(f / 60); const { x, y, z } = eye.position;
      const d = Math.hypot(m[12] - x, m[13] - y, m[14] - z);
      followed.ask(car, followScore(eye, m, BOUNDS[car.id], d), d, followRange(REACH, VEHICLES[car.id].dims.length), f, f / 60);
    }
    if (followed.owner !== last) { changes++; last = followed.owner; }
  }
  return changes;
}
const car = (id, x, z) => ({ id, place: () => at(x, z) });

for (const id of ['city_a', 'hatch_a', 'pickup_a', 'van_a', 'minibus_a', 'bus_a', 'moto_a']) {
  test(`${id}: a car that queues behind it, right under the camera, does not take over`, () => {
    for (const gap of [1, 2, 3.5, 5]) for (const queue of ['sedan_a', 'city_a']) {
      const me = car(id, 0, 0);
      const other = car(queue, 0, (VEHICLES[id].dims.length + VEHICLES[queue].dims.length) / 2 + gap);
      for (const order of [[me, other], [other, me]]) {
        const f = new Followed();
        assert.equal(drive(f, behind(id), order, 6), 1);
        assert.equal(f.owner, me, `${queue}, ${gap} m`);
      }
    }
  });

  test(`${id}: it has it at speed, in the far view, and beside others`, () => {
    for (const far of [0.7, 1, 1.28, 1.5, 1.5 * 1.28]) {
      const me = car(id, 0, 0); const f = new Followed();
      drive(f, behind(id, far), [car('sedan_a', 3.4, 2), car('sedan_a', 0, -VEHICLES[id].dims.length / 2 - 5), me, car('van_a', -3.4, 4)], 5);
      assert.equal(f.owner, me, `chase distance × ${far}`);
    }
  });
}

test('one that passes between the camera and the car does not take it', () => {
  const me = car('hatch_a', 0, 0); const f = new Followed();
  const pass = { id: 'sedan_a', place: (t) => at(2.6, 14 - 6 * t) };
  assert.equal(drive(f, behind('hatch_a'), [pass, me], 6), 1);
  assert.equal(f.owner, me);
});

test('the car gets it back when it had to give it up', () => {
  const me = car('hatch_a', 0, 0); const f = new Followed();
  const other = car('sedan_a', 0, 6.4);
  f.owner = other;
  assert.equal(drive(f, behind('hatch_a'), [other, me], 4), 1);
  assert.equal(f.owner, me);
});

test('two rivals that are both better do not keep each other from it', () => {
  const [old, a, b] = [{}, {}, {}]; const f = new Followed();
  const ask = (who, score, n) => f.ask(who, score, 5, 20, n, n / 60);
  for (let n = 0; n < 60; n++) ask(old, 20, n);
  assert.equal(f.owner, old);
  let when = null;
  for (let n = 60; n < 600; n++) {                            // they take turns in being the better one
    ask(a, 8 + (n % 2), n); ask(old, 20, n); ask(b, 9 - (n % 2), n);
    if (when === null && f.owner !== old) when = (n - 60) / 60;
  }
  assert.ok(when > 1.9 && when < 2.2, `${when} s`);
});

test('at the edge of the range nothing flickers', () => {
  const f = new Followed(); const me = {}; const range = followRange(REACH, 4.2);
  let changes = 0; let last = false;
  for (let n = 0; n < 1200; n++) {
    const has = f.ask(me, 12, range + 0.5 * Math.sin(n / 6), range, n, n / 60);
    if (has !== last) { changes++; last = has; }
  }
  assert.equal(changes, 1);
  assert.equal(f.ask(me, 12, range * 1.16, range, 1200, 20), false, 'and beyond it is given up');
  assert.equal(f.owner, null);
});

test('behind the camera or outside the picture nobody gets it; from inside the car one does', () => {
  const eye = camera([0, 1.2, 0], 0);
  assert.equal(followScore(eye, at(0, 5), BOUNDS.hatch_a, 5), Infinity);
  assert.equal(followScore(eye, at(12, -4), BOUNDS.hatch_a, 12.6), Infinity);
  assert.ok(followScore(eye, at(1, -8), BOUNDS.hatch_a, 8.1) < 20);
  assert.equal(followScore(eye, at(0.3, -0.2), BOUNDS.hatch_a, 1.25), 0);
});

test('a vehicle marked as followed has it at once', () => {
  const f = new Followed(); const [near, mine] = [{}, {}];
  for (let n = 0; n < 30; n++) { f.ask(near, 3, 3, 16, n, n / 60); f.ask(mine, Infinity, 9, 16, n, n / 60); }
  assert.equal(f.owner, near);
  for (let n = 30; n < 32; n++) { f.ask(near, 3, 3, 16, n, n / 60); f.ask(mine, -1, 9, 16, n, n / 60); }
  assert.equal(f.owner, mine);
});

test('the head lamps near the camera share what the eye takes; the driven car keeps its own', () => {
  const g = new Glare(); const time = { frame: 0, now: 1 }; let out = [];
  const frame = (others, driven) => { time.frame++; time.now += 1 / 60; out = []; if (driven) assert.equal(g.ask(240, true, time), 240); for (let i = 0; i < others; i++) out.push(g.ask(240, false, time)); return out.reduce((a, b) => a + b, 0); };
  for (let i = 0; i < 300; i++) frame(4, true); assert.ok(frame(4, true) <= 101, `${out}`); const before = out[0]; const more = frame(5, true); assert.ok(Math.abs(out[0] - before) < 4, 'no lamp jumps when another comes'); assert.ok(more < 130);
  for (let i = 0; i < 300; i++) frame(4, false); assert.ok(frame(4, false) <= 281 && out[0] > 60); for (let i = 0; i < 300; i++) frame(1, false); assert.equal(Math.round(frame(1, false)), 240, 'one alone has all of it');
});

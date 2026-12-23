/** Sun, moon, stars and clock arithmetic of the environment system. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { azimuth, elevation, LUNATION, moonAge, moonDirection, moonPhase, starMatrix, sunDirection } from '../../src/env/astro.js';
import { addHours, HOURS_PER_SECOND, hoursPassed } from '../../src/env/clock.js';

const DEG = 180 / Math.PI;
const el = (h) => elevation(sunDirection(h)) * DEG;
const az = (h) => azimuth(sunDirection(h)) * DEG;
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a}, expected ${b} ± ${tolerance}`);

/** Hour at which the sun crosses an elevation, by bisection. */
function crossing(from, to, degrees) {
  const rising = el(to) > el(from);
  for (let i = 0; i < 50; i++) {
    const m = (from + to) / 2;
    if ((el(m) < degrees) === rising) from = m;
    else to = m;
  }
  return from;
}

test('the sun of late June at 38.7° N: noon, sunrise, sunset', () => {
  let top = 12;
  for (let h = 12; h < 16; h += 0.01) if (el(h) > el(top)) top = h;
  near(el(top), 74.7, 0.5, 'noon elevation');
  near(az(top), 180, 3, 'noon azimuth');
  near(top, 13.66, 0.05, 'time of noon');
  // Upper edge of the disc on the horizon, refraction included.
  const rise = crossing(4, 8, -0.27);
  const set = crossing(19, 23, -0.27);
  near(rise, 6 + 12 / 60, 0.1, 'sunrise');
  near(set, 21 + 5 / 60, 0.1, 'sunset');
  near(az(rise), 59.2, 3, 'sunrise azimuth');
  near(az(set), 300.8, 3, 'sunset azimuth');
  near(el(1.66), -27.9, 0.6, 'midnight elevation');
});

test('directions are unit vectors in world axes and move without jumps', () => {
  assert.ok(sunDirection(13.66).z > 0, 'the noon sun is in the south, +z');
  assert.ok(sunDirection(8).x > 0, 'the morning sun is in the east, +x');
  for (const f of [sunDirection, (h) => moonDirection(1 + Math.floor(h / 24), h % 24)]) {
    let last = f(0);
    for (let h = 0.01; h < 47.9; h += 0.01) {
      const d = f === sunDirection ? f(h % 24) : f(h);
      assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-6);
      const step = Math.hypot(d.x - last.x, d.y - last.y, d.z - last.z) * DEG;
      assert.ok(step < 0.25, `jump of ${step}° at ${h}`);
      last = d;
    }
  }
});

test('the moon: phase follows its angle from the sun, one lunation long, up in the first night', () => {
  near(moonAge(1 + LUNATION, 5), moonAge(1, 5), 1e-6, 'age after a lunation');
  for (let day = 1; day <= 30; day++) {
    for (const h of [0, 7, 15, 22]) {
      const s = sunDirection(h);
      const m = moonDirection(day, h);
      const apart = Math.acos(Math.min(1, Math.max(-1, s.x * m.x + s.y * m.y + s.z * m.z)));
      near((1 - Math.cos(apart)) / 2, moonPhase(day, h), 0.04, `lit part on day ${day}, ${h} h`);
      assert.ok(elevation(m) * DEG < 90 - 38.7 + 28.7 + 0.5);
    }
  }
  assert.ok(moonPhase(1, 22) > 0.85);
  assert.ok(elevation(moonDirection(1, 23)) * DEG > 15);
});

test('the pole star stands over north at the height of the latitude', () => {
  const m = starMatrix(3);
  const d = { x: m[2], y: m[5], z: m[8] };
  near(elevation(d) * DEG, 38.7, 0.01, 'elevation');
  near(Math.cos(azimuth(d)), 1, 1e-9, 'north');
});

test('clock: 2 real minutes an hour, days roll over both ways', () => {
  near(120 * HOURS_PER_SECOND, 1, 1e-12, 'one hour');
  assert.deepEqual(addHours({ clock: 23.5, day: 3 }, 1), { clock: 0.5, day: 4 });
  assert.deepEqual(addHours({ clock: 1, day: 3 }, -2), { clock: 23, day: 2 });
  assert.deepEqual(addHours({ clock: 1, day: 1 }, -2), { clock: 23, day: 1 });
  assert.deepEqual(addHours({ clock: 6, day: 1 }, 72), { clock: 6, day: 4 });
  const t = { clock: 18.5, day: 1 };
  for (let i = 0; i < 60 * 48 * 60; i++) addHours(t, HOURS_PER_SECOND / 60);   // 48 real minutes
  near(t.clock, 18.5, 1e-6, 'a day of frames');
  assert.equal(t.day, 2);
  assert.ok(addHours({ clock: 0, day: 2 }, -1e-18).clock < 24);
  assert.deepEqual(hoursPassed(22.5, 3), [23, 0, 1]);
  assert.deepEqual(hoursPassed(5, 0.5), []);
  assert.deepEqual(hoursPassed(5.5, 0.5), [6]);
});

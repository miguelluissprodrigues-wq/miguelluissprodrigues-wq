/** Steering by thumb, and the frame cap. The driving itself is tested in the browser (`tests/e2e/phone.drive.mjs`). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PEDAL, easePedal, easeSteer, followSlider, steerCurve, steerTime } from '../../src/core/input/steering.js';
import { FrameCap } from '../../src/core/loop.js';
import { Input } from '../../src/core/input/index.js';
import { EventBus } from '../../src/core/events.js';

const DT = 1 / 60;
/** Seconds until the wheel is where it should be. */
const time = (from, target, speed, goal) => {
  let at = from;
  let t = 0;
  while (Math.abs(at - goal) > 1e-9 && t < 10) {
    at = easeSteer(at, target, DT, speed);
    t += DT;
  }
  return t;
};

test('steer buttons: full lock in a quarter of a second at walking speed, slower with speed, quicker back', () => {
  assert.ok(Math.abs(time(0, 1, 1.5, 1) - 0.25) < 0.02);
  let last = 0;
  for (const v of [0, 10, 20, 30, 40]) {
    const t = time(0, -1, v, -1);
    assert.ok(t >= last, `${v} m/s: ${t}`);
    assert.ok(Math.abs(t - steerTime(v)) <= DT);
    assert.ok(time(1, 0, v, 0) < t, 'centres faster than it turns');
    last = t;
  }
  assert.ok(last > 0.6);
  assert.equal(steerTime(-20), steerTime(20));
});

test('from one side to the other in one go, whatever the step', () => {
  const fine = time(1, -1, 10, -1);
  assert.ok(fine < steerTime(10) * 1.7);
  assert.ok(Math.abs(easeSteer(0.02, -1, 0.1, 0) - easeSteer(easeSteer(0.02, -1, 0.05, 0), -1, 0.05, 0)) < 1e-9);
  assert.equal(easeSteer(1, 1, 5, 0), 1);
  assert.equal(easeSteer(0, 0, 1, 30), 0);
});

test('the curve: straight through when parking, small corrections and less lock at speed, never beyond ±1', () => {
  for (const at of [-1, -0.4, 0, 0.3, 1]) assert.ok(Math.abs(steerCurve(at, 1) - at) < 1e-9);
  assert.ok(steerCurve(0.2, 28) < 0.1);
  assert.ok(steerCurve(1, 28) > 0.8 && steerCurve(1, 28) < 1);
  for (const v of [0, 5, 15, 30, 60]) for (const s of [0.5, 1, 2]) {
    let last = -1.0001;
    for (let at = -1; at <= 1.0001; at += 0.05) {
      const out = steerCurve(Math.min(at, 1), v, s);
      assert.ok(out >= last && Math.abs(out) <= 1, `${v} ${s} ${at}`);
      last = out;
    }
  }
  assert.ok(steerCurve(1, 40, 2) === 1, 'high sensitivity leaves the whole lock');
});

test('the slider follows the thumb without jumping and rests in the middle', () => {
  let at = 0;
  at = followSlider(at, 1, DT);
  assert.ok(at > 0.1 && at < 0.2);
  for (let i = 0; i < 10; i++) at = followSlider(at, 1, DT);
  assert.equal(at, 1);
  assert.equal(followSlider(0, 0.03, DT), 0);
  assert.ok(Math.abs(followSlider(0.5, 0.5, 1) - 0.5) < 0.02);
});

test('pedals: gently from standing, at once at speed; the brake is quick and becomes a slow reverse', () => {
  const press = (id, speed, seconds, at = 0) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) at = easePedal(id, at, true, DT, speed);
    return at;
  };
  assert.ok(press('throttle', 0, DT) < 0.5 && press('throttle', 0, PEDAL.rise + 3 * DT) === 1);
  assert.equal(press('throttle', 20, DT), 1);
  assert.equal(press('throttle', -5, DT), 1, 'brakes a car that rolls back');
  assert.ok(press('brake', 20, 0.12) === 1);
  const turning = easePedal('brake', 1, true, DT, 0.4);
  assert.equal(turning, PEDAL.back);
  assert.ok(press('brake', -2, 0.5, turning) < 0.65);
  const all = press('brake', -4, 4, turning);
  assert.ok(all > 0.99 && press('brake', 0, 0.5, all) > 0.99, 'no pumping against a wall');
  for (const id of ['throttle', 'brake']) assert.equal(easePedal(id, 1, false, DT, 5), 0);
});

test('frame cap: at most so many frames a second on any display, and no skipped frame at the display rate', () => {
  const drawn = (hz, fps, jitter = 0) => {
    const cap = new FrameCap();
    let n = 0;
    for (let i = 0; i < hz * 10; i++) if (cap.due((i * 1000) / hz + jitter * ((i * 7) % 5 - 2), fps)) n++;
    return n / 10;
  };
  for (const [hz, fps, want] of [[60, 60, 60], [120, 60, 60], [90, 60, 60], [144, 60, 60], [120, 30, 30], [60, 30, 30], [90, 30, 30], [50, 60, 50], [120, 0, 120]]) {
    assert.ok(Math.abs(drawn(hz, fps) - want) <= 0.3, `${hz} Hz at ${fps}: ${drawn(hz, fps)}`);
  }
  assert.ok(Math.abs(drawn(60, 60, 0.9) - 60) <= 0.3, 'uneven timestamps');
  // After a long pause it does not catch up.
  const cap = new FrameCap();
  cap.due(0, 30);
  assert.ok(cap.due(5000, 30));
  assert.ok(!cap.due(5010, 30));
  assert.ok(cap.due(5034, 30));
});

test('input: offered buttons, the look of a prompt, the speed of the vehicle', () => {
  const input = new Input({ events: new EventBus(() => {}) });
  assert.equal(input.offered('map'), true);
  input.offer('map', false);
  input.offer('map', false);
  assert.deepEqual([input.offered('map'), input.offerVersion], [false, 1]);
  input.offer('map');
  assert.deepEqual([input.offered('map'), input.offerVersion], [true, 2]);
  assert.throws(() => input.offer('fly', false), /unknown action/);
  input.setPrompt('interact', true, { icon: 'road' });
  assert.deepEqual([input.prompted('interact'), input.promptLook('interact')], [true, { icon: 'road' }]);
  input.setPrompt('interact', true);
  assert.equal(input.promptLook('interact'), null);
  input.setPrompt('interact', false);
  assert.equal(input.prompted('interact'), false);
  input.setBase('vehicle');
  input.setVehicleSpeed(12);
  assert.equal(input.vehicleSpeed, 12);
  input.setVehicleSpeed(NaN);
  assert.equal(input.vehicleSpeed, 0);
  input.setVehicleSpeed(3);
  input.setBase('foot');
  assert.equal(input.vehicleSpeed, 0);
});

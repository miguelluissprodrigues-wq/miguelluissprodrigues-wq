/** Vehicle dynamics on proving grounds: the acceptance tests of DESIGN 6.3 R10e and how the body behaves. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EAST, H, IDS, kmh, provingGround, specOf, vehiclesRig } from '../lib/vehicles-rig.mjs';

const flat = await provingGround(() => 5);
const slope = (grade) => provingGround((x) => 100 + grade * x);
const G = 9.81;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** A raised slab in the KERB group across the way of a vehicle driving east. */
function slab(r, x, width, height, y = 5) {
  const { physics } = r;
  const g = physics.GROUPS.body.kerb;
  physics.world.createCollider(physics.RAPIER.ColliderDesc.cuboid(width / 2, height, 20).setTranslation(x, y, 0)
    .setCollisionGroups(g.collision).setSolverGroups(g.solver));
  physics.sync();
}

for (const id of IDS) {
  test(`${id}: on a 15 % slope it stands still, along and across, and falls asleep`, async () => {
    const r = await vehiclesRig({ given: await slope(0.15) });
    for (const heading of [EAST, 0, -EAST, 0.8]) {
      const v = r.spawn(id, { heading });
      // The same without letting it sleep: the forces themselves have to hold it.
      const a = { ...r.run(v, 1, { brake: 1 }) };
      const b = r.run(v, 10, { brake: 1 }, () => v.body.wakeUp());
      assert.ok(dist(a, b) < 0.02, `moved ${(dist(a, b) * 100).toFixed(1)} cm in 10 s at heading ${heading}`);
      r.run(v, 2, {});
      assert.ok(v.body.isSleeping(), 'awake');
      v.despawn();
      r.run(null, H);
    }
    r.end();
  });
}

test('put down on 25 % it stands still by itself, also the long ones', async () => {
  const r = await vehiclesRig({ given: await provingGround((x) => 200 + 0.25 * x) });
  for (const id of IDS) {
    for (const heading of [EAST, -EAST, 0, 0.8]) {
      const v = r.spawn(id, { heading });
      const a = { ...v.body.translation() };
      const b = r.run(v, 5, {});
      assert.ok(dist(a, b) < 0.05, `${id} moved ${dist(a, b).toFixed(2)} m at heading ${heading}`);
      v.despawn();
      r.run(null, H);
    }
  }
  r.end();
});

test('rolling at 1.5 m/s the lateral velocity does not flip its sign', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    const v = r.spawn(id, { speed: 1.5 });
    let flips = 0;
    let last = 0;
    r.run(v, 0.5, { throttle: 0.05 });
    r.run(v, 4, { throttle: 0.05 }, () => {
      const f = v.forward;
      const l = v.body.linvel();
      const side = -l.x * f.z + l.z * f.x;
      if (Math.abs(side) > 1e-3 && Math.sign(side) !== last) { if (last) flips++; last = Math.sign(side); }
    });
    assert.ok(flips <= 1, `${id}: ${flips} sign changes`);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('a 12 cm kerb at 100 km/h gives less than 1 g', async () => {
  const r = await vehiclesRig({ given: flat });
  slab(r, 0, 4, 0.12);
  for (const id of IDS.filter((i) => specOf(i).topSpeed >= 100)) {
    const v = r.spawn(id, { x: -30, speed: kmh(100) });
    r.run(v, 0.4, { throttle: 0.3 });
    let last = v.body.linvel().y;
    let most = 0;
    let least = 0;
    let high = 0;
    r.run(v, 2, { throttle: 0.3 }, () => {
      const y = v.body.linvel().y;
      const a = (y - last) / H / G;               // down it may fall freely: 1 g, no more
      most = Math.max(most, a);
      least = Math.min(least, a);
      high = Math.max(high, v.body.translation().y - 5);
      last = y;
    });
    assert.ok(v.body.translation().x > 15, id + ' got across');
    assert.ok(most < 1 && most > 0.1 && least > -1.06, `${id}: ${most.toFixed(2)}, ${least.toFixed(2)} g`);
    assert.ok(high < 0.35, `${id} rose ${high.toFixed(2)} m`);
    assert.ok(r.upOf(v) > 0.99 && Math.abs(v.body.translation().z) < 0.3, `${id} stays on course`);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('a parked car sleeps from the start, and within 2 s after a push', async () => {
  const r = await vehiclesRig({ given: await slope(0.08) });
  for (const id of IDS) {
    const v = r.spawn(id, { parked: true, heading: 0.4 });
    const a = { ...v.body.translation() };
    r.run(v, 0.1);
    assert.ok(v.body.isSleeping(), id + ' is awake');
    r.run(v, 1);
    assert.ok(dist(a, v.body.translation()) < 1e-3, id + ' moved');
    v.body.applyImpulse({ x: 0, y: v.mass * 0.1, z: 0 }, true);
    r.run(v, 2);
    assert.ok(v.body.isSleeping(), `${id} does not come to rest`);
    assert.ok(dist(a, v.body.translation()) < 0.03);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('nothing moves at rest on the flat', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    const v = r.spawn(id);
    r.run(v, 1.5, {});
    const a = { ...v.body.translation() };
    let shake = 0;
    let travel = 0;
    const t0 = v.wheels.map((w) => w.travel);
    r.run(v, 5, {}, () => {
      v.body.wakeUp();
      shake = Math.max(shake, dist(a, v.body.translation()));
      travel = Math.max(travel, ...v.wheels.map((w, i) => Math.abs(w.travel - t0[i])));
    });
    assert.ok(shake < 0.002 && travel < 0.002, `${id}: ${shake * 1000} mm, wheels ${travel * 1000} mm`);
    assert.ok(Math.abs(a.y - 5) < 0.01, `${id} rides ${a.y - 5} m off its height`);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('straight on at top speed, also after a knock', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    const v = r.spawn(id, { x: -350, speed: kmh(specOf(id).topSpeed * 0.98) });
    r.run(v, 1, { throttle: 1 });
    v.body.applyTorqueImpulse({ x: 0, y: v.inertia.y * 0.12, z: 0 }, true);       // 7°/s of yaw
    r.run(v, 5, { throttle: 1 }, () => r.lap(v, 600));
    const w = v.body.angvel();
    assert.ok(Math.abs(w.y) < 0.01, `${id} still turns at ${w.y}`);
    assert.ok(Math.abs(r.headingOf(v) - EAST) < 0.12, `${id} heads ${r.headingOf(v)}`);
    assert.ok(r.upOf(v) > 0.99);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('weight moves: the nose dives, the body leans out of a bend, the outer wheels carry more', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('hatch_a', { x: -300, speed: 20 });
  r.run(v, 0.6, { brake: 1 });
  assert.ok(v.forward.y < -0.012, `dive ${v.forward.y}`);
  assert.ok(v.wheels[0].load > v.wheels[2].load * 2, 'the front carries the braking');
  v.setPose(-300, undefined, 0, EAST);
  v.setSpeed(15);
  r.run(v, 1.5, { steer: 1, throttle: 0.4 });
  const q = v.body.rotation();
  const right = 2 * (q.x * q.y + q.w * q.z);              // height of the right side: up in a right turn
  assert.ok(right > 0.02 && right < 0.12, `lean ${right}`);
  assert.ok(v.wheels[0].load > v.wheels[1].load * 1.5);
  v.setPose(-300, undefined, 0, EAST);
  r.run(v, 0.8, { throttle: 1 });
  assert.ok(v.forward.y > 0.004, `squat ${v.forward.y}`);
  r.end();
});

test('the handbrake turns the car round, and it can be caught', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS.filter((i) => ['city', 'hatch', 'sedan', 'coupe', 'classic', 'super'].includes(specOf(i).class))) {
    const v = r.spawn(id, { x: -200, speed: kmh(60) });
    r.run(v, 0.2, {});
    let turned = 0;
    r.run(v, 1.6, { steer: 1, handbrake: 1 }, () => { turned -= v.body.angvel().y * H; });
    assert.ok(turned > 1.2, `${id} turned ${turned.toFixed(2)} rad`);
    r.run(v, 3, { brake: 1 });
    assert.ok(Math.abs(v.state.speed) < 0.5 && r.upOf(v) > 0.99, `${id} stands again`);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('full throttle and full lock on a keyboard: no spin with any car that has driver aids', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const wetness of [0, 1]) {
    r.ctx.env.weather.wetness = wetness;
    for (const id of IDS.filter((i) => specOf(i).class !== 'classic')) {
      for (const v0 of [0, 40, 90]) {
        const v = r.spawn(id, { x: -200, speed: kmh(Math.min(v0, specOf(id).topSpeed * 0.9)) });
        let beta = 0;
        let up = 1;
        r.run(v, 5, { throttle: 1, steer: 1 }, () => {
          const f = v.forward;
          const l = v.body.linvel();
          const s = Math.hypot(l.x, l.z);
          // at the rear axle, whose slip is the slide
          const side = -l.x * f.z + l.z * f.x + v.body.angvel().y * (specOf(id).dims.wheelbase / 2);
          if (s > 3) beta = Math.max(beta, Math.abs(Math.atan2(side, l.x * f.x + l.z * f.z)));
          up = Math.min(up, r.upOf(v));
          r.lap(v, 600);
        });
        const lean = v.tuning.lean ? Math.cos(v.tuning.lean) - 0.05 : 0.97;
        assert.ok(beta < 0.45, `${id} from ${v0} km/h, wet ${wetness}: slides at ${((beta * 180) / Math.PI).toFixed(0)}°`);
        assert.ok(up > lean, `${id} from ${v0} km/h, wet ${wetness}: up ${up.toFixed(2)}`);
        v.despawn();
        r.run(null, H);
      }
    }
  }
  r.end();
});

test('full brakes in a bend at 70 km/h: it slows down, turns in and does not swap ends', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const wetness of [0, 1]) {
    r.ctx.env.weather.wetness = wetness;
    for (const id of IDS) {
      const v = r.spawn(id, { x: -200, speed: kmh(Math.min(70, specOf(id).topSpeed * 0.9)) });
      r.run(v, 1, { steer: 0.999, throttle: 0.4 });
      let beta = 0;
      let spin = 0;
      r.run(v, 5, { brake: 1, steer: 1 }, () => {
        const f = v.forward;
        const l = v.body.linvel();
        const side = -l.x * f.z + l.z * f.x + v.body.angvel().y * (v.spec.dims.wheelbase / 2);
        if (v.state.speed > 4) beta = Math.max(beta, Math.abs(Math.atan2(side, v.state.speed)));
        spin -= v.body.angvel().y * H;
      });
      const wild = v.tuning.abs > 1 ? 0.8 : 0.4;
      assert.ok(beta < wild && Math.abs(v.state.speed) < 0.3, `${id}, wet ${wetness}: slides at ${beta.toFixed(2)} rad, ${v.state.speed.toFixed(1)} m/s`);
      assert.ok(spin > 0.2 && spin < 3, `${id}, wet ${wetness}: turned ${spin.toFixed(2)} rad`);
      v.despawn();
      r.run(null, H);
    }
  }
  r.end();
});

test('steering in reverse: a tap leaves a new heading, full lock a bend; neither swaps the ends', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const wetness of [0, 1]) {
    r.ctx.env.weather.wetness = wetness;
    for (const id of IDS.filter((i) => specOf(i).reverse > 0)) {
      for (const v0 of [6, 9]) {
        for (const [name, seconds] of [['tap', 0.4], ['full lock', 2.5]]) {
          const v = r.spawn(id, { speed: -v0 });
          const label = `${id}, ${name} at -${v0} m/s, wet ${wetness}`;
          let turned = 0;
          let slowest = -v0;
          let beta = 0;
          const each = () => {
            v.setInput({ throttle: v.state.speed > -v0 ? -1 : 0 });
            turned += v.body.angvel().y * H;                                      // + left: backwards with the wheels to the right
            slowest = Math.max(slowest, v.state.speed);
            const f = v.forward;
            const l = v.body.linvel();
            const side = -l.x * f.z + l.z * f.x + v.body.angvel().y * (v.spec.dims.wheelbase / 2);
            beta = Math.max(beta, Math.abs(Math.atan2(side, -(l.x * f.x + l.z * f.z))));
          };
          r.run(v, seconds, { steer: 1 }, each);
          const during = turned;
          r.run(v, 2, {}, each);
          assert.ok(during > 0.02, `${label}: turned ${during.toFixed(2)} rad`);
          assert.ok(Math.abs(v.body.angvel().y) < 0.02, `${label}: still turns at ${v.body.angvel().y.toFixed(2)} rad/s`);
          assert.ok(turned - during < 0.35, `${label}: turned ${(turned - during).toFixed(2)} rad more after the release`);
          assert.ok(slowest < -3.5 && beta < 0.35, `${label}: ${slowest.toFixed(1)} m/s, slides at ${beta.toFixed(2)} rad`);
          v.despawn();
          r.run(null, H);
        }
      }
    }
  }
  r.end();
});

test('the classic has none: held at full throttle and lock it slides out slowly, off the pedal it comes back', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('classic_a', { x: -200 });
  const slide = () => {
    const f = v.forward;
    const l = v.body.linvel();
    return Math.abs(Math.atan2(-l.x * f.z + l.z * f.x, l.x * f.x + l.z * f.z));
  };
  let t = 0;
  r.run(v, 8, { throttle: 1, steer: 1 }, () => { t += H; return t < 1.5 || slide() < 0.35; });
  assert.ok(t > 2.5 && t < 7, `sideways after ${t.toFixed(1)} s`);
  let most = 0;
  r.run(v, 3, {}, () => { if (v.state.speed > 2) most = Math.max(most, slide()); });
  assert.ok(most < 0.8, `went on to ${most.toFixed(2)} rad`);
  r.end();
});

test('a slalom with full strokes left and right at 80 km/h stays on its wheels', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    const v = r.spawn(id, { x: -200, speed: kmh(Math.min(80, specOf(id).topSpeed * 0.9)) });
    let up = 1;
    let on = v.wheels.length;
    for (let i = 0; i < 6; i++) r.run(v, 0.9, { throttle: 0.6, steer: i % 2 ? 1 : -1 }, () => { up = Math.min(up, r.upOf(v)); on = Math.min(on, v.state.onGround); r.lap(v, 600); });
    r.run(v, 2, { throttle: 0.3 }, () => r.lap(v, 600));
    const w = v.body.angvel();
    assert.ok(up > (v.tuning.lean ? 0.65 : 0.96), `${id} leans to ${up.toFixed(2)}`);
    assert.ok(Math.abs(w.y) < 0.1, `${id} runs straight again: ${w.y.toFixed(2)} rad/s`);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('a drop of 3 m ends on the wheels, without flying off', async () => {
  const r = await vehiclesRig({ given: flat });
  for (const id of IDS) {
    const v = r.spawn(id, { y: 8 });
    let high = 0;
    let fast = 0;
    let landed = false;
    r.run(v, 5, {}, () => {
      if (v.state.onGround) landed = true;
      if (landed) high = Math.max(high, v.body.translation().y - 5);
      fast = Math.max(fast, Math.hypot(...Object.values(v.body.linvel())));
    });
    assert.ok(landed && fast < 8.5, `${id}: ${fast.toFixed(1)} m/s`);
    assert.ok(high < 1, `${id} bounced ${high.toFixed(2)} m`);
    assert.ok(r.upOf(v) > 0.99 && Math.abs(v.body.translation().y - 5) < 0.02, `${id} stands: ${v.body.translation().y - 5}`);
    v.despawn();
    r.run(null, H);
  }
  r.end();
});

test('surfaces: sand and wet cobble hold much less than dry asphalt', async () => {
  const found = {};
  for (const [name, surface, wetness] of [['dry asphalt', 'asphalt', 0], ['wet cobble', 'cobble', 1], ['sand', 'sand', 0]]) {
    const r = await vehiclesRig({ given: await provingGround(() => 5, surface), wetness });
    const v = r.spawn('hatch_a', { speed: 14 });
    let g = 0;
    let n = 0;
    r.run(v, 5, { steer: 1 }, (_, i) => {
      v.setInput({ throttle: v.state.speed < 14 ? 1 : 0 });
      const l = v.body.linvel();
      if (i > 150) { g += (Math.hypot(l.x, l.z) * Math.abs(v.body.angvel().y)) / G; n++; }
    });
    found[name] = g / n;
    r.end();
  }
  console.log('steady cornering, g:', JSON.stringify(found));
  assert.ok(found['dry asphalt'] > 0.8 && found['dry asphalt'] < 1);
  assert.ok(found['wet cobble'] < 0.6 && found.sand < 0.5, JSON.stringify(found));
});

test('a gust of missing rays: one missed ray is bridged', async () => {
  const r = await vehiclesRig({ given: flat });
  const v = r.spawn('hatch_a', { speed: 10 });
  r.run(v, 0.5, { throttle: 0.2 });
  const { wheelRay } = r.physics;
  const y = v.body.translation().y;
  let miss = 0;
  for (let i = 0; i < 20; i++) {
    r.physics.wheelRay = (...a) => (i % 5 === 0 ? (miss++, null) : wheelRay.apply(r.physics, a));
    r.run(v, H, { throttle: 0.2 });
  }
  r.physics.wheelRay = wheelRay;
  assert.ok(miss >= 16);
  assert.ok(Math.abs(v.body.translation().y - y) < 0.004, `sank ${y - v.body.translation().y}`);
  r.end();
});

/** Every catalogue entry on a flat track: acceleration, top speed, braking, cornering. Prints the table of docs/systems/vehicles.md. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { EAST, H, IDS, kmh, provingGround, specOf, vehiclesRig } from '../lib/vehicles-rig.mjs';

const flat = await provingGround(() => 5);
const G = 9.81;
const rows = [];
/** Allowed 0–100 km/h (or 0–50 for vehicles that do not get there), s; braking 100–0, m; cornering, g. */
const EXPECT = {
  city: [10, 17], hatch: [8, 13], sedan: [6.5, 11], estate: [6.5, 11.5], suv: [6.5, 11.5], coupe: [4.5, 7.5], super: [2.6, 4.2],
  classic: [8, 13], pickup: [7.5, 13], van: [9, 17], minibus: [11, 19], bus: [9, 18], tuktuk: [10, 16], scooter: [3, 8], moto: [3, 5.5],
};
const CARS = ['city', 'hatch', 'sedan', 'estate', 'suv', 'coupe', 'super', 'classic', 'pickup', 'van'];

for (const id of IDS) {
  test(`${id}: performance`, async () => {
    const spec = specOf(id);
    const r = await vehiclesRig({ given: flat });
    const v = r.spawn(id, { x: -300 });
    const row = { id };
    let t = 0;
    r.run(v, 200, { throttle: 1 }, () => {
      r.lap(v, 600);
      t += H;
      const s = v.state.speed * 3.6;
      if (!row.t50 && s >= 50) row.t50 = t;
      if (!row.t100 && s >= 100) row.t100 = t;
    });
    row.top = v.state.speed * 3.6;
    assert.ok(Math.abs(row.top / spec.topSpeed - 1) < 0.05, `top speed ${row.top.toFixed(1)} km/h, catalogue ${spec.topSpeed}`);

    row.from = spec.topSpeed >= 105 ? 100 : 50;
    const stop = (wetness) => {
      r.ctx.env.weather.wetness = wetness;
      v.setPose(-300, undefined, 0, EAST);
      v.setSpeed(kmh(row.from) + 0.5);
      r.run(v, 1, {}, () => v.state.speed > kmh(row.from));
      let d = 0;
      let last = v.body.translation().x;
      r.run(v, 20, { brake: 1 }, () => {
        const { x } = v.body.translation();
        d += x - last;
        last = x;
        return v.state.speed > 0.05;
      });
      r.ctx.env.weather.wetness = 0;
      return d;
    };
    row.dry = stop(0);
    row.wet = stop(1);

    // Full lock with just enough throttle to hold the speed, as with keys.
    const bend = kmh(Math.min(60, spec.topSpeed * 0.75));
    v.setPose(0, undefined, 0, EAST);
    v.setSpeed(bend);
    let g = 0;
    let n = 0;
    r.run(v, 8, { steer: 1 }, (_, i) => {
      v.setInput({ throttle: v.state.speed < bend ? 0.7 : 0 });
      const l = v.body.linvel();
      if (i > 240) { g += (Math.hypot(l.x, l.z) * Math.abs(v.body.angvel().y)) / G; n++; }
    });
    row.g = g / n;
    rows.push(row);

    const [lo, hi] = EXPECT[spec.class];
    const run = spec.topSpeed >= 125 ? row.t100 : row.t50;
    assert.ok(run > lo && run < hi, `0–${spec.topSpeed >= 125 ? 100 : 50} km/h in ${run} s`);
    if (CARS.includes(spec.class)) {
      assert.ok(row.dry > 36 && row.dry < 48, `100–0 km/h in ${row.dry.toFixed(1)} m`);
      assert.ok(row.g > 0.8 && row.g <= 1.0, `corners at ${row.g.toFixed(2)} g`);
    } else {
      assert.ok(row.dry < (row.from === 100 ? 55 : 14) && row.dry > (row.from === 100 ? 34 : 9.5), `stops in ${row.dry.toFixed(1)} m`);
      assert.ok(row.g > 0.5 && row.g < 0.95, `corners at ${row.g.toFixed(2)} g`);
    }
    assert.ok(row.wet > row.dry * 1.2, `wet ${row.wet.toFixed(1)} m`);
    r.end();
  });
}

after(() => {
  const f = (x, d = 1) => (x === undefined ? '–' : x.toFixed(d));
  console.log(['| id | 0–50 | 0–100 km/h, s | top speed (catalogue) | braking, dry | wet | cornering |', '|---|---|---|---|---|---|---|',
    ...rows.map((o) => `| \`${o.id}\` | ${f(o.t50)} | ${f(o.t100)} | ${f(o.top, 0)} (${specOf(o.id).topSpeed}) km/h | ${f(o.dry)} m${o.from === 50 ? ' from 50' : ''} | ${f(o.wet)} m | ${f(o.g, 2)} g |`)].join('\n'));
});

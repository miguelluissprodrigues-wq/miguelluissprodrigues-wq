/** Weather: transitions, climate, wetness, wind, save and restore. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../../src/core/hash.js';
import { addHours } from '../../src/env/clock.js';
import { dayPlan, KINDS, LOOKS, northWind, planned, Weather } from '../../src/env/weather.js';

const FIELDS = Object.keys(LOOKS.clear);
const make = (seed = 20260) => new Weather(createRng(seed));
const run = (w, time, hours, step, each = () => {}) => {
  for (let h = 0; h < hours; h += step) {
    w.advance(step, time);
    addHours(time, step);
    each(w, time);
  }
};

test('every change is continuous in every field, also when it is interrupted', () => {
  const step = 1 / 7200;                                       // one frame at 60 Hz
  for (const from of KINDS) {
    for (const to of KINDS) {
      const w = make();
      w.set(from, { instant: true, hold: Infinity });
      const time = { clock: 12, day: 3 };
      let last = { ...w.now, wetness: w.wetness };
      const check = () => {
        for (const f of [...FIELDS, 'wetness']) {
          const v = f === 'wetness' ? w.wetness : w.now[f];
          const range = f === 'wetness' ? 1 : Math.max(...KINDS.map((k) => LOOKS[k][f])) - Math.min(...KINDS.map((k) => LOOKS[k][f]));
          assert.ok(Math.abs(v - last[f]) <= range * 0.001 + 1e-9, `${from} → ${to}: ${f} jumps by ${v - last[f]}`);
          last[f] = v;
        }
      };
      w.set(to, { hold: Infinity });
      run(w, time, 0.25, step, check);
      w.set('fog', { hold: Infinity });                        // changed its mind half way
      run(w, time, 0.1, step, check);
      w.set(to, { hold: Infinity });
      run(w, time, 1, step, check);
      for (const f of FIELDS) assert.ok(Math.abs(w.now[f] - LOOKS[to][f]) < 1e-9, `${to}: ${f} has settled`);
    }
  }
});

test('rain waits for the clouds and stops before they go', () => {
  const w = make();
  const time = { clock: 12, day: 3 };
  w.set('rain', { hold: Infinity });
  run(w, time, 0.27, 0.01);
  assert.equal(w.now.rain, 0);
  assert.ok(w.now.lid > 0.35);
  run(w, time, 1, 0.01);
  w.set('clear', { hold: Infinity });
  run(w, time, 0.36, 0.01);
  assert.ok(w.now.rain < 1e-9 && w.now.lid > 0.35);
});

test('wetness builds in rain and dries afterwards, faster in the sun than at night', () => {
  const dry = (clock) => {
    const w = make();
    w.set('rain', { hold: Infinity });
    const time = { clock, day: 3 };
    run(w, time, 2, 0.01);
    assert.ok(w.wetness > 0.9, `wet after rain: ${w.wetness}`);
    w.set('clear', { hold: Infinity });
    let hours = 0;
    while (w.wetness > 0.1) {
      run(w, time, 0.02, 0.02);
      hours += 0.02;
      assert.ok(hours < 24);
    }
    return hours;
  };
  const noon = dry(11);
  const night = dry(22);
  assert.ok(noon > 1 && noon < 5, `noon: ${noon} h`);
  assert.ok(night > 1.5 * noon, `night: ${night} h`);
  const w = make();
  w.set('rain', { instant: true });
  assert.equal(w.wetness, 1);
  w.set('clear', { instant: true });
  assert.equal(w.wetness, 0);
});

test('the climate is seeded, mostly clear, with morning fog, overcast days and showers', () => {
  const hours = Object.fromEntries(KINDS.map((k) => [k, 0]));
  const rng = createRng(20260);
  const days = 400;
  for (let day = 1; day <= days; day++) {
    const plan = dayPlan(rng, day);
    assert.deepEqual(plan, dayPlan(createRng(20260), day));
    assert.ok(plan[0].from === 0 && plan.every((p, i) => p.from < 24 && (i === 0 || p.from > plan[i - 1].from)));
    for (let h = 0; h < 24; h += 0.25) {
      const kind = planned(plan, h);
      hours[kind] += 0.25 / 24 / days;
      if (kind === 'fog') assert.ok(h >= 3.5 && h <= 11, 'fog belongs to the morning');
    }
  }
  assert.ok(hours.clear > 0.7 && hours.clear < 0.92, JSON.stringify(hours));
  for (const k of ['cloudy', 'overcast', 'fog', 'rain']) assert.ok(hours[k] > 0.001, k + ' occurs');
  assert.ok(hours.rain < 0.02);
  assert.deepEqual(dayPlan(rng, 1), [{ from: 0, kind: 'clear' }]);
  const kinds = (seed) => Array.from({ length: 40 }, (_, d) => dayPlan(createRng(seed), d + 2).map((p) => p.kind).join()).join('|');
  assert.notEqual(kinds(1), kinds(2));
});

test('a weather set by hand holds, then the plan returns; long skips equal small steps', () => {
  const w = make();
  const time = { clock: 13, day: 1 };
  w.set('rain', { hold: 2 });
  run(w, time, 1.9, 0.1);
  assert.equal(w.kind, 'rain');
  const seen = [];
  w.advance(0.3, time, (kind, prev) => seen.push([kind, prev]));
  assert.deepEqual(seen, [['clear', 'rain']]);

  const a = make();
  const b = make();
  const t = { clock: 8, day: 2 };
  a.advance(100, { ...t });
  run(b, t, 100, 0.05);
  assert.equal(a.kind, b.kind);
  assert.ok(Math.abs(a.wetness - b.wetness) < 0.02);
  assert.throws(() => w.set('snow'), RangeError);
  assert.throws(() => w.set('rain', { hold: -1 }), RangeError);
});

test('the north wind freshens in the afternoon and is continuous over midnight', () => {
  assert.ok(northWind(17) > 7.5 && northWind(6) < 2.2);
  assert.ok(Math.abs(northWind(0) - northWind(24)) < 1e-9);
  for (let h = 0; h < 24; h += 0.01) assert.ok(Math.abs(northWind(h + 0.01) - northWind(h)) < 0.05);
  const w = make();
  const v = w.wind(17, 0, { x: 0, y: 0 });
  assert.ok(v.y > 6 && Math.abs(v.x) < 0.35 * v.y, 'air moves to the south, +z');
});

test('save and restore in the middle of a change', () => {
  const w = make();
  const time = { clock: 12, day: 5 };
  w.set('rain', { hold: Infinity });
  run(w, time, 0.45, 0.01);
  const data = JSON.parse(JSON.stringify(w.serialize()));
  const copy = make();
  copy.deserialize(data);
  assert.deepEqual(copy.now, w.now);
  assert.equal(copy.hold, Infinity);
  const other = { ...time };
  run(w, time, 3, 0.01);
  run(copy, other, 3, 0.01);
  assert.deepEqual(copy.now, w.now);
  assert.equal(copy.wetness, w.wetness);
  for (const bad of [null, {}, { ...data, kind: 'snow' }, { ...data, p: 'x' }, { ...data, from: {} }]) {
    const before = JSON.stringify(copy.serialize());
    assert.throws(() => copy.deserialize(bad));
    assert.equal(JSON.stringify(copy.serialize()), before);
  }
});

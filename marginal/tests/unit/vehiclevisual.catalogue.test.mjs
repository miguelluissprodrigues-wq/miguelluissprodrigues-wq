/** The complete vehicle catalogue: fields, dimensions, gearing, performance per class, seats, colours. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { VEHICLE_NAMES } from '../../src/content/names.js';

const BASE = ['city_a', 'hatch_a', 'sedan_a', 'estate_a', 'suv_a', 'coupe_a', 'super_a', 'classic_a', 'pickup_a', 'van_a', 'minibus_a', 'tuk_a',
  'bus_a', 'scooter_a', 'moto_a'];
const VARIANTS = { taxi_a: ['sedan_a', 'taxi'], police_a: ['hatch_a', 'police'], police_b: ['suv_a', 'police'], ambulance_a: ['van_a', 'ambulance'] };
const FIELDS = ['class', 'service', 'base', 'wheels', 'dims', 'mass', 'power', 'torque', 'redline', 'drive', 'gears', 'reverse', 'finalDrive', 'topSpeed',
  'seats', 'spawnWeight', 'value', 'colors'];
const DIMS = ['length', 'width', 'height', 'wheelbase', 'trackF', 'trackR', 'wheelRadius', 'wheelWidth', 'groundClearance', 'overhangF', 'comHeight', 'comZ'];
// kW per tonne, m/s² of a full-throttle start limited by the engine (first gear)
const POWER = {
  city: [45, 75], hatch: [55, 90], sedan: [70, 110], estate: [65, 105], suv: [60, 100], coupe: [110, 180], super: [250, 380], classic: [60, 100],
  pickup: [50, 80], van: [38, 65], minibus: [30, 55], tuktuk: [10, 25], bus: [9, 20], scooter: [60, 110], moto: [300, 520],
};
const lightness = (c) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;
const neutral = (c) => {
  const v = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  return Math.max(...v) - Math.min(...v) < 26;
};

test('15 vehicles and 4 service variants, all named', () => {
  assert.deepEqual(Object.keys(VEHICLES).sort(), [...BASE, ...Object.keys(VARIANTS)].sort());
  for (const id of Object.keys(VEHICLES)) assert.ok(VEHICLE_NAMES[id], id);
  for (const id of BASE) assert.deepEqual([VEHICLES[id].base, VEHICLES[id].service], [null, null]);
  for (const [id, [base, service]] of Object.entries(VARIANTS)) {
    const v = VEHICLES[id];
    assert.deepEqual([v.base, v.service, v.class], [base, service, VEHICLES[base].class]);
    assert.deepEqual(v.dims, VEHICLES[base].dims, 'the same body');
    assert.notEqual(v.dims, VEHICLES[base].dims, 'but no shared object');
  }
});

for (const [id, v] of Object.entries(VEHICLES)) {
  test(`${id}: complete and consistent`, () => {
    assert.deepEqual(Object.keys(v).sort(), [...FIELDS].sort());
    assert.deepEqual(Object.keys(v.dims).sort(), [...DIMS].sort());
    const d = v.dims;
    const expected = { scooter: 2, moto: 2, tuktuk: 3 }[v.class] ?? 4;
    assert.equal(v.wheels, expected);
    assert.ok(d.wheelbase < d.length - 2 * d.wheelRadius * 0.9, 'the wheels are under the body');
    assert.ok(d.overhangF > 0 && d.overhangF + d.wheelbase + d.wheelRadius < d.length);
    for (const track of [d.trackF, d.trackR]) assert.ok(track + d.wheelWidth <= d.width);
    assert.equal(d.trackF === 0, v.wheels < 4, 'a single front wheel is on the centreline');
    assert.equal(d.trackR === 0, v.wheels === 2);
    assert.ok(d.groundClearance < d.wheelRadius && d.wheelRadius * 2 < d.height);
    assert.ok(d.comHeight > d.groundClearance && d.comHeight < d.height * 0.5 && Math.abs(d.comZ) < d.wheelbase * 0.16);

    // Gearing: falling ratios with sensible steps, top speed in top gear at the redline or just below.
    for (let i = 1; i < v.gears.length; i++) {
      const step = v.gears[i - 1] / v.gears[i];
      assert.ok(step > 1.05 && step < 2, `gear step ${i}: ${step.toFixed(2)}`);
    }
    const omega = (v.redline * Math.PI) / 30;
    const reach = ((omega * d.wheelRadius) / (v.gears.at(-1) * v.finalDrive)) * 3.6;
    assert.ok(reach >= v.topSpeed && reach < v.topSpeed * 1.5, `${reach.toFixed(0)} km/h at the redline, ${v.topSpeed} stated`);
    const first = ((omega * d.wheelRadius) / (v.gears[0] * v.finalDrive)) * 3.6;
    assert.ok(first > 10 && first < 105, `first gear reaches ${first.toFixed(0)} km/h`);
    assert.equal(v.reverse === 0, v.wheels === 2);

    const specific = (v.power / v.mass) * 1000;
    const [lo, hi] = POWER[v.class];
    assert.ok(specific > lo && specific < hi, `${specific.toFixed(0)} kW/t`);
    const climb = (v.torque * v.gears[0] * v.finalDrive * 0.88) / d.wheelRadius / ((v.mass + 150) * 9.81);
    assert.ok(climb > 0.2, `climbs ${(climb * 100).toFixed(0)} % in first gear`);

    v.seats.forEach((s, i) => {
      assert.ok(Math.abs(s.x) + 0.2 < d.width / 2 + (v.wheels === 2 ? 0.4 : 0), `seat ${i} is inside the body`);
      assert.ok(s.y > d.groundClearance && s.y + (v.wheels === 2 ? 0 : 0.6) < d.height + 0.05, `seat ${i} fits under the roof`);
      assert.ok(v.seats.every((o, j) => j === i || Math.hypot(o.x - s.x, o.z - s.z) > 0.3), `seat ${i} is a place of its own`);
    });
    assert.ok(v.seats[0].z <= Math.min(...v.seats.map((s) => s.z)) + 0.06, 'the driver sits in front');
  });
}

test('colours: white, silver, grey and black are the most frequent', () => {
  for (const id of BASE) {
    const list = VEHICLES[id].colors;
    const count = (f) => list.filter(f).length;
    const neutrals = count(neutral);
    assert.ok(neutrals >= list.length * 0.5, `${id}: ${neutrals} of ${list.length}`);
    assert.ok(new Set(list).size >= 4, id);
    const loud = new Map();
    for (const c of list.filter((c) => !neutral(c))) loud.set(c, (loud.get(c) ?? 0) + 1);
    assert.ok([...loud.values()].every((n) => n === 1), id);
  }
  const all = BASE.flatMap((id) => VEHICLES[id].colors).filter(neutral);
  assert.ok(all.some((c) => lightness(c) > 220) && all.some((c) => lightness(c) < 40) && all.some((c) => lightness(c) > 150 && lightness(c) < 200) && all.some((c) => lightness(c) > 60 && lightness(c) < 110));
});

test('traffic: the hatchback is the commonest, the supercar the rarest private vehicle', () => {
  const w = Object.fromEntries(BASE.map((id) => [id, VEHICLES[id].spawnWeight]));
  assert.ok(BASE.every((id) => id === 'hatch_a' || w[id] < w.hatch_a));
  assert.ok(BASE.every((id) => id === 'super_a' || w[id] > w.super_a));
  assert.ok(BASE.every((id) => id === 'super_a' || VEHICLES[id].value < VEHICLES.super_a.value));
});

/** The vehicle catalogue and the name tables: complete, consistent and physically plausible. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { VEHICLES } from '../../src/content/vehicles.js';
import { STATION_IDS, STYLES } from '../../src/audio/radio/compose.js';
import { STATION_NAMES, VEHICLE_NAMES } from '../../src/content/names.js';

const FIELDS = ['class', 'service', 'base', 'wheels', 'dims', 'mass', 'power', 'torque', 'redline', 'drive', 'gears',
  'reverse', 'finalDrive', 'topSpeed', 'seats', 'spawnWeight', 'value', 'colors'];
const DIMS = ['length', 'width', 'height', 'wheelbase', 'trackF', 'trackR', 'wheelRadius', 'wheelWidth',
  'groundClearance', 'overhangF', 'comHeight', 'comZ'];
const CLASSES = ['city', 'hatch', 'sedan', 'estate', 'suv', 'coupe', 'super', 'classic', 'pickup', 'van', 'minibus',
  'tuktuk', 'bus', 'scooter', 'moto'];
const TOP_RHO = 0.5 * 1.2;

test('every vehicle that has a name exists', () => {
  assert.deepEqual(Object.keys(VEHICLES).sort(), Object.keys(VEHICLE_NAMES).sort());
});

for (const [id, v] of Object.entries(VEHICLES).filter(([, e]) => !e.base)) {
  test(`${id}: every field, and they agree with each other`, () => {
    assert.deepEqual(Object.keys(v).sort(), [...FIELDS].sort());
    assert.deepEqual(Object.keys(v.dims).sort(), [...DIMS].sort());
    for (const [k, n] of [...Object.entries(v.dims), ...FIELDS.filter((f) => typeof v[f] === 'number').map((f) => [f, v[f]])]) {
      assert.ok(Number.isFinite(n), k);
    }
    assert.ok(CLASSES.includes(v.class) && ['fwd', 'rwd', 'awd'].includes(v.drive) && [2, 3, 4, 6].includes(v.wheels));

    const d = v.dims;
    const overhangR = d.length - d.wheelbase - d.overhangF;
    assert.ok(d.overhangF > d.wheelRadius * 0.9 && overhangR > d.wheelRadius * 0.9, `overhangs ${d.overhangF}, ${overhangR}`);
    assert.ok(Math.max(d.trackF, d.trackR) + d.wheelWidth <= d.width, 'the wheels are inside the body');
    assert.ok(d.groundClearance < d.wheelRadius && d.comHeight > d.groundClearance && d.comHeight < d.height / 2);
    const front = 0.5 - d.comZ / d.wheelbase;
    assert.ok(front > 0.38 && front < 0.66, `front axle carries ${front}`);
    // A three-wheeler has one centred front wheel, `trackF` 0: its rear axle keeps it upright.
    if (v.wheels > 2) assert.ok((v.wheels === 3 ? d.trackR : d.trackF) / 2 / d.comHeight > 1, 'does not tip over in a bend');

    // Power and torque peaks belong to one engine: P = T·ω somewhere below the redline.
    const omegaMax = (v.redline * 2 * Math.PI) / 60;
    assert.ok(v.power * 1000 < v.torque * omegaMax, 'the redline is high enough for the power');
    assert.ok(v.power * 1000 > 0.4 * v.torque * omegaMax, 'the power is worth the torque');
    assert.ok(v.gears.every((g, i) => i === 0 || g < v.gears[i - 1]));

    // Top speed: some gear reaches it below the redline, and the power overcomes the drag there.
    const top = v.topSpeed / 3.6;
    assert.ok((omegaMax * d.wheelRadius) / (v.gears.at(-1) * v.finalDrive) >= top, 'geared for it');
    const area = v.wheels === 2 ? 0.45 : 0.31 * 0.85 * d.width * d.height;         // drag coefficient × area
    const need = (TOP_RHO * area * top ** 2 + 0.012 * v.mass * 9.81) * top;
    assert.ok(v.power * 850 > need && v.power * 850 < 1.6 * need, `needs ${(need / 1000).toFixed(1)} kW at the wheels`);

    for (const s of v.seats) {
      assert.ok(['L', 'R'].includes(s.door));
      assert.ok(Math.abs(s.x) < d.width / 2 && s.y > d.groundClearance && s.y < d.height);
      assert.ok(s.z > -(d.wheelbase / 2 + d.overhangF) && s.z < d.wheelbase / 2 + overhangR);
    }
    if (v.wheels > 3) assert.ok(v.seats[0].x < 0, 'left-hand drive');
    if (v.wheels === 3) assert.equal(v.seats[0].x, 0, 'the driver of a three-wheeler sits in the middle');
    assert.ok(v.colors.length > 0 && v.colors.every((c) => Number.isInteger(c) && c >= 0 && c <= 0xFFFFFF));
    assert.ok(v.spawnWeight >= 0 && v.value > 0);
  });
}

test('names are those of the game design, and every vehicle has one', async () => {
  const doc = await readFile(new URL('../../docs/GAME_DESIGN.md', import.meta.url), 'utf8');
  const rows = (from, to) => [...doc.slice(doc.indexOf(from), doc.indexOf(to)).matchAll(/^\| `(\w+)` \| ([^|]+?) \|/gm)]
    .map((m) => [m[1], m[2]]);
  const vehicles = rows('## 6. Vehicles', '## 7. HUD');
  assert.equal(vehicles.length, 15);
  for (const [id, name] of vehicles) assert.equal(VEHICLE_NAMES[id], name);
  const variants = { taxi_a: 'sedan_a', police_a: 'hatch_a', police_b: 'suv_a', ambulance_a: 'van_a' };
  for (const [id, base] of Object.entries(variants)) assert.equal(VEHICLE_NAMES[id], VEHICLE_NAMES[base]);
  assert.equal(Object.keys(VEHICLE_NAMES).length, 19);
  // C7 replaces the four stations of the first design in section 5; its table has names without ids
  const c7 = doc.slice(doc.indexOf('### C7.'), doc.indexOf('### C8.'));
  assert.deepEqual(Object.values(STATION_NAMES), [...c7.matchAll(/^\| \*\*(.+?)\*\* \|/gm)].map((m) => m[1]));
  assert.equal(Object.keys(STATION_NAMES).length, 6);
  assert.deepEqual(Object.entries(STATION_NAMES), STATION_IDS.map((id) => [id, STYLES[id].name]), 'the stations the radio plays');
  for (const id of Object.keys(VEHICLES)) assert.ok(VEHICLE_NAMES[id], id);
});

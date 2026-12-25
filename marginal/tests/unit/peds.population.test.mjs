/** How many people, where and when: the tables and the functions over them. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PRESETS } from '../../src/content/characters.js';
import {
  HOURS, SPOTS, SPOT_KINDS, WALKERS, WEATHER, curve, draw, groupSize, occupancy, presetWeights, spotPresets, targets, walkSpeed, walkers, weatherFactor,
} from '../../src/ai/peds/population.js';
import { TIERS, tierOf } from '../../src/ai/peds/tiers.js';

const CLEAR = { kind: 'clear', rain: 0 }; const RAIN = { kind: 'rain', rain: 0.8 };

test('tables are complete and in range', () => {
  for (const c of Object.keys(WALKERS)) {
    assert.equal(HOURS[c].length, 24, c); assert.ok(HOURS[c].every((v) => v >= 0 && v <= 1), c); assert.equal(Math.max(...HOURS[c]), 1, c + ' reaches 1');
    for (let h = 0; h < 24; h++) for (const w of [CLEAR, RAIN]) for (const p of Object.keys(presetWeights(c, h, w))) assert.ok(PRESETS[p], p);
  }
  for (const k of SPOT_KINDS) for (let h = 0; h < 24; h += 0.5) { const q = occupancy(k, h, CLEAR); assert.ok(q >= 0 && q <= 1, k); for (const p of Object.keys(spotPresets(k, 'centre', h, CLEAR))) assert.ok(PRESETS[p], p); }
  for (const w of Object.values(WEATHER)) assert.ok(w.default <= 1);
});

test('walkers follow table × hour × weather', () => {
  for (const c of Object.keys(WALKERS)) for (let h = 0; h < 24; h++) {
    assert.ok(Math.abs(walkers(c, h, CLEAR) - WALKERS[c] * HOURS[c][h]) < 1e-9);
    assert.ok(Math.abs(walkers(c, h, RAIN) - WALKERS[c] * HOURS[c][h] * (WEATHER.rain[c] ?? WEATHER.rain.default)) < 1e-9);
  }
  assert.equal(curve(HOURS.beach, 23.5), (HOURS.beach[23] + HOURS.beach[0]) / 2); assert.equal(curve(HOURS.beach, 25), HOURS.beach[1]);
});

test('the rhythm of the day', () => {
  assert.ok(walkers('centre', 21, CLEAR) > walkers('centre', 10, CLEAR), 'the centre is busiest in the evening');
  assert.ok(walkers('station', 8.2, CLEAR) > 2 * walkers('station', 11, CLEAR), 'rush hour');
  assert.ok(occupancy('towel', 14, CLEAR) > 0.5 && occupancy('towel', 8, CLEAR) === 0 && occupancy('towel', 20, CLEAR) === 0);
  for (const h of [11, 14, 17.5]) assert.ok(occupancy('towel', h, CLEAR) > 0.4, 'beach at ' + h);
  for (const c of Object.keys(WALKERS)) assert.ok(walkers(c, 4, CLEAR) <= 0.06 * WALKERS[c], 'almost nobody at 04:00: ' + c);
  for (const k of ['bench', 'table', 'towel', 'chat', 'view', 'fish']) assert.equal(occupancy(k, 14, RAIN), 0, k + ' in rain');
  assert.ok(weatherFactor('centre', RAIN) <= 0.1 && weatherFactor('beach', RAIN) === 0);
  assert.ok(weatherFactor('beach', { kind: 'overcast', rain: 0 }) < 0.4);
  assert.ok(presetWeights('promenade', 7, CLEAR).jogger > 2 * presetWeights('promenade', 13, CLEAR).jogger, 'joggers at dawn');
  assert.ok(presetWeights('station', 8.5, CLEAR).business > presetWeights('station', 13, CLEAR).business * 2);
  assert.equal(presetWeights('promenade', 23, CLEAR).beach, 0); assert.ok(presetWeights('centre', 21, CLEAR).evening > 0);
  assert.ok(presetWeights('viewpoint', 15, CLEAR).tourist > 50); assert.ok(presetWeights('industrial', 12, CLEAR).worker > 0);
});

test('drawing is deterministic and in proportion', () => {
  const w = presetWeights('centre', 12, CLEAR); let sum = 0; for (const k in w) sum += w[k];
  const n = {}; for (let i = 0; i < 20000; i++) { const p = draw(w, (i + 0.5) / 20000); n[p] = (n[p] || 0) + 1; }
  for (const k in w) assert.ok(Math.abs((n[k] || 0) / 20000 - w[k] / sum) < 0.001, k);
  assert.equal(draw({ a: 0 }, 0.5), null); assert.equal(draw({ a: 0, b: 1 }, 0), 'b');
  for (let u = 0; u < 1; u += 0.01) { assert.equal(groupSize('centre', 'casual', 21, u), groupSize('centre', 'casual', 21, u)); assert.ok(groupSize('centre', 'business', 9, u) <= 2); }
  assert.ok(walkSpeed('oldLady', 'centre', 0.5) < walkSpeed('casual', 'centre', 0.5)); assert.ok(walkSpeed('casual', 'centre', 0.5, 0.8) > walkSpeed('casual', 'centre', 0.5)); assert.ok(walkSpeed('jogger', 'promenade', 0) > 2.5);
});

test('targets stay under the cap', () => {
  assert.deepEqual(targets(10, 5, 80), { walk: 10, spot: 5 }); assert.deepEqual(targets(10, 5, 80, 2), { walk: 20, spot: 10 }); assert.deepEqual(targets(10, 5, 80, 0), { walk: 0, spot: 0 });
  for (const [a, b] of [[500, 20], [20, 500], [300, 300], [0, 900], [900, 0]]) { const t = targets(a, b, 80); assert.ok(t.walk + t.spot <= 81, JSON.stringify(t)); assert.ok(t.walk <= a && t.spot <= b); }
  assert.ok(targets(300, 900, 80).spot <= 57); assert.ok(targets(5, 900, 80).spot >= 70, 'a beach with few walkers is full of towels');
  assert.equal(SPOTS.towel.hours, 'beach');
  // Rain takes its share of the people one would see, not of the crowd the table asks for.
  const sum = (t) => t.walk + t.spot; const fair = { walk: 300, spot: 100 }; assert.equal(sum(targets(300, 100, 80, 1, 0.7, fair)), 80); assert.ok(sum(targets(30, 0, 80, 1, 0.7, fair)) <= 8); assert.equal(sum(targets(3, 0, 80, 1, 0.7, { walk: 30, spot: 0 })), 3, 'under the cap the table holds');
});

test('tiers: a phone has fewer, and the knob of the pace keeper sheds people', () => {
  for (const q of Object.keys(TIERS)) {
    const a = tierOf({ quality: q }); const b = tierOf({ quality: q, phone: true }); assert.ok(b.cap < a.cap && b.steered <= 1 && b.radius <= a.radius, q); assert.ok(a.hidden < a.radius && b.hidden < b.radius);
    assert.ok(tierOf({ quality: q }, 1).cap < a.cap && tierOf({ quality: q }, 2).cap < tierOf({ quality: q }, 1).cap && tierOf({ quality: q }, 1).steered === 0);
  }
  assert.equal(TIERS.high.cap, 80, 'DESIGN A.8'); assert.ok(TIERS.ultra.steered <= 8);
});

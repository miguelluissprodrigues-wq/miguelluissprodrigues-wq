/** The alert as a machine: what raises it, what ends it, the zone, calls of witnesses. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALIASES, BY_SEVERITY, CRIMES, HEAT, KINDS, RESPONSE, TIERS } from '../../src/content/police.js';
import { HeatState, Reports } from '../../src/gameplay/heat/state.js';
import { DrivingWatch } from '../../src/gameplay/heat/driving.js';
import { STRINGS } from '../../src/gameplay/heat/strings.js';
import { STRINGS as LINES } from '../../src/ai/police/strings.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const H = 1 / 60;
const heat = () => { const told = []; const s = new HeatState({ onChange: (level, prev, reason) => told.push([level, prev, reason]) }); return { s, told, run(seconds, x = 0, z = 0) { for (let i = 0; i < seconds / H; i++) s.tick(H, x, z); } }; };
const here = { x: 0, z: 0 };

test('each crime raises to its row of the table and no higher by itself', () => {
  for (const [kind, c] of Object.entries(CRIMES)) {
    const { s, told } = heat();
    assert.equal(s.crime(kind, here), c.level, kind);
    assert.deepEqual(told, [[c.level, 0, kind]]);
    assert.ok(c.cap >= c.level && c.cap <= 5, kind);
  }
  for (const k of [...Object.values(ALIASES), ...Object.values(BY_SEVERITY)]) assert.ok(CRIMES[k], k);
  assert.throws(() => heat().s.crime('nonsense', here), RangeError);
});

test('mayhem carries it on: ramming to 3, sustained shooting to 4 and 5, small things never beyond their cap', () => {
  const { s } = heat();
  s.crime('policeHit', here); assert.equal(s.level, 1);
  s.crime('policeHit', here); assert.equal(s.level, 2);
  s.crime('policeRammed', here); assert.equal(s.level, 3);
  let n = 0; while (s.level < 4) { s.crime('gunfire', here); n++; } assert.ok(n > 5 && n < 20, `level 4 after ${n} shots`);
  n = 0; while (s.level < 5) { s.crime('officerDown', here); n++; } assert.ok(n >= 3 && n < 6, `level 5 after ${n}`);
  const small = heat().s; for (let i = 0; i < 100; i++) small.crime('parkedCar', here); assert.equal(small.level, 2);
  const road = heat().s; for (let i = 0; i < 100; i++) road.crime('speeding', here); assert.equal(road.level, 1);
});

test('mayhem cools: the same crimes far apart do not add up', () => {
  const { s, run } = heat();
  s.setFloor(1);
  for (let i = 0; i < 6; i++) { s.crime('crash', here); run(40); }
  assert.equal(s.level, 1);
});

test('seen, search, seen again, escaped', () => {
  const { s, told, run } = heat();
  s.crime('hitAndRun', here);
  assert.equal(s.state, 'search', 'reported, not seen');
  s.sight(true, 5, 6); assert.equal(s.state, 'seen'); assert.equal(s.zone, null); assert.equal(s.bar, 1);
  run(HEAT.lost * 0.8); assert.equal(s.state, 'seen', 'a pole between them is no escape');
  run(HEAT.lost); assert.equal(s.state, 'search');
  assert.deepEqual([s.zone.x, s.zone.z], [5, 6]);
  const r = s.zone.r; run(8); assert.ok(s.zone.r < r && s.bar < 1, 'the zone shrinks while the bar drains');
  s.sight(true, 50, 60); assert.equal(s.bar, 1);
  run(HEAT.lost + 0.1); assert.deepEqual([s.zone.x, s.zone.z], [50, 60]);
  run(HEAT.search[2] / HEAT.inside + 1, 50, 60);
  assert.equal(s.level, 0); assert.equal(s.state, 'clear'); assert.equal(s.zone, null);
  assert.deepEqual(told.at(-1), [0, 2, 'escaped']);
});

test('the search ends sooner outside the zone, and soonest in a safehouse', () => {
  const time = (level, x, hidden) => { const { s } = heat(); s.crime(level === 2 ? 'hitAndRun' : 'gunfire', here); s.hidden = hidden; let t = 0; while (s.level) { s.tick(H, x, 0); t += H; } return t; };
  for (const level of [2, 3]) {
    const inside = time(level, 0, false); const outside = time(level, 900, false); const safe = time(level, 0, true);
    assert.ok(safe < outside && outside < inside, [safe, outside, inside].join(' '));
    assert.ok(Math.abs(outside - HEAT.search[level] / HEAT.outside) < 0.1);
  }
});

test('a new crime during the search moves the zone and fills the bar', () => {
  const { s, run } = heat();
  s.crime('hitAndRun', here); run(6);
  assert.ok(s.bar < 0.9);
  s.crime('crash', { x: 200, z: 0 });
  assert.equal(s.bar, 1); assert.equal(s.zone.x, 200);
});

test('respray: up to level 2, and only unseen', () => {
  const { s, told } = heat();
  assert.equal(s.respray(), false);
  s.crime('hitAndRun', here); s.sight(true, 0, 0); assert.equal(s.respray(), false, 'in sight');
  for (let i = 0; i < 120; i++) s.tick(H, 0, 0);
  assert.equal(s.respray(), true); assert.deepEqual(told.at(-1), [0, 2, 'respray']);
  s.crime('gunfire', here); assert.equal(s.respray(), false, 'level 3'); assert.equal(s.level, 3);
});

test('floor and lock of missions; an arrest ends them', () => {
  const { s, run } = heat();
  s.setFloor(2); assert.equal(s.level, 2);
  run(HEAT.search[2] * 3); assert.equal(s.level, 2, 'does not fall below the floor');
  s.crime('gunfire', here); assert.equal(s.level, 3); run(HEAT.search[3] * 2); assert.equal(s.level, 2);
  s.setFloor(0); run(HEAT.search[2] * 2); assert.equal(s.level, 0);
  s.lock(4); assert.equal(s.level, 4); s.crime('speeding', here); run(300); assert.equal(s.level, 4); assert.equal(s.clear('respray'), 4);
  assert.equal(s.clear('arrest'), 0); assert.equal(s.locked, null);
  assert.throws(() => s.lock(6), RangeError); assert.throws(() => s.setFloor(1.5), RangeError);
});

test('a stop at level 1: a word, or more for a thief', () => {
  const a = heat().s; a.crime('speeding', here); assert.equal(a.arrestable, false);
  const b = heat().s; b.crime('carTheft', here); assert.equal(b.arrestable, true);
  b.clear('escaped'); assert.equal(b.arrestable, false);
});

test('witnesses phone after a while, once, and not when he has gone', () => {
  const done = []; const r = new Reports((c) => done.push(c.kind));
  assert.equal(r.add({ kind: 'crash', x: 0, z: 0 }), true);
  assert.equal(r.add({ kind: 'crash', x: 4, z: 0 }), false, 'the same thing');
  for (let t = 0; t < CRIMES.crash.delay - 0.5; t += H) r.tick(H, 10, 0);
  assert.deepEqual(done, []);
  for (let t = 0; t < 1; t += H) r.tick(H, 10, 0);
  assert.deepEqual(done, ['crash']);
  r.add({ kind: 'crash', x: 0, z: 0 });
  for (let t = 0; t < 10; t += H) r.tick(H, CRIMES.crash.gone + 5, 0);
  assert.deepEqual(done, ['crash']); assert.equal(r.list.length, 0);
});

test('driving in sight of a patrol, on the fixture: speed, the wrong way, a red lamp, the pavement', async () => {
  const world = await loadFromDisk(); const { roads } = world; const { edges } = roads;
  for (let i = 0; i < world.tilesX; i++) for (let j = 0; j < world.tilesZ; j++) await world.loadTile(i, j);
  const drive = (de, kmh, { offset = null, lamp = 'green', from = 0, over = 0 } = {}) => {
    const said = []; const w = new DrivingWatch(world, () => lamp, (k) => said.push(k));
    const e = de >> 1; const L = edges.length[e]; const v = kmh / 3.6; const n = Math.ceil((L + over - from) / v / H);
    for (let i = 0; i < n; i++) {
      const along = from + v * i * H; const s = de & 1 ? L - along : along;
      let p = offset === null ? roads.lanePoint(de, 0, s) : roads.pointAlong(e, s, [0, 0, 0], offset);
      const h = offset === null ? p[2] : p[2] + (de & 1 ? Math.PI : 0);
      if (along > L) p = [p[0] + Math.sin(h) * (along - L), p[1] - Math.cos(h) * (along - L)];
      w.tick(H, { x: p[0], y: world.heightAt(p[0], p[1]), z: p[1] }, h, v);
    }
    return said;
  };
  const long = []; for (let e = 0; e < edges.count; e++) if (edges.length[e] > 90 && !(edges.flags[e] & roads.flagMask('circuit', 'bridge'))) long.push(e);
  const two = long.find((e) => roads.isPermitted(2 * e + 1) && edges.width[e] > 6 && edges.speed[e] === 50);
  assert.ok(two !== undefined);
  assert.deepEqual(drive(2 * two, 50), []); assert.deepEqual(drive(2 * two, 75), [], 'a little over is nobody\'s business');
  assert.deepEqual(drive(2 * two, 110), ['speeding']);
  const oneway = Array.from({ length: edges.count }, (_, e) => e).find((e) => !roads.isPermitted(2 * e + 1) && edges.length[e] > 45 && !(edges.flags[e] & roads.flagMask('circuit')));
  if (oneway !== undefined) assert.deepEqual(drive(2 * oneway + 1, 36, { offset: 0 }), ['wrongWay']);
  const lit = Array.from({ length: 2 * edges.count }, (_, de) => de).find((de) => edges.signal[de] >= 0 && edges.length[de >> 1] > 60);
  if (lit !== undefined) { assert.deepEqual(drive(lit, 45, { lamp: 'red', over: 14 }), ['redLight']); assert.deepEqual(drive(lit, 45, { over: 14 }), []); }
  // On a raised pavement.
  const { count } = edges; let paved = null;
  for (let e = 0; e < count && !paved; e++) for (const k of [1, -1]) { const off = k * (edges.width[e] / 2 + 1); let all = edges.length[e] > 40; for (let s = 5; s < edges.length[e] - 5 && all; s += 3) { const p = roads.pointAlong(e, s, [0, 0, 0], off); all = world.classes.surface[world.surfaceAt(p[0], p[1])].name === 'pavement'; } if (all) { paved = [e, off]; break; } }
  if (paved) assert.ok(drive(2 * paved[0], 40, { offset: paved[1] }).includes('pavement'));
});

test('content: every kind has its words in both languages, every level its response', () => {
  for (const lang of ['en', 'pt']) for (const kind of Object.keys(KINDS)) { assert.ok(LINES[lang].name[kind]); assert.deepEqual(Object.keys(LINES[lang].say[kind]), Object.keys(LINES.en.say.patrol)); }
  const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, p + k + '.') : p + k));
  assert.deepEqual(flat(STRINGS.en), flat(STRINGS.pt));
  assert.equal(RESPONSE.length, 6);
  for (const r of RESPONSE) for (const k of Object.keys(r.units)) assert.ok(KINDS[k].vehicle, k);
  for (let l = 1; l < 5; l++) assert.ok(Object.values(RESPONSE[l + 1].units).reduce((a, b) => a + b) > Object.values(RESPONSE[l].units).reduce((a, b) => a + b));
  for (const t of Object.values(TIERS)) for (let l = 1; l < 6; l++) assert.ok(t.units[l] >= t.units[l - 1]);
  assert.ok(!RESPONSE[1].arms && !RESPONSE[2].arms, 'no firearms below level 3');
});

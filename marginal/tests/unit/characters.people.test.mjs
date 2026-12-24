/** Persons, clothes and meshes of the characters. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST, OUTFITS, POPULATION, PRESETS } from '../../src/content/characters.js';
import { BIT, POSE_WIDTH, buildCrowdGeometry, crowdLook } from '../../src/characters/mesh/crowd.js';
import { buildPerson } from '../../src/characters/mesh/dress.js';
import { PRESET_NAMES, makePerson, pickPreset } from '../../src/characters/person.js';
import { BONE_COUNT, buildSkeleton } from '../../src/characters/skeleton.js';

const mesh = (p, detail) => buildPerson(p, buildSkeleton(p.shape), detail);

test('the same seed gives the same person, another seed another one', () => {
  for (const preset of PRESET_NAMES) {
    const a = makePerson({ preset, seed: 41 }); const b = makePerson({ preset, seed: 41 }); const c = makePerson({ preset, seed: 42 });
    assert.deepEqual(a, b);
    if (CAST[preset]) assert.deepEqual(a, c, preset + ' is always the same'); else assert.notDeepEqual(a, c);
  }
  const a = mesh(makePerson({ preset: 'tourist', seed: 9 })); const b = mesh(makePerson({ preset: 'tourist', seed: 9 }));
  assert.deepEqual(a.position, b.position); assert.deepEqual(a.color, b.color);
});

test('an outfit changes the clothes and nothing else', () => {
  const a = makePerson({ preset: 'casual', seed: 5 }); const b = makePerson({ preset: 'casual', seed: 5, outfit: 'beach' });
  for (const k of ['skin', 'height', 'face', 'hair', 'age', 'shape']) assert.deepEqual(a[k], b[k]);
  assert.notDeepEqual(a.outfit, b.outfit);
  assert.equal(makePerson({ preset: 'tico', outfit: { hat: { kind: 'cap', color: 0x112233 } } }).outfit.hat.color, 0x112233);
  assert.throws(() => makePerson({ outfit: 'tuxedo' })); assert.throws(() => makePerson({ preset: 'nobody' }));
});

test('the cast of the game design is there', () => {
  for (const id of ['tico', 'mestreZe', 'tiaGraca', 'bia', 'nigel', 'iris', 'quintela', 'caixao', 'rocha', 'donaAmelia']) assert.ok(CAST[id].name, id);
  // No two share the main colours: they can be told apart from afar.
  const looks = Object.keys(CAST).map((preset) => { const o = new Float32Array(32); crowdLook(makePerson({ preset }), o, 0); return [preset, [...o.slice(8, 11), ...o.slice(16, 19)]]; });
  for (const [a, x] of looks) for (const [b, y] of looks) if (a < b) assert.ok(Math.hypot(...x.map((v, i) => v - y[i])) > 0.03, `${a} and ${b} wear the same`);
});

test('heights are 1.50 to 1.95 m; both sexes and all ages occur', () => {
  let women = 0; const n = 600; let min = 9; let max = 0;
  for (let seed = 0; seed < n; seed++) { const p = makePerson({ preset: pickPreset('street', seed / n), seed }); assert.ok(p.height >= 1.5 && p.height <= 1.95, String(p.height)); women += p.female ? 1 : 0; min = Math.min(min, p.age); max = Math.max(max, p.age); }
  assert.ok(women > n * 0.35 && women < n * 0.65); assert.ok(min < 22 && max > 72);
});

test('contexts name known presets and pickPreset follows the weights', () => {
  for (const [context, table] of Object.entries(POPULATION)) {
    const seen = {};
    for (const name of Object.keys(table)) assert.ok(PRESETS[name], name);
    const sum = Object.values(table).reduce((a, b) => a + b);
    for (let i = 0; i < 1000; i++) { const p = pickPreset(context, (i + 0.5) / 1000); seen[p] = (seen[p] || 0) + 1; }
    for (const [name, w] of Object.entries(table)) assert.ok(Math.abs((seen[name] || 0) / 1000 - w / sum) < 0.01);
  }
  assert.throws(() => pickPreset('moon', 0));
  for (const p of Object.values(PRESETS)) assert.ok(OUTFITS[p.outfit]);
});

test('meshes are sound: finite, closed weights, sizes within bounds, at both details', () => {
  for (const preset of PRESET_NAMES) for (let seed = 0; seed < 5; seed++) for (const detail of [1, 0]) {
    const p = makePerson({ preset, seed }); const g = mesh(p, detail); const n = g.position.length / 3; const id = `${preset} ${seed}`;
    assert.ok(g.position.every(Number.isFinite) && g.normal.every(Number.isFinite), id);
    assert.ok(g.triangles < (detail ? 5700 : 2900), `${id}: ${g.triangles} triangles`);
    let top = 0; let low = 9;
    for (let i = 0; i < n; i++) {
      const w = g.skinWeight[i * 4] + g.skinWeight[i * 4 + 1] + g.skinWeight[i * 4 + 2] + g.skinWeight[i * 4 + 3];
      assert.equal(w, 255, id);
      for (let j = 0; j < 4; j++) assert.ok(g.skinIndex[i * 4 + j] < BONE_COUNT);
      top = Math.max(top, g.position[i * 3 + 1]); low = Math.min(low, g.position[i * 3 + 1]);
    }
    assert.ok(low > -0.01 && low < 0.02, `${id}: soles at ${low}`);
    assert.ok(top > p.height - 0.03 && top < p.height + 0.12, `${id}: ${top} for ${p.height}`);
    assert.ok(g.index.every((i) => i < n));
  }
});

test('surfaces face outwards', () => {
  // Signed volume of the whole mesh: about that of a person (what clothes hide is not there), never negative.
  for (const preset of PRESET_NAMES) {
    const g = mesh(makePerson({ preset, seed: 1 })); const p = g.position; let v = 0;
    for (let i = 0; i < g.index.length; i += 3) { const [a, b, c] = [g.index[i] * 3, g.index[i + 1] * 3, g.index[i + 2] * 3]; v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
    assert.ok(v > 0.038 && v < 0.35, `${preset}: ${v.toFixed(3)} m³`);
  }
});

test('the reduced figures stay small, and their flags fit a float', () => {
  const mid = buildCrowdGeometry(false); const far = buildCrowdGeometry(true);
  assert.ok(mid.triangles < 1260, String(mid.triangles)); assert.ok(far.triangles < 240, String(far.triangles));
  assert.ok(Math.max(...Object.values(BIT)) < 24); assert.equal(POSE_WIDTH, 82);
  for (const g of [mid, far]) assert.ok(g.position.every(Number.isFinite) && g.normal.every(Number.isFinite));
});

test('triangles stay within the budget: the player 14,000, people near by 4,500 on average, 5,700 with everything on', () => {
  const near = []; for (const preset of PRESET_NAMES) for (let seed = 0; seed < 8; seed++) near.push(mesh(makePerson({ preset, seed }), 1).triangles);
  assert.ok(Math.max(...near) < 5700, String(Math.max(...near))); assert.ok(near.reduce((a, b) => a + b) / near.length < 4500);
  const hero = mesh(makePerson({ preset: 'tico' }), 2).triangles; assert.ok(hero > 9000 && hero < 14000, String(hero));
});

test('the reduced figures face outwards, too', () => {
  for (const far of [false, true]) {
    const g = buildCrowdGeometry(far); const p = g.position; let v = 0;
    for (let i = 0; i < g.index.length; i += 3) { const [a, b, c] = [g.index[i] * 3, g.index[i + 1] * 3, g.index[i + 2] * 3]; if (g.aBit[g.index[i] * 3] > 0) continue; v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
    assert.ok(v > (far ? 0.02 : 0.05) && v < 0.12, `${far}: ${v.toFixed(3)} m³`);
  }
});

test('every kind of officer has clothes of its own', () => {
  const kinds = ['policePatrol', 'policeTraffic', 'policeFoot', 'policeDetective', 'policeIntervention', 'policeMaritime', 'guard']; const looks = new Set();
  for (const preset of kinds) { const o = makePerson({ preset, seed: 3 }).outfit; looks.add([o.hat?.kind, o.over?.kind, o.top.kind, o.bottom.kind].join()); }
  assert.equal(looks.size, kinds.length);
});

test('a wrong word in an outfit throws when the person is made, and says what is wrong', () => {
  const make = (outfit, preset = 'casual') => () => makePerson({ preset, seed: 1, outfit });
  for (const [outfit, message] of [
    [{ hat: { kind: 'sombrero', color: 1 } }, /hat.*'sombrero'.*bucket/], [{ items: ['sword'] }, /item 'sword'/], [{ items: 'belt' }, /./], [{ top: { kind: 'armour', color: 1 } }, /top.*'armour'/], [{ over: { kind: 'cape' } }, /over/],
    [{ bottom: { kind: 'kilt' } }, /bottom.*skirt/], [{ bottom: null }, /bottom.*left out/], [{ shoes: { kind: 'clog' } }, /shoes/], [{ glasses: { kind: 'monocle' } }, /glasses/], [{ hats: { kind: 'cap' } }, /'?hats.*unknown part/],
    [{ top: { kind: 'tee', color: '#ff0000' } }, /color/], [{ top: { kind: 'tee', color: 1, pattern: { type: 'zebra', color: 2 } } }, /zebra/], [{ bottom: { kind: 'trousers', color: 1, cut: 'loose' } }, /loose/], [{ bottom: { kind: 'skirt', color: 1, length: 'long' } }, /length/],
  ]) assert.throws(make(outfit), message, JSON.stringify(outfit));
  for (const name of ['constructor', 'toString', '__proto__']) { assert.throws(() => makePerson({ preset: name }), /unknown/); assert.throws(make(name), /unknown/); assert.throws(() => pickPreset(name, 0.5), /unknown/); }
});

test('any part but the bottom can be taken off any preset, and the mesh can be made', () => {
  const look = new Float32Array(32);
  for (const preset of PRESET_NAMES) for (const part of ['top', 'over', 'apron', 'shoes', 'hat', 'glasses', 'items']) for (let seed = 0; seed < 3; seed++) {
    const p = makePerson({ preset, seed, outfit: { [part]: null } }); const g = mesh(p, 0); crowdLook(p, look, 0);
    assert.ok([g.position, g.normal, g.color, look].every((a) => a.every(Number.isFinite)), `${preset} without ${part}`);
  }
  // Trousers in the colour of an overall keep it without the overall.
  const own = [0x2F4A66, 0x3D434A, 0x8E3B34]; assert.ok(own.includes(makePerson({ preset: 'mechanic', outfit: { over: null } }).outfit.bottom.color));
  for (const kind of ['shorts', 'skirt', 'dress']) assert.ok(mesh(makePerson({ outfit: { bottom: { kind, color: 0x334455 } } })).position.every(Number.isFinite), kind);
});

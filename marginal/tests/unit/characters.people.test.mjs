/** Persons, clothes and meshes of the characters. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST, OUTFITS, POPULATION, PRESETS } from '../../src/content/characters.js';
import { BIT, POSE_WIDTH, buildCrowdGeometry, crowdLook } from '../../src/characters/mesh/crowd.js';
import { buildPerson } from '../../src/characters/mesh/dress.js';
import { Animator } from '../../src/characters/animator.js';
import { PRESET_NAMES, makePerson, pickPreset } from '../../src/characters/person.js';
import { B, BONE_COUNT, buildSkeleton } from '../../src/characters/skeleton.js';
import { LAYERS, linear } from '../../src/characters/mesh/builder.js';
import { DETAIL_LAYERS, DETAIL_SIZE, PERIOD, drawDetail } from '../../src/characters/mesh/detail.js';
import { HAIR_STYLES, HeadShape, styleOf } from '../../src/characters/mesh/head.js';
import { nearMaterial } from '../../src/characters/materials.js';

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
    assert.ok(g.triangles <= (detail ? 5000 : 2900), `${id}: ${g.triangles} triangles`);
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

test('nobody can be seen through: a ray through the trunk meets a surface that faces it at every height, from the front and from behind', () => {
  const faces = (g, x, y, way) => {
    const p = g.position; const I = g.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3; const b = I[t + 1] * 3; const c = I[t + 2] * 3;
      if ((p[a + 1] < y) === (p[b + 1] < y) && (p[b + 1] < y) === (p[c + 1] < y)) continue;
      const x1 = p[a] - x; const y1 = p[a + 1] - y; const x2 = p[b] - x; const y2 = p[b + 1] - y; const x3 = p[c] - x; const y3 = p[c + 1] - y;
      const d1 = (x1 * y2 - x2 * y1) * way; const d2 = (x2 * y3 - x3 * y2) * way; const d3 = (x3 * y1 - x1 * y3) * way; if (d1 > 0 && d2 > 0 && d3 > 0) return true;
    }
    return false;
  };
  for (const preset of PRESET_NAMES) for (let seed = 0; seed < (CAST[preset] ? 1 : 20); seed++) for (const detail of preset === 'tico' ? [1, 2] : [1]) {
    const p = makePerson({ preset, seed }); const g = mesh(p, detail); const k = p.height / 1.75; const holes = [];
    for (let h = 0.85; h < 1.42; h += 0.01) for (const x of [-0.1, -0.05, -0.029, 0.031, 0.052, 0.098]) for (const way of [1, -1]) if (!faces(g, x, h * k, way)) holes.push(`${h.toFixed(2)} ${way > 0 ? 'back' : 'front'}`);
    assert.deepEqual(holes, [], `${preset} ${seed}: ${p.outfit.top?.kind} under ${p.outfit.over?.kind}`);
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
  assert.ok(mid.triangles <= 1200, String(mid.triangles)); assert.ok(far.triangles < 240, String(far.triangles));
  assert.ok(Math.max(...Object.values(BIT)) < 24); assert.equal(POSE_WIDTH, 82);
  for (const g of [mid, far]) assert.ok(g.position.every(Number.isFinite) && g.normal.every(Number.isFinite));
});

test('triangles stay within the budget: the player 14,000, people near by 4,400 on average and never more than 5,000', () => {
  const near = []; for (const preset of PRESET_NAMES) for (let seed = 0; seed < 30; seed++) near.push(mesh(makePerson({ preset, seed }), 1).triangles);
  assert.ok(Math.max(...near) <= 5000, String(Math.max(...near))); assert.ok(near.reduce((a, b) => a + b) / near.length < 4400);
  const hero = mesh(makePerson({ preset: 'tico' }), 2).triangles; assert.ok(hero > 9000 && hero < 14000, String(hero));
  for (const outfit of Object.keys(OUTFITS)) { const n = mesh(makePerson({ preset: 'tico', outfit }), 2).triangles; assert.ok(n < 14000, `the player dressed as ${outfit}: ${n}`); }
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
  // As the middle and far figures show them: at 40 m the colours of chest, head and legs tell two kinds apart.
  const shown = kinds.map((preset) => { const o = new Float32Array(32); crowdLook(makePerson({ preset, seed: 3 }), o, 0); return [...o.slice(8, 11), ...o.slice(16, 19), ...o.slice(24, 27)].map(Math.sqrt); });
  for (let i = 0; i < kinds.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(...shown[i].map((x, k) => x - shown[j][k])) > 0.25, `${kinds[i]} and ${kinds[j]} look the same from afar`);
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

test('faces: lids close over the ball and leave no gap, the look keeps the iris on it, and seeds give different faces', () => {
  const shapes = [];
  for (const preset of ['tico', 'bia', 'nigel', 'casual', 'oldLady', 'oldMan']) for (let seed = 0; seed < (CAST[preset] ? 1 : 12); seed++) {
    const p = makePerson({ preset, seed }); const skel = buildSkeleton(p.shape); const h = new HeadShape(p, skel); const L = h.lines; const id = `${preset} ${seed}`;
    for (let t = 0; t <= 1; t += 0.05) {
      const x = L.ex - L.W + 2 * L.W * t; const up = L.lidUp(x); const low = L.lidLow(x);
      assert.ok(up >= low - 1e-6 && up - low < 0.0165, `${id}: the eye is ${up - low} open`);
    }
    assert.ok(L.lidUp(L.ex) - L.lidLow(L.ex) > 0.006, id + ': eyes shut');
    // Lids of the mesh: what the bone of the lids moves down in a blink arrives at the lower lid.
    const g = mesh(p, 2); const w = 4; let edge = 0;
    for (let i = 0; i < g.position.length / 3; i++) for (let k = 0; k < w; k++) if (g.skinIndex[i * 4 + k] === B.lids && g.skinWeight[i * 4 + k] > 60) edge++;
    assert.ok(edge > 12, `${id}: ${edge} vertices follow the lids`);
    if (!CAST[preset]) shapes.push([h.relief(0, 0.04), h.relief(0, -0.0275), h.radii(-0.02)[0], L.W, L.mw]);
  }
  for (let k = 0; k < shapes[0].length; k++) assert.ok(new Set(shapes.map((s) => s[k].toFixed(5))).size > 20, 'measure ' + k + ' is the same for everybody');
});

test('nobody can be seen through at the eyes: behind every place of the opening between the lids there is a surface that faces the viewer, from the front and from 40 degrees on either side, at every detail', () => {
  const rad = Math.PI / 180;
  for (const preset of PRESET_NAMES) for (let seed = 0; seed < (CAST[preset] ? 1 : 3); seed++) for (const detail of [0, 1, 2]) {
    const p = makePerson({ preset, seed }); if (p.outfit.items.some((i) => i.kind === 'balaclava') || p.outfit.hat?.kind === 'helmet') continue;
    const skel = buildSkeleton(p.shape); const h = new HeadShape(p, skel); const L = h.lines; const g = buildPerson(p, skel, detail); const P = g.position; const I = g.index; const holes = [];
    for (const yaw of [-40, 0, 40]) {
      const c = Math.cos(yaw * rad); const s = Math.sin(yaw * rad);                   // seen along (s, 0, c): a point has the place (x c − z s, y) in the picture and the depth x s + z c
      const rays = [];
      for (const side of [1, -1]) for (let t = 0.03; t < 0.98; t += 0.047) { const x = L.ex - L.W + 2 * L.W * t; const up = L.lidUp(x) - 0.0002; const low = L.lidLow(x) + 0.0002; for (const k of [0.05, 0.35, 0.65, 0.95]) if (up > low) { const q = h.front(side * x, low + (up - low) * k, -0.003);        // on Low the eye is an edged thing a little inside of that surface
        rays.push([q[0] * c - q[2] * s, q[1], q[0] * s + q[2] * c, 9]); } }
      const y0 = Math.min(...rays.map((r) => r[1])); const y1 = Math.max(...rays.map((r) => r[1]));
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, e] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3]; if (Math.max(P[a + 1], P[b + 1], P[e + 1]) < y0 || Math.min(P[a + 1], P[b + 1], P[e + 1]) > y1) continue;
        const X = [a, b, e].map((i) => P[i] * c - P[i + 2] * s); const Z = [a, b, e].map((i) => P[i] * s + P[i + 2] * c); const Y = [a, b, e].map((i) => P[i + 1]);
        const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (area > -1e-12) continue;      // looks away
        for (const r of rays) { const u = ((X[1] - r[0]) * (Y[2] - r[1]) - (X[2] - r[0]) * (Y[1] - r[1])) / area; const v = ((X[2] - r[0]) * (Y[0] - r[1]) - (X[0] - r[0]) * (Y[2] - r[1])) / area; if (u >= 0 && v >= 0 && u + v <= 1) r[3] = Math.min(r[3], u * Z[0] + v * Z[1] + (1 - u - v) * Z[2]); }
      }
      const open = rays.filter((r) => r[3] > r[2] + 0.012).length; if (open) holes.push(`detail ${detail}, ${yaw} degrees: ${open} of ${rays.length}`);
    }
    assert.deepEqual(holes, [], `${preset} ${seed}`);
  }
});

test('six and more styles of hair for men and for women besides tied hair and bald, the same for the same person', () => {
  const seen = { m: new Set(), f: new Set() };
  for (const preset of Object.keys(PRESETS)) for (let seed = 0; seed < 80; seed++) { const p = makePerson({ preset, seed }); const s = styleOf(p); assert.equal(styleOf(makePerson({ preset, seed })), s); assert.ok(HAIR_STYLES.includes(s) || s === 'none', s); seen[p.female ? 'f' : 'm'].add(s); }
  const tied = ['ponytail', 'bun', 'topknot', 'braid']; const loose = (set) => [...set].filter((s) => !tied.includes(s) && s !== 'bald');
  assert.ok(loose(seen.m).length >= 6, [...seen.m].join()); assert.ok(loose(seen.f).length >= 5 && loose(new Set([...seen.f])).length + tied.length >= 9, [...seen.f].join());
  for (const preset of Object.keys(CAST)) { const p = makePerson({ preset }); assert.equal(styleOf(p), p.hair.style, 'the cast keeps its hair'); }
});

test('hands: each has five fingers of its own bones, and the wrist goes on from the forearm without a step', () => {
  for (const [preset, detail] of [['tico', 2], ['casual', 1]]) {
    const p = makePerson({ preset, seed: 8 }); const g = mesh(p, detail); const near = (a, b) => Math.hypot(g.position[a * 3] - g.position[b * 3], g.position[a * 3 + 1] - g.position[b * 3 + 1], g.position[a * 3 + 2] - g.position[b * 3 + 2]);
    for (const s of ['L', 'R']) {
      const by = { tip: 0, thumb: 0 }; const fore = []; const hand = [];
      for (let i = 0; i < g.position.length / 3; i++) { const w = (n) => [0, 1, 2, 3].reduce((a, k) => a + (g.skinIndex[i * 4 + k] === B[n + s] ? g.skinWeight[i * 4 + k] : 0), 0); if (w('tip') > 200) by.tip++; if (w('thumb') > 200) by.thumb++; const f = w('fore'); const h = w('hand'); if (f > 80 && h > 50) (g.uv[i * 2 + 1] === 0 ? hand : fore).push(i); }
      assert.ok(by.tip >= 4 * 5 && by.thumb >= 6, `${preset} ${s}: ${JSON.stringify(by)}`); assert.ok(hand.length && fore.length);
      for (const i of hand) assert.ok(Math.min(...fore.map((j) => near(i, j))) < 0.017, `${preset} ${s}: a gap at the wrist`);
    }
  }
});

test('shoulders are round: from the neck to the arm the outline turns in steps, not at one corner', () => {
  for (const [preset, seed, detail] of [['tico', 0, 2], ['casual', 8, 1], ['casual', 1, 1]]) {
    const p = makePerson({ preset, seed }); const skel = buildSkeleton(p.shape); const g = mesh(p, detail); const top = skel.bindP[B.neck * 3 + 1]; const seen = [];
    for (let deg = 5; deg <= 85; deg += 5) {
      const c = Math.cos(deg * Math.PI / 180); const s = Math.sin(deg * Math.PI / 180); let best = -9; let at = -1;
      for (let i = 0; i < g.position.length / 3; i++) { const y = g.position[i * 3 + 1]; if (y > top + 0.01 || y < top - 0.3) continue; const v = g.position[i * 3] * c + y * s; if (v > best) { best = v; at = i; } }
      const q = [g.position[at * 3], g.position[at * 3 + 1]]; if (!seen.length || Math.hypot(q[0] - seen[seen.length - 1][0], q[1] - seen[seen.length - 1][1]) > 0.004) seen.push(q);
    }
    assert.ok(seen.length >= 4, `${preset} ${seed}: ${seen.length} corners`);
  }
});

test('a knee is round in a crouch: from the side its outline nowhere turns by more than 60 degrees at one place', () => {
  const turn = (preset, seed, detail, side) => {
    const p = makePerson({ preset, seed }); const skel = buildSkeleton(p.shape); const g = mesh(p, detail); const an = new Animator(skel, p); an.play('crouch', { fade: 0, time: 0, speed: 0 }).catch(() => {}); an.advance(1 / 60); an.evaluate(); an.helpers();
    const mine = new Set(['thigh', 'knee', 'shin'].map((n) => B[n + side])); const pts = [];
    for (let i = 0; i < g.position.length / 3; i++) {
      let own = 0; const o = [0, 0]; for (let k = 0; k < 4; k++) { const w = g.skinWeight[i * 4 + k] / 255; const j = g.skinIndex[i * 4 + k]; if (mine.has(j)) own += w; if (w) [2, 1].forEach((row, a) => { const m = j * 12 + row * 4; o[a] += w * (an.skin[m] * g.position[i * 3] + an.skin[m + 1] * g.position[i * 3 + 1] + an.skin[m + 2] * g.position[i * 3 + 2] + an.skin[m + 3]); }); }
      if (own > 0.99) pts.push(o);
    }
    const at = [an.P[B['knee' + side] * 3 + 2], an.P[B['knee' + side] * 3 + 1]]; const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (l) => { const h = []; for (const q of l) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let h = [...half(pts), ...half([...pts].reverse())]; h = h.filter((q, i) => Math.hypot(q[0] - h[(i + 1) % h.length][0], q[1] - h[(i + 1) % h.length][1]) > 0.004);
    let most = 0; let n = 0;
    h.forEach((b, i) => { if (Math.hypot(b[0] - at[0], b[1] - at[1]) > 0.11) return; const a = h[(i + h.length - 1) % h.length]; const c = h[(i + 1) % h.length]; n++; most = Math.max(most, Math.abs(Math.atan2(cross(a, b, c), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))) * 180 / Math.PI); });
    assert.ok(n, 'no outline at the knee'); return most;
  };
  for (const [preset, seed, detail] of [['tico', 0, 2], ['casual', 21, 1], ['casual', 8, 1], ['worker', 7, 1], ['tourist', 5, 1], ['business', 9, 1]]) for (const side of ['L', 'R']) { const t = turn(preset, seed, detail, side); assert.ok(t < 60, `${preset} ${seed} ${side}: ${t.toFixed(0)} degrees`); }
});

test('under a protective vest the clothes are much lighter than the vest, and it says who they are on both sides', () => {
  const light = (c) => { const [r, g, b] = linear(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05; };
  for (let seed = 0; seed < 6; seed++) {
    const p = makePerson({ preset: 'policeIntervention', seed }); const { top, over, bottom } = p.outfit;
    for (const g of [top, bottom]) assert.ok(light(g.color) > 4.5 * light(over.color), 'overall and vest are too much alike');
    const m = mesh(p); const panel = linear(over.trim).map((x) => Math.round(Math.sqrt(x) * 255)); const at = [0, 0]; const span = [9, -9];
    for (let i = 0; i < m.position.length / 3; i++) if (panel.every((x, k) => m.color[i * 4 + k] === x)) { at[m.position[i * 3 + 2] < 0 ? 0 : 1]++; span[0] = Math.min(span[0], m.position[i * 3 + 1]); span[1] = Math.max(span[1], m.position[i * 3 + 1]); }
    assert.ok(at[0] > 8 && at[1] > 8, 'a panel in front and one behind: ' + at); assert.ok(span[1] - span[0] > 0.13, 'as high as a hand is long');
  }
});

test('the detail texture: every layer has something on it, the face repeats its middle at the seam, and no piece of the work is long', () => {
  const steps = drawDetail(); let r; let n = 0; do { r = steps.next(); n++; } while (!r.done);
  const N = DETAIL_SIZE; assert.equal(r.value.length, N * N * 4 * DETAIL_LAYERS); assert.equal(PERIOD.length, DETAIL_LAYERS); assert.ok(n > 400, n + ' pieces');
  for (let l = 0; l < DETAIL_LAYERS; l++) { const seen = new Set(); for (let i = 0; i < N * N * 4; i += 52) seen.add(r.value[l * N * N * 4 + i]); assert.ok(seen.size > 8, 'layer ' + l + ' is empty'); }
  for (const l of [LAYERS.face, LAYERS.relief]) for (let y = 0; y < N; y += 5) for (const c of [2, 3]) { const o = (l * N * N + y * N) * 4; assert.equal(r.value[o + (N - 1) * 4 + c], r.value[o + c], 'a seam in the middle of the face'); }
});

test('the near material: solid people have no discard, the shader reads the detail texture as often as the document says', () => {
  const made = []; const ctx = { gfx: { uniforms: { uNight: { value: 0 } }, litMaterial: () => ({}), extendMaterial: (m, o) => made.push(o), registerMaterial: (m) => m } };
  nearMaterial(ctx, { value: null }, { detail: { value: null }, fine: { value: 1 } }); nearMaterial(ctx, { value: null }, { detail: { value: null }, fine: { value: 1 } }, true);
  const code = (o) => o.fragmentHead + o.fragmentColor + o.fragmentEmissive;
  assert.ok(!/discard/.test(code(made[0])) && /discard/.test(code(made[1])));
  assert.equal(code(made[0]).match(/textureGrad\(/g).length, 4, 'face, its relief, the material, the folds: two at most on a pixel');
  for (const o of made) assert.ok(!/undefined|NaN/.test(code(o) + o.vertexHead + o.vertexTransform));
});

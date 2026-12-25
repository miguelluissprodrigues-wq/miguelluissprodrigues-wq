/** Liveries, the pace of the reflection cube, scratches where a dent is, a bumper that comes off, the tiers' reads. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, Scene } from 'three';
import { VEHICLES } from '../../src/content/vehicles.js';
import { hingesOf } from '../../src/vehicles/visual/doors.js';
import { boundsOf } from '../../src/vehicles/visual/bounds.js';
import { applyDent, dropPart } from '../../src/vehicles/visual/damage.js';
import { LIVERIES } from '../../src/vehicles/visual/designs.js';
import { LAMP, MAT, TAG } from '../../src/vehicles/visual/mesh.js';
import { buildModel, entryOf, modelName } from '../../src/vehicles/visual/models.js';
import { cutOut } from '../../src/vehicles/visual/shed.js';
import { StreetCube } from '../../src/vehicles/visual/street.js';
import { FRAGMENT_COLOR, FRAGMENT_HEAD, reflection } from '../../src/vehicles/visual/surfaces.js';

for (const [livery, types] of Object.entries(LIVERIES)) {
  for (const id of types) {
    test(`${id} as ${livery}: blue lamps on both sides, inside its bounds and the budget`, () => {
      const name = modelName(id, livery);
      assert.equal(entryOf(name), VEHICLES[id]);
      for (const [level, most] of [['hero', 60000], ['near', 16000], ['mid', 4500], ['far', 800]]) {
        const m = buildModel(name, level);
        assert.ok(m.main / 3 <= most, `${level}: ${m.main / 3} triangles`);
        const lamps = new Set();
        for (let i = 0; i < m.mat.length; i += 4) if (m.mat[i] === MAT.lens) lamps.add(m.mat[i + 1]);
        if (livery === 'police' || level !== 'far') assert.ok(lamps.has(LAMP.sirenL) && lamps.has(LAMP.sirenR), level);
      }
      const { bounds } = buildModel(name, 'near'); const [lo, hi] = boundsOf(name);
      for (let a = 0; a < 3; a++) assert.ok(bounds[0][a] > lo[a] - 0.02 && bounds[1][a] < hi[a] + 0.14, `${bounds} in ${lo} ${hi}`);
    });
  }
}

test('the lamps of an unmarked car are black until they burn', () => {
  const m = buildModel('sedan_a:unmarked', 'near'); let seen = 0;
  for (let i = 0; i < m.mat.length; i += 4) if (m.mat[i + 1] === LAMP.sirenL || m.mat[i + 1] === LAMP.sirenR) { seen++; assert.ok(Math.max(m.col[i], m.col[i + 1], m.col[i + 2]) < 20); }
  assert.ok(seen > 20);
});

test('a livery that a type does not have is refused', () => {
  for (const [id, livery] of [['city_a', 'police'], ['sedan_a', 'nope'], ['sedan_a', 'constructor'], ['nope', 'police']]) assert.throws(() => modelName(id, livery), RangeError);
  assert.equal(modelName('sedan_a', null), 'sedan_a');
});

test('the reflection cube: at most two faces a frame, after a jump too; the made-up street until it is complete', () => {
  const scene = new Scene(); const hidden = new Object3D(); hidden.name = 'traffic'; scene.add(hidden);
  let asked = [];
  const ctx = { scene, renderer: { coordinateSystem: 2000 }, time: { now: 0 }, gfx: { track() {}, untrack() {}, requestSceneRender: (o) => asked.push(o) } };
  const cube = new StreetCube(ctx, 16); const car = new Object3D(); const me = {};
  const on = () => cube.uniforms.uVehCubeOn.value;
  const places = () => cube.uniforms.uVehCubeAt.value.map((v) => v.toArray());
  const frame = () => {
    const old = places();
    asked = []; ctx.time.now += 1 / 60; cube.follow(me, car);
    assert.deepEqual(places(), old, 'the picture of this frame still finds the old faces where they were drawn');
    for (const o of asked) { o.before(); assert.equal(hidden.visible, false); o.after(); assert.equal(hidden.visible, true); }
    for (const o of asked) assert.ok(cube.uniforms.uVehCubeAt.value[o.face].distanceTo(car.position) < 1, 'and the next one the new faces');
    assert.ok(asked.length <= 2, `${asked.length} faces`);
    return asked.map((o) => o.face);
  };
  const first = new Set();
  for (let i = 0; i < 3; i++) { car.position.z -= 0.3; for (const f of frame()) first.add(f); assert.equal(on(), 0); }
  assert.equal(first.size, 6);
  for (let i = 0; i < 30; i++) { car.position.z -= 0.3; assert.equal(frame().length, 1); }
  assert.equal(on(), 1);
  const [face] = frame();
  assert.ok(cube.uniforms.uVehCubeAt.value[face].distanceTo(car.position) < 1, 'a face knows where it was drawn');
  car.position.x += 50;
  frame();
  assert.equal(on(), 0, 'elsewhere the old street is wrong');
  for (let i = 0; i < 40; i++) frame();
  assert.equal(on(), 1);
  let drawn = 0;
  for (let i = 0; i < 120; i++) drawn += frame().length;
  assert.ok(drawn <= 22, `standing: ${drawn} faces in 120 frames`);
  cube.leave(me);
  assert.equal(on(), 0);
});

test('paint is scratched where it was hit, and nowhere else', () => {
  const m = buildModel('hatch_a', 'near');
  const position = new Float32Array(m.position); const normal = new Int16Array(m.normal); const extra = new Float32Array(m.extra);
  for (let i = 0; i < m.mat.length / 4; i++) if (m.mat[4 * i] < 2 && !m.mat[4 * i + 2]) assert.equal(extra[3 * i + 2], 0);
  applyDent(position, normal, m.position, m.mat, { x: 0.85, y: 0.6, z: 0.2, dx: -1, dy: 0, dz: 0, amount: 0.2 }, extra);
  let hit = 0;
  for (let i = 0; i < m.mat.length / 4; i++) {
    if (extra[3 * i + 2] === m.extra[3 * i + 2]) continue;
    hit++;
    assert.ok(m.mat[4 * i] < 2 && extra[3 * i + 2] > 0 && extra[3 * i + 2] <= 1);
    assert.ok(Math.hypot(m.position[3 * i] - 0.85, m.position[3 * i + 1] - 0.6, m.position[3 * i + 2] - 0.2) < 0.8);
  }
  assert.ok(hit > 40);
});

test('a bumper comes off as one piece and leaves nothing behind', () => {
  const m = { ...buildModel('sedan_a', 'near') };
  const { geometry, half } = cutOut(m, m.position, TAG.bumperF);
  assert.ok(geometry.index.count > 300 && half > 0.1 && half < 0.35);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  assert.ok(Math.abs(min.x + max.x) < 1e-4 && Math.abs(min.z + max.z) < 1e-4 && max.x - min.x > 1.6);
  assert.equal(cutOut(m, m.position, 99), null);
  const position = new Float32Array(m.position);
  dropPart(position, m.tags, TAG.bumperF);
  for (let i = 0; i < m.tags.length; i++) if (m.tags[i] === TAG.bumperF) assert.deepEqual([...position.slice(3 * i, 3 * i + 3)], [0, 0.5, 0]); else assert.equal(position[3 * i], m.position[3 * i]);
});

test('paint reads the sky once for the lacquer and once for the metal, and only on the rich tiers', () => {
  const body = (name) => { const a = FRAGMENT_HEAD.indexOf(`vec3 ${name}(`); return FRAGMENT_HEAD.slice(a, FRAGMENT_HEAD.indexOf('\n}\n', a)); };
  const reads = (s) => (s.match(/\btexture\w*\(/g) ?? []).length;
  assert.equal(reads(body('vehHaze')), 1);
  assert.equal(reads(body('vehStreet')), 2, 'the cube of the followed car, or the sky');
  assert.equal(reads(FRAGMENT_COLOR), 0, 'lettering reads through vehWord and vehPlate alone');
  const light = reflection(0.4, '');
  assert.equal(reads(light), 0);
  assert.ok(/uVehRich > 0\.5 && vehMetal > 0\.05\) radiance = vehHaze/.test(light));
});

test('front doors: a part of its own that is whole, with a hinge at its front edge and something behind it', () => {
  for (const id of ['city_a', 'hatch_a', 'sedan_a', 'coupe_a', 'super_a', 'suv_a', 'van_a', 'pickup_a', 'classic_a']) for (const level of ['mid', 'near', 'hero']) {
    const m = buildModel(id, level); const h = hingesOf(id); const lo = {}; const hi = {}; let n = 0; let glass = 0;
    for (let i = 0; i < m.main; i += 3) {
      const tags = [0, 1, 2].map((k) => m.tags[m.index[i + k]]); if (!tags.some((t) => t === TAG.doorL || t === TAG.doorR)) continue;
      assert.ok(tags[0] === tags[1] && tags[1] === tags[2], 'a triangle belongs to one part'); n++; if (m.mat[4 * m.index[i]] === MAT.glass) glass++;
      for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const v = m.position[3 * m.index[i + k] + a]; const o = tags[0] === TAG.doorL ? lo : hi; o[a] ??= [9, -9]; o[a][0] = Math.min(o[a][0], v); o[a][1] = Math.max(o[a][1], v); }
    }
    assert.ok(n > 20 && (glass > 0 || id === 'classic_a'), `${id} ${level}: ${n} triangles, ${glass} of glass`);
    assert.ok(lo[0][1] < -0.4 && hi[0][0] > 0.4, 'each on its side'); assert.ok(hi[2][1] - hi[2][0] > 0.8 && hi[2][1] - hi[2][0] < 1.6, `${id} ${level}: ${hi[2]}`); assert.ok(hi[1][0] < 0.62 && hi[1][1] > 0.75, `${id} ${level}: from ${hi[1]}`);
    assert.ok(Math.abs(h[1].z - hi[2][0]) < 0.22 && h[1].x > 0.5 && h[-1].x === -h[1].x, `${id} ${level}: hinge ${JSON.stringify(h[1])}, door from ${hi[2][0]}`);
  }
  assert.equal(hingesOf('moto_a'), null); assert.equal(hingesOf('bus_a'), null);
});

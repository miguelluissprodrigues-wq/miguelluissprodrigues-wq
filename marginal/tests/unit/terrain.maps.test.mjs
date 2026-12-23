/** Surface-map arithmetic and the class table. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FAMILIES, FAMILY_ORDER, ID_GUTTER, ID_SIZE, LEVEL, Pool, codeExpression, familyTable, fillIds, idCentre, mapSize, packCode, packGround,
  ringCapacity, spread, toTexel,
} from '../../src/world/terrain/maps.js';
import { DETAIL, LOOKS, STRIDE, classUniforms, hasLook, meanColour } from '../../src/world/terrain/looks.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();
const table = familyTable(world);
/** The decoder of the shader: its own source text, which is JavaScript too. */
const decode = FAMILY_ORDER.map((_, f) => new Function('byte', `return ${codeExpression(f, 'byte')};`));
const unpackCodes = (byte) => decode.map((d) => d(byte));

test('every surface class has a look and the family the data gives it', () => {
  const { surface } = world.classes;
  assert.deepEqual(Object.keys(LOOKS).sort(), surface.map((c) => c.name).sort());
  const index = { road: 0, hardscape: 1, water: 2, sand: 3, natural: -1 };
  for (const c of surface) assert.equal(table[c.id].family, index[c.family], c.name);
  const u = classUniforms(surface);
  assert.equal(u.length, 26 * STRIDE * 4);
  for (const c of surface) {
    const o = c.id * STRIDE * 4;
    assert.ok(DETAIL.includes(LOOKS[c.name].detail));
    assert.equal(u[o + 7], DETAIL.indexOf(LOOKS[c.name].detail));
    assert.ok(Math.abs(u[o + 12] * LOOKS[c.name].tile - 1) < 1e-6);
    assert.ok(u.subarray(o, o + 16).every(Number.isFinite));
  }
  assert.throws(() => classUniforms([{ name: 'lava' }]), /no look/);
  for (const name of ['lava', 'toString', 'constructor', '__proto__', '', undefined]) {
    assert.equal(hasLook(name), false);
    assert.throws(() => meanColour(name), RangeError);
  }
  assert.throws(() => classUniforms([{ name: 'toString' }]), /no look/);
});

test('codes survive packing; natural ids leave room for the family', () => {
  for (let r = 0; r < 4; r++) for (let h = 0; h < 6; h++) for (let w = 0; w < 2; w++) for (let s = 0; s < 3; s++) {
    const byte = [r, h, w, s].reduce((sum, code, f) => sum + packCode(f, code), 0);          // sum: the bits do not overlap
    assert.ok(byte < 256);
    assert.deepEqual(unpackCodes(byte), [r, h, w, s]);
  }
  for (const f of FAMILY_ORDER) FAMILIES[f].forEach((name, k) => assert.equal(table[world.ids.surface[name]].code, k));
  for (const f of [-1, 0, 1, 2, 3]) {
    const g = packGround(25, f);
    assert.deepEqual([g & 31, g >> 5], [25, f + 1]);
    assert.ok(g < 256);
  }
  for (const [a, b] of [['asphalt', 'cobble'], ['asphalt', 'parking'], ['pavement', 'plaza'], ['pavement', 'concrete'], ['concrete', 'ballast']]) {
    assert.ok(Math.abs(LEVEL[a] - LEVEL[b]) > 0.1, `${a} and ${b} can be told apart`);
  }
});

test('texel arithmetic', () => {
  assert.equal(toTexel(-4, 0, 250, 4, 1024), 0);
  assert.equal(toTexel(254, 0, 250, 4, 1024), 1024);
  assert.equal(toTexel(125, 0, 250, 4, 512), 256);
  assert.equal(idCentre(ID_GUTTER, 250), 0.5);
  assert.equal(idCentre(ID_SIZE - ID_GUTTER - 1, 250), 249.5);
  assert.equal(idCentre(ID_GUTTER + 1, 500), 3);
  assert.equal(idCentre(0, 250), -2.5);
  assert.deepEqual([99, 100, 101].map((d) => mapSize(d, 100)), [1024, 1024, 512]);
});

test('ring capacities hold for any focus', () => {
  for (const [cell, radius, inner] of [[250, 170, 0], [250, 390, 150], [500, 1140, 0], [250, 540, 150]]) {
    const cap = ringCapacity(cell, radius, inner);
    for (let k = 0; k < 400; k++) {
      const x = ((k * 0.618034) % 1) * cell;
      const z = ((k * 0.414214) % 1) * cell;
      let all = 0;
      let outer = 0;
      for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
        const d = Math.hypot(Math.max(i * cell - x, x - (i + 1) * cell, 0), Math.max(j * cell - z, z - (j + 1) * cell, 0));
        if (d <= radius) all++;
        if (d <= radius && d > inner) outer++;
      }
      assert.ok(all <= cap.all && outer <= cap.outer, `${cell}/${radius}: ${all} > ${cap.all} or ${outer} > ${cap.outer}`);
    }
  }
});

test('pool', () => {
  const p = new Pool(2);
  assert.deepEqual([p.take(), p.take(), p.take(), p.used], [0, 1, -1, 2]);
  p.give(-1);
  p.give(1);
  assert.deepEqual([p.used, p.take()], [1, 1]);
});

test('spread fills unknown cells from the nearest known one', () => {
  const n = 16;
  const value = new Uint8Array(n * n);
  const dist = new Uint8Array(n * n).fill(255);
  const set = (i, j, v) => { value[i + j * n] = v; dist[i + j * n] = 0; };
  set(2, 2, 7);
  set(13, 12, 9);
  spread(value, dist, n);
  assert.equal(value[0], 7);
  assert.equal(value[4 + 3 * n], 7);
  assert.equal(value[15 + 15 * n], 9);
  assert.equal(value[13 + 11 * n], 9);
});

test('id layers give the class of world.surfaceAt', async () => {
  await world.loadTile(0, 1);
  const tile = { ix: 0, iz: 1, x0: -400, z0: -100 };
  for (const [x0, z0, span] of [[-400, -100, 250], [-150, 150, 250], [-400, -100, 500]]) {
    const out = new Uint8Array(2 * ID_SIZE * ID_SIZE);
    for (const _ of fillIds(world, tile, x0, z0, span, table, out)) { /* run to the end */ }
    const cell = span / (ID_SIZE - 2 * ID_GUTTER);
    for (let k = 0; k < 4000; k++) {
      const i = ID_GUTTER + ((k * 7919) % (ID_SIZE - 2 * ID_GUTTER));
      const j = ID_GUTTER + ((k * 104729) % (ID_SIZE - 2 * ID_GUTTER));
      const id = world.surfaceAt(x0 + (i - ID_GUTTER + 0.5) * cell, z0 + (j - ID_GUTTER + 0.5) * cell);
      const p = 2 * (i + j * ID_SIZE);
      const { family, code } = table[id];
      assert.equal(out[p + 1] >> 5, family + 1);
      if (family < 0) assert.equal(out[p + 1] & 31, id);
      else assert.equal(unpackCodes(out[p])[family], code);
    }
  }
});

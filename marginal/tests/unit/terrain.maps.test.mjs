/** Surface-map arithmetic and the class table. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FAMILIES, FAMILY_ORDER, ID_GUTTER, ID_SIZE, LEVEL, Pool, codeExpression, familyTable, fillIds, idCentre, mapSize, naturalCodes, packCode, packGround,
  packSides,
  ringCapacity, spread, toTexel,
} from '../../src/world/terrain/maps.js';
import { Color, DataUtils } from 'three';
import { LAYERS, layout } from '../../src/gfx/matlib/layers.js';
import { CALM, Facts, PLAZA, PLAZA_YARD, hollows, packStyle, patternPlaces, toAngle } from '../../src/world/terrain/facts.js';
import { drapeDecal, placeDecals } from '../../src/world/terrain/decals.js';
import { LOOKS, STRIDE, classUniforms, detailMeans, flatColours, hasLook, meanColour } from '../../src/world/terrain/looks.js';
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
  const { index: number } = layout(false);
  const layer = (name) => number[name];
  const u = classUniforms(surface, layer);
  assert.equal(u.length, 26 * STRIDE * 4);
  /** What the shader's `unpackHalf2x16` makes of it. */
  const unpack = (packed) => Array.from(packed).flatMap((v) => [DataUtils.fromHalfFloat(v & 0xffff), DataUtils.fromHalfFloat(v >>> 16)]);
  const near = (got, want, what) => assert.ok(Math.abs(got - want) <= want * 2 ** -11 + 1e-7, `${what}: ${got} instead of ${want}`);
  const values = unpack(u);
  const means = detailMeans(surface);
  assert.equal(means.length, 4 * Math.ceil(surface.length / 4), 'whole rows');
  const mean = unpack(means);
  for (const c of surface) {
    const k = LOOKS[c.name];
    const v = values.slice(c.id * 16, c.id * 16 + 16);
    assert.ok(k.detail in number, k.detail);
    // Layer and tile come through exactly: a tile that is off by a thousandth is metres off at the end of the world.
    assert.equal(v[7], number[k.detail]);
    assert.equal(v[12], Math.round(100 * k.tile));
    const want = [...new Color(k.a).toArray(), k.rough, ...new Color(k.b).toArray(), v[7], ...new Color(k.c).toArray(), k.accent, v[12], k.contrast, k.bump, k.soak];
    want.forEach((w, i) => near(v[i], w, `${c.name} ${i}`));
    LAYERS.find((l) => l.name === k.detail).mean.forEach((w, i) => near(mean[2 * c.id + i], w, `${c.name} mean ${i}`));
  }
  const flat = flatColours(surface);
  for (const c of surface) assert.equal(flat[c.id], new Color(c.color).getHex());
  assert.throws(() => classUniforms([{ name: 'lava' }], layer), /no look/);
  for (const name of ['lava', 'toString', 'constructor', '__proto__', '', undefined]) {
    assert.equal(hasLook(name), false);
    assert.throws(() => meanColour(name), RangeError);
  }
  assert.throws(() => classUniforms([{ name: 'toString' }], layer), /no look/);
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
  const tile = { ix: 0, iz: 1, x0: -400, z0: -100, data: world.getTile(0, 1) };
  for (const [x0, z0, span] of [[-400, -100, 250], [-150, 150, 250], [-400, -100, 500]]) {
    const out = new Uint8Array(4 * ID_SIZE * ID_SIZE);
    for (const _ of fillIds(world, tile, x0, z0, span, table, out, new Facts(ID_SIZE), [])) { /* run to the end */ }
    const cell = span / (ID_SIZE - 2 * ID_GUTTER);
    for (let k = 0; k < 4000; k++) {
      const i = ID_GUTTER + ((k * 7919) % (ID_SIZE - 2 * ID_GUTTER));
      const j = ID_GUTTER + ((k * 104729) % (ID_SIZE - 2 * ID_GUTTER));
      const id = world.surfaceAt(x0 + (i - ID_GUTTER + 0.5) * cell, z0 + (j - ID_GUTTER + 0.5) * cell);
      const p = 4 * (i + j * ID_SIZE);
      const { family, code } = table[id];
      assert.equal(out[p + 1] >> 5, family + 1);
      if (family < 0) assert.equal(out[p + 1] & 31, id);
      else assert.equal(unpackCodes(out[p])[family], code);
    }
  }
});

test('a cell knows what lies beside it: the shader finds both sides of a border in one read', async () => {
  const { code, classes } = naturalCodes(world);
  for (const c of world.classes.surface) if (table[c.id].family < 0) assert.equal(classes[code[c.id]], c.id, c.name);
  const sides = new Set();
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (sx || sz) {
    const k = packSides(sx, sz);
    const d = k > 3 ? k + 1 : k;                    // as in shader.js
    assert.deepEqual([(d % 3) - 1, Math.floor(d / 3) - 1], [sx, sz]);
    sides.add(k);
  }
  assert.equal(sides.size, 8);
  assert.equal(Math.max(...sides), 7);

  const data = await world.loadTile(0, 1);
  const tile = { ix: 0, iz: 1, x0: -400, z0: -100, data };
  const out = new Uint8Array(4 * ID_SIZE * ID_SIZE);
  const texels = new Uint16Array(ID_SIZE * ID_SIZE);
  const own = (i, j) => {
    const p = 4 * (i + j * ID_SIZE);
    const f = (out[p + 1] >> 5) - 1;
    return f < 0 ? out[p + 1] & 31 : world.ids.surface[FAMILIES[FAMILY_ORDER[f]][unpackCodes(out[p])[f]]];
  };
  let borders = 0;
  let hard = 0;
  let edges = 0;
  for (const [x0, z0] of [[-400, -100], [-150, -100], [-400, 150], [-150, 150]]) {
    for (const _ of fillIds(world, tile, x0, z0, 250, table, out, new Facts(ID_SIZE), patternPlaces(world), texels)) { /* run to the end */ }
    for (let j = 1; j < ID_SIZE - 1; j++) {
      for (let i = 1; i < ID_SIZE - 1; i++) {
        const c = own(i, j);
        const f = table[c].family;
        const p = i + j * ID_SIZE;
        const a = out[4 * p + 3];
        const cross = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => own(i + x, j + z));
        if (f < 0) {
          const others = cross.filter((o) => o !== c && table[o].family < 0);
          assert.equal(classes[a & 15] !== c, others.length > 0);
          if (!others.length) continue;
          borders++;
          assert.equal(a & 128, 0, 'no border in a calm cell');
          const k = (a >> 4) & 7;
          const d = k > 3 ? k + 1 : k;
          const [sx, sz] = [(d % 3) - 1, Math.floor(d / 3) - 1];
          if (sx) assert.equal(own(i + sx, j), classes[a & 15]);
          if (sz) assert.equal(own(i, j + sz), classes[a & 15]);
        } else if (f < 2) {
          const others = cross.filter((o) => o !== c && table[o].family === f);
          const beside = world.ids.surface[FAMILIES[FAMILY_ORDER[f]][a & 7]];
          if (others.length) {
            hard++;
            assert.notEqual(beside, c);
          }
          if (cross.some((o) => table[o].family !== f)) { edges++; assert.ok((texels[p] & 15) > 0, 'edge of the paving'); }
          else if (a & 128) assert.equal(texels[p] & 15, 0);
        }
      }
    }
  }
  assert.ok(borders > 30 && hard > 50 && edges > 500, `${borders} natural borders, ${hard} between roads or pavings, ${edges} edges`);
});

test('a calm cell has one class and one pattern around it, whatever the polygons do', async () => {
  const data = await world.loadTile(0, 1);
  const [x0, z0, span] = [-400, -100, 250];
  const tile = { ix: 0, iz: 1, x0, z0, data };
  const out = new Uint8Array(4 * ID_SIZE * ID_SIZE);
  for (const _ of fillIds(world, tile, x0, z0, span, table, out, new Facts(ID_SIZE), patternPlaces(world))) { /* run to the end */ }
  const s = data.surf;
  /** Class from the polygons themselves: the 1 m grid misses what is narrower. */
  const exact = (x, z) => {
    for (let p = s.count - 1; p >= 0; p--) {
      if (x < s.bbox[4 * p] || z < s.bbox[4 * p + 1] || x > s.bbox[4 * p + 2] || z > s.bbox[4 * p + 3]) continue;
      let inside = false;
      for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
        for (let v = s.vertStart[r], w = s.vertStart[r + 1] - 1; v < s.vertStart[r + 1]; w = v++) {
          const [ax, az, bx, bz] = [s.xz[2 * v], s.xz[2 * v + 1], s.xz[2 * w], s.xz[2 * w + 1]];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
        }
      }
      if (inside) return s.cls[p];
    }
    return world.coverAt(x, z);
  };
  let calm = 0;
  let asked = 0;
  for (let j = CALM; j < ID_SIZE - CALM; j++) {
    for (let i = CALM; i < ID_SIZE - CALM; i++) {
      const p = 4 * (i + j * ID_SIZE);
      if (!(out[p + 3] & 128)) continue;
      calm++;
      for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1]]) {
        const o = p + 4 * (di + dj * ID_SIZE);
        assert.equal(out[o + 1] >> 5, out[p + 1] >> 5, 'family');
        assert.equal(out[o + 2], out[p + 2], 'pattern');
      }
      if ((i * 31 + j * 17) % 5) continue;
      const [x, z] = [x0 + (i - ID_GUTTER) * (span / 250), z0 + (j - ID_GUTTER) * (span / 250)];
      const here = exact(x + 0.5, z + 0.5);
      for (const [dx, dz] of [[0.1, 0.1], [0.9, 0.2], [0.3, 0.9], [-0.4, 0.5], [1.4, 0.5]]) {
        const c = exact(x + dx, z + dz);
        asked++;
        assert.equal(world.classes.surface[c].name, world.classes.surface[here].name, `${x}, ${z}`);
      }
    }
  }
  assert.ok(calm > 8000 && asked > 500, `${calm} calm cells, ${asked} asked`);
});

test('patterns, directions and hollows', () => {
  assert.deepEqual([0, Math.PI / 2, Math.PI, -Math.PI / 4].map(toAngle), [0, 8, 0, 12]);
  assert.equal(packStyle(PLAZA.scales, Math.PI / 2), 5 | (8 << 4));
  for (const p of patternPlaces(world)) assert.ok(p.r > 10 && (p.byte & 15) >= PLAZA.waves && (p.byte & 15) < PLAZA_YARD);
  // A bowl holds water, a dome and a slope do not.
  const land = (f) => ({ gridStep: 5, bounds: { xMin: 0, zMin: 0, xMax: 200, zMax: 200 }, heightAt: f });
  const at = (f) => hollows(land(f), 50, 50, 100)(100, 100);
  assert.ok(at((x, z) => 0.002 * ((x - 100) ** 2 + (z - 100) ** 2)) > 0.8);
  assert.ok(at((x, z) => -0.002 * ((x - 100) ** 2 + (z - 100) ** 2)) < 0.05);
  assert.equal(at((x) => 0.08 * x), 0);
  const flat = at(() => 3);
  assert.ok(flat > 0.3 && flat < 0.5);
});

test('decals lie on the road, in their square, in one plane each, and are the same every time', async () => {
  const data = await world.loadTile(0, 1);
  const tile = { ix: 0, iz: 1, key: '0_1', data };
  const collect = () => {
    const job = placeDecals(world, tile, 1, -150, -100, 250);
    for (;;) { const r = job.next(); if (r.done) return r.value; }
  };
  const list = collect();
  assert.deepEqual(list, collect());
  assert.ok(list.length > 10, `${list.length} decals`);
  for (const d of list) {
    assert.ok(d.x >= -150 && d.x < 100 && d.z >= -100 && d.z < 150);
    if (d.kind === 0) assert.ok(['asphalt', 'parking'].includes(world.classes.surface[world.surfaceAt(d.x, d.z)].name));
    let area = 0;
    drapeDecal(world, d, (part) => {
      const m = part.length / 2;
      let sum = 0;
      for (let i = 0, j = m - 1; i < m; j = i++) sum += part[2 * j] * part[2 * i + 1] - part[2 * i] * part[2 * j + 1];
      area += Math.abs(sum / 2);
      let [cx, cz] = [0, 0];
      for (let i = 0; i < m; i++) { cx += part[2 * i] / m; cz += part[2 * i + 1] / m; }
      const [nx, ny, nz] = world.normalAt(cx, cz);
      for (let i = 0; i < m; i++) {
        const y = world.heightAt(cx, cz) - ((part[2 * i] - cx) * nx + (part[2 * i + 1] - cz) * nz) / ny;
        assert.ok(Math.abs(y - world.heightAt(part[2 * i], part[2 * i + 1])) < 2e-3, 'flat piece');
      }
    });
    assert.ok(Math.abs(area - 4 * d.half * d.wide) < 0.01, 'the pieces make up the whole');
  }
});

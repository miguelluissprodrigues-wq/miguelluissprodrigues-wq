/** Basins of pools and ponds: clipping, holes, levels, walls, water that follows the ground. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { FLOOR, KIND, SURFACE, area2, buildBasins, clipRect, poolLevel } from '../../src/world/ocean/basins.js';
import { quadRect } from '../../src/world/stream.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const POOL = 23;
const WATER = 18;
const finish = (gen) => {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
};
const RECT = { x0: 0, z0: 0, x1: 250, z1: 250 };
const worldOf = (heightAt, cover = 0) => ({
  heightAt, coverAt: () => cover, gridStep: 5, bounds: { xMin: 0, zMin: 0 }, ids: { surface: { pool: POOL, water: WATER, sand: 2, dune: 19 } },
});

/** `surf` section from [class, rings]; outer rings counter-clockwise from above. */
function surfOf(list) {
  const cls = [];
  const ringStart = [0];
  const vertStart = [0];
  const xz = [];
  const bbox = [];
  for (const [c, rings] of list) {
    cls.push(c);
    for (const ring of rings) {
      xz.push(...ring);
      vertStart.push(xz.length / 2);
    }
    ringStart.push(vertStart.length - 1);
    const xs = rings[0].filter((_, i) => i % 2 === 0);
    const zs = rings[0].filter((_, i) => i % 2 === 1);
    bbox.push(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }
  return { count: cls.length, cls: Uint8Array.from(cls), ringStart, vertStart, xz: Float32Array.from(xz), bbox: Float32Array.from(bbox) };
}

/** Area seen from above of triangles, and that each faces up; `use(kind)` picks vertices. */
function areaUp({ position: p, index, kind }, use = () => true, y = null) {
  let area = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.subarray(i, i + 3);
    if (!use(kind[a]) || (y !== null && Math.abs(p[3 * a + 1] - y) > 1e-4)) continue;
    const up = (p[3 * b + 2] - p[3 * a + 2]) * (p[3 * c] - p[3 * a]) - (p[3 * b] - p[3 * a]) * (p[3 * c + 2] - p[3 * a + 2]);
    if (Math.abs(up) < 1e-9) continue;
    assert.ok(up > 0, 'faces up');
    area += up / 2;
  }
  return area;
}

const square = (x0, z0, x1, z1) => [x0, z0, x0, z1, x1, z1, x1, z0];
const hole = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];

test('a pool with an island: level floor and water, walls that face the water', () => {
  const made = finish(buildBasins(surfOf([[POOL, [square(10, 10, 30, 20), hole(18, 13, 22, 17)]]]), RECT, worldOf(() => 5)));
  assert.equal(made.count, 1);
  assert.ok(Math.abs(areaUp(made.water) - (200 - 16)) < 1e-6);
  assert.ok(Math.abs(areaUp(made.basin, (k) => k === KIND.tile, 5 - FLOOR) - 184) < 1e-6);
  for (let i = 1; i < made.water.position.length; i += 3) assert.ok(Math.abs(made.water.position[i] - (5 - SURFACE)) < 1e-6);
  // Stepping from a wall along its normal leads into the water; the winding agrees with the normal.
  const { position: p, normal: n, kind, index } = made.basin;
  const inWater = (x, z) => x > 10 && x < 30 && z > 10 && z < 20 && !(x > 18 && x < 22 && z > 13 && z < 17);
  let walls = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.subarray(i, i + 3);
    if (kind[a] !== KIND.tile || n[3 * a + 1] !== 0) continue;
    walls++;
    const m = [0, 1, 2].map((k) => (p[3 * a + k] + p[3 * b + k] + p[3 * c + k]) / 3);
    assert.ok(inWater(m[0] + 0.1 * n[3 * a], m[2] + 0.1 * n[3 * a + 2]), `wall at ${m}`);
    const u = [0, 1, 2].map((k) => p[3 * b + k] - p[3 * a + k]);
    const v = [0, 1, 2].map((k) => p[3 * c + k] - p[3 * a + k]);
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    assert.ok(cross[0] * n[3 * a] + cross[2] * n[3 * a + 2] > 0, 'winding');
  }
  assert.ok(walls >= 2 * (60 + 16) / 1.25 - 16);
  // The rim: 0.32 m wide around the outside, and inside the island.
  const rim = areaUp(made.basin, (k) => k === KIND.rim);
  assert.ok(Math.abs(rim - (20.64 * 10.64 - 200 + 16 - 3.36 * 3.36)) < 1e-3, `rim ${rim}`);
});

test('a pool on a slope is level below its lowest bank, with walls up to the ground', () => {
  const heightAt = (x) => 20 + 0.1 * x;
  const made = finish(buildBasins(surfOf([[POOL, [square(10, 10, 20, 16)]]]), RECT, worldOf(heightAt)));
  assert.ok(Math.abs(made.water.position[1] - (21 - SURFACE)) < 1e-5);
  const { position: p, normal: n, kind } = made.basin;
  let top = -Infinity;
  for (let i = 0; i < kind.length; i++) if (kind[i] === KIND.tile && n[3 * i + 1] === 0 && p[3 * i] > 19.99) top = Math.max(top, p[3 * i + 1]);
  assert.ok(Math.abs(top - 22) < 0.02);
});

test('cut at a quadrant border: both halves add up, level alike, no wall in between', () => {
  const surf = surfOf([[POOL, [square(240, 100, 262, 108)]]]);
  const world = worldOf((x) => 8 + 0.02 * x);
  const west = finish(buildBasins(surf, RECT, world));
  const east = finish(buildBasins(surf, { x0: 250, z0: 0, x1: 500, z1: 250 }, world));
  assert.ok(Math.abs(areaUp(west.water) - 80) < 1e-6 && Math.abs(areaUp(east.water) - 96) < 1e-6);
  assert.equal(west.water.position[1], east.water.position[1]);
  for (const { basin } of [west, east]) {
    for (let i = 0; i < basin.kind.length; i++) {
      if (basin.kind[i] === KIND.tile && basin.normal[3 * i + 1] === 0) assert.ok(!(Math.abs(basin.position[3 * i] - 250) < 1e-4 && Math.abs(basin.normal[3 * i]) > 0.5));
    }
  }
});

test('a stream follows the ground, on the terrain triangles', () => {
  const heightAt = (x, z) => 10 - 0.05 * x + 0.01 * z;
  const surf = surfOf([[WATER, [square(3, 21, 93, 24)]]]);
  const { water, basin } = finish(buildBasins(surf, RECT, worldOf(heightAt)));
  assert.ok(Math.abs(areaUp(water) - 270) < 1e-3);
  for (let i = 0; i < water.position.length; i += 3) {
    const [x, y, z] = water.position.subarray(i, i + 3);
    assert.ok(Math.abs(y - (heightAt(x, z) - SURFACE)) < 1e-4);
  }
  assert.ok(basin.kind.every((k) => k === KIND.bed || k === KIND.bank));
  const beach = finish(buildBasins(surf, RECT, worldOf(heightAt, 2)));
  assert.ok(beach.basin.kind.every((k) => k === KIND.sandBed || k === KIND.sandBank));
});

/** Highest and lowest y per place (cm) of the vertices of upright faces that `use(i)` picks. */
function columns({ position: p, normal: n, kind }, use) {
  const out = new Map();
  for (let i = 0; i < kind.length; i++) {
    if (n[3 * i + 1] !== 0 || !use(i)) continue;
    const key = p[3 * i].toFixed(2) + ',' + p[3 * i + 2].toFixed(2);
    const c = out.get(key) || { x: p[3 * i], z: p[3 * i + 2], low: Infinity, high: -Infinity };
    c.low = Math.min(c.low, p[3 * i + 1]);
    c.high = Math.max(c.high, p[3 * i + 1]);
    out.set(key, c);
  }
  return out;
}

test('a pool on a steep slope is a terrace: dug in above, walled below', () => {
  assert.equal(poolLevel(3, 3.9), 3);
  const heightAt = (x) => 20 + 0.4 * x;             // 4 m of fall over the pool
  const { water, basin } = finish(buildBasins(surfOf([[POOL, [square(10, 10, 20, 16)]]]), RECT, worldOf(heightAt)));
  const level = poolLevel(24, 28);
  assert.ok(level > 25 && level < 27);
  for (let i = 1; i < water.position.length; i += 3) assert.ok(Math.abs(water.position[i] - (level - SURFACE)) < 1e-5);
  const { position: p, normal: n, kind } = basin;
  const inside = (i) => p[3 * i] > 9.99 && p[3 * i] < 20.01 && p[3 * i + 2] > 9.99 && p[3 * i + 2] < 16.01;
  // Inside: tiles from the floor to the level everywhere, masonry from there to the ground.
  for (const c of columns(basin, (i) => kind[i] === KIND.tile).values()) assert.ok(Math.abs(c.low - (level - FLOOR)) < 1e-4 && Math.abs(c.high - level) < 0.01);
  for (const c of columns(basin, (i) => kind[i] === KIND.wall && inside(i)).values()) assert.ok(Math.abs(c.high - Math.max(level, heightAt(c.x))) < 0.01);
  // Outside: from the rim, never below the level, into the ground.
  const outer = columns(basin, (i) => kind[i] === KIND.wall && !inside(i));
  assert.ok(outer.size > 20);
  for (const c of outer.values()) assert.ok(c.high > level && c.high >= heightAt(c.x) && c.low < heightAt(c.x), JSON.stringify(c));
  for (let i = 0; i < kind.length; i++) if (n[3 * i + 1] === 1 && kind[i] === KIND.rim) assert.ok(p[3 * i + 1] > level);
});

test('no gap between the rim of a pool and its walls, however steep the ground', () => {
  for (const slope of [0, 0.05, 0.3, 0.7]) {
    const { basin } = finish(buildBasins(surfOf([[POOL, [square(10, 10, 20, 16)]]]), RECT, worldOf((x, z) => 5 + slope * x - 0.5 * slope * z)));
    const { kind, normal: n, uv, position: p } = basin;
    const rim = (i) => kind[i] === KIND.rim && uv[2 * i + 1] <= 0;
    const walls = columns(basin, (i) => !rim(i) && p[3 * i] > 9.99 && p[3 * i] < 20.01 && p[3 * i + 2] > 9.99 && p[3 * i + 2] < 16.01);
    const faces = columns(basin, rim);
    assert.ok(faces.size > 20 && n.length > 0);
    for (const [key, c] of faces) assert.ok(c.low < walls.get(key).high, `slope ${slope} at ${key}: ${c.low} over ${walls.get(key).high}`);
  }
});

test('earth along the banks of fresh water, not across the next polygon of it', () => {
  const heightAt = (x, z) => 10 - 0.05 * x + 0.01 * z;
  const bank = (list, rect = RECT) => finish(buildBasins(surfOf(list), rect, worldOf(heightAt))).basin;
  const one = bank([[WATER, [square(20, 20, 50, 30)]]]);
  const isBank = (k) => k === KIND.bank;
  const w = 0.6;
  assert.ok(Math.abs(areaUp(one, isBank) - ((30 + 2 * w) * (10 + 2 * w) - 300)) < 1e-3);
  for (let i = 0; i < one.kind.length; i++) {
    if (!isBank(one.kind[i])) continue;
    const [x, y, z] = one.position.subarray(3 * i, 3 * i + 3);
    const over = y - heightAt(x, z);
    const atWater = x > 19.99 && x < 50.01 && z > 19.99 && z < 30.01;
    assert.ok(atWater ? over > 0 && over < 0.06 : over < 0 && over > -0.06, `${over} m over the ground at ${x}, ${z}`);
    assert.ok(x <= 20.001 || x >= 49.999 || z <= 20.001 || z >= 29.999, 'outside the water');
  }
  // The wall reaches the earth: nothing to see through between them.
  for (const c of columns(one, (i) => one.kind[i] === KIND.bed).values()) assert.ok(c.high >= heightAt(c.x, c.z) + 0.04 - 1e-4);
  // Two polygons that share the side x = 50.
  const two = bank([[WATER, [square(20, 20, 50, 30)]], [WATER, [square(50, 20, 80, 30)]]]);
  for (let i = 0; i < two.index.length; i += 3) {
    const t = [...two.index.subarray(i, i + 3)];
    if (!t.every((v) => isBank(two.kind[v]))) continue;
    const mid = (k) => t.reduce((s, v) => s + two.position[3 * v + k], 0) / 3;
    assert.ok(!(mid(2) > 20.01 && mid(2) < 29.99 && mid(0) > 20.01 && mid(0) < 79.99), `lip on the water at ${mid(0)}, ${mid(2)}`);
  }
  // Split between quadrants, the pieces add up.
  const across = [[WATER, [square(230, 20, 270, 30)]]];
  const both = areaUp(bank(across), isBank) + areaUp(bank(across, { x0: 250, z0: 0, x1: 500, z1: 250 }), isBank);
  assert.ok(Math.abs(both - ((40 + 2 * w) * (10 + 2 * w) - 400)) < 1e-3, `${both}`);
});

test('clipping', () => {
  assert.equal(Math.abs(area2(clipRect(square(-10, -10, 10, 10), RECT))), 200);
  assert.equal(clipRect(square(300, 10, 310, 20), RECT).length, 0);
});

test('the fixture has one pool and one pond, each drawn once', async () => {
  const world = await loadFromDisk();
  const drawn = { [POOL]: 0, [WATER]: 0 };
  const stored = { [POOL]: 0, [WATER]: 0 };
  for (const key of world.tileSet) {
    const tile = await world.loadTile(...key.split('_').map(Number));
    const { surf } = tile;
    for (let q = 0; q < 4; q++) {
      const { water } = finish(buildBasins(surf, quadRect(tile, q), world));
      drawn[POOL] += areaUp(water, (k) => k === 1);
      drawn[WATER] += areaUp(water, (k) => k === 0);
    }
    for (let i = 0; i < surf.count; i++) {
      if (!(surf.cls[i] in stored)) continue;
      const r = surf.ringStart[i];
      stored[surf.cls[i]] += Math.abs(area2(clipRect(surf.xz.subarray(2 * surf.vertStart[r], 2 * surf.vertStart[r + 1]), tile))) / 2;
    }
  }
  assert.ok(stored[POOL] > 31 && stored[WATER] > 74, 'a pool of 8 × 4 m and a pond of radius 5 m');
  for (const c of [POOL, WATER]) assert.ok(Math.abs(drawn[c] - stored[c]) < 1e-3, `class ${c}: ${drawn[c]} of ${stored[c]} m²`);
});

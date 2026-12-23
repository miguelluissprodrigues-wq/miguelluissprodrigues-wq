/** The sea mesh has no cracks; the texture tiles have the statistics the shader relies on. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { seaGrid } from '../../src/world/ocean/grid.js';
import { RIPPLE_RANGE, TILE, foamTile, rippleTile } from '../../src/world/ocean/textures.js';

const finish = (gen) => {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
};

for (const [name, o] of Object.entries({
  low: { cell: 2, half: 16, rings: 2, coarse: 8, reach: 57000 },
  high: { cell: 1, half: 64, rings: 4, coarse: 32, reach: 57000 },
})) {
  test(`sea mesh ${name}: closed, facing up, cells that grow`, () => {
    const g = seaGrid(o);
    const { positions: p, indices } = g;
    const edges = new Map();
    let area = 0;
    let side = 0;
    for (let i = 0; i < p.length; i++) side = Math.max(side, Math.abs(p[i]));
    assert.ok(side >= 57000);
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices.subarray(i, i + 3);
      const up = (p[2 * t[1] + 1] - p[2 * t[0] + 1]) * (p[2 * t[2]] - p[2 * t[0]]) - (p[2 * t[1]] - p[2 * t[0]]) * (p[2 * t[2] + 1] - p[2 * t[0] + 1]);
      assert.ok(up > 0);
      area += up / 2;
      const near = Math.min(...[...t].map((v) => Math.max(Math.abs(p[2 * v]), Math.abs(p[2 * v + 1]))));
      for (let k = 0; k < 3; k++) {
        const a = t[k];
        const b = t[(k + 1) % 3];
        const length = Math.hypot(p[2 * a] - p[2 * b], p[2 * a + 1] - p[2 * b + 1]);
        assert.ok(length <= Math.max(1.5 * o.cell, near * 3 / o.coarse), `${length} m at ${near} m`);
        const key = a < b ? a * 1e6 + b : b * 1e6 + a;
        edges.set(key, (edges.get(key) || 0) + 1);
      }
    }
    assert.ok(Math.abs(area / (4 * side * side) - 1) < 1e-9, 'covers the square exactly once');
    // Every inner edge has two triangles: a T-junction would leave edges with one.
    let border = 0;
    for (const [key, n] of edges) {
      if (n === 2) continue;
      assert.equal(n, 1);
      const a = Math.floor(key / 1e6);
      const b = key % 1e6;
      assert.ok([0, 1].some((c) => Math.abs(p[2 * a + c]) === side && p[2 * a + c] === p[2 * b + c]), 'only at the outer border');
      border++;
    }
    assert.ok(border > 0);
    // Vertices that carry waves stay on the same world grid when the mesh moves by `snap`.
    for (let i = 0; i < p.length; i += 2) {
      const r = Math.max(Math.abs(p[i]), Math.abs(p[i + 1]));
      if (r > g.waves) continue;
      let cell = o.cell;
      while (r > cell * o.half) cell *= 2;
      assert.ok(p[i] % cell === 0 && p[i + 1] % cell === 0);
      assert.equal(g.snap % cell, 0);
    }
    if (name === 'low') assert.ok(indices.length / 3 <= 10000, `${indices.length / 3} triangles`);
  });
}

test('ripples: level, the promised slope, squared slope beside it, reproducible', () => {
  const t = finish(rippleTile(7));
  assert.equal(t.length, 4 * TILE * TILE);
  let mx = 0;
  let mz = 0;
  let square = 0;
  let stored = 0;
  for (let i = 0; i < t.length; i += 4) {
    const x = t[i] / 127.5 - 1;
    const z = t[i + 1] / 127.5 - 1;
    mx += x;
    mz += z;
    square += x * x + z * z;
    stored += t[i + 2] / 255 / 4;
  }
  const n = TILE * TILE;
  assert.ok(Math.abs(mx / n) < 0.004 && Math.abs(mz / n) < 0.004);
  assert.ok(Math.abs(square / n * RIPPLE_RANGE ** 2 - 1) < 0.05);
  assert.ok(Math.abs(stored / square - 1) < 0.05);
  assert.deepEqual(finish(rippleTile(7)), t);
});

test('foam: periodic, uses the range', () => {
  const t = finish(foamTile(3));
  for (const c of [0, 1, 2]) {
    let min = 255;
    let max = 0;
    let seam = 0;
    let inside = 0;
    for (let j = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++) {
        min = Math.min(min, t[4 * (i + j * TILE) + c]);
        max = Math.max(max, t[4 * (i + j * TILE) + c]);
      }
      seam += Math.abs(t[4 * (j * TILE) + c] - t[4 * (j * TILE + TILE - 1) + c]);
      inside += Math.abs(t[4 * (j * TILE + 100) + c] - t[4 * (j * TILE + 101) + c]);
    }
    assert.ok(max - min > 120);
    assert.ok(seam < 2.5 * inside + TILE, `seam ${seam}, inside ${inside}`);
  }
});

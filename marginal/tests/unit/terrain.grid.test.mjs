/** Terrain meshes: nodes, diagonal, skirts, far chunks, backdrop. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { backdropRings, farChunk, highest, patchIndex, patchSize, patchVertices, rim, roadNodes } from '../../src/world/terrain/grid.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();

/** Triangles as arrays of three points. */
function* triangles({ position }, index) {
  const p = (i) => [position[3 * i], position[3 * i + 1], position[3 * i + 2]];
  for (let t = 0; t < index.length; t += 3) yield [p(index[t]), p(index[t + 1]), p(index[t + 2])];
}
const cross = ([a, b, c]) => {
  const u = b.map((v, k) => v - a[k]);
  const v = c.map((w, k) => w - a[k]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

test('counts of A.2', () => {
  assert.equal(patchSize(50).indices / 3, 5000 + 400);
  for (const [step, triangleCount] of [[125, 64], [50, 280], [25, 960]]) assert.equal(patchSize(500 / step).indices / 3, triangleCount);
});

test('vertices equal world.heightAt, at every step', () => {
  for (const [size, step, skirt] of [[250, 5, 6], [250, 10, 12], [250, 25, 12], [500, 125, 25]]) {
    const m = patchVertices(world, -400, -600, size, step, skirt);
    const n = size / step;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const v = 3 * (i + j * (n + 1));
        assert.equal(m.position[v], -400 + i * step);
        assert.equal(m.position[v + 2], -600 + j * step);
        assert.ok(Math.abs(m.position[v + 1] - world.heightAt(m.position[v], m.position[v + 2])) < 1e-4);
        assert.ok(Math.abs(Math.hypot(m.normal[v], m.normal[v + 1], m.normal[v + 2]) - 1) < 1e-5);
      }
    }
  }
  assert.throws(() => patchVertices(world, -400, -600, 250, 7, 6), RangeError);
});

test('LOD0 triangles are the surface of heightAt (R4 diagonal)', () => {
  const m = patchVertices(world, -150, -350, 250, 5, 6);
  const index = patchIndex(50);
  let k = 0;
  for (const [a, b, c] of triangles(m, index.subarray(0, 6 * 2500))) {
    const mid = a.map((v, i) => (v + b[i] + c[i]) / 3);
    assert.ok(Math.abs(world.heightAt(mid[0], mid[2]) - mid[1]) < 1e-3, `triangle ${k}`);
    assert.ok(cross([a, b, c])[1] > 0, 'faces up');
    k++;
  }
  assert.equal(k, 5000);
});

test('skirts hang from all four sides and face outwards', () => {
  const n = 10;
  const m = patchVertices(world, -400, -600, 250, 25, 12);
  const index = patchIndex(n);
  const out = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const row = n + 1;
  for (let s = 0; s < 4; s++) {
    for (let k = 0; k <= n; k++) {
      const top = 3 * rim(n, s, k);
      const foot = 3 * (row * row + s * row + k);
      assert.deepEqual([m.position[foot], m.position[foot + 2]], [m.position[top], m.position[top + 2]]);
      assert.ok(Math.abs(m.position[top + 1] - m.position[foot + 1] - 12) < 1e-4);
    }
    const from = 6 * n * n + s * 6 * n;
    for (const t of triangles(m, index.subarray(from, from + 6 * n))) {
      const c = cross(t);
      assert.ok(c[0] * out[s][0] + c[2] * out[s][1] > 0, `side ${s}`);
    }
  }
  assert.equal(Math.max(...index), patchSize(n).vertices - 1);
});

test('far chunks: a patch per tile that is not all sea', () => {
  const c = farChunk(world, 0, 0, 25, 25);
  const one = patchSize(20);
  assert.equal(c.index.length, 3 * one.indices);                       // tile (1, 1) is open sea
  assert.equal(highest(world, 100, -100, 500) < 0, true);
  const tiles = new Set();
  for (let v = 0; v < c.tile.length; v += 2) tiles.add(`${c.tile[v]}_${c.tile[v + 1]}`);
  assert.deepEqual([...tiles].sort(), ['0_0', '0_1', '1_0']);
  assert.ok(Math.max(...c.index) < c.position.length / 3);
});

test('backdrop meets every far node of the border and faces up', async () => {
  const backdrop = await world.loadBackdrop();
  for (const [step, coarse] of [[25, 125], [50, 250], [125, 250]]) {
    const m = backdropRings(world, backdrop, { step, coarse, first: 100, grow: 1.1, skirt: 25 });
    assert.equal(m.border, 4000 / step);
    for (let k = 0; k < m.border; k++) {
      const [x, y, z] = m.position.subarray(3 * k, 3 * k + 3);
      assert.ok(x === -400 || x === 600 || z === -600 || z === 400);
      assert.ok(Math.abs(y - world.heightAt(x, z)) < 1e-4);
    }
    const open = new Map();                        // directed edges of the relief, without the skirt
    for (let t = 0; t < m.index.length; t += 3) {
      const tri = [...m.index.subarray(t, t + 3)];
      if (tri.every((v) => v < 2 * m.border)) continue;
      const pts = tri.map((v) => [...m.position.subarray(3 * v, 3 * v + 3)]);
      assert.ok(cross(pts)[1] > 0, 'faces up');
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) open.set(`${tri[a]}>${tri[b]}`, true);
    }
    // The first strip is closed: every fine border edge is used exactly once, seen from outside.
    for (let k = 0; k < m.border; k++) {
      const l = (k + 1) % m.border;
      assert.ok(open.has(`${k}>${l}`) !== open.has(`${l}>${k}`), `border edge ${k}`);
    }
  }
});

test('coarse ground stays below every road, and the rim of the world where it is', () => {
  let under = null;
  for (const job = roadNodes(world); !under;) { const r = job.next(); if (r.done) under = r.value; }
  const { roads } = world;
  const { edges } = roads;
  const below = (1 << world.ids.edgeFlag.tunnel) | (1 << world.ids.edgeFlag.garage);
  for (const step of [10, 25, 125]) {
    const n = 500 / step;
    const plain = patchVertices(world, -400, -600, 500, step, 12);
    const m = patchVertices(world, -400, -600, 500, step, 12, undefined, 0, under);
    /** Height of the coarse triangles at a point. */
    const at = ({ position }, x, z) => {
      const i = Math.min(n - 1, Math.floor((x + 400) / step));
      const j = Math.min(n - 1, Math.floor((z + 600) / step));
      const y = (a, b) => position[3 * (a + b * (n + 1)) + 1];
      const u = (x + 400) / step - i;
      const v = (z + 600) / step - j;
      return u + v <= 1 ? y(i, j) + (y(i + 1, j) - y(i, j)) * u + (y(i, j + 1) - y(i, j)) * v
        : y(i + 1, j + 1) + (y(i, j + 1) - y(i + 1, j + 1)) * (1 - u) + (y(i + 1, j) - y(i + 1, j + 1)) * (1 - v);
    };
    let [seen, worst, before] = [0, -Infinity, -Infinity];
    for (let e = 0; e < edges.count; e++) {
      if (edges.flags[e] & below) continue;
      for (let s = 0; s <= edges.length[e]; s += 3) {
        for (const o of [-0.5, 0, 0.5]) {
          const [x, z] = roads.pointAlong(e, s, [0, 0, 0], o * edges.width[e]);
          if (x < -399 + step || z < -599 + step || x > 99 || z > -101) continue;          // the rim keeps its height
          seen++;
          before = Math.max(before, at(plain, x, z) - world.heightAt(x, z));
          worst = Math.max(worst, at(m, x, z) - world.heightAt(x, z));
        }
      }
    }
    assert.ok(seen > 500, String(seen));
    assert.ok(worst < Math.max(-0.05, before - 7.9), `step ${step}: ${worst.toFixed(2)} m above a road, ${before.toFixed(2)} before`);
    for (let k = 0; k <= n; k++) for (const v of [k, k * (n + 1)]) assert.equal(m.position[3 * v + 1], plain.position[3 * v + 1]);
    assert.ok(m.position.every((v, i) => v <= plain.position[i]), 'only ever lower');
  }
});

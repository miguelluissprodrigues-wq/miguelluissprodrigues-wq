/** Dressing of hedges and walls against what `streets` really builds: the box of a hedge, the gates of a garden wall. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATLAS_COLS, leafAtlas } from '../../src/world/flora/atlas.js';
import { DRESS } from '../../src/world/flora/species.js';
import { DETAIL, HEDGE_PIECE, buildPlant, mergePlants } from '../../src/world/flora/treegen.js';
import { gateStretches, hedgePieces, shapeOf, shaped } from '../../src/world/flora/walls.js';
import { buildBarrier } from '../../src/world/streets/barriers.js';
import { CODE } from '../../src/world/streets/writer.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();

/** A writer that notes boxes and vertices with the look they have. */
function notebook() {
  const w = { vertices: [], boxes: [], indices: [], code: 0 };
  Object.assign(w, {
    look: (code) => { w.code = code; return w; },
    vertex: (x, y, z) => w.vertices.push([x, y, z]) - 1,
    point: new Float64Array(8),                     // as the writer of `streets`: x, y, z first
    put: (p) => w.vertices.push([p[0], p[1], p[2]]) - 1,
    quad: () => w,
    box: (x, y, z, dx, dz) => { w.boxes.push({ code: w.code, x, z, dx, dz }); return w; },
    raw: () => 0,
  });
  return w;
}
const tile = (name, height, xz) => ({
  x0: 0, z0: 0, x1: 500, z1: 500, barriers: { type: [world.ids.barrierType[name]], height: [height], vertStart: [0, xz.length / 2], xz: new Float32Array(xz) },
});
const flat = { classes: world.classes, heightAt: () => 0 };
const build = (data, w = flat) => {
  const out = { solid: notebook(), panel: notebook(), shadow: null };
  buildBarrier(out, w, data, 0, { rich: true });
  return out;
};

/** Half width of the hedge as streets builds it, at height y: from the corners of its cross-section. */
function hedgeProfile(h) {
  const { vertices } = build(tile('hedge', h, [10, 10, 14, 10])).solid;
  const corners = new Map(vertices.map(([, y, z]) => [y.toFixed(4), Math.abs(z - 10)]));
  const rows = [...corners].map(([y, w]) => [Number(y), w]).sort((a, b) => a[0] - b[0]);
  assert.equal(rows.length, 3, 'foot, belly and shoulder');
  return (y) => {
    const k = y < rows[1][0] ? 0 : 1;
    const t = Math.max(0, (y - rows[k][0]) / (rows[k + 1][0] - rows[k][0]));
    return rows[k][1] + (rows[k + 1][1] - rows[k][1]) * t;
  };
}
const { height: DRAWN } = DRESS.find((d) => d.name === 'hedgeFace');
const LEVELS = [['usual', DETAIL.MID, 0.92, 0.85, 0.15], ['Low', DETAIL.LOW, 0.8, 0.75, 0.24]];

/** Corners of the triangles of a plant, stretched to a hedge h high as the shader does it. */
function* triangles(p, h) {
  for (let i = 0; i < p.index.length; i += 3) {
    yield [0, 1, 2].map((k) => {
      const v = p.index[i + k];
      return { x: p.position[3 * v], y: (p.position[3 * v + 1] * h) / DRAWN, z: p.position[3 * v + 2], u: p.uv[2 * v], v: p.uv[2 * v + 1], cell: p.cell[v] };
    });
  }
}

test('hedge: nearly all leaves lie outside the box that streets draws, at every height in the data', () => {
  for (const [level, detail, least, , reach] of LEVELS) {
    const p = buildPlant('hedgeFace', DRESS.find((d) => d.name === 'hedgeFace'), 0, detail);
    for (const h of [1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8]) {
      const half = hedgeProfile(h);
      let out = 0; let area = 0; let most = 0;
      for (const [a, b, c] of triangles(p, h)) {
        const [e, f] = [b, c].map((q) => [q.x - a.x, q.y - a.y, q.z - a.z]);
        const size = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 6 - i; j++) {
            const [s, t] = [(i + 0.33) / 6, (j + 0.33) / 6];
            const y = a.y + s * e[1] + t * f[1];
            const z = Math.abs(a.z + s * e[2] + t * f[2]);
            area += size / 21;
            if (y > h || z > half(y)) out += size / 21;
            most = Math.max(most, z - half(Math.min(y, h)));
          }
        }
      }
      assert.ok(out / area > least, `${level}, ${h} m: ${(100 * out / area).toFixed(1)} % outside`);
      assert.ok(most < reach, `${level}, ${h} m: a leaf ${most} m off the face`);
    }
  }
});

test('hedge: leaves hide most of the face, the top and the end of the box', () => {
  const [{ data, width }] = leafAtlas(64);
  const res = width / ATLAS_COLS;
  const leaf = (cell, u, v) => {
    const i = (cell % ATLAS_COLS) * res + Math.min(res - 1, Math.floor(u * res));
    const j = Math.floor(cell / ATLAS_COLS) * res + Math.min(res - 1, Math.floor(v * res));
    return data[4 * (i + j * width) + 3] >= 127;
  };
  for (const [level, detail, , least] of LEVELS) {
    const h = 1.4;
    const half = hedgeProfile(h);
    const parts = Object.fromEntries(['hedgeFace', 'hedgeEnd'].map((name) => [name, [...triangles(buildPlant(name, DRESS.find((d) => d.name === name), 0, detail), h)]]));
    /** Share of the points (a, b) with a leaf that lies outside `box`; pieces repeat along x where `next` > 0. */
    const covered = (list, [a, a0, a1], [b, b0, b1], far, box, next) => {
      let hit = 0;
      const n = 40;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const p = a0 + ((i + 0.5) / n) * (a1 - a0);
          const q = b0 + ((j + 0.5) / n) * (b1 - b0);
          const found = [-next, 0, next].some((shift) => list.some(([A, B, C]) => {
            const det = (B[a] - A[a]) * (C[b] - A[b]) - (C[a] - A[a]) * (B[b] - A[b]);
            if (Math.abs(det) < 1e-9) return false;
            const [x, y] = [p + shift - A[a], q - A[b]];
            const s = (x * (C[b] - A[b]) - (C[a] - A[a]) * y) / det;
            const t = ((B[a] - A[a]) * y - x * (B[b] - A[b])) / det;
            if (s < 0 || t < 0 || s + t > 1) return false;
            if (A[far] + s * (B[far] - A[far]) + t * (C[far] - A[far]) < box(q)) return false;
            return leaf(A.cell, A.u + s * (B.u - A.u) + t * (C.u - A.u), A.v + s * (B.v - A.v) + t * (C.v - A.v));
          }));
          if (found) hit++;
        }
      }
      return hit / (n * n);
    };
    const l = HEDGE_PIECE / 2;
    const face = covered(parts.hedgeFace, ['x', -l, l], ['y', 0.05, h - 0.03], 'z', half, HEDGE_PIECE);
    const top = covered(parts.hedgeFace, ['x', -l, l], ['z', -0.28, 0.28], 'y', () => h, HEDGE_PIECE);
    const end = covered(parts.hedgeEnd, ['z', -0.3, 0.3], ['y', 0.05, h - 0.03], 'x', () => l, 0);
    console.log(`# ${level}: leaves over ${[face, top, end].map((v) => (100 * v).toFixed(0)).join(', ')} % of face, top, end`);
    assert.ok(face > least && top > least - 0.1 && end > least - 0.1, `${level}: ${face}, ${top}, ${end}`);
  }
});

test('pieces of a hedge: end to end, round the outside of corners, closed ends only where the hedge ends', () => {
  const pieces = (xz, k, last = xz.length / 2 - 1) => {
    const list = [];
    hedgePieces(xz, 0, last, k, 0.4, (at, end, long) => list.push({ at, end, from: at - (long * HEDGE_PIECE) / 2, to: at + (long * HEDGE_PIECE) / 2 }));
    return list;
  };
  for (const l of [0.4, 0.9, 1.28, 2, 7.3, 40]) {
    const p = pieces([0, 0, l, 0], 0);
    assert.deepEqual([p[0].end, p[p.length - 1].end], [-1, 1]);
    assert.ok(Math.abs(p[0].from) < 1e-9 && Math.abs(p[p.length - 1].to - l) < 1e-9, `${l}: from ${p[0].from} to ${p[p.length - 1].to}`);
    for (let i = 1; i < p.length; i++) assert.ok(p[i].from - p[i - 1].to < 0.08, `${l}: a gap`);
    assert.ok(p.slice(1, -1).every((q) => q.end === 0));
  }
  const bend = [0, 0, 10, 0, 10, 10];
  const [a, b] = [pieces(bend, 0), pieces(bend, 1)];
  assert.ok(Math.abs(a[a.length - 1].to - 10.4) < 1e-6 && a[a.length - 1].end === 0, 'the outer face of a right angle is 0.4 m longer');
  assert.ok(Math.abs(b[0].from + 0.4) < 1e-6 && b[b.length - 1].end === 1);
  assert.ok(Math.abs(pieces([0, 0, 10, 0, 20, 0], 0).at(-1).to - 10) < 1e-9, 'straight on');
  const ring = [0, 0, 10, 0, 10, 10, 0, 10, 0, 0];
  for (let k = 0; k < 4; k++) assert.ok(pieces(ring, k).every((q) => q.end === 0), 'a closed hedge has no end');
});

test('shape and tint of dressing share one number that a float holds', () => {
  for (const tint of [0, 0.35, 0.9, 1]) for (const tall of [0.8, 0.94, 1.2]) for (const slope of [-0.4, 0, 0.13, 9]) for (const long of [0.2, 0.75, 1]) {
    const o = shapeOf(Math.fround(shaped(tint, tall, slope, long)));
    assert.ok(Math.abs(o.tint - tint) < 0.04 && Math.abs(o.tall - tall) <= 0.0101 && Math.abs(o.slope - Math.min(1.27, slope)) <= 0.0051 && o.long >= long && o.long < long + 0.126, JSON.stringify({ tint, tall, slope, long, o }));
  }
  assert.deepEqual(shapeOf(1), { tint: 1, tall: 1, slope: 0, long: 1 });
});

test('gates: the stretches flora keeps free are the ones between the pillars that streets builds', () => {
  let gates = 0;
  const lines = [[20, 20, 90, 25], [30, 60, 60, 64, 120, 60], [250, 300, 310, 330], [100, 480, 100, 500], [10, 200, 17, 200], [100, 100, 130, 100, 130, 130, 100, 130, 100, 100]];
  for (const relief of [() => 0, (x, z) => 0.05 * x + 0.8 * Math.sin(z / 9)]) {
    for (const line of lines) {
      const w = { classes: world.classes, heightAt: relief };
      const data = tile('gardenWall', 1.6, line);
      const { boxes } = build(data, w).solid;
      /** Metres along the wall. */
      const along = ({ x, z }) => {
        let best = Infinity; let at = 0; let sum = 0;
        for (let k = 0; k + 3 < line.length; k += 2) {
          const [ax, az, bx, bz] = line.slice(k, k + 4);
          const l = Math.hypot(bx - ax, bz - az);
          const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l / l));
          const d = Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z);
          if (d < best) [best, at] = [d, sum + t * l];
          sum += l;
        }
        return at;
      };
      const pillars = boxes.filter((b) => b.code === CODE.COPING).map(along).sort((p, q) => p - q);
      const mine = gateStretches(w, data, 0);
      gates += mine.length;
      // Every pillar is the end of a stretch, and the other way round.
      const ends = mine.flatMap(([from, to]) => [from + 0.17, to - 0.17]);
      for (const p of pillars) assert.ok(ends.some((e) => Math.abs(e - p) < 0.03), `pillar at ${p}, stretches ${JSON.stringify(mine)}`);
      for (const e of ends) assert.ok(pillars.some((p) => Math.abs(e - p) < 0.06), `end at ${e}, pillars ${pillars}`);
    }
  }
  assert.ok(gates > 8, `only ${gates} gates`);
  assert.deepEqual(gateStretches(flat, tile('wall', 1.6, lines[0]), 0), [], 'only garden walls have gates');
});

test('plants of one group in one mesh: own indices, and marks for the shader', () => {
  const [face, end] = ['hedgeFace', 'hedgeEnd'].map((name) => buildPlant(name, DRESS.find((d) => d.name === name), 0, DETAIL.MID));
  const p = mergePlants([{ plant: face, kind: 0 }, { plant: end, kind: 12 }]);
  assert.equal(p.triangles, face.triangles + end.triangles);
  assert.equal(p.position.length, 3 * p.cell.length);
  for (let i = 0; i < p.index.length; i++) assert.equal(p.kind[p.index[i]], i < face.index.length ? 0 : 12);
  const v = p.index[p.index.length - 1];
  const o = end.index[end.index.length - 1];
  assert.deepEqual([...p.position.slice(3 * v, 3 * v + 3)], [...end.position.slice(3 * o, 3 * o + 3)]);
});

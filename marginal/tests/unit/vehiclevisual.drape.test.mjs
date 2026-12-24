/** Panel gaps, stripes and lettering lie on the skin: none of them sinks below the paint, and none is missing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { DESIGNS } from '../../src/vehicles/visual/designs.js';
import { Builder, MAT, TAG, style } from '../../src/vehicles/visual/mesh.js';
import { buildModel } from '../../src/vehicles/visual/models.js';
import { Shell } from '../../src/vehicles/visual/shell.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const at = (m, i) => [m.position[3 * i], m.position[3 * i + 1], m.position[3 * i + 2]];
const CELL = 0.15;
const key = (p) => p.map((x) => Math.floor(x / CELL)).join();

/** Distance along `d` from `p` to the triangle, or 0. */
function hit(p, d, [a, b, c]) {
  const e1 = sub(b, a); const e2 = sub(c, a); const h = cross(d, e2); const det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return 0;
  const s = sub(p, a); const u = dot(s, h) / det;
  if (u < 0 || u > 1) return 0;
  const q = cross(s, e1); const v = dot(d, q) / det;
  if (v < 0 || u + v > 1) return 0;
  return dot(e2, q) / det;
}

/** Share of the area of `over` that has a triangle of `skin` within 20 mm above it. */
function sunk(m, skin, over) {
  const grid = new Map();
  for (const t of skin) {
    const p = t.map((i) => at(m, i)); const lo = [0, 1, 2].map((k) => Math.floor(Math.min(...p.map((q) => q[k])) / CELL)); const hi = [0, 1, 2].map((k) => Math.floor(Math.max(...p.map((q) => q[k])) / CELL));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = [x, y, z].join(); (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
  }
  let all = 0; let low = 0;
  for (const t of over) {
    const [A, B, C] = t.map((i) => at(m, i)); const n = cross(sub(B, A), sub(C, A)); const l = Math.hypot(...n);
    if (l < 1e-9) continue;
    const d = n.map((x) => x / l);
    const seam = m.mat[4 * t[0]] === MAT.seam;
    for (let i = 0; i < 10; i++) {
      let u = (i * 0.618 + 0.1) % 1; let v = (i * 0.381 + 0.3) % 1;
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const e = t.map((j) => m.extra[3 * j + 1]);
      if (seam && Math.abs(e[0] + u * (e[1] - e[0]) + v * (e[2] - e[0]) - 0.5) > 1 / 6) continue;   // the shader leaves it clear
      const p = [0, 1, 2].map((k) => A[k] + u * (B[k] - A[k]) + v * (C[k] - A[k]));
      all += l;
      if ((grid.get(key(p)) ?? []).some((q) => { const h = hit(p, d, q); return h > 1e-5 && h < 0.02; })) low += l;
    }
  }
  return all ? low / all : 0;
}

const triangles = (m, keep, from = 0, to = m.main) => { const out = []; for (let k = from; k < to; k += 3) if (keep(m.index[k], k)) out.push([m.index[k], m.index[k + 1], m.index[k + 2]]); return out; };

for (const id of Object.keys(DESIGNS)) {
  for (const level of ['near', 'hero']) {
    test(`${id} ${level}: gaps, stripes and lettering are above the paint`, () => {
      const m = buildModel(id, level); const { mat, tags } = m;
      // A gap ends under the edge of a bumper that stands out over it: bumpers do not count as its skin.
      const body = triangles(m, (i) => mat[4 * i] === MAT.paint && tags[i] !== TAG.bumperF && tags[i] !== TAG.bumperR, 0, m.split);
      const over = triangles(m, (i) => (mat[4 * i] === MAT.seam || mat[4 * i] === MAT.text) && mat[4 * i + 2] === 0, m.split);
      const share = sunk(m, body, over);
      assert.ok(share < 0.02, `${(share * 100).toFixed(1)} % of them are under the paint`);
      if (DESIGNS[id].livery === 'police') {
        const coral = triangles(m, (i) => mat[4 * i] === MAT.fixed && m.col[4 * i] === 0xe8 && m.col[4 * i + 1] === 0x60);
        assert.ok(coral.length > 0);
        assert.equal(sunk(m, body, coral), 0, 'the coral line');
      }
    });
  }

  test(`${id}: no door gap has a hole`, () => {
    const design = DESIGNS[id]; const shell = new Shell(VEHICLES[id].dims, design);
    const m = buildModel(id, 'near');
    const seam = triangles(m, (i) => m.mat[4 * i] === MAT.seam && m.position[3 * i] > 0, m.split).map((t) => t.map((i) => at(m, i)));
    for (const door of design.doors) {
      const s = shell.section(door.n1);
      let covered = 0; let asked = 0;
      for (let y = Math.max(s.yb + 0.09, (design.clad ?? 0) + 0.08); y < s.ys - 0.02; y += 0.01) {
        if (shell.arches.some((c) => Math.hypot(door.n1 - c, y - shell.dims.wheelRadius) < shell.archR + 0.06)) continue;   // it goes round the arch there
        asked++;
        const p = [shell.sideX(door.n1, y) + 0.2, y, door.n1 + shell.z0];
        if (seam.some((t) => { const h = hit(p, [-1, 0, 0], t); return h > 0.1 && h < 0.3; })) covered++;
      }
      assert.ok(asked > 10 && covered >= asked - 1, `door that ends at ${door.n1}: ${covered} of ${asked} cm`);
    }
  });
}

test('a part is laid over an edge without a hole and with the least of triangles', () => {
  const s = style({ mat: MAT.paint }); const line = style({ mat: MAT.seam });
  const b = new Builder();
  const roof = b.chunk(20); roof.skin = true;
  const h = (x) => 0.1 - 0.3 * Math.abs(x);                   // a ridge along z
  const v = [-1, 0, 1].map((x) => [roof.v(x, h(x), 1), roof.v(x, h(x), -1)]);
  for (const i of [0, 1]) roof.quad(v[i][0], v[i + 1][0], v[i + 1][1], v[i][1], s);
  const k = b.chunk(); k.drape = 0.003;
  k.quad(k.v(-0.1, 0.1, 0.05, 0, 0), k.v(0.1, 0.1, 0.05, 1, 0), k.v(0.1, 0.1, -0.05, 1, 1), k.v(-0.1, 0.1, -0.05, 0, 1), line);
  const m = b.finish();
  const laid = triangles(m, (i) => m.mat[4 * i] === MAT.seam, 0, m.index.length);
  assert.equal(laid.length, 4);
  let area = 0;
  for (const t of laid) {
    const [A, B, C] = t.map((i) => at(m, i)); area += Math.abs(cross(sub(B, A), sub(C, A))[1]) / 2;
    for (const i of t) {
      const [x, y] = at(m, i);
      assert.ok(Math.abs(y - h(x) - 0.003) < 1e-5);
      assert.ok(Math.abs(m.extra[3 * i] - (x + 0.1) / 0.2) < 1e-4, 'its texture is not stretched');
    }
  }
  assert.ok(Math.abs(area - 0.02) < 1e-6);
});

test('the solid faces of a part reach over each other, so that no paint shows between those that are cut and those that are not', () => {
  const paint = style({ mat: MAT.paint });
  for (const [mat, wide] of [[MAT.grille, true], [MAT.seam, false]]) {
    const b = new Builder(); const s = style({ mat });
    const skin = b.chunk(20); skin.skin = true;
    const h = (x) => 0.1 - 0.3 * Math.max(x, 0);              // flat on the left, sloping on the right
    const v = [-1, 0, 1].map((x) => [skin.v(x, h(x), 1), skin.v(x, h(x), -1)]);
    for (const i of [0, 1]) skin.quad(v[i][0], v[i + 1][0], v[i + 1][1], v[i][1], paint);
    const k = b.chunk(); k.drape = 0.003;                     // one face on the flat, one over the bend beside it
    const row = [-0.1, -0.05, 0.05].map((x) => [k.v(x, 0.1, 0.05, x * 10, 0), k.v(x, 0.1, -0.05, x * 10, 1)]);
    for (const i of [0, 1]) k.quad(row[i][0], row[i + 1][0], row[i + 1][1], row[i][1], s);
    const m = b.finish(); const x = []; for (let i = 0; i < m.mat.length / 4; i++) if (m.mat[4 * i] === mat) x.push([m.position[3 * i], m.extra[3 * i]]);
    const right = Math.max(...x.filter(([q]) => q < -0.03).map(([q]) => q)); const left = Math.min(...x.filter(([q]) => q > -0.07).map(([q]) => q));
    assert.ok(Math.abs(right - left - (wide ? 0.003 : 0)) < 1e-4, `${mat}: they share ${((right - left) * 1000).toFixed(2)} mm`);
    for (const [q, u] of x) assert.ok(Math.abs(u - q * 10) < 2e-3, 'the texture goes on as it was');
  }
});

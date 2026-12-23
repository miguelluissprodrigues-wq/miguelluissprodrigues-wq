/**
 * Raised pavements: the ribbon between a kerb polyline and its left offset, `kerbHeight`
 * above the draped terrain, with the kerb face on the polyline (DATA_FORMAT 7.3). Shared
 * by physics and the street renderer. Three-free.
 */
import { MeshBuilder, mitres } from './meshbuilder.js';

const MAX_STEP = 4;                                 // metres between draped cross-sections
const MIN_STEP = 1;
const MAX_ERROR = 0.02;                             // metres of terrain bulge that force a finer step
const SKIRT = 0.04;                                 // faces reach this far below the terrain

/**
 * Mesh of every kerb of one quadrant.
 * @param {object} tileData TileData
 * @param {number} q quadrant 0…3
 * @param {object} world
 * @returns {{ positions: Float32Array, normals: Float32Array, uvs: Float32Array,
 *   indices: Uint32Array, groups: { top, face, back } }}
 *   index ranges `{ start, count }`: `top` (the walking surface), `face` (carriageway
 *   side), `back` (far side and open ends). Empty arrays when the quadrant has no kerb.
 */
export function buildKerbMesh(tileData, q, world) {
  const { qStart, vertStart, xz, width } = tileData.kerbs;
  const raise = world.manifest.constants.kerbHeight;
  const strips = [];
  for (let i = qStart[q]; i < qStart[q + 1]; i++) {
    const pts = Array.from(xz.subarray(2 * vertStart[i], 2 * vertStart[i + 1]));
    strips.push(sections(pts, width[i], world));
  }
  const mesh = new MeshBuilder();
  const normal = [0, 0, 0];
  for (const s of strips) {
    let a = -1;
    let b = -1;
    for (let k = 0; k < s.count; k++) {
      const [kx, kz, bx, bz, u] = s.at(k);
      world.normalAt(kx, kz, normal);
      const c = mesh.vertex(kx, world.heightAt(kx, kz) + raise, kz, normal[0], normal[1], normal[2], u, 0);
      world.normalAt(bx, bz, normal);
      const d = mesh.vertex(bx, world.heightAt(bx, bz) + raise, bz, normal[0], normal[1], normal[2], u, s.width);
      if (k) {
        up(mesh, a, c, d);
        up(mesh, a, d, b);
      }
      a = c;
      b = d;
    }
  }
  mesh.endGroup('top');
  const wall = (x0, z0, x1, z1, nx, nz, u0, u1) => {
    const h0 = world.heightAt(x0, z0);
    const h1 = world.heightAt(x1, z1);
    mesh.quad([x0, h0 - SKIRT, z0], [x1, h1 - SKIRT, z1], [x1, h1 + raise, z1], [x0, h0 + raise, z0],
      [nx, 0, nz], u0, u1, -SKIRT, raise);
  };
  const along = (s, side, sign) => {
    for (let k = 1; k < s.count; k++) {
      const p = s.at(k - 1);
      const r = s.at(k);
      const dx = r[side] - p[side];
      const dz = r[side + 1] - p[side + 1];
      const l = Math.hypot(dx, dz);
      if (l < 0.01) continue;
      wall(p[side], p[side + 1], r[side], r[side + 1], (-dz / l) * sign, (dx / l) * sign, p[4], r[4]);
    }
  };
  for (const s of strips) along(s, 0, 1);
  mesh.endGroup('face');
  for (const s of strips) {
    along(s, 2, -1);
    if (s.closed) continue;
    for (const k of [0, s.count - 1]) {
      const p = s.at(k);
      const o = s.at(k ? k - 1 : 1);
      const l = Math.hypot(p[0] - o[0], p[1] - o[1]) || 1;
      wall(p[0], p[1], p[2], p[3], (p[0] - o[0]) / l, (p[1] - o[1]) / l, 0, s.width);
    }
  }
  mesh.endGroup('back');
  return mesh.finish();
}

/**
 * Triangle of the walking surface. Where a pavement is wider than the inside of a bend the
 * offset line runs backwards; those triangles face down and are dropped, the neighbours
 * already cover the area.
 */
function up(mesh, a, b, c) {
  const p = mesh.positions;
  const ny = (p[3 * b + 2] - p[3 * a + 2]) * (p[3 * c] - p[3 * a]) - (p[3 * b] - p[3 * a]) * (p[3 * c + 2] - p[3 * a + 2]);
  if (ny > 1e-5) mesh.indices.push(a, b, c);
}

/** Cross-sections `[kerb x, z, back x, z, u]` of one kerb, close enough to follow the terrain. */
function sections(pts, width, world) {
  const n = pts.length / 2;
  const closed = n > 2 && pts[0] === pts[2 * n - 2] && pts[1] === pts[2 * n - 1];
  const m = mitres(pts, closed);
  const rows = [];
  let u = 0;
  for (let i = 0; i < n - 1; i++) {
    const kx = pts[2 * i];
    const kz = pts[2 * i + 1];
    const kx1 = pts[2 * i + 2];
    const kz1 = pts[2 * i + 3];
    const row = [kx, kz, kx - m[2 * i] * width, kz - m[2 * i + 1] * width, u];
    const len = Math.hypot(kx1 - kx, kz1 - kz);
    const next = [kx1, kz1, kx1 - m[2 * i + 2] * width, kz1 - m[2 * i + 3] * width, u + len];
    if (i === 0) rows.push(row);
    const pieces = Math.ceil(len / MAX_STEP - 1e-6) || 1;
    for (let k = 1; k <= pieces; k++) {
      split(rows, lerp(row, next, (k - 1) / pieces), lerp(row, next, k / pieces), len / pieces, world);
    }
    u += len;
  }
  return { count: rows.length, at: (k) => rows[k], width, closed };
}

const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Append `b` to `rows`, first halving the span from `a` where the terrain bulges between them. */
function split(rows, a, b, len, world) {
  if (len >= 2 * MIN_STEP) {
    const mid = lerp(a, b, 0.5);
    const bulge = (i) => Math.abs(world.heightAt(mid[i], mid[i + 1])
      - (world.heightAt(a[i], a[i + 1]) + world.heightAt(b[i], b[i + 1])) / 2);
    if (bulge(0) > MAX_ERROR || bulge(2) > MAX_ERROR) {
      split(rows, a, mid, len / 2, world);
      split(rows, mid, b, len / 2, world);
      return;
    }
  }
  rows.push(b);
}

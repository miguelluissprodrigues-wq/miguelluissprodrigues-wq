/**
 * Raised pavements: the ribbon between a kerb polyline and its left offset, `kerbHeight`
 * above the draped terrain, with the kerb face on the polyline (DATA_FORMAT 7.3). Shared
 * by physics and the street renderer. At a marked crossing the kerb edge goes down to about 2 cm (`kerbdrop.js`) while the
 * far side of the ribbon stays up, so that the pavement slopes towards the road. Three-free.
 */
import { LOW, dropCuts, kerbDrop } from './kerbdrop.js';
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
 * @param {boolean} [topOnly] the walking surface alone; the other two groups are then empty
 * @returns {{ positions: Float32Array, normals: Float32Array, uvs: Float32Array,
 *   indices: Uint32Array, groups: { top, face, back } }}
 *   index ranges `{ start, count }`: `top` (the walking surface), `face` (carriageway
 *   side), `back` (far side and open ends). Empty arrays when the quadrant has no kerb.
 */
export function buildKerbMesh(tileData, q, world, topOnly = false) {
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
      const edge = s.edge(k);
      // The slope of a lowered pavement, as a share of its width: the normal leans towards the road.
      const lean = (raise - edge) / (s.width * Math.max(Math.hypot(kx - bx, kz - bz), 1e-3));
      const put = (x, z, h, v) => {
        world.normalAt(x, z, normal);
        const [nx, nz] = [normal[0] + (kx - bx) * lean, normal[2] + (kz - bz) * lean];
        const l = lean ? Math.hypot(nx, normal[1], nz) : 1;
        return mesh.vertex(x, world.heightAt(x, z) + h, z, nx / l, normal[1] / l, nz / l, u, v);
      };
      const c = put(kx, kz, edge, 0);
      const d = put(bx, bz, raise, s.width);
      if (k) {
        up(mesh, a, c, d);
        up(mesh, a, d, b);
      }
      a = c;
      b = d;
    }
  }
  mesh.endGroup('top');
  const wall = (x0, z0, x1, z1, nx, nz, u0, u1, r0, r1) => {
    const h0 = world.heightAt(x0, z0);
    const h1 = world.heightAt(x1, z1);
    mesh.quad([x0, h0 - SKIRT, z0], [x1, h1 - SKIRT, z1], [x1, h1 + r1, z1], [x0, h0 + r0, z0],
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
      wall(p[side], p[side + 1], r[side], r[side + 1], (-dz / l) * sign, (dx / l) * sign, p[4], r[4],
        side ? raise : s.edge(k - 1), side ? raise : s.edge(k));
    }
  };
  if (topOnly) strips.length = 0;
  for (const s of strips) along(s, 0, 1);
  mesh.endGroup('face');
  for (const s of strips) {
    along(s, 2, -1);
    if (s.closed) continue;
    for (const k of [0, s.count - 1]) {
      const p = s.at(k);
      const o = s.at(k ? k - 1 : 1);
      const l = Math.hypot(p[0] - o[0], p[1] - o[1]) || 1;
      wall(p[0], p[1], p[2], p[3], (p[0] - o[0]) / l, (p[1] - o[1]) / l, 0, s.width, s.edge(k), raise);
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
  if (ny > 1e-5) mesh.index(a, b, c);
}

/** Cross-sections `[kerb x, z, back x, z, u]` of one kerb, close enough to follow the terrain. */
function sections(pts, width, world) {
  const raise = world.manifest.constants.kerbHeight;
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
    const stops = [...dropCuts(world, kx, kz, kx1, kz1), 1];
    for (let c = 0, from = 0; c < stops.length; from = stops[c++]) {
      const share = stops[c] - from;
      const pieces = Math.ceil((len * share) / MAX_STEP - 1e-6) || 1;
      for (let k = 1; k <= pieces; k++) {
        split(rows, lerp(row, next, from + (share * (k - 1)) / pieces), lerp(row, next, from + (share * k) / pieces), (len * share) / pieces, world);
      }
    }
    u += len;
  }
  /** Height of the kerb edge above the ground at every section. */
  const edges = rows.map((r) => raise + (Math.min(LOW, raise) - raise) * kerbDrop(world, r[0], r[1]));
  return { count: rows.length, at: (k) => rows[k], edge: (k) => edges[k], width, closed };
}

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t];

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

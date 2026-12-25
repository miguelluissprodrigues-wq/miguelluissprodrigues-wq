/**
 * Raised pavements (DATA_FORMAT 7.3): the ribbon of `buildKerbMesh` with a granite kerb stone along its edge and the
 * terrain's own paving behind it, the gutter before it, and the tactile strip of station platforms. What physics shares, the
 * paving between the two ribbons of an island platform too, is in `../data/platforms.js`. Three-free.
 */
import { buildKerbMesh } from '../data/index.js';
import { hypot, temp } from '../data/arena.js';
import { MeshBuilder, mitres } from '../data/meshbuilder.js';
import { pavingUnder, railDistance } from '../data/platforms.js';
import { follow } from './barriers.js';
import { paint } from './marks.js';
import { CODE, OPEN, rgb } from './writer.js';

export { buildIsland, isPlatform, pavingUnder, railDistance } from '../data/platforms.js';

export const KERB = 0.15;                           // width of the kerb stone, metres
const ARRIS = 0.025;                                // height and depth of its worn edge
const GUTTER = 0.25;
const STONE = rgb('#B4B0A6');
const SETTS = rgb('#7F7C76');
const TACTILE = rgb('#E2B93B');
const normal = [0, 1, 0];
const CHUNK = 6;                                    // kerbs handed to the shared builder at a time

/** Records i0…i1 of a section as a section of one quadrant, for the shared builder. */
const window = (kerbs, i0, i1) => ({ kerbs: { ...kerbs, qStart: [i0, i1] } });

/** Direction of a horizontal line as a seed: 0…255 for half a turn, as the granite and gutter looks read it. */
const bearing = (dx, dz) => Math.round((((Math.atan2(dz, dx) + Math.PI) % Math.PI) / Math.PI) * 255);

/**
 * Generator: kerbs i0…i1 − 1 into `out.paved` (tops), `out.solid` (stone) and `out.gutter`, where there is one. `stone`:
 * with a kerb stone on the top whose arris is worn round, and a face at the back, where the ground is 12 cm lower.
 */
export function* buildKerbs(out, world, data, i0, i1, stone) {
  const lent = meshes.pop() || new MeshBuilder();
  try {
    yield* kerbSteps(out, world, data, i0, i1, stone, lent);
  } finally {
    meshes.push(lent);
  }
}
const meshes = [];                                  // one a job

function* kerbSteps(out, world, data, i0, i1, stone, lent) {
  const { kerbs } = data;
  for (let from = i0; from < i1;) {
    // One paving class at a time.
    const id = pavingUnder(world, kerbs, from);
    let to = from + 1;
    while (to < i1 && to - from < CHUNK && pavingUnder(world, kerbs, to) === id) to++;
    yield;
    const m = buildKerbMesh(window(kerbs, from, to), 0, world, false, lent);
    from = to;
    yield;
    if (!stone) {
      copyTops(out.paved, m, id);
      yield;
      yield* faces(out.solid, m, m.groups.face, 0);
    } else {
      yield* tops(out, m, id);
      yield;
      yield* faces(out.solid, m, m.groups.face, ARRIS);
      yield* faces(out.solid, m, m.groups.back, 0);
    }
    yield;
  }
  if (stone && out.gutter) for (let i = i0; i < i1; i++) yield* buildGutter(out.gutter, world, kerbs, i);
}

function copyTops(w, { positions: p, normals: n, indices, groups: { top: g } }, a) {
  const map = new Map();
  for (let k = g.start; k < g.start + g.count; k++) {
    const v = indices[k];
    let j = map.get(v);
    if (j === undefined) {
      j = w.vertex(p[3 * v], p[3 * v + 1], p[3 * v + 2], n[3 * v], n[3 * v + 1], n[3 * v + 2], a);
      map.set(v, j);
    }
    w.indices.push(j);
  }
}

/** Upright faces, quads of four vertices, two at the foot and two at the top; the top ends `lower` metres lower. */
function* faces(w, { positions: p, normals: n, indices }, g, lower) {
  const lead = (p.length / 3) & 3;                  // the quads follow the pairs of the tops
  let last = -1;
  let first = 0;
  for (let k = g.start; k < g.start + g.count; k++) {
    const v = (indices[k] - lead) & 3;
    const base = indices[k] - v;
    if (base !== last) {
      if (last >= 0 && k % 96 === 0) yield;
      last = base;
      w.look(CODE.GRANITE, STONE, bearing(p[3 * base + 3] - p[3 * base], p[3 * base + 5] - p[3 * base + 2]));
      first = w.n;
      for (let c = 0; c < 4; c++) {
        const q = 3 * (base + c);
        const at = w.point;
        at[0] = p[q]; at[1] = p[q + 1] - (c > 1 ? lower : 0); at[2] = p[q + 2];
        at[3] = n[q]; at[4] = n[q + 1]; at[5] = n[q + 2];
        at[6] = at[7] = 0;
        w.put(at);
      }
    }
    w.indices.push(first + v);
  }
}

const ENDS = { corner: new Float64Array(8), edge: new Float64Array(8) };

/** Triangles of the walking surface, split into the round arris, the stone up to `KERB` metres from the edge, and paving. */
function* tops(out, { positions: p, normals: n, uvs, indices, groups: { top } }, id) {
  const corner = (k) => [p[3 * k], p[3 * k + 1], p[3 * k + 2], n[3 * k], n[3 * k + 1], n[3 * k + 2], uvs[2 * k + 1]];
  const add = (w, poly, a) => {
    if (poly.length < 3) return;
    const first = w.n;
    for (const c of poly) w.vertex(c[0], c[1], c[2], c[3], c[4], c[5], a);
    for (let k = 2; k < poly.length; k++) w.triangle(first, first + k - 1, first + k);
  };
  /** The parts of a polygon nearer to and farther from the edge than `at`. */
  const cut = (poly, at) => {
    const near = [];
    const rest = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = [poly[j], poly[i]];
      if ((a[6] < at) !== (b[6] < at)) {
        const t = (at - a[6]) / (b[6] - a[6]);
        const c = a.map((v, q) => v + (b[q] - v) * t);
        near.push(c);
        rest.push(c);
      }
      (b[6] < at ? near : rest).push(b);
    }
    return [near, rest];
  };
  /** A point of the rounded edge: it drops towards the road and its normal turns from up to that side. */
  const round = (c, rx, rz) => {
    const t = 1 - c[6] / ARRIS;
    const [nx, ny, nz] = [c[3] + rx * 0.9 * t, c[4], c[5] + rz * 0.9 * t];
    const q = Math.hypot(nx, ny, nz);
    return [c[0], c[1] - ARRIS * t, c[2], nx / q, ny / q, nz / q];
  };
  const w = out.solid;
  const { paved } = out;
  const cx = ENDS.corner;
  const o = ENDS.edge;
  cx[6] = o[6] = id;
  cx[7] = o[7] = 0;
  /** The corner `k` of the mesh, on the way from `a` to `b` where that is `at` metres from the edge, into `cx`; `at` null: `b` itself. */
  const between = (a, b, at) => {
    const t = at === null ? 1 : (at - uvs[2 * a + 1]) / (uvs[2 * b + 1] - uvs[2 * a + 1]);
    for (let q = 0; q < 3; q++) {
      const v = p[3 * a + q];
      const m = n[3 * a + q];
      cx[q] = at === null ? p[3 * b + q] : v + (p[3 * b + q] - v) * t;
      cx[3 + q] = at === null ? n[3 * b + q] : m + (n[3 * b + q] - m) * t;
    }
  };
  /** The six vertices across the pavement at one end of a section, from corner `a` on the edge to `b`, into `to`. */
  const across = (to, a, b, rx, rz) => {
    const t = 1 - uvs[2 * a + 1] / ARRIS;
    const nx = n[3 * a] + rx * 0.9 * t;
    const ny = n[3 * a + 1];
    const nz = n[3 * a + 2] + rz * 0.9 * t;
    const q = Math.hypot(nx, ny, nz);
    o[0] = p[3 * a];
    o[1] = p[3 * a + 1] - ARRIS * t;
    o[2] = p[3 * a + 2];
    o[3] = nx / q;
    o[4] = ny / q;
    o[5] = nz / q;
    to[0] = w.put(o);
    between(a, b, ARRIS);
    to[1] = w.put(cx);
    to[2] = w.put(cx);
    between(a, b, KERB);
    to[3] = w.put(cx);
    to[4] = paved.put(cx);
    between(a, b, null);
    to[5] = paved.put(cx);
  };
  let start = new Int32Array(6);                    // the end of the section before: its vertices are used again
  let stop = new Int32Array(6);
  let lastAt = -1;
  let lastSeed = 0;
  for (let k = top.start; k < top.start + top.count; k += 3) {
    if (k % 96 === 0) yield;
    const e = indices[k];
    if (e % 2 === 0 && indices[k + 1] === e + 2 && indices[k + 2] === e + 3 && indices[k + 3] === e && indices[k + 4] === e + 3 && indices[k + 5] === e + 1 && k + 3 < top.start + top.count) {
      // A whole section: three quads side by side.
      const dx = p[3 * e + 6] - p[3 * e];
      const dz = p[3 * e + 8] - p[3 * e + 2];
      const l = hypot(dx, dz) || 1;
      const seed = bearing(dx, dz);
      w.look(CODE.GRANITE, STONE, seed);
      cx[6] = o[6] = id;                            // another job may have used them since
      if (lastAt !== e || lastSeed !== seed) across(start, e, e + 1, -dz / l, dx / l);
      across(stop, e + 2, e + 3, -dz / l, dx / l);
      for (let q = 0; q < 6; q += 2) {
        const t = q < 4 ? w : paved;
        t.triangle(start[q], stop[q], stop[q + 1]);
        t.triangle(start[q], stop[q + 1], start[q + 1]);
      }
      [start, stop] = [stop, start];
      lastAt = e + 2;
      lastSeed = seed;
      k += 3;
      continue;
    }
    lastAt = -1;
    const v = [e, indices[k + 1], indices[k + 2]];
    // Two vertices per cross-section, the even one on the edge: the triangle runs from section s to s + 1.
    const s = 2 * (Math.min(...v) >> 1);
    const [dx, dz] = [p[3 * s + 6] - p[3 * s], p[3 * s + 8] - p[3 * s + 2]];
    w.look(CODE.GRANITE, STONE, bearing(dx, dz));
    const [edge, rest] = cut(v.map(corner), KERB);
    const [arris, flat] = cut(edge, ARRIS);
    add(out.paved, rest, id);
    add(w, flat);
    const l = Math.hypot(dx, dz) || 1;
    add(w, arris.map((c) => round(c, -dz / l, dx / l)));
  }
}

const LINE = [0.5, 0.5, 0.5, 0.5];
function lineOf(a, b, c, d) {
  LINE[0] = a;
  LINE[1] = b;
  LINE[2] = c;
  LINE[3] = d;
  return LINE;
}

/** Two rows of setts on the carriageway beside kerb i, in a decal writer, where that is a road. Generator. */
export function* buildGutter(w, world, kerbs, i) {
  const a = kerbs.vertStart[i];
  const pts = kerbs.xz.subarray(2 * a, 2 * kerbs.vertStart[i + 1]);
  const last = pts.length - 2;
  const m = mitres(pts, last > 4 && pts[0] === pts[last] && pts[1] === pts[last + 1]);
  const { surface } = world.classes;
  for (let v = 0; v < last; v += 2) {
    const x0 = pts[v];
    const z0 = pts[v + 1];
    const x1 = pts[v + 2];
    const z1 = pts[v + 3];
    const l = hypot(x1 - x0, z1 - z0);
    yield;
    temp.reset();
    if (l < 0.05) continue;
    const dx = (x1 - x0) / l;
    const dz = (z1 - z0) / l;
    if (surface[world.surfaceAt((x0 + x1) / 2 - dz * 0.6, (z0 + z1) / 2 + dx * 0.6)].family !== 'road') continue;
    w.look(CODE.GUTTER, SETTS, bearing(dx, dz));
    w.frame = { x: x0 - (dz * GUTTER) / 2, z: z0 + (dx * GUTTER) / 2, dx, dz, d0: OPEN, d1: Infinity, half: GUTTER / 2 };
    const line = follow(world, lineOf(x0, z0, x1, z1), 4, 0.012);
    const { point } = w;
    point[6] = point[7] = 0;
    let a0 = -1;
    let b0 = -1;
    for (let k = 0; k < line.length; k += 2) {
      const x = line[k];
      const z = line[k + 1];
      const t = hypot(x - x0, z - z0) / l;
      const mx = x + (m[v] + (m[v + 2] - m[v]) * t) * GUTTER;
      const mz = z + (m[v + 1] + (m[v + 3] - m[v + 1]) * t) * GUTTER;
      world.normalAt(x, z, normal);
      for (let c = 0; c < 3; c++) point[3 + c] = normal[c];
      point[0] = x; point[1] = world.heightAt(x, z) + 0.02; point[2] = z;
      const a1 = w.put(point);
      point[0] = mx; point[1] = world.heightAt(mx, mz) + 0.02; point[2] = mz;
      const b1 = w.put(point);
      if (k) {
        w.triangle(a0, b1, a1);
        w.triangle(a0, b0, b1);
      }
      a0 = a1;
      b0 = b1;
    }
    w.frame = null;
  }
}

/** The yellow tactile strip half a metre behind the edge of platform kerb i, in the decal writer. Generator: a step per piece. */
export function* buildTactile(w, world, kerbs, i) {
  w.look(CODE.TACTILE, TACTILE, 0);
  const raise = world.manifest.constants.kerbHeight;
  for (let v = kerbs.vertStart[i]; v < kerbs.vertStart[i + 1] - 1; v++) {
    const [x0, z0, x1, z1] = [kerbs.xz[2 * v], kerbs.xz[2 * v + 1], kerbs.xz[2 * v + 2], kerbs.xz[2 * v + 3]];
    const l = Math.hypot(x1 - x0, z1 - z0);
    yield;
    temp.reset();
    if (l < 0.5 || railDistance(world, (x0 + x1) / 2, (z0 + z1) / 2, 4) >= 4) continue;
    const [nx, nz] = [(z1 - z0) / l, -(x1 - x0) / l];   // left: towards the platform
    const at = (x, z, o) => [x + nx * o, z + nz * o];
    const poly = [at(x0, z0, 0.5), at(x1, z1, 0.5), at(x1, z1, 0.9), at(x0, z0, 0.9)].flat();
    const [x, z] = at(x0, z0, 0.7);
    poly.frame = { x, z, dx: (x1 - x0) / l, dz: (z1 - z0) / l, d0: OPEN, d1: Infinity, half: 0.2 };
    paint(w, world, poly, { lift: raise + 0.035 });
  }
}

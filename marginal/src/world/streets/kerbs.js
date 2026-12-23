/**
 * Raised pavements (DATA_FORMAT 7.3): the ribbon of `buildKerbMesh` with a granite kerb stone along its edge and the
 * terrain's own paving behind it, the gutter before it, and what station platforms need more: the tactile strip and the
 * paving between the two ribbons of an island. Three-free.
 */
import { buildKerbMesh } from '../data/index.js';
import { mitres } from '../data/meshbuilder.js';
import { follow } from './barriers.js';
import { paint } from './marks.js';
import { CODE, OPEN, rgb } from './writer.js';

export const KERB = 0.15;                           // width of the kerb stone, metres
const ARRIS = 0.025;                                // height and depth of its worn edge
const GUTTER = 0.25;
const STONE = rgb('#B4B0A6');
const SETTS = rgb('#7F7C76');
const TACTILE = rgb('#E2B93B');
const HARD = ['pavement', 'plaza', 'concrete', 'cobble', 'gravel'];
const normal = [0, 1, 0];
const CHUNK = 6;                                    // kerbs handed to the shared builder at a time

/** Surface class that the ground under kerb i is painted with; the pavement class when it is none of the paved ones. */
export function pavingUnder(world, kerbs, i) {
  const a = kerbs.vertStart[i];
  const b = kerbs.vertStart[i + 1] - 1;
  const v = a + ((b - a) >> 1);
  const [x0, z0] = [kerbs.xz[2 * v], kerbs.xz[2 * v + 1]];
  const [x1, z1] = [kerbs.xz[2 * v + 2], kerbs.xz[2 * v + 3]];
  const l = Math.hypot(x1 - x0, z1 - z0) || 1;
  const o = kerbs.width[i] / 2;
  const id = world.surfaceAt((x0 + x1) / 2 + ((z1 - z0) / l) * o, (z0 + z1) / 2 - ((x1 - x0) / l) * o);
  return HARD.includes(world.classes.surface[id].name) ? id : world.ids.surface.pavement;
}

/** Records i0…i1 of a section as a section of one quadrant, for the shared builder. */
const window = (kerbs, i0, i1) => ({ kerbs: { ...kerbs, qStart: [i0, i1] } });

/** Direction of a horizontal line as a seed: 0…255 for half a turn, as the granite and gutter looks read it. */
const bearing = (dx, dz) => Math.round((((Math.atan2(dz, dx) + Math.PI) % Math.PI) / Math.PI) * 255);

/**
 * Generator: kerbs i0…i1 − 1 into `out.paved` (tops), `out.solid` (stone) and `out.gutter`, where there is one. `stone`:
 * with a kerb stone on the top whose arris is worn round, and a face at the back, where the ground is 12 cm lower.
 */
export function* buildKerbs(out, world, data, i0, i1, stone) {
  const { kerbs } = data;
  for (let from = i0; from < i1;) {
    // One paving class at a time.
    const id = pavingUnder(world, kerbs, from);
    let to = from + 1;
    while (to < i1 && to - from < CHUNK && pavingUnder(world, kerbs, to) === id) to++;
    yield;
    const m = buildKerbMesh(window(kerbs, from, to), 0, world);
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
      const [ax, az, bx, bz] = [p[3 * base], p[3 * base + 2], p[3 * base + 3], p[3 * base + 5]];
      w.look(CODE.GRANITE, STONE, bearing(bx - ax, bz - az));
      first = w.n;
      for (let c = 0; c < 4; c++) {
        const q = 3 * (base + c);
        w.vertex(p[q], p[q + 1] - (c > 1 ? lower : 0), p[q + 2], n[q], n[q + 1], n[q + 2]);
      }
    }
    w.indices.push(first + v);
  }
}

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
  const mix = (a, b, at) => {
    const t = (at - a[6]) / (b[6] - a[6]);
    return a.map((v, q) => v + (b[q] - v) * t);
  };
  const put = (w, c, a) => w.vertex(c[0], c[1], c[2], c[3], c[4], c[5], a);
  const w = out.solid;
  let last = null;                                  // the end of the section before: its vertices are used again
  for (let k = top.start; k < top.start + top.count; k += 3) {
    if (k % 96 === 0) yield;
    const v = [indices[k], indices[k + 1], indices[k + 2]];
    const e = v[0];
    if (e % 2 === 0 && v[1] === e + 2 && v[2] === e + 3 && indices[k + 3] === e && indices[k + 4] === e + 3 && indices[k + 5] === e + 1 && k + 3 < top.start + top.count) {
      // A whole section: three quads side by side.
      const [a, c, d, b] = [corner(e), corner(e + 2), corner(e + 3), corner(e + 1)];
      const [dx, dz] = [c[0] - a[0], c[2] - a[2]];
      const l = Math.hypot(dx, dz) || 1;
      const seed = bearing(dx, dz);
      const ends = (from, to) => {
        const [r, i] = [mix(from, to, ARRIS), mix(from, to, KERB)];
        const o = round(from, -dz / l, dx / l);
        return [[put(w, o), put(w, r)], [put(w, r), put(w, i)], [put(out.paved, i, id), put(out.paved, to, id)]];
      };
      w.look(CODE.GRANITE, STONE, seed);
      const start = last && last.at === e && last.seed === seed ? last.ends : ends(a, b);
      const stop = ends(c, d);
      start.forEach(([p0, p1], q) => {
        const t = q < 2 ? w : out.paved;
        t.triangle(p0, stop[q][0], stop[q][1]);
        t.triangle(p0, stop[q][1], p1);
      });
      last = { at: e + 2, seed, ends: stop };
      k += 3;
      continue;
    }
    last = null;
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

/** Two rows of setts on the carriageway beside kerb i, in a decal writer, where that is a road. Generator. */
export function* buildGutter(w, world, kerbs, i) {
  const a = kerbs.vertStart[i];
  const pts = kerbs.xz.subarray(2 * a, 2 * kerbs.vertStart[i + 1]);
  const last = pts.length - 2;
  const m = mitres(pts, last > 4 && pts[0] === pts[last] && pts[1] === pts[last + 1]);
  const { surface } = world.classes;
  for (let v = 0; v < last; v += 2) {
    const [x0, z0, x1, z1] = [pts[v], pts[v + 1], pts[v + 2], pts[v + 3]];
    const l = Math.hypot(x1 - x0, z1 - z0);
    yield;
    if (l < 0.05) continue;
    const [dx, dz] = [(x1 - x0) / l, (z1 - z0) / l];
    if (surface[world.surfaceAt((x0 + x1) / 2 - dz * 0.6, (z0 + z1) / 2 + dx * 0.6)].family !== 'road') continue;
    w.look(CODE.GUTTER, SETTS, bearing(dx, dz));
    w.frame = { x: x0 - (dz * GUTTER) / 2, z: z0 + (dx * GUTTER) / 2, dx, dz, d0: OPEN, d1: Infinity, half: GUTTER / 2 };
    const line = follow(world, [x0, z0, x1, z1], 4, 0.012);
    let before = null;
    for (let k = 0; k < line.length; k += 2) {
      const [x, z] = [line[k], line[k + 1]];
      const t = Math.hypot(x - x0, z - z0) / l;
      const [mx, mz] = [(m[v] + (m[v + 2] - m[v]) * t) * GUTTER, (m[v + 1] + (m[v + 3] - m[v + 1]) * t) * GUTTER];
      world.normalAt(x, z, normal);
      const pair = [[x, z], [x + mx, z + mz]].map(([px, pz]) => w.vertex(px, world.heightAt(px, pz) + 0.02, pz, normal[0], normal[1], normal[2]));
      if (before) {
        w.triangle(before[0], pair[1], pair[0]);
        w.triangle(before[0], before[1], pair[1]);
      }
      before = pair;
    }
    w.frame = null;
  }
}

/** Points of the inner edge of kerb i, at most `step` metres apart, with the direction towards the pavement: `[x, z, nx, nz]`. */
function innerEdge(kerbs, i, step) {
  const pts = kerbs.xz.subarray(2 * kerbs.vertStart[i], 2 * kerbs.vertStart[i + 1]);
  const m = mitres(pts, false);
  const width = kerbs.width[i];
  const out = [];
  for (let v = 0; v < pts.length - 2; v += 2) {
    const [dx, dz] = [pts[v + 2] - pts[v], pts[v + 3] - pts[v + 1]];
    const l = Math.hypot(dx, dz) || 1;
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = v ? 1 : 0; k <= n; k++) {
      const t = k / n;
      const [mx, mz] = [m[v] + (m[v + 2] - m[v]) * t, m[v + 1] + (m[v + 3] - m[v + 1]) * t];
      out.push([pts[v] + dx * t - mx * width, pts[v + 1] + dz * t - mz * width, dz / l, -dx / l]);
    }
  }
  return out;
}

const ISLAND = 7;                                   // metres between the ribbons of an island platform, at most

/**
 * An island platform is stored as two ribbons that leave a trough between them: its paving, from the inner edge of
 * platform kerb i to that of the platform kerbs of the tile that face it. Generator.
 */
export function* buildIsland(w, world, kerbs, i, platform = (k) => isPlatform(world, kerbs, k)) {
  const raise = world.manifest.constants.kerbHeight;
  const id = pavingUnder(world, kerbs, i);
  const mine = innerEdge(kerbs, i, 2);
  for (let j = i + 1; j < kerbs.count; j++) {
    const v = 2 * kerbs.vertStart[j];
    if (Math.abs(kerbs.xz[v] - mine[0][0]) + Math.abs(kerbs.xz[v + 1] - mine[0][1]) > 600 || !platform(j)) continue;
    const other = innerEdge(kerbs, j, 2);
    yield;
    /** The point of the other edge straight across from one of mine, or null. */
    const across = ([x, z, nx, nz]) => {
      let best = null;
      let at = ISLAND;
      for (let k = 1; k < other.length; k++) {
        const [ax, az, ox, oz] = other[k];
        if (ox * nx + oz * nz > -0.8) continue;       // it has to look back at us
        const [bx, bz] = other[k - 1];
        const [ex, ez] = [bx - ax, bz - az];
        const det = nx * ez - nz * ex;
        if (Math.abs(det) < 1e-6) continue;
        const d = ((ax - x) * ez - (az - z) * ex) / det;       // along my normal
        const t = ((ax - x) * nz - (az - z) * nx) / det;       // along the piece
        if (t < -1e-3 || t > 1.001 || d < 0.02 || d >= at) continue;
        at = d;
        best = [x + nx * d, z + nz * d];
      }
      return best;
    };
    let before = null;
    for (let k = 0; k < mine.length; k++) {
      const p = mine[k];
      const q = across(p);
      const now = q && [p, q];
      if (k % 4 === 0) yield;
      if (now && before) {
        const cells = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2.5));
        const at = ([a, b], t) => {
          const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          return [x, world.heightAt(x, z) + raise, z];
        };
        for (let c = 0; c < cells; c++) {
          const corners = [at(before, c / cells), at(now, c / cells), at(now, (c + 1) / cells), at(before, (c + 1) / cells)];
          const v0 = w.n;
          for (const r of corners) w.vertex(r[0], r[1], r[2], 0, 1, 0, id);
          const [a, b, d] = corners;
          if ((b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]) > 0) w.indices.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          else w.indices.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        }
      }
      before = now;
    }
  }
}

const bounds = new WeakMap();

/** Bounding box of track t. */
function boundsOf(rail, t) {
  let all = bounds.get(rail);
  if (!all) {
    all = Array.from({ length: rail.count }, (_, k) => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (let v = rail.vertStart[k]; v < rail.vertStart[k + 1]; v++) {
        b[0] = Math.min(b[0], rail.xz[2 * v]);
        b[1] = Math.min(b[1], rail.xz[2 * v + 1]);
        b[2] = Math.max(b[2], rail.xz[2 * v]);
        b[3] = Math.max(b[3], rail.xz[2 * v + 1]);
      }
      return b;
    });
    bounds.set(rail, all);
  }
  return all[t];
}

/** Distance from a point to the nearest railway track, up to `limit`. */
export function railDistance(world, x, z, limit = 6) {
  const { rail } = world.roads;
  let best = limit;
  for (let t = 0; t < rail.count; t++) {
    const [bx0, bz0, bx1, bz1] = boundsOf(rail, t);
    if (x < bx0 - limit || x > bx1 + limit || z < bz0 - limit || z > bz1 + limit) continue;
    for (let v = rail.vertStart[t]; v < rail.vertStart[t + 1] - 1; v++) {
      const [x0, z0, x1, z1] = [rail.xz[2 * v], rail.xz[2 * v + 1], rail.xz[2 * v + 2], rail.xz[2 * v + 3]];
      if (Math.min(x0, x1) > x + best || Math.max(x0, x1) < x - best || Math.min(z0, z1) > z + best || Math.max(z0, z1) < z - best) continue;
      const [dx, dz] = [x1 - x0, z1 - z0];
      const f = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x0 + dx * f - x, z0 + dz * f - z));
    }
  }
  return best;
}

const platforms = new WeakMap();

/** Is kerb i the edge of a station platform? True where a track runs within 3.2 m of the middle of the line. */
export function isPlatform(world, kerbs, i) {
  let known = platforms.get(kerbs);
  if (!known) platforms.set(kerbs, known = new Int8Array(kerbs.count));
  if (!known[i]) known[i] = besideTrack(world, kerbs, i) ? 1 : -1;
  return known[i] > 0;
}

function besideTrack(world, kerbs, i) {
  if (!world.roads.rail.count || kerbs.width[i] < 1.2) return false;
  const v = (kerbs.vertStart[i] + kerbs.vertStart[i + 1] - 1) >> 1;
  const x = (kerbs.xz[2 * v] + kerbs.xz[2 * v + 2]) / 2;
  const z = (kerbs.xz[2 * v + 1] + kerbs.xz[2 * v + 3]) / 2;
  return railDistance(world, x, z, 3.2) < 3.2;
}

/** The yellow tactile strip half a metre behind the edge of platform kerb i, in the decal writer. Generator: a step per piece. */
export function* buildTactile(w, world, kerbs, i) {
  w.look(CODE.TACTILE, TACTILE, 0);
  const raise = world.manifest.constants.kerbHeight;
  for (let v = kerbs.vertStart[i]; v < kerbs.vertStart[i + 1] - 1; v++) {
    const [x0, z0, x1, z1] = [kerbs.xz[2 * v], kerbs.xz[2 * v + 1], kerbs.xz[2 * v + 2], kerbs.xz[2 * v + 3]];
    const l = Math.hypot(x1 - x0, z1 - z0);
    yield;
    if (l < 0.5 || railDistance(world, (x0 + x1) / 2, (z0 + z1) / 2, 4) >= 4) continue;
    const [nx, nz] = [(z1 - z0) / l, -(x1 - x0) / l];   // left: towards the platform
    const at = (x, z, o) => [x + nx * o, z + nz * o];
    const poly = [at(x0, z0, 0.5), at(x1, z1, 0.5), at(x1, z1, 0.9), at(x0, z0, 0.9)].flat();
    const [x, z] = at(x0, z0, 0.7);
    poly.frame = { x, z, dx: (x1 - x0) / l, dz: (z1 - z0) / l, d0: OPEN, d1: Infinity, half: 0.2 };
    paint(w, world, poly, { lift: raise + 0.035 });
  }
}

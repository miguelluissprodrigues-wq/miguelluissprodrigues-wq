/**
 * Roof surfaces for any footprint: flat, hip, gable, pyramid from a straight skeleton; shed,
 * sawtooth and lean-to as sloping planes trimmed to the footprint. No three except earcut.
 *
 * `buildRoof(b)` (in parts: `roofSteps`) returns
 * `{ pitched, faces, lines, top(p, q), rings }`:
 * - `faces`: `{ points: [x, y, z][], tris: [a, b, c][], ux, uz, ox, oz, slope }`, ring orientation as in
 *   the data (triangles face up); (ux, uz) runs along the eave, (ox, oz) lies on it;
 * - `lines`: outer edges `{ a: [x, y, z], b, wall: [p, q], rake }` for fascia and soffit;
 * - `ridges`: `[a, b]` pairs of points of ridges and hips;
 * - `top(p, q)`: profile `[t, y]…` of the wall between two points of the footprint.
 */
import { ShapeUtils, Vector2 } from 'three';
import { cornerVelocity, edgeOf, finish, ringArea, skeletonSteps } from './skeleton.js';

const MAX_RISE = 4.4;                               // a wide building gets a lower pitch instead
const SAME = 0.6;                                   // metres between eaves that count as one height
const FLAT = 0.015;                                 // metres a vertex may lie off a straight eave and be left out of it
const COARSE = 0.12;                                // the same when the skeleton of the exact outline fails
const GENTLE = 0.12;                                // sine of a bend within one side of a roof (7°)…
const SIDE = 0.35;                                  // …and of the bend of a whole side (20°)
const LEAN = 0.21;                                  // slope of a lean-to

/** Points for earcut, kept: it reads them and nothing else does. */
const stock = [];
const PLAIN = [[1, 2, 0], [1, 0, 2]];               // as earcut begins

/** Triangles of a polygon with holes, in the orientation of the data (facing up). */
export function triangulate(rings) {
  const [outer] = rings;
  if (rings.length === 1 && outer.length === 3) {
    const s = turn(outer[0], outer[1], outer[2]);
    return Math.abs(s) < 1e-7 ? [] : [PLAIN[s < 0 ? 0 : 1].slice()];
  }
  let used = 0;
  const contour = [];
  for (const r of rings) {
    const c = [];
    for (const p of r) {
      if (used === stock.length) stock.push(new Vector2());
      c.push(stock[used++].set(p[0], p[1]));
    }
    contour.push(c);
  }
  const flat = rings.length === 1 ? outer : rings.flat();
  const holes = contour.splice(1);
  const out = [];
  for (const t of ShapeUtils.triangulateShape(contour[0], holes)) {
    const s = turn(flat[t[0]], flat[t[1]], flat[t[2]]);
    if (Math.abs(s) < 1e-7) continue;
    if (!(s < 0)) {
      const b = t[1];
      t[1] = t[2];
      t[2] = b;
    }
    out.push(t);
  }
  return out;
}

const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);

const byPlace = (a, b) => a[0] - b[0] || a[1] - b[1];
const hull = [];
/** One side of the hull of sorted points, appended to `hull`. */
function halfHull(pts, from, to, step) {
  const first = hull.length;
  for (let i = from; i !== to; i += step) {
    const p = pts[i];
    while (hull.length - first > 1) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
      hull.pop();
    }
    hull.push(p);
  }
  hull.pop();
}

/** Minimum-area rectangle: centre, unit long axis, half length and half width. */
export function minAreaRect(points) {
  const pts = points.slice().sort(byPlace);
  hull.length = 0;
  halfHull(pts, 0, pts.length, 1);
  halfHull(pts, pts.length - 1, -1, -1);
  let least = Infinity;
  let ux = NaN; let uz = NaN; let s0 = NaN; let s1 = NaN; let s2 = NaN; let s3 = NaN;
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i];
    const b = hull[(i + 1) % hull.length];
    const lx = b[0] - p[0];
    const lz = b[1] - p[1];
    const l = Math.sqrt(lx * lx + lz * lz);
    if (l < 1e-6) continue;
    const x = lx / l;
    const z = lz / l;
    let a0 = Infinity; let a1 = -Infinity; let c0 = Infinity; let c1 = -Infinity;
    for (let k = 0; k < hull.length; k++) {
      const q = hull[k];
      const a = q[0] * x + q[1] * z;
      const c = -q[0] * z + q[1] * x;
      if (a < a0) a0 = a;
      if (a > a1) a1 = a;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
    }
    const area = (a1 - a0) * (c1 - c0);
    if (area >= least - 1e-6) continue;
    least = area;
    ux = x; uz = z; s0 = a0; s1 = a1; s2 = c0; s3 = c1;
  }
  hull.length = 0;
  const a = (s0 + s1) / 2;
  const c = (s2 + s3) / 2;
  const hl = (s1 - s0) / 2;
  const hw = (s3 - s2) / 2;
  const cx = a * ux - c * uz;
  const cz = a * uz + c * ux;
  return hl >= hw ? { cx, cz, ux, uz, hl, hw } : { cx, cz, ux: -uz, uz: ux, hl: hw, hw: hl };
}

/** Indices of the vertices of a closed ring to keep so that none left out lies more than `tol` from its chord. */
function simplify(ring, tol) {
  const n = ring.length;
  const bend = (k) => {
    const e = ring[(k + n - 1) % n];
    const f = ring[k];
    return e.dx * f.dx + e.dz * f.dz;
  };
  let start = 0;                                    // the sharpest corner: no straight run wraps around it
  for (let k = 1; k < n; k++) if (bend(k) < bend(start)) start = k;
  const at = (k) => ring[(start + k) % n].p;
  /** The vertex between two others that lies farthest from their chord, -1 when none is farther than `most`. */
  const far = (from, to, most) => {
    const a = at(from);
    const ax = a[0];
    const az = a[1];
    const dx = at(to)[0] - ax;
    const dz = at(to)[1] - az;
    const l2 = dx * dx + dz * dz;
    let best = most;
    let k = -1;
    for (let j = from + 1; j < to; j++) {
      const p = at(j);
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / l2)) : 0;
      const ex = ax + dx * t - p[0];
      const ez = az + dz * t - p[1];
      const d = Math.sqrt(ex * ex + ez * ez);
      if (d <= best) continue;
      best = d;
      k = j;
    }
    return k;
  };
  // In order: what lies before a vertex is kept before it.
  const keep = [0];
  const cut = (from, to) => {
    const k = far(from, to, tol);
    if (k < 0) return;
    cut(from, k);
    keep.push(k);
    cut(k, to);
  };
  const half = far(0, n, -1);                       // the vertex furthest from the first splits the ring in two
  cut(0, half);
  keep.push(half);
  cut(half, n);
  return { start, keep };
}

/**
 * The outline a roof is built on: the rings without the vertices that lie within `tol` metres of the wall
 * between their neighbours. Per edge `{ p, l, shut, touch, group, walls }`: `touch` = stretches `[from, to]`
 * with a neighbour as high, `walls` = the footprint edges behind it. Edges that follow each other with
 * gentle bends form a `group`; it is one side of the roof, so `shut` (behind a neighbour as high) is its own.
 */
export function roofOutline(b, tol = FLAT) {
  const high = (e) => (e.party ? !(e.other < b.eave - SAME) : e.close >= b.eave - SAME);
  return b.rings.map((ring) => {
    const n = ring.length;
    if (n < 3) return [];
    const { start, keep } = simplify(ring, tol);
    const edges = keep.map((from, j) => {
      const walls = [];
      for (let k = from, to = keep[j + 1] ?? n; k < to; k++) walls.push(ring[(start + k) % n]);
      const touch = [];
      let at = 0;
      for (const e of walls) {
        if (high(e)) {
          const last = touch[touch.length - 1];
          if (last && at - last[1] < 0.3) last[1] = at + e.l;
          else touch.push([at, at + e.l]);
        }
        at += e.l;
      }
      const { p } = walls[0];
      const { q } = walls[walls.length - 1];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return { p, q, l: at, dx: (q[0] - p[0]) / l, dz: (q[1] - p[1]) / l, touch, walls, shut: false, group: 0 };
    });
    let group = -1;
    let first = null;
    edges.forEach((e, k) => {
      const prev = edges[k - 1];
      const along = (f, most) => Math.abs(f.dx * e.dz - f.dz * e.dx) < most && f.dx * e.dx + f.dz * e.dz > 0;
      if (!prev || !along(prev, GENTLE) || !along(first, SIDE)) {
        group++;
        first = e;
      }
      e.group = group;
    });
    for (let g = 0; g <= group; g++) {
      const side = edges.filter((e) => e.group === g);
      const l = side.reduce((s, e) => s + e.l, 0);
      const behind = side.reduce((s, e) => s + e.walls.reduce((t, w) => t + (w.party && high(w) ? w.l : 0), 0), 0);
      for (const e of side) e.shut = behind > 0.5 * l;
    }
    return edges;
  }).filter((ring) => ring.length >= 3);
}

/** Level strips at the eave between a coarse outline and the walls that stand outside it. */
export function eaveStrips(outline, y) {
  const out = [];
  for (const { p, dx, dz, walls } of outline.flat()) {
    const at = ([x, z]) => ({ x, z, s: (x - p[0]) * dx + (z - p[1]) * dz, d: -(x - p[0]) * dz + (z - p[1]) * dx });
    for (const w of walls) {
      let [a, c] = [at(w.p), at(w.q)];
      if (Math.max(a.d, c.d) < 1e-3) continue;
      const cross = () => {
        const t = a.d / (a.d - c.d);
        return { x: a.x + (c.x - a.x) * t, z: a.z + (c.z - a.z) * t, s: a.s + (c.s - a.s) * t, d: 0 };
      };
      if (a.d < 0) a = cross();
      else if (c.d < 0) c = cross();
      const foot = (v) => [p[0] + dx * v.s, y, p[1] + dz * v.s];
      const points = [[a.x, y, a.z], [c.x, y, c.z], foot(c), foot(a)];
      out.push({ points, tris: triangulate([points.map((v) => [v[0], v[2]])]), ux: dx, uz: dz, ox: p[0], oz: p[1], y0: y, slope: 0, soup: true });
    }
  }
  return out.filter((f) => f.tris.length);
}

/** Move every edge outwards by its own distance; null when the outline does not survive it. */
export function growRings(rings, by) {
  const out = [];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const n = ring.length;
    const e = [];
    for (let k = 0; k < n; k++) e.push(edgeOf(ring[k], ring[(k + 1) % n], -by[r][k]));
    const moved = [];
    for (let k = 0; k < n; k++) {
      const v = cornerVelocity(e[(k + n - 1) % n], e[k]);
      if (!v || !(Math.sqrt(v[0] * v[0] + v[1] * v[1]) < 4)) return null;
      v[0] = ring[k][0] + v[0];
      v[1] = ring[k][1] + v[1];
      moved.push(v);
    }
    for (let k = 0; k < n; k++) {
      const q = moved[(k + 1) % n];
      if ((q[0] - moved[k][0]) * e[k].dx + (q[1] - moved[k][1]) * e[k].dz < 0.02) return null;
    }
    out.push(moved);
  }
  return crosses(out) ? null : out;
}

function crosses(rings) {
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const n = ring.length;
    for (let k = 0; k < n; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % n];
      const x0 = Math.min(a[0], b[0]);
      const x1 = Math.max(a[0], b[0]);
      for (let r2 = r; r2 < rings.length; r2++) {
        const other = rings[r2];
        const m = other.length;
        for (let k2 = r2 === r ? k + 1 : 0; k2 < m; k2++) {
          const c = other[k2];
          const d = other[(k2 + 1) % m];
          if ((c[0] > x1 && d[0] > x1) || (c[0] < x0 && d[0] < x0)) continue;
          if (r === r2 && ((k + 1) % n === k2 || (k2 + 1) % n === k)) continue;
          if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0) return true;
        }
      }
    }
  }
  return false;
}

/** Gable ends as groups of the outer ring: convex on both corners, between two facing sloped sides that are longer. */
function gables(outline) {
  const ring = outline[0].filter((v, k, all) => !k || v.group !== all[k - 1].group);
  const n = ring.length;
  const chosen = new Set();
  if (n < 3) return chosen;
  const e = ring.map((v, k) => edgeOf(v.p, ring[(k + 1) % n].p));
  const order = ring.map((_, k) => k).sort((a, b) => e[a].l - e[b].l || a - b);
  for (const k of order) {
    const a = (k + n - 1) % n;
    const c = (k + 1) % n;
    if (ring[k].shut || ring[a].shut || ring[c].shut || chosen.has(a) || chosen.has(c)) continue;
    const convex = (f, g) => f.nx * g.nz - f.nz * g.nx < -0.3;
    if (!convex(e[a], e[k]) || !convex(e[k], e[c])) continue;
    if (e[a].dx * e[c].dx + e[a].dz * e[c].dz > -0.85) continue;
    if (e[k].l > 16 || e[k].l > 1.35 * Math.max(e[a].l, e[c].l)) continue;
    chosen.add(k);
  }
  return chosen;
}

function* pitchedFaces(b, outline, tan, overhang, rake) {
  const gable = b.roof.name === 'gable' ? gables(outline) : new Set();
  const plain = outline.map((ring) => ring.map((v) => v.p));
  const attempts = [
    { zero: (r, k) => outline[r][k].shut || (r === 0 && gable.has(outline[r][k].group)), over: true },
    { zero: (r, k) => outline[r][k].shut || (r === 0 && gable.has(outline[r][k].group)), over: false },
    { zero: (r, k) => outline[r][k].shut, over: false },
    { zero: () => false, over: false },
  ];
  for (const { zero, over } of attempts) {
    if (over && !(overhang > 0)) continue;
    const speeds = outline.map((ring, r) => ring.map((_, k) => (zero(r, k) ? 0 : 1)));
    if (!speeds.some((s) => s.includes(1))) continue;
    let rings = plain;
    // A gable end that touches a neighbour as high somewhere does not stick out at all.
    const flush = (ring, group) => ring.some((v) => v.group === group && (v.shut || v.touch.length));
    const by = outline.map((ring, r) => ring.map((v, k) => (!over ? 0 : speeds[r][k] ? overhang : flush(ring, v.group) ? 0 : rake)));
    if (over) {
      rings = growRings(plain, by);
      yield;
      if (!rings) continue;
    }
    const s = yield* skeletonSteps(rings, speeds);
    if (!s) continue;
    const k = Math.min(tan, MAX_RISE / Math.max(s.depth, 0.1));
    const y0 = b.eave - (over ? overhang : 0) * k;
    const lines = [];
    const faces = s.faces.map(({ edge, points }) => {
      const [r, j] = edge;
      const [p, q] = points;
      const l = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
      const { touch = [], l: wall } = outline[r][j];
      const w0 = plain[r][j];
      const w1 = plain[r][(j + 1) % plain[r].length];
      let base = [p, q];
      if (over && touch.length) {                   // no eave over the neighbour: step back to the wall there
        const ux = (q[0] - p[0]) / l;
        const uz = (q[1] - p[1]) / l;
        const on = (d, out) => [w0[0] + ux * d + (out ? -uz * overhang : 0), w0[1] + uz * d + (out ? ux * overhang : 0), out ? 0 : overhang];
        base = touch[0][0] < 0.1 ? [] : [p];
        let from = touch[0][0] < 0.1 ? null : [p, w0];
        for (const [t0, t1] of touch) {
          if (from) {
            base.push(on(t0, true));
            lines.push({ a: from[0], b: on(t0, true), wall: [from[1], on(t0, false)], rake: false, y: y0 });
          }
          base.push(on(t0, false), on(t1, false));
          from = null;
          if (t1 < wall - 0.1) {
            base.push(on(t1, true));
            from = [on(t1, true), on(t1, false)];
          }
        }
        if (from) {
          base.push(q);
          lines.push({ a: from[0], b: q, wall: [from[1], w1], rake: false, y: y0 });
        }
      } else if (over) lines.push({ a: p, b: q, wall: [w0, w1], rake: false, y: y0 });
      const all = base.length === 2 && base[0] === p && base[1] === q ? points : [...base, ...points.slice(2)];
      const tris = triangulate([all]);
      const lifted = [];
      for (const v of all) lifted.push([v[0], y0 + k * v[2], v[1]]);
      return {
        points: lifted, tris,
        ux: (q[0] - p[0]) / l, uz: (q[1] - p[1]) / l, ox: p[0], oz: p[1], y0, slope: k, edge,
      };
    });
    if (over) {
      rings.forEach((ring, r) => ring.forEach((p, j) => {
        if (speeds[r][j] || !(by[r][j] > 0)) return;
        const m = (j + 1) % ring.length;
        lines.push({ a: p, b: ring[m], wall: [plain[r][j], plain[r][m]], rake: true, y: y0 });
      }));
    }
    return { faces, lines, slope: k };
  }
  return null;
}

/** Part of a convex polygon of [x, z] on the side `na·x + nb·z + c ≥ 0`. */
function clip(points, [na, nb, c]) {
  const out = [];
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const p = points[j];
    const q = points[i];
    const dp = na * p[0] + nb * p[1] + c;
    const dq = na * q[0] + nb * q[1] + c;
    if ((dp >= 0) !== (dq >= 0)) out.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)]);
    if (dq >= 0) out.push(q);
  }
  return out;
}

/** Sloping strips across the axis (ax, az): `count` teeth, each rising from `eave` by `slope`. */
function planeFaces(rings, ax, az, slope, eave, count = 1) {
  const tris = triangulate(rings);
  const flat = rings.flat();
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of rings[0]) {
    lo = Math.min(lo, p[0] * ax + p[1] * az);
    hi = Math.max(hi, p[0] * ax + p[1] * az);
  }
  const w = (hi - lo) / count;
  const faces = [];
  for (let j = 0; j < count; j++) {
    const from = lo + j * w;
    const points = [];
    const out = [];
    for (const t of tris) {
      let part = t.map((k) => flat[k]);
      if (count > 1) {
        part = clip(part, [ax, az, -from]);
        if (part.length > 2) part = clip(part, [-ax, -az, from + w]);
        if (part.length < 3) continue;
      }
      const at = points.length;
      for (const p of part) points.push([p[0], eave + slope * (p[0] * ax + p[1] * az - from), p[1]]);
      for (let k = 2; k < part.length; k++) {
        const [p, q, r] = [part[0], part[k - 1], part[k]];
        if (Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) > 1e-5) out.push([at, at + k - 1, at + k]);
      }
    }
    // The eave lies at the low end; (ux, uz) keeps the roof on the inner side of it, as in the skeleton.
    faces.push({ points, tris: out, ux: -az, uz: ax, ox: ax * from, oz: az * from, y0: eave, slope, soup: true });
  }
  return { faces, slope, axis: [ax, az], lo, w };
}

/** @param {object} b from `readBuilding` @param {{ overhang?: boolean }} [o] */
export const buildRoof = (b, o) => finish(roofSteps(b, o));

/** `buildRoof` as a generator that yields between its parts. */
export function* roofSteps(b, { overhang = true } = {}) {
  const plain = b.rings.map((ring) => ring.map((e) => e.p));
  const flat = () => {
    const tris = triangulate(plain);
    const points = plain.flat().map((p) => [p[0], b.eave, p[1]]);
    return {
      pitched: false, slope: 0, lines: [], ridges: [], rise: 0,
      faces: [{ points, tris, ux: 1, uz: 0, ox: points[0][0], oz: points[0][2], y0: b.eave, slope: 0, soup: true }],
      top: () => [[0, b.eave], [1, b.eave]],
    };
  };
  const name = b.roof.name;
  const tan = Math.tan((b.roof.pitch * Math.PI) / 180);

  let planes = null;
  if (b.is.annex) {
    const host = b.rings[0].filter((e) => e.party && !(e.other < b.eave + 0.4)).sort((p, q) => q.l - p.l)[0];
    let to = host && [host.nx, host.nz];
    if (!to) {                                      // a shed in the garden: most of them have a sloping roof
      if (b.seed % 4 === 0 || b.rings[0].length > 8) return flat();
      const r = minAreaRect(plain[0]);
      to = b.seed % 8 < 4 ? [-r.uz, r.ux] : [r.uz, -r.ux];
    }
    planes = planeFaces(plain, ...to, Math.min(LEAN, 0.7 / extent(plain[0], ...to)), b.eave);
  } else if (name === 'shed' || name === 'sawtooth') {
    const r = minAreaRect(plain[0]);
    if (name === 'shed') planes = planeFaces(plain, -r.uz, r.ux, Math.min(tan, 3.2 / (2 * r.hw)), b.eave);
    else {
      const count = Math.max(1, Math.round((2 * r.hl) / 8));
      planes = planeFaces(plain, r.ux, r.uz, Math.min(tan, (2.6 * count) / (2 * r.hl)), b.eave, count);
    }
  }
  if (planes) {
    const { axis: [ax, az], lo, w, slope } = planes;
    const count = planes.faces.length;
    return {
      pitched: true, slope, lines: [], ridges: [], faces: planes.faces, rise: slope * w, teeth: count > 1 ? planes : null,
      top(p, q) {
        const s = (x) => x[0] * ax + x[1] * az - lo;
        const a = s(p);
        const c = s(q);
        const y = (v, j) => b.eave + slope * (v - j * w);
        if (count === 1) return [[0, y(a, 0)], [1, y(c, 0)]];
        const tooth = (v) => Math.min(count - 1, Math.max(0, Math.floor(v / w)));
        const mid = (a + c) / 2;
        if (Math.abs(c - a) < 0.05) return [[0, y(a, tooth(mid))], [1, y(c, tooth(mid))]];
        const up = c > a;
        const out = [[0, y(a, tooth(a + (up ? 1e-3 : -1e-3)))]];
        for (let j = tooth(a + (up ? 1e-3 : -1e-3)), end = tooth(c - (up ? 1e-3 : -1e-3)); j !== end; j += up ? 1 : -1) {
          const cut = (up ? j + 1 : j) * w;
          const t = (cut - a) / (c - a);
          out.push([t, y(cut, j)], [t, y(cut, up ? j + 1 : j - 1)]);
        }
        out.push([1, y(c, tooth(c - (up ? 1e-3 : -1e-3)))]);
        return out;
      },
    };
  }
  if (!(tan > 0)) return flat();

  const over = overhang ? b.roof.overhang : 0;
  let built = null;
  for (const tol of [FLAT, COARSE]) {
    const outline = roofOutline(b, tol);
    if (outline.length !== b.rings.length || !covers(b, outline, tol)) continue;
    built = yield* pitchedFaces(b, outline, tan, tol === FLAT ? over : 0, Math.min(over, 0.25));
    if (!built) continue;
    if (tol !== FLAT) built.faces.push(...eaveStrips(outline, b.eave));
    break;
  }
  if (!built) return { ...flat(), failed: true };
  const { faces, lines, slope } = built;
  let rise = 0;
  for (const f of faces) for (const p of f.points) rise = Math.max(rise, p[1] - b.eave);
  let ridges = null;
  return {
    pitched: true, faces, lines, slope, rise, top: (p, q) => profile(faces, b.eave, p, q),
    get ridges() { return ridges ??= ridgesOf(faces, b.eave); },         // only the near level has tiles on them
  };
}

/** Does an outline enclose the area of the footprint, but for the vertices left out? The skeleton fills the outline. */
function covers(b, outline, tol) {
  const area = (rings) => rings.reduce((s, r) => s + ringArea(r.map((v) => v.p)), 0);
  const length = b.rings.flat().reduce((s, e) => s + e.l, 0);
  return Math.abs(area(outline) - area(b.rings)) <= tol * length + 0.01;
}

function extent(ring, ax, az) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of ring) {
    lo = Math.min(lo, p[0] * ax + p[1] * az);
    hi = Math.max(hi, p[0] * ax + p[1] * az);
  }
  return Math.max(hi - lo, 0.5);
}

/** Edges shared by two faces that stand out (ridges and hips, not valleys). */
function ridgesOf(faces, eave) {
  const seen = new Map();
  const [x0, , z0] = faces[0].points[0];
  // Corners to 2 cm as whole numbers from the first corner: up to 650 m either way.
  const corner = (p) => (Math.round((p[0] - x0) * 50) + 32768) * 65536 + Math.round((p[2] - z0) * 50) + 32768;
  const out = [];
  for (const f of faces) {
    f.points.forEach((p, k) => {
      const q = f.points[(k + 1) % f.points.length];
      if (Math.max(p[1], q[1]) < eave + 0.3) return;
      const a = corner(p);
      const c0 = corner(q);
      const [low, high] = a < c0 ? [a, c0] : [c0, a];
      let ends = seen.get(low);
      if (!ends) seen.set(low, ends = new Map());
      const g = ends.get(high);
      if (!g) {
        ends.set(high, f);
        return;
      }
      // Convex when the eave of the one face lies further from the other's plane: test by a point of f in g's plane.
      const c = centre(f);
      const over = g.slope * ((c[0] - g.ox) * g.uz - (c[2] - g.oz) * g.ux) + g.y0;
      if (over > c[1] + 0.02 && Math.hypot(p[0] - q[0], p[2] - q[2]) > 0.4) out.push([p, q]);
    });
  }
  return out;
}

/** Mean of the corners of a face. */
export function centre(f) {
  const c = [0, 0, 0];
  for (const p of f.points) for (let k = 0; k < 3; k++) c[k] += p[k] / f.points.length;
  return c;
}

/** Height of the plane of a skeleton face at (x, z). */
export const planeAt = (f, x, z) => f.y0 + f.slope * ((x - f.ox) * f.uz - (z - f.oz) * f.ux);

function insideFace(f, x, z) {
  let inside = false;
  const n = f.points.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = f.points[i];
    const b = f.points[j];
    if (a[2] > z !== b[2] > z && x < ((b[0] - a[0]) * (z - a[2])) / (b[2] - a[2]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Height of a pitched roof at a point, NaN outside it. */
export function roofHeight(faces, x, z) {
  for (const f of faces) if (insideFace(f, x, z)) return planeAt(f, x, z);
  return NaN;
}

/** Top of the wall p → q under a skeleton roof: `[t, y]` with an entry at every bend. */
function profile(faces, eave, p, q) {
  const lx = q[0] - p[0];
  const lz = q[1] - p[1];
  const l = Math.sqrt(lx * lx + lz * lz);
  const dx = lx / l;
  const dz = lz / l;
  const ax = p[0] + dz * 0.02;                      // 2 cm inside: a gable wall is itself an edge of the roof
  const az = p[1] - dx * 0.02;
  const end = (t) => {
    const h = roofHeight(faces, ax + dx * l * t, az + dz * l * t);
    return Number.isNaN(h) ? eave : Math.max(h, eave);
  };
  const e = Math.min(0.02 / l, 0.05);
  const all = [[0, end(e)]];
  for (let i = 0; i < faces.length; i++) {
    const { points } = faces[i];
    let b = points[0];
    let db = (b[0] - ax) * dz - (b[2] - az) * dx;
    for (let k = 1; k <= points.length; k++) {
      const a = b;
      const da = db;
      b = points[k < points.length ? k : 0];
      db = (b[0] - ax) * dz - (b[2] - az) * dx;
      if (da > 0 === db > 0) continue;
      const s = da / (da - db);
      const t = ((a[0] + (b[0] - a[0]) * s - ax) * dx + (a[2] + (b[2] - a[2]) * s - az) * dz) / l;
      if (!(t > 0.002 && t < 0.998)) continue;
      // Into its place: there are two or three.
      const cut = [t, Math.max(a[1] + (b[1] - a[1]) * s, eave)];
      let j = all.push(cut) - 1;
      for (; j > 1 && all[j - 1][0] > t; j--) all[j] = all[j - 1];
      all[j] = cut;
    }
  }
  all.push([1, end(1 - e)]);
  // Drop what lies on a straight line, and snap heights that are the eave but for the 2 cm.
  for (let k = 0; k < all.length; k++) if (all[k][1] < eave + 0.03) all[k][1] = eave;
  let n = 1;
  for (let k = 1; k < all.length; k++) {
    if (k < all.length - 1) {
      const a = all[n - 1];
      if (all[k][0] - a[0] < 1e-3) continue;
      const c = all[k + 1];
      if (c[0] - a[0] > 1e-6 && Math.abs(a[1] + ((c[1] - a[1]) * (all[k][0] - a[0])) / (c[0] - a[0]) - all[k][1]) < 0.02) continue;
    }
    all[n++] = all[k];
  }
  all.length = n;
  return all;
}

/** Largest inner offset ring of a flat roof for its parapet: rings moved inwards by `by`, or null. */
export const shrinkRings = (rings, by) => growRings(rings, by.map((r) => r.map((d) => -d)));

export { ringArea };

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
 * - `top(p, q)`: profile `[t, y]…` of the wall between two points of the footprint, true until the slice of the job ends (`temp`).
 * With an arena (`data/arena.js`) all of it is true until the arena is reset.
 */
import { ShapeUtils, Vector2 } from 'three';
import { FREE, hypot, sort, temp } from '../data/arena.js';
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

const triangle = (arena, a, b, c) => {
  const t = arena.list(3);
  t[0] = a;
  t[1] = b;
  t[2] = c;
  return t;
};

/** Triangles of a polygon with holes, in the orientation of the data (facing up). */
export function triangulate(rings, arena = FREE) {
  const [outer] = rings;
  if (rings.length === 1 && outer.length === 3) {   // as earcut begins
    const s = turn(outer[0], outer[1], outer[2]);
    const out = arena.list(Math.abs(s) < 1e-7 ? 0 : 1);
    if (out.length) out[0] = s < 0 ? triangle(arena, 1, 2, 0) : triangle(arena, 1, 0, 2);
    return out;
  }
  if (rings.length === 1 && outer.length <= EARS && clipEars(outer)) {
    const from = arena.top;
    for (let k = 0; k < found; k += 3) {
      const [i, j, m] = [earOf[k], earOf[k + 1], earOf[k + 2]];
      const s = turn(outer[i], outer[j], outer[m]);
      if (Math.abs(s) < 1e-7) continue;
      arena.push(s < 0 ? triangle(arena, i, j, m) : triangle(arena, i, m, j));
    }
    return arena.since(from);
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
  const from = arena.top;
  for (const t of ShapeUtils.triangulateShape(contour[0], holes)) {
    const s = turn(flat[t[0]], flat[t[1]], flat[t[2]]);
    if (Math.abs(s) < 1e-7) continue;
    if (!(s < 0)) {
      const b = t[1];
      t[1] = t[2];
      t[2] = b;
    }
    arena.push(t);
  }
  return arena.since(from);
}

// The faces of roofs are small and without holes. Their triangles are cut off here, one ear after the other, in the order in which earcut
// takes them, without its thousand small objects; a shape it needs more than one round for goes to earcut itself.
const EARS = 80;                                    // corners: from there on earcut sorts them by place
const earX = new Float64Array(EARS);
const earY = new Float64Array(EARS);
const earNext = new Int32Array(EARS);
const earPrev = new Int32Array(EARS);
const earOf = new Int32Array(3 * EARS);
let found = 0;

const bend = (p, q, r) => (earY[q] - earY[p]) * (earX[r] - earX[q]) - (earX[q] - earX[p]) * (earY[r] - earY[q]);

function isEar(a, b, c) {
  if (bend(a, b, c) >= 0) return false;
  const ax = earX[a]; const bx = earX[b]; const cx = earX[c];
  const ay = earY[a]; const by = earY[b]; const cy = earY[c];
  const x0 = Math.min(ax, bx, cx);
  const y0 = Math.min(ay, by, cy);
  const x1 = Math.max(ax, bx, cx);
  const y1 = Math.max(ay, by, cy);
  for (let p = earNext[c]; p !== a; p = earNext[p]) {
    const px = earX[p];
    const py = earY[p];
    if (px < x0 || px > x1 || py < y0 || py > y1 || (ax === px && ay === py)) continue;
    if ((cx - px) * (ay - py) >= (ax - px) * (cy - py) && (ax - px) * (by - py) >= (bx - px) * (ay - py)
      && (bx - px) * (cy - py) >= (cx - px) * (by - py) && bend(earPrev[p], p, earNext[p]) >= 0) return false;
  }
  return true;
}

/** The corners of the triangles into `earOf`, `found` of them. @returns {boolean} false: not a shape for this */
function clipEars(ring) {
  const n = ring.length;
  found = 0;
  if (n < 3 || (ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1])) return false;
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) sum += (ring[j][0] - ring[i][0]) * (ring[i][1] + ring[j][1]);
  const on = sum > 0;
  for (let i = 0; i < n; i++) {
    earX[i] = ring[i][0];
    earY[i] = ring[i][1];
    const up = i + 1 < n ? i + 1 : 0;
    const down = i ? i - 1 : n - 1;
    earNext[i] = on ? up : down;
    earPrev[i] = on ? down : up;
  }
  let ear = on ? n - 1 : 0;                         // the last one in
  let stop = ear;
  while (earPrev[ear] !== earNext[ear]) {
    const a = earPrev[ear];
    const c = earNext[ear];
    if (isEar(a, ear, c)) {
      earOf[found++] = a;
      earOf[found++] = ear;
      earOf[found++] = c;
      earNext[a] = c;
      earPrev[c] = a;
      ear = stop = earNext[c];
      continue;
    }
    ear = c;
    if (ear === stop) return false;
  }
  return true;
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

const RECT = sort(() => ({ cx: 0.5, cz: 0.5, ux: 0.5, uz: 0.5, hl: 0.5, hw: 0.5 }));
/** Minimum-area rectangle: centre, unit long axis, half length and half width. */
export function minAreaRect(points, arena = FREE) {
  const pts = arena.list(points.length);
  for (let i = 0; i < pts.length; i++) {            // into its place
    const p = points[i];
    let j = i;
    for (; j && byPlace(pts[j - 1], p) > 0; j--) pts[j] = pts[j - 1];
    pts[j] = p;
  }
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
    const l = hypot(lx, lz);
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
  const long = hl >= hw;
  const r = arena.of(RECT);
  r.cx = cx;
  r.cz = cz;
  r.ux = long ? ux : -uz;
  r.uz = long ? uz : ux;
  r.hl = long ? hl : hw;
  r.hw = long ? hw : hl;
  return r;
}

const RUN = { ring: null, start: 0 };                // what `simplify` has in hand
const cornerAt = (k) => RUN.ring[(RUN.start + k) % RUN.ring.length].p;

/** The vertex between two others that lies farthest from their chord, -1 when none is farther than `most`. */
function farthest(from, to, most) {
  const a = cornerAt(from);
  const c = cornerAt(to);
  const ax = a[0];
  const az = a[1];
  const dx = c[0] - ax;
  const dz = c[1] - az;
  const l2 = dx * dx + dz * dz;
  let best = most;
  let k = -1;
  for (let j = from + 1; j < to; j++) {
    const p = cornerAt(j);
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / l2)) : 0;
    const d = hypot(ax + dx * t - p[0], az + dz * t - p[1]);
    if (d <= best) continue;
    best = d;
    k = j;
  }
  return k;
}

/** Push what is kept between two vertices, in order. */
function keepBetween(from, to, tol, arena) {
  const k = farthest(from, to, tol);
  if (k < 0) return;
  keepBetween(from, k, tol, arena);
  arena.push(k);
  keepBetween(k, to, tol, arena);
}

/** Indices of the vertices of a closed ring to keep so that none left out lies more than `tol` from its chord, counted from `RUN.start`. */
function simplify(ring, tol, arena) {
  const n = ring.length;
  let start = 0;                                    // the sharpest corner: no straight run wraps around it
  let least = Infinity;
  for (let k = 0; k < n; k++) {
    const e = ring[(k + n - 1) % n];
    const f = ring[k];
    const bent = e.dx * f.dx + e.dz * f.dz;
    if (bent < least) {
      least = bent;
      start = k;
    }
  }
  RUN.ring = ring;
  RUN.start = start;
  const from = arena.top;
  arena.push(0);
  const half = farthest(0, n, -1);                  // the vertex furthest from the first splits the ring in two
  keepBetween(0, half, tol, arena);
  arena.push(half);
  keepBetween(half, n, tol, arena);
  return arena.since(from);
}

const SIDE_OF = sort(() => ({ p: null, q: null, l: 0.5, dx: 0.5, dz: 0.5, touch: null, walls: null, shut: false, group: 0 }));
const along = (f, e, most) => Math.abs(f.dx * e.dz - f.dz * e.dx) < most && f.dx * e.dx + f.dz * e.dz > 0;

/**
 * The outline a roof is built on: the rings without the vertices that lie within `tol` metres of the wall
 * between their neighbours. Per edge `{ p, l, shut, touch, group, walls }`: `touch` = stretches `[from, to]`
 * with a neighbour as high, `walls` = the footprint edges behind it. Edges that follow each other with
 * gentle bends form a `group`; it is one side of the roof, so `shut` (behind a neighbour as high) is its own.
 */
export function roofOutline(b, tol = FLAT, arena = FREE) {
  const from = arena.top;
  for (let r = 0; r < b.rings.length; r++) {
    if (b.rings[r].length < 3) continue;
    const edges = ringOutline(b, b.rings[r], tol, arena);
    if (edges.length >= 3) arena.push(edges);
  }
  return arena.since(from);
}

function ringOutline(b, ring, tol, arena) {
  const high = (e) => (e.party ? !(e.other < b.eave - SAME) : e.close >= b.eave - SAME);
  const n = ring.length;
  const keep = simplify(ring, tol, arena);
  const { start } = RUN;
  const edges = arena.list(keep.length);
  for (let j = 0; j < keep.length; j++) {
    const first = keep[j];
    const count = (j + 1 < keep.length ? keep[j + 1] : n) - first;
    const walls = arena.list(count);
    for (let k = 0; k < count; k++) walls[k] = ring[(start + first + k) % n];
    const top = arena.top;
    let last = null;
    let at = 0;
    for (let k = 0; k < count; k++) {
      const e = walls[k];
      if (high(e)) {
        if (last && at - last[1] < 0.3) last[1] = at + e.l;
        else arena.push(last = arena.two(at, at + e.l));
      }
      at += e.l;
    }
    const { p } = walls[0];
    const { q } = walls[count - 1];
    const l = hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const side = edges[j] = arena.of(SIDE_OF);
    side.p = p;
    side.q = q;
    side.l = at;
    side.dx = (q[0] - p[0]) / l;
    side.dz = (q[1] - p[1]) / l;
    side.touch = arena.since(top);
    side.walls = walls;
    side.shut = false;
    side.group = 0;
  }
  let group = -1;
  let first = null;
  for (let k = 0; k < edges.length; k++) {
    const e = edges[k];
    if (!k || !along(edges[k - 1], e, GENTLE) || !along(first, e, SIDE)) {
      group++;
      first = e;
    }
    e.group = group;
  }
  for (let from = 0, to = 0; from < edges.length; from = to) {
    let l = 0;
    let behind = 0;
    for (to = from; to < edges.length && edges[to].group === edges[from].group; to++) {
      const e = edges[to];
      l += e.l;
      let mine = 0;
      for (let k = 0; k < e.walls.length; k++) mine += e.walls[k].party && high(e.walls[k]) ? e.walls[k].l : 0;
      behind += mine;
    }
    for (let k = from; k < to; k++) edges[k].shut = behind > 0.5 * l;
  }
  return edges;
}

/** `points` of a face, triangles, its frame, the plane; `edge` of the outline, or `soup`: any polygons in that plane. */
const FACE = sort(() => ({ points: null, tris: null, ux: 0.5, uz: 0.5, ox: 0.5, oz: 0.5, y0: 0.5, slope: 0.5, edge: null, soup: false }));
function faceOf(arena, points, tris, ux, uz, ox, oz, y0, slope, edge) {
  const f = arena.of(FACE);
  f.points = points;
  f.tris = tris;
  f.ux = ux;
  f.uz = uz;
  f.ox = ox;
  f.oz = oz;
  f.y0 = y0;
  f.slope = slope;
  f.edge = edge;
  f.soup = !edge;
  return f;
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
      out.push(faceOf(FREE, points, triangulate([points.map((v) => [v[0], v[2]])]), dx, dz, p[0], p[1], y, 0, null));
    }
  }
  return out.filter((f) => f.tris.length);
}

/** Move every edge outwards by its own distance; null when the outline does not survive it. */
export function growRings(rings, by, arena = FREE) {
  const out = arena.list(rings.length);
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const n = ring.length;
    const e = arena.list(n);
    for (let k = 0; k < n; k++) e[k] = edgeOf(ring[k], ring[(k + 1) % n], -by[r][k], arena);
    const moved = arena.list(n);
    for (let k = 0; k < n; k++) {
      const v = arena.two(0, 0);
      if (!cornerVelocity(e[(k + n - 1) % n], e[k], v) || !(hypot(v[0], v[1]) < 4)) return null;
      v[0] = ring[k][0] + v[0];
      v[1] = ring[k][1] + v[1];
      moved[k] = v;
    }
    for (let k = 0; k < n; k++) {
      const q = moved[(k + 1) % n];
      if ((q[0] - moved[k][0]) * e[k].dx + (q[1] - moved[k][1]) * e[k].dz < 0.02) return null;
    }
    out[r] = moved;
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

/** Gable ends as groups of the outer ring: convex on both corners, between two facing sloped sides that are longer. @returns {boolean[]} by group */
function gables(outline, arena) {
  const from = arena.top;
  const outer = outline[0];
  for (let k = 0; k < outer.length; k++) if (!k || outer[k].group !== outer[k - 1].group) arena.push(outer[k]);
  const ring = arena.since(from);
  const n = ring.length;
  const chosen = arena.list(n);
  chosen.fill(false);
  if (n < 3) return chosen;
  const e = arena.list(n);
  const order = arena.list(n);
  for (let k = 0; k < n; k++) {
    e[k] = edgeOf(ring[k].p, ring[(k + 1) % n].p, 1, arena);
    let j = k;
    for (; j && e[order[j - 1]].l > e[k].l; j--) order[j] = order[j - 1];
    order[j] = k;
  }
  for (let i = 0; i < n; i++) {
    const k = order[i];
    const a = (k + n - 1) % n;
    const c = (k + 1) % n;
    if (ring[k].shut || ring[a].shut || ring[c].shut || chosen[a] || chosen[c]) continue;
    if (!convex(e[a], e[k]) || !convex(e[k], e[c])) continue;
    if (e[a].dx * e[c].dx + e[a].dz * e[c].dz > -0.85) continue;
    if (e[k].l > 16 || e[k].l > 1.35 * Math.max(e[a].l, e[c].l)) continue;
    chosen[k] = true;
  }
  return chosen;
}
const convex = (f, g) => f.nx * g.nz - f.nz * g.nx < -0.3;

/** A list of numbers per edge of the rings. */
function perEdge(rings, arena, of) {
  const out = arena.list(rings.length);
  for (let r = 0; r < rings.length; r++) {
    const list = out[r] = arena.list(rings[r].length);
    for (let k = 0; k < list.length; k++) list[k] = of(rings[r][k], r, k);
  }
  return out;
}

/** The next line of the outline of the roof in hand, into `LINES`. */
const LINE = sort(() => ({ a: null, b: null, wall: [null, null], rake: false, y: 0.5 }));
function lineOf(arena, a, b, w0, w1, rake, y) {
  const o = arena.of(LINE);
  if (LINES.n === LINES.lines.length) LINES.lines.push(o);
  else LINES.lines[LINES.n] = o;
  LINES.n++;
  o.a = a;
  o.b = b;
  o.wall[0] = w0;
  o.wall[1] = w1;
  o.rake = rake;
  o.y = y;
}

const cornerOf = (v) => v.p;
/** The corners of rings of edges, as rings of points. */
export const cornersOf = (rings, arena = FREE) => perEdge(rings, arena, cornerOf);
const NOTHING = () => 0;

function* pitchedFaces(b, outline, tan, overhang, rake, arena) {
  const gable = b.roof.name === 'gable' ? gables(outline, arena) : null;
  const plain = perEdge(outline, arena, cornerOf);
  // With an overhang, without; without gables; with every side sloping.
  for (let attempt = overhang > 0 ? 0 : 1; attempt < 4; attempt++) {
    const over = attempt === 0;
    const speeds = perEdge(outline, arena, (v, r) => (attempt < 3 && (v.shut || (attempt < 2 && r === 0 && !!gable && gable[v.group])) ? 0 : 1));
    let moves = false;
    for (let r = 0; r < speeds.length; r++) if (speeds[r].includes(1)) moves = true;
    if (!moves) continue;
    let rings = plain;
    // A gable end that touches a neighbour as high somewhere does not stick out at all.
    const flush = (ring, group) => {
      for (let k = 0; k < ring.length; k++) if (ring[k].group === group && (ring[k].shut || ring[k].touch.length)) return true;
      return false;
    };
    const by = perEdge(outline, arena, over ? (v, r, k) => (speeds[r][k] ? overhang : flush(outline[r], v.group) ? 0 : rake) : NOTHING);
    if (over) {
      rings = growRings(plain, by, arena);
      yield;
      if (!rings) continue;
    }
    const s = yield* skeletonSteps(rings, speeds, arena);
    if (!s) continue;
    return facesOf(b, outline, plain, rings, speeds, by, s, over ? overhang : 0, tan, arena);
  }
  return null;
}

/** The faces of a skeleton as they lie in the world, and the lines of the eaves when they stick out by `overhang`. */
function facesOf(b, outline, plain, rings, speeds, by, s, overhang, tan, arena) {
  const over = overhang > 0;
  const k = Math.min(tan, MAX_RISE / Math.max(s.depth, 0.1));
  const y0 = b.eave - overhang * k;
  const { lines, borders } = LINES;
  LINES.n = 0;
  const faces = arena.list(s.faces.length);
  for (let i = 0; i < faces.length; i++) {
    const { edge, points } = s.faces[i];
    const [r, j] = edge;
    const p = points[0];
    const q = points[1];
    const l = hypot(q[0] - p[0], q[1] - p[1]);
    const { touch, l: wall } = outline[r][j];
    const w0 = plain[r][j];
    const w1 = plain[r][(j + 1) % plain[r].length];
    let all = points;
    if (over && touch.length) {                     // no eave over the neighbour: step back to the wall there
      const ux = (q[0] - p[0]) / l;
      const uz = (q[1] - p[1]) / l;
      const out = (d) => arena.three(w0[0] + ux * d - uz * overhang, w0[1] + uz * d + ux * overhang, 0);
      const back = (d) => arena.three(w0[0] + ux * d + 0, w0[1] + uz * d + 0, overhang);
      const base = arena.top;
      let from = null;
      let foot = null;
      if (!(touch[0][0] < 0.1)) {
        arena.push(p);
        from = p;
        foot = w0;
      }
      for (let m = 0; m < touch.length; m++) {
        const t0 = touch[m][0];
        const t1 = touch[m][1];
        if (from) {
          arena.push(out(t0));
          lineOf(arena, from, out(t0), foot, back(t0), false, y0);
        }
        arena.push(back(t0));
        arena.push(back(t1));
        from = null;
        if (t1 < wall - 0.1) {
          arena.push(out(t1));
          from = out(t1);
          foot = back(t1);
        }
      }
      if (from) {
        arena.push(q);
        lineOf(arena, from, q, foot, w1, false, y0);
      }
      for (let m = 2; m < points.length; m++) arena.push(points[m]);
      all = arena.since(base);
    } else if (over) lineOf(arena, p, q, w0, w1, false, y0);
    borders[0] = all;
    const tris = triangulate(borders, arena);
    const lifted = arena.list(all.length);
    for (let m = 0; m < all.length; m++) lifted[m] = arena.three(all[m][0], y0 + k * all[m][2], all[m][1]);
    faces[i] = faceOf(arena, lifted, tris, (q[0] - p[0]) / l, (q[1] - p[1]) / l, p[0], p[1], y0, k, edge);
  }
  if (over) {
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let j = 0; j < ring.length; j++) {
        if (speeds[r][j] || !(by[r][j] > 0)) continue;
        const m = (j + 1) % ring.length;
        lineOf(arena, ring[j], ring[m], plain[r][j], plain[r][m], true, y0);
      }
    }
  }
  const kept = arena.list(LINES.n);
  for (let i = 0; i < kept.length; i++) kept[i] = lines[i];
  return { faces, lines: kept, slope: k };
}
/** The lines found so far, and the one ring that `triangulate` is asked for. */
const LINES = { lines: [], n: 0, borders: [null] };

/** Part of a convex polygon of [x, z] on the side `na·x + nb·z + c ≥ 0`. */
function clip(points, na, nb, c, arena) {
  const from = arena.top;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const p = points[j];
    const q = points[i];
    const dp = na * p[0] + nb * p[1] + c;
    const dq = na * q[0] + nb * q[1] + c;
    if ((dp >= 0) !== (dq >= 0)) arena.push(arena.two(p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)));
    if (dq >= 0) arena.push(q);
  }
  return arena.since(from);
}

/** The vertices of all rings, one after the other. */
function together(rings, arena) {
  const from = arena.top;
  for (let r = 0; r < rings.length; r++) for (let k = 0; k < rings[r].length; k++) arena.push(rings[r][k]);
  return arena.since(from);
}

/** Sloping strips across the axis (ax, az): `count` teeth, each rising from `eave` by `slope`. */
function planeFaces(rings, ax, az, slope, eave, count, arena) {
  const tris = triangulate(rings, arena);
  const flat = together(rings, arena);
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of rings[0]) {
    lo = Math.min(lo, p[0] * ax + p[1] * az);
    hi = Math.max(hi, p[0] * ax + p[1] * az);
  }
  const w = (hi - lo) / count;
  const faces = arena.list(count);
  const parts = arena.list(tris.length);            // of the triangles, those that lie in the tooth in hand
  for (let j = 0; j < count; j++) {
    const from = lo + j * w;
    for (let k = 0; k < tris.length; k++) {
      let part = arena.list(3);
      for (let m = 0; m < 3; m++) part[m] = flat[tris[k][m]];
      if (count > 1) {
        part = clip(part, ax, az, -from, arena);
        if (part.length > 2) part = clip(part, -ax, -az, from + w, arena);
      }
      parts[k] = part;
    }
    let top = arena.top;
    for (let k = 0; k < parts.length; k++) {
      if (parts[k].length < 3) continue;
      for (let m = 0; m < parts[k].length; m++) {
        const p = parts[k][m];
        arena.push(arena.three(p[0], eave + slope * (p[0] * ax + p[1] * az - from), p[1]));
      }
    }
    const points = arena.since(top);
    top = arena.top;
    let at = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part.length < 3) continue;
      const p = part[0];
      for (let k = 2; k < part.length; k++) {
        const q = part[k - 1];
        const r = part[k];
        if (Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) > 1e-5) arena.push(triangle(arena, at, at + k - 1, at + k));
      }
      at += part.length;
    }
    // The eave lies at the low end; (ux, uz) keeps the roof on the inner side of it, as in the skeleton.
    faces[j] = faceOf(arena, points, arena.since(top), -az, ax, ax * from, az * from, eave, slope, null);
  }
  return { faces, slope, axis: [ax, az], lo, w };
}

/** @param {object} b from `readBuilding` @param {{ overhang?: boolean }} [o] */
export const buildRoof = (b, o, arena) => finish(roofSteps(b, o, arena));

/** A level roof over the rings. */
function flatRoof(b, plain, arena) {
  const tris = triangulate(plain, arena);
  const flat = together(plain, arena);
  const points = arena.list(flat.length);
  for (let k = 0; k < flat.length; k++) points[k] = arena.three(flat[k][0], b.eave, flat[k][1]);
  const faces = arena.list(1);
  faces[0] = faceOf(arena, points, tris, 1, 0, points[0][0], points[0][2], b.eave, 0, null);
  return { pitched: false, slope: 0, lines: NONE, ridges: NONE, rise: 0, faces, top: () => straight(b.eave, b.eave), failed: false };
}
const NONE = [];

/** The top of a wall between two heights. */
export function straight(y0, y1) {
  const out = temp.list(2);
  out[0] = temp.two(0, y0);
  out[1] = temp.two(1, y1);
  return out;
}

/** The highest edge party to a neighbour that is worth leaning on, the longest of them; null when there is none. */
function hostOf(b) {
  let host = null;
  for (const e of b.rings[0]) if (e.party && !(e.other < b.eave + 0.4) && (!host || e.l > host.l)) host = e;
  return host;
}

/** `buildRoof` as a generator that yields between its parts. */
export function* roofSteps(b, { overhang = true } = {}, arena = FREE) {
  const plain = perEdge(b.rings, arena, cornerOf);
  const name = b.roof.name;
  const tan = Math.tan((b.roof.pitch * Math.PI) / 180);

  let planes = null;
  if (b.is.annex) {
    const host = hostOf(b);
    let tx = host ? host.nx : 0;
    let tz = host ? host.nz : 0;
    if (!host) {                                    // a shed in the garden: most of them have a sloping roof
      if (b.seed % 4 === 0 || b.rings[0].length > 8) return flatRoof(b, plain, arena);
      const r = minAreaRect(plain[0], arena);
      tx = b.seed % 8 < 4 ? -r.uz : r.uz;
      tz = b.seed % 8 < 4 ? r.ux : -r.ux;
    }
    planes = planeFaces(plain, tx, tz, Math.min(LEAN, 0.7 / extent(plain[0], tx, tz)), b.eave, 1, arena);
  } else if (name === 'shed' || name === 'sawtooth') {
    const r = minAreaRect(plain[0], arena);
    if (name === 'shed') planes = planeFaces(plain, -r.uz, r.ux, Math.min(tan, 3.2 / (2 * r.hw)), b.eave, 1, arena);
    else {
      const count = Math.max(1, Math.round((2 * r.hl) / 8));
      planes = planeFaces(plain, r.ux, r.uz, Math.min(tan, (2.6 * count) / (2 * r.hl)), b.eave, count, arena);
    }
  }
  if (planes) {
    const { axis: [ax, az], lo, w, slope } = planes;
    const count = planes.faces.length;
    return {
      pitched: true, slope, lines: NONE, ridges: NONE, faces: planes.faces, rise: slope * w, teeth: count > 1 ? planes : null, failed: false,
      top(p, q) {
        const a = p[0] * ax + p[1] * az - lo;
        const c = q[0] * ax + q[1] * az - lo;
        if (count === 1) return straight(b.eave + slope * a, b.eave + slope * c);
        const y = (v, j) => b.eave + slope * (v - j * w);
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
  if (!(tan > 0)) return flatRoof(b, plain, arena);

  const over = overhang ? b.roof.overhang : 0;
  let built = null;
  for (let coarse = 0; coarse < 2 && !built; coarse++) {
    const tol = coarse ? COARSE : FLAT;
    const outline = roofOutline(b, tol, arena);
    if (outline.length !== b.rings.length || !covers(b, outline, tol)) continue;
    built = yield* pitchedFaces(b, outline, tan, coarse ? 0 : over, Math.min(over, 0.25), arena);
    if (built && coarse) built.faces = built.faces.concat(eaveStrips(outline, b.eave));
  }
  if (!built) return { ...flatRoof(b, plain, arena), failed: true };
  const { faces, lines, slope } = built;
  const rise = riseOf(faces, b.eave);
  let ridges = null;
  return {
    pitched: true, faces, lines, slope, rise, top: (p, q) => profile(faces, b.eave, p, q),
    get ridges() { return ridges ??= ridgesOf(faces, b.eave, arena); },         // only the near level has tiles on them
  };
}

/** Metres from the eave to the highest point. (Sums in a generator are an object a step: they are made in functions.) */
function riseOf(faces, eave) {
  let rise = 0;
  for (let i = 0; i < faces.length; i++) {
    const { points } = faces[i];
    for (let k = 0; k < points.length; k++) if (points[k][1] - eave > rise) rise = points[k][1] - eave;
  }
  return rise;
}

/** Does an outline enclose the area of the footprint, but for the vertices left out? The skeleton fills the outline. */
function covers(b, outline, tol) {
  let length = 0;
  for (const ring of b.rings) for (const e of ring) length += e.l;
  return Math.abs(areaOf(outline) - areaOf(b.rings)) <= tol * length + 0.01;
}

/** `ringArea` of all the rings of edges. */
function areaOf(rings) {
  let sum = 0;
  for (const r of rings) {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].p[0] * r[i].p[1] - r[i].p[0] * r[j].p[1];
    sum += a / 2;
  }
  return sum;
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
function ridgesOf(faces, eave, arena) {
  const seen = SEEN;
  seen.clear();
  const [x0, , z0] = faces[0].points[0];
  // Corners to 2 cm as whole numbers from the first corner: up to 650 m either way.
  const corner = (p) => (Math.round((p[0] - x0) * 50) + 32768) * 65536 + Math.round((p[2] - z0) * 50) + 32768;
  const from = arena.top;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const n = f.points.length;
    for (let k = 0; k < n; k++) {
      const p = f.points[k];
      const q = f.points[(k + 1) % n];
      if (Math.max(p[1], q[1]) < eave + 0.3) continue;
      const a = corner(p);
      const c0 = corner(q);
      const low = Math.min(a, c0);
      const high = Math.max(a, c0);
      let g = null;
      // The edges that begin at a corner hang on its first one.
      for (let e = seen.get(low); e; e = e.next) if (e.high === high) g = e.face;
      if (!g) {
        const e = temp.of(SHARED);
        e.high = high;
        e.face = f;
        e.next = seen.get(low) || null;
        seen.set(low, e);
        continue;
      }
      // Convex when the eave of the one face lies further from the other's plane: test by a point of f in g's plane.
      const c = centre(f, MIDDLE);
      const over = g.slope * ((c[0] - g.ox) * g.uz - (c[2] - g.oz) * g.ux) + g.y0;
      if (!(over > c[1] + 0.02) || !(hypot(p[0] - q[0], p[2] - q[2]) > 0.4)) continue;
      const pair = arena.list(2);
      pair[0] = p;
      pair[1] = q;
      arena.push(pair);
    }
  }
  return arena.since(from);
}
const SEEN = new Map();
const SHARED = sort(() => ({ high: 0.5, face: null, next: null }));
const MIDDLE = [0.5, 0.5, 0.5];

/** Mean of the corners of a face, into `c`. */
export function centre(f, c = [0, 0, 0]) {
  c[0] = c[1] = c[2] = 0;
  for (let i = 0; i < f.points.length; i++) for (let k = 0; k < 3; k++) c[k] += f.points[i][k] / f.points.length;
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
  for (let i = 0; i < faces.length; i++) if (insideFace(faces[i], x, z)) return planeAt(faces[i], x, z);
  return NaN;
}

/** Top of the wall p → q under a skeleton roof: `[t, y]` with an entry at every bend. */
function profile(faces, eave, p, q) {
  const lx = q[0] - p[0];
  const lz = q[1] - p[1];
  const l = hypot(lx, lz);
  const dx = lx / l;
  const dz = lz / l;
  const ax = p[0] + dz * 0.02;                      // 2 cm inside: a gable wall is itself an edge of the roof
  const az = p[1] - dx * 0.02;
  const e = Math.min(0.02 / l, 0.05);
  const all = CUTS;
  let count = 0;
  const add = (t, y) => {
    if (count === all.length) all.push([0.5, 0.5]);
    all[count][0] = t;
    all[count++][1] = y;
  };
  add(0, endOf(faces, eave, ax + dx * l * e, az + dz * l * e));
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
      add(t, Math.max(a[1] + (b[1] - a[1]) * s, eave));
      for (let j = count - 1; j > 1 && all[j - 1][0] > t; j--) {
        const cut = all[j];
        all[j] = all[j - 1];
        all[j - 1] = cut;
      }
    }
  }
  add(1, endOf(faces, eave, ax + dx * l * (1 - e), az + dz * l * (1 - e)));
  // Drop what lies on a straight line, and snap heights that are the eave but for the 2 cm.
  for (let k = 0; k < count; k++) if (all[k][1] < eave + 0.03) all[k][1] = eave;
  let n = 1;
  for (let k = 1; k < count; k++) {
    if (k < count - 1) {
      const a = all[n - 1];
      if (all[k][0] - a[0] < 1e-3) continue;
      const c = all[k + 1];
      if (c[0] - a[0] > 1e-6 && Math.abs(a[1] + ((c[1] - a[1]) * (all[k][0] - a[0])) / (c[0] - a[0]) - all[k][1]) < 0.02) continue;
    }
    const cut = all[n];
    all[n++] = all[k];
    all[k] = cut;
  }
  const out = temp.list(n);
  for (let k = 0; k < n; k++) out[k] = temp.two(all[k][0], all[k][1]);
  return out;
}
const CUTS = [];

function endOf(faces, eave, x, z) {
  const h = roofHeight(faces, x, z);
  return Number.isNaN(h) ? eave : Math.max(h, eave);
}

/** Largest inner offset ring of a flat roof for its parapet: rings moved inwards by `by`, or null. */
export function shrinkRings(rings, by, arena = FREE) {
  const out = arena.list(by.length);
  for (let r = 0; r < by.length; r++) {
    out[r] = arena.list(by[r].length);
    for (let k = 0; k < by[r].length; k++) out[r][k] = -by[r][k];
  }
  return growRings(rings, out, arena);
}

export { ringArea };

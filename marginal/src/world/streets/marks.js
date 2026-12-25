/**
 * Road markings as flat convex polygons that lie exactly on the ground: shapes in the coordinates of the road
 * edge (`markShapes`), placed on the edge with mitred bends (`edgePoint`) and cut along the triangles of the 5 m
 * height field (`drape`), so that a decal is coplanar with the road and needs no lift to speak of. Three-free.
 * Polygons lie in `temp` (`data/arena.js`): true until the next step of a job.
 */
import { hypot, sort, temp } from '../data/arena.js';
import { buildMarkOutline } from '../data/index.js';
import { CODE, OPEN, rgb } from './writer.js';

export const LIFT = 0.012;                          // metres above the road, on top of the polygon offset
const COARSE_LIFT = 0.035;
const LONG = 32;                                    // metres of a line painted in one step
const LINE = rgb('#F1F0E8');
const YELLOW = rgb('#E6B93A');
const TRIANGLE = 0.5;                               // base of a give-way triangle, and the gap beside it
const TRIANGLE_GAP = 0.25;

/**
 * Painted stretches of a line: `[from, to]` pairs. The pattern is anchored at s = 0 of the edge, so that it runs on
 * across records.
 */
export function dashes(type, s0, s1) {
  const period = type.dash > 0 ? type.dash + type.gap : 0;
  if (!period) return s1 > s0 ? [[s0, s1]] : [];
  const out = [];
  for (let k = Math.floor(s0 / period); k * period < s1; k++) {
    const a = Math.max(s0, k * period);
    const b = Math.min(s1, k * period + type.dash);
    if (b - a > 0.05) out.push([a, b]);
  }
  return out;
}

function box4(s0, o0, s1, o1, s2, o2, s3, o3) {
  const l = temp.list(4);
  l[0] = temp.two(s0, o0);
  l[1] = temp.two(s1, o1);
  l[2] = temp.two(s2, o2);
  l[3] = temp.two(s3, o3);
  return l;
}

/**
 * The convex shapes of a mark in edge coordinates, each a list of `[s, o]` corners.
 * @param {object} type entry of `classes.markType` (shape `line` or `band`)
 * @param {{ s0: number, s1: number, o0: number, o1: number, dir: number }} m
 * @returns {number[][][]}
 */
export function markShapes(type, { s0, s1, o0, o1, dir }) {
  const out = [];
  const rect = (a, b, p, q) => out.push(box4(a, p, b, p, b, q, a, q));
  if (type.shape === 'line') {
    const at = (s) => (s1 > s0 ? o0 + ((o1 - o0) * (s - s0)) / (s1 - s0) : o0);
    const h = type.width / 2;
    for (const [a, b] of dashes(type, s0, s1)) {
      for (const side of type.double ? [-type.width, type.width] : [0]) {
        const [p, q] = [at(a) + side, at(b) + side];
        out.push(box4(a, p - h, b, q - h, b, q + h, a, p + h));
      }
    }
    return out;
  }
  const w = o1 - o0;
  if (type.name === 'giveWayLine') {
    // A row of triangles; the points look at the driver who has to give way.
    const n = Math.max(1, Math.floor((w + TRIANGLE_GAP) / (TRIANGLE + TRIANGLE_GAP)));
    const from = o0 + (w - n * TRIANGLE - (n - 1) * TRIANGLE_GAP) / 2;
    const [tip, base] = dir ? [s1, s0] : [s0, s1];
    for (let k = 0; k < n; k++) {
      const o = from + k * (TRIANGLE + TRIANGLE_GAP);
      out.push([[base, o], [tip, o + TRIANGLE / 2], [base, o + TRIANGLE]]);
    }
  } else if (type.name === 'busBox') {
    // Yellow zigzag beside the kerb between two cross bars.
    const kerb = Math.abs(o1) >= Math.abs(o0) ? o1 - 0.25 : o0 + 0.25;
    const road = Math.abs(o1) >= Math.abs(o0) ? Math.max(o0, kerb - 2) + 0.1 : Math.min(o1, kerb + 2) - 0.1;
    const n = Math.max(2, Math.round((s1 - s0) / 2.4));
    const h = 0.075;
    rect(s0, s0 + 2 * h, Math.min(kerb, road), Math.max(kerb, road));
    rect(s1 - 2 * h, s1, Math.min(kerb, road), Math.max(kerb, road));
    const [a, b] = [s0 + 2 * h, s1 - 2 * h];
    for (let k = 0; k < n; k++) {
      const p = [a + ((b - a) * k) / n, k % 2 ? road : kerb];
      const q = [a + ((b - a) * (k + 1)) / n, k % 2 ? kerb : road];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const [ds, dn] = [(-(q[1] - p[1]) / l) * h, ((q[0] - p[0]) / l) * h];
      out.push([[p[0] - ds, p[1] - dn], [q[0] - ds, q[1] - dn], [q[0] + ds, q[1] + dn], [p[0] + ds, p[1] + dn]]);
    }
  } else if (type.dash > 0) {
    // Zebra: bars along the road, an odd pattern centred on the crossing.
    const period = type.dash + type.gap;
    const n = Math.max(1, Math.floor((w + type.gap - 0.1) / period));
    const from = o0 + (w - n * type.dash - (n - 1) * type.gap) / 2;
    for (let k = 0; k < n; k++) rect(s0, s1, from + k * period, from + k * period + type.dash);
  } else rect(s0, s1, o0, o1);
  return out;
}

const point = [0, 0, 0];
const before = [0, 0];
const after = [0, 0];

/** World x, z of edge coordinates (s, o); at a bend the offset is mitred. Same rule as `buildMarkOutline`. */
export function edgePoint(world, edge, s, o, out) {
  const { roads } = world;
  const { vertStart, cum } = roads.edges;
  const v = roads.segmentAt(edge, s);
  roads.pointAlong(edge, s, point, 0);
  roads.tangentAlong(edge, s, after);
  let kx = -after[1];
  let kz = after[0];
  if (v > vertStart[edge] && cum[v] === s) {
    roads.tangentAlong(edge, (cum[v - 1] + cum[v]) / 2, before);
    const k = 1 / Math.max(0.35, 1 + before[0] * after[0] + before[1] * after[1]);
    kx = -(before[1] + after[1]) * k;
    kz = (before[0] + after[0]) * k;
  }
  out[0] = point[0] + kx * o;
  out[1] = point[1] + kz * o;
  return out;
}

/** Part of a convex polygon (flat list x, z, …) where `a·x + b·z <= c`. */
export function clipHalf(poly, a, b, c) {
  let count = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const x0 = poly[2 * j];
    const z0 = poly[2 * j + 1];
    const x1 = poly[2 * i];
    const z1 = poly[2 * i + 1];
    const d0 = a * x0 + b * z0 - c;
    const d1 = a * x1 + b * z1 - c;
    if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
      const t = d0 / (d0 - d1);
      PART[count++] = x0 + (x1 - x0) * t;
      PART[count++] = z0 + (z1 - z0) * t;
    }
    if (d1 <= 0) {
      PART[count++] = x1;
      PART[count++] = z1;
    }
  }
  const out = temp.flat(count);
  for (let k = 0; k < count; k++) out[k] = PART[k];
  return out;
}
const PART = new Float64Array(1024);

function areaOf(p) {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return a / 2;
}

/**
 * Cut a convex polygon along the triangles of the height field: `emit(piece)` for every part, a flat list x, z, ….
 * Within one part the ground is a plane.
 */
export function drape(world, poly, emit) {
  const step = world.gridStep;
  const { xMin, zMin } = world.bounds;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    x0 = Math.min(x0, poly[i]);
    x1 = Math.max(x1, poly[i]);
    z0 = Math.min(z0, poly[i + 1]);
    z1 = Math.max(z1, poly[i + 1]);
  }
  const i0 = Math.floor((x0 - xMin) / step);
  const i1 = Math.floor((x1 - xMin - 1e-6) / step);
  const j0 = Math.floor((z0 - zMin) / step);
  const j1 = Math.floor((z1 - zMin - 1e-6) / step);
  for (let j = j0; j <= j1; j++) {
    const top = zMin + j * step;
    let row = j0 === j1 ? poly : clipHalf(clipHalf(poly, 0, -1, -top), 0, 1, top + step);
    if (row.length < 6) continue;
    for (let i = i0; i <= i1; i++) {
      const left = xMin + i * step;
      const cell = i0 === i1 ? row : clipHalf(clipHalf(row, -1, 0, -left), 1, 0, left + step);
      if (cell.length < 6) continue;
      const diagonal = left + top + step;
      for (let side = 1; side > -2; side -= 2) {
        const part = clipHalf(cell, side, side, side * diagonal);
        if (part.length >= 6 && Math.abs(areaOf(part)) > 1e-4) emit(part);
      }
    }
  }
}

const normal = [0, 1, 0];

/**
 * Paint a convex polygon on the ground. `height(x, z)`: surface instead of the terrain (decks). `coarse`: not cut along
 * the ground, for Low; keep such polygons short.
 */
export function paint(w, world, poly, { height = null, lift = LIFT, coarse = false } = PLAIN) {
  w.frame = poly.frame || null;
  if (height || coarse) paintPart(w, world, poly, height, lift);
  else {
    BRUSH.w = w;
    BRUSH.world = world;
    BRUSH.lift = lift;
    drape(world, poly, stroke);
  }
  w.frame = null;
}
const PLAIN = {};
const BRUSH = { w: null, world: null, lift: 0.5 };
const stroke = (part) => paintPart(BRUSH.w, BRUSH.world, part, null, BRUSH.lift);

/** A polygon in one plane. */
function paintPart(w, world, part, height, lift) {
  let cx = 0;
  let cz = 0;
  const n = part.length / 2;
  for (let i = 0; i < part.length; i += 2) {
    cx += part[i] / n;
    cz += part[i + 1] / n;
  }
  if (height) {
    normal[0] = normal[2] = 0;
    normal[1] = 1;
  } else world.normalAt(cx, cz, normal);
  const first = w.n;
  const { point: p } = w;
  p[3] = normal[0]; p[4] = normal[1]; p[5] = normal[2];
  p[6] = p[7] = 0;
  for (let i = 0; i < part.length; i += 2) {
    p[0] = part[i];
    p[1] = (height ? height(part[i], part[i + 1]) : world.heightAt(part[i], part[i + 1])) + lift;
    p[2] = part[i + 1];
    w.put(p);
  }
  const up = areaOf(part) < 0;                      // z points south: clockwise in x, z is up
  for (let i = 2; i < n; i++) {
    if (up) w.triangle(first, first + i - 1, first + i);
    else w.triangle(first, first + i, first + i - 1);
  }
}

const one = {
  marks: { type: new Uint8Array(1), edge: new Uint32Array(1), s0: new Float64Array(1), s1: new Float64Array(1), o0: new Float64Array(1), o1: new Float64Array(1), dir: new Uint8Array(1) },
};

/** Triangles of a simple polygon by ear clipping: index triples into its corners. `p`: flat x, z list. */
export function ears(p) {
  const n = p.length / 2;
  const left = Array.from({ length: n }, (_, i) => i);
  if (areaOf(p) < 0) left.reverse();
  const cross = (a, b, c) => (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]);
  const out = [];
  let guard = n * n;
  while (left.length > 3 && guard-- > 0) {
    let done = false;
    for (let i = 0; i < left.length && !done; i++) {
      const [a, b, c] = [left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]];
      const turn = cross(a, b, c);
      if (turn < 1e-9) {
        if (turn > -1e-9) {                         // a corner on a straight side
          left.splice(i, 1);
          done = true;
        }
        continue;
      }
      if (left.some((k) => k !== a && k !== b && k !== c && cross(a, b, k) > 1e-9 && cross(b, c, k) > 1e-9 && cross(c, a, k) > 1e-9)) continue;
      out.push([a, b, c]);
      left.splice(i, 1);
      done = true;
    }
    if (!done) break;
  }
  if (left.length === 3) out.push(left);
  return out;
}

const NONE = [];

/** Vertices of the edge strictly inside a stretch: a painted polygon is cut there so that it follows the bend. */
function bends(world, edge, a, b) {
  const { vertStart, cum } = world.roads.edges;
  let out = NONE;
  for (let v = vertStart[edge] + 1; v < vertStart[edge + 1] - 1; v++) {
    if (!(cum[v] > a + 1e-3 && cum[v] < b - 1e-3)) continue;
    if (out === NONE) out = [];
    out.push(cum[v]);
  }
  return out;
}

/** Polygon corners `[s, o]` cut to `a <= s <= b`, as a flat s, o list. */
const between = (flat, a, b) => clipHalf(clipHalf(flat, -1, 0, -a), 1, 0, b);

/**
 * Crossings and stop lines are painted straight, also where the edge bends inside them: a frame along the chord of the
 * stretch. Null when there is no bend, where edge coordinates are straight already.
 */
function straightFrame(world, edge, s0, s1) {
  if (!bends(world, edge, s0, s1).length) return null;
  const a = world.roads.pointAlong(edge, s0, point, 0).slice();
  const b = world.roads.pointAlong(edge, s1, point, 0).slice();
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 0.1) return null;
  const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const [cx, cz, mid] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (s0 + s1) / 2];
  return (s, o) => [cx + dx * (s - mid) - dz * o, cz + dz * (s - mid) + dx * o];
}

/**
 * The part of a box between shares t0 and t1 of its axis as a frame: a point on the axis, the direction, how far that
 * point is from the start and the end of the box, and half its width. `ends`: which ends are real ends of paint; at the
 * others the line goes on in another piece. `place(s, o)` → world x, z.
 */
function frameOf([c0, c1, c2, c3], t0, t1, place, ends) {
  const ax = (c0[0] + c3[0]) / 2;
  const ao = (c0[1] + c3[1]) / 2;
  const bx = (c1[0] + c2[0]) / 2;
  const bo = (c1[1] + c2[1]) / 2;
  const p = place(ax + (bx - ax) * t0, ao + (bo - ao) * t0);
  const q = place(ax + (bx - ax) * t1, ao + (bo - ao) * t1);
  const l = hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const whole = hypot(bx - ax, bo - ao);
  return frame(
    p[0], p[1], (q[0] - p[0]) / l, (q[1] - p[1]) / l,
    ends[0] ? t0 * whole : OPEN, ends[1] ? l + (1 - t1) * whole : Infinity, hypot(c3[0] - c0[0], c3[1] - c0[1]) / 2,
  );
}

const FRAME = sort(() => ({ x: 0.5, z: 0.5, dx: 0.5, dz: 0.5, d0: 0.5, d1: 0.5, half: 0.5 }));
function frame(x, z, dx, dz, d0, d1, half) {
  const f = temp.of(FRAME);
  f.x = x;
  f.z = z;
  f.dx = dx;
  f.dz = dz;
  f.d0 = d0;
  f.d1 = d1;
  f.half = half;
  return f;
}
/** Four corners with the frame of the box they belong to. */
const BAR = sort(() => Object.assign([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], { frame: null }));

const CUT = [false, false];
const HEAD = [true, false];
const TAIL = [false, true];
const WHOLE = [true, true];

/** Which ends of the piece of a line are ends of a dash, and not cuts between records or steps, where the paint goes on. */
function dashEnds(type, a, b) {
  const period = type.dash > 0 ? type.dash + type.gap : 0;
  if (!period) return CUT;
  const k = Math.floor(a / period + 1e-6) * period;
  const first = Math.abs(a - k) < 1e-6;
  const last = Math.abs(b - k - type.dash) < 1e-6;
  return first ? (last ? WHOLE : HEAD) : last ? TAIL : CUT;
}

const PIECE = sort(() => ({ s0: 0.5, s1: 0.5, o0: 0.5, o1: 0.5, dir: 0 }));
function pieceOf(marks, i) {
  const m = temp.of(PIECE);
  m.s0 = marks.s0[i];
  m.s1 = marks.s1[i];
  m.o0 = marks.o0[i];
  m.o1 = marks.o1[i];
  m.dir = marks.dir[i];
  return m;
}

/**
 * The convex world polygons (flat x, z lists) of mark i. Those of a line, a bar or a stroke have a `frame`, the box they
 * are part of (`Writer.frame`): the shader keeps it at least a pixel wide. `coarse`: curves in fewer pieces. `piece`: another
 * stretch than that of the record, `{ s0, s1, o0, o1, dir }`.
 */
export function markPolygons(world, marks, i, coarse = false, piece = null) {
  const type = world.classes.markType[marks.type[i]];
  const edge = marks.edge[i];
  const out = [];
  if (type.shape === 'symbol') {
    const o = one.marks;
    for (const k of Object.keys(o)) o[k][0] = piece && k in piece ? piece[k] : marks[k][i];
    const line = buildMarkOutline(one, 0, world, 1e3);
    const p = [];
    for (let k = 0; k < line.length; k += 3) p.push(line[k], line[k + 2]);
    for (const [a, b, c] of ears(p)) out.push([p[2 * a], p[2 * a + 1], p[2 * b], p[2 * b + 1], p[2 * c], p[2 * c + 1]]);
    return out;
  }
  const m = piece || pieceOf(marks, i);
  if (type.shape === 'line') return linePolygons(world, type, edge, m, coarse, out);
  const length = world.roads.edges.length[edge];
  const at = temp.two(0, 0);
  const straight = type.shape === 'band' && type.name !== 'busBox' ? straightFrame(world, edge, m.s0, m.s1) : null;
  for (const shape of markShapes(type, m)) {
    const flat = temp.flat(2 * shape.length);
    for (let k = 0; k < shape.length; k++) {
      flat[2 * k] = shape[k][0];
      flat[2 * k + 1] = shape[k][1];
    }
    const box = shape.length === 4;
    if (straight) {
      const p = [];
      for (let k = 0; k < flat.length; k += 2) p.push(...straight(flat[k], flat[k + 1]));
      if (box) p.frame = frameOf(shape, 0, 1, straight, WHOLE);
      out.push(p);
      continue;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < flat.length; k += 2) {
      lo = Math.min(lo, flat[k]);
      hi = Math.max(hi, flat[k]);
    }
    const inner = bends(world, edge, lo, hi);
    const cuts = temp.flat(inner.length + 2);
    cuts[0] = Math.max(0, lo);
    for (let k = 0; k < inner.length; k++) cuts[k + 1] = inner[k];
    cuts[cuts.length - 1] = Math.min(length, hi);
    for (let k = 1; k < cuts.length; k++) {
      const part = cuts.length === 2 ? flat : between(flat, cuts[k - 1], cuts[k]);
      if (part.length < 6) continue;
      const p = part.length === 8 ? temp.of(BAR) : temp.flat(part.length);
      p.frame = null;
      for (let j = 0; j < part.length; j += 2) {
        // Corners of a cut lie on the vertex of the edge exactly, where the offset is mitred.
        let s = part[j];
        for (let c = 0; c < cuts.length; c++) if (Math.abs(cuts[c] - s) < 1e-6) s = cuts[c];
        edgePoint(world, edge, s, part[j + 1], at);
        p[j] = at[0];
        p[j + 1] = at[1];
      }
      if (box) {
        const sa = (shape[0][0] + shape[3][0]) / 2;
        const sb = (shape[1][0] + shape[2][0]) / 2;
        const share = (s) => Math.max(0, Math.min(1, (s - sa) / (sb - sa)));
        const place = (s, o) => edgePoint(world, edge, s, o, temp.two(0, 0));
        p.frame = frameOf(shape, share(cuts[k - 1]), share(cuts[k]), place, WHOLE);
      }
      out.push(p);
    }
  }
  return out;
}

// ---- lines ----------------------------------------------------------------------------------
// A road is a chain of straight stretches; paint on it runs through its corners in a curve, and the inner edge lines of two
// carriageways that lie on each other keep side by side where they would cross.

const SOFT = (3 * Math.PI) / 180;                   // rad, sharper corners are rounded
const ASIDE = 0.35;                                 // metres a curve leaves the corner, at most
const CURVE = 9;                                    // metres before and behind it, at most
const APART = 0.16;                                 // metres of each inner line from the middle between two carriageways
const LEAST = 1.2;                                  // metres an edge line keeps from the middle of its own road
const LOOK = 6;                                     // metres between two looks at the other carriageway
const partners = new WeakMap();                     // world → edge → edges beside it that lead the other way
const dirA = [0, 0];
const dirB = [0, 0];

let bend = 0;                                       // rad, turn at the vertex that `curveAt` looked at last
/** Where a curve is cut into straight pieces, as shares of its half length: by how far it turns. */
const CUTS = [[0], [-0.6, 0.6], [-1, -0.4, 0.4, 1]];

/** The curve through interior vertex v of an edge: metres on either side of it, or 0. */
function curveAt(edges, v) {
  const { xz, cum } = edges;
  const l0 = cum[v] - cum[v - 1];
  const l1 = cum[v + 1] - cum[v];
  dirA[0] = (xz[2 * v] - xz[2 * v - 2]) / l0; dirA[1] = (xz[2 * v + 1] - xz[2 * v - 1]) / l0;
  dirB[0] = (xz[2 * v + 2] - xz[2 * v]) / l1; dirB[1] = (xz[2 * v + 3] - xz[2 * v + 1]) / l1;
  const turn = Math.abs(Math.atan2(dirA[0] * dirB[1] - dirA[1] * dirB[0], dirA[0] * dirB[0] + dirA[1] * dirB[1]));
  bend = turn;
  if (!(turn > SOFT)) return 0;
  return Math.min(CURVE, l0 / 2, l1 / 2, (2 * ASIDE) / Math.sin(turn / 2));
}

/** Point and unit normal (to the right) of the rounded middle of an edge at arc length s: `out` = [x, z, nx, nz]. */
export function linePoint(world, edge, s, out) {
  const { edges } = world.roads;
  const { vertStart, cum, xz } = edges;
  const k = world.roads.segmentAt(edge, s);
  for (let v = k; v <= k + 1; v++) {
    if (v <= vertStart[edge] || v >= vertStart[edge + 1] - 1) continue;
    const d = curveAt(edges, v);
    const u = s - cum[v];
    if (!d || Math.abs(u) >= d) continue;
    const t = (u + d) / (2 * d);
    out[0] = xz[2 * v] - dirA[0] * d * (1 - t) * (1 - t) + dirB[0] * d * t * t;
    out[1] = xz[2 * v + 1] - dirA[1] * d * (1 - t) * (1 - t) + dirB[1] * d * t * t;
    const dx = dirA[0] * (1 - t) + dirB[0] * t;
    const dz = dirA[1] * (1 - t) + dirB[1] * t;
    const l = hypot(dx, dz) || 1;
    out[2] = -dz / l; out[3] = dx / l;
    return out;
  }
  world.roads.pointAlong(edge, s, point, 0);
  world.roads.tangentAlong(edge, s, after);
  out[0] = point[0]; out[1] = point[1]; out[2] = -after[1]; out[3] = after[0];
  return out;
}

/** One-way roads that run beside this one the other way, near enough for their widths to touch. */
function besideOf(world, edge) {
  if (!partners.has(world)) partners.set(world, new Map());
  const known = partners.get(world);
  if (known.has(edge)) return known.get(edge);
  const { roads } = world;
  const { edges } = roads;
  const oneway = (e) => !edges.lanesF[e] !== !edges.lanesB[e];
  const out = new Set();
  if (oneway(edge)) {
    for (let s = 0; s <= edges.length[edge]; s += 12) {
      const [x, z] = roads.pointAlong(edge, s, point, 0);
      for (const e of roads.edgesNear(x, z, 12)) if (e !== edge && oneway(e) && edges.cls[e] === edges.cls[edge]) out.add(e);
    }
  }
  known.set(edge, [...out]);
  return known.get(edge);
}

const L = [0, 0, 0, 0];

/** Offset o of an edge line at s, or less where the other carriageway lies on this one: then just before the middle between the two. */
function innerOffset(world, edge, s, o, beside) {
  const { roads } = world;
  const { edges } = roads;
  linePoint(world, edge, s, L);
  const x = L[0];
  const z = L[1];
  const nx = L[2];
  const nz = L[3];
  const side = Math.sign(o);
  let most = Math.abs(o);
  for (const e of beside) {
    const { xz, vertStart, cum, lanesF } = edges;
    for (let v = vertStart[e]; v < vertStart[e + 1] - 1; v++) {
      const x0 = xz[2 * v]; const z0 = xz[2 * v + 1];
      const long = cum[v + 1] - cum[v] + 10;
      if (x0 - x > long || x - x0 > long || z0 - z > long || z - z0 > long) continue;
      const dx = xz[2 * v + 2] - x0; const dz = xz[2 * v + 3] - z0;
      const l2 = dx * dx + dz * dz || 1;
      const t = ((x - x0) * dx + (z - z0) * dz) / l2;
      if (t < 0 || t > 1) continue;
      const rx = x0 + dx * t - x; const rz = z0 + dz * t - z;
      const d = (rx * nx + rz * nz) * side;
      if (d < 2 * LEAST || d > 2 * (most + APART) || Math.abs(rx * nz - rz * nx) > 0.6 * d) continue;
      const same = (lanesF[e] > 0) === (lanesF[edge] > 0) ? 1 : -1;               // do both run as they are drawn?
      if (((nz * dx - nx * dz) / Math.sqrt(l2)) * same > -0.85) continue;          // the other way, and alongside
      if (Math.abs(roads.heightAlong(e, cum[v] + (cum[v + 1] - cum[v]) * t) - roads.heightAlong(edge, s)) > 1) continue;
      most = d / 2 - APART;
    }
  }
  return side * Math.max(LEAST, Math.min(most, Math.abs(o)));
}

/** A place along a painted line: metres along the edge, offset, point and normal there. */
const POST = sort(() => ({ s: 0.5, o: 0.5, x: 0.5, z: 0.5, nx: 0.5, nz: 0.5 }));
const STOPS = { at: new Float64Array(256), n: 0 };
/** Into its place, equals in order. */
function stop(s) {
  if (STOPS.n === STOPS.at.length) {
    const more = new Float64Array(2 * STOPS.n);
    more.set(STOPS.at);
    STOPS.at = more;
  }
  const { at } = STOPS;
  let k = STOPS.n++;
  for (; k && at[k - 1] > s; k--) at[k] = at[k - 1];
  at[k] = s;
}
const inBetween = (s, a, b) => s > a + 1e-3 && s < b - 1e-3;

/** The polygons of a painted line, bar by bar: see `markPolygons`. */
function linePolygons(world, type, edge, m, coarse, out) {
  const period = type.dash > 0 ? type.dash + type.gap : 0;
  if (!period) {
    if (m.s1 > m.s0) barPolygons(world, type, edge, m, m.s0, m.s1, coarse, out);
    return out;
  }
  for (let k = Math.floor(m.s0 / period); k * period < m.s1; k++) {                    // as `dashes`
    const a = Math.max(m.s0, k * period);
    const b = Math.min(m.s1, k * period + type.dash);
    if (b - a > 0.05) barPolygons(world, type, edge, m, a, b, coarse, out);
  }
  return out;
}

function barPolygons(world, type, edge, m, from, to, coarse, out) {
  const { edges } = world.roads;
  const { vertStart, cum, length } = edges;
  const beside = type.name === 'edgeLine' ? besideOf(world, edge) : NONE;
  const half = type.width / 2;
  const a = Math.max(0, from);
  const b = Math.min(length[edge], to);
  if (!(b > a)) return;
  STOPS.n = 0;
  stop(a);
  stop(b);
  for (let v = Math.max(world.roads.segmentAt(edge, Math.max(0, a - CURVE)), vertStart[edge] + 1); v < vertStart[edge + 1] - 1 && cum[v] < b + CURVE; v++) {
    const d = curveAt(edges, v);
    if (!d) {
      if (inBetween(cum[v], a, b)) stop(cum[v]);
      continue;
    }
    const n = (bend > 0.1 ? 1 : 0) + (bend > 0.24 ? 1 : 0);
    const cuts = CUTS[coarse ? n >> 1 : n];
    for (let k = 0; k < cuts.length; k++) if (inBetween(cum[v] + cuts[k] * d, a, b)) stop(cum[v] + cuts[k] * d);
  }
  if (beside.length && b - a > LOOK) for (let s = (Math.floor(a / LOOK) + 1) * LOOK; s < b; s += LOOK) if (inBetween(s, a, b)) stop(s);
  const row = temp.list(STOPS.n);
  for (let k = 0; k < row.length; k++) {
    const s = STOPS.at[k];
    const r = row[k] = temp.of(POST);
    const plain = m.s1 > m.s0 ? m.o0 + ((m.o1 - m.o0) * (s - m.s0)) / (m.s1 - m.s0) : m.o0;
    r.s = s;
    r.o = beside.length ? innerOffset(world, edge, s, plain, beside) : plain;
    linePoint(world, edge, s, L);
    r.x = L[0];
    r.z = L[1];
    r.nx = L[2];
    r.nz = L[3];
  }
  // A look at the other carriageway that found nothing new is no reason for a cut.
  let count = row.length;
  for (let k = count - 2; k > 0 && beside.length; k--) {
    const p = row[k - 1];
    const r = row[k];
    const q = row[k + 1];
    if (r.s % LOOK) continue;
    const t = (r.s - p.s) / (q.s - p.s);
    const o = p.o + (q.o - p.o) * t;
    if (!(hypot(p.x + (q.x - p.x) * t - r.x, p.z + (q.z - p.z) * t - r.z) < 0.02 && Math.abs(o - r.o) < 0.02)) continue;
    count--;
    for (let j = k; j < count; j++) row[j] = row[j + 1];
  }
  const ends = dashEnds(type, from, to);
  for (let line = 0; line < (type.double ? 2 : 1); line++) {
    const side = type.double ? (line ? type.width : -type.width) : 0;
    for (let k = 1; k < count; k++) {
      const p = row[k - 1];
      const q = row[k];
      if (q.s - p.s < 1e-3) continue;
      const poly = temp.of(BAR);
      for (let c = 0; c < 4; c++) {
        const r = c === 0 || c === 3 ? p : q;
        const o = r.o + side + (c < 2 ? -half : half);
        poly[2 * c] = r.x + r.nx * o;
        poly[2 * c + 1] = r.z + r.nz * o;
      }
      const x = p.x + p.nx * (p.o + side);
      const z = p.z + p.nz * (p.o + side);
      const x1 = q.x + q.nx * (q.o + side);
      const z1 = q.z + q.nz * (q.o + side);
      const l = hypot(x1 - x, z1 - z) || 1;
      poly.frame = frame(x, z, (x1 - x) / l, (z1 - z) / l, ends[0] ? p.s - a : OPEN, ends[1] ? l + b - q.s : Infinity, half);
      out.push(poly);
    }
  }
}

const hit = [0, 0, 0];

/** Height of the road surface of an edge that is on a deck somewhere: the deck where there is one, else the ground. */
function deckHeight(world, edge, s0, s1) {
  const { roads } = world;
  const y0 = roads.heightAlong(edge, s0);
  const y1 = roads.heightAlong(edge, s1);
  const a = roads.pointAlong(edge, s0, hit).slice();
  const b = roads.pointAlong(edge, s1, hit).slice();
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dz * dz || 1;
  return (x, z) => {
    const t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2;
    const y = y0 + (y1 - y0) * t;
    const ground = world.heightAt(x, z);
    return ground > y && ground < y + 0.3 ? ground : y;
  };
}

/** `buildMark` in one go. */
export function buildMark(w, world, marks, i, coarse = false) {
  for (const step = markSteps(w, world, marks, i, coarse); !step.next().done;);
}

/**
 * Append mark i to a `solid` writer. `coarse`: a quarter of the triangles, a little above the road (Low). Generator: a
 * step paints at most `LONG` metres of a line.
 */
export function* markSteps(w, world, marks, i, coarse = false) {
  temp.reset();
  const type = world.classes.markType[marks.type[i]];
  w.look(CODE.MARK, type.name === 'busBox' ? YELLOW : LINE, i * 37);
  const edge = marks.edge[i];
  const deck = world.roads.edges.yStart[edge] >= 0;
  const long = type.shape === 'line' && marks.s1[i] - marks.s0[i] > LONG;
  if (!deck && !coarse && !long) {
    for (const p of markPolygons(world, marks, i)) paint(w, world, p);
    return;
  }
  // Decks, on the profile of the edge, and coarse lines: pieces of at most 4 m. Long lines: pieces of `LONG`.
  const line = type.shape === 'line';
  const step = !line ? 1e3 : deck || coarse ? 4 : LONG;
  const reach = type.shape === 'symbol' ? type.width / 2 : 0;
  const [s0, s1] = [marks.s0[i], marks.s1[i]];
  const pieces = Math.max(1, Math.ceil((s1 - s0) / step));
  const rest = Math.ceil(LONG / step);
  for (let k = 0; k < pieces; k++) {
    if (k && k % rest === 0) yield;
    temp.reset();
    const a = s0 + ((s1 - s0) * k) / pieces;
    const b = s0 + ((s1 - s0) * (k + 1)) / pieces;
    const o = (s) => (line && s1 > s0 ? marks.o0[i] + ((marks.o1[i] - marks.o0[i]) * (s - s0)) / (s1 - s0) : 0);
    const part = pieceOf(marks, i);
    part.s0 = a;
    part.s1 = b;
    if (line) {
      part.o0 = o(a);
      part.o1 = o(b);
    }
    if (!deck) {
      for (const p of markPolygons(world, marks, i, coarse, part)) paint(w, world, p, coarse ? { lift: COARSE_LIFT, coarse } : undefined);
      continue;
    }
    const height = deckHeight(world, edge, Math.max(0, a - reach), Math.min(world.roads.edges.length[edge], Math.max(b + reach, a + 0.5)));
    for (const p of markPolygons(world, marks, i, false, part)) paint(w, world, p, { height });
  }
}

/**
 * Lines of the marked parking slots of quadrant q: a line on either side of a bay (shared by neighbours), a yellow
 * frame around taxi stands. Generator: one step per slot.
 */
export function* buildBays(w, world, p, q, coarse = false) {
  const seen = new Set();
  for (let i = p.qStart[q]; i < p.qStart[q + 1]; i++) {
    temp.reset();
    const kind = world.classes.parkingKind[p.kind[i]];
    if (!kind.marked) continue;
    const [x, y, z] = [p.xz[2 * i], p.y[i], p.xz[2 * i + 1]];
    const [fx, fz] = [Math.sin(p.heading[i]), -Math.cos(p.heading[i])];
    const height = Math.abs(y - world.heightAt(x, z)) > 0.3 ? () => y : null;
    const taxi = kind.name === 'taxi';
    w.look(CODE.MARK, taxi ? YELLOW : LINE, i * 53);
    const bar = (f0, r0, f1, r1, half) => {
      const [mx, mz] = [x + (fx * (f0 + f1) - fz * (r0 + r1)) / 2, z + (fz * (f0 + f1) + fx * (r0 + r1)) / 2];
      // Neighbours name the same line; it lies within some 20 cm of each other's.
      const key = (dx, dz) => `${Math.round(mx / 0.5) + dx},${Math.round(mz / 0.5) + dz}`;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (seen.has(key(a, b))) return;
      seen.add(key(0, 0));
      const l = Math.hypot(f1 - f0, r1 - r0);
      const [uf, ur] = [(f1 - f0) / l, (r1 - r0) / l];
      const corner = (f, r) => [x + fx * f - fz * r, z + fz * f + fx * r];
      const c = [
        corner(f0 - ur * half, r0 + uf * half), corner(f1 - ur * half, r1 + uf * half),
        corner(f1 + ur * half, r1 - uf * half), corner(f0 + ur * half, r0 - uf * half),
      ].flat();
      c.frame = { x: x + fx * f0 - fz * r0, z: z + fz * f0 + fx * r0, dx: (fx * (f1 - f0) - fz * (r1 - r0)) / l, dz: (fz * (f1 - f0) + fx * (r1 - r0)) / l, d0: 0, d1: l, half };
      paint(w, world, c, coarse ? { height, coarse, lift: COARSE_LIFT } : { height });
    };
    const l = kind.length / 2;
    const h = kind.width / 2;
    bar(-l, -h, l, -h, 0.05);
    bar(-l, h, l, h, 0.05);
    if (taxi) {
      bar(-l, -h, -l, h, 0.05);
      bar(l, -h, l, h, 0.05);
    }
    yield;
  }
}

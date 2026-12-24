/**
 * Keeps thin parts (plates, grilles, lamps, gaps, lettering, bumpers over the body) on the skin when a dent bends it. A dent moves
 * every vertex by a field; between its vertices a part is flat where the skin below, cut differently, is not, and comes through.
 * So each part first follows the triangle of the skin it lies on, and is then lifted wherever a layer below would still show.
 *
 * What lies on what is worked out once per model (`settlingSteps`), on the undamaged shape. Two layers of flat triangles are
 * furthest apart at a corner of one of them or where two edges cross: keeping those points in order keeps all of them in order.
 * Three-free.
 */
import { MAT } from './mesh.js';

/** Metres: how far above the skin a vertex may lie to follow it, how far below, and the least room kept between two layers. */
const ABOVE = 0.07;
const BELOW = 0.045;
const LEAST = 0.0015;
const MOST = 0.008;
const CELL = 0.12;
const LOOSE = new Set([MAT.interior, MAT.cloth, MAT.blob, MAT.blur]);

const cellOf = (v) => Math.floor(v / CELL) + 128;
const keyOf = (x, y, z) => x * 65536 + y * 256 + z;

/** Lists of triangles by cell. */
class Grid {
  constructor() { this.cells = new Map(); this.seen = []; this.search = 0; }

  each(lo, hi, room, fn) {
    const [x0, y0, z0] = lo.map((v) => cellOf(v - room)); const [x1, y1, z1] = hi.map((v) => cellOf(v + room));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) fn(keyOf(x, y, z));
  }

  add(t, lo, hi) {
    this.seen[t] = 0;
    this.each(lo, hi, 0, (k) => { const l = this.cells.get(k); if (l) l.push(t); else this.cells.set(k, [t]); });
  }

  near(lo, hi, room) {
    const found = []; const s = ++this.search;
    this.each(lo, hi, room, (k) => { for (const t of this.cells.get(k) ?? []) if (this.seen[t] !== s) { this.seen[t] = s; found.push(t); } });
    return found;
  }
}

/** The part of polygon `poly` left of the line from `a` to `b`. */
function clip(poly, a, b) {
  const out = []; const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const side = (p) => dx * (p[1] - a[1]) - dy * (p[0] - a[0]);
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length]; const s = side(p); const t = side(q);
    if (s >= 0) out.push(p);
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const k = s / (s - t); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
  }
  return out;
}

const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i]; const b = p[(i + 1) % p.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };

/** Weights of the second and third corner for `p` in a triangle (2D). */
function weights(p, a, b, c) {
  const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return [((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])) / d, ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d];
}

/**
 * What lies on what, for `settle`. A generator that yields every few hundred triangles.
 * @param {object} m a model: `part` numbers the layers of a vertex from the bottom, 1…`skins` are skin others lie on
 * @returns {{ same: Uint32Array, on: Uint32Array, onW: Float32Array, over: Uint32Array, overW: Float32Array, part: Uint16Array }}
 *   `same`: vertex, the one at its place that stands for it; `on`: vertex and the three of the skin that it follows, `onW` two weights;
 *   `over`: three vertices of a part, three of what lies below, `overW`: two weights each, the direction away from the skin, room;
 *   `part` of the model
 */
export function* settlingSteps(m) {
  const { position: P, mat, part, skins, index } = m;
  // One vertex stands for all of a part at one place.
  const stand = new Uint32Array(part.length); const known = new Map(); const same = [];
  for (let i = 0; i < part.length; i++) {
    if (i % 800 === 799) yield;
    stand[i] = i;
    if (!part[i] || mat[4 * i + 2] || mat[4 * i + 3]) continue;
    const k = `${part[i]},${Math.round(P[3 * i] * 1e4)},${Math.round(P[3 * i + 1] * 1e4)},${Math.round(P[3 * i + 2] * 1e4)}`;
    const first = known.get(k);
    if (first === undefined) known.set(k, i); else { stand[i] = first; same.push(i, first); }
  }
  yield;
  const tris = []; const grid = new Grid();                   // [a, b, c, normal ×3, part, two axes in its plane ×3]
  const boxes = [];
  for (let k = 0; k < m.main; k += 3) {
    if (k % 600 === 597) yield;
    const [a, b, c] = [index[k], index[k + 1], index[k + 2]];
    if (!part[a] || mat[4 * a + 2] || mat[4 * a + 3] || LOOSE.has(mat[4 * a])) continue;
    const u = [0, 1, 2].map((j) => P[3 * b + j] - P[3 * a + j]); const v = [0, 1, 2].map((j) => P[3 * c + j] - P[3 * a + j]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-8) continue;
    const lo = [0, 1, 2].map((j) => Math.min(P[3 * a + j], P[3 * b + j], P[3 * c + j])); const hi = [0, 1, 2].map((j) => Math.max(P[3 * a + j], P[3 * b + j], P[3 * c + j]));
    grid.add(tris.length, lo, hi);
    tris.push([stand[a], stand[b], stand[c], n[0] / l, n[1] / l, n[2] / l, part[a], ...axes(n[0] / l, n[1] / l, n[2] / l)]);
    boxes.push([lo, hi]);
  }
  yield;
  // The triangle of the skin below (or beside) each vertex of a part.
  const on = []; const onW = []; const under = new Map();
  let done = 0;
  for (const i of known.values()) {
    if (part[i] < 2 || LOOSE.has(mat[4 * i])) continue;
    if (++done % 20 === 0) yield;
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    let best = ABOVE; let hit = -1; let w = null;
    for (const t of grid.near(p, p, 0.02)) {
      const T = tris[t];
      if (T[6] > skins || T[6] >= part[i]) continue;
      const [a, b, c, nx, ny, nz] = T;
      const h = (p[0] - P[3 * a]) * nx + (p[1] - P[3 * a + 1]) * ny + (p[2] - P[3 * a + 2]) * nz;
      if (h < -BELOW || Math.abs(h) >= best) continue;
      const f = frame(T); const q = weights(f(p[0], p[1], p[2]), at(f, P, a), at(f, P, b), at(f, P, c));
      if (q[0] < -0.02 || q[1] < -0.02 || q[0] + q[1] > 1.02) continue;
      best = Math.abs(h); hit = t; w = q;
    }
    if (hit < 0) continue;
    under.set(i, hit);
    on.push(i, tris[hit][0], tris[hit][1], tris[hit][2]); onW.push(w[0], w[1]);
  }
  yield;
  // Where a triangle of a part lies over another layer: the corners of what they share.
  const over = []; const overW = []; const points = new Set();
  for (let t = 0; t < tris.length; t++) {
    const U = tris[t];
    if (U[6] < 2) continue;
    if (t % 4 === 0) yield;
    const own = under.get(U[0]);
    if (own !== undefined && own === under.get(U[1]) && own === under.get(U[2])) continue;   // flat on one triangle: it moves with it
    const shared = [];
    for (const s of grid.near(boxes[t][0], boxes[t][1], 0.01)) {
      const L = tris[s];
      if (L[6] >= U[6] || U[3] * L[3] + U[4] * L[4] + U[5] * L[5] < 0.3) continue;
      const f = frame(L);
      const up = [at(f, P, U[0]), at(f, P, U[1]), at(f, P, U[2])]; const low = [at(f, P, L[0]), at(f, P, L[1]), at(f, P, L[2])];
      const z = low[0][2];
      if (Math.max(up[0][2], up[1][2], up[2][2]) < z - 0.001 || Math.min(up[0][2], up[1][2], up[2][2]) > z + ABOVE) continue;
      let poly = clip(up, low[0], low[1]);
      if (poly.length > 2) poly = clip(poly, low[1], low[2]);
      if (poly.length > 2) poly = clip(poly, low[2], low[0]);
      if (poly.length < 3 || area(poly) < 1e-7) continue;
      const height = (q) => { const [v, w] = weights(q, ...up); return up[0][2] * (1 - v - w) + up[1][2] * v + up[2][2] * w - z; };
      const c = [0, 1].map((k) => poly.reduce((q, p) => q + p[k], 0) / poly.length);
      const h = height(c);
      if (h < -0.0008 || h > ABOVE) continue;
      shared.push({ s, L, f, up, low, poly, height, h, c });
    }
    for (const o of shared) {
      const [cx, cy, cz] = back(o.L, o.c, o.low[0][2]);
      // Only what lies next below: the rest is kept in order by the layer between.
      if (shared.some((q) => q.L[6] !== o.L[6] && q.h < o.h - 1e-4 && inside(weights(q.f(cx, cy, cz), ...q.low)))) continue;
      for (const p of o.poly) {
        const [x, y, z] = back(o.L, p, o.low[0][2]);
        const key = `${U[6]},${o.L[6]},${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
        if (points.has(key)) continue;
        points.add(key);
        const a = weights(p, ...o.up); const b = weights(p, ...o.low);
        over.push(U[0], U[1], U[2], o.L[0], o.L[1], o.L[2]);
        overW.push(a[0], a[1], b[0], b[1], o.L[3], o.L[4], o.L[5], Math.min(Math.max(o.height(p), LEAST), MOST));
      }
    }
  }
  yield;
  // From the bottom upwards: what lies above rests on what is settled already.
  const [lift, liftW] = yield* byPart(over, 6, overW, 8, part);
  const [follow, followW] = yield* byPart(on, 4, onW, 2, part);
  return { same: new Uint32Array(same), on: follow, onW: followW, over: lift, overW: liftW, part };
}

/** Rows of indices and of numbers, sorted by the part of the first index; the order within a part stays. */
function* byPart(ids, n, numbers, m, part) {
  const rows = ids.length / n; const start = [];
  for (let r = 0; r < rows; r++) { const p = part[ids[n * r]] + 1; start[p] = (start[p] ?? 0) + 1; }
  for (let p = 0, sum = 0; p < start.length; p++) { sum += start[p] ?? 0; start[p] = sum; }
  const a = new Uint32Array(ids.length); const b = new Float32Array(numbers.length);
  for (let r = 0; r < rows; r++) {
    if (r % 4000 === 3999) yield;
    const to = start[part[ids[n * r]]]++;
    for (let k = 0; k < n; k++) a[n * to + k] = ids[n * r + k];
    for (let k = 0; k < m; k++) b[m * to + k] = numbers[m * r + k];
  }
  return [a, b];
}

const inside = ([v, w]) => v > -1e-6 && w > -1e-6 && v + w < 1 + 1e-6;

/** Two axes in the plane with that normal. */
function axes(nx, ny, nz) {
  const [ex, ey] = Math.abs(nx) > 0.7 ? [0, 1] : [1, 0];
  const d = ex * nx + ey * ny;
  const x = ex - nx * d; const y = ey - ny * d; const z = -nz * d; const l = Math.hypot(x, y, z);
  const [u, v, w] = [x / l, y / l, z / l];
  return [u, v, w, ny * w - nz * v, nz * u - nx * w, nx * v - ny * u];
}
/** Into the plane of a triangle: [along, across, height]; and back. */
const frame = (T) => (x, y, z) => [x * T[7] + y * T[8] + z * T[9], x * T[10] + y * T[11] + z * T[12], x * T[3] + y * T[4] + z * T[5]];
const back = (T, p, h) => [T[7] * p[0] + T[10] * p[1] + T[3] * h, T[8] * p[0] + T[11] * p[1] + T[4] * h, T[9] * p[0] + T[12] * p[1] + T[5] * h];
const at = (f, P, i) => f(P[3 * i], P[3 * i + 1], P[3 * i + 2]);

/** `settlingSteps` in one go. */
export function settlingOf(m) {
  const steps = settlingSteps(m);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

let moved = new Uint8Array(0);

/**
 * Put the parts back on the skin after dents.
 * @param {Float32Array} position where the dents have put the vertices; changed in place
 * @param {Float32Array} base where they were before @param {object} s of `settlingSteps`
 * @param {Uint8Array|null} apart tags of the vertices, when a bumper hangs or is gone: what has another tag is no longer below it
 */
export function settle(position, base, s, apart = null) {
  const n = position.length / 3;
  if (moved.length < n) moved = new Uint8Array(n); else moved.fill(0, 0, n);
  for (let i = 0, j = 0; i < n; i++, j += 3) if (position[j] !== base[j] || position[j + 1] !== base[j + 1] || position[j + 2] !== base[j + 2]) moved[i] = 1;
  const { on, onW, over, overW, same, part } = s;
  let o = 0; const last = over.length / 6;
  /** Lift a part where what lies below would come through. */
  const lift = () => {
    const k = 6 * o; const w = 8 * o;
    const a = over[k]; const b = over[k + 1]; const c = over[k + 2]; const d = over[k + 3]; const e = over[k + 4]; const f = over[k + 5];
    if (!(moved[a] | moved[b] | moved[c] | moved[d] | moved[e] | moved[f]) || (apart && apart[a] !== apart[d])) return;
    const u1 = overW[w]; const u2 = overW[w + 1]; const u0 = 1 - u1 - u2; const l1 = overW[w + 2]; const l2 = overW[w + 3]; const l0 = 1 - l1 - l2;
    let room = 0;
    for (let q = 0; q < 3; q++) room += overW[w + 4 + q] * (u0 * position[3 * a + q] + u1 * position[3 * b + q] + u2 * position[3 * c + q] - l0 * position[3 * d + q] - l1 * position[3 * e + q] - l2 * position[3 * f + q]);
    const short = overW[w + 7] - room;
    if (short <= 1e-5) return;
    for (let q = 0; q < 3; q++) { const p = overW[w + 4 + q] * short; position[3 * a + q] += p; position[3 * b + q] += p; position[3 * c + q] += p; }
    moved[a] = moved[b] = moved[c] = 1;
  };
  for (let i = 0; i < on.length / 4; i++) {
    const v = on[4 * i];
    // Everything below this part is in its place before the part follows it.
    while (o < last && part[over[6 * o]] < part[v]) { lift(); o++; }
    const a = on[4 * i + 1]; const b = on[4 * i + 2]; const c = on[4 * i + 3];
    if (!(moved[v] | moved[a] | moved[b] | moved[c]) || (apart && apart[v] !== apart[a])) continue;
    const w1 = onW[2 * i]; const w2 = onW[2 * i + 1]; const w0 = 1 - w1 - w2;
    for (let q = 0; q < 3; q++) position[3 * v + q] = base[3 * v + q] + w0 * (position[3 * a + q] - base[3 * a + q]) + w1 * (position[3 * b + q] - base[3 * b + q]) + w2 * (position[3 * c + q] - base[3 * c + q]);
    moved[v] = 1;
  }
  for (; o < last; o++) lift();
  for (let i = 0; i < same.length; i += 2) {
    const v = 3 * same[i]; const from = 3 * same[i + 1];
    if (moved[same[i + 1]]) { position[v] = position[from]; position[v + 1] = position[from + 1]; position[v + 2] = position[from + 2]; }
  }
}

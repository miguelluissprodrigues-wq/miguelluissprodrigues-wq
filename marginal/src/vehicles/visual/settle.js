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
  /** @param {number} most triangles that may come */
  constructor(most) { this.cells = new Map(); this.seen = new Int32Array(most); this.search = 0; this.found = []; }

  /** @param {Float64Array} box low and high corners of all triangles, six numbers each */
  add(t, box) {
    const b = 6 * t; const x1 = cellOf(box[b + 3]); const y1 = cellOf(box[b + 4]); const z1 = cellOf(box[b + 5]);
    for (let x = cellOf(box[b]); x <= x1; x++) for (let y = cellOf(box[b + 1]); y <= y1; y++) for (let z = cellOf(box[b + 2]); z <= z1; z++) {
      const k = keyOf(x, y, z); const l = this.cells.get(k);
      if (l) l.push(t); else this.cells.set(k, [t]);
    }
  }

  /** The list is used again by the next call. */
  near(lx, ly, lz, hx, hy, hz, room) {
    const { found, seen } = this; const s = ++this.search; let n = 0;
    const x1 = cellOf(hx + room); const y1 = cellOf(hy + room); const z1 = cellOf(hz + room);
    for (let x = cellOf(lx - room); x <= x1; x++) for (let y = cellOf(ly - room); y <= y1; y++) for (let z = cellOf(lz - room); z <= z1; z++) {
      const cell = this.cells.get(keyOf(x, y, z));
      if (cell) for (let i = 0; i < cell.length; i++) { const t = cell[i]; if (seen[t] !== s) { seen[t] = s; found[n++] = t; } }
    }
    found.length = n; return found;
  }
}

/** Cut the polygon of `n` corners (x, y in `from`) along the line from a to b; what lies left of it goes to `to`. @returns {number} its corners */
function clip(from, n, to, ax, ay, bx, by) {
  const dx = bx - ax; const dy = by - ay; let out = 0;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    const px = from[2 * i]; const py = from[2 * i + 1]; const qx = from[2 * j]; const qy = from[2 * j + 1];
    const s = dx * (py - ay) - dy * (px - ax); const t = dx * (qy - ay) - dy * (qx - ax);
    if (s >= 0) { to[2 * out] = px; to[2 * out + 1] = py; out++; }
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const k = s / (s - t); to[2 * out] = px + (qx - px) * k; to[2 * out + 1] = py + (qy - py) * k; out++; }
  }
  return out;
}

/** Twice the area with its sign. */
function area2(p, n) { let s = 0; for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1; s += p[2 * i] * p[2 * j + 1] - p[2 * i + 1] * p[2 * j]; } return s; }

/** Weights of the second and third corner for (x, y) in a triangle whose corners are the first six numbers of `T` from `o` on; left in `W`. */
const W = new Float64Array(2);
function weights(x, y, T, o) {
  const ax = T[o]; const ay = T[o + 1]; const bx = T[o + 2] - ax; const by = T[o + 3] - ay; const cx = T[o + 4] - ax; const cy = T[o + 5] - ay;
  const d = bx * cy - by * cx;
  W[0] = ((x - ax) * cy - (y - ay) * cx) / d; W[1] = (bx * (y - ay) - by * (x - ax)) / d;
}

/** Metres round a dent to which a table for that dent alone reaches (a lift carries on past the dent), and further for what lies below. */
const ROUND = 0.3;
const BELOW_IT = 0.3;

/** Whether a box comes within `room` of one of the dents. */
function touches(zones, room, x0, y0, z0, x1, y1, z1) {
  for (const { x, y, z, r } of zones) {
    const dx = Math.max(x0 - x, 0, x - x1); const dy = Math.max(y0 - y, 0, y - y1); const dz = Math.max(z0 - z, 0, z - z1); const l = r + room;
    if (dx * dx + dy * dy + dz * dz < l * l) return true;
  }
  return false;
}

/** The set of a key, made when there is none. */
const within = (map, key) => { let s = map.get(key); if (!s) map.set(key, (s = new Set())); return s; };

/**
 * What lies on what, for `settle`. A generator that yields after small pieces of work.
 * @param {object} m a model: `part` numbers the layers of a vertex from the bottom, 1…`skins` are skin others lie on
 * @param {{ x: number, y: number, z: number, r: number }[]} [zones] spheres: only what dents within them need; without them all of it
 * @returns {{ same: Uint16Array|Uint32Array, on: Uint16Array|Uint32Array, onW: Float32Array, over: Uint16Array|Uint32Array, overW: Float32Array, part: Uint16Array }}
 *   `same`: vertex, the one at its place that stands for it; `on`: vertex and the three of the skin that it follows, `onW` two weights;
 *   `over`: three vertices of a part, three of what lies below, `overW`: two weights each, the direction away from the skin, room;
 *   `part` of the model
 */
export function* settlingSteps(m, zones = null) {
  const { position: P, mat, part, skins, index } = m;
  // One vertex stands for all of a part at one place.
  const stand = new Uint32Array(part.length); const known = []; const same = []; const first = [];
  for (let i = 0; i < part.length; i++) {
    if (i % 1500 === 1499) yield;
    stand[i] = i;
    if (!part[i] || mat[4 * i + 2] || mat[4 * i + 3]) continue;
    const k = ((Math.round(P[3 * i] * 1e4) + 65536) * 131072 + Math.round(P[3 * i + 1] * 1e4) + 65536) * 131072 + Math.round(P[3 * i + 2] * 1e4) + 65536;   // 51 bits
    const of = known[part[i]] ??= new Map(); const one = of.get(k);
    if (one === undefined) { of.set(k, i); first.push(i); } else { stand[i] = one; same.push(i, one); }
  }
  yield;
  // Triangles: corners, layer; normal and two axes in the plane; box.
  const most = m.main / 3; const grid = new Grid(most); let count = 0;
  const C = new Uint32Array(3 * most); const layer = new Uint16Array(most); const F = new Float64Array(9 * most); const box = new Float64Array(6 * most);
  const work = new Uint8Array(most);                          // 0: only something others lie on
  for (let k = 0; k < m.main; k += 3) {
    if (k % 900 === 897) yield;
    const a = index[k]; const b = index[k + 1]; const c = index[k + 2];
    if (!part[a] || mat[4 * a + 2] || mat[4 * a + 3] || LOOSE.has(mat[4 * a])) continue;
    const t = count; const o = 6 * t;
    for (let j = 0; j < 3; j++) { const p = P[3 * a + j]; const q = P[3 * b + j]; const r = P[3 * c + j]; box[o + j] = Math.min(p, q, r); box[o + 3 + j] = Math.max(p, q, r); }
    if (zones && !touches(zones, ROUND + BELOW_IT, box[o], box[o + 1], box[o + 2], box[o + 3], box[o + 4], box[o + 5])) continue;
    const ux = P[3 * b] - P[3 * a]; const uy = P[3 * b + 1] - P[3 * a + 1]; const uz = P[3 * b + 2] - P[3 * a + 2];
    const vx = P[3 * c] - P[3 * a]; const vy = P[3 * c + 1] - P[3 * a + 1]; const vz = P[3 * c + 2] - P[3 * a + 2];
    const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-8) continue;
    axes(nx / l, ny / l, nz / l, F, 9 * t);
    C[3 * t] = stand[a]; C[3 * t + 1] = stand[b]; C[3 * t + 2] = stand[c]; layer[t] = part[a];
    work[t] = !zones || touches(zones, ROUND, box[o], box[o + 1], box[o + 2], box[o + 3], box[o + 4], box[o + 5]) ? 1 : 0;
    grid.add(t, box); count++;
  }
  yield;
  /** Each triangle in its own plane, once it is asked for: its corners, its height. */
  const flat = new Float64Array(7 * count); const known2 = new Uint8Array(count);
  const inPlane = (s) => {
    if (known2[s]) return;
    known2[s] = 1; const f = 9 * s;
    for (let j = 0; j < 3; j++) {
      const v = 3 * C[3 * s + j]; const x = P[v]; const y = P[v + 1]; const z = P[v + 2];
      flat[7 * s + 2 * j] = x * F[f + 3] + y * F[f + 4] + z * F[f + 5]; flat[7 * s + 2 * j + 1] = x * F[f + 6] + y * F[f + 7] + z * F[f + 8];
      if (!j) flat[7 * s + 6] = x * F[f] + y * F[f + 1] + z * F[f + 2];
    }
  };
  // The triangle of the skin below (or beside) each vertex of a part.
  const on = []; const onW = []; const under = new Int32Array(part.length).fill(-1);
  let done = 0;
  for (let n = 0; n < first.length; n++) {
    const i = first[n];
    if (part[i] < 2 || LOOSE.has(mat[4 * i])) continue;
    const x = P[3 * i]; const y = P[3 * i + 1]; const z = P[3 * i + 2];
    if (zones && !touches(zones, ROUND + BELOW_IT, x, y, z, x, y, z)) continue;
    if (++done % 40 === 0) yield;
    let best = ABOVE; let hit = -1; let w1 = 0; let w2 = 0;
    const found = grid.near(x, y, z, x, y, z, 0.02);
    for (let q = 0; q < found.length; q++) {
      const t = found[q];
      if (layer[t] > skins || layer[t] >= part[i]) continue;
      inPlane(t);
      const f = 9 * t; const a = 3 * C[3 * t];
      const h = (x - P[a]) * F[f] + (y - P[a + 1]) * F[f + 1] + (z - P[a + 2]) * F[f + 2];
      if (h < -BELOW || Math.abs(h) >= best) continue;
      weights(x * F[f + 3] + y * F[f + 4] + z * F[f + 5], x * F[f + 6] + y * F[f + 7] + z * F[f + 8], flat, 7 * t);
      if (W[0] < -0.02 || W[1] < -0.02 || W[0] + W[1] > 1.02) continue;
      best = Math.abs(h); hit = t; w1 = W[0]; w2 = W[1];
    }
    if (hit < 0) continue;
    under[i] = hit;
    on.push(i, C[3 * hit], C[3 * hit + 1], C[3 * hit + 2]); onW.push(w1, w2);
  }
  yield;
  // Where a triangle of a part lies over another layer: the corners of what they share.
  const over = []; const overW = []; const points = new Map();
  const up = new Float64Array(9); const pa = new Float64Array(24); const pb = new Float64Array(24);
  let shared = 0; const S = [];                               // what one triangle shares with those below: records that are used again
  /** Height of the upper triangle of a record over the lower one at a place of its plane; its weights stay in `W`. */
  const height = (o, x, y) => { weights(x, y, o.up, 0); return o.up[6] * (1 - W[0] - W[1]) + o.up[7] * W[0] + o.up[8] * W[1] - o.z; };
  for (let t = 0; t < count; t++) {
    if (t % 8 === 0) yield;
    if (layer[t] < 2 || !work[t]) continue;
    const u0 = C[3 * t]; const u1 = C[3 * t + 1]; const u2 = C[3 * t + 2];
    const own = under[u0];
    if (own >= 0 && own === under[u1] && own === under[u2]) continue;   // flat on one triangle: it moves with it
    shared = 0;
    const b = 6 * t; const nx = F[9 * t]; const ny = F[9 * t + 1]; const nz = F[9 * t + 2];
    const found = grid.near(box[b], box[b + 1], box[b + 2], box[b + 3], box[b + 4], box[b + 5], 0.01);
    for (let q = 0; q < found.length; q++) {
      const s = found[q]; const f = 9 * s;
      if (layer[s] >= layer[t] || nx * F[f] + ny * F[f + 1] + nz * F[f + 2] < 0.3) continue;
      inPlane(s);
      const e = 7 * s; const z = flat[e + 6];
      for (let j = 0; j < 3; j++) { const v = 3 * C[3 * t + j]; up[6 + j] = P[v] * F[f] + P[v + 1] * F[f + 1] + P[v + 2] * F[f + 2]; }
      if (Math.max(up[6], up[7], up[8]) < z - 0.001 || Math.min(up[6], up[7], up[8]) > z + ABOVE) continue;
      for (let j = 0; j < 3; j++) { const v = 3 * C[3 * t + j]; up[2 * j] = P[v] * F[f + 3] + P[v + 1] * F[f + 4] + P[v + 2] * F[f + 5]; up[2 * j + 1] = P[v] * F[f + 6] + P[v + 1] * F[f + 7] + P[v + 2] * F[f + 8]; }
      const x0 = flat[e]; const y0 = flat[e + 1]; const x1 = flat[e + 2]; const y1 = flat[e + 3]; const x2 = flat[e + 4]; const y2 = flat[e + 5];
      if (Math.max(up[0], up[2], up[4]) <= Math.min(x0, x1, x2) || Math.min(up[0], up[2], up[4]) >= Math.max(x0, x1, x2) || Math.max(up[1], up[3], up[5]) <= Math.min(y0, y1, y2) || Math.min(up[1], up[3], up[5]) >= Math.max(y0, y1, y2)) continue;
      let n = clip(up, 3, pa, x0, y0, x1, y1);
      if (n > 2) n = clip(pa, n, pb, x1, y1, x2, y2); else continue;
      if (n > 2) n = clip(pb, n, pa, x2, y2, x0, y0); else continue;
      if (n < 3 || area2(pa, n) < 2e-7) continue;
      const o = S[shared] ??= { s: 0, z: 0, n: 0, h: 0, x: 0, y: 0, up: new Float64Array(9), poly: new Float64Array(24) };
      let cx = 0; let cy = 0; for (let j = 0; j < n; j++) { cx += pa[2 * j]; cy += pa[2 * j + 1]; }
      o.s = s; o.z = z; o.n = n; o.x = cx / n; o.y = cy / n; o.up.set(up); o.poly.set(pa);
      o.h = height(o, o.x, o.y);
      if (o.h < -0.0008 || o.h > ABOVE) continue;
      shared++;
    }
    for (let i = 0; i < shared; i++) {
      if (i % 6 === 5) yield;
      const o = S[i]; const { s } = o; const f = 9 * s;
      const px = F[f + 3] * o.x + F[f + 6] * o.y + F[f] * o.z; const py = F[f + 4] * o.x + F[f + 7] * o.y + F[f + 1] * o.z; const pz = F[f + 5] * o.x + F[f + 8] * o.y + F[f + 2] * o.z;
      // Only what lies next below: the rest is kept in order by the layer between.
      let between = false;
      for (let j = 0; j < shared && !between; j++) {
        const q = S[j]; const g = 9 * q.s;
        if (layer[q.s] === layer[s] || !(q.h < o.h - 1e-4)) continue;
        weights(px * F[g + 3] + py * F[g + 4] + pz * F[g + 5], px * F[g + 6] + py * F[g + 7] + pz * F[g + 8], flat, 7 * q.s);
        between = W[0] > -1e-6 && W[1] > -1e-6 && W[0] + W[1] < 1 + 1e-6;
      }
      if (between) continue;
      const taken = within(points, layer[t] * 65536 + layer[s]);
      for (let j = 0; j < o.n; j++) {
        const x = o.poly[2 * j]; const y = o.poly[2 * j + 1];
        const key = ((Math.round((F[f + 3] * x + F[f + 6] * y + F[f] * o.z) * 2000) + 65536) * 131072 + Math.round((F[f + 4] * x + F[f + 7] * y + F[f + 1] * o.z) * 2000) + 65536) * 131072 + Math.round((F[f + 5] * x + F[f + 8] * y + F[f + 2] * o.z) * 2000) + 65536;
        if (taken.has(key)) continue;
        taken.add(key);
        const room = Math.min(Math.max(height(o, x, y), LEAST), MOST); const a1 = W[0]; const a2 = W[1];
        weights(x, y, flat, 7 * s);
        over.push(u0, u1, u2, C[3 * s], C[3 * s + 1], C[3 * s + 2]);
        overW.push(a1, a2, W[0], W[1], F[f], F[f + 1], F[f + 2], room);
      }
    }
  }
  yield;
  // From the bottom upwards: what lies above rests on what is settled already.
  const [lift, liftW] = yield* byPart(over, 6, overW, 8, part);
  const [follow, followW] = yield* byPart(on, 4, onW, 2, part);
  return { same: indices(same, part.length), on: follow, onW: followW, over: lift, overW: liftW, part };
}

/** An array for indices, or of them, of `n` vertices: two bytes each where that is enough. */
const indices = (of, n) => (n > 65535 ? new Uint32Array(of) : new Uint16Array(of));

/** Rows of indices and of numbers, sorted by the part of the first index; the order within a part stays. */
function* byPart(ids, n, numbers, m, part) {
  const rows = ids.length / n; const start = [];
  for (let r = 0; r < rows; r++) { const p = part[ids[n * r]] + 1; start[p] = (start[p] ?? 0) + 1; }
  for (let p = 0, sum = 0; p < start.length; p++) { sum += start[p] ?? 0; start[p] = sum; }
  const a = indices(ids.length, part.length); const b = new Float32Array(numbers.length);
  for (let r = 0; r < rows; r++) {
    if (r % 4000 === 3999) yield;
    const to = start[part[ids[n * r]]]++;
    for (let k = 0; k < n; k++) a[n * to + k] = ids[n * r + k];
    for (let k = 0; k < m; k++) b[m * to + k] = numbers[m * r + k];
  }
  return [a, b];
}

/** The normal and two axes in the plane with that normal, nine numbers from `o` on. */
function axes(nx, ny, nz, to, o) {
  const side = Math.abs(nx) > 0.7; const d = side ? ny : nx;
  const x = (side ? 0 : 1) - nx * d; const y = (side ? 1 : 0) - ny * d; const z = -nz * d; const l = Math.hypot(x, y, z);
  const u = x / l; const v = y / l; const w = z / l;
  to[o] = nx; to[o + 1] = ny; to[o + 2] = nz; to[o + 3] = u; to[o + 4] = v; to[o + 5] = w;
  to[o + 6] = ny * w - nz * v; to[o + 7] = nz * u - nx * w; to[o + 8] = nx * v - ny * u;
}

/** `settlingSteps` in one go. */
export function settlingOf(m, zones = null) {
  const steps = settlingSteps(m, zones);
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

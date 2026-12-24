/**
 * Lays thin parts (panel gaps, trim lines, stripes, lettering) exactly on the triangles of the skin below them. Placed by the
 * smooth curves of the body alone they would sink wherever the flat triangles stand outside the curve, or bridge a crease.
 * Three-free; used by `Builder.finishSteps`.
 */

const CELL = 0.2;                                             // metres, of the grid that finds the skin under a face
const REACH = 0.035;                                          // metres between where a part was placed and the skin it belongs to
const EVEN = 0.001;                                           // metres; how far the skin may lie from a straight piece above it
const OVERLAP = 0.0015;                                       // metres by which a solid face reaches over its neighbours
const SLIVER = 2e-8;                                          // square metres; smaller pieces are left out

const key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);

/** The finished triangles a part can lie on. */
export class Skin {
  /** @param {{ position: number[], normal: number[] }} out arrays of the builder */
  constructor(out) {
    this.out = out;
    this.tris = [];
    this.grid = new Map();
    this.mark = [];                                           // per triangle: the last search that saw it
    this.search = 0;
  }

  add(a, b, c) {
    const P = this.out.position;
    const id = this.tris.length / 3;
    this.tris.push(a, b, c);
    this.mark.push(0);
    const low = (k) => Math.floor(Math.min(P[3 * a + k], P[3 * b + k], P[3 * c + k]) / CELL);
    const high = (k) => Math.floor(Math.max(P[3 * a + k], P[3 * b + k], P[3 * c + k]) / CELL);
    const y0 = low(1); const y1 = high(1); const z0 = low(2); const z1 = high(2); const x1 = high(0);
    for (let x = low(0); x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const q = key(x, y, z);
      const list = this.grid.get(q);
      if (list) list.push(id); else this.grid.set(q, [id]);
    }
  }

  /** Triangles near the corners `at` of a face, each once. */
  near(at) {
    const found = [];
    const s = ++this.search;
    const lo = []; const hi = [];
    for (let k = 0; k < 3; k++) {
      lo.push(Math.floor((Math.min(at[0][k], at[1][k], at[2][k], at[3][k]) - REACH) / CELL));
      hi.push(Math.floor((Math.max(at[0][k], at[1][k], at[2][k], at[3][k]) + REACH) / CELL));
    }
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const list = this.grid.get(key(x, y, z));
      if (list) for (const t of list) if (this.mark[t] !== s) { this.mark[t] = s; found.push(t); }
    }
    return found;
  }
}

/** The part of polygon `poly` ([x, y]…) left of the line from `a` to `b`. */
function clip(poly, a, b) {
  const out = [];
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const side = (p) => dx * (p[1] - a[1]) - dy * (p[0] - a[0]);
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length];
    const s = side(p); const t = side(q);
    if (s >= 0) out.push(p);
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const k = s / (s - t); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
  }
  return out;
}

const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const [a, b] = [p[i], p[(i + 1) % p.length]]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };

/** Weights of `p` in the triangle a, b, c (2D). */
function weights(p, a, b, c) {
  const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const v = ((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])) / d;
  const w = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d;
  return [1 - v - w, v, w];
}

const mid = (a, b) => a.map((v, k) => (v + b[k]) / 2);

/**
 * Lay every face of the chunk `c` on the skin below it, `c.drape` metres above: in one piece where the skin is flat enough
 * under it, else in halves or cut along the edges of the skin's triangles, whichever takes fewer. The pieces take the shading
 * normals of the skin. A generator; appends to the builder's arrays.
 * @param {(s: object, vertex: number[]) => number} put adds a vertex, position, normal and uv, and gives its index
 * @param {(s: object) => number[]} target index list of a style @param {(s: object) => boolean} solid whether it is not blended
 */
export function* drapeChunk(c, skin, put, target, solid) {
  let done = 0;
  for (const { ids, s } of c.faces) {
    if (++done % 8 === 0) yield;
    let at = ids.map((i) => [c.pos[3 * i], c.pos[3 * i + 1], c.pos[3 * i + 2], c.uv[3 * i], c.uv[3 * i + 1], c.uv[3 * i + 2]]);
    if (solid(s)) at = wider(at);
    const list = target(s);
    for (const piece of yield* lay(at, 3, skin, c.drape, skin.near(at))) {
      const made = piece.corners().map((q) => put(s, q));
      for (let i = 1; i + 1 < made.length; i++) if (made[0] !== made[i] && made[i] !== made[i + 1] && made[0] !== made[i + 1]) list.push(made[0], made[i], made[i + 1]);
    }
  }
}

/**
 * A face with its corners moved outwards, texture and all. Neighbours are cut differently, so their common edge has corners that only one of them
 * has: paint would show through the crack in single pixels.
 */
function wider(at) {
  return at.map((p, i) => {
    const out = p.slice();
    for (const q of [at[(i + 1) % 4], at[(i + 3) % 4]]) {
      const l = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (l > 1e-5) for (let k = 0; k < 6; k++) out[k] += (p[k] - q[k]) * Math.min(OVERLAP / l, 0.2);
    }
    return out;
  });
}

const triangles = (list) => list.reduce((n, p) => n + p.n, 0);

/** One face, four corners [x, y, z, u, v, w], as pieces { n: triangles, corners() → [position, normal, uv]… }; halved at
 * most `depth` times. Yields now and then. */
function* lay(at, depth, skin, drape, near) {
  const { position: P, normal: N } = skin.out;
  const [A, B, C, D] = at;
  const d1 = [0, 1, 2].map((k) => C[k] - A[k]); const d2 = [0, 1, 2].map((k) => D[k] - B[k]);
  const n = [d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]];
  const l = Math.hypot(...n);
  if (l < 1e-10) return [];
  for (let k = 0; k < 3; k++) n[k] /= l;
  const el = Math.hypot(...d1);
  const e = d1.map((v) => v / el);
  const f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  /** Into the plane of the face: along it twice, and the height above it. */
  const flat = (px, py, pz) => { const x = px - A[0]; const y = py - A[1]; const z = pz - A[2]; return [x * e[0] + y * e[1] + z * e[2], x * f[0] + y * f[1] + z * f[2], x * n[0] + y * n[1] + z * n[2]]; };
  const quad = at.map((p) => flat(p[0], p[1], p[2]));
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
  for (const q of quad) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
  z0 -= REACH; z1 += REACH;
  const T = skin.tris;
  const under = [];                                           // skin below: indices and the three corners in the plane of the face
  const mine = [];                                            // what may lie under a half of the face
  for (const t of near) {
    const v = [T[3 * t], T[3 * t + 1], T[3 * t + 2]];
    const a = flat(P[3 * v[0]], P[3 * v[0] + 1], P[3 * v[0] + 2]);
    const b = flat(P[3 * v[1]], P[3 * v[1] + 1], P[3 * v[1] + 2]);
    const g = flat(P[3 * v[2]], P[3 * v[2] + 1], P[3 * v[2] + 2]);
    if (Math.min(a[0], b[0], g[0]) > x1 || Math.max(a[0], b[0], g[0]) < x0 || Math.min(a[1], b[1], g[1]) > y1 || Math.max(a[1], b[1], g[1]) < y0
      || Math.min(a[2], b[2], g[2]) > z1 || Math.max(a[2], b[2], g[2]) < z0) continue;
    mine.push(t);
    const facing = (b[0] - a[0]) * (g[1] - a[1]) - (b[1] - a[1]) * (g[0] - a[0]);
    if (facing <= 1e-9) continue;
    const long = Math.hypot((b[1] - a[1]) * (g[2] - a[2]) - (b[2] - a[2]) * (g[1] - a[1]), (b[2] - a[2]) * (g[0] - a[0]) - (b[0] - a[0]) * (g[2] - a[2]), facing);
    if (facing < 0.17 * long) continue;                        // it stands across the part, or looks away
    let poly = clip(quad, a, b);
    if (poly.length > 2) poly = clip(poly, b, g);
    if (poly.length > 2) poly = clip(poly, g, a);
    if (poly.length < 3 || area(poly) < SLIVER) continue;
    under.push({ v, a, b, g, poly });
  }
  const height = (u, w) => w[0] * u.a[2] + w[1] * u.b[2] + w[2] * u.g[2];
  /** Weights in the half of the face that `p` is in, and that half. */
  const place = (p) => {
    const m = weights(p, quad[0], quad[1], quad[2]);
    return m[1] >= 0 ? [m, 0, 1, 2] : [weights(p, quad[0], quad[2], quad[3]), 0, 2, 3];
  };
  const pieces = [];
  let whole = 0;
  let n4 = 0;
  for (const u of under) {
    if (++n4 % 5 === 0) yield;
    u.z = u.poly.map((p) => height(u, weights(p, u.a, u.b, u.g)));
    const far = u.poly.reduce((q, p, i) => { const [m, x, y, z] = place(p); return Math.max(q, Math.abs(u.z[i] - m[0] * quad[x][2] - m[1] * quad[y][2] - m[2] * quad[z][2])); }, 0);
    if (far > REACH || (under.length > 1 && covered(u, under, height, drape))) continue;   // another part of the body; or it is hidden
    pieces.push(u);
    whole += area(u.poly);
  }
  /** The corner of a piece at `p`, whose skin is `u`. */
  const corner = (p, u) => {
    const w = weights(p, u.a, u.b, u.g);
    const z = height(u, w) + drape;
    const r = [0, 1, 2].map((k) => w[0] * N[4 * u.v[0] + k] + w[1] * N[4 * u.v[1] + k] + w[2] * N[4 * u.v[2] + k]);
    const rl = Math.hypot(...r) || 1;
    const [m, i, j, o] = place(p);
    return [...[0, 1, 2].map((k) => A[k] + p[0] * e[k] + p[1] * f[k] + z * n[k]), ...r.map((q) => q / rl), ...[3, 4, 5].map((k) => m[0] * at[i][k] + m[1] * at[j][k] + m[2] * at[o][k])];
  };
  const size = area(quad);
  if (whole > size * 0.995 && whole < size * 1.005) {          // skin under all of it, and one layer only
    const below = quad.map((p) => pieces.find((u) => weights(p, u.a, u.b, u.g).every((w) => w > -1e-4)));
    if (below.every(Boolean)) {
      const z = quad.map((p, i) => height(below[i], weights(p, below[i].a, below[i].b, below[i].g)));
      const even = pieces.every((u) => u.poly.every((p, i) => { const [m, x, y, o] = place(p); return Math.abs(u.z[i] - m[0] * z[x] - m[1] * z[y] - m[2] * z[o]) < EVEN; }));
      if (even) return [{ n: 2, corners: () => quad.map((p, i) => corner(p, below[i])) }];
    }
  }
  const cut = pieces.map((u) => ({ n: u.poly.length - 2, corners: () => u.poly.map((p) => corner(p, u)) }));
  if (depth === 0 || triangles(cut) < 5) return cut;
  const [p, q] = [mid(A, B), mid(D, C)];                      // the ends may be flat: whichever takes fewer triangles
  yield;
  const halves = [...yield* lay([A, p, q, D], depth - 1, skin, drape, mine), ...yield* lay([p, B, C, q], depth - 1, skin, drape, mine)];
  return triangles(halves) < triangles(cut) ? halves : cut;
}

/** Whether another part of the skin lies over all of piece `own`: a bumper over the body. */
function covered(own, under, height, drape) {
  const { poly, z } = own;
  const c = [0, 1].map((k) => poly.reduce((q, p) => q + p[k], 0) / poly.length);
  const points = [[c, z.reduce((q, h) => q + h, 0) / z.length], ...poly.map((p, i) => [[p[0] + (c[0] - p[0]) * 0.05, p[1] + (c[1] - p[1]) * 0.05], z[i]])];
  return points.every(([p, h]) => under.some((u) => {
    if (u === own) return false;
    const w = weights(p, u.a, u.b, u.g);
    const over = height(u, w) - h;
    return w[0] >= -1e-6 && w[1] >= -1e-6 && w[2] >= -1e-6 && over > drape && over < REACH;
  }));
}

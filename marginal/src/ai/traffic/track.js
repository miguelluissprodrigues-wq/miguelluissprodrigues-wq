/**
 * Driving lines: polylines resampled to one uniform step, so that a position on them costs two array reads.
 * Three-free. Metres, m/s, radians; x, z are world coordinates.
 */
const LAT_G = 2.1;                     // m/s², side acceleration a calm driver accepts
const EASE = 1.7;                      // m/s², deceleration the speed profile is built with

/** Length of (x, z) or (x, y, z). `Math.hypot` makes garbage of every number that goes in or out. */
export const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

/** Unit direction from a to b written to `out` as [dx, dz, length]. */
function leg(ax, az, bx, bz, out) {
  const dx = bx - ax; const dz = bz - az;
  const l = Math.hypot(dx, dz) || 1e-9;
  out[0] = dx / l; out[1] = dz / l; out[2] = l;
  return out;
}

/**
 * Replace the corners of a polyline by circular arcs.
 * @param {number[]} p flat x, z pairs @param {(signedTurn: number) => number} radius largest radius for a turn (+ right)
 * @returns {number[]} flat pairs; the first and last point stay
 */
export function roundCorners(p, radius) {
  const n = p.length / 2;
  if (n < 3) return p.slice();
  const out = [p[0], p[1]];
  const u = [0, 0, 0]; const v = [0, 0, 0];
  for (let i = 1; i < n - 1; i++) {
    const x = p[2 * i]; const z = p[2 * i + 1];
    leg(p[2 * i - 2], p[2 * i - 1], x, z, u);
    leg(x, z, p[2 * i + 2], p[2 * i + 3], v);
    const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);   // + right
    const half = Math.tan(Math.min(Math.abs(turn), 2.8) / 2);
    if (half < 0.01) { out.push(x, z); continue; }
    const room = Math.min(u[2] * (i === 1 ? 1 : 0.5), v[2] * (i === n - 2 ? 1 : 0.5));
    const r = Math.min(room / half, radius(turn));
    const t = r * half;
    const k = Math.max(2, Math.ceil(Math.abs(turn) / 0.2));
    const side = Math.sign(turn);
    for (let j = 0; j <= k; j++) {
      const a = (Math.abs(turn) * j) / k;
      const ahead = r * Math.sin(a) - t; const aside = side * r * (1 - Math.cos(a));
      out.push(x + u[0] * ahead - u[1] * aside, z + u[1] * ahead + u[0] * aside);
    }
  }
  out.push(p[2 * n - 2], p[2 * n - 1]);
  return out;
}

export class Track {
  /**
   * @param {number[]} p flat x, z pairs @param {number} step wanted spacing, m
   * @param {number} limit speed limit, m/s @param {number} [smooth] passes of a 1-2-1 filter
   */
  constructor(p, step, limit, smooth = 0) {
    const m = p.length / 2;
    let len = 0;
    const cum = new Float64Array(m);
    for (let i = 1; i < m; i++) cum[i] = len += Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
    /** Length in metres. */
    this.len = Math.max(len, 0.01);
    const n = this.n = Math.max(1, Math.ceil(this.len / step));
    this.step = this.len / n;
    const xs = this.xs = new Float64Array(n + 1);
    const zs = this.zs = new Float64Array(n + 1);
    for (let i = 0, k = 1; i <= n; i++) {
      const s = i * this.step;
      while (k < m - 1 && cum[k] < s) k++;
      const l = cum[k] - cum[k - 1] || 1;
      const t = Math.min(1, Math.max(0, (s - cum[k - 1]) / l));
      xs[i] = p[2 * k - 2] + (p[2 * k] - p[2 * k - 2]) * t;
      zs[i] = p[2 * k - 1] + (p[2 * k + 1] - p[2 * k - 1]) * t;
    }
    for (let q = 0; q < smooth; q++) {
      let ax = xs[0]; let az = zs[0];
      for (let i = 1; i < n; i++) {
        const bx = xs[i]; const bz = zs[i];
        xs[i] = (ax + 2 * bx + xs[i + 1]) / 4; zs[i] = (az + 2 * bz + zs[i + 1]) / 4;
        ax = bx; az = bz;
      }
    }
    /** Speed a calm driver has at each sample, m/s; falls in time for the bends inside the track. */
    this.vmax = new Float32Array(n + 1).fill(limit);
    this.minRadius = Infinity;
    this._bends(limit);
  }

  _bends(limit) {
    const { xs, zs, n, step, vmax } = this;
    const w = Math.max(1, Math.round(2.5 / step));      // over 2.5 m each way: kinks of the map are no bends
    for (let i = 1; i < n; i++) {
      const a = Math.max(0, i - w); const b = Math.min(n, i + w);
      const ux = xs[i] - xs[a]; const uz = zs[i] - zs[a];
      const vx = xs[b] - xs[i]; const vz = zs[b] - zs[i];
      const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
      const r = ((b - a) * step) / 2 / Math.max(turn, 1e-4);
      if (r < this.minRadius) this.minRadius = r;
      vmax[i] = Math.min(limit, Math.max(2, Math.sqrt(LAT_G * r)));
    }
    if (n > 1) { vmax[0] = Math.min(limit, vmax[1] + 1); vmax[n] = Math.min(limit, vmax[n - 1] + 1); }
    this.ease();
  }

  /** Lower speeds before a slow place so that `EASE` is enough to reach it. */
  ease() {
    const { vmax, n, step } = this;
    for (let i = n - 1; i >= 0; i--) vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] ** 2 + 2 * EASE * step));
  }

  /** No faster than `v` between two positions. */
  slow(s0, s1, v) {
    const { vmax, n, step } = this;
    for (let i = Math.max(0, Math.floor(s0 / step)); i <= Math.min(n, Math.ceil(s1 / step)); i++) vmax[i] = Math.min(vmax[i], v);
    this.ease();
  }

  /** Allowed speed at s, m/s. */
  speedAt(s) {
    const i = Math.min(this.n, Math.max(0, Math.round(s / this.step)));
    return this.vmax[i];
  }

  /** Point at s (goes on straight beyond the ends): `out` = [x, z, dx, dz] with the unit direction. */
  at(s, out) {
    const { xs, zs, n, step } = this;
    let i = Math.floor(s / step);
    if (i < 0) i = 0; else if (i >= n) i = n - 1;
    const t = s / step - i;
    const dx = xs[i + 1] - xs[i]; const dz = zs[i + 1] - zs[i];
    const l = Math.sqrt(dx * dx + dz * dz) || 1e-9;
    out[0] = xs[i] + dx * t; out[1] = zs[i] + dz * t;
    out[2] = dx / l; out[3] = dz / l;
    return out;
  }

  /** Position of the point of the track nearest to (x, z), looking `reach` metres to both sides of `s`. Not clamped at the ends. */
  project(x, z, s, reach, out) {
    const { xs, zs, n, step } = this;
    const i0 = Math.max(0, Math.min(n - 1, Math.floor((s - reach) / step)));
    const i1 = Math.max(0, Math.min(n - 1, Math.floor((s + reach) / step)));
    let best = Infinity;
    for (let i = i0; i <= i1; i++) {
      const dx = xs[i + 1] - xs[i]; const dz = zs[i + 1] - zs[i];
      const l2 = dx * dx + dz * dz || 1e-9;
      let t = ((x - xs[i]) * dx + (z - zs[i]) * dz) / l2;
      if (t < 0 && i > 0) t = 0;
      if (t > 1 && i < n - 1) t = 1;
      const ex = x - xs[i] - dx * t; const ez = z - zs[i] - dz * t;
      const d = ex * ex + ez * ez;
      if (d < best) {
        best = d;
        out[0] = (i + t) * step;
        out[1] = (dx * ez - dz * ex) / Math.sqrt(l2);   // + right of the track
      }
    }
    return out;
  }
}

const PIECE = 12;                      // samples of a track that share one bounding box

/** Bounding boxes of a track, one for every `PIECE` samples: `[x0, x1, z0, z1, …]`. Made once. */
function boxesOf(track) {
  if (track.boxes) return track.boxes;
  const { xs, zs, n } = track;
  const out = track.boxes = new Float64Array(4 * Math.ceil((n + 1) / PIECE));
  for (let k = 0, i = 0; i <= n; k += 4) {
    let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
    for (const end = Math.min(n + 1, i + PIECE); i < end; i++) {
      if (xs[i] < x0) x0 = xs[i];
      if (xs[i] > x1) x1 = xs[i];
      if (zs[i] < z0) z0 = zs[i];
      if (zs[i] > z1) z1 = zs[i];
    }
    out[k] = x0; out[k + 1] = x1; out[k + 2] = z0; out[k + 3] = z1;
  }
  return out;
}

/** Where two tracks come closer than `clear`: `[a0, a1, b0, b1]` in metres along each, or null. */
export function overlap(A, B, clear) {
  const c2 = clear * clear;
  let a0 = Infinity; let a1 = -Infinity; let b0 = Infinity; let b1 = -Infinity;
  const P = boxesOf(A); const Q = boxesOf(B);
  for (let p = 0; p < P.length; p += 4) {
    const x0 = P[p] - clear; const x1 = P[p + 1] + clear; const z0 = P[p + 2] - clear; const z1 = P[p + 3] + clear;
    const i0 = (p / 4) * PIECE; const i1 = Math.min(A.n, i0 + PIECE - 1);
    for (let q = 0; q < Q.length; q += 4) {
      if (Q[q] > x1 || Q[q + 1] < x0 || Q[q + 2] > z1 || Q[q + 3] < z0) continue;
      const k0 = (q / 4) * PIECE; const k1 = Math.min(B.n, k0 + PIECE - 1);
      for (let i = i0; i <= i1; i++) {
        const x = A.xs[i]; const z = A.zs[i];
        for (let k = k0; k <= k1; k++) {
          const dx = B.xs[k] - x; const dz = B.zs[k] - z;
          if (dx * dx + dz * dz > c2) continue;
          if (i < a0) a0 = i;
          if (i > a1) a1 = i;
          if (k < b0) b0 = k;
          if (k > b1) b1 = k;
        }
      }
    }
  }
  if (a1 < 0) return null;
  return [Math.max(0, a0 * A.step - 0.5), Math.min(A.len, a1 * A.step + 0.5), Math.max(0, b0 * B.step - 0.5), Math.min(B.len, b1 * B.step + 0.5)];
}

/** Separating axes of two rectangles `{ x, z, s, c, hl, hw }` (s, c = sine and cosine of the heading). */
export function boxesOverlap(A, B, slack = 0) {
  const dx = B.x - A.x; const dz = B.z - A.z;
  const cos = Math.abs(A.s * B.s + A.c * B.c); const sin = Math.abs(A.s * B.c - A.c * B.s);
  return Math.abs(dx * A.s - dz * A.c) <= A.hl + B.hl * cos + B.hw * sin - slack && Math.abs(dx * A.c + dz * A.s) <= A.hw + B.hw * cos + B.hl * sin - slack
    && Math.abs(dx * B.s - dz * B.c) <= B.hl + A.hl * cos + A.hw * sin - slack && Math.abs(dx * B.c + dz * B.s) <= B.hw + A.hw * cos + A.hl * sin - slack;
}

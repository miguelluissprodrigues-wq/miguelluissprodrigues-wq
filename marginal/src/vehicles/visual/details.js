/**
 * Parts that sit on a shell: patches (lamps, grilles, plates, bumpers), ribbons (panel gaps),
 * wheels, seats and occupants. Three-free. Every part follows the surface of the shell, because
 * its points are projected on to it.
 */
import { MAT, MOVE, ball, box, style, tiltX, tube } from './mesh.js';

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Surfaces of a shell a part can be fixed to. `at(p, q, off)` → [x, y, z]; `hand` is −1 when
 * growing p runs to the left for someone who looks at the surface with q upwards.
 *   end(shell, 'front' | 'rear', yRef)   p = arc length from the centreline (right +), q = height
 *   flank(shell)                         p = n, q = height, right side
 *   roof(shell)                          p = x, q = n
 */
export const end = (shell, which, yRef) => ({
  hand: which === 'front' ? -1 : 1,
  at: (p, q, off) => shell.endPoint(which, yRef, p, q, off),
});
export const flank = (shell) => ({ hand: -1, at: (p, q, off) => shell.sidePoint(p, q, off) });
export const roof = (shell) => ({ hand: -1, at: (p, q, off) => shell.topPoint(p, q, off) });

/**
 * A curved panel.
 * @param {import('./mesh.js').Builder} b
 * @param {{ hand: number, at: Function }} surface
 * @param {number[][]} corners [p, q] of low-low, high-low, high-high, low-high (p, q order)
 * @param {object} s style
 * @param {object} [o] nu, nv cells; off: distance from the surface; bulge: extra in the middle;
 *   cols: places 0..1 of the nu + 1 columns, evenly spaced without;
 *   skin: draped parts lie on it; drape: lay it on the skin below, so many metres above, `off` is
 *   where to expect that skin, a bumper stands 14 mm out (`drape.js`; no skirt);
 *   round 0..1: rectangle to ellipse; skirt: depth of the edge folded back; edge: its style; uv: [u0, v0, u1, v1]
 */
export function patch(...o) { for (const step of patchSteps(...o)) void step; }

/** The same as a generator that yields after each row, for the large ones. */
export function* patchSteps(b, surface, corners, s, { nu = 4, nv = 2, off = 0.004, bulge = 0, round = 0, skirt = 0, edge = s, uv = [0, 0, 1, 1], crease = 40, cols = null, skin = false, drape = 0 } = {}) {
  const k = b.chunk(crease);
  k.skin = skin;
  k.drape = drape;
  const { hand, at } = surface;
  const [A, B, C, D] = corners;
  if (b.cell && !drape) {                                               // the finest shell bends within a coarse cell and would come through
    if (!cols) nu = Math.max(nu, Math.min(Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / b.cell), 44));
    nv = Math.max(nv, Math.min(Math.ceil(Math.hypot(D[0] - A[0], D[1] - A[1]) / b.cell), 14));
  }
  const e = skirt ? 1 : 0;
  const mirrorText = b.flip ? -1 : 1;
  // Width over height, for patterns that must not be stretched (lamps, plates).
  const [m0, m1, m2, m3] = [[(A[0] + D[0]) / 2, (A[1] + D[1]) / 2], [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2], [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], [(D[0] + C[0]) / 2, (D[1] + C[1]) / 2]];
  const aspect = Math.hypot(m1[0] - m0[0], m1[1] - m0[1]) / Math.max(Math.hypot(m3[0] - m2[0], m3[1] - m2[1]), 1e-4);
  const point = (i, j) => {
    const ci = Math.min(Math.max(i, 0), nu); const cj = Math.min(Math.max(j, 0), nv);
    const out = ci !== i || cj !== j;
    const u0 = (cols ? cols[ci] : ci / nu) * 2 - 1; const v0 = (cj / nv) * 2 - 1;
    const u = lerp(u0, u0 * Math.sqrt(1 - (v0 * v0) / 2), round);
    const v = lerp(v0, v0 * Math.sqrt(1 - (u0 * u0) / 2), round);
    const x = (u + 1) / 2; const y = (v + 1) / 2;
    const p = lerp(lerp(A[0], B[0], x), lerp(D[0], C[0], x), y);
    const q = lerp(lerp(A[1], B[1], x), lerp(D[1], C[1], x), y);
    const d = off + bulge * (1 - u0 * u0) * (1 - v0 * v0) - (out ? skirt : 0);
    const tu = hand * mirrorText < 0 ? 1 - x : x;
    return [...at(p, q, d), lerp(uv[0], uv[2], tu), lerp(uv[1], uv[3], y), aspect];
  };
  const rows = [];
  for (let j = -e; j <= nv + e; j++) {
    const row = [];
    for (let i = -e; i <= nu + e; i++) row.push(k.v(...point(i, j)));
    rows.push(row);
    yield;
  }
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i + 1 < rows[0].length; i++) {
      const q = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]];
      const st = e && (i === 0 || j === 0 || i + 2 === rows[0].length || j + 2 === rows.length) ? edge : s;
      if (hand > 0) k.quad(q[0], q[1], q[2], q[3], st);
      else k.quad(q[0], q[3], q[2], q[1], st);
    }
  }
}

/** Rectangle helper for `patch`: p0, q0, p1, q1. */
export const rect = (p0, q0, p1, q1) => [[p0, q0], [p1, q0], [p1, q1], [p0, q1]];

/** A thin line on a surface along `points` [p, q]: panel gaps, trim strips. `drape`: as for `patch`. */
export function ribbon(b, surface, points, width, s, { off = 0.003, step = 0.07, closed = false, drape = 0 } = {}) {
  const pts = [];
  const src = closed ? [...points, points[0]] : points;
  for (let i = 0; i + 1 < src.length; i++) {
    const [a, c] = [src[i], src[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / step));
    for (let j = 0; j < n; j++) pts.push([lerp(a[0], c[0], j / n), lerp(a[1], c[1], j / n)]);
  }
  pts.push(src[src.length - 1]);
  if (drape) {                                                // the skin cuts it: only the bends of the path are needed
    for (let i = 1; i + 1 < pts.length;) {
      const [a, m, c] = [pts[i - 1], pts[i], pts[i + 1]];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const d = Math.abs((c[0] - a[0]) * (m[1] - a[1]) - (c[1] - a[1]) * (m[0] - a[0])) / Math.max(l, 1e-6);
      const [A, B, M] = [a, c, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]].map((p) => surface.at(p[0], p[1], 0));
      const sag = Math.hypot(...M.map((v, k) => v - (A[k] + B[k]) / 2));   // how far it bends away from the straight piece
      if (l < 0.32 && d < 0.0004 && sag < 0.006) pts.splice(i, 1); else i++;
    }
  }
  const k = b.chunk(60);
  k.drape = drape;
  let last = null;
  // A gap carries the direction across it in its colour, so that the shader can keep it wide enough for the pixels of the screen.
  const styled = s.mat === MAT.seam ? (now) => {
    const at = (v) => [k.pos[3 * v], k.pos[3 * v + 1], k.pos[3 * v + 2]];
    const [p, q, r, t] = [last[1], now[1], last[0], now[0]].map(at);
    const d = p.map((v, i) => r[i] + t[i] - v - q[i]); const l = Math.hypot(...d) || 1;
    return { ...s, rgb: d.map((v) => Math.round((v / l * 0.5 + 0.5) * 255)) };
  } : () => s;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]; const c = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const w = width / 2;
    const p = (-(c[1] - a[1]) / l) * w; const q = ((c[0] - a[0]) / l) * w;
    const now = [k.v(...surface.at(pts[i][0] + p, pts[i][1] + q, off), 0, 1, width), k.v(...surface.at(pts[i][0] - p, pts[i][1] - q, off), 0, 0, width)];
    if (last) {
      if (surface.hand > 0) k.quad(last[1], now[1], now[0], last[0], styled(now));
      else k.quad(last[0], now[0], now[1], last[1], styled(now));
    }
    last = now;
  }
}

// --- wheels ----------------------------------------------------------------------------

/** Surface of revolution about the x axis: `profile` [x, r] from the inner side over the tread to the outer face. */
function lathe(b, c, profile, seg, s, { crease = 40, extra }) {
  b.chunk(crease).grid(seg, profile.length - 1, (i, j) => {
    const t = (i / seg) * Math.PI * 2;
    const [x, r] = profile[j];
    return [c[0] + x, c[1] + r * Math.cos(t), c[2] + r * Math.sin(t), ...extra];
  }, typeof s === 'function' ? (i, j) => s(i, j) : s);
}

/** Part of such a surface, from angle `t0` to `t1` (0 is up, growing towards the rear). */
function sector(b, c, profile, t0, t1, seg, s, extra) {
  b.chunk(35).grid(seg, profile.length - 1, (i, j) => {
    const t = lerp(t0, t1, i / seg);
    const [x, r] = profile[j];
    return [c[0] + x, c[1] + r * Math.cos(t), c[2] + r * Math.sin(t), ...extra];
  }, s);
}

/** A colour with the share `k` of its brightness. */
const shaded = (hex, k) => [16, 8, 0].reduce((c, s) => c + (Math.round(((hex >> s) & 255) * k) << s), 0);

/** Largest tyre or rim radius the shade of a style can carry to the shader, metres. */
const RADIUS_UNIT = 0.6;

/**
 * One wheel, authored for the right side (outer face at +x).
 * @param {import('./mesh.js').Builder} b
 * @param {number} move its `MOVE` id
 * @param {number[]} at centre
 * @param {{ wheelRadius: number, wheelWidth: number }} d
 * @param {{ kind: string, n?: number, color?: number, rimR?: number, both?: boolean, wide?: number, twin?: boolean, fork?: number,
 *   sweep?: number, cross?: number, two?: number, caliper?: number }} rim kinds: `spoke`, `cover`, `steel`. Spokes: `n` of them, `wide` their
 *   width at the rim, `twin` in pairs, `fork` split in two at that share of the radius, `sweep` leaning like a turbine's,
 *   `cross` crossing to a mesh; `two` a second colour for flanks and barrel behind a machined face; `caliper` its colour
 * @param {'hero'|'near'|'mid'|'far'|'proxy'} level
 */
export function wheel(b, move, at, { wheelRadius: R, wheelWidth: W }, rim, level) {
  const extra = [b.flip ? -at[0] : at[0], at[1], at[2]];
  const rr = R * (rim.rimR ?? 0.73);
  const w = W / 2;
  const rubber = style({ mat: MAT.rubber, move, color: 0x1a1a1b, shade: R / RADIUS_UNIT });
  const metal = style({ mat: MAT.rim, move, color: rim.color ?? 0xb9bcc0 });
  const inner = rim.two === undefined ? metal : style({ mat: MAT.rim, move, color: rim.two });
  const dark = style({ mat: MAT.under, move, color: 0x18191a });
  const o = { extra };
  // Seen from afar, spokes and the dark between them are one darker grey.
  const mixed = rim.kind === 'spoke' ? style({ mat: MAT.rim, move, color: shaded(rim.color ?? 0xb9bcc0, 0.62) }) : metal;
  if (level === 'far' || level === 'proxy') {
    const seg = level === 'far' ? 8 : 10;                     // even: a corner stands on the ground
    lathe(b, at, [[-w, R], [w, R]], seg, rubber, o);
    lathe(b, at, [[w, R], [w, rr * 0.92]], seg, rubber, o);
    lathe(b, at, [[w, rr * 0.92], [w * 0.9, 0]], seg, mixed, o);
    if (rim.both || level === 'proxy') lathe(b, at, [[-w, 0], [-w, R]], seg, rim.both ? metal : rubber, o);
    return;
  }
  const hero = level === 'hero';
  const near = hero || level === 'near';
  const seg = hero ? 48 : near ? 22 : 14;
  const wall = (t) => lerp(rr, R, t);
  const half = hero ? [[0.78, 0], [0.97, 0.16], [0.99, 0.5], [0.95, 0.8], [0.84, 0.955], [0.62, 1]] : near ? [[0.8, 0], [0.99, 0.42], [0.93, 0.86], [0.68, 1]] : null;
  const hidden = half?.filter((_, i) => i % 2 === 0 || i === half.length - 1);   // the side towards the car needs fewer
  const tyre = near ? [...hidden.map(([x, t]) => [-w * x, wall(t)]), ...half.map(([x, t]) => [w * x, wall(t)]).reverse()]
    : [[-w * 0.9, rr], [-w * 0.8, R], [w * 0.8, R], [w * 0.95, wall(0.5)], [w * 0.8, rr]];
  lathe(b, at, tyre, seg, rubber, { ...o, crease: near ? 40 : 60 });
  // The disc that stands for the spokes when they turn too fast to be seen.
  if (rim.kind !== 'cover' || near) {
    const disc = style({ mat: MAT.blur, move, color: rim.color ?? 0xb9bcc0, shade: rr / RADIUS_UNIT });
    const x = near ? w * 0.83 : w * 0.78;
    lathe(b, at, [[x, rr * 0.93], [x, rr * 0.12]], near ? 20 : 9, disc, o);
    if (rim.both) lathe(b, at, [[-x, rr * 0.12], [-x, rr * 0.93]], near ? 20 : 9, disc, o);
  }
  if (!near) {                                                // the shader draws the spokes, from their number and width in the shade
    const [n, wide] = rim.kind === 'steel' ? [10, 1] : rim.twin || rim.cross ? [(rim.n ?? 5) * (rim.twin ? 2 : 1), 0] : [rim.n ?? 5, rim.kind === 'cover' || rim.fork || rim.wide > 0.7 ? 3 : 2];
    const drawn = { ...metal, shade: n + 16 * wide };
    lathe(b, at, [[w * 0.8, rr], [w * 0.66, rr * 0.8], [w * 0.5, 0]], seg, (i, j) => (j === 0 ? metal : drawn), o);
    if (rim.both) lathe(b, at, [[-w * 0.5, 0], [-w * 0.66, rr * 0.8], [-w * 0.8, rr]], seg, metal, o);
    else lathe(b, at, [[-w * 0.3, 0], [-w * 0.9, rr]], 7, dark, o);
    return;
  }
  // Rim: lip and barrel, seen between the spokes; behind them the brake, whose caliper does not roll.
  const lip = hero ? [[w * 0.8, rr], [w * 0.86, rr * 0.985], [w * 0.87, rr * 0.955], [w * 0.8, rr * 0.93]] : [[w * 0.8, rr], [w * 0.86, rr * 0.965], [w * 0.8, rr * 0.93]];
  lathe(b, at, lip, seg, metal, { ...o, crease: 45 });
  const closed = rim.kind !== 'spoke' && !rim.both;            // nothing is seen through a wheel cover or a pressed disc
  if (!closed) lathe(b, at, [[w * 0.8, rr * 0.93], [w * 0.3, rr * 0.88], [-w * 0.8, rr * 0.9]], hero ? 36 : 16, inner, { ...o, crease: 35 });
  const back = -w * 0.25;
  if (!rim.both) {
    lathe(b, at, [[-w * 0.85, 0], [-w * 0.85, rr * 0.95]], hero ? 10 : 7, dark, o);
    if (!closed) lathe(b, at, [[back, rr * 0.9], [back, rr * 0.3]], hero ? 14 : 11, dark, o);
    const steel = style({ mat: MAT.rim, move, color: 0x8b8d8f });
    if (!closed) lathe(b, at, [[back + 0.012, rr * 0.8], [back + 0.026, rr * 0.795], [back + 0.026, rr * 0.45]], hero ? 36 : 14, steel, o);
    if (!closed) lathe(b, at, [[back + 0.026, rr * 0.45], [back + 0.05, rr * 0.4], [back + 0.05, rr * 0.2]], hero ? 24 : 10, dark, o);
    if (move <= 4 && !closed) {
      const c = rim.caliper === undefined ? style({ mat: MAT.rim, move: MOVE.hub + move, color: 0x75787a }) : style({ mat: MAT.fixed, move: MOVE.hub + move, color: rim.caliper });
      const t = at[2] < 0 ? Math.PI / 2 : -Math.PI / 2;       // behind the front axle, before the rear one
      const x1 = Math.max(back + 0.04, Math.min(back + 0.062, w * 0.45));
      sector(b, at, [[back + 0.005, rr * 0.5], [back + 0.005, rr * 0.86], [x1 - 0.006, rr * 0.86], [x1, rr * 0.82], [x1, rr * 0.54], [x1 - 0.006, rr * 0.5]], t - 0.5, t + 0.5, hero ? 8 : 4, c, extra);
    }
  }
  const face = w * 0.72;
  const k = b.chunk(32);
  let face1 = 1;                                              // −1 while the inner face is built
  const point = (r, t, x) => k.v(at[0] + face1 * x, at[1] + r * Math.cos(t), at[2] + r * Math.sin(t), ...extra);
  /** A bar along [r, angle, half width (angle), x of its face]: a flat front with chamfered edges, and flanks. */
  const bar = (rows, depth) => {
    const ids = rows.map(([r, t, a, x]) => {
      const e = Math.min(0.0045 / r, a * 0.4);
      return [point(r, t - a, x - depth), point(r, t - a, x - 0.004), point(r, t - a + e, x), point(r, t + a - e, x), point(r, t + a, x - 0.004), point(r, t + a, x - depth)];
    });
    for (let i = 0; i + 1 < ids.length; i++) {
      for (let j = 0; j < 5; j++) {
        const [p, q, r, u] = [ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]];
        const s = j === 0 || j === 4 ? inner : metal;
        if (face1 > 0) k.quad(p, u, r, q, s);
        else k.quad(p, q, r, u, s);
      }
    }
  };
  if (rim.kind === 'spoke') {
    const n = rim.n ?? 5;
    const hub = rr * 0.25;
    const steps = hero ? 4 : rim.fork || rim.cross || rim.twin ? 1 : 2;
    const end = rr * 0.945;
    const wide = rim.wide ?? 0.6;
    /** From the hub at angle `a0` to the rim at `a1`; half widths `h0`, `h1` in shares of the pitch; bowed inwards. */
    const spoke = (a0, a1, h0, h1, r0 = hub * 0.9, r1 = end, depth = 0.024) => {
      const rows = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps; const r = lerp(r0, r1, t);
        const u = Math.max((r - hub) / (end - hub), 0);
        rows.push([r, lerp(a0, a1, t), lerp(h0, h1, t) / n, face * (0.8 + 0.3 * u ** 1.6) - 0.006 * Math.sin(Math.PI * u)]);
      }
      bar(rows, depth);
    };
    for (let i = 0; i < n * (rim.both ? 2 : 1); i++) {
      face1 = i < n ? 1 : -1;
      const t = (i / n) * Math.PI * 2;
      const p = 1 / n;
      if (rim.twin) for (const d of [-1, 1]) spoke(t + d * 0.62 * p, t + d * 0.78 * p, 0.42, 0.3);
      else if (rim.fork) {
        const m = lerp(hub, end, rim.fork);
        spoke(t, t, 1.0, 0.62, hub * 0.9, m + 0.004);
        for (const d of [-1, 1]) spoke(t + d * 0.24 * p, t + d * 1.5 * p, 0.36, wide * 0.5, m, end);
      } else if (rim.cross) for (const d of [-1, 1]) spoke(t - d * rim.cross * p, t + d * rim.cross * 2.2 * p, 0.5, 0.34);
      else spoke(t, t + (rim.sweep ?? 0) * p * (b.flip ? -1 : 1), 1.3, wide);
    }
    face1 = 1;
    lathe(b, at, [[rim.both ? -face * 0.9 : face * 0.5, hub * 1.12], [face * 0.8, hub * 1.08], [face * 0.86, hub * 0.95], [face * 0.78, hub * 0.5]], hero ? 24 : 12, metal, { ...o, crease: 45 });
    lathe(b, at, [[face * 0.78, hub * 0.5], [face * 0.92, hub * 0.44], [face * 0.95, 0]], hero ? 20 : 10, metal, { ...o, crease: 45 });
    for (let i = 0; i < 5; i++) {
      const t = ((i + 0.5) / 5) * Math.PI * 2;
      const [x, y, z] = [at[0] + face * 0.81, at[1] + hub * 0.74 * Math.cos(t), at[2] + hub * 0.74 * Math.sin(t)];
      if (hero) box(b, [x, y, z], [0.012, 0.017, 0.017], 0.003, dark, { extra });
      else {
        const q = b.chunk(); const v = (dy, dz) => q.v(x + 0.004, y + dy * 0.0085, z + dz * 0.0085, ...extra);
        q.quad(v(-1, 1), v(-1, -1), v(1, -1), v(1, 1), dark);
      }
    }
  } else if (rim.kind === 'cover') {                          // wheel trim: broad blades with slots between them
    const n = rim.n ?? 7; const m = hero ? 8 : 4;
    lathe(b, at, [[face * 1.0, rr * 0.955], [face * 1.12, rr * 0.86], [face * 1.13, rr * 0.8], [face * 1.02, rr * 0.45], [face * 1.0, rr * 0.3], [face * 1.1, rr * 0.2], [face * 1.12, 0]], n * m,
      (i, j) => (j === 2 && i % m < m / 4 ? dark : metal), { ...o, crease: 45 });
  } else {                                                    // pressed steel with holes and a hub
    const m = hero ? 40 : 20;
    lathe(b, at, [[face * 0.7, rr * 0.93], [face * 0.62, rr * 0.8], [face * 0.95, rr * 0.55], [face * 0.95, rr * 0.4], [face * 0.55, rr * 0.36], [face * 0.55, 0]], m, (i, j) => (j === 1 && i % (m / 10) < m / 20 ? dark : metal), { ...o, crease: 45 });
    lathe(b, at, [[face * 0.55, rr * 0.22], [face * 1.0, rr * 0.18], [face * 1.02, 0]], hero ? 24 : 12, rim.cap ? style({ mat: MAT.chrome, move, color: 0xd8dadc }) : dark, o);
  }
}

// --- people and seats ------------------------------------------------------------------

const SKIN = [0xc99a78, 0xb5835f, 0xd8ad8c, 0x8d6146];
const HAIR = [0x2a211c, 0x4a3425, 0x1b1a1b, 0x7a5a38];

/**
 * A simple seated figure; the hip point is `at`. It shows when the bit of `seat` is set.
 * @param {{ x: number, y: number, z: number }} at
 * @param {'near'|'mid'} level
 * @param {{ hands?: number[][], feet?: number[][], helmet?: boolean|number, back?: number }} o
 *   hands and feet: targets (right side, then left)
 */
export function occupant(b, at, seat, level, { hands, feet, helmet = false, back = 0.22, legs = true, floor = -9 } = {}) {
  const near = level === 'near' || level === 'hero'; const first = b.chunks.length;
  const pick = (list, k) => list[(seat * 3 + k) % list.length];
  const cloth = style({ mat: MAT.cloth, seat: seat + 1, color: 0x808080, shade: 0.5 });   // dyed by the shader
  const trousers = style({ mat: MAT.cloth, seat: seat + 1, color: pick([0x2c3340, 0x3b3a38, 0x55524a, 0x27354a], 1) });
  const skin = style({ mat: MAT.cloth, seat: seat + 1, color: pick(SKIN, 2) });
  const hair = style({ mat: MAT.cloth, seat: seat + 1, color: pick(HAIR, 3) });
  const { x, y, z } = at;
  const lean = ([px, py]) => [x + px, y + py * Math.cos(back), z + py * Math.sin(back)];
  const spine = (h, r) => ({ p: lean([0, h]), r });
  const body = [spine(-0.04, [0.15, 0.11]), spine(0.18, [0.15, 0.1]), spine(0.4, [0.19, 0.115]), spine(0.5, [0.13, 0.08]), spine(0.54, [0.05, 0.05])];
  tube(b, (near ? body : [body[0], body[2], body[4]]).map((q) => q.p), (near ? body : [body[0], body[2], body[4]]).map((q) => q.r), near ? 8 : 5, cloth, { up: [0, 0, 1], squash: 0.3, crease: 80 });
  const head = lean([0, 0.66]);
  if (helmet) {
    ball(b, [head[0], head[1] + 0.02, head[2]], [0.118, 0.135, 0.138], near ? 14 : 7, near ? 9 : 4, (e, a) => (e > -0.25 && e < 0.45 && Math.abs(a - 0.5) < 0.17
      ? style({ mat: MAT.fixed, seat: seat + 1, color: 0x121417 }) : style({ mat: MAT.fixed, seat: seat + 1, color: helmet === true ? pick([0x24272b, 0xd9d6cc, 0x9d2f28], 1) : helmet })));
  } else {
    // A face: a jaw that narrows, a nose, sun glasses, hair that ends at the ears. `a` 0.5 is straight ahead.
    const shades = style({ mat: MAT.fixed, seat: seat + 1, color: 0x0b0c0e });
    const front = (p) => Math.max(-p[2] / 0.095, 0);
    const face = ([px, py, pz]) => {
      const low = Math.max(-py / 0.115, 0);
      const nose = near && Math.abs(px) < 0.022 && py > -0.05 && py < 0.02 ? 0.02 * front([0, 0, pz]) : 0;
      const chin = near && low > 0.6 ? 0.012 * front([0, 0, pz]) : 0;
      return [px * (1 - 0.3 * low * low), py, pz * (1 - 0.14 * low * (pz > 0 ? 1.6 : 0.3)) - nose - chin];
    };
    ball(b, head, [0.079, 0.118, 0.098], level === 'hero' ? 18 : near ? 12 : 6, level === 'hero' ? 13 : near ? 9 : 4, (e, a) => {
      const side = Math.abs(a - 0.5);
      if (near && e > 0.02 && e < 0.3 && side < 0.19) return shades;
      return e > 0.72 || (e > 0.3 && side > 0.17) || (e > -0.3 && side > 0.27) ? hair : skin;
    }, { map: face });
    if (near) tube(b, [lean([0, 0.5]), lean([0, 0.6])], [0.052, 0.05], 6, skin, { up: [0, 0, 1], crease: 80, caps: false });
  }
  const limb = (pts, r, s, joint = true) => {
    if (!near) { tube(b, [pts[0], pts[2]], r[0] * 0.9, 3, s, { crease: 80, caps: false }); return; }
    tube(b, [pts[0], pts[1]], [r[0], r[1]], 6, s, { crease: 80 });
    tube(b, [pts[1], pts[2]], [r[1], r[2]], 6, s, { crease: 80 });
    if (joint) ball(b, pts[1], [r[1], r[1], r[1]], 6, 4, s);
  };
  for (const [i, d] of [1, -1].entries()) {
    const shoulder = lean([d * 0.19, 0.45]);
    const hand = hands ? hands[i] : [x + d * 0.13, y + 0.06, z - 0.33];
    const elbow = [lerp(shoulder[0], hand[0], 0.45) + d * 0.05, lerp(shoulder[1], hand[1], 0.5) - 0.09, lerp(shoulder[2], hand[2], 0.45) + 0.02];
    limb([shoulder, elbow, hand], [0.05, 0.042, 0.033], cloth, level === 'hero');
    if (near) ball(b, hand, [0.04, 0.04, 0.045], 6, 4, skin);
    if (!legs) continue;
    const foot = feet ? feet[i] : [x + d * 0.11, Math.max(y - 0.36, floor + 0.07), z - 0.66];
    const knee = feet ? [lerp(x, foot[0], 0.8) + d * 0.06, Math.max(y - 0.02, foot[1] + 0.36), lerp(z, foot[2], 0.5) - 0.3] : [x + d * 0.13, y + 0.1, z - 0.42];
    limb([[x + d * 0.09, y, z], knee, foot], [0.085, 0.062, 0.045], trousers, level === 'hero' || feet);
    if (near) box(b, [foot[0], foot[1] - 0.03, foot[2] - 0.05], [0.09, 0.07, 0.24], level === 'hero' || feet ? 0.02 : 0, style({ mat: MAT.cloth, seat: seat + 1, color: 0x1d1c1c }));
  }
  // Every point knows the hip it hangs on: about that the shader bends a driver who has been hit.
  for (let c = first; c < b.chunks.length; c++) { const { uv } = b.chunks[c]; for (let i = 0; i < uv.length; i += 3) { uv[i] = x; uv[i + 1] = y; uv[i + 2] = z; } }
}

/** Car seat for the hip point `p`; `w` its width. */
export function seat(b, p, level, { color = 0x3a3b3e, w = 0.48, back = 0.6, head = true, base = 0.2 } = {}) {
  const near = level === 'near' || level === 'hero';
  const s = style({ mat: MAT.interior, color });
  const c = near ? 0.045 : 0;
  box(b, [p.x, p.y - 0.13, p.z - 0.17], [w, 0.15, 0.5], c, s);
  if (base) box(b, [p.x, p.y - 0.2 - base / 2, p.z - 0.15], [w * 0.8, base, 0.38], 0, style({ mat: MAT.interior, color: 0x1c1c1e }));
  box(b, [p.x, p.y + 0.2, p.z + 0.18], [w, back, 0.13], c, s, { map: tiltX(0.24), taper: [0.86, 0.8] });
  if (head) box(b, [p.x, p.y + 0.2 + back / 2 + 0.1, p.z + 0.18 + (back / 2 + 0.1) * 0.26], [w * 0.52, 0.16, 0.09], c * 0.8, s, { map: tiltX(0.15) });
}

/** Steering wheel facing the driver; `at` its hub. It turns with the front wheels: the shader reads the tilt of its axis from the shade. */
export function steeringWheel(b, at, tilt, level, r = 0.185) {
  const hero = level === 'hero';
  const near = hero || level === 'near';
  const turning = (o) => style({ mat: MAT.interior, move: MOVE.helm, shade: tilt / 1.6, ...o });
  const s = turning({ color: 0x1f1f21 });
  const extra = at;
  const n = hero ? 28 : near ? 14 : 7;
  const m = tiltX(-tilt);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const p = m([r * Math.sin(t), r * Math.cos(t), 0]);
    pts.push([at[0] + p[0], at[1] + p[1], at[2] + p[2]]);
  }
  tube(b, pts, 0.015, hero ? 8 : near ? 4 : 3, s, { up: m([0, 0, 1]), caps: false, extra });
  if (!near) return;
  box(b, at, [0.13, 0.1, 0.05], 0.018, s, { map: m, extra });
  const bright = turning({ color: 0x6e7174 });
  for (const d of [-1, 1]) {
    const p = m([d * r * 0.62, -0.006, 0.004]);
    box(b, [at[0] + p[0], at[1] + p[1], at[2] + p[2]], [r * 0.72, 0.032, 0.014], 0.004, bright, { map: m, extra });
  }
  const p = m([0, -r * 0.6, 0]);
  box(b, [at[0], at[1] + p[1], at[2] + p[2]], [0.036, r * 0.7, 0.014], 0.004, bright, { map: m, extra });
  const hub = m([0, -0.02, -0.25]);
  tube(b, [at, [at[0] + hub[0], at[1] + hub[1], at[2] + hub[2]]], 0.03, 6, style({ mat: MAT.interior, color: 0x1a1a1c }));
}

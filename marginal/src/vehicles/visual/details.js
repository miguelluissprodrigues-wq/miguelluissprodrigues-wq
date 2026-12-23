/**
 * Parts that sit on a shell: patches (lamps, grilles, plates, bumpers), ribbons (panel gaps),
 * wheels, seats and occupants. Three-free. Every part follows the surface of the shell, because
 * its points are projected on to it.
 */
import { MAT, ball, box, style, tiltX, tube } from './mesh.js';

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
 *   round 0..1: rectangle to ellipse; skirt: depth of the edge folded back; uv: [u0, v0, u1, v1]
 */
export function patch(b, surface, corners, s, { nu = 4, nv = 2, off = 0.004, bulge = 0, round = 0, skirt = 0, uv = [0, 0, 1, 1], crease = 40, cols = null } = {}) {
  const k = b.chunk(crease);
  const { hand, at } = surface;
  const [A, B, C, D] = corners;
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
  }
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i + 1 < rows[0].length; i++) {
      const q = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]];
      if (hand > 0) k.quad(q[0], q[1], q[2], q[3], s);
      else k.quad(q[0], q[3], q[2], q[1], s);
    }
  }
}

/** Rectangle helper for `patch`: p0, q0, p1, q1. */
export const rect = (p0, q0, p1, q1) => [[p0, q0], [p1, q0], [p1, q1], [p0, q1]];

/** A thin line on a surface along `points` [p, q]: panel gaps, trim strips. */
export function ribbon(b, surface, points, width, s, { off = 0.003, step = 0.07, closed = false } = {}) {
  const pts = [];
  const src = closed ? [...points, points[0]] : points;
  for (let i = 0; i + 1 < src.length; i++) {
    const [a, c] = [src[i], src[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / step));
    for (let j = 0; j < n; j++) pts.push([lerp(a[0], c[0], j / n), lerp(a[1], c[1], j / n)]);
  }
  pts.push(src[src.length - 1]);
  const k = b.chunk(60);
  let last = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]; const c = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const w = width / 2;
    const p = (-(c[1] - a[1]) / l) * w; const q = ((c[0] - a[0]) / l) * w;
    const now = [k.v(...surface.at(pts[i][0] + p, pts[i][1] + q, off), 0, 1, width), k.v(...surface.at(pts[i][0] - p, pts[i][1] - q, off), 0, 0, width)];
    if (last) {
      if (surface.hand > 0) k.quad(last[1], now[1], now[0], last[0], s);
      else k.quad(last[0], now[0], now[1], last[1], s);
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

/**
 * One wheel, authored for the right side (outer face at +x).
 * @param {import('./mesh.js').Builder} b
 * @param {number} move its `MOVE` id
 * @param {number[]} at centre
 * @param {{ wheelRadius: number, wheelWidth: number }} d
 * @param {{ kind: string, n?: number, color?: number, rimR?: number, twin?: boolean, both?: boolean }} rim kinds: `spoke`,
 *   `cover`, `steel`, `wire`
 * @param {'near'|'mid'|'far'|'proxy'} level
 */
export function wheel(b, move, at, { wheelRadius: R, wheelWidth: W }, rim, level) {
  const extra = [b.flip ? -at[0] : at[0], at[1], at[2]];
  const rr = R * (rim.rimR ?? 0.68);
  const w = W / 2;
  const rubber = style({ mat: MAT.rubber, move, color: 0x1a1a1b });
  const metal = style({ mat: MAT.rim, move, color: rim.color ?? 0xb9bcc0 });
  const dark = style({ mat: MAT.under, move, color: 0x18191a });
  const o = { extra };
  if (level === 'far' || level === 'proxy') {
    const seg = level === 'far' ? 8 : 10;                     // even: a corner stands on the ground
    lathe(b, at, [[-w, R], [w, R]], seg, rubber, o);
    lathe(b, at, [[w, R], [w, rr * 0.92]], seg, rubber, o);
    lathe(b, at, [[w, rr * 0.92], [w * 0.9, 0]], seg, metal, o);
    if (rim.both || level === 'proxy') lathe(b, at, [[-w, 0], [-w, R]], seg, rim.both ? metal : rubber, o);
    return;
  }
  const near = level === 'near';
  const seg = near ? 24 : 14;
  const tyre = near
    ? [[-w * 0.95, rr], [-w * 0.96, lerp(rr, R, 0.82)], [-w * 0.7, R], [w * 0.7, R], [w * 0.96, lerp(rr, R, 0.82)], [w, lerp(rr, R, 0.42)], [w * 0.8, rr * 0.97]]
    : [[-w * 0.9, rr], [-w * 0.8, R], [w * 0.8, R], [w * 0.95, lerp(rr, R, 0.5)], [w * 0.8, rr]];
  lathe(b, at, tyre, seg, rubber, { ...o, crease: near ? 50 : 60 });
  if (!near) {
    lathe(b, at, [[w * 0.8, rr], [w * 0.66, rr * 0.8], [w * 0.5, 0]], seg, (i, j) => (rim.kind === 'spoke' && j === 0 && i % 3 === 0 ? dark : metal), o);
    if (rim.both) lathe(b, at, [[-w * 0.5, 0], [-w * 0.66, rr * 0.8], [-w * 0.8, rr]], seg, metal, o);
    else lathe(b, at, [[-w * 0.3, 0], [-w * 0.9, rr]], 7, dark, o);
    return;
  }
  // Rim: lip and barrel, seen between the spokes; behind them the brake.
  lathe(b, at, [[w * 0.82, rr * 0.985], [w * 0.84, rr * 0.93], [w * 0.3, rr * 0.88], [-w * 0.8, rr * 0.9]], seg, metal, { ...o, crease: 35 });
  const back = -w * 0.25;
  if (!rim.both) lathe(b, at, [[-w * 0.85, 0], [-w * 0.85, rr * 0.95]], 12, dark, o);
  if (!rim.both) lathe(b, at, [[back, rr * 0.9], [back, 0]], 18, dark, o);
  if (!rim.both) lathe(b, at, [[back + 0.01, rr * 0.74], [back + 0.018, rr * 0.73], [back + 0.018, rr * 0.35]], 16, style({ mat: MAT.rim, move, color: 0x77797b }), o);
  const face = w * 0.72;
  const k = b.chunk(32);
  let face1 = 1;                                              // −1 while the inner face is built
  const point = (r, t, x) => k.v(at[0] + face1 * x, at[1] + r * Math.cos(t), at[2] + r * Math.sin(t), ...extra);
  const spoke = (t, a0, a1, r0, r1, x0, x1, depth, s) => {   // a tapered bar from r0 to r1
    const f = [point(r0, t - a0, x0), point(r0, t + a0, x0), point(r1, t + a1, x1), point(r1, t - a1, x1)];
    const g = [point(r0, t - a0 * 1.1, x0 - depth), point(r0, t + a0 * 1.1, x0 - depth), point(r1, t + a1 * 1.15, x1 - depth), point(r1, t - a1 * 1.15, x1 - depth)];
    for (const [p, q, r, u] of [[f[0], f[1], f[2], f[3]], [f[1], g[1], g[2], f[2]], [f[0], f[3], g[3], g[0]]]) {
      if (face1 > 0) k.quad(p, u, r, q, s);
      else k.quad(p, q, r, u, s);
    }
  };
  if (rim.kind === 'spoke') {
    const n = rim.n ?? 5;
    const hub = rr * 0.26;
    for (let i = 0; i < n * (rim.both ? 2 : 1); i++) {
      face1 = i < n ? 1 : -1;
      const t = (i / n) * Math.PI * 2;
      if (rim.twin) {
        for (const d of [-1, 1]) spoke(t + (d * 0.62) / n, 0.42 / n, 0.3 / n, hub * 0.9, rr * 0.93, face * 0.86, face * 1.08, 0.02, metal);
      } else spoke(t, 1.35 / n, (rim.wide ?? 0.62) / n, hub * 0.9, rr * 0.93, face * 0.86, face * 1.08, 0.022, metal);
    }
    lathe(b, at, [[rim.both ? -face * 0.9 : face * 0.6, hub * 1.15], [face * 0.9, hub], [face * 0.95, 0]], 14, metal, o);
    for (let i = 0; i < 5; i++) {
      const t = ((i + 0.5) / 5) * Math.PI * 2;
      box(b, [at[0] + face * 0.93, at[1] + hub * 0.68 * Math.cos(t), at[2] + hub * 0.68 * Math.sin(t)], [0.008, 0.018, 0.018], 0, dark, { extra });
    }
  } else if (rim.kind === 'cover') {                    // wheel trim with slots
    const n = rim.n ?? 7;
    lathe(b, at, [[face * 1.02, rr * 0.95], [face * 1.12, rr * 0.8], [face * 0.98, rr * 0.42], [face * 1.06, rr * 0.2], [face * 1.08, 0]], n * 4, (i, j) => (j === 1 && i % 4 === 0 ? dark : metal), { ...o, crease: 45 });
  } else if (rim.kind === 'steel') {                    // pressed steel with holes and a hub
    lathe(b, at, [[face * 0.7, rr * 0.93], [face * 0.62, rr * 0.8], [face * 0.95, rr * 0.55], [face * 0.95, rr * 0.4], [face * 0.55, rr * 0.36], [face * 0.55, 0]], 20, (i, j) => (j === 1 && i % 2 === 0 ? dark : metal), { ...o, crease: 45 });
    lathe(b, at, [[face * 0.55, rr * 0.22], [face * 1.0, rr * 0.18], [face * 1.02, 0]], 12, rim.cap ? style({ mat: MAT.chrome, move, color: 0xd8dadc }) : dark, o);
  } else if (rim.kind === 'wire') {
    const n = rim.n ?? 20;
    for (const d of rim.both ? [1, -1] : [1]) {
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2 + (d > 0 ? 0 : Math.PI / n); const lean = i % 2 ? 0.22 : -0.22;
        const p = (r, a, x) => [at[0] + d * x, at[1] + r * Math.cos(a), at[2] + r * Math.sin(a)];
        tube(b, [p(rr * 0.16, t + lean, face), p(rr * 0.93, t, w * 0.25)], 0.0035, 3, style({ mat: MAT.chrome, move, color: 0xd0d3d6 }), { caps: false, extra });
      }
    }
    lathe(b, at, [[-face * (rim.both ? 1 : 0), rr * 0.17], [face * 1.02, rr * 0.17], [face * 1.12, rr * 0.08], [face * 1.12, 0]], 10, style({ mat: MAT.chrome, move, color: 0xd8dadc }), o);
  }
}

// --- people and seats ------------------------------------------------------------------

const SKIN = [0xc99a78, 0xb5835f, 0xd8ad8c, 0x8d6146];
const HAIR = [0x2a211c, 0x4a3425, 0x1b1a1b, 0x7a5a38];

/**
 * A simple seated figure; the hip point is `at`. It shows when the bit of `seat` is set.
 * @param {{ x: number, y: number, z: number }} at
 * @param {'near'|'mid'} level
 * @param {{ hands?: number[][], feet?: number[][], helmet?: boolean, back?: number }} o
 *   hands and feet: targets (right side, then left)
 */
export function occupant(b, at, seat, level, { hands, feet, helmet = false, back = 0.22, legs = true, floor = -9 } = {}) {
  const near = level === 'near';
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
      ? style({ mat: MAT.fixed, seat: seat + 1, color: 0x121417 }) : style({ mat: MAT.fixed, seat: seat + 1, color: pick([0x24272b, 0xd9d6cc, 0x9d2f28], 1) })));
  } else {
    ball(b, head, [0.078, 0.115, 0.095], near ? 10 : 6, near ? 7 : 4, (e, a) => (e > 0.75 || (e > -0.35 && Math.abs(a - 0.5) > 0.2) ? hair : skin));
  }
  const limb = (pts, r, s) => {
    if (!near) { tube(b, [pts[0], pts[2]], r[0] * 0.9, 3, s, { crease: 80, caps: false }); return; }
    tube(b, [pts[0], pts[1]], [r[0], r[1]], 6, s, { crease: 80 });
    tube(b, [pts[1], pts[2]], [r[1], r[2]], 6, s, { crease: 80 });
    ball(b, pts[1], [r[1], r[1], r[1]], 6, 4, s);
  };
  for (const [i, d] of [1, -1].entries()) {
    const shoulder = lean([d * 0.19, 0.45]);
    const hand = hands ? hands[i] : [x + d * 0.13, y + 0.06, z - 0.33];
    const elbow = [lerp(shoulder[0], hand[0], 0.45) + d * 0.05, lerp(shoulder[1], hand[1], 0.5) - 0.09, lerp(shoulder[2], hand[2], 0.45) + 0.02];
    limb([shoulder, elbow, hand], [0.05, 0.042, 0.033], cloth);
    if (near) ball(b, hand, [0.04, 0.04, 0.045], 6, 4, skin);
    if (!legs) continue;
    const foot = feet ? feet[i] : [x + d * 0.11, Math.max(y - 0.36, floor + 0.07), z - 0.66];
    const knee = feet ? [lerp(x, foot[0], 0.8) + d * 0.06, Math.max(y - 0.02, foot[1] + 0.36), lerp(z, foot[2], 0.5) - 0.3] : [x + d * 0.13, y + 0.1, z - 0.42];
    limb([[x + d * 0.09, y, z], knee, foot], [0.085, 0.062, 0.045], trousers);
    if (near) box(b, [foot[0], foot[1] - 0.03, foot[2] - 0.05], [0.09, 0.07, 0.24], 0.02, style({ mat: MAT.cloth, seat: seat + 1, color: 0x1d1c1c }));
  }
}

/** Car seat for the hip point `p`; `w` its width. */
export function seat(b, p, level, { color = 0x3a3b3e, w = 0.48, back = 0.6, head = true, base = 0.2 } = {}) {
  const near = level === 'near';
  const s = style({ mat: MAT.interior, color });
  const c = near ? 0.045 : 0;
  box(b, [p.x, p.y - 0.13, p.z - 0.17], [w, 0.15, 0.5], c, s);
  if (base) box(b, [p.x, p.y - 0.2 - base / 2, p.z - 0.15], [w * 0.8, base, 0.38], 0, style({ mat: MAT.interior, color: 0x1c1c1e }));
  box(b, [p.x, p.y + 0.2, p.z + 0.18], [w, back, 0.13], c, s, { map: tiltX(0.24), taper: [0.86, 0.8] });
  if (head) box(b, [p.x, p.y + 0.2 + back / 2 + 0.1, p.z + 0.18 + (back / 2 + 0.1) * 0.26], [w * 0.52, 0.16, 0.09], c * 0.8, s, { map: tiltX(0.15) });
}

/** Steering wheel facing the driver at hip point `p`. */
export function steeringWheel(b, at, tilt, level, r = 0.185) {
  const s = style({ mat: MAT.interior, color: 0x1a1a1c });
  const n = level === 'near' ? 16 : 7;
  const m = tiltX(-tilt);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const p = m([r * Math.sin(t), r * Math.cos(t), 0]);
    pts.push([at[0] + p[0], at[1] + p[1], at[2] + p[2]]);
  }
  tube(b, pts, 0.015, level === 'near' ? 5 : 3, s, { up: m([0, 0, 1]), caps: false });
  if (level !== 'near') return;
  box(b, at, [0.12, 0.09, 0.05], 0.015, s, { map: m });
  box(b, at, [r * 1.9, 0.03, 0.015], 0, s, { map: m });
  const hub = m([0, -0.02, -0.25]);
  tube(b, [at, [at[0] + hub[0], at[1] + hub[1], at[2] + hub[2]]], 0.03, 6, s);
}

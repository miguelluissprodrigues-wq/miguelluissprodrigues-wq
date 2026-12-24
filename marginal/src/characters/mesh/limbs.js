/**
 * Hands and feet. Three-free. On Low a hand is a mitten with a thumb; else it has four fingers with two joints and a thumb.
 */
import { B, rotate } from '../skeleton.js';
import { clamp, curve, lerp, mixHex, smooth } from './builder.js';

const TAU = Math.PI * 2;
// down the hand: half width front to back, half thickness, centre z, centre x (towards the back of the hand)
const PALM = curve([[0, 0.0275, 0.0205, 0, 0], [0.018, 0.029, 0.0185, 0, 0], [0.045, 0.037, 0.0165, 0.001, 0.001], [0.07, 0.0415, 0.0148, 0.0015, 0.0015], [0.092, 0.041, 0.0128, 0.002, 0.002], [0.1, 0.036, 0.0095, 0.002, 0.0015]]);
// knuckle z, length, radius, how far it is bent at rest
const FINGERS = [[-0.0285, 0.074, 0.0088, 0.012], [-0.0095, 0.083, 0.0091, 0.016], [0.0105, 0.077, 0.0087, 0.021], [0.0285, 0.06, 0.0076, 0.026]];

/** @param {1|-1} s right or left @param {object} mat skin or glove @param {boolean} [bare] nails are drawn */
export function buildHand(b, f, s, mat, bare = false) {
  const n = s < 0 ? 'L' : 'R';
  const hand = B['hand' + n]; const fing = B['fing' + n]; const tip = B['tip' + n]; const thumb = B['thumb' + n]; const elb = B['fore' + n];
  const k = f.arm * (f.female ? 0.88 : 0.98); const P = f.skel.bindP; const Q = f.skel.bindQ; const o = [0, 0, 0];
  const at = (x, y, z) => { rotate(Q, hand * 4, s * x * k, y * k, z * k, o); return [o[0] + P[hand * 3], o[1] + P[hand * 3 + 1], o[2] + P[hand * 3 + 2]]; };
  const join = (above, below) => { if (s > 0) b.strip(below, above); else b.strip([...below].reverse(), [...above].reverse()); };
  const sides = b.low ? 7 : b.fine ? 14 : 9;
  const ring = (y, w, t, cz, cx, weights, shade = 1) => Array.from({ length: sides }, (_, i) => {
    const a = i / sides * TAU; const c = Math.cos(a); const q = Math.sin(a);
    return b.vertex(at(cx + Math.sign(c) * Math.abs(c) ** 0.8 * t, -y, cz - Math.sign(q) * Math.abs(q) ** 0.8 * w), mat, weights, a * 0.03, -y, shade);
  });
  b.crease();
  let prev = null;
  if (b.low) {                                                // a mitten
    for (const [y, w, t, cz, cx] of [[0, 0.028, 0.021, 0, 0], [0.062, 0.041, 0.016, 0, 0.001], [0.128, 0.037, 0.0125, 0.002, 0.001], [0.182, 0.024, 0.008, 0.001, -0.003]]) {
      const wf = smooth(0.078, 0.108, y); const row = ring(y, w, t, cz, cx, y < 0.01 ? [elb, 0.4, hand, 0.6] : [hand, 1 - wf, fing, wf]);
      if (prev) join(prev, row); prev = row;
    }
    b.cap(s > 0 ? prev : [...prev].reverse(), at(-0.003, -0.19, 0.001), mat, [fing, 1], false);
  } else {
    for (const y of b.fine ? [0, 0.012, 0.03, 0.05, 0.07, 0.088, 0.098] : [0, 0.03, 0.068, 0.096]) {
      const [w, t, cz, cx] = PALM(y); const g = smooth(0.07, 0.1, y) * 0.35;
      const row = ring(y, w, t, cz, cx, y < 0.01 ? [elb, 0.4, hand, 0.6] : [hand, 1 - g, fing, g], 1 - 0.12 * smooth(0.07, 0.1, y));
      if (prev) join(prev, row); prev = row;
    }
    b.cap(s > 0 ? prev : [...prev].reverse(), at(0.001, -0.103, 0.002), mat, [hand, 0.6, fing, 0.4], false, 0.7);
    // Fingers: rings about a line that bends towards the palm.
    const m = b.fine ? 7 : 4; const T = b.fine ? [0, 0.22, 0.44, 0.54, 0.76, 0.92] : [0, 0.5, 0.9];
    for (const [z0, len, r, bend] of FINGERS) {
      b.crease(); prev = null; const l = len * (f.female ? 0.97 : 1); const y0 = 0.088 - Math.abs(z0) * 0.12;
      const line = (t) => [0.0025 - bend * t * t, -(y0 + l * t), z0 * (1 + 0.06 * t)];
      for (const t of T) {
        const [x, y, z] = line(t); const wt = smooth(0.36, 0.64, t); const rr = r * (1 - 0.24 * t) * (1 + 0.07 * Math.exp(-(((t - 0.5) / 0.09) ** 2))) * (t > 0.85 ? 0.88 : 1);
        const row = Array.from({ length: m }, (_, i) => { const a = i / m * TAU; return b.vertex(at(x + Math.cos(a) * rr * 0.92, y, z - Math.sin(a) * rr), mat, [fing, 1 - wt, tip, wt], a * 0.01, y, t === 0 ? 0.72 : 1 - 0.14 * Math.abs(Math.sin(a))); });
        if (prev) join(prev, row); prev = row;
      }
      const [x, y, z] = line(1); b.cap(s > 0 ? prev : [...prev].reverse(), at(x - 0.0005, y, z), mat, [tip, 1], false);
      if (bare && b.fine) {
        b.crease(); const nail = { ...mat, color: mixHex(mat.color, 0xF3D9CC, 0.55), rough: 0.32, layer: null, packed: null }; const [x1, y1, z1] = line(0.8); const [x2, y2, z2] = line(0.985); const rr = r * 0.72;
        const q = [at(x1 + rr + 0.0006, y1, z1 - rr * 0.62), at(x1 + rr + 0.0006, y1, z1 + rr * 0.62), at(x2 + rr * 0.72, y2, z2 + rr * 0.5), at(x2 + rr * 0.72, y2, z2 - rr * 0.5)].map((p) => b.vertex(p, nail, [tip, 1]));
        if (s > 0) b.quad(q[3], q[2], q[1], q[0]); else b.quad(q[0], q[1], q[2], q[3]);
      }
    }
  }
  // Thumb, from the ball of the hand
  b.crease(); prev = null;
  const line = b.low ? [[0.004, -0.022, -0.022, 0.0135], [-0.015, -0.08, -0.058, 0.0108]] : b.fine
    ? [[0.001, -0.014, -0.014, 0.0145], [-0.003, -0.032, -0.031, 0.0145], [-0.008, -0.052, -0.042, 0.0118], [-0.011, -0.066, -0.0475, 0.0112], [-0.0145, -0.085, -0.052, 0.0105], [-0.0165, -0.099, -0.054, 0.008]]
    : [[0.001, -0.018, -0.018, 0.015], [-0.008, -0.052, -0.042, 0.0122], [-0.0135, -0.08, -0.051, 0.0108], [-0.0165, -0.099, -0.054, 0.0075]];
  const m = b.fine ? 8 : 5;
  line.forEach(([x, y, z, r], i) => {
    const w = b.low ? 0 : smooth(0, 0.45, i / (line.length - 1)); const row = Array.from({ length: m }, (_, j) => { const a = j / m * TAU; return b.vertex(at(x + Math.cos(a) * r, y - 0.4 * Math.sin(a) * r, z - Math.sin(a) * r * 0.85), mat, [hand, 1 - w, thumb, w], a * 0.012, y, i === 0 ? 0.85 : 1); });
    if (prev) join(prev, row); prev = row;
  });
  const [x, y, z] = line[line.length - 1]; b.cap(s > 0 ? prev : [...prev].reverse(), at(x - 0.001, y - 0.0075, z), mat, b.low ? [hand, 1] : [thumb, 1], false);
}

// along the foot (z, forward negative): half width, height of the upper, how far the middle lies towards the other foot
const SHOES = {
  sneaker: { rows: [[0.064, 0.024, 0.058, 0], [0.056, 0.033, 0.088, 0], [0.035, 0.0365, 0.104, 0], [0.01, 0.037, 0.106, 0], [-0.02, 0.0375, 0.1, 0], [-0.05, 0.04, 0.083, 0.001], [-0.085, 0.0445, 0.066, 0.002], [-0.12, 0.047, 0.055, 0.004], [-0.155, 0.044, 0.0485, 0.007], [-0.18, 0.034, 0.042, 0.01], [-0.193, 0.02, 0.034, 0.012]], sole: 0.026, lip: 0.0045 },
  shoe: { rows: [[0.062, 0.023, 0.055, 0], [0.054, 0.031, 0.078, 0], [0.034, 0.034, 0.09, 0], [0.01, 0.034, 0.093, 0], [-0.02, 0.0345, 0.09, 0], [-0.05, 0.037, 0.074, 0.001], [-0.085, 0.0415, 0.058, 0.002], [-0.12, 0.044, 0.048, 0.004], [-0.16, 0.04, 0.042, 0.007], [-0.187, 0.029, 0.036, 0.01], [-0.202, 0.015, 0.029, 0.012]], sole: 0.014, lip: 0.003, heel: 0.022 },
  boot: { rows: [[0.068, 0.028, 0.1, 0], [0.058, 0.039, 0.155, 0], [0.036, 0.0435, 0.17, 0], [0.01, 0.044, 0.172, 0], [-0.02, 0.0435, 0.15, 0], [-0.05, 0.044, 0.108, 0.001], [-0.085, 0.047, 0.079, 0.002], [-0.12, 0.05, 0.066, 0.004], [-0.155, 0.048, 0.059, 0.007], [-0.182, 0.038, 0.052, 0.01], [-0.197, 0.023, 0.042, 0.012]], sole: 0.03, lip: 0.005 },
  bare: { rows: [[0.054, 0.02, 0.048, 0], [0.045, 0.028, 0.08, 0], [0.026, 0.0305, 0.094, 0], [0.005, 0.031, 0.093, 0], [-0.025, 0.032, 0.083, 0], [-0.055, 0.036, 0.062, 0.001], [-0.09, 0.0415, 0.046, 0.002], [-0.125, 0.0455, 0.035, 0.004], [-0.155, 0.045, 0.027, 0.006], [-0.18, 0.037, 0.022, 0.009], [-0.194, 0.024, 0.017, 0.012]], sole: 0, lip: 0 },
};

/** Foot with its shoe. `shoe`: `{ kind, mat, soleMat, laces }`. */
export function buildFoot(b, f, s, shoe, skin) {
  const n = s < 0 ? 'L' : 'R';
  const foot = B['foot' + n]; const toe = B['toe' + n];
  const open = shoe.kind === 'sandal' || shoe.kind === 'flipflop' || shoe.kind === 'bare';
  const S = SHOES[open ? 'bare' : shoe.kind] || SHOES.shoe;
  const k = f.leg * (f.female ? 0.93 : 1);
  const o = foot * 3; const P = f.skel.bindP;
  const lift = open && shoe.kind !== 'bare' ? 0.014 : 0;
  const upper = open ? skin : shoe.mat; const sole = shoe.soleMat || upper;
  const at = (x, y, z) => [P[o] + x * k, y * k, P[o + 2] + z * k];
  const w = (z) => { const t = smooth(-0.115, -0.155, z); return [foot, 1 - t, toe, t]; };
  const m = b.low ? 5 : b.fine ? 11 : 7;                       // points over the top
  const shape = b.fine ? S.rows : S.rows.filter((_, i) => (b.low ? [0, 2, 4, 7, 10] : [0, 1, 3, 5, 7, 8, 10]).includes(i));
  const toes = shoe.toe || upper;
  b.crease();
  const make = ([z, hw, top, cx]) => {
    const row = []; const mat = !open && z < -0.135 ? toes : upper; const base = S.sole + lift;
    for (let i = 0; i <= m; i++) {
      const a = i / m * Math.PI; const q = Math.sin(a);
      row.push(b.vertex(at(-s * cx + Math.cos(a) * hw * (1 - 0.14 * q * q), Math.max(base, 0.008) + (top + lift - Math.max(base, 0.008)) * q ** 0.8, z), mat, w(z), a * hw, z, 1 - 0.25 * (1 - q) ** 2));
    }
    for (const x of [-0.8, 0.8]) row.push(b.vertex(at(-s * cx + x * hw, lift, z), open ? skin : sole, w(z), x * hw, z, 0.6));
    return row;
  };
  const rows = shape.map(make);
  for (let i = 0; i < rows.length - 1; i++) b.strip(rows[i + 1], rows[i], true);
  const first = shape[0]; const end = shape[shape.length - 1];
  b.cap(rows[0], at(0, first[2] * 0.5 + lift, first[0] + 0.007), upper, [foot, 1], true);
  b.cap(rows[rows.length - 1], at(-s * end[3], Math.max(S.sole, 0.006) * 0.6 + end[2] * 0.4 + lift, end[0] - 0.01), toes, [toe, 1], false);
  // Sole: a band round the lower edge, with a heel under a leather shoe.
  if ((S.sole && !b.low) || lift) {
    b.crease();
    const h = S.sole || 0.014; const e = S.lip || 0.007;
    const loop = [[0, first[0] + 0.012, 0], ...shape.map(([z, hw, , cx]) => [-hw - e, z, cx]), [0, end[0] - 0.015, end[3]], ...[...shape].reverse().map(([z, hw, , cx]) => [hw + e, z, cx])];
    // anticlockwise from above: from the heel along the left side to the toes and back on the right
    const lowRow = loop.map(([x, z, c]) => b.vertex(at(x * 0.97 - s * c, 0, z), sole, w(z), x, z, 0.65));
    const up = loop.map(([x, z, c]) => b.vertex(at(x - s * c, h * (S.heel && z > 0 ? 1 : 1), z), sole, w(z), x, z));
    b.strip([...lowRow].reverse(), [...up].reverse());
    b.crease();
    const inner = b.fine || open ? loop.map(([x, z, c]) => b.vertex(at(x * (open ? 0.0 : 0.84) - s * c, h + (open ? 0 : 0.002), z), sole, w(z), x, z, 0.8)) : null;
    if (inner) b.strip([...up].reverse().map((v) => b.again(v, null, 0.9)), [...inner].reverse());
  }
  const over = (z, up) => {                                    // a line over the foot
    let r = S.rows[0]; let q = S.rows[1]; for (let i = 0; i < S.rows.length - 1; i++) if (S.rows[i][0] >= z && S.rows[i + 1][0] <= z) { r = S.rows[i]; q = S.rows[i + 1]; }
    const t = clamp((z - r[0]) / (q[0] - r[0])); const hw = lerp(r[1], q[1], t); const top = lerp(r[2], q[2], t); const cx = lerp(r[3], q[3], t); const base = Math.max(S.sole + lift, 0.008);
    return (a) => { const g = Math.sin(a); return at(-s * cx + Math.cos(a) * (hw * (1 - 0.14 * g * g) + up), base + (top + lift - base) * Math.max(0, g) ** 0.8 + up * g, z); };
  };
  const strap = (z0, z1, up, mat, from = 0, to = Math.PI, parts = 6) => {
    b.crease(); const row = (z) => { const l = over(z, up); return Array.from({ length: parts + 1 }, (_, i) => b.vertex(l(lerp(from, to, i / parts)), mat, w(z), i * 0.01, z)); };
    b.strip(row(z1), row(z0), false);
  };
  if (shoe.kind === 'sandal') { strap(-0.1, -0.128, 0.0045, shoe.mat); strap(0.018, -0.006, 0.005, shoe.mat); } else if (shoe.kind === 'flipflop') strap(-0.075, -0.115, 0.0045, shoe.mat);
  if (!b.low && shoe.laces && !open) {                         // tongue and laces
    const L = shoe.laces; const n2 = b.fine ? 5 : 3; const c = Math.PI / 2;
    if (b.fine) strap(-0.018, -0.085, 0.0016, L.tongue || upper, c - 0.36, c + 0.36, 3);
    for (let i = 0; i < n2; i++) { const z = lerp(-0.022, -0.078, i / (n2 - 1)); strap(z + 0.0035, z - 0.0035, 0.0042, L.mat, c - 0.55, c + 0.55, b.fine ? 4 : 2); }
  }
}

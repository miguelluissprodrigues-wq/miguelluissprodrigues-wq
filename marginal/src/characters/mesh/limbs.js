/**
 * Hands and feet. Three-free. On Low a hand is a mitten with a thumb; else it has four fingers with two joints and a thumb.
 */
import { B, rotate } from '../skeleton.js';
import { ARM_LENGTH, SKIN_LIMB } from './body.js';
import { clamp, curve, lerp, mixHex, smooth } from './builder.js';

const TAU = Math.PI * 2;
// down the hand: half width front to back, half thickness, centre z, centre x (towards the back of the hand)
const PALM = curve([[0, 0.0275, 0.0195, 0, 0], [0.018, 0.0295, 0.0188, -0.0005, -0.0005], [0.045, 0.037, 0.0172, 0, -0.0005], [0.07, 0.0415, 0.0152, 0.0008, 0.0005], [0.092, 0.0408, 0.0125, 0.0012, 0.001], [0.1, 0.0365, 0.0088, 0.0015, 0.001]]);
// knuckle z, length, radius, how far it is bent at rest
const FINGERS = [[-0.0288, 0.073, 0.0092, 0.012], [-0.0096, 0.082, 0.0095, 0.016], [0.0104, 0.0765, 0.0091, 0.021], [0.0288, 0.0595, 0.008, 0.026]];
// the thumb from the ball of the hand: x, y, z, radius
const THUMB = [
  [[-0.002, -0.02, -0.02, 0.0142], [-0.015, -0.08, -0.058, 0.0108]],
  [[-0.0015, -0.018, -0.0135, 0.0165], [-0.008, -0.048, -0.0365, 0.0148], [-0.0125, -0.076, -0.0545, 0.0112], [-0.0155, -0.0965, -0.0635, 0.0085]],
  [[0, -0.01, -0.0085, 0.0165], [-0.0035, -0.026, -0.021, 0.018], [-0.0075, -0.045, -0.0345, 0.0158], [-0.0105, -0.06, -0.0445, 0.0127], [-0.0125, -0.0705, -0.0515, 0.0122], [-0.014, -0.083, -0.058, 0.0116], [-0.0155, -0.0935, -0.0625, 0.0108], [-0.0165, -0.102, -0.0655, 0.008]],
];

/** @param {1|-1} s right or left @param {object} mat skin or glove @param {boolean} [bare] nails are drawn @param {number} [off] thickness of a glove at the wrist */
export function buildHand(b, f, s, mat, bare = false, off = 0) {
  const n = s < 0 ? 'L' : 'R';
  const hand = B['hand' + n]; const fing = B['fing' + n]; const tip = B['tip' + n]; const thumb = B['thumb' + n];
  const k = f.arm * (f.female ? 0.89 : 1); const P = f.skel.bindP; const Q = f.skel.bindQ; const o = [0, 0, 0];
  const at = (x, y, z) => { rotate(Q, hand * 4, s * x * k, y * k, z * k, o); return [o[0] + P[hand * 3], o[1] + P[hand * 3 + 1], o[2] + P[hand * 3 + 2]]; };
  const join = (above, below, round = false) => { if (s > 0) b.strip(below, above, round); else b.strip([...below].reverse(), [...above].reverse(), round); };
  const close = (row, pos, w, shade = 1) => b.cap(s > 0 ? row : [...row].reverse(), pos, mat, w, false, shade);
  const red = bare && !b.low ? { ...mat, color: mixHex(mat.color, 0xB4553F, 0.2), packed: null } : mat;                 // skin over the joints and at the tips
  const nailMat = { ...mat, color: mixHex(mat.color, 0xE9BDAE, 0.3), rough: 0.32, layer: null, packed: null }; const sides = b.res.arm;
  // The first ring is the end of the forearm: the same places, and one smooth surface with it; under a cuff it begins a little inside of that. Rings end with their first place once more, so that the relief goes round without a seam.
  const end = b.wrists?.[s]; const on = end && end.mat === mat && end.d === ARM_LENGTH; const d0 = ARM_LENGTH - (on ? 0 : 0.012);
  const wrist = () => { const g = b.group; if (on) b.group = end.group; const row = Array.from({ length: sides + 1 }, (_, i) => { const a = i / sides * TAU; return b.vertex(f.arm3(s, d0, a, off + (on ? 0 : 0.0007)), mat, f.armWeights(s, d0), a * SKIN_LIMB, 0); }); b.group = g; return row; };
  const ring = (y, w, t, cz, cx, weights, shade = 1) => Array.from({ length: sides + 1 }, (_, i) => {
    const a = i / sides * TAU; const c = Math.cos(a); const q = Math.sin(a); let x = cx + Math.sign(c) * Math.abs(c) ** 0.8 * t; const z = cz - Math.sign(q) * Math.abs(q) ** 0.8 * w;
    if (c < 0 && !b.low) x -= 0.0055 * Math.exp(-(((y - 0.038) / 0.02) ** 2) - (((z + 0.02) / 0.014) ** 2)) + 0.003 * Math.exp(-(((y - 0.045) / 0.025) ** 2) - (((z - 0.022) / 0.013) ** 2)) - 0.0028 * Math.exp(-(((y - 0.06) / 0.02) ** 2) - ((z / 0.013) ** 2));     // the balls of the thumb and of the little finger, the hollow between them
    return b.vertex(at(x, -y, z), mat, weights, a * SKIN_LIMB, -y, c > 0 ? 1 - (1 - shade) * 0.4 : shade);
  });
  b.crease();
  let prev = wrist();
  if (b.low) {                                                // a mitten
    for (const [y, w, t, cz, cx] of [[0.02, 0.03, 0.019, 0, 0], [0.062, 0.041, 0.016, 0, 0.001], [0.128, 0.037, 0.0125, 0.002, 0.001], [0.182, 0.024, 0.008, 0.001, -0.003]]) {
      const wf = smooth(0.078, 0.108, y); const row = ring(y, w, t, cz, cx, [hand, 1 - wf, fing, wf]); join(prev, row); prev = row;
    }
    close(prev, at(-0.003, -0.19, 0.001), [fing, 1]);
  } else {
    for (const y of b.fine ? [0.014, 0.03, 0.046, 0.062, 0.078, 0.09, 0.098] : [0.02, 0.046, 0.076, 0.097]) {
      const [w, t, cz, cx] = PALM(y); const g = smooth(0.07, 0.1, y) * 0.35;
      const row = ring(y, w, t, cz, cx, [hand, 1 - g, fing, g], 1 - 0.12 * smooth(0.07, 0.1, y)); join(prev, row); prev = row;
    }
    close(prev, at(0.001, -0.103, 0.002), [hand, 0.6, fing, 0.4], 0.8);
    // Fingers: rings about a line that bends towards the palm. They begin inside the back of the hand: what stands out there are the knuckles.
    const m = b.fine ? 7 : 6; const T = b.fine ? [-0.2, 0, 0.2, 0.4, 0.5, 0.6, 0.8, 0.94] : [-0.12, 0.47, 0.93]; const turn = b.fine ? 0 : TAU / 12;      // six sides: one lies flat on the back, under the nail
    for (const [z0, len, r, bend] of FINGERS) {
      b.crease(); prev = null; const l = len * (f.female ? 0.98 : 1); const y0 = 0.09 - Math.abs(z0 + 0.004) * 0.16; const thin = f.female ? 0.9 : 1;
      const line = (t) => [0.0028 - bend * Math.max(0, t) ** 2 - (b.fine ? 0.0085 : 0.006) * smooth(0.22, -0.16, t), -(y0 + l * t), z0 * (1 + 0.05 * t)];
      const joint = (t) => Math.exp(-((t / 0.13) ** 2)) + 0.8 * Math.exp(-(((t - 0.5) / 0.075) ** 2)) + 0.5 * Math.exp(-(((t - 0.78) / 0.06) ** 2));
      for (const t of T) {
        const [x, y, z] = line(t); const wt = smooth(0.36, 0.64, t); const g = joint(t); const rr = r * thin * (1 - 0.17 * t) * (1 + 0.075 * g) * (t > 0.9 ? 0.78 : 1); const wf = smooth(-0.16, 0.05, t);
        const row = Array.from({ length: m }, (_, i) => { const a = i / m * TAU + turn; const c = Math.cos(a); return b.vertex(at(x + c * rr * (c > 0 ? 0.92 + 0.12 * g : 0.98), y, z - Math.sin(a) * rr), c > -0.2 && t > 0.3 && (g > 0.5 || t > 0.9) ? red : mat, [hand, 1 - wf, fing, wf * (1 - wt), tip, wf * wt], a * 0.01, y, t < 0.05 ? 0.9 : 1 - 0.2 * Math.abs(Math.sin(a)) * (1 - 0.6 * t)); });
        if (prev) join(prev, row, true); prev = row;
      }
      const [x, y, z] = line(b.fine ? 1 : 0.975); close(prev, at(x - 0.0005, y, z), [tip, 1]);
      if (bare && !b.fine) plate((t) => { const p = line(0.47); const q = line(0.93); return p.map((v, i) => lerp(v, q[i], (t - 0.47) / 0.46)); }, r * thin, tip); else if (bare) nail(line(0.82), line(0.985), r * thin * 0.84, 0.0005, tip);
    }
  }
  /** A nail of three triangles, for people who are not the player. */
  function plate(on, r, bone) {
    b.crease(); const v = [[0.74, -0.37, 0.66], [0.74, 0.37, 0.66], [0.935, 0.34, 0.53], [0.975, 0, 0.45], [0.935, -0.34, 0.53]].map(([t, g, up]) => { const [x, y, z] = on(t); return b.vertex(at(x + r * up + 0.0005, y, z + g * r), nailMat, [bone, 1], 0, 0, t > 0.8 ? 1 : 0.88); });
    for (let i = 1; i < 4; i++) if (s > 0) b.tri(v[0], v[i], v[i + 1]); else b.tri(v[0], v[i + 1], v[i]);
  }
  /** A nail: three facets across, from its root to its free edge. */
  function nail([x1, y1, z1], [x2, y2, z2], rr, up, bone) {
    b.crease(); const m = nailMat;
    const row = (x, y, z, r, w) => [-0.78, -0.35, 0.35, 0.78].map((g) => b.vertex(at(x + Math.sqrt(1 - g * g) * r + up, y, z + g * r * w), m, [bone, 1], 0, 0, Math.abs(g) > 0.5 ? 0.9 : 1.05));
    const top = row(x1, y1, z1, rr * 0.99, 0.95); const low = row(x2, y2, z2, rr * 0.78, 0.95); if (s > 0) b.strip([...low].reverse(), [...top].reverse(), false); else b.strip(low, top, false);
  }
  // Thumb, from the ball of the hand: rings across its own direction
  b.crease(); prev = null; const line = THUMB[b.detail]; const m = b.fine ? 9 : b.low ? 5 : 6; const thin = f.female ? 0.92 : 1;
  line.forEach(([x, y, z, r], i) => {
    const p = line[Math.max(0, i - 1)]; const q = line[Math.min(line.length - 1, i + 1)]; const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; const l = Math.hypot(...d); const [dx, dy, dz] = d.map((v) => v / l);
    // u: across, in the plane of x and the line; v = line × u
    let u = [1 - dx * dx, -dx * dy, -dx * dz]; const lu = Math.hypot(...u); u = u.map((v) => v / lu); const v = [dy * u[2] - dz * u[1], dz * u[0] - dx * u[2], dx * u[1] - dy * u[0]];
    const w = b.low ? 0 : smooth(0.05, 0.5, i / (line.length - 1)); const R = r * thin; const flat = i > line.length * 0.6 ? 0.86 : 1;
    const row = Array.from({ length: m }, (_, j) => { const a = j / m * TAU; const c = Math.cos(a) * R * flat; const e = Math.sin(a) * R; return b.vertex(at(x + u[0] * c + v[0] * e, y + u[1] * c + v[1] * e, z + u[2] * c + v[2] * e), !b.low && i > line.length - 3 ? red : mat, [hand, 1 - w, thumb, w], a * 0.012, y, i === 0 ? 0.85 : 1); });
    if (prev) join(prev, row, true); prev = row;
  });
  const [x, y, z] = line[line.length - 1]; close(prev, at(x - 0.001, y - 0.0065 * thin, z - 0.0035 * thin), b.low ? [hand, 1] : [thumb, 1]);
  if (bare && !b.fine && !b.low) plate((t) => line[2].map((v, i) => lerp(v, line[3][i], (t - 0.74) * 2.9 + 0.35)), 0.0138 * thin, thumb);
  if (bare && b.fine) nail(line[6].map((v, i) => v + [0, 0.004, 0.0022, 0][i]), line[7].map((v, i) => v + [0.0003, -0.0015, -0.001, 0][i]), 0.0092 * thin, 0.0006, thumb);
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
  const shape = b.fine ? S.rows : S.rows.filter((_, i) => (b.low ? [0, 2, 4, 7, 10] : [0, 2, 4, 6, 8, 10]).includes(i));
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

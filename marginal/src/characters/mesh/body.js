/**
 * Trunk, arms and legs of a person, dressed. Three-free. Hands and feet: `limbs.js`.
 *
 * The body is one connected surface: the trunk is a grid, each arm grows out of an opening in its side and each leg out of half
 * of its lower edge. Clothes are not a second skin but intervals of the same rows with an offset and a material of their own;
 * at the edge of a garment the surface steps down to the next layer (a hem). Nothing hidden is modelled: under a coat that
 * stands open only the strip of the shirt that shows is there (`torso` is called twice).
 * Hanging things — skirts, coat tails, aprons — are shells of their own (`shell`).
 *
 * Heights and radii are those of the 1.75 m reference body; `Frame` maps them to the person.
 */
import { B, rotate } from '../skeleton.js';
import { clamp, curve, gauss, lerp, smooth } from './builder.js';

const TAU = Math.PI * 2; const DEG = Math.PI / 180;
/** Surface metres for a radian round the trunk and round a limb: whole repetitions of the folds (0.42 m), so they have no seam. */
const AROUND = 0.84 / TAU; const LIMB = 0.42 / TAU;
/** The same for bare skin on an arm and a hand: four repetitions of the pores, about as wide as the arm is round, so that they keep their shape. */
export const SKIN_LIMB = 0.2 / TAU;
const UNDERARM = 1.3; const SHOULDER = 1.448;
/** Share of the bend of a knee over which the skin goes from the bone to the half turn between the two; what is left in the middle follows the half turn alone, so that a deep bend is round and not a point. */
const JOINT = 0.36;
export const HIPS_LOW = 0.865;               // where the legs begin
const TOP = 1.555;                           // under the jaw

// height: half width, depth to the front, depth to the back, centre z, how square (2: an ellipse)
const TRUNK = curve([
  [0.86, 0.158, 0.09, 0.112, 0.006, 2.25], [0.91, 0.169, 0.093, 0.122, 0.006, 2.3], [0.96, 0.166, 0.095, 0.116, 0.006, 2.3], [1.02, 0.152, 0.096, 0.096, 0.007, 2.25],
  [1.08, 0.14, 0.095, 0.084, 0.008, 2.2], [1.14, 0.143, 0.099, 0.086, 0.01, 2.25], [1.21, 0.156, 0.107, 0.096, 0.012, 2.35], [1.28, 0.168, 0.113, 0.105, 0.014, 2.4],
  [1.34, 0.171, 0.109, 0.109, 0.015, 2.4], [1.395, 0.163, 0.096, 0.107, 0.016, 2.35], [1.43, 0.153, 0.084, 0.1, 0.017, 2.25], [1.455, 0.127, 0.074, 0.09, 0.017, 2.15], [1.474, 0.09, 0.063, 0.077, 0.016, 2.05], [1.488, 0.07, 0.057, 0.068, 0.015, 2],
  [1.5, 0.061, 0.054, 0.062, 0.013, 2], [1.53, 0.0525, 0.051, 0.054, 0.008, 2], [1.56, 0.0505, 0.05, 0.052, 0.004, 2],
]);
// height: radius to the sides, to the front, to the back, how far the middle lies forward
const LEG = curve([
  [0.04, 0.03, 0.041, 0.041, 0], [0.08, 0.03, 0.038, 0.04, 0], [0.12, 0.03, 0.035, 0.037, 0], [0.18, 0.034, 0.036, 0.041, 0], [0.26, 0.044, 0.041, 0.056, -0.002], [0.33, 0.052, 0.045, 0.066, -0.002],
  [0.39, 0.052, 0.047, 0.063, 0], [0.44, 0.051, 0.058, 0.052, 0.002], [0.49, 0.055, 0.059, 0.047, 0.003], [0.54, 0.058, 0.068, 0.051, 0.002], [0.62, 0.067, 0.071, 0.064, 0.002], [0.72, 0.078, 0.08, 0.079, 0.002], [0.8, 0.084, 0.086, 0.09, 0.002], [0.86, 0.087, 0.088, 0.098, 0.002],
]);
// distance from the shoulder joint: radius outwards and inwards, radius to front and back
const ARM = curve([[-0.016, 0.027, 0.04], [0, 0.0325, 0.0445], [0.02, 0.0388, 0.049], [0.045, 0.0435, 0.0525], [0.09, 0.0475, 0.0515], [0.14, 0.0445, 0.048], [0.2, 0.0395, 0.0425], [0.25, 0.037, 0.0395], [0.285, 0.038, 0.041], [0.325, 0.0395, 0.0445], [0.375, 0.036, 0.0405], [0.43, 0.029, 0.034], [0.475, 0.0235, 0.0295], [0.52, 0.0205, 0.0275]]);
export const ARM_LENGTH = 0.52;

/** Maps the reference body to a person's bind pose. */
export class Frame {
  constructor(person, skel) {
    this.person = person; this.skel = skel;
    const s = person.shape;
    this.girth = s.girth; this.belly = s.belly; this.bust = s.bust; this.muscle = s.muscle;
    this.female = person.female;
    this.leg = skel.legScale; this.body = skel.bodyScale; this.arm = skel.armScale;
    this.hipY = skel.hipHeight;
    this.shoulderX = skel.bindP[B.armR * 3] / 0.167;         // scale of widths at the shoulders
    this.hipX = skel.bindP[B.thighR * 3] / 0.09;
    this.waist = s.waist;
    /** Height at which a top is tucked in: cloth hangs over it no lower than that. 0: nothing is. */
    this.tuck = 0;
    /** Depth of the ripples of cloth that hangs, in metres: whatever lies on it ripples with it. */
    this.ripple = 0;
  }

  /** Reference height to this person. */
  y(h) { return h < 0.95 ? h * this.leg : this.hipY + (h - 0.95) * this.body; }

  /** Point on the trunk at reference height `h`, column angle `a`, `off` metres outside the skin. */
  trunk(h, a, off = 0, drape = 0) {
    const [rx, f, b, zc, square] = TRUNK(h);
    const g = 1 + (this.girth - 1) * 0.9;
    const wide = lerp(this.hipX, this.shoulderX, smooth(1.0, 1.3, h));
    const waist = 1 + (this.waist - 1) * gauss(h - 1.09, 0.09);
    const c = Math.cos(a); const s = Math.sin(a); const ac = Math.abs(c); const as = Math.abs(s);
    const neck = smooth(1.45, 1.5, h); const slim = this.female ? lerp(1, 0.86, neck) : 1 + 0.05 * neck * this.muscle;
    const gg = lerp(g, 1 + (this.girth - 1) * 0.45, neck) * slim;
    let x = rx * wide * gg * waist;
    let z = (s > 0 ? f : b) * this.body * gg * (s > 0 ? lerp(1, waist, 0.4) : 1);
    if (s > 0) {
      z += this.belly * 0.085 * gauss(h - 1.075, 0.1) * s ** 0.7;
      x += this.belly * 0.03 * gauss(h - 1.06, 0.1);
      const side = gauss(ac - 0.42, 0.27);
      z += this.bust * 0.044 * side * gauss(h - 1.27, h > 1.27 ? 0.08 : 0.045) * s;
      if (!this.female) z += (0.004 + this.muscle * 0.009) * (gauss(ac - 0.42, 0.26) * gauss(h - 1.335, 0.045) - 0.8 * gauss(ac, 0.1) * gauss(h - 1.33, 0.06));
      z += 0.004 * gauss(ac - 0.5, 0.35) * gauss(h - 1.452, 0.012);                            // collar bones
    } else {
      z += (this.female ? 0.021 : 0.014) * gauss(ac - 0.45, 0.3) * gauss(h - 0.9, 0.055) * as;
      z -= 0.011 * gauss(ac, 0.18) * smooth(1.02, 1.12, h) * (1 - smooth(1.38, 1.44, h));      // spine
      z += (0.005 + 0.004 * this.muscle) * gauss(ac - 0.5, 0.2) * gauss(h - 1.34, 0.05);       // shoulder blades
      z -= 0.007 * gauss(ac, 0.14) * smooth(0.96, 0.9, h);
    }
    if (drape > 0) {                                          // cloth hangs from the widest place above
      const [wx, wf, wb] = TRUNK(h < 1.28 ? 1.28 : h);
      const k = drape * smooth(1.31, 1.18, h) * (this.tuck ? smooth(this.tuck, this.tuck + 0.11, h) : 1);
      const tx = wx * wide * g * 0.985; const tz = (s > 0 ? (wf + this.bust * 0.036 * as) : wb) * this.body * g;
      if (tx > x) x = lerp(x, tx, k);
      if (tz > z) z = lerp(z, tz, k * 0.86);
      if (s > 0 && this.belly > 0.15) z += this.belly * 0.02 * smooth(1.05, 0.93, h) * s;     // and from the belly
    }
    if (drape > 0 && this.ripple) off += bunch(h, a, this.ripple * drape);
    x += off; z += off;
    const e = 2 / square;
    return [Math.sign(c) * ac ** e * x, this.y(h), zc * this.body - Math.sign(s) * as ** e * z];
  }

  trunkWeights(h, x) {
    const hips = 1 - smooth(0.98, 1.1, h); const chest = smooth(1.14, 1.27, h); const neck = smooth(1.44, 1.5, h); const head = smooth(1.5, 1.57, h) * 0.85;
    const spine = Math.max(0, 1 - hips - chest);
    const ax = Math.abs(x); const s = x < 0 ? 'L' : 'R';
    const up = smooth(1.27, 1.42, h) * (1 - neck);
    const clav = up * smooth(0.045, 0.13, ax) * 0.75;
    const arm = up * smooth(0.105, 0.18, ax) * 0.7;
    const hip = (1 - smooth(0.83, 0.98, h)) * 0.75 * smooth(0, 0.06, ax);
    const c = chest * (1 - neck) * (1 - Math.min(1, clav + arm));
    return [B.hips, hips * (1 - hip), B.spine, spine, B.chest, c, B.neck, neck * (1 - head), B.head, neck * head, B['clav' + s], clav * chest * (1 - arm), B['shld' + s], arm * chest, B['hip' + s], hip * hips];
  }

  /** Point on the arm of side `s` (±1), `d` reference metres from the shoulder, angle `a` (0 outside, π/2 front). */
  arm3(s, d, a, off = 0, min = 0) {
    const n = s < 0 ? 'L' : 'R';
    const bone = B['arm' + n];
    const [ro, rf] = ARM(d);
    const upper = smooth(0.42, 0.06, d);
    const g = (0.72 + 0.28 * this.girth + 0.11 * this.muscle * smooth(0.45, 0.1, d)) * (this.female ? 0.88 : 1) * lerp(1, this.girth, upper * 0.6);
    const ro2 = Math.max(ro * g + off, min); const rf2 = Math.max(rf * g + off, min);
    const c = Math.cos(a); const q = Math.sin(a); const m = this.muscle * 0.004;
    const local = [s * (c * ro2 + (c > 0 ? 0.004 * gauss(d - 0.06, 0.05) : 0)), -d * this.arm, -q * rf2 - (q > 0 ? m * gauss(d - 0.15, 0.05) : -m * gauss(d - 0.13, 0.06)) + 0.004 * gauss(d - 0.275, 0.05)];
    const o = [0, 0, 0];
    rotate(this.skel.bindQ, bone * 4, local[0], local[1], local[2], o);
    const p = bone * 3;
    return [o[0] + this.skel.bindP[p], o[1] + this.skel.bindP[p + 1], o[2] + this.skel.bindP[p + 2]];
  }

  armWeights(s, d) {
    const n = s < 0 ? 'L' : 'R';
    const top = 1 - smooth(-0.02, 0.115, d); const f = smooth(0.2, 0.335, d); const up = Math.max(0, 1 - 2 * f); const low = Math.max(0, 2 * f - 1); const hand = smooth(0.49, 0.535, d) * 0.6;
    return [B['shld' + n], top, B['arm' + n], (1 - top) * up, B['elbow' + n], (1 - top) * (1 - up - low), B['fore' + n], low * (1 - hand), B['hand' + n], hand];
  }

  /** Point on the leg: reference height `h`, angle `a` as on the trunk. */
  leg3(s, h, a, off = 0, min = 0) {
    const [r, f, b, zc] = LEG(h);
    const up = smooth(0.1, 0.7, h);
    const g = lerp(1, this.girth, up * 0.85) * (this.female ? lerp(0.94, 1.05, smooth(0.4, 0.8, h)) : 1);
    const c = Math.cos(a); const n = Math.sin(a);
    const x = Math.max(r * g + off, min); const z = Math.max((n > 0 ? f : b) * g + off, min);
    const cx = 0.09 * this.hipX;
    // The inner side of the thigh ends at the middle of the body.
    let px = c * x;
    if (Math.sign(c) === -s) px = -s * Math.min(Math.abs(px), cx - 0.0035 + Math.max(0, 0.6 - h) * 0.03);
    return [s * cx + px, h * this.leg, 0.004 - zc - n * z];
  }

  legWeights(s, h) {
    const n = s < 0 ? 'L' : 'R';
    const hip = smooth(0.73, 0.89, h); const shin = 1 - smooth(0.405, 0.575, h); const up = clamp(1 - shin / JOINT); const low = clamp((shin - 1 + JOINT) / JOINT); const foot = (1 - smooth(0.05, 0.12, h)) * 0.55;
    return [B.hips, hip * 0.25, B['hip' + n], hip * 0.75, B['thigh' + n], (1 - hip) * up, B['knee' + n], (1 - hip) * (1 - up - low), B['shin' + n], low * (1 - foot), B['foot' + n], foot];
  }
}

/** Heights (or distances) from `a` to `b`, `gap(x)` apart, both ends kept; `keys`: values that must be among them. */
export function spread(a, b, gap, keys = null) {
  if (keys) {
    const up = a < b; const inner = keys.filter((k) => (up ? k > a + 0.012 && k < b - 0.012 : k < a - 0.012 && k > b + 0.012)).sort((x, y) => (up ? x - y : y - x));
    if (inner.length) { const all = [a, ...inner, b]; const out = [a]; for (let i = 1; i < all.length; i++) out.push(...spread(all[i - 1], all[i], gap).slice(1)); return out; }
  }
  const M = 24; const w = [0];
  for (let i = 0; i < M; i++) w.push(w[i] + Math.abs(b - a) / M / gap(a + (b - a) * (i + 0.5) / M));
  const n = Math.max(1, Math.round(w[M])); const out = [a]; let i = 0;
  for (let k = 1; k < n; k++) { const t = w[M] * k / n; while (w[i + 1] < t) i++; out.push(a + (b - a) * (i + (t - w[i]) / (w[i + 1] - w[i])) / M); }
  out.push(b);
  return out;
}
const TRUNK_GAP = (h) => (h < 1.24 ? 0.062 : h < 1.36 ? 0.045 : 0.03);
const ARM_GAP = (d) => 0.062 - 0.03 * gauss(d - 0.275, 0.05) - 0.032 * gauss(d, 0.06);
const LEG_GAP = (h) => 0.1 - 0.07 * gauss(h - 0.49, 0.05) - 0.03 * gauss(h - 0.06, 0.08) - 0.02 * gauss(h - 0.86, 0.06);

/** A place on cloth that hangs from `top` to `bottom`: on the trunk, and below the hips round both legs. */
function hangPoint(f, h, a, off, drape, flare, top, bottom) {
  const o = off + flare * clamp((top - h) / (top - bottom));
  if (h >= 0.87) return f.trunk(h, a, o, drape);
  const p = f.trunk(0.87, a, o, drape); const t = (0.87 - h) / 0.87;
  const e = Math.max(0, 1 - Math.abs(Math.sin(a))) * 0.02 * t; p[2] -= Math.sin(a) * 0.022 * Math.min(1, t * 6);
  return [p[0] * (1 + 0.02 * t) + Math.sign(p[0]) * e, h * f.leg, p[2]];
}
/** Bones of cloth that hangs: `legs` 0…1 how far it follows the thighs. */
function hangWeight(f, h, x, legs) {
  if (h > 1.0) return f.trunkWeights(h, x / f.shoulderX);
  const w = smooth(1.0, 0.74, h) * legs; const r = smooth(-0.1, 0.1, x);
  const low = smooth(0.56, 0.36, h) * 0.55;
  return [B.hips, 1 - w, B.thighR, w * r * (1 - low), B.thighL, w * (1 - r) * (1 - low), B.shinR, w * r * low, B.shinL, w * (1 - r) * low];
}

/** Relief that is large enough for vertices: cloth pushed together at the elbow, the waist and the foot. */
const bunch = (x, a, amount) => amount * (Math.sin(x * 61 + a * 2) * 0.6 + Math.sin(x * 37 - a * 3 + 1.3) * 0.4);

/** Way along the cloth to height `h`: over the shoulders it goes inwards more than up. */
const along = (h) => (h < 1.395 ? h : h + 0.9 * Math.max(0, 0.163 - TRUNK(h)[0]));
/** Folds that pull away from the armpit, and at the seat from the crotch: the creases lean by so much for a metre round the body. Checks and stripes stay straight. */
const pull = (mat, way, k) => (mat.pattern || mat.layer === 'skin' ? 0 : way * k);
/** Light and shade of a bare trunk, too fine for its rows: under the chest, down the middle, along the spine and the shoulder blades. */
function muscles(f, h, a) {
  const c = Math.abs(Math.cos(a)); const m = 0.7 + 0.6 * f.muscle;
  if (Math.sin(a) > 0) return m * ((f.female ? 0 : 0.2) * gauss(h - 1.272, 0.024) * gauss(c - 0.42, 0.3) + 0.12 * gauss(c, 0.12) * smooth(0.98, 1.06, h) * smooth(1.42, 1.36, h) + 0.1 * gauss(h - 1.43, 0.016) * gauss(c - 0.5, 0.35) + 0.07 * gauss(c - 0.72, 0.14) * smooth(1.0, 1.1, h) * smooth(1.28, 1.2, h));
  return m * (0.22 * gauss(c, 0.14) * smooth(0.95, 1.02, h) * smooth(1.45, 1.38, h) + 0.14 * gauss(h - 1.275, 0.035) * gauss(c - 0.5, 0.22) + 0.08 * gauss(h - 1.39, 0.03) * gauss(c - 0.45, 0.25));
}
const sharedWeights = (b, v) => [0, 1, 2, 3].flatMap((k) => [b.si[v * 4 + k], b.sw[v * 4 + k] / 255]);

/**
 * The trunk with the neck, in pieces for a scheduler job.
 * @param {import('./builder.js').Builder} b
 * @param {Frame} f
 * @param {object} o
 * @param {object[]} o.parts intervals from the hips up: `{ to, mat, off, drape, edge(angle), under }`; `to` in reference metres, `under`: another garment hangs over it from this height on. From the first one with
 *   an `edge` (its upper edge as a height per angle, the neckline) the intervals follow one another by their edges; the last reaches the top of the neck.
 * @param {function} [o.open] the garment stands open in front: degrees from the middle to its edge, by height
 * @param {function} [o.hidden] `(height of the middle of a strip, degrees from the front, its lower edge) → true`: covered by another layer, left out
 * @param {number} [o.from] lowest height @param {number} [o.end] height at which the last part ends
 * @param {number[]} [o.keys] heights at which there must be a row
 * @param {{ flare?: number, legs?: number }} [o.tail] the garment ends in a free hem at `from`, which may be below the hips
 * @returns {Generator<void, { bottom: object, holes: object, heights: number[] }>} the lowest row, the two openings for the arms, and the heights of the rows below the neckline
 */
export function* torso(b, f, { parts, open = null, hidden = null, from = HIPS_LOW, end = TOP, tail = null, keys: more = [] }) {
  const N = b.res.cols; const step = b.res.step; const Q = Math.max(b.low ? 2 : 1, Math.round(N / 12));       // half the opening for an arm, in columns: as deep as the arm is thick
  // Columns run from the middle of the front over the left side, the back and the right side.
  const angleOf = (j, h) => {
    const d = j * 360 / N;
    if (!open) return (90 + d) * DEG;
    const e = open(h);
    return (90 + (d < 45 ? lerp(e, 45, d / 45) : d > 315 ? lerp(315, 360 - e, (d - 315) / 45) : d)) * DEG;
  };
  const count = N + 1;                                          // the last column is the first once more, or the other edge
  const cut = parts.findIndex((t) => t.edge); const cutAt = (a) => (cut < 0 ? 9 : parts[cut].edge(a));
  const keys = [UNDERARM, SHOULDER, ...more]; const gap = (h) => TRUNK_GAP(h) * step;
  const frontal = (a) => { const d = Math.abs(((a / DEG - 90 + 540) % 360) - 180); return d; };
  const all = []; let low = from; let last = null; let bottom = null; const where = new Map();
  b.crease();
  let done = 0;
  for (const [n, part] of parts.entries()) {
    const to = Math.min(part.to ?? end, end);
    const above = cut >= 0 && n > cut; const lower = above ? parts[n - 1].edge : null; const upper = part.edge || (() => end);
    const rows = above ? (n === parts.length - 1 ? (b.fine ? [0, 0.2, 0.4, 0.6, 0.8, 1] : [0, 0.35, 0.7, 1]) : [0, 1]) : spread(low, part.edge ? 1.5 : to, gap, keys);
    const made = [];
    if (last) b.crease();
    for (const [r, h0] of rows.entries()) {
      if (b.fine && ++done % 5 === 0) yield;
      const row = [];
      for (let j = 0; j < count; j++) {
        let h = h0; const a = angleOf(j, above ? 1.45 : h0);
        if (above) h = lerp(lower(a), Math.max(lower(a) + 0.002, upper(a)), h0);
        else if (n === cut && r === rows.length - 1) h = cutAt(a);
        else if (cut >= 0) h = Math.min(h, cutAt(a) - 0.014 - 0.5 * Math.max(0, SHOULDER - h));
        // The openings for the arms have round corners.
        const corner = !above && n <= Math.max(cut, 0) && [N / 4 - Q, N / 4 + Q, 3 * N / 4 - Q, 3 * N / 4 + Q].includes(j); if (corner) { if (Math.abs(h0 - UNDERARM) < 1e-6) h += 0.03; else if (Math.abs(h0 - SHOULDER) < 1e-6) h -= 0.016; }
        const waist = part.tight ? gauss(h - part.tight, 0.05) : 0;
        const off = part.off * (1 - smooth(1.42, 1.5, h) * 0.5) * (1 - 0.35 * waist) * (part.under ? 1 - 0.7 * smooth(part.under - 0.01, part.under + 0.03, h) : 1);
        const wavy = waist ? bunch(h, a, part.off * 0.14 * waist) : 0; f.ripple = part.off * 0.14; const free = tail && h < 1.04;
        const p = free ? hangPoint(f, h, a, off + wavy, part.drape || 0, tail.flare || 0, 1.04, from) : f.trunk(h, a, off + wavy, part.drape || 0);
        const c = Math.abs(Math.cos(a));
        const under = gauss(h - 1.31, 0.05) * Math.max(0, c - 0.55) * 0.7;
        const chin = (part.mat.layer === 'skin' ? 0.5 * smooth(1.35, 1.5, h) : 0.46 * smooth(1.465, 1.535, h)) * (0.35 + 0.65 * Math.max(0, Math.sin(a)));                    // the head keeps the light of the sky off the neck and what lies before it
        const hem = n > 0 && r === 0 ? 0.2 : 0;
        const at = f.trunk(Math.max(h, 0.87), a);                // weights from the skin, so that layers move together
        row.push(b.vertex(p, part.mat, free ? hangWeight(f, h, at[0], tail.legs ?? 0.4) : f.trunkWeights(h, at[0] / f.shoulderX), a * AROUND, along(h) + pull(part.mat, AROUND * Math.acos(Math.min(1, c)), 0.3 * gauss(h - 1.3, 0.16)),
          1 - under - chin - hem - (part.mat.layer === 'skin' && !above ? muscles(f, h, a) : 0),
          0.35 + 0.65 * smooth(1.32, 1.1, h), 0.05 + 0.75 * Math.max(waist, gauss(h - 1.32, 0.08) * smooth(0.45, 0.95, c), 0.5 * gauss(h - 0.93, 0.07) * (0.3 + 0.7 * c))));
        if (h > 1.25 && !above) where.set(row[j], [h, a]);
      }
      row.h = above ? 2 : h0; row.mat = part.mat;
      made.push(row);
    }
    for (let r = 0; r < made.length - 1; r++) {
      const gapRow = !above && made[r].h >= UNDERARM - 1e-6 && made[r + 1].h <= SHOULDER + 1e-6; const q = Q;
      const mid = (made[r].h + made[r + 1].h) / 2; const inHole = (j) => gapRow && ((j >= N / 4 - q && j < N / 4 + q) || (j >= 3 * N / 4 - q && j < 3 * N / 4 + q));
      b.strip(made[r], made[r + 1], false, (j) => inHole(j) || (hidden && hidden(above ? 1.49 : mid, frontal(angleOf(j + 0.5, mid)), above ? 1.49 : made[r].h)));
    }
    if (last) {                                                 // the edge of the upper layer, turned in
      b.crease(); const skip = hidden ? (j) => hidden(rows[0], frontal(angleOf(j + 0.5, 1.2)), rows[0]) : null;
      const dark = b.low ? 0.92 : 0.45;                         // on Low the edge is less than a pixel wide: dark, it would be a row of teeth
      b.strip(last.map((v) => b.again(v, null, dark)), made[0].map((v) => b.again(v, parts[n - 1].mat, dark)), false, skip);
    } else [bottom] = made;
    last = made[made.length - 1];
    if (!above) all.push(...made);
    low = to;
  }
  if (b.fine) yield;
  if (tail) {                                                   // the hem, turned in
    b.crease(); const h = bottom.h; const mat = parts[0].mat; const drape = parts[0].drape || 0;
    const inn = bottom.map((v, j) => { const a = angleOf(j, h); const p = hangPoint(f, h + 0.014, a, parts[0].off * 0.45, drape, (tail.flare || 0) * 0.8, 1.04, from); return b.vertex(p, mat, hangWeight(f, h, p[0], tail.legs ?? 0.4), 0, 0, 0.28); });
    b.strip(inn, bottom.map((v) => b.again(v, null, 0.8)), false);
  }
  if (open && !b.low) for (const j of [0, N]) {                 // thickness of the free edges in front
    b.crease(); const rows = all.concat(last === all[all.length - 1] ? [] : [last]); const out = rows.map((r) => b.again(r[j], null, 0.85));
    const inn = rows.map((r) => { const p = b.at(r[j]); return b.vertex([p[0] + (j ? 1 : -1) * 0.006, p[1], p[2] + 0.011], r.mat, sharedWeights(b, r[j]), 0, 0, 0.35); });
    if (j) b.strip(inn, out, false); else b.strip(out, inn, false);
  }
  // The openings for the arms, as closed rows sorted by their angle about the middle: 0 outside, a quarter turn to the front.
  const holes = {}; const band = all.filter((r) => r.h > UNDERARM - 1e-6 && r.h < SHOULDER + 1e-6);
  for (const s of band.length > 1 ? [1, -1] : []) {
    const c = s > 0 ? 3 * N / 4 : N / 4; const q = Q; const ring = [];
    const first = band[0]; const end2 = band[band.length - 1];
    for (let j = c - q; j <= c + q; j++) ring.push(first[j]);
    for (let r = 1; r < band.length - 1; r++) ring.push(band[r][c + q]);
    for (let j = c + q; j >= c - q; j--) ring.push(end2[j]);
    for (let r = band.length - 2; r > 0; r--) ring.push(band[r][c - q]);
    const m = [0, 0, 0]; for (const v of ring) for (let k = 0; k < 3; k++) m[k] += b.p[v * 3 + k] / ring.length;
    const list = ring.map((v) => ({ v, a: (Math.atan2(m[2] - b.p[v * 3 + 2], ((b.p[v * 3 + 1] - m[1]) * 0.9 + s * (b.p[v * 3] - m[0]) * 0.44) * 1.4) + TAU) % TAU })).sort((x, y) => x.a - y.a); list.push({ v: list[0].v, a: list[0].a + TAU });
    holes[s] = { row: list.map((x) => x.v), angle: list.map((x) => x.a), mat: end2.mat, at: list.map((x) => where.get(x.v)) };
  }
  return { bottom, holes, heights: all.map((r) => r.h) };
}

/**
 * Both arms, from the openings of the trunk to the wrists.
 * @param {object[]} parts intervals from the shoulder: `{ to, mat, off, cuff, tight, trunk }`, `to` as a share of the arm; `trunk`: distance from the skin of what shows
 *   round the shoulder where the garment of the trunk has no sleeve of its own
 */
export function sleeves(b, f, holes, parts) {
  const M = b.res.arm; const gap = (d) => ARM_GAP(d) * b.res.step;
  const angles = Array.from({ length: M + 1 }, (_, k) => k * TAU / M);
  for (const s of [1, -1]) {
    const hole = holes[s]; let prev = hole.row; let prevA = hole.angle; let first = true; let d0 = 0.03;
    // The arm leaves the trunk along a slanting line: over the shoulder at once, in the armpit a hand lower.
    const start = angles.map((a) => { const k = 0.5 - 0.5 * Math.cos(a); return -0.016 + 0.13 * k ** 1.1; });
    const join = (a, b0) => { if (s > 0) b.strip(b0, a, false); else b.strip([...b0].reverse(), [...a].reverse(), false); };
    for (const part of parts) {
      const to = part.to * ARM_LENGTH;
      if (first && part.mat !== hole.mat) {                    // armhole: the edge of the garment, and what comes out of it
        // The garment ends at the opening with an edge as thick as it stands off, and from its foot the shoulder underneath goes over into the arm.
        b.crease(); const lip = prev.map((v) => b.again(v, null, 0.6));
        const foot = hole.at.map(([h, a], k) => b.vertex(f.trunk(h, a, part.trunk ?? 0), part.mat, f.trunkWeights(h, f.trunk(h, a)[0] / f.shoulderX), prevA[k] * LIMB, 0.03, 0.82));
        join(lip, foot); b.crease();
        prev = foot.map((v) => b.again(v));
      } else if (first) prev = prev.map((v, k) => { const n = b.again(v); b.uv[n * 2] = prevA[k] * LIMB; b.uv[n * 2 + 1] = 0.03; b.g[n] = b.g[v]; return n; });      // the pattern starts anew at the sleeve; the surface goes on
      const rows = spread(d0, to, gap, b.fine ? [0.275] : null); const bare = part.mat.layer === 'skin'; const lu = bare ? SKIN_LIMB : LIMB;      // on skin v ends at one whole repetition at the wrist, where the hand goes on from 0
      if (!first) b.crease();
      const slant = first ? start.map((x) => Math.min(x, to - 0.035)) : null;
      rows.forEach((d1, r) => {
        const d = d1; const near = part.cuff ? smooth(to - 0.045, to - 0.01, d) : 0;
        const cuff = part.cuff ? part.cuff * smooth(0.0, 0.1, d) * (part.gather ? 1 - part.gather * near : 1) : 0;
        const bend = gauss(d - 0.275, 0.05); const push = part.gather ? gauss(d - to + 0.05, 0.035) : 0;
        const row = angles.map((a, k) => {
          const d = slant ? lerp(slant[k], to, (d1 - d0) / (to - d0)) : d1;
          const p = f.arm3(s, d, a, part.off * (part.gather ? 1 - 0.5 * near : 1) + bunch(d * 1.6, a, part.off * (0.2 + 0.35 * bend + 0.5 * push)), cuff);
          const inner = Math.max(0, -Math.cos(a)) * (1 - smooth(0.1, 0.2, d)) * 0.3; const lip = r === 0 && !first ? 0.3 : 0;
          return b.vertex(p, part.mat, f.armWeights(s, d), a * lu, bare ? 0.05 + ARM_LENGTH - d : -d, 1 - inner - lip, 0.4, 0.07 + 0.8 * Math.max(bend, push, 0.35 * gauss(d - 0.07, 0.05)));
        });
        if (r === 0 && first) b.zip(row, angles, prev, prevA, s < 0); else if (r > 0) join(prev, row); else join(prev.map((v) => b.again(v, null, 0.35)), row.map((v) => b.again(v, parts[parts.indexOf(part) - 1].mat, 0.3)));
        prev = row; prevA = angles;
      });
      if (part.close) {                                        // the sleeve is hollow: its edge turned in
        const a0 = prev; b.crease();
        const edge = a0.map((v) => b.again(v, null, 0.9)); const inn = angles.map((a) => b.vertex(f.arm3(s, to - 0.02, a, 0.001), part.mat, f.armWeights(s, to), 0, 0, 0.25));
        join(edge, inn);
      }
      first = false; d0 = to; (b.wrists ||= {})[s] = { group: b.group, mat: part.mat, d: to, off: part.off };
    }
  }
}

/**
 * Both legs, from the lower edge of the trunk to the ankles.
 * @param {object} bottom lowest row of `torso` @param {object[]} parts intervals from the crotch down: `{ to, mat, off, cuff, close, plain }`, `to` in reference height; `plain`: under a skirt, a third of the rows
 */
export function legsOf(b, f, bottom, parts, { front = false } = {}) {
  const N = b.res.cols; const M = b.res.leg; const gap = (h) => LEG_GAP(h) * (b.res.stepLeg ?? b.res.step);
  const angles = Array.from({ length: M + 1 }, (_, k) => k * TAU / M);
  const crotch = [0.25, 0.5, 0.75].map((t) => {               // from the front to the back
    const z = lerp(b.p[bottom[0] * 3 + 2], b.p[bottom[N / 2] * 3 + 2], t);
    return b.vertex([0, f.y(0.833), z], bottom.mat, [B.hips, 0.6, B.hipL, 0.2, B.hipR, 0.2], 0, 0.8, 0.6);
  });
  for (const s of [1, -1]) {
    const half = Array.from({ length: N / 2 + 1 }, (_, j) => bottom[(s > 0 ? N / 2 + j : j) % N]); const ring = [...half, ...crotch];
    const cx = s * 0.09 * f.hipX; const list = ring.map((v) => ({ v, a: (Math.atan2(0.004 - b.p[v * 3 + 2], b.p[v * 3] - cx) + TAU) % TAU })).sort((x, y) => x.a - y.a); list.push({ v: list[0].v, a: list[0].a + TAU });
    let prevA = list.map((x) => x.a); let h0 = 0.8;
    let prev = list.map((x) => { const n = b.again(x.v); b.uv[n * 2] = x.a * LIMB; b.uv[n * 2 + 1] = HIPS_LOW; return n; }); let first = true;
    for (const part of parts) {
      if (part.to >= h0) continue;
      if (!first) b.crease();
      spread(h0, part.to, part.plain ? (h) => gap(h) * 3 : gap, b.low || part.plain ? null : b.fine ? [0.49] : [0.505, 0.475]).forEach((h, r) => {
        const cuff = part.cuff ? part.cuff * smooth(0.82, 0.45, h) : 0;
        const knee = gauss(h - 0.49, 0.07); const foot = part.close && part.to < 0.1 ? gauss(h - 0.085, 0.05) : 0; const seat = smooth(0.72, 0.82, h);
        const row = angles.map((a) => {
          const ax = Math.abs(Math.cos(a)); const press = front ? 0.006 * gauss(ax, 0.16) * smooth(0.8, 0.6, h) * (1 - foot) : 0;
          const p = f.leg3(s, h, a, part.off + press + bunch(h, a, part.off * (0.16 + 0.3 * knee + 0.75 * foot)), cuff);
          if (foot && Math.sin(a) > 0) p[2] -= 0.012 * smooth(0.12, 0.05, h) * Math.sin(a);      // rests on the shoe
          const inner = Math.sign(Math.cos(a)) === -s ? smooth(0.55, 0.85, h) * 0.35 * ax : 0; const lip = r === 0 && !first ? 0.3 : 0;
          return b.vertex(p, part.mat, f.legWeights(s, h), a * LIMB, h - pull(part.mat, LIMB * (1 + Math.cos(a) * s), 0.35 * seat), 1 - inner - lip, 0.5, 0.05 + 0.85 * Math.max(0.75 * knee, foot, 0.55 * seat * (0.4 + 0.6 * ax)));
        });
        if (r === 0 && first) b.zip(row, angles, prev, prevA); else if (r > 0) b.strip(row, prev, false); else b.strip(row.map((v) => b.again(v, parts[parts.indexOf(part) - 1].mat, 0.35)), prev.map((v) => b.again(v, null, 0.4)), false);
        prev = row; prevA = angles;
      });
      if (part.close) {                                        // trouser leg: turn the edge in
        b.crease();
        const edge = prev.map((v) => b.again(v, null, 0.85)); const inn = angles.map((a) => b.vertex(f.leg3(s, part.to + 0.014, a, 0.001, 0), part.mat, f.legWeights(s, part.to), 0, 0, 0.25));
        b.strip(inn, edge, false);
      }
      h0 = part.to; first = false;
    }
  }
}

/**
 * A loose shell round the trunk and the legs: skirt, dress, open jacket, apron, towel round the hips.
 * @param {object} o
 * @param {number} o.top, o.bottom reference heights @param {object} o.mat
 * @param {number} o.off distance from the skin @param {number} [o.flare] extra radius at the hem
 * @param {number[]|function} [o.span] first and last column angle in degrees (0 right, 90 front), or a function of
 *   the height that gives them; default closed
 * @param {number} [o.legs] how much the lower part follows the thighs, 0…1
 * @param {function} [o.notch] upper edge as a height per angle @param {number} [o.crease] depth of the folds that run across: cloth that hangs has next to none
 */
export function shell(b, f, { top, bottom, mat, off, flare = 0, drape = 0.6, span = null, legs = 0.9, rows = 8, cols = 24, folds = 0, waves = 9, notch = null, inside = true, lift = 0, crease = 0.06 }) {
  if (b.low) inside = false;
  cols = Math.max(6, Math.round(cols * b.res.shell)); rows = Math.max(2, Math.round(rows * (b.low ? 0.6 : b.fine ? 1.4 : 1)));
  b.crease();
  const spanAt = typeof span === 'function' ? span : () => span; const wide = span ? spanAt(top) : null;
  const n = span ? (typeof span === 'function' ? cols : Math.max(3, Math.round(cols * (wide[1] - wide[0]) / 360))) : cols;
  if (n < waves * 2.2 && !span) waves = Math.max(3, Math.floor(n / 3));     // as many as the columns can show
  const point = (h, a) => hangPoint(f, h, a, off + lift, drape, flare, top, bottom);
  const weight = (h, x) => hangWeight(f, h, x, legs);
  let prev = null; let prevIn = null;
  const list = []; const wave = (a) => 0.5 + 0.34 * Math.sin(a * waves + 0.7) + 0.16 * Math.sin(a * (waves - 2) * 1.0 + 2.1);
  for (let r = 0; r <= rows; r++) {
    const row = []; const back = [];
    for (let i = 0; i <= n; i++) {
      let h = lerp(top, bottom, r / rows);
      const q = span ? spanAt(h) : null;
      const a = (span ? lerp(q[0], q[1], i / n) : i * 360 / n) * DEG;
      if (notch) h = Math.min(h, notch(a) - (top - h) * 0.4);
      const p = point(h, a); const down = smooth(top, bottom, h);
      if (folds) {
        const k = -folds * down * wave(a);
        const l = Math.hypot(p[0], p[2]) || 1; p[0] += p[0] / l * k; p[2] += p[2] / l * k;
      }
      const shade = folds ? 1 - 0.3 * down * wave(a) : 1;
      row.push(b.vertex(p, mat, weight(h, p[0]), a * AROUND, h, shade, 0.35 + 0.65 * down, crease));
      if (inside) back.push(p);
    }
    if (prev) b.strip(row, prev, false);
    prev = row; list.push(back);
  }
  if (!inside) return;
  // The inner face, a little nearer to the body and darker, joined to the outer one at the hem.
  const hem = prev; b.crease();
  for (let r = Math.max(0, Math.floor(rows * (span ? 0 : 0.6))); r <= rows; r++) {
    const h = lerp(top, bottom, r / rows);
    const row = list[r].map((p, i) => b.vertex([p[0] * 0.975, p[1] + (r === rows ? 0.003 : 0), p[2] * 0.975], mat, weight(h, p[0]), i * 0.05, h, 0.4));
    if (prevIn) b.strip(prevIn, row, false);
    prevIn = row;
  }
  b.crease();
  b.strip(prevIn.map((v) => b.again(v, null, 0.55)), hem.map((v) => b.again(v)), false);
}

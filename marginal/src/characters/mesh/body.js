/**
 * Trunk, arms, legs, hands and feet of a person, dressed. Three-free.
 *
 * The body is one connected surface: the trunk is a grid of 16 columns, each arm grows out of a hole of
 * 12 vertices in its side and each leg out of half of its lower edge. Clothes are not a second
 * skin but intervals of the same rows with an offset and a material of their own; at the edge of a
 * garment the surface steps down to the next layer (a hem). Nothing hidden is modelled.
 * Hanging things — skirts, open jackets, aprons — are shells of their own (`shell`).
 *
 * Heights and radii are those of the 1.75 m reference body; `Frame` maps them to the person.
 */
import { B, rotate } from '../skeleton.js';
import { clamp, curve, lerp, smooth } from './builder.js';

const COLS = 16;
const ANGLE = Array.from({ length: COLS }, (_, i) => i * Math.PI / 8);   // 0 right, π/2 front
const UNDERARM = 1.3; const MIDARM = 1.385; const SHOULDER = 1.452;

// height: half width, depth to the front, depth to the back, centre z
const TRUNK = curve([
  [0.86, 0.163, 0.088, 0.118, 0.004], [0.91, 0.17, 0.092, 0.128, 0.004], [0.96, 0.167, 0.095, 0.118, 0.004], [1.02, 0.152, 0.096, 0.095, 0.006],
  [1.08, 0.139, 0.094, 0.082, 0.008], [1.14, 0.141, 0.098, 0.084, 0.01], [1.21, 0.154, 0.107, 0.094, 0.012], [1.28, 0.168, 0.114, 0.104, 0.014],
  [1.34, 0.17, 0.111, 0.108, 0.014], [1.4, 0.16, 0.096, 0.104, 0.014], [1.452, 0.122, 0.07, 0.088, 0.016], [1.48, 0.075, 0.056, 0.068, 0.014],
  [1.51, 0.056, 0.054, 0.056, 0.01], [1.56, 0.052, 0.054, 0.053, 0.004],
]);
const LEG = curve([
  [0.045, 0.031, 0.04, 0.04], [0.08, 0.031, 0.038, 0.039], [0.12, 0.031, 0.035, 0.037], [0.18, 0.034, 0.036, 0.04], [0.28, 0.046, 0.042, 0.056], [0.36, 0.053, 0.045, 0.066],
  [0.43, 0.05, 0.048, 0.057], [0.49, 0.053, 0.058, 0.047], [0.56, 0.058, 0.062, 0.054], [0.66, 0.071, 0.072, 0.07], [0.76, 0.081, 0.082, 0.084], [0.85, 0.086, 0.088, 0.1],
]);
// distance from the shoulder joint: radius outwards and inwards, radius to front and back
const ARM = curve([[0, 0.034, 0.05], [0.045, 0.039, 0.052], [0.09, 0.0455, 0.051], [0.14, 0.0455, 0.048], [0.2, 0.041, 0.043], [0.275, 0.038, 0.041], [0.33, 0.039, 0.044], [0.4, 0.033, 0.037], [0.47, 0.025, 0.03], [0.52, 0.021, 0.028]]);
const ARM_ROWS = [0.045, 0.09, 0.14, 0.195, 0.235, 0.262, 0.288, 0.315, 0.36, 0.42, 0.475, 0.518];
const LEG_ROWS = [0.8, 0.74, 0.665, 0.59, 0.545, 0.515, 0.49, 0.465, 0.435, 0.37, 0.29, 0.2, 0.125, 0.085];
const TRUNK_ROWS = [0.865, 0.905, 0.95, 1.0, 1.05, 1.1, 1.16, 1.225, UNDERARM, MIDARM, SHOULDER];
const ARM_LENGTH = 0.52;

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
  }

  /** Reference height to this person. */
  y(h) { return h < 0.95 ? h * this.leg : this.hipY + (h - 0.95) * this.body; }

  /** Point on the trunk at reference height `h`, column angle `a`, `off` metres outside the skin. */
  trunk(h, a, off = 0, drape = 0) {
    const [rx, f, b, zc] = TRUNK(h);
    const g = 1 + (this.girth - 1) * 0.9;
    const wide = lerp(this.hipX, this.shoulderX, smooth(1.0, 1.3, h));
    const waist = 1 + (this.waist - 1) * Math.exp(-(((h - 1.09) / 0.085) ** 2));
    const c = Math.cos(a); const s = Math.sin(a);
    const neck = smooth(1.45, 1.5, h);
    let x = rx * wide * lerp(g, 1 + (this.girth - 1) * 0.4, neck) * waist;
    let z = (s > 0 ? f : b) * this.body * lerp(g, 1 + (this.girth - 1) * 0.4, neck) * (s > 0 ? lerp(1, waist, 0.4) : 1);
    if (s > 0) {
      z += this.belly * 0.085 * Math.exp(-(((h - 1.07) / 0.1) ** 2)) * s ** 0.7;
      x += this.belly * 0.03 * Math.exp(-(((h - 1.06) / 0.1) ** 2));
      const side = Math.exp(-(((Math.abs(c) - 0.42) / 0.27) ** 2));
      z += this.bust * 0.042 * side * Math.exp(-(((h - 1.27) / (h > 1.27 ? 0.075 : 0.042)) ** 2)) * s;
      z += this.muscle * 0.012 * side * Math.exp(-(((h - 1.33) / 0.05) ** 2));
    } else {
      z += (this.female ? 0.02 : 0.012) * Math.exp(-(((Math.abs(c) - 0.45) / 0.3) ** 2)) * Math.exp(-(((h - 0.9) / 0.05) ** 2)) * -s;
      z -= 0.012 * Math.exp(-(((Math.abs(c)) / 0.2) ** 2)) * smooth(1.05, 1.15, h) * (1 - smooth(1.38, 1.44, h));   // spine
    }
    if (drape > 0) {                                          // cloth hangs from the widest place above
      const [wx, wf, wb] = TRUNK(h < 1.28 ? 1.28 : h);
      const k = drape * smooth(1.3, 1.2, h);
      x = Math.max(x, lerp(x, wx * wide * g, k));
      z = Math.max(z, lerp(z, (s > 0 ? wf + this.bust * 0.03 * Math.abs(s) : wb) * this.body * g, k * 0.85));
    }
    x += off; z += off;
    const e = 2 / 2.35;
    return [Math.sign(c) * Math.abs(c) ** e * x, this.y(h), zc * this.body - Math.sign(s) * Math.abs(s) ** e * z];
  }

  trunkWeights(h, x, side) {
    const w = [];
    const hips = 1 - smooth(0.98, 1.1, h); const chest = smooth(1.14, 1.27, h); const neck = smooth(1.44, 1.5, h); const head = smooth(1.5, 1.57, h) * 0.85;
    const spine = Math.max(0, 1 - hips - chest);
    const ax = Math.abs(x); const s = x < 0 ? 'L' : 'R';
    const up = smooth(1.26, 1.42, h) * (1 - neck);
    const clav = up * smooth(0.045, 0.13, ax) * 0.75;
    const arm = up * smooth(0.115, 0.2, ax) * 0.45;
    const thigh = (1 - smooth(0.84, 1.0, h)) * 0.55 * smooth(0, 0.05, ax);
    let c = chest * (1 - neck);
    c *= 1 - Math.min(1, clav + arm);
    w.push(B.hips, hips * (1 - thigh), B.spine, spine, B.chest, c, B.neck, neck * (1 - head), B.head, neck * head);
    const list = [...w, B['clav' + s], clav * chest, B['arm' + s], arm * chest, B['thigh' + s], thigh * hips];
    return list;
  }

  /** Point on the arm of side `s` (±1), `d` reference metres from the shoulder, angle `a` (0 outside, π/2 front). */
  arm3(s, d, a, off = 0, min = 0) {
    const n = s < 0 ? 'L' : 'R';
    const bone = B['arm' + n];
    const [ro, rf] = ARM(d);
    const g = (0.72 + 0.28 * this.girth + 0.12 * this.muscle * smooth(0.45, 0.1, d)) * (this.female ? 0.9 : 1) * lerp(1, this.girth, smooth(0.4, 0.05, d) * 0.6);
    const ro2 = Math.max(ro * g + off, min); const rf2 = Math.max(rf * g + off, min);
    const local = [s * Math.cos(a) * ro2, -d * this.arm, -Math.sin(a) * rf2];
    const o = [0, 0, 0];
    rotate(this.skel.bindQ, bone * 4, local[0], local[1], local[2], o);
    const p = bone * 3;
    return [o[0] + this.skel.bindP[p], o[1] + this.skel.bindP[p + 1], o[2] + this.skel.bindP[p + 2]];
  }

  armWeights(s, d) {
    const n = s < 0 ? 'L' : 'R';
    const top = (1 - smooth(-0.02, 0.1, d)) * 0.62; const fore = smooth(0.225, 0.325, d); const hand = smooth(0.49, 0.535, d) * 0.6;
    return [B['clav' + n], top * 0.75, B.chest, top * 0.25, B['arm' + n], (1 - top) * (1 - fore), B['fore' + n], fore * (1 - hand), B['hand' + n], fore * hand];
  }

  /** Point on the leg: reference height `h`, angle `a` as on the trunk. */
  leg3(s, h, a, off = 0, min = 0) {
    const [r, f, b] = LEG(h);
    const g = lerp(1, this.girth, smooth(0.1, 0.7, h) * 0.85) * (this.female ? lerp(0.95, 1.05, smooth(0.4, 0.8, h)) : 1);
    const c = Math.cos(a); const n = Math.sin(a);
    const x = Math.max(r * g + off, min); const z = Math.max((n > 0 ? f : b) * g + off, min);
    const cx = lerp(0.09 * this.hipX, 0.092 * this.hipX * this.leg ** 0, 0.5);
    // The inner side of the thigh ends at the middle of the body.
    let px = c * x;
    if (Math.sign(c) === -s) px = -s * Math.min(Math.abs(px), cx - 0.004 + Math.max(0, 0.6 - h) * 0.02);
    return [s * cx + px, h * this.leg, 0.004 - n * z];
  }

  legWeights(s, h, inner = 0) {
    const n = s < 0 ? 'L' : 'R'; const o = s < 0 ? 'R' : 'L';
    const hip = smooth(0.74, 0.9, h) * 0.42; const shin = 1 - smooth(0.435, 0.545, h); const foot = (1 - smooth(0.05, 0.12, h)) * 0.55;
    return [B.hips, hip * (1 + inner), B['thigh' + n], (1 - hip) * (1 - shin), B['thigh' + o], 0, B['shin' + n], shin * (1 - foot), B['foot' + n], foot];
  }
}

/** Rows of an interval: its ends and the standard rows well inside. */
function between(rows, a, b, gap) {
  const up = a < b;
  const inner = rows.filter((r) => (up ? r > a + gap && r < b - gap : r < a - gap && r > b + gap));
  return [a, ...inner.sort((x, y) => (up ? x - y : y - x)), b];
}

const wrinkle = (h, a, amount) => amount * (Math.sin(h * 61 + a * 3) * 0.6 + Math.sin(h * 37 - a * 5 + 1.3) * 0.4);

/**
 * Trunk, neck, arms to the wrist and legs to the ankle.
 * @param {import('./builder.js').Builder} b
 * @param {Frame} f
 * @param {object} o
 * @param {object[]} o.trunk intervals from the hips up: `{ to, mat, off, drape, edge(angle) }`; `to` in reference
 *   metres. From the first one with an `edge` (its upper edge as a height per angle, the neckline) the
 *   intervals follow one another by their edges; the last reaches the top of the neck.
 * @param {object[]} o.arms intervals from the shoulder: `{ to, mat, off, cuff }`, `to` as a share of the arm
 * @param {object[]} o.legs intervals from the crotch down: `{ to, mat, off, cuff }`, `to` in reference height
 */
export function buildBody(b, f, { trunk, arms, legs }) {
  const ARMS = b.low ? ARM_ROWS.filter((_, i) => ![1, 3, 5, 8].includes(i)) : ARM_ROWS;
  const LEGS = b.low ? LEG_ROWS.filter((_, i) => ![2, 3, 5, 7, 8, 11].includes(i)) : LEG_ROWS;
  const TRUNKS = b.low ? TRUNK_ROWS.filter((_, i) => ![1, 4, 6].includes(i)) : TRUNK_ROWS;
  b.crease();
  // --- trunk
  const TOP = 1.555;
  let from = TRUNK_ROWS[0]; let last = null; const hole = {}; let bottom = null;
  const cut = trunk.findIndex((t) => t.edge);                 // first interval with a shaped upper edge
  const cutAt = (a) => (cut < 0 ? 9 : trunk[cut].edge(a));
  trunk.forEach((part, n) => {
    const to = Math.min(part.to ?? TOP, TOP);
    const above = cut >= 0 && n > cut;
    const lower = above ? trunk[n - 1].edge : null; const upper = part.edge || (() => TOP);
    const rows = above ? (n === trunk.length - 1 ? [0, 0.35, 0.7, 1] : [0, 1]) : between(TRUNKS, from, part.edge ? 1.5 : to, 0.012);
    const made = [];
    rows.forEach((h0, r) => {
      const row = [];
      for (let i = 0; i < COLS; i++) {
        const a = ANGLE[i];
        let h = h0;
        if (above) h = lerp(lower(a), Math.max(lower(a) + 0.002, upper(a)), h0);
        else if (n === cut && r === rows.length - 1) h = cutAt(a);
        else if (cut >= 0) h = Math.min(h, cutAt(a) - 0.014 - 0.5 * Math.max(0, SHOULDER - h));
        const off = part.off * (1 - smooth(1.42, 1.5, h) * 0.5);
        const p = f.trunk(h, a, off + wrinkle(h, a, part.off * 0.12 * (part.drape || 0)), part.drape || 0);
        const under = Math.exp(-(((h - 1.31) / 0.05) ** 2)) * Math.max(0, Math.abs(Math.cos(a)) - 0.55) * 0.7;
        const chin = smooth(1.49, 1.56, h) * 0.3;
        const low = n > 0 && r === 0 ? 0.18 : 0;
        const at = f.trunk(h, a);                               // weights from the skin, so that layers move together
        row.push(b.vertex(p, part.mat, f.trunkWeights(h, at[0] / f.shoulderX), a * 0.16, h, 1 - under - chin - low));
      }
      row.h = h0;
      made.push(row);
    });
    for (let r = 0; r < made.length - 1; r++) {
      const isHole = !above && made[r].h >= UNDERARM - 1e-6 && made[r + 1].h <= SHOULDER + 1e-6;
      b.strip(made[r], made[r + 1], true, isHole ? (i) => i >= 14 || i <= 1 || (i >= 6 && i <= 9) : null);
    }
    if (!above) {
      for (const row of made) {
        if (Math.abs(row.h - UNDERARM) < 1e-6) hole.u = row;
        if (Math.abs(row.h - MIDARM) < 1e-6) hole.m = row;
        if (Math.abs(row.h - SHOULDER) < 1e-6) { hole.t = row; hole.mat = part.mat; }
      }
    }
    if (last) b.strip(last, made[0]);
    else bottom = made[0];
    last = made[made.length - 1];
    from = to;
  });

  // --- arms
  for (const s of [1, -1]) {
    const col = (i) => (s > 0 ? (i + 16) % 16 : (8 - i + 16) % 16);
    const ring = [[0, 't'], [1, 't'], [2, 't'], [2, 'm'], [2, 'u'], [1, 'u'], [0, 'u'], [-1, 'u'], [-2, 'u'], [-2, 'm'], [-2, 't'], [-1, 't']];
    let prev = ring.map(([i, r]) => hole[r][col(i)]);
    const weightsAt = (r, v) => f.trunkWeights(r === 't' ? SHOULDER : r === 'm' ? MIDARM : UNDERARM, (b.p[v * 3] - Math.sign(b.p[v * 3]) * 0.012) / f.shoulderX);
    let first = true; let d0 = ARM_ROWS[0];
    for (const part of arms) {
      const to = part.to * ARM_LENGTH;
      if (first && part.mat !== hole.mat) {   // armhole
        const lip = prev.map((v, k) => b.vertex([b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2]], part.mat, weightsAt(ring[k][1], v), 0, 0, 0.8));
        prev = prev.map((v, k) => {
          const p = [b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2]];
          const c = f.arm3(s, 0.02, k * Math.PI / 6, part.off - 0.004);
          return b.vertex(p.map((x, j) => lerp(x, c[j], 0.4)), part.mat, f.armWeights(s, 0.0), 0, 0, 0.75);
        });
        connect(b, lip, prev, s);
      }
      if (first && part.mat.pattern && part.mat === hole.mat) {  // the pattern starts anew at the sleeve
        prev = prev.map((v, k) => b.vertex([b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2]], part.mat, weightsAt(ring[k][1], v), k * 0.026, 0));
      }
      const rows = between(ARMS, d0, to, 0.012);
      rows.forEach((d, r) => {
        const cuff = part.cuff ? part.cuff * smooth(0.0, 0.12, d) : 0;
        const row = [];
        for (let k = 0; k < 12; k++) {
          const a = k * Math.PI / 6;
          const p = f.arm3(s, d, a, part.off + wrinkle(d * 1.5, a, part.off * 0.22), cuff);
          const inner = Math.max(0, -Math.cos(a)) * (1 - smooth(0.02, 0.16, d)) * 0.35;
          const lip = r === 0 && !first ? 0.22 : 0;
          row.push(b.vertex(p, part.mat, f.armWeights(s, d), k * 0.026, -d, 1 - inner - lip));
        }
        connect(b, prev, row, s);
        prev = row;
      });
      first = false; d0 = to;
    }
  }

  // --- legs
  const crotch = [];
  const under = trunk[0];
  for (const t of [0.25, 0.5, 0.75]) {                         // from the front to the back
    const z = lerp(b.p[bottom[4] * 3 + 2], b.p[bottom[12] * 3 + 2], t);
    crotch.push(b.vertex([0, f.y(0.835), z], under.mat, [B.hips, 0.8, B.thighL, 0.1, B.thighR, 0.1], 0, 0.8, 0.6));
  }
  for (const s of [1, -1]) {
    const cols = s > 0 ? [12, 13, 14, 15, 0, 1, 2, 3, 4] : [4, 5, 6, 7, 8, 9, 10, 11, 12];
    const angles = [...cols.map((i) => ANGLE[i]), ...(s > 0 ? [135, 180, 225] : [315, 0, 45]).map((d) => d * Math.PI / 180)];
    let prev = [...cols.map((i) => bottom[i]), ...(s > 0 ? crotch : [...crotch].reverse())];
    let h0 = LEG_ROWS[0]; let first = true;
    for (const part of legs) {
      if (part.to >= h0) continue;
      const rows = between(LEGS, h0, part.to, 0.014);
      rows.forEach((h, r) => {
        const cuff = part.cuff ? part.cuff * smooth(0.8, 0.45, h) : 0;
        const row = angles.map((a, k) => {
          const p = f.leg3(s, h, a, part.off + wrinkle(h, a, part.off * (h < 0.55 ? 0.3 : 0.12)), cuff);
          const inner = k > 8 ? (smooth(0.55, 0.85, h)) * 0.35 : 0;
          const lip = r === 0 && !first ? 0.25 : 0;
          return b.vertex(p, part.mat, f.legWeights(s, h), a * 0.08, h, 1 - inner - lip);
        });
        b.strip(row, prev);
        prev = row;
      });
      if (part.close) {                                       // trouser leg: turn the edge in
        const row = angles.map((a) => b.vertex(f.leg3(s, part.to + 0.012, a, 0.002, 0), part.mat, f.legWeights(s, part.to), 0, 0, 0.35));
        b.strip(row, prev);
      }
      h0 = part.to; first = false;
    }
  }
}

/** Join arm rows; those of the left arm run the other way round. */
function connect(b, above, below, s) {
  if (s > 0) b.strip(below, above); else b.strip([...below].reverse(), [...above].reverse());
}

/** Hand with a mitten of fingers and a thumb. */
export function buildHand(b, f, s, mat, { rows = b.low ? 4 : 6 } = {}) {
  const n = s < 0 ? 'L' : 'R';
  const hand = B['hand' + n]; const fing = B['fing' + n];
  const k = f.arm * (f.female ? 0.84 : 0.93);
  const P = f.skel.bindP; const Q = f.skel.bindQ;
  const at = (x, y, z) => {                                   // x: towards the back of the hand
    const o = rotate(Q, hand * 4, s * x * k, y * k, z * k, [0, 0, 0]);
    return [o[0] + P[hand * 3], o[1] + P[hand * 3 + 1], o[2] + P[hand * 3 + 2]];
  };
  // down the hand: half width front to back, half thickness, centre z, centre x
  const T = [[0, 0.028, 0.021, 0, 0], [0.028, 0.034, 0.019, -0.001, 0], [0.062, 0.041, 0.016, 0, 0.001], [0.092, 0.0405, 0.0145, 0.001, 0.002], [0.128, 0.037, 0.0125, 0.002, 0.001], [0.162, 0.033, 0.011, 0.002, -0.001], [0.182, 0.024, 0.008, 0.001, -0.003]];
  b.crease();
  let prev = null;
  for (const [y, w, t, cz, cx] of rows < 6 ? T.filter((_, i) => i % 2 === 0) : T) {
    const row = [];
    const wf = smooth(0.078, 0.108, y);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const p = at(cx + Math.cos(a) * t * (i % 2 ? 1.25 : 1), -y, cz - Math.sin(a) * w * (i % 2 ? 1.2 : 1));
      row.push(b.vertex(p, mat, y < 0.01 ? [B['fore' + n], 0.4, hand, 0.6] : [hand, 1 - wf, fing, wf], 0, 0, 1 - 0.12 * wf * (i % 2 ? 1 : 0)));
    }
    if (prev) connect(b, prev, row, s);
    prev = row;
  }
  b.cap(s > 0 ? prev : [...prev].reverse(), at(-0.003, -0.19, 0.001), mat, [fing, 1], false);
  // thumb
  b.crease();
  prev = null;
  const thumb = b.low ? [[0.004, -0.022, -0.026, 0.0125], [-0.015, -0.08, -0.06, 0.0105]] : [[0.004, -0.022, -0.026, 0.0125], [-0.008, -0.052, -0.05, 0.0125], [-0.015, -0.08, -0.06, 0.0105], [-0.019, -0.1, -0.062, 0.006]];
  for (const [x, y, z, r] of thumb) {
    const row = [];
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; row.push(b.vertex(at(x + Math.cos(a) * r, y - 0.25 * Math.sin(a) * r, z - Math.sin(a) * r * 0.85), mat, [hand, 1])); }
    if (prev) connect(b, prev, row, s);
    prev = row;
  }
  b.cap(s > 0 ? prev : [...prev].reverse(), at(-0.02, -0.107, -0.061), mat, [hand, 1], false);
}

// along the foot (z, forward negative): half width, height of the upper
const SHOES = {
  sneaker: { rows: [[0.066, 0.02, 0.05], [0.052, 0.034, 0.088], [0.015, 0.037, 0.105], [-0.035, 0.038, 0.098], [-0.08, 0.044, 0.07], [-0.125, 0.048, 0.054], [-0.165, 0.043, 0.046], [-0.19, 0.027, 0.036]], sole: 0.022 },
  shoe: { rows: [[0.064, 0.02, 0.048], [0.05, 0.032, 0.078], [0.012, 0.034, 0.09], [-0.035, 0.034, 0.085], [-0.08, 0.041, 0.06], [-0.13, 0.045, 0.047], [-0.172, 0.038, 0.04], [-0.198, 0.022, 0.031]], sole: 0.014 },
  boot: { rows: [[0.07, 0.024, 0.09], [0.054, 0.04, 0.16], [0.012, 0.044, 0.17], [-0.035, 0.043, 0.13], [-0.08, 0.046, 0.082], [-0.125, 0.05, 0.064], [-0.165, 0.046, 0.057], [-0.193, 0.03, 0.046]], sole: 0.028 },
  bare: { rows: [[0.056, 0.018, 0.045], [0.044, 0.029, 0.08], [0.01, 0.031, 0.09], [-0.035, 0.034, 0.076], [-0.085, 0.041, 0.05], [-0.135, 0.046, 0.034], [-0.172, 0.043, 0.026], [-0.192, 0.028, 0.02]], sole: 0 },
};

/** Foot with its shoe. `shoe`: `{ kind, color, sole }`. */
export function buildFoot(b, f, s, shoe, skin) {
  const n = s < 0 ? 'L' : 'R';
  const foot = B['foot' + n]; const toe = B['toe' + n];
  const open = shoe.kind === 'sandal' || shoe.kind === 'flipflop' || shoe.kind === 'bare';
  const S = SHOES[open ? 'bare' : shoe.kind] || SHOES.shoe;
  const k = f.leg * (f.female ? 0.93 : 1);
  const o = foot * 3; const P = f.skel.bindP;
  const lift = open && shoe.kind !== 'bare' ? 0.014 : 0;
  const upper = open ? skin : shoe.mat; const sole = shoe.soleMat || upper;
  const at = (x, y, z) => [P[o] + (x + s * -0.004 * smooth(0.02, -0.2, z)) * k, y * k, P[o + 2] + z * k];
  const w = (z) => { const t = smooth(-0.115, -0.155, z); return [foot, 1 - t, toe, t]; };
  b.crease();
  const ring = (z, hw, top, bottom, mat, low, y0 = 0) => {
    const row = [];
    for (let i = 0; i < 8; i++) {                              // from the right over the top to the left, then below
      const a = i < 6 ? i * Math.PI / 5 : 0;
      let x; let y;
      if (i < 6) { x = Math.cos(a) * hw * (1 - 0.15 * Math.sin(a)); y = lerp(bottom, top, Math.sin(a) ** 0.85); } else { x = (i === 6 ? -0.8 : 0.8) * hw; y = y0; }
      if (i === 0 || i === 5) y = Math.max(bottom, 0.012);
      row.push(b.vertex(at(x, y, z), i < 6 ? mat : low, w(z), x, z, i >= 6 ? 0.6 : 1));
    }
    return row;
  };
  const shape = b.low ? S.rows.filter((_, i) => i !== 1 && i !== 3 && i !== 5) : S.rows;
  const rows = shape.map(([z, hw, top]) => ring(z, hw, top + lift, S.sole + lift, upper, open ? skin : sole, lift));
  for (let i = 0; i < rows.length - 1; i++) b.strip(rows[i + 1], rows[i], true);
  const first = S.rows[0]; const end = S.rows[S.rows.length - 1];
  b.cap(rows[0], at(0, first[2] * 0.45 + lift, first[0] + 0.006), upper, [foot, 1], true);
  b.cap(rows[rows.length - 1], at(0, end[2] * 0.4 + lift, end[0] - 0.012), upper, [toe, 1], false);
  // Sole: a band round the lower edge.
  if ((S.sole && !b.low) || lift) {
    b.crease();
    const h = S.sole || 0.014; const e = S.sole ? 0.004 : 0.007;
    const outline = [];
    for (const [z, hw] of S.rows) outline.push([hw + e, z]);
    const loop = [[0, first[0] + 0.012], ...outline.map(([x, z]) => [-x, z]), [0, end[0] - 0.018], ...[...outline].reverse()];
    // anticlockwise from above: from the heel along the left side to the toes and back on the right
    const lowRow = loop.map(([x, z]) => b.vertex(at(x, 0, z), sole, w(z), x, z, 0.7));
    const up = loop.map(([x, z]) => b.vertex(at(x, h, z), sole, w(z), x, z));
    b.strip([...lowRow].reverse(), [...up].reverse());
    b.crease();
    const inner = loop.map(([x, z]) => b.vertex(at(x * (open ? 0.0 : 0.8), h + (open ? 0 : 0.002), z), sole, w(z), x, z));
    b.strip([...up].reverse().map((v) => b.vertex([b.p[v * 3], b.p[v * 3 + 1], b.p[v * 3 + 2]], sole, w(b.p[v * 3 + 2] / k), 0, 0, 0.9)), [...inner].reverse());
  }
  if (shoe.kind === 'sandal' || shoe.kind === 'flipflop') {
    const strap = (z0, z1, lift2) => {
      b.crease();
      const get = (z) => { let r = S.rows[0]; let q = S.rows[1]; for (let i = 0; i < S.rows.length - 1; i++) if (S.rows[i][0] >= z && S.rows[i + 1][0] <= z) { r = S.rows[i]; q = S.rows[i + 1]; } const t = clamp((z - r[0]) / (q[0] - r[0])); return [lerp(r[1], q[1], t), lerp(r[2], q[2], t)]; };
      const line = (z) => { const [hw, top] = get(z); const row = []; for (let i = 0; i <= 6; i++) { const a = i * Math.PI / 6; row.push(b.vertex(at(Math.cos(a) * (hw + 0.004), lerp(0.016, top + lift + lift2, Math.sin(a) ** 0.85), z), shoe.mat, w(z))); } return row; };
      b.strip(line(z1), line(z0), false);
    };
    if (shoe.kind === 'sandal') { strap(-0.1, -0.128, 0.004); strap(0.02, -0.005, 0.005); } else strap(-0.075, -0.115, 0.004);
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
 * @param {function} [o.notch] upper edge as a height per angle
 */
export function shell(b, f, { top, bottom, mat, off, flare = 0, drape = 0.6, span = null, legs = 0.9, rows = 8, cols = 20, folds = 0, notch = null, inside = true, lift = 0 }) {
  if (b.low) { inside = false; cols = Math.max(6, Math.round(cols * 0.65)); rows = Math.max(2, Math.round(rows * 0.6)); }
  b.crease();
  const spanAt = typeof span === 'function' ? span : () => span; const wide = span ? spanAt(top) : null;
  const n = span ? (typeof span === 'function' ? cols : Math.round(cols * (wide[1] - wide[0]) / 360)) : cols;
  const point = (h, a) => {
    if (h >= 0.87) return f.trunk(h, a, off + flare * clamp((top - h) / (top - bottom)) + lift, drape);
    const p = f.trunk(0.87, a, off + flare * clamp((top - h) / (top - bottom)) + lift, drape);
    const t = (0.87 - h) / 0.87;
    // Below the hips the cloth goes round both legs.
    const e = Math.max(0, 1 - Math.abs(Math.sin(a))) * 0.02 * t; p[2] -= Math.sin(a) * 0.022 * Math.min(1, t * 6);
    return [p[0] * (1 + 0.02 * t) + Math.sign(p[0]) * e, h * f.leg, p[2]];
  };
  const weight = (h, x, d) => {
    if (h > 1.0) return f.trunkWeights(h, x / f.shoulderX);
    const w = smooth(1.0, 0.74, h) * legs; const r = smooth(-0.1, 0.1, x);
    const low = smooth(0.56, 0.36, h) * 0.55;
    return [B.hips, 1 - w, B.thighR, w * r * (1 - low), B.thighL, w * (1 - r) * (1 - low), B.shinR, w * r * low, B.shinL, w * (1 - r) * low, 0, d * 0];
  };
  let prev = null; let prevIn = null;
  const list = [];
  for (let r = 0; r <= rows; r++) {
    const row = []; const back = [];
    for (let i = 0; i < (span ? n + 1 : n); i++) {
      let h = lerp(top, bottom, r / rows);
      const q = span ? spanAt(h) : null;
      const a = (span ? lerp(q[0], q[1], i / n) : i * 360 / n) * Math.PI / 180;
      if (notch) h = Math.min(h, notch(a) - (top - h) * 0.4);
      const p = point(h, a);
      if (folds) {
        const k = folds * smooth(top, bottom, h) ** 1 * (0.5 + 0.5 * Math.sin(a * 9 + 0.7)) * -1;
        const l = Math.hypot(p[0], p[2]) || 1; p[0] += p[0] / l * k; p[2] += p[2] / l * k;
      }
      const shade = folds ? 1 - 0.22 * smooth(top, bottom, h) * (0.5 + 0.5 * Math.sin(a * 9 + 0.7)) : 1;
      row.push(b.vertex(p, mat, weight(h, p[0], 0), a * 0.22, h, shade));
      if (inside) back.push(p);
    }
    if (prev) b.strip(row, prev, !span);
    prev = row; list.push(back);
  }
  if (!inside) return;
  // The inner face, a little nearer to the body and darker.
  b.crease();
  for (let r = Math.max(0, Math.floor(rows * (span ? 0 : 0.45))); r <= rows; r++) {
    const h = lerp(top, bottom, r / rows);
    const row = list[r].map((p, i) => b.vertex([p[0] * 0.985, p[1] + (r === rows ? 0.002 : 0), p[2] * 0.985], mat, weight(h, p[0], 0), i * 0.05, h, 0.45));
    if (prevIn) b.strip(prevIn, row, !span);
    prevIn = row;
  }
}

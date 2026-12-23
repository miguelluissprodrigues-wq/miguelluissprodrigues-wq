/**
 * Keeps lying, falling and rising people out of the ground, whatever their build. Three-free.
 *
 * The clips are authored for the reference body, whose hips lie about 12 cm above the ground. Here the real trunk is
 * measured against the ground plane and lifted onto it; arms and legs turn about shoulder and hip so that they still
 * reach down to the ground, or out of it. Skirts, aprons and rucksacks are not measured: they are pressed flat.
 */
import { Frame } from './mesh/body.js';
import { B, BALL, HEEL, BONE_COUNT, mul, rotate } from './skeleton.js';

const RAD = Math.PI / 180;
const HEIGHTS = [0.87, 0.92, 1.0, 1.08, 1.17, 1.27, 1.36, 1.44];
const COLUMNS = [55, 90, 125, 235, 270, 305];              // degrees: front and back, where a lying body rests
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const v = [0, 0, 0]; const e = [0, 0, 0]; const d = new Float32Array(4);

/** Limbs: the bone they turn about, their end, all their bones; `points` = [bone, x, y, z, radius] that touch the ground. */
const LIMBS = [];
for (const s of ['L', 'R']) {
  LIMBS.push({ arm: true, root: B['arm' + s], end: B['hand' + s], bones: ['arm', 'fore', 'hand', 'fing'].map((n) => B[n + s]),
    points: [[B['fore' + s], 0, 0, 0, 0.045], [B['hand' + s], 0, 0, 0, 0.032], [B['fing' + s], 0, 0, 0, 0.02], [B['fing' + s], 0, -0.08, 0, 0.012]] });
}
for (const s of ['L', 'R']) {
  LIMBS.push({ arm: false, root: B['thigh' + s], end: B['foot' + s], bones: ['thigh', 'shin', 'foot', 'toe'].map((n) => B[n + s]),
    points: [[B['shin' + s], 0, 0, 0, 0.06], [B['foot' + s], 0, 0, 0, 0.045], [B['foot' + s], ...HEEL, 0], [B['foot' + s], 0, -0.03, 0.07, 0], [B['foot' + s], ...BALL, 0], [B['toe' + s], 0, -0.02, -0.07, 0]] });
}

/** Points on the clothed trunk and the head, each in the frames of the bones that carry it. */
function support(person, skel) {
  const f = new Frame(person, skel); const first = [0]; const bone = []; const data = [];
  const put = (p, w) => {
    let sum = 0; for (let i = 0; i < w.length; i += 2) sum += w[i + 1];
    for (let i = 0; i < w.length; i += 2) {
      if (w[i + 1] < 0.02 * sum) continue;
      const b = w[i]; const o = b * 4; const c = [-skel.bindQ[o], -skel.bindQ[o + 1], -skel.bindQ[o + 2], skel.bindQ[o + 3]];
      rotate(c, 0, p[0] - skel.bindP[b * 3], p[1] - skel.bindP[b * 3 + 1], p[2] - skel.bindP[b * 3 + 2], v);
      bone.push(b); data.push(w[i + 1] / sum, v[0], v[1], v[2]);
    }
    first.push(bone.length);
  };
  const off = person.outfit.over ? 0.028 : 0.016;
  for (const h of HEIGHTS) for (const a of COLUMNS) { const p = f.trunk(h, a * RAD, off, 0.6); put(p, f.trunkWeights(h, p[0] / f.shoulderX)); }
  const k = skel.headScale; const o = B.head * 3; const helmet = person.outfit.hat?.kind === 'helmet';
  const back = helmet ? 0.142 : person.hair.style === 'bun' ? 0.15 : 0.114; const side = helmet ? 0.12 : 0.085;
  for (const [x, y, z] of [[0, 0.085, back], [0, 0.05, helmet ? -0.142 : -0.118], [side, 0.06, 0], [-side, 0.06, 0], [side * 0.8, 0.06, -0.075], [-side * 0.8, 0.06, -0.075]]) {
    put([skel.bindP[o] + x * k, skel.bindP[o + 1] + y * k, skel.bindP[o + 2] + z * k], [B.head, 1]);
  }
  return { count: first.length - 1, first: Uint16Array.from(first), bone: Uint8Array.from(bone), data: Float32Array.from(data) };
}

export class Rest {
  constructor(person, skel) {
    this.person = person; this.skel = skel; this.points = null;
    /** Metres now applied: the lift of the body, and how far the end of each limb was lowered. */
    this.now = new Float32Array(5); this.from = new Float32Array(5); this.n = [0, 1, 0];
    this.limbs = 0; this.fromLimbs = 0;
    this.up = new Float32Array(BONE_COUNT * 3); this.at = new Float32Array(BONE_COUNT);
  }

  /** The pose shown now is the start of a fade. */
  hold() { this.from.set(this.now); this.fromLimbs = this.limbs; }

  /** After the clip has gone: let what `hold` kept die away. @param {number} k share that is left */
  fade(P, Q, k) {
    let any = false;
    this.limbs = this.fromLimbs * k;
    for (let i = 0; i < 5; i++) { this.now[i] = this.from[i] * k; if (Math.abs(this.now[i]) > 1e-5) any = true; }
    if (any) this._apply(P, Q);
  }

  clear() { this.now.fill(0); this.limbs = 0; }

  /**
   * @param {Float32Array} P positions @param {Float32Array} Q rotations of the bones, changed in place
   * @param {number[]|null} ground normal of the ground through the origin, or null: level
   * @param {number} own 0…1 how much this moment of the clip wants the limbs corrected
   * @param {number} k share that is left of the pose before, see `fade` @param {boolean} reach arms go down with the ground
   */
  solve(P, Q, ground, own, k, reach) {
    const limbs = this.limbs = Math.max(own, k * this.fromLimbs);
    const { n, up, at, now, skel } = this; const pt = this.points ||= support(this.person, skel);
    if (ground) { const l = Math.hypot(ground[0], ground[1], ground[2]) || 1; n[0] = ground[0] / l; n[1] = ground[1] / l; n[2] = ground[2] / l; } else { n[0] = 0; n[1] = 1; n[2] = 0; }
    for (let b = 0; b < B.eyes; b++) {                         // the normal as each bone sees it, the height of each joint
      const o = b * 4; const x = -Q[o]; const y = -Q[o + 1]; const z = -Q[o + 2]; const w = Q[o + 3];
      const tx = 2 * (y * n[2] - z * n[1]); const ty = 2 * (z * n[0] - x * n[2]); const tz = 2 * (x * n[1] - y * n[0]);
      up[b * 3] = n[0] + w * tx + y * tz - z * ty; up[b * 3 + 1] = n[1] + w * ty + z * tx - x * tz; up[b * 3 + 2] = n[2] + w * tz + x * ty - y * tx;
      at[b] = P[b * 3] * n[0] + P[b * 3 + 1] * n[1] + P[b * 3 + 2] * n[2];
    }
    let low = 0;
    for (let i = 0; i < pt.count; i++) {
      let h = 0;
      for (let j = pt.first[i]; j < pt.first[i + 1]; j++) { const b = pt.bone[j]; const o = j * 4; const s = pt.data; h += s[o] * (at[b] + up[b * 3] * s[o + 1] + up[b * 3 + 1] * s[o + 2] + up[b * 3 + 2] * s[o + 3]); }
      if (h < low) low = h;
    }
    const lift = -low; let sunk = 0;
    for (let i = 0; i < 4; i++) {
      const L = LIMBS[i]; const k = L.arm ? skel.armScale : skel.legScale; const thick = 0.7 + 0.3 * this.person.shape.girth;
      const r = L.root * 3; const t = L.end * 3;
      for (let j = 0; j < 3; j++) e[j] = P[t + j] - P[r + j];
      const len2 = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
      let drop = reach || !L.arm ? lift : 0;
      for (let j = 0; j < L.points.length; j++) {
        const p = L.points[j]; const b = p[0];
        const h = at[b] + (up[b * 3] * p[1] + up[b * 3 + 1] * p[2] + up[b * 3 + 2] * p[3]) * k + lift - p[4] * k * thick;
        const f = ((P[b * 3] - P[r]) * e[0] + (P[b * 3 + 1] - P[r + 1]) * e[1] + (P[b * 3 + 2] - P[r + 2]) * e[2]) / len2;
        drop = Math.min(drop, h / Math.min(1.5, Math.max(0.3, f)));
      }
      // A limb that hangs or stands straight down cannot swing up or down.
      const flat = Math.sqrt(Math.max(0, 1 - ((at[L.end] - at[L.root]) ** 2) / len2));
      now[1 + i] = drop * limbs * smooth(0.1, 0.45, flat);
    }
    now[0] = lift;
    this._apply(P, Q);
    for (let i = 0; i < 4; i++) {
      const L = LIMBS[i]; const k = L.arm ? skel.armScale : skel.legScale; const thick = 0.7 + 0.3 * this.person.shape.girth;
      for (let j = 0; j < L.points.length; j++) {
        const p = L.points[j]; const b = p[0]; rotate(Q, b * 4, p[1] * k, p[2] * k, p[3] * k, v);
        sunk = Math.max(sunk, p[4] * k * thick - (P[b * 3] + v[0]) * n[0] - (P[b * 3 + 1] + v[1]) * n[1] - (P[b * 3 + 2] + v[2]) * n[2]);
      }
    }
    sunk *= limbs;
    if (sunk > 0) { now[0] += sunk; this._lift(P, sunk); }
  }

  _lift(P, by) {
    const { n } = this;
    for (let b = 0; b < BONE_COUNT; b++) { P[b * 3] += n[0] * by; P[b * 3 + 1] += n[1] * by; P[b * 3 + 2] += n[2] * by; }
  }

  _apply(P, Q) {
    const { n, now } = this;
    this._lift(P, now[0]);
    for (let i = 0; i < 4; i++) {
      const drop = now[1 + i]; if (Math.abs(drop) < 1e-5) continue;
      const L = LIMBS[i]; const r = L.root * 3; const t = L.end * 3;
      for (let j = 0; j < 3; j++) e[j] = P[t + j] - P[r + j];
      const len = Math.hypot(e[0], e[1], e[2]); const up = e[0] * n[0] + e[1] * n[1] + e[2] * n[2];
      const side = Math.sqrt(Math.max(0, len * len - up * up)); if (side < 0.02 * len) continue;
      const most = Math.max(Math.abs(up), 0.97 * len); const to = Math.min(most, Math.max(-most, up - drop)); const k = Math.sqrt(len * len - to * to) / side;
      // Shortest turn from the old direction of the limb to the new one
      const x = (e[0] - up * n[0]) * k + to * n[0]; const y = (e[1] - up * n[1]) * k + to * n[1]; const z = (e[2] - up * n[2]) * k + to * n[2];
      d[0] = e[1] * z - e[2] * y; d[1] = e[2] * x - e[0] * z; d[2] = e[0] * y - e[1] * x; d[3] = len * len + e[0] * x + e[1] * y + e[2] * z;
      const m = 1 / Math.hypot(d[0], d[1], d[2], d[3]); for (let j = 0; j < 4; j++) d[j] *= m;
      for (let j = 0; j < L.bones.length; j++) {
        const b = L.bones[j]; const p = b * 3;
        rotate(d, 0, P[p] - P[r], P[p + 1] - P[r + 1], P[p + 2] - P[r + 2], v);
        P[p] = P[r] + v[0]; P[p + 1] = P[r + 1] + v[1]; P[p + 2] = P[r + 2] + v[2];
        mul(d, 0, Q, b * 4, Q, b * 4);
      }
    }
  }
}

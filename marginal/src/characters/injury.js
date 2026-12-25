/**
 * What has been done to a body: wounds on the skin and the clothes, an arm that hangs, a leg that gives way, a limb that is gone (GAME_DESIGN C10).
 * Three-free: places are kept in the bind pose of the person, where neither clip nor heading moves them. Drawing: `materials.js`; the pieces: `index.js`.
 */
import { Frame } from './mesh/body.js';
import { B, REFERENCE, buildSkeleton, rotate } from './skeleton.js';

export const WOUNDS = 4;                                       // one person shows, the latest
const DRY = 75;                                                // s until a wound is brown
const REF = buildSkeleton(REFERENCE);

/** Where a limb can come off: the joint, and every bone beyond it (the helper that rounds the joint stays with the body and closes the cut). `radius` of the cut in m; `next`: the bone the limb leads to. */
export const LIMBS = {};
for (const s of ['L', 'R']) {
  LIMBS['arm' + s] = { joint: 'arm' + s, from: 'clav' + s, bones: ['arm', 'fore', 'hand', 'fing', 'elbow', 'tip', 'thumb'].map((n) => n + s), radius: 0.062, next: 'fore' + s, end: 'hand' + s };
  LIMBS['fore' + s] = { joint: 'fore' + s, from: 'arm' + s, bones: ['fore', 'hand', 'fing', 'tip', 'thumb'].map((n) => n + s), radius: 0.05, next: 'hand' + s, end: 'hand' + s };
  LIMBS['thigh' + s] = { joint: 'thigh' + s, from: 'hips', bones: ['thigh', 'shin', 'foot', 'toe', 'knee'].map((n) => n + s), radius: 0.1, next: 'shin' + s, end: 'foot' + s };
  LIMBS['shin' + s] = { joint: 'shin' + s, from: 'thigh' + s, bones: ['shin', 'foot', 'toe'].map((n) => n + s), radius: 0.068, next: 'foot' + s, end: 'foot' + s };
}
for (const l of Object.values(LIMBS)) l.index = l.bones.map((n) => B[n]);

/** Bones that can be hit: [bone, its end, radius]. */
const PARTS = [['head', null, 0.09], ['hips', 'spine', 0.13], ['spine', 'chest', 0.125], ['chest', 'neck', 0.14],
  ...['L', 'R'].flatMap((s) => [['arm' + s, 'fore' + s, 0.047], ['fore' + s, 'hand' + s, 0.038], ['hand' + s, 'fing' + s, 0.03], ['thigh' + s, 'shin' + s, 0.08], ['shin' + s, 'foot' + s, 0.052]])];
/** What a hit may call the part it met. */
export const ZONES = { head: /^head/, torso: /^(hips|spine|chest)/, arm: /^(arm|fore|hand)/, leg: /^(thigh|shin)/ };

const v = [0, 0, 0]; const w = [0, 0, 0];
const inverse = (q, i, x, y, z, out) => { const c = [-q[i], -q[i + 1], -q[i + 2], q[i + 3]]; return rotate(c, 0, x, y, z, out); };

export class Injury {
  constructor(person, skel, anim) {
    this.person = person; this.skel = skel; this.anim = anim;
    /** `{ x, y, z (bind pose), rx, ry, rz (reference body), r, age, bone, cap }` */
    this.wounds = []; this.off = new Set(); this.version = 0;
  }

  /**
   * The bone nearest to a point in the frame of the person, in its present pose, and that point in the bind pose, on the skin.
   * @param {string|null} zone 'head' | 'torso' | 'arm' | 'leg'
   * @returns {{ bone: string, side: 'L'|'R'|null, x, y, z, rx, ry, rz }}
   */
  locate(x, y, z, zone = null) {
    const { P, Q } = this.anim; const { bindP, bindQ, headScale } = this.skel; let best = PARTS[1]; let least = Infinity; let along = 0;
    for (const part of PARTS) {
      if ((zone && ZONES[zone] && !ZONES[zone].test(part[0])) || this._gone(part[0])) continue;
      const a = B[part[0]] * 3; let dx; let dy; let dz;
      if (part[1]) { const b = B[part[1]] * 3; dx = P[b] - P[a]; dy = P[b + 1] - P[a + 1]; dz = P[b + 2] - P[a + 2]; } else { rotate(Q, B.head * 4, 0, 0.1 * headScale, 0, w); [dx, dy, dz] = w; }
      const t = part[1] ? Math.min(1, Math.max(0, ((x - P[a]) * dx + (y - P[a + 1]) * dy + (z - P[a + 2]) * dz) / (dx * dx + dy * dy + dz * dz))) : 0.8;
      const d = Math.hypot(x - P[a] - dx * t, y - P[a + 1] - dy * t, z - P[a + 2] - dz * t) - part[2];
      if (d < least) { least = d; best = part; along = t; }
    }
    const [name, end, radius] = best; const i = B[name]; const o = i * 4; const j = i * 3;
    inverse(Q, o, x - P[j], y - P[j + 1], z - P[j + 2], v);     // in the frame of the bone, which is that of the bind pose turned by bindQ
    if (name === 'head') { const l = Math.hypot(v[0], v[1] - 0.075, v[2]) || 1; const k = 0.094 * headScale / l; v[0] *= k; v[2] *= k; v[1] = 0.075 + (v[1] - 0.075) * k; }
    rotate(bindQ, o, v[0], v[1], v[2], w); for (let k = 0; k < 3; k++) w[k] += bindP[j + k];
    if (ZONES.torso.test(name)) this._onTrunk(w);
    else if (end) {                                            // out to the skin, round the bone
      const e = B[end] * 3; const l = Math.hypot(v[0], v[2]) || 1; const r = radius * (0.6 + 0.4 * this.person.shape.girth); const len = Math.hypot(bindP[e] - bindP[j], bindP[e + 1] - bindP[j + 1], bindP[e + 2] - bindP[j + 2]);
      rotate(bindQ, o, l < 0.004 ? 0 : v[0] / l * r, -len * along, l < 0.004 ? -r : v[2] / l * r, w); for (let k = 0; k < 3; k++) w[k] += bindP[j + k];
    }
    const s = this.skel.scale[i] || 1; const side = /[LR]$/.test(name) ? name.at(-1) : null;
    return { bone: name, side, x: w[0], y: w[1], z: w[2], rx: REF.bindP[j] + (w[0] - bindP[j]) / s, ry: REF.bindP[j + 1] + (w[1] - bindP[j + 1]) / s, rz: REF.bindP[j + 2] + (w[2] - bindP[j + 2]) / s };
  }

  _onTrunk(p) {
    const f = this.frame ||= new Frame(this.person, this.skel); const h = p[1] < 0.95 * f.leg ? p[1] / f.leg : 0.95 + (p[1] - f.hipY) / f.body;
    const q = f.trunk(Math.min(1.45, Math.max(0.87, h)), Math.atan2(-p[2] * 1.35, p[0]), 0.012, 0.4); p[0] = q[0]; p[1] = q[1]; p[2] = q[2];
  }

  _gone(name) { for (const l of this.off) if (LIMBS[l].bones.includes(name)) return true; return false; }

  add(at, radius, cap = null) {
    const own = { ...at, r: radius, age: 0, cap };
    if (this.wounds.length >= WOUNDS) { const i = this.wounds.findIndex((o) => !o.cap); this.wounds.splice(Math.max(0, i), 1); }
    this.wounds.push(own); this.version++;
    return own;
  }

  /** Time passes. @returns {boolean} whether it can be seen */
  age(dt) { let seen = false; for (const o of this.wounds) { if (o.age >= DRY) continue; const a = Math.floor(o.age); o.age += dt; if (Math.floor(o.age) !== a) seen = true; } return seen; }
  static dry(o) { return Math.min(0.99, Math.max(0, (o.age - 3) / (DRY - 3))); }

  /** @returns {boolean} false: it is off already */
  cut(name) {
    if (!LIMBS[name]) throw new Error('unknown limb: ' + name + ', use one of ' + Object.keys(LIMBS).join(' '));
    if (this.off.has(name) || this._gone(LIMBS[name].joint)) return false;
    this.off.add(name); this.version++;
    const j = B[LIMBS[name].joint]; const p = this.skel.bindP; const r = REF.bindP;
    this.add({ bone: LIMBS[name].from, side: name.at(-1), x: p[j * 3], y: p[j * 3 + 1], z: p[j * 3 + 2], rx: r[j * 3], ry: r[j * 3 + 1], rz: r[j * 3 + 2] }, LIMBS[name].radius * 1.3, name);
    return true;
  }
}
/** Which way a limb leads from its joint now, in the frame of the person, a unit vector: the normal of the cut on the body. */
export function cutAxis(P, limb, out) {
  const a = B[LIMBS[limb].joint] * 3; const b = B[LIMBS[limb].next] * 3; let x = P[b] - P[a]; let y = P[b + 1] - P[a + 1]; let z = P[b + 2] - P[a + 2]; const l = Math.hypot(x, y, z);
  if (l > 1e-6) { x /= l; y /= l; z /= l; } else { x = z = 0; y = -1; }
  out[0] = x; out[1] = y; out[2] = z; return out;
}
/** Is a hand of the side (0 left, 1 right) gone? @param {string[]|null} cuts */
export const handGone = (cuts, i) => !!cuts && (cuts.includes(i ? 'armR' : 'armL') || cuts.includes(i ? 'foreR' : 'foreL'));
/** Everything beyond a joint is drawn in the joint: what is left of the surface closes over it. */
export function collapse(skin, P, bones, joint) {
  const x = P[joint * 3]; const y = P[joint * 3 + 1]; const z = P[joint * 3 + 2];
  for (const b of bones) { const o = b * 12; for (let k = 0; k < 12; k++) skin[o + k] = 0; skin[o + 3] = x; skin[o + 7] = y; skin[o + 11] = z; }
}

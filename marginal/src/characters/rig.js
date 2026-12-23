/**
 * Animation rig: a pose is described by named control channels (angles in radians, distances in
 * metres of the 1.75 m reference body), solved into bone rotations and baked into tracks.
 * Three-free; runs once per clip.
 *
 * Channels. Pairs exist per side as `nameL` and `nameR`; `name` alone sets both sides alike:
 * sideways values count outwards on either side.
 *
 *   hipX hipY hipZ        hips relative to standing (clips with origin 'hip': to the origin)
 *   hipPitch hipYaw hipRoll   + forward, + to the left, + to the left
 *   bend twist side chest     trunk: + forward, + left, + left; `chest` bends the chest only
 *   nod look tilt         head: + down, + left, + left
 *   lid jaw eyeX eyeY     eyelids 0…1, mouth 0…1, gaze + left, + up
 * pairs
 *   shrug reach           shoulder up, forward
 *   swing out roll        upper arm forward, sideways, turned inwards
 *   elbow pron wrist dev grip   flexion, palm down, towards the palm, towards the thumb, fist 0…1
 *   ik hx hy hz px py pz  weight of a wrist target, the target, the direction of the elbow
 *   footX footY footZ     sole relative to standing (origin 'hip': height relative to the origin)
 *   footPitch footYaw footRoll toe knee   toes up, toes outwards, …, extra toe lift, knee outwards
 */
import {
  ANKLE, B, BALL, BONE_COUNT, HEEL, REFERENCE, buildSkeleton, identityPose, joint, mul, mulInv, rotate, setAxis, setEuler, twoBone,
} from './skeleton.js';

const SINGLE = ['hipX', 'hipY', 'hipZ', 'hipPitch', 'hipYaw', 'hipRoll', 'bend', 'twist', 'side', 'chest',
  'nod', 'look', 'tilt', 'lid', 'jaw', 'eyeX', 'eyeY'];
const PAIR = {
  shrug: 0, reach: 0, swing: 0.05, out: 0.075, roll: 0.14, elbow: 0.24, pron: 0.25, wrist: 0.05, dev: 0, grip: 0.4,
  ik: 0, hx: 0.2, hy: 1, hz: -0.3, px: 0.5, py: -0.6, pz: 1,
  footX: 0, footY: 0, footZ: 0, footPitch: 0, footYaw: 0.12, footRoll: 0, toe: 0, knee: 0.06,
};
export const CHANNELS = [...SINGLE, ...Object.keys(PAIR).flatMap((n) => [n + 'L', n + 'R'])];
const KNOWN = new Set(CHANNELS);
const DEFAULTS = Object.fromEntries([
  ...SINGLE.map((n) => [n, 0]), ...Object.entries(PAIR).flatMap(([n, v]) => [[n + 'L', v], [n + 'R', v]]),
]);

/** Spread pair names and check spelling: `{ swing: 1 }` → `{ swingL: 1, swingR: 1 }`. */
export function controls(short, base = DEFAULTS) {
  const c = { ...base };
  const names = Object.keys(short);
  for (const n of names) {
    if (n in PAIR) { c[n + 'L'] = short[n]; c[n + 'R'] = short[n]; } else if (!KNOWN.has(n)) throw new Error('unknown channel ' + n);
  }
  for (const n of names) if (KNOWN.has(n)) c[n] = short[n];
  return c;
}

/**
 * Turn keys `[[time, { channel: value }], …]` into a function of time. A channel is interpolated
 * between the keys that mention it with monotone cubics: it eases in and out of every extreme
 * and never overshoots. Loops wrap around.
 */
export function keyed(base, keys, duration, loop) {
  const start = controls(base);
  const tracks = new Map();
  for (const [t, short] of keys) {
    const full = controls(short, {});
    for (const [n, v] of Object.entries(full)) {
      if (!tracks.has(n)) tracks.set(n, []);
      tracks.get(n).push([t, v]);
    }
  }
  const curves = [...tracks].map(([n, pts]) => [n, monotone(pts, duration, loop)]);
  const out = { ...start };
  return (t) => {
    Object.assign(out, start);
    for (const [n, f] of curves) out[n] = f(t);
    return out;
  };
}

function monotone(points, duration, loop) {
  let p = points;
  if (loop && p.length > 1) {
    const inner = p.filter(([t]) => t < duration - 1e-6);
    p = [];
    for (const k of [-1, 0, 1]) for (const [t, v] of inner) p.push([t + k * duration, v]);
  }
  const n = p.length;
  if (n === 1) return () => p[0][1];
  const d = []; const m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  m[0] = 0; m[n - 1] = 0;
  for (let i = 1; i < n - 1; i++) {
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : 3 * d[i - 1] * d[i] / (Math.max(d[i - 1], d[i]) + 2 * Math.min(d[i - 1], d[i])
      || 1e-9);
    if (d[i - 1] < 0 && d[i] < 0) m[i] = -3 * d[i - 1] * d[i] / (Math.max(-d[i - 1], -d[i]) + 2 * Math.min(-d[i - 1], -d[i]));
  }
  return (t) => {
    if (t <= p[0][0]) return p[0][1];
    if (t >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (p[i + 1][0] < t) i++;
    const h = p[i + 1][0] - p[i][0]; const s = (t - p[i][0]) / h;
    const a = (1 + 2 * s) * (1 - s) * (1 - s); const b = s * (1 - s) * (1 - s);
    const c = s * s * (3 - 2 * s); const e = s * s * (s - 1);
    return a * p[i][1] + b * h * m[i] + c * p[i + 1][1] + e * h * m[i + 1];
  };
}

export const REF = buildSkeleton(REFERENCE);
const L_UPPER = 0.275; const L_FORE = 0.245; const L_THIGH = 0.425; const L_SHIN = 0.41;
const v = [0, 0, 0]; const w = [0, 0, 0]; const pole = [0, 0, 0]; const S = [0, 0, 0];
const T = new Float32Array(16);

/**
 * Solve controls into local bone rotations of the reference skeleton.
 * @param {object} c full set of channels @param {{ origin: 'ground'|'hip', space?: { L?: string, R?: string } }} o
 * @param {Float32Array} q out, local rotations @param {{ P: Float32Array, Q: Float32Array }} world scratch and out
 * @returns {number[]} hips position [x, y, z]
 */
export function solve(c, { origin = 'ground', space = {} }, q, { P, Q }) {
  const off = REF.offset;
  const hips = [c.hipX, c.hipY + (origin === 'hip' ? 0 : REF.hipHeight), c.hipZ];
  q.set(identityPose());
  setEuler(q, B.hips * 4, -c.hipPitch, c.hipYaw, c.hipRoll);
  setEuler(q, B.spine * 4, -c.bend * 0.5, c.twist * 0.45, c.side * 0.5);
  setEuler(q, B.chest * 4, -c.bend * 0.5 - c.chest, c.twist * 0.55, c.side * 0.5);
  setEuler(q, B.neck * 4, -c.nod * 0.4, c.look * 0.4, c.tilt * 0.4);
  setEuler(q, B.head * 4, -c.nod * 0.6, c.look * 0.6, c.tilt * 0.6);
  // The face bones shift instead of turning; the animator reads the amounts from x, y.
  q[B.eyes * 4] = c.eyeX; q[B.eyes * 4 + 1] = c.eyeY; q[B.lids * 4] = c.lid; q[B.jaw * 4] = c.jaw;
  P[0] = hips[0]; P[1] = hips[1]; P[2] = hips[2];
  for (let i = 0; i < 4; i++) Q[i] = q[i];
  for (const n of ['spine', 'chest', 'neck', 'head']) joint(off, q, P, Q, B[n], B[n] - 1);
  for (const side of ['L', 'R']) {
    arm(c, side, side === 'L' ? -1 : 1, space[side], q, P, Q);
    leg(c, side, side === 'L' ? -1 : 1, origin, q, P, Q);
  }
  return hips;
}

function arm(c, side, s, space, q, P, Q) {
  const off = REF.offset; const g = (n) => c[n + side];
  const clav = B['clav' + side]; const a = B['arm' + side]; const f = B['fore' + side]; const h = B['hand' + side]; const fi = B['fing' + side];
  setEuler(q, clav * 4, 0, s * g('reach'), s * g('shrug'));
  joint(off, q, P, Q, clav, B.chest);
  // Rx(swing) · Rz(out) · Ry(roll)
  setAxis(T, 0, 0, g('swing')); setAxis(T, 4, 2, s * g('out')); setAxis(T, 8, 1, s * g('roll'));
  mul(T, 0, T, 4, T, 0); mul(T, 0, T, 8, q, a * 4);
  setAxis(q, f * 4, 0, g('elbow'));
  joint(off, q, P, Q, a, clav);
  const ik = g('ik');
  if (ik > 0) {
    v[0] = s * g('hx'); v[1] = g('hy'); v[2] = g('hz');
    pole[0] = s * g('px'); pole[1] = g('py'); pole[2] = g('pz');
    if (space && space !== 'root') {
      const b = B[space];
      rotate(Q, b * 4, v[0], v[1], v[2], v);
      v[0] += P[b * 3]; v[1] += P[b * 3 + 1]; v[2] += P[b * 3 + 2];
      rotate(Q, b * 4, pole[0], pole[1], pole[2], pole);
    }
    S[0] = P[a * 3]; S[1] = P[a * 3 + 1]; S[2] = P[a * 3 + 2];
    twoBone(S, v, L_UPPER, L_FORE, pole, 1, T, 0, 4);
    mulInv(Q, clav * 4, T, 0, T, 8);
    mulInv(T, 0, T, 4, T, 12);
    blend(q, a * 4, T, 8, ik); blend(q, f * 4, T, 12, ik);
  }
  // Pronation: most of it in the forearm, the rest at the wrist.
  setAxis(T, 0, 1, s * g('pron') * 0.6); mul(q, f * 4, T, 0, q, f * 4);
  setAxis(T, 0, 1, s * g('pron') * 0.4); setAxis(T, 4, 0, g('dev')); setAxis(T, 8, 2, -s * g('wrist'));
  mul(T, 0, T, 4, T, 0); mul(T, 0, T, 8, q, h * 4);
  setAxis(q, fi * 4, 2, -s * g('grip') * 1.5);
}

function blend(q, o, t, i, k) {
  const d = q[o] * t[i] + q[o + 1] * t[i + 1] + q[o + 2] * t[i + 2] + q[o + 3] * t[i + 3];
  const sg = d < 0 ? -k : k;
  let n = 0;
  for (let j = 0; j < 4; j++) { q[o + j] = q[o + j] * (1 - k) + t[i + j] * sg; n += q[o + j] ** 2; }
  n = 1 / Math.sqrt(n);
  for (let j = 0; j < 4; j++) q[o + j] *= n;
}

/**
 * Ankle for a foot whose flat sole stands at (x, y, z): a heel that rises turns about the ball of the
 * foot and raised toes about the heel, so that the contact point stays where it is.
 * @param {Float32Array} Fq foot rotation at index 0, its yaw alone at index 4
 */
export function ankleOf(Fq, pitch, x, y, z, out) {
  const p = pitch < 0 ? BALL : HEEL;
  rotate(Fq, 4, p[0], p[1], p[2], w);
  out[0] = x + w[0]; out[1] = y + ANKLE + w[1]; out[2] = z + w[2];
  rotate(Fq, 0, p[0], p[1], p[2], w);
  out[0] -= w[0]; out[1] -= w[1]; out[2] -= w[2];
  return out;
}

const F = new Float32Array(8); const ankle = [0, 0, 0];
function leg(c, side, s, origin, q, P, Q) {
  const g = (n) => c[n + side];
  const t = B['thigh' + side]; const k = B['shin' + side]; const f = B['foot' + side]; const toe = B['toe' + side];
  joint(REF.offset, q, P, Q, t, B.hips);
  S[0] = P[t * 3]; S[1] = P[t * 3 + 1]; S[2] = P[t * 3 + 2];
  const pitch = g('footPitch');
  setAxis(F, 4, 1, -s * g('footYaw'));
  setEuler(F, 0, pitch, -s * g('footYaw'), s * g('footRoll'));
  ankleOf(F, pitch, s * (0.09 + g('footX')), g('footY'), g('footZ'), ankle);
  const kn = g('knee') + g('footYaw') * 0.5;
  rotate(Q, 0, s * Math.sin(kn), 0.05, -Math.cos(kn), pole);   // the knee points where the pelvis faces
  twoBone(S, ankle, L_THIGH, L_SHIN, pole, -1, T, 0, 4);
  mulInv(Q, 0, T, 0, q, t * 4);
  mulInv(T, 0, T, 4, q, k * 4);
  mulInv(T, 4, F, 0, q, f * 4);
  const flat = Math.max(0, 1 - Math.max(0, g('footY') + (origin === 'hip' ? 9 : 0)) / 0.06);
  setAxis(q, toe * 4, 0, Math.min(1, Math.max(0, -pitch)) * flat + g('toe'));
}

const FPS = 30;

/**
 * Bake a clip into tracks sampled at 30 frames a second.
 * @param {object} spec from `clips.js`
 * @returns {{ duration, loop, origin, frames, fps, q: Float32Array, hips: Float32Array, spec }}
 */
export function bake(spec, name) {
  const frames = Math.max(2, Math.round(spec.duration * FPS) + 1);
  const q = new Float32Array(frames * BONE_COUNT * 4);
  const hips = new Float32Array(frames * 3);
  const one = identityPose();
  const world = { P: new Float32Array(BONE_COUNT * 3), Q: new Float32Array(BONE_COUNT * 4) };
  const pose = spec.pose || keyed(spec.base || {}, spec.keys, spec.duration, spec.loop);
  for (let f = 0; f < frames; f++) {
    const t = f / (frames - 1) * spec.duration;
    const at = spec.loop && f === frames - 1 ? 0 : t;
    hips.set(solve(pose(at), spec, one, world), f * 3);
    const o = f * BONE_COUNT * 4;
    for (let i = 0; i < one.length; i += 4) {                 // same sign as the frame before
      let d = 1;
      if (f) d = one[i] * q[o - one.length + i] + one[i + 1] * q[o - one.length + i + 1] + one[i + 2] * q[o - one.length + i + 2] + one[i + 3] * q[o - one.length + i + 3];
      const sg = d < 0 ? -1 : 1;
      for (let j = 0; j < 4; j++) q[o + i + j] = one[i + j] * sg;
    }
  }
  return { name, duration: spec.duration, loop: !!spec.loop, origin: spec.origin || 'ground', frames, fps: (frames - 1) / spec.duration, q, hips, spec };
}

/** The same clip for the other side of the body. */
export function mirror(clip) {
  const q = new Float32Array(clip.q.length);
  const hips = clip.hips.slice();
  const pairs = Array.from({ length: BONE_COUNT }, (_, i) => i);
  for (const n of ['clav', 'arm', 'fore', 'hand', 'fing', 'thigh', 'shin', 'foot', 'toe']) { pairs[B[n + 'L']] = B[n + 'R']; pairs[B[n + 'R']] = B[n + 'L']; }
  const face = new Set([B.eyes, B.lids, B.jaw]);
  for (let f = 0; f < clip.frames; f++) {
    hips[f * 3] = -hips[f * 3];
    for (let i = 0; i < BONE_COUNT; i++) {
      const o = (f * BONE_COUNT + i) * 4; const from = (f * BONE_COUNT + pairs[i]) * 4; const k = face.has(i);
      q[o] = clip.q[from] * (i === B.eyes ? -1 : 1);
      q[o + 1] = clip.q[from + 1] * (k ? 1 : -1); q[o + 2] = clip.q[from + 2] * (k ? 1 : -1); q[o + 3] = clip.q[from + 3];
    }
  }
  return { ...clip, q, hips, mirrored: true };
}

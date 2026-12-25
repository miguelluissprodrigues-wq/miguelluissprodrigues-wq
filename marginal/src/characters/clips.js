/**
 * The animation clips (DESIGN 6.1), authored as control channels of `rig.js`. Three-free.
 *
 * `CLIPS[name]` = `{ duration, loop, origin, release, keys | pose, base, space }`.
 *   origin   'ground': the character's origin is on the ground between the feet; 'hip': it is the hip point.
 *   release  when `setLocomotion` may take the body back: 'end' after the clip has ended, 'move' as
 *            soon as a speed is asked for, 'never' only another `play`, `setPose` or `stop`.
 *   carry    true: a trolley or a stick stays in the right hand; in all other clips the hands are free.
 *   hold     true: a weapon stays in the hands of who has one (`hold.js`); in all other clips the arms belong to the clip.
 *   lies, rises  the body rests on the ground, or gets up from it: `rest.js` keeps it out of the ground.
 */
import { controls, keyed } from './rig.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Smooth bump of height 1 at `c`, zero beyond ± `w`, on the unit circle. */
const bump = (x, c, w) => { let d = Math.abs(x - c) % 1; d = Math.min(d, 1 - d) / w; return d >= 1 ? 0 : (1 - d * d) ** 2; };

/**
 * Gaits at their reference speeds. `stride` is the way covered in one cycle of two steps, for the
 * reference body; `stance` the share of the cycle a foot is on the ground; the ankle travels from
 * `front` metres ahead of the hips to `front − stance · stride` behind them. Angles in radians.
 */
export const GAITS = {
  walk: {
    speed: 1.4, stride: 1.38, stance: 0.62, front: 0.3, drop: 0.03, bob: 0.017, bobAt: 0.31, sway: 0.022, lift: 0.045, liftAt: 0.7,
    strike: 0.3, push: 0.95, pushFrom: 0.52, tuck: 0.35, lean: 0.03, pelvis: 0.1, twist: 0.2, list: 0.06,
    armSwing: 0.4, armBias: 0.02, elbow: 0.3, elbowSwing: 0.22, armOut: 0.1, narrow: 0.045, grip: 0.4, dip: 0,
  },
  run: {
    speed: 3.5, stride: 2.52, stance: 0.35, front: 0.27, drop: 0.055, bob: 0.036, bobAt: 0.17, sway: 0.012, lift: 0.2, liftAt: 0.55,
    strike: 0.12, push: 0.95, pushFrom: 0.35, tuck: 1.0, lean: 0.13, pelvis: 0.13, twist: 0.32, list: 0.05,
    armSwing: 0.62, armBias: -0.12, elbow: 1.5, elbowSwing: 0.25, armOut: 0.16, narrow: 0.06, grip: 0.75, dip: 0.05,
  },
  sprint: {
    speed: 6, stride: 3.6, stance: 0.235, front: 0.26, drop: 0.06, bob: 0.034, bobAt: 0.12, sway: 0.008, lift: 0.36, liftAt: 0.5,
    strike: -0.12, push: 1.0, pushFrom: 0.22, tuck: 1.25, lean: 0.24, pelvis: 0.17, twist: 0.4, list: 0.05,
    armSwing: 1.0, armBias: 0.05, elbow: 1.6, elbowSwing: 0.35, armOut: 0.14, narrow: 0.07, grip: 0.8, dip: 0.08,
  },
};

// Between the reference speeds: the same gaits slower or faster, so that a blend is always one of near relatives.
Object.assign(GAITS, {
  stroll: { ...GAITS.walk, speed: 0.7, stride: 0.95, stance: 0.66, front: 0.22, drop: 0.018, bob: 0.01, sway: 0.03, lift: 0.03, strike: 0.2, push: 0.7, pelvis: 0.06, twist: 0.1, armSwing: 0.2, elbowSwing: 0.1 },
  brisk: { ...GAITS.walk, speed: 2, stride: 1.66, stance: 0.58, front: 0.33, drop: 0.045, bob: 0.022, lift: 0.055, push: 1.05, lean: 0.06, pelvis: 0.14, twist: 0.26, armSwing: 0.55, elbow: 0.55, elbowSwing: 0.35 },
  sneak: { ...GAITS.walk, speed: 1.1, stride: 1.04, stance: 0.64, front: 0.3, drop: 0.31, bob: 0.012, sway: 0.03, lift: 0.07, strike: 0.12, push: 0.75, lean: 0.62, pelvis: 0.09, twist: 0.12, armSwing: 0.16, armBias: 0.3, elbow: 0.95, elbowSwing: 0.12, armOut: 0.16, narrow: 0.02 },
  jog: { ...GAITS.run, speed: 2.4, stride: 1.8, stance: 0.4, front: 0.24, bob: 0.03, lift: 0.13, push: 0.85, tuck: 0.8, lean: 0.09, twist: 0.26, armSwing: 0.45, elbow: 1.45 },
});
/** Blend anchors in the order of their speeds: `[clip, speed, public gait it counts for]`. */
export const PACE = [['idle', 0, 0], ['stroll', 0.7, 1], ['walk', 1.4, 1], ['brisk', 2, 1], ['jog', 2.4, 2], ['run', 3.5, 2], ['sprint', 6, 3]];

/** Foot path of a gait at phase `p` (0 = heel strike): height, fore-aft place, pitch. */
export function footPath(g, p, out) {
  const travel = g.stance * g.stride;
  p -= Math.floor(p);
  if (p < g.stance) {
    const s = p / g.stance;
    out.z = -g.front + travel * s;
    out.y = 0;
    out.pitch = g.strike * (1 - smooth(0, 0.22, s)) - g.push * Math.max(0, (s - g.pushFrom) / (1 - g.pushFrom)) ** 1.7;
    return out;
  }
  const s = (p - g.stance) / (1 - g.stance);
  // Leaves and lands at the speed of the ground, so there is no snatch at either end.
  const m = travel / g.stance * (1 - g.stance);
  const a = -g.front + travel; const b = -g.front;
  out.z = (1 + 2 * s) * (1 - s) ** 2 * a + s * (1 - s) ** 2 * m + s * s * (3 - 2 * s) * b + s * s * (s - 1) * m;
  const q = s < g.liftAt * 0.75 ? s / (g.liftAt * 0.75) : 1 - (s - g.liftAt * 0.75) / (1 - g.liftAt * 0.75);
  out.y = g.lift * smooth(0, 1, q);
  const early = -(g.push + (g.tuck - 0.35) * 0.5 * smooth(0, 0.35, s));
  out.pitch = lerp(early, 0.12, smooth(0.12, 0.72, s)) + (g.strike - 0.12) * smooth(0.7, 1, s);
  return out;
}

function gait(g, style = {}) {
  const foot = { z: 0, y: 0, pitch: 0 };
  const T = g.stride / g.speed;
  const c = controls({});
  const pose = (t) => {
    const p = (t / T) % 1;
    const wave = Math.cos(TAU * p);                       // 1 at the left heel strike
    c.hipY = -g.drop + g.bob * Math.cos(2 * TAU * (p - g.bobAt));
    const over = Math.sin(TAU * (p + 0.5 * (0.5 - g.stance)));
    c.hipX = -g.sway * over;
    c.hipRoll = g.list * over * 0.8;
    c.hipYaw = -g.pelvis * wave;
    c.hipPitch = g.lean * 0.45 + 0.02;
    c.twist = (g.pelvis + g.twist) * wave;
    c.side = -g.list * over;
    c.bend = g.lean * 0.55;
    c.look = -g.twist * wave * 0.92;
    c.nod = -g.lean * 0.75 + g.dip * Math.cos(2 * TAU * (p - g.bobAt)) * 0.4;
    c.tilt = g.list * over * 0.15;
    for (const side of ['L', 'R']) {
      const k = side === 'L' ? 0 : 0.5;
      footPath(g, p + k, foot);
      c['footZ' + side] = foot.z; c['footY' + side] = foot.y; c['footPitch' + side] = foot.pitch;
      c['footX' + side] = -g.narrow;
      c['footYaw' + side] = 0.1;
      c['knee' + side] = 0.03;
      const w = -Math.cos(TAU * (p + k - 0.02));              // arm forward with the other leg
      const back = Math.max(0, -w);
      c['swing' + side] = g.armBias + g.armSwing * (w > 0 ? w * 0.9 : w * 1.05);
      c['elbow' + side] = g.elbow + g.elbowSwing * w - (g.elbow > 1 ? 0.3 * back : 0);
      c['out' + side] = g.armOut + 0.05 * back;
      c['roll' + side] = 0.18 + 0.2 * Math.max(0, w) * (g.elbow > 1 ? 2 : 1);
      c['pron' + side] = 0.45; c['grip' + side] = g.grip; c['wrist' + side] = 0.06;
      c['shrug' + side] = g.elbow > 1 ? 0.06 : 0;
      c['reach' + side] = 0.12 * w;
    }
    style.pose?.(c, p, t);
    return c;
  };
  return { duration: T, loop: true, origin: 'ground', release: 'move', pose };
}

const breath = (t, T) => Math.sin(TAU * t / T);
/** Add slow breathing to a keyed loop. */
function alive(spec, rate = 1) {
  const f = keyed(spec.base || {}, spec.keys, spec.duration, true);
  const n = Math.max(1, Math.round(spec.duration / 3.6 * rate));
  spec.pose = (t) => {
    const c = f(t); const b = breath(t * n, spec.duration);
    c.chest -= 0.022 * b; c.shrugL += 0.025 * b; c.shrugR += 0.025 * b; c.nod += 0.012 * b;
    c.lid = Math.max(c.lid, bump(t / spec.duration, 0.31, 0.022), bump(t / spec.duration, 0.79, 0.022));
    return c;
  };
  return spec;
}

// --- seated -------------------------------------------------------------------------------

/** Floor below the hip point of a car seat, and the wheel in front of it: hub, radius, tilt. */
export const SEAT = { floor: 0.33, wheel: { x: 0, y: 0.4, z: -0.42, radius: 0.18, tilt: 0.42 } };
const seated = {
  hipPitch: -0.3, bend: 0.12, nod: -0.16, footY: -SEAT.floor, footZ: -0.64, footX: 0.03, footPitch: 0.22, knee: 0.18, footYaw: 0.12,
  swing: 0.42, out: 0.12, roll: 0.35, elbow: 0.95, pron: 1.2, grip: 0.35, wrist: -0.1,
};
/** Right hand on the wheel rim at `a` from the top, outwards. */
const rim = (a, turn = 0) => {
  const { x, y, z, radius, tilt } = SEAT.wheel;
  const u = Math.cos(a + turn) * radius;
  // The wrist sits behind the rim.
  return { hx: x + Math.sin(a + turn) * radius + 0.02, hy: y + u * Math.cos(tilt) - 0.025, hz: z - u * Math.sin(tilt) + 0.075 };
};
const driving = {
  ...seated, hipPitch: -0.26, footZ: -0.68, footXR: 0.05, footXL: 0.09, footPitch: 0.35, knee: 0.22,
  ik: 1, ...rim(1.2), px: 0.75, py: -1, pz: 0.25, pron: 0.95, dev: 0.35, wrist: -0.15, grip: 0.95,
};

// --- lying --------------------------------------------------------------------------------

/** On the back: turned by a quarter about X; feet along −Z of the fallen body lie on the ground. */
const HALF = Math.PI / 2;
const back = {                                            // knocked down backwards: head towards +Z
  hipY: -0.83, hipZ: 0.42, hipPitch: -HALF, bend: -0.02, nod: 0.12, footY: 0.005, footZL: -0.41, footZR: -0.35, footPitch: 1.15, footYaw: 0.5,
  footXL: 0.12, footXR: 0.05, swing: 0.1, outL: 0.95, outR: 0.6, elbowL: 0.7, elbowR: 0.35, roll: -0.6, pron: -0.2, grip: 0.4, lookL: 0, knee: 0.35,
};
delete back.lookL;
const front = {                                           // on the front: head towards −Z
  hipY: -0.83, hipZ: -0.42, hipPitch: HALF, bend: -0.06, nod: -0.1, look: 0.95, footY: 0.05, footZL: 0.68, footZR: 0.67, footPitch: -1.35, footYaw: 0.15,
  footXL: 0.05, footXR: 0.12, swing: 2.35, outL: 0.9, outR: 0.75, elbowL: 1.2, elbowR: 0.9, roll: 0.55, pron: 0.9, grip: 0.3, knee: 0.1,
};

const straight = { swing: 0.05, elbow: 0.24 };

export const CLIPS = {
  idle: alive({
    duration: 7.2, loop: true, release: 'move', carry: true,
    base: { footXL: 0.012, footXR: 0.02, footZR: -0.03, footYaw: 0.17 },
    keys: [
      [0, { hipX: 0.028, hipRoll: -0.035, side: 0.045, hipY: -0.009, look: 0.05, nod: 0.03, tilt: -0.02, swingL: 0.06, swingR: 0.03, twist: 0.02 }],
      [1.7, { hipX: 0.031, look: 0.16, nod: 0.05 }],
      [3.0, { hipX: 0.026, hipRoll: -0.035, side: 0.045, hipY: -0.009, look: 0.02, twist: 0.02 }],
      [4.0, { hipX: -0.028, hipRoll: 0.035, side: -0.045, hipY: -0.009, tilt: 0.02, swingL: 0.02, swingR: 0.07, twist: -0.03 }],
      [5.0, { look: -0.2, nod: 0.02 }],
      [6.4, { hipX: -0.026, hipRoll: 0.035, side: -0.045, hipY: -0.009, look: -0.03, twist: -0.03 }],
    ],
  }, 1),

  walk: { ...gait(GAITS.walk), carry: true },
  run: gait(GAITS.run),
  sprint: gait(GAITS.sprint),
  stroll: gait(GAITS.stroll), brisk: gait(GAITS.brisk), jog: gait(GAITS.jog),
  flee: {
    ...gait({ ...GAITS.sprint, speed: 5, stride: 3.1, stance: 0.27, front: 0.27, lean: 0.12, lift: 0.3, twist: 0.3 }, {
      pose(c, p) {
        const w = Math.cos(TAU * p);
        c.swingL = 1.5 + 0.25 * w; c.swingR = 1.35 - 0.3 * w; c.elbow = 1; c.elbowL = 1.75 - 0.25 * w; c.elbowR = 1.9 + 0.2 * w;
        c.outL = 0.35; c.outR = 0.4; c.rollL = 0.35; c.rollR = 0.3; c.shrugL = c.shrugR = 0.22; c.nod = 0.12; c.gripL = c.gripR = 0.2;
        c.look = 0.45 * Math.sin(TAU * p) * 0.5; c.jaw = 0.7;
        delete c.elbow;
      },
    }),
  },

  crouch: alive({                                           // low on both legs, the right heel up, the hands before him
    duration: 5, loop: true, release: 'move',
    base: { hipY: -0.42, hipZ: 0.07, hipPitch: 0.42, bend: 0.3, nod: -0.42, footZL: -0.2, footZR: 0.2, footPitchR: -0.7, footXL: 0.03, footXR: 0.02, footYawR: 0.3, kneeL: 0.12, kneeR: 0.25, swing: 0.62, out: 0.16, roll: 0.35, elbow: 1.05, pron: 0.6, grip: 0.45 },
    keys: [[0, { hipX: 0.01, look: 0.06 }], [1.8, { hipX: -0.012, look: -0.12, hipY: -0.425 }], [3.4, { hipX: 0.006, look: 0.14, hipY: -0.418 }]],
  }),
  sneak: gait(GAITS.sneak),

  turn: {                                                   // small steps on the spot
    duration: 0.96, loop: true, release: 'move', carry: true,
    base: { footYaw: 0.1, hipY: -0.015 },
    keys: [
      [0, { footYL: 0, footYR: 0, hipX: 0.02, hipRoll: -0.02, hipY: -0.022 }],
      [0.2, { footYL: 0.055, footPitchL: -0.35, hipX: 0.035, hipRoll: -0.05, hipY: -0.01, swingL: -0.05, swingR: 0.14 }],
      [0.42, { footYL: 0, footPitchL: 0, hipY: -0.024 }],
      [0.48, { footYL: 0, footYR: 0, footPitchR: 0, hipX: -0.02, hipRoll: 0.02 }],
      [0.68, { footYR: 0.055, footPitchR: -0.35, hipX: -0.035, hipRoll: 0.05, hipY: -0.01, swingL: 0.14, swingR: -0.05 }],
      [0.9, { footYR: 0, footPitchR: 0, footPitchL: 0, hipY: -0.024 }],
    ],
  },

  jump: {
    duration: 0.5, loop: false, release: 'end', base: straight,
    keys: [
      [0, { hipY: -0.03, hipPitch: 0.05, bend: 0.05, footY: 0, footPitch: 0, swing: 0.05, elbow: 0.3, nod: 0 }],
      [0.13, { hipY: -0.2, hipPitch: 0.32, bend: 0.28, nod: -0.3, swing: -0.75, elbow: 0.45, footPitch: 0, footY: 0, out: 0.2 }],
      [0.27, { hipY: 0.05, hipPitch: 0.06, bend: -0.02, nod: -0.12, swing: 1.2, elbow: 0.95, footPitch: -0.95, footY: 0.02, out: 0.3 }],
      [0.5, { hipY: -0.02, hipPitch: 0.12, bend: 0.1, nod: 0.05, swing: 1.0, elbow: 1.0, footYL: 0.2, footYR: 0.07, footZL: -0.14, footZR: 0.12, footPitchL: -0.35, footPitchR: -0.75, out: 0.42 }],
    ],
  },
  fall: {
    duration: 0.9, loop: true, release: 'never',
    base: { hipPitch: 0.1, bend: 0.12, nod: 0.18, elbow: 0.75, out: 0.95, footYL: 0.16, footYR: 0.07, footZL: -0.14, footZR: 0.12, footPitchL: -0.45, footPitchR: -0.75, grip: 0.15, roll: -0.1, hipY: -0.02, jaw: 0.25 },
    keys: [
      [0, { swingL: 0.75, swingR: 0.5, outL: 0.9, outR: 1.1, footYL: 0.16, footYR: 0.07 }],
      [0.45, { swingL: 0.5, swingR: 0.8, outL: 1.15, outR: 0.85, footYL: 0.12, footYR: 0.11 }],
    ],
  },
  land: {
    duration: 0.45, loop: false, release: 'end', base: straight,
    keys: [
      [0, { hipY: -0.05, hipPitch: 0.1, bend: 0.1, swing: 0.7, out: 0.7, elbow: 0.8, footPitch: -0.25, footZL: -0.06, footZR: 0.06, footX: 0.03 }],
      [0.12, { hipY: -0.24, hipPitch: 0.4, bend: 0.3, nod: -0.2, swing: 0.15, out: 0.5, elbow: 0.75, footPitch: 0 }],
      [0.45, { hipY: -0.01, hipPitch: 0, bend: 0, nod: 0, swing: 0.05, out: 0.12, elbow: 0.26, footZL: -0.03, footZR: 0.02 }],
    ],
  },

  roll: {                                                   // out of a moving car: down over the shoulder, once round as a ball, up again on the run
    duration: 0.95, loop: false, release: 'end',
    pose: (() => {
      const c = controls({}); const TALL = 0.95;
      return (t) => {
        const s = t / 0.95; const a = TAU * smooth(0.02, 0.86, s); const k = smooth(0, 0.24, s) * (1 - smooth(0.72, 1, s));   // how far he has turned; how small he is
        // On his feet the hips are at their height, on his neck and back they go over it, sitting they are low.
        const over = 0.5 + 0.12 * Math.sin(a) + 0.09 * Math.max(0, -Math.cos(a)) - 0.2 * smooth(3.4, 4.7, a) * (1 - smooth(5.2, 6.2, a)); const height = TALL + (over - TALL) * k;
        c.hipY = height - TALL; c.hipZ = 0; c.hipPitch = a; c.bend = 0.95 * k; c.nod = 0.75 * k; c.side = 0.18 * k; c.twist = 0.2 * k; c.lid = 0.8 * k;
        const leg = 0.95 + (0.47 - 0.95) * k; const fore = 0.24 * k; const pitch = -a + 0.25 * k;                                // of the sole from the hips: under him, and drawn up before him
        const y = height - leg * Math.cos(a) + fore * -Math.sin(a); const z = leg * Math.sin(a) - fore * Math.cos(a);
        const free = smooth(0, 0.3, s) * (1 - smooth(0.8, 0.95, s));
        c.footYL = c.footYR = Math.max(0, y); c.footZL = z - 0.05 * free; c.footZR = z + 0.1 * free; c.footPitchL = c.footPitchR = pitch; c.footXL = c.footXR = 0.02; c.kneeL = c.kneeR = 0.15 * k;
        c.swingL = 0.05 + 1.35 * k; c.swingR = 0.05 + 1.1 * k; c.elbowL = 0.25 + 1.35 * k; c.elbowR = 0.25 + 1.5 * k; c.outL = c.outR = 0.12 + 0.15 * k; c.rollL = c.rollR = 0.14 + 0.5 * k;
        return c;
      };
    })(),
  },

  sit: alive({
    duration: 6, loop: true, origin: 'hip', release: 'never', floor: SEAT.floor, base: { ...seated, footZ: -0.52, footPitch: 0.05 },
    keys: [
      [0, { look: 0.1, nod: -0.14, side: 0.01 }], [2, { look: 0.28, nod: -0.1 }], [3.4, { look: -0.12, nod: -0.16, side: -0.02 }], [5, { look: 0, side: 0 }],
    ],
  }),
  drive: alive({
    duration: 5, loop: true, origin: 'hip', release: 'never', floor: SEAT.floor, wheel: true, base: driving,
    keys: [
      [0, { look: 0, nod: -0.14, footPitchR: 0.32 }], [1.4, { look: 0.12, footPitchR: 0.26 }], [2.2, { look: 0.02 }], [3.2, { look: -0.16, nod: -0.12, footPitchR: 0.36 }], [4.1, { look: 0 }],
    ],
  }),

  // Beside the car, facing as the car does; the seat is `ENTER.seat` to the right.
  enterCar: {
    duration: 1.7, loop: false, release: 'never', enter: true,
    keys: [
      [0, { hipX: 0, hipY: 0, hipZ: 0, hipYaw: 0, hipPitch: 0, bend: 0, nod: 0.05, look: -0.4, footXL: 0, footYL: 0, footZL: 0, footPitchL: 0, footXR: 0, footYR: 0, footZR: 0, footPitchR: 0,
        ikR: 0, ikL: 0, hxR: 0.35, hyR: 1.0, hzR: -0.3, hxL: -0.5, hyL: 1.1, hzL: -0.3, swing: 0.05, elbow: 0.25, pron: 0.3, hipRoll: 0, side: 0, knee: 0.06 }],
      [0.28, { ikR: 1, hxR: 0.42, hyR: 1.0, hzR: -0.34, hipYaw: -0.25, bend: 0.12, nod: 0.12, look: -0.45, elbow: 0.5 }],
      [0.6, { ikR: 0.7, hxR: 0.62, hyR: 1.0, hzR: -0.32, hipX: 0.06, hipY: -0.06, hipRoll: 0.05, footXR: 0.3, footYR: 0.36, footZR: -0.2, footPitchR: -0.1, bend: 0.35, side: 0.1, nod: 0.25, look: -0.2, hipYaw: -0.1, kneeR: 0.3 }],
      [0.95, { ikR: 0.8, hxR: 0.9, hyR: 0.95, hzR: -0.4, ikL: 0.5, hipX: 0.5, hipY: -0.26, hipZ: 0.03, hipRoll: -0.05, hipPitch: 0.1, bend: 0.5, side: -0.1, nod: 0.3, look: 0.1, footXR: 0.76, footYR: 0.19, footZR: -0.62, footPitchR: 0.1, footXL: 0, footYL: 0, footZL: 0, footPitchL: -0.35 }],
      [1.3, { ikR: 1, ikL: 0.8, hipX: 0.79, hipY: -0.42, hipZ: 0, hipRoll: 0, hipPitch: -0.12, bend: 0.32, side: 0, nod: 0.1, look: 0.15, footXL: -0.45, footYL: 0.36, footZL: -0.4, footPitchL: -0.15, footXR: 0.84, footYR: 0.19, footZR: -0.67, kneeR: 0.22, kneeL: 0.3 }],
      [1.7, null],
    ],
  },
  exitCar: { duration: 1.5, loop: false, release: 'end', enter: true, reverse: 'enterCar' },

  punch: {
    duration: 0.56, loop: false, release: 'end',
    base: { footZL: -0.14, footZR: 0.14, footYawR: 0.5, grip: 1 },
    keys: [
      [0, { hipYaw: -0.3, twist: -0.15, hipY: -0.05, swingL: 0.95, elbowL: 2.0, outL: 0.1, rollL: 0.35, swingR: 0.35, elbowR: 2.15, outR: 0.3, rollR: 0.1, look: 0.4, bend: 0.1, hipZ: 0, footPitchR: 0, reachR: 0, pronR: 0.2, pronL: 0.4 }],
      [0.12, { hipYaw: -0.45, twist: -0.3, swingR: 0.05, elbowR: 2.25, look: 0.65, hipZ: 0.03 }],
      [0.24, { hipYaw: 0.3, twist: 0.42, swingR: 1.5, elbowR: 0.18, outR: 0.12, rollR: 0.3, pronR: 1.4, reachR: 0.35, look: -0.55, hipZ: -0.1, bend: 0.16, footPitchR: -0.6, swingL: 0.75, elbowL: 2.2 }],
      [0.33, { hipYaw: 0.28, twist: 0.36, swingR: 1.42, elbowR: 0.4, reachR: 0.25 }],
      [0.56, { hipYaw: -0.3, twist: -0.15, swingL: 0.95, elbowL: 2.0, swingR: 0.35, elbowR: 2.15, outR: 0.3, rollR: 0.1, pronR: 0.2, reachR: 0, look: 0.4, bend: 0.1, hipZ: 0, footPitchR: 0 }],
    ],
  },
  aim: alive({
    duration: 3.6, loop: true, release: 'move', upper: true, space: { L: 'root', R: 'root' },
    base: { footZL: -0.12, footZR: 0.12, footYawR: 0.45, footX: 0.03, hipY: -0.03, hipYaw: -0.22, twist: 0.06, bend: 0.05, look: 0.16, nod: 0.06, ik: 1,
      hxR: -0.02, hyR: 1.42, hzR: -0.52, hxL: 0.005, hyL: 1.385, hzL: -0.47, pxR: 0.7, pyR: -1, pzR: 0.2, pxL: 0.8, pyL: -0.9, pzL: 0.1, pronR: 0.1, pronL: -0.1, wristL: 0.2, gripR: 0.95, gripL: 0.9, dev: -0.12, shrug: 0.06 },
    keys: [[0, { hipX: 0 }], [1.8, { hipX: 0.006 }]],
  }),
  shoot: {
    duration: 0.32, loop: false, release: 'end', upper: true, from: 'aim',
    keys: [
      [0, { hyR: 1.42, hzR: -0.52, hyL: 1.385, hzL: -0.47, dev: -0.12, bend: 0.05, nod: 0.06 }],
      [0.05, { hyR: 1.475, hzR: -0.45, hyL: 1.44, hzL: -0.4, dev: 0.22, bend: -0.01, nod: 0.03 }],
      [0.32, { hyR: 1.42, hzR: -0.52, hyL: 1.385, hzL: -0.47, dev: -0.12, bend: 0.05, nod: 0.06 }],
    ],
  },
  hit: {
    duration: 0.5, loop: false, release: 'end', base: straight,
    keys: [
      [0, { hipZ: 0, bend: 0, twist: 0, nod: 0, swing: 0.05, elbow: 0.25, out: 0.12, footZR: 0, footPitchR: 0, footYR: 0, hipY: 0, lid: 0, jaw: 0, hipPitch: 0 }],
      [0.1, { hipZ: 0.09, bend: -0.12, hipPitch: 0.12, twist: 0.35, nod: 0.35, swing: 0.45, elbow: 0.9, out: 0.4, hipY: -0.05, footYR: 0.03, footZR: 0.12, footPitchR: -0.4, lid: 0.9, jaw: 0.5 }],
      [0.24, { hipZ: 0.1, bend: 0.22, twist: 0.2, nod: 0.1, footZR: 0.22, footYR: 0, footPitchR: 0, hipY: -0.06 }],
      [0.5, { hipZ: 0.05, bend: 0.04, twist: 0, nod: 0.02, swing: 0.12, elbow: 0.4, out: 0.14, footZR: 0.12, footPitchR: 0, hipY: -0.015, hipPitch: 0, lid: 0, jaw: 0 }],
    ],
  },

  knockdown: {                                              // falls on its back; `front` is the other way
    duration: 1.25, loop: false, release: 'never', lies: true, base: straight,
    keys: [
      [0, { hipY: 0, hipZ: 0, hipPitch: 0, bend: 0, nod: 0, footYL: 0, footYR: 0, footZL: 0, footZR: 0, footPitch: 0, footYaw: 0.12, footX: 0, swing: 0.1, out: 0.15, elbow: 0.3, roll: 0.1, lid: 0, knee: 0.06 }],
      [0.18, { hipY: -0.08, hipZ: 0.12, hipPitch: -0.25, bend: 0.25, nod: 0.35, swing: 1.0, out: 0.5, elbow: 0.7, footYL: 0.05, footZL: -0.12, footPitch: 0.25, footZR: -0.02, footYR: 0 }],
      [0.48, { hipY: -0.62, hipZ: 0.33, hipPitch: -0.85, bend: 0.4, nod: 0.45, swing: 0.7, out: 0.95, elbow: 0.45, footYL: 0.2, footZL: -0.33, footYR: 0.12, footZR: -0.22, footPitch: 0.6, knee: 0.25 }],
      [0.66, { ...back, hipY: -0.845, bend: 0.1, nod: 0.3, footYL: 0.22, footYR: 0.12, footZL: -0.33, footPitch: 0.95, lid: 1 }],
      [0.84, { ...back, nod: -0.05, footY: 0.05, lid: 1 }],
      [1.25, { ...back, lid: 1 }],
    ],
  },
  knockdownFront: {
    duration: 1.2, loop: false, release: 'never', lies: true, base: straight, hidden: true,
    keys: [
      [0, { hipY: 0, hipZ: 0, hipPitch: 0, bend: 0, nod: 0, look: 0, footY: 0, footZ: 0, footPitch: 0, footYaw: 0.12, footX: 0, swing: 0.1, out: 0.15, elbow: 0.3, roll: 0.1, pron: 0.25, lid: 0 }],
      [0.18, { hipY: -0.08, hipZ: -0.1, hipPitch: 0.25, bend: -0.12, nod: -0.25, swing: 0.8, out: 0.35, elbow: 0.7, footPitchR: -0.5, footPitchL: -0.2, footZR: 0.06, footYR: 0.02 }],
      [0.46, { hipY: -0.5, hipZ: -0.32, hipPitch: 0.95, bend: -0.05, nod: -0.35, swing: 1.5, out: 0.55, elbow: 0.8, pron: 1.2, footZL: 0.2, footZR: 0.3, footPitch: -0.95, footYR: 0.1, look: 0.3 }],
      [0.66, { ...front, hipY: -0.8, bend: -0.25, nod: -0.3, elbowL: 1.9, elbowR: 1.8, look: 0.5, footYL: 0.12, footYR: 0.2, lid: 0.9 }],
      [0.86, { ...front, bend: -0.02, lid: 1 }],
      [1.2, { ...front, lid: 1 }],
    ],
  },
  getUp: {
    duration: 1.9, loop: false, release: 'end', rises: true, base: straight,
    keys: [
      [0, { ...back, lid: 1 }],
      [0.35, { hipY: -0.82, hipZ: 0.34, hipPitch: -0.85, bend: 0.45, nod: 0.4, lid: 0, swingL: -0.3, swingR: -0.5, outL: 0.6, outR: 0.7, elbowL: 0.5, elbowR: 0.35, footPitch: 0.3, footZL: -0.25, footZR: -0.05, footY: 0, knee: 0.3, footYaw: 0.3, footX: 0.05 }],
      [0.75, { hipY: -0.68, hipZ: 0.24, hipPitch: 0.15, hipRoll: -0.18, bend: 0.65, nod: 0.05, side: -0.2, swingR: -0.35, outR: 0.55, elbowR: 0.15, swingL: 0.75, outL: 0.3, elbowL: 0.6, footZL: -0.12, footZR: 0.02, footPitchR: -0.4, footPitchL: 0 }],
      [1.2, { hipY: -0.36, hipZ: 0.08, hipPitch: 0.5, hipRoll: 0, bend: 0.45, nod: -0.2, side: 0, swing: 0.65, out: 0.25, elbow: 0.6, footZL: -0.08, footZR: 0.04, footPitch: 0, knee: 0.15 }],
      [1.9, { hipY: 0, hipZ: 0, hipPitch: 0, bend: 0, nod: 0, swing: 0.05, out: 0.12, elbow: 0.25, roll: 0.14, pron: 0.25, footX: 0, footZL: 0, footZR: 0, footYaw: 0.15, knee: 0.06, lid: 0 }],
    ],
  },
  getUpFront: {
    duration: 1.8, loop: false, release: 'end', rises: true, base: straight, hidden: true,
    keys: [
      [0, { ...front, lid: 1 }],
      // Pushes the trunk up, comes onto the knees, sets one foot in front, stands up.
      [0.4, { hipY: -0.72, hipZ: -0.38, hipPitch: 1.3, bend: -0.3, nod: -0.4, look: 0.1, lid: 0, swing: 1.45, out: 0.35, elbow: 0.7, roll: 0.3, pron: 1.4, footZL: 0.7, footZR: 0.68, footY: 0.03, footPitch: -1.35, knee: 0.1 }],
      [0.72, { hipY: -0.49, hipZ: -0.2, hipPitch: 1.15, bend: 0.1, nod: -0.4, look: 0, swing: 1.3, out: 0.22, elbow: 0.25, footZL: 0.37, footZR: 0.34, footY: 0.02, footPitch: -1.25, knee: 0.1 }],
      [1.02, { hipY: -0.42, hipZ: -0.12, hipPitch: 0.9, bend: 0.35, nod: -0.3, swing: 0.95, out: 0.2, elbow: 0.35, footZL: 0.3, footZR: -0.14, footYR: 0, footYL: 0.01, footPitchR: 0, footPitchL: -1.05, knee: 0.15 }],
      [1.25, { hipY: -0.2, hipZ: -0.05, hipPitch: 0.55, bend: 0.4, nod: -0.25, swing: 0.6, out: 0.2, elbow: 0.5, footZL: 0.08, footZR: -0.1, footPitchL: -0.35, footPitchR: 0 }],
      [1.8, { hipY: 0, hipZ: 0, hipPitch: 0, bend: 0, nod: 0, swing: 0.05, out: 0.12, elbow: 0.25, roll: 0.14, pron: 0.25, footX: 0, footY: 0, footZL: 0, footZR: 0, footYaw: 0.15, footPitch: 0, knee: 0.06 }],
    ],
  },

  collapse: {                                               // the legs fold and he drops where he stands
    duration: 1.15, loop: false, release: 'never', lies: true, base: straight,
    keys: [
      [0, { hipY: 0, hipZ: 0, hipPitch: 0, hipRoll: 0, bend: 0, nod: 0, tilt: 0, footY: 0, footZL: 0, footZR: 0, footPitch: 0, footYaw: 0.12, footX: 0, swing: 0.05, out: 0.12, elbow: 0.25, roll: 0.1, lid: 0, knee: 0.06 }],
      [0.14, { hipY: -0.16, hipZ: 0.02, hipPitch: 0.1, bend: 0.12, nod: 0.45, tilt: 0.12, swing: 0.1, out: 0.16, elbow: 0.3, footPitch: -0.15, lid: 1, knee: 0.25 }],
      [0.4, { hipY: -0.6, hipZ: 0.16, hipPitch: -0.2, hipRoll: 0.12, bend: 0.5, nod: 0.6, tilt: 0.2, swing: -0.05, out: 0.3, elbow: 0.35, footZL: -0.02, footZR: -0.1, footPitch: -0.3, knee: 0.55 }],
      [0.62, { ...back, hipY: -0.83, hipZ: 0.24, hipPitch: -0.95, hipRoll: 0.06, bend: 0.32, nod: 0.4, footZL: -0.2, footZR: -0.26, footPitch: 0.35, knee: 0.75, lid: 1 }],
      [0.84, { ...back, hipZ: 0.32, footZL: -0.3, footZR: -0.33, footPitch: 0.8, nod: -0.04, hipRoll: 0, tilt: 0.25, knee: 0.7, lid: 1 }],
      [1.15, { ...back, hipZ: 0.34, footZL: -0.36, footZR: -0.35, footPitch: 1.0, tilt: 0.28, knee: 0.6, lid: 1 }],
    ],
  },
  buckle: {                                                 // the left leg gives way: down on that knee, a hand to the thigh, up again
    duration: 1.6, loop: false, release: 'end', base: straight,
    keys: [
      [0, { hipY: 0, hipX: 0, hipZ: 0, hipPitch: 0, hipRoll: 0, bend: 0, side: 0, nod: 0, swingL: 0.05, swingR: 0.05, elbowL: 0.25, elbowR: 0.25, outL: 0.12, outR: 0.12, footZL: 0, footZR: 0, footYL: 0, footPitchL: 0, footPitchR: 0, jaw: 0, lid: 0, gripL: 0.4 }],
      [0.16, { hipY: -0.2, hipX: -0.05, hipRoll: 0.12, hipPitch: 0.15, bend: 0.2, side: -0.1, nod: 0.1, swingR: 0.5, outR: 0.6, elbowR: 0.6, footPitchL: -0.7, footZR: -0.08, jaw: 0.6, lid: 0.7 }],
      [0.42, { hipY: -0.45, hipX: -0.02, hipZ: 0.05, hipRoll: 0.04, hipPitch: 0.3, bend: 0.4, side: 0, nod: 0.12, swingL: 0.55, elbowL: 0.5, outL: 0.1, swingR: 0.75, elbowR: 0.7, outR: 0.25, footZL: 0.34, footZR: -0.22, footYL: 0.03, footPitchL: -1.25, footPitchR: 0, gripL: 0.8, lid: 0.4 }],
      [0.85, { hipY: -0.46, hipZ: 0.05, hipPitch: 0.36, bend: 0.46, nod: 0.05, jaw: 0.35, lid: 0 }],
      [1.6, { hipY: -0.02, hipX: 0.03, hipZ: 0, hipPitch: 0.06, hipRoll: 0, bend: 0.1, side: 0.05, nod: 0, swingL: 0.2, elbowL: 0.3, swingR: 0.1, elbowR: 0.35, outR: 0.14, footZL: 0.02, footZR: -0.05, footYL: 0, footPitchL: -0.1, jaw: 0, gripL: 0.5 }],
    ],
  },

  handsUp: alive({
    duration: 3, loop: true, release: 'move', upper: true,
    base: { swing: 0.25, out: 1.75, elbow: 1.35, roll: -1.35, pron: 0.1, grip: 0.12, shrug: 0.28, footX: 0.025, nod: -0.03, jaw: 0.1 },
    keys: [[0, { hipX: 0.008, look: 0.05, outL: 1.75, outR: 1.75 }], [1.5, { hipX: -0.008, look: -0.05, outL: 1.79, outR: 1.71 }]],
  }, 1.5),
  cower: alive({
    duration: 2, loop: true, release: 'move',
    base: { hipY: -0.5, hipZ: 0.1, hipPitch: 0.62, bend: 0.75, nod: 0.45, footZL: -0.17, footZR: 0.13, footPitchR: -0.75, footX: 0.02, knee: 0.15, swing: 2.05, out: 0.5, elbow: 2.2, roll: 0.75, pron: 0.9, grip: 0.25, shrug: 0.4, lid: 0.75, jaw: 0.2 },
    keys: [[0, { side: 0.02, twist: 0.04, hipY: -0.5 }], [0.55, { side: -0.015, hipY: -0.507 }], [1.1, { side: 0.015, twist: -0.02, hipY: -0.5 }], [1.6, { side: -0.02, hipY: -0.506 }]],
  }, 3),
  phone: alive({
    duration: 6, loop: true, release: 'move', upper: true, item: 'phone', space: { R: 'head' },
    base: { ikR: 1, hxR: 0.115, hyR: 0.005, hzR: -0.05, pxR: 0.6, pyR: -1, pzR: -0.25, pronR: -0.5, wristR: 0.25, devR: 0.15, gripR: 0.7, tilt: -0.07, swingL: 0.35, elbowL: 1.35, rollL: 1.05, outL: 0.12, shrugR: 0.1 },
    keys: [
      [0, { look: 0.15, nod: 0.08, hipX: 0.02, hipRoll: -0.03, side: 0.03, jaw: 0.1, elbowL: 1.35 }], [0.4, { jaw: 0.6 }], [0.7, { jaw: 0.15 }], [1, { jaw: 0.5 }], [1.4, { jaw: 0 }],
      [2, { look: -0.1, nod: 0.16, elbowL: 1.1, swingL: 0.45, rollL: 0.6 }], [3, { jaw: 0 }], [3.2, { hipX: -0.02, hipRoll: 0.03, side: -0.03, jaw: 0.55, look: 0.25, nod: 0.02 }],
      [3.6, { jaw: 0.2 }], [4, { jaw: 0.6, swingL: 0.35, rollL: 1.05 }], [4.5, { jaw: 0.1, look: 0.1 }], [5.2, { jaw: 0.1 }],
    ],
  }),
  talk: alive({
    duration: 5, loop: true, release: 'move', upper: true, carry: true,
    keys: [
      [0, { swingL: 0.25, elbowL: 0.75, rollL: 0.5, pronL: -0.2, swingR: 0.2, elbowR: 0.6, rollR: 0.5, pronR: 0.2, nod: 0.02, look: 0.05, jaw: 0, hipX: 0.015, bend: 0.02, tilt: 0 }],
      [0.35, { jaw: 0.6 }], [0.55, { jaw: 0.2 }], [0.7, { swingR: 0.55, elbowR: 1.45, rollR: 0.25, pronR: -0.6, nod: 0.09, jaw: 0.55 }], [0.95, { jaw: 0.15, elbowR: 1.2 }],
      [1.2, { swingR: 0.5, elbowR: 1.5, pronR: -0.8, jaw: 0.6, tilt: 0.05 }], [1.6, { jaw: 0.1, nod: -0.02 }], [1.9, { jaw: 0.5, swingL: 0.55, elbowL: 1.3, rollL: 0.15, pronL: -0.7, look: -0.08 }],
      [2.3, { swingR: 0.45, elbowR: 1.15, rollR: 0.1, pronR: -0.7, jaw: 0.65, nod: 0.08, bend: 0.06, hipX: -0.015 }], [2.7, { jaw: 0.1, elbowL: 1.05 }], [3.0, { jaw: 0.5, elbowL: 1.35 }],
      [3.4, { swingL: 0.3, elbowL: 0.8, rollL: 0.5, pronL: -0.2, jaw: 0.1, tilt: -0.05 }], [3.8, { swingR: 0.2, elbowR: 0.6, rollR: 0.5, pronR: 0.2, jaw: 0, nod: 0.12 }], [4.2, { nod: 0 }], [4.5, { nod: 0.1 }],
    ],
  }),
  wave: {
    duration: 1.9, loop: false, release: 'end', upper: true,
    keys: [
      [0, { swingR: 0.05, outR: 0.12, elbowR: 0.25, rollR: 0.14, pronR: 0.25, gripR: 0.4, nod: 0, tilt: 0, side: 0, shrugR: 0 }],
      [0.4, { swingR: 0.35, outR: 1.95, elbowR: 1.05, rollR: -1.4, pronR: 0.15, gripR: 0.08, nod: -0.05, tilt: 0.05, side: 0.03, shrugR: 0.25 }],
      [0.65, { outR: 2.15, elbowR: 0.6 }], [0.9, { outR: 1.95, elbowR: 1.2 }], [1.15, { outR: 2.15, elbowR: 0.6 }], [1.4, { swingR: 0.35, outR: 1.95, elbowR: 1.1, rollR: -1.4, pronR: 0.15, gripR: 0.08, shrugR: 0.22 }],
      [1.9, { swingR: 0.05, outR: 0.12, elbowR: 0.25, rollR: 0.14, pronR: 0.25, gripR: 0.4, nod: 0, tilt: 0, side: 0, shrugR: 0 }],
    ],
  },

  lieTowel: alive({                                         // on the back, one knee up, hands under the head
    duration: 7, loop: true, origin: 'hip', release: 'never', lies: true, space: { L: 'head', R: 'head' },
    base: { hipPitch: -HALF + 0.02, hipY: 0.115, nod: 0.22, footZL: -0.92, footYL: -0.02, footPitchL: 1.05, footYawL: 0.35, footZR: -0.45, footYR: 0, footPitchR: 0, footX: 0.02, ik: 1, hx: 0.07, hy: 0.06, hz: 0.125, px: 1, py: 0.1, pz: -0.1, pron: -0.3, wrist: 0.2, grip: 0.2, lid: 0.9, knee: 0.03 },
    keys: [[0, { look: 0.12, kneeR: 0.05 }], [3.2, { look: -0.1, kneeR: -0.06 }]],
  }, 1.5),
  swim: {                                                   // front crawl; the origin is the hip point
    duration: 1.5, loop: true, origin: 'hip', release: 'never',
    pose: (() => {
      const c = controls({ hipPitch: HALF - 0.1, nod: -0.35, bend: -0.1, elbow: 0.25, grip: 0.12, pron: 0.7 });
      return (t) => {
        const p = t / 1.5;
        c.hipRoll = 0.32 * Math.sin(TAU * p); c.look = -0.25 * Math.sin(TAU * p) + 0.55 * bump(p, 0.27, 0.2); c.hipY = 0.02 * Math.sin(2 * TAU * p);
        for (const [side, k] of [['L', 0], ['R', 0.5]]) {
          const a = (p + k) % 1;                              // 0 entry in front, 0.5 at the hip, back over the water
          c['swing' + side] = 3.0 - TAU * (a + 0.055 * Math.sin(TAU * a));
          const over = bump(a, 0.76, 0.26); const pull = bump(a, 0.28, 0.24);
          c['elbow' + side] = 0.15 + 1.25 * over + 0.9 * pull; c['out' + side] = 0.18 + 0.5 * over + 0.12 * pull; c['roll' + side] = 0.1 + 0.4 * over;
          const kick = Math.sin(TAU * (3 * p + k * 3));
          c['footZ' + side] = 1.03; c['footY' + side] = -0.13 + 0.1 * kick; c['footPitch' + side] = -1.35 - 0.15 * kick; c['footX' + side] = -0.02; c['footYaw' + side] = 0;
        }
        return c;
      };
    })(),
  },
  tread: {
    duration: 1.8, loop: true, origin: 'hip', release: 'never',
    pose: (() => {
      const c = controls({ hipPitch: 0.12, bend: 0.08, nod: -0.15, grip: 0.1 });
      return (t) => {
        const p = t / 1.8;
        c.hipY = 0.025 * Math.sin(2 * TAU * p); c.look = 0.15 * Math.sin(TAU * p);
        for (const [side, k] of [['L', 0], ['R', 0.5]]) {
          const a = TAU * (p + k); const b = TAU * 2 * p;
          c['swing' + side] = 0.85 + 0.15 * Math.sin(b); c['out' + side] = 0.75 + 0.3 * Math.cos(b); c['elbow' + side] = 0.75 + 0.15 * Math.sin(b); c['roll' + side] = 0.2 + 0.35 * Math.cos(b + 0.6); c['pron' + side] = 1.25 + 0.4 * Math.sin(b);
          c['footY' + side] = -0.76 + 0.12 * Math.sin(a); c['footZ' + side] = -0.12 + 0.2 * Math.cos(a); c['footPitch' + side] = -0.7 + 0.35 * Math.cos(a); c['footX' + side] = 0.06; c['knee' + side] = 0.3;
        }
        return c;
      };
    })(),
  },
};

/** Where `enterCar` ends and `exitCar` starts: the hip point as seen from the place beside the car. */
export const ENTER = { seat: { x: 0.8, y: 0.53, z: 0 } };

// The last key of `enterCar` is the first frame of `drive`, moved to the seat.
{
  const { x, y, z } = ENTER.seat;
  const d = { ...driving, look: 0, nod: -0.14, footPitchR: 0.32 };
  const c = controls(d);
  const last = {};
  for (const [n, v] of Object.entries(c)) last[n] = v;
  last.hipX = x; last.hipY = y - 0.95; last.hipZ = z;
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    last['footX' + side] += s * x; last['footY' + side] += y; last['footZ' + side] += z;
    last['hx' + side] += s * x; last['hy' + side] += y; last['hz' + side] += z;
  }
  const keys = CLIPS.enterCar.keys;
  keys[keys.length - 1][1] = last;
  CLIPS.exitCar.keys = keys.map(([t, k]) => [(CLIPS.enterCar.duration - t) * CLIPS.exitCar.duration / CLIPS.enterCar.duration, k]).reverse();
}
CLIPS.shoot.base = CLIPS.aim.base;
CLIPS.shoot.space = CLIPS.aim.space;
for (const name of ['idle', 'walk', 'run', 'sprint', 'stroll', 'brisk', 'jog', 'crouch', 'sneak', 'turn', 'flee', 'jump', 'fall', 'land', 'aim', 'shoot', 'hit', 'buckle', 'drive']) CLIPS[name].hold = true;
for (const [name, c] of Object.entries(CLIPS)) { c.name = name; c.origin ??= 'ground'; }

/** The public clip names, in the order of DESIGN 6.1. */
export const CLIP_NAMES = ['idle', 'walk', 'run', 'sprint', 'jump', 'fall', 'land', 'turn', 'sit', 'drive', 'enterCar', 'exitCar', 'punch',
  'aim', 'shoot', 'hit', 'knockdown', 'getUp', 'handsUp', 'cower', 'flee', 'phone', 'lieTowel', 'swim', 'tread', 'wave', 'talk', 'buckle', 'collapse', 'crouch', 'sneak', 'roll'];

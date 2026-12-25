/**
 * Plays clips on one person: locomotion blend, clips, cross-fades, look-at, carried things. Three-free.
 * `advance(dt)` moves time and settles promises, `evaluate()` computes the bone transforms; the system
 * calls the second one as often as the distance deserves.
 */
import { CLIPS, CLIP_NAMES, ENTER, GAITS, PACE, SEAT } from './clips.js';
import { Footwork } from './footwork.js';
import { Hold } from './hold.js';
import { LIMBS, collapse, handGone } from './injury.js';
import { Rest } from './rest.js';
import { bake, mirror } from './rig.js';
import { ANKLE, B, BALL, BONE_COUNT, HEEL, forward, identityPose, mul, mulInv, nlerp, rotate, setAxis, setEuler, twoBone } from './skeleton.js';

const JOINTS = B.eyes;                     // bones that turn; the face bones behind them only shift
const N4 = JOINTS * 4;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const approach = (x, to, rate, dt) => to + (x - to) * Math.exp(-rate * dt);

// --- clip bank ----------------------------------------------------------------------------

const bank = new Map();
/** Baked track of a clip; `side` 'R' mirrors it. Baked on first use, about 5 ms. */
export function track(name, side = 'L') {
  const key = name + side;
  let t = bank.get(key);
  if (!t) {
    if (!Object.hasOwn(CLIPS, name)) throw new Error('unknown clip: ' + name);
    t = side === 'R' ? mirror(track(name)) : bake(CLIPS[name], name);
    bank.set(key, t);
  }
  return t;
}
/** @returns {{ duration: number, loop: boolean, origin: 'ground'|'hip' }} of a public clip */
export function clipInfo(name) {
  if (!CLIP_NAMES.includes(name)) throw new Error('unknown clip: ' + name);
  const c = CLIPS[name];
  return { duration: c.duration, loop: !!c.loop, origin: c.origin };
}

// --- locomotion ---------------------------------------------------------------------------

/** The two neighbours in `PACE` for a speed, and the share of the upper one. */
function pace(speed, out) {
  const v = Math.max(0, speed); let i = 0;
  while (i < PACE.length - 2 && v >= PACE[i + 1][1]) i++;
  let k = clamp((v - PACE[i][1]) / (PACE[i + 1][1] - PACE[i][1]), 0, 1);
  if (i === 0) k *= (1.1 / (k + 0.1)) ** 0.3;                 // early into the step, but without an edge at 0 over which a foot would jump
  if (i === 3) k = smooth(0, 1, k);                            // from walking to running
  out.i = i; out.k = k;
  return out;
}
const mix = { i: 0, k: 0 };
/**
 * Blend weights of idle, walk, run and sprint for a speed; they sum to 1.
 * @param {number} speed m/s @param {number[]} [out]
 */
export function gaitWeights(speed, out = [0, 0, 0, 0]) {
  const { i, k } = pace(speed, mix);
  out[0] = out[1] = out[2] = out[3] = 0;
  out[PACE[i][2]] += 1 - k; out[PACE[i + 1][2]] += k;
  return out;
}
const strideOf = (i) => (i === 0 ? 0 : GAITS[PACE[i][0]].stride);
/** Cycles per second at which the feet stand still on the ground. @param {number} legScale leg length ÷ reference */
export function gaitRate(speed, legScale = 1) {
  const { i, k } = pace(speed, mix);
  const stride = (strideOf(i) * (1 - k) + strideOf(i + 1) * k) * legScale;
  return stride > 1e-4 ? speed / stride : 0;
}

// --- scratch ------------------------------------------------------------------------------

const t0 = new Float32Array(16); const v3 = [0, 0, 0]; const e3 = [0, 0, 0]; const pole = [0, 0, 0];
const parts = [0, 0];
const LEFT = 0; const RIGHT = 1;
const pair = (n) => [B[n + 'L'], B[n + 'R']];
const ARM = pair('arm'); const FORE = pair('fore'); const HAND = pair('hand'); const FING = pair('fing');
const THIGH = pair('thigh'); const SHIN = pair('shin'); const FOOT = pair('foot'); const TOE = pair('toe');
const CLAV = pair('clav'); const SHLD = pair('shld'); const ELBOW = pair('elbow'); const HIP = pair('hip'); const KNEE = pair('knee'); const TIP = pair('tip'); const THUMB = pair('thumb');
const HOLDING = [B.armR, B.foreR, B.handR, B.fingR];
/** How the way of the head is shared out: bone, part of the yaw, part of the pitch. */
const LOOK = [[B.chest, 0.14, 0.05], [B.neck, 0.33, 0.35], [B.head, 0.45, 0.5]];
const LEAN = 9;                                              // 1/s
const TOP_SPEED = 12; const TOP_TURN = 12;                 // m/s, rad/s
const acc = identityPose(); const accHips = [0, 0, 0]; const over = identityPose(); const overHips = [0, 0, 0];

/** Sample a baked track at time `t` into q, h. */
function sample(tr, t, q, h) {
  const f = clamp(t * tr.fps, 0, tr.frames - 1); const i = Math.min(tr.frames - 2, Math.floor(f)); const k = f - i;
  const a = i * BONE_COUNT * 4; const b = a + BONE_COUNT * 4; const s = tr.q;
  for (let o = 0; o < N4; o += 4) nlerp(s, a + o, s, b + o, k, q, o);
  for (let o = N4; o < N4 + 12; o++) q[o] = s[a + o] * (1 - k) + s[b + o] * k;
  for (let j = 0; j < 3; j++) h[j] = tr.hips[i * 3 + j] * (1 - k) + tr.hips[i * 3 + 3 + j] * k;
}
const near4 = new Float32Array(4);
/** The same for whoever is looked at closely: through four frames of the track, so that no joint changes its speed from one of them to the next. */
function sampleFine(tr, t, q, h) {
  const f = clamp(t * tr.fps, 0, tr.frames - 1); const i = Math.min(tr.frames - 2, Math.floor(f)); const k = f - i; const last = tr.frames - 1;
  const i0 = i > 0 ? i - 1 : tr.loop ? last - 1 : 0; const i3 = i < last - 1 ? i + 2 : tr.loop ? 1 : last;
  const k2 = k * k; const k3 = k2 * k; const w0 = (-k3 + 2 * k2 - k) / 2; const w1 = (3 * k3 - 5 * k2 + 2) / 2; const w2 = (-3 * k3 + 4 * k2 + k) / 2; const w3 = (k3 - k2) / 2;
  const n = BONE_COUNT * 4; const s = tr.q; const a = i0 * n; const b = i * n; const c = (i + 1) * n; const d = i3 * n;
  for (let o = 0; o < N4; o += 4) {
    // Two frames in a row have the same sign; the ends of a loop may not.
    const x = s[b + o]; const y = s[b + o + 1]; const z = s[b + o + 2]; const w = s[b + o + 3];
    const m0 = s[a + o] * x + s[a + o + 1] * y + s[a + o + 2] * z + s[a + o + 3] * w < 0 ? -w0 : w0; const m2 = s[c + o] * x + s[c + o + 1] * y + s[c + o + 2] * z + s[c + o + 3] * w < 0 ? -w2 : w2; const m3 = s[d + o] * x + s[d + o + 1] * y + s[d + o + 2] * z + s[d + o + 3] * w < 0 ? -w3 : w3;
    let l = 0; for (let j = 0; j < 4; j++) { const r = s[a + o + j] * m0 + s[b + o + j] * w1 + s[c + o + j] * m2 + s[d + o + j] * m3; near4[j] = r; l += r * r; }
    l = 1 / Math.sqrt(l); for (let j = 0; j < 4; j++) q[o + j] = near4[j] * l;
  }
  for (let o = N4; o < N4 + 12; o++) q[o] = s[b + o] * (1 - k) + s[c + o] * k;
  const p = tr.hips; for (let j = 0; j < 3; j++) h[j] = p[i0 * 3 + j] * w0 + p[i * 3 + j] * w1 + p[i * 3 + 3 + j] * w2 + p[i3 * 3 + j] * w3;
}
/** Add a pose with weight w to a running sum that started with `begin`. */
function addPose(q, h, w, first) {
  if (first) { for (let i = 0; i < N4 + 12; i++) acc[i] = q[i] * w; for (let j = 0; j < 3; j++) accHips[j] = h[j] * w; return; }
  for (let o = 0; o < N4; o += 4) {
    const s = acc[o] * q[o] + acc[o + 1] * q[o + 1] + acc[o + 2] * q[o + 2] + acc[o + 3] * q[o + 3] < 0 ? -w : w;
    acc[o] += q[o] * s; acc[o + 1] += q[o + 1] * s; acc[o + 2] += q[o + 2] * s; acc[o + 3] += q[o + 3] * s;
  }
  for (let i = N4; i < N4 + 12; i++) acc[i] += q[i] * w;
  for (let j = 0; j < 3; j++) accHips[j] += h[j] * w;
}

const UPPER = new Float32Array(BONE_COUNT);
for (const [n, w] of Object.entries({ spine: 0.35, chest: 0.8, neck: 1, head: 1, clavL: 1, clavR: 1, armL: 1, armR: 1, foreL: 1, foreR: 1, handL: 1, handR: 1, fingL: 1, fingR: 1, eyes: 1, lids: 1, jaw: 1 })) UPPER[B[n]] = w;

// Right arm that pulls a trolley, right arm on a stick: local rotations of arm, forearm, hand.
const HOLD = (() => {
  const make = (swing, out, elbow, pron) => { const q = new Float32Array(16); setAxis(t0, 0, 0, swing); setAxis(t0, 4, 2, out); mul(t0, 0, t0, 4, q, 0); setAxis(q, 4, 0, elbow); setAxis(t0, 0, 1, pron); mul(q, 4, t0, 0, q, 4); setAxis(q, 8, 0, 0); setAxis(q, 12, 2, -1.45); return q; };
  return { trolley: make(-0.42, 0.2, 0.12, 0.9), stick: make(0.12, 0.2, 0.62, 0.8) };
})();

// ------------------------------------------------------------------------------------------

export class Animator {
  /**
   * @param {object} skel from `buildSkeleton` @param {object} person from `makePerson`
   */
  constructor(skel, person) {
    this.skel = skel; this.person = person;
    this.q = identityPose(); this.hips = [0, skel.hipHeight, 0];
    // The pose before what `evaluate` lays on top of it (hold, look, root turn, rest on the ground), and that root turn.
    this.baseQ = new Float32Array(N4); this.baseH = [0, skel.hipHeight, 0]; this.root = Float32Array.of(0, 0, 0, 1);
    this.P = new Float32Array(BONE_COUNT * 3); this.Q = new Float32Array(BONE_COUNT * 4);
    /** 3 × 4 matrices from the bind pose to the present one, row by row. */
    this.skin = new Float32Array(BONE_COUNT * 12);
    this.speed = 0; this.turn = 0; this.wantSpeed = 0; this.wantTurn = 0;
    this.phase = person.manner.phase; this.idleTime = person.manner.phase * 7; this.turnPhase = 0;
    this.weights = [1, 0, 0, 0]; this.turnWeight = 0;
    // Leaning into a turn and into a start, rad, and how fast that changes. Which way he goes, seen from where he faces: `way` as told, the part the pelvis turns to, 1 forward … −1 backward.
    this.roll = 0; this.rollV = 0; this.tip = 0; this.tipV = 0; this.wantWay = 0; this.pelvis = 0; this.ahead = 1; this.lively = 0; this.stillFor = 0;
    /** Keeps his feet where he puts them: see `stand`. */
    this.feet = null;
    this.clip = null; this.upper = null; this.frozen = false;
    this.fade = null; this.fadeQ = new Float32Array(N4); this.fadeH = [0, 0, 0]; this.fadeR = new Float32Array(4);
    this.rest = new Rest(person, skel); this.shift = [0, 0, 0]; this.shiftW = 0;
    this.fall = null;                                          // how the last knockdown went
    this.look = { on: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, wyaw: 0, wpitch: 0 };
    this.steer = 0;
    /** Harm: how far each arm hangs and each leg fails, 0…1, now and wanted; `cuts`: limbs that are off (names of `LIMBS`). */
    this.slack = [0, 0]; this.wantSlack = [0, 0]; this.lame = [0, 0]; this.wantLame = [0, 0]; this.cuts = null;
    /** Height of the ground under each foot over that under the origin, wanted and now; the system measures it for those near the camera. */
    this.floors = [0, 0]; this.floorNow = [0, 0];
    /** Crouching: how far, 0…1, wanted and now. What he holds: see `hold.js`; null until he has held anything. */
    this.wantCrouch = 0; this.crouch = 0; this.hold = null;
    this.blink = 1.2 + 2 * person.manner.phase; this.blinks = person.seed % 97;
    this.held = person.outfit.items.find((i) => i.kind === 'trolley' || i.kind === 'stick')?.kind || null;
    this.holding = 1; this.phoneOut = 0;
    const { over, bottom } = person.outfit;                    // arms clear of a stout body and of wide clothes
    this.armOut = Math.max(0, (person.shape.girth - 0.97) * 0.24) + (over ? 0.02 : 0) + (over?.kind === 'tied' ? 0.07 : 0) + (bottom.kind === 'dress' || bottom.kind === 'skirt' ? 0.04 : 0);
    this.stoop = person.stoop; this.dirty = true;
    this.origin = 'ground';
    this.evaluate();
  }

  /**
   * Remember the pose shown now; the next one starts from it and the difference dies away. What `evaluate` lays on top
   * of a pose is kept out of it, or it would count twice.
   */
  _startFade(seconds, origin) {
    if (this.feet) this.feet.cut = seconds > 0;
    if (!(seconds > 0)) { this.fade = null; return; }
    this.fade = { t: 0, d: seconds, fresh: true, freshRoot: true, same: origin === this.origin };
    this.fadeQ.set(this.baseQ); this.fadeR.set(this.root); this.rest.hold();
    for (let j = 0; j < 3; j++) this.fadeH[j] = this.baseH[j];
  }

  _interrupt(slot) {
    const c = this[slot];
    this[slot] = null;
    if (c && c.resolve) { const r = c.resolve; c.resolve = null; r(false); }
  }

  /** See `docs/systems/characters.md`, `play`. */
  play(name, { fade = 0.2, loop, speed = 1, side = 'L', seat = null, dir = null, ground = null, layer = 'full', floor, wheel, time = 0, heading = 0 } = {}) {
    if (!CLIP_NAMES.includes(name)) throw new Error('unknown clip: ' + name);
    let use = name; let yaw = 0; let tilt = null;
    if (name === 'knockdown' || name === 'collapse') {
      // `dir`: which way the body is pushed (world x, z). It falls that way: backwards or forwards, turned by the rest.
      let way = Math.PI;                                       // 0 = to the front
      if (dir && (dir.x || dir.z)) way = Math.atan2(dir.x, -dir.z) - heading;
      way = Math.atan2(Math.sin(way), Math.cos(way));
      const front = name === 'knockdown' && Math.abs(way) < Math.PI / 2 - 0.15;
      if (front) use = 'knockdownFront';
      yaw = front ? way : way > 0 ? way - Math.PI : way + Math.PI; if (name === 'collapse' && !front) yaw = clamp(yaw, -0.9, 0.9);
      if (ground) tilt = [ground.x * Math.cos(heading) + ground.z * Math.sin(heading), ground.y, -ground.x * Math.sin(heading) + ground.z * Math.cos(heading)];
      this.fall = { front, yaw, tilt };
    } else if (name === 'getUp' && this.fall) {
      if (this.fall.front) use = 'getUpFront';
      ({ yaw, tilt } = this.fall);
    }
    const tr = track(use, side);
    const spec = tr.spec;
    const upper = layer === 'upper';
    const slot = upper ? 'upper' : 'clip';
    this._interrupt(slot);
    if (!upper) { this._startFade(fade, tr.origin); this.origin = tr.origin; this.frozen = false; if (name !== 'knockdown' && name !== 'collapse' && name !== 'getUp') this.fall = null; }
    const c = {
      name, tr, t: clamp(time, 0, tr.duration), speed, loop: loop ?? tr.loop, ended: false, resolve: null, weight: upper && fade > 0 ? 0 : 1, fade: Math.max(1e-3, fade),
      yaw, tilt, seat, release: spec.release, leaving: false, floor: floor ?? spec.floor, wheel: spec.wheel || (spec.enter && wheel) ? { ...SEAT.wheel, ...wheel } : null, spec,
    };
    this[slot] = c;
    if (!upper && !(fade > 0)) this.holding = this._holds() ? 1 : 0;
    this._phone();
    this.dirty = true;
    return new Promise((resolve) => { c.resolve = resolve; });
  }

  /** End the clip (or the upper-body clip) and go back to locomotion. */
  stop(fade = 0.25, layer = 'full') {
    if (layer === 'upper') { if (this.upper) { this.upper.leaving = true; this.upper.fade = Math.max(1e-3, fade); } return; }
    if (!this.clip && !this.frozen) return;
    this._interrupt('clip');
    this._startFade(fade, 'ground');
    this.origin = 'ground'; this.frozen = false; this.fall = null; this.dirty = true;
  }

  setPose(name) {
    this.play(name, { fade: 0 });
    const c = this.clip;
    c.ended = !c.loop; c.speed = 0;
    this._interrupt('upper');
    this.holding = this.held && c.spec.carry ? 1 : 0; this._phone();
    this.frozen = false; this.look.wyaw = this.look.wpitch = 0; this.look.yaw = this.look.pitch = 0;
    this.dirty = true;
    this.evaluate();
    this.frozen = true;
    // The pose stands: there is nothing left to wait for.
    if (c.resolve) { const r = c.resolve; c.resolve = null; r(true); }
  }

  /** Does the right hand keep the trolley or the stick? Not in clips that need the hands (`carry` in `clips.js`). */
  _holds() {
    const c = this.clip; const u = this.upper;
    if (!this.held || (c && !c.spec.carry) || this.speed >= 2.6 || handGone(this.cuts, 1)) return false;
    return !(u && !u.leaving && !u.spec.carry && this.speed < 0.3);   // on the way nobody lets go of it
  }

  _phone() {
    const c = this.clip; const u = this.upper;
    this.phoneOut = (c && c.spec.item === 'phone') || (u && u.spec.item === 'phone' && u.weight > 0.5) ? 1 : 0;
  }

  /** Beyond what a person can do is clamped; what is not a number counts as 0. */
  setLocomotion(speed, turn = 0, way = 0) {
    this.wantWay = way || 0; this.wantSpeed = clamp(speed, 0, TOP_SPEED) || 0; this.wantTurn = clamp(turn, -TOP_TURN, TOP_TURN) || 0;
    const c = this.clip;
    if (!c) return;
    const moving = this.wantSpeed > 0.05 || Math.abs(this.wantTurn) > 0.05;
    if ((c.release === 'end' && (this.frozen ? moving : c.ended)) || (c.release === 'move' && moving && (c.loop || c.ended))) this.stop(0.22);
  }

  /** Where he is drawn in this frame, m and rad, so that his feet stay in the world; NaN: nobody looks that closely, or he does not stand on the ground. */
  stand(x, z, heading) { if (!(x === x)) { this.feet = null; return; } (this.feet ||= new Footwork(this)).stand(x, z, heading); }

  /** Advance time. @returns {boolean} whether the pose changes */
  advance(dt) {
    if (this.frozen) return this.dirty;
    if (dt <= 0) return this.dirty;
    if (this.feet && this.speed < 0.08 && this.wantSpeed > 0.12) this.phase = this.feet.next();
    this.speed = approach(this.speed, this.wantSpeed, 9, dt); if (Math.abs(this.speed - this.wantSpeed) < 0.01) this.speed = this.wantSpeed;
    this.turn = approach(this.turn, this.wantTurn, 7, dt);
    const m = this.person.manner;
    gaitWeights(this.speed, this.weights);
    this.crouch = approach(this.crouch, this.wantCrouch, 11, dt); if (Math.abs(this.crouch - this.wantCrouch) < 0.004) this.crouch = this.wantCrouch;
    let steps = gaitRate(this.speed, this.skel.legScale); if (this.speed > 0.15) steps *= clamp(this.wantSpeed / this.speed, 0.25, 1.7);   // the pose follows the speed a little late, the steps do not
    if (this.crouch > 0) steps += (this.wantSpeed / (GAITS.sneak.stride * this.skel.legScale) - steps) * this.crouch;
    this.phase = (this.phase + dt * steps) % 1;
    this.idleTime += dt * m.tempo * (1 - 0.15 * m.drift);
    const still = 1 - smooth(0.1, 0.7, this.speed);
    this.turnWeight = approach(this.turnWeight, still * smooth(0.25, 1.1, Math.abs(this.turn)), 10, dt);
    this.turnPhase = (this.turnPhase + dt * clamp(Math.abs(this.turn) * 0.6, 0.7, 1.9) / CLIPS.turn.duration) % 1;
    // Leaning: a spring that does not swing over, so that a sharp turn does not whip the head to the side.
    const bank = clamp(Math.atan(this.speed * this.wantTurn / 9.81) * 0.5, -0.2, 0.2); const tip = clamp((this.wantSpeed - this.speed) * 0.35, -0.13, 0.15) * Math.cos(this.wantWay);
    const o = LEAN * dt; const x = Math.exp(-o);
    let d = this.roll - bank; let j = (this.rollV + LEAN * d) * dt; this.rollV = (this.rollV - LEAN * j) * x; this.roll = bank + (d + j) * x;
    d = this.tip - tip; j = (this.tipV + LEAN * d) * dt; this.tipV = (this.tipV - LEAN * j) * x; this.tip = tip + (d + j) * x;
    this._ways(dt); if (this.feet) this.feet.dt += dt;
    this.stillFor = this.wantSpeed < 0.05 && Math.abs(this.wantTurn) < 0.05 && !this.clip ? this.stillFor + dt : 0; this.lively = approach(this.lively, this.feet && this.stillFor > 0 ? 1 : 0, 4, dt);
    this._run('clip', dt); this._run('upper', dt); this.hold?.advance(dt);
    if (this.fade) { this.fade.t += dt; if (this.fade.t >= this.fade.d) this.fade = null; }
    const k = this.look; const rate = 1 - Math.exp(-6.5 * dt);
    if (!k.on) k.wyaw = this.clip ? 0 : clamp(-this.turn * 0.22, -0.45, 0.45);   // eyes and head go into the turn first
    k.yaw += (k.wyaw - k.yaw) * rate; k.pitch += (k.wpitch - k.pitch) * rate;
    this.holding = approach(this.holding, this._holds() ? 1 : 0, 8, dt);
    this._phone();
    for (let i = 0; i < 2; i++) { this.slack[i] = approach(this.slack[i], this.wantSlack[i], 6, dt); this.lame[i] = approach(this.lame[i], this.wantLame[i], 5, dt); }
    for (let i = 0; i < 2; i++) { this.floorNow[i] = approach(this.floorNow[i], this.floors[i], 13, dt); if (Math.abs(this.floorNow[i]) < 0.004) this.floorNow[i] = this.floors[i]; }
    // A blink every two to six seconds, now and then two of them.
    if ((this.blink -= dt) < -0.17) { this.blinks = (this.blinks * 31 + 17) % 101; this.blink = this.blinks < 14 ? 0.12 : 1.8 + this.blinks * 0.042; }
    this.dirty = true;
    return true;
  }

  /** Sideways and backwards: the pelvis turns to where he goes, or away from it when he goes back; the feet do the rest. */
  _ways(dt) {
    const w = this.wantSpeed > 0.2 ? this.wantWay : 0; let to = w; let ahead = 1;
    if (Math.abs(w) > (this.ahead < 0 ? 1.66 : 1.85)) { to = w - Math.sign(w) * Math.PI; ahead = -1; }
    this.pelvis = approach(this.pelvis, to, 9, dt); this.ahead = approach(this.ahead, ahead, 9, dt);
    if (Math.abs(this.pelvis - to) < 0.003) this.pelvis = to; if (Math.abs(this.ahead - ahead) < 0.003) this.ahead = ahead;
  }

  /** Time of one clip, and the end of it. */
  _run(slot, dt) {
    const c = this[slot];
    if (!c) return;
    if (slot === 'upper') {
      c.weight = clamp(c.weight + (c.leaving ? -dt : dt) / c.fade, 0, 1);
      if (c.leaving && c.weight === 0) { this._interrupt('upper'); return; }
    }
    if (c.ended) return;
    c.t += dt * c.speed;
    const T = c.tr.duration;
    if (c.loop) { if (T > 0 && c.t >= T) c.t %= T; } else if (c.t >= T) {
      c.t = T; c.ended = true;
      if (slot === 'upper' && c.release === 'end') c.leaving = true;
      if (c.resolve) { const r = c.resolve; c.resolve = null; r(true); }
    }
  }

  /** Turn of head and eyes, + to the left and up, without a point to look at. */
  glance(yaw, pitch) { const k = this.look; k.on = true; k.wyaw = clamp(yaw, -1.3, 1.3); k.wpitch = clamp(pitch, -0.7, 0.75); }

  /** What he holds in his hands, as `Hold.what`, or null. */
  setHold(what) { if (!what && !this.hold) return; (this.hold ||= new Hold(this)).what = what; if (!what) this.hold.loaded = -1; this.dirty = true; }

  /** Point to look at in the character's own frame, or null. */
  aimHead(x, y, z) {
    const k = this.look;
    if (x === null) { k.on = false; k.wyaw = k.wpitch = 0; return; }
    const h = B.head * 3;
    const dx = x - this.P[h]; const dy = y - (this.P[h + 1] + 0.075 * this.skel.headScale); const dz = z - this.P[h + 2];
    const yaw = Math.atan2(-dx, -dz); const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const giveUp = 1 - smooth(1.9, 2.5, Math.abs(yaw));        // does not twist the neck to look behind
    k.on = true; k.wyaw = clamp(yaw, -1.3, 1.3) * giveUp; k.wpitch = clamp(pitch, -0.7, 0.75) * giveUp;
  }

  /** Compute positions, rotations and skin matrices. */
  evaluate() {
    const { q, hips, skel } = this; const c = this.clip; const m = this.person.manner;
    const leg = skel.legScale; const pick = this.feet ? sampleFine : sample;
    if (c) {
      pick(c.tr, c.t, q, hips);
    } else {
      const low = smooth(0, 1, this.crouch); const { i, k } = pace(this.speed, mix); parts[0] = (1 - k) * (1 - low); parts[1] = k * (1 - low);
      let first = true;
      for (let n = 0; n < 2; n++) {
        const g = i + n; let w = parts[n];
        if (w <= 0.001) continue;
        const tr = track(PACE[g][0]);
        pick(tr, g === 0 ? this.idleTime % tr.duration : this.phase * tr.duration, over, overHips);
        if (g === 0 && this.turnWeight > 0.01) { addPose(over, overHips, w * (1 - this.turnWeight), first); first = false; const tt = track('turn', this.turn > 0 ? 'R' : 'L'); pick(tt, this.turnPhase * tt.duration, over, overHips); w *= this.turnWeight; }
        addPose(over, overHips, w, first); first = false;
      }
      if (low > 0.001) {                                       // bent low: still, or stealing along
        const go = smooth(0.05, 0.7, this.speed);
        if (go < 0.999) { const tr = track('crouch'); pick(tr, this.idleTime % tr.duration, over, overHips); addPose(over, overHips, low * (1 - go), first); first = false; }
        if (go > 0.001) { const tr = track('sneak'); pick(tr, this.phase * tr.duration, over, overHips); addPose(over, overHips, low * go, first); }
      }
      for (let o = 0; o < N4; o += 4) { const n = 1 / Math.hypot(acc[o], acc[o + 1], acc[o + 2], acc[o + 3]); q[o] = acc[o] * n; q[o + 1] = acc[o + 1] * n; q[o + 2] = acc[o + 2] * n; q[o + 3] = acc[o + 3] * n; }
      for (let i = N4; i < N4 + 12; i++) q[i] = acc[i];
      hips[0] = accHips[0]; hips[1] = accHips[1]; hips[2] = accHips[2];
      this._manner(m);
    }
    for (let j = 0; j < 3; j++) hips[j] *= leg;
    if (c && c.seat && c.spec.enter) this._reachSeat(c);
    if (this.upper) this._blendUpper(this.upper);
    if (this.fade) this._applyFade(this.fade);
    const aside = !c && (this.pelvis !== 0 || this.ahead !== 1) ? clamp(-this.pelvis * 0.66, -0.95, 0.95) : 0;
    if (aside) { setAxis(t0, 0, 1, aside); mul(q, 0, q, B.spine * 4, t0, 4); mul(t0, 0, q, 0, q, 0); mulInv(q, 0, t0, 4, q, B.spine * 4); rotate(t0, 0, hips[0], hips[1], hips[2], v3); hips[0] = v3[0]; hips[2] = v3[2]; }
    for (let i = 0; i < N4; i++) this.baseQ[i] = q[i];
    for (let j = 0; j < 3; j++) this.baseH[j] = hips[j];
    if (this.lively > 0.01 && !c) this._alive(this.lively);
    // From here on: layers that every pose gets anew. They stay out of the pose a fade starts from.
    if (this.held && this.holding > 0.01) for (let j = 0; j < 4; j++) { const b = HOLDING[j] * 4; nlerp(q, b, HOLD[this.held], j * 4, 0.94 * this.holding, q, b); }
    this._look();
    const holds = this.hold?.on; if (holds) this.hold.brace(q);
    this._turnRoot(c);
    forward(skel, q, hips[0], hips[1], hips[2], this.P, this.Q);
    const left = this.fade ? 1 - smooth(0, this.fade.d, this.fade.t) : 0;
    if (c && (c.spec.lies || c.spec.rises)) {
      const s = c.t / c.tr.duration;
      this.rest.solve(this.P, this.Q, c.tilt, c.spec.rises ? 1 - smooth(0.6, 0.95, s) : c.loop ? 1 : smooth(0, 0.3, s), left, !c.spec.space);
    } else if (left > 0) this.rest.fade(this.P, this.Q, left); else this.rest.clear();
    if (c) this._limbs(c); else { this._ground(); if (this.pelvis !== 0 || this.ahead !== 1) this._sidle(aside); }
    if (this.feet) this.feet.solve(Boolean(c));
    if (holds) this.hold.solve();
    if (!(c && (c.spec.lies || c.spec.rises))) for (let i = 0; i < 2; i++) if (this.slack[i] > 0.01) this._hang(i);
    if (this.blink < 0) q[B.lids * 4] = Math.max(q[B.lids * 4], 1 - Math.abs(this.blink + 0.085) / 0.085);
    this._prop();
    this._skin();
    this.dirty = false;
  }

  /** Personal way of walking and standing. */
  _manner(m) {
    const q = this.q; const w = 1 - this.weights[0];
    if (w > 0.05 && m.arms !== 1) { const k = clamp(1 - (m.arms - 1), 0.7, 1.3) - 1; if (k > 0) for (let i = 0; i < 2; i++) { const b = ARM[i] * 4; setAxis(t0, 0, 0, 0.05); nlerp(q, b, t0, 0, k * w, q, b); } }
    this.hips[0] *= 1 + (m.sway - 1) * w;
    if (this.person.female && w > 0.05) { setAxis(t0, 0, 2, 0.035 * w * Math.sin(2 * Math.PI * (this.phase - 0.06))); mul(q, 0, t0, 0, q, 0); mulInv(t0, 0, q, B.spine * 4, q, B.spine * 4); }
    if (this.armOut > 0.01) for (let i = 0; i < 2; i++) { const b = ARM[i] * 4; setAxis(t0, 0, 2, i ? this.armOut : -this.armOut); mul(t0, 0, q, b, q, b); }
    if (this.stoop > 0) {
      setAxis(t0, 0, 0, -0.2 * this.stoop); mul(q, B.spine * 4, t0, 0, q, B.spine * 4);
      setAxis(t0, 0, 0, -0.26 * this.stoop); mul(q, B.chest * 4, t0, 0, q, B.chest * 4);
      setAxis(t0, 0, 0, 0.4 * this.stoop); mul(q, B.neck * 4, t0, 0, q, B.neck * 4);
      this.hips[1] -= 0.012 * this.stoop;
    }
    for (let i = 0; i < 2; i++) if (this.lame[i] > 0.01) {      // sinks and leans over the leg that hurts while he stands on it
      const on = this.lame[i] * (w > 0.05 ? smooth(-0.2, 0.8, Math.cos(2 * Math.PI * (this.phase - (i ? 0.75 : 0.25)))) : 0.35); const s = i ? 1 : -1;
      this.hips[1] -= 0.05 * on; this.hips[0] -= s * 0.02 * on;
      setAxis(t0, 0, 2, s * 0.1 * on); mul(q, B.spine * 4, t0, 0, q, B.spine * 4); setAxis(t0, 0, 0, -0.14 * on); mul(q, B.chest * 4, t0, 0, q, B.chest * 4);
    }
  }

  /** Who stands is never quite still: he breathes, the fingers give, now and then he looks round. For the one the camera follows. */
  _alive(w) {
    const { q } = this; this.hips[0] *= 1 + 0.5 * w * this.weights[0]; const t = this.idleTime; const breath = Math.sin(t * 1.75);
    setAxis(t0, 0, 0, 0.02 * breath * w); mul(q, B.chest * 4, t0, 0, q, B.chest * 4); setAxis(t0, 0, 0, -0.016 * breath * w); mul(q, B.neck * 4, t0, 0, q, B.neck * 4);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1; const a = t * (i ? 0.83 : 0.71) + i * 2.1;
      setAxis(t0, 0, 2, s * (0.14 * Math.sin(a) + 0.1 * Math.sin(a * 2.7)) * w); mul(q, FING[i] * 4, t0, 0, q, FING[i] * 4);
      setEuler(t0, 0, (0.035 * Math.sin(a * 0.9) + 0.012 * breath) * w, 0, s * 0.014 * (1 + breath) * w); mul(q, FORE[i] * 4, t0, 0, q, FORE[i] * 4);
    }
    const n = Math.floor(t / 9); const u = t - n * 9; if (this.stillFor < 3 || u > 3.4) return;
    const way = ((n * 37) % 11) / 5.5 - 1; const g = smooth(0, 0.7, u) * (1 - smooth(2.4, 3.4, u)) * w * way;
    setEuler(t0, 0, 0, -0.16 * g, 0); mul(q, B.chest * 4, t0, 0, q, B.chest * 4); setEuler(t0, 0, -0.05 * Math.abs(g), -0.5 * g, 0); mul(q, B.head * 4, t0, 0, q, B.head * 4);
  }

  _blendUpper(u) {
    (this.feet ? sampleFine : sample)(u.tr, u.t, over, overHips);
    const { q } = this;
    // The trunk keeps its own sway; the pelvis of the clip is folded into the spine, so that arms keep their aim.
    mul(over, 0, over, B.spine * 4, over, B.spine * 4);
    const w = u.weight * u.weight * (3 - 2 * u.weight);
    for (let i = 1; i < JOINTS; i++) if (UPPER[i]) nlerp(q, i * 4, over, i * 4, w * UPPER[i], q, i * 4);
    for (let i = N4; i < N4 + 12; i++) q[i] += (over[i] - q[i]) * w;
  }

  _applyFade(f) {
    const { q, fadeQ, hips, fadeH } = this;
    if (f.fresh) {                                              // difference to the first new pose
      f.fresh = false;
      for (let o = 0; o < N4; o += 4) { mulInv(q, o, fadeQ, o, fadeQ, o); if (fadeQ[o + 3] < 0) for (let j = 0; j < 4; j++) fadeQ[o + j] = -fadeQ[o + j]; }
      for (let j = 0; j < 3; j++) fadeH[j] = f.same ? fadeH[j] - hips[j] : 0;
    }
    const k = 1 - smooth(0, f.d, f.t);
    for (let o = 0; o < N4; o += 4) {
      const x = fadeQ[o] * k; const y = fadeQ[o + 1] * k; const z = fadeQ[o + 2] * k; const w = 1 + (fadeQ[o + 3] - 1) * k; const n = 1 / Math.hypot(x, y, z, w);
      t0[0] = x * n; t0[1] = y * n; t0[2] = z * n; t0[3] = w * n;
      mul(q, o, t0, 0, q, o);
    }
    for (let j = 0; j < 3; j++) hips[j] += fadeH[j] * k;
  }

  _look() {
    const { q } = this; const k = this.look;
    if (Math.abs(k.yaw) > 0.003 || Math.abs(k.pitch) > 0.003) {
      for (let i = 0; i < 3; i++) { const l = LOOK[i]; const b = l[0] * 4; setEuler(t0, 0, k.pitch * l[2], k.yaw * l[1], 0); mul(q, b, t0, 0, q, b); }
    }
    // The eyes lead: they go where the head has not arrived yet.
    q[N4] = clamp(q[N4] + (k.wyaw - k.yaw * 0.9) * 0.9, -0.6, 0.6); q[N4 + 1] = clamp(q[N4 + 1] + (k.wpitch - k.pitch * 0.85) * 0.8, -0.5, 0.5);
  }

  /** What turns the whole body about its origin: leaning into a turn, the way of a fall, the slope of the ground. */
  _turnRoot(c) {
    const { root, fadeR, fade: f } = this;
    root[0] = root[1] = root[2] = 0; root[3] = 1;
    if (!c) setEuler(root, 0, -this.tip, 0, -this.roll);
    else if (c.yaw || c.tilt) this._fallen(c, root);
    if (f) {                                                  // goes over from the turn that was shown, like the pose
      if (f.freshRoot) { f.freshRoot = false; mulInv(root, 0, fadeR, 0, fadeR, 0); }
      t0[4] = t0[5] = t0[6] = 0; t0[7] = 1;
      nlerp(t0, 4, fadeR, 0, 1 - smooth(0, f.d, f.t), t0, 0); mul(root, 0, t0, 0, root, 0);
    }
    if (Math.abs(root[3]) > 0.9999999) return;
    mul(root, 0, this.q, 0, this.q, 0);
    rotate(root, 0, this.hips[0], this.hips[1], this.hips[2], this.hips);
  }

  _fallen(c, out) {
    const s = c.t / c.tr.duration; const rises = c.spec.rises;
    const k = rises ? 1 - smooth(0.2, 0.95, s) : smooth(0.03, 0.42, s);
    if (c.tilt) {                                             // lie on the slope
      const x = c.tilt[0]; const y = c.tilt[1]; const z = c.tilt[2]; const g = rises ? 1 - smooth(0.15, 0.6, s) : smooth(0.2, 0.6, s);
      t0[8] = z * g; t0[9] = 0; t0[10] = -x * g; t0[11] = 1 + y; const n = Math.hypot(t0[8], t0[10], t0[11]);
      for (let i = 8; i < 12; i++) t0[i] /= n;
    } else { t0[8] = t0[9] = t0[10] = 0; t0[11] = 1; }
    setAxis(t0, 12, 1, -c.yaw * k);
    mul(t0, 8, t0, 12, out, 0);
  }

  /** `enterCar`, `exitCar`: bend the way of the hips to the real seat; the feet follow when they are inside. */
  _reachSeat(c) {
    const k = this.skel.legScale; const s = c.tr.mirrored ? -1 : 1; const seat = ENTER.seat;
    const w = smooth(0, 1, clamp(Math.abs(this.hips[0]) / (seat.x * k), 0, 1));
    this.shift[0] = c.seat.x - s * seat.x * k; this.shift[1] = c.seat.y - seat.y * k; this.shift[2] = c.seat.z - seat.z * k;
    this.shiftW = w;
    for (let j = 0; j < 3; j++) this.hips[j] += w * this.shift[j];
  }

  /** Corrections after the forward pass: feet on the floor of the car, hands on the wheel. */
  _limbs(c) {
    const { P, skel } = this; const k = skel.legScale;
    if (c.spec.enter && c.seat) {
      const reach = ENTER.seat.x * k;
      for (let side = LEFT; side <= RIGHT; side++) {
        const f = FOOT[side] * 3; const from = (side ? 0.09 : -0.09) * k; const x = P[f] - this.shiftW * this.shift[0];
        const w = clamp(Math.abs(x - from) / reach, 0, 1);
        let y = P[f + 1] + (w - this.shiftW) * this.shift[1]; let z = P[f + 2] + (w - this.shiftW) * this.shift[2];
        if (c.floor !== undefined && w > 0) {                  // inside they come to the floor of this car, where `drive` has them
          const m = smooth(0.75, 1, w); const lift = -c.floor + SEAT.floor * k; y += lift * m; z += (c.seat.z + (z - c.seat.z) * lerpFloor(c.floor) - z) * m;
        }
        this._leg(side, P[f] + (w - this.shiftW) * this.shift[0], y, z);
      }
      if (c.wheel) this._rim(c.wheel, smooth(0.8, 1, this.shiftW) * smooth(0.7, 1, c.tr.spec.reverse ? 1 - c.t / c.tr.duration : c.t / c.tr.duration), P[0], P[1], P[2]);
      return;
    }
    if (c.floor !== undefined && c.spec.floor !== undefined) {
      const fade = this.fade ? smooth(0, this.fade.d, this.fade.t) : 1;
      for (let side = LEFT; side <= RIGHT; side++) {
        const f = FOOT[side] * 3; const y = P[f + 1];
        const want = -c.floor + (y / k + c.spec.floor) * k;
        // On a higher seat the feet come nearer.
        const z = P[f + 2] * lerpFloor(c.floor);
        this._leg(side, P[f], y + (want - y) * fade, P[f + 2] + (z - P[f + 2]) * fade);
      }
    }
    if (c.wheel) this._rim(c.wheel, this.fade ? smooth(0, this.fade.d, this.fade.t) : 1, 0, 0, 0);
  }

  /** Both hands on a wheel, the hip point of the seat at `hx hy hz`; `w`: how far they have come to it. */
  _rim({ x, y, z, radius, tilt }, w, hx, hy, hz) {
    if (w > 0.001) {
      const { P } = this;
      for (let side = LEFT; side <= RIGHT; side++) {
        const s = side ? 1 : -1; const a = s * 1.2 + clamp(this.steer, -1.6, 1.6);       // clockwise from the top, as the driver sees it
        const u = Math.cos(a) * radius;
        e3[0] = x + Math.sin(a) * radius + s * 0.02; e3[1] = y + u * Math.cos(tilt) - 0.025; e3[2] = z - u * Math.sin(tilt) + 0.075;
        e3[0] += hx; e3[1] += hy; e3[2] += hz; const h = HAND[side] * 3; for (let j = 0; j < 3; j++) e3[j] = P[h + j] + (e3[j] - P[h + j]) * w;
        pole[0] = s * 0.75; pole[1] = -1; pole[2] = 0.25;
        this._arm(side, e3, pole);
      }
    }
  }

  /** The feet stand on kerbs, steps and slopes, the hips as low as the lower foot asks for; and while gaits are blended a foot can dip into the ground: lift it out. */
  _ground() {
    const { P, Q, floorNow: fl } = this; const k = this.skel.legScale;
    if (fl[0] || fl[1]) {
      const drop = Math.min(0, fl[0], fl[1]); if (drop) for (let b = 0; b < BONE_COUNT; b++) if (b !== B.prop) P[b * 3 + 1] += drop;
      for (let side = LEFT; side <= RIGHT; side++) { const up = fl[side] - drop; const f = FOOT[side] * 3; if (up > 0.002) this._leg(side, P[f], P[f + 1] + up, P[f + 2]); }
      return;
    }
    for (let side = LEFT; side <= RIGHT; side++) {
      const f = FOOT[side];
      rotate(Q, f * 4, BALL[0], BALL[1], BALL[2], v3); let low = Math.min(0, P[f * 3 + 1] + v3[1] * k);
      rotate(Q, f * 4, HEEL[0], HEEL[1], HEEL[2], v3); low = Math.min(low, P[f * 3 + 1] + v3[1] * k);
      if (low < -0.003) this._leg(side, P[f * 3], P[f * 3 + 1] - low, P[f * 3 + 2]);
    }
  }

  /** The feet go the way he goes, not the way he faces: their travel is turned by what the pelvis has not turned, and reversed when he steps back. `yaw`: of the pelvis. */
  _sidle(yaw) {
    const { P, Q } = this; const rem = this.pelvis + yaw; const c = Math.cos(yaw); const s = Math.sin(yaw); const back = (1 - this.ahead) / 2;
    for (let side = LEFT; side <= RIGHT; side++) {
      const f = FOOT[side] * 3; const x = c * P[f] - s * P[f + 2]; const go = (s * P[f] + c * P[f + 2]) * this.ahead;
      const nx = x - go * Math.sin(rem); const nz = go * Math.cos(rem);
      this._leg(side, c * nx + s * nz, P[f + 1], c * nz - s * nx);
      if (back > 0.01) { const b = FOOT[side] * 4; const y = Math.atan2(2 * (Q[b + 3] * Q[b + 1] + Q[b] * Q[b + 2]), 1 - 2 * (Q[b + 1] * Q[b + 1] + Q[b] * Q[b])); setAxis(t0, 0, 1, y); nlerp(Q, b, t0, 0, 0.6 * back, Q, b); this._place(TOE[side], FOOT[side], true); }
    }
  }

  _leg(side, x, y, z) {
    const { P, Q, skel } = this; const t = THIGH[side]; const s = SHIN[side]; const f = FOOT[side]; const toe = TOE[side];
    // The knee stays on the side where it is.
    const i = s * 3; for (let j = 0; j < 3; j++) { v3[j] = P[t * 3 + j]; pole[j] = P[i + j] - (P[t * 3 + j] + P[f * 3 + j]) / 2; }
    if (!this.clip) { rotate(Q, 0, 0, 0, -0.06, e3); for (let j = 0; j < 3; j++) pole[j] += e3[j]; }   // a leg that is nearly straight bends to the front, always
    e3[0] = x; e3[1] = y; e3[2] = z;
    twoBone(v3, e3, -skel.offset[s * 3 + 1], -skel.offset[f * 3 + 1], pole, -1, Q, t * 4, s * 4);
    this._place(s, t); this._place(f, s, true); this._place(toe, f, true);
  }

  _arm(side, target, p) {
    const { P, Q, skel } = this; const a = ARM[side]; const f = FORE[side]; const h = HAND[side]; const g = FING[side];
    v3[0] = P[a * 3]; v3[1] = P[a * 3 + 1]; v3[2] = P[a * 3 + 2];
    twoBone(v3, target, -skel.offset[f * 3 + 1], -skel.offset[h * 3 + 1], p, 1, Q, a * 4, f * 4);
    this._place(f, a);
    this._place(h, f); mul(Q, f * 4, this.q, h * 4, Q, h * 4);
    this._place(g, h); mul(Q, h * 4, this.q, g * 4, Q, g * 4);
  }

  /** Position of a bone from its parent's new rotation. */
  _place(i, p) {
    const o = this.skel.offset; rotate(this.Q, p * 4, o[i * 3], o[i * 3 + 1], o[i * 3 + 2], v3);
    for (let j = 0; j < 3; j++) this.P[i * 3 + j] = this.P[p * 3 + j] + v3[j];
  }

  /** The arm hangs from the shoulder, whatever the clip wants of it. */
  _hang(i) {
    const { Q } = this; const a = ARM[i]; const f = FORE[i]; const h = HAND[i]; const g = FING[i]; const s = i ? 1 : -1; const w = this.slack[i]; const c = B.chest * 4;
    const y = Math.atan2(2 * (Q[c + 3] * Q[c + 1] + Q[c] * Q[c + 2]), 1 - 2 * (Q[c + 1] * Q[c + 1] + Q[c] * Q[c]));   // where the chest faces; down is down
    const sway = 0.12 * Math.sin(2 * Math.PI * this.phase) * (1 - this.weights[0]);
    setEuler(t0, 4, 0.04 + sway, y, s * (0.1 + this.armOut)); nlerp(Q, a * 4, t0, 4, w, Q, a * 4); this._place(f, a);
    setAxis(t0, 8, 0, 0.16 + sway * 0.8); mul(t0, 4, t0, 8, t0, 8); nlerp(Q, f * 4, t0, 8, w, Q, f * 4); this._place(h, f);
    nlerp(Q, h * 4, t0, 8, w, Q, h * 4); this._place(g, h); setAxis(t0, 4, 2, -s * 0.35); mul(t0, 8, t0, 4, t0, 4); nlerp(Q, g * 4, t0, 4, w, Q, g * 4);
  }

  /** The thing on the ground (trolley, stick) or the phone in the hand; scale 0 hides it. Without the hand the trolley stands by itself and nothing else is shown. */
  _prop() {
    const { P, Q } = this; const p = B.prop; const h = B.handR; const lost = handGone(this.cuts, 1);
    this.propScale = 0;
    if (this.held && this.origin === 'ground') {
      rotate(Q, h * 4, 0, -0.085, 0, v3);
      const x = P[h * 3] + v3[0]; const y = P[h * 3 + 1] + v3[1]; const z = P[h * 3 + 2] + v3[2];
      if (this.held === 'trolley') {
        const k = lost ? 0 : this.holding; const back = Math.sqrt(Math.max(0, 0.9 - y * y)); const l = Math.hypot(y, back) || 1;
        P[p * 3] = x * k + 0.45 * (1 - k); P[p * 3 + 1] = 0; P[p * 3 + 2] = (z + back) * k + 0.12 * (1 - k);
        setAxis(Q, p * 4, 0, -Math.asin(clamp(back / l, -1, 1)) * k);
        this.propScale = 1;
      } else {
        const fwd = 0.07; P[p * 3] = x + 0.02; P[p * 3 + 1] = 0; P[p * 3 + 2] = z - fwd;
        setAxis(Q, p * 4, 0, Math.atan2(fwd, y)); this.propScale = this.holding > 0.5 && !lost ? Math.max(0.2, Math.hypot(y, fwd)) : 0;
      }
    } else if (!this.held && this.phoneOut && !lost) {
      rotate(Q, h * 4, -0.03, -0.08 - 0.1, -0.005, v3);
      for (let j = 0; j < 3; j++) P[p * 3 + j] = P[h * 3 + j] + v3[j];
      for (let j = 0; j < 4; j++) Q[p * 4 + j] = Q[h * 4 + j];
      this.propScale = 1;
    }
  }

  _skin() {
    const { P, Q, q, skel, skin } = this; const { bindP, bindQ } = skel; const hs = skel.headScale;
    const head = B.head;
    for (let i = 0; i < BONE_COUNT; i++) {
      const o = i * 12; const a = i * 4;
      let px = P[i * 3]; let py = P[i * 3 + 1]; let pz = P[i * 3 + 2];
      if (i >= JOINTS && i < B.prop) {                         // eyes, lids, mouth: shift in the frame of the head
        const g = i * 4; let x = 0; let y = 0; let z = 0;
        if (i === B.eyes) { x = -q[g] * 0.0085 * hs; y = q[g + 1] * 0.006 * hs; } else if (i === B.lids) { y = -clamp(q[g], 0, 1) * 0.0165 * hs; z = -0.0035 * clamp(q[g], 0, 1) * hs; } else y = -clamp(q[g], 0, 1) * 0.0085 * hs;
        rotate(Q, head * 4, x, y, z, v3);
        px += v3[0]; py += v3[1]; pz += v3[2];
        for (let j = 0; j < 4; j++) Q[a + j] = Q[head * 4 + j];
      }
      const scale = i === B.prop ? this.propScale : 1;
      // R = Q · conj(bindQ)
      const bx = -bindQ[a]; const by = -bindQ[a + 1]; const bz = -bindQ[a + 2]; const bw = bindQ[a + 3];
      const ax = Q[a]; const ay = Q[a + 1]; const az = Q[a + 2]; const aw = Q[a + 3];
      const x = aw * bx + ax * bw + ay * bz - az * by; const y = aw * by - ax * bz + ay * bw + az * bx; const z = aw * bz + ax * by - ay * bx + az * bw; const w = aw * bw - ax * bx - ay * by - az * bz;
      const r00 = (1 - 2 * (y * y + z * z)) * scale; const r01 = 2 * (x * y - w * z) * scale; const r02 = 2 * (x * z + w * y) * scale;
      const r10 = 2 * (x * y + w * z) * scale; const r11 = (1 - 2 * (x * x + z * z)) * scale; const r12 = 2 * (y * z - w * x) * scale;
      const r20 = 2 * (x * z - w * y) * scale; const r21 = 2 * (y * z + w * x) * scale; const r22 = (1 - 2 * (x * x + y * y)) * scale;
      const cx = bindP[i * 3]; const cy = bindP[i * 3 + 1]; const cz = bindP[i * 3 + 2];
      skin[o] = r00; skin[o + 1] = r01; skin[o + 2] = r02; skin[o + 3] = px - r00 * cx - r01 * cy - r02 * cz;
      skin[o + 4] = r10; skin[o + 5] = r11; skin[o + 6] = r12; skin[o + 7] = py - r10 * cx - r11 * cy - r12 * cz;
      skin[o + 8] = r20; skin[o + 9] = r21; skin[o + 10] = r22; skin[o + 11] = pz - r20 * cx - r21 * cy - r22 * cz;
    }
    if (this.cuts) for (const name of this.cuts) collapse(skin, P, LIMBS[name].index, B[LIMBS[name].joint]);
  }

  /**
   * The bones that no clip knows (see `skeleton.js`), from the others as they are shown now: half turns over the shoulder, the hip, the elbow and the knee,
   * the outer finger joints and the thumb. For meshes near the camera only; the system calls it before it sends the bones.
   */
  helpers() {
    const { P, Q, q, skel, skin } = this; const { bindQ } = skel;
    for (let i = 0; i < 2; i++) {
      const arm = ARM[i]; const fore = FORE[i]; const hand = HAND[i]; const fing = FING[i];
      // Turns away from the bind pose are what has to be halved: the arm is raised in it.
      mulConj(Q, arm * 4, bindQ, arm * 4, t0, 0); nlerp(Q, CLAV[i] * 4, t0, 0, 0.5, t0, 0); this._helper(SHLD[i], arm, t0, 0);
      nlerp(Q, arm * 4, Q, fore * 4, 0.5, t0, 0); this._helper(ELBOW[i], fore, t0, 0);
      nlerp(Q, 0, Q, THIGH[i] * 4, 0.5, t0, 0); this._helper(HIP[i], THIGH[i], t0, 0);
      nlerp(Q, THIGH[i] * 4, Q, SHIN[i] * 4, 0.5, t0, 0); this._helper(KNEE[i], SHIN[i], t0, 0);
      // How far the fist is closed, 0…1.5: the outer joints and the thumb go with it.
      const s = i ? 1 : -1; const a = clamp(-s * 2 * Math.atan2(q[fing * 4 + 2], q[fing * 4 + 3]), -0.3, 1.7);
      setAxis(t0, 0, 2, -s * a * 1.02); mul(Q, fing * 4, t0, 0, t0, 0);
      const o = skel.offset; const tip = TIP[i]; const thumb = THUMB[i];
      rotate(Q, fing * 4, o[tip * 3], o[tip * 3 + 1], o[tip * 3 + 2], v3); for (let j = 0; j < 3; j++) P[tip * 3 + j] = P[fing * 3 + j] + v3[j];
      this._helper(tip, tip, t0, 0);
      setEuler(t0, 0, 0.22 * a, s * 0.35 * a, -s * 0.42 * a); mul(Q, hand * 4, t0, 0, t0, 0);
      rotate(Q, hand * 4, o[thumb * 3], o[thumb * 3 + 1], o[thumb * 3 + 2], v3); for (let j = 0; j < 3; j++) P[thumb * 3 + j] = P[hand * 3 + j] + v3[j];
      this._helper(thumb, thumb, t0, 0);
      // A limb that has been taken off is drawn in its joint: its helpers go with it.
      if (gone(skin, hand)) { copyRow(skin, hand, tip); copyRow(skin, hand, thumb); }
      if (gone(skin, fore)) copyRow(skin, gone(skin, arm) ? fore : arm, ELBOW[i]);
      if (gone(skin, arm)) copyRow(skin, CLAV[i], SHLD[i]);
      if (gone(skin, SHIN[i])) copyRow(skin, gone(skin, THIGH[i]) ? SHIN[i] : THIGH[i], KNEE[i]);
      if (gone(skin, THIGH[i])) copyRow(skin, 0, HIP[i]);
    }
  }
  /** Matrix of helper `b`, turned by `r[o]`, at the place of bone `at`. */
  _helper(b, at, r, o) {
    const { P, Q, skin, skel } = this; const { bindP, bindQ } = skel; const g = b * 4; const d = b * 12;
    for (let j = 0; j < 4; j++) Q[g + j] = r[o + j]; if (at !== b) for (let j = 0; j < 3; j++) P[b * 3 + j] = P[at * 3 + j];
    mulConj(Q, g, bindQ, g, t0, 12); const x = t0[12]; const y = t0[13]; const z = t0[14]; const w = t0[15]; const cx = bindP[b * 3]; const cy = bindP[b * 3 + 1]; const cz = bindP[b * 3 + 2];
    skin[d] = 1 - 2 * (y * y + z * z); skin[d + 1] = 2 * (x * y - w * z); skin[d + 2] = 2 * (x * z + w * y);
    skin[d + 4] = 2 * (x * y + w * z); skin[d + 5] = 1 - 2 * (x * x + z * z); skin[d + 6] = 2 * (y * z - w * x);
    skin[d + 8] = 2 * (x * z - w * y); skin[d + 9] = 2 * (y * z + w * x); skin[d + 10] = 1 - 2 * (x * x + y * y);
    for (let j = 0; j < 3; j++) skin[d + j * 4 + 3] = P[b * 3 + j] - skin[d + j * 4] * cx - skin[d + j * 4 + 1] * cy - skin[d + j * 4 + 2] * cz;
  }

  /** Lowest point the feet reach now, for tests. */
  soles() { const k = this.skel.legScale; return [B.footL, B.footR].map((f) => this.P[f * 3 + 1] - ANKLE * k); }

  dispose() { this._interrupt('clip'); this._interrupt('upper'); }
}

/** out[o] = a[i] · conjugate(b[j]). */
function mulConj(a, i, b, j, out, o) {
  const ax = a[i]; const ay = a[i + 1]; const az = a[i + 2]; const aw = a[i + 3]; const bx = -b[j]; const by = -b[j + 1]; const bz = -b[j + 2]; const bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by; out[o + 1] = aw * by - ax * bz + ay * bw + az * bx; out[o + 2] = aw * bz + ax * by - ay * bx + az * bw; out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
const gone = (skin, b) => { const o = b * 12; return skin[o] * skin[o] + skin[o + 1] * skin[o + 1] + skin[o + 2] * skin[o + 2] < 0.01; };
const copyRow = (skin, from, to) => { for (let j = 0; j < 12; j++) skin[to * 12 + j] = skin[from * 12 + j]; };
const lerpFloor = (floor) => 1 - 0.55 * clamp((floor - SEAT.floor) / 0.2, 0, 1);

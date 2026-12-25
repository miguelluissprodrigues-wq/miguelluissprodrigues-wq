/**
 * Feet that stay where they were put down: for one person near the camera, laid over the pose after the forward pass. Three-free.
 *
 * The gaits make a foot stand still at a steady speed on a straight line. When he starts, stops, turns or steps aside they do not: the pose of standing
 * then pulls both feet along the ground. Here the ball of a foot that is down keeps its place in the world; what that differs from the clip dies away while the
 * foot is in the air. Who has come to a stand with a foot too far out takes a step with it, one foot after the other.
 */
import { B, BALL, HEEL, mul, rotate, setAxis } from './skeleton.js';

const FOOT = [B.footL, B.footR]; const TOE = [B.toeL, B.toeR];
const DOWN = 0.012; const UP = 0.024;       // m of the lowest part of the sole over the ground: it is put down, it is off
const CALM = 0.9;                           // m/s over the ground that the clip gives the ball of a foot which is put down on the way
const FAR = 0.13; const STRETCH = 0.24;     // m from where the clip has it, after which a foot follows: standing, on the way
const LOOSE = 0.045; const ASKEW = 0.4;     // m, rad: with more than this he does not stay standing
const WAIT = 0.12; const STEP = 0.26;       // s until he puts that right; of such a step
const SETTLE = 14;                          // 1/s: a spring takes the rest away while the foot is in the air, beginning at the speed it has
const FAST = 8;                             // m/s, rad/s that it may have
const COMES = [0.6, 0.03, 0.045]; const GOES = [0.45, 0.05, 0.055];   // m/s from which a foot that is not held is lifted, m for every m/s, m at most
const JUMP = 1.2;                           // m in one frame: he was put elsewhere
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const v = [0, 0, 0]; const u = [0, 0, 0]; const e = new Float32Array(4);
const turned = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export class Footwork {
  /** @param {import('./animator.js').Animator} anim */
  constructor(anim) {
    this.anim = anim;
    this.x = NaN; this.z = NaN; this.heading = 0; this.dt = 0; this.still = 0;
    /** He is no longer drawn on the ground of the world (on his way into a seat): nothing is held, what is left dies away. */
    this.lost = false;
    /** A clip has begun or ended: the legs go on from where they were seen last, `seen`, in the world; `from`: the same in his frame. */
    this.cut = false; this.seen = [NaN, 0, 0, 0, 0, 0]; this.from = [0, 0, 0, 0, 0, 0]; this.met = false;
    /** Per foot: is it down; its place and heading in the world while it is; what it is off the clip, m and rad; seconds of a step still to go, and what it began with. */
    this.feet = [0, 1].map(() => ({ on: false, x: 0, z: 0, h: 0, dx: 0, dy: 0, dz: 0, dh: 0, vx: 0, vy: 0, vz: 0, vh: 0, tip: 0, low: 0, px: 0, pz: 0, wx: 0, wz: 0, up: 0, step: 0, fx: 0, fz: 0, fh: 0 }));
  }

  /** Where he stands in this frame. */
  stand(x, z, heading) {
    if (!(Math.abs(x - this.x) + Math.abs(z - this.z) < JUMP)) this.reset();
    this.x = x; this.z = z; this.heading = heading; this.lost = false;
  }

  reset() { for (const f of this.feet) { f.on = false; f.dx = f.dy = f.dz = f.dh = f.vx = f.vy = f.vz = f.vh = f.up = f.tip = f.step = 0; } this.still = 0; this.seen[0] = NaN; }

  /** With the matrix he is drawn with, before the pose of a clip that has just begun is made … */
  meet(m) {
    const { seen, from } = this; this.met = seen[0] === seen[0]; if (!this.met) return;
    for (let i = 0; i < 6; i += 3) { const x = seen[i] - m[12]; const y = seen[i + 1] - m[13]; const z = seen[i + 2] - m[14]; for (let j = 0; j < 3; j++) from[i + j] = m[j * 4] * x + m[j * 4 + 1] * y + m[j * 4 + 2] * z; }
  }
  /** … and once a frame when his pose is made: where his feet are seen. */
  saw(m) {
    const { P } = this.anim; for (let side = 0; side < 2; side++) { const i = FOOT[side] * 3; for (let j = 0; j < 3; j++) this.seen[side * 3 + j] = m[j] * P[i] + m[4 + j] * P[i + 1] + m[8 + j] * P[i + 2] + m[12 + j]; }
  }

  /** Phase of the gait to set off with from standing: one foot under him, the other on its way; the one that is further behind goes first. */
  next() { const c = Math.cos(this.heading); const s = Math.sin(this.heading); const [l, r] = this.feet; return s * l.dx - c * l.dz <= s * r.dx - c * r.dz ? 0.76 : 0.26; }

  /** After the forward pass. `free`: a clip has the legs; nothing is held, the rest dies away. */
  solve(free) {
    free ||= this.lost;
    const { anim, dt, feet } = this; this.dt = 0;
    const { P, Q, floorNow } = anim; const k = anim.skel.legScale; const c = Math.cos(this.heading); const s = Math.sin(this.heading);
    const standing = anim.wantSpeed < 0.12; this.still = standing && !free ? this.still + dt : 0;
    if (this.cut && this.met) {
      this.cut = this.met = false; const { from } = this;
      for (let side = 0; side < 2; side++) {
        const f = feet[side]; const i = FOOT[side] * 3; const x = from[side * 3] - P[i]; const y = from[side * 3 + 1] - P[i + 1]; const z = from[side * 3 + 2] - P[i + 2]; const near = Math.hypot(x, y, z) < 0.9;
        f.on = false; f.step = 0; f.up = 0; f.vx = f.vy = f.vz = f.vh = f.dh = 0; f.dx = near ? c * x - s * z : 0; f.dz = near ? s * x + c * z : 0; f.dy = near ? y : 0;
      }
    }
    for (let side = 0; side < 2; side++) {
      const f = feet[side]; const b = FOOT[side]; const i = b * 3;
      rotate(Q, b * 4, HEEL[0] * k, HEEL[1] * k, HEEL[2] * k, v); let low = P[i + 1] + v[1];
      rotate(Q, b * 4, BALL[0] * k, BALL[1] * k, BALL[2] * k, v); low = Math.min(low, P[i + 1] + v[1]) - floorNow[side];
      const lx = P[i] + v[0]; const ly = P[i + 1] + v[1]; const lz = P[i + 2] + v[2];                        // the ball, in his frame, and in the world
      const wx = this.x + c * lx - s * lz; const wz = this.z + s * lx + c * lz;
      const way = Math.hypot(wx - f.wx, wz - f.wz); const slow = way < CALM * dt; const goes = !standing && way > 1.5 * CALM * dt; if (dt > 0) { f.wx = wx; f.wz = wz; }
      rotate(Q, b * 4, 0, 0, -1, u); const faces = this.heading + Math.atan2(u[0], -u[2]);
      let up = 0; let turns = 0;
      if (f.step > 0) {
        f.step = Math.max(0, f.step - dt); const t = 1 - f.step / STEP; const m = 1 - t * t * (3 - 2 * t);
        f.dx = f.fx * m; f.dz = f.fz * m; f.dh = f.fh * m; up = Math.sin(Math.PI * t) * (0.025 + 0.2 * Math.hypot(f.fx, f.fz));
        if (f.step === 0 && (standing || slow)) this._down(f, wx, wz, faces);
      } else if (free) f.on = false; else if (f.on && (low > UP || goes)) f.on = false;
      else if (!f.on && low < DOWN && (standing || slow)) this._down(f, wx, wz, faces);
      if (f.on) {
        const x0 = f.dx; const z0 = f.dz; const h0 = f.dh;
        f.dx = f.x - wx; f.dz = f.z - wz; f.dh = turned(f.h - faces);
        const off = Math.hypot(f.dx, f.dz); const other = feet[1 - side];
        if (standing && other.step === 0 && (off > FAR || (this.still > WAIT && (off > LOOSE || Math.abs(f.dh) > ASKEW))) && off >= Math.hypot(other.dx, other.dz) - 0.03) {
          f.on = false; f.step = STEP; f.fx = f.dx; f.fz = f.dz; f.fh = f.dh;
        } else if (off > STRETCH) { f.on = false; f.step = STEP; f.fx = f.dx; f.fz = f.dz; f.fh = f.dh; }   // on the way it is lifted and goes after him
        if (Math.abs(f.dh) > 0.7) { f.dh = clamp(f.dh, -0.7, 0.7); const h1 = faces + f.dh; if (dt > 0) turns = Math.abs(turned(h1 - f.h)) / dt; f.h = h1; }   // turns on the ball, the heel off the ground
        if (dt > 0) { f.vx = clamp((f.dx - x0) / dt, -FAST, FAST); f.vz = clamp((f.dz - z0) / dt, -FAST, FAST); f.vh = clamp((f.dh - h0) / dt, -FAST, FAST); }
      } else if (f.step === 0) this._loose(f, dt);
      if (f.dy) { const m = Math.exp(-SETTLE * dt); const j = (f.vy + SETTLE * f.dy) * dt; f.vy = (f.vy - SETTLE * j) * m; f.dy = (f.dy + j) * m; if (Math.abs(f.dy) < 0.0005) f.dy = 0; up += f.dy; }
      // One that goes over the ground without being held is lifted a little: nobody drags his soles.
      const lands = low < f.low - 0.001; const [from, gain, most] = lands ? COMES : GOES;     // one that comes down needs less of it
      const drag = f.on || (f.step > 0 && standing) || free || !(dt > 0) ? 0 : clamp((Math.hypot(wx + f.dx - f.px, wz + f.dz - f.pz) / dt - from) * gain, 0, most) * clamp(1 - low / 0.06, 0, 1);
      if (dt > 0) { f.px = wx + f.dx; f.pz = wz + f.dz; f.up += (drag - f.up) * (1 - Math.exp(-(drag > f.up && !lands ? 55 : 22) * dt)); f.low = low; f.tip += (clamp(turns * 0.12, 0, 0.14) - f.tip) * (1 - Math.exp(-(turns > 0 ? 45 : 9) * dt)); } up += f.up;
      if (Math.abs(f.dx) + Math.abs(f.dz) < 0.0005 && Math.abs(f.dh) < 0.002 && Math.abs(up) < 0.001 && f.tip < 0.005) continue;
      // The foot turns about its ball, and the leg follows.
      const x = c * f.dx + s * f.dz; const z = c * f.dz - s * f.dx;
      if (f.tip >= 0.005) { rotate(Q, b * 4, -f.tip, 0, 0, u); const a = Math.hypot(u[0], u[1], u[2]); const n = Math.sin(a / 2) / a; e[0] = u[0] * n; e[1] = u[1] * n; e[2] = u[2] * n; e[3] = Math.cos(a / 2); rotate(e, 0, v[0], v[1], v[2], v); mul(e, 0, Q, b * 4, Q, b * 4); }
      setAxis(e, 0, 1, -f.dh); rotate(e, 0, v[0], v[1], v[2], v);
      anim._leg(side, lx + x - v[0], ly + up - v[1], lz + z - v[2]);
      if (Math.abs(f.dh) > 0.002) { mul(e, 0, Q, b * 4, Q, b * 4); mul(e, 0, Q, TOE[side] * 4, Q, TOE[side] * 4); anim._place(TOE[side], b); }
    }
  }

  _loose(f, dt) {
    const m = Math.exp(-SETTLE * dt);
    let j = (f.vx + SETTLE * f.dx) * dt; f.vx = (f.vx - SETTLE * j) * m; f.dx = (f.dx + j) * m;
    j = (f.vz + SETTLE * f.dz) * dt; f.vz = (f.vz - SETTLE * j) * m; f.dz = (f.dz + j) * m;
    j = (f.vh + SETTLE * f.dh) * dt; f.vh = (f.vh - SETTLE * j) * m; f.dh = (f.dh + j) * m;
  }

  _down(f, wx, wz, faces) { f.on = true; f.x = wx + f.dx; f.z = wz + f.dz; f.h = faces + f.dh; }
}

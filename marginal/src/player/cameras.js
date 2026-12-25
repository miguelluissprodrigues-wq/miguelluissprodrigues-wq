/**
 * The player's cameras: over the shoulder, wide and first person on foot; chase, close, bonnet and roadside in a vehicle.
 * `CameraRig.update(dt, subject)` once a frame from `lateUpdate`, in real time. Never inside a wall or the ground: every
 * camera is found by casting a ball from the subject outwards, and near walls it begins to come in before it has to.
 */
import { Euler, Quaternion, Vector3 } from 'three';
import { angleTo, boxOf, clamp, follow, lerp, share, smooth } from './util.js';

export const FOOT_VIEWS = ['near', 'wide', 'first'];
export const VEHICLE_VIEWS = ['chase', 'close', 'bonnet', 'cinema'];

/** Numbers of the cameras: m, rad, degrees (`fov`), s, rates in 1/s. */
export const LENS = {
  foot: {
    near: { distance: 3.1, shoulder: 0.42, height: 1.52, pitch: -0.1, fov: 58 },
    wide: { distance: 5.2, shoulder: 0.2, height: 1.6, pitch: -0.2, fov: 58 },
    aim: { distance: 1.55, shoulder: 0.55, height: 1.56, fov: 47 },
    first: { height: 1.64, fov: 66 },
    sprint: { distance: 0.05, fov: 5 },
    low: -1.25, high: 0.95,                // pitch
    arm: 11, armAim: 30,                   // 1/s: how firmly the camera is tied to him: at a steady run it is a third of a metre behind
    thumb: 38,                             // 1/s: a look by thumb comes in few and uneven bits; this spreads them over the frames
  },
  chase: {
    near: 2.6, perLength: 1.2,             // m behind the middle of a vehicle: the hatchback 7.5, the bus 15.7
    closer: 0.7, pitch: -0.2, pitchClose: -0.12, fov: 60,
    from: 6, to: 40, draw: 0.24, open: 8,  // between these m/s it draws back by this share and opens by so many degrees
    ahead: 0.42, bend: 0.34,              // looks where the nose will point in so many s, at most so many rad
    slide: 0.4,                            // share of a slide that it follows: it looks along the way more than along the nose
    follow: 5, slope: 0.55,                // rate at which it swings behind; share of the slope of the road it takes up
    reverse: 0.3, reversePitch: -0.2, pace: 1.4,
    narrow: 0.84, narrowPitch: 0.04,       // in a view higher than wide, whose angle is larger
    shakeFrom: 28, shakeTo: 65, shake: 0.018,
  },
  hold: 2, back: 2.5,                      // s after a look-drag; rate of the way back
  blend: 0.7, travel: 9, longest: 2.1,     // s from one camera to another; m/s on a longer way; s, never more
  over: 2.5, clear: 0.45,                  // a vehicle higher than this is gone round, not through, with so many m to spare
  inwards: 9, outwards: 2.6,               // rates of the reach
  whisker: 0.42, least: 0.55,
  cinema: { fov: 46, tele: 17, seconds: 9, ahead: 30, lose: 62, blind: 0.6 },
};

const TILT = new Euler(0, 0, 0, 'YXZ');
const dir = new Vector3(); const pivot = new Vector3(); const want = new Vector3(); const right = new Vector3(); const spot = new Vector3();
const q0 = new Quaternion(); const q1 = new Quaternion(); const nose = new Vector3(); const upv = new Vector3();
const Y = new Vector3(0, 1, 0);

/** Unit vector of a view: heading and pitch (+ up). */
export const viewDir = (yaw, pitch, out = new Vector3()) => out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

/** Chase camera of a vehicle: `{ distance, height, pitch }` at rest, from its size. */
export function chaseOf(dims, close = false) {
  const c = LENS.chase;
  return { distance: (c.near + c.perLength * dims.length) * (close ? c.closer : 1), height: 0.35 + 0.72 * dims.height, pitch: close ? c.pitchClose : c.pitch };
}

/**
 * How far the camera is from its subject. In front of a wall it is there at once; when only the casts beside the middle one
 * hit, it already eases in; and it goes out again slowly.
 */
export class Reach {
  constructor() { this.now = Infinity; }

  /**
   * @param {number} dt s @param {number} wanted m @param {number} free m, along the line of sight
   * @param {number} side m, the least of what is free a little to the left and to the right
   */
  step(dt, wanted, free, side = free) {
    const goal = Math.min(wanted, free, Math.max(side, wanted * LENS.whisker));
    if (!Number.isFinite(this.now)) this.now = goal;
    this.now += (goal - this.now) * share(goal < this.now ? LENS.inwards : LENS.outwards, dt);
    this.now = Math.min(this.now, free);
    return this.now;
  }

  reset() { this.now = Infinity; }
}

/** Yaw and pitch that a look-drag has added; swings back after `hold` seconds without one. */
export class Orbit {
  constructor() { this.yaw = 0; this.pitch = 0; this.idle = Infinity; }

  step(dt, look, low, high) {
    if (look.dx || look.dy) {
      this.yaw = angleTo(0, this.yaw + look.dx); this.pitch += look.dy; this.idle = 0;
    } else {
      this.idle += dt;
      if (this.idle > LENS.hold) { const k = Math.exp(-LENS.back * smooth(LENS.hold, LENS.hold + 0.8, this.idle) * dt); this.yaw *= k; this.pitch *= k; }
    }
    this.pitch = clamp(this.pitch, low, high);
  }

  reset() { this.yaw = this.pitch = 0; this.idle = Infinity; }
}

export class CameraRig {
  /**
   * @param {object} o
   * @param {object} o.camera ctx.camera @param {(degrees: number) => number} o.fovFor `ctx.gfx.fovFor`
   * @param {object} o.world ctx.world @param {(origin, dir, distance: number, radius: number) => number} o.free
   *   m that a ball can go: `sight` in index.js; with a synthetic one the rig runs without physics
   * @param {(origin, dir, distance: number) => object|null} [o.thin] first post or trunk on a line: `{ distance }`
   * @param {(origin, dir, distance: number) => number} [o.veil] m until a high vehicle hides him; the camera comes in for it, but not at once as for a wall
   * @param {() => boolean} o.tall a view higher than wide
   * @param {(x: number, z: number) => number} [o.seaAt]
   * @param {(x: number, z: number) => number} [o.roofAt] height that the camera keeps over a low car standing there; −Infinity: none
   */
  constructor({ camera, fovFor, world, free, thin = () => null, veil = null, tall = () => false, seaAt = () => 0, roofAt = () => -Infinity }) {
    Object.assign(this, { camera, fovFor, world, free, thin, veil, tall, seaAt, roofAt });
    this.foot = 0; this.vehicle = 0;                                             // indices of the views
    /** Where the view points, for movement: heading and pitch without the look into bends. */
    this.yaw = 0; this.pitch = -0.1;
    this.fov = LENS.foot.near.fov;
    this.orbit = new Orbit(); this.reach = new Reach();
    this.pace = 0; this.back = 0; this.bend = 0; this.slope = 0; this.follow = 0; this.aim = 0; this.sprint = 0;
    this.height = NaN; this.dodge = 0; this.trauma = 0; this.time = 0; this.over = 0;
    this.kind = ''; this.blend = 1; this.from = { p: new Vector3(), q: new Quaternion(), q0: new Quaternion(), fov: 60, at: new Vector3() };
    /** The last vehicle, for a way round it: place, heading, half width, nose, tail, height; `span` s of the way, `lift` m over the roof if it leads there. */
    this.hull = { x: 0, y: 0, z: 0, s: 0, c: 1, w: 0, nose: 0, tail: 0, top: 0 }; this.round = 0; this.span = LENS.blend; this.lift = 0;
    this.shot = null; this.at = new Vector3();
    /** How far the point the camera turns about is behind him, m, and where he was; what is left of a look by thumb, and its share of this frame. */
    this.lagX = 0; this.lagZ = 0; this.wasX = NaN; this.wasZ = 0; this.owed = { dx: 0, dy: 0 }; this.part = { dx: 0, dy: 0 };
    /** On springs, `{ x, v }`: m that the point it turns about is lower, share of the way out to the shoulder, and to which, rad/s at which the view comes round by itself. */
    this.low = { x: 0, v: 0 }; this.beside = { x: 1, v: 0 }; this.side = { x: 1, v: 0 }; this.swing = { x: 0, v: 0 }; this.hidden = { x: 0, v: 0 };
    /** False when the figure must not be drawn: the camera is in his head. */
    this.showFigure = true;
  }

  get footView() { return FOOT_VIEWS[this.foot]; }
  get vehicleView() { return VEHICLE_VIEWS[this.vehicle]; }

  /** The next camera of the present kind. */
  next(inVehicle) {
    if (inVehicle) this.vehicle = (this.vehicle + 1) % VEHICLE_VIEWS.length; else this.foot = (this.foot + 1) % FOOT_VIEWS.length;
    this.shot = null;
  }

  /** No blending: after a teleport or a start. `yaw`: where to look. */
  cut(yaw) {
    if (yaw !== undefined) { this.yaw = yaw; this.pitch = LENS.foot.near.pitch; }
    this.orbit.reset(); this.reach.reset(); this.blend = 1; this.kind = ''; this.height = NaN; this.slope = 0; this.shot = null; this.dodge = 0; this.trauma = 0;
    this.lagX = this.lagZ = 0; this.wasX = NaN; this.owed.dx = this.owed.dy = this.swing.x = this.swing.v = 0;
  }

  /** A blow: 0…1. */
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  /**
   * @param {number} dt real seconds
   * @param {object} s subject: `mode` 'foot' | 'vehicle', `x y z` (feet, or origin of the vehicle, as drawn), `heading`, `speed`,
   *   `look` { dx, dy }, `lookBack`, `aiming`, `armed`, `sprinting`, `crouching`, `lying`, `swimming`, `size` (his height), `recentre` 0…1
   *   (how much the view follows him on foot), and in a vehicle `quaternion`, `spec`, `turn` rad/s, `slide` rad, `seat`
   */
  update(dt, s) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    // Through his own eyes there are no arms to be seen: with a weapon up the view is that over his shoulder.
    const view = s.mode === 'vehicle' ? this.vehicleView : s.aiming && s.armed && this.footView === 'first' ? 'near' : this.footView;
    const kind = `${s.mode}.${view}`;
    if (s.mode === 'vehicle' && Number.isFinite(s.heading)) {
      const h = this.hull; const b = boxOf(s.spec.dims); h.x = s.x; h.y = s.y; h.z = s.z; h.s = Math.sin(s.heading); h.c = Math.cos(s.heading); h.w = b.w; h.nose = b.nose; h.tail = b.tail; h.top = s.spec.dims.height;
    }
    if (kind !== this.kind) this._change(kind, s);
    this.showFigure = true;
    if (s.mode === 'foot') { if (view === 'first' && !s.lying && !s.swimming) this._first(dt, s); else this._foot(dt, s, view === 'first' ? 'near' : view); }
    else if (view === 'bonnet') this._bonnet(dt, s);
    else if (view === 'cinema') this._cinema(dt, s);
    else this._chase(dt, s, view === 'close');
    this._mix(dt, s);
    const c = this.camera;
    if (this.trauma > 0 && view !== 'cinema') {
      const a = this.trauma * this.trauma; const t = this.time * 31;
      TILT.set(0.02 * a * Math.sin(t * 1.3), 0.02 * a * Math.sin(t), 0.03 * a * Math.sin(t * 0.8 + 1));
      c.quaternion.multiply(q0.setFromEuler(TILT));
    }
    c.fov = this.fovFor(this.fov);
    c.updateMatrixWorld();
  }

  _change(kind, s) {
    const was = this.kind;
    this.kind = kind;
    // The roadside camera is a cut, there and back; everything else is one movement.
    if (!was || was === 'vehicle.cinema' || kind === 'vehicle.cinema') { this.blend = 1; this.round = 0; if (was) this.reach.reset(); } else {
      // Into a bus or a van and out of it the straight way leads through it.
      this.round = was.startsWith('vehicle') === kind.startsWith('vehicle') || this.hull.top < LENS.over ? 0 : s.mode === 'foot' ? 1 : -1;
      if (this.round) this.reach.reset();                                        // its end is where the camera will stand, from the first frame on
      this.from.p.copy(this.camera.position); this.from.q.copy(this.camera.quaternion); this.from.fov = this.fov; this.from.at.set(s.x, s.y, s.z);
      this.blend = 0;
    }
    if (s.mode === 'vehicle') {
      if (!was.startsWith('vehicle')) { this.follow = Number.isFinite(s.heading) ? s.heading : this.yaw; this.orbit.reset(); this.orbit.yaw = was && !this.round ? angleTo(this.follow, this.yaw) : 0; this.orbit.idle = LENS.hold - 0.2; this.pace = this.back = this.bend = 0; }
    } else if (was.startsWith('vehicle')) {
      this.yaw = this.follow + this.orbit.yaw; this.pitch = LENS.foot.near.pitch;
    }
    this.height = NaN; this.swing.x = this.swing.v = 0;
    this.shot = null;
  }

  /** From the camera before to this one. */
  _mix(dt, s) {
    if (this.blend >= 1) return;
    const c = this.camera; const f = this.from;
    want.set(f.p.x + s.x - f.at.x, f.p.y + s.y - f.at.y, f.p.z + s.z - f.at.z);
    if (this.blend === 0) { this.span = clamp(want.distanceTo(c.position) / LENS.travel, LENS.blend, LENS.longest); this.lift = 0; if (this.round) { this.lift = this._overRoof(want, c.position); f.q0.copy(f.q); } }
    this.blend = Math.min(1, this.blend + dt / this.span);
    let k = smooth(0, 1, this.blend); if (this.round) k = this.round > 0 ? k ** 0.65 : 1 - (1 - k) ** 0.65;   // the long leg of the way as evenly as the short one
    if (this.round) { this._bow(want, c.position, k, dir); c.position.copy(dir); } else c.position.lerpVectors(want, c.position, k);
    q0.copy(f.q).slerp(c.quaternion, k);
    c.quaternion.copy(q0);
    if (this.round) {                                                            // on the long way it keeps an eye on him, but not from straight above
      if (s.mode === 'foot') pivot.set(s.x, s.y + 1.2, s.z); else pivot.set(s.seat.x, s.seat.y + 0.3, s.seat.z).applyQuaternion(s.quaternion).add(spot.set(s.x, s.y, s.z));
      const x = pivot.x - c.position.x; const z = pivot.z - c.position.z; const l = Math.hypot(x, z);
      TILT.set(Math.atan2(pivot.y - c.position.y, Math.max(l, 0.1)), -Math.atan2(x, -z), 0); c.quaternion.slerp(q0.setFromEuler(TILT), 3.2 * k * (1 - k) * smooth(1, 5, l));
      f.q0.rotateTowards(c.quaternion, Math.min(4, 0.5 + 12 * this.blend) * dt); c.quaternion.copy(f.q0);   // when he starts right beside it, it turns half round: not in a flick
    }
    this.fov = lerp(f.fov, this.fov, k);
    // The way between two good places may lead through a wall.
    pivot.set(s.x, s.y + 1.3, s.z);
    dir.copy(c.position).sub(pivot);
    const l = dir.length();
    if (s.mode === 'foot' && l < 0.5) this.showFigure = false;                   // still in his head
    if (l > 0.3) { dir.divideScalar(l); const free = this.free(pivot, dir, l, this._ball()); if (free < l) { c.position.copy(pivot).addScaledVector(dir, Math.max(free, 0.2)); if (free < 0.5) this.showFigure = false; } }
  }

  /** Way round the vehicle: beside it first and then along it, or the other way about. `a` to `b`, share `k`. Uses `spot`. */
  _bow(a, b, k, out) {
    const h = this.hull; const [on, off] = this.round > 0 ? [b, a] : [a, b];      // the end at his side of it, and the one behind it
    const x = (on.x - h.x) * h.c + (on.z - h.z) * h.s; const z = (off.z - h.z) * h.c - (off.x - h.x) * h.s;
    const side = (x < 0 ? -1 : 1) * Math.max(Math.abs(x), h.w + 0.8);
    spot.set(h.x + side * h.c - z * h.s, (a.y + b.y) / 2, h.z + side * h.s + z * h.c);
    const m = 1 - k; out.copy(a).multiplyScalar(m * m).addScaledVector(spot, 2 * m * k).addScaledVector(b, k * k);
    out.y += 4 * k * m * this.lift; return out;
  }

  /** m by which that way has to rise in the middle, because it leads from one side of the vehicle to the other. */
  _overRoof(a, b) {
    const h = this.hull; const e = LENS.clear; let lift = 0;
    for (let i = 3; i < 10; i++) {                                               // the ends are where a camera stands anyway
      const k = i / 12; const p = this._bow(a, b, k, dir); const x = (p.x - h.x) * h.c + (p.z - h.z) * h.s; const z = (p.z - h.z) * h.c - (p.x - h.x) * h.s;
      if (Math.abs(x) < h.w + e / 2 && z > h.nose - e && z < h.tail + e) lift = Math.max(lift, (h.y + h.top + e - p.y) / (4 * k * (1 - k)));
    }
    return Math.min(lift, 6);
  }

  /** Radius that keeps the near plane out of a wall beside the camera. */
  _ball() { return this.camera.near * 1.12; }

  _aimAt(yaw, pitch, roll = 0) { TILT.set(pitch, -yaw, roll); this.camera.quaternion.setFromEuler(TILT); }

  /**
   * Camera behind a point: free of walls, above the ground and the sea.
   * @param {Vector3} p the point it turns about @param {number} wanted m
   */
  _place(dt, p, yaw, pitch, wanted, side = true) {
    const r = this._ball();
    viewDir(yaw, pitch, dir).negate();
    const free = this.free(p, dir, wanted, r);
    let beside = free;
    if (side && free >= wanted) {
      for (const a of [-0.3, 0.3]) beside = Math.min(beside, this.free(p, viewDir(yaw + a, pitch, want).negate(), wanted, r * 0.8));
    }
    const open = free >= wanted ? Infinity : free;                               // the cast ends at `wanted`: that is no wall
    let d = Math.max(this.reach.step(dt, wanted, open, beside >= wanted ? Infinity : beside), Math.min(LENS.least, free));
    // How much of the way a high vehicle takes, on a spring.
    if (this.veil) d = Math.max(Math.min(d, LENS.least), d - follow(this.hidden, Math.max(0, wanted - this.veil(p, dir, wanted)), 10, dt));
    const { position } = this.camera;
    position.copy(p).addScaledVector(dir, d);
    this.over += (Math.max(0, this.roofAt(position.x, position.z) - position.y) - this.over) * share(11, dt);
    if (this.over > 0.001) position.y += this.over;
    this._above(position);
    return d;
  }

  _above(position) {
    const { x, z } = position;
    const land = this.world.heightAt(x, z);
    const floor = Math.max(land + 0.35, land < 0 ? this.seaAt(x, z) + 0.35 : -Infinity);
    // Under a bridge the ground below counts, not one above: the terrain never lies over a street here.
    if (position.y < floor) position.y = floor;
  }

  /** Height that follows without the shaking of steps and bumps. */
  _steady(dt, y, rate) {
    if (!Number.isFinite(this.height) || Math.abs(y - this.height) > 2.5) this.height = y;
    this.height += (y - this.height) * share(rate, dt);
    return this.height;
  }

  /** The look of this frame: as it came, or a share of what the thumb has asked for so far. */
  _eased(dt, s) {
    const { owed, part } = this; if (!s.thumb || s.aiming) { part.dx = s.look.dx + owed.dx; part.dy = s.look.dy + owed.dy; owed.dx = owed.dy = 0; return part; }
    const k = share(LENS.foot.thumb, dt); owed.dx += s.look.dx; owed.dy += s.look.dy;
    if (Math.abs(owed.dx) + Math.abs(owed.dy) < 0.0004) { part.dx = owed.dx; part.dy = owed.dy; } else { part.dx = owed.dx * k; part.dy = owed.dy * k; }
    owed.dx -= part.dx; owed.dy -= part.dy; return part;
  }

  /** A damped arm between him and the camera: starts, stops and turns reach it softened. Exact for even movement, so the length of the frames does not show. */
  _arm(dt, s, rate) {
    const dx = s.x - this.wasX; const dz = s.z - this.wasZ; this.wasX = s.x; this.wasZ = s.z;
    if (!(Math.hypot(dx, dz) < 1.2) || !(dt > 0)) { if (dt > 0) this.lagX = this.lagZ = 0; return; }
    const m = Math.exp(-rate * dt); const g = (1 - m) / (rate * dt);
    this.lagX = this.lagX * m + dx * g; this.lagZ = this.lagZ * m + dz * g;
  }

  _look(dt, s, low, high) {
    const look = this._eased(dt, s);
    this.yaw = angleTo(0, this.yaw + look.dx);
    this.pitch = clamp(this.pitch + look.dy, low, high);
    if (s.look.dx || s.look.dy) this.orbit.idle = 0; else this.orbit.idle += dt;
  }

  _foot(dt, s, view) {
    const F = LENS.foot; const f = F[view];
    this._look(dt, s, F.low, F.high);
    this.aim += ((s.aiming ? 1 : 0) - this.aim) * share(12, dt);
    this.sprint += ((s.sprinting ? 1 : 0) - this.sprint) * share(3.5, dt);
    const flat = s.lying || s.swimming;
    follow(this.low, s.crouching ? 0.35 : flat ? 0.95 : 0, 9, dt); follow(this.beside, flat ? 0 : 1, 9, dt);
    // Without a free pointer or a second thumb the view comes round by itself, the more the further to the side he goes, and not when he comes towards it.
    let swing = 0; const { idle } = this.orbit;
    const led = s.led && idle > 0.3;                                             // he walks round a high vehicle to its door by himself: the view goes with him, or the vehicle would be in it
    if (led || (s.recentre > 0 && idle > 0.8 && !s.aiming && s.speed > 0.6)) {
      const d = angleTo(this.yaw, s.heading); const off = Math.abs(d);
      swing = Math.sin(Math.min(off, Math.PI / 2)) * Math.sign(d) * (1 - smooth(2.1, 2.9, off)) * (led ? 3 : 1.7 * s.recentre) * Math.min(1, s.speed / 3);
      this.pitch += (f.pitch - this.pitch) * share(1.2 * smooth(LENS.hold, LENS.hold + 1, idle), dt);
    }
    this.yaw += follow(this.swing, swing, led || (idle > 0.8 && !s.aiming) ? 6 : 16, dt) * dt;   // it begins and ends gently; a look takes over at once
    const size = s.size / 1.75; const a = this.aim;
    const y = this._steady(dt, s.y, 13);
    this._arm(dt, s, lerp(F.arm, F.armAim, a));
    pivot.set(s.x - this.lagX, y + lerp(f.height, F.aim.height, a) * size - this.low.x, s.z - this.lagZ);
    right.set(Math.cos(this.yaw), 0, Math.sin(this.yaw));
    // To the shoulder first, as far as there is room beside him.
    const shoulder = lerp(f.shoulder, F.aim.shoulder, a) * this.beside.x;
    if (shoulder > 0.01) {
      // Over the other one when something stands at his right: a wall, the vehicle he has just left.
      const room = this.free(pivot, right, shoulder + 0.12, 0.2) - 0.12;
      const other = room < shoulder * 0.8 ? this.free(pivot, want.copy(right).negate(), shoulder + 0.12, 0.2) - 0.12 : 0;
      const side = follow(this.side, other > room ? -1 : 1, 10, dt);
      const most = side < 0 ? other : room;
      pivot.addScaledVector(right, clamp(side * shoulder, -Math.max(0, most), Math.max(0, most)));
    }
    const distance = lerp(f.distance * (this.tall() ? 0.95 : 1) + F.sprint.distance * this.sprint, F.aim.distance, a);
    // Looking up from below: closer, or the camera would lie on the ground.
    const up = clamp(this.pitch / F.high, 0, 1);
    const wanted = distance * (1 - 0.45 * up);
    // Round a lamp post or a palm behind him; `yaw`, by which he walks, stays. Never while he aims.
    const yaw = this.yaw + this._round(dt, this.yaw, this.pitch, wanted, s.aiming ? null : 0.45, s.aiming ? 12 : 3.5);
    const d = this._place(dt, pivot, yaw, this.pitch, wanted);
    this.fov = lerp(f.fov + F.sprint.fov * this.sprint, F.aim.fov, a);
    this._aimAt(yaw, this.pitch);
    this.showFigure = d > 0.5;
  }

  _first(dt, s) {
    this.dodge = 0; this.wasX = NaN; this.lagX = this.lagZ = 0;
    this._look(dt, s, -1.4, 1.4);
    follow(this.low, s.crouching ? 0.5 : 0, 11, dt); this.swing.x = this.swing.v = 0;
    const y = this._steady(dt, s.y, 16);
    const bob = Math.min(s.speed, 6.4) / 6.4;
    this.camera.position.set(s.x, y + LENS.foot.first.height * (s.size / 1.75) - this.low.x + 0.022 * bob * Math.sin(this.time * (6 + 7 * bob)), s.z);
    this._aimAt(this.yaw, this.pitch);
    this.aim += ((s.aiming ? 1 : 0) - this.aim) * share(12, dt);
    this.fov = lerp(LENS.foot.first.fov, LENS.foot.aim.fov, this.aim);
    this.showFigure = this.blend < 0.7;
  }

  /** What speed, bends and slopes do to the chase camera. */
  _feel(dt, s) {
    const C = LENS.chase;
    this.pace += (clamp((s.speed - C.from) / (C.to - C.from), 0, 1) - this.pace) * share(C.pace, dt);
    this.back += ((s.speed < -0.6 ? 1 : 0) - this.back) * share(2.2, dt);
    this.bend += ((s.speed > 1 ? clamp(s.turn * C.ahead, -C.bend, C.bend) : 0) - this.bend) * share(3, dt);
    nose.set(0, 0, -1).applyQuaternion(s.quaternion); upv.set(0, 1, 0).applyQuaternion(s.quaternion);
    this.slope += ((upv.y > 0.6 ? Math.asin(clamp(nose.y, -0.5, 0.5)) * C.slope : 0) - this.slope) * share(2.6, dt);
    if (Number.isFinite(s.heading)) {
      const way = s.heading + (s.speed > 5 ? clamp(s.slide, -0.9, 0.9) * C.slide : 0);
      this.follow = angleTo(0, this.follow + angleTo(this.follow, way) * share(C.follow, dt));
    }
  }

  _chase(dt, s, close) {
    const C = LENS.chase; const f = chaseOf(s.spec.dims, close); const tall = this.tall();
    this._feel(dt, s);
    this.wasX = NaN; this.lagX = this.lagZ = 0;
    this.orbit.step(dt, this._eased(dt, s), -1.1 - f.pitch, 0.6 - f.pitch);
    const pitch = f.pitch + this.slope + C.reversePitch * this.back + (tall ? C.narrowPitch : 0) + this.orbit.pitch;
    let yaw = this.follow + this.bend + this.orbit.yaw + (s.lookBack ? Math.PI : 0);
    const wanted = f.distance * (tall ? C.narrow : 1) * (1 + (close ? 0.5 : 1) * C.draw * this.pace + C.reverse * this.back);
    pivot.set(s.x, this._steady(dt, s.y, 14) + f.height, s.z);
    // The middle of the vehicle, not the middle between its axles.
    const b = boxOf(s.spec.dims);
    pivot.addScaledVector(nose, clamp(-(b.nose + b.tail) / 2, -1, 1));
    yaw += this._round(dt, yaw, pitch, wanted, Math.abs(s.speed) < 7 ? 1 : null);
    const d = this._place(dt, pivot, yaw, pitch, wanted);
    // With a wall close behind, from higher up and more from above, or the picture would be full of roof.
    const pressed = 1 - Math.min(d / wanted, 1);
    const { position } = this.camera;
    const rise = 1.6 * Math.max(0, pressed - 0.05); const lift = rise > 0 ? Math.min(rise, this.free(position, Y, rise, this._ball() * 0.8)) : 0;
    position.y += lift;
    const speed = Math.abs(s.speed);
    const shake = C.shake * smooth(C.shakeFrom, C.shakeTo, speed);
    if (shake > 0) { position.y += shake * Math.sin(this.time * 47); position.addScaledVector(right.set(Math.cos(yaw), 0, Math.sin(yaw)), shake * 0.7 * Math.sin(this.time * 39 + 1)); }
    this._aimAt(yaw, pitch - 0.28 * Math.min(lift, 1.6));
    this.yaw = angleTo(0, this.follow + this.orbit.yaw); this.pitch = pitch;
    this.fov = C.fov + C.open * this.pace * (close ? 1.3 : 1);
  }

  /**
   * A post or trunk between the camera and him, or his slow vehicle: a few degrees to the side. From a fast one it is past before the eye has
   * seen it. `from`: m from the pivot at which something counts; null: nothing does.
   */
  _round(dt, yaw, pitch, wanted, from, rate = 3.5) {
    let goal = 0;
    if (from !== null) {
      const blocked = (a) => { const hit = this.thin(pivot, viewDir(yaw + a, pitch, want).negate(), wanted + 0.6); return hit && hit.distance > from; };
      const { dodge } = this;
      if (blocked(dodge) || (dodge && blocked(0))) {
        goal = dodge;
        if (blocked(dodge)) for (const a of [0.1, -0.1, 0.2, -0.2, 0.32, -0.32]) if (!blocked(a)) { goal = a; break; }
      }
    }
    this.dodgeGoal = goal;
    this.dodge += (goal - this.dodge) * share(rate, dt);
    if (Math.abs(this.dodge) < 0.002 && !goal) this.dodge = 0;
    return this.dodge;
  }

  _bonnet(dt, s) {
    const { dims } = s.spec;
    this._feel(dt, s);
    this.orbit.step(dt, s.look, -0.6, 0.6);
    const two = s.spec.wheels < 4;
    const flat = ['van', 'minibus', 'bus'].includes(s.spec.class);
    const b = boxOf(dims);
    // Before the windscreen of a car, at the front of a van or a bus, at the eyes of a rider.
    if (two) want.set(0, s.seat.y + 0.68, s.seat.z + 0.06);
    else if (flat) want.set(0, dims.height * 0.6, b.nose - 0.12);
    else want.set(0, dims.height * 0.66 + 0.24, b.nose + dims.length * 0.27);
    want.applyQuaternion(s.quaternion);
    const c = this.camera;
    c.position.set(s.x + want.x, s.y + want.y, s.z + want.z);
    const yaw = this.orbit.yaw + (s.lookBack ? Math.PI : 0);
    q1.copy(s.quaternion);
    TILT.set(this.orbit.pitch - 0.05, -yaw, 0);
    c.quaternion.copy(q1).multiply(q0.setFromEuler(TILT));
    if (s.lookBack) c.position.y += dims.height * 0.35;
    this.showFigure = !two || this.blend < 0.6;
    this.fov = LENS.chase.fov + 4 + LENS.chase.open * this.pace;
    if (Number.isFinite(s.heading)) this.yaw = s.heading + this.orbit.yaw;
  }

  /** From the side of the road, following with the eye; a new place when the vehicle has gone by, or cannot be seen. */
  _cinema(dt, s) {
    const C = LENS.cinema;
    this._feel(dt, s);
    pivot.set(s.x, s.y + s.spec.dims.height * 0.55, s.z);
    let shot = this.shot;
    if (shot) {
      shot.t += dt;
      dir.copy(shot.p).sub(pivot); const l = dir.length(); dir.divideScalar(l || 1);
      shot.blind = this.free(pivot, dir, l, 0.05) < l - 0.3 ? shot.blind + dt : 0;
      const leaving = dir.x * nose.x + dir.z * nose.z < -0.3;
      if (shot.blind > C.blind || l > C.lose || (leaving && l > 26) || (shot.t > C.seconds && Math.abs(s.speed) > 2)) shot = null;
    }
    if (!shot) shot = this.shot = this._newShot(s);
    this.camera.position.copy(shot.p);
    dir.copy(pivot).sub(shot.p);
    const l = dir.length();
    const yaw = Math.atan2(dir.x, -dir.z); const pitch = Math.asin(clamp(dir.y / (l || 1), -1, 1));
    if (shot.fresh) { shot.yaw = yaw; shot.pitch = pitch; shot.fresh = false; }
    shot.yaw += angleTo(shot.yaw, yaw) * share(14, dt); shot.pitch += (pitch - shot.pitch) * share(14, dt);
    this._aimAt(shot.yaw, shot.pitch);
    this.fov = clamp((2 * Math.atan((s.spec.dims.length * 1.5) / Math.max(l, 1)) * 180) / Math.PI, C.tele, C.fov);
    this.yaw = Number.isFinite(s.heading) ? s.heading : this.yaw;
  }

  _newShot(s) {
    const C = LENS.cinema;
    const way = s.speed < -1 ? this.follow + Math.PI : this.follow;
    const ahead = clamp(Math.abs(s.speed) * 1.6, 7, C.ahead);
    this.shots = (this.shots || 0) + 1;
    const flip = this.shots % 2 ? 1 : -1;
    const r = this._ball();
    for (const [side, h, k] of [[4.6, 1.1, 1], [-4.6, 1.5, 1], [6.5, 3.2, 0.8], [-6.5, 3.2, 0.8], [3.4, 0.8, 0.5], [-3.4, 2.4, 0.5], [2.6, 5, 0.6]]) {
      const x = side * flip; const z = ahead * k;
      spot.set(s.x + Math.sin(way) * z + Math.cos(way) * x, 0, s.z - Math.cos(way) * z + Math.sin(way) * x);
      const land = this.world.heightAt(spot.x, spot.z);
      spot.y = Math.max(land, 0, Math.abs(land - s.y) < 5 ? land : s.y) + h;
      dir.copy(spot).sub(pivot); const l = dir.length(); dir.divideScalar(l);
      if (this.free(pivot, dir, l + 0.4, r) > l) return { p: spot.clone(), t: 0, blind: 0, yaw: 0, pitch: 0, fresh: true };
    }
    // Nowhere: above and behind.
    viewDir(way, -0.5, dir).negate();
    const d = Math.max(1.5, this.free(pivot, dir, 9, r));
    return { p: pivot.clone().addScaledVector(dir, d), t: C.seconds - 2.5, blind: 0, yaw: 0, pitch: 0, fresh: true };
  }
}

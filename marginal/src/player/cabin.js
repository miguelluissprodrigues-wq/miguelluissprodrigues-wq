/**
 * Getting into vehicles and out of them: which vehicle, which door, the way round it, the clip, the seat, and where there is
 * room to get out. `Cabin` runs the sequence at 60 Hz; the system owns input, camera and events. No renderer needed: without a
 * character or a model the times are the same.
 *
 * Vehicle frame as everywhere: forward −Z, right +X, origin on the ground between the axles.
 */
import { Quaternion } from 'three';
import { angleTo, boxDistance, boxOf, clamp, headingOfQuat, smooth, toLocal, toWorld, upOf } from './util.js';

/** Times in s, lengths in m, speeds in m/s. */
export const CABIN = {
  reach: 4.2,                               // from the body of the vehicle to him, to be offered
  fastEmpty: 3, fastDriven: 4.5,            // a vehicle faster than this is not offered
  run: 4.4, slow: 1.3,                      // on the way to the door, and at least that at the door
  patience: 5,                              // s until he gives up the way
  align: 0.08, board: 0.86, mount: 0.5,      // to the door exactly; the clip into a car; onto two wheels
  across: 0.62, slide: 0.22,                // the clip on the passenger's side, and from that seat to the driver's
  pull: 0.62,                               // somebody is taken out first
  force: 0.7,                               // a locked door
  leave: 0.72, dismount: 0.4, easy: 1.35,   // m from the door to the seat that the clips are for
  wide: 0.66, gap: 0.2, squeeze: 3,         // m beside the vehicle in which he walks; that are enough for him sideways; his speed there
  standing: 1.3, roll: 4.2,                 // m/s: below the first he gets out, below the second he runs on, above he rolls
};
const CLIP_IN = 1.7; const CLIP_OUT = 1.5;  // length of `enterCar`, `exitCar`
const P = { x: 0, y: 0, z: 0 }; const V = { x: 0, y: 0, z: 0 };
const L = { x: 0, y: 0, z: 0 }; const W = { x: 0, y: 0, z: 0 };
const qv = new Quaternion(); const qa = new Quaternion(); const qi = new Quaternion();
const Y = { x: 0, y: 1, z: 0 }; const X = { x: 1, y: 0, z: 0 };
const H = 1 / 60;                           // s of a tick
const HIP = 0.93;                           // m, of somebody who stands
const AIR = 0.36;                           // m between the vehicle and the middle of him on his way round it
const TALL = 1.45;                          // m: up to here he is as wide as he is
const LOOKS = 10;                           // so many looks for a vehicle until its doors are tried again

/**
 * The doors by which somebody can get to the wheel, the driver's first: `{ side: −1 left | 1 right, x, z, seat, cost }`.
 * `x`, `z`: where he stands, vehicle frame; `seat`: into which one he gets first; `cost`: m of detour that the other side counts for.
 */
export function doorsOf(spec) {
  const half = spec.dims.width / 2;
  const own = spec.seats[0];
  const side = own.door === 'R' ? 1 : -1;
  const stand = (s, at) => ({ side: s, x: s * Math.max(half + 0.33, Math.abs(at.x) * (Math.sign(at.x) === s ? 1 : 0) + 0.8), z: at.z });
  const list = [{ ...stand(side, own), seat: 0, cost: 0 }];
  let seat = 0;
  spec.seats.forEach((s, i) => {
    if (i && (s.door === 'R' ? 1 : -1) === -side && Math.abs(s.z - own.z) < 0.7 && (seat === 0 || Math.abs(s.x) > Math.abs(spec.seats[seat].x))) seat = i;
  });
  if (spec.wheels === 2 || spec.class === 'tuktuk') list.push({ ...stand(-side, own), seat: 0, cost: 0.3 });
  else if (seat) list.push({ ...stand(-side, spec.seats[seat]), seat, cost: 1.8 });
  return list;
}

/**
 * Corners to go round between two points beside a box, in its frame.
 * @param {{ w: number, nose: number, tail: number }} box @param {number} ax @param {number} az from @param {number} bx @param {number} bz to
 * @param {number} [air] m between him and the vehicle @param {number} [only] 1 or −1: this way round, not the shorter one
 * @returns {{ x: number, z: number }[]} without the goal; empty when the way is free
 */
export function wayRound(box, ax, az, bx, bz, air = AIR, only = 0) {
  const w = box.w + air; const n = box.nose - air; const t = box.tail + air;
  if (!cuts(w - 0.06, n + 0.06, t - 0.06, ax, az, bx, bz)) return [];
  const corners = [{ x: -w, z: n }, { x: w, z: n }, { x: w, z: t }, { x: -w, z: t }];
  let best = null; let least = Infinity;
  for (let i = 0; i < 4; i++) {
    for (const dir of only ? [only] : [1, -1]) {
      const list = []; let length = 0; let x = ax; let z = az;
      for (let k = 0; k < 3; k++) {
        const c = corners[(i + dir * k + 8) % 4];
        if (cuts(w - 0.06, n + 0.06, t - 0.06, x, z, c.x, c.z)) break;
        list.push(c); length += Math.hypot(c.x - x, c.z - z); x = c.x; z = c.z;
        if (cuts(w - 0.06, n + 0.06, t - 0.06, x, z, bx, bz)) continue;
        const all = length + Math.hypot(bx - x, bz - z);
        if (all < least) { least = all; best = list; }
        break;
      }
    }
  }
  return best || [];
}

/** Does a line cross the box |x| ≤ w, n ≤ z ≤ t? */
function cuts(w, n, t, ax, az, bx, bz) {
  let lo = 0; let hi = 1;
  for (const [a, d, from, to] of [[ax, bx - ax, -w, w], [az, bz - az, n, t]]) {
    if (Math.abs(d) < 1e-9) { if (a <= from || a >= to) return false; continue; }
    const u = (from - a) / d; const v = (to - a) / d;
    lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
  }
  return hi - lo > 1e-6;
}

/** Will something that moves like this come within `near` metres of a point in the next `seconds`? */
export function comesBy(dx, dz, vx, vz, near, seconds) {
  const v2 = vx * vx + vz * vz;
  if (v2 < 1) return false;
  const t = clamp(-(dx * vx + dz * vz) / v2, 0, seconds);
  return Math.hypot(dx + vx * t, dz + vz * t) < near;
}

export class Cabin {
  /**
   * @param {object} o
   * @param {object} o.physics @param {object} o.world @param {object} o.walker see walker.js
   * @param {() => object} o.vehicles the vehicles system @param {() => object|null} o.who the character, or null
   * @param {(type: string) => object|null} o.cockpitOf of the vehicle models
   * @param {(vehicle: object, door: object) => boolean} o.locked asked at the door
   * @param {(vehicle: object, out: object) => void} o.pull take the driver out: `out` = where he comes to stand, `{ x, y, z, heading, side, seat, ground }`
   * @param {() => object} o.home the group of all characters @param {(type: string, o?: object) => void} o.on `'force' 'forced' 'held' 'seated' 'leaving' 'out' 'cancel'`
   */
  constructor(o) {
    Object.assign(this, o);
    /** null | 'walk' | 'squeeze' | 'back' | 'align' | 'force' | 'pull' | 'board' | 'slide' | 'seated' | 'move' | 'leave' */
    this.phase = null;
    this.vehicle = null;
    this.door = null;
    this.t = 0; this.time = 0;
    this.local = { x: 0, y: 0, z: 0 };        // of the character, vehicle frame
    this.rise = { x: 0, y: 0, z: 0 };         // m
    this.tilt = new Quaternion();             // upright, in the vehicle's frame
    this.command = { dx: 0, dz: 0, push: 0, strafe: 0, face: null, glide: null };
    this.corners = null;
    this.narrow = null;                       // the way beside the vehicle where there is only room sideways: `{ x, z }` of its mouth
    this.spot = { x: 0, y: 0, z: 0 };         // of his feet there, in the world
    this.mouth = { x: 0, y: 0, z: 0 };        // of its mouth
    this.tight = false;                       // is he in there?
    this.close = false;                       // a step from the door: the vehicle no longer pushes him away
    this.tried = new WeakMap(); this.looks = 0;
  }

  get busy() { return this.phase !== null && this.phase !== 'seated'; }
  /** From the moment the vehicle is his. */
  get inside() { return this.phase === 'seated' || this.phase === 'board' || this.phase === 'slide' || this.phase === 'move' || this.phase === 'leave'; }

  /**
   * Position and frame of a vehicle into `P` and `qv`. A two-wheeler counts as upright, also while it leans on its stand or lies
   * on the ground: where he walks to is beside it on the ground.
   */
  _frame(vehicle) {
    vehicle.body.translation(P); vehicle.body.rotation(qv);
    if (vehicle.spec.wheels > 2) return;
    const h = headingOfQuat(qv);
    qv.setFromAxisAngle(Y, -(Number.isFinite(h) ? h : 0));
  }

  // ---- choosing ---------------------------------------------------------------------------

  /** Can he get to the wheel of it now? */
  usable(v) {
    if (!v.alive || !this.physics.isAlive(v.body) || v.mode === 'rails' || v.state.inWater || v.state.wrecked) return false;
    if (v.wheels.length > 2 && upOf(v.body.rotation(qv)) < 0.5) return false;
    return Math.abs(v.state.speed) < (v.driver ? CABIN.fastDriven : CABIN.fastEmpty);
  }

  /**
   * The vehicle to offer to somebody who stands here: only one that `enter` takes.
   * @returns {{ vehicle: object, distance: number } | null}
   */
  find(x, y, z, heading) {
    const found = [];
    this.looks += 1;
    for (const v of this.vehicles().list) {
      const p = v.body && this.physics.isAlive(v.body) ? v.body.translation(P) : null;
      if (!p || Math.abs(p.x - x) > 14 || Math.abs(p.z - z) > 14 || Math.abs(p.y - y) > 2.2) continue;
      this._frame(v);
      toLocal(P, qv, x, y, z, L);
      const d = boxDistance(boxOf(v.spec.dims), L.x, L.z);
      if (d > CABIN.reach || !this.usable(v)) continue;
      const dx = p.x - x; const dz = p.z - z; const l = Math.hypot(dx, dz) || 1;
      const ahead = (dx * Math.sin(heading) - dz * Math.cos(heading)) / l;
      const score = d + (1 - ahead) * 0.9 + (v === this.last ? -0.3 : 0);
      found.push({ vehicle: v, distance: d, score });
    }
    found.sort((a, b) => a.score - b.score);
    const best = found.find((f) => this._reachable(f.vehicle)) ?? null;
    this.last = best && best.vehicle;
    return best && { vehicle: best.vehicle, distance: best.distance };
  }

  /** Is there a way to one of its doors? Asked every frame, looked up a few times a second. */
  _reachable(vehicle) {
    let t = this.tried.get(vehicle);
    if (!t) this.tried.set(vehicle, t = { at: -Infinity, ok: false });
    if (this.looks - t.at >= LOOKS) { t.at = this.looks; t.ok = this._plan(vehicle) !== null; }
    return t.ok;
  }

  /** `doorsOf` as the vehicle stands: on a slope across it leans over who stands below it, and he stands further off. */
  doors(vehicle) {
    this._frame(vehicle);
    const lean = 2 * (qv.x * qv.y + qv.w * qv.z);                                // height that one metre to the right gains
    const { height } = vehicle.spec.dims;
    return doorsOf(vehicle.spec).map((d) => ({ ...d, x: d.x + d.side * Math.min(TALL, height - 0.3) * clamp(-lean * d.side, 0, 0.35) }));
  }

  /** m that are free beside the body of a vehicle between two places along it, at most 0.8. */
  _gap(vehicle, side, from, to) {
    const { STATIC, VEHICLE } = this.physics.GROUPS;
    const w = vehicle.spec.dims.width / 2 - 0.05;
    const a = Math.min(from, to) - 0.2; const b = Math.max(from, to) + 0.2; const n = Math.ceil((b - a) / 0.35);
    this._frame(vehicle);
    const out = toWorld(ZERO, qv, side, 0, 0, {});
    let least = 0.85;
    for (let i = 0; i <= n; i++) {
      for (const y of [0.45, 1]) {
        toWorld(P, qv, side * w, y, a + ((b - a) * i) / n, V);
        const hit = this.physics.raycast(V, out, least, STATIC | VEHICLE, { exclude: vehicle.body });
        if (hit) least = hit.distance;
      }
    }
    return least - 0.05;
  }

  /** Can he stand at a door, and walk away from there? */
  _stands(vehicle, door) {
    return this._free(vehicle, door.x, door.z, vehicle.seats[door.seat]) && (vehicle.spec.wheels === 2 || this._gap(vehicle, door.side, door.z, door.z) >= CABIN.wide);
  }

  /** Where he can stand at one end of a vehicle to go in beside it: vehicle frame, or null. */
  _mouth(vehicle, x, z) {
    for (const k of [1, 0.45]) if (this._free(vehicle, x * k, z, { x: x * k, z })) return { x: x * k, z };
    return null;
  }

  /** The ways between a vehicle and its neighbour to a door, through which he fits sideways: `{ door, mouth }`, from the nose and from the tail. */
  _narrows(vehicle, door) {
    const box = boxOf(vehicle.spec.dims); const list = [];
    if (vehicle.spec.wheels === 2 || !this._free(vehicle, door.x, door.z, vehicle.seats[door.seat], false)) return list;
    for (const z of [box.nose - 0.5, box.tail + 0.5]) {
      const gap = this._gap(vehicle, door.side, clamp(z, box.nose, box.tail), door.z);
      if (gap < CABIN.gap) continue;
      const x = door.side * Math.min(box.w + gap / 2, Math.abs(door.x));
      const mouth = this._mouth(vehicle, x, z);
      if (mouth) list.push({ door: { ...door, x }, mouth });
    }
    return list;
  }

  /**
   * The way in from where he stands.
   * @returns {{ door: object, corners: { x, z }[], narrow: { x, z }|null } | null} null when no door can be reached
   */
  _plan(vehicle) {
    const { walker } = this;
    const doors = this.doors(vehicle);
    toLocal(P, qv, walker.x, walker.y, walker.z, L);
    const from = { x: L.x, z: L.z }; const box = boxOf(vehicle.spec.dims);
    const start = { x: walker.x, y: walker.y, z: walker.z };
    let best = null; let least = Infinity;
    const look = (door, goal, narrow, extra) => {
      const air = Math.max(AIR, Math.abs(door.x) - box.w);
      const seen = [];
      for (const dir of [1, -1]) {
        const corners = wayRound(box, from.x, from.z, goal.x, goal.z, narrow ? AIR : air, dir);
        const direct = !corners.length;
        if (direct && dir < 0) break;                                            // the same way again
        const way = [...corners, goal];
        let length = extra; let { x, z } = from;
        for (const c of way) { length += Math.hypot(c.x - x, c.z - z); x = c.x; z = c.z; }
        seen.push({ way, corners, length });
      }
      for (const { way, corners, length } of seen.sort((a, b) => a.length - b.length)) {
        if (length >= least) return;
        let a = start;
        const free = way.every((c) => { const b = { ...this._at(vehicle, c.x, c.z) }; const ok = walker.clear(a, b, vehicle.body); a = b; return ok; });
        if (!free) continue;
        least = length; best = { door, corners: narrow ? way : corners, narrow };
        return;
      }
    };
    for (const door of doors) if (this._stands(vehicle, door)) look(door, door, null, door.cost);
    if (!best) for (const door of doors) for (const n of this._narrows(vehicle, door)) look(n.door, n.mouth, n.mouth, door.cost + 0.5 + Math.abs(n.mouth.z - door.z));
    return best;
  }

  /** Where he stands at a door, in the world: writes `W`. Height: what is solid there. */
  _at(vehicle, x, z, out = W) {
    this._frame(vehicle);
    toWorld(P, qv, x, 0, z, out);
    out.y = this.physics.groundAt(out.x, out.z, Math.max(P.y, out.y) + 1.1);
    return out;
  }

  /** Is there room to stand at a place beside the vehicle, and nothing solid between it and the seat? Leaves the place in `W`. `room` false: only the second. */
  _free(vehicle, x, z, seat = vehicle.seats[0], room = true) {
    this._at(vehicle, x, z);
    if (Math.abs(W.y - P.y - (toWorld(P, qv, x, 0, z, V).y - P.y)) > 0.75) return false;       // a drop or a wall beside it
    if (room && !this.walker.room(W.x, W.y, W.z, vehicle.body)) return false;
    const { STATIC } = this.physics.GROUPS;
    toWorld(P, qv, clamp(seat.x, -0.6, 0.6), 0.95, seat.z, V);
    const dx = W.x - V.x; const dy = W.y + 0.95 - V.y; const dz = W.z - V.z;
    return !this.physics.raycast(V, { x: dx, y: dy, z: dz }, Math.hypot(dx, dy, dz), STATIC, { exclude: vehicle.body });
  }

  // ---- in ---------------------------------------------------------------------------------

  /** Go to a vehicle and get in. @returns {boolean} false when no door can be reached */
  enter(vehicle) {
    if (this.phase || !this.usable(vehicle)) return false;
    const plan = this._plan(vehicle);
    if (!plan) return false;
    this.vehicle = vehicle; this.door = plan.door; this.corners = plan.corners; this.narrow = plan.narrow;
    this.near = Infinity; this.stuck = 0; this.close = false; this.tight = false;
    this._go('walk');
    return true;
  }

  _go(phase) { this.phase = phase; this.t = 0; }

  /** Before the door is open: on the way, or at the lock. */
  get coming() { return this.phase === 'walk' || this.phase === 'squeeze' || this.phase === 'align' || this.phase === 'force'; }

  /** Give the way up. From between two vehicles he goes back out first; `now`: he stands there at once. */
  cancel(now = false) {
    if (this.phase !== 'back') {
      if (!this.coming) return;
      if (this.tight) { this._go('back'); this.vehicle = null; } else { this.phase = null; this.vehicle = null; this.on('cancel'); return; }
    }
    if (now) this._outside();
  }

  _outside() {
    const { mouth, walker } = this;
    if (this.tight) { this.tight = false; walker.place(mouth.x, mouth.y, mouth.z, walker.heading); }
    this.phase = null; this.vehicle = null;
    this.on('cancel');
  }

  /** Put him behind the wheel without a way (start, load, missions). */
  sit(vehicle) {
    this.vehicle = vehicle; this.door = doorsOf(vehicle.spec)[0]; this.time = 0; this.tight = false;
    this.walker.remove();
    this._seated();
  }

  /** One fixed step. Returns the command for the walker while he walks to the door, else null. */
  tick(h) {
    if (!this.phase || this.phase === 'seated') return null;
    this.t += h;
    const v = this.vehicle;
    if (this.phase === 'walk') return this._walk(h);
    if (this.phase === 'squeeze') return this._squeeze(h);
    if (this.phase === 'back') return this._back(h);
    if (this.phase === 'align') return this._align();
    if (this.phase === 'force') { if (this.t >= CABIN.force) { this.on('forced'); this._hold(); } return this._stand(); }
    if (this.phase === 'pull') { v.setInput(HOLD); if (this.t >= CABIN.pull) this._board(); return null; }
    if (this.phase === 'board') { v.setInput(HOLD); if (this.t >= this.time) { if (this.door.seat) this._go('slide'); else this._seated(); } return null; }
    if (this.phase === 'slide') { v.setInput(HOLD); if (this.t >= CABIN.slide) this._seated(); return null; }
    if (this.phase === 'move') { if (this.t >= CABIN.slide) this._leave(); return null; }
    if (this.phase === 'leave' && this.t >= this.time) this._out();
    return null;
  }

  _stand() { const c = this.command; c.push = 0; c.dx = c.dz = 0; c.strafe = 0; c.face = this.heading; c.glide = this.tight ? this.spot : null; return c; }

  /** Sideways along the vehicle to its door, in its own frame: nothing holds him up, and his chest is to the vehicle. */
  _squeeze(h) {
    const { vehicle, door, command: c } = this;
    if (this.t > CABIN.patience || !this.usable(vehicle)) { this.cancel(); return this._stand(); }
    const box = boxOf(vehicle.spec.dims); const at = this.local;
    const end = clamp(this.narrow.z, box.nose - 0.12, box.tail + 0.12);
    const inside = Math.abs(at.x - door.x) < 0.02 || (at.z - end) * Math.sign(door.z - end) > 0;
    const goal = inside ? door : { x: door.x, z: end };
    const dx = goal.x - at.x; const dz = goal.z - at.z; const d = Math.hypot(dx, dz); const step = CABIN.squeeze * h;
    const k = d > step ? step / d : 1;
    at.x += dx * k; at.z += dz * k;
    this._keep(vehicle, at.x, at.z);
    this.heading = headingOfQuat(qv);
    if (inside && k === 1) { this._begin(); return this._stand(); }
    c.push = 0; c.strafe = undefined; c.glide = this.spot;
    c.face = this.heading + (door.z < at.z ? 0 : Math.PI) + door.side * (door.z < at.z ? -0.8 : 0.8);
    return c;
  }

  /** Feet at a place beside the vehicle, into `spot`. */
  _keep(vehicle, x, z) { const { spot } = this; this._at(vehicle, x, z); spot.x = W.x; spot.y = W.y; spot.z = W.z; }

  /** Out again from between two vehicles, whatever has become of his. */
  _back(h) {
    const { spot, mouth, command: c } = this;
    const dx = mouth.x - spot.x; const dz = mouth.z - spot.z; const d = Math.hypot(dx, dz); const step = CABIN.squeeze * h;
    if (d <= step || this.t > CABIN.patience) { this._outside(); return null; }
    spot.x += (dx / d) * step; spot.z += (dz / d) * step;
    spot.y = this.physics.groundAt(spot.x, spot.z, spot.y + 1.1);
    c.push = 0; c.strafe = undefined; c.glide = spot; c.face = Math.atan2(dx, -dz);
    return c;
  }

  _walk(h) {
    const { walker, door, vehicle, command: c } = this;
    const speed = Math.abs(vehicle.state.speed);
    if (this.t > CABIN.patience || !this.usable(vehicle)) { this.cancel(); return null; }
    this._frame(vehicle);
    toLocal(P, qv, walker.x, walker.y, walker.z, L);
    if (boxDistance(boxOf(vehicle.spec.dims), L.x, L.z) > CABIN.reach + 3) { this.cancel(); return null; }
    while (this.corners.length && Math.hypot(this.corners[0].x - L.x, this.corners[0].z - L.z) < 0.3) { this.corners.shift(); this.near = Infinity; }
    if (this.narrow && !this.corners.length) {
      this.local.x = L.x; this.local.z = L.z; this.tight = true;
      toWorld(P, qv, this.narrow.x, 0, this.narrow.z, this.mouth); this.mouth.y = walker.y;
      this._go('squeeze');
      return this._squeeze(h);
    }
    const goal = this.corners[0] || door;
    const lx = goal.x - L.x; const lz = goal.z - L.z;
    const d = Math.hypot(lx, lz);
    this.close = goal === door && d < 1;
    if (d < this.near - 0.01) { this.near = d; this.stuck = 0; } else this.stuck += h;
    if (goal === door && (d < 0.16 || (d < 0.6 && this.stuck > 0.15))) {
      if (speed < 2.2) { this._begin(); return this._stand(); }
    }
    this.heading = headingOfQuat(qv);
    toWorld(ZERO, qv, lx, 0, lz, W);
    const l = Math.hypot(W.x, W.z) || 1;
    c.dx = W.x / l; c.dz = W.z / l; c.push = 1; c.glide = null;
    let rest = d;
    if (goal !== door) rest = 9;
    c.strafe = clamp(rest * 9, CABIN.slow, CABIN.run) + speed;
    c.face = rest < 0.7 ? this.heading : Math.atan2(c.dx, -c.dz);
    return c;
  }

  _begin() { this._go('align'); }

  _align() {
    if (this.t < CABIN.align) return this._stand();
    if (this.locked(this.vehicle, this.door)) { this._go('force'); this.on('force', { seconds: CABIN.force }); return this._stand(); }
    this._hold();
    return null;
  }

  /** The door is open: from here the vehicle is held, and the body leaves the world. */
  _hold() {
    const { vehicle, door } = this;
    const occupied = vehicle.driver;
    if (vehicle.spec.wheels === 2) {                                             // off its stand, or up from the ground
      this._frame(vehicle);
      const down = vehicle.state.fallen || upOf(vehicle.body.rotation(qa)) < 0.985;
      if (down) vehicle.setPose(P.x, P.y, P.z, headingOfQuat(qv));
    }
    vehicle.setInput(HOLD);
    vehicle.setInput(HANDS_OFF);
    this._attach(door.x, door.z);
    if (occupied) {
      const place = this._at(vehicle, door.x, door.z);
      const out = { x: place.x, y: place.y, z: place.z, heading: headingOfQuat(vehicle.body.rotation(qv)), side: door.side, seat: vehicle.seats[0], door, ground: this.local.y };
      this.local.z += 0.85; this.shift.z -= 0.85;                                                      // he makes room behind the door
      this._go('pull');
      this.pull(vehicle, out);
      this.on('held', { occupied });
      return;
    }
    this.on('held', { occupied: null });
    this._board();
  }

  /** Character into the vehicle's frame, standing at x, z; its physics body goes. */
  _attach(x, z) {
    const { vehicle, local, tilt } = this;
    this._frame(vehicle);
    const at = this._at(vehicle, x, z, {});
    toLocal(P, qv, at.x, at.y, at.z, local);
    local.x = x; local.z = z;
    // Upright, seen from a vehicle that may lean.
    const h = headingOfQuat(qv);
    qa.setFromAxisAngle(Y, -(Number.isFinite(h) ? h : 0));
    tilt.copy(qi.copy(qv).invert()).multiply(qa);
    this.heading = Number.isFinite(h) ? h : this.walker.heading;
    this.shift = { x: 0, y: 0, z: 0, heading: 0 };
    if (this.walker.body) {                                                      // from where he really stands, not from where he should
      const from = this.walker.body.translation(V);
      toLocal(P, qv, from.x + this.walker.leadX, from.y + this.walker.lift, from.z + this.walker.leadZ, L);
      this.shift.x = L.x - local.x; this.shift.y = L.y - local.y; this.shift.z = L.z - local.z; this.shift.heading = angleTo(this.heading, this.walker.heading);
    }
    this.walker.remove(); this.tight = false;
    const who = this.who();
    if (who && vehicle.object3D) vehicle.object3D.add(who.object3D);
  }

  /** Up into a bus it is further than the clip of a car reaches: the rest of the way, `rise`, he is carried over the whole of it. */
  _climb(seat) {
    const { local, rise } = this; const x = seat.x - local.x; const y = seat.y - local.y; const z = seat.z - local.z; const k = Math.max(0, 1 - CABIN.easy / Math.hypot(x, y - 0.55, z));
    rise.x = x * k; rise.y = (y - 0.55) * k; rise.z = z * k;
  }

  /** The seat as the clip is to reach it. */
  _from(seat) { const { local, rise } = this; return { x: seat.x - local.x - rise.x, y: seat.y - local.y - rise.y, z: seat.z - local.z - rise.z }; }

  _board() {
    const { vehicle, door, local } = this;
    const bike = vehicle.spec.wheels === 2;
    const seat = vehicle.seats[door.seat];
    local.z = door.z;
    this.time = bike ? CABIN.mount : door.seat ? CABIN.across : CABIN.board;
    this._climb(seat);
    const legs = bike && this.phase !== 'pull' ? this.who()?.anim?.P : null;
    if (legs) {                                                                   // the hip of who stands is not right over his feet, and that of a rider is where he is
      const { shift } = this; const c = Math.cos(shift.heading); const n = Math.sin(shift.heading); shift.x += c * legs[0] - n * legs[2]; shift.y += legs[1] - HIP; shift.z += n * legs[0] + c * legs[2];
    }
    if (this.phase === 'pull') { this.shift.x = this.shift.y = this.shift.heading = 0; this.shift.z = 0.85; }
    this._go('board');
    const who = this.who();
    if (!who) return;
    if (bike) this._drive(who, vehicle, this.time * 0.9);                        // the legs go from standing to riding while the hip goes over
    else {
      who.play('enterCar', {
        side: door.side > 0 ? 'R' : 'L', fade: 0.12, speed: CLIP_IN / this.time, seat: this._from(seat), ...(door.seat ? null : this._cockpit(vehicle)),
      });
    }
  }

  _seated() {
    const { vehicle } = this;
    this._go('seated');
    const who = this.who();
    if (who && vehicle.object3D) {
      vehicle.object3D.add(who.object3D);
      if (vehicle.spec.wheels > 2 || !this.time) this._drive(who, vehicle, 0);
    }
    this.on('seated');
  }

  /** Floor and wheel of a vehicle as his hip has them on the seat: `{ floor, wheel }` for the clips. */
  _cockpit(vehicle) {
    const pit = this.cockpitOf(vehicle.type);
    const { hip, floor, wheel } = pit || { hip: vehicle.seats[0], floor: vehicle.seats[0].y - 0.33, wheel: null };
    this.hip = hip;
    return { floor: hip.y - floor, ...(wheel ? { wheel: { x: wheel.x - hip.x, y: wheel.y - hip.y, z: wheel.z - hip.z, radius: wheel.radius, tilt: wheel.tilt } } : null) };
  }

  _drive(who, vehicle, fade) {
    const pit = this._cockpit(vehicle); const { hip } = this; const reach = pit.wheel; let depth = pit.floor;
    if (vehicle.spec.wheels === 2) {
      // The clip leans back as in a car; `show` leans him forward about the hip. Grips and foot rests as he sees them from there.
      const { lean, y, z, foot, back } = RIDE;
      this.hip = { x: hip.x, y: hip.y, z: hip.z + back }; const c = Math.cos(lean); const n = Math.sin(lean);
      if (reach) { const up = reach.y + y; const far = reach.z + z - back; reach.y = up * c - far * n; reach.z = up * n + far * c; reach.tilt -= lean; }
      depth = (depth - foot * n) / c;
    }
    who.play('drive', { fade, floor: depth, ...(reach ? { wheel: reach } : {}) });
  }

  // ---- out --------------------------------------------------------------------------------

  /**
   * Places to get out to, the best first: `{ x, z, door, wx, wy, wz, narrow }`, `door` null where no clip fits. `narrow`: beside the door there is
   * only room sideways; he goes on to `w…`, at the end of the vehicle.
   */
  exits(vehicle) {
    const box = boxOf(vehicle.spec.dims);
    const list = [];
    const upright = upOf(vehicle.body.rotation(qv)) > 0.75;
    if (upright) {
      for (const door of this.doors(vehicle)) {
        if (this._stands(vehicle, door)) list.push({ x: door.x, z: door.z, door });
        else for (const n of this._narrows(vehicle, door)) list.push({ x: n.mouth.x, z: n.mouth.z, door: n.door, narrow: n.mouth });
      }
    }
    for (const s of [-1, 1]) for (const k of [0.3, 0.75]) list.push({ x: s * (box.w + 0.45), z: box.nose + (box.tail - box.nose) * k, door: null });
    list.push({ x: 0, z: box.tail + 0.5, door: null }, { x: 0, z: box.nose - 0.5, door: null });
    const fits = [];
    for (const o of list) {
      if (!upright) { if (!this._beside(vehicle, o)) continue; } else if (!this._free(vehicle, o.x, o.z)) continue;
      let danger = o.door ? o.door.cost * 0.1 + (o.narrow ? 0.6 + 0.1 * Math.abs(o.narrow.z - o.door.z) : 0) : 1.5;
      for (const v of this.vehicles().list) {
        if (v === vehicle || !v.body || v.body.isSleeping()) continue;
        v.body.translation(L); v.body.linvel(V);
        if (comesBy(L.x - W.x, L.z - W.z, V.x, V.z, 1.9 + v.spec.dims.width / 2, 1.6)) danger += 4;
      }
      fits.push({ ...o, wx: W.x, wy: W.y, wz: W.z, danger });
    }
    return fits.sort((a, b) => a.danger - b.danger);
  }

  /** The same for a vehicle on its side or roof: round it on the ground, whatever its own axes say. */
  _beside(vehicle, o) {
    this._frame(vehicle);
    const h = headingOfQuat(qv) || 0;
    const r = Math.max(vehicle.spec.dims.width, vehicle.spec.dims.height) / 2 + 0.6;
    const x = Math.sign(o.x) * Math.max(Math.abs(o.x), o.x ? r + 0.3 : 0);
    W.x = P.x + Math.cos(h) * x - Math.sin(h) * o.z; W.z = P.z + Math.sin(h) * x + Math.cos(h) * o.z;
    W.y = this.physics.groundAt(W.x, W.z, P.y + 1);
    return Math.abs(W.y - P.y) < 2.2 && this.walker.room(W.x, W.y, W.z);
  }

  /** Get out of a standing vehicle. @returns {boolean} false when there is no room anywhere */
  leave() {
    if (this.phase !== 'seated') return false;
    const [best] = this.exits(this.vehicle);
    if (!best) return false;
    this.exit = best; this.door = best.door;
    this.vehicle.setInput(HOLD);
    this.vehicle.setInput(HANDS_OFF);
    this.on('leaving');
    if (best.door && best.door.seat) this._go('move'); else this._leave();
    return true;
  }

  _leave() {
    const { vehicle, door, exit } = this;
    const who = this.who();
    if (!door) { this.time = 0; this._out(); return; }
    this._attach(door.x, door.z);
    const bike = vehicle.spec.wheels === 2;
    this.time = bike ? CABIN.dismount : CABIN.leave;
    this._climb(vehicle.seats[door.seat]);
    this._go('leave');
    exit.clip = !bike;
    if (!who) return;
    const seat = vehicle.seats[door.seat];
    if (bike) who.stop({ fade: this.time * 0.8 });
    else who.play('exitCar', { side: door.side > 0 ? 'R' : 'L', fade: 0.1, speed: CLIP_OUT / this.time, seat: this._from(seat), ...(door.seat ? null : this._cockpit(vehicle)) });
  }

  /** On his feet beside it. */
  _out() {
    const { vehicle, exit, door } = this;
    let heading = headingOfQuat(vehicle.body.rotation(qv));
    if (!Number.isFinite(heading)) heading = this.walker.heading;
    const { mouth, spot } = this;
    mouth.x = exit.wx; mouth.y = exit.wy; mouth.z = exit.wz;
    if (door) { this._keep(vehicle, door.x, door.z); exit.wx = spot.x; exit.wy = spot.y; exit.wz = spot.z; }
    this._free3D();
    this.phase = null; this.vehicle = null;
    this.on('out', { vehicle, x: exit.wx, y: exit.wy, z: exit.wz, heading, clip: Boolean(door) });
    if (exit.narrow) { this.tight = true; this._go('back'); }
  }

  /** Character back into the scene. */
  _free3D() {
    const who = this.who();
    if (!who) return;
    this.home().add(who.object3D);
    who.object3D.rotation.set(0, 0, 0);
  }

  /**
   * Out at once, wherever: thrown off, rolling out, sinking.
   * @returns {{ x, y, z, heading, vx, vy, vz, side } | null} feet, and the speed of the vehicle there; null when both sides are walled up (`force`: never null)
   */
  jump(force = false) {
    const { vehicle } = this;
    if (!vehicle) return null;
    let found = null;
    const bike = vehicle.spec.wheels === 2;
    const heading = headingOfQuat(vehicle.body.rotation(qv)) || 0;
    for (const door of this.doors(vehicle)) {
      if (!this._free(vehicle, door.x * (bike ? 0.4 : 1), door.z) || (!bike && this._gap(vehicle, door.side, door.z, door.z) < CABIN.wide)) continue;
      this._at(vehicle, door.x * (bike ? 0.4 : 1), door.z);
      found = { x: W.x, y: W.y, z: W.z, side: door.side };
      break;
    }
    if (!found && !force) return null;
    if (!found && !bike) { const [e] = this.exits(vehicle); if (e) found = { x: e.wx, y: e.wy, z: e.wz, side: 0 }; }
    vehicle.body.translation(P); vehicle.body.linvel(V);
    if (!found) found = { x: P.x, y: this.physics.groundAt(P.x, P.z, P.y + 3) + (bike ? 0 : 0.1), z: P.z, side: 0 };
    if (bike) found.y = Math.max(found.y, P.y + 0.4);
    this._free3D();
    this.phase = null; this.vehicle = null;
    return { ...found, heading, vx: V.x, vy: V.y, vz: V.z };
  }

  // ---- picture ----------------------------------------------------------------------------

  /** Once a frame, after the characters have been animated: where he is in the vehicle. `alpha`: the share between the last two ticks that is drawn, as `ctx.time.alpha`. */
  show(alpha = 1) {
    const who = this.who();
    if (!who || !this.vehicle?.object3D || !who.object3D.parent || !this.inside && this.phase !== 'pull') return;
    const { position: p, quaternion: q } = who.object3D;
    const { local, vehicle } = this; const t = Math.max(0, this.t - (1 - alpha) * H);
    if (this.phase === 'seated') { p.set(this.hip.x, this.hip.y, this.hip.z); if (vehicle.spec.wheels === 2) q.setFromAxisAngle(X, -RIDE.lean); else q.identity(); return; }
    if (this.phase === 'slide' || this.phase === 'move') {
      const a = vehicle.seats[this.door.seat]; const b = this.hip || vehicle.seats[0];
      let k = smooth(0, CABIN.slide, t);
      if (this.phase === 'move') k = 1 - k;
      if (this.phase === 'slide' && !this.sliding) { this.sliding = true; this._drive(who, vehicle, 0); }
      p.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k); q.identity();
      return;
    }
    this.sliding = false;
    const bike = vehicle.spec.wheels === 2;
    const k = this.phase === 'pull' ? 0 : clamp(t / (this.time || 1), 0, 1);
    const inwards = this.phase === 'leave' ? 1 - k : k;
    // The rest of the way to the door's place goes in the first tenths.
    const s = this.phase === 'leave' ? 0 : 1 - smooth(0, 0.22, t);
    p.set(local.x + this.shift.x * s, local.y + this.shift.y * s, local.z + this.shift.z * s);
    q.copy(this.tilt);
    if (s > 0) q.multiply(qa.setFromAxisAngle(Y, -this.shift.heading * s));
    q.slerp(IDENTITY, bike ? inwards : smooth(0.1, 0.7, inwards));
    if (!bike) { const u = this.phase === 'pull' ? 0 : smooth(0.05, 0.95, inwards); p.x += this.rise.x * u; p.y += this.rise.y * u; p.z += this.rise.z * u; }
    if (bike) {
      // No clip for this: the hip goes over to the saddle. `drive` counts from the hip, standing from the feet.
      const u = smooth(0, 1, inwards); const seat = vehicle.seats[0]; const up = this.phase === 'leave' || this.phase === 'pull' ? 0 : HIP;
      p.x += (seat.x - p.x) * u; p.z += (seat.z + RIDE.back - p.z) * u;
      p.y += (seat.y - HIP - p.y) * u + up + 0.14 * Math.sin(Math.PI * u);
      q.multiply(qa.setFromAxisAngle(X, -RIDE.lean * u));
    }
  }
}

const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });
const IDENTITY = new Quaternion();
const HOLD = Object.freeze({ throttle: 0, brake: 1, steer: 0, handbrake: 1 });
/**
 * A rider: how far he leans forward, rad; how much further than on a steering wheel his fists go; how far ahead of the hip the clip has his
 * feet, and how far back on the saddle he sits so that they come to the foot rests, m.
 */
const RIDE = Object.freeze({ lean: 0.4, y: 0, z: -0.005, foot: 0.68, back: 0.06 });
const HANDS_OFF = Object.freeze({ horn: false, lights: undefined });

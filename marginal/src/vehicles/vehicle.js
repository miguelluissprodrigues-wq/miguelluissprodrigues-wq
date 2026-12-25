/**
 * One vehicle: a rigid body on raycast wheels (DESIGN 6.1 "Vehicle entity", 6.3 R9, R10).
 *
 * Tick order: `tick(h)` from `fixedUpdate` reads the body once, solves drivetrain, suspension and
 * tyres for the speed at the start of the tick, and applies one summed impulse. All forces are
 * implicit over the tick (R10d), so nothing oscillates at 60 Hz. `show(alpha)` once per frame
 * passes the result to the visual. No renderer needed. `tick`, `rail` and `show` create no objects of
 * their own (scratch below), but they are not free of garbage: `physics.raycast`, the bindings of
 * Rapier and boxed numbers come to some 10 KB a tick for a driving car (measured in Node).
 */
import { Drivetrain, dragForTopSpeed } from './drivetrain.js';
import { curve, curveShape, solveWheel } from './tyres.js';
import { tuningOf } from './tuning.js';

const G = 9.81;
const RHO = 1.2;
// Rapier integrates gravity in 4 solver iterations but an impulse all at once, so the velocity it
// reports after a step is this much of g·h below the mean one: at rest it reads −0.06 m/s.
const LAG = 3 / 8;
const UNDERSIDE = 0.32;                // of the chassis collider, m (R10a: at least 0.30)
const DROOP = 0.3;                     // hub to the start of its ray at rest, m
const HOLD_SPEED = 0.6;                // m/s: below it a vehicle without throttle holds itself
const STEP_RATE = 1.2;                 // m/s at which the spring takes up a step of the ground
const PADDLE = 2.4;                    // m/s backwards without a reverse gear, the rider's feet on the ground
const PADDLE_PUSH = 1.5;               // m/s² that he starts it with
const BACK_G = 0.45;                   // share of its side acceleration that full lock gives up in reverse
const STILL = 0.03;                    // m/s, rad/s: at rest
const REST_TICKS = 40;                 // at rest that long: sleep
const STALL_DEPTH = 0.55;              // m of water over the ground line that stop the engine
const FLOOD_TIME = 10;                 // s until an open-water car has no buoyancy left
const TILT_ON = Math.cos((80 * Math.PI) / 180);
const TILT_OFF = Math.cos((60 * Math.PI) / 180);
const SLUMPED = 65536;                 // bit of the occupants: the driver lies over the wheel (`visual/material.js`)
const BLINK = 1.4;                     // Hz
const O = -0;

/** Weather in which people drive with head lamps on by day, and in which they switch the fog lamps on. */
export const isMurky = (w) => (w?.rain ?? 0) > 0.15 || (w?.fog ?? 0) > 0.4;
export const isFoggy = (w) => (w?.rain ?? 0) > 0.45 || (w?.fog ?? 0) > 0.4;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const moveTo = (v, to, step) => (v < to ? Math.min(v + step, to) : Math.max(v - step, to));

// Scratch, shared by all vehicles: a tick never nests.
const P = { x: -0, y: -0, z: -0 };
const Q = { x: -0, y: -0, z: -0, w: -0 };
const V = { x: -0, y: -0, z: -0 };
const W = { x: -0, y: -0, z: -0 };
const ORIGIN = { x: -0, y: -0, z: -0 };
const DOWN = { x: -0, y: -0, z: -0 };
const J = { x: -0, y: -0, z: -0 };        // sum of the impulses, N·s
const T = { x: -0, y: -0, z: -0 };        // sum of their moments about the centre of mass
const AT = { x: -0, y: -0, z: -0 };
const F = { x: -0, y: -0, z: -0 };        // forward, right and up of the body
const R = { x: -0, y: -0, z: -0 };
const U = { x: -0, y: -0, z: -0 };
const SURFACE = { mu: 1, roll: 0, id: 0 };

/** Directions of the body axes from its rotation. */
function axes(q) {
  const { x, y, z, w } = q;
  R.x = 1 - 2 * (y * y + z * z); R.y = 2 * (x * y + w * z); R.z = 2 * (x * z - w * y);
  U.x = 2 * (x * y - w * z); U.y = 1 - 2 * (x * x + z * z); U.z = 2 * (y * z + w * x);
  F.x = -2 * (x * z + w * y); F.y = -2 * (y * z - w * x); F.z = -(1 - 2 * (x * x + y * y));
}

/** The ray of a wheel against the plane of its last contact. @returns {boolean} within `reach`; `hit` then tells where */
function overPlane(hit, reach) {
  const { normal: n, point: p } = hit;
  const down = DOWN.x * n.x + DOWN.y * n.y + DOWN.z * n.z;
  if (down > -0.3) return false;
  const d = ((p.x - ORIGIN.x) * n.x + (p.y - ORIGIN.y) * n.y + (p.z - ORIGIN.z) * n.z) / down;
  if (!(d >= 0 && d <= reach)) return false;
  hit.distance = d;
  p.x = ORIGIN.x + DOWN.x * d; p.y = ORIGIN.y + DOWN.y * d; p.z = ORIGIN.z + DOWN.z * d;
  return true;
}

/** Add an impulse (N·s) at an arm from the centre of mass. */
function push(jx, jy, jz, ax, ay, az) {
  J.x += jx; J.y += jy; J.z += jz;
  T.x += ay * jz - az * jy;
  T.y += az * jx - ax * jz;
  T.z += ax * jy - ay * jx;
}

/** Wheel centres in the vehicle frame, in the order of DESIGN 6.1. */
export function wheelPlaces(spec) {
  const { wheelbase, trackF, trackR, wheelRadius } = spec.dims;
  const f = -wheelbase / 2;
  const r = wheelbase / 2;
  const a = trackF / 2;
  const b = trackR / 2;
  const gap = wheelRadius * 1.3;       // half the distance between the axles of a rear bogie
  const places = {
    2: [[0, f], [0, r]],
    3: [[0, f], [-b, r], [b, r]],
    4: [[-a, f], [a, f], [-b, r], [b, r]],
    6: [[-a, f], [a, f], [-b, r - gap], [b, r - gap], [-b, r + gap], [b, r + gap]],
  }[spec.wheels];
  if (!places) throw new RangeError(`vehicles: ${spec.wheels} wheels`);
  return places;
}

/** Corners of the chassis hull: chamfered nose and tail, a body, a narrower cabin. */
function hullPoints(spec) {
  const { length, width, height, wheelbase, overhangF } = spec.dims;
  const nose = -(wheelbase / 2 + overhangF);
  const tail = nose + length;
  const bike = spec.wheels === 2;
  const tall = ['van', 'minibus', 'bus', 'tuktuk'].includes(spec.class);
  const belt = bike ? height * 0.75 : tall ? height * 0.6 : Math.max(height * 0.62, 0.7);
  const w = (width / 2) * (bike ? 0.55 : 1);
  const roof = w * (tall ? 0.94 : 0.76);
  const cut = Math.min(0.35, length * 0.08);
  const pts = [];
  const ring = (y, z0, z1, x) => { for (const z of [z0, z1]) pts.push(-x, y, z, x, y, z); };
  ring(UNDERSIDE, nose + cut, tail - cut, w * 0.92);
  ring(UNDERSIDE + 0.16, nose, tail, w * 0.96);
  ring(belt, nose + 0.03, tail - 0.03, w);
  ring(height, nose + length * (tall ? 0.1 : 0.38), tail - length * (tall ? 0.02 : 0.2), roof);
  return new Float32Array(pts);
}

export class Vehicle {
  /**
   * @param {object} sys what the system shares: `{ ctx, physics, solid(x, z), remove(vehicle), emit(type, payload) }`
   * @param {string} type catalogue id @param {object} spec catalogue entry, inheritance resolved
   * @param {{ x, y, z, heading, rotation?, parked?: boolean, color?, plate? }} o
   */
  constructor(sys, type, spec, o) {
    const tuning = tuningOf(type, spec.class);
    const { dims } = spec;
    this.sys = sys;
    this.id = sys.nextId();
    this.type = type;
    this.spec = spec;
    this.tuning = tuning;
    this.color = o.color;
    this.plate = o.plate;
    this.parked = Boolean(o.parked);
    /** `[{ x, y, z, door, occupant }]`; `occupant` null, `'dummy'` or whoever sits there. */
    this.seats = spec.seats.map((s) => ({ ...s, occupant: null }));
    this.alive = true;
    this.object3D = null;
    this.visual = null;
    /** `'dynamic'` or `'rails'`. */
    this.mode = 'dynamic';
    /** True while a dynamic vehicle waits for the colliders under it: without them only the terrain is solid. */
    this.frozen = false;
    /** Set by whoever drives it when nobody feels its wheels work: they look at the ground every other tick only (1), or every fourth (2), and take it for flat meanwhile. */
    this.distant = 0;
    this._turn = this.id & 3;

    const n = spec.wheels;
    this.state = {
      speed: O, rpm: tuning.idle, gear: 1, slip: new Array(n).fill(0), onGround: 0, steerAngle: O, health: 1, wrecked: false,
      inWater: false, upsideDown: false, throttle: O, brake: O, horn: false, lean: O, stalled: false, fallen: false,
    };
    for (const k in this.state) if (this.state[k] === 0) this.state[k] = 0;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0, horn: false, lights: undefined };

    // ---- mass properties
    this.mass = spec.mass + tuning.rider;
    const { wheelbase, comHeight, comZ, wheelRadius } = dims;
    const track = Math.max(dims.trackF, dims.trackR);
    const roll = tuning.lean ? this.mass * (dims.height * 0.24) ** 2 : this.mass * (tuning.gyrRoll * track) ** 2;
    this.inertia = {
      x: this.mass * (tuning.gyrPitch * wheelbase) ** 2, y: this.mass * (tuning.gyrYaw * wheelbase) ** 2, z: roll,
    };
    const { RAPIER } = sys.physics;
    const chassis = RAPIER.ColliderDesc.convexHull(hullPoints(spec))
      .setFriction(0.3).setRestitution(0.05)
      .setMassProperties(this.mass, { x: 0, y: comHeight, z: comZ }, this.inertia, { x: 0, y: 0, z: 0, w: 1 });
    this.body = sys.physics.createBody({
      kind: 'vehicle', x: o.x, y: o.y, z: o.z, heading: o.heading, rotation: o.rotation, colliders: chassis, entity: this,
      sleeping: this.parked,
    });
    this.input.handbrake = this.parked ? 1 : 0;

    // ---- wheels
    const front = clamp(0.5 - comZ / wheelbase, 0.2, 0.8);
    const places = wheelPlaces(spec);
    const fronts = places.filter((p) => p[1] < 0).length;
    const omega = 2 * Math.PI * tuning.ride;
    this.sag = G / (omega * omega);
    this.hard = wheelRadius + DROOP;   // height of the hard points over the ground line at rest
    this.wheels = places.map(([x, z], i) => {
      const isFront = z < 0;
      const share = isFront ? front / fronts : (1 - front) / (n - fronts);
      const m = share * this.mass;
      return {
        x, z, front: isFront, mass: m, load0: m * G, k: m * omega * omega, c: 2 * tuning.damp * m * omega,
        arb: isFront ? tuning.arbF : tuning.arbR, pair: -1,
        driven: spec.drive === 'awd' || (spec.drive === 'fwd') === isFront,
        inertia: 0.55 * (n === 2 ? 5 : 10 + spec.mass * 0.007) * wheelRadius * wheelRadius,
        // Every field from the start and fractions as such (−0 is none to the engine but for that): one shape for all wheels, or it makes
        // garbage of every number that goes in.
        torque: O, omega: O, spin: O, spin0: O, travel: O, travel0: O, touch: 0, compression: O, step: O, dist: this.hard + O, on: false,
        load: O, fx: O, fy: O, slip: O, slide: O, mu: 1 + O, roll: O, surface: 0, sliding: false, steer: O,
        ax: O, ay: O, az: O, vx: O, vy: O, vz: O,
        hit: { collider: null, tag: null, distance: O, point: { x: O, y: O, z: O }, normal: { x: O, y: O, z: O } },
      };
    });
    for (const w of this.wheels) { for (const k in w) if (w[k] === 0) w[k] = 0; w.hit.normal.y = 1; }
    this.wheels.forEach((w, i) => {
      w.pair = this.wheels.findIndex((o2, j) => j !== i && o2.z === w.z && o2.x === -w.x && w.x !== 0);
    });
    const driven = this.wheels.filter((w) => w.driven);
    this.driven = driven.length;
    for (const w of driven) {
      const axle = spec.drive === 'awd' ? (w.front ? tuning.split : 1 - tuning.split) : 1;
      w.torque = axle / driven.filter((d) => d.front === w.front).length;
    }

    // ---- shares of the mass that a tyre force has to move at the contact (roll, yaw and pitch give way)
    const arm = comHeight * (1 - tuning.rollC);
    const armP = comHeight * (1 - tuning.pitchC);
    const yaw = (this.mass * (wheelbase / 2 + Math.abs(comZ)) ** 2) / this.inertia.y;
    this.giveSide = 1 / ((1 + (this.mass * arm * arm) / this.inertia.z) * Math.max(1, yaw));
    this.giveLong = 1 / (1 + (this.mass * armP * armP) / this.inertia.x);
    this.shape = curveShape(tuning.slide);
    this.drivetrain = new Drivetrain(spec, tuning);
    this.drag = dragForTopSpeed(spec, tuning, this.mass);

    this._ghost = false;
    this._slumped = false;
    this._steer = 0;                   // filtered steering input
    this._analogue = 0;                // s for which steering counts as an analogue stick
    this._throttle = 0;
    this._lean = 0;
    this._cut = 0;                     // share of the torque that stability control takes away
    this._down = 0;                    // s since a two-wheeler fell
    this._raise = 0;                   // s left in which it is being picked up
    this._tilted = 0;                  // s
    this._rest = 0;                    // ticks
    this._flood = 0;                   // 0…1
    this._railSpeed = 0;
    this._fresh = true;
    this._dirty = true;                // the visual has not seen the latest state
    this._lampsNew = false;
    this._lamps = { head: 0, fog: 0, brake: 0, reverse: 0, indL: 0, indR: 0, siren: 0 };
    this._cast = { exclude: this.body, out: null };
    this._setWheel = { steer: 0, spin: 0, travel: 0 };
  }

  /** Whoever sits in the driver's seat, or null. */
  get driver() { return this.seats[0].occupant; }

  set driver(who) { this.setOccupant(0, who); }

  /**
   * Does it go through walls, posts and trees? Its wheels still stand on decks, pavements and ground, and other vehicles are
   * still solid. For a driver of the traffic whose lane something of the map stands in.
   */
  get ghost() { return this._ghost; }

  set ghost(on) {
    if (this._ghost === Boolean(on) || !this.body) return;
    this._ghost = Boolean(on);
    const { GROUPS } = this.sys.physics;
    const { collision, solver } = GROUPS.body.vehicle;
    const without = this._ghost ? ~GROUPS.STATIC : ~0;
    for (let i = 0; i < this.body.numColliders(); i++) {
      const c = this.body.collider(i);
      c.setCollisionGroups((collision & without) >>> 0);
      c.setSolverGroups((solver & without) >>> 0);
    }
  }

  /**
   * Is this the vehicle the player drives? Its model then keeps its finest level and mirrors the street, whatever the camera
   * does and however many others are near. `vehicles` sets it on `player:enterVehicle` and `player:exitVehicle`.
   */
  get followed() { return Boolean(this.visual?.followed); }

  set followed(on) { if (this.visual) this.visual.followed = Boolean(on); }

  /**
   * Seat somebody, or empty the seat with null. `'dummy'` shows the visual's built-in figure.
   * @param {number} seat index into `seats` @param {any} who
   */
  setOccupant(seat, who) {
    this.seats[seat].occupant = who || null;
    if (seat === 0 && who) this._slumped = false;
    this._seat();
  }

  _seat() {
    let mask = this._slumped ? 1 | SLUMPED : 0;
    this.seats.forEach((s, i) => { if (s.occupant === 'dummy') mask |= 1 << i; });
    if (this.visual) this.visual.setOccupants(mask);
  }

  /**
   * Open or shut the front door of a side, for whoever gets in or out: call it every frame of the movement.
   * @param {-1|1} side left or right @param {number} amount 0 shut … 1 wide open @returns {boolean} whether it has such a door
   */
  setDoor(side, amount) { return Boolean(this.visual?.setDoor?.(side, amount)); }

  /** Does a figure lie over the wheel, with nobody driving? */
  get slumped() { return this._slumped; }

  /**
   * Whoever drives is hit and lets go of the wheel: the figure sinks forward in its seat, `driver` is null, the engine idles, the vehicle rolls
   * out along the bend it was in and stops. Whoever sits down there next takes the place. For a driver of the traffic, or one under orders, call
   * `traffic.knockOut(vehicle)`, which ends his orders, too.
   */
  slump() {
    this.setOccupant(0, null);
    this._slumped = true; this._seat();
    const { input, state, tuning } = this;
    const steer = clamp(state.steerAngle / tuning.lock + (this.id & 1 ? 0.05 : -0.05), -0.9, 0.9);
    this.setInput({ throttle: 0, brake: 0.1, steer, handbrake: 0, horn: false, lights: input.lights && typeof input.lights === 'object' ? { ...input.lights, siren: false } : input.lights });
  }

  /**
   * Latch the driving input; missing fields keep their value.
   * @param {{ throttle?: number, brake?: number, steer?: number, handbrake?: number, horn?: boolean,
   *   lights?: boolean | { head?: boolean, left?: boolean, right?: boolean, hazard?: boolean, siren?: boolean, fog?: boolean } }} i
   *   throttle −1…1 (negative: reverse, engaged below 1 m/s, the brake above), brake 0…1, steer
   *   −1 left … 1 right, handbrake 0…1. `lights` undefined: head lamps at night, in rain and in fog
   *   while occupied; `fog` left out: fog lamps with the head lamps in heavy rain and in fog.
   */
  setInput(i) {
    const { input } = this;
    if (i.throttle !== undefined) input.throttle = clamp(+i.throttle || 0, -1, 1);
    if (i.brake !== undefined) input.brake = clamp(+i.brake || 0, 0, 1);
    if (i.steer !== undefined) input.steer = clamp(+i.steer || 0, -1, 1);
    if (i.handbrake !== undefined) input.handbrake = clamp(+i.handbrake || 0, 0, 1);
    if (i.horn !== undefined) input.horn = Boolean(i.horn);
    if ('lights' in i) input.lights = i.lights;
    const a = Math.abs(input.steer);
    if (a > 0.001 && a < 0.999) this._analogue = 0.4;
    if (input.throttle !== 0) this.parked = false;
    this._dirty = true;
  }

  /** Unit vector to the front, from the body: `{ x, y, z }`, new each time. */
  get forward() {
    axes(this.body.rotation(Q));
    return { ...F };
  }

  /** Give it a forward speed, m/s, wheels turning with it. */
  setSpeed(v) {
    axes(this.body.rotation(Q));
    this.state.speed = v;
    if (this.mode === 'rails') {
      this._railSpeed = v;
      return;
    }
    this.body.setLinvel({ x: F.x * v, y: F.y * v, z: F.z * v }, true);
    this._fresh = true;
    this.parked = false;
    this.input.handbrake = 0;
    const { gears, finalDrive, dims, redline } = this.spec;
    for (const w of this.wheels) w.omega = v / dims.wheelRadius;
    let g = gears.length;
    while (g > 1 && (v / dims.wheelRadius) * gears[g - 1] * finalDrive * 9.55 < redline * 0.35) g--;
    this.drivetrain.gear = g;
  }

  /**
   * Put the vehicle somewhere, standing still, wheels on the ground when the ground is within
   * reach of `y`. Upright again, dry and with a running engine; damage stays.
   * @param {number} x @param {number} [y] default: the ground @param {number} z @param {number} heading
   */
  setPose(x, y, z, heading) {
    const { physics } = this.sys;
    if (this.mode === 'rails') this.setRails(false);
    const pose = restPose(physics, this.spec, x, y ?? physics.groundAt(x, z), z, heading);
    physics.setPose(this.body, pose);
    physics.sync();
    this._reset();
  }

  _reset() {
    const { state } = this;
    Object.assign(state, { speed: 0, inWater: false, upsideDown: false, stalled: false, fallen: false, steerAngle: 0, lean: 0 });
    this.drivetrain.reset();
    this._steer = this._throttle = this._lean = this._tilted = this._rest = this._flood = this._down = 0;
    this.frozen = false;
    this._fresh = true;
    for (const w of this.wheels) {
      w.omega = w.fx = w.fy = w.slip = w.touch = 0;
      state.slip[this.wheels.indexOf(w)] = 0;
    }
    this._dirty = true;
  }

  /** Remove the vehicle at the end of the tick (DESIGN 6.1). Twice is harmless. */
  despawn() {
    if (this.alive) this.sys.remove(this);
  }

  // ---- rails (R10f) -------------------------------------------------------------------

  /**
   * Switch between the dynamic body and a kinematic one that is led along a path by `rail()`.
   * On rails nothing pushes the vehicle; it pushes dynamic bodies. Back to dynamic it keeps its speed.
   */
  setRails(on) {
    if (on === (this.mode === 'rails')) return;
    const { physics } = this.sys;
    const { RigidBodyType } = physics.RAPIER;
    const { body } = this;
    this.mode = on ? 'rails' : 'dynamic';
    this.frozen = false;
    body.setBodyType(on ? RigidBodyType.KinematicPositionBased : RigidBodyType.Dynamic, true);
    physics.setupBody(body, 'vehicle', physics.tagOf(body.collider(0)));
    if (on) {
      this._railSpeed = this.state.speed;
      return;
    }
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const w of this.wheels) w.touch = 0;
    this.setSpeed(this._railSpeed);
  }

  /**
   * Next pose on rails, once per tick from `fixedUpdate`.
   * @param {number} x @param {number} y @param {number} z origin of the vehicle, m
   * @param {number} heading rad @param {number} [pitch] rad, nose up @param {number} [speed] m/s, for wheels and handover
   * @param {number} [steer] rad, front wheels
   *
   * `state.gear` and `state.rpm` follow the speed, for whoever makes the engine heard.
   */
  rail(x, y, z, heading, pitch = 0, speed = 0, steer = 0) {
    const { body } = this;
    AT.x = x; AT.y = y; AT.z = z;
    body.setNextKinematicTranslation(AT);
    // yaw about −Y, then pitch about the vehicle's own X
    const sy = Math.sin(-heading / 2); const cy = Math.cos(heading / 2);
    const sp = Math.sin(pitch / 2); const cp = Math.cos(pitch / 2);
    Q.x = cy * sp; Q.y = sy * cp; Q.z = -sy * sp; Q.w = cy * cp;
    body.setNextKinematicRotation(Q);
    const { state } = this;
    this._railSpeed = speed;
    state.brake = speed < state.speed - 0.02 ? 1 : 0;
    state.speed = speed;
    state.steerAngle = steer;
    state.onGround = this.wheels.length;
    const dead = state.wrecked || state.stalled;
    this.drivetrain.follow(speed, dead ? 0 : 1 / 60);
    state.gear = this.drivetrain.gear;
    state.rpm = dead ? 0 : this.drivetrain.rpm;
    for (const w of this.wheels) {
      w.steer = w.front ? steer : 0;
      w.travel0 = w.travel = 0;
      w.spin0 = w.spin;
      w.spin += (speed / this.spec.dims.wheelRadius) / 60;
    }
    this._dirty = true;
  }

  // ---- damage (R8) --------------------------------------------------------------------

  /** Take health away, 0…1. At 0 the vehicle is wrecked: no engine any more. */
  damage(amount) {
    const { state } = this;
    if (!(amount > 0) || state.wrecked) return;
    state.health = Math.max(0, state.health - amount);
    if (this.visual) this.visual.setDamage(1 - state.health);
    if (state.health === 0) {
      state.wrecked = true;
      this.sys.emit('vehicle:wrecked', { vehicle: this });
    }
    this._dirty = true;
  }

  /** As new. Also ends `wrecked`. Dents go when the visual clears them at damage 0. */
  repair() {
    this.state.health = 1;
    this.state.wrecked = false;
    if (this.visual) this.visual.setDamage(0);
    this._dirty = true;
  }

  /** A contact reported by physics: health, dents, a rider thrown off. Called by the system. */
  hit(impulse, point, normal) {
    const dv = impulse / this.mass;                     // speed change in the worst tick
    if (dv > 1.2) {
      this.damage(((dv - 1.2) / this.tuning.tough) ** 1.25);
      if (point && normal && this.visual && this.body) {
        this.body.translation(P);
        axes(this.body.rotation(Q));
        const dx = point.x - P.x; const dy = point.y - P.y; const dz = point.z - P.z;
        // `normal` points out of this vehicle; the metal goes the other way.
        this.visual.deform(
          { x: dx * R.x + dy * R.y + dz * R.z, y: dx * U.x + dy * U.y + dz * U.z, z: -(dx * F.x + dy * F.y + dz * F.z) },
          { x: -(normal.x * R.x + normal.y * R.y + normal.z * R.z), y: -(normal.x * U.x + normal.y * U.y + normal.z * U.z), z: normal.x * F.x + normal.y * F.y + normal.z * F.z },
          Math.min(0.3, dv * 0.025),
        );
      }
    }
    const landing = normal && normal.y < -0.7;          // a jump that ends on the wheels is no fall
    if (this.tuning.lean && dv > (landing ? 9 : 4)) this._fall();
  }

  _fall() {
    if (this.state.fallen) return;
    this.state.fallen = true;
    this._down = 0;
  }

  // ---- the tick -----------------------------------------------------------------------

  /** Suspension, tyres, drivetrain and drag of one fixed step, before the physics step. */
  tick(h) {
    const { body, state, input, sys } = this;
    state.horn = input.horn;
    if (this.mode === 'rails') return;
    const asleep = body.isSleeping();
    if (asleep) {
      this._fresh = true;
      if (this._tilted > 0) this._overturned(h);        // it may fall asleep within the second
    }
    if (asleep && this.parked) {
      this._still();
      return;
    }
    body.translation(P);

    if (!this._solidGround()) {                         // decks have no colliders there, or not yet
      if (!asleep) sys.physics.sleep(body);
      this.frozen = true;
      state.speed = 0;
      return;
    }
    if (this.frozen) {
      this.frozen = false;
      body.wakeUp();
    } else if (asleep) {
      const afloat = state.inWater && state.onGround === 0;
      if (!afloat && input.throttle === 0 && Math.abs(input.steer - this._steer) < 0.01) {
        this._still();
        return;
      }
      body.wakeUp();
    }

    body.rotation(Q);
    body.linvel(V);
    const fresh = this._fresh;         // the velocity was set, by us or by falling asleep: no lag in it yet
    this._fresh = false;
    if (!fresh) V.y += G * h * LAG;
    body.angvel(W);
    axes(Q);
    const { spec, tuning, wheels, drivetrain } = this;
    const { dims } = spec;
    const speed = V.x * F.x + V.y * F.y + V.z * F.z;
    state.speed = speed;
    J.x = J.y = J.z = T.x = T.y = T.z = 0;
    if (fresh) J.y = -this.mass * G * h * LAG;

    this._watch(h, speed);
    const dead = state.wrecked || state.stalled || state.fallen;

    // ---- pedals
    let throttle = dead ? 0 : input.throttle;
    let brake = input.brake;
    const reversing = drivetrain.gear < 1;
    if (throttle < 0 && speed > 1) { brake = Math.max(brake, -throttle); throttle = 0; }
    if (throttle > 0 && speed < -1) { brake = Math.max(brake, throttle); throttle = 0; }
    this._throttle = moveTo(this._throttle, Math.abs(throttle), h * (Math.abs(throttle) < this._throttle ? 12 : 7));
    if (throttle === 0) this._throttle = 0;
    const gas = this._throttle;
    const back = throttle < 0 || (throttle === 0 && reversing && speed < 0.3);
    const hold = throttle === 0 && Math.abs(speed) < HOLD_SPEED && !(state.inWater && state.onGround === 0);
    state.throttle = throttle < 0 ? -gas : gas;
    state.brake = Math.max(brake, 0);

    this._steering(h, speed);

    // ---- engine
    let turning = 0;
    let grounded = 0;
    for (const w of wheels) if (w.driven) { turning += w.omega; grounded += w.touch; }
    turning /= this.driven;
    let torque = drivetrain.tick(h, gas, back, speed, turning, grounded > 0);
    if (back) {
      const most = spec.reverse > 0 ? tuning.reverseMax : PADDLE;
      torque = spec.reverse > 0 ? torque : -gas * this.mass * PADDLE_PUSH * dims.wheelRadius;        // no gear: feet on the ground
      torque *= clamp(most + speed, 0, 1);
    }
    torque *= state.health < 0.6 ? 0.45 + 0.55 * (state.health / 0.6) : 1;
    torque *= 1 - this._cut;
    const drag = dead ? 0 : drivetrain.braking(gas, turning);
    state.gear = drivetrain.gear;
    state.rpm = dead ? 0 : drivetrain.rpm;
    const clutch = gas > 0 && drivetrain.shifting === 0 ? tuning.engineI * drivetrain.ratio ** 2 : 0;

    // ---- wheels
    const comX = P.x + U.x * dims.comHeight - F.x * dims.comZ;
    const comY = P.y + U.y * dims.comHeight - F.y * dims.comZ;
    const comZ = P.z + U.z * dims.comHeight - F.z * dims.comZ;
    this._suspension(h, comX, comY, comZ);
    this._tyres(h, speed, torque, drag, clutch, hold ? 1 : brake, hold);
    this._balance(h);
    this._assist(h, speed);

    // ---- air and water
    const v = Math.hypot(V.x, V.y, V.z);
    if (v > 0.01) {
      const d = Math.min((this.drag * v) * h, this.mass * 0.5);
      J.x -= V.x * d; J.y -= V.y * d; J.z -= V.z * d;
      const lift = 0.5 * RHO * tuning.downforce * speed * speed * h;
      J.x -= U.x * lift; J.y -= U.y * lift; J.z -= U.z * lift;
    }
    if (P.y < 0) this._water(h);

    body.applyImpulse(J, false);
    body.applyTorqueImpulse(T, false);

    // ---- rest
    const still = v < STILL && Math.hypot(W.x, W.y, W.z) < STILL && (hold || state.fallen || state.wrecked) && !state.inWater;
    this._rest = still && this.onStatic ? this._rest + 1 : 0;
    if (this._rest > REST_TICKS) {
      body.sleep();
      this._fresh = true;
    }
    this._dirty = true;
  }

  /** Are the decks, kerbs and walls there that belong under both axles? Reads the position in `P`. */
  _solidGround() {
    const { sys, spec: { dims } } = this;
    if (!sys.solid(P.x, P.z)) return false;
    axes(this.body.rotation(Q));
    const x = (F.x * dims.wheelbase) / 2; const z = (F.z * dims.wheelbase) / 2;
    return sys.solid(P.x + x, P.z + z) && sys.solid(P.x - x, P.z - z);
  }

  /** What the visual and the readout show of a sleeping vehicle. */
  _still() {
    const { state } = this;
    if (state.speed === 0 && state.throttle === 0) return;
    state.speed = 0;
    state.throttle = 0;
    this.drivetrain.rpm = this.tuning.idle;
    state.rpm = state.wrecked || state.stalled ? 0 : this.tuning.idle;
    for (const w of this.wheels) { w.omega = 0; w.spin0 = w.spin; w.travel0 = w.travel; }
    this._dirty = true;
  }

  /** One more tick beyond 80°; a second of them counts as upside down. */
  _overturned(h) {
    this._tilted += h;
    if (this._tilted >= 1) this.state.upsideDown = true;
  }

  /** Overturned, fallen, in the water. */
  _watch(h, speed) {
    const { state, tuning } = this;
    if (U.y < TILT_ON) this._overturned(h);
    else this._tilted = 0;
    if (state.upsideDown && U.y > TILT_OFF) state.upsideDown = false;

    if (tuning.lean) {
      this._raise = Math.max(0, this._raise - h);
      if (!state.fallen && !this._raise && Math.abs(R.y) > 0.93) this._fall();
      if (state.fallen) {
        // The rider picks it up again: some time after the fall, once it lies still and is asked to go.
        this._down = Math.abs(speed) < 1.5 ? this._down + h : 0;
        if (this._down > 1.2 && this.input.throttle !== 0 && !state.wrecked) {
          state.fallen = false;
          this._raise = 2;
        }
      }
    }
    // "In the sea" is a matter of height, never of the surface class.
    const depth = -P.y;
    state.inWater = depth > 0.15 && this.sys.ctx.world.heightAt(P.x, P.z) < 0;
    if (state.inWater && depth > STALL_DEPTH) state.stalled = true;
    if (state.inWater && state.stalled) {
      this._flood = Math.min(1, this._flood + h / FLOOD_TIME);
      if (this._flood === 1 && depth > this.spec.dims.height) this.damage(1);
    }
  }

  /** Filter of the keys, lock by speed, countersteer, Ackermann. */
  _steering(h, speed) {
    const { input, tuning, state, wheels, spec: { dims } } = this;
    const v = Math.abs(speed);
    this._analogue -= h;
    if (this._analogue > 0) {
      this._steer = input.steer;
    } else {
      const slow = 1 / (1 + v / 28);
      const back = Math.abs(input.steer) < Math.abs(this._steer) || input.steer * this._steer < 0;
      this._steer = moveTo(this._steer, input.steer, h * (back ? tuning.steerOut * (0.5 + 0.5 * slow) : tuning.steerIn * slow));
    }
    let angle;
    if (tuning.lean) {
      // A two-wheeler leans first; the wheel follows the lean, so turn and lean always agree.
      const hold = 0.82 * tuning.grip * Math.min(wheels[0].mu, wheels[1].mu);  // no rider leans further than the ground allows
      const most = Math.min(Math.tan(tuning.lean), hold, (v * v * Math.tan(tuning.lock)) / (dims.wheelbase * G));
      this._lean = Math.atan(this._steer * most);
      const lean = Math.asin(clamp(-R.y, -1, 1));
      const pull = G * Math.tan(clamp(lean, -1.1, 1.1));
      const lag = pull / Math.max(v, 3) + (W.x * U.x + W.y * U.y + W.z * U.z);  // yaw rate still missing, rad/s
      const ride = Math.atan((dims.wheelbase * pull) / Math.max(v * v, 1)) + 0.2 * lag;
      const f = clamp((v - 2) / 4, 0, 1);
      angle = clamp(ride, -tuning.lock, tuning.lock) * f + this._steer * tuning.lock * (1 - f);
    } else {
      // Backwards the steered axle comes last: at its limit the car swaps ends instead of running wide.
      const back = clamp((-speed - 2) / 4, 0, 1);
      const asked = tuning.steerG * G * (1 + input.handbrake * 0.8) * (1 - BACK_G * back);
      const lock = Math.min(tuning.lock, Math.atan((dims.wheelbase * asked) / Math.max(v * v, 1)) + tuning.steerExtra * (1 + input.handbrake) * (1 - back));
      angle = this._steer * lock;
      if (speed > 5 && tuning.counter > 0) {
        // Where the rear axle is really going; beyond a normal slip angle the wheels turn into the slide.
        const rate = W.x * U.x + W.y * U.y + W.z * U.z;                        // + to the left
        const side = V.x * R.x + V.y * R.y + V.z * R.z + rate * (dims.wheelbase / 2);
        const slide = Math.atan2(side, speed);
        const over = Math.abs(slide) - tuning.slipPeak * 0.8;
        if (over > 0) angle += Math.sign(slide) * over * tuning.counter;
      }
      if (state.health < 0.5) angle += (0.5 - state.health) * 0.05 * (this.id & 1 ? 1 : -1);   // bent: it pulls to one side
      angle = clamp(angle, -tuning.lock, tuning.lock);
    }
    state.steerAngle = angle;
    const turn = Math.tan(angle) / dims.wheelbase;                             // 1 / radius, + right
    for (const w of wheels) w.steer = w.front ? Math.atan((turn * dims.wheelbase) / (1 - turn * w.x)) : 0;
  }

  /** Rays, spring, damper, bump stop, anti-roll (R10b, c). Leaves the normal load in `w.load`. */
  _suspension(h, comX, comY, comZ) {
    const { wheels, sag, hard, body, tuning, state, spec: { dims } } = this;
    const { physics } = this.sys;
    DOWN.x = -U.x; DOWN.y = -U.y; DOWN.z = -U.z;
    state.onGround = 0;
    this.onStatic = true;
    const again = this.distant > 0 && (++this._turn & (this.distant > 1 ? 3 : 1)) !== 0;
    for (const w of wheels) {
      w.travel0 = w.travel;
      const { hit } = w;
      ORIGIN.x = P.x + R.x * w.x + U.x * hard - F.x * w.z;
      ORIGIN.y = P.y + R.y * w.x + U.y * hard - F.y * w.z;
      ORIGIN.z = P.z + R.z * w.x + U.z * hard - F.z * w.z;
      this._cast.out = hit;
      let on = again && w.touch === 1 && hit.tag.kind === 'static' ? overPlane(hit, hard + sag) : physics.wheelRay(ORIGIN, DOWN, hard + sag, this._cast) !== null;
      const { normal: n, point } = hit;
      if (on) {
        w.dist = hit.distance;
        on = n.x * U.x + n.y * U.y + n.z * U.z > 0.3;
        w.touch = on ? 1 : 0;
      } else if (w.touch === 1) {                       // one missed ray is bridged with the last contact
        w.touch = 0;
        point.x = ORIGIN.x + DOWN.x * w.dist; point.y = ORIGIN.y + DOWN.y * w.dist; point.z = ORIGIN.z + DOWN.z * w.dist;
        on = true;
      }
      w.on = on;
      if (!on) {
        w.load = 0;
        w.compression = w.step = 0;
        w.travel = Math.max(w.travel - 2.5 * h, -sag);
        continue;
      }
      state.onGround++;
      if (hit.tag.kind !== 'static') this.onStatic = false;
      const was = w.compression;
      w.compression = hard + sag - w.dist;
      w.travel = clamp(w.compression - sag, -sag, tuning.bump + 0.05);
      w.ax = point.x - comX; w.ay = point.y - comY; w.az = point.z - comZ;
      // velocity of the contact point
      w.vx = V.x + W.y * w.az - W.z * w.ay;
      w.vy = V.y + W.z * w.ax - W.x * w.az;
      w.vz = V.z + W.x * w.ay - W.y * w.ax;
      // A kerb lifts the wheel in one tick; tyre and wheel take some of that for a moment.
      const closing = -(w.vx * n.x + w.vy * n.y + w.vz * n.z);
      const jump = was > 0 ? w.compression - was - closing * h : 0;
      w.step = Math.max(0, w.step - STEP_RATE * h) + (jump > 0.012 ? jump : 0);
      const x = w.compression - w.step;
      const over = x - sag - tuning.bump;
      w.load = w.k * x + w.c * closing + (over > 0 ? 5 * w.k * over : 0);
    }
    for (const w of wheels) {
      if (!w.on) continue;
      const other = w.pair >= 0 ? wheels[w.pair] : null;
      if (other) w.load += w.arb * w.k * (w.compression - other.compression);
    }
    for (const w of wheels) {
      if (!w.on) continue;
      w.load = clamp(w.load, 0, 3 * w.load0);
      const { normal: n, tag, collider } = w.hit;
      const j = w.load * h;
      push(n.x * j, n.y * j, n.z * j, w.ax, w.ay, w.az);
      if (tag.kind !== 'static') pressDown(collider, w.hit, j, h);
    }
  }

  /** Longitudinal and lateral tyre forces (R10d). */
  _tyres(h, speed, torque, engineDrag, clutch, brake, hold) {
    const { wheels, tuning, mass, state, input, shape, spec: { dims } } = this;
    const r = dims.wheelRadius;
    const handbrake = Math.max(input.handbrake, this.parked ? 1 : 0);
    const slow = 1 - Math.abs(speed) / 3;
    const brakes = brake * tuning.brakeG * mass * G * r;
    let total = 0;
    let first = 0;
    let last = 0;
    for (const w of wheels) { total += w.load; if (w.front) first += w.load / w.load0; else last += w.load / w.load0; }
    // Two wheels: ease off before the front lifts under power or the rear under braking.
    const lift = tuning.lean ? clamp(first / 0.3, 0, 1) : 1;
    const stoppie = tuning.lean ? clamp(last / 0.35, 0, 1) : 1;

    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      w.spin0 = w.spin;
      const locked = handbrake > 0 && !w.front;
      let drive = w.driven ? torque * w.torque * lift : 0;
      const inertia = w.inertia + (w.driven && !locked ? clutch / this.driven : 0);
      if (!w.on || w.load <= 0) {
        // In the air: the wheel turns freely.
        const stop = locked ? Infinity : (brakes / wheels.length + 2) * (h / inertia);
        w.omega += drive * (h / inertia) * 0.3;
        w.omega = moveTo(w.omega, 0, stop);
        w.spin += w.omega * h;
        w.fx = w.fy = w.slip = w.slide = 0;
        w.sliding = false;
        state.slip[i] = 0;
        continue;
      }
      const n = w.hit.normal;
      // Wheel directions in the contact plane: ahead, and to the right.
      const c = Math.cos(w.steer); const s = Math.sin(w.steer);
      let fx = F.x * c + R.x * s; let fy = F.y * c + R.y * s; let fz = F.z * c + R.z * s;
      const dot = fx * n.x + fy * n.y + fz * n.z;
      fx -= n.x * dot; fy -= n.y * dot; fz -= n.z * dot;
      const l = 1 / Math.hypot(fx, fy, fz);
      fx *= l; fy *= l; fz *= l;
      const sx = fy * n.z - fz * n.y; const sy = fz * n.x - fx * n.z; const sz = fx * n.y - fy * n.x;
      const vLong = w.vx * fx + w.vy * fy + w.vz * fz;
      const vSide = w.vx * sx + w.vy * sy + w.vz * sz;

      this._ground(w);
      const grip = (w.front ? tuning.grip : tuning.gripR) * (1 - tuning.loadSens * (w.load / w.load0 - 1));
      const cap = Math.max(w.mu * grip * w.load, 1);

      const alpha = Math.atan2(Math.abs(vSide), Math.max(Math.abs(vLong), 2));
      const slipSide = Math.tan(alpha) / Math.tan(tuning.slipPeak);
      let bite = curve(shape, slipSide);
      if (slow > bite) bite = slow;                     // standing still the tyre holds fully

      // ---- along: torque limits of traction control and ABS leave room for the side force in use
      const room = Math.sqrt(1 - Math.min(bite * (slow > 0 ? 0 : 1), 0.92) ** 2);
      if (tuning.tc < 1.2) {
        const force = tuning.tc * cap * Math.max(room, clamp((tuning.tc - 0.9) * 4, 0.25, 1));
        const most = force * (r + (inertia * this.driven) / (mass * r));        // the wheel itself has to speed up too
        drive = clamp(drive, -most, most);
      }
      const drag = w.driven ? engineDrag * w.torque : 0;
      const safe = tuning.abs * cap * r * Math.max(room, 0.4);                 // ABS, for the engine's drag too
      let stop = w.roll * w.load * r;
      if (hold) {
        stop += 4 * mass * G * r;
      } else if (brakes > 0) {
        const share = w.load / Math.max(total, 1);      // more brake where the weight is
        stop += Math.min(brakes * share + drag, safe) * (w.front ? stoppie : 1);
      } else {
        stop += Math.min(drag, safe);
      }
      if (locked) stop += handbrake * 3 * w.load0 * r;
      const massLong = w.mass * this.giveLong;
      let limited = solveWheel(w, vLong, -G * fy * w.mass, massLong, drive, stop, cap, r, inertia, h);

      const slip = (w.omega * r - vLong) / Math.max(Math.abs(vLong), 3);
      let most;
      if (limited && Math.abs(slip) > tuning.sxPeak) {
        // Sliding: the force points against the slip of the contact patch.
        const kx = Math.abs(slip) / tuning.sxPeak;
        const rho = Math.hypot(kx, slipSide);
        const f = curve(shape, rho) * cap;
        const along = Math.sign(w.fx) * f * (kx / rho);
        w.omega += (w.fx - along) * r * (h / inertia);
        if (locked || hold) w.omega = 0;
        w.fx = along;
        most = f * (slipSide / rho);
      } else {
        limited = false;
        const used = w.fx / cap;
        most = cap * Math.min(bite, Math.sqrt(Math.max(1 - used * used, 0)));
      }
      w.sliding = limited;

      // ---- across: never more than what stops the side slip of this wheel's share in one tick
      const want = (-vSide * w.mass * this.giveSide) / h + G * sy * w.mass;
      w.fy = clamp(want, -most, most);
      w.slip = slip;
      w.slide = Math.max(limited ? Math.abs(slip) / tuning.sxPeak : 0, slow > 0 ? 0 : slipSide);
      w.spin += w.omega * h;
      state.slip[i] = slip;

      // Side forces act at the roll centre, drive and brake forces above the ground: less roll and dive.
      const up1 = tuning.rollC * dims.comHeight;
      const up2 = tuning.pitchC * dims.comHeight;
      const js = w.fy * h; const jl = w.fx * h;
      push(sx * js, sy * js, sz * js, w.ax + U.x * up1, w.ay + U.y * up1, w.az + U.z * up1);
      push(fx * jl, fy * jl, fz * jl, w.ax + U.x * up2, w.ay + U.y * up2, w.az + U.z * up2);
    }
  }

  /** Two-wheelers: the rider keeps the lean that belongs to the turn (0 at rest). */
  _balance(h) {
    const { tuning, state } = this;
    if (!tuning.lean) return;
    const lean = Math.asin(clamp(-R.y, -1, 1));
    state.lean = lean;
    if (state.fallen) return;
    // Take the roll moments of wheels and tyres out and steer the lean directly.
    const m = T.x * F.x + T.y * F.y + T.z * F.z;
    const rate = W.x * F.x + W.y * F.y + W.z * F.z;
    const k = 60; const d = 15;
    const want = (rate + h * k * (this._lean - lean)) / (1 + h * d + h * h * k);
    const j = this.inertia.z * (want - rate) - m;
    T.x += F.x * j; T.y += F.y * j; T.z += F.z * j;
    if (state.onGround === 0) {
      // In the air it stays level.
      const pitch = W.x * R.x + W.y * R.y + W.z * R.z;
      const p = this.inertia.x * (-pitch * 0.08 - F.y * 0.1);
      T.x += R.x * p; T.y += R.y * p; T.z += R.z * p;
    }
  }

  /**
   * Stability control: damps yaw beyond what the driver asked for or the ground can hold, and takes
   * engine power away meanwhile. Off with the handbrake, and weak in the classes that should slide.
   */
  _assist(h, speed) {
    const { tuning, state, input, wheels, spec: { dims } } = this;
    this._cut = 0;
    // Backwards the steered axle trails and every car would swap ends: there it works from a walk on.
    const v = Math.abs(speed);
    if (v < (speed < 0 ? 2 : 4) || !state.onGround || input.handbrake || !tuning.esc) return;
    let mu = 0;
    for (const w of wheels) if (w.on) mu += w.mu / state.onGround;
    const rate = -(W.x * U.x + W.y * U.y + W.z * U.z);                         // + right
    const asked = (speed * Math.tan(this._steer * tuning.lock)) / dims.wheelbase;
    const most = (tuning.grip * mu * G) / v;
    const want = clamp(asked, -most, most);
    const lo = Math.min(want, 0) - 0.06; const hi = Math.max(want, 0) + 0.06;
    const over = rate > hi ? rate - hi : rate < lo ? rate - lo : 0;
    if (!over) return;
    this._cut = Math.min(Math.abs(over) * tuning.esc * 0.5, 0.9);
    const j = this.inertia.y * over * Math.min(tuning.esc * h, 0.5) * (state.onGround / wheels.length);
    T.x += U.x * j; T.y += U.y * j; T.z += U.z * j;
  }

  /** Floats at first, fills up, sinks slowly; water resists every motion. */
  _water(h) {
    const { state, spec: { dims }, mass } = this;
    if (!state.inWater) return;
    const wet = clamp(-P.y / (dims.height * 0.75), 0, 1);
    const lift = wet * (1.25 - 0.4 * this._flood) * mass * G * h;
    // The buoyancy centre is above the centre of mass: it comes to float upright.
    push(0, lift, 0, U.x * 0.35, U.y * 0.35, U.z * 0.35);
    const along = 1 - 1 / (1 + h * wet * 1.1);
    const down = 1 - 1 / (1 + h * wet * 2.4);
    J.x -= V.x * mass * along; J.z -= V.z * mass * along; J.y -= V.y * mass * down;
    const turn = 1 - 1 / (1 + h * wet * 2.5);
    const wF = W.x * F.x + W.y * F.y + W.z * F.z;
    const wR = W.x * R.x + W.y * R.y + W.z * R.z;
    const wU = W.x * U.x + W.y * U.y + W.z * U.z;
    const { x: ix, y: iy, z: iz } = this.inertia;
    T.x -= turn * (F.x * wF * iz + R.x * wR * ix + U.x * wU * iy);
    T.y -= turn * (F.y * wF * iz + R.y * wR * ix + U.y * wU * iy);
    T.z -= turn * (F.z * wF * iz + R.z * wR * ix + U.z * wU * iy);
  }

  /** Friction and rolling resistance under a wheel; on a deck those of the deck. */
  _ground(w) {
    const { world, env } = this.sys.ctx;
    const { classes, ids } = world;
    const { tag, point } = w.hit;
    const id = tag.deck === undefined ? world.surfaceAt(point.x, point.z) : ids.surface[classes.deckKind[tag.deck].surface];
    const s = classes.surface[id];
    w.surface = id;
    w.mu = s.mu + (s.muWet - s.mu) * env.weather.wetness;
    w.roll = s.roll;
  }

  // ---- presentation -------------------------------------------------------------------

  /** Once per rendered frame: wheels between two ticks, lamps. */
  show(alpha, now, night) {
    const { visual, state, input } = this;
    if (!visual) return;
    if (this._dirty) {
      const o = this._setWheel;
      for (let i = 0; i < this.wheels.length; i++) {
        const w = this.wheels[i];
        o.steer = w.steer;
        o.spin = w.spin0 + (w.spin - w.spin0) * alpha;
        o.travel = w.travel0 + (w.travel - w.travel0) * alpha;
        visual.setWheel(i, o);
        if (w.spin > 1e4 || w.spin < -1e4) {
          const turns = Math.trunc(w.spin / (2 * Math.PI)) * 2 * Math.PI;
          w.spin -= turns;
          w.spin0 -= turns;
        }
      }
      this._dirty = !this.body.isSleeping();
    }
    const L = input.lights;
    const set = L && typeof L === 'object' ? L : null;
    const live = !state.wrecked && !state.stalled;
    const manned = this.driver !== null || Math.abs(state.speed) > 0.5;
    const { weather } = this.sys.ctx.env;
    const head = set && set.head !== undefined ? set.head : typeof L === 'boolean' ? L : manned && (night > 0.3 || isMurky(weather));
    const fog = set && set.fog !== undefined ? set.fog : head && L !== false && isFoggy(weather);
    const on = (now * BLINK) % 1 < 0.5 ? 1 : 0;
    this._lamp('head', live && head ? 1 : 0);
    this._lamp('fog', live && fog ? 1 : 0);
    this._lamp('brake', live && !this.parked && state.brake > 0.02 ? 1 : 0);
    this._lamp('reverse', live && state.gear === -1 && state.throttle < 0 ? 1 : 0);
    this._lamp('indL', live && set && (set.left || set.hazard) ? on : 0);
    this._lamp('indR', live && set && (set.right || set.hazard) ? on : 0);
    this._lamp('siren', live && set && set.siren ? 1 : 0);
    if (this._lampsNew) {
      this._lampsNew = false;
      visual.setLights(this._lamps);
    }
  }

  _lamp(key, v) {
    if (this._lamps[key] === v) return;
    this._lamps[key] = v;
    this._lampsNew = true;
  }
}

/** Weight of a wheel on a dynamic body; light ones get no more than they can bear without popping away. */
function pressDown(collider, hit, j, h) {
  const other = collider.isValid() ? collider.parent() : null;
  if (!other || !other.isDynamic() || other.isSleeping()) return;
  const k = -Math.min(j, other.mass() * G * h * 3);
  AT.x = hit.normal.x * k; AT.y = hit.normal.y * k; AT.z = hit.normal.z * k;
  other.applyImpulseAtPoint(AT, hit.point, false);
}

/**
 * Analytic rest pose: the wheels on the ground under them. When the ground under the origin is more
 * than 0.6 m off `y`, the vehicle is meant to hang in the air. A wheel whose ground is further off than
 * a slope of 30 % explains (0.6 m in the air) counts as standing at `y`: it hangs over an edge.
 * @returns {{ x, y, z, rotation: { x, y, z, w } }}
 */
export function restPose(physics, spec, x, y, z, heading) {
  const s = Math.sin(heading); const c = Math.cos(heading);
  let front = 0; let rear = 0; let nf = 0; let nr = 0; let left = 0; let right = 0; let nl = 0;
  const { wheelbase } = spec.dims;
  let track = 0;
  const grade = Math.abs(physics.groundAt(x, z, y + 0.7) - y) <= 0.6 ? 0.3 : 0;
  for (const [wx, wz] of wheelPlaces(spec)) {
    const px = x + c * wx - s * wz;
    const pz = z + s * wx + c * wz;
    const reach = 0.6 + grade * Math.hypot(wx, wz);
    let g = physics.groundAt(px, pz, y + reach + 0.1);
    if (Math.abs(g - y) > reach) g = y;
    if (wz < 0) { front += g; nf++; } else { rear += g; nr++; }
    if (wx < 0) { left += g; nl++; track += -2 * wx; } else if (wx > 0) right += g;
  }
  front /= nf; rear /= nr;
  const pitch = Math.atan2(front - rear, wheelbase);                           // nose up
  const roll = nl ? Math.atan2(left - right, track) : 0;                       // + leans right
  // yaw(−heading) · pitch(X) · roll(−Z)
  const sy = Math.sin(-heading / 2); const cy = Math.cos(heading / 2);
  const sp = Math.sin(pitch / 2); const cp = Math.cos(pitch / 2);
  const sr = Math.sin(-roll / 2); const cr = Math.cos(roll / 2);
  const ax = cy * sp; const ay = sy * cp; const az = -sy * sp; const aw = cy * cp;
  return {
    x, y: (front + rear) / 2, z,
    rotation: { x: ax * cr + ay * sr, y: ay * cr - ax * sr, z: az * cr + aw * sr, w: aw * cr - az * sr },
  };
}

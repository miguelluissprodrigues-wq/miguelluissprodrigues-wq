/**
 * freedrive — the drive loop of the wave-1 and wave-2 builds: one box car on four suspension
 * rays, driven from the `vehicle` input context, with core's chase camera and a small readout.
 * Leaves the manifest when `player` lands. API and numbers: docs/systems/freedrive.md.
 *
 * Exports for tests and later drivers: `driveInput`, `roadSpot`, `standHeight`, `BoxCar`.
 * Consumes `game:ready` (spawns the car), `game:teleport` (moves it), `i18n:change`.
 * Emits nothing. Owns the input base context. Tier knobs: none.
 */
import {
  BoxGeometry, BufferAttribute, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const GRAVITY = 9.81;
const KMH = 3.6;

/** The box car: metres, kilograms, watts, newtons. Vehicle frame of DESIGN 6.1. */
export const BOX = {
  length: 4.2, width: 1.8, height: 1.4, wheelbase: 2.5, track: 1.55, wheelRadius: 0.32,
  clearance: 0.32,                     // of the collider (R10a)
  mass: 1200, comHeight: 0.52, inertia: { x: 1900, y: 2000, z: 600 },
  power: 75000, maxForce: 5600, reverseForce: 3200, reverseSpeed: 8.5, drag: 0.42, engineBrake: 500,
  sag: 0.11,                           // compression of a spring at rest
  droop: 0.3,                          // hub to hard point at rest
  damping: 2400,                       // N·s/m per wheel
  maxSteer: 0.6, steerAccel: 7.5,      // rad; m/s² of cornering that full lock asks for at speed
};

const STRINGS = {
  en: { speed: '{speed} km/h', reset: '{key}: back to the road' },
  pt: { speed: '{speed} km/h', reset: '{key}: voltar à estrada' },
};
const CAMERAS = [
  { distance: 7.5, height: 1.4, pitch: -0.2 }, { distance: 11, height: 1.8, pitch: -0.3 }, { distance: 5, height: 1.3, pitch: -0.12 },
];
const EDGE_MARGIN = 3;                 // m inside the world border where the car is brought back
const FAR_RESET = 80;                  // m; a road further off needs a teleport, which loads the place
const SAME_LEVEL = 30;                 // m; within this the height of the car chooses between deck and street
const ABOVE_SEA = 30;                  // m; pier decks are looked for from here

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * The one mapping from driving actions to vehicle input (DESIGN 4.5, 6.1): the brake becomes
 * reverse once the car stands, and throttle brakes a car that rolls backwards.
 * @param {{ axis(name: string): number, down(name: string): boolean }} input `ctx.input`
 * @param {number} speed m/s, signed
 * @param {object} [out] result to reuse
 * @returns {{ throttle: number, brake: number, steer: number, handbrake: number }} as `vehicle.setInput`
 */
export function driveInput(input, speed, out = {}) {
  const gas = input.axis('throttle');
  const brake = input.axis('brake');
  out.throttle = gas;
  out.brake = brake;
  if (gas > 0 && speed < -1) {
    out.throttle = 0;
    out.brake = Math.max(gas, brake);
  } else if (brake > 0 && gas === 0 && speed < 0.5) {
    out.throttle = -brake;
    out.brake = 0;
  }
  out.steer = input.axis('steer');
  out.handbrake = input.down('handbrake') ? 1 : 0;
  return out;
}

/**
 * The road to go back to: a public one, at the height `y` when there is one close by. Private
 * plots, garages, driveways, parking aisles and alleys may have no way out: only when nothing
 * else exists.
 */
function wayBack(world, x, z, y) {
  const { roads, ids } = world;
  const out = (1 << ids.roadClass.driveway) | (1 << ids.roadClass.parkingAisle) | (1 << ids.roadClass.alley);
  const open = { excludeFlags: roads.flagMask('private', 'garage'), classMask: ~out };
  return (y !== undefined && roads.nearestEdge(x, z, { ...open, y, maxDist: SAME_LEVEL }))
    || roads.nearestEdge(x, z, open)
    || (y !== undefined && roads.nearestEdge(x, z, { y, maxDist: SAME_LEVEL }))
    || roads.nearestEdge(x, z);
}

/**
 * A place in the right-hand lane of the nearest public road.
 * @param {object} world ctx.world
 * @param {number} x @param {number} z metres
 * @param {number} heading wanted direction; the lane that comes closest is taken
 * @param {number} [y] height of the car, to choose between a deck and the street below it
 * @returns {{ x: number, y: number, z: number, heading: number } | null} null in a world without roads
 */
export function roadSpot(world, x, z, heading, y) {
  const { roads } = world;
  const hit = wayBack(world, x, z, y);
  if (!hit) return null;
  const { edge } = hit;
  const length = roads.edges.length[edge];
  const s = clamp(hit.s, Math.min(6, length / 2), Math.max(length - 6, length / 2));
  const along = roads.pointAlong(edge, s)[2];
  let dir = Math.cos(along - heading) >= 0 ? 0 : 1;
  if (!roads.isPermitted(2 * edge + dir)) dir = 1 - dir;
  const de = 2 * edge + dir;
  const [px, pz, h] = roads.lanePoint(de, 0, s);
  return { x: px, y: roads.heightAlong(edge, s, roads.laneOffset(de, 0)), z: pz, heading: h };
}

/**
 * Height of what is solid at a point, for putting something down there.
 * @param {object} physics the physics system @param {object} world ctx.world
 * @param {number} x @param {number} z metres; the colliders there have to exist
 * @param {number} [y] height of the wanted deck; without it the street below a bridge, and over
 *   the sea a pier deck when there is one
 * @returns {number} metres
 */
export function standHeight(physics, world, x, z, y) {
  const floor = world.heightAt(x, z);
  if (y > floor) return physics.groundAt(x, z, y + 2.5);
  return physics.groundAt(x, z, floor < 0 ? ABOVE_SEA : floor + 2.5);
}

/** Height of the anchor that lies exactly at a point, or undefined. */
function anchorHeight({ places: { anchors } }, x, z) {
  for (let i = 0; i < anchors.count; i++) {
    if (anchors.xz[2 * i] === x && anchors.xz[2 * i + 1] === z) return anchors.y[i];
  }
  return undefined;
}

const base = new Vector3();              // origin of the car in the current tick
const com = new Vector3();
const up = new Vector3();
const forward = new Vector3();
const right = new Vector3();
const linear = new Vector3();
const angular = new Vector3();
const origin = new Vector3();
const down = new Vector3();
const arm = new Vector3();
const velocity = new Vector3();
const normal = new Vector3();
const ahead = new Vector3();
const side = new Vector3();
const force = new Vector3();
const impulse = new Vector3();
const spin = new Vector3();
const moment = new Vector3();
const rotation = new Quaternion();

/**
 * A 1.2 t box on four rays. The part of the vehicle contract (DESIGN 6.1) that `freedrive`
 * needs: `setInput`, `state`, `body`, `setPose`, `despawn`. Needs no renderer.
 */
export class BoxCar {
  /** @param {object} ctx reads `systems.physics`, `world`, `env` @param {{ x, y, z, heading }} pose */
  constructor(ctx, pose) {
    this.ctx = ctx;
    this.physics = ctx.systems.physics;
    const c = BOX;
    const { RAPIER } = this.physics;
    const half = (c.height - c.clearance) / 2;
    const chassis = RAPIER.ColliderDesc.cuboid(c.width / 2, half, c.length / 2)
      .setTranslation(0, c.clearance + half, 0).setFriction(0.25)
      .setMassProperties(c.mass, { x: 0, y: c.comHeight - c.clearance - half, z: 0 }, c.inertia, { x: 0, y: 0, z: 0, w: 1 });
    /** Rapier body; its origin is on the ground, midway between the axles. */
    this.body = this.physics.createBody({ kind: 'vehicle', ...pose, colliders: chassis, entity: this });
    /** `speed` m/s signed, `onGround` wheels touching, `steerAngle` rad (+right), `upright` −1…1 */
    this.state = { speed: 0, onGround: 0, steerAngle: 0, upright: 1 };
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.wheels = [-1, 1, -1, 1].map((sx, i) => ({
      x: sx * c.track / 2, z: (i < 2 ? -1 : 1) * c.wheelbase / 2, front: i < 2,
      travel: 0, spin: 0,
      hit: { collider: null, tag: null, distance: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
    }));
    this._steer = 0;
    this._load = c.mass * GRAVITY / 4;
    this._parked = false;
    this._cast = { exclude: this.body, out: null };
  }

  /** Latch the input for the next ticks; values as `vehicle.setInput` (DESIGN 6.1). */
  setInput(input) {
    Object.assign(this.input, input);
  }

  /** Place the car, standing still. */
  setPose(x, y, z, heading) {
    this.physics.setPose(this.body, { x, y, z, heading });
    this.physics.sync();
    this._steer = 0;
    this.state.speed = 0;
  }

  /** Remove the body; the car cannot be used afterwards. */
  despawn() {
    this.physics.removeBody(this.body);
    this.body = null;
  }

  /** One tick of suspension, tyres and drag; call from `fixedUpdate`, before the step. */
  tick(h) {
    const { body, input, state, wheels } = this;
    const c = BOX;
    body.translation(base);
    // Beyond LOD0 only the terrain is solid: wait there (R10f).
    if (!this._solidGround()) {
      if (!this._parked) this.physics.sleep(body);
      this._parked = true;
      state.speed = 0;
      return;
    }
    if (this._parked || (body.isSleeping() && (input.throttle || input.steer))) body.wakeUp();
    this._parked = false;
    if (body.isSleeping()) {
      state.speed = 0;
      return;
    }

    body.worldCom(com);
    body.linvel(linear);
    body.angvel(angular);
    body.rotation(rotation);
    up.set(0, 1, 0).applyQuaternion(rotation);
    forward.set(0, 0, -1).applyQuaternion(rotation);
    right.set(1, 0, 0).applyQuaternion(rotation);
    down.copy(up).negate();
    const speed = linear.dot(forward);
    state.speed = speed;
    state.upright = up.y;

    // Full lock asks for the same cornering force at any speed, and arrives over time. The
    // handbrake gives more of it, to throw the tail out.
    const corner = c.steerAccel * (input.handbrake ? 2.5 : 1);
    const lock = Math.min(c.maxSteer, Math.atan((c.wheelbase * corner) / Math.max(speed * speed, 1)));
    const rate = (Math.abs(input.steer) < Math.abs(this._steer) ? 6 : 3.5) * h;
    this._steer += clamp(input.steer - this._steer, -rate, rate);
    state.steerAngle = this._steer * lock;

    const drive = this._driveForce(speed) / 4;
    // Without throttle a standing car holds itself on a slope.
    const hold = input.throttle === 0 && Math.abs(speed) < 0.6;
    const brake = hold ? 1 : input.brake;
    impulse.copy(linear).multiplyScalar(-c.drag * linear.length() * h);
    spin.set(0, 0, 0);
    state.onGround = 0;
    for (let i = 0; i < wheels.length; i++) this._wheel(wheels[i], drive, brake, h);
    body.applyImpulse(impulse, false);
    body.applyTorqueImpulse(spin, false);
  }

  _solidGround() {
    const { stream } = this.ctx;
    const p = base;
    const tile = stream.tileAt(p.x, p.z);
    if (!tile) return false;
    const q = (p.x >= (tile.x0 + tile.x1) / 2 ? 1 : 0) + (p.z >= (tile.z0 + tile.z1) / 2 ? 2 : 0);
    return tile.qlod[q] === 0;
  }

  /** Engine force along the car, newtons; negative for reverse and engine braking. */
  _driveForce(speed) {
    const c = BOX;
    const { throttle } = this.input;
    if (throttle > 0) return throttle * Math.min(c.maxForce, c.power / Math.max(speed, 1));
    if (throttle < 0) return speed < 1 ? throttle * c.reverseForce * clamp((c.reverseSpeed + speed) * 2, 0, 1) : 0;
    return -c.engineBrake * clamp(speed, -1, 1);
  }

  /** Adds the impulse of one wheel to `impulse` and `spin`; `drive` in newtons, `brake` 0…1. */
  _wheel(w, drive, brake, h) {
    const c = BOX;
    const { speed } = this.state;
    const { physics, _load: load } = this;
    const hub = c.wheelRadius + c.droop;
    const reach = hub + c.sag;
    origin.copy(base).addScaledVector(right, w.x).addScaledVector(up, hub).addScaledVector(forward, -w.z);
    this._cast.out = w.hit;
    const hit = physics.raycast(origin, down, reach, physics.GROUPS.mask.wheel, this._cast);
    normal.copy(w.hit.normal);
    if (!hit || normal.dot(up) < 0.3) {
      w.travel = -c.sag;
      w.spin += (speed * h) / c.wheelRadius;
      return;
    }
    this.state.onGround++;
    w.travel = hub - hit.distance;
    arm.copy(hit.point).sub(com);
    velocity.copy(angular).cross(arm).add(linear);

    const stiffness = load / c.sag;
    const press = clamp(stiffness * (reach - hit.distance) - c.damping * velocity.dot(normal), 0, 3 * load);
    this._push(force.copy(normal).multiplyScalar(press * h), arm);

    // Tyre directions in the contact plane.
    const angle = w.front ? this.state.steerAngle : 0;
    ahead.copy(forward).multiplyScalar(Math.cos(angle)).addScaledVector(right, Math.sin(angle));
    ahead.addScaledVector(normal, -ahead.dot(normal)).normalize();
    side.copy(ahead).cross(normal);
    const vLong = velocity.dot(ahead);
    const vSide = velocity.dot(side);
    w.spin += (vLong * h) / c.wheelRadius;

    const { mu, roll } = this._surface(hit);
    const grip = mu * press * (w.front ? 1 : 1.08);         // the rear holds a little longer: understeer
    const locked = this.input.handbrake > 0 && !w.front;
    // Implicit forms (R10d): never more than what stops the motion of this wheel's share of
    // the mass in one tick, including what gravity adds in that tick.
    const share = (0.8 * c.mass) / 4 / h;
    const stopLong = -(vLong - GRAVITY * h * ahead.y) * share;
    const stopSide = -(vSide - GRAVITY * h * side.y) * share;
    const slip = Math.atan2(Math.abs(vSide), Math.max(Math.abs(vLong), 2));
    const bite = locked ? 1 : Math.min(1, Math.max(slip / 0.07, 1 - Math.abs(speed) / 3));
    let along = drive;
    const drag = locked ? grip : brake * grip + roll * press;
    along += clamp(stopLong, -drag, drag);
    // On top of the slip force the tyre holds what the slope pulls sideways: no drift on camber.
    const cap = Math.min(grip, grip * bite + (Math.abs(side.y) * GRAVITY * c.mass) / 4);
    let across = clamp(stopSide, -cap, cap);
    const total = Math.hypot(along, across);
    if (total > grip) {
      along *= grip / total;
      across *= grip / total;
    }
    // Pushing nearer to the centre of mass than the ground keeps roll and dive small.
    arm.addScaledVector(up, 0.6 * c.comHeight);
    this._push(force.copy(ahead).multiplyScalar(along * h).addScaledVector(side, across * h), arm);
  }

  _push(j, at) {
    impulse.add(j);
    spin.add(moment.copy(at).cross(j));
  }

  /** Friction and rolling resistance under a wheel; on a deck those of the deck. */
  _surface(hit) {
    const { world, env } = this.ctx;
    const { classes, ids } = world;
    const id = hit.tag.deck === undefined ? world.surfaceAt(hit.point.x, hit.point.z) : ids.surface[classes.deckKind[hit.tag.deck].surface];
    const s = classes.surface[id];
    surface.mu = s.mu + (s.muWet - s.mu) * env.weather.wetness;
    surface.roll = s.roll;
    return surface;
  }
}
const surface = { mu: 1, roll: 0 };

export default function create(ctx) {
  const root = new Group();
  root.name = 'freedrive';
  const position = new Vector3();
  const input = {};
  const at = new Vector3();            // of the car, read once per use
  let shownSpeed = -1;                 // km/h on the readout
  let physics = null;
  let car = null;
  let visual = null;
  let speedLine; let placeLine; let hintLine;
  let camera = 0;
  let overturned = 0;                  // s
  let sincePlace = Infinity;           // s since street and zone were looked up
  let returning = false;

  const headingOf = () => {
    forward.set(0, 0, -1).applyQuaternion(car.body.rotation(rotation));
    return Math.atan2(forward.x, -forward.z);
  };
  const where = () => {
    if (!car) return { ...ctx.game.start };
    car.body.translation(at);
    return { x: at.x, y: at.y, z: at.z, heading: headingOf() };
  };
  const chase = () => ctx.debug.cam.follow(visual.object3D, CAMERAS[camera]);

  const standOn = (x, z, y) => standHeight(physics, ctx.world, x, z, y) + 0.02;

  /** Put the car somewhere, standing still; `y` picks a deck instead of the street below. */
  function place(x, z, heading, y) {
    car.setPose(x, standOn(x, z, y), z, heading);
    overturned = 0;
    sincePlace = Infinity;
    // While __game.view() flies elsewhere the camera is not ours to take.
    if (ctx.debug.cam.following === visual.object3D) chase();
  }

  /** Back to the nearest road, upright and standing. */
  function reset({ heading, sunk = false } = {}) {
    if (!car || returning) return;
    const p = car.body.translation(at);
    const spot = roadSpot(ctx.world, p.x, p.z, heading ?? headingOf(), sunk ? undefined : p.y) || { ...ctx.game.start };
    if (Math.hypot(spot.x - p.x, spot.z - p.z) <= FAR_RESET) {
      place(spot.x, spot.z, spot.heading, spot.y);
      return;
    }
    returning = true;
    ctx.game.teleport(spot.x, spot.z, spot.heading, spot.y)
      .catch((error) => ctx.debug.error('freedrive', error, 'reset'))
      .finally(() => { returning = false; });
  }

  /** Bring the car back when it is lost: in the sea, over the border or on its roof. */
  function rescue(h) {
    const p = car.body.translation(at);
    const { xMin, xMax, zMin, zMax } = ctx.world.bounds;
    const out = p.x < xMin + EDGE_MARGIN || p.x > xMax - EDGE_MARGIN || p.z < zMin + EDGE_MARGIN || p.z > zMax - EDGE_MARGIN;
    if (out) {
      reset({ heading: Math.atan2((xMin + xMax) / 2 - p.x, p.z - (zMin + zMax) / 2), sunk: true });
    } else if (p.y < -0.2) {
      reset({ sunk: true });
    } else {
      overturned = car.state.upright < 0.3 && Math.abs(car.state.speed) < 3 ? overturned + h : 0;
      if (overturned > 1.5) reset();
    }
  }

  function spawn() {
    // `start` has a height when it comes from the car (save, re-initialisation), not from an anchor.
    const { x, z, heading, y = anchorHeight(ctx.world, x, z) } = ctx.game.start;
    car = new BoxCar(ctx, { x, y: standOn(x, z, y), z, heading });
    physics.sync();
    visual = createVisual(ctx);
    root.add(visual.object3D);
    physics.addInterpolated(car.body, visual.object3D);
    chase();
  }

  function showPlace() {
    const { x, z } = car.body.translation(at);
    placeLine.set([ctx.world.streetAt(x, z), ctx.world.zoneAt(x, z)].filter(Boolean).join(' · '));
    hintLine.set(ctx.t('freedrive.reset', { key: ctx.input.glyph('interact') }));
  }

  return {
    id: 'freedrive',
    /** The car, null before `game:ready`. */
    get car() { return car; },
    /** Its Object3D, for cameras. */
    get object3D() { return visual && visual.object3D; },
    /** Back to the nearest road: `reset({ heading?, sunk? })`; `sunk` ignores the car's height. */
    reset,

    /** Takes the input base context, the subject and the readout lines; the car comes with `game:ready`. */
    init() {
      physics = ctx.systems.physics;
      if (!physics) throw new Error('freedrive needs the physics system');
      ctx.i18n.register('freedrive', STRINGS);
      ctx.scene.add(root);
      ctx.input.setBase('vehicle');
      ctx.input.setPrompt('interact', true);         // gives touch players the reset button
      ctx.game.setSubject(where);
      speedLine = ctx.game.shell.line('freedrive');
      placeLine = ctx.game.shell.line('freedrive.place');
      hintLine = ctx.game.shell.line('freedrive.hint');
      ctx.events.on('game:ready', spawn);
      ctx.events.on('game:teleport', ({ x, y, z, heading }) => { if (car) place(x, z, heading, y); });
      ctx.events.on('i18n:change', () => { sincePlace = Infinity; shownSpeed = -1; });
      ctx.debug.register('freedrive.reset', () => reset());
      ctx.debug.register('freedrive.follow', () => { ctx.game.setCameraOwner('debugcam'); chase(); });
      ctx.debug.register('freedrive.state', () => (car ? { ...where(), ...car.state } : null));
    },

    /** Rescue, input and forces of one tick. */
    fixedUpdate(h) {
      if (!car) return;
      rescue(h);
      car.setInput(driveInput(ctx.input, car.state.speed, input));
      car.tick(h);
    },

    /** Keys, wheels and steering of the visual; its pose is interpolated by physics. */
    update() {
      if (!car) return;
      if (ctx.input.pressed('interact')) reset();
      if (ctx.input.pressed('cameraNext') && ctx.debug.cam.following === visual.object3D) {
        camera = (camera + 1) % CAMERAS.length;
        chase();
      }
      visual.update(car);
    },

    /** The readout; text is made only when it changes. */
    frame(rdt) {
      if (!car) return;
      const speed = Math.round(Math.abs(car.state.speed) * KMH);
      if (speed !== shownSpeed) {
        shownSpeed = speed;
        speedLine.set(ctx.t('freedrive.speed', { speed }));
      }
      sincePlace += rdt;
      if (sincePlace < 0.25) return;
      sincePlace = 0;
      showPlace();
    },

    /** No shadow from a car further than 60 m away. */
    preRender() {
      if (!visual) return;
      visual.object3D.getWorldPosition(position);
      visual.shadow(position.distanceToSquared(ctx.camera.position) < 60 * 60);
    },

    /** Gives everything taken in `init` back and removes the car. */
    dispose() {
      ctx.game.setSubject(null);
      ctx.input.setPrompt('interact', false);
      ctx.input.setBase('foot');
      for (const line of [speedLine, placeLine, hintLine]) if (line) line.remove();
      if (visual) {
        if (ctx.debug.cam.following === visual.object3D) ctx.debug.cam.follow(null);
        visual.dispose();
      }
      if (car) car.despawn();
      car = null;
      visual = null;
      ctx.scene.remove(root);
    },
  };
}

/** A box with a cabin, lamps and four wheels: one mesh each, one material. */
function createVisual(ctx) {
  const c = BOX;
  const box = (w, h, d, x, y, z, color) => paint(new BoxGeometry(w, h, d).translate(x, y, z), color);
  const nose = -c.length / 2;
  const parts = [
    box(c.width, 0.46, c.length, 0, 0.59, 0, 0xc4683f),
    box(1.6, 0.44, 2.3, 0, 1.02, 0.3, 0x3a4650),
    box(1.62, 0.1, 2.0, 0, 1.29, 0.3, 0xc4683f),
    ...[-0.62, 0.62].flatMap((x) => [
      box(0.36, 0.16, 0.04, x, 0.6, nose - 0.01, 0xf6f0dc),
      box(0.36, 0.14, 0.04, x, 0.62, -nose + 0.01, 0xb5241c),
    ]),
  ];
  const body = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const tyre = paint(new CylinderGeometry(c.wheelRadius, c.wheelRadius, 0.2, 16).rotateZ(Math.PI / 2), 0x26282b);
  const hub = paint(new BoxGeometry(0.22, 0.34, 0.1), 0xc9cbcc);
  const wheel = mergeGeometries([tyre, hub]);
  tyre.dispose();
  hub.dispose();
  const material = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ vertexColors: true, roughness: 0.5 }));
  const object3D = new Group();
  const wheels = [0, 1, 2, 3].map(() => new Mesh(wheel, material));
  const meshes = [new Mesh(body, material), ...wheels];
  for (const w of wheels) w.rotation.order = 'YXZ';
  object3D.add(...meshes);
  // Without shadow maps (Low) the car seems to hover: a dark patch under it.
  const patch = new Mesh(new PlaneGeometry(c.width + 0.1, c.length).rotateX(-Math.PI / 2).translate(0, 0.04, 0),
    new MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  patch.visible = !ctx.gfx.lights.sun.castShadow;
  object3D.add(patch);
  return {
    object3D,
    update(car) {
      for (let i = 0; i < wheels.length; i++) {
        const w = car.wheels[i];
        wheels[i].position.set(w.x, c.wheelRadius + w.travel, w.z);
        wheels[i].rotation.set(-w.spin % (2 * Math.PI), w.front ? -car.state.steerAngle : 0, 0);
      }
    },
    shadow(on) {
      for (let i = 0; i < meshes.length; i++) meshes[i].castShadow = on;
    },
    dispose() {
      body.dispose();
      wheel.dispose();
      material.dispose();
      patch.geometry.dispose();
      patch.material.dispose();
    },
  };
}

function paint(geometry, color) {
  const n = geometry.attributes.position.count;
  const colors = new Float32Array(3 * n);
  const c = new Color(color);
  for (let i = 0; i < n; i++) c.toArray(colors, 3 * i);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/**
 * vehicles — vehicle entities and their dynamics (DESIGN 6.1, 6.3 R9, R10; exact API in
 * docs/systems/vehicles.md). Models come from `visual/index.js`, or a box stand-in.
 *
 * Emits `vehicle:spawn { vehicle }`, `vehicle:despawn { vehicle }`, `vehicle:wrecked { vehicle }`,
 * `vehicle:impact { vehicle, other, impulse, point, normal }`. Consumes `impact` of the physics bus,
 * `player:enterVehicle` and `player:exitVehicle` (which vehicle the player drives: `vehicle.followed`).
 * Tier knobs: none of its own (the visual has them): physics is the same on every tier.
 * Debug: `vehicles.spawn|despawn|list|state|drive|follow|driveTo|progress|telemetry|stats`.
 */
import { Group } from 'three';
import { VEHICLES } from '../content/vehicles.js';
import { AutoDrive, laneRoute } from './autodrive.js';
import { Standins } from './standin.js';
import { Telemetry } from './telemetry.js';
import { SolidGround } from './ground.js';
import { Vehicle, restPose } from './vehicle.js';

const G = 9.81;
const H = 1 / 60;

/** Catalogue entry with everything it inherits from `base`. */
export function resolveSpec(catalogue, id) {
  const own = catalogue[id];
  if (!own) throw new RangeError(`vehicles: no vehicle '${id}'`);
  if (!own.base) return own;
  const base = resolveSpec(catalogue, own.base);
  const spec = { ...base };
  for (const [key, value] of Object.entries(own)) if (value !== undefined) spec[key] = value;
  spec.dims = { ...base.dims, ...own.dims };
  return spec;
}

export default function create(ctx) {
  const root = new Group();
  root.name = 'vehicles';
  const list = [];
  const removals = [];
  const specs = new Map();
  const scripts = new Map();           // vehicle → { tick() , done }
  const position = { x: 0, y: 0, z: 0 };
  let physics = null;
  let createVisual = null;
  let disposeVisuals = null;
  let standins = null;
  let telemetry = null;
  let off = null;
  let ground = null;
  let nextId = 0;
  let unsynced = false;
  let now = 0;
  let ms = 0;

  const sys = {
    ctx,
    get physics() { return physics; },
    solid: (x, z) => ground.at(x, z),
    nextId: () => ++nextId,
    remove(vehicle) { if (!removals.includes(vehicle)) removals.push(vehicle); },
    emit: (type, payload) => ctx.events.emit(type, payload),
  };

  function specOf(id) {
    if (!specs.has(id)) specs.set(id, resolveSpec(VEHICLES, id));
    return specs.get(id);
  }

  function visualFor(vehicle, o) {
    if (!ctx.gfx) return null;                          // Node: dynamics without pictures
    if (createVisual) {
      try {
        return createVisual(ctx, vehicle.type, { color: o.color, plate: o.plate, seed: o.seed ?? vehicle.id, dirt: o.dirt });
      } catch (error) {
        ctx.debug.error('vehicles', error, 'visual ' + vehicle.type);
      }
    }
    return standins.create(vehicle.spec, o);
  }

  /** End of the tick: despawned vehicles go. Handlers may despawn more: those go next time. */
  function flush() {
    if (!removals.length) return;
    for (const vehicle of removals.splice(0)) {
      if (!vehicle.alive) continue;
      ctx.events.emit('vehicle:despawn', { vehicle });
      drop(vehicle);
      const i = list.indexOf(vehicle);
      if (i >= 0) list.splice(i, 1);
    }
  }

  function drop(vehicle) {
    scripts.delete(vehicle);
    if (vehicle.visual) {
      root.remove(vehicle.object3D);
      vehicle.visual.dispose();
      vehicle.visual = null;
    }
    physics.removeBody(vehicle.body);
    vehicle.body = null;
    vehicle.alive = false;
  }

  function onImpact({ a, b, impulse, point, normal }) {
    if (a.kind === 'vehicle') report(a.entity, b, impulse, point, normal, 1);
    if (b.kind === 'vehicle') report(b.entity, a, impulse, point, normal, -1);
  }

  /** `normal` of the event points out of the vehicle it is about. */
  function report(vehicle, other, impulse, point, normal, sign) {
    if (!(vehicle instanceof Vehicle) || !vehicle.alive || impulse < 2 * vehicle.mass * G * H) return;
    if (other.entity instanceof Vehicle && !other.entity.alive) return;             // taken away in this very tick: it has no body any more
    const n = normal && { x: normal.x * sign, y: normal.y * sign, z: normal.z * sign };
    vehicle.hit(impulse, point, n);
    ctx.events.emit('vehicle:impact', { vehicle, other, impulse, point, normal: n });
  }

  const byId = (id) => {
    const v = id === undefined ? list[list.length - 1] : list.find((o) => o.id === id);
    if (!v) throw new RangeError('vehicles: no vehicle ' + id);
    return v;
  };

  const vehicles = {
    id: 'vehicles',
    /** Every vehicle there is. Read only. @type {Vehicle[]} */
    list,

    async init() {
      physics = ctx.systems.physics;
      if (!physics) throw new Error('vehicles needs physics');
      if (ctx.gfx) {
        standins = new Standins(ctx);
        ctx.scene.add(root);
        try {
          const module = await import('./visual/index.js');
          createVisual = module.createVehicleVisual;
          disposeVisuals = module.disposeVehicleVisuals;
          module.warmVehicleVisuals(ctx).catch((error) => ctx.debug.error('vehicles', error, 'warm'));   // in slices, not awaited
        } catch (error) {
          console.warn('vehicles: box stand-ins, no visual module: ' + error.message);
        }
        telemetry = new Telemetry(ctx, root);
      }
      off = physics.events.on('impact', onImpact);
      ground = new SolidGround(ctx);
      ctx.events.on('player:enterVehicle', ({ vehicle }) => { if (vehicle?.alive) vehicle.followed = true; });
      ctx.events.on('player:exitVehicle', ({ vehicle }) => { if (vehicle?.alive) vehicle.followed = false; });
      registerCommands();
    },

    /** Catalogue entry of an id, inheritance resolved. */
    specOf,

    /**
     * Are the decks, kerbs and walls of the quadrant at a point there? Only then does a dynamic vehicle
     * move; `quad:lod 0` comes earlier than its colliders.
     * @param {number} x @param {number} z @returns {boolean}
     */
    solidAt: (x, z) => ground.at(x, z),

    /**
     * Put a vehicle into the world, wheels on the ground when the ground is within 0.6 m of `y`.
     * @param {string} typeId catalogue id
     * @param {{ x: number, y?: number, z: number, heading?: number, color?: number, plate?: string,
     *   parked?: boolean, seed?: number, dirt?: number, speed?: number, rails?: boolean }} o y defaults to the ground height;
     *   `parked`: asleep, hand brake on, until it is hit or driven; `speed` m/s forward; `rails`: starts
     *   on rails (R10f)
     * @returns {Vehicle}
     */
    spawn(typeId, o) {
      const spec = specOf(typeId);
      const { x, z, heading = 0 } = o;
      if (!Number.isFinite(x + z + heading + (o.y ?? 0))) throw new TypeError(`vehicles.spawn: not a finite number: ${x}, ${o.y}, ${z}, ${heading}`);
      const pose = restPose(physics, spec, x, o.y ?? physics.groundAt(x, z), z, heading);
      const vehicle = new Vehicle(sys, typeId, spec, { ...o, ...pose, heading: undefined });
      vehicle.visual = visualFor(vehicle, o);
      if (vehicle.visual) {
        vehicle.object3D = vehicle.visual.object3D;
        placeBogie(vehicle);
        root.add(vehicle.object3D);
        physics.addInterpolated(vehicle.body, vehicle.object3D);
      }
      list.push(vehicle);
      if (o.rails) vehicle.setRails(true);
      if (o.speed) vehicle.setSpeed(o.speed);
      unsynced = true;                                  // one sync before the next tick, for all of them
      ctx.events.emit('vehicle:spawn', { vehicle });
      return vehicle;
    },

    /**
     * Nearest vehicle whose origin is within `r` metres.
     * @param {number} x @param {number} z @param {number} r
     * @param {(vehicle: Vehicle) => boolean} [filter]
     * @returns {Vehicle|null}
     */
    nearest(x, z, r, filter) {
      let best = null;
      let least = r * r;
      for (const v of list) {
        if (!physics.isAlive(v.body)) continue;
        v.body.translation(position);
        const d = (position.x - x) ** 2 + (position.z - z) ** 2;
        if (d <= least && (!filter || filter(v))) {
          best = v;
          least = d;
        }
      }
      return best;
    },

    fixedUpdate(h) {
      const t0 = performance.now();
      if (unsynced) {
        unsynced = false;
        physics.sync();
      }
      for (const s of scripts.values()) s.tick(h);
      for (const v of list) v.tick(h);
      ms += (performance.now() - t0 - ms) * 0.05;
    },

    postPhysics() {
      for (const [v, s] of scripts) if (s.done) scripts.delete(v);
      flush();
    },

    update(dt) {
      now += dt;
      const alpha = ctx.time.alpha;
      for (const v of list) v.show(alpha, now, ctx.env.night);
      if (telemetry) telemetry.update();
    },

    frame() {
      if (ctx.time.paused) flush();
    },

    preRender() {
      const c = ctx.camera.position;
      for (const v of list) {
        if (!v.visual) continue;
        const p = v.object3D.position;
        v.visual.lod(Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z));
      }
    },

    dispose() {
      if (off) off();
      if (telemetry) telemetry.dispose();
      for (const v of list) drop(v);
      list.length = 0;
      removals.length = 0;
      if (disposeVisuals) disposeVisuals(ctx);
      if (standins) standins.dispose();
      ctx.scene.remove(root);
    },
  };

  /** The model decides where the axles of a rear bogie are; the wheels follow it. */
  function placeBogie(vehicle) {
    if (vehicle.wheels.length !== 6) return;
    vehicle.wheels.forEach((w, i) => {
      const z = vehicle.visual.wheels[i]?.position?.z;
      if (Number.isFinite(z) && !w.front) w.z = z;
    });
  }

  /** Debug and tests: play inputs over fixed ticks. */
  function script(vehicle, segments) {
    const left = segments.map((s) => ({ input: { throttle: 0, brake: 0, steer: 0, handbrake: 0, ...s }, ticks: Math.round((s.seconds ?? 1) / H) }));
    const ticks = left.reduce((n, s) => n + s.ticks, 0);
    scripts.set(vehicle, {
      done: ticks === 0,
      tick() {
        while (left.length && left[0].ticks <= 0) left.shift();
        if (!left.length) {
          this.done = true;
          return;
        }
        left[0].ticks--;
        vehicle.setInput(left[0].input);
      },
    });
    return ticks;
  }

  function registerCommands() {
    const { debug } = ctx;
    const describe = (v) => {
      const p = v.body.translation();
      const f = v.forward;
      return { id: v.id, type: v.type, x: p.x, y: p.y, z: p.z, heading: Math.atan2(f.x, -f.z), mode: v.mode, asleep: v.body.isSleeping(), ...v.state, slip: [...v.state.slip] };
    };
    debug.register('vehicles.spawn', (type = 'hatch_a', x, z, heading = 0, o = {}) => {
      const c = ctx.camera.position;
      return vehicles.spawn(type, { x: x ?? c.x, z: z ?? c.z - 8, heading, ...o }).id;
    });
    debug.register('vehicles.despawn', (id) => { byId(id).despawn(); });
    debug.register('vehicles.list', () => list.map((v) => [v.id, v.type]));
    debug.register('vehicles.state', (id) => describe(byId(id)));
    debug.register('vehicles.drive', (id, inputs, seconds = 1) => (
      script(byId(id), Array.isArray(inputs) ? inputs : [{ ...inputs, seconds }])));
    debug.register('vehicles.follow', (id, points, options) => {
      scripts.set(byId(id), new AutoDrive(byId(id), points, options));
    });
    debug.register('vehicles.driveTo', (id, x, z, options) => {
      const v = byId(id);
      const p = v.body.translation();
      const f = v.forward;
      const from = { x: p.x, z: p.z, y: p.y };             // first in the direction it faces: it does not turn on the spot
      const points = laneRoute(ctx.world, { ...from, heading: Math.atan2(f.x, -f.z) }, { x, z }) || laneRoute(ctx.world, from, { x, z });
      if (points) scripts.set(v, new AutoDrive(v, points, options));
      return points && points.length;
    });
    debug.register('vehicles.progress', (id) => {
      const s = scripts.get(byId(id));
      return s && s.points ? { done: s.done, next: s.next, off: s.off, worst: s.worst } : null;
    });
    debug.register('vehicles.telemetry', (id) => { telemetry?.watch(id === null || id === false ? null : byId(id)); });
    debug.register('vehicles.stats', () => vehicles.stats());
  }

  /** `{ count, awake, rails, tickMs }`; tickMs is a running mean of `fixedUpdate`. */
  vehicles.stats = () => ({
    count: list.length, awake: list.filter((v) => !v.body.isSleeping()).length,
    rails: list.filter((v) => v.mode === 'rails').length, tickMs: Math.round(ms * 1000) / 1000,
  });

  return vehicles;
}

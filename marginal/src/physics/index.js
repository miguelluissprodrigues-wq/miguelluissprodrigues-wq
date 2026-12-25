/**
 * physics — the Rapier world (DESIGN 6.1, 6.3; exact API in docs/systems/physics.md).
 *
 * Owns the world, the terrain heightfield, every static collider, the queries, contact
 * events, body lifetime, the shared character controller and render interpolation.
 *
 * Emits on its own bus `physics.events`: `impact { a, b, impulse, point, normal }`,
 * `contact:start { a, b }`, `contact:stop { a, b }`. Consumes `quad:lod`, and
 * `tile:enter` / `tile:exit` in the per-tile terrain mode. Tier knobs: none of its own;
 * `lod0Radius` decides how far static colliders reach.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../core/events.js';
import { mastsOf } from '../world/data/masts.js';
import { Contacts, UNTAGGED } from './contacts.js';
import { DebugDraw } from './debugdraw.js';
import { GROUPS, queryMask } from './groups.js';
import { Interpolation } from './interpolation.js';
import { headingQuat } from './shapes.js';
import { StaticColliders } from './statics.js';
import { heightfieldDesc, tileHeightfieldDesc } from './terrain.js';

const H = 1 / 60;
const SYNC_H = 1e-9;
const GRAVITY = 9.81;
const CAPSULE_R = 0.3;
const CHARACTER_MASS = 75;
const GAP = 0.01;                      // m between the ground and the feet of who walks, as the controller leaves it on level ground
const SNAP = 0.3;                      // m that a character who stands goes down with the ground
const GENTLE = Math.cos((43 * Math.PI) / 180);   // steepness of the terrain up to which its height is worked out instead of asked of Rapier
// A ray that starts on, or runs along, a grid line of the heightfield can slip between two
// cells (R7). Exactly vertical rays lean a little (into the world), every ray starts beside the line, and one
// that still ends below the terrain without a hit is cast again from close by.
const LEAN_X = 1e-4;
const LEAN_Z = 1.3e-4;
const LINE = 0.002;                    // f32 coordinates are 0.5 mm apart at 6 km
const BESIDE = 0.004;
const RETRY = [[0.004, 0.0027], [0.0113, 0.0171], [0.031, 0.023]];
const SLIP_REACH = 5000;               // the check for slipped rays looks no further, m
const STEEP = Math.cos((50 * Math.PI) / 180);
const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });
const TERRAIN_TAG = Object.freeze({ kind: 'static', source: 'terrain', type: -1 });
const GROUND_ABOVE = queryMask(GROUPS.STATIC | GROUPS.KERB);
const NO_OPTS = Object.freeze({});

const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)
  && (v.w === undefined || Number.isFinite(v.w));

/** Rapier panics on NaN, and a panicked world is lost: fail here instead. */
function check(what, ...vectors) {
  for (const v of vectors) if (!finite(v)) throw new TypeError(`physics.${what}: not a finite number: ${v.x}, ${v.y}, ${v.z}`);
}

/** A call on a removed body panics too. */
function checkBody(what, body) {
  if (!body || !body.isValid()) throw new TypeError(`physics.${what}: ${body ? 'the body was removed' : 'no body'}`);
}

/** Every number of a collider description, and of its shape, must be finite. */
function checkDesc(o) {
  for (const [key, v] of Object.entries(o)) {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError(`physics.createBody: collider with ${key} ${v}`);
    if (v && typeof v === 'object') checkDesc(v);
  }
}

/**
 * After every step, and after every body that goes, Rapier's wrapper asks each collider and body whether a soft body has made new ones:
 * a call out of WebAssembly for each of some 3,000 colliders, more than the solver takes, and most of a frame's garbage. We have no
 * soft bodies. What the game makes and removes keeps the wrapper's lists right by itself, except the colliders of a removed body, which
 * are taken off here. `physics.bodies.test.mjs` holds both lists against each other.
 */
function dropSoftBodies(world) {
  const { colliders } = world;
  world.mapNewSoftBodies = () => {};
  colliders.unmapRemovedColliders = () => {};
  const remove = world.removeRigidBody;
  world.removeRigidBody = (body) => {
    const handles = [];
    for (let i = body.numColliders() - 1; i >= 0; i--) handles.push(body.collider(i).handle);
    remove.call(world, body);
    for (const handle of handles) colliders.unmap(handle);
  };
}

export default function create(ctx) {
  let world = null;
  let contacts = null;
  let statics = null;
  let controller = null;
  let debug = null;
  let terrainMode = 'world';
  let terrainMs = 0;
  let stepMs = 0;
  let lastMs = 0;
  let steps = 0;
  let syncs = 0;
  const interpolation = new Interpolation();
  const terrain = new Map();                   // 'world' or tile key → collider
  const removals = new Set();                  // bodies to remove at the end of the tick
  const sleepers = [];                         // bodies to put to sleep after the next step
  const kinematics = new Map();                // handle → body made kinematic by us
  const standing = new Map();                  // handle of a character whose last move ended on ground → on the terrain itself?
  const under = [0, 1, 0];                     // normal of the terrain
  const collision = new RAPIER.CharacterCollision();
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const hitNormal = new Float32Array(3);
  let rawOrigin = null;                        // the two vectors of `castNormal`, inside Rapier's memory
  let rawDir = null;
  const vec = { x: 0, y: 0, z: 0 };
  const vec2 = { x: 0, y: 0, z: 0 };
  const quat = { x: 0, y: 0, z: 0, w: 1 };
  const quat2 = { x: 0, y: 0, z: 0, w: 1 };

  /**
   * `world.castRayAndGetNormal(ray, …)` into `hitNormal`, `castHandle`, `castTime`; false without a hit. Rapier's own
   * wrapper makes some ten objects per ray (vectors, result, their finalizers); here one is left, its hit.
   */
  function castNormal(maxDist, groups, opts) {
    const { origin: o, dir: d } = ray;
    set(rawOrigin, o.x, o.y, o.z);
    set(rawDir, d.x, d.y, d.z);
    const hit = world.broadPhase.raw.castRayAndGetNormal(world.narrowPhase.raw, world.bodies.raw, world.colliders.raw,
      rawOrigin, rawDir, maxDist, opts.solid !== false, opts.sensors ? undefined : RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      groups, opts.excludeCollider ? opts.excludeCollider.handle : undefined, opts.exclude ? opts.exclude.handle : undefined,
      opts.filter ? world.colliders.castClosure(opts.filter) : undefined);
    if (!hit) return false;
    castHandle = hit.colliderHandle();
    castTime = hit.time_of_impact();
    hit.normal(hitNormal);
    hit.free();
    return true;
  }
  let castHandle = 0;
  let castTime = 0;

  /** Collider with the groups of `kind`, tagged. */
  function createStatic(desc, kind, tag) {
    const g = GROUPS.body[kind];
    const collider = world.createCollider(desc.setCollisionGroups(g.collision).setSolverGroups(g.solver));
    collider.clearShapeCache();                // drops the JavaScript copy of meshes and heights
    contacts.tag(collider, tag);
    return collider;
  }

  function removeStatic(collider) {
    if (!collider.isValid()) return;
    contacts.forget(collider.handle);
    world.removeCollider(collider, true);      // sleeping bodies on it must notice
  }

  function addTerrain(key, desc) {
    terrain.set(key, createStatic(desc, 'terrain', TERRAIN_TAG));
  }

  function flushRemovals() {
    if (!removals.size) return;
    for (const body of removals) {
      if (!body.isValid()) continue;
      for (let i = body.numColliders() - 1; i >= 0; i--) contacts.forget(body.collider(i).handle);
      interpolation.remove(body);
      kinematics.delete(body.handle);
      standing.delete(body.handle);
      world.removeRigidBody(body);
    }
    removals.clear();
  }

  /** Bodies that were to sleep but woke in the step after their creation. */
  function settleSleepers() {
    for (const body of sleepers) {
      if (!body.isValid() || body.isSleeping()) continue;
      body.setLinvel(ZERO, false);
      body.setAngvel(ZERO, false);
      body.sleep();
    }
    sleepers.length = 0;
  }

  /** Direction of a query into `out`, normalised; exactly vertical ones lean a little. */
  function direction(dir, out) {
    const l = Math.hypot(dir.x, dir.y, dir.z);
    if (!(l > 0)) throw new RangeError('physics: query direction has no length');
    out.x = dir.x / l;
    out.y = dir.y / l;
    out.z = dir.z / l;
    return out;
  }

  /**
   * Did the ray of `raycast` pass through the terrain unnoticed? `hit`: it found something, in `castHandle`.
   * Compares both of its ends with the exact height.
   */
  function slipped(hit, maxDist) {
    if (hit && contacts.tagOf(castHandle) === TERRAIN_TAG) return false;
    const t = Math.min(hit ? castTime : maxDist, SLIP_REACH);
    const { origin: o, dir: d } = ray;
    const x = o.x + d.x * t;
    const z = o.z + d.z * t;
    const { bounds: b } = ctx.world;
    if (x < b.xMin || x > b.xMax || z < b.zMin || z > b.zMax) return false;
    return o.y + d.y * t < ctx.world.heightAt(x, z) - 0.02 && o.y > ctx.world.heightAt(o.x, o.z);
  }

  const physics = {
    id: 'physics',

    /** The Rapier module. @type {object} */
    RAPIER,
    /** The Rapier world, null before `init` and after `dispose`. */
    get world() { return world; },
    /** Group constants, body group words and query masks (groups.js). */
    GROUPS,
    /** Contact event bus: `on(type, fn) → off`. Subscribe in `init`; the bus ends with the system. */
    events: new EventBus((error, type) => ctx.debug.error('physics', error, type)),
    /** The shared character controller (R11). */
    get controller() { return controller; },
    /** Rotation quaternion of a compass heading: `(heading, pitch = 0) → { x, y, z, w }`. */
    headingQuat,

    async init() {
      await RAPIER.init();
      world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
      world.timestep = H;
      dropSoftBodies(world);
      rawOrigin = RAPIER.VectorOps.intoRaw(ray.origin);
      rawDir = RAPIER.VectorOps.intoRaw(ray.dir);
      contacts = new Contacts(physics.events, RAPIER);
      contacts.world = world;

      terrainMode = ctx.config.get('physics.terrain', 'world') === 'tiles' ? 'tiles' : 'world';
      const t0 = performance.now();
      if (terrainMode === 'world') addTerrain('world', heightfieldDesc(ctx.world));
      terrainMs = performance.now() - t0;

      controller = world.createCharacterController(0.02);
      controller.enableAutostep(0.35, 0.2, false);
      controller.enableSnapToGround(0.3);
      controller.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
      controller.setMinSlopeSlideAngle((50 * Math.PI) / 180);

      if (ctx.world.roads) mastsOf(ctx.world);  // worked out once for the whole world, 25 ms: now, not in the first quadrant of play
      statics = new StaticColliders(ctx, { create: createStatic, remove: removeStatic, sync: physics.sync, seen: () => steps + syncs, reach: ctx.config.get('physics.reach') });
      if (terrainMode === 'tiles') {
        ctx.events.on('tile:enter', ({ tile }) => addTerrain(tile.key, tileHeightfieldDesc(ctx.world, tile.ix, tile.iz)));
        ctx.events.on('tile:exit', ({ tile }) => {
          removeStatic(terrain.get(tile.key));
          terrain.delete(tile.key);
        });
      }
      ctx.events.on('quad:lod', (e) => statics.onLod(e));
      physics.sync();

      ctx.debug.register('physics.stats', () => physics.stats());
      ctx.debug.register('physics.debugDraw', (on = !debug) => physics.debugDraw(on));
      ctx.debug.register('physics.groundAt', (x, z, y) => physics.groundAt(x, z, y));
      ctx.debug.register('physics.dropBoxes', (x, z, n = 1, height = 3) => dropBoxes(x, z, n, height));
    },

    // ---- frame hooks ------------------------------------------------------------------

    fixedUpdate() {
      flushRemovals();
    },

    /** One world step, then contact events. Core only (R2). */
    step() {
      const t0 = performance.now();
      world.step(contacts.queue);
      lastMs = performance.now() - t0;
      stepMs = steps++ ? stepMs * 0.95 + lastMs * 0.05 : lastMs;
      if (sleepers.length) settleSleepers();
      contacts.drain(H);
      contacts.emit();
    },

    postPhysics() {
      interpolation.record();
    },

    update() {
      flushRemovals();
      interpolation.write(ctx.time.alpha);
    },

    frame() {
      flushRemovals();                         // also while paused
      statics.look();
    },

    preRender() {
      if (debug) debug.update();
    },

    dispose() {
      if (statics) statics.clear();
      if (debug) debug.dispose();
      debug = null;
      interpolation.clear();
      removals.clear();
      kinematics.clear();
      standing.clear();
      sleepers.length = 0;
      terrain.clear();
      if (contacts) contacts.dispose();
      if (world) world.free();
      world = null;
      controller = null;
      rawOrigin.free();
      rawDir.free();
    },

    // ---- queries (R7) -----------------------------------------------------------------

    /**
     * Make bodies and colliders that were created or moved since the last step visible to
     * queries, without advancing time. Contacts found on the way are not lost: they are
     * reported by the next `step()`.
     */
    sync() {
      // A kinematic body with a pending target would jump there now and be missing its
      // speed in the real step: hold it back.
      const held = [];
      for (const body of kinematics.values()) {
        body.translation(vec);
        body.nextTranslation(vec2);
        body.rotation(quat);
        body.nextRotation(quat2);
        const moved = vec.x !== vec2.x || vec.y !== vec2.y || vec.z !== vec2.z;
        const turned = quat.x !== quat2.x || quat.y !== quat2.y || quat.z !== quat2.z || quat.w !== quat2.w;
        if (!moved && !turned) continue;
        held.push([body, { ...vec2 }, { ...quat2 }]);
        body.setNextKinematicTranslation(vec);
        body.setNextKinematicRotation(quat);
      }
      world.timestep = SYNC_H;
      try {
        world.step(contacts.queue);
      } finally {
        world.timestep = H;
      }
      if (sleepers.length) settleSleepers();
      contacts.drain(SYNC_H);
      for (const [body, t, r] of held) {
        body.setNextKinematicTranslation(t);
        body.setNextKinematicRotation(r);
      }
      syncs++;
    },

    /**
     * Resolves when the static colliders within `r` metres of (x, z) exist and queries see
     * them. Colliders exist only in LOD0 quadrants: the promise resolves to true when all
     * of that circle is covered, to false when part of it is beyond the LOD0 ring.
     * @returns {Promise<boolean>}
     */
    ensureAround(x, z, r) {
      if (Number.isNaN(x + z + r)) return Promise.reject(new TypeError(`physics.ensureAround: not a number: ${x}, ${z}, ${r}`));
      return statics.ensureAround(x, z, r);
    },

    /**
     * Do the static colliders of quadrant `q` of an active tile exist, and do queries see them? Synchronous,
     * no allocation. `quad:lod 0` comes earlier than its colliders.
     * @param {object} tile an object of `ctx.stream.active` @param {number} q 0…3
     * @returns {boolean}
     */
    isBuilt: (tile, q) => statics.isBuilt(tile, q),

    /**
     * Nearest hit of a ray. A ray that starts on a grid line of the terrain is moved 4 mm
     * sideways, so `distance` can be off by that much.
     * @param {{x,y,z}} origin
     * @param {{x,y,z}} dir any length
     * @param {number} maxDist metres
     * @param {number} [mask] `GROUPS.mask.*` or plain group bits; default everything
     * @param {{ exclude?: object, excludeCollider?: object, solid?: boolean, sensors?: boolean,
     *   filter?: (collider: object) => boolean, out?: object }} [opts] `exclude`: a body to
     *   ignore; `solid` (true): a ray starting inside a shape hits at distance 0; `sensors`
     *   (false); `out`: result object to reuse
     * @returns {{ collider, tag, distance: number, point: {x,y,z}, normal: {x,y,z} } | null}
     */
    raycast(origin, dir, maxDist, mask, opts = NO_OPTS) {
      const d = direction(dir, ray.dir);
      const o = ray.origin;
      set(o, origin.x, origin.y, origin.z);
      check('raycast', o, d);
      checkDistance('raycast', maxDist);
      const { bounds, gridStep } = ctx.world;
      const sx = o.x > (bounds.xMin + bounds.xMax) / 2 ? -1 : 1;       // towards the middle of the world
      const sz = o.z > (bounds.zMin + bounds.zMax) / 2 ? -1 : 1;
      if (Math.abs(d.x) < 1e-6 && Math.abs(d.z) < 1e-6) {
        d.x = sx * LEAN_X;
        d.z = sz * LEAN_Z;
      }
      o.x = besideLine(o.x, bounds.xMin, bounds.xMax, gridStep);
      o.z = besideLine(o.z, bounds.zMin, bounds.zMax, gridStep);
      const groups = queryMask(mask);
      let hit = castNormal(maxDist, groups, opts);
      if ((groups & GROUPS.TERRAIN) && slipped(hit, maxDist)) {
        const { x, z } = o;
        let again = false;
        for (let i = 0; i < RETRY.length && !again; i++) {
          o.x = x + sx * RETRY[i][0];
          o.z = z + sz * RETRY[i][1];
          again = castNormal(maxDist, groups, opts);
          if (again && slipped(true, maxDist)) again = false;
        }
        if (again) {
          hit = true;
        } else {                               // the terrain is not there, or filtered out: as it was
          o.x = x;
          o.z = z;
          if (hit) hit = castNormal(maxDist, groups, opts);
        }
      }
      if (!hit) return null;
      const out = result(opts.out);
      const t = castTime;
      out.collider = world.colliders.get(castHandle);
      out.tag = contacts.tagOf(castHandle);
      out.distance = t;
      set(out.point, o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
      set(out.normal, hitNormal[0], hitNormal[1], hitNormal[2]);
      return out;
    },

    /**
     * The ground under a wheel: `raycast` for a ray that points roughly down, at two thirds of its price. The terrain comes from its known
     * heights, only what stands on it is asked of Rapier.
     * @param {{x,y,z}} origin @param {{x,y,z}} dir of length 1 @param {number} maxDist m
     * @param {{ exclude?: object, out: object }} opts as for `raycast`; `out` must have all fields @returns {object|null} `out`
     */
    wheelRay(origin, dir, maxDist, opts) {
      if (terrainMode !== 'world' || !(dir.y < -0.5)) return physics.raycast(origin, dir, maxDist, GROUPS.mask.wheel, opts);
      const { x, y, z } = origin;
      const { x: dx, y: dy, z: dz } = dir;
      if (!Number.isFinite(x + y + z + dx + dy + dz + maxDist)) throw new TypeError(`physics.wheelRay: not a finite number: ${x}, ${y}, ${z}`);
      const { heightAt, normalAt } = ctx.world;
      set(ray.origin, x, y, z);
      set(ray.dir, dx, dy, dz);
      const hit = castNormal(maxDist, GROUPS.mask.things, opts);
      const { out } = opts;
      // Along the plane of the triangle under the hub, and once more from where that ends: it may be the next triangle.
      normalAt(x, z, under);
      let t = ((y - heightAt(x, z)) * under[1]) / -(dx * under[0] + dy * under[1] + dz * under[2]);
      normalAt(x + dx * t, z + dz * t, under);
      t += ((y + dy * t - heightAt(x + dx * t, z + dz * t)) * under[1]) / -(dx * under[0] + dy * under[1] + dz * under[2]);
      if (t >= 0 && t <= (hit ? castTime : maxDist)) {
        out.collider = terrain.get('world');
        out.tag = TERRAIN_TAG;
        out.distance = t;
        set(out.normal, under[0], under[1], under[2]);
      } else {
        if (!hit) return null;
        t = castTime;
        out.collider = world.colliders.get(castHandle);
        out.tag = contacts.tagOf(castHandle);
        out.distance = t;
        set(out.normal, hitNormal[0], hitNormal[1], hitNormal[2]);
      }
      set(out.point, x + dx * t, y + dy * t, z + dz * t);
      return out;
    },

    /**
     * Sweep a shape. Same options and result as `raycast`, plus `rotation` handling:
     * `distance` is how far the shape travels, `point` the contact point, `normal` the
     * normal of the surface that was hit.
     * @param {object} shape for example `new physics.RAPIER.Ball(0.3)`
     * @param {{x,y,z}} pos centre at the start
     * @param {{x,y,z,w}|null} rot
     * @param {{x,y,z}} dir any length
     * @param {number} maxDist metres
     */
    shapeCast(shape, pos, rot, dir, maxDist, mask, opts = NO_OPTS) {
      const d = direction(dir, vec);
      check('shapeCast', pos, d, rot || IDENTITY);
      checkDistance('shapeCast', maxDist);
      const hit = world.castShape(pos, rot || IDENTITY, d, shape, 0, maxDist, opts.solid !== false,
        opts.sensors ? undefined : RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        queryMask(mask), opts.excludeCollider, opts.exclude, opts.filter);
      if (!hit) return null;
      const out = result(opts.out);
      out.collider = hit.collider;
      out.tag = contacts.tagOf(hit.collider.handle);
      out.distance = hit.time_of_impact;
      set(out.point, hit.witness1.x, hit.witness1.y, hit.witness1.z);
      set(out.normal, hit.normal1.x, hit.normal1.y, hit.normal1.z);
      return out;
    },

    /**
     * Height of the ground — terrain, raised pavement, deck, roof — below `fromY`
     * (default: 2.5 m above the terrain, so the street under a bridge). To stand on a
     * deck pass a `fromY` above it.
     */
    groundAt(x, z, fromY = ctx.world.heightAt(x, z) + 2.5) {
      if (!Number.isFinite(x + z + fromY)) throw new TypeError(`physics.groundAt: not a finite number: ${x}, ${z}, ${fromY}`);
      const floor = ctx.world.heightAt(x, z);
      const reach = fromY - floor + 1;
      if (!(reach > 0)) return floor;
      // The terrain is known exactly; the ray only looks for what stands on it.
      set(ray.origin, x, fromY, z);
      set(ray.dir, LEAN_X, -1, LEAN_Z);
      const hit = world.castRay(ray, reach, true, undefined, GROUND_ABOVE);
      return hit ? Math.max(fromY - hit.timeOfImpact, floor) : floor;
    },

    // ---- bodies (R8, R9) --------------------------------------------------------------

    /**
     * Create a body with its colliders, groups, events and tag set up for its kind.
     * @param {object} o
     * @param {'vehicle'|'character'|'prop'|'sensor'} o.kind
     * @param {object|object[]} o.colliders `RAPIER.ColliderDesc`, one or several
     * @param {'dynamic'|'kinematic'|'fixed'} [o.type] default 'dynamic'; 'fixed' for a sensor
     * @param {number} o.x @param {number} o.y @param {number} o.z
     * @param {number} [o.heading] radians, or `rotation` as a quaternion
     * @param {{x,y,z,w}} [o.rotation]
     * @param {{x,y,z}} [o.linvel] m/s
     * @param {{x,y,z}} [o.angvel] rad/s
     * @param {boolean} [o.canSleep] default true
     * @param {boolean} [o.sleeping] start asleep
     * @param {any} [o.entity] goes into the tag `{ kind, entity }`
     * @param {object} [o.tag] a complete tag instead
     * @returns {object} RigidBody
     */
    createBody(o) {
      const types = { dynamic: 'dynamic', kinematic: 'kinematicPositionBased', fixed: 'fixed' };
      const type = types[o.type || (o.kind === 'sensor' ? 'fixed' : 'dynamic')];
      const descs = Array.isArray(o.colliders) ? o.colliders : [o.colliders];
      if (!type) throw new RangeError('physics.createBody: unknown type ' + o.type);
      if (!GROUPS.body[o.kind] || o.kind === 'terrain' || o.kind === 'static' || o.kind === 'kerb') {
        throw new RangeError('physics.createBody: kind must be vehicle, character, prop or sensor, not ' + o.kind);
      }
      if (!descs[0]) throw new TypeError('physics.createBody: no collider');
      const rotation = o.rotation || headingQuat(o.heading ?? 0);
      check('createBody', o, rotation, o.linvel || ZERO, o.angvel || ZERO);
      for (const c of descs) checkDesc(c);
      const desc = RAPIER.RigidBodyDesc[type]().setTranslation(o.x, o.y, o.z).setRotation(rotation)
        .setCanSleep(o.canSleep !== false);
      if (o.linvel) desc.setLinvel(o.linvel.x, o.linvel.y, o.linvel.z);
      if (o.angvel) desc.setAngvel(o.angvel);
      const body = world.createRigidBody(desc);
      for (const c of descs) world.createCollider(c, body);
      physics.setupBody(body, o.kind, o.tag || { kind: o.kind, entity: o.entity });
      if (o.sleeping) physics.sleep(body);
      return body;
    },

    /**
     * Give a body made with raw Rapier calls the groups, events, force threshold and tag of
     * its kind. Call it again after changing the mass or adding a collider.
     */
    setupBody(body, kind, tag) {
      checkBody('setupBody', body);
      // Between two things that nobody pushes there is no contact, but Rapier looks after the pair in every step: 3 µs a person.
      const g = kind === 'character' && body.isKinematic() ? GROUPS.body.walker : GROUPS.body[kind];
      const { ActiveEvents, ActiveCollisionTypes: T } = RAPIER;
      body.recomputeMassPropertiesFromColliders();
      const threshold = 2 * body.mass() * GRAVITY;
      for (let i = 0; i < body.numColliders(); i++) {
        const c = body.collider(i);
        c.setCollisionGroups(g.collision);
        c.setSolverGroups(g.solver);
        if (kind === 'sensor') {
          c.setSensor(true);
          c.setActiveEvents(ActiveEvents.COLLISION_EVENTS);
          c.setActiveCollisionTypes(T.DEFAULT | T.KINEMATIC_FIXED | T.KINEMATIC_KINEMATIC);
        } else {
          c.setActiveEvents(ActiveEvents.COLLISION_EVENTS | ActiveEvents.CONTACT_FORCE_EVENTS);
          c.setContactForceEventThreshold(threshold);
          // Capsules are kinematic; Rapier ignores kinematic pairs unless asked.
          if (kind === 'character') c.setActiveCollisionTypes(T.DEFAULT | T.KINEMATIC_KINEMATIC);
        }
        contacts.tag(c, tag);
      }
      if (body.isKinematic()) kinematics.set(body.handle, body);
      return body;
    },

    /**
     * Put a body to sleep where it is. Rapier wakes a body in the first step after it was
     * created or moved, whatever `body.sleep()` was told, so this repeats it after that step.
     */
    sleep(body) {
      checkBody('sleep', body);
      body.sleep();
      sleepers.push(body);
    },

    /** Register the tag of a collider: `{ kind, entity }`. */
    tag(collider, tag) {
      contacts.tag(collider, tag);
    },

    /** Tag of a collider; `{ kind: 'static' }` when it has none. */
    tagOf(collider) {
      return collider ? contacts.tagOf(collider.handle) : UNTAGGED;
    },

    /**
     * Remove a body at the end of the current tick (at once in the next frame while
     * paused). It stays usable until then; afterwards `body.isValid()` is false and any
     * other call on it is fatal. Calling this twice, or with null, is harmless.
     */
    removeBody(body) {
      if (world && body && body.isValid()) removals.add(body);
    },

    /** True while the body exists and is not waiting for removal. */
    isAlive(body) {
      return Boolean(world && body && body.isValid() && !removals.has(body));
    },

    /**
     * Move a body without driving it there: velocities become zero (keep them with
     * `keepVelocity`) and rendering does not sweep. Call `sync()` once when queries must
     * see the new place in the same tick.
     * @param {object} body
     * @param {{ x, y, z, heading?: number, rotation?: {x,y,z,w}, keepVelocity?: boolean }} pose
     *   without `heading` and `rotation` the rotation stays
     */
    setPose(body, pose) {
      checkBody('setPose', body);
      const rotation = pose.rotation || (pose.heading === undefined ? body.rotation() : headingQuat(pose.heading));
      const p = { x: pose.x, y: pose.y, z: pose.z };
      check('setPose', p, rotation);
      body.setTranslation(p, true);
      body.setRotation(rotation, true);
      if (body.isKinematic()) {
        body.setNextKinematicTranslation(p);
        body.setNextKinematicRotation(rotation);
      } else if (!pose.keepVelocity) {
        body.setLinvel(ZERO, true);
        body.setAngvel(ZERO, true);
      }
      interpolation.snap(body);
    },

    /**
     * Apply a force in newtons for one fixed tick. Call it every tick from `fixedUpdate`.
     * Does nothing on a sleeping body and never wakes one: call `body.wakeUp()` when an
     * input or event asks for it.
     * @param {{x,y,z}} force
     * @param {{x,y,z}|null} [point] world position; default the centre of mass
     */
    pushForce(body, force, point = null) {
      checkBody('pushForce', body);
      if (body.isSleeping()) return;
      set(vec, force.x * H, force.y * H, force.z * H);
      if (!finite(vec) || (point && !finite(point))) throw new TypeError('physics.pushForce: not a finite number');
      if (point) body.applyImpulseAtPoint(vec, point, false);
      else body.applyImpulse(vec, false);
    },

    /** Apply a torque in N·m for one fixed tick; rules as `pushForce`. */
    pushTorque(body, torque) {
      checkBody('pushTorque', body);
      if (body.isSleeping()) return;
      set(vec, torque.x * H, torque.y * H, torque.z * H);
      if (!finite(vec)) throw new TypeError('physics.pushTorque: not a finite number');
      body.applyTorqueImpulse(vec, false);
    },

    // ---- characters (R11) -------------------------------------------------------------

    /**
     * Kinematic capsule of radius 0.30 m whose body origin is the capsule bottom (the feet).
     * @param {number} height metres, at least 0.62
     * @param {{ x, y, z, heading?: number, entity?: any, tag?: object }} o
     */
    createCharacterBody(height, o) {
      if (!Number.isFinite(height)) throw new TypeError('physics.createCharacterBody: height is ' + height);
      const half = Math.max(height / 2 - CAPSULE_R, 0.01);
      const capsule = RAPIER.ColliderDesc.capsule(half, CAPSULE_R).setTranslation(0, half + CAPSULE_R, 0)
        .setMass(CHARACTER_MASS);              // only sets the impact threshold: the body is kinematic
      return physics.createBody({
        kind: 'character', type: 'kinematic', x: o.x, y: o.y, z: o.z, heading: o.heading, entity: o.entity, tag: o.tag, colliders: capsule,
      });
    },

    /**
     * Move a character with the shared controller: slides along walls, climbs kerbs and
     * steps up to 0.35 m, follows the ground. Call once per tick from `fixedUpdate`; the
     * body arrives in the following physics step. `grounded` is false on ground steeper
     * than 50°, so a caller that adds up gravity while not grounded slides down there.
     * @param {object} body from `createCharacterBody`
     * @param {{x,y,z}} delta wanted movement in this tick, metres, gravity included
     * @param {object} [out] result to reuse
     * @returns {{ x, y, z, grounded: boolean }} movement that will happen
     */
    moveCharacter(body, delta, out = { x: 0, y: 0, z: 0, grounded: false }) {
      checkBody('moveCharacter', body);
      check('moveCharacter', delta);
      body.translation(vec2);
      // Three quarters of a move of the controller went into the heightfield, the height of which is known. So the terrain is left out
      // there and put under his feet here; only where it is steep (he slides, or does not get up) Rapier does all of it.
      const { x, y, z } = vec2;
      const { heightAt, normalAt } = ctx.world;
      const near = y + Math.min(delta.y, 0) - heightAt(x + delta.x, z + delta.z) < 1;
      const steep = near && (normalAt(x, z, under)[1] < GENTLE || normalAt(x + delta.x, z + delta.z, under)[1] < GENTLE);
      controller.computeColliderMovement(body.collider(0), delta, undefined, steep ? GROUPS.mask.character : GROUPS.mask.things);
      controller.computedMovement(vec);
      let { x: mx, y: my, z: mz } = vec;
      // Too near a wall the controller goes back from it by the gap it keeps, and at the next move there again: he would tremble there.
      if (mx * delta.x + mz * delta.z < 0) mx = mz = 0;
      let grounded = controller.computedGrounded() && !tooSteep();
      let onTerrain = false;
      if (near && !steep) {
        const ny = normalAt(x + mx, z + mz, under)[1];
        const over = y + my - heightAt(x + mx, z + mz) - GAP - CAPSULE_R * (1 / ny - 1);     // of his round foot over the slope
        const stood = standing.get(body.handle);
        if (over < 0) {
          my -= over; grounded = onTerrain = true;
        } else if (!grounded && stood !== undefined && delta.y <= 0 && over < SNAP) {
          let free = stood;                    // from a kerb or a step he may still hang with the side of his foot
          if (!free) {
            set(vec, mx, my - over, mz);
            controller.computeColliderMovement(body.collider(0), vec, undefined, GROUPS.mask.things);
            controller.computedMovement(vec);
            free = vec.y < my - over + 0.005 && Math.abs(vec.x - mx) + Math.abs(vec.z - mz) < 0.005;
          }
          if (free) { my -= over; grounded = onTerrain = true; }
        }
      }
      if (grounded) standing.set(body.handle, onTerrain); else standing.delete(body.handle);
      out.x = mx;
      out.y = my;
      out.z = mz;
      out.grounded = grounded;
      set(vec2, x + mx, y + my, z + mz);
      body.setNextKinematicTranslation(vec2);
      return out;
    },

    // ---- interpolation (R12) ----------------------------------------------------------

    /** Let an object (a direct child of the scene or of an unmoved group) follow a body. */
    addInterpolated(body, object3D) {
      checkBody('addInterpolated', body);
      interpolation.add(body, object3D);
    },

    /** Stop following. `removeBody` does this too. */
    removeInterpolated(body) {
      interpolation.remove(body);
    },

    // ---- debugging --------------------------------------------------------------------

    /** Show or hide collider wireframes around the camera. @returns {boolean} */
    debugDraw(on = true) {
      if (on && !debug) debug = new DebugDraw(ctx, { world: () => world, tagOf: physics.tagOf, quads: statics.quads });
      if (!on && debug) {
        debug.dispose();
        debug = null;
      }
      return Boolean(debug);
    },

    /** Counts and timings, for the overlay and tests. Milliseconds. */
    stats() {
      let awake = 0;
      world.forEachActiveRigidBody(() => { awake++; });
      const round = (v) => Math.round(v * 1000) / 1000;
      return {
        bodies: world.bodies.len(), awake, colliders: world.colliders.len(), statics: statics.count,
        quadrants: statics.quads.size, interpolated: interpolation.size,
        stepMs: round(stepMs), lastStepMs: round(lastMs), steps, syncs,
        terrain: { mode: terrainMode, colliders: terrain.size, createMs: round(terrainMs) },
      };
    },
  };

  /** After a controller move: did the capsule only touch ground too steep to stand on? */
  function tooSteep() {
    let best = -1;
    for (let i = controller.numComputedCollisions() - 1; i >= 0; i--) {
      best = Math.max(best, controller.computedCollision(i, collision).normal1.y);
    }
    return best > 0.1 && best < STEEP;
  }

  /** Debug command: drop n one-metre boxes of 500 kg in a grid. They stay until reload. */
  function dropBoxes(x, z, n, height) {
    const side = Math.ceil(Math.sqrt(n));
    for (let i = 0; i < n; i++) {
      const bx = x + (i % side) * 1.6;
      const bz = z + Math.floor(i / side) * 1.6;
      const y = physics.groundAt(bx, bz, ctx.world.heightAt(bx, bz) + 60) + height;
      physics.createBody({ kind: 'prop', x: bx, y, z: bz, colliders: RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(500) });
    }
    return n;
  }

  return physics;
}

function set(v, x, y, z) {
  v.x = x;
  v.y = y;
  v.z = z;
}

/** `v`, or 4 mm further into the world when it lies on a line of the terrain grid. */
function besideLine(v, min, max, step) {
  const f = (v - min) / step;
  if (Math.abs(f - Math.round(f)) * step >= LINE) return v;
  return v > max - step / 2 ? v - BESIDE : v + BESIDE;
}

/** Query length: a number, may be infinite. */
function checkDistance(what, d) {
  if (typeof d !== 'number' || Number.isNaN(d)) throw new TypeError(`physics.${what}: maxDist is ${d}`);
}

/** A query result to fill: the caller's object, completed if it is new. */
function result(out) {
  const r = out || {};
  if (!r.point) r.point = { x: 0, y: 0, z: 0 };
  if (!r.normal) r.normal = { x: 0, y: 0, z: 0 };
  return r;
}

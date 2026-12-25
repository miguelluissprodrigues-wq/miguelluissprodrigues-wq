/**
 * Many vehicles with one draw call per (type, level of detail), two for `near` with its glass: parked cars, and moving ones that
 * need no dents. Every vehicle is an entry in a list; `update` sorts the entries into one
 * InstancedMesh per type and level around the camera.
 */
import { Frustum, Matrix4, Object3D, Quaternion, Sphere, Vector3 } from 'three';
import { STRIDE, packPair, packSteer, packThree } from './material.js';
import { modelName } from './models.js';
import { entryOf } from './models.js';
import { Motion, VEHICLE_KNOBS, beamOf, chooseLevel, groundOf, hasOverlay, instanceBuffer, makeMeshes, releaseGeometry, wrapGeometry } from './library.js';

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
const q = new Quaternion();
const p = new Vector3();
const view = new Matrix4();
const frustum = new Frustum();
const sphere = new Sphere();

/** The place of a vehicle must be numbers: one NaN would spoil a whole pool. */
function checkPose({ x, y, z, heading = 0, quaternion: r }) {
  if (!Number.isFinite(x + y + z + heading + (r ? r.x + r.y + r.z + r.w : 0))) throw new TypeError(`vehicle batch: not a finite number: ${x}, ${y}, ${z}, ${heading}`);
}

/**
 * Send the numbers `from` … `to` of a buffer to the GPU. `range` belongs to the pool and is used again. three takes it off the list when it has sent
 * it: while it is still there (a frame that was not drawn), what it holds has to go, too.
 */
function upload(buffer, range, from, to) {
  if (buffer.updateRanges.length) { to = Math.max(to, range.start + range.count); from = Math.min(from, range.start); }
  range.start = from;
  range.count = to - from;
  buffer.updateRanges.length = 0;
  buffer.updateRanges.push(range);
  buffer.needsUpdate = true;
}

/** Metres beyond the first cascade from which a vehicle still throws a shadow into it, the sun being low. */
const LONG = 20;
/** A pool that has been empty for so many seconds is given back: geometry, instance data, two objects of the scene. */
const EMPTY = 40;
/** Metres round a vehicle out of the picture: its pose may be three frames old (`seen`). */
const LATE = 3.5;
const TURN = Math.PI * 2;
/** Write a number into the look of a vehicle; what is new counts as a change (`item.version`). */
function put(item, i, v) {
  const f = Math.fround(v);
  if (item.data[i] === f) return;
  item.data[i] = f;
  item.version++;
}

export class VehicleBatch {
  /** Use `createVehicleBatch(ctx)` of `index.js`. */
  constructor(ctx, libraryOf, writeLook) {
    this.ctx = ctx;
    this._libraryOf = libraryOf;
    this._writeLook = writeLook;
    /** Add this to the scene, at the origin. */
    this.object3D = new Object3D();
    this.object3D.name = 'vehicle.batch';
    this._items = new Map();
    this._pools = new Map();                                  // type → [{ mesh, glass, model, data, capacity }] by level
    this._all = [];                                           // the same pools in one list
    this._order = [];
    this._next = 1;
    /** Ground below a vehicle: the terrain, or level with a vehicle that stands on a deck. */
    this._below = (x, z, y) => { const h = this.ctx.world.heightAt(x, z); return y - h < 0.5 ? h : y; };
  }

  /** Vehicles in the batch. */
  get size() {
    return this._items.size;
  }

  /**
   * Add a vehicle.
   * @param {{ type: string, x: number, y: number, z: number, heading?: number, quaternion?: Quaternion,
   *   color?: number, plate?: string, seed?: number, dirt?: number, livery?: 'police'|'unmarked' }} o origin of the vehicle frame
   * @returns {number} id
   * @throws {RangeError} unknown type @throws {TypeError} a coordinate that is not a finite number
   */
  add(o) {
    checkPose(o);
    const item = { id: this._next++, type: modelName(o.type, o.livery), matrix: new Matrix4(), data: new Float32Array(STRIDE), level: 3, shown: true, head: 0, fog: 0, lightFrame: -1, lightSlot: 0, lightOn: undefined, version: 0, pose: new Float64Array(7).fill(NaN), dims: entryOf(o.type).dims, motion: new Motion() };
    this._writeLook(item.data, 0, o.type, o);
    this._items.set(item.id, item);
    this.setPose(item.id, o);
    return item.id;
  }

  /** Move a vehicle: `{ x, y, z, heading }` or `{ x, y, z, quaternion }`. */
  setPose(id, pose) {
    const item = this._items.get(id);
    if (!item) return;
    checkPose(pose);
    const { x, y, z, heading = 0, quaternion: r } = pose;
    const a = item.pose; const qx = r ? r.x : heading; const qy = r ? r.y : 0; const qz = r ? r.z : 0; const qw = r ? r.w : 9;   // 9: a heading
    if (a[0] === x && a[1] === y && a[2] === z && a[3] === qx && a[4] === qy && a[5] === qz && a[6] === qw) return;
    a[0] = x; a[1] = y; a[2] = z; a[3] = qx; a[4] = qy; a[5] = qz; a[6] = qw;
    item.matrix.compose(p.set(x, y, z), r ?? q.setFromAxisAngle(UP, -heading), ONE);
    item.version++;
  }

  /** Steering angle of the front wheels and rolling angle of all wheels, radians. */
  setWheels(id, steer, spin) {
    const item = this._items.get(id);
    if (!item) return;
    const turn = spin % TURN;
    put(item, 12, packSteer(steer, steer));
    put(item, 13, turn); put(item, 14, turn); put(item, 15, turn); put(item, 23, turn);
    item.motion.spin = spin;
  }

  /** Lamps, values 0..1; all fields are set: `{ head, brake, reverse, indL, indR, fog, siren, beacon }`. */
  setLights(id, { head = 0, brake = 0, reverse = 0, indL = 0, indR = 0, fog = 0, siren = 0, beacon = 0 }) {
    const item = this._items.get(id);
    if (!item) return;
    item.head = +head; item.fog = +fog;
    put(item, 5, +head); put(item, 6, +brake); put(item, 7, +reverse);
    put(item, 8, packPair(+indL, +indR)); put(item, 10, packPair(+siren, +beacon));
  }

  /** Dummies on the seats, a bit mask. */
  setOccupants(id, mask) {
    const item = this._items.get(id);
    if (item) put(item, 9, mask & 0x1ffff);
  }

  /**
   * Did it, or the light of its lamps, count in the picture of the last frame? The pose of one that did not may be a few frames old.
   */
  seen(id) { const item = this._items.get(id); return !item || item.shown; }

  /** @returns {boolean} whether there was such a vehicle */
  remove(id) {
    return this._items.delete(id);
  }

  _pool(type, level, need) {
    let list = this._pools.get(type);
    if (!list) this._pools.set(type, (list = []));
    let pool = list[level];
    if (pool && pool.capacity >= need) return pool;
    const capacity = Math.max(need, pool ? pool.capacity * 2 : 8);
    if (pool) this._drop(pool);
    const lib = this._libraryOf(this.ctx);
    const model = lib.model(type, level);
    const data = instanceBuffer(capacity);
    const { mesh, glass } = makeMeshes(lib, wrapGeometry(model, data), capacity, `${type}.${level}`);
    mesh.frustumCulled = glass.frustumCulled = false;         // `update` culls each vehicle
    mesh.castShadow = !lib.low && level < 2;
    pool = list[level] = { mesh, glass, model, data, capacity, count: 0, casters: 0, want: 0, holds: new Array(capacity).fill(null), versions: new Float64Array(capacity), from: Infinity, to: 0, used: 0, type, level, ranges: [{ start: 0, count: 0 }, { start: 0, count: 0 }] };
    this._all.push(pool);
    // Only the vehicles near the camera cast; they come first in the pool. `userData.close`: how many of them the first cascade can show.
    const before = mesh.onBeforeShadow; const after = mesh.onAfterShadow;
    mesh.onBeforeShadow = (r, o, c, sc, g) => { mesh.count = pool.casters; before(r, o, c, sc, g); };
    mesh.onAfterShadow = (r, o, c, sc, g) => { mesh.count = pool.count; after(r, o, c, sc, g); };
    this.object3D.add(mesh, glass);
    return pool;
  }

  _drop(pool) {
    this.object3D.remove(pool.mesh, pool.glass);
    this._all.splice(this._all.indexOf(pool), 1);
    releaseGeometry(pool.mesh.geometry, pool.model);
    pool.mesh.dispose();
    pool.glass.dispose();
  }

  /**
   * Choose levels, cull and upload what has changed. Once per frame, after the camera has moved.
   * @param {import('three').Camera} [camera] its matrices must be up to date for culling
   */
  update(camera = this.ctx.camera) {
    const k = VEHICLE_KNOBS[this.ctx.config.quality];
    const lib = this._libraryOf(this.ctx);
    lib.handover(k);
    lib.road.begin();
    const eye = camera.position;
    const { now } = this.ctx.time;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    for (const pool of this._all) { pool.mesh.userData.close = 0; pool.count = 0; pool.casters = 0; pool.want = 0; pool.from = Infinity; pool.to = 0; }
    const order = this._order;
    order.length = 0;
    for (const item of this._items.values()) {
      const e = item.matrix.elements;
      const d = Math.hypot(e[12] - eye.x, e[13] - eye.y, e[14] - eye.z);
      item.distance = d; item.shown = false;
      if (d >= k.box) continue;
      if (item.head > 0 || item.fog > 0) {                    // before it is culled: its light may be seen when it is not
        const beam = beamOf(this.ctx, k, d);
        if (beam > 0) item.shown = true;
        if (beam > 0) lib.road.add(item, e, item.dims, item.head * beam, item.head * beam, item.fog * beam, this._below);
      }
      const level = item.level = chooseLevel(k, d, item.level, lib.low);
      if (d > k.shadow + 10) {                                // nearer ones may throw a shadow into view
        sphere.center.set(e[12], e[13] + 1, e[14]);
        sphere.radius = lib.model(item.type, level).sphere.radius + LATE;
        if (!frustum.intersectsSphere(sphere)) continue;
      }
      item.shown = true;
      item.motion.update(now);
      put(item, 4, packThree(item.head, item.motion.day, item.fog));
      put(item, 22, groundOf(this.ctx, k, level, d, 1, item.motion.blur));
      order.push(item);
    }
    for (const item of order) this._want(item);
    const close = Math.min(k.shadow, (this.ctx.gfx.lights?.sun?.shadow?.splits?.[0] ?? k.shadow) + LONG);
    for (let pass = 0; pass < 3; pass++) {                    // the casters first, and of those the ones the nearest cascade needs
      for (const item of order) {
        const casts = item.distance < k.shadow;
        if ((item.distance < close ? 0 : casts ? 1 : 2) !== pass) continue;
        const pool = this._pools.get(item.type)[item.level];
        const at = pool.count++;
        if (pool.holds[at] !== item || pool.versions[at] !== item.version) {   // parked cars stand where they stood
          pool.holds[at] = item; pool.versions[at] = item.version;
          item.matrix.toArray(pool.mesh.instanceMatrix.array, at * 16);
          pool.data.buffer.array.set(item.data, at * STRIDE);
          if (at < pool.from) pool.from = at;
          pool.to = at + 1;
        }
        if (casts) pool.casters++;
        if (pass === 0) pool.mesh.userData.close = pool.casters;
      }
    }
    let idle = null;
    for (const pool of this._all) {
      const { mesh, glass, count } = pool;
      mesh.count = glass.count = count;
      mesh.visible = count > 0;
      const { userData } = mesh.geometry;
      glass.visible = count > 0 && hasOverlay(userData);
      if (count) pool.used = now; else if (now - pool.used > EMPTY) idle = pool;
      if (pool.from >= pool.to) continue;
      upload(mesh.instanceMatrix, pool.ranges[0], pool.from * 16, pool.to * 16);
      upload(pool.data.buffer, pool.ranges[1], pool.from * STRIDE, pool.to * STRIDE);
    }
    if (idle) { this._pools.get(idle.type)[idle.level] = undefined; this._drop(idle); }   // one a frame
  }

  /** Count what each pool will hold and make it large enough. */
  _want(item) {
    const list = this._pools.get(item.type);
    const pool = list?.[item.level];
    const need = (pool?.want ?? 0) + 1;
    const made = this._pool(item.type, item.level, need);
    made.want = need;
  }

  dispose() {
    while (this._all.length) this._drop(this._all[0]);
    this._pools.clear();
    this._items.clear();
  }
}

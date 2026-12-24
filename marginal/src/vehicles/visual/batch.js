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

/** Send the first `n` numbers of a buffer to the GPU. `range` belongs to the pool and is used again. */
function upload(buffer, range, n) {
  range.start = 0;
  range.count = n;
  buffer.updateRanges.length = 0;
  buffer.updateRanges.push(range);
  buffer.needsUpdate = true;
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
    const item = { id: this._next++, type: modelName(o.type, o.livery), matrix: new Matrix4(), data: new Float32Array(STRIDE), level: 3, head: 0, fog: 0, lightFrame: -1, lightSlot: 0, dims: entryOf(o.type).dims, motion: new Motion() };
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
    const { x, y, z, heading = 0, quaternion } = pose;
    item.matrix.compose(p.set(x, y, z), quaternion ?? q.setFromAxisAngle(UP, -heading), ONE);
  }

  /** Steering angle of the front wheels and rolling angle of all wheels, radians. */
  setWheels(id, steer, spin) {
    const item = this._items.get(id);
    if (!item) return;
    const a = item.data;
    a[12] = packSteer(steer, steer);
    a[13] = a[14] = a[15] = a[23] = spin % (Math.PI * 2);
    item.motion.spin = spin;
  }

  /** Lamps, values 0..1; all fields are set: `{ head, brake, reverse, indL, indR, fog, siren, beacon }`. */
  setLights(id, { head = 0, brake = 0, reverse = 0, indL = 0, indR = 0, fog = 0, siren = 0, beacon = 0 }) {
    const item = this._items.get(id);
    if (!item) return;
    const a = item.data;
    a[5] = item.head = +head; item.fog = +fog; a[6] = +brake; a[7] = +reverse;
    a[8] = packPair(+indL, +indR); a[10] = packPair(+siren, +beacon);
  }

  /** Dummies on the seats, a bit mask. */
  setOccupants(id, mask) {
    const item = this._items.get(id);
    if (item) item.data[9] = mask & 0xffff;
  }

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
    pool = list[level] = { mesh, glass, model, data, capacity, count: 0, casters: 0, want: 0, ranges: [{ start: 0, count: 0 }, { start: 0, count: 0 }] };
    this._all.push(pool);
    // Only the vehicles near the camera cast; they come first in the pool.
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
   * Choose levels, cull and upload. Once per frame, after the camera has moved.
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
    for (const pool of this._all) { pool.count = 0; pool.casters = 0; pool.want = 0; }
    const order = this._order;
    order.length = 0;
    for (const item of this._items.values()) {
      const e = item.matrix.elements;
      const d = Math.hypot(e[12] - eye.x, e[13] - eye.y, e[14] - eye.z);
      item.distance = d;
      if (d >= k.box) continue;
      if (item.head > 0 || item.fog > 0) {                    // before it is culled: its light may be seen when it is not
        const beam = beamOf(this.ctx, k, d);
        if (beam > 0) lib.road.add(item, e, item.dims, item.head * beam, item.head * beam, item.fog * beam, this._below);
      }
      const level = item.level = chooseLevel(k, d, item.level, lib.low);
      if (d > k.shadow + 10) {                                // nearer ones may throw a shadow into view
        sphere.center.set(e[12], e[13] + 1, e[14]);
        sphere.radius = lib.model(item.type, level).sphere.radius + 0.5;
        if (!frustum.intersectsSphere(sphere)) continue;
      }
      item.motion.update(now);
      item.data[4] = packThree(item.head, item.motion.day, item.fog);
      item.data[22] = groundOf(this.ctx, k, level, d, 1, item.motion.blur);
      order.push(item);
    }
    for (const item of order) this._want(item);
    for (let pass = 0; pass < 2; pass++) {                    // the casters first
      for (const item of order) {
        const casts = item.distance < k.shadow;
        if (casts !== (pass === 0)) continue;
        const pool = this._pools.get(item.type)[item.level];
        item.matrix.toArray(pool.mesh.instanceMatrix.array, pool.count * 16);
        pool.data.buffer.array.set(item.data, pool.count * STRIDE);
        pool.count++;
        if (casts) pool.casters++;
      }
    }
    for (const pool of this._all) {
      const { mesh, glass, count } = pool;
      mesh.count = glass.count = count;
      mesh.visible = count > 0;
      const { userData } = mesh.geometry;
      glass.visible = count > 0 && hasOverlay(userData);
      if (!count) continue;
      upload(mesh.instanceMatrix, pool.ranges[0], count * 16);
      upload(pool.data.buffer, pool.ranges[1], count * STRIDE);
    }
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

/**
 * Street furniture as instances, kept in blocks that a tile or a quadrant owns. `PropMeshes` has one `InstancedMesh` per model for what is near
 * the camera, and one for the distance of those models that change (signals, boats, power poles); it fills them when the camera has moved, and only
 * what changes by itself while it has not. All other things in the distance are one batch: stands.js.
 */
import { DynamicDrawUsage, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, Vector4 } from 'three';
import { hash32 } from '../data/hashes.js';
import { standingRaise } from '../data/index.js';
import { rectDistance } from '../stream.js';
import { MODELS, MODEL_NAMES, modelMesh } from './models.js';
import { lampModel, lampTint } from './lamps.js';
import { still } from './stands.js';
import { rgb } from './writer.js';

const linear = (hex) => rgb(hex).map((v) => (v / 255) ** 2.2);
const HUES = {
  table: ['#C4552F', '#1F4E8C', '#D9A441', '#2F6F5E', '#B53A3A'].map(linear),
  boatSail: ['#23406B', '#7A2B2B', '#2E5E4E', '#E9E4D6', '#1D6A86'].map(linear),
  boatMotor: ['#2C4E78', '#E9E4D6', '#3A6B62', '#8B2F2A'].map(linear),
  boatFishing: ['#1F6FB0', '#2E8B62', '#D8552F', '#E8C23A', '#F0ECE2', '#1D8AA0'].map(linear),
};
const WHITE = [1, 1, 1];
/** Farther than this nothing is drawn with its near model, whatever the tier. */
const MOST_NEAR = 1.6 * Math.max(...MODEL_NAMES.map((name) => MODELS[name].nearTo));
export const STRIDE = 12;                                  // numbers per instance: x y z sin cos seed light tint r g b ref
const LOOK = 7;                                     // numbers of `aProp` and `aHue` together: one buffer, one upload
const OWN_SHADOW = 0.02;

/** Numbers of one instance of a block. */
export const FIELD = { X: 0, Y: 1, Z: 2, SIN: 3, COS: 4, SEED: 5, LIGHT: 6, TINT: 7, R: 8, REF: 11 };

/** Model of a data prop, or null for one that another system draws. */
export function modelOf(world, name, x, z, ref) {
  if (name === 'lamp') return lampModel(world, name, x, z);
  if (name === 'boat') {
    const h = hash32(Math.round(x * 10), Math.round(z * 10), 5) % 100;
    // Yachts in the marina, open boats where the fishermen moor.
    return h < 52 ? 'boatSail' : h < 82 ? 'boatMotor' : 'boatFishing';
  }
  if (name === 'venueBoat') return null;             // `landmarks`
  return name in MODELS ? name : null;
}

/** Height that a prop stands at: explicit on decks and afloat, else the ground with its raised pavement. */
export function footOf(world, x, z, y) {
  if (Math.abs(y - world.heightAt(x, z)) > 0.05) return y;
  return y + standingRaise(world, x, z);
}

/** Collects the instances of one block, by model. */
export class BlockBuilder {
  constructor() {
    this.lists = new Map();
  }

  /** @returns {number[]} the colour that the seed gives it, linear */
  add(model, x, y, z, heading, { seed = 0, light = 0, tint = 0, ref = -1 } = {}) {
    let l = this.lists.get(model);
    if (!l) this.lists.set(model, l = []);
    const hues = HUES[model];
    const c = hues ? hues[Math.floor(seed * 997) % hues.length] : WHITE;
    l.push(x, y, z, Math.sin(heading), Math.cos(heading), seed, light, tint, c[0], c[1], c[2], ref);
    return c;
  }

  /** @param {{ x0, z0, x1, z1 }} rect the square it belongs to @returns {object} a block for `PropMeshes.add` */
  finish(rect) {
    const lists = [];
    let [y0, y1] = [Infinity, -Infinity];
    for (const [model, l] of this.lists) {
      lists.push({ model, still: still(model), n: l.length / STRIDE, data: Float32Array.from(l) });
      for (let k = 1; k < l.length; k += STRIDE) {
        y0 = Math.min(y0, l[k]);
        y1 = Math.max(y1, l[k]);
      }
    }
    const restless = lists.some((l) => !l.still);
    return { rect, lists, restless, reach: restless ? Infinity : MOST_NEAR, y0: y0 - 1, y1: y1 + 12, count: lists.reduce((s, l) => s + l.n, 0) };
  }
}

/** Data prop whose places a model takes. */
const TYPE = { lampOld: 'lamp', boatSail: 'boat', boatMotor: 'boat', boatFishing: 'boat' };
const MASTS = 24;                                   // railway masts in a quadrant beside a station, at most

/**
 * How many instances of every model a view may need: from the largest number in one quadrant (`manifest.max.quadProps`) and
 * the quadrants that lie within its reach in the angle of view.
 * @param {{ near: number, far: number }} knobs the tier's factors on the reach
 * @param {{ lod0Radius: number, lod1Radius: number }} rings
 * @returns {Record<string, { near: number, far: number }>}
 */
export function capacities(world, knobs, rings) {
  const { quadProps } = world.manifest.max;
  const quadrant = world.tileSize / 2;
  const out = {};
  for (const name of MODEL_NAMES) {
    const m = MODELS[name];
    const most = name === 'mast' ? MASTS : quadProps[world.ids.propType[TYPE[name] || name]] || 0;
    const reach = Math.min(m.farTo * knobs.far, m.tile ? rings.lod1Radius : rings.lod0Radius + quadrant);
    const seen = 1 + 0.9 * (reach / quadrant) ** 2;     // quadrants under 100° of view
    out[name] = { near: Math.max(8, Math.ceil(0.32 * most * Math.sqrt(knobs.near))), far: Math.max(8, Math.ceil(most * Math.min(3.5, 0.4 + 0.7 * seen))) };
  }
  return out;
}

export const planes = Array.from({ length: 6 }, () => new Vector4());
const clip = new Matrix4();

/** Fills `planes` with the sides of the camera frustum in world space, normalised; near and far are left out. Returns their number. */
export function frustum(camera) {
  const e = clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  for (let n = 0; n < 4; n++) {
    const r = n >> 1;
    const s = n & 1 ? -1 : 1;
    const p = planes[n].set(e[3] + s * e[r], e[7] + s * e[4 + r], e[11] + s * e[8 + r], e[15] + s * e[12 + r]);
    p.multiplyScalar(1 / Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z));
  }
  return 4;
}

function boxOutside(b, n) {
  const { rect, y0, y1 } = b;
  const { x0, z0, x1, z1 } = rect;
  for (let i = 0; i < n; i++) {
    const p = planes[i];
    if (p.x * (p.x > 0 ? x1 + 3 : x0 - 3) + p.y * (p.y > 0 ? y1 : y0) + p.z * (p.z > 0 ? z1 + 3 : z0 - 3) + p.w < 0) return true;
  }
  return false;
}

const send = (a, count) => {
  a.clearUpdateRanges();
  a.addUpdateRange(0, count);
  a.needsUpdate = true;
};

export class PropMeshes {
  /**
   * @param {import('three').Object3D} root
   * @param {{ prop, glass }} materials
   * @param {object} knobs `near`, `far`: factors on the reach of the two meshes
   * @param {Record<string, { near: number, far: number }>} [room] first capacities, see `capacities`; a mesh that is full all the same doubles
   */
  constructor(root, materials, knobs, room = {}) {
    this.knobs = knobs;
    this.root = root;
    this.blocks = new Set();
    this.dirty = true;
    this.pools = {};
    this.slots = [];
    this.restless = [];                             // slots of the models that change by themselves
    this.last = new Float64Array(8);
    this.camera = null;
    this.dropped = 0;
    this.grown = 0;
    for (const name of MODEL_NAMES) {
      const m = MODELS[name];
      const { near, far } = room[name] || { near: 16, far: 64 };
      const pool = { near: this._mesh(name, 'near', materials.prop, near), far: still(name) ? null : this._mesh(name, 'far', materials.prop, far), glass: null };
      if (m.glass) pool.glass = this._mesh(name, 'glass', materials.glass, near);
      this.pools[name] = pool;
      this.slots.push(...[pool.near, pool.far, pool.glass].filter(Boolean));
      if (!still(name)) this.restless.push(...[pool.near, pool.far].filter(Boolean));
    }
  }

  _mesh(name, part, material, capacity) {
    const geometry = modelMesh(name, part).geometry();
    const mesh = this._instances(geometry, material, capacity);
    mesh.name = `streets.${name}.${part}`;
    if (part === 'glass') mesh.renderOrder = 26;     // after the sea, before vehicle glass
    this.root.add(mesh);
    return { mesh, capacity, n: 0, sent: 0, moved: true, dyed: true, triangles: geometry.index.count / 3 };
  }

  _instances(geometry, material, capacity) {
    const look = new InstancedInterleavedBuffer(new Float32Array(LOOK * capacity), LOOK).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aProp', new InterleavedBufferAttribute(look, 4, 0));
    geometry.setAttribute('aHue', new InterleavedBufferAttribute(look, 3, 4));
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;                     // chosen one by one
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    return mesh;
  }

  /** Twice the room for a mesh that is full. Between frames only. */
  _grow(slot) {
    const { mesh } = slot;
    const { geometry, material, name, renderOrder } = mesh;
    slot.capacity *= 2;
    const next = this._instances(geometry.clone(), material, slot.capacity);
    next.name = name;
    next.renderOrder = renderOrder;
    this.root.remove(mesh);
    mesh.dispose();
    geometry.dispose();
    this.root.add(next);
    slot.mesh = next;
    slot.moved = slot.dyed = true;
    this.grown++;
  }

  /** Factors on the reach of the near and the far models. */
  reach(near, far) {
    this.knobs = { near, far };
    this.dirty = true;
  }

  add(block) {
    this.blocks.add(block);
    this.dirty = true;
    return block;
  }

  remove(block) {
    if (this.blocks.delete(block)) this.dirty = true;
  }

  /**
   * Choose what is drawn. While neither the camera nor the furniture has moved, only signals and boats are looked at.
   * @param {import('three').Camera} camera
   * @param {{ bits(ref): number, water: ?object }} live lenses of a signal; the `ocean` system or null
   */
  update(camera, live) {
    const e = camera.matrixWorld.elements;
    const { last } = this;
    let moved = this.dirty;
    for (let k = 0; k < 8; k++) {
      const v = k < 3 ? e[12 + k] : k < 6 ? e[5 + k] : k === 6 ? camera.fov : camera.aspect;
      if (Math.abs(v - last[k]) <= 1e-5) continue;
      moved = true;
      last[k] = v;
    }
    if (!moved && !this.alive) return;
    this.camera = camera;
    this.dirty = false;
    this.alive = false;                             // something in view changes by itself
    this.dropped = 0;
    this._select(camera, live, moved);
    const list = moved ? this.slots : this.restless;
    for (const slot of list) {
      if (slot.n > slot.capacity) {
        this.dropped += slot.n - slot.capacity;
        while (slot.capacity < slot.n) this._grow(slot);
        this.dirty = true;                          // filled in the next pass, below
        slot.n = 0;
      }
      const { mesh } = slot;
      mesh.count = slot.n;
      mesh.visible = slot.n > 0;
      if (!slot.n) continue;
      // What the buffers of the GPU have already is not sent again.
      if (slot.moved) send(mesh.instanceMatrix, slot.n * 16);
      if (slot.dyed) send(mesh.geometry.attributes.aProp.data, slot.n * LOOK);
      slot.moved = slot.dyed = false;
    }
    if (this.dirty) this.update(camera, live);
  }

  /** Fill the pools: all of them, or those of the restless models. */
  _select(camera, live, all) {
    const e = camera.matrixWorld.elements;
    const [ex, ey, ez] = [e[12], e[13], e[14]];
    const n = frustum(camera);
    for (const slot of all ? this.slots : this.restless) slot.n = 0;
    for (const block of this.blocks) {
      if (!all && !block.restless) continue;
      const { rect } = block;
      const gap = rectDistance(ex, ez, rect.x0, rect.z0, rect.x1, rect.z1);
      if (gap > block.reach || boxOutside(block, n)) continue;
      for (let k = 0; k < block.lists.length; k++) {
        const { model, still: stands, n: count, data } = block.lists[k];
        if (stands && !all) continue;
        const m = MODELS[model];
        const nearTo = m.nearTo * this.knobs.near;
        const farTo = stands ? nearTo : m.farTo * this.knobs.far;
        if (gap > farTo) continue;
        this._choose(this.pools[model], m, data, count, ex, ey, ez, n, nearTo, farTo, live);
      }
    }
  }

  _choose(pool, m, data, count, ex, ey, ez, np, nearTo, farTo, live) {
    const near2 = nearTo * nearTo;
    const far2 = farTo * farTo;
    for (let i = 0, o = 0; i < count; i++, o += STRIDE) {
      const x = data[o];
      const z = data[o + 2];
      const dx = x - ex;
      const dz = z - ez;
      const d2 = dx * dx + dz * dz;
      if (d2 > far2) continue;
      const y = data[o + 1];
      const dy = y + m.middle - ey;
      if (d2 + dy * dy > far2) continue;
      let out = false;
      for (let k = 0; k < np && !out; k++) {
        const p = planes[k];
        out = p.x * x + p.y * (y + m.middle) + p.z * z + p.w < -m.radius;
      }
      if (out) continue;
      const slot = d2 + dy * dy < near2 ? pool.near : pool.far;
      if (!slot) continue;
      this._write(slot, m, data, o, d2 < 160000, live);
      if (pool.glass && slot === pool.near) this._write(pool.glass, m, data, o, d2 < 160000, live);
    }
  }

  /** Thing `o` of the numbers of a block into the next place of a slot; `close`: within 400 m, where the water moves it. */
  _write(slot, m, data, o, close, live) {
    const i = slot.n++;
    if (i >= slot.capacity) return;
    const a = slot.mesh.instanceMatrix.array;
    const k = 16 * i;
    const x = data[o];
    const y = data[o + 1];
    const z = data[o + 2];
    const s = data[o + 3];
    const c = data[o + 4];
    // Heading h: rotation about y by −h.
    const afloat = m.float && live.water && close;
    if (afloat || a[k + 12] !== x || a[k + 13] !== y || a[k + 14] !== z || a[k + 10] !== c || a[k + 2] !== s || a[k + 1]) {
      slot.moved = true;
      a[k] = c;
      a[k + 1] = 0;
      a[k + 2] = s;
      a[k + 4] = 0;
      a[k + 5] = 1;
      a[k + 6] = 0;
      a[k + 8] = -s;
      a[k + 9] = 0;
      a[k + 10] = c;
      a[k + 12] = x;
      a[k + 13] = y;
      a[k + 14] = z;
      a[k + 15] = 1;
      a[k + 3] = a[k + 7] = a[k + 11] = 0;
    }
    let state = 0;
    if (m.lights) {
      state = live.bits(data[o + 11]);
      this.alive = true;
    }
    if (afloat) {
      this.alive = true;
      this._float(a, k, m, s, c, x, z, live.water);
    }
    const p = slot.mesh.geometry.attributes.aProp.data.array;
    const j = LOOK * i;
    if (p[j] === data[o + 5] && p[j + 1] === state && p[j + 2] === data[o + 6] && p[j + 3] === data[o + 7]
      && p[j + 4] === data[o + 8] && p[j + 5] === data[o + 9] && p[j + 6] === data[o + 10]) return;
    slot.dyed = true;
    p[j] = data[o + 5];
    p[j + 1] = state;
    p[j + 2] = data[o + 6];
    p[j + 3] = data[o + 7];
    p[j + 4] = data[o + 8];
    p[j + 5] = data[o + 9];
    p[j + 6] = data[o + 10];
  }

  /** Ride the water: height and tilt from three points of the hull. */
  _float(a, k, m, s, c, x, z, water) {
    const bow = water.drawnHeightAt(x + s * 2.8, z - c * 2.8);
    const left = water.drawnHeightAt(x - s * 2 - c * 1.1, z + c * 2 - s * 1.1);
    const right = water.drawnHeightAt(x - s * 2 + c * 1.1, z + c * 2 + s * 1.1);
    const pitch = Math.max(-0.2, Math.min(0.2, (bow - (left + right) / 2) / 4.8)) * 0.8;    // bow up
    const roll = Math.max(-0.2, Math.min(0.2, (right - left) / 2.2)) * 0.8;                 // right side up
    // Columns: right, up, back; small angles.
    const [rx, rz] = [c, s];
    const [fx, fz] = [s, -c];
    a[k + 1] = roll;
    a[k + 4] = -(rx * roll + fx * pitch);
    a[k + 6] = -(rz * roll + fz * pitch);
    a[k + 9] = -pitch;
    a[k + 13] = (bow + left + right) / 3;
  }

  /** What the batch of standing things shows for the camera of the last `update`, by model: the sum its vertex shader does. */
  _standing(models) {
    const e = this.camera.matrixWorld.elements;
    const [ex, ey, ez] = [e[12], e[13], e[14]];
    const np = frustum(this.camera);
    let all = 0;
    for (const { lists } of this.blocks) {
      for (const { model, still: stands, n, data } of lists) {
        if (!stands) continue;
        const m = MODELS[model];
        for (let i = 0; i < n; i++) {
          const [x, y, z] = [data[i * STRIDE], data[i * STRIDE + 1] + m.middle, data[i * STRIDE + 2]];
          const d = Math.hypot(x - ex, y - ey, z - ez);
          if (d < m.nearTo * this.knobs.near || d > m.farTo * this.knobs.far) continue;
          let out = false;
          for (let k = 0; k < np && !out; k++) out = planes[k].x * x + planes[k].y * y + planes[k].z * z + planes[k].w < -m.radius;
          if (out) continue;
          models[model] = (models[model] || 0) + 1;
          all++;
        }
      }
    }
    return all;
  }

  count() {
    const models = {};
    let triangles = 0;
    let calls = 0;
    let drawn = this.camera ? this._standing(models) : 0;
    for (const name of MODEL_NAMES) {
      const p = this.pools[name];
      for (const slot of [p.near, p.far, p.glass]) {
        if (!slot || !slot.n) continue;
        calls++;
        triangles += slot.n * slot.triangles;
        drawn += slot.n;
        if (slot !== p.glass) models[name] = (models[name] || 0) + slot.n;
      }
    }
    let stored = 0;
    for (const b of this.blocks) stored += b.count;
    return { stored, drawn, models, calls, triangles, grown: this.grown };
  }

  dispose() {
    for (const p of Object.values(this.pools)) {
      for (const slot of [p.near, p.far, p.glass]) {
        if (!slot) continue;
        this.root.remove(slot.mesh);
        slot.mesh.geometry.dispose();
        slot.mesh.dispose();
      }
    }
    this.pools = {};
    this.blocks.clear();
  }
}

/** Boxes that stand for prop shadows, into a `shadow` writer. */
export function castProp(w, model, x, y, z, heading) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  const boxes = MODELS[model].shadow;
  for (let b = 0; b < boxes.length; b++) {
    const [bx, by, bz, sx, sy, sz] = boxes[b];
    const v = w.n;                                  // corners 0 to 3 round the foot, 4 to 7 round the top
    for (let k = 0; k < 8; k++) {
      const lx = bx + ((((k + 1) & 2) ? 1 : -1) * sx) / 2;
      const lz = bz + ((k & 2 ? 1 : -1) * sz) / 2;
      SPOT[0] = x + c * lx - s * lz;
      SPOT[1] = y + by + ((k > 3 ? 1 : -1) * sy) / 2;
      SPOT[2] = z + s * lx + c * lz;
      w.bare(SPOT);
    }
    // Slender things need two crossing blades, not a box.
    if (sx < 0.3 && sz < 0.3) {
      shadowQuad(w, v, 0, 2, 6, 4);
      shadowQuad(w, v, 1, 3, 7, 5);
      continue;
    }
    if (sy > OWN_SHADOW) {
      shadowQuad(w, v, 0, 1, 5, 4);
      shadowQuad(w, v, 1, 2, 6, 5);
      shadowQuad(w, v, 2, 3, 7, 6);
      shadowQuad(w, v, 3, 0, 4, 7);
    }
    shadowQuad(w, v, 4, 5, 6, 7);
  }
}
const SPOT = [0.5, 0.5, 0.5];
const shadowQuad = (w, v, a, b, d, e) => w.indices.push(v + a, v + b, v + d, v + a, v + d, v + e);

export { lampTint };

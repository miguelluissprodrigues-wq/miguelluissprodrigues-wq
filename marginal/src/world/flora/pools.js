/** Instanced meshes of the flora. All carry `iA` and `iB` (`scatter.js`); positions are world metres. */
import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
} from 'three';
import { SlotAllocator } from './slots.js';

/** Metres and repeats that the packed attributes `aCard` and `uv` of a plant can span. */
export const CARD_RANGE = 8;
export const UV_RANGE = 32;

/** Shared vertex data of `source` with instance attributes of its own. */
function instanced(source, capacity) {
  const g = new InstancedBufferGeometry();
  for (const name in source.attributes) g.setAttribute(name, source.attributes[name]);
  g.setIndex(source.index);
  for (const name of ['iA', 'iB']) {
    g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(4 * Math.max(1, capacity)), 4).setUsage(DynamicDrawUsage));
  }
  g.instanceCount = 0;
  return g;
}

function meshOf(name, geometry, material, receive) {
  const m = new Mesh(geometry, material);
  m.name = name;
  m.frustumCulled = false;                         // instances surround the camera
  m.matrixAutoUpdate = false;
  m.castShadow = false;
  m.receiveShadow = receive;
  m.visible = false;
  return m;
}

/** Instances that stay for as long as their quadrant does: blocks own ranges of slots. */
export class BlockPool {
  constructor(name, source, material, capacity, { receive = false } = {}) {
    this.slots = new SlotAllocator(capacity);
    this.geometry = instanced(source, capacity);
    this.mesh = meshOf(name, this.geometry, material, receive);
  }

  /** @returns {{ start: number, count: number }} handle for `remove` */
  add(block) {
    const range = this.slots.alloc(block.n);
    if (range.count) {
      this._write('iA', block.a.subarray(0, 4 * range.count), range);
      this._write('iB', block.b.subarray(0, 4 * range.count), range);
    }
    this._count();
    return range;
  }

  /** Change component 3 of iB (the mode) of a range. */
  setMode(range, mode) {
    if (!range.count) return;
    const { array } = this.geometry.attributes.iB;
    for (let i = range.start; i < range.start + range.count; i++) array[4 * i + 3] = mode;
    this._mark('iB', range);
  }

  remove(range) {
    if (!range.count) return;
    this.geometry.attributes.iA.array.fill(0, 4 * range.start, 4 * (range.start + range.count));
    this._mark('iA', range);                       // scale 0: draws nothing
    this.slots.release(range);
    this._count();
  }

  _write(name, values, range) {
    this.geometry.attributes[name].array.set(values, 4 * range.start);
    this._mark(name, range);
  }

  _mark(name, { start, count }) {
    const a = this.geometry.attributes[name];
    a.addUpdateRange(4 * start, 4 * count);
    a.needsUpdate = true;
  }

  _count() {
    this.geometry.instanceCount = this.slots.top;
    this.mesh.visible = this.slots.used > 0;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
  }
}

/** One of several kinds of blocks in the same `BlockPool`, counted by itself: one draw call for all of them. */
export class PoolShare {
  constructor(pool) {
    this.pool = pool;
    /** Of this kind alone, but for the capacity, which all share. */
    this.slots = { used: 0, dropped: 0, capacity: pool.slots.capacity };
  }

  add(block) {
    const range = this.pool.add(block);
    this.slots.used += range.count;
    this.slots.dropped += block.n - range.count;
    return range;
  }

  setMode(range, mode) {
    this.pool.setMode(range, mode);
  }

  remove(range) {
    this.pool.remove(range);
    this.slots.used -= range.count;
  }
}

/** Instances written anew whenever the camera moves. */
export class StreamPool {
  constructor(name, source, material, capacity, { receive = true } = {}) {
    this.capacity = capacity;
    this.geometry = instanced(source, capacity);
    this.mesh = meshOf(name, this.geometry, material, receive);
    this.a = this.geometry.attributes.iA.array;
    this.b = this.geometry.attributes.iB.array;
    this.n = 0;
    this.range = { start: 0, count: 0 };           // of both attributes, written every frame
  }

  begin() {
    this.n = 0;
  }

  /** Copy instance i of a block, with `last` in place of its mode; false when full. */
  push(block, i, last = block.b[4 * i + 3]) {
    if (this.n >= this.capacity) return false;
    const o = 4 * this.n++;
    const k = 4 * i;
    const { a, b } = this;
    a[o] = block.a[k]; a[o + 1] = block.a[k + 1]; a[o + 2] = block.a[k + 2]; a[o + 3] = block.a[k + 3];
    b[o] = block.b[k]; b[o + 1] = block.b[k + 1]; b[o + 2] = block.b[k + 2]; b[o + 3] = last;
    return true;
  }

  /** @param {boolean} [show] false: only `instanceCount` of the shadow pass uses the data */
  end(show = true) {
    if (this.n) {
      const { iA, iB } = this.geometry.attributes;
      this.range.count = 4 * this.n;
      iA.clearUpdateRanges();
      iB.clearUpdateRanges();
      iA.updateRanges.push(this.range);
      iB.updateRanges.push(this.range);
      iA.needsUpdate = true;
      iB.needsUpdate = true;
    }
    this.geometry.instanceCount = show ? this.n : 0;
    this.mesh.visible = this.n > 0;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
  }
}

/**
 * Buffer geometry of a generated plant, 40 bytes a vertex: position; normal (bytes); uv / UV_RANGE; aMeta = cell, flutter,
 * shade, turn; aC1, aC2 = square roots of the colours, aC2.w = `kind` of `mergePlants`; aCard = way to the point the card shrinks to / CARD_RANGE.
 */
export function plantGeometry(p) {
  const n = p.cell.length;
  const normal = new Int8Array(4 * n);
  const uv = new Uint16Array(2 * n);
  const meta = new Uint8Array(4 * n);
  const c1 = new Uint8Array(4 * n);
  const c2 = new Uint8Array(4 * n);
  const card = new Int16Array(4 * n);
  const byte = (v) => Math.round(255 * Math.min(1, Math.max(0, v)));
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      normal[4 * i + k] = Math.round(127 * p.normal[3 * i + k]);
      c1[4 * i + k] = byte(Math.sqrt(p.c1[4 * i + k]));
      c2[4 * i + k] = byte(Math.sqrt(p.c2[4 * i + k]));
      card[4 * i + k] = Math.round((32767 * Math.max(-CARD_RANGE, Math.min(CARD_RANGE, p.card[4 * i + k] - p.position[3 * i + k]))) / CARD_RANGE);
    }
    for (let k = 0; k < 2; k++) uv[2 * i + k] = Math.round((65535 * Math.min(UV_RANGE, Math.max(0, p.uv[2 * i + k]))) / UV_RANGE);
    if (p.kind) c2[4 * i + 3] = p.kind[i];
    const flutter = p.c2[4 * i + 3];
    meta[4 * i] = p.cell[i];
    meta[4 * i + 1] = flutter > 0 || p.leafy[i] ? Math.max(1, byte(flutter)) : 0;
    meta[4 * i + 2] = byte(p.c1[4 * i + 3]);
    meta[4 * i + 3] = byte(p.card[4 * i + 3]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(p.position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 4, true));
  g.setAttribute('uv', new BufferAttribute(uv, 2, true));
  g.setAttribute('aMeta', new BufferAttribute(meta, 4, true));
  g.setAttribute('aC1', new BufferAttribute(c1, 4, true));
  g.setAttribute('aC2', new BufferAttribute(c2, 4, true));
  g.setAttribute('aCard', new BufferAttribute(card, 4, true));
  g.setIndex(new BufferAttribute(p.index, 1));
  return g;
}

function simple(position, uv, index, extra = {}) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  for (const name in extra) g.setAttribute(name, new BufferAttribute(new Float32Array(extra[name]), 1));
  g.setIndex(index);
  return g;
}

/** Card of an impostor: corners −1…1 and a row at 0 between them, which the shader puts where the stem ends. */
export function impostorGeometry() {
  return simple([-1, -1, 0, 1, -1, 0, -1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], [0, 0, 1, 0, 0, 0.5, 1, 0.5, 0, 1, 1, 1], [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
}

/** Tuft of grass: `blades` blades of three triangles; position = side, share of the height, 0; aBlade = x, z, compass, height. */
export function grassGeometry(blades = 8) {
  const p = []; const uv = []; const blade = []; const index = [];
  for (let k = 0; k < blades; k++) {
    const a = k * 2.399963;
    const d = Math.sqrt((k + 0.3) / blades);
    const o = p.length / 3;
    for (const [x, y] of [[-1, 0], [1, 0], [-1, 0.55], [1, 0.55], [0, 1]]) {
      p.push(x, y, 0);
      uv.push(0, 0);
      blade.push(Math.cos(a) * d, Math.sin(a) * d, a * 1.7 + 0.4 * k, 0.62 + 0.38 * ((k * 0.618034) % 1));
    }
    index.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4);
  }
  const g = simple(p, uv, index);
  g.setAttribute('aBlade', new BufferAttribute(new Float32Array(blade), 4));
  return g;
}

/** One quad, corners −1…1. */
export function quadGeometry() {
  return simple([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3]);
}

/** Three upright quads: x −1…1, y 0…1, z = number of the quad. */
export function tuftGeometry(quads = 3) {
  const p = []; const uv = []; const index = [];
  for (let k = 0; k < quads; k++) {
    p.push(-1, 0, k, 1, 0, k, 1, 1, k, -1, 1, k);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    index.push(4 * k, 4 * k + 1, 4 * k + 2, 4 * k, 4 * k + 2, 4 * k + 3);
  }
  return simple(p, uv, index);
}

/** Shadow proxy: a three-sided trunk (part 0) and a crown of one level and three upright cards (part 1). */
export function casterGeometry() {
  const p = []; const uv = []; const index = []; const aPart = [];
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * Math.PI * 2;
    p.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 1, Math.sin(a));
    uv.push(s / 3, 0, s / 3, 1);
    aPart.push(0, 0);
    const t = (s + 1) % 3;
    index.push(2 * s, 2 * s + 1, 2 * t, 2 * s + 1, 2 * t + 1, 2 * t);
  }
  const card = (corners) => {
    const o = p.length / 3;
    for (const c of corners) p.push(...c);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    aPart.push(1, 1, 1, 1);
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  card([[-1, 0.1, -1], [1, 0.1, -1], [1, 0.1, 1], [-1, 0.1, 1]]);
  for (let k = 0; k < 3; k++) {
    const c = Math.cos((k * Math.PI) / 3);
    const s = Math.sin((k * Math.PI) / 3);
    card([[-c, -1, -s], [c, -1, s], [c, 1, s], [-c, 1, -s]]);
  }
  return simple(p, uv, index, { aPart });
}

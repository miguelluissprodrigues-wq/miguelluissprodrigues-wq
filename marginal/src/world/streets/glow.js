/**
 * The light of the lamps outside the LOD0 ring and the glow of all of them: instances in fixed slots that tiles own,
 * and a cloud of points for the streets beyond the streamed ring.
 */
import {
  BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, NearestFilter, Points,
  RedFormat, Sphere, Vector3,
} from 'three';
import { hash32 } from '../data/hashes.js';
import { SlotAllocator } from '../flora/slots.js';
import { lampTint } from './lamps.js';
import { frustum, planes } from './props.js';
import { pacer } from './writer.js';

const NONE = 99;                                    // seed of a slot without a lamp
const POOL = 26;                                    // a flat pool reaches this far from the head of its lamp
const WIDE = new Sphere(new Vector3(), 1e6);

/**
 * Tiles own ranges in `lamp` and `more`; each frame at night the lamps in view are copied into the instances of the two
 * meshes, so that nothing out of sight is drawn.
 */
export class Glow {
  /** @param {{ value: import('three').Vector4 }} reach `uStrReach`: flat pools from x to w, glow up to w */
  constructor(root, { glow, farPool }, capacity, reach) {
    this.slots = new SlotAllocator(capacity);
    this.reach = reach;
    this.lamp = new Float32Array(4 * capacity);     // head and seed
    this.more = new Float32Array(4 * capacity);     // foot, slopes, tint × 255
    this.last = new Float64Array(8);
    this.dirty = true;
    const make = (material, name, order) => {
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const both = new InstancedInterleavedBuffer(new Float32Array(8 * capacity), 8).setUsage(DynamicDrawUsage);
      g.setAttribute('iLamp', new InterleavedBufferAttribute(both, 4, 0));
      g.setAttribute('iMore', new InterleavedBufferAttribute(both, 4, 4));
      g.instanceCount = 0;
      g.boundingSphere = WIDE;
      const m = new Mesh(g, material);
      m.name = name;
      m.frustumCulled = false;
      m.renderOrder = order;
      m.visible = false;
      root.add(m);
      return m;
    };
    this.pools = make(farPool, 'streets.farPool', 12);
    this.glow = make(glow, 'streets.glow', 41);
  }

  /** Lamps of one tile. @returns {object} handle for `remove` */
  add(world, lamps) {
    const range = this.slots.alloc(lamps.length);
    for (let i = 0; i < range.count; i++) {
      const l = lamps[i];
      const k = 4 * (range.start + i);
      const h = (dx, dz) => world.heightAt(l.x + dx, l.z + dz);
      this.lamp.set([l.x, l.y, l.z, l.seed], k);
      this.more.set(l.deck ? [l.foot, 0, 0, l.tint * 255]
        : [h(0, 0), (h(6, 0) - h(-6, 0)) / 12, -(h(0, 6) - h(0, -6)) / 12, l.tint * 255], k);
    }
    this.dirty = true;
    return range;
  }

  remove(range) {
    if (!range || !range.count) return;
    for (let i = 0; i < range.count; i++) this.lamp[4 * (range.start + i) + 3] = NONE;
    this.slots.release(range);
    this.dirty = true;
  }

  /** Before the render: nothing is drawn by day. */
  update(night, camera) {
    if (!(night > 0.05 && this.slots.used > 0)) {
      this.glow.visible = this.pools.visible = false;
      this.dirty = true;
      return;
    }
    const e = camera.matrixWorld.elements;
    const { last } = this;
    let moved = this.dirty;
    for (let k = 0; k < 8; k++) {
      const v = k < 3 ? e[12 + k] : k < 6 ? e[5 + k] : k === 6 ? camera.fov : camera.aspect;
      if (Math.abs(v - last[k]) <= 1e-5) continue;
      moved = true;
      last[k] = v;
    }
    if (!moved) return;
    this.dirty = false;
    const n = frustum(camera);
    const { lamp, more } = this;
    const near = this.reach.value.x;
    const far = this.reach.value.w;
    let glows = 0;
    let pools = 0;
    const glowing = this.glow.geometry.attributes.iLamp.data;
    const lying = this.pools.geometry.attributes.iLamp.data;
    for (let k = 0; k < 4 * this.slots.top; k += 4) {
      if (lamp[k + 3] === NONE) continue;
      const x = lamp[k];
      const y = lamp[k + 1];
      const z = lamp[k + 2];
      const d = Math.sqrt((x - e[12]) * (x - e[12]) + (z - e[14]) * (z - e[14]));
      if (d > far) continue;
      let gap = Infinity;                           // to the nearest side of the frustum, negative outside
      for (let i = 0; i < n; i++) gap = Math.min(gap, planes[i].x * x + planes[i].y * y + planes[i].z * z + planes[i].w);
      if (gap > -2 - 0.01 * d) put(glowing.array, 8 * glows++, lamp, more, k);
      if (gap > -POOL && d > near) put(lying.array, 8 * pools++, lamp, more, k);
    }
    show(this.glow, glowing, glows);
    show(this.pools, lying, pools);
  }

  dispose() {
    for (const m of [this.glow, this.pools]) {
      m.removeFromParent();
      m.geometry.dispose();
    }
  }
}

function put(to, i, lamp, more, k) {
  for (let c = 0; c < 4; c++) {
    to[i + c] = lamp[k + c];
    to[i + 4 + c] = more[k + c];
  }
}

function show(mesh, buffer, count) {
  mesh.geometry.instanceCount = count;
  mesh.visible = count > 0;
  if (!count) return;
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(0, 8 * count);
  buffer.needsUpdate = true;
}

const LIT = { motorway: 50, primary: 30, secondary: 30, tertiary: 30, unclassified: 40, residential: 42, livingStreet: 40 };

/**
 * Lamps of the streets of the whole world as points: `{ position, look }`, look = seed, tint, tile ix, tile iz. The data has
 * them only in the tiles, so they follow the roads by the rule the data was made with. Generator.
 * @param {number} rank worst road rank that is drawn
 */
export function* farLamps(world, rank) {
  const { roads, classes } = world;
  const { edges } = roads;
  const position = [];
  const look = [];
  const due = pacer();
  const p = [0, 0, 0];
  const skip = roads.flagMask('unpaved', 'private', 'tunnel', 'circuit');
  for (let e = 0; e < edges.count; e++) {
    const cls = classes.roadClass[edges.cls[e]];
    const gap = LIT[cls.name];
    if (!gap || cls.rank > rank || edges.flags[e] & skip) continue;
    const n = Math.floor(edges.length[e] / gap + (hash32(e, 3) % 100) / 100);
    if (!n) continue;
    roads.pointAlong(e, edges.length[e] / 2, p);
    const tint = Math.round(lampTint(world, p[0], p[1]) * 255);
    for (let k = 0; k < n; k++) {
      const s = ((k + 0.5) / n) * edges.length[e];
      roads.pointAlong(e, s, p, (edges.width[e] / 2 - 0.5) * (k % 2 ? 1 : -1));
      const t = world.tileAt(p[0], p[1]);
      position.push(p[0], roads.heightAlong(e, s) + 7.8, p[1]);
      look.push(hash32(e, k) & 255, tint, t.ix, t.iz);
    }
    if (due()) yield;
  }
  return { position: Float32Array.from(position), look: Uint8Array.from(look) };
}

/** The points, and the mask that hides those of a tile whose own lamps are in. */
export class FarLamps {
  constructor(world) {
    this.data = new Uint8Array(world.tilesX * world.tilesZ);
    this.width = world.tilesX;
    this.mask = new DataTexture(this.data, world.tilesX, world.tilesZ, RedFormat);
    this.mask.minFilter = this.mask.magFilter = NearestFilter;
    this.mask.unpackAlignment = 1;
    this.mask.needsUpdate = true;
    this.points = null;
  }

  set(ix, iz, on) {
    this.data[iz * this.width + ix] = on ? 255 : 0;
    this.mask.needsUpdate = true;
  }

  fill(root, material, { position, look }) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('aFar', new BufferAttribute(look, 4));
    g.boundingSphere = WIDE;
    this.points = new Points(g, material);
    this.points.name = 'streets.farLamps';
    this.points.frustumCulled = false;
    this.points.renderOrder = 40;
    this.points.visible = false;
    root.add(this.points);
  }

  update(night) {
    if (this.points) this.points.visible = night > 0.05;
  }

  dispose() {
    this.mask.dispose();
    if (!this.points) return;
    this.points.removeFromParent();
    this.points.geometry.dispose();
  }
}

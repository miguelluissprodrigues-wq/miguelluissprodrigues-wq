/**
 * Instanced meshes of the flora. All carry `iA` and `iB` (`scatter.js`), side by side in one buffer: a pool that has changed is sent in one call.
 * Positions are world metres.
 */
import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh,
} from 'three';

/** Metres and repeats that the packed attributes `aCard` and `uv` of a plant can span. */
export const CARD_RANGE = 8;
export const UV_RANGE = 32;

/** Shared vertex data of `source` with instance attributes of its own. */
function instanced(source, capacity) {
  const g = new InstancedBufferGeometry();
  for (const name in source.attributes) g.setAttribute(name, source.attributes[name]);
  g.setIndex(source.index);
  const both = new InstancedInterleavedBuffer(new Float32Array(8 * Math.max(1, capacity)), 8).setUsage(DynamicDrawUsage);
  g.setAttribute('iA', new InterleavedBufferAttribute(both, 4, 0));
  g.setAttribute('iB', new InterleavedBufferAttribute(both, 4, 4));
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
  return m;
}

/**
 * Instances written anew whenever the camera moves. Until it has been drawn once, a pool with nothing in it draws one instance of size 0:
 * core draws two frames behind the loading screen, and so every program is compiled and every buffer uploaded there, not at first sight.
 */
export class StreamPool {
  constructor(name, source, material, capacity, { receive = true } = {}) {
    this.capacity = capacity;
    this.geometry = instanced(source, capacity);
    this.mesh = meshOf(name, this.geometry, material, receive);
    this.buffer = this.geometry.attributes.iA.data;
    /** Eight numbers an instance: iA, iB. */
    this.data = this.buffer.array;
    this.n = 0;
    /** Something has been written that the GPU has not got: while a view stands still its pools are not sent again. */
    this.fresh = true;
    this.range = { start: 0, count: 0 };
    /** Set by the owner: the shadow pass sets `instanceCount` for itself. */
    this.shadowOnly = false;
    this.mesh.onAfterRender = () => { this.cold = false; };
    this.warm();
  }

  /** Draw something, if only one instance of size 0, in the next frame. */
  warm(on = true) {
    this.cold = on;
    if (on && !this.n) this._still();
    if (!this.n) this.geometry.instanceCount = on && !this.shadowOnly ? 1 : 0;
    this.mesh.visible = on || this.n > 0;
  }

  /** Size 0 for the first instance. */
  _still() {
    if (this.data[3] === 0) return;
    this.data[3] = 0;
    this.fresh = true;
  }

  begin() {
    this.n = 0;
  }

  /** Copy instance i of a block, with `last` in place of its mode; false when full. */
  push(block, i, last = block.b[4 * i + 3]) {
    if (this.n >= this.capacity) return false;
    const o = 8 * this.n++;
    const k = 4 * i;
    const { data: d } = this;
    const { a, b } = block;
    const old = d[o + 7];
    d[o + 7] = last;
    // The same plant in the same place of the list as before: only its share in the cross-fade can have changed.
    if (d[o] === a[k] && d[o + 2] === a[k + 2] && d[o + 1] === a[k + 1] && d[o + 3] === a[k + 3]
      && d[o + 4] === b[k] && d[o + 5] === b[k + 1] && d[o + 6] === b[k + 2] && d[o + 7] === old) return true;
    this.fresh = true;
    d[o] = a[k]; d[o + 1] = a[k + 1]; d[o + 2] = a[k + 2]; d[o + 3] = a[k + 3];
    d[o + 4] = b[k]; d[o + 5] = b[k + 1]; d[o + 6] = b[k + 2];
    return true;
  }

  /** Append instances `from`…`from + count` of two lists of four numbers; `mode` in place of the last number unless NaN. The owner sets `fresh`. */
  copy(a, b, from, count, mode = NaN) {
    const { data: d } = this;
    let o = 8 * this.n;
    const own = Number.isNaN(mode);
    for (let i = 4 * from, end = i + 4 * count; i < end; i += 4, o += 8) {
      d[o] = a[i]; d[o + 1] = a[i + 1]; d[o + 2] = a[i + 2]; d[o + 3] = a[i + 3];
      d[o + 4] = b[i]; d[o + 5] = b[i + 1]; d[o + 6] = b[i + 2]; d[o + 7] = own ? b[i + 3] : mode;
    }
    this.n += count;
  }

  /** @param {boolean} [show] false: only the shadow pass uses the data and sets `instanceCount` itself */
  end(show = true) {
    if (this.n && this.fresh) {
      this.fresh = false;
      this.range.count = 8 * this.n;
      this.buffer.clearUpdateRanges();
      this.buffer.updateRanges.push(this.range);
      this.buffer.needsUpdate = true;
    }
    if (!this.n && this.cold) this._still();
    this.geometry.instanceCount = show ? this.n || (this.cold ? 1 : 0) : 0;
    this.mesh.visible = this.n > 0 || this.cold;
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

/** Card of an impostor: the crown above, the stem below it, corners −1…1; y = 0 where the shader lets the stem end, z = 1 on the stem, which it makes as narrow as that is. */
export function impostorGeometry() {
  return simple([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 0, 1, -1, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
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

/**
 * Plants drawn as pictures (impostors and clumps): thousands stand around the camera, a fifth of them in view. The blocks of the
 * tiles are kept in cells; whenever the view has changed, the cells in it are put together anew, the near ones first, so that
 * what stands behind is hidden before it is shaded. Nothing is allocated for that.
 */
import { StreamPool } from './pools.js';
import { MODE } from './scatter.js';

/** Metres of movement, and cosine of the turn, after which the cells are chosen anew; the choice has that much to spare. */
const MOVE = 1.5;
const TURN = Math.cos((1.5 * Math.PI) / 180);
const SPARE = { metres: 3, share: 0.05 };
const RINGS = 420;                                  // of 30 m each, for the order

/** Numbers 0…n−1 sorted into rings by distance, for reading from near to far. Grows, never shrinks. */
export class Rings {
  constructor(rings, width) {
    this.width = width;
    this.head = new Int32Array(rings).fill(-1);
    this.next = new Int32Array(256);
    this.n = 0;
  }

  clear() {
    this.head.fill(-1);
    this.n = 0;
  }

  /** @returns {number} the number given to this entry */
  add(d) {
    if (this.n === this.next.length) {
      const more = new Int32Array(2 * this.n);
      more.set(this.next);
      this.next = more;
    }
    const k = Math.min(this.head.length - 1, Math.floor(d / this.width));
    this.next[this.n] = this.head[k];
    this.head[k] = this.n;
    return this.n++;
  }
}

/**
 * Puts the instances of a block in the order of square cells and adds what is needed to choose them:
 * `cells` = { n, start: Int32Array, ball: Float32Array x, y, z, radius of each, tile: Int32Array | null }.
 * @param {Block} block frozen (`done`) @param {number} side metres
 * @param {number} reach metres a plant may stand out from its foot
 * @param {(x: number, z: number) => number} [tileAt] with it every cell is told which tile it lies in; cells must then fit into tiles
 */
export function intoCells(block, side, reach, tileAt = null) {
  const { n, a, b, x0, z0 } = block;
  const w = Math.max(1, Math.ceil((block.x1 - x0) / side));
  const h = Math.max(1, Math.ceil((block.z1 - z0) / side));
  const count = new Int32Array(w * h);
  const of = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const cx = Math.min(w - 1, Math.max(0, Math.floor((a[4 * i] - x0) / side)));
    const cz = Math.min(h - 1, Math.max(0, Math.floor((a[4 * i + 2] - z0) / side)));
    of[i] = cx + cz * w;
    count[of[i]]++;
  }
  let used = 0;
  const id = new Int32Array(w * h).fill(-1);
  for (let k = 0; k < w * h; k++) if (count[k]) id[k] = used++;
  const start = new Int32Array(used + 1);
  for (let k = 0; k < w * h; k++) if (count[k]) start[id[k] + 1] = count[k];
  for (let c = 0; c < used; c++) start[c + 1] += start[c];
  const box = new Float64Array(6 * used);
  for (let c = 0; c < used; c++) box.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], 6 * c);
  const fill = start.slice(0, used);
  const a2 = new Float32Array(4 * n);
  const b2 = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) {
    const c = id[of[i]];
    const o = 4 * fill[c]++;
    for (let k = 0; k < 4; k++) {
      a2[o + k] = a[4 * i + k];
      b2[o + k] = b[4 * i + k];
    }
    for (let k = 0; k < 3; k++) {
      box[6 * c + k] = Math.min(box[6 * c + k], a[4 * i + k]);
      box[6 * c + 3 + k] = Math.max(box[6 * c + 3 + k], a[4 * i + k]);
    }
  }
  const ball = new Float32Array(4 * used);
  const tile = tileAt ? new Int32Array(used) : null;
  for (let c = 0; c < used; c++) {
    const o = 6 * c;
    for (let k = 0; k < 3; k++) ball[4 * c + k] = (box[o + k] + box[o + 3 + k]) / 2;
    ball[4 * c + 3] = Math.hypot(box[o + 3] - box[o], box[o + 4] - box[o + 1], box[o + 5] - box[o + 2]) / 2 + reach;
    if (tile) tile[c] = tileAt(a2[4 * start[c]], a2[4 * start[c] + 2]);
  }
  Object.assign(block, { a: a2, b: b2, cells: { n: used, start, ball, tile } });
  return block;
}

/** One mesh of pictures and the blocks it shows. */
export class PictureField {
  /** @param {number} capacity most pictures in view at once @param {object} o `receive`: shadows; `order`: renderOrder */
  constructor(name, geometry, material, capacity, { receive = false, order = 0 } = {}) {
    this.pool = new StreamPool(name, geometry, material, capacity, { receive });
    this.pool.mesh.renderOrder = order;
    this.mesh = this.pool.mesh;
    this.capacity = capacity;
    this.blocks = [];
    this.mesh.userData.blocks = this.blocks;         // for tests: all that is kept, in view or not
    /** Tiles whose far pictures are hidden, by index: set by the owner, then `dirty`. */
    this.hidden = null;
    this.used = 0;
    this.dropped = 0;
    this.dirty = true;
    this.seen = { x: NaN, y: 0, z: 0, fx: 0, fy: 0, fz: 0, px: 0, py: 0, near: 0 };
    this.rings = new Rings(RINGS, 30);
    this.who = [];
    this.cell = new Int32Array(256);
  }

  /** Show a block that has been through `intoCells`. @returns {{ block, count: number, mode: number, live: boolean }} for `setMode` and `remove` */
  add(block) {
    const one = { block, count: block.n, mode: block.n ? block.b[3] : 0, live: true };
    this.blocks.push(one);
    this.used += block.n;
    this.dirty = true;
    return one;
  }

  /** The mode (component 3 of iB, `MODE`) of all pictures of a block. */
  setMode(one, mode) {
    one.mode = mode;
    this.dirty = true;
  }

  remove(one) {
    if (!one.live) throw new RangeError('flora: a block of pictures is removed twice');
    one.live = false;
    this.blocks.splice(this.blocks.indexOf(one), 1);
    this.used -= one.count;
    this.dirty = true;
  }

  /** Has the view left what the last choice has to spare? */
  _moved({ position: p, matrixWorld: { elements: m }, projectionMatrix: { elements: q } }, near) {
    const s = this.seen;
    if (!this.dirty && Math.abs(p.x - s.x) + Math.abs(p.y - s.y) + Math.abs(p.z - s.z) < MOVE && m[8] * s.fx + m[9] * s.fy + m[10] * s.fz > TURN
      && Math.abs(q[0] / s.px - 1) < 0.01 && Math.abs(q[5] / s.py - 1) < 0.01 && near > s.near - 2) return false;
    s.x = p.x; s.y = p.y; s.z = p.z;
    s.fx = m[8]; s.fy = m[9]; s.fz = m[10];
    s.px = q[0]; s.py = q[5];
    s.near = near;
    this.dirty = false;
    return true;
  }

  /**
   * @param {import('three').PerspectiveCamera} camera @param {import('three').Frustum} frustum of it
   * @param {{ x: number, y: number, z: number, w: number }} fade `uFade` @param {number} ring metres beyond which no single plant is drawn
   * @returns {boolean} whether the pictures were chosen anew
   */
  update(camera, frustum, fade, ring) {
    if (!this._moved(camera, fade.x)) return false;
    const { rings, pool } = this;
    rings.clear();
    this.who.length = 0;
    for (let k = 0; k < this.blocks.length; k++) this._choose(this.blocks[k], camera.position, frustum, fade, ring);
    pool.begin();
    pool.fresh = true;
    let dropped = 0;
    for (let r = 0; r < rings.head.length; r++) {
      for (let e = rings.head[r]; e >= 0; e = rings.next[e]) {
        const one = this.who[e];
        const { a, b, cells: { start } } = one.block;
        const c = this.cell[e];
        const from = 4 * start[c];
        const room = 4 * Math.min(start[c + 1] - start[c], pool.capacity - pool.n);
        dropped += start[c + 1] - start[c] - room / 4;
        const o = 4 * pool.n;
        const { mode } = one;
        for (let i = 0; i < room; i += 4) {
          pool.a[o + i] = a[from + i]; pool.a[o + i + 1] = a[from + i + 1]; pool.a[o + i + 2] = a[from + i + 2]; pool.a[o + i + 3] = a[from + i + 3];
          pool.b[o + i] = b[from + i]; pool.b[o + i + 1] = b[from + i + 1]; pool.b[o + i + 2] = b[from + i + 2]; pool.b[o + i + 3] = mode;
        }
        pool.n += room / 4;
      }
    }
    pool.end();
    this.dropped = dropped;
    return true;
  }

  _choose(one, { x, y, z }, { planes }, fade, ring) {
    const { cells } = one.block;
    const { ball, tile } = cells;
    const { mode } = one;
    // Between these distances a picture of this mode shows; the shader decides the same, one by one.
    const least = mode === MODE.PLACED || mode === MODE.WILD ? fade.x : mode === MODE.CLUMP ? fade.z : 0;
    const most = mode === MODE.PLACED ? ring : mode === MODE.WILD ? fade.w : Infinity;
    for (let c = 0; c < cells.n; c++) {
      if (tile && this.hidden && this.hidden[tile[c]]) continue;
      const bx = ball[4 * c]; const by = ball[4 * c + 1]; const bz = ball[4 * c + 2];
      const d = Math.sqrt((bx - x) ** 2 + (by - y) ** 2 + (bz - z) ** 2);
      const r = ball[4 * c + 3] + SPARE.metres;
      if (d + r < least || d - r > most) continue;
      const wide = r + SPARE.share * d;
      let inside = true;
      for (let k = 0; k < 4 && inside; k++) {
        const { normal, constant } = planes[k];
        inside = normal.x * bx + normal.y * by + normal.z * bz + constant > -wide;
      }
      if (!inside) continue;
      const e = this.rings.add(Math.max(0, d - ball[4 * c + 3]));
      if (e >= this.cell.length) {
        const more = new Int32Array(2 * this.cell.length);
        more.set(this.cell);
        this.cell = more;
      }
      this.cell[e] = c;
      this.who.push(one);
    }
  }

  dispose() {
    this.pool.dispose();
    this.blocks.length = 0;
  }
}

/** One of several kinds of blocks in the same field, counted by itself: one draw call for all of them. */
export class PictureShare {
  constructor(field) {
    this.field = field;
    this.used = 0;
  }

  add(block) {
    this.used += block.n;
    return this.field.add(block);
  }

  setMode(one, mode) {
    this.field.setMode(one, mode);
  }

  remove(one) {
    this.field.remove(one);
    this.used -= one.count;
  }
}

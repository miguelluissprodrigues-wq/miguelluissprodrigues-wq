/**
 * Growing packed vertex buffers. Two layouts: walls (36 bytes) and solids (28 bytes), and bare
 * positions for shadow casters. `take()` hands over the arrays with bounds and starts afresh. Writers are kept (`borrow`, `giveBack`):
 * the buffers of a tile, grown anew for every job, were a megabyte a frame at speed.
 */
import { IndexList } from '../data/indexlist.js';

const LAYOUTS = {
  wall: [
    ['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aUv', Int16Array, 2, false],
    ['aBay', Uint8Array, 4, false], ['aLook', Uint8Array, 4, false], ['aMore', Uint8Array, 4, false], ['aTint', Uint8Array, 4, true],
  ],
  solid: [
    ['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aUv', Int16Array, 2, false],
    ['aLook', Uint8Array, 4, false], ['aTint', Uint8Array, 4, true],
  ],
  shadow: [['position', Float32Array, 3, false]],
};

const clampCm = (v) => {
  const c = Math.round(v * 100);
  return c < -32768 ? -32768 : c > 32767 ? 32767 : c;
};

export class Writer {
  /** @param {'wall'|'solid'|'shadow'} layout */
  constructor(layout) {
    this.name = layout;
    this.layout = LAYOUTS[layout];
    this.capacity = 4096;
    this.n = 0;
    this.indices = new IndexList();
    /** Triangles from now on are small things that a distant shadow map can do without; they go to the end of the piece. */
    this.fine = false;
    this.last = new IndexList(1536);
    this.packed = null;                             // memory for the packed positions
    this.data = this.layout.map(([, Type, size]) => new Type(this.capacity * size));
    this.columns = Object.fromEntries(this.layout.map(([name], k) => [name, k]));
    this._name();
  }

  /** Empty and ready for the next job. */
  reset() {
    this.n = 0;
    this.fine = false;
    this.indices.clear();
    this.last.clear();
    return this;
  }

  /** The arrays by name: `vertex` is called some hundred thousand times a tile. */
  _name() {
    const of = (name) => this.data[this.layout.findIndex((l) => l[0] === name)] || null;
    this.position = of('position');
    this.normal = of('normal');
    this.uv = of('aUv');
    this.look = of('aLook');
    this.tint = of('aTint');
    this.bay = of('aBay');
    this.more = of('aMore');
  }

  _grow() {
    this.capacity *= 2;
    this.data = this.data.map((old) => {
      const next = new old.constructor(old.length * 2);
      next.set(old);
      return next;
    });
    this._name();
  }

  /** One vertex. `u`, `v` in metres; the byte columns are `[a, b, c, d]`. @returns {number} its index */
  vertex(x, y, z, normal, u, v, look, tint, bay, more) {
    if (this.n === this.capacity) this._grow();
    const { n, position } = this;
    position[3 * n] = x;
    position[3 * n + 1] = y;
    position[3 * n + 2] = z;
    if (this.normal) this._rest(u, v, normal, look, tint, bay, more);
    return this.n++;
  }

  _rest(u, v, normal, look, tint, bay, more) {
    const { n, normal: to } = this;
    const k = 4 * n;
    to[k] = Math.round(normal[0] * 127);
    to[k + 1] = Math.round(normal[1] * 127);
    to[k + 2] = Math.round(normal[2] * 127);
    this.uv[2 * n] = clampCm(u);
    this.uv[2 * n + 1] = clampCm(v);
    const { look: l, tint: t } = this;
    l[k] = look[0]; l[k + 1] = look[1]; l[k + 2] = look[2]; l[k + 3] = look[3];
    t[k] = tint[0]; t[k + 1] = tint[1]; t[k + 2] = tint[2]; t[k + 3] = tint[3];
    if (bay) {
      const { bay: b, more: m } = this;
      b[k] = bay[0]; b[k + 1] = bay[1]; b[k + 2] = bay[2]; b[k + 3] = bay[3];
      m[k] = more[0]; m[k + 1] = more[1]; m[k + 2] = more[2]; m[k + 3] = more[3];
    }
  }

  /**
   * `vertex` for whom calls it most: `p` = x, y, z, u, v in one list. Numbers with a fraction that are handed to a function one by one are each an
   * object for the garbage collector.
   */
  put(p, normal, look, tint, bay, more) {
    if (this.n === this.capacity) this._grow();
    const { n, position } = this;
    position[3 * n] = p[0];
    position[3 * n + 1] = p[1];
    position[3 * n + 2] = p[2];
    if (this.normal) this._rest(p[3], p[4], normal, look, tint, bay, more);
    return this.n++;
  }

  /** The corners of a convex polygon and its triangles: points, coordinates, and what they share. */
  poly(corners, normal, uvs, look, tint) {
    const n = corners.length;
    const v = this.n;
    while (v + n > this.capacity) this._grow();
    const { position } = this;
    for (let k = 0, j = 3 * v; k < n; k++, j += 3) {
      const p = corners[k];
      position[j] = p[0];
      position[j + 1] = p[1];
      position[j + 2] = p[2];
    }
    const { normal: to, uv, look: l, tint: t } = this;
    if (to) {
      const nx = Math.round(normal[0] * 127);
      const ny = Math.round(normal[1] * 127);
      const nz = Math.round(normal[2] * 127);
      for (let k = 0, j = 4 * v; k < n; k++, j += 4) {
        const q = uvs[k];
        to[j] = nx;
        to[j + 1] = ny;
        to[j + 2] = nz;
        uv[j >> 1] = clampCm(q[0]);
        uv[(j >> 1) + 1] = clampCm(q[1]);
        l[j] = look[0]; l[j + 1] = look[1]; l[j + 2] = look[2]; l[j + 3] = look[3];
        t[j] = tint[0]; t[j + 1] = tint[1]; t[j + 2] = tint[2]; t[j + 3] = tint[3];
      }
    }
    this.n += n;
    const list = this.fine ? this.last : this.indices;
    for (let k = 2; k < n; k++) list.push(v, v + k - 1, v + k);
  }

  /** Triangle by vertex index. */
  triangle(a, b, c) {
    (this.fine ? this.last : this.indices).push(a, b, c);
  }

  /** Four corners in order as two triangles. */
  quad(a, b, c, d) {
    (this.fine ? this.last : this.indices).push(a, b, c, a, c, d);
  }

  /**
   * @param {boolean} [packed] positions as 16-bit numbers around the middle of the piece (8 bytes a vertex, not 12), to be drawn
   *   with the matrix of `origin` and `unit`: 2 mm in a piece of 130 m
   * @returns {object|null} `{ attributes: { name: { array, itemSize, normalized } }, index, core, vertices, box, origin?, unit? }`; `core`: indices before
   *   those of the `fine` triangles
   */
  take(packed = false) {
    const steps = this.takeSteps(packed);
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
    }
  }

  /**
   * `take` as a generator that yields between its parts; the writer must not be written to until it is done.
   * @param {boolean} [lent] the arrays are the writer's own memory, true until something is written to it again: for a batch, which copies them at once
   */
  * takeSteps(packed = false, lent = false) {
    if (!this.indices.length && !this.last.length) {
      this.n = 0;
      return null;
    }
    const { n, indices } = this;
    const box = boundsOf(this.position, n);
    yield;
    const core = indices.length;
    indices.append(this.last);
    const out = { attributes: {}, index: lent ? indices.view() : indices.copy(n), core, vertices: n, box };
    if (packed) pack(out, this, lent);
    this.layout.forEach(([name, , itemSize, normalized], k) => {
      if (packed && name === 'position') return;
      out.attributes[name] = { array: lent ? this.data[k].subarray(0, n * itemSize) : this.data[k].slice(0, n * itemSize), itemSize, normalized };
    });
    this.n = 0;
    indices.clear();
    this.last.clear();
    return out;
  }
}

const spare = { wall: [], solid: [], shadow: [] };

/** An empty writer with the memory of an earlier job. */
export const borrow = (layout) => spare[layout].pop() || new Writer(layout);

/** Return it when nothing reads its arrays any more. */
export function giveBack(writer) {
  spare[writer.name].push(writer.reset());
}

function boundsOf(p, n) {
  let x0 = Infinity; let y0 = Infinity; let z0 = Infinity;
  let x1 = -Infinity; let y1 = -Infinity; let z1 = -Infinity;
  for (let i = 0; i < 3 * n; i += 3) {
    const x = p[i];
    const y = p[i + 1];
    const z = p[i + 2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return [x0, y0, z0, x1, y1, z1];
}

function pack(piece, writer, lent) {
  const { box, vertices } = piece;
  const p = writer.position;
  const [x, y, z] = piece.origin = [0, 1, 2].map((k) => (box[k] + box[k + 3]) / 2);
  const unit = piece.unit = Math.max(1 / 1024, box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 65000;
  let array;
  if (!lent) array = new Int16Array(4 * vertices);
  else {
    if (!writer.packed || writer.packed.length < 4 * vertices) writer.packed = new Int16Array(4 * writer.capacity);
    array = writer.packed.subarray(0, 4 * vertices);
  }
  for (let i = 0, j = 0; j < 4 * vertices; i += 3, j += 4) {
    array[j] = Math.round((p[i] - x) / unit);
    array[j + 1] = Math.round((p[i + 1] - y) / unit);
    array[j + 2] = Math.round((p[i + 2] - z) / unit);
  }
  piece.attributes.position = { array, itemSize: 4, normalized: false };
}

/** Returns true about every millisecond: the moment for a job to yield. */
export function pacer(ms = 1) {
  let next = performance.now() + ms;
  return () => {
    const now = performance.now();
    if (now < next) return false;
    next = now + ms + 0.2;                          // the job resumes a little later
    return true;
  };
}

/**
 * Growing packed vertex buffers. Two layouts: walls (36 bytes) and solids (28 bytes), and bare
 * positions for shadow casters. `take()` hands over the arrays with bounds and starts afresh.
 */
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

const clampCm = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 100)));

export class Writer {
  /** @param {'wall'|'solid'|'shadow'} layout */
  constructor(layout) {
    this.layout = LAYOUTS[layout];
    this.capacity = 4096;
    this.n = 0;
    this.indices = [];
    /** Triangles from now on are small things that a distant shadow map can do without; they go to the end of the piece. */
    this.fine = false;
    this.last = [];
    this.data = this.layout.map(([, Type, size]) => new Type(this.capacity * size));
    this.columns = Object.fromEntries(this.layout.map(([name], k) => [name, k]));
  }

  _grow() {
    this.capacity *= 2;
    this.data = this.data.map((old) => {
      const next = new old.constructor(old.length * 2);
      next.set(old);
      return next;
    });
  }

  /** One vertex. `u`, `v` in metres; the byte columns are `[a, b, c, d]`. @returns {number} its index */
  vertex(x, y, z, normal, u, v, look, tint, bay, more) {
    if (this.n === this.capacity) this._grow();
    const { n, data, columns } = this;
    data[0][3 * n] = x;
    data[0][3 * n + 1] = y;
    data[0][3 * n + 2] = z;
    if (data.length > 1) {
      for (let k = 0; k < 3; k++) data[1][4 * n + k] = Math.round(normal[k] * 127);
      data[2][2 * n] = clampCm(u);
      data[2][2 * n + 1] = clampCm(v);
      for (let k = 0; k < 4; k++) {
        data[columns.aLook][4 * n + k] = look[k];
        data[columns.aTint][4 * n + k] = tint[k];
        if (bay) {
          data[columns.aBay][4 * n + k] = bay[k];
          data[columns.aMore][4 * n + k] = more[k];
        }
      }
    }
    return this.n++;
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

  /** `take` as a generator that yields between its parts; the writer must not be written to until it is done. */
  * takeSteps(packed = false) {
    if (!this.indices.length && !this.last.length) {
      this.n = 0;
      return null;
    }
    const attributes = {};
    this.layout.forEach(([name, , itemSize, normalized], k) => {
      attributes[name] = { array: this.data[k].slice(0, this.n * itemSize), itemSize, normalized };
    });
    yield;
    const core = this.indices.length;
    const all = this.last.length ? this.indices.concat(this.last) : this.indices;
    const index = this.n > 65535 ? Uint32Array.from(all) : Uint16Array.from(all);
    yield;
    const box = boundsOf(attributes.position.array);
    yield;
    const out = { attributes, index, core, vertices: this.n, box };
    if (packed) pack(out);
    this.n = 0;
    this.indices = [];
    this.last = [];
    return out;
  }
}

function boundsOf(p) {
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [p[i], p[i + 1], p[i + 2]];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return [x0, y0, z0, x1, y1, z1];
}

function pack(piece) {
  const { box } = piece;
  const p = piece.attributes.position.array;
  piece.origin = [0, 1, 2].map((k) => (box[k] + box[k + 3]) / 2);
  piece.unit = Math.max(1 / 1024, box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 65000;
  const array = new Int16Array((p.length / 3) * 4);
  for (let i = 0, j = 0; i < p.length; i += 3, j += 4) for (let k = 0; k < 3; k++) array[j + k] = Math.round((p[i + k] - piece.origin[k]) / piece.unit);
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

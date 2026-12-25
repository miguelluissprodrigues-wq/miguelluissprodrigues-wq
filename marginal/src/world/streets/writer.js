/**
 * Growing packed vertex buffers of the streets, one layout per batch. `take()` hands over a piece for
 * `Batch.addSteps` (src/world/buildings/batch.js). Three-free.
 *
 * `solid` (24 bytes): position, normal, `aTint` (sRGB, 0…255) and `aLook`: material code (`CODE`), seed, lamplight
 * that falls on the vertex at night (0…255) and height above the foot of the thing (2 cm steps).
 */
import { IndexList } from '../data/indexlist.js';

export const CODE = {
  PAINT: 0, RENDER: 1, RUBBLE: 2, GRANITE: 3, CONCRETE: 4, HEDGE: 5, METAL: 6, WOOD: 7, RAIL: 8, MARK: 9, TACTILE: 10, COPING: 11,
  BALLAST: 12, GUTTER: 13,
};

const LAYOUTS = {
  solid: [['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aTint', Uint8Array, 4, true], ['aLook', Uint8Array, 4, false]],
  /** Panels that let light through: `aUv` along and up, centimetres. */
  panel: [['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aTint', Uint8Array, 4, true], ['aLook', Uint8Array, 4, false], ['aUv', Int16Array, 2, false]],
  /**
   * Decals: `solid`, and the box the vertex belongs to, for lines that never get thinner than a pixel: `aSpan` in
   * millimetres: distance to the start and to the end of the box (30 m: does not end here), place across it, half its
   * width; `aAxis`: direction along the box (x, z). Set by `frame`.
   */
  mark: [['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aTint', Uint8Array, 4, true], ['aLook', Uint8Array, 4, false],
    ['aSpan', Int16Array, 4, false], ['aAxis', Int8Array, 4, true]],
  /** Ground surfaces painted by the terrain's own look: `aSurface.x` = surface class. */
  paved: [['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aSurface', Uint8Array, 4, false]],
  /** Wires: direction of the wire and side of the ribbon; radius in 0.1 mm. */
  wire: [['position', Float32Array, 3, false], ['aDir', Int8Array, 4, true], ['aWire', Uint8Array, 4, false]],
  /** Pools of lamplight: offset from the lamp in centimetres; seed, colour, share. */
  pool: [['position', Float32Array, 3, false], ['aOff', Int16Array, 2, false], ['aLamp', Uint8Array, 4, false]],
  shadow: [['position', Float32Array, 3, false]],
  /**
   * Ribbons of the roads (farroads.js): `aRoad` place across, half the width and place of the line between the directions in millimetres,
   * centimetres along; `aLane` metres to the next junction, lanes a direction, width of a lane in 4 cm, rank.
   */
  road: [['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aRoad', Int16Array, 4, false], ['aLane', Uint8Array, 4, false]],
  /**
   * Furniture from afar (stands.js): `aTint` sRGB, its fourth byte the code of `P`; `aStand` seed, 0, lamplight, colour of the lamp;
   * `aFoot`: way from the vertex to the middle of the thing in millimetres, and 256 · metres to which the near model is drawn + reach / 4.
   */
  stand: [['position', Float32Array, 3, false], ['normal', Int8Array, 4, true], ['aTint', Uint8Array, 4, false], ['aStand', Uint8Array, 4, true], ['uv', Uint16Array, 2, true],
    ['aFoot', Int16Array, 4, false]],
};

/** Distance that stands for "no end here" in a frame, metres. */
export const OPEN = 30;
const mm = (v) => Math.round(Math.max(-OPEN, Math.min(OPEN, v)) * 1000);

const CORNERS = Array.from({ length: 8 }, () => [0.5, 0.5, 0.5]);            // of the box in hand
const STEP = 12000;                                 // vertices looked at in one step of `takeSteps`

export class Writer {
  /** @param {keyof LAYOUTS} layout */
  constructor(layout) {
    this.name = layout;
    this.layout = LAYOUTS[layout];
    this.capacity = 2048;
    this.n = 0;
    this.indices = new IndexList(3072);
    this.data = this.layout.map(([, Type, size]) => new Type(this.capacity * size));
    /** Box of the `mark` vertices that follow, or null: `{ x, z, dx, dz, d0, d1, half }`, see `markPolygons`. */
    this.frame = null;
    // State of `solid` and `panel` vertices, set by `look`.
    this.tint = [255, 255, 255];
    this.code = 0;
    this.seed = 0;
    this.foot = null;                               // height the fourth byte counts from, or null for 0
    this.point = new Float64Array(8);               // the vertex in hand: x, y, z, normal, a, b
    this.lamps = null;                              // ([x, y, z, nx, ny, nz]) → 0…255
  }

  /** Empty and ready for the next job. Returns this. */
  reset() {
    this.n = 0;
    this.indices.clear();
    this.lamps = this.foot = this.frame = null;
    return this;
  }

  _grow() {
    this.capacity *= 2;
    this.data = this.data.map((old) => {
      const next = new old.constructor(old.length * 2);
      next.set(old);
      return next;
    });
  }

  /** Material of the vertices that follow. `tint`: `[r, g, b]` 0…255 sRGB. Returns this. */
  look(code, tint, seed = 0) {
    this.code = code;
    this.tint = tint;
    this.seed = seed & 255;
    return this;
  }

  /** One vertex; `a`, `b` fill the last column of `panel` (u, v in metres). @returns {number} */
  vertex(x, y, z, nx, ny, nz, a = 0, b = 0) {
    const { point: p } = this;
    p[0] = x; p[1] = y; p[2] = z;
    p[3] = nx; p[4] = ny; p[5] = nz;
    p[6] = a; p[7] = b;
    return this.put(p);
  }

  /** `vertex` from a list of its eight numbers: a number with a fraction that is handed over by itself is an object for the garbage collector. */
  put(p) {
    if (this.n === this.capacity) this._grow();
    const { n, data, tint } = this;
    const x = p[0];
    const y = p[1];
    const z = p[2];
    const nx = p[3];
    const ny = p[4];
    const nz = p[5];
    data[0][3 * n] = x;
    data[0][3 * n + 1] = y;
    data[0][3 * n + 2] = z;
    data[1][4 * n] = Math.round(nx * 127);
    data[1][4 * n + 1] = Math.round(ny * 127);
    data[1][4 * n + 2] = Math.round(nz * 127);
    if (data.length > 3) {
      data[2][4 * n] = tint[0];
      data[2][4 * n + 1] = tint[1];
      data[2][4 * n + 2] = tint[2];
      data[2][4 * n + 3] = 255;
      data[3][4 * n] = this.code;
      data[3][4 * n + 1] = this.seed;
      data[3][4 * n + 2] = this.lamps ? this.lamps(p) : 0;
      data[3][4 * n + 3] = this.foot === null ? 0 : Math.max(0, Math.min(255, Math.round((y - this.foot) * 50)));
      if (data.length > 5) {
        const f = this.frame;
        if (f) {
          const s = (x - f.x) * f.dx + (z - f.z) * f.dz;
          data[4][4 * n] = mm(f.d0 + s);
          data[4][4 * n + 1] = mm(f.d1 - s);
          data[4][4 * n + 2] = mm((z - f.z) * f.dx - (x - f.x) * f.dz);
          data[4][4 * n + 3] = mm(f.half);
          data[5][4 * n] = Math.round(f.dx * 127);
          data[5][4 * n + 1] = Math.round(f.dz * 127);
        } else {
          data[4][4 * n] = data[4][4 * n + 1] = data[4][4 * n + 3] = mm(OPEN);
          data[4][4 * n + 2] = 0;
          data[5][4 * n] = 127;
          data[5][4 * n + 1] = 0;
        }
      } else if (data.length > 4) {
        data[4][2 * n] = Math.round(p[6] * 100);
        data[4][2 * n + 1] = Math.round(p[7] * 100);
      }
    } else data[2][4 * n] = p[6];
    return this.n++;
  }

  /** A vertex of a layout of positions alone. */
  bare(p) {
    if (this.n === this.capacity) this._grow();
    const [to] = this.data;
    const k = 3 * this.n;
    to[k] = p[0];
    to[k + 1] = p[1];
    to[k + 2] = p[2];
    return this.n++;
  }

  /** `raw` with two columns, the place as a list. */
  columns(p, first, second) {
    if (this.n === this.capacity) this._grow();
    const { n, data } = this;
    data[0][3 * n] = p[0];
    data[0][3 * n + 1] = p[1];
    data[0][3 * n + 2] = p[2];
    const one = first.length;
    for (let j = 0; j < one; j++) data[1][one * n + j] = first[j];
    const two = second.length;
    for (let j = 0; j < two; j++) data[2][two * n + j] = second[j];
    return this.n++;
  }

  /** One vertex of a layout without normals: every column after the position given as a list. */
  raw(x, y, z, ...columns) {
    if (this.n === this.capacity) this._grow();
    const { n, data } = this;
    data[0][3 * n] = x;
    data[0][3 * n + 1] = y;
    data[0][3 * n + 2] = z;
    for (let k = 0; k < columns.length; k++) {
      const c = columns[k];
      const size = this.layout[k + 1][2];
      for (let j = 0; j < c.length; j++) data[k + 1][size * n + j] = c[j];
    }
    return this.n++;
  }

  triangle(a, b, c) {
    this.indices.push(a, b, c);
  }

  /** Flat quad with corners in order around it, front face along the normal whatever the order. */
  quad(p0, p1, p2, p3, nx, ny, nz) {
    const { point: p } = this;
    p[3] = nx; p[4] = ny; p[5] = nz;
    p[6] = p[7] = 0;
    this._quad(p0, p1, p2, p3);
  }

  /** `quad` towards the normal in hand. */
  _quad(p0, p1, p2, p3) {
    const { point } = this;
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const front = (uy * vz - uz * vy) * point[3] + (uz * vx - ux * vz) * point[4] + (ux * vy - uy * vx) * point[5] >= 0;
    const a = this._corner(p0);
    const b = this._corner(p1);
    const c = this._corner(p2);
    const d = this._corner(p3);
    if (front) this.indices.push(a, b, c, a, c, d);
    else this.indices.push(a, c, b, a, d, c);
  }

  _corner(p) {
    const { point } = this;
    point[0] = p[0]; point[1] = p[1]; point[2] = p[2];
    return this.put(point);
  }

  /** Upright box: centre of the foot, half sizes along (fx, fz) and across it, height. No underside. */
  box(x, y, z, fx, fz, along, across, h, top = true) {
    const rx = -fz;
    const rz = fx;
    // Eight corners: bit 0 the far end along, bit 1 the far side across, bit 2 the top.
    for (let k = 0; k < 8; k++) {
      const a = k & 1 ? 1 : -1;
      const r = k & 2 ? 1 : -1;
      const p = CORNERS[k];
      p[0] = x + fx * a * along + rx * r * across;
      p[1] = y + (k & 4 ? h : 0);
      p[2] = z + fz * a * along + rz * r * across;
    }
    this._side(1, 3, 7, 5, fx, 0, fz);
    this._side(2, 0, 4, 6, -fx, 0, -fz);
    this._side(3, 2, 6, 7, rx, 0, rz);
    this._side(0, 1, 5, 4, -rx, 0, -rz);
    if (top) this._side(4, 5, 7, 6, 0, 1, 0);
  }

  _side(a, b, c, d, nx, ny, nz) {
    this.quad(CORNERS[a], CORNERS[b], CORNERS[c], CORNERS[d], nx, ny, nz);
  }

  /** Upright column with n sides. */
  column(x, y0, z, y1, r, n) {
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const b = (2 * Math.PI * (k + 1)) / n;
      const m = (a + b) / 2;
      for (let c = 0; c < 4; c++) {
        const p = CORNERS[c];
        const at = c === 0 || c === 3 ? a : b;
        p[0] = x + Math.cos(at) * r;
        p[1] = c < 2 ? y0 : y1;
        p[2] = z + Math.sin(at) * r;
      }
      this._side(0, 1, 2, 3, Math.cos(m), 0, Math.sin(m));
    }
  }

  /** `takeSteps` in one go. */
  take() {
    const steps = this.takeSteps();
    for (;;) {
      const r = steps.next();
      if (r.done) return r.value;
    }
  }

  /**
   * Hand over what was written. Generator; write nothing in between.
   * @param {boolean} [lent] the arrays are the writer's own memory, true until something is written to it again: for a batch, which copies them at once
   * @returns {object|null} `{ attributes, index, vertices, box }`; the writer starts afresh
   */
  * takeSteps(lent = false) {
    if (!this.indices.length) {
      this.n = 0;
      return null;
    }
    const { n, indices } = this;
    const [p] = this.data;
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 3 * n;) {
      for (const to = Math.min(3 * n, i + 3 * STEP); i < to; i += 3) {
        for (let k = 0; k < 3; k++) {
          if (p[i + k] < box[k]) box[k] = p[i + k];
          if (p[i + k] > box[k + 3]) box[k + 3] = p[i + k];
        }
      }
      if (i < 3 * n) yield;
    }
    const attributes = {};
    for (let k = 0; k < this.layout.length; k++) {
      const [name, , itemSize, normalized] = this.layout[k];
      attributes[name] = { array: lent ? this.data[k].subarray(0, n * itemSize) : this.data[k].slice(0, n * itemSize), itemSize, normalized };
      if (!lent && n > STEP) yield;
    }
    const out = { attributes, index: lent ? indices.view() : indices.copy(n), vertices: n, box };
    this.n = 0;
    indices.clear();
    return out;
  }
}

/** True about every 1.5 ms: the moment for a job to yield. */
export function pacer(ms = 1.5) {
  let next = performance.now() + ms;
  return () => {
    const now = performance.now();
    if (now < next) return false;
    next = now + ms + 0.2;
    return true;
  };
}

/** '#RRGGBB' → [r, g, b] 0…255, optionally × k. */
export function rgb(hex, k = 1) {
  const v = parseInt(hex.slice(1), 16);
  return [v >> 16, (v >> 8) & 255, v & 255].map((c) => Math.min(255, Math.round(c * k)));
}

/**
 * Growing packed vertex buffers of the streets, one layout per batch. `take()` hands over a piece for
 * `Batch.addSteps` (src/world/buildings/batch.js). Three-free.
 *
 * `solid` (24 bytes): position, normal, `aTint` (sRGB, 0…255) and `aLook`: material code (`CODE`), seed, lamplight
 * that falls on the vertex at night (0…255) and height above the foot of the thing (2 cm steps).
 */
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

const STEP = 6000;                                  // vertices copied in one step of `takeSteps`

export class Writer {
  /** @param {keyof LAYOUTS} layout */
  constructor(layout) {
    this.name = layout;
    this.layout = LAYOUTS[layout];
    this.capacity = 2048;
    this.n = 0;
    this.indices = [];
    this.data = this.layout.map(([, Type, size]) => new Type(this.capacity * size));
    /** Box of the `mark` vertices that follow, or null: `{ x, z, dx, dz, d0, d1, half }`, see `markPolygons`. */
    this.frame = null;
    // State of `solid` and `panel` vertices, set by `look`.
    this.tint = [255, 255, 255];
    this.code = 0;
    this.seed = 0;
    this.foot = null;                               // height the fourth byte counts from, or null for 0
    this.lamps = null;                              // (x, y, z, nx, ny, nz) → 0…255
  }

  /** Empty and ready for the next job. Returns this. */
  reset() {
    this.n = 0;
    this.indices = [];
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
    if (this.n === this.capacity) this._grow();
    const { n, data, tint } = this;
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
      data[3][4 * n + 2] = this.lamps ? this.lamps(x, y, z, nx, ny, nz) : 0;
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
        data[4][2 * n] = Math.round(a * 100);
        data[4][2 * n + 1] = Math.round(b * 100);
      }
    } else data[2][4 * n] = a;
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
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const front = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz >= 0;
    const a = this.vertex(p0[0], p0[1], p0[2], nx, ny, nz);
    const b = this.vertex(p1[0], p1[1], p1[2], nx, ny, nz);
    const c = this.vertex(p2[0], p2[1], p2[2], nx, ny, nz);
    const d = this.vertex(p3[0], p3[1], p3[2], nx, ny, nz);
    if (front) this.indices.push(a, b, c, a, c, d);
    else this.indices.push(a, c, b, a, d, c);
  }

  /** Upright box: centre of the foot, half sizes along (fx, fz) and across it, height. No underside. */
  box(x, y, z, fx, fz, along, across, h, top = true) {
    const rx = -fz;
    const rz = fx;
    const at = (a, r, up) => [x + fx * a * along + rx * r * across, y + up, z + fz * a * along + rz * r * across];
    this.quad(at(1, -1, 0), at(1, 1, 0), at(1, 1, h), at(1, -1, h), fx, 0, fz);
    this.quad(at(-1, 1, 0), at(-1, -1, 0), at(-1, -1, h), at(-1, 1, h), -fx, 0, -fz);
    this.quad(at(1, 1, 0), at(-1, 1, 0), at(-1, 1, h), at(1, 1, h), rx, 0, rz);
    this.quad(at(-1, -1, 0), at(1, -1, 0), at(1, -1, h), at(-1, -1, h), -rx, 0, -rz);
    if (top) this.quad(at(-1, -1, h), at(1, -1, h), at(1, 1, h), at(-1, 1, h), 0, 1, 0);
  }

  /** Upright column with n sides. */
  column(x, y0, z, y1, r, n) {
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const b = (2 * Math.PI * (k + 1)) / n;
      const m = (a + b) / 2;
      this.quad([x + Math.cos(a) * r, y0, z + Math.sin(a) * r], [x + Math.cos(b) * r, y0, z + Math.sin(b) * r],
        [x + Math.cos(b) * r, y1, z + Math.sin(b) * r], [x + Math.cos(a) * r, y1, z + Math.sin(a) * r], Math.cos(m), 0, Math.sin(m));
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
   * Hand over what was written. Generator: a step copies one column or part of one; write nothing in between.
   * @returns {object|null} `{ attributes, index, vertices, box }`; the writer starts afresh
   */
  * takeSteps() {
    if (!this.indices.length) {
      this.n = 0;
      return null;
    }
    const attributes = {};
    for (let k = 0; k < this.layout.length; k++) {
      const [name, , itemSize, normalized] = this.layout[k];
      attributes[name] = { array: this.data[k].slice(0, this.n * itemSize), itemSize, normalized };
      if (this.n > STEP) yield;
    }
    const { indices } = this;
    const index = this.n > 65535 ? new Uint32Array(indices.length) : new Uint16Array(indices.length);
    for (let i = 0; i < indices.length;) {
      for (const to = Math.min(indices.length, i + 3 * STEP); i < to; i++) index[i] = indices[i];
      if (i < indices.length) yield;
    }
    const p = attributes.position.array;
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length;) {
      for (const to = Math.min(p.length, i + 3 * STEP); i < to; i += 3) {
        for (let k = 0; k < 3; k++) {
          if (p[i + k] < box[k]) box[k] = p[i + k];
          if (p[i + k] > box[k + 3]) box[k + 3] = p[i + k];
        }
      }
      if (i < p.length) yield;
    }
    const out = { attributes, index, vertices: this.n, box };
    this.n = 0;
    this.indices = [];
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

/**
 * Filling polygons on a square of RGBA8 texels with exact coverage of every texel, without a canvas. Three-free, runs in Node.
 *
 * Each edge adds what it covers to a sheet of numbers (`line`): the running sum of a row is then the share of each texel that lies inside.
 * Texels an edge runs through are few; all others lie in runs of one value. So the cost follows the length of the outlines, not the area.
 * Outer rings and holes run in opposite directions (DATA_FORMAT 2.4), which makes holes subtract themselves.
 */

const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
/** A texel as one number of the `Uint32Array` over the bytes. */
export const texel = (r, g, b, a) => (LITTLE ? r | (g << 8) | (b << 16) | (a << 24) : a | (b << 8) | (g << 16) | (r << 24)) >>> 0;

/** `into` with `cover` (0…1) of `colour` over it, two channels at a time in 8 bits of fraction. */
function over(into, colour, cover) {
  if (into === colour) return into;
  const c = (cover * 256 + 0.5) | 0;
  const i = 256 - c;
  const m = 0x00ff00ff;
  // Halves of 16 bits: 255 · 256 + 128 fits.
  const low = ((into & m) * i + (colour & m) * c + 0x00800080) / 256;
  const high = ((into >>> 8) & m) * i + ((colour >>> 8) & m) * c + 0x00800080;
  return ((low & m) | (high & 0xff00ff00)) >>> 0;
}

export class Raster {
  /** @param {number} size largest side of a square, texels; when `fill` or `shade` has returned false nothing is kept, and another job may have it */
  constructor(size) {
    this.most = size;
    /** Texels a side of the square in work; `begin` sets it. */
    this.size = size;
    this.sum = new Float32Array((size + 2) * size);
    this.words = (size + 2 + 31) >> 5;
    this.marks = new Int32Array(this.words * size);  // a bit for each number of `sum` that is not 0
    this.edge = new Float64Array(4);
    this.top = size;
    this.bottom = -1;
    this.runs = { from: new Int32Array(size + 2), to: new Int32Array(size + 2), share: new Float32Array(size + 2) };
  }

  begin(size) {
    if (size > this.most) throw new RangeError(`raster: ${size} is more than ${this.most}`);
    this.size = size;
  }

  /** One edge, in texels. */
  line(ax, ay, bx, by) {
    const e = this.edge;
    e[0] = ax;
    e[1] = ay;
    e[2] = bx;
    e[3] = by;
    this._line();
  }

  /** The edges of a closed ring: corners `from`…`end` − 1 of the pairs in `xz`, less (wx, wz), times k. */
  ring(xz, from, end, wx, wz, k) {
    const e = this.edge;
    let ax = (xz[2 * end - 2] - wx) * k;
    let az = (xz[2 * end - 1] - wz) * k;
    for (let v = from; v < end; v++) {
      const bx = (xz[2 * v] - wx) * k;
      const bz = (xz[2 * v + 1] - wz) * k;
      e[0] = ax;
      e[1] = az;
      e[2] = bx;
      e[3] = bz;
      this._line();
      ax = bx;
      az = bz;
    }
  }

  /** The edge in `edge`: four numbers handed over as arguments would be four objects on the heap, for every corner of a map. */
  _line() {
    const { size, sum, marks, words, most } = this;
    const { edge } = this;
    const ax = edge[0];
    const ay = edge[1];
    const bx = edge[2];
    const by = edge[3];
    if (ay === by) return;
    const down = by > ay ? 1 : -1;
    let x = ax;
    let y0 = ay;
    let y1 = by;
    if (down < 0) {
      x = bx;
      y0 = by;
      y1 = ay;
    }
    if (y1 <= 0 || y0 >= size) return;
    if (ax >= size && bx >= size) return;           // to the right of the square: covers nothing in it
    const slope = (bx - ax) / (by - ay);
    if (y0 < 0) {
      x -= y0 * slope;
      y0 = 0;
    }
    if (y1 > size) y1 = size;
    const first = y0 | 0;
    const last = Math.ceil(y1) - 1;
    if (first < this.top) this.top = first;
    if (last > this.bottom) this.bottom = last;
    const wide = most + 2;
    for (let row = first; row <= last; row++) {
      const dy = (row + 1 < y1 ? row + 1 : y1) - (row > y0 ? row : y0);
      const next = x + slope * dy;
      let d = dy * down;
      let l = x < next ? x : next;
      let r = x < next ? next : x;
      x = next;
      if (l >= size) continue;
      const w = row * words;
      if (l < 0 || r > size) {
        // The part to the left of the square covers all of the row, the part to the right of it nothing.
        const share = r > l ? d / (r - l) : 0;
        const left = r <= 0 ? d : l < 0 ? -l * share : 0;
        if (left) {
          sum[row * wide] += left;
          marks[w] |= 1;
        }
        if (r <= 0) continue;
        if (l < 0) l = 0;
        if (r > size) r = size;
        d = share * (r - l);
      }
      const li = l | 0;
      const at = row * wide + li;
      const ri = Math.ceil(r);
      if (ri <= li + 1) {
        const part = d * ((l + r) / 2 - li);
        sum[at] += d - part;
        sum[at + 1] += part;
        marks[w + (li >> 5)] |= 1 << (li & 31);
        marks[w + ((li + 1) >> 5)] |= 1 << ((li + 1) & 31);
        continue;
      }
      const s = 1 / (r - l);
      const lf = 1 - (l - li);
      const a0 = 0.5 * s * lf * lf;
      const rf = r - ri + 1;
      const am = 0.5 * s * rf * rf;
      sum[at] += d * a0;
      const n = ri - li;                            // texels the edge touches in this row
      if (n === 2) sum[at + 1] += d * (1 - a0 - am);
      else {
        const a1 = s * (0.5 + lf);
        sum[at + 1] += d * (a1 - a0);
        for (let k = 2; k < n - 1; k++) sum[at + k] += d * s;
        sum[at + n - 1] += d * (1 - a1 - (n - 3) * s - am);
      }
      sum[at + n] += d * am;
      for (let k = li; k <= ri; k++) marks[w + (k >> 5)] |= 1 << (k & 31);
    }
  }

  /**
   * Paint what the edges enclose over the texels and start afresh.
   * @param {Uint32Array} out `size`² texels @param {number} colour from `texel`
   * @param {number} [swell] added to the share of every texel the outline runs through: closes the hairlines between abutting polygons
   * @param {number} [rows] most rows painted in this call
   * @returns {boolean} whether rows are left: call again, before the next edge
   */
  fill(out, colour, swell = 0, rows = Infinity) {
    const { runs } = this;
    const last = Math.min(this.bottom, this.top + rows - 1);
    for (let row = this.top; row <= last; row++) {
      const base = row * this.size;
      const n = this._row(row);
      for (let r = 0; r < n; r++) {
        const from = base + runs.from[r];
        const to = base + runs.to[r];
        const c = runs.share[r] + swell;
        if (c < 0.998) for (let k = from; k < to; k++) out[k] = over(out[k], colour, c);
        else if (to - from > 24) out.fill(colour, from, to);
        else for (let k = from; k < to; k++) out[k] = colour;
      }
    }
    return this._left(last);
  }

  /**
   * Multiply the first channel by `1 − (1 − factor) · cover`; where shapes overlap they count once.
   * @param {number[]} [full] values of the channel that count once over several calls, too: nothing falls lower than `factor` times one of them
   * @param {number} [rows] as `fill`
   * @returns {boolean} as `fill`
   */
  shade(out, factor, full = [], rows = Infinity) {
    const { runs } = this;
    const whole = new Uint8Array(256);              // value → the one it has been shaded from
    for (const v of full) whole.fill(v, Math.floor(v * factor), v + 1);
    const shift = LITTLE ? 0 : 24;
    const rest = ~(255 << shift);
    const last = Math.min(this.bottom, this.top + rows - 1);
    for (let row = this.top; row <= last; row++) {
      const base = row * this.size;
      const n = this._row(row);
      for (let r = 0; r < n; r++) {
        const f = 1 - (1 - factor) * runs.share[r];
        for (let k = base + runs.from[r], end = base + runs.to[r]; k < end; k++) {
          const v = out[k];
          const red = (v >>> shift) & 255;
          if (!red) continue;
          const from = whole[red];
          const to = from ? Math.min(red, from * f) : red * f;
          out[k] = (v & rest) | ((to + 0.5) << shift);
        }
      }
    }
    return this._left(last);
  }

  /** Rows up to `last` are done. */
  _left(last) {
    if (last < this.bottom) {
      this.top = last + 1;
      return true;
    }
    this.top = this.size;
    this.bottom = -1;
    return false;
  }

  /** The runs of equal cover of a row into `runs`, and its sums back to 0. @returns {number} how many */
  _row(row) {
    const { size, sum, marks, words, most, runs } = this;
    let total = 0;
    let from = 0;                                   // first column with the present total
    let n = 0;
    const s = row * (most + 2);
    for (let w = row * words, column = 0; column <= size; w++, column += 32) {
      let bits = marks[w];
      if (!bits) continue;
      marks[w] = 0;
      while (bits) {
        const low = bits & -bits;
        bits ^= low;
        const x = column + 31 - Math.clz32(low);
        const share = total < 0 ? -total : total;
        if (x > from && share > 2e-3 && from < size) {
          runs.from[n] = from;
          runs.to[n] = x < size ? x : size;
          runs.share[n++] = share > 1 ? 1 : share;
        }
        from = x;
        total += sum[s + x];
        sum[s + x] = 0;
      }
    }
    const share = total < 0 ? -total : total;
    if (from < size && share > 2e-3) {
      runs.from[n] = from;
      runs.to[n] = size;
      runs.share[n++] = share > 1 ? 1 : share;
    }
    return n;
  }
}

/** The next mip level: means of 2 × 2 texels, for rows `from`…`to` − 1 of `out`. @param {Uint32Array} level `size`² @param {Uint32Array} out (`size`/2)² */
export function halve(level, size, out, from, to) {
  const half = size >> 1;
  const m = 0x00ff00ff;
  for (let j = from; j < to; j++) {
    for (let i = 0, p = 2 * j * size, q = j * half; i < half; i++, p += 2, q++) {
      const a = level[p];
      const b = level[p + 1];
      const c = level[p + size];
      const d = level[p + size + 1];
      if (a === b && a === c && a === d) out[q] = a;
      else {
        const low = ((a & m) + (b & m) + (c & m) + (d & m) + 0x00020002) >>> 2;
        const high = ((a >>> 8) & m) + ((b >>> 8) & m) + ((c >>> 8) & m) + ((d >>> 8) & m) + 0x00020002;
        out[q] = ((low & m) | (((high >>> 2) & m) << 8)) >>> 0;
      }
    }
  }
}

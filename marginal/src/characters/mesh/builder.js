/**
 * Collects the vertices of one character mesh. Three-free.
 *
 * A material (`cloth`, `skin`, …) is `{ color, rough, pattern, tint, scale }`: `color` and `tint` are 0xRRGGBB
 * (sRGB), `pattern` an id of `PATTERNS`, `scale` the pattern's period in metres.
 * Vertices that lie on the same place and share a smoothing group get one common normal.
 */

/** Cloth patterns, drawn by the fragment shader from `uv` in metres. */
export const PATTERNS = { plain: 0, stripe: 1, pinstripe: 2, check: 3, dots: 4, floral: 5, reflect: 6 };

const LINEAR = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
/** 0xRRGGBB (sRGB) → linear [r, g, b]. */
export const linear = (hex) => [LINEAR[(hex >> 16) & 255], LINEAR[(hex >> 8) & 255], LINEAR[hex & 255]];
/** Mix two 0xRRGGBB colours. */
export function mixHex(a, b, t) {
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  return out >>> 0;
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Table `[[x, a, b, …], …]` → function x → [a, b, …], Catmull-Rom between the rows. */
export function curve(rows) {
  const n = rows.length; const m = rows[0].length - 1;
  return (x, out = []) => {
    let i = 0;
    while (i < n - 2 && x > rows[i + 1][0]) i++;
    const p1 = rows[i]; const p2 = rows[i + 1]; const p0 = rows[Math.max(0, i - 1)]; const p3 = rows[Math.min(n - 1, i + 2)];
    const h = p2[0] - p1[0]; const t = clamp((x - p1[0]) / h);
    for (let k = 1; k <= m; k++) {
      const m1 = i > 0 ? (p2[k] - p0[k]) / (p2[0] - p0[0]) * h : p2[k] - p1[k];
      const m2 = i < n - 2 ? (p3[k] - p1[k]) / (p3[0] - p1[0]) * h : p2[k] - p1[k];
      const t2 = t * t; const t3 = t2 * t;
      out[k - 1] = (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2[k] + (t3 - t2) * m2;
    }
    return out;
  };
}

export class Builder {
  /** @param {boolean} [low] build with fewer rows and columns, without linings (Low tier) */
  constructor(low = false) {
    this.low = low;
    this.p = []; this.c = []; this.uv = []; this.m = []; this.t = []; this.si = []; this.sw = []; this.g = []; this.idx = [];
    this.group = 0;
  }

  /** Start a new smoothing group. */
  crease() { this.group++; }

  /**
   * @param {number[]} pos @param {object} mat @param {Array} weights `[bone, weight, bone, weight, …]`
   * @param {number} [u] @param {number} [v] pattern coordinates in metres @param {number} [shade] occlusion 0…1
   * @returns {number} vertex index
   */
  vertex(pos, mat, weights, u = 0, v = 0, shade = 1) {
    const i = this.p.length / 3;
    this.p.push(pos[0], pos[1], pos[2]);
    const c = mat.linear || (mat.linear = linear(mat.color));
    this.c.push(c[0] * shade, c[1] * shade, c[2] * shade);
    const s = mat.scale || 0.1;
    this.uv.push(u / s, v / s);
    this.m.push(mat.rough ?? 0.85, mat.pattern || 0);
    const t = mat.tintLinear || (mat.tintLinear = linear(mat.tint ?? mat.color));
    this.t.push(t[0] * shade, t[1] * shade, t[2] * shade);
    this.g.push(this.group);
    this._weights(weights);
    return i;
  }

  _weights(list) {
    let pairs = [];
    for (let i = 0; i < list.length; i += 2) if (list[i + 1] > 0.004) pairs.push([list[i], list[i + 1]]);
    if (pairs.length > 4) pairs = pairs.sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0;
    for (const w of pairs) sum += w[1];
    let left = 255;
    for (let i = 0; i < 4; i++) {
      const w = pairs[i];
      const n = !w ? 0 : i === pairs.length - 1 ? left : Math.round(w[1] / sum * 255);
      left -= n;
      this.si.push(w ? w[0] : 0); this.sw.push(n);
    }
  }

  tri(a, b, c) { if (a !== b && b !== c && a !== c) this.idx.push(a, b, c); }

  /** Quad a-b-c-d, counter-clockwise from outside, split along the shorter diagonal. */
  quad(a, b, c, d) {
    const p = this.p;
    const l = (i, j) => (p[i * 3] - p[j * 3]) ** 2 + (p[i * 3 + 1] - p[j * 3 + 1]) ** 2 + (p[i * 3 + 2] - p[j * 3 + 2]) ** 2;
    if (l(a, c) <= l(b, d)) { this.tri(a, b, c); this.tri(a, c, d); } else { this.tri(a, b, d); this.tri(b, c, d); }
  }

  /**
   * Join two rows of vertex indices. The surface faces outwards when, seen from outside, `below` lies
   * under `above` and the rows run to the right.
   */
  strip(below, above, closed = true, skip = null) {
    const n = below.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      if (skip && skip(i)) continue;
      const j = (i + 1) % n;
      this.quad(below[i], below[j], above[j], above[i]);
    }
  }

  /** Close a row with a fan around a new vertex. `up`: the row runs as seen from the outside of the cap. */
  cap(row, pos, mat, weights, up = true, shade = 1) {
    const c = this.vertex(pos, mat, weights, 0, 0, shade);
    for (let i = 0; i < row.length; i++) {
      const j = (i + 1) % row.length;
      if (up) this.tri(row[i], row[j], c); else this.tri(row[j], row[i], c);
    }
    return c;
  }

  /** @returns typed arrays for a BufferGeometry */
  finish() {
    const n = this.p.length / 3;
    const position = Float32Array.from(this.p);
    const normal = new Float32Array(n * 3);
    const root = new Int32Array(n);
    const seen = new Map();
    for (let i = 0; i < n; i++) {
// 0.25 mm grid, 14 bits an axis (± 2 m), 11 bits for the group: exact in a double
      const cell = (v) => Math.round(v * 4000) + 8192;
      const key = ((cell(position[i * 3]) * 16384 + cell(position[i * 3 + 1])) * 16384 + cell(position[i * 3 + 2])) * 2048 + (this.g[i] % 2048);
      const r = seen.get(key);
      if (r === undefined) { seen.set(key, i); root[i] = i; } else root[i] = r;
    }
    const { idx } = this;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3; const b = idx[i + 1] * 3; const c = idx[i + 2] * 3;
      const ux = position[b] - position[a]; const uy = position[b + 1] - position[a + 1]; const uz = position[b + 2] - position[a + 2];
      const vx = position[c] - position[a]; const vy = position[c + 1] - position[a + 1]; const vz = position[c + 2] - position[a + 2];
      const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
      for (const k of [idx[i], idx[i + 1], idx[i + 2]]) { const r = root[k] * 3; normal[r] += nx; normal[r + 1] += ny; normal[r + 2] += nz; }
    }
    for (let i = 0; i < n; i++) {
      const r = root[i] * 3;
      if (root[i] === i) {
        const l = Math.hypot(normal[r], normal[r + 1], normal[r + 2]) || 1;
        normal[r] /= l; normal[r + 1] /= l; normal[r + 2] /= l;
      } else { normal[i * 3] = normal[r]; normal[i * 3 + 1] = normal[r + 1]; normal[i * 3 + 2] = normal[r + 2]; }
    }
    return {
      position, normal, color: Float32Array.from(this.c), patUv: Float32Array.from(this.uv),
      mat: Float32Array.from(this.m), tint: Float32Array.from(this.t),
      skinIndex: Uint8Array.from(this.si), skinWeight: Uint8Array.from(this.sw), index: n < 65536 ? Uint16Array.from(idx) : Uint32Array.from(idx),
      triangles: idx.length / 3,
    };
  }
}

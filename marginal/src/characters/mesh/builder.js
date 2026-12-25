/**
 * Collects the vertices of one character mesh. Three-free.
 *
 * A material (`cloth`, `skin`, …) is `{ color, rough, pattern, tint, scale, layer, hang, crease }`: `color` and `tint` are
 * 0xRRGGBB (sRGB), `pattern` an id of `PATTERNS`, `scale` the pattern's period in metres, `layer` a name of `LAYERS`
 * (the relief of the surface), `hang` and `crease` 0…1 how deep the folds lie that hang down and that go across.
 * Vertices that lie on the same place and share a smoothing group get one common normal.
 */

/** Cloth patterns, drawn by the fragment shader from `uv` in metres. */
export const PATTERNS = { plain: 0, stripe: 1, pinstripe: 2, check: 3, dots: 4, floral: 5, reflect: 6 };
/** Layers of the detail texture (`mesh/detail.js`); 0 is the relief of the folds and means "no layer" on a vertex. */
export const LAYERS = { none: 0, face: 1, jersey: 2, poplin: 3, denim: 4, wool: 5, nylon: 6, leather: 7, knit: 8, skin: 9, hair: 10, webbing: 11, relief: 12, eye: 13 };
/** `uv` is stored in steps of 1 / UV_STEP metres. */
export const UV_STEP = 4000;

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
export const gauss = (d, w) => Math.exp(-((d / w) ** 2));
const byte = (x) => (x <= 0 ? 0 : x >= 1 ? 255 : Math.round(x * 255));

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

/** Numbers of columns and the width of rows by detail: 0 Low, 1 near, 2 the player. `cols` is a multiple of 8. */
const FINENESS = [
  { cols: 16, arm: 6, leg: 8, step: 1.9, shell: 0.7 },
  { cols: 24, arm: 9, leg: 11, step: 1.32, stepLeg: 1.45, shell: 0.9 },
  { cols: 32, arm: 15, leg: 17, step: 0.66, shell: 1.6 },
];

export class Builder {
  /** @param {0|1|2} [detail] 0: few rows and columns, no linings (Low); 1; 2: the finest, for the player */
  constructor(detail = 1) {
    this.detail = detail; this.low = detail === 0; this.fine = detail === 2;
    this.res = FINENESS[detail];
    this.p = []; this.c = []; this.uv = []; this.m = []; this.t = []; this.si = []; this.sw = []; this.g = []; this.idx = [];
    this.group = 0;
  }

  /** Start a new smoothing group. */
  crease() { this.group++; }

  /**
   * @param {number[]} pos @param {object} mat @param {Array} weights `[bone, weight, bone, weight, …]`
   * @param {number} [u] @param {number} [v] surface coordinates in metres, v along the limb @param {number} [shade] occlusion 0…1
   * @param {number} [hang] @param {number} [crease] depth of the folds here, times those of the material
   * @returns {number} vertex index
   */
  vertex(pos, mat, weights, u = 0, v = 0, shade = 1, hang = 1, crease = 1) {
    const i = this.p.length / 3;
    this.p.push(pos[0], pos[1], pos[2]);
    let c = mat.packed;
    if (!c) {
      const a = linear(mat.color); const t = linear(mat.tint ?? mat.color); const layer = mat.layer ? LAYERS[mat.layer] : 0;
      if (layer === undefined) throw new Error('unknown layer ' + mat.layer);
      // Square roots: eight bits are then fine enough for dark cloth. The shader squares them.
      c = mat.packed = [...a.map((x) => byte(Math.sqrt(x))), 0, ...t.map((x) => byte(Math.sqrt(x))), byte(mat.rough ?? 0.85), (mat.pattern || 0) * 16 + layer, Math.min(255, Math.round((mat.scale || 0.1) * 1000))];
    }
    this.c.push(c[0], c[1], c[2], byte(shade));
    this.t.push(c[4], c[5], c[6], c[7]);
    this.m.push(c[8], c[9], byte((mat.hang || 0) * hang), byte((mat.crease || 0) * crease));
    this.uv.push(u, v);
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
      const n = !w ? 0 : i === pairs.length - 1 ? left : Math.min(left, Math.round(w[1] / sum * 255));
      left -= n;
      this.si.push(w ? w[0] : 0); this.sw.push(n);
    }
  }

  /** Copy of a vertex in the present smoothing group, with another material when given. */
  again(i, mat = null, shade = null) {
    const n = this.p.length / 3;
    this.p.push(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]);
    for (let k = 0; k < 4; k++) { this.c.push(this.c[i * 4 + k]); this.t.push(this.t[i * 4 + k]); this.m.push(this.m[i * 4 + k]); this.si.push(this.si[i * 4 + k]); this.sw.push(this.sw[i * 4 + k]); }
    this.uv.push(this.uv[i * 2], this.uv[i * 2 + 1]); this.g.push(this.group);
    if (mat) { const c = mat.packed || (this._pack(mat), mat.packed); for (let k = 0; k < 3; k++) { this.c[n * 4 + k] = c[k]; this.t[n * 4 + k] = c[4 + k]; } this.t[n * 4 + 3] = c[7]; this.m[n * 4] = c[8]; this.m[n * 4 + 1] = c[9]; }
    if (shade !== null) this.c[n * 4 + 3] = byte(shade);
    return n;
  }
  /** Fills in `mat.packed`. */
  _pack(mat) { const { p, c, t, m, uv, g, si, sw } = this; const n = p.length / 3; this.vertex([0, 0, 0], mat, [0, 1]); p.length = n * 3; c.length = t.length = m.length = si.length = sw.length = n * 4; uv.length = n * 2; g.length = n; }
  at(i) { return [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]]; }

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

  /**
   * Join two closed rows of different length by the angle of their vertices about a common axis. Both end with their first place
   * once more (so that surface coordinates have no seam).
   * @param {number[]} low @param {number[]} lowA angles, ascending @param {number[]} up @param {number[]} upA
   * @param {boolean} [flip] the rows run to the left as seen from outside
   */
  zip(low, lowA, up, upA, flip = false) {
    const n = low.length - 1; const m = up.length - 1; let i = 0; let j = 0;
    while (i < n || j < m) {
      const a = low[i]; const c = up[j]; let t;
      if (i < n && (j >= m || lowA[i + 1] + lowA[i] <= upA[j + 1] + upA[j])) { i++; t = [a, low[i], c]; } else { j++; t = [a, up[j], c]; }
      if (flip) this.tri(t[0], t[2], t[1]); else this.tri(t[0], t[1], t[2]);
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

  get triangles() { return this.idx.length / 3; }

  /**
   * Normals and typed arrays, in pieces for a scheduler job.
   * @returns {Generator<void, { position, normal, color, tint, mat, uv, skinIndex, skinWeight, index, triangles }>}
   */
  * finish() {
    const n = this.p.length / 3; const SLICE = 1500;
    const position = Float32Array.from(this.p);
    const acc = new Float32Array(n * 3); const root = new Int32Array(n);
    const seen = new Map();
    for (let i = 0; i < n; i++) {
      // 0.25 mm grid, 14 bits an axis (± 2 m), 11 bits for the group: exact in a double
      const cell = (v) => Math.round(v * 4000) + 8192;
      const key = ((cell(position[i * 3]) * 16384 + cell(position[i * 3 + 1])) * 16384 + cell(position[i * 3 + 2])) * 2048 + (this.g[i] % 2048);
      const r = seen.get(key);
      if (r === undefined) { seen.set(key, i); root[i] = i; } else root[i] = r;
      if (i % SLICE === SLICE - 1) yield;
    }
    yield;
    const { idx } = this;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3; const b = idx[i + 1] * 3; const c = idx[i + 2] * 3;
      const ux = position[b] - position[a]; const uy = position[b + 1] - position[a + 1]; const uz = position[b + 2] - position[a + 2];
      const vx = position[c] - position[a]; const vy = position[c + 1] - position[a + 1]; const vz = position[c + 2] - position[a + 2];
      const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) { const r = root[idx[i + k]] * 3; acc[r] += nx; acc[r + 1] += ny; acc[r + 2] += nz; }
      if (i % 9000 === 8997) yield;
    }
    yield;
    const normal = new Int8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const r = root[i] * 3; const l = 127 / (Math.sqrt(acc[r] ** 2 + acc[r + 1] ** 2 + acc[r + 2] ** 2) || 1);
      normal[i * 4] = Math.round(acc[r] * l); normal[i * 4 + 1] = Math.round(acc[r + 1] * l); normal[i * 4 + 2] = Math.round(acc[r + 2] * l);
    }
    const uv = new Int16Array(n * 2);
    for (let i = 0; i < n * 2; i++) uv[i] = Math.max(-32767, Math.min(32767, Math.round(this.uv[i] * UV_STEP)));
    return {
      position, normal, uv, color: Uint8Array.from(this.c), tint: Uint8Array.from(this.t), mat: Uint8Array.from(this.m),
      skinIndex: Uint8Array.from(this.si), skinWeight: Uint8Array.from(this.sw), index: n < 65536 ? Uint16Array.from(idx) : Uint32Array.from(idx),
      triangles: idx.length / 3,
    };
  }
}

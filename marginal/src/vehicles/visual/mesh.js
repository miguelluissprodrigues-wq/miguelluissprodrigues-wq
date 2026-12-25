/**
 * Geometry building kit of the vehicle models. Three-free, runs in Node.
 *
 * A `Builder` collects chunks of triangles; every triangle has a style (material, lamp,
 * colour, moving part, seat). `finish()` welds each chunk by position, computes
 * angle-weighted normals that break at the chunk's crease angle, and packs the result into
 * the typed arrays of the vehicle vertex layout (`material.js`):
 *
 *   position f32×3 · normal i16×4 (normalised) · aMat u8×4 (material, lamp, move, seat)
 *   aCol u8×4 (normalised, sRGB colour and a shade) · aExtra f32×3 (uv and aspect ratio, or the
 *   wheel centre for moving parts)
 *
 * The index is sorted in groups. Coarse levels: solid parts, lettering and panel gaps, opaque glass, and at the end what is
 * drawn on its own after the sea: see-through glass (`glass`). Levels with
 * `builder.layered` (`near`, `hero`): first everything solid, opaque glass included, then from `split` on all that is blended:
 * contact shadow, lettering, panel gaps, discs of fast wheels, see-through glass.
 */

import { Skin, drapeChunk } from './drape.js';

/** Material ids: rows of the table in the shader. */
export const MAT = {
  paint: 0, fixed: 1, trim: 2, glass: 3, chrome: 4, rubber: 5, rim: 6, interior: 7, lens: 8, text: 9, grille: 10,
  under: 11, cloth: 12, blob: 13, seam: 14, plate: 15, blur: 16,
};

/** Glass with a shade (0..255) above this is see-through; the shader fades it in from there. */
export const CLEAR = 76;

/** Lamp ids. `none` never lights up. */
export const LAMP = { none: 0, head: 1, tail: 2, brake: 3, reverse: 4, indL: 5, indR: 6, sirenL: 7, sirenR: 8, sign: 9, drl: 10, dash: 11, fogF: 12, fogR: 13 };

/**
 * Moving parts: 1…4 are the wheels in the wheel order of the catalogue; `steer` turns with the
 * handlebar; `forkWheel` is the front wheel of a machine with a raked fork; `hub` + 1…4 steers and springs with a
 * wheel but does not roll; `helm` is the steering wheel.
 */
export const MOVE = { body: 0, wheel: 1, steer: 7, forkWheel: 8, helm: 9, hub: 10 };

/** Tags for the parts that damage can loosen, and for those that open (`doors.js`). */
export const TAG = { none: 0, bumperF: 1, bumperR: 2, shell: 3, doorL: 4, doorR: 5 };

const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** Build a style. @param {object} o mat, lamp, move, seat, color (0xRRGGBB), shade 0..1, tag */
export function style({ mat = MAT.trim, lamp = 0, move = 0, seat = 0, color = 0xffffff, shade = 1, tag = 0 }) {
  return { mat, lamp, move, seat, rgb: rgb(color), shade: Math.round(shade * 255), tag };
}

class Chunk {
  constructor(crease, mirror) {
    this.cos = Math.cos((crease * Math.PI) / 180);
    this.mirror = mirror;
    this.pos = [];
    this.uv = [];
    this.tris = [];
    this.styles = [];
    /** Draped chunks lie on this one. */
    this.skin = false;
    /** Metres above the skin, for a chunk that is laid on it (`drape.js`); set before any face is added. 0: it stays where it is. */
    this.drape = 0;
    this.faces = [];                                          // of a draped chunk, which has quads only
  }

  /** Add a vertex, get its index. `u, v, w` end up in `aExtra`. */
  v(x, y, z, u = 0, v = 0, w = 0) {
    this.pos.push(this.mirror ? -x : x, y, z);
    this.uv.push(u, v, w);
    return this.pos.length / 3 - 1;
  }

  tri(a, b, c, s) {
    if (this.mirror) this.tris.push(a, c, b);
    else this.tris.push(a, b, c);
    this.styles.push(s);
  }

  /** Counter-clockwise as seen from outside. */
  quad(a, b, c, d, s) {
    if (this.drape) { this.faces.push({ ids: this.mirror ? [a, d, c, b] : [a, b, c, d], s }); return; }
    this.tri(a, b, c, s);
    this.tri(a, c, d, s);
  }

  /**
   * A grid of (nu + 1) × (nv + 1) vertices; `fn(i, j)` gives `[x, y, z, u?, v?]`. The front face
   * is where u × v points at the viewer. `s` is a style or `(i, j) → style | null` per cell.
   */
  grid(nu, nv, fn, s) {
    const rows = [];
    for (let j = 0; j <= nv; j++) {
      const row = [];
      for (let i = 0; i <= nu; i++) row.push(this.v(...fn(i, j)));
      rows.push(row);
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const st = typeof s === 'function' ? s(i, j) : s;
        if (st) this.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i], st);
      }
    }
    return rows;
  }
}

export class Builder {
  constructor() {
    this.chunks = [];
    this.flip = false;
    /** Largest cell of a patch on a shell, metres; 0: as asked for. */
    this.cell = 0;
    /** Sort all that is blended behind all that is solid, so that the two can have materials of their own. */
    this.layered = false;
  }

  /** @param {number} [crease] degrees above which an edge is sharp */
  chunk(crease = 38) {
    const c = new Chunk(crease, this.flip);
    this.chunks.push(c);
    return c;
  }

  /** Run `fn(side)` for the right (+1) and, mirrored, the left (−1). Author the right side. */
  both(fn) {
    fn(1);
    this.flip = !this.flip;
    fn(-1);
    this.flip = !this.flip;
  }

  /** @returns {object} typed arrays, `index`, `tags` and `part` (layer) per vertex, `skins` how many of the layers are skin, `bounds` [min, max] */
  finish() {
    const steps = this.finishSteps();
    for (;;) { const r = steps.next(); if (r.done) return r.value; }
  }

  /** `finish` as a generator that yields between chunks. */
  * finishSteps() {
    const out = { position: [], normal: [], mat: [], col: [], extra: [], index: [], tags: [], part: [] };
    const groups = [[], [], [], [], []];                     // solid, contact shadow, lettering, opaque glass, clear glass
    const draped = this.chunks.filter((c) => c.drape);
    const skin = draped.length ? new Skin(out) : null;
    // Layers from the bottom: the skin, then the parts in the order in which they were made (`settle.js`).
    const skins = this.chunks.filter((c) => c.skin);
    [...skins, ...this.chunks.filter((c) => !c.skin)].forEach((c, i) => { c.part = i + 1; });
    for (const c of this.chunks) {
      if (c.drape) continue;
      const from = groups.map((g) => g.length);
      yield* finishChunk(c, out, groups);
      yield;
      if (!skin || !c.skin) continue;
      let n = 0;
      for (const [g, list] of groups.entries()) for (let i = from[g]; i < list.length; i += 3) {
        skin.add(list[i], list[i + 1], list[i + 2]);
        if (++n % 600 === 0) yield;
      }
    }
    for (const c of draped) { yield* drapeChunk(c, skin, writer(out, c.part), (s) => groups[groupOf(s)], (s) => groupOf(s) === 0); yield; }
    for (const k of this.layered ? [0, 3, 1, 2, 4] : [1, 0, 2, 3, 4]) { let n = 0; for (const i of groups[k]) { out.index.push(i); if (++n % 8000 === 0) yield; } }
    yield;
    const [solid, , , pane, clear] = groups.map((g) => g.length);
    const n = out.position.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n * 3; i++) {
      if (i % 15000 === 14999) yield;
      const m = out.mat[4 * ((i / 3) | 0)];
      if (m === MAT.blob) continue;
      const a = i % 3;
      if (out.position[i] < min[a]) min[a] = out.position[i];
      if (out.position[i] > max[a]) max[a] = out.position[i];
    }
    const packed = {};
    for (const [key, Type] of [['position', Float32Array], ['normal', Int16Array], ['mat', Uint8Array], ['col', Uint8Array], ['extra', Float32Array], ['tags', Uint8Array], ['part', Uint16Array]]) {
      yield;
      packed[key] = new Type(out[key]);
    }
    yield;
    const index = n > 65535 ? new Uint32Array(out.index) : new Uint16Array(out.index);
    yield;
    return {
      ...packed, index, glass: clear, split: this.layered ? solid + pane : out.index.length - clear, bounds: [min, max], skins: skins.length,
    };
  }
}

/** Weld positions; returns vertex → welded id and the number of ids. */
export function weld(pos, eps = 1e-4) {
  const n = pos.length / 3;
  const id = new Int32Array(n);
  let size = 16;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);                // open addressing: slot → first vertex of the id
  let count = 0;
  const Q = new Int32Array(n * 3);
  for (let i = 0; i < n * 3; i++) Q[i] = Math.round(pos[i] / eps);
  for (let i = 0; i < n; i++) {
    const x = Q[3 * i]; const y = Q[3 * i + 1]; const z = Q[3 * i + 2];
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
    h = (h ^ (h >>> 13)) & (size - 1);
    for (;;) {
      const v = table[h];
      if (v < 0) { table[h] = i; id[i] = count++; break; }
      if (Q[3 * v] === x && Q[3 * v + 1] === y && Q[3 * v + 2] === z) { id[i] = id[v]; break; }
      h = (h + 1) & (size - 1);
    }
  }
  return { id, count };
}

/** Index group of a style: solid, contact shadow, lettering, opaque glass, clear glass. */
const groupOf = (s) => (s.mat === MAT.glass ? (s.shade > CLEAR ? 4 : 3) : s.mat === MAT.text || s.mat === MAT.seam || s.mat === MAT.blur ? 2 : s.mat === MAT.blob ? 1 : 0);

/** Adds vertices [position ×3, normal ×3, uv ×3] to `out`, each once per style. */
function writer(out, part) {
  const known = new Map();
  let last = null; let prefix = '';
  return (s, v) => {
    if (s !== last) { last = s; prefix = styleKey(s); }
    let name = prefix;
    for (let i = 0; i < 9; i++) name += ',' + Math.round(v[i] * (i < 3 ? 1e5 : i < 6 ? 400 : 1e4));
    let i = known.get(name);
    if (i !== undefined) return i;
    known.set(name, (i = out.position.length / 3));
    out.position.push(v[0], v[1], v[2]);
    out.normal.push(Math.round(v[3] * 32767), Math.round(v[4] * 32767), Math.round(v[5] * 32767), 0);
    out.mat.push(s.mat, s.lamp, s.move, s.seat);
    out.col.push(s.rgb[0], s.rgb[1], s.rgb[2], s.shade);
    out.extra.push(v[6], v[7], v[8]);
    out.tags.push(s.tag);
    out.part.push(part);
    return i;
  };
}

const styleKey = (s) => `${s.mat},${s.lamp},${s.move},${s.seat},${s.rgb},${s.shade},${s.tag}`;
/** Triangles handled between two yields. */
const SLICE = 350;

function* finishChunk(c, out, groups) {
  const { pos, uv, tris, styles } = c;
  const { id, count } = weld(pos);
  if (tris.length > 9 * SLICE) yield;
  const nt = tris.length / 3;
  const fn = new Float32Array(nt * 3);
  const angle = new Float32Array(nt * 3);
  const used = new Uint8Array(nt);
  const start = new Int32Array(count + 1);
  for (let t = 0; t < nt; t++) {
    const a = tris[3 * t]; const b = tris[3 * t + 1]; const d = tris[3 * t + 2];
    if (id[a] === id[b] || id[b] === id[d] || id[a] === id[d]) continue;
    const ax = pos[3 * a]; const ay = pos[3 * a + 1]; const az = pos[3 * a + 2];
    const ux = pos[3 * b] - ax; const uy = pos[3 * b + 1] - ay; const uz = pos[3 * b + 2] - az;
    const vx = pos[3 * d] - ax; const vy = pos[3 * d + 1] - ay; const vz = pos[3 * d + 2] - az;
    const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    used[t] = 1;
    if (len > 1e-9) {
      fn[3 * t] = nx / len; fn[3 * t + 1] = ny / len; fn[3 * t + 2] = nz / len;
      const A = Math.atan2(len, ux * vx + uy * vy + uz * vz);
      const B = Math.atan2(len, -(ux * (vx - ux) + uy * (vy - uy) + uz * (vz - uz)));
      angle[3 * t] = A; angle[3 * t + 1] = B; angle[3 * t + 2] = Math.PI - A - B;
    }
    start[id[a] + 1]++; start[id[b] + 1]++; start[id[d] + 1]++;
  }
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const fill = start.slice();
  const corners = new Int32Array(start[count]);
  for (let i = 0; i < nt * 3; i++) if (used[(i / 3) | 0]) corners[fill[id[tris[i]]]++] = i;
  if (nt > SLICE) yield;

  // Vertices already written for a welded point, as a linked list, compared field by field.
  const head = new Int32Array(count).fill(-1);
  const made = [];                                            // next, style, normal ×3, uv ×3, output index
  const ids = new Map(); const names = new Map();
  let last = null; let lastId = 0;
  let done = 0;
  for (let t = 0; t < nt; t++) {
    if (!used[t]) continue;
    if (++done % SLICE === 0) yield;
    const s = styles[t];
    if (s !== last) {
      last = s;
      lastId = ids.get(s);
      if (lastId === undefined) {
        const name = styleKey(s);
        lastId = names.get(name);
        if (lastId === undefined) names.set(name, (lastId = names.size));
        ids.set(s, lastId);
      }
    }
    const target = groups[groupOf(s)];
    const fx = fn[3 * t]; const fy = fn[3 * t + 1]; const fz = fn[3 * t + 2];
    for (let k = 0; k < 3; k++) {
      const i = tris[3 * t + k]; const w = id[i];
      let nx = 0; let ny = 0; let nz = 0;
      for (let q = start[w]; q < start[w + 1]; q++) {
        const o = corners[q]; const f = (o / 3) | 0;
        if (f !== t && fx * fn[3 * f] + fy * fn[3 * f + 1] + fz * fn[3 * f + 2] < c.cos) continue;
        const a = angle[o];
        nx += fn[3 * f] * a; ny += fn[3 * f + 1] * a; nz += fn[3 * f + 2] * a;
      }
      let len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len < 1e-6) { nx = 0; ny = 1; nz = 0; len = 1; }
      const qx = Math.round((nx / len) * 32767); const qy = Math.round((ny / len) * 32767); const qz = Math.round((nz / len) * 32767);
      const u = uv[3 * i]; const v = uv[3 * i + 1]; const e = uv[3 * i + 2];
      let m = head[w];
      while (m >= 0 && !(made[m + 1] === lastId && Math.abs(made[m + 2] - qx) + Math.abs(made[m + 3] - qy) + Math.abs(made[m + 4] - qz) < 150
        && Math.abs(made[m + 5] - u) + Math.abs(made[m + 6] - v) + Math.abs(made[m + 7] - e) < 1e-4)) m = made[m];
      if (m < 0) {
        m = made.length;
        const n = out.position.length / 3;
        made.push(head[w], lastId, qx, qy, qz, u, v, e, n);
        head[w] = m;
        out.position.push(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
        out.normal.push(qx, qy, qz, 0);
        out.mat.push(s.mat, s.lamp, s.move, s.seat);
        out.col.push(s.rgb[0], s.rgb[1], s.rgb[2], s.shade);
        out.extra.push(u, v, e);
        out.tags.push(s.tag);
        out.part.push(c.part);
      }
      target.push(made[m + 8]);
    }
  }
}

// --- primitives ------------------------------------------------------------------------

const same = (p) => p;

/**
 * Box with chamfered edges (44 triangles; 12 when `c` is 0).
 * @param {Builder} b @param {number[]} at centre @param {number[]} size x, y, z
 * @param {number} c chamfer @param {object} s style
 * @param {{ map?: (p: number[]) => number[], crease?: number, taper?: number[] }} [o] `map` moves the
 *   points (relative to the centre) before they are placed; `taper`: x and z scale at the top
 */
export function box(b, at, size, c, s, { map = same, crease = c ? 60 : 30, taper = [1, 1], extra = [0, 0, 0] } = {}) {
  const k = b.chunk(crease);
  const h = [size[0] / 2, size[1] / 2, size[2] / 2];
  const put = (x, y, z) => {
    const t = (y / (h[1] || 1)) * 0.5 + 0.5;
    const p = map([x * (1 + (taper[0] - 1) * t), y, z * (1 + (taper[1] - 1) * t)]);
    return k.v(p[0] + at[0], p[1] + at[1], p[2] + at[2], extra[0], extra[1], extra[2]);
  };
  // Three vertices per corner, one on each face.
  const id = [];
  for (let i = 0; i < 8; i++) {
    const sx = i & 1 ? 1 : -1; const sy = i & 2 ? 1 : -1; const sz = i & 4 ? 1 : -1;
    if (c) {
      id.push([put(sx * h[0], sy * (h[1] - c), sz * (h[2] - c)), put(sx * (h[0] - c), sy * h[1], sz * (h[2] - c)), put(sx * (h[0] - c), sy * (h[1] - c), sz * h[2])]);
    } else {
      const p = put(sx * h[0], sy * h[1], sz * h[2]);
      id.push([p, p, p]);
    }
  }
  // The box is convex: turn every face so that it looks away from the centre.
  const at3 = (i) => [k.pos[3 * i] - (k.mirror ? -at[0] : at[0]), k.pos[3 * i + 1] - at[1], k.pos[3 * i + 2] - at[2]];
  const out = (p, q, r, t) => {
    const [A, B, C] = [at3(p), at3(q), at3(r)];
    const n = cross(sub(B, A), sub(C, A));
    const away = n[0] * (A[0] + C[0]) + n[1] * (A[1] + C[1]) + n[2] * (A[2] + C[2]) > 0;
    const fine = away !== k.mirror;
    if (t === undefined) k.tri(p, fine ? q : r, fine ? r : q, s);
    else k.quad(p, fine ? q : t, r, fine ? t : q, s);
  };
  for (const [a, i0, i1, i2, i3] of [[0, 1, 3, 7, 5], [0, 0, 4, 6, 2], [1, 2, 6, 7, 3], [1, 0, 1, 5, 4], [2, 4, 5, 7, 6], [2, 0, 2, 3, 1]]) {
    out(id[i0][a], id[i1][a], id[i2][a], id[i3][a]);
  }
  if (!c) return;
  for (let axis = 0; axis < 3; axis++) {
    const [a, d] = [0, 1, 2].filter((n) => n !== axis);
    for (let i = 0; i < 8; i++) {
      const j = i | (1 << axis);
      if (i !== j) out(id[i][a], id[j][a], id[j][d], id[i][d]);
    }
  }
  for (let i = 0; i < 8; i++) out(id[i][0], id[i][1], id[i][2]);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Tube through `points` with an elliptical section: `radii` a number, or per point a number or
 * `[across, up]`. `up` orients the section. Closed by flat caps.
 */
export function tube(b, points, radii, sides, s, { up = [0, 1, 0], caps = true, crease = 50, squash = 0, extra = [0, 0, 0] } = {}) {
  const k = b.chunk(crease);
  const rings = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)]; const d = points[Math.min(points.length - 1, i + 1)];
    const dir = unit(sub(d, a));
    let right = cross(dir, up);
    if (Math.hypot(...right) < 1e-3) right = cross(dir, [0, 0, 1]);
    right = unit(right);
    const top = cross(right, dir);
    const r = Array.isArray(radii) ? radii[i] : radii;
    const [rx, ry] = Array.isArray(r) ? r : [r, r];
    const ring = [];
    for (let j = 0; j < sides; j++) {
      const t = ((j + 0.5) / sides) * Math.PI * 2;
      let cx = Math.cos(t); let cy = Math.sin(t);
      if (squash) {                                  // towards a rounded rectangle
        const m = 1 / Math.max(Math.abs(cx), Math.abs(cy));
        cx *= 1 + (m - 1) * squash; cy *= 1 + (m - 1) * squash;
      }
      ring.push(k.v(p[0] + right[0] * cx * rx + top[0] * cy * ry, p[1] + right[1] * cx * rx + top[1] * cy * ry,
        p[2] + right[2] * cx * rx + top[2] * cy * ry, extra[0], extra[1], extra[2]));
    }
    return ring;
  });
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < sides; j++) {
      const n = (j + 1) % sides;
      k.quad(rings[i][j], rings[i + 1][j], rings[i + 1][n], rings[i][n], s);
    }
  }
  if (!caps) return;
  const last = rings[rings.length - 1];
  for (let j = 1; j + 1 < sides; j++) {
    k.tri(rings[0][0], rings[0][j], rings[0][j + 1], s);
    k.tri(last[0], last[j + 1], last[j], s);
  }
}

/**
 * Rounded body between an ellipsoid (`k` = 1) and a box (`k` towards 0): mirror housings, handles, lamps on stalks.
 * `cut` flattens it at that share of its depth, on the side of +Z.
 */
export function pod(b, at, r, nu, nv, s, { k = 0.5, cut = 1, map = same, taper = 0, extra = [0, 0, 0] } = {}) {
  const c = b.chunk(cut < 1 ? 50 : 80);
  const e = (v) => Math.sign(v) * Math.abs(v) ** k;
  c.grid(nu, nv, (i, j) => {
    const a = (i / nu) * Math.PI * 2; const l = -Math.PI / 2 + Math.PI * (j / nv);
    const w = Math.abs(Math.cos(l)) ** k;
    const y = e(Math.sin(l));
    const t = 1 + taper * y;
    const p = map([w * e(Math.sin(a)) * r[0] * t, y * r[1], Math.min(w * e(Math.cos(a)) * t, cut) * r[2]]);
    return [p[0] + at[0], p[1] + at[1], p[2] + at[2], ...extra];
  }, s);
}

/** Ellipsoid. `from`, `to` in radians of latitude cut it (open). `pick(latitude, longitude)` may vary the style. */
export function ball(b, at, r, nu, nv, s, { from = -Math.PI / 2, to = Math.PI / 2, map = same, extra = [0, 0, 0] } = {}) {
  const k = b.chunk(80);
  k.grid(nu, nv, (i, j) => {
    const a = (i / nu) * Math.PI * 2; const e = from + (to - from) * (j / nv);
    const p = map([Math.cos(e) * Math.sin(a) * r[0], Math.sin(e) * r[1], Math.cos(e) * Math.cos(a) * r[2]]);
    return [p[0] + at[0], p[1] + at[1], p[2] + at[2], extra[0], extra[1], extra[2]];
  }, typeof s === 'function' ? (i, j) => s(from + (to - from) * ((j + 0.5) / nv), (i + 0.5) / nu) : s);
}

/** Rotation about the x axis by `a` (positive tips the top backwards, +Z), for the `map` options. */
export const tiltX = (a) => {
  const c = Math.cos(a); const s = Math.sin(a);
  return ([x, y, z]) => [x, y * c - z * s, y * s + z * c];
};

/** Closed-surface check: number of edges not shared by exactly two opposite triangles. */
export function openEdges(position, index, eps = 1e-4) {
  const { id } = weld(position, eps);
  const edges = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const v = [id[index[t]], id[index[t + 1]], id[index[t + 2]]];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    for (let k = 0; k < 3; k++) {
      const a = v[k]; const b = v[(k + 1) % 3];
      const key = a < b ? a + ',' + b : b + ',' + a;
      edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1));
    }
  }
  let open = 0;
  for (const n of edges.values()) if (n !== 0) open++;
  return open;
}

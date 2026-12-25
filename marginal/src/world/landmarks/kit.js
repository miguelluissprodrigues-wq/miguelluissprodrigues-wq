/**
 * Kit: writes the packed vertices of one model from boxes, prisms, cylinders, roofs and strips. No three, runs in Node.
 *
 * A kit has a frame (`shape.js`): everything is given in local metres, x right, y up from the base, z to the back, and
 * comes out in world coordinates. While `kit.cast` is true, triangles also go to the shadow proxy.
 * `kit.pushFrame(x, y, z, turn)` … `popFrame()` nest a part turned clockwise by `turn` radians.
 */
import { triangulate } from '../buildings/roofs.js';
import { edge } from './shape.js';

const STRIDE = { position: 3, normal: 4, aUv: 2, aLook: 4, aTint: 4 };
const UP = [0, 1, 0];
const LIMIT = 32767;                                // of `aUv`, in centimetres
const WRAP = 300;                                   // metres of outline after which u starts again at 0

export class Kit {
  /** @param {{ x, y, z, heading }} frame @param {{ detail?: number }} [o] detail: 2 full, 1 near on small tiers, 0 LOD1 */
  constructor(frame, { detail = 2 } = {}) {
    this.detail = detail;
    this.frames = [];
    this.size = 2048;
    this.n = 0;
    this.position = new Float32Array(this.size * 3);
    this.normal = new Int8Array(this.size * 4);
    this.aUv = new Int16Array(this.size * 2);
    this.aLook = new Uint8Array(this.size * 4);
    this.aTint = new Uint8Array(this.size * 4);
    this.index = [];
    this.shadow = [];                               // indices into the same vertices
    this.cast = true;
    this.lamps = [];                                // { x, y, z, color, size, strength } world: glow sprites
    this.doors = [];                                // { x, y, z, w, h } world: foot and size of every doorway and window with a frame, for tests
    this.clamped = 0;                               // vertices whose u or v did not fit: 0 in a sound model
    this._set(frame);
  }

  _set(f) {
    this.frame = f;
    this.c = Math.cos(f.heading);
    this.s = Math.sin(f.heading);
  }

  pushFrame(x, y, z, turn = 0) {
    this.frames.push(this.frame);
    const p = this.point(x, y, z);
    this._set({ x: p[0], y: p[1], z: p[2], heading: this.frame.heading + turn });
    return this;
  }

  popFrame() {
    this._set(this.frames.pop());
    return this;
  }

  /** World coordinates of a local point. */
  point(x, y, z) {
    const { frame: f, c, s } = this;
    return [f.x + x * c - z * s, f.y + y, f.z + x * s + z * c];
  }

  _grow() {
    this.size *= 2;
    for (const [name, k] of Object.entries(STRIDE)) {
      const next = new this[name].constructor(this.size * k);
      next.set(this[name]);
      this[name] = next;
    }
  }

  /** One vertex: local position and normal, u and v in metres. */
  vertex(p, n, u, v, look) {
    if (this.n === this.size) this._grow();
    const i = this.n++;
    const { frame: f, c, s } = this;
    this.position[3 * i] = f.x + p[0] * c - p[2] * s;
    this.position[3 * i + 1] = f.y + p[1];
    this.position[3 * i + 2] = f.z + p[0] * s + p[2] * c;
    this.normal[4 * i] = Math.round((n[0] * c - n[2] * s) * 127);
    this.normal[4 * i + 1] = Math.round(n[1] * 127);
    this.normal[4 * i + 2] = Math.round((n[0] * s + n[2] * c) * 127);
    const [cu, cv] = [Math.round(u * 100), Math.round(v * 100)];
    if (Math.abs(cu) > LIMIT || Math.abs(cv) > LIMIT) this.clamped++;
    this.aUv[2 * i] = Math.max(-LIMIT, Math.min(LIMIT, cu));
    this.aUv[2 * i + 1] = Math.max(-LIMIT, Math.min(LIMIT, cv));
    for (let k = 0; k < 4; k++) {
      this.aLook[4 * i + k] = look.code[k];
      this.aTint[4 * i + k] = look.color[k];
    }
    return i;
  }

  tri(a, b, c) {
    this.index.push(a, b, c);
    if (this.cast) this.shadow.push(a, b, c);
  }

  /**
   * A flat polygon with corners in order, counter-clockwise seen from its front, filled as a fan from the first one (which must see
   * all others); `uv` per corner, or metres in its plane.
   */
  face(look, points, uv = null) {
    let n = [0, 0, 0];                               // Newell: right for any flat outline
    points.forEach((p, k) => {
      const q = points[(k + 1) % points.length];
      n[0] += (p[1] - q[1]) * (p[2] + q[2]);
      n[1] += (p[2] - q[2]) * (p[0] + q[0]);
      n[2] += (p[0] - q[0]) * (p[1] + q[1]);
    });
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    n = n.map((v) => v / l);
    // u runs along the horizontal of the plane, v up its slope.
    let t = [n[2], 0, -n[0]];
    const h = Math.hypot(t[0], t[2]);
    t = h > 1e-3 ? [t[0] / h, 0, t[2] / h] : [1, 0, 0];
    const w = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    const first = this.n;
    points.forEach((p, k) => {
      const q = uv ? uv[k] : [p[0] * t[0] + p[2] * t[2], (p[0] * w[0] + p[1] * w[1] + p[2] * w[2])];
      this.vertex(p, n, q[0], q[1], look);
    });
    for (let k = 1; k + 1 < points.length; k++) this.tri(first, first + k, first + k + 1);
  }

  /** The same polygon with its back visible too. */
  sheet(look, points, uv = null) {
    this.face(look, points, uv);
    this.face(look, points.slice().reverse(), uv && uv.slice().reverse());
  }

  /** Upright quad from p to q ([x, z]), front on the outward side of the edge p → q. */
  wall(look, p, q, y0, y1, uv = null) {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-3 || y1 - y0 < 1e-3) return;
    const [u0, v0, u1, v1] = uv || [0, y0, l, y1];
    this.face(look, [[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  }

  /** Horizontal polygon at height y, looking up (or down). `rings`: outer ring first, then holes. */
  flat(look, rings, y, down = false) {
    const first = this.n;
    const n = down ? [0, -1, 0] : UP;
    for (const r of rings) for (const p of r) this.vertex([p[0], y, p[1]], n, p[0], p[1], look);
    for (const [a, b, c] of triangulate(rings)) {
      if (down) this.tri(first + a, first + c, first + b);
      else this.tri(first + a, first + b, first + c);
    }
  }

  /**
   * Walls of a ring from y0 to y1; `top` ring for sloping walls. Options: `cap`, `base` looks of the lids (null: open),
   * `smooth` normals of a round thing.
   */
  prism(look, ring, y0, y1, { top = ring, cap = look, base = null, smooth = false } = {}) {
    const n = ring.length;
    let u = 0;
    if (smooth) {
      const cx = ring.reduce((s, p) => s + p[0], 0) / n;
      const cz = ring.reduce((s, p) => s + p[1], 0) / n;
      const first = this.n;
      const r0 = Math.hypot(ring[0][0] - cx, ring[0][1] - cz);
      const slope = (r0 - Math.hypot(top[0][0] - cx, top[0][1] - cz)) / Math.max(y1 - y0, 1e-3);
      const k1 = 1 / Math.hypot(1, slope);
      for (let k = 0; k <= n; k++) {
        const p = ring[k % n];
        const q = top[k % n];
        const l = Math.hypot(p[0] - cx, p[1] - cz) || 1;
        const l2 = Math.hypot(q[0] - cx, q[1] - cz);
        const [ex, ez] = r0 > 1e-3 ? [(p[0] - cx) / l, (p[1] - cz) / l] : [(q[0] - cx) / l2, (q[1] - cz) / l2];
        const m = [ex * k1, slope * k1, ez * k1];
        this.vertex([p[0], y0, p[1]], m, u, y0, look);
        this.vertex([q[0], y1, q[1]], m, u, y1, look);
        const w = ring[(k + 1) % n];
        u += Math.hypot(w[0] - p[0], w[1] - p[1]);
      }
      for (let k = 0; k < n; k++) {
        const a = first + 2 * k;
        this.tri(a, a + 2, a + 3);
        this.tri(a, a + 3, a + 1);
      }
    } else {
      for (let k = 0; k < n; k++) {
        const p = ring[k];
        const q = ring[(k + 1) % n];
        const a = top[k];
        const b = top[(k + 1) % n];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (l < 1e-3) continue;
        if (u + l > WRAP) u = 0;                     // starts at a corner, where nobody sees it
        this.face(look, [[p[0], y0, p[1]], [q[0], y0, q[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [[u, y0], [u + l, y0], [u + l, y1], [u, y1]]);
        u += l;
      }
    }
    if (cap) this.flat(cap, [top], y1);
    if (base) this.flat(base, [ring], y0, true);
  }

  /** Box standing at y, centred on (x, z): width along x, depth along z, turned by `turn`. */
  box(look, x, y, z, w, h, d, { turn = 0, cap = look, base = null } = {}) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const ring = [[-w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2]].map(([a, b]) => [x + a * c - b * s, z + a * s + b * c]);
    this.prism(look, ring, y, y + h, { cap, base });
  }

  /** Upright cylinder or cone with `n` sides. */
  tube(look, x, y, z, r0, r1, h, n = 10, { cap = look, base = null, smooth = true, turn = Math.PI / n } = {}) {
    const ring = (r) => Array.from({ length: n }, (_, k) => {
      const a = turn - (k * 2 * Math.PI) / n;
      return [x + r * Math.sin(a), z - r * Math.cos(a)];
    });
    this.prism(look, ring(r0), y, y + h, { top: ring(r1), cap: r1 > 1e-3 ? cap : null, base, smooth });
  }

  /** Dome (a quarter turn of rings) of radius r and height h. */
  dome(look, x, y, z, r, h, n = 10, rings = 4) {
    for (let k = 0; k < rings; k++) {
      const a = (k / rings) * Math.PI / 2;
      const b = ((k + 1) / rings) * Math.PI / 2;
      this.tube(look, x, y + h * Math.sin(a), z, r * Math.cos(a), r * Math.cos(b), h * (Math.sin(b) - Math.sin(a)), n, { cap: null });
    }
  }

  /** Square bar between two local points. */
  rod(look, p, q, t = 0.06) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const l = Math.hypot(...d);
    if (l < 1e-3) return;
    const f = d.map((v) => v / l);
    const side = Math.abs(f[1]) > 0.95 ? [1, 0, 0] : [f[2] / Math.hypot(f[0], f[2]), 0, -f[0] / Math.hypot(f[0], f[2])];
    const up = [f[1] * side[2] - f[2] * side[1], f[2] * side[0] - f[0] * side[2], f[0] * side[1] - f[1] * side[0]];
    const at = (o, a, b) => [0, 1, 2].map((k) => o[k] + side[k] * a * t / 2 + up[k] * b * t / 2);
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [a, b] = c[k];
      const [e, g] = c[(k + 1) % 4];
      this.face(look, [at(p, a, b), at(p, e, g), at(q, e, g), at(q, a, b)], [[0, 0], [t, 0], [t, l], [0, l]]);
    }
  }

  /** Gable roof over a rectangle centred on (x, z): ridge along z unless `across`; `over` = overhang; with gable walls. */
  gable(look, x, y, z, w, d, rise, { over = 0.35, wall = null, across = false } = {}) {
    this.pushFrame(x, y, z, across ? Math.PI / 2 : 0);
    const [hw, hd] = across ? [d / 2, w / 2] : [w / 2, d / 2];
    const drop = (rise / hw) * over;
    const e = hw + over;
    const g = hd + over;
    const t = 0.1;
    for (const s of [-1, 1]) {
      const a = [s * e, -drop, s * g];
      const b = [s * e, -drop, -s * g];
      const c = [0, rise, -s * g];
      const f = [0, rise, s * g];
      const l = Math.hypot(e, rise + drop);
      this.face(look, [a, b, c, f], [[0, l], [2 * g, l], [2 * g, 0], [0, 0]]);
      const low = (p) => [p[0], p[1] - t, p[2]];
      const cast = this.cast;
      this.cast = false;
      this.face(L_UNDER, [low(b), low(a), low(f), low(c)]);
      this.face(L_UNDER, [low(a), low(b), b, a]);
      this.face(L_UNDER, [low(b), low(c), c, b]);
      this.face(L_UNDER, [low(f), low(a), a, f]);
      this.cast = cast;
    }
    if (wall) {
      this.face(wall, [[hw, 0, -hd], [-hw, 0, -hd], [0, rise, -hd]]);
      this.face(wall, [[-hw, 0, hd], [hw, 0, hd], [0, rise, hd]]);
    }
    this.popFrame();
  }

  /** A part of a ring's walls as a band standing `out` metres before them: string courses, cornices. */
  band(look, ring, y0, y1, out, { closed = true } = {}) {
    const n = ring.length;
    for (let k = 0; k < (closed ? n : n - 1); k++) {
      const e = edge(ring, k);
      if (e.l < 0.4) continue;
      const a = [e.p[0] + e.nx * out - e.dx * out, e.p[1] + e.nz * out - e.dz * out];
      const b = [e.q[0] + e.nx * out + e.dx * out, e.q[1] + e.nz * out + e.dz * out];
      this.wall(look, a, b, y0, y1);
      this.face(look, [[a[0], y1, a[1]], [b[0], y1, b[1]], [e.q[0], y1, e.q[1]], [e.p[0], y1, e.p[1]]]);
      this.face(look, [[b[0], y0, b[1]], [a[0], y0, a[1]], [e.p[0], y0, e.p[1]], [e.q[0], y0, e.q[1]]]);
    }
  }

  /** A lettered board (or bare letters) of the atlas on an upright quad; (x, y, z) is its middle, front to −z of `turn`. */
  board(sign, x, y, z, w, h, { turn = 0, light = 0, back = null } = {}) {
    const s = { code: [9, 0, light, 0], color: [255, 255, 255, 0] };
    this.pushFrame(x, y, z, turn);
    const [u0, v0, u1, v1] = sign.uv;
    this.face(s, [[w / 2, -h / 2, 0], [-w / 2, -h / 2, 0], [-w / 2, h / 2, 0], [w / 2, h / 2, 0]],
      [[u0 * 100, v1 * 100], [u1 * 100, v1 * 100], [u1 * 100, v0 * 100], [u0 * 100, v0 * 100]]);
    if (back) this.box(back, 0, -h / 2 - 0.03, 0.055, w + 0.06, h + 0.06, 0.1, {});
    this.popFrame();
  }

  /** A glow that shows at night: a sprite round a lamp. Strength is linear light, size metres. */
  glow(x, y, z, { color = [1, 0.72, 0.4], size = 1.2, strength = 3, day = 0 } = {}) {
    const [wx, wy, wz] = this.point(x, y, z);
    this.lamps.push({ x: wx, y: wy, z: wz, color, size, strength, day });
  }

  /** @returns {{ vertices, attributes, index, shadow, box, lamps, triangles } | null} typed arrays of what was written */
  take() {
    const { n } = this;
    if (!n) return null;
    const attributes = {};
    for (const [name, k] of Object.entries(STRIDE)) {
      attributes[name] = { array: this[name].slice(0, n * k), itemSize: k, normalized: name === 'normal' };
    }
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const p = attributes.position.array;
    for (let i = 0; i < p.length; i++) {
      const k = i % 3;
      if (p[i] < box[k]) box[k] = p[i];
      if (p[i] > box[k + 3]) box[k + 3] = p[i];
    }
    return { vertices: n, clamped: this.clamped, attributes, index: Uint32Array.from(this.index), shadow: Uint32Array.from(this.shadow), box, lamps: this.lamps, triangles: this.index.length / 3 };
  }
}

/** Underside of roofs: painted boards. */
const L_UNDER = { code: [6, 0, 0, 0], color: [214, 205, 186, 0] };

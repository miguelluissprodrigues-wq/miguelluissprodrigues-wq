/**
 * Small modelling kit for street furniture. Frame: origin on the ground, front −Z, right +X, metres. Every vertex
 * carries a colour (sRGB), a place in the sign atlas and a code (`P`). No DOM, runs in Node.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import { rgb } from './writer.js';

/** What a vertex of a prop is made of: `aCode.x`. */
export const P = {
  PAINT: 0, METAL: 1, ATLAS: 2, LAMP: 3, LENS: 4, WOOD: 5, HUE: 6, CLOTH: 7, CONCRETE: 8, STRIP: 9,
};

/** Rectangles of the sign atlas, in shares of its size: x, y (from the top), width, height. */
export const ATLAS = {
  stop: [0, 0, 0.5, 0.5], giveWay: [0.5, 0, 0.5, 0.5], crossing: [0, 0.5, 0.375, 0.375], bus: [0.375, 0.5, 0.25, 0.375],
  timetable: [0.625, 0.5, 0.1875, 0.375], glass: [0, 0.875, 0.125, 0.125], paper: [0.125, 0.875, 0.125, 0.125], pack: [0.25, 0.875, 0.125, 0.125],
  manRed: [0.8125, 0.5, 0.1875, 0.1875], manGreen: [0.8125, 0.6875, 0.1875, 0.1875], bin: [0.375, 0.875, 0.125, 0.125],
};

export class ModelWriter {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.k = [];
    this.i = [];
    this.set('#808080');
  }

  /** Colour and code of what follows. `lens`: second byte of the code. Returns this. */
  set(hex, code = P.PAINT, lens = 0) {
    this.colour = typeof hex === 'string' ? rgb(hex) : hex;
    this.code = code;
    this.lens = lens;
    return this;
  }

  get triangles() {
    return this.i.length / 3;
  }

  vertex(p, n, u = 0, v = 0) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.c.push(this.colour[0], this.colour[1], this.colour[2], 255);
    this.k.push(this.code, this.lens, 0, 0);
    return this.p.length / 3 - 1;
  }

  /** Convex polygon, counter-clockwise from its front. `uv`: a pair per corner. */
  poly(points, uv = null, normal = null) {
    let n = normal;
    if (!n) {
      n = [0, 0, 0];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [a, b] = [points[j], points[i]];
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      const l = Math.hypot(...n);
      if (l < 1e-9) return this;
      n = n.map((v) => v / l);
    }
    const first = points.map((p, k) => this.vertex(p, n, uv ? uv[k][0] : 0, uv ? uv[k][1] : 0))[0];
    for (let k = 2; k < points.length; k++) this.i.push(first, first + k - 1, first + k);
    return this;
  }

  /** Box by centre and full sizes. `faces`: any of 'tbnswe' (top, bottom, −z, +z, −x, +x). */
  box(x, y, z, sx, sy, sz, faces = 'tbnswe') {
    const [x0, x1, y0, y1, z0, z1] = [x - sx / 2, x + sx / 2, y - sy / 2, y + sy / 2, z - sz / 2, z + sz / 2];
    if (faces.includes('t')) this.poly([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]);
    if (faces.includes('b')) this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
    if (faces.includes('s')) this.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    if (faces.includes('n')) this.poly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    if (faces.includes('e')) this.poly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    if (faces.includes('w')) this.poly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    return this;
  }

  /**
   * Turned shape around an upright axis: `profile` = `[radius, y]` from the bottom up, smooth normals round the axis.
   * `top` closes the upper end.
   */
  lathe(x, z, profile, sides, { top = true, flat = false } = {}) {
    for (let r = 1; r < profile.length; r++) {
      const [r0, y0] = profile[r - 1];
      const [r1, y1] = profile[r];
      const l = Math.hypot(y1 - y0, r1 - r0) || 1;
      const [out, up] = [(y1 - y0) / l, (r0 - r1) / l];
      const ring = [];
      for (let k = 0; k <= sides; k++) {
        const a = (2 * Math.PI * k) / sides;
        const [c, s] = [Math.cos(a), -Math.sin(a)];
        ring.push([c, s]);
      }
      for (let k = 0; k < sides; k++) {
        const [a, b] = [ring[k], ring[k + 1]];
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const ml = Math.hypot(...m);
        const na = flat ? [m[0] / ml, m[1] / ml] : a;
        const nb = flat ? na : b;
        const i = this.vertex([x + a[0] * r0, y0, z + a[1] * r0], [na[0] * out, up, na[1] * out]);
        this.vertex([x + b[0] * r0, y0, z + b[1] * r0], [nb[0] * out, up, nb[1] * out]);
        this.vertex([x + b[0] * r1, y1, z + b[1] * r1], [nb[0] * out, up, nb[1] * out]);
        this.vertex([x + a[0] * r1, y1, z + a[1] * r1], [na[0] * out, up, na[1] * out]);
        if (r0 > 1e-4) this.i.push(i, i + 1, i + 2);
        if (r1 > 1e-4) this.i.push(i, i + 2, i + 3);
      }
    }
    const [r, y] = profile[profile.length - 1];
    if (top && r > 1e-4) {
      this.poly(Array.from({ length: sides }, (_, k) => {
        const a = (2 * Math.PI * k) / sides;
        return [x + Math.cos(a) * r, y, z - Math.sin(a) * r];
      }), null, [0, 1, 0]);
    }
    return this;
  }

  /** Round bar through points `[x, y, z]`, radius per point or one for all. */
  tube(points, radius, sides) {
    const n = points.length;
    const rings = [];
    let side = null;
    for (let k = 0; k < n; k++) {
      const a = points[Math.max(0, k - 1)];
      const b = points[Math.min(n - 1, k + 1)];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(...d);
      const t = d.map((v) => v / l);
      const ref = side || (Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
      const dot = ref[0] * t[0] + ref[1] * t[1] + ref[2] * t[2];
      let u = ref.map((v, i) => v - t[i] * dot);
      const ul = Math.hypot(...u);
      u = u.map((v) => v / ul);
      side = u;
      const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      const r = Array.isArray(radius) ? radius[k] : radius;
      rings.push(Array.from({ length: sides }, (_, i) => {
        const q = (2 * Math.PI * i) / sides;
        const e = [0, 1, 2].map((c) => u[c] * Math.cos(q) + v[c] * Math.sin(q));
        return this.vertex([0, 1, 2].map((c) => points[k][c] + e[c] * r), e);
      }));
    }
    for (let k = 1; k < n; k++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.i.push(rings[k - 1][i], rings[k - 1][j], rings[k][j], rings[k - 1][i], rings[k][j], rings[k][i]);
      }
    }
    return this;
  }

  /**
   * Plate facing −Z at depth z: outline `[x, y]` as its viewer sees it (x to his right), counter-clockwise for him,
   * filled from a rectangle of the atlas; plain grey back. `x`: its middle.
   */
  plate(y, z, outline, rect, back = '#8E9498', x = 0) {
    const xs = outline.map((q) => q[0]);
    const ys = outline.map((q) => q[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [rx, ry, rw, rh] = ATLAS[rect];
    this.set('#FFFFFF', P.ATLAS);
    this.poly(outline.map(([a, b]) => [x - a, y + b, z]),
      outline.map(([a, b]) => [rx + rw * (a - x0) / (x1 - x0), 1 - (ry + rh * (y1 - b) / (y1 - y0))]), [0, 0, -1]);
    this.set(back, P.METAL);
    this.poly(outline.map(([a, b]) => [x - a, y + b, z + 0.012]).reverse(), null, [0, 0, 1]);
    return this;
  }

  /** @returns {BufferGeometry} */
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(Float32Array.from(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(Int8Array.from(this.n.flatMap((v, k) => (k % 3 === 2 ? [v * 127, 0] : [v * 127]))), 4, true));
    g.setAttribute('uv', new BufferAttribute(Float32Array.from(this.uv), 2));
    g.setAttribute('aTint', new BufferAttribute(Uint8Array.from(this.c), 4, true));
    g.setAttribute('aCode', new BufferAttribute(Uint8Array.from(this.k), 4));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

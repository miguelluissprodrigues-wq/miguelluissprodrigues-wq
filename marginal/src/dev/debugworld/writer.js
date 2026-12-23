/**
 * Growable flat-shaded triangle mesh for `debugworld`: positions, normals, vertex colours
 * (linear) and one optional float per vertex. Points are `[x, y, z]`, colours `[r, g, b]`.
 */
import { BufferAttribute, BufferGeometry, Color, ShapeUtils } from 'three';

const scratch = new Color();

/** `'#RRGGBB'` → linear `[r, g, b]`, optionally multiplied by `k`. */
export function rgb(hex, k = 1) {
  scratch.set(hex);
  return [scratch.r * k, scratch.g * k, scratch.b * k];
}

/** Colour × factor. */
export const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/** Colour a → b by t. */
export const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Returns a function that is true once every `ms` milliseconds: "time to yield". */
export function pacer(ms = 2) {
  let end = performance.now() + ms;
  return () => {
    const t = performance.now();
    if (t < end) return false;
    end = t + ms;
    return true;
  };
}

/**
 * Triangles of a polygon with holes, each counter-clockwise from above, slivers left out.
 * @param {import('three').Vector2[][]} rings outer ring, then holes; `y` holds z
 * @returns {number[][]} index triples into the concatenated rings
 */
export function trianglesUp(rings) {
  const points = rings.flat();
  const out = [];
  // three removes a repeated last point in place: give it copies.
  for (const [a, b, c] of ShapeUtils.triangulateShape(rings[0].slice(), rings.slice(1).map((r) => r.slice()))) {
    const [p, q, r] = [points[a], points[b], points[c]];
    const turn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (Math.abs(turn) < 2e-5) continue;
    out.push(turn < 0 ? [a, b, c] : [a, c, b]);           // z points south
  }
  return out;
}

export class Writer {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.levels = [];
    this.indices = [];
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  vertex(p, nx, ny, nz, c, level = -1) {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(nx, ny, nz);
    this.colors.push(c[0], c[1], c[2]);
    this.levels.push(level);
    return this.positions.length / 3 - 1;
  }

  /**
   * Flat convex polygon, counter-clockwise seen from its front. Triangles without area are
   * left out. `levels`: one float per corner.
   */
  poly(points, c, levels = null) {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {      // Newell
      const a = points[j];
      const b = points[i];
      nx += (a[1] - b[1]) * (a[2] + b[2] - 2 * points[0][2]);
      ny += (a[2] - b[2]) * (a[0] + b[0] - 2 * points[0][0]);
      nz += (a[0] - b[0]) * (a[1] + b[1] - 2 * points[0][1]);
    }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    nx /= l;
    ny /= l;
    nz /= l;
    const first = this.vertexCount;
    for (let i = 0; i < points.length; i++) this.vertex(points[i], nx, ny, nz, c, levels ? levels[i] : -1);
    for (let i = 2; i < points.length; i++) {
      if (area2(points[0], points[i - 1], points[i]) > 1e-6) this.indices.push(first, first + i - 1, first + i);
    }
  }

  /** Axis-aligned box given by its centre and full sizes. */
  box(cx, cy, cz, sx, sy, sz, c) {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const y0 = cy - sy / 2;
    const y1 = cy + sy / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;
    this.poly([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], c);
    this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c);
    this.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c);
    this.poly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], c);
    this.poly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], c);
    this.poly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], c);
  }

  /** Vertical n-sided frustum from (y0, r0) to (y1, r1); a radius of 0 makes a cone. */
  cylinder(cx, cz, y0, y1, r0, r1, n, c, { top = true, bottom = false } = {}) {
    const at = (k, y, r) => {
      const a = (2 * Math.PI * k) / n;
      return [cx + Math.cos(a) * r, y, cz - Math.sin(a) * r];
    };
    for (let k = 0; k < n; k++) {
      if (r1 === 0) this.poly([at(k, y0, r0), at(k + 1, y0, r0), [cx, y1, cz]], c);
      else if (r0 === 0) this.poly([[cx, y0, cz], at(k + 1, y1, r1), at(k, y1, r1)], c);
      else this.poly([at(k, y0, r0), at(k + 1, y0, r0), at(k + 1, y1, r1), at(k, y1, r1)], c);
    }
    const ring = Array.from({ length: n }, (_, k) => k);
    if (top && r1 > 0) this.poly(ring.map((k) => at(k, y1, r1)), c);
    if (bottom && r0 > 0) this.poly(ring.reverse().map((k) => at(k, y0, r0)), c);
  }

  /** Append index range `group` of a mesh made by the shared builders of `src/world/data`. */
  append(mesh, group, c) {
    if (!group || !group.count) return;
    const map = new Map();
    for (let k = group.start; k < group.start + group.count; k++) {
      const v = mesh.indices[k];
      let to = map.get(v);
      if (to === undefined) {
        const n = mesh.normals;
        to = this.vertex(mesh.positions.subarray(3 * v, 3 * v + 3), n[3 * v], n[3 * v + 1], n[3 * v + 2], c);
        map.set(v, to);
      }
      this.indices.push(to);
    }
  }

  /**
   * Ribbon of a given width along a polyline, level across, facing up.
   * @param {ArrayLike<number>} line x, y, z triples
   */
  ribbon(line, width, c, lift = 0) {
    const n = line.length / 3;
    const h = width / 2;
    let a = -1;
    for (let i = 0; i < n; i++) {
      const p = Math.max(i - 1, 0);
      const q = Math.min(i + 1, n - 1);
      let dx = line[3 * q] - line[3 * p];
      let dz = line[3 * q + 2] - line[3 * p + 2];
      const l = Math.hypot(dx, dz);
      if (l < 1e-6) continue;
      dx /= l;
      dz /= l;
      const x = line[3 * i];
      const y = line[3 * i + 1] + lift;
      const z = line[3 * i + 2];
      const left = this.vertex([x + dz * h, y, z - dx * h], 0, 1, 0, c);
      this.vertex([x - dz * h, y, z + dx * h], 0, 1, 0, c);
      if (a >= 0) this.indices.push(a, a + 1, left + 1, a, left + 1, left);
      a = left;
    }
  }

  /** @returns {BufferGeometry|null} null when empty. `level`: include the `aLevel` attribute */
  geometry({ level = false } = {}) {
    if (!this.indices.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(Float32Array.from(this.positions), 3));
    g.setAttribute('normal', new BufferAttribute(Float32Array.from(this.normals), 3));
    g.setAttribute('color', new BufferAttribute(Float32Array.from(this.colors), 3));
    if (level) g.setAttribute('aLevel', new BufferAttribute(Float32Array.from(this.levels), 1));
    const T = this.vertexCount > 65535 ? Uint32Array : Uint16Array;
    g.setIndex(new BufferAttribute(T.from(this.indices), 1));
    g.computeBoundingSphere();
    return g;
  }
}

function area2(a, b, c) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}

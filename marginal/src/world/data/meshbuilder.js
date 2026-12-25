/**
 * Growable triangle mesh used by the kerb and deck builders. Quads are wound so that their
 * front face looks along the given normal, whatever order the corners come in.
 */
import { hypot } from './arena.js';

const longer = (old) => {
  const next = new old.constructor(2 * old.length);
  next.set(old);
  return next;
};

export class MeshBuilder {
  /** @param {number} [room] vertices to begin with */
  constructor(room = 128) {
    this.count = 0;                                 // vertices
    this.used = 0;                                  // indices
    this.positions = new Float64Array(3 * room);
    this.normals = new Float32Array(3 * room);
    this.uvs = new Float32Array(2 * room);
    this.indices = new Uint32Array(6 * room);
    this.groups = {};
    this.single = null;                             // positions in 32 bits, for a mesh that is lent
    this.at = new Float64Array(8);                  // the vertex in hand: x, y, z, normal, u, v
  }

  /** Empty again, with the memory it has. Returns this. */
  reset() {
    this.count = 0;
    this.used = 0;
    this.groups = {};
    return this;
  }

  /** Close the current index range under a name: `groups[name] = { start, count }`. */
  endGroup(name) {
    let start = 0;
    for (const g of Object.values(this.groups)) start = Math.max(start, g.start + g.count);
    this.groups[name] = { start, count: this.used - start };
  }

  /** @returns {number} vertex index */
  vertex(x, y, z, nx, ny, nz, u, v) {
    const { at } = this;
    at[0] = x; at[1] = y; at[2] = z;
    at[3] = nx; at[4] = ny; at[5] = nz;
    at[6] = u; at[7] = v;
    return this.put(at);
  }

  /** `vertex` from a list: a number with a fraction that is handed over by itself is an object for the garbage collector. */
  put(from) {
    const at = this.count++;
    if (3 * at === this.positions.length) {
      this.positions = longer(this.positions);
      this.normals = longer(this.normals);
      this.uvs = longer(this.uvs);
    }
    const { positions: p, normals: n, uvs } = this;
    const k = 3 * at;
    p[k] = from[0]; p[k + 1] = from[1]; p[k + 2] = from[2];
    n[k] = from[3]; n[k + 1] = from[4]; n[k + 2] = from[5];
    uvs[2 * at] = from[6];
    uvs[2 * at + 1] = from[7];
    return at;
  }

  /** Triangle as it is. */
  index(a, b, c) {
    if (this.used + 3 > this.indices.length) this.indices = longer(this.indices);
    const { indices } = this;
    indices[this.used++] = a;
    indices[this.used++] = b;
    indices[this.used++] = c;
  }

  /** Triangle a, b, c facing (nx, ny, nz); skipped when degenerate. */
  triangle(a, b, c, nx, ny, nz) {
    const { at } = this;
    at[3] = nx; at[4] = ny; at[5] = nz;
    this._facing(a, b, c);
  }

  /** `triangle` towards the normal in hand. */
  _facing(a, b, c) {
    const { at } = this;
    const p = this.positions;
    const ux = p[3 * b] - p[3 * a];
    const uy = p[3 * b + 1] - p[3 * a + 1];
    const uz = p[3 * b + 2] - p[3 * a + 2];
    const vx = p[3 * c] - p[3 * a];
    const vy = p[3 * c + 1] - p[3 * a + 1];
    const vz = p[3 * c + 2] - p[3 * a + 2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-10) return;
    if (cx * at[3] + cy * at[4] + cz * at[5] >= 0) this.index(a, b, c);
    else this.index(a, c, b);
  }

  /**
   * Flat quad with corners p0…p3 in order around it (`[x, y, z]`), facing `n`, with
   * texture coordinates in metres: u from u0 to u1 along p0→p1, v from v0 to v1 along p1→p2.
   */
  quad(p0, p1, p2, p3, n, u0, u1, v0, v1) {
    const { at } = this;
    at[3] = n[0]; at[4] = n[1]; at[5] = n[2];
    const a = this._corner(p0, u0, v0);
    const b = this._corner(p1, u1, v0);
    const c = this._corner(p2, u1, v1);
    const d = this._corner(p3, u0, v1);
    this._facing(a, b, c);
    this._facing(a, c, d);
  }

  _corner(p, u, v) {
    const { at } = this;
    at[0] = p[0]; at[1] = p[1]; at[2] = p[2];
    at[6] = u; at[7] = v;
    return this.put(at);
  }

  /** Typed-array mesh. @param {boolean} [lent] views of this builder's own memory, true until it is written to again */
  finish(lent = false) {
    const cut = (a, n) => (lent ? a.subarray(0, n) : a.slice(0, n));
    let positions = this.positions.subarray(0, 3 * this.count);
    if (lent) {
      if (!this.single || this.single.length < positions.length) this.single = new Float32Array(this.positions.length);
      this.single.set(positions);
      positions = this.single.subarray(0, 3 * this.count);
    } else positions = new Float32Array(positions);
    return {
      positions, normals: cut(this.normals, 3 * this.count),
      uvs: cut(this.uvs, 2 * this.count), indices: cut(this.indices, this.used), groups: this.groups,
    };
  }
}

/**
 * Mitred lateral offset direction at every vertex of a polyline: adding
 * `offset · (mx, mz)` to vertex i moves the line `offset` metres to its right.
 * @param {number[]|Float32Array} pts x, z pairs
 * @param {boolean} closed last vertex repeats the first
 * @returns {Float64Array} mx, mz pairs
 */
export function mitres(pts, closed) {
  const n = pts.length / 2;
  const m = new Float64Array(2 * n);
  // The directions of the pieces before and after a vertex.
  let bx = 0;
  let bz = 0;
  let ax = 0;
  let az = 0;
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? i - 1 : closed ? n - 2 : 0;
    const after = i < n - 1 ? i : closed ? 0 : n - 2;
    if (i > 0) {
      bx = ax;
      bz = az;
    }
    for (let k = i > 0 ? 1 : 0; k < 2; k++) {
      const j = 2 * (k ? after : before);
      const dx = pts[j + 2] - pts[j];
      const dz = pts[j + 3] - pts[j + 1];
      const l = hypot(dx, dz) || 1;
      if (k) {
        ax = dx / l;
        az = dz / l;
      } else {
        bx = dx / l;
        bz = dz / l;
      }
    }
    const k = 1 / Math.max(0.35, 1 + bx * ax + bz * az);                              // limits sharp corners
    m[2 * i] = -(bz + az) * k;
    m[2 * i + 1] = (bx + ax) * k;
  }
  return m;
}

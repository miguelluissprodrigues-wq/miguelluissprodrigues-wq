/**
 * Growable triangle mesh used by the kerb and deck builders. Quads are wound so that their
 * front face looks along the given normal, whatever order the corners come in.
 */
export class MeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
    this.groups = {};
  }

  /** Close the current index range under a name: `groups[name] = { start, count }`. */
  endGroup(name) {
    let start = 0;
    for (const g of Object.values(this.groups)) start = Math.max(start, g.start + g.count);
    this.groups[name] = { start, count: this.indices.length - start };
  }

  /** @returns {number} vertex index */
  vertex(x, y, z, nx, ny, nz, u, v) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    return this.positions.length / 3 - 1;
  }

  /** Triangle a, b, c facing (nx, ny, nz); skipped when degenerate. */
  triangle(a, b, c, nx, ny, nz) {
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
    if (cx * nx + cy * ny + cz * nz >= 0) this.indices.push(a, b, c);
    else this.indices.push(a, c, b);
  }

  /**
   * Flat quad with corners p0…p3 in order around it (`[x, y, z]`), facing `n`, with
   * texture coordinates in metres: u from u0 to u1 along p0→p1, v from v0 to v1 along p1→p2.
   */
  quad(p0, p1, p2, p3, n, u0, u1, v0, v1) {
    const a = this.vertex(p0[0], p0[1], p0[2], n[0], n[1], n[2], u0, v0);
    const b = this.vertex(p1[0], p1[1], p1[2], n[0], n[1], n[2], u1, v0);
    const c = this.vertex(p2[0], p2[1], p2[2], n[0], n[1], n[2], u1, v1);
    const d = this.vertex(p3[0], p3[1], p3[2], n[0], n[1], n[2], u0, v1);
    this.triangle(a, b, c, n[0], n[1], n[2]);
    this.triangle(a, c, d, n[0], n[1], n[2]);
  }

  /** Typed-array mesh. */
  finish() {
    return {
      positions: Float32Array.from(this.positions), normals: Float32Array.from(this.normals),
      uvs: Float32Array.from(this.uvs), indices: Uint32Array.from(this.indices), groups: this.groups,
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
  const dir = (i) => {
    const dx = pts[2 * i + 2] - pts[2 * i];
    const dz = pts[2 * i + 3] - pts[2 * i + 1];
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? dir(i - 1) : closed ? dir(n - 2) : dir(0);
    const after = i < n - 1 ? dir(i) : closed ? dir(0) : dir(n - 2);
    const k = 1 / Math.max(0.35, 1 + before[0] * after[0] + before[1] * after[1]);   // limits sharp corners
    m[2 * i] = -(before[1] + after[1]) * k;
    m[2 * i + 1] = (before[0] + after[0]) * k;
  }
  return m;
}

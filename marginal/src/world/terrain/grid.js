/**
 * Terrain meshes from the height grid: patches with skirts for LOD0, LOD1 and the far field, and
 * the backdrop ring outside the world. Pure functions on typed arrays; they run in Node.
 */

/** Vertices and indices of a square patch of n × n cells with a skirt on all four sides. */
export function patchSize(n) {
  return { vertices: (n + 1) * (n + 1) + 4 * (n + 1), indices: 6 * n * n + 24 * n };
}

/**
 * Index list of a patch. Cells are split from (i, j+1) to (i+1, j) (DESIGN 6.3 R4). Grid vertices
 * are `i + j·(n+1)`; then come the feet of the north, east, south and west skirts, n + 1 each.
 * @param {number} n cells a side
 * @param {Uint16Array|Uint32Array} [out]
 * @param {number} [at] first element to write
 * @param {number} [base] number of the patch's first vertex
 */
export function patchIndex(n, out = new Uint16Array(patchSize(n).indices), at = 0, base = 0) {
  const row = n + 1;
  let p = at;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = base + i + j * row;
      out[p++] = a;
      out[p++] = a + row;
      out[p++] = a + 1;
      out[p++] = a + row;
      out[p++] = a + row + 1;
      out[p++] = a + 1;
    }
  }
  for (let s = 0; s < 4; s++) {
    const foot = base + row * row + s * row;
    for (let k = 0; k < n; k++) {
      const a = base + rim(n, s, k);
      const b = base + rim(n, s, k + 1);
      out[p++] = a;
      out[p++] = b;
      out[p++] = foot + k + 1;
      out[p++] = a;
      out[p++] = foot + k + 1;
      out[p++] = foot + k;
    }
  }
  return out;
}

/** Grid vertex k of side s (north, east, south, west), in the order that keeps the outside on the right. */
export function rim(n, s, k) {
  const row = n + 1;
  if (s === 0) return k;
  if (s === 1) return n + k * row;
  if (s === 2) return n - k + n * row;
  return (n - k) * row;
}

/** Metres beside a road that count as under it, and between two looks along it. */
const BESIDE = 3.6;
const ALONG = 4;
/** Coarse ground is lowered so far below a road, and never by more than that, metres: on the 125 m grid of Low it would become a pit. */
const CLEAR = 0.1;
const DEEPEST = 8;

/**
 * Generator → the nodes of the height grid that lie under a road or right beside it, a bit each: node k is `bits[k >> 3] >> (k & 7) & 1`.
 * For `patchVertices`. Roads in tunnels do not count.
 */
export function* roadNodes(world) {
  const { gridW, gridH, gridStep, bounds: { xMin, zMin }, roads, ids } = world;
  const bits = new Uint8Array((gridW * gridH + 7) >> 3);
  if (!roads) return bits;
  const { edges } = roads;
  const below = (1 << ids.edgeFlag.tunnel) | (1 << ids.edgeFlag.garage);
  const p = [0, 0, 0];
  let work = 0;
  for (let e = 0; e < edges.count; e++) {
    if (edges.flags[e] & below) continue;
    const r = edges.width[e] / 2 + BESIDE;
    const length = edges.length[e];
    const n = Math.max(1, Math.ceil(length / ALONG));
    for (let k = 0; k <= n; k++) {
      roads.pointAlong(e, (length * k) / n, p, 0);
      const i0 = Math.max(0, Math.ceil((p[0] - r - xMin) / gridStep));
      const i1 = Math.min(gridW - 1, Math.floor((p[0] + r - xMin) / gridStep));
      const j0 = Math.max(0, Math.ceil((p[1] - r - zMin) / gridStep));
      const j1 = Math.min(gridH - 1, Math.floor((p[1] + r - zMin) / gridStep));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) bits[(i + j * gridW) >> 3] |= 1 << ((i + j * gridW) & 7);
    }
    work += n;
    if (work > 1500) {
      work = 0;
      yield;
    }
  }
  return bits;
}

/**
 * Lower the vertices of a coarse patch until its triangles lie below the real ground wherever a road runs: the plain ribbon of a road that is not
 * built yet lies on the real one, and grass must not come through it. The rim of the world stays: the backdrop meets it there.
 */
function sink(world, under, { i0, j0, m, n }, position, first) {
  const { heightGrid, gridW, gridH } = world;
  const { scale, offset } = world.manifest.grid;
  const down = new Float32Array((n + 1) * (n + 1));
  const y = (v) => position[3 * (first + v) + 1];
  let any = false;
  for (let J = 0; J < n; J++) {
    for (let I = 0; I < n; I++) {
      const a = I + J * (n + 1);
      const [b, c, d] = [a + 1, a + n + 1, a + n + 2];
      let [upper, lower] = [0, 0];
      for (let j = 0; j <= m; j++) {
        for (let i = 0, k = i0 + I * m + (j0 + J * m + j) * gridW; i <= m; i++, k++) {
          if (!(under[k >> 3] >> (k & 7) & 1)) continue;
          const u = i / m;
          const v = j / m;
          const real = heightGrid[k] * scale + offset - CLEAR;
          if (u + v <= 1) upper = Math.max(upper, y(a) + (y(b) - y(a)) * u + (y(c) - y(a)) * v - real);
          if (u + v >= 1) lower = Math.max(lower, y(d) + (y(c) - y(d)) * (1 - u) + (y(b) - y(d)) * (1 - v) - real);
        }
      }
      const most = Math.max(upper, lower);
      if (!(most > 0)) continue;
      any = true;
      down[a] = Math.max(down[a], upper);
      down[b] = Math.max(down[b], most);
      down[c] = Math.max(down[c], most);
      down[d] = Math.max(down[d], lower);
    }
  }
  if (!any) return;
  for (let j = 0, v = 0; j <= n; j++) {
    const gj = j0 + j * m;
    for (let i = 0; i <= n; i++, v++) {
      const gi = i0 + i * m;
      if (gi > 0 && gj > 0 && gi < gridW - 1 && gj < gridH - 1) position[3 * (first + v) + 1] -= Math.min(down[v], DEEPEST);
    }
  }
}

/**
 * Vertices of a patch: positions exactly on nodes of the height grid, smooth normals.
 * @param {object} world
 * @param {number} x0 @param {number} z0 north-west corner, on a node
 * @param {number} size metres
 * @param {number} step metres between vertices, a multiple of `world.gridStep` that divides `size`
 * @param {number} skirt depth in metres
 * @param {{ position: Float32Array, normal: Float32Array }} [out]
 * @param {number} [first] vertex number to start at in `out`
 * @param {Uint8Array|null} [under] of `roadNodes`: coarse ground is kept below the roads
 */
export function patchVertices(world, x0, z0, size, step, skirt, out, first = 0, under = null) {
  const { heightGrid, gridW, gridH, gridStep, bounds } = world;
  const { scale, offset } = world.manifest.grid;
  const n = Math.round(size / step);
  const m = Math.round(step / gridStep);
  if (n * step !== size || m * gridStep !== step) throw new RangeError(`terrain step ${step} does not fit ${size} m`);
  const { vertices } = patchSize(n);
  const o = out || { position: new Float32Array(3 * vertices), normal: new Float32Array(3 * vertices) };
  const { position, normal } = o;
  const i0 = Math.round((x0 - bounds.xMin) / gridStep);
  const j0 = Math.round((z0 - bounds.zMin) / gridStep);
  const reach = Math.min(m, 5);
  let p = 3 * first;
  for (let j = 0; j <= n; j++) {
    const gj = j0 + j * m;
    const up = Math.max(gj - reach, 0);
    const down = Math.min(gj + reach, gridH - 1);
    for (let i = 0; i <= n; i++, p += 3) {
      const gi = i0 + i * m;
      const west = Math.max(gi - reach, 0);
      const east = Math.min(gi + reach, gridW - 1);
      const nx = ((heightGrid[west + gj * gridW] - heightGrid[east + gj * gridW]) * scale) / ((east - west) * gridStep);
      const nz = ((heightGrid[gi + up * gridW] - heightGrid[gi + down * gridW]) * scale) / ((down - up) * gridStep);
      const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      position[p] = x0 + i * step;
      position[p + 1] = heightGrid[gi + gj * gridW] * scale + offset;
      position[p + 2] = z0 + j * step;
      normal[p] = nx * l;
      normal[p + 1] = l;
      normal[p + 2] = nz * l;
    }
  }
  if (under && m > 1) sink(world, under, { i0, j0, m, n }, position, first);
  for (let s = 0; s < 4; s++) {
    for (let k = 0; k <= n; k++, p += 3) {
      const a = 3 * (first + rim(n, s, k));
      position[p] = position[a];
      position[p + 1] = position[a + 1] - skirt;
      position[p + 2] = position[a + 2];
      normal[p] = normal[a];
      normal[p + 1] = normal[a + 1];
      normal[p + 2] = normal[a + 2];
    }
  }
  return o;
}

/** Highest node of a rectangle, metres. */
export function highest(world, x0, z0, size) {
  const { heightGrid, gridW, gridStep, bounds, manifest } = world;
  const i0 = Math.round((x0 - bounds.xMin) / gridStep);
  const j0 = Math.round((z0 - bounds.zMin) / gridStep);
  const n = Math.round(size / gridStep);
  let max = 0;
  for (let j = j0; j <= j0 + n; j++) {
    for (let i = i0; i <= i0 + n; i++) if (heightGrid[i + j * gridW] > max) max = heightGrid[i + j * gridW];
  }
  return max * manifest.grid.scale + manifest.grid.offset;
}

/**
 * One far chunk: a patch with skirts per 500 m tile that is not all sea, and the tile of every
 * vertex. @returns {{ position, normal, tile: Uint8Array, index: Uint32Array } | null} null when all sea
 */
export function farChunk(world, cx, cz, step, skirt, under = null) {
  const { chunkTiles } = world.manifest;
  const { tileSize, tilesX, tilesZ, bounds } = world;
  const tiles = [];
  for (let iz = cz * chunkTiles; iz < Math.min((cz + 1) * chunkTiles, tilesZ); iz++) {
    for (let ix = cx * chunkTiles; ix < Math.min((cx + 1) * chunkTiles, tilesX); ix++) {
      if (highest(world, bounds.xMin + ix * tileSize, bounds.zMin + iz * tileSize, tileSize) > 0) tiles.push([ix, iz]);
    }
  }
  if (!tiles.length) return null;
  const n = Math.round(tileSize / step);
  const one = patchSize(n);
  const out = {
    position: new Float32Array(3 * one.vertices * tiles.length), normal: new Float32Array(3 * one.vertices * tiles.length),
    tile: new Uint8Array(2 * one.vertices * tiles.length), index: new Uint32Array(one.indices * tiles.length),
  };
  tiles.forEach(([ix, iz], t) => {
    const first = t * one.vertices;
    patchVertices(world, bounds.xMin + ix * tileSize, bounds.zMin + iz * tileSize, tileSize, step, skirt, out, first, under);
    patchIndex(n, out.index, t * one.indices, first);
    for (let v = first; v < first + one.vertices; v++) {
      out.tile[2 * v] = ix;
      out.tile[2 * v + 1] = iz;
    }
  });
  return out;
}

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Relief outside the world: rings around the world rectangle whose distance grows outwards. The
 * innermost ring has every far-terrain node of the border at its height, so the two meet exactly;
 * a skirt hangs from it for the finer LODs. Quads with nothing but sea are left out.
 * @param {object} world
 * @param {object} backdrop from `world.loadBackdrop()`
 * @param {{ step: number, coarse: number, first: number, grow: number, skirt: number }} o `step`: far grid
 *   step, `coarse`: vertex spacing of the other rings, a multiple of it; `first`: width of the first
 *   ring in metres; each ring is `grow` times wider than the last
 * @returns {{ position: Float32Array, normal: Float32Array, index: Uint32Array, border: number }} `border`:
 *   vertices of the innermost ring
 */
export function backdropRings(world, backdrop, { step, coarse, first, grow, skirt }) {
  const { xMin, xMax, zMin, zMax } = world.bounds;
  const cx = (xMin + xMax) / 2;
  const cz = (zMin + zMax) / 2;
  const hw = (xMax - xMin) / 2;
  const hd = (zMax - zMin) / 2;
  const { w, h, cell, height, land } = backdrop;
  const end = Math.min(xMin - backdrop.xMin, backdrop.xMin + backdrop.size - xMax, zMin - backdrop.zMin, backdrop.zMin + backdrop.size - zMax);
  // Walk the border so that outside is on the right: north side eastwards, east side south, …
  const walk = (spacing) => {
    const out = [];
    for (let x = xMin; x < xMax; x += spacing) out.push([x, zMin]);
    for (let z = zMin; z < zMax; z += spacing) out.push([xMax, z]);
    for (let x = xMax; x > xMin; x -= spacing) out.push([x, zMax]);
    for (let z = zMax; z > zMin; z -= spacing) out.push([xMin, z]);
    return out;
  };
  const fine = walk(step);
  const nodes = walk(coarse);
  const ratio = Math.round(coarse / step);
  const at = [0];
  for (let d = 0, s = first; d < end; s *= grow) {
    d = Math.min(d + s, end);
    at.push(d);
  }
  const sample = (x, z) => {
    const fx = Math.min(Math.max((x - backdrop.xMin) / cell - 0.5, 0), w - 1.001);
    const fz = Math.min(Math.max((z - backdrop.zMin) / cell - 0.5, 0), h - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const p = i + j * w;
    const mix = (a) => (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + w] * (1 - u) + a[p + w + 1] * u) * v;
    return { y: mix(height), land: mix(land) };
  };
  const total = 2 * fine.length + (at.length - 1) * nodes.length;
  const position = new Float32Array(3 * total);
  const normal = new Float32Array(3 * total);
  const wet = new Uint8Array(total);
  const put = (v, x, y, z) => {
    position[3 * v] = x;
    position[3 * v + 1] = y;
    position[3 * v + 2] = z;
    wet[v] = y < 0 ? 1 : 0;
  };
  fine.forEach(([x, z], k) => {
    const y = world.heightAt(x, z);
    put(k, x, y, z);
    put(fine.length + k, x, y - skirt, z);
  });
  const start = (r) => 2 * fine.length + (r - 1) * nodes.length;       // ring r ≥ 1
  for (let r = 1; r < at.length; r++) {
    const d = at[r];
    nodes.forEach(([bx, bz], k) => {
      const x = cx + ((bx - cx) * (hw + d)) / hw;
      const z = cz + ((bz - cz) * (hd + d)) / hd;
      const s = sample(x, z);
      // The two rasters differ a little: carry the difference at the border outwards.
      const y0 = world.heightAt(bx, bz);
      const step0 = Math.max(Math.min(y0 - sample(bx, bz).y, 40), -40);
      let y = s.y + step0 * (1 - smooth(0, 900, d));
      y = s.land > 0.5 ? Math.max(y, 0.5) : Math.min(y, -1);
      put(start(r) + k, x, y, z);
    });
  }
  const index = [];
  const n = nodes.length;
  const quad = (a, b, c, e) => {                   // a, b inside; c, e outside, a–e and b–c joined
    if (wet[a] && wet[b] && wet[c] && wet[e]) return;
    index.push(a, b, c, a, c, e);
  };
  for (let k = 0; k < fine.length; k++) {
    const l = (k + 1) % fine.length;
    index.push(k, fine.length + l, l, k, fine.length + k, fine.length + l);         // skirt, faces the world
    const j = Math.floor(k / ratio);
    const from = start(1) + j;
    const to = start(1) + ((j + 1) % n);
    // Fan of the fine nodes on the coarse edge: the first half hangs on its start, the rest on its end.
    const half = Math.floor(ratio / 2);
    const inside = k % ratio;
    if (inside === half) index.push(k, to, from);
    index.push(k, l, inside < half ? from : to);
  }
  for (let r = 1; r < at.length - 1; r++) {
    for (let k = 0; k < n; k++) quad(start(r) + k, start(r) + ((k + 1) % n), start(r + 1) + ((k + 1) % n), start(r + 1) + k);
  }
  // The walk runs clockwise seen from above with outside on the left: turn the triangles to face up.
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (a < 2 * fine.length && b < 2 * fine.length && c < 2 * fine.length) continue;               // skirt
    const area = (position[3 * b] - position[3 * a]) * (position[3 * c + 2] - position[3 * a + 2])
      - (position[3 * c] - position[3 * a]) * (position[3 * b + 2] - position[3 * a + 2]);
    if (area > 0) {
      index[t + 1] = c;
      index[t + 2] = b;
    }
  }
  accumulateNormals(position, index, normal, 2 * fine.length);
  for (let k = 0; k < fine.length; k++) {
    const nrm = world.normalAt(fine[k][0], fine[k][1]);
    for (const v of [k, fine.length + k]) normal.set(nrm, 3 * v);
  }
  return { position, normal, index: Uint32Array.from(index), border: fine.length };
}

function accumulateNormals(position, index, normal, from) {
  for (let t = 0; t < index.length; t += 3) {
    const a = 3 * index[t];
    const b = 3 * index[t + 1];
    const c = 3 * index[t + 2];
    const ux = position[b] - position[a];
    const uy = position[b + 1] - position[a + 1];
    const uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a];
    const vy = position[c + 1] - position[a + 1];
    const vz = position[c + 2] - position[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normal[v + k] += n[k];
  }
  for (let v = 3 * from; v < normal.length; v += 3) {
    const l = Math.hypot(normal[v], normal[v + 1], normal[v + 2]);
    if (l > 0) for (let k = 0; k < 3; k++) normal[v + k] /= l;
    else normal[v + 1] = 1;
  }
}

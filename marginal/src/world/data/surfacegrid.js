/**
 * The 1 m surface class grid of a tile (DESIGN.md 5.9): `coverAt` at every cell centre,
 * then the tile's `surf` polygons in painter's order, even-odd per polygon. Cell (i, j)
 * covers `[x0 + i, x0 + i + 1] × [z0 + j, z0 + j + 1]` and is stored at `i + j·tileSize`.
 */

let parity = new Uint8Array(0);                    // scratch, all zero between polygons

/**
 * Build the grid in slices: yields about every 2 ms of work, returns the grid.
 * Run it as a scheduler job, or to completion with `buildSurfaceGrid`.
 * @param {object} tile TileData
 * @param {{ tileSize: number, coverAt: Function }} world
 * @returns {Generator<void, Uint8Array, void>}
 */
export function* surfaceGridJob(tile, world) {
  const n = world.tileSize;
  const grid = new Uint8Array(n * n);
  for (let j = 0, p = 0; j < n; j++) {
    for (let i = 0; i < n; i++, p++) grid[p] = world.coverAt(tile.x0 + i + 0.5, tile.z0 + j + 0.5);
    if ((j & 127) === 127) yield;
  }
  const s = tile.surf;
  let work = 0;
  for (let k = 0; k < s.count; k++) {
    work += paintPolygon(grid, n, s, k, tile.x0, tile.z0);
    if (work > 200000) {
      work = 0;
      yield;
    }
  }
  return grid;
}

/** `surfaceGridJob` run to completion. @returns {Uint8Array} */
export function buildSurfaceGrid(tile, world) {
  const job = surfaceGridJob(tile, world);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/** Fill the cells whose centre lies inside polygon k; returns a measure of the work done. */
function paintPolygon(grid, n, s, k, x0, z0) {
  const row = n + 1;                               // one spare column takes crossings beyond the tile
  if (parity.length !== row * n) parity = new Uint8Array(row * n);
  const cls = s.cls[k];
  const c0 = Math.max(0, Math.floor(s.bbox[4 * k] - x0));
  const j0 = Math.max(0, Math.floor(s.bbox[4 * k + 1] - z0));
  const c1 = Math.min(n, Math.ceil(s.bbox[4 * k + 2] - x0) + 1);
  const j1 = Math.min(n, Math.ceil(s.bbox[4 * k + 3] - z0) + 1);
  if (c0 >= n || c1 <= 0 || j0 >= n || j1 <= 0) return 0;      // only in the 8 m margin
  let work = 0;
  // Coordinates go back to integer decimetres, so the result does not depend on Float32 noise.
  for (let r = s.ringStart[k]; r < s.ringStart[k + 1]; r++) {
    const v0 = s.vertStart[r];
    const v1 = s.vertStart[r + 1];
    let ax = Math.round((s.xz[2 * v1 - 2] - x0) * 10);
    let az = Math.round((s.xz[2 * v1 - 1] - z0) * 10);
    for (let v = v0; v < v1; v++) {
      const bx = Math.round((s.xz[2 * v] - x0) * 10);
      const bz = Math.round((s.xz[2 * v + 1] - z0) * 10);
      if (az !== bz) {
        // Rows whose centre 10·j + 5 lies in [min z, max z).
        const from = Math.max(0, Math.ceil((Math.min(az, bz) - 5) / 10));
        const to = Math.min(n - 1, Math.ceil((Math.max(az, bz) - 5) / 10) - 1);
        const slope = (bx - ax) / (bz - az);
        for (let j = from; j <= to; j++) {
          const x = ax + (10 * j + 5 - az) * slope;
          const c = Math.ceil((x - 5) / 10);       // first cell whose centre is at or right of x
          parity[j * row + (c < c0 ? c0 : c > n ? n : c)] ^= 1;
        }
        work += to > from ? to - from : 0;
      }
      ax = bx;
      az = bz;
    }
  }
  for (let j = j0; j < j1; j++) {
    let inside = 0;
    const p = j * row;
    const g = j * n;
    for (let c = c0; c < c1; c++) {
      inside ^= parity[p + c];
      parity[p + c] = 0;
      if (inside) grid[g + c] = cls;
    }
    parity[p + c1] = 0;
    parity[p + n] = 0;
  }
  return work + Math.max(0, j1 - j0) * Math.max(0, c1 - c0);
}

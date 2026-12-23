/**
 * Terrain colliders (DESIGN 6.3 R3, R4): one heightfield for the whole world, or — as the
 * documented fallback — one per tile. Rapier splits heightfield cells along the diagonal
 * of R4, so both equal `world.heightAt`.
 */
import RAPIER from '@dimforge/rapier3d-compat';

/**
 * Heightfield of the grid cells [i0, i0 + cols) × [j0, j0 + rows).
 * Rapier wants the heights transposed relative to `world.heightGrid`: column (x) major,
 * `rows` counting cells along z.
 */
export function heightfieldDesc(world, i0 = 0, j0 = 0, cols = world.gridW - 1, rows = world.gridH - 1) {
  const { heightGrid, gridW, gridStep: step, bounds } = world;
  const { scale, offset } = world.manifest.grid;
  const heights = new Float32Array((cols + 1) * (rows + 1));
  for (let i = 0, k = 0; i <= cols; i++) {
    for (let j = 0, p = i0 + i + j0 * gridW; j <= rows; j++, k++, p += gridW) {
      heights[k] = heightGrid[p] * scale + offset;
    }
  }
  return RAPIER.ColliderDesc
    .heightfield(rows, cols, heights, { x: cols * step, y: 1, z: rows * step }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)
    .setTranslation(bounds.xMin + (i0 + cols / 2) * step, 0, bounds.zMin + (j0 + rows / 2) * step);
}

/** Heightfield of one tile (fallback mode). */
export function tileHeightfieldDesc(world, ix, iz) {
  const n = Math.round(world.tileSize / world.gridStep);
  return heightfieldDesc(world, ix * n, iz * n, n, n);
}

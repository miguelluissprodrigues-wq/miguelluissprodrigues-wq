/**
 * The sea mesh (three-free): square rings of cells around the camera whose size grows with the
 * distance, in one crack-free mesh. Coarse cells beside a finer ring take its border vertices in, so
 * there are no T-junctions however the vertices are moved.
 */

/**
 * @param {{ cell: number, half: number, rings: number, coarse: number, reach: number }} o
 *   `cell` m of the innermost cells; `half` cells from the centre to the edge of the inner square;
 *   `rings` further rings, each twice as wide with cells twice as large; then rings of `coarse` cells
 *   per half side until `reach` metres. `half` is a multiple of 4.
 * @returns {{ positions: Float32Array, indices: Uint32Array, snap: number, waves: number }}
 *   `positions` x, z pairs; `snap`: the mesh may move in steps of this size without any wave vertex
 *   changing place in the world; `waves`: half side of the area whose cells divide `snap`
 */
export function seaGrid({ cell, half, rings, coarse, reach }) {
  const levels = [{ size: cell, inner: 0, outer: cell * half }];
  for (let i = 0; i < rings; i++) {
    const { size, outer } = levels[levels.length - 1];
    levels.push({ size: size * 2, inner: outer, outer: outer * 2 });
  }
  const { size: snap, outer: waves } = levels[levels.length - 1];
  while (levels[levels.length - 1].outer < reach) {
    const { outer } = levels[levels.length - 1];
    levels.push({ size: outer * 2 / coarse, inner: outer, outer: outer * 2 });
  }
  for (const { size, inner } of levels) {
    if (inner % size) throw new Error(`seaGrid: ring from ${inner} m does not fit cells of ${size} m`);
  }

  const positions = [];
  const indices = [];
  const seen = new Map();
  const vertex = (x, z) => {
    const key = x + ',' + z;
    let id = seen.get(key);
    if (id === undefined) {
      id = positions.length / 2;
      positions.push(x, z);
      seen.set(key, id);
    }
    return id;
  };
  let finer = 0;
  for (const { size, inner, outer } of levels) {
    const n = outer / size;
    for (let j = -n; j < n; j++) {
      for (let i = -n; i < n; i++) {
        const x0 = i * size;
        const z0 = j * size;
        const x1 = x0 + size;
        const z1 = z0 + size;
        const within = Math.max(Math.abs(x0 + x1), Math.abs(z0 + z1)) / 2;
        if (within < inner) continue;
        const besideX = z0 >= -inner && z1 <= inner;
        const besideZ = x0 >= -inner && x1 <= inner;
        // Corners counter-clockwise from above, each with the finer vertices of the side after it.
        const edge = inner === 0 ? -1
          : besideX && x0 === inner ? 0 : besideZ && z1 === -inner ? 1 : besideX && x1 === -inner ? 2 : besideZ && z0 === inner ? 3 : -1;
        const corners = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
        // Start at the corner opposite the split side: a fan from there has no flat triangle.
        const first = edge < 0 ? (i + j) & 1 : (edge + 2) % 4;
        const loop = [];
        for (let c = 0; c < 4; c++) {
          const side = (first + c) % 4;
          const [ax, az] = corners[side];
          loop.push(vertex(ax, az));
          if (side !== edge) continue;
          const [bx, bz] = corners[(side + 1) % 4];
          const parts = Math.round(size / finer);
          for (let k = 1; k < parts; k++) loop.push(vertex(ax + (bx - ax) * k / parts, az + (bz - az) * k / parts));
        }
        for (let k = 1; k < loop.length - 1; k++) indices.push(loop[0], loop[k], loop[k + 1]);
      }
    }
    finer = size;
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), snap, waves };
}

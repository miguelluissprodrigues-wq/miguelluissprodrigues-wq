/**
 * Terrain queries on the node-registered 5 m grid (DESIGN.md 6.3 R4). Every cell is split
 * along the diagonal from node (i, j+1) to node (i+1, j). No allocation per call.
 */

/**
 * @param {{ xMin: number, zMin: number, step: number, w: number, h: number,
 *           scale: number, offset: number }} grid
 * @param {Uint16Array} heightGrid value v at i + j·w; metres = v·scale + offset
 * @param {Uint8Array} coverGrid surface id at the same index
 * @returns {{ heightAt: Function, heightOf: Function, normalAt: Function, coverAt: Function }}
 */
export function createHeightField(grid, heightGrid, coverGrid) {
  const { xMin, zMin, step, w, h, scale, offset } = grid;
  const iMax = w - 2;
  const jMax = h - 2;

  const asked = new Float64Array(3);

  /** Exact height of the triangulated terrain, metres; clamped to the world rectangle. */
  function heightAt(x, z) {
    asked[0] = x;
    asked[2] = z;
    heightOf(asked);
    return asked[1];
  }

  /**
   * `heightAt` for loops that ask thousands of times a frame: of p = [x, y, z] (a typed array) it sets y. Numbers with a fraction that a function takes or
   * gives one by one are objects for the garbage collector.
   */
  function heightOf(p) {
    const fx = (p[0] - xMin) / step;
    const fz = (p[2] - zMin) / step;
    let i = Math.floor(fx);
    let j = Math.floor(fz);
    i = i < 0 ? 0 : i > iMax ? iMax : i;
    j = j < 0 ? 0 : j > jMax ? jMax : j;
    let u = fx - i;
    let v = fz - j;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const k = i + j * w;
    const h10 = heightGrid[k + 1] * scale + offset;
    const h01 = heightGrid[k + w] * scale + offset;
    if (u + v <= 1) {
      const h00 = heightGrid[k] * scale + offset;
      p[1] = h00 + u * (h10 - h00) + v * (h01 - h00);
      return;
    }
    const h11 = heightGrid[k + w + 1] * scale + offset;
    p[1] = h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
  }

  /** Unit normal of the same triangle, written to `out`. */
  function normalAt(x, z, out = [0, 0, 0]) {
    const fx = (x - xMin) / step;
    const fz = (z - zMin) / step;
    let i = Math.floor(fx);
    let j = Math.floor(fz);
    i = i < 0 ? 0 : i > iMax ? iMax : i;
    j = j < 0 ? 0 : j > jMax ? jMax : j;
    let u = fx - i;
    let v = fz - j;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const p = i + j * w;
    let gx;
    let gz;
    if (u + v <= 1) {
      gx = heightGrid[p + 1] - heightGrid[p];
      gz = heightGrid[p + w] - heightGrid[p];
    } else {
      gx = heightGrid[p + w + 1] - heightGrid[p + w];
      gz = heightGrid[p + w + 1] - heightGrid[p + 1];
    }
    gx *= scale / step;
    gz *= scale / step;
    const l = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
    out[0] = -gx * l;
    out[1] = l;
    out[2] = -gz * l;
    return out;
  }

  /** Coarse surface class of the nearest grid node. */
  function coverAt(x, z) {
    let i = Math.floor((x - xMin) / step + 0.5);
    let j = Math.floor((z - zMin) / step + 0.5);
    i = i < 0 ? 0 : i > iMax + 1 ? iMax + 1 : i;
    j = j < 0 ? 0 : j > jMax + 1 ? jMax + 1 : j;
    return coverGrid[i + j * w];
  }

  return { heightAt, heightOf, normalAt, coverAt };
}

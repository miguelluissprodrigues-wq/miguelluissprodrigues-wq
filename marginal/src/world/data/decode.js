/**
 * Decode helpers shared by every file of the world data (docs/DATA_FORMAT.md 2.11).
 * Pure functions from flat integer columns to typed arrays in metres. Three-free.
 */

/** Prefix sum with one more entry than `counts`. @param {ArrayLike<number>} counts */
export function prefix(counts) {
  const p = new Uint32Array(counts.length + 1);
  for (let i = 0; i < counts.length; i++) p[i + 1] = p[i] + counts[i];
  return p;
}

/** Column × factor as Float32Array. */
export function scaled(col, k) {
  const a = new Float32Array(col.length);
  for (let i = 0; i < col.length; i++) a[i] = col[i] * k;
  return a;
}

/** Sparse column `[index, value, …]` expanded to `n` entries of type `T`. */
export function sparse(pairs, n, fill, T, k = 1) {
  const a = new T(n).fill(fill);
  for (let i = 0; i < pairs.length; i += 2) a[pairs[i]] = pairs[i + 1] * k;
  return a;
}

/** Absolute coordinate pairs → metres, stride 2. */
export function decodePoints(xz, ox, oz, k) {
  const a = new Float32Array(xz.length);
  for (let i = 0; i < xz.length; i += 2) {
    a[i] = ox + xz[i] * k;
    a[i + 1] = oz + xz[i + 1] * k;
  }
  return a;
}

/** Delta-coded polylines → `{ count, vertStart, xz }`. */
export function decodeLines(n, xz, ox, oz, k) {
  const vertStart = prefix(n);
  const out = new Float32Array(xz.length);
  for (let p = 0, v = 0; p < n.length; p++) {
    let x = 0;
    let z = 0;
    for (let i = 0; i < n[p]; i++, v++) {
      x += xz[2 * v];
      z += xz[2 * v + 1];
      out[2 * v] = ox + x * k;
      out[2 * v + 1] = oz + z * k;
    }
  }
  return { count: n.length, vertStart, xz: out };
}

/** Per-polyline delta-coded scalar (deck and rail `y`). */
export function decodeRuns(n, col, k) {
  const out = new Float32Array(col.length);
  for (let p = 0, v = 0; p < n.length; p++) {
    for (let i = 0, y = 0; i < n[p]; i++, v++) {
      y += col[v];
      out[v] = y * k;
    }
  }
  return out;
}

/** Delta-coded signed-count rings → `{ count, ringStart, vertStart, xz }`. */
export function decodeRings(n, xz, ox, oz, k) {
  let count = 0;
  for (const c of n) if (c > 0) count++;
  const ringStart = new Uint32Array(count + 1);
  const vertStart = new Uint32Array(n.length + 1);
  const out = new Float32Array(xz.length);
  for (let r = 0, v = 0, rec = 0; r < n.length; r++) {
    if (n[r] > 0) ringStart[rec++] = r;
    let x = 0;
    let z = 0;
    for (let i = 0, m = Math.abs(n[r]); i < m; i++, v++) {
      x += xz[2 * v];
      z += xz[2 * v + 1];
      out[2 * v] = ox + x * k;
      out[2 * v + 1] = oz + z * k;
    }
    vertStart[r + 1] = v;
  }
  ringStart[count] = n.length;
  return { count, ringStart, vertStart, xz: out };
}

/** Heights of points: the terrain unless overridden by the sparse column `pairs` (dm). */
export function groundY(world, xz, pairs) {
  const y = new Float32Array(xz.length / 2);
  for (let i = 0; i < y.length; i++) y[i] = world.heightAt(xz[2 * i], xz[2 * i + 1]);
  for (let i = 0; i < pairs.length; i += 2) y[pairs[i]] = pairs[i + 1] * 0.1;
  return y;
}

/** `[xMin, zMin, xMax, zMax]` of the outer ring of every record. */
export function ringBounds(g) {
  const b = new Float32Array(4 * g.count);
  for (let i = 0; i < g.count; i++) {
    const r = g.ringStart[i];
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let v = g.vertStart[r]; v < g.vertStart[r + 1]; v++) {
      const x = g.xz[2 * v];
      const z = g.xz[2 * v + 1];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    b[4 * i] = x0;
    b[4 * i + 1] = z0;
    b[4 * i + 2] = x1;
    b[4 * i + 3] = z1;
  }
  return b;
}

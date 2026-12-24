/**
 * Tiling noise for the clouds, 256 × 256 RGBA8, built on the CPU at boot so that it is the same on
 * every machine. R cumulus heaps, G crumbly detail, B cirrus streaks, A stratus. Three-free.
 */
import { hash32 } from '../core/hash.js';

export const SIZE = 256;

/** Rows worked out in one slice of a job: none runs longer than 4 ms. */
const ROWS = 32;
const pause = (y) => y % ROWS === ROWS - 1;

/** Tiling lattice of `n × n` random numbers. */
function lattice(n, seed) {
  const t = new Float32Array(n * n);
  for (let i = 0; i < t.length; i++) t[i] = hash32(seed, i) / 4294967296;
  return t;
}

/** Smooth value noise with `nx × ny` cells over the picture, added to `out` with an amplitude. */
function* addValue(out, nx, ny, amplitude, seed) {
  const n = Math.max(nx, ny);
  const t = lattice(n, seed);
  for (let y = 0; y < SIZE; y++) {
    const gy = (y * ny) / SIZE;
    const j = Math.floor(gy);
    let fy = gy - j;
    fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = (j % ny) * n;
    const b = ((j + 1) % ny) * n;
    for (let x = 0; x < SIZE; x++) {
      const gx = (x * nx) / SIZE;
      const i = Math.floor(gx);
      let fx = gx - i;
      fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
      const i0 = i % nx;
      const i1 = (i + 1) % nx;
      const top = t[a + i0] + (t[a + i1] - t[a + i0]) * fx;
      const low = t[b + i0] + (t[b + i1] - t[b + i0]) * fx;
      out[y * SIZE + x] += amplitude * (top + (low - top) * fy);
    }
    if (pause(y)) yield;
  }
}

/** Round heaps: 1 − distance to the nearest of `n × n` scattered points. */
function* addHeaps(out, n, amplitude, seed) {
  const px = lattice(n, seed);
  const py = lattice(n, seed + 1);
  for (let y = 0; y < SIZE; y++) {
    const gy = (y * n) / SIZE;
    const j = Math.floor(gy);
    for (let x = 0; x < SIZE; x++) {
      const gx = (x * n) / SIZE;
      const i = Math.floor(gx);
      let best = 9;
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const k = ((j + b + n) % n) * n + ((i + a + n) % n);
          const dx = i + a + px[k] - gx;
          const dy = j + b + py[k] - gy;
          const d = dx * dx + dy * dy;
          if (d < best) best = d;
        }
      }
      out[y * SIZE + x] += amplitude * (1 - Math.min(Math.sqrt(best), 1));
    }
    if (pause(y)) yield;
  }
}

/** Spread values over 0…255 so that a threshold t leaves the share 1 − t of the picture. */
function* equalise(field, data, channel) {
  const n = field.length;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < n; i++) {
    if (field[i] < low) low = field[i];
    if (field[i] > high) high = field[i];
  }
  const bins = 65535;
  const scale = bins / (high - low || 1);
  const below = new Uint32Array(bins + 2);               // values in all lower bins
  for (let i = 0; i < n; i++) below[((field[i] - low) * scale | 0) + 1]++;
  for (let b = 1; b < below.length; b++) below[b] += below[b - 1];
  yield;
  for (let i = 0; i < n; i++) data[i * 4 + channel] = Math.round((below[(field[i] - low) * scale | 0] / n) * 255);
  yield;
}

/** Build the picture; a generator for `ctx.scheduler`. @returns {Generator<void, Uint8Array>} */
export function* buildCloudNoise(seed = 7) {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const f = new Float32Array(SIZE * SIZE);
  const start = () => f.fill(0);

  yield* addValue(f, 5, 5, 0.6, seed);
  yield* addHeaps(f, 9, 0.42, seed + 1);
  yield* addHeaps(f, 19, 0.2, seed + 3);
  yield* addHeaps(f, 41, 0.09, seed + 5);
  yield* equalise(f, data, 0);

  start();
  yield* addHeaps(f, 14, 0.55, seed + 7);
  yield* addHeaps(f, 31, 0.3, seed + 9);
  yield* addHeaps(f, 62, 0.15, seed + 11);
  yield* equalise(f, data, 1);

  start();
  const bend = new Float32Array(SIZE * SIZE);
  yield* addValue(bend, 4, 4, 1, seed + 13);
  yield* addValue(f, 5, 14, 0.5, seed + 14);
  yield* addValue(f, 9, 38, 0.28, seed + 15);
  yield* addValue(f, 18, 84, 0.16, seed + 16);
  const straight = f.slice();
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const from = (y + Math.round((bend[i] - 0.5) * 70) + SIZE) % SIZE;
      f[i] = straight[from * SIZE + x];
    }
  }
  yield* addValue(f, 3, 4, 0.5, seed + 17);
  yield* equalise(f, data, 2);

  start();
  yield* addValue(f, 4, 4, 0.5, seed + 19);
  yield* addValue(f, 8, 8, 0.27, seed + 20);
  yield* addValue(f, 17, 17, 0.14, seed + 21);
  yield* addValue(f, 35, 35, 0.08, seed + 22);
  yield* equalise(f, data, 3);
  return data;
}

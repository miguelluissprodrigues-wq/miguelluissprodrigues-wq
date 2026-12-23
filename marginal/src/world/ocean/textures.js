/**
 * Procedural tiles of the water (three-free, seeded, periodic):
 *
 * - `rippleTile`: slopes of a random sea from a wave spectrum by inverse FFT. RG = slope x, z in units
 *   of `RIPPLE_RANGE` standard deviations around 0.5, B = squared slope (its mip levels minus the
 *   squared mean give the slope variance lost to filtering), A = height.
 * - `foamTile`: R lace of bubbles, G soft low-frequency noise, B fine bubbles.
 */
import { mulberry32 } from '../../core/hash.js';

export const TILE = 256;
/** Slopes are stored within ± this many times the rms slope. */
export const RIPPLE_RANGE = 4;

/** In-place radix-2 inverse FFT of n complex values at `offset`, `stride` apart. */
function ifft(re, im, n, offset, stride) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = offset + i * stride;
      const b = offset + j * stride;
      let t = re[a]; re[a] = re[b]; re[b] = t;
      t = im[a]; im[a] = im[b]; im[b] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const step = 2 * Math.PI / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(step * k);
      const wi = Math.sin(step * k);
      for (let i = k; i < n; i += len) {
        const a = offset + i * stride;
        const b = a + (len / 2) * stride;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** @param {number} seed @returns {Generator<void, Uint8Array>} RGBA8, TILE × TILE */
export function* rippleTile(seed) {
  const n = TILE;
  const random = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const hr = new Float64Array(n * n);
  const hi = new Float64Array(n * n);
  // Hermitian spectrum: height ~ k^-2.2 between 3 and 70 waves per tile, no preferred axis but some lobes.
  for (let j = -n / 2 + 1; j < n / 2; j++) {
    for (let i = -n / 2 + 1; i < n / 2; i++) {
      if (j < 0 || (j === 0 && i <= 0)) continue;
      const k = Math.hypot(i, j);
      if (k < 3 || k > 70) continue;
      const lobe = 0.65 + 0.35 * Math.cos(2 * (Math.atan2(j, i) - 0.9));
      const a = lobe * k ** -2.2 * Math.exp(-((k / 55) ** 4));
      const re = a * gauss();
      const im = a * gauss();
      const p = ((i + n) % n) + ((j + n) % n) * n;
      const q = ((n - i) % n) + ((n - j) % n) * n;
      hr[p] = re; hi[p] = im;
      hr[q] = re; hi[q] = -im;
    }
    if (j >= 0 && (j & 7) === 7) yield;
  }
  yield;
  // Both slopes are real, so one transform of sx + i·sz gives them together.
  const sr = new Float64Array(n * n);
  const si = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const kx = i < n / 2 ? i : i - n;
      const kz = j < n / 2 ? j : j - n;
      const p = i + j * n;
      // i·kx·H + i·(i·kz·H)
      sr[p] = -kx * hi[p] - kz * hr[p];
      si[p] = kx * hr[p] - kz * hi[p];
    }
    if ((j & 31) === 31) yield;
  }
  for (const [re, im] of [[sr, si], [hr, hi]]) {
    for (let j = 0; j < n; j++) {
      ifft(re, im, n, j * n, 1);
      if ((j & 31) === 31) yield;
    }
    for (let i = 0; i < n; i++) {
      ifft(re, im, n, i, n);
      if ((i & 31) === 31) yield;
    }
  }
  let slope = 0;
  let height = 0;
  for (let p = 0; p < n * n; p++) {
    slope += sr[p] ** 2 + si[p] ** 2;
    height += hr[p] ** 2;
  }
  yield;
  const ks = 1 / (Math.sqrt(slope / (n * n)) * RIPPLE_RANGE);          // total rms slope = 1 / RIPPLE_RANGE
  const kh = 1 / (Math.sqrt(height / (n * n)) * 3);
  const out = new Uint8Array(4 * n * n);
  const byte = (v) => Math.min(255, Math.max(0, Math.round(255 * v)));
  for (let p = 0; p < n * n; p++) {
    const x = Math.max(-1, Math.min(1, sr[p] * ks));
    const z = Math.max(-1, Math.min(1, si[p] * ks));
    out[4 * p] = byte(0.5 + 0.5 * x);
    out[4 * p + 1] = byte(0.5 + 0.5 * z);
    out[4 * p + 2] = byte((x * x + z * z) * 4);     // mean 4 / RIPPLE_RANGE² = 0.25
    out[4 * p + 3] = byte(0.5 + 0.5 * hr[p] * kh);
    if ((p & 0x1fff) === 0x1fff) yield;
  }
  return out;
}

/** Distance to the nearest and second nearest of random points, periodic, one jittered point per cell. */
function cells(random, count) {
  const px = new Float32Array(count * count);
  const pz = new Float32Array(count * count);
  for (let i = 0; i < px.length; i++) {
    px[i] = random();
    pz[i] = random();
  }
  return (u, v) => {
    const x = u * count;
    const z = v * count;
    const ci = Math.floor(x);
    const cj = Math.floor(z);
    let f1 = 9;
    let f2 = 9;
    for (let b = cj - 1; b <= cj + 1; b++) {
      for (let a = ci - 1; a <= ci + 1; a++) {
        const c = ((a % count) + count) % count + (((b % count) + count) % count) * count;
        const d = Math.hypot(a + px[c] - x, b + pz[c] - z);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
    }
    return f2 - f1;
  };
}

/** Periodic value noise with `count` cells a side. */
function noise(random, count) {
  const v = Float32Array.from({ length: count * count }, random);
  return (u, w) => {
    const x = (u - Math.floor(u)) * count;
    const z = (w - Math.floor(w)) * count;
    const i = Math.floor(x);
    const j = Math.floor(z);
    const a = x - i;
    const b = z - j;
    const s = a * a * (3 - 2 * a);
    const t = b * b * (3 - 2 * b);
    const at = (p, q) => v[(p % count) + (q % count) * count];
    return (1 - t) * ((1 - s) * at(i, j) + s * at(i + 1, j)) + t * ((1 - s) * at(i, j + 1) + s * at(i + 1, j + 1));
  };
}

/** @param {number} seed @returns {Generator<void, Uint8Array>} RGBA8, TILE × TILE */
export function* foamTile(seed) {
  const n = TILE;
  const random = mulberry32(seed);
  const big = cells(random, 9);
  const mid = cells(random, 21);
  const small = cells(random, 47);
  const warpX = noise(random, 6);
  const warpZ = noise(random, 6);
  const fbm = [4, 8, 16, 32, 64].map((c) => noise(random, c));
  const out = new Uint8Array(4 * n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const v = j / n;
      const wu = u + 0.05 * (warpX(u, v) - 0.5);
      const wv = v + 0.05 * (warpZ(u, v) - 0.5);
      const web = (d, width) => Math.exp(-d / width);                  // bright along the cell borders
      let soft = 0;
      let a = 0.5;
      for (const f of fbm) {
        soft += a * f(u, v);
        a *= 0.5;
      }
      soft /= 0.96875;
      const lace = 0.55 * web(big(wu, wv), 0.2) + 0.4 * web(mid(wu, wv), 0.24) + 0.25 * soft;
      const p = 4 * (i + j * n);
      out[p] = Math.min(255, Math.round(255 * lace));
      out[p + 1] = Math.min(255, Math.max(0, Math.round(255 * (0.5 + 1.5 * (soft - 0.5)))));
      out[p + 2] = Math.min(255, Math.round(255 * (0.7 * web(small(wu, wv), 0.35) + 0.4 * soft)));
      out[p + 3] = 255;
    }
    if (j & 1) yield;
  }
  return out;
}

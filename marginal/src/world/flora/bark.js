/**
 * Bark, drawn in code into plain byte arrays (three-free): one tileable square of 1.2 m per kind, with relief.
 *
 * RGBA8 layers: R = brightness (0.5 is neutral), G = share of the second colour (fissures, patches), B, A = normal
 * (along u, along v; 128 is level).
 */
import { mulberry32 } from '../../core/hash.js';
import { tileNoise } from './atlas.js';

/** Layers, by the kind of trunk. */
export const BARKS = ['plates', 'ridges', 'mottled', 'rings', 'scars'];
/** Metres that one repeat covers. */
export const BARK_TILE = 1.2;

const fract = (v) => v - Math.floor(v);
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distances to the nearest and the second nearest point of a jittered p × q grid, in cells, and the hash of the nearest. */
function cells(seed, p, q, stretch) {
  const rng = mulberry32(seed);
  const at = Float32Array.from({ length: p * q * 3 }, () => rng());
  return (u, v) => {
    const x = u * p;
    const y = v * q;
    const i = Math.floor(x);
    const j = Math.floor(y);
    let a = 9; let b = 9; let id = 0;
    for (let n = -1; n <= 1; n++) {
      for (let m = -1; m <= 1; m++) {
        const k = 3 * ((((i + m) % p) + p) % p + ((((j + n) % q) + q) % q) * p);
        const dx = i + m + 0.12 + 0.76 * at[k] - x;
        const dy = (j + n + 0.12 + 0.76 * at[k + 1] - y) * stretch;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < a) {
          b = a;
          a = d;
          id = at[k + 2];
        } else if (d < b) b = d;
      }
    }
    return [a, b, id];
  };
}

/** Each kind: (u, v) → [height 0…1, brightness, second colour]; `deep`: strength of the relief. */
const KINDS = {
  /** Stone and maritime pine: long flat plates between deep fissures. */
  plates() {
    const cell = cells(3, 13, 6, 0.9);
    const warp = tileNoise(4, 9, 14);
    const flake = tileNoise(5, 22, 34);
    const fine = tileNoise(6, 70, 46);
    return { deep: 3.6, at(u, v) {
      const w = 0.075 * (warp(u, v) - 0.5);
      const [a, b, id] = cell(fract(u + w), fract(v + w * 1.7));
      const plate = smooth(0, 0.34, b - a - 0.12 * (flake(u, v) - 0.5));
      const layer = Math.floor(flake(u, v) * 4) / 4;
      const h = plate * (0.72 + 0.16 * layer + 0.12 * id);
      return [h, 0.33 + 0.11 * plate + 0.13 * layer * plate + 0.1 * (id - 0.5) + 0.1 * (fine(u, v) - 0.5), 0.55 * (1 - smooth(0.05, 0.6, plate)) + 0.3 * (layer > 0.4 ? 0 : plate)];
    } };
  },
  /** Oak, olive, jacaranda, cypress: upright ridges that split and join. */
  ridges() {
    const warp = tileNoise(12, 6, 4);
    const bend = tileNoise(13, 13, 7);
    const fine = tileNoise(14, 80, 26);
    const crack = tileNoise(15, 24, 18);
    return { deep: 3, at(u, v) {
      const x = u * 17 + 2.2 * (warp(u, v) - 0.5) + 0.9 * (bend(u, v) - 0.5);
      const r = Math.abs(fract(x) - 0.5) * 2;
      const across = smooth(0.62, 0.8, crack(u, v));
      const h = Math.max(0, smooth(0.1, 0.75, r) - 0.45 * across);
      return [h, 0.36 + 0.13 * h + 0.16 * (fine(u, v) - 0.5), (1 - h) * 0.42];
    } };
  },
  /** Plane and gum: smooth, in flakes that fall and leave paler patches. */
  mottled() {
    const big = tileNoise(21, 5, 4);
    const small = tileNoise(22, 13, 9);
    const fine = tileNoise(23, 48, 30);
    return { deep: 1.6, at(u, v) {
      const n = 0.62 * big(u, v) + 0.38 * small(u, v);
      const step = Math.floor(n * 7) / 7;
      const edge = smooth(0, 0.16, fract(n * 7));
      return [step + 0.1 * edge, 0.46 + 0.14 * edge * (step - 0.3) + 0.07 * (fine(u, v) - 0.5) - 0.1 * (1 - edge), step > 0.5 ? 0.95 : step > 0.35 ? 0.5 : 0];
    } };
  },
  /** Fan palm: rings of fallen leaves and fine upright cracks. */
  rings() {
    const warp = tileNoise(32, 5, 9);
    const fine = tileNoise(33, 54, 12);
    return { deep: 2.6, at(u, v) {
      const y = v * 17 + 0.7 * (warp(u, v) - 0.5);
      const t = fract(y);
      const h = smooth(0, 0.16, t) * (1 - 0.55 * t);
      const crack = smooth(0.68, 0.86, fine(u, v));
      return [h - 0.3 * crack, 0.26 + 0.24 * h - 0.16 * crack + 0.08 * (fine(u, v) - 0.5), 0.5 * (1 - h)];
    } };
  },
  /** Date palm: the cut feet of old leaves, in crossing spirals. */
  scars() {
    const fine = tileNoise(41, 40, 40);
    return { deep: 5, at(u, v) {
      const row = Math.floor(v * 10);
      const x = Math.abs(fract(u * 6 + 0.5 * (row % 2)) - 0.5) * 2;
      const y = fract(v * 10);
      const inside = 1 - x - Math.abs(y - 0.42) * 0.72;
      const h = smooth(0.02, 0.3, inside) * (0.55 + 0.45 * y);
      return [h, 0.2 + 0.32 * h + 0.18 * (fine(u, v) - 0.5), 1 - smooth(0.05, 0.4, inside)];
    } };
  },
};

/**
 * Generator: paint all layers; yields every 64 rows.
 * @param {number} res pixels of a side, a power of two
 * @returns {Generator<void, Uint8Array>} res · res · 4 · BARKS.length bytes
 */
export function* barkJob(res) {
  const size = res * res;
  const out = new Uint8Array(4 * size * BARKS.length);
  const height = new Float32Array(size);
  const byte = (v) => Math.min(255, Math.max(0, 255 * v));
  for (let l = 0; l < BARKS.length; l++) {
    const { deep, at } = KINDS[BARKS[l]]();
    const base = 4 * size * l;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const k = i + j * res;
        const [h, shade, mask] = at((i + 0.5) / res, (j + 0.5) / res);
        height[k] = h;
        out[base + 4 * k] = byte(shade);
        out[base + 4 * k + 1] = byte(mask);
      }
      if (j % 64 === 63) yield;
    }
    const slope = (deep * res) / 512;
    for (let j = 0; j < res; j++) {
      const up = ((j + 1) % res) * res;
      const down = ((j + res - 1) % res) * res;
      for (let i = 0; i < res; i++) {
        const dx = (height[(i + 1) % res + j * res] - height[(i + res - 1) % res + j * res]) * slope;
        const dy = (height[i + up] - height[i + down]) * slope;
        const n = 1 / Math.sqrt(1 + dx * dx + dy * dy);
        const o = base + 4 * (i + j * res);
        out[o + 2] = 128 - 127 * dx * n;
        out[o + 3] = 128 - 127 * dy * n;
      }
      if (j % 128 === 127) yield;
    }
  }
  return out;
}

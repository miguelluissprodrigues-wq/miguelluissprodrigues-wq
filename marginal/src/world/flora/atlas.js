/**
 * Leaf and bark atlas, drawn in code into plain byte arrays (three-free, no canvas).
 *
 * RGBA8: R = brightness of the leaf (0.5 is neutral), G = share of the second colour (flowers,
 * fruit, twigs), B = unused, A = coverage. Colours come from the vertices. Each mip level is
 * scaled so that every cell keeps its coverage: foliage does not thin out with distance.
 */
import { mulberry32 } from '../../core/hash.js';

/** Cells, left to right and bottom to top (v grows upwards; leaves point up unless noted). */
export const CELLS = [
  'needle', 'broad', 'small', 'citrus',
  'gum', 'frond', 'fan', 'cypress',
  'jacaranda', 'bougain', 'tamarisk', 'araucaria',
  'broom', 'heath', 'grassDry', 'grassGreen',
  'dune', 'mat', 'oleander', 'bark',
  'barkPale', 'barkPalm', 'blob', 'star',
];
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = CELLS.length / ATLAS_COLS;
/** Id of a cell by name. */
export const CELL = Object.freeze(Object.fromEntries(CELLS.map((name, i) => [name, i])));

/** Painter for one square cell; coordinates 0…1, y up. */
class Cell {
  constructor(res, seed) {
    this.res = res;
    this.rng = mulberry32(seed);
    this.shade = new Float32Array(res * res).fill(0.5);
    this.mask = new Float32Array(res * res);
    this.alpha = new Float32Array(res * res);
  }

  r(a = 0, b = 1) {
    return a + (b - a) * this.rng();
  }

  _put(k, cover, shade, mask) {
    const keep = this.alpha[k] * (1 - cover);
    const a = cover + keep;
    if (a <= 0) return;
    this.shade[k] = (shade * cover + this.shade[k] * keep) / a;
    this.mask[k] = (mask * cover + this.mask[k] * keep) / a;
    this.alpha[k] = a;
  }

  /** A leaf from (x, y) in direction `angle`, `len` long, `half` wide at its widest point `at`. */
  leaf(x, y, angle, len, half, shade = 0.5, mask = 0, { at = 0.45, rib = 0.12, bend = 0 } = {}) {
    const { res } = this;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const reach = half + Math.abs(bend) + 1.5 / res;
    const xs = [x - s * reach, x + s * reach, x + c * len - s * reach, x + c * len + s * reach];
    const ys = [y + c * reach, y - c * reach, y + s * len + c * reach, y + s * len - c * reach];
    const i0 = Math.max(0, Math.floor(Math.min(...xs) * res));
    const i1 = Math.min(res - 1, Math.ceil(Math.max(...xs) * res));
    const j0 = Math.max(0, Math.floor(Math.min(...ys) * res));
    const j1 = Math.min(res - 1, Math.ceil(Math.max(...ys) * res));
    for (let j = j0; j <= j1; j++) {
      const dy = (j + 0.5) / res - y;
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) / res - x;
        const t = (dx * c + dy * s) / len;
        if (t < 0 || t > 1) continue;
        const across = -dx * s + dy * c - bend * t * t;
        const w = half * (t < at ? Math.sqrt(1 - ((at - t) / at) ** 2) : 1 - ((t - at) / (1 - at)) ** 2);
        const cover = Math.min(1, Math.max(0, (w - Math.abs(across)) * res + 0.5));
        if (cover <= 0) continue;
        const side = across / (half || 1);
        const light = shade + 0.10 * side + (Math.abs(across) * res < 0.8 ? rib : 0) + 0.06 * (t - 0.5);
        this._put(i + j * res, cover, light, mask);
      }
    }
  }

  /** A round flower, fruit or puff. */
  dot(x, y, radius, shade = 0.6, mask = 1) {
    const { res } = this;
    const n = Math.ceil(radius * res + 1);
    const ci = Math.floor(x * res);
    const cj = Math.floor(y * res);
    for (let j = Math.max(0, cj - n); j <= Math.min(res - 1, cj + n); j++) {
      for (let i = Math.max(0, ci - n); i <= Math.min(res - 1, ci + n); i++) {
        const dx = (i + 0.5) / res - x;
        const dy = (j + 0.5) / res - y;
        const d = Math.hypot(dx, dy);
        const cover = Math.min(1, Math.max(0, (radius - d) * res + 0.5));
        if (cover > 0) this._put(i + j * res, cover, shade + 0.16 * (dy - 0.6 * dx) / radius - 0.12 * (d / radius) ** 2, mask);
      }
    }
  }

  /** Random point in a disc, denser towards the middle when `power` < 0.5. */
  spot(radius = 0.4, power = 0.5) {
    const a = this.r(0, Math.PI * 2);
    const d = radius * this.r() ** power;
    return [0.5 + d * Math.cos(a), 0.5 + d * Math.sin(a), a, d];
  }

  /** Fill the whole cell from a function of u, v that repeats at the borders. */
  fill(fn) {
    const { res } = this;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const [shade, mask] = fn((i + 0.5) / res, (j + 0.5) / res);
        this._put(i + j * res, 1, shade, mask);
      }
    }
  }
}

/** Leaves that point away from the middle of the cell, the dark ones first. */
function bunch(c, n, radius, draw) {
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const [x, y, a, d] = c.spot(radius, 0.55);
    draw(x, y, a + c.r(-1.1, 1.1), 0.3 + 0.34 * t + c.r(-0.07, 0.07), d, t);
  }
}

function blades(c, n, { spread, len, half, bend, foot = 0.42, mask = () => 0 }) {
  for (let i = 0; i < n; i++) {
    const x = 0.5 + c.r(-foot, foot);
    const lean = (x - 0.5) * spread + c.r(-0.22, 0.22);
    const l = len * c.r(0.55, 1) * (1 - 0.5 * Math.abs(x - 0.5));
    c.leaf(x, -0.01, Math.PI / 2 - lean, l, half * c.r(0.7, 1.2), 0.36 + 0.26 * (i / n) + c.r(-0.06, 0.06), mask(c), { at: 0.15, rib: 0.03, bend: -Math.sign(lean) * bend * c.r(0.3, 1) });
  }
}

/** Tileable value noise, period `p` cells. */
function tileNoise(seed, p, q = p) {
  const rng = mulberry32(seed);
  const v = Float32Array.from({ length: p * q }, () => rng());
  const f = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const i = Math.floor(x * p);
    const j = Math.floor(y * q);
    const a = f(x * p - i);
    const b = f(y * q - j);
    const at = (m, n) => v[(((m % p) + p) % p) + (((n % q) + q) % q) * p];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

const UP = Math.PI / 2;
const PAINT = {
  needle(c) {
    for (let k = 0; k < 17; k++) {
      const [x, y, , d] = c.spot(0.31, 0.5);
      const shade = 0.3 + 0.02 * k;
      for (let i = 0; i < 34; i++) c.leaf(x, y, c.r(0, 2 * UP * 2), c.r(0.11, 0.19) * (1.1 - 0.3 * d), 0.0058, shade + c.r(-0.08, 0.12), 0, { at: 0.3, rib: 0 });
    }
  },
  broad(c) {
    bunch(c, 40, 0.37, (x, y, a, s) => {
      const l = c.r(0.13, 0.19);
      for (const side of [-0.85, 0.85, 0]) c.leaf(x, y, a + side, l * (side ? 0.78 : 1), l * 0.24, s);
    });
  },
  small(c) {
    bunch(c, 200, 0.41, (x, y, a, s) => c.leaf(x, y, a, c.r(0.08, 0.13), 0.017, s));
  },
  citrus(c) {
    bunch(c, 95, 0.38, (x, y, a, s) => c.leaf(x, y, a, c.r(0.12, 0.18), 0.032, s));
    for (let i = 0; i < 5; i++) {
      const [x, y] = c.spot(0.32);
      c.dot(x, y, 0.047, 0.62);
    }
  },
  gum(c) {
    bunch(c, 120, 0.4, (x, y, a, s) => c.leaf(x, Math.min(0.98, y + 0.12), -UP + c.r(-0.5, 0.5), c.r(0.2, 0.3), 0.0125, s, 0, { bend: c.r(-0.03, 0.03) }));
  },
  /** One palm frond along u: base at u = 0. */
  frond(c) {
    for (let i = 0; i < 74; i++) {
      const t = (i + 0.5) / 74;
      const l = 0.5 * Math.min(1, 0.35 + 2.6 * t) * Math.sqrt(Math.max(0.02, 1 - t ** 3));
      const angle = 1.18 - 0.62 * t;
      for (const side of [-1, 1]) {
        c.leaf(0.02 + 0.93 * t, 0.5, side * (angle + c.r(-0.09, 0.09)), l * c.r(0.88, 1.04), 0.0092, 0.42 + 0.1 * side + c.r(-0.08, 0.12), 0, { at: 0.3, rib: 0.05 });
      }
    }
    c.leaf(-0.02, 0.5, 0, 1, 0.013, 0.66, 0.5, { at: 0.05, rib: 0 });
  },
  /** One fan leaf, stalk at the bottom. */
  fan(c) {
    for (let i = 0; i < 27; i++) {
      const a = UP + (i - 13) * 0.125;
      c.leaf(0.5, 0.16, a, c.r(0.68, 0.8) * (1 - 0.12 * Math.abs(i - 13) / 13), 0.034, 0.42 + 0.13 * (i % 2) + c.r(-0.05, 0.05), 0, { at: 0.5, rib: 0.1 });
    }
    c.leaf(0.5, -0.02, UP, 0.3, 0.012, 0.6, 0.5, { at: 0.1 });
  },
  cypress(c) {
    for (let i = 0; i < 420; i++) {
      const y = 0.96 - 1.0 * (i / 420) ** 0.9 + c.r(-0.04, 0.02);
      const w = 0.43 * Math.sqrt(Math.max(0.05, 1 - Math.max(0, y - 0.45) ** 2 * 2.6));
      const x = 0.5 + c.r(-w, w);
      c.leaf(x, y - 0.13, UP + (0.5 - x) * -0.7 * -1 + c.r(-0.2, 0.2), c.r(0.1, 0.18), 0.0125, 0.32 + c.r(0, 0.36), 0);
    }
  },
  jacaranda(c) {
    bunch(c, 90, 0.4, (x, y, a, s) => c.leaf(x, y, a, c.r(0.09, 0.15), 0.011, s, 0));
    for (let k = 0; k < 20; k++) {
      const [x, y] = c.spot(0.35, 0.6);
      for (let i = 0; i < 22; i++) c.dot(x + c.r(-0.075, 0.075), y + c.r(-0.09, 0.09), c.r(0.014, 0.026), 0.36 + 0.014 * k + c.r(-0.1, 0.14));
    }
  },
  bougain(c) {
    bunch(c, 70, 0.41, (x, y, a, s) => c.leaf(x, y, a, c.r(0.09, 0.13), 0.028, s, 0));
    bunch(c, 210, 0.42, (x, y, a, s, d, t) => {
      if (c.r() < 0.85) c.leaf(x, y, a, c.r(0.05, 0.08), 0.022, s + 0.04, 1, { at: 0.5 });
      else c.dot(x, y, 0.008, 0.9, 0.4 * t);
    });
  },
  tamarisk(c) {
    for (let k = 0; k < 60; k++) {
      const x = 0.5 + c.r(-0.32, 0.32);
      const a = UP + (0.5 - x) * 1.3 + c.r(-0.35, 0.35);
      const l = c.r(0.4, 0.78);
      const y = c.r(-0.02, 0.35);
      const s = 0.32 + 0.3 * (k / 60);
      for (let i = 0; i < 16; i++) {
        const t = i / 16;
        c.leaf(x + Math.cos(a) * l * t, y + Math.sin(a) * l * t, a + (i % 2 ? 0.45 : -0.45), 0.065 * (1.1 - 0.6 * t), 0.0075, s + c.r(-0.06, 0.08), t > 0.55 && k % 3 === 0 ? 1 : 0, { rib: 0 });
      }
    }
  },
  /** A tier branch along u with finger-like twigs. */
  araucaria(c) {
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const l = 0.46 * Math.sqrt(1.02 - t);
      for (const side of [-1, 1]) c.leaf(0.02 + 0.8 * t, 0.5, side * 0.72, l, 0.017, 0.42 + 0.12 * side + c.r(-0.06, 0.08), 0, { at: 0.35, rib: 0.1 });
    }
    c.leaf(-0.02, 0.5, 0, 1, 0.022, 0.55, 0, { at: 0.2 });
  },
  broom(c) {
    blades(c, 120, { spread: 1.3, len: 0.98, half: 0.0065, bend: 0.08, foot: 0.3 });
    for (let i = 0; i < 210; i++) {
      const x = 0.5 + c.r(-0.42, 0.42);
      c.dot(x, 0.4 + 0.52 * c.r() ** 0.7 * Math.sqrt(1 - (2 * (x - 0.5)) ** 2), c.r(0.009, 0.019), c.r(0.45, 0.75));
    }
  },
  heath(c) {
    for (let i = 0; i < 300; i++) {
      const t = i / 300;
      const a = c.r(0, Math.PI);
      const d = c.r() ** 0.6;
      const x = 0.5 + 0.4 * d * Math.cos(a);
      const y = 0.02 + 0.78 * d * Math.sin(a);
      c.leaf(x, y, UP + (0.5 - x) * 1.6 + c.r(-0.7, 0.7), c.r(0.08, 0.14), 0.013, 0.28 + 0.36 * t + c.r(-0.07, 0.07), i % 31 === 0 ? 1 : 0);
    }
  },
  grassDry(c) {
    blades(c, 74, { spread: 0.9, len: 0.98, half: 0.0095, bend: 0.12, mask: (k) => (k.r() < 0.3 ? 1 : 0) });
  },
  grassGreen(c) {
    blades(c, 80, { spread: 0.8, len: 0.92, half: 0.013, bend: 0.1 });
  },
  dune(c) {
    blades(c, 95, { spread: 1.9, len: 1.0, half: 0.0065, bend: 0.2, foot: 0.2, mask: (k) => (k.r() < 0.25 ? 1 : 0) });
  },
  mat(c) {
    bunch(c, 330, 0.45, (x, y, a, s, d, t) => c.leaf(x, y, a, c.r(0.06, 0.1), 0.0125, s, t > 0.5 && c.r() < 0.16 ? 1 : 0));
  },
  oleander(c) {
    for (let i = 0; i < 130; i++) {
      const x = 0.5 + c.r(-0.36, 0.36);
      c.leaf(x, c.r(0, 0.72), UP + (0.5 - x) * 1.4 + c.r(-0.5, 0.5), c.r(0.16, 0.24), 0.0165, 0.28 + 0.32 * (i / 130), 0);
    }
    for (let k = 0; k < 13; k++) {
      const x = 0.5 + c.r(-0.36, 0.36);
      const y = c.r(0.38, 0.9);
      for (let i = 0; i < 9; i++) c.dot(x + c.r(-0.045, 0.045), y + c.r(-0.04, 0.04), c.r(0.014, 0.024), c.r(0.5, 0.74));
    }
  },
  bark(c) {
    const a = tileNoise(11, 14, 4);
    const b = tileNoise(12, 32, 12);
    c.fill((u, v) => {
      const ridge = Math.abs(a(u, v) - 0.5) * 2;
      return [0.24 + 0.36 * Math.sqrt(ridge) + 0.16 * (b(u, v) - 0.5), 0];
    });
  },
  barkPale(c) {
    const a = tileNoise(21, 5, 4);
    const b = tileNoise(22, 28, 10);
    c.fill((u, v) => {
      const patch = a(u, v);
      return [0.5 + 0.1 * (b(u, v) - 0.5) + (patch > 0.55 ? -0.1 : 0.04), patch > 0.55 ? 0.8 : 0];
    });
  },
  barkPalm(c) {
    const b = tileNoise(31, 24, 24);
    c.fill((u, v) => {
      const p = (u * 6 + v * 8) % 1;
      const q = (((u * 6 - v * 8) % 1) + 1) % 1;
      const edge = Math.min(p, q);
      return [0.26 + 0.42 * Math.min(1, edge * 2.4) + 0.14 * (b(u, v) - 0.5), 0];
    });
  },
  /** Round, dense, leafy edge: crown silhouette for shadows. */
  blob(c) {
    for (let i = 0; i < 640; i++) {
      const [x, y, a] = c.spot(0.43, 0.5);
      c.leaf(x, y, a + c.r(-0.9, 0.9), c.r(0.05, 0.075), 0.02, 0.5, 0);
    }
  },
  /** Palm crown from above, for shadows. */
  star(c) {
    for (let k = 0; k < 17; k++) {
      const a = (k / 17) * Math.PI * 2 + c.r(-0.1, 0.1);
      for (let i = 0; i < 18; i++) {
        const t = i / 18;
        const x = 0.5 + 0.42 * t * Math.cos(a);
        const y = 0.5 + 0.42 * t * Math.sin(a);
        for (const side of [-0.8, 0.8]) c.leaf(x, y, a + side, 0.1 * (1.15 - 0.7 * t), 0.012, 0.5, 0);
      }
    }
  },
};

/** Coverage of a cell: share of texels whose scaled alpha passes the alpha test. */
function coverage(data, width, x0, y0, n, scale) {
  let hit = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) if (data[4 * (x0 + i + (y0 + j) * width) + 3] * scale >= 127.5) hit++;
  }
  return hit / (n * n);
}

function halve(level) {
  const w = level.width >> 1;
  const h = level.height >> 1;
  const out = new Uint8Array(4 * w * h);
  const { data, width } = level;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const a = 4 * (2 * i + 2 * j * width);
      const ks = [a, a + 4, a + 4 * width, a + 4 * width + 4];
      let r = 0; let g = 0; let b = 0; let s = 0;
      for (const k of ks) {
        const weight = data[k + 3] + 1;
        r += data[k] * weight;
        g += data[k + 1] * weight;
        b += data[k + 2] * weight;
        s += weight;
      }
      const o = 4 * (i + j * w);
      out[o] = r / s;
      out[o + 1] = g / s;
      out[o + 2] = b / s;
      out[o + 3] = (s - 4) / 4;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Generator: paint the atlas; yields after every cell and level.
 * @param {number} res pixels of a cell's side, a power of two
 * @returns {Generator<void, { data: Uint8Array, width: number, height: number }[]>} mip levels,
 *   the last one with cells of 8 pixels
 */
export function* leafAtlasJob(res) {
  const width = res * ATLAS_COLS;
  const height = res * ATLAS_ROWS;
  const base = { data: new Uint8Array(4 * width * height), width, height };
  const wanted = [];
  for (let id = 0; id < CELLS.length; id++) {
    const c = new Cell(res, 7919 * (id + 1));
    PAINT[CELLS[id]](c);
    let shade = 0; let mask = 0; let sum = 0;
    for (let k = 0; k < res * res; k++) {
      shade += c.shade[k] * c.alpha[k];
      mask += c.mask[k] * c.alpha[k];
      sum += c.alpha[k];
    }
    const x0 = (id % ATLAS_COLS) * res;
    const y0 = Math.floor(id / ATLAS_COLS) * res;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const k = i + j * res;
        const o = 4 * (x0 + i + (y0 + j) * width);
        const a = c.alpha[k];
        const clear = a <= 0;
        base.data[o] = 255 * Math.min(1, Math.max(0, clear ? shade / sum : c.shade[k]));
        base.data[o + 1] = 255 * Math.min(1, clear ? mask / sum : c.mask[k]);
        base.data[o + 3] = 255 * Math.min(1, a);
      }
    }
    wanted.push(coverage(base.data, width, x0, y0, res, 1));
    yield;
  }
  const levels = [base];
  for (let n = res >> 1; n >= 8; n >>= 1) {
    const level = halve(levels[levels.length - 1]);
    levels.push(level);
    yield;
  }
  // Scaled only now: each level is averaged from the true alpha of the one above.
  for (let l = 1; l < levels.length; l++) {
    const level = levels[l];
    const n = res >> l;
    for (let id = 0; id < CELLS.length; id++) {
      const x0 = (id % ATLAS_COLS) * n;
      const y0 = Math.floor(id / ATLAS_COLS) * n;
      let lo = 1;
      let hi = 8;
      for (let k = 0; k < 12; k++) {
        const mid = Math.sqrt(lo * hi);
        if (coverage(level.data, level.width, x0, y0, n, mid) < wanted[id]) lo = mid;
        else hi = mid;
      }
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const o = 4 * (x0 + i + (y0 + j) * level.width) + 3;
          level.data[o] = Math.min(255, level.data[o] * hi);
        }
      }
    }
    yield;
  }
  return levels;
}

/** The whole atlas at once. */
export function leafAtlas(res) {
  const job = leafAtlasJob(res);
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}

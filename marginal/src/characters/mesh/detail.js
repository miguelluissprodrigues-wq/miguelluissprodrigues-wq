/**
 * The relief of skin, hair, cloth and leather, and of the folds: one array texture, drawn in code. Three-free.
 *
 * `LAYERS` (builder.js) gives the numbers. Layer 0, the folds: rg = normal of the creases that run across, b = slope of the folds that hang
 * down (sideways only), a = depth of the creases. Layer 1, the face: r = brows and lashes, g = blush, b = how light (0.5 = as it is), a = where a beard grows.
 * All others: rg = normal, b = how light (0.5 = as it is), a = roughness added (0.5 = none).
 */
import { LAYERS, clamp, gauss, smooth } from './builder.js';
import { faceX } from './head.js';

export const DETAIL_SIZE = 256;
export const DETAIL_LAYERS = 12;
/** Metres that one repetition of a layer covers; the face maps its own part of the head, see `FACE`. */
export const PERIOD = [0.42, 1, 0.09, 0.07, 0.085, 0.12, 0.14, 0.13, 0.075, 0.05, 0.075, 0.05];
/** Part of the head that layer 1 shows: metres along the skin from the middle of the face, and heights above the joint of the head. */
export const FACE = { u: 0.13, low: -0.06, high: 0.14 };

const N = DETAIL_SIZE; const TAU = Math.PI * 2;
const mixed = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const TABLE = Float32Array.from({ length: 65536 }, (_, i) => mixed(i & 255, i >> 8, 5));
const hash = (x, y, s) => TABLE[((x + s * 37) & 255) | (((y + s * 101) & 255) << 8)];
/** Noise that repeats after `px` × `py` cells; x, y in 0…1. */
function noise(x, y, px, py, s) {
  const fx = x * px; const fy = y * py; const ix = Math.floor(fx); const iy = Math.floor(fy); let u = fx - ix; let v = fy - iy;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const x0 = ((ix % px) + px) % px; const y0 = ((iy % py) + py) % py; const x1 = x0 + 1 === px ? 0 : x0 + 1; const y1 = y0 + 1 === py ? 0 : y0 + 1;
  const a = hash(x0, y0, s); const b = hash(x0, y1, s); const c = a + (hash(x1, y0, s) - a) * u; return c + (b + (hash(x1, y1, s) - b) * u - c) * v;
}
const fbm = (x, y, px, py, s, o = 3) => { let a = 0; let k = 0.5; let t = 0; for (let i = 0; i < o; i++) { a += k * noise(x, y, px << i, py << i, s + i * 17); t += k; k *= 0.5; } return a / t; };
const pair = [0, 0];
/** Distance to the nearest of scattered points, and to the second. */
function cells(x, y, p, s) {
  const fx = x * p; const fy = y * p; const ix = Math.floor(fx); const iy = Math.floor(fy); let a = 9; let b = 9;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    const cx = ((ix + i) % p + p) % p; const cy = ((iy + j) % p + p) % p;
    const dx = ix + i + hash(cx, cy, s) - fx; const dy = iy + j + hash(cx, cy, s + 5) - fy; const d = dx * dx + dy * dy;
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  pair[0] = Math.sqrt(a); pair[1] = Math.sqrt(b); return pair;
}
const ridge = (n) => 1 - Math.abs(2 * n - 1);

/** Height (in units of its slope: `k` in `SPEC`), lightness −1…1, roughness −1…1 at x, y in 0…1. */
const out = [0, 0, 0];
const set = (h, l = 0, r = 0) => { out[0] = h; out[1] = l; out[2] = r; return out; };
const SPEC = {
  jersey: { k: 2.2, at(x, y) { const c = 24 * x; const v = Math.abs((c % 1) - 0.5) * 2; const row = Math.sin(TAU * (32 * y + v * 0.45)); const f = fbm(x, y, 6, 6, 3); const h = 0.35 * (1 - v * v) + 0.18 * row + 0.5 * f; return set(h, (h - 0.55) * 0.35, 0.1); } },
  poplin: { k: 1.3, at(x, y) { const a = Math.sin(TAU * 48 * x); const b = Math.sin(TAU * 48 * y); const slub = noise(x, y, 64, 5, 9) - 0.5 + (noise(x, y, 5, 64, 4) - 0.5); const h = 0.16 * a * b + 0.4 * slub + 0.5 * fbm(x, y, 5, 5, 8); return set(h, slub * 0.22, -0.05); } },
  denim: { k: 2.2, at(x, y) { const w = ridge(((x * 34 + y * 34) % 1)); const slub = noise(x, y, 80, 6, 11) - 0.5; const worn = fbm(x, y, 7, 7, 13) - 0.5; const h = 0.45 * w + 0.5 * slub; return set(h, 0.55 * slub + 0.35 * worn + 0.2 * (w - 0.5), 0.1); } },
  wool: { k: 1.6, at(x, y) { const col = Math.floor(x * 16) % 2; const w = ridge(((x * 32 * (col ? 1 : -1) + y * 40) % 1 + 1) % 1); const f = fbm(x, y, 18, 18, 21); const h = 0.28 * w + 0.7 * f; return set(h, (f - 0.5) * 0.45 + (w - 0.5) * 0.12, 0.12); } },
  nylon: { k: 1.2, at(x, y) { const g = Math.max(gauss(((x * 18) % 1) - 0.5, 0.08), gauss(((y * 18) % 1) - 0.5, 0.08)); const f = fbm(x, y, 4, 5, 31); return set(0.12 * g + 1.3 * f, (f - 0.5) * 0.12, (f - 0.5) * 0.35); } },
  leather: { k: 2, at(x, y) { const [a, b] = cells(x, y, 26, 41); const edge = smooth(0, 0.22, b - a); const f = fbm(x, y, 4, 4, 43); return set(0.4 * edge + 1.1 * f, (edge - 0.8) * 0.3 + (f - 0.5) * 0.3, (0.5 - f) * 0.45 - (edge - 0.8) * 0.2); } },
  knit: { k: 3, at(x, y) { const c = 12 * x; const v = Math.abs((c % 1) - 0.5) * 2; const loop = ridge(((y * 16 + v * 0.55) % 1)); const h = 0.75 * Math.sqrt(Math.max(0, 1 - v * v)) + 0.4 * loop * (1 - 0.6 * v) + 0.15 * fbm(x, y, 20, 20, 51); return set(h, (h - 0.8) * 0.45, 0.12); } },
  skin: { k: 0.55, at(x, y) { const [a] = cells(x, y, 30, 61); const [, b] = cells(x, y, 11, 63); const f = fbm(x, y, 5, 5, 65); return set(0.5 * smooth(0, 0.35, a) + 0.12 * b, (f - 0.5) * 0.28 + (a - 0.45) * 0.12, (0.5 - f) * 0.3); } },
  hair: { k: 3.4, at(x, y) { const wander = 0.02 * Math.sin(TAU * y) + 0.012 * Math.sin(TAU * (2 * y + 0.3)); const lock = noise(x + wander, y, 12, 1, 71); const s = noise(x + wander, y, 44, 1, 73) * 0.6 + noise(x + wander * 0.5, y, 96, 2, 75) * 0.4; const h = 1.1 * lock + 0.55 * s; return set(h, (s - 0.5) * 0.75 + (lock - 0.5) * 0.7, (0.5 - s) * 0.3); } },
  webbing: { k: 2.4, at(x, y) { const a = Math.sin(TAU * 14 * x); const b = Math.sin(TAU * 14 * y); const h = 0.32 * a * Math.sign(b) * Math.abs(b) ** 0.4 + 0.3 * noise(x, y, 28, 28, 81); return set(h, h * 0.25, 0.15); } },
};

/** Height of the creases that go across a limb, and of the folds that hang. */
function creases(x, y) {
  const wx = x + 0.07 * Math.sin(TAU * (y + 0.2)) + 0.05 * (fbm(x, y, 3, 3, 91) - 0.5); let h = 0;
  // Ridges that lean one way or the other, broken off here and there.
  for (const [n, lean, s, a] of [[5, 2, 92, 0.55], [7, -3, 95, 0.4], [11, 1, 97, 0.2]]) {
    const w = 0.22 * (fbm(wx, y, 3, 4, s) - 0.5); const p = n * y + lean * x + n * w; const r = 0.5 + 0.5 * Math.cos(TAU * p);
    h += a * r ** 2.2 * smooth(0.36, 0.62, fbm(x, y, 4, 5, s + 1, 2));
  }
  return h;
}
const hangs = (x, y) => { const w = 0.09 * Math.sin(TAU * y) + 0.16 * (fbm(x, y, 3, 2, 101, 2) - 0.5); return 0.6 * noise(x + w, y, 7, 1, 103) + 0.45 * noise(x + w * 1.4, y, 13, 2, 105) + 0.2 * noise(x + w, y, 23, 2, 107); };

const pack = (x) => Math.round(clamp(0.5 + 0.5 * x) * 255);

/** What the face layer shows at `u` metres from the middle, height `v`: brow, blush, lightness, beard. */
function face(u, v, o) {
  const a = faceX(u); const streak = (k, s) => hash(Math.floor((a * 900 + (v * k)) * 1.0), Math.floor(v * 160), s);
  // Brow: hairs that lie outwards, dense inside, thin at the tail.
  const t = (a - 0.0125) / 0.039; const line = 0.0945 + 0.0055 * Math.sin(Math.PI * clamp(0.1 + 0.72 * t)) - 0.0012 * t; const thick = 0.0041 * smooth(-0.04, 0.12, t) * (1 - 0.72 * smooth(0.45, 1.05, t));
  const brow = t > -0.08 && t < 1.08 ? smooth(1.25, 0.45, Math.abs(v - line) / Math.max(1e-4, thick)) * (0.62 + 0.38 * streak(-500, 3)) : 0;
  const blush = 0.75 * gauss(a - 0.047, 0.02) * gauss(v - 0.045, 0.018) + 0.6 * gauss(a, 0.013) * gauss(v - 0.042, 0.012) + 0.35 * gauss(a - 0.02, 0.02) * gauss(v - 0.118, 0.012);
  const fold = gauss(a - (0.0175 + 0.32 * (0.04 - v)), 0.0028) * smooth(0.05, 0.035, v) * smooth(0.002, 0.014, v);     // from the wing of the nose to the corner of the mouth
  const nostril = gauss(a - 0.0068, 0.0031) * gauss(v - 0.0292, 0.0021);
  const wing = gauss(a - 0.0158, 0.0018) * gauss(v - 0.036, 0.006);
  const under = gauss(v - (0.0575 + 0.25 * Math.abs(a - 0.03)), 0.0045) * gauss(a - 0.03, 0.013);
  const socket = gauss(a - 0.02, 0.011) * gauss(v - 0.081, 0.009) + 0.5 * gauss(a - 0.034, 0.018) * gauss(v - 0.0865, 0.004);
  const lipShade = gauss(v + 0.0035, 0.003) * gauss(a, 0.012);
  const bright = 0.3 * gauss(a, 0.005) * smooth(0.035, 0.05, v) * smooth(0.09, 0.07, v) + 0.2 * gauss(a - 0.05, 0.014) * gauss(v - 0.056, 0.01);
  const light = bright - 0.42 * fold - 1.0 * nostril - 0.3 * wing - 0.34 * under - 0.4 * socket - 0.5 * lipShade;
  const jaw = 0.05 - 0.075 * smooth(0.072, 0.02, a); const cheek = smooth(jaw + 0.012, jaw - 0.012, v) * smooth(0.127, 0.108, Math.abs(u));
  const upper = gauss(v - 0.0205, 0.0055) * smooth(0.034, 0.024, a); const free = gauss(a, 0.0235) * gauss(v - 0.0085, 0.0078);
  const beard = clamp(Math.max(cheek * smooth(-0.058, -0.04, v), upper) * (1 - 1.15 * free)) * (0.7 + 0.3 * streak(300, 7));
  o[0] = Math.round(255 * clamp(brow)); o[1] = Math.round(255 * clamp(blush)); o[2] = pack(light); o[3] = Math.round(255 * beard);
}

/**
 * All layers, RGBA, 8 bits, in pieces for a scheduler job or a loading screen.
 * @returns {Generator<void, Uint8Array>}
 */
export function* drawDetail() {
  const data = new Uint8Array(N * N * 4 * DETAIL_LAYERS); const h = new Float32Array(N * N); const g = new Float32Array(N * N); const px = [0, 0, 0, 0];
  const slope = (f, x, y, dx, dy) => f[((y + dy) & (N - 1)) * N + ((x + dx) & (N - 1))] - f[((y - dy) & (N - 1)) * N + ((x - dx) & (N - 1))];
  const base = (l) => l * N * N * 4;
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { h[y * N + x] = creases(x / N, y / N); g[y * N + x] = hangs(x / N, y / N); } if (y % 6 === 5) yield; }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      data[o] = pack(-slope(h, x, y, 2, 0) * 4.5); data[o + 1] = pack(-slope(h, x, y, 0, 2) * 4.5); data[o + 2] = pack(-slope(g, x, y, 2, 0) * 4.5); data[o + 3] = Math.round(255 * clamp(h[y * N + x]));
    }
    if (y % 48 === 47) yield;
  }
  yield;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) { face(((x + 0.5) / N * 2 - 1) * FACE.u, FACE.low + (y + 0.5) / N * (FACE.high - FACE.low), px); data.set(px, base(LAYERS.face) + (y * N + x) * 4); }
    if (y % 24 === 23) yield;
  }
  // Worked out at half the size: finer than a millimetre all the same. Then drawn out, and the slopes taken.
  const M = N / 2; const small = new Float32Array(M * M * 3); const mid = (x, y, c) => { const X = x >> 1; const Y = y >> 1; const X1 = (X + (x & 1)) & (M - 1); const Y1 = (Y + (y & 1)) & (M - 1); return 0.25 * (small[(Y * M + X) * 3 + c] + small[(Y * M + X1) * 3 + c] + small[(Y1 * M + X) * 3 + c] + small[(Y1 * M + X1) * 3 + c]); };
  for (const [name, { k, at }] of Object.entries(SPEC)) {
    const o0 = base(LAYERS[name]);
    for (let y = 0; y < M; y++) { for (let x = 0; x < M; x++) small.set(at(x / M, y / M), (y * M + x) * 3); if (y % 24 === 23) yield; }
    for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { h[y * N + x] = mid(x, y, 0); const o = o0 + (y * N + x) * 4; data[o + 2] = pack(mid(x, y, 1)); data[o + 3] = pack(mid(x, y, 2)); } if (y % 48 === 47) yield; }
    for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { const o = o0 + (y * N + x) * 4; data[o] = pack(-slope(h, x, y, 1, 0) * k); data[o + 1] = pack(-slope(h, x, y, 0, 1) * k); } if (y % 64 === 63) yield; }
  }
  return data;
}

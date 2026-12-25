/**
 * The relief of skin, hair, cloth and leather, and of the folds: one array texture, drawn in code. Three-free.
 *
 * `LAYERS` (builder.js) gives the numbers. Layer 0, the folds: rg = normal of the creases that run across, b = slope of the folds that hang
 * down (sideways only), a = depth of the creases. Layer 1, the face: r = brows and lashes, g = blush, b = how light (0.5 = as it is), a = where a beard grows.
 * Layer 12, the relief of the face, in the same places: rg = normal, b = roughness added (0.5 = none), a = the lines of age, how light (0.5 = as it is).
 * All others: rg = normal, b = how light (0.5 = as it is), a = roughness added (0.5 = none).
 */
import { LAYERS, clamp, gauss, smooth } from './builder.js';
import { REFERENCE_LINES, faceX } from './head.js';

export const DETAIL_SIZE = 256;
export const DETAIL_LAYERS = 13;
/** Metres that one repetition of a layer covers; the face maps its own part of the head, see `FACE`. */
export const PERIOD = [0.42, 1, 0.06, 0.07, 0.085, 0.12, 0.14, 0.13, 0.075, 0.05, 0.075, 0.05, 1];
/** Part of the head that the layers 1 and 12 show: metres along the skin from the middle of the face (either half shows the same), and heights above the joint of the head, both on the reference face. The share `again` at the outer edge repeats the middle, because the texture does. */
export const FACE = { u: 0.13, low: -0.06, high: 0.14, again: 0.035 };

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
  jersey: { k: 1.3, at(x, y) { const c = 24 * x; const v = Math.abs((c % 1) - 0.5) * 2; const row = Math.sin(TAU * (32 * y + v * 0.45)); const f = fbm(x, y, 6, 6, 3); const h = 0.35 * (1 - v * v) + 0.18 * row + 0.5 * f; return set(h, (h - 0.55) * 0.16, 0.1); } },
  poplin: { k: 1.3, at(x, y) { const a = Math.sin(TAU * 48 * x); const b = Math.sin(TAU * 48 * y); const slub = noise(x, y, 64, 5, 9) - 0.5 + (noise(x, y, 5, 64, 4) - 0.5); const h = 0.16 * a * b + 0.4 * slub + 0.5 * fbm(x, y, 5, 5, 8); return set(h, slub * 0.22, -0.05); } },
  denim: { k: 1.3, at(x, y) { const w = ridge(((x * 34 + y * 34) % 1)); const slub = noise(x, y, 80, 6, 11) - 0.5; const worn = fbm(x, y, 7, 7, 13) - 0.5; const h = 0.45 * w + 0.5 * slub; return set(h, 0.4 * slub + 0.35 * worn + 0.08 * (w - 0.5), 0.1); } },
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

const faceU = (x) => (x < N * (1 - FACE.again) ? x + 0.5 : N - x - 0.5) / N * FACE.u;
/** Share of a brow at `a` metres from the middle, height `v`: hairs that stand up at the inner end and lie outwards at the tail. */
function browAt(a, v) {
  const t = (a - 0.0128) / 0.0385; if (t < -0.12 || t > 1.12) return 0;
  const n = v - (0.0958 + 0.004 * Math.sin(Math.PI * clamp(0.1 + 0.74 * t)) - 0.0022 * t); const thick = 0.0043 * smooth(-0.1, 0.16, t) * (1 - 0.68 * smooth(0.45, 1.05, t)); const lean = 0.35 + 2.6 * smooth(-0.05, 0.4, t);
  const hair = noise(((a * 1000 - n * 1000 * lean) * 0.75 + 640) / 1280, (v * 1000 + 60) / 200, 1280, 40, 111); const body = 1 - Math.abs(n) / Math.max(1e-4, thick);
  return smooth(-0.32, 0.55, body + (hair - 0.5) * 1.5) * (0.55 + 0.45 * hair);
}
const lipT = (a) => clamp(a / REFERENCE_LINES.mw);
/** 1 on the lips. */
const lipAt = (a, v) => (a > REFERENCE_LINES.mw ? 0 : smooth(1, 0.84, a / REFERENCE_LINES.mw) * smooth(-0.0004, 0.0008, REFERENCE_LINES.lip(a, 1, 1) - v) * smooth(-0.0004, 0.0008, v - REFERENCE_LINES.lip(a, -1, 1)));
/** The line from the wing of the nose to the corner of the mouth: distance from it, and how much of it is there. */
const foldAt = (a, v) => [a - (0.0178 + 0.3 * (0.041 - v) + 0.0012 * Math.sin(v * 160)), smooth(0.044, 0.037, v) * smooth(-0.002, 0.013, v)];

/** What the face layer shows at `u` metres from the middle, height `v`: brow, blush, lightness, beard. */
function face(u, v, o) {
  const a = faceX(u, v); const L = REFERENCE_LINES; const patch = fbm(u / FACE.u, (v - FACE.low) / 0.2, 7, 11, 121, 3) - 0.5; const fine = fbm(u / FACE.u, (v - FACE.low) / 0.2, 38, 58, 125, 2) - 0.5;
  const blush = 0.5 * gauss(a - 0.046, 0.0185) * gauss(v - 0.044, 0.0165) + 0.62 * gauss(a, 0.0115) * gauss(v - 0.041, 0.011) + 0.35 * gauss(a - 0.013, 0.006) * gauss(v - 0.035, 0.007) + 0.22 * gauss(a, 0.017) * gauss(v + 0.026, 0.011) + 0.2 * gauss(a - 0.03, 0.016) * gauss(v - 0.062, 0.006) + 0.32 * patch + 0.2 * fine;
  const [fd, fk] = foldAt(a, v); const nostril = gauss(a - 0.0072, 0.0034) * gauss(v - 0.0292 - 0.12 * Math.max(0, a - 0.0072), 0.0021); const wing = gauss(a - 0.0186, 0.0016) * gauss(v - 0.0365, 0.0062);
  const eye = L.eyeT(a); const inEye = smooth(-0.12, 0.08, eye) * smooth(1.14, 0.94, eye); const crease = gauss(v - L.lidUp(a) - L.fold, 0.0011) * inEye; const under = gauss(v - L.lidLow(a) + 0.0085, 0.0034) * smooth(-0.1, 0.2, eye) * smooth(1.05, 0.5, eye);
  const lip = lipAt(a, v); const corner = gauss(a - L.mw - 0.0006, 0.0022) * gauss(v - L.part(L.mw), 0.0032);
  const bright = 0.14 * gauss(a, 0.0045) * smooth(0.036, 0.05, v) * smooth(0.09, 0.07, v) + 0.12 * gauss(a - 0.048, 0.013) * gauss(v - 0.056, 0.008) + 0.1 * gauss(v - L.lip(Math.min(a, L.mw), 1, 1) - 0.0012, 0.0009) * smooth(0.016, 0.004, a);
  const light = bright - 0.06 * gauss(fd, 0.0034) * fk - 1.1 * nostril - 0.14 * wing - 0.34 * crease - 0.2 * under - 0.12 * gauss(a - 0.0185, 0.007) * gauss(v - 0.0785, 0.007) - 0.2 * gauss(v + 0.0055, 0.003) * gauss(a, 0.012) - 0.12 * corner
    + 0.09 * patch + 0.15 * fine * (1 - lip) + lip * (0.2 * (noise(a / 0.05 + 0.5, v / 0.2 + 0.4, 46, 9, 131) - 0.5) - 0.12 * smooth(0.002, 0.0, Math.abs(v - L.part(a))));
  const jaw = 0.047 - 0.07 * smooth(0.069, 0.02, a); const cheek = smooth(jaw + 0.013, jaw - 0.011, v) * smooth(0.127, 0.112, Math.abs(u));
  const upper = gauss(v - 0.0212, 0.0052) * smooth(0.034, 0.024, a) * (1 - 0.35 * gauss(a, 0.0025)); const free = gauss(a, 0.0245) * gauss(v - 0.0078, 0.0085) + 0.5 * gauss(a - 0.017, 0.006) * gauss(v + 0.007, 0.006);
  const grain = noise(u / FACE.u, (v - FACE.low) / 0.2, 170, 170, 141); const beard = clamp(Math.max(cheek * smooth(-0.0595, -0.05, v), upper) * (1 - 1.1 * free) * (1 - lip)) * clamp(0.5 + 0.85 * (grain - 0.22) + 0.6 * patch);
  o[0] = Math.round(255 * clamp(browAt(a, v))); const edge = smooth(0.1235, 0.104, Math.abs(u)); o[1] = Math.round(255 * clamp(blush) * edge); o[2] = pack(light * edge); o[3] = Math.round(255 * clamp(beard));
}

/** Lines that come with age, 0…1 deep: across the forehead, between the brows, from the corner of the eye, under it, beside the mouth. */
function wrinkle(a, v) {
  const line = (d, w) => gauss(d, w) - 0.45 * gauss(d + w * 1.7, w * 1.1); let k = 0; const wander = 0.0011 * Math.sin(a * 190) + 0.0014 * (noise(a / 0.13, 0.3, 9, 1, 151) - 0.5);
  for (const [y, s, far] of [[0.1085, 0.75, 0.042], [0.1165, 1, 0.05], [0.125, 0.85, 0.046], [0.1325, 0.5, 0.036]]) k += s * line(v - y - wander - 0.0025 * gauss(a - 0.024, 0.014), 0.0009) * smooth(far, far - 0.018, a);
  k += 0.9 * line(a - 0.0078 - 0.12 * (v - 0.094), 0.0009) * gauss(v - 0.0945, 0.0075);
  const x = a - 0.0478; const y = v - 0.071; const r = Math.hypot(x, y); const g = Math.atan2(y, x); for (const at of [-0.62, -0.2, 0.2, 0.58]) k += 0.85 * line((g - at) * r, 0.0007) * smooth(0.003, 0.006, r) * smooth(0.0175, 0.01, r);
  k += 0.6 * line(v - REFERENCE_LINES.lidLow(a) + 0.0062 + 0.0012 * Math.sin(a * 220), 0.0009) * gauss(a - 0.031, 0.011) + 0.45 * line(v - REFERENCE_LINES.lidLow(a) + 0.0105, 0.001) * gauss(a - 0.027, 0.01);
  const [fd, fk] = foldAt(a, v); k += 0.62 * line(fd, 0.0016) * fk; k += 0.45 * line(a - 0.0275 - 0.1 * (0.004 - v), 0.001) * smooth(0.006, 0.001, v) * smooth(-0.02, -0.008, v);
  for (const y0 of [0.028, 0.034]) k += 0.3 * line(a - 0.052 - 0.3 * (v - y0), 0.0009) * gauss(v - y0, 0.012);
  return k;
}
/** Height in millimetres of what is too fine for the grid of the face. */
function reliefAt(u, v) {
  const a = faceX(u, v); const L = REFERENCE_LINES; const eye = L.eyeT(a); const inEye = smooth(-0.1, 0.1, eye) * smooth(1.12, 0.92, eye); const lip = lipAt(a, v); const [fd, fk] = foldAt(a, v);
  const x = u / FACE.u; const y = (v - FACE.low) / 0.2; const edge = smooth(0.1235, 0.104, Math.abs(u)); const oily = gauss(a, 0.028) * smooth(0.0, 0.03, v);
  return 0.5 * browAt(a, v) - 0.55 * gauss(v - L.lidUp(a) - L.fold, 0.0009) * inEye - 0.3 * gauss(v - L.lidLow(a) + 0.0035, 0.0009) * inEye - 0.14 * gauss(fd, 0.003) * fk - 0.35 * gauss(a - 0.0186, 0.0018) * gauss(v - 0.0365, 0.006)
    - 1.6 * gauss(a - 0.0072, 0.003) * gauss(v - 0.0292, 0.002) + 0.35 * gauss(a - 0.0046, 0.0013) * smooth(0.0155, 0.018, v) * smooth(0.027, 0.0235, v)
    + lip * 0.34 * (noise(a / 0.05 + 0.5, v / 0.2 + 0.4, 46, 5, 131) - 0.5) + (1 - lip) * edge * ((0.07 + 0.07 * oily) * (noise(x, y, 120, 180, 161) - 0.5) + 0.05 * (noise(x, y, 44, 66, 163) - 0.5));
}

/**
 * All layers, RGBA, 8 bits, in pieces for a scheduler job or a loading screen.
 * @returns {Generator<void, Uint8Array>}
 */
export function* drawDetail() {
  const data = new Uint8Array(N * N * 4 * DETAIL_LAYERS); const h = new Float32Array(N * N); const g = new Float32Array(N * N); const px = [0, 0, 0, 0];
  const slope = (f, x, y, dx, dy) => f[((y + dy) & (N - 1)) * N + ((x + dx) & (N - 1))] - f[((y - dy) & (N - 1)) * N + ((x - dx) & (N - 1))];
  const base = (l) => l * N * N * 4;
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { h[y * N + x] = creases(x / N, y / N); g[y * N + x] = hangs(x / N, y / N); } if (y % 3 === 2) yield; }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      data[o] = pack(-slope(h, x, y, 2, 0) * 4.5); data[o + 1] = pack(-slope(h, x, y, 0, 2) * 4.5); data[o + 2] = pack(-slope(g, x, y, 2, 0) * 4.5); data[o + 3] = Math.round(255 * clamp(h[y * N + x]));
    }
    if (y % 48 === 47) yield;
  }
  yield;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) { face(faceU(x), FACE.low + (y + 0.5) / N * (FACE.high - FACE.low), px); data.set(px, base(LAYERS.face) + (y * N + x) * 4); }
    if (y % 3 === 2) yield;
  }
  {                                                              // what lies on the face, too fine for its grid: rg = normal, b = roughness (0.5 = as it is), a = the lines of age (0.5 = none, below: dark)
    const o0 = base(LAYERS.relief); const at = (x, y) => h[Math.min(N - 1, Math.max(0, y)) * N + (x & (N - 1))]; const mu = FACE.u / N * 2000; const mv = (FACE.high - FACE.low) / N * 2000;
    for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) h[y * N + x] = reliefAt(faceU(x), FACE.low + (y + 0.5) / N * (FACE.high - FACE.low)); if (y % 3 === 2) yield; }
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const o = o0 + (y * N + x) * 4; const u = faceU(x); const v = FACE.low + (y + 0.5) / N * (FACE.high - FACE.low); const a = faceX(u, v);
        data[o] = pack(-(at(x + 1, y) - at(x - 1, y)) / mu); data[o + 1] = pack(-(at(x, y + 1) - at(x, y - 1)) / mv);
        data[o + 2] = pack(-0.35 * gauss(a, 0.02) * smooth(0.03, 0.05, v) - 0.3 * gauss(a, 0.035) * gauss(v - 0.118, 0.014) - 0.2 * gauss(a, 0.014) * gauss(v + 0.026, 0.01) + 0.5 * (noise(u / FACE.u, y / N, 60, 60, 165) - 0.5)); data[o + 3] = pack(-0.95 * wrinkle(a, v));
      }
      if (y % 3 === 2) yield;
    }
    yield;
  }
  // Worked out at half the size: finer than a millimetre all the same. Then drawn out, and the slopes taken.
  const M = N / 2; const small = new Float32Array(M * M * 3); const mid = (x, y, c) => { const X = x >> 1; const Y = y >> 1; const X1 = (X + (x & 1)) & (M - 1); const Y1 = (Y + (y & 1)) & (M - 1); return 0.25 * (small[(Y * M + X) * 3 + c] + small[(Y * M + X1) * 3 + c] + small[(Y1 * M + X) * 3 + c] + small[(Y1 * M + X1) * 3 + c]); };
  for (const [name, { k, at }] of Object.entries(SPEC)) {
    const o0 = base(LAYERS[name]);
    for (let y = 0; y < M; y++) { for (let x = 0; x < M; x++) small.set(at(x / M, y / M), (y * M + x) * 3); if (y % 12 === 11) yield; }
    for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { h[y * N + x] = mid(x, y, 0); const o = o0 + (y * N + x) * 4; data[o + 2] = pack(mid(x, y, 1)); data[o + 3] = pack(mid(x, y, 2)); } if (y % 48 === 47) yield; }
    for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { const o = o0 + (y * N + x) * 4; data[o] = pack(-slope(h, x, y, 1, 0) * k); data[o + 1] = pack(-slope(h, x, y, 0, 1) * k); } if (y % 64 === 63) yield; }
  }
  return data;
}

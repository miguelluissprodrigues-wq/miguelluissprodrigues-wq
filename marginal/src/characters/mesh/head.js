/**
 * Head, face, hair, beard, glasses and headgear. Three-free.
 * Local frame: head joint at the origin, crown at y = 0.19, face towards −Z; `hs` scales it.
 */
import { B } from '../skeleton.js';
import { clamp, curve, lerp, mixHex, smooth } from './builder.js';

const RAD = Math.PI / 180;
/** Columns: 0° right ear, 90° nose, 180° left ear, 270° back. Dense at the front. */
const ALL_COLS = [0, 24, 42, 56, 68, 79, 90, 101, 112, 124, 138, 156, 180, 206, 238, 270, 302, 334].map((d) => d * RAD);
const E = 2 / 2.25;

// height: half width, depth to the front, depth to the back
const SKULL = curve([
  [-0.05, 0.036, 0.05, 0.05], [-0.041, 0.045, 0.082, 0.056], [-0.03, 0.053, 0.0915, 0.063], [-0.012, 0.0605, 0.0925, 0.073], [0.012, 0.066, 0.0925, 0.083],
  [0.035, 0.0705, 0.092, 0.09], [0.06, 0.0735, 0.0905, 0.096], [0.085, 0.0755, 0.093, 0.1], [0.11, 0.0755, 0.0935, 0.1], [0.135, 0.071, 0.0865, 0.094],
  [0.158, 0.06, 0.07, 0.079], [0.176, 0.042, 0.047, 0.055], [0.187, 0.0215, 0.024, 0.029],
]);
const ALL_ROWS = [-0.05, -0.041, -0.03, -0.014, 0.004, 0.019, 0.03, 0.038, 0.048, 0.06, 0.072, 0.084, 0.098, 0.118, 0.14, 0.16, 0.176, 0.187];
const gauss = (d, w) => Math.exp(-((d / w) ** 2));

/** Head surface of one person. */
export class HeadShape {
  constructor(person, skel) {
    this.k = skel.headScale;
    this.o = [skel.bindP[B.head * 3], skel.bindP[B.head * 3 + 1], skel.bindP[B.head * 3 + 2]];
    this.face = person.face;
    this.wide = person.face.width; this.jaw = person.face.jaw; this.nose = person.face.nose;
    this.full = person.shape.girth;
  }

  /** Half width and depths at height `y`. */
  radii(y) {
    const r = SKULL(y);
    const low = smooth(0.05, -0.03, y);
    const w = this.wide * lerp(1, this.jaw, low) * lerp(1, lerp(1, this.full, 0.35), smooth(0.07, 0, y));
    return [r[0] * w, r[1], r[2]];
  }

  _relief(x, y) {
    const n = this.nose; const ax = Math.abs(x);
    let d = 0;
    // nose: bridge, tip, wings
    const len = y > 0.0345 ? smooth(0.092, 0.041, y) ** 1.25 : smooth(0.0255, 0.0355, y);
    d += 0.0235 * n * len * gauss(ax, 0.0078 + 0.005 * smooth(0.075, 0.04, y));
    d += 0.004 * gauss(ax, 0.011) * gauss(y - 0.085, 0.018);
    d -= 0.0075 * gauss(ax - 0.031, 0.0145) * gauss(y - 0.073, 0.0125);             // eye sockets
    d += 0.0035 * gauss(ax - 0.03, 0.02) * gauss(y - 0.094, 0.009) * this.face.brow;  // brow ridge
    d += 0.0035 * gauss(ax - 0.043, 0.017) * gauss(y - 0.045, 0.017);                // cheekbones
    d += 0.0042 * gauss(ax, 0.021) * gauss(y - 0.0095, 0.0105);                       // lips
    d += 0.006 * gauss(ax, 0.02) * gauss(y + 0.026, 0.012) * this.face.chin;         // chin
    d -= 0.002 * gauss(ax, 0.022) * gauss(y + 0.008, 0.006);
    return d;
  }

  /** Point at column angle `a`, height `y`, `off` metres outside. */
  at(a, y, off = 0, relief = true) {
    const [w, f, bk] = this.radii(y);
    const c = Math.cos(a); const s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** E * w;
    let z = s > 0 ? -(s ** E) * f : (-s) ** E * bk;
    if (relief && s > 0) z -= this._relief(x, y) * smooth(0, 0.5, s);
    const slope = smooth(0.12, 0.187, y);                        // near the crown "outside" is up
    const l = Math.hypot(x, z) || 1;
    return this.place(x + x / l * off * (1 - slope * 0.55), y + off * slope, z + z / l * off * (1 - slope * 0.55));
  }

  /** Point of the face in front of (x, y). */
  front(x, y, off = 0) {
    const [w, f] = this.radii(y);
    const c = Math.min(0.999, Math.abs(x) / w) ** (1 / E);
    return this.place(x, y, -(Math.sqrt(1 - c * c) ** E) * f - this._relief(x, y) - off);
  }

  place(x, y, z) { return [this.o[0] + x * this.k, this.o[1] + y * this.k, this.o[2] + z * this.k]; }
}

const HEAD = [B.head, 1];

/** Skull with the face, ears, eyes, brows and mouth. */
export function buildHead(b, h, person, M) {
  const { skin } = M;
  b.crease();
  const beardTint = person.beard?.kind === 'stubble' ? person.beard.color : null;
  const blush = { ...skin, color: mixHex(skin.color, 0xC4543C, 0.2), linear: null };
  const shadow = beardTint === null ? null : { ...skin, color: mixHex(skin.color, beardTint, 0.32), linear: null };
  const ROWS = b.low ? ALL_ROWS.filter((_, i) => ![1, 4, 6, 9, 11, 13, 16].includes(i)) : ALL_ROWS; const COLS = b.low ? ALL_COLS.filter((_, i) => ![4, 8, 13, 15, 17].includes(i)) : ALL_COLS;
  let prev = null;
  for (const y of ROWS) {
    const row = COLS.map((a) => {
      const p = h.at(a, y); const x = Math.abs(p[0] / h.k); const front = Math.sin(a) > 0.2;
      let mat = skin;
      if (front && y > 0.025 && y < 0.055 && (x < 0.012 || (x > 0.03 && x < 0.058))) mat = blush;
      if (shadow && y < 0.03 && Math.sin(a) > -0.1 && !(x < 0.02 && y > 0.002 && y < 0.02)) mat = shadow;
      const socket = front ? 0.16 * gauss(x - 0.03, 0.014) * gauss(y - 0.077, 0.012) : 0;
      const under = smooth(-0.03, -0.05, y) * 0.35 + (front ? 0.14 * gauss(x, 0.012) * gauss(y - 0.026, 0.006) : 0);
      const w = y < -0.03 ? [B.head, 0.75, B.neck, 0.25] : HEAD;
      return b.vertex(p, mat, w, 0, 0, 1 - socket - under);
    });
    if (prev) b.strip(prev, row); else b.cap([...row].reverse(), h.place(0, -0.052, 0.01), skin, [B.head, 0.6, B.neck, 0.4], true, 0.6);
    prev = row;
  }
  b.cap(prev, h.place(0, 0.19, 0.002), skin, HEAD);
  if (!M.hideEars) for (const s of [1, -1]) ear(b, h, s, skin);
  eyes(b, h, person, M);
  mouth(b, h, person, skin);
}

function ear(b, h, s, skin) {
  b.crease();
  const [w] = h.radii(0.062);
  const inner = []; const outer = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const y = 0.06 + Math.sin(a) * 0.029 * (i === 1 || i === 3 ? 1.1 : 1); const z = 0.012 - Math.cos(a) * 0.015 * (Math.sin(a) < 0 ? 0.75 : 1.1);
    outer.push(b.vertex(h.place(s * (w + 0.011 + 0.004 * -Math.cos(a)), y, z + 0.004), skin, HEAD));
    inner.push(b.vertex(h.place(s * (w - 0.004), 0.06 + Math.sin(a) * 0.022, z), skin, HEAD, 0, 0, 0.8));
  }
  const c = b.vertex(h.place(s * (w + 0.004), 0.06, 0.012), skin, HEAD, 0, 0, 0.62);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    if (s > 0) { b.quad(inner[j], inner[i], outer[i], outer[j]); b.tri(outer[j], outer[i], c); } else { b.quad(inner[i], inner[j], outer[j], outer[i]); b.tri(outer[i], outer[j], c); }
  }
}

/** Fan of points on the face; `pts` anticlockwise as seen from the front (viewer's right is −X). */
function patch(b, h, pts, centre, mat, weights, off, shade = 1, edge = off) {
  b.crease();
  const c = b.vertex(h.front(centre[0], centre[1], off), mat, weights, 0, 0, shade);
  const row = pts.map(([x, y]) => b.vertex(h.front(x, y, edge), mat, weights, 0, 0, shade));
  for (let i = 0; i < row.length; i++) {
    const p = pts[i]; const q = pts[(i + 1) % pts.length];
    const turn = (p[0] - centre[0]) * (q[1] - centre[1]) - (p[1] - centre[1]) * (q[0] - centre[0]);
    if (turn < 0) b.tri(c, row[i], row[(i + 1) % row.length]); else b.tri(c, row[(i + 1) % row.length], row[i]);
  }
}

/** Band on the face between two lines of points. */
function band(b, h, upper, lower, mat, weights, off, shade = 1) {
  b.crease();
  const u = upper.map(([x, y]) => b.vertex(h.front(x, y, off), mat, weights, 0, 0, shade));
  const l = lower.map(([x, y]) => b.vertex(h.front(x, y, off), mat, weights, 0, 0, shade));
  const right = upper[0][0] > upper[upper.length - 1][0];      // runs to the viewer's right
  if (right) b.strip(l, u, false); else b.strip([...l].reverse(), [...u].reverse(), false);
}

function eyes(b, h, person, M) {
  const F = person.face; const size = F.eye * (person.female ? 1.06 : 1);
  const y0 = 0.0725;
  const white = { color: 0xE9E4DC, rough: 0.35 };
  const iris = { color: person.eyes, rough: 0.2 }; const pupil = { color: 0x120E0C, rough: 0.15 };
  const lash = { color: mixHex(person.hair.color, 0x120C0A, 0.65), rough: 0.9 };
  const lid = { ...M.skin, color: mixHex(M.skin.color, 0x7A3A2A, 0.16), linear: null };
  const brow = { color: mixHex(person.browColor ?? person.hair.color, 0x201612, 0.2), rough: 0.95 };
  const W = 0.0142 * size; const H = 0.0066 * size;
  const top = (t) => y0 + H * Math.sin(Math.PI * t) ** 0.75 * 1.05 + 0.0012 * t;        // t: 0 inner, 1 outer corner
  const low = (t) => y0 - H * Math.sin(Math.PI * t) ** 0.9 * 0.82 + 0.0012 * t;
  for (const s of [1, -1]) {
    const X = (t) => s * (0.0315 * F.width - W + 2 * W * t);
    const T = [0, 0.18, 0.38, 0.62, 0.82, 1];
    patch(b, h, [...T.map((t) => [X(t), top(t)]), ...T.slice(1, -1).reverse().map((t) => [X(t), low(t)])], [X(0.5), y0], white, HEAD, 0.0022, 1, 0.0012);
    const disc = (r, mat, off, cx = 0, cy = 0, n = b.low ? 6 : 10) => patch(b, h, Array.from({ length: n }, (_, i) => [X(0.5) + cx + Math.cos(i / n * 2 * Math.PI) * r, y0 + 0.0008 + cy + Math.sin(i / n * 2 * Math.PI) * Math.min(r, H * 0.97)]), [X(0.5) + cx, y0 + 0.0008 + cy], mat, [B.eyes, 1], off);
    disc(0.0063 * size, iris, 0.0029);
    disc(0.0032 * size, pupil, 0.0033, 0, 0, 7);
    disc(0.0011, { color: 0xFFFFFF, rough: 0.1 }, 0.0036, 0.0022, 0.0022, 5);
    // Upper lashes, a crease above, and the lid that comes down in a blink.
    const lift = person.female ? 0.0026 : 0.0017;
    band(b, h, T.map((t) => [X(t * 1.04), top(t) + lift * (0.45 + 0.75 * t)]), T.map((t) => [X(t * 1.04), top(t) - 0.0004]), lash, HEAD, 0.0036);
    band(b, h, T.map((t) => [X(-0.04 + 1.08 * t), y0 + 0.0195 * size - 0.004 * Math.abs(t - 0.5)]), T.map((t) => [X(-0.04 + 1.08 * t), top(t) + 0.0026]), lid, [B.lids, 1], 0.0026);
    // Brow
    const f = F.brow; const thick = 0.0042 * f; const by = y0 + 0.0205;
    const up = [0, 0.25, 0.5, 0.75, 1].map((t) => [s * (0.0135 + 0.036 * t) * F.width, by + 0.0045 * Math.sin(Math.PI * (0.15 + 0.7 * t)) + F.browTilt * (t - 0.4) * 0.008]);
    band(b, h, up.map(([x, y], i) => [x, y + thick * [0.35, 0.55, 0.5, 0.38, 0.05][i]]), up.map(([x, y], i) => [x, y - thick * [0.6, 0.5, 0.4, 0.3, 0.05][i]]), brow, HEAD, 0.0035);
  }
}

function mouth(b, h, person, skin) {
  const y = 0.0085; const W = 0.0225 * person.face.mouth;
  const tint = mixHex(skin.color, person.lips ?? 0x9A4038, person.lips ? 0.75 : person.female ? 0.48 : 0.3);
  const lip = { color: tint, rough: 0.5 }; const dark = { color: 0x3A1512, rough: 0.7 };
  const T = [0, 0.2, 0.38, 0.5, 0.62, 0.8, 1]; const X = (t) => W * (1 - 2 * t);
  const smile = (t) => person.face.smile * 0.0045 * (2 * t - 1) ** 2;
  const full = person.female ? 1.2 : 0.9;
  const fat = (t) => Math.sin(Math.PI * t) ** 0.7;
  band(b, h, T.map((t) => [X(t), y + smile(t) + 0.0008]), T.map((t) => [X(t), y + smile(t) - 0.0105 * fat(t)]), dark, HEAD, 0.0004);
  band(b, h, T.map((t) => [X(t), y + smile(t) + 0.0046 * full * fat(t) * (Math.abs(t - 0.5) < 0.05 ? 0.8 : 1)]), T.map((t) => [X(t), y + smile(t)]), lip, HEAD, 0.0012, 0.9);
  band(b, h, T.map((t) => [X(t), y + smile(t) - 0.0004]), T.map((t) => [X(t), y + smile(t) - 0.0062 * full * fat(t)]), lip, [B.jaw, 1], 0.0014);
}

/**
 * Hair styles: hairline height per column from the front (0°) to the back (180°), thickness, extras.
 * `line` rows: [angle from the front, height].
 */
const LINES = {
  short: [[0, 0.137], [25, 0.138], [48, 0.118], [66, 0.092], [78, 0.05], [90, 0.066], [105, 0.036], [130, -0.002], [180, -0.014]],
  crop: [[0, 0.141], [25, 0.144], [48, 0.122], [66, 0.1], [78, 0.066], [90, 0.074], [105, 0.05], [130, 0.02], [180, 0.008]],
  receding: [[0, 0.15], [22, 0.164], [46, 0.142], [66, 0.1], [78, 0.056], [90, 0.068], [105, 0.036], [130, -0.002], [180, -0.012]],
  long: [[0, 0.134], [22, 0.132], [45, 0.112], [62, 0.07], [75, 0.02], [90, -0.02], [105, -0.04], [130, -0.046], [180, -0.048]],
  pulled: [[0, 0.136], [25, 0.134], [48, 0.114], [66, 0.09], [78, 0.062], [90, 0.076], [105, 0.04], [130, 0.0], [180, -0.02]],
  fringe: [[0, 0.104], [22, 0.103], [42, 0.1], [58, 0.07], [75, 0.02], [90, -0.02], [105, -0.04], [130, -0.046], [180, -0.048]],
};
const STYLES = {
  short: { line: 'short', thick: 0.013, top: 0.011, quiff: 0.008 },
  crop: { line: 'crop', thick: 0.006, top: 0.004 },
  side: { line: 'short', thick: 0.012, top: 0.013, quiff: 0.012, part: 0.012 },
  curly: { line: 'short', thick: 0.021, top: 0.02, rough: 0.0075 },
  messy: { line: 'short', thick: 0.017, top: 0.017, rough: 0.006, quiff: 0.006 },
  grey: { line: 'receding', thick: 0.011, top: 0.006 },
  receding: { line: 'receding', thick: 0.009, top: 0.005 },
  bald: { line: 'receding', thick: 0.008, top: 0, open: 0.112 },
  bob: { line: 'long', thick: 0.017, top: 0.012, fall: -0.062, flare: 0.008, part: 0.006 },
  long: { line: 'long', thick: 0.014, top: 0.011, fall: -0.2, flare: 0.012, part: 0.008 },
  wavy: { line: 'long', thick: 0.02, top: 0.014, fall: -0.17, flare: 0.028, rough: 0.005, part: 0.008 },
  fringe: { line: 'fringe', thick: 0.015, top: 0.011, fall: -0.1, flare: 0.006 },
  ponytail: { line: 'pulled', thick: 0.008, top: 0.007, tail: 0.24 },
  bun: { line: 'pulled', thick: 0.009, top: 0.009, bun: 0.036 },
  topknot: { line: 'pulled', thick: 0.008, top: 0.006, bun: 0.026, high: true },
  braid: { line: 'pulled', thick: 0.01, top: 0.008, tail: 0.32, braid: true },
};
/** Hair style names. */
export const HAIR_STYLES = Object.keys(STYLES);

const FINE = Array.from({ length: 24 }, (_, i) => i * 15 * RAD); const COARSE = FINE.filter((_, i) => i % 2 === 0);
let HCOLS = FINE;                                             // set by `buildHair` and `buildHat` for the detail wanted

/** @param {number|null} cover height above which a hat covers the hair (kept flat there) */
export function buildHair(b, h, person, cover = null) {
  const st = STYLES[person.hair.style];
  if (!st) return;
  HCOLS = b.low ? COARSE : FINE;
  const base = { color: person.hair.color, rough: 0.72 };
  const line = curve(LINES[st.line]);
  const fromFront = (a) => { const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); return Math.min(180, d); };
  const noise = (a, u) => (st.rough || 0) * (Math.sin(a * 7 + u * 13) + Math.sin(a * 11 - u * 17 + 1)) * 0.6;
  b.crease();
  const U = b.low ? [0, 0.32, 0.62, 0.92, 1] : [0, 0.16, 0.32, 0.48, 0.62, 0.76, 0.88, 0.96, 1];
  const rows = U.map((u) => HCOLS.map((a) => {
    const d = fromFront(a); const y1 = line(d)[0]; const x = Math.cos(a);
    const top = st.open ?? 0.1905;
    let y = top - (top - y1) * (u < 1 ? 1 - Math.cos(u * Math.PI / 2 * 1.0) : 1);
    if (u === 0 && !st.open) y = 0.1895;
    const front = smooth(60, 0, d);
    let off = lerp(st.top, st.thick, smooth(0.17, 0.1, y)) + noise(a, u);
    off += (st.quiff || 0) * front * Math.exp(-(((u - 0.72) / 0.28) ** 2));
    if (st.part) off -= st.part * Math.exp(-(((x * 0.075 - 0.032) / 0.008) ** 2)) * smooth(0.12, 0.16, y);
    if (u >= 0.96) off *= u === 1 ? 0.05 : 0.7;
    if (u === 0 && st.open) off = 0.001;
    if (cover !== null && y > cover - 0.02) off = Math.min(off, 0.004);
    const p = h.at(a, Math.min(y, 0.187), Math.max(0.0012, off), false);
    const sh = 0.72 + 0.28 * smooth(0, 0.1, y) + 0.1 * Math.sin(a * 13 + u * 3) * 0.7 - (u === 1 ? 0.15 : 0);
    return b.vertex(p, base, HEAD, a * 0.09, y, sh);
  }));
  for (let r = 0; r < rows.length - 1; r++) b.strip(rows[r + 1], rows[r]);
  if (!st.open) b.cap(rows[0], h.place(0, 0.19 + (cover !== null ? 0.003 : st.top), 0.002), base, HEAD);
  if (st.fall) curtain(b, h, st, base, line, noise);
  if (st.bun) {
    const y = st.high ? 0.175 : 0.085; const z = st.high ? 0.06 : 0.118;
    if (!(st.high && cover !== null)) ball(b, h.place(0, y, z), [st.bun * h.k * 1.1, st.bun * h.k, st.bun * h.k * 0.85], base, HEAD, 8, 6);
  }
  if (st.tail) {
    b.crease();
    const n = 7; let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n; const r = (0.02 * Math.sin(Math.PI * (0.18 + 0.74 * t)) + 0.004) * (st.braid ? 0.8 + 0.25 * (i % 2) : 1.15);
      const y = 0.1 - st.tail * t; const z = 0.104 + 0.036 * Math.sin(Math.PI * Math.min(1, t * 1.3) * 0.7) + 0.012 * t;
      const w = [B.head, 1 - 0.6 * t, B.neck, 0.25 * t, B.chest, 0.35 * t];
      const row = Array.from({ length: 7 }, (_, k) => { const a = k / 7 * 2 * Math.PI; return b.vertex(h.place(Math.cos(a) * r * 1.15, y, z - Math.sin(a) * r), base, w, 0, 0, 0.85 + 0.15 * Math.sin(a * 3)); });
      if (prev) b.strip(row, prev); else b.cap(row, h.place(0, y + 0.006, z - 0.01), base, w);
      prev = row;
    }
    b.cap([...prev].reverse(), h.place(0, 0.1 - st.tail - 0.02, 0.13), base, [B.head, 0.4, B.neck, 0.25, B.chest, 0.35], true);
  }
}

/** Long hair below the hairline, behind the ears and round the neck. */
function curtain(b, h, st, mat, line, noise) {
  const n = b.low ? 8 : 14; const A = (i) => (180 - 14 + i * (208 / n)) * RAD;    // from the left temple round the back to the right one
  const rows = b.low ? 3 : 6;
  let prev = null; let prevIn = null;
  b.crease();
  const out = []; const inn = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows; const row = []; const back = [];
    for (let i = 0; i <= n; i++) {
      const a = A(i); const s = -Math.sin(a);                       // 1 at the back
      const y = lerp(0.062, st.fall - 0.012 * Math.cos((i / n - 0.5) * 6), t);
      const [w, , bk] = h.radii(Math.max(0.0, y));
      const o = st.thick + st.flare * t + noise(a, t * 2);
      const grow = 1 + 0.1 * smooth(0, 0.4, t);
      const c = Math.cos(a);
      const x = Math.sign(c) * Math.abs(c) ** E * (w * grow + o); const z = s > 0 ? s ** E * (bk + o * 0.9) + 0.01 * t : s * 0.09;
      const wt = [B.head, 1 - 0.55 * smooth(0.25, 1, t), B.neck, 0.2 * smooth(0.25, 1, t), B.chest, 0.35 * smooth(0.25, 1, t)];
      const sh = 0.86 + 0.14 * Math.sin(a * 13 + t * 4) - 0.12 * t;
      row.push(b.vertex(h.place(x, y, z), mat, wt, 0, 0, sh));
      back.push([[x * 0.86, y + (r === rows ? 0.004 : 0), z * 0.86], wt]);
    }
    if (prev) b.strip(row, prev, false);
    prev = row; out.push(row); inn.push(back);
  }
  if (b.low) return;
  b.crease();
  for (let r = 0; r <= rows; r++) {
    const row = inn[r].map(([p, w]) => b.vertex(h.place(...p), mat, w, 0, 0, 0.4));
    if (prevIn) b.strip(prevIn, row, false);
    prevIn = row;
    if (r === rows) b.strip(row, out[r], false);
    // Side edges
    if (r > 0) { const o0 = out[r - 1]; const o1 = out[r]; const i0 = inn.rowsPrev; b.quad(i0[0], row[0], o1[0], o0[0]); b.quad(row[n], i0[n], o0[n], o1[n]); }
    inn.rowsPrev = row;
  }
}

/** Ellipsoid. */
export function ball(b, c, r, mat, w, cols = 8, rows = 6, shade = 1) {
  b.crease();
  let prev = null;
  for (let i = 1; i < rows; i++) {
    const e = Math.PI / 2 - Math.PI * i / rows;
    const row = Array.from({ length: cols }, (_, k) => { const a = k / cols * 2 * Math.PI; return b.vertex([c[0] + Math.cos(a) * Math.cos(e) * r[0], c[1] + Math.sin(e) * r[1], c[2] - Math.sin(a) * Math.cos(e) * r[2]], mat, w, 0, 0, shade); });
    if (prev) b.strip(row, prev); else b.cap(row, [c[0], c[1] + r[1], c[2]], mat, w, true, shade);
    prev = row;
  }
  b.cap([...prev].reverse(), [c[0], c[1] - r[1], c[2]], mat, w, true, shade);
}

/** Full beard, goatee or moustache; stubble is colour on the skin (`buildHead`). */
export function buildBeard(b, h, person) {
  const { kind, color } = person.beard; const mat = { color, rough: 0.9 };
  if (kind === 'full' || kind === 'goatee') {
    b.crease();
    const span = kind === 'full' ? 92 : 34; const n = kind === 'full' ? 16 : 8;
    const rows = [];
    for (let r = 0; r <= 5; r++) {
      const row = [];
      for (let i = 0; i <= n; i++) {
        const d = lerp(-span, span, i / n); const ad = Math.abs(d); const a = (90 + d) * RAD;
        const upper = kind === 'full' ? lerp(-0.0045, 0.05, smooth(14, 80, ad)) : lerp(-0.005, -0.01, ad / span);
        const y = lerp(upper, -0.049, r / 5);
        const off = r === 0 ? 0.0008 : (r === 5 ? 0.004 : 0.0085 * (1 - 0.5 * smooth(50, 92, ad))) * (person.beard.long || 1);
        const p = h.at(a, Math.max(-0.045, y), off);
        if (r >= 4) p[1] -= 0.006 * (person.beard.long || 1) * smooth(60, 0, ad) * h.k;
        row.push(b.vertex(p, mat, HEAD, 0, 0, 0.85 + 0.15 * Math.sin(i * 2.7 + r * 4)));
      }
      rows.push(row);
    }
    for (let r = 0; r < 5; r++) b.strip(rows[r + 1], rows[r], false);
  }
  if (kind === 'full' || kind === 'goatee' || kind === 'moustache') {
    const big = kind === 'moustache' ? 1.35 : 1;
    const X = [-1, -0.6, -0.25, 0, 0.25, 0.6, 1].map((t) => -t * 0.0265 * big);
    const y = 0.0205;
    band(b, h, X.map((x) => [x, y + 0.004 - Math.abs(x) * 0.32]), X.map((x) => [x, y - 0.0062 * big - Math.abs(x) * (kind === 'moustache' ? 0.3 : 0.45)]), mat, HEAD, 0.0045);
  }
}

/** Glasses: `{ kind: 'sun' | 'clear', color }`. */
export function buildGlasses(b, h, g) {
  const frame = { color: g.color ?? 0x1A1715, rough: 0.35 };
  const y = 0.073; const z = -h.radii(y)[1] - 0.0125;
  const W = 0.0215; const H = g.kind === 'sun' ? 0.0175 : 0.0145;
  const flat = (pts, mat, off, shade = 1) => {
    b.crease();
    const v = pts.map(([x, yy]) => b.vertex(h.place(x, yy, z + Math.abs(x) * 0.22 + off), mat, HEAD, 0, 0, shade));
    for (let i = 1; i < v.length - 1; i++) b.tri(v[0], v[i], v[i + 1]);
  };
  for (const s of [1, -1]) {
    const cx = s * 0.0305;
    // clockwise in x/y as seen from +Z is anticlockwise from the front
    const oval = (k, n = 10) => Array.from({ length: n }, (_, i) => { const a = -i / n * 2 * Math.PI; const c = Math.cos(a); const q = Math.sin(a); return [cx + Math.sign(c) * Math.abs(c) ** 0.7 * W * k, y - 0.001 + Math.sign(q) * Math.abs(q) ** 0.75 * H * k - 0.002 * (q < 0 ? 0 : 0)]; });
    if (g.kind === 'sun') { flat(oval(1.08), frame, 0); flat(oval(0.93), { color: g.lens ?? 0x15181C, rough: 0.08 }, -0.0012); } else {
      b.crease();
      const o = oval(1.08).map(([x, yy]) => b.vertex(h.place(x, yy, z + Math.abs(x) * 0.22), frame, HEAD)); const i = oval(0.88).map(([x, yy]) => b.vertex(h.place(x, yy, z + Math.abs(x) * 0.22), frame, HEAD));
      for (let k = 0; k < o.length; k++) { const j = (k + 1) % o.length; b.quad(o[k], o[j], i[j], i[k]); }
    }
    // temple arm
    b.crease();
    const [w] = h.radii(0.07); const x0 = s * (0.0305 + W * 1.05); const z0 = z + Math.abs(x0) * 0.22; const x1 = s * (w + 0.004);
    const q = [[x0, y + 0.006, z0], [x1, y + 0.004, -0.02], [x1, y + 0.002, 0.012]];
    const u = q.map((p) => b.vertex(h.place(...p), frame, HEAD)); const l = q.map((p) => b.vertex(h.place(p[0], p[1] - 0.0045, p[2]), frame, HEAD));
    if (s > 0) b.strip([...l].reverse(), [...u].reverse(), false); else b.strip(l, u, false);
  }
  flat([[0.011, y + 0.005], [0.011, y + 0.001], [-0.011, y + 0.001], [-0.011, y + 0.005]], frame, -0.0005);
}

/** Dome over the skull from `y0` up: base of caps, helmets and hats. Returns the lowest row. */
function dome(b, h, y0, off, mat, { lift = 0, rows = b.low ? 3 : 5, forward = 0, flat = 0, shade = 0.9 } = {}) {
  b.crease();
  let prev = null; let first = null;
  for (let r = 0; r <= rows; r++) {
    const u = r / rows; const y = lerp(y0, 0.186, 1 - Math.cos(u * Math.PI / 2) ** 1.2);
    const row = HCOLS.map((a) => {
      const p = h.at(a, y, off * (1 - 0.15 * u), false);
      p[1] += lift * h.k * u * (1 - flat * u); p[2] -= forward * h.k * u;
      return b.vertex(p, mat, HEAD, a * 0.09, y, r === 0 ? shade : 1);
    });
    if (prev) b.strip(prev, row); else first = row;
    prev = row;
  }
  b.cap(prev, h.place(0, 0.19 + off * 0.8 + lift * (1 - flat), 0.002 - forward), mat, HEAD);
  return first;
}

/** Flat ring or peak: from the head at height `y0` outwards by `width(angle)`, sinking by `droop`. */
function brim(b, h, y0, off, width, droop, mat, from = 0, to = 360, thick = 0.004) {
  const closed = to - from >= 360; const n = closed ? (b.low ? 12 : 24) : b.low ? 6 : 12;
  const make = (dy, shade) => [0, 0.5, 1].map((t) => Array.from({ length: closed ? n : n + 1 }, (_, i) => {
    const d = from + (to - from) * i / n; const a = d * RAD; const q = h.at(a, y0, off, false);
    const c = Math.cos(a); const s = Math.sin(a); const k = width(d) * t * h.k;
    const x = q[0] + c * k; const z = q[2] - s * k;
    return b.vertex([x, q[1] + (dy - droop(d) * t * t) * h.k, z], mat, HEAD, a * 0.12, t * 0.1, shade * (t === 0 ? 0.8 : 1));
  }));
  b.crease(); const top = make(thick, 1); b.crease(); const low = make(0, 0.55);
  for (let r = 0; r < 2; r++) { b.strip(top[r + 1], top[r], closed); b.strip(low[r], low[r + 1], closed); }
  b.strip(low[2], top[2], closed);
}

/** Headgear. Returns the height above which hair must stay flat, or null. */
export function hatCover(hat) {
  if (!hat) return null;
  return { cap: 0.1, visor: null, straw: 0.105, bucket: 0.09, police: 0.108, flatcap: 0.11, hardhat: 0.1, scarf: -0.1, chef: 0.11, helmet: -1 }[hat.kind] ?? null;
}

export function buildHat(b, h, hat) {
  HCOLS = b.low ? COARSE : FINE;
  const mat = { color: hat.color, rough: hat.rough ?? 0.8, pattern: hat.pattern || 0, tint: hat.trim, scale: 0.02 };
  const trim = { color: hat.trim ?? mixHex(hat.color, 0x000000, 0.35), rough: 0.7 };
  const stripOver = (y0, y1, off, m) => { b.crease(); const lo = HCOLS.map((a) => b.vertex(h.at(a, y0, off, false), m, HEAD)); const up = HCOLS.map((a) => b.vertex(h.at(a, y1, off, false), m, HEAD)); b.strip(lo, up); };
  switch (hat.kind) {
    case 'cap':
      dome(b, h, 0.105, 0.011, mat, { lift: 0.012 });
      if (hat.back) brim(b, h, 0.108, 0.01, (d) => 0.062 * Math.sin((d - 220) / 100 * Math.PI) ** 0.6, () => 0.02, mat, 220, 320);
      else brim(b, h, 0.108, 0.01, (d) => 0.07 * Math.sin(clamp((d - 38) / 104) * Math.PI) ** 0.6, () => 0.016, trim, 38, 142);
      break;
    case 'visor':
      stripOver(0.112, 0.135, 0.014, mat);
      brim(b, h, 0.114, 0.012, (d) => 0.072 * Math.sin(clamp((d - 36) / 108) * Math.PI) ** 0.6, () => 0.014, mat, 36, 144);
      break;
    case 'straw':
      dome(b, h, 0.112, 0.014, mat, { lift: 0.03, flat: 0.5 });
      stripOver(0.114, 0.136, 0.0185, trim);
      brim(b, h, 0.113, 0.013, (d) => (hat.wide ? 0.115 : 0.07) + 0.006 * Math.sin(d * RAD * 3), (d) => (hat.wide ? 0.03 : 0.012) + 0.012 * Math.abs(Math.sin(d * RAD)), mat);
      break;
    case 'bucket':
      dome(b, h, 0.105, 0.013, mat, { lift: 0.016, flat: 0.6 });
      brim(b, h, 0.108, 0.012, () => 0.045, () => 0.032, mat);
      break;
    case 'flatcap':
      dome(b, h, 0.115, 0.017, mat, { lift: 0.004, forward: 0.018 });
      brim(b, h, 0.118, 0.016, (d) => 0.045 * Math.sin(clamp((d - 35) / 110) * Math.PI) ** 0.7, () => 0.01, mat, 35, 145);
      break;
    case 'police': {
      // Our own design: band, soft flared crown, short peak, plain shield.
      stripOver(0.108, 0.135, 0.012, trim);
      b.crease();
      const rows = [[0.134, 0.0125, 0], [0.142, 0.03, 0.012], [0.144, 0.04, 0.022], [0.146, 0.034, 0.032]];
      let prev = null;
      for (const [y, off, up] of rows) {
        const row = HCOLS.map((a) => { const p = h.at(a, Math.min(y, 0.136), off, false); p[1] += (up + 0.012 * Math.max(0, Math.sin(a))) * h.k; return b.vertex(p, mat, HEAD); });
        if (prev) b.strip(prev, row); prev = row;
      }
      b.cap(prev, h.place(0, 0.176, 0), mat, HEAD);
      brim(b, h, 0.112, 0.011, (d) => 0.05 * Math.sin(clamp((d - 34) / 112) * Math.PI) ** 0.6, () => 0.02, { color: 0x121417, rough: 0.25 }, 34, 146);
      b.crease();
      const g = [[0, 0.158], [0.013, 0.152], [0.01, 0.136], [0, 0.128], [-0.01, 0.136], [-0.013, 0.152]].map(([x, y]) => b.vertex(h.place(x, y, -0.0935 - 0.022 - (y - 0.128) * 0.35), { color: 0xD8C27A, rough: 0.3 }, HEAD));
      for (let i = 1; i < 5; i++) b.tri(g[0], g[i + 1], g[i]);
      for (let i = 1; i < 5; i++) b.tri(g[0], g[i], g[i + 1]);
      break;
    }
    case 'hardhat':
      dome(b, h, 0.1, 0.02, { ...mat, rough: 0.35 }, { lift: 0.018 });
      brim(b, h, 0.102, 0.019, (d) => 0.012 + 0.032 * Math.max(0, Math.sin(d * RAD)) ** 3, () => 0.01, { ...mat, rough: 0.35 });
      break;
    case 'chef': stripOver(0.112, 0.14, 0.012, mat); dome(b, h, 0.138, 0.013, mat, { lift: 0.02 }); break;
    case 'scarf': scarf(b, h, mat); break;
    case 'band': stripOver(0.118, 0.137, 0.0155, mat); break;
    case 'helmet': helmet(b, h, mat, trim); break;
    default: throw new Error('unknown hat ' + hat.kind);
  }
}

/** Headscarf tied under the chin. */
function scarf(b, h, mat) {
  b.crease();
  const line = curve([[0, 0.142], [30, 0.138], [55, 0.105], [72, 0.04], [85, -0.02], [100, -0.045], [180, -0.06]]);
  let prev = null;
  for (const u of [0, 0.2, 0.4, 0.6, 0.8, 0.94, 1]) {
    const row = HCOLS.map((a) => {
      const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); const y1 = line(d)[0];
      const y = 0.19 - (0.19 - y1) * (1 - Math.cos(u * Math.PI / 2));
      const p = h.at(a, clamp(y, -0.05, 0.187), u === 1 ? 0.004 : 0.018, false);
      if (d > 120) p[1] -= 0.05 * h.k * smooth(0.6, 1, u) * smooth(120, 180, d);
      return b.vertex(p, mat, HEAD, a * 0.09, y, u === 1 ? 0.75 : 1);
    });
    if (prev) b.strip(row, prev); else b.cap(row, h.place(0, 0.207, 0.002), mat, HEAD);
    prev = row;
  }
  ball(b, h.place(0, -0.052, -0.07), [0.016, 0.02, 0.012], mat, HEAD, 6, 4);
}

/** Closed helmet with a dark visor; hides the head. */
function helmet(b, h, mat, trim) {
  const paint = { ...mat, rough: 0.22 }; const glass = { color: 0x0C1116, rough: 0.05 }; const edge = { color: 0x15171A, rough: 0.6 };
  const C = [0, 0.066, 0.002]; const R = [0.123, 0.137, 0.145];
  const N = 24; const M2 = 12;
  const P = (e, a, k = 1) => { const c = Math.cos(e) * k; const chin = smooth(0.1, -0.9, e) * 0.022 * Math.max(0, Math.sin(a)); return h.place(C[0] + Math.cos(a) * c * R[0], C[1] + Math.sin(e) * R[1] * k, C[2] - Math.sin(a) * c * R[2] - chin); };
  const base = b.group + 1;
  const E0 = -62 * RAD; const visor = (e, d) => e > -13 * RAD && e < 29 * RAD && Math.abs(d - 90) < 66;
  const stripe = (d) => Math.abs(((d + 360) % 360) - 90) < 14 || Math.abs(d - 270) < 14;
  for (let r = 0; r < M2; r++) {
    const e0 = lerp(E0, Math.PI / 2, r / M2); const e1 = lerp(E0, Math.PI / 2, (r + 1) / M2);
    for (let i = 0; i < N; i++) {
      const d0 = i * 15 - 7.5 + 7.5; const d1 = d0 + 15; const mid = (d0 + d1) / 2; const em = (e0 + e1) / 2;
      const g = visor(em, mid); const m = g ? glass : stripe(mid) && em > 0.4 ? trim : paint;
      b.group = g ? base + 1 : base;
      const k = g ? 0.985 : 1;
      const v = [[e0, d0], [e0, d1], [e1, d1], [e1, d0]].map(([e, d]) => b.vertex(P(e, d * RAD, k), m, HEAD));
      if (r === M2 - 1) b.tri(v[0], v[1], v[2]); else b.quad(...v);
    }
  }
  b.group = base + 2;
  const low = Array.from({ length: N }, (_, i) => b.vertex(P(E0, i * 15 * RAD), edge, HEAD));
  const inn = Array.from({ length: N }, (_, i) => { const p = P(E0, i * 15 * RAD, 0.8); p[1] += 0.03; return b.vertex(p, edge, HEAD, 0, 0, 0.4); });
  b.strip(inn, low);
  b.group = base + 3;
}

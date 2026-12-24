/**
 * Head, face, hair and beard. Three-free. Glasses and headgear: `hats.js`.
 * Local frame: head joint at the origin, crown at y = 0.19, face towards −Z; `k` scales it.
 *
 * The skull is a grid of heights and angles pushed in and out by `_relief`; brows, blush, the shadows of the nose and the ground of a beard are
 * painted by the layer `face` of the detail texture, whose place on the skin moves with the features. Eyes, lids, lips and ears are
 * parts of their own. Hair is a cap in the colour of the hair with locks on it that taper to a point: no transparency anywhere.
 */
import { B } from '../skeleton.js';
import { clamp, curve, gauss, lerp, mixHex, smooth } from './builder.js';

const RAD = Math.PI / 180; const TAU = Math.PI * 2;
/** Columns as degrees from the nose, on either side. */
const fan = (list) => [...list.slice().reverse().map((d) => 90 - d), 90, ...list.map((d) => 90 + d), 270].map((d) => ((d + 360) % 360) * RAD).sort((x, y) => x - y);
const COLS = [fan([11, 24, 44, 90, 145]), fan([5, 10.5, 17, 25, 35, 49, 70, 100, 140]), fan([2.6, 5.4, 8.4, 11.6, 15, 19, 23.5, 28.5, 34, 41, 50, 61, 75, 90, 108, 128, 152])];
const ROWS = [
  [-0.052, -0.03, -0.012, 0.008, 0.026, 0.04, 0.062, 0.084, 0.118, 0.155, 0.187],
  [-0.053, -0.043, -0.031, -0.018, -0.007, 0.003, 0.0125, 0.0235, 0.0305, 0.037, 0.046, 0.058, 0.0685, 0.079, 0.0905, 0.104, 0.126, 0.155, 0.187],
  [-0.054, -0.048, -0.041, -0.034, -0.027, -0.02, -0.013, -0.007, -0.001, 0.004, 0.0085, 0.0135, 0.019, 0.0245, 0.0285, 0.032, 0.0355, 0.0395, 0.045, 0.0505, 0.0565, 0.062, 0.0675, 0.073, 0.0785, 0.084, 0.0895, 0.0955, 0.103, 0.112, 0.123, 0.135, 0.148, 0.16, 0.171, 0.18, 0.187],
];
const E = 2 / 2.25;
/** Width of the skull the painted face was made for. */
const WIDE = 0.0735; const ARC = 0.092;

// height: half width, depth to the front, depth to the back
const SKULL = curve([
  [-0.054, 0.034, 0.05, 0.045], [-0.044, 0.04, 0.074, 0.054], [-0.032, 0.0485, 0.0855, 0.062], [-0.014, 0.0565, 0.0885, 0.072], [0.012, 0.0632, 0.0895, 0.083],
  [0.035, 0.0695, 0.0895, 0.091], [0.06, 0.073, 0.0885, 0.097], [0.085, 0.0752, 0.092, 0.101], [0.11, 0.0755, 0.0925, 0.101], [0.135, 0.0715, 0.0855, 0.095],
  [0.158, 0.0605, 0.0695, 0.08], [0.176, 0.042, 0.047, 0.055], [0.187, 0.0215, 0.024, 0.029],
]);

/** Head surface of one person. */
export class HeadShape {
  constructor(person, skel) {
    this.k = skel.headScale;
    this.o = [skel.bindP[B.head * 3], skel.bindP[B.head * 3 + 1], skel.bindP[B.head * 3 + 2]];
    this.face = person.face;
    this.wide = person.face.width; this.jaw = person.face.jaw; this.nose = person.face.nose; this.female = person.female;
    this.full = person.shape.girth; this.gaunt = clamp((person.age - 45) / 45) * clamp(1.25 - person.shape.girth, 0, 0.4) * 2.5;
  }

  /** Half width and depths at height `y`. */
  radii(y) {
    const r = SKULL(y);
    const low = smooth(0.05, -0.03, y);
    const w = this.wide * lerp(1, this.jaw, low) * lerp(1, lerp(1, this.full, 0.4), smooth(0.07, 0, y));
    return [r[0] * w, r[1], r[2]];
  }

  /** Metres by which the face stands out at (x, y), over the skull. */
  _relief(x, y) {
    const n = this.nose; const F = this.face; const ax = Math.abs(x) / this.wide;
    let d = 0;
    // nose: bridge, tip, wings, and in under the tip
    const long = F.noseLong ?? 0; const tip = 0.0405 - 0.004 * long;
    const len = y > tip ? lerp(1, 0.2, smooth(tip, 0.082, y) ** (0.8 + 0.5 * (F.bridge ?? 0.5))) * smooth(0.099, 0.08, y) : smooth(tip - 0.0165, tip + 0.001, y);
    d += 0.0245 * n * len * gauss(ax, 0.0066 + 0.0048 * smooth(0.07, tip, y));
    d += 0.0075 * n * gauss(ax - 0.0125 * (F.nostrils ?? 1), 0.0062) * gauss(y - (tip - 0.0035), 0.0068);
    d -= 0.0095 * gauss(ax - 0.0295, 0.0175) * gauss(y - 0.0745, 0.0135);             // eye sockets
    d -= 0.0035 * gauss(ax - 0.0165, 0.007) * gauss(y - 0.0755, 0.009);
    d += 0.0052 * gauss(ax - 0.0315, 0.0125) * gauss(y - 0.0725, 0.0085);             // the eyeball under the lids
    d += 0.0042 * gauss(ax - 0.027, 0.021) * gauss(y - 0.0955, 0.0085) * F.brow;      // brow ridge
    d -= 0.0015 * gauss(ax, 0.008) * gauss(y - 0.094, 0.006);
    d += (0.0048 - 0.001 * this.full) * gauss(ax - 0.047, 0.016) * gauss(y - 0.049, 0.0145);  // cheekbones
    d -= (0.0022 + 0.004 * this.gaunt) * gauss(ax - 0.044, 0.013) * gauss(y - 0.017, 0.016) * (2 - this.full);
    d += 0.0038 * gauss(ax, 0.026) * gauss(y - 0.0115, 0.019);                        // over the teeth
    const full = F.lips ?? 1;
    d += 0.0026 * full * gauss(ax, 0.0165) * gauss(y - 0.0145, 0.0042) + 0.0032 * full * gauss(ax, 0.014) * gauss(y - 0.0022, 0.0046);
    d -= 0.0018 * gauss(ax, 0.024) * gauss(y - 0.0085, 0.0022) + 0.001 * gauss(ax, 0.0032) * gauss(y - 0.0215, 0.005);
    d -= 0.0034 * gauss(ax, 0.02) * gauss(y + 0.0095, 0.0058);
    d += 0.0068 * gauss(ax, 0.0185) * gauss(y + 0.0275, 0.0115) * F.chin;             // chin
    if (F.cleft) d -= 0.0016 * F.cleft * gauss(ax, 0.0035) * gauss(y + 0.028, 0.009);
    d -= 0.0024 * gauss(ax - 0.06, 0.012) * gauss(y - 0.1, 0.018);                    // temples
    return d;
  }

  /** Point at column angle `a`, height `y`, `off` metres outside. */
  at(a, y, off = 0, relief = true) {
    const [w, f, bk] = this.radii(y);
    const c = Math.cos(a); const s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** E * w;
    let z = s > 0 ? -(s ** E) * f : (-s) ** E * bk;
    if (relief && s > 0) z -= this._relief(x, y) * smooth(0, 0.45, s);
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
  /** Place on the painted face, in metres from its middle: of a column, and of a point in front. */
  arc(a) { const d = ((Math.PI / 2 - a + 3 * Math.PI) % TAU) - Math.PI; return clamp(d * ARC, -0.2, 0.2); }
  arcX(x, y) { return Math.sign(x) * Math.asin(Math.min(0.999, Math.abs(x) / this.radii(y)[0]) ** (1 / E)) * ARC; }

  place(x, y, z) { return [this.o[0] + x * this.k, this.o[1] + y * this.k, this.o[2] + z * this.k]; }
}
/** Where on the undistorted face the painted layer has to put what lies `u` metres along the skin: the distance x from the middle. */
export const faceX = (u) => WIDE * Math.sin(Math.min(Math.abs(u), 0.1445) / ARC) ** E;

const HEAD = [B.head, 1];

/**
 * Skull with ears and the painted face.
 * @param {{ skin: object, hideEars?: boolean, hairy?: function }} M `hairy(degrees from the front)`: height above which hair or a hat covers the skull
 */
export function buildHead(b, h, person, M) {
  const beard = person.beard; const F = person.face;
  const skin = M.face = {
    ...M.skin, packed: null, layer: b.low ? null : 'face', tint: mixHex(beard?.color ?? person.browColor ?? person.hair.color, person.browColor ?? person.hair.color, 0.5),
    hang: beard ? { stubble: 0.62, full: 0.85, goatee: 0.45, moustache: 0.3 }[beard.kind] ?? 0.5 : person.female || person.age < 22 ? 0 : 0.16, crease: clamp(0.62 * F.brow + 0.12 + (person.female ? 0.12 : 0.05), 0.3, 1),
  };
  const cols = COLS[b.detail]; const rows = ROWS[b.detail]; const cover = M.hairy || (() => 1);
  const deg = (a) => { const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); return Math.min(180, d); };
  b.crease();
  let prev = null; let before = 0;
  for (const y of rows) {
    const row = cols.map((a) => {
      const p = h.at(a, y); const x = Math.abs(p[0] - h.o[0]) / h.k; const front = Math.sin(a) > 0.2;
      const socket = front ? 0.2 * gauss(x - 0.03, 0.015) * gauss(y - 0.0775, 0.011) : 0;
      const under = smooth(-0.03, -0.052, y) * 0.35 + (front ? 0.16 * gauss(x, 0.012) * gauss(y - 0.0265, 0.005) : 0);
      return b.vertex(p, skin, y < -0.03 ? [B.head, 0.75, B.neck, 0.25] : HEAD, h.arc(a), y, 1 - socket - under);
    });
    if (prev) { const y0 = before; b.strip(prev, row, true, (i) => { const d = Math.max(deg(cols[i]), deg(cols[(i + 1) % cols.length])); const e = Math.min(deg(cols[i]), deg(cols[(i + 1) % cols.length])); return y0 > Math.max(cover(d), cover(e)) + 0.014; }); } else b.cap([...row].reverse(), h.place(0, -0.056, 0.004), M.skin, [B.head, 0.6, B.neck, 0.4], true, 0.6);
    prev = row; before = y;
  }
  if (cover(0) > 0.17) b.cap(prev, h.place(0, 0.19, 0.002), skin, HEAD);
  if (!M.hideEars) for (const s of [1, -1]) ear(b, h, s, M.skin);
}
/** Eyes and mouth, after `buildHead` with the same `M`; `M.mouth` false: covered. */
export function buildFace(b, h, person, M) { eyes(b, h, person, M.face); if (M.mouth !== false) mouth(b, h, person); }

function ear(b, h, s, skin) {
  b.crease();
  const [w] = h.radii(0.062); const n = b.low ? 6 : b.fine ? 14 : 7;
  // Rings from the head outwards over the rim and into the hollow: size, distance from the head, shade.
  const rings = b.low ? [[0.8, -0.003, 0.8], [1, 0.012, 1]] : [[0.72, -0.004, 0.7], [0.94, 0.007, 0.9], [1, 0.0135, 1], [0.8, 0.0125, 0.92], ...(b.fine ? [[0.58, 0.0075, 0.72]] : [])];
  let prev = null;
  for (const [r, o, shade] of rings) {
    const row = Array.from({ length: n }, (_, i) => {
      const a = i / n * TAU; const c = Math.cos(a); const q = Math.sin(a); const lobe = smooth(0, -1, q);
      const y = 0.0615 + q * 0.0305 * r; const z = 0.0125 - c * 0.0165 * r * (1 - 0.24 * lobe) + 0.004 * q - 0.004 * lobe;
      return b.vertex(h.place(s * (w + o + (r > 0.75 ? 0.008 * (0.5 - 0.5 * c) * r : 0) - 0.002 * lobe), y, z), skin, HEAD, 0, y, shade);
    });
    if (prev) { if (s < 0) b.strip([...prev].reverse(), [...row].reverse()); else b.strip(prev, row); }
    prev = row;
  }
  const c = h.place(s * (w + 0.0035), 0.058, 0.007);
  if (s < 0) b.cap([...prev].reverse(), c, skin, HEAD, true, 0.45); else b.cap(prev, c, skin, HEAD, true, 0.45);
}

/** Fan of points on the face; `pts` in either sense. */
function patch(b, h, pts, centre, mat, weights, off, shade = 1, edge = off, edgeShade = () => shade) {
  b.crease();
  const c = b.vertex(h.front(centre[0], centre[1], off), mat, weights, 0, 0, shade);
  const row = pts.map(([x, y], i) => b.vertex(h.front(x, y, edge), mat, weights, 0, 0, edgeShade(i)));
  for (let i = 0; i < row.length; i++) {
    const p = pts[i]; const q = pts[(i + 1) % pts.length];
    const turn = (p[0] - centre[0]) * (q[1] - centre[1]) - (p[1] - centre[1]) * (q[0] - centre[0]);
    if (turn < 0) b.tri(c, row[i], row[(i + 1) % row.length]); else b.tri(c, row[(i + 1) % row.length], row[i]);
  }
}

/** Strips on the face between lines of points, from the top down: `lines` = `[{ pts, mat, weights, off, shade }]`. */
function ribbons(b, h, lines) {
  b.crease(); let prev = null; let mat = null;
  for (const l of lines) {
    const right = l.pts[0][0] > l.pts[l.pts.length - 1][0]; const pts = right ? l.pts : [...l.pts].reverse();   // runs to the viewer's right
    const put = (m) => pts.map(([x, y]) => b.vertex(h.front(x, y, l.off), m, l.weights || HEAD, h.arcX(x, y), y, l.shade ?? 1));
    if (prev && mat !== l.mat && l.sharp) prev = prev.map((v) => b.again(v, l.mat));
    const row = put(l.mat);
    if (prev) b.strip(row, prev, false);
    prev = row; mat = l.mat;
  }
}

function eyes(b, h, person, skin) {
  const F = person.face; const size = F.eye * (person.female ? 1.07 : 0.99); const old = clamp((person.age - 50) / 35);
  const y0 = 0.0725;
  const white = { color: mixHex(0xE4DCD4, person.skin, 0.12), rough: 0.12 };
  const iris = { color: person.eyes, rough: 0.12 }; const ring = { color: mixHex(person.eyes, 0x0C0908, 0.6), rough: 0.12 }; const pupil = { color: 0x080605, rough: 0.08 };
  const lash = { color: mixHex(person.hair.color, 0x120C0A, 0.8), rough: 0.7 };
  const W = 0.0151 * size; const H = 0.0066 * size * (1 - 0.16 * old); const slant = 0.0014 + 0.0014 * (F.slant ?? 0);
  const top = (t) => y0 + H * Math.sin(Math.PI * t ** 0.86) ** 0.72 * 0.86 + slant * t;        // t: 0 inner, 1 outer corner
  const low = (t) => y0 - H * Math.sin(Math.PI * t) ** 0.85 * 0.78 + slant * t;
  const T = b.fine ? [0, 0.1, 0.22, 0.36, 0.5, 0.64, 0.78, 0.9, 1] : b.low ? [0, 0.3, 0.7, 1] : [0, 0.18, 0.4, 0.62, 0.84, 1];
  for (const s of [1, -1]) {
    const X = (t) => s * (0.0315 * F.width - W + 2 * W * t); const m = T.length;
    // The white, in the shade of the upper lid
    patch(b, h, [...T.map((t) => [X(t), top(t)]), ...T.slice(1, -1).reverse().map((t) => [X(t), low(t)])], [X(0.5), y0], white, HEAD, 0.0019, 0.95, 0.0011, (i) => (i < m ? 0.42 : 0.8));
    const disc = (r, mat, off, n, shade = 1) => patch(b, h, Array.from({ length: n }, (_, i) => [X(0.49) + Math.cos(i / n * TAU) * r, y0 + 0.0007 + Math.sin(i / n * TAU) * Math.min(r, H * 0.98)]), [X(0.49), y0 + 0.0007], mat, [B.eyes, 1], off, shade, off, (i) => (Math.sin(i / n * TAU) > 0.5 ? 0.55 : shade));
    const n = b.low ? 6 : b.fine ? 14 : 9;
    if (!b.low) disc(0.0066 * size, ring, 0.0024, n);
    disc(0.0055 * size, iris, 0.0028, n); disc(0.0027 * size, pupil, 0.0032, b.fine ? 10 : 6);
    if (!b.low) patch(b, h, Array.from({ length: 4 }, (_, i) => [X(0.49) + 0.002 * s * 0 + 0.0021 + Math.cos(i * TAU / 4) * 0.001, y0 + 0.0028 + Math.sin(i * TAU / 4) * 0.001]), [X(0.49) + 0.0021, y0 + 0.0028], { color: 0xFFFFFF, rough: 0.05, pattern: 6 }, HEAD, 0.0036);
    // Upper lid: from the fold under the brow over the ball to the lashes; the lower part comes down in a blink.
    const over = (t) => [X(-0.05 + 1.1 * t), top(t)];
    const fold = (t) => y0 + 0.0125 * size + 0.0016 * Math.sin(Math.PI * t) - 0.0018 * old * t;
    const L = [B.lids, 1]; const half = [B.lids, 0.45, B.head, 0.55];
    ribbons(b, h, [
      { pts: T.map((t) => [X(-0.08 + 1.16 * t), fold(t) + 0.003]), mat: skin, off: 0.0002 },
      { pts: T.map((t) => [X(-0.06 + 1.12 * t), fold(t)]), mat: skin, off: 0.0006, shade: 0.72 },
      { pts: T.map((t) => { const p = over(t); return [p[0], lerp(p[1], fold(t), 0.52)]; }), mat: skin, off: 0.0036, weights: half, shade: 0.98 },
      { pts: T.map((t) => { const p = over(t); return [p[0], p[1] + 0.0009]; }), mat: skin, off: 0.0046, weights: L, shade: 0.9 },
    ]);
    const lift = person.female ? 0.0013 : 0.0006;
    ribbons(b, h, [
      { pts: T.map((t) => { const p = over(t); return [p[0] + s * lift * 1.4 * t, p[1] + 0.0009 + lift * (0.3 + 0.9 * t)]; }), mat: lash, off: 0.0056, weights: L },
      { pts: T.map((t) => { const p = over(t); return [p[0], p[1] - (person.female ? 0.001 : 0.0006)]; }), mat: lash, off: 0.0044, weights: L },
    ]);
    if (b.low) {                                              // no painted face there
      const brow = { color: mixHex(person.browColor ?? person.hair.color, person.skin, 0.25), rough: 0.9 }; const Y = (t) => y0 + 0.0215 + 0.0045 * Math.sin(Math.PI * (0.15 + 0.7 * t));
      ribbons(b, h, [0.5, -0.5].map((g) => ({ pts: [0, 0.45, 1].map((t) => [s * (0.0135 + 0.036 * t) * F.width, Y(t) + g * 0.0042 * F.brow * (1.1 - 0.9 * t)]), mat: brow, off: 0.0035 })));
    }
    // Lower lid
    if (!b.low) ribbons(b, h, [
      { pts: T.map((t) => [X(-0.02 + 1.04 * t), low(t) + 0.0002]), mat: skin, off: 0.0028, shade: 0.8 },
      { pts: T.map((t) => [X(-0.03 + 1.06 * t), low(t) - 0.0022]), mat: skin, off: 0.0024 },
      { pts: T.map((t) => [X(-0.05 + 1.1 * t), low(t) - 0.006]), mat: skin, off: 0.0001, shade: 0.94 },
    ]);
  }
}

function mouth(b, h, person) {
  const F = person.face; const y = 0.0085; const W = 0.0232 * F.mouth; const full = (F.lips ?? 1) * (person.female ? 1.12 : 0.88);
  const red = person.lips ?? 0x9A4038;
  const tint = mixHex(person.skin, red, person.lips ? 0.72 : person.female ? 0.42 : 0.27);
  const lip = { color: tint, rough: person.lips ? 0.3 : 0.45 }; const edge = { color: mixHex(tint, person.skin, 0.45), rough: 0.55 }; const dark = { color: 0x2A0F0D, rough: 0.6 };
  const T = b.fine ? [0, 0.1, 0.2, 0.32, 0.42, 0.5, 0.58, 0.68, 0.8, 0.9, 1] : b.low ? [0, 0.3, 0.7, 1] : [0, 0.16, 0.36, 0.5, 0.64, 0.84, 1]; const X = (t) => W * (1 - 2 * t);
  const smile = (t) => F.smile * 0.0042 * (2 * t - 1) ** 2;
  const fat = (t) => Math.sin(Math.PI * t) ** 0.75; const bow = (t) => 1 - 0.24 * gauss(t - 0.5, 0.07);
  const J = [B.jaw, 1]; const soft = [B.jaw, 0.6, B.head, 0.4];
  ribbons(b, h, [{ pts: T.map((t) => [X(t) * 0.96, y + smile(t) + 0.0012]), mat: dark, off: 0.0006 }, { pts: T.map((t) => [X(t) * 0.96, y + smile(t) - 0.0072 * fat(t)]), mat: dark, off: 0.0002 }]);
  ribbons(b, h, [
    { pts: T.map((t) => [X(t), y + smile(t) + 0.0056 * full * fat(t) * bow(t)]), mat: edge, off: 0.0005 },
    { pts: T.map((t) => [X(t), y + smile(t) + 0.0028 * full * fat(t)]), mat: lip, off: 0.0021 + 0.0006 * full, shade: 0.95 },
    { pts: T.map((t) => [X(t), y + smile(t) - 0.0002]), mat: lip, off: 0.0012, shade: 0.62 },
  ]);
  ribbons(b, h, [
    { pts: T.map((t) => [X(t), y + smile(t) - 0.0003]), mat: lip, off: 0.0011, weights: J, shade: 0.6 },
    { pts: T.map((t) => [X(t), y + smile(t) - 0.0034 * full * fat(t)]), mat: lip, off: 0.0024 + 0.0008 * full, weights: J },
    { pts: T.map((t) => [X(t), y + smile(t) - 0.0066 * full * fat(t)]), mat: edge, off: 0.0006, weights: soft, shade: 0.9 },
  ]);
}

/**
 * Hair styles: hairline height per column from the front (0°) to the back (180°), thickness, extras.
 * `line` rows: [angle from the front, height].
 */
const LINES = {
  short: [[0, 0.139], [25, 0.14], [46, 0.123], [62, 0.104], [74, 0.072], [82, 0.056], [90, 0.074], [106, 0.04], [130, 0.002], [180, -0.012]],
  crop: [[0, 0.142], [25, 0.145], [46, 0.126], [62, 0.107], [74, 0.082], [82, 0.07], [90, 0.082], [106, 0.054], [130, 0.02], [180, 0.008]],
  receding: [[0, 0.151], [20, 0.166], [44, 0.146], [62, 0.108], [74, 0.076], [82, 0.058], [90, 0.074], [106, 0.04], [130, 0.0], [180, -0.012]],
  long: [[0, 0.137], [22, 0.135], [43, 0.116], [60, 0.082], [75, 0.03], [90, -0.02], [105, -0.04], [130, -0.046], [180, -0.048]],
  pulled: [[0, 0.138], [25, 0.136], [48, 0.118], [64, 0.098], [76, 0.07], [84, 0.062], [92, 0.078], [106, 0.042], [130, 0.0], [180, -0.018]],
  fringe: [[0, 0.108], [22, 0.106], [40, 0.102], [56, 0.076], [74, 0.02], [90, -0.02], [105, -0.04], [130, -0.046], [180, -0.048]],
};
// thick: on the sides; top: on the crown; sweep: how far the locks lean sideways, + to his left; tips: how far they stand past the line
const STYLES = {
  short: { line: 'short', thick: 0.011, top: 0.012, quiff: 0.008, locks: 18, sweep: 0.5, tips: 0.009 },
  crop: { line: 'crop', thick: 0.0045, top: 0.005, locks: 0 },
  side: { line: 'short', thick: 0.01, top: 0.014, quiff: 0.012, part: 0.01, locks: 17, sweep: 0.95, tips: 0.007 },
  curly: { line: 'short', thick: 0.02, top: 0.021, rough: 0.0085, locks: 20, sweep: 0, tips: 0.004, curl: true },
  messy: { line: 'short', thick: 0.015, top: 0.018, rough: 0.0045, quiff: 0.009, locks: 26, sweep: 0.5, tips: 0.013, wild: 1 },
  grey: { line: 'receding', thick: 0.01, top: 0.006, locks: 11, sweep: 0.3, tips: 0.004 },
  receding: { line: 'receding', thick: 0.008, top: 0.0055, locks: 9, sweep: 0.2, tips: 0.003 },
  bald: { line: 'receding', thick: 0.007, top: 0, open: 0.112, locks: 6, sweep: 0, tips: 0.002 },
  bob: { line: 'long', thick: 0.016, top: 0.012, fall: -0.062, flare: 0.006, part: 0.006, locks: 16, tips: 0.01 },
  long: { line: 'long', thick: 0.013, top: 0.011, fall: -0.19, flare: 0.012, part: 0.008, locks: 18, tips: 0.028 },
  wavy: { line: 'long', thick: 0.019, top: 0.014, fall: -0.165, flare: 0.026, rough: 0.0045, part: 0.008, locks: 20, tips: 0.026, wave: 0.008 },
  fringe: { line: 'fringe', thick: 0.014, top: 0.011, fall: -0.1, flare: 0.006, locks: 18, tips: 0.012 },
  ponytail: { line: 'pulled', thick: 0.007, top: 0.007, tail: 0.24, locks: 0 },
  bun: { line: 'pulled', thick: 0.008, top: 0.009, bun: 0.036, locks: 0 },
  topknot: { line: 'pulled', thick: 0.007, top: 0.006, bun: 0.026, high: true, locks: 0 },
  braid: { line: 'pulled', thick: 0.009, top: 0.008, tail: 0.32, braid: true, locks: 0 },
};
/** Hair style names. */
export const HAIR_STYLES = Object.keys(STYLES);
const HCOLS = [14, 20, 34].map((n) => Array.from({ length: n + 1 }, (_, i) => i * TAU / n));
const fromFront = (a) => { const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); return Math.min(180, d); };
const chance = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };

/** Height above which the hair hides the skull, by degrees from the front; for `buildHead`. */
export function hairCover(style) {
  const st = STYLES[style]; if (!st || st.open) return null;
  const line = curve(LINES[st.line]); return (d) => line(d)[0];
}

/** @param {number|null} cover height above which a hat covers the hair (kept flat there) */
export function buildHair(b, h, person, cover = null) {
  const st = STYLES[person.hair.style];
  if (!st) return;
  const cols = HCOLS[b.detail]; const seed = person.seed + person.height * 97;
  const base = { color: person.hair.color, rough: 0.5, layer: 'hair' };
  const line = curve(LINES[st.line]);
  const noise = (a, u) => (st.rough || 0) * (Math.sin(a * 7 + u * 13) + Math.sin(a * 11 - u * 17 + 1)) * 0.6 * smooth(0, 0.5, u);
  const U = b.low ? [0, 0.32, 0.62, 0.92, 1] : b.fine ? [0, 0.12, 0.24, 0.36, 0.48, 0.58, 0.68, 0.77, 0.85, 0.92, 0.97, 1] : [0, 0.2, 0.4, 0.58, 0.75, 0.9, 1];
  // Distance of the hair from the skull at column `a`, share `u` of the way from the crown to the hairline.
  const topY = st.open ?? 0.187; const ragged = b.low || st.line === 'pulled' ? 0 : 1;
  const place = (a, u, extra = 0) => {
    const d = fromFront(a); const y1 = line(d)[0] + ragged * (0.0032 * Math.sin(a * 17 + seed) + 0.0026 * Math.sin(a * 29)) * smooth(80, 50, d); const x = Math.cos(a);
    let y = topY - (topY - y1) * (u < 1 ? 1 - Math.cos(u * Math.PI / 2) : 1);
    let off = lerp(st.top, st.thick, smooth(0.17, 0.1, y)) + noise(a, u);
    off += (st.quiff || 0) * smooth(70, 0, d) * gauss(u - 0.74, 0.28);
    if (st.part) off -= st.part * gauss(x * 0.075 - 0.032, 0.008) * smooth(0.12, 0.16, y) * smooth(150, 60, d);
    off *= u >= 1 ? 0.08 : lerp(1, 0.62, smooth(0.82, 1, u));
    if (u === 0 && st.open) off = 0.001;
    if (cover !== null && y > cover - 0.02) off = Math.min(off, 0.004);
    return { y: Math.min(y, 0.187), off: Math.max(0.0012, off) + extra };
  };
  b.crease();
  const rows = U.map((u) => cols.map((a) => {
    const { y, off } = place(a, u); const p = h.at(a, y, off, false);
    const sh = 0.66 + 0.34 * smooth(0, 0.1, y) - (u === 1 ? 0.12 : 0);
    return b.vertex(p, base, HEAD, a * 0.09 * lerp(0.4, 1, Math.min(1, u * 1.6)), u * 0.13, sh);
  }));
  for (let r = 0; r < rows.length - 1; r++) b.strip(rows[r + 1], rows[r], false);
  if (!st.open) b.cap(rows[0].slice(0, -1), h.place(0, 0.19 + (cover !== null ? 0.003 : st.top), 0.002), base, HEAD);
  if (!b.low && st.locks && !(cover !== null && st.fall === undefined && cover < 0.12)) {
    const n = b.fine ? Math.round(st.locks * 2.6) : st.locks; const seg = b.fine ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const r = (k) => chance(i, seed + k); const d0 = -180 + 360 * (i + 0.7 * r(1)) / n; const d = fromFront((90 + d0) * RAD);
      if (st.fall && d > 62) continue;                          // the curtain has its own
      const lean = (st.sweep ?? 0.2) * smooth(120, 20, d) * 30 + (r(2) - 0.5) * (st.wild ? 44 : 18); const wide = (b.fine ? 0.0088 : 0.0135) * (0.75 + 0.5 * r(3));
      const u0 = 0.3 + 0.35 * r(4); const past = (st.tips || 0.004) * (0.3 + 0.9 * r(5)) * (d < 65 || d > 100 ? 1 : 0.4); const up = (st.wild ? 0.003 + 0.008 * r(6) : 0.0025 + 0.002 * r(6)) * (st.quiff && d < 50 ? 1.5 : 1);
      const pts = [];
      for (let k = 0; k <= seg; k++) {
        const t = k / seg; const a = (90 + d0 + lean * t * t) * RAD; const u = lerp(u0, 1, t); const q = place(a, Math.min(0.97, u), 0);
        const curl = st.curl ? 0.004 * Math.sin(t * 9 + r(7) * 6) : 0; const y = q.y - (k === seg ? past : 0);
        pts.push({ p: h.at(a, y, q.off + up * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.8 + 0.0016 + curl, false), w: wide * Math.sin(Math.PI * Math.min(0.999, 0.2 + 0.8 * t)) ** 0.7, a });
      }
      lock(b, h, pts, base, () => HEAD, 0.8 + 0.3 * r(8), i * 0.013);
    }
  }
  if (st.fall) curtain(b, h, st, base, noise, seed);
  if (st.bun) {
    const y = st.high ? 0.175 : 0.085; const z = st.high ? 0.06 : 0.118; const r = st.bun * h.k;
    if (!(st.high && cover !== null)) { ball(b, h.place(0, y, z), [r * 1.1, r, r * 0.85], base, HEAD, b.fine ? 14 : 9, b.fine ? 9 : 6, 1); if (!b.low) ball(b, h.place(0.004, y + st.bun * 0.35, z + st.bun * 0.3), [r * 0.7, r * 0.5, r * 0.62], base, HEAD, b.fine ? 12 : 7, 5, 1); }
  }
  if (st.tail) {
    b.crease();
    const n = b.fine ? 14 : 8; let prev = null; const m = b.low ? 6 : b.fine ? 12 : 8;
    const tie = { color: 0x1C1B1E, rough: 0.7 }; if (!b.low) ball(b, h.place(0, 0.097, 0.11), [0.016, 0.0085, 0.014], tie, HEAD, 8, 4);
    b.crease();
    for (let i = 0; i <= n; i++) {
      const t = i / n; const r = (0.021 * Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.85 + 0.003) * (st.braid ? 0.82 + 0.2 * Math.abs(Math.sin(t * 19)) : 1.12);
      const y = 0.1 - st.tail * t; const z = 0.104 + 0.036 * Math.sin(Math.PI * Math.min(1, t * 1.3) * 0.7) + 0.012 * t;
      const w = [B.head, 1 - 0.6 * t, B.neck, 0.25 * t, B.chest, 0.35 * t];
      const row = Array.from({ length: m }, (_, k) => { const a = k / m * TAU; const g = 1 + 0.14 * Math.sin(a * 3 + (st.braid ? t * 22 : t * 2)); return b.vertex(h.place(Math.cos(a) * r * 1.15 * g, y, z - Math.sin(a) * r * g), base, w, a * 0.02, t * st.tail, 0.85 + 0.15 * Math.sin(a * 3)); });
      if (prev) b.strip(row, prev); else b.cap(row, h.place(0, y + 0.006, z - 0.01), base, w);
      prev = row;
    }
    b.cap([...prev].reverse(), h.place(0, 0.1 - st.tail - 0.026, 0.13), base, [B.head, 0.4, B.neck, 0.25, B.chest, 0.35], true);
  }
}

/** A lock of hair: a strip with a raised middle along `pts` = `[{ p, w }]`, its last point a tip. */
function lock(b, h, pts, mat, weights, shade, u0) {
  b.crease();
  const rows = []; let v = 0; const n = pts.length - 1; const c = [h.o[0], h.o[1] + 0.09 * h.k, h.o[2]];
  for (let i = 0; i <= n; i++) {
    const { p, w } = pts[i]; const q = pts[Math.min(n, i + 1)].p; const o = pts[Math.max(0, i - 1)].p; const wt = weights(i / n);
    let t = [q[0] - o[0], q[1] - o[1], q[2] - o[2]]; const l = Math.hypot(...t) || 1; t = t.map((x) => x / l);
    let e = [p[0] - c[0], (p[1] - c[1]) * 0.4, p[2] - c[2]]; const m = Math.hypot(...e) || 1; e = e.map((x) => x / m);
    let s = [t[1] * e[2] - t[2] * e[1], t[2] * e[0] - t[0] * e[2], t[0] * e[1] - t[1] * e[0]]; const k = Math.hypot(...s) || 1; s = s.map((x) => x / k * w * h.k);
    if (i) v += Math.hypot(p[0] - pts[i - 1].p[0], p[1] - pts[i - 1].p[1], p[2] - pts[i - 1].p[2]);
    if (i === n) { rows.push([b.vertex(p, mat, wt, u0, v, shade * 1.05)]); break; }
    const at = (g, up) => [p[0] + s[0] * g + e[0] * up, p[1] + s[1] * g + e[1] * up, p[2] + s[2] * g + e[2] * up];
    rows.push([b.vertex(at(-1, -0.004), mat, wt, u0 - w, v, shade * 0.72), b.vertex(at(0, 0.0012), mat, wt, u0, v, shade), b.vertex(at(1, -0.004), mat, wt, u0 + w, v, shade * 0.72)]);
  }
  for (let i = 0; i < n; i++) { const a = rows[i]; const d = rows[i + 1]; if (d.length === 1) { b.tri(a[0], a[1], d[0]); b.tri(a[1], a[2], d[0]); } else { b.quad(d[0], a[0], a[1], d[1]); b.quad(d[1], a[1], a[2], d[2]); } }
}

/** Long hair below the hairline, behind the ears and round the neck. */
function curtain(b, h, st, mat, noise, seed) {
  const n = b.low ? 8 : b.fine ? 24 : 14; const rows = b.low ? 3 : b.fine ? 10 : 6;
  const spot = (g, t, extra = 0) => {                          // g: 0 at the left temple, over the back to 1 at the right one
    const a = (166 + g * 208) * RAD; const s = -Math.sin(a);   // s: 1 at the back
    const y = lerp(0.062, st.fall - 0.012 * Math.cos((g - 0.5) * 6), t);
    const [w, , bk] = h.radii(Math.max(0.0, y));
    const o = st.thick + st.flare * t + noise(a, t * 2) + extra + (st.wave || 0) * t * Math.sin(t * 11 + a * 2);
    const grow = 1 + 0.1 * smooth(0, 0.4, t); const c = Math.cos(a); const down = smooth(0.25, 1, t);
    const neck = 1 - 0.13 * smooth(0.15, 0.45, t) * smooth(0.9, 0.6, t);
    return { p: [Math.sign(c) * Math.abs(c) ** E * (w * grow + o) * neck, y, (s > 0 ? s ** E * (bk + o * 0.9) + 0.01 * t : s * 0.09)], wt: [B.head, 1 - 0.55 * down, B.neck, 0.2 * down, B.chest, 0.35 * down], a };
  };
  let prev = null; let prevIn = null; const out = [];
  b.crease();
  for (let r = 0; r <= rows; r++) {
    const t = r / rows; const row = [];
    for (let i = 0; i <= n; i++) { const { p, wt, a } = spot(i / n, t); row.push(b.vertex(h.place(...p), mat, wt, a * 0.09, 0.1 + 0.25 * t, 0.9 - 0.16 * t)); }
    if (prev) b.strip(row, prev, false);
    prev = row; out.push(row);
  }
  if (b.low) return;
  b.crease();
  let was = null;
  for (let r = 0; r <= rows; r++) {
    const row = Array.from({ length: n + 1 }, (_, i) => { const { p, wt } = spot(i / n, r / rows); return b.vertex(h.place(p[0] * 0.86, p[1] + (r === rows ? 0.004 : 0), p[2] * 0.86), mat, wt, i * 0.012, r * 0.03, 0.4); });
    if (prevIn) b.strip(prevIn, row, false);
    prevIn = row;
    if (r === rows) b.strip(row, out[r], false);
    if (r > 0) { const o0 = out[r - 1]; const o1 = out[r]; b.quad(was[0], row[0], o1[0], o0[0]); b.quad(row[n], was[n], o0[n], o1[n]); }
    was = row;
  }
  const count = b.fine ? st.locks * 2 : st.locks; const seg = b.fine ? 7 : 4;
  for (let i = 0; i < count; i++) {
    const r = (k) => chance(i + 50, seed + k); const g = clamp((i + r(1)) / count); const drift = (r(2) - 0.5) * 0.05; const len = 1 + (st.tips || 0.01) / 0.2 * (0.3 + r(3)); const from = i % 3 ? 0.35 * r(4) : 0; const pts = [];
    for (let k = 0; k <= seg; k++) { const t = lerp(from, len, k / seg); const q = spot(clamp(g + drift * t), t, 0.0035); pts.push({ p: h.place(...q.p), w: (b.fine ? 0.0085 : 0.012) * (0.7 + 0.6 * r(5)) * Math.sin(Math.PI * Math.min(0.999, 0.28 + 0.72 * k / seg)) ** 0.7, wt: q.wt }); }
    lock(b, h, pts, mat, (t) => pts[Math.round(t * seg)].wt, 0.82 + 0.3 * r(6), i * 0.017);
  }
}

/** Ellipsoid. */
export function ball(b, c, r, mat, w, cols = 8, rows = 6, shade = 1) {
  b.crease();
  let prev = null; const R = Math.max(r[0], r[2]);
  for (let i = 1; i < rows; i++) {
    const e = Math.PI / 2 - Math.PI * i / rows;
    const row = Array.from({ length: cols }, (_, k) => { const a = k / cols * TAU; return b.vertex([c[0] + Math.cos(a) * Math.cos(e) * r[0], c[1] + Math.sin(e) * r[1], c[2] - Math.sin(a) * Math.cos(e) * r[2]], mat, w, a * R, -i / rows * 3 * r[1], shade); });
    if (prev) b.strip(row, prev); else b.cap(row, [c[0], c[1] + r[1], c[2]], mat, w, true, shade);
    prev = row;
  }
  b.cap([...prev].reverse(), [c[0], c[1] - r[1], c[2]], mat, w, true, shade);
}

/** Full beard, goatee or moustache; stubble is painted on the skin. */
export function buildBeard(b, h, person) {
  const { kind, color } = person.beard; const mat = { color, rough: 0.7, layer: 'hair' }; const long = person.beard.long || 1;
  if (kind === 'full' || kind === 'goatee') {
    b.crease();
    const span = kind === 'full' ? 86 : 30; const n = b.fine ? (kind === 'full' ? 26 : 12) : kind === 'full' ? 14 : 8; const m = b.fine ? 8 : 5;
    const rows = [];
    for (let r = 0; r <= m; r++) {
      const row = [];
      for (let i = 0; i <= n; i++) {
        const d = lerp(-span, span, i / n); const ad = Math.abs(d); const a = (90 + d) * RAD; const t = r / m;
        const upper = kind === 'full' ? lerp(-0.0065, 0.052, smooth(13, 78, ad)) : lerp(-0.008, -0.012, ad / span);
        const y = lerp(upper, -0.049, t);
        const off = (t === 0 ? 0.0004 : t === 1 ? 0.0035 : 0.0078 * Math.sin(Math.PI * Math.min(0.9, 0.12 + t * 0.8)) ** 0.6 * (1 - 0.55 * smooth(48, span, ad))) * long;
        const p = h.at(a, Math.max(-0.047, y), off);
        if (t > 0.7) p[1] -= 0.006 * long * smooth(60, 0, ad) * h.k;
        row.push(b.vertex(p, mat, HEAD, a * 0.09, t * 0.05, 0.92 - 0.25 * t));
      }
      rows.push(row);
    }
    for (let r = 0; r < m; r++) b.strip(rows[r + 1], rows[r], false);
  }
  if (kind === 'full' || kind === 'goatee' || kind === 'moustache') {
    const big = kind === 'moustache' ? 1.3 : 1; const y = 0.0195;
    const X = (b.fine ? [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1] : [-1, -0.6, -0.25, 0, 0.25, 0.6, 1]).map((t) => -t * 0.0265 * big); const fall = kind === 'moustache' ? 0.3 : 0.42;
    ribbons(b, h, [
      { pts: X.map((x) => [x, y + 0.004 - Math.abs(x) * 0.3]), mat, off: 0.0006, shade: 0.9 },
      { pts: X.map((x) => [x, y + 0.0002 - Math.abs(x) * 0.36]), mat, off: 0.0048 },
      { pts: X.map((x) => [x, y - 0.0058 * big - Math.abs(x) * fall]), mat, off: 0.0036, shade: 0.75 },
    ]);
  }
}

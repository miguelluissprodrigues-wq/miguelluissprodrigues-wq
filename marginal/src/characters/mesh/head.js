/**
 * Head, face, hair and beard. Three-free. Glasses and headgear: `hats.js`.
 * Local frame: head joint at the origin, crown at y = 0.19, face towards −Z; `k` scales it.
 *
 * The skull is one grid whose rows follow the features: lips, lids and the crease above them are rows that bend (`Lines`), so that the mouth and the eyes are
 * openings of the skin and not parts laid on it. `HeadShape.relief` pushes it in and out. Surface coordinates are those of a reference face, the same for
 * everybody: what the layers `face` and `relief` of the detail texture show there (brows, blush, folds, the ground of a beard) lies on the features of any
 * face. The eyes are balls behind the lids; iris, pupil and their light are drawn by the shader, which knows where they look.
 * Hair is a cap in the colour of the hair with locks on it that taper to a point; at the hairline the shader thins it out to single strands on skin. No transparency anywhere.
 */
import { B } from '../skeleton.js';
import { clamp, curve, gauss, lerp, mixHex, smooth } from './builder.js';

const RAD = Math.PI / 180; const TAU = Math.PI * 2;
const E = 2 / 2.25;
/** Width of the skull the painted face was made for. */
const WIDE = 0.0742; const ARC = 0.092;

// height: half width, depth to the front, depth to the back
const SKULL = curve([
  [-0.054, 0.032, 0.05, 0.045], [-0.044, 0.0395, 0.0735, 0.054], [-0.032, 0.0475, 0.085, 0.062], [-0.014, 0.0555, 0.0875, 0.072], [0.012, 0.0625, 0.0885, 0.083],
  [0.035, 0.069, 0.0885, 0.092], [0.06, 0.0735, 0.0885, 0.099], [0.085, 0.0755, 0.0915, 0.103], [0.11, 0.0755, 0.0925, 0.103], [0.135, 0.0715, 0.0865, 0.097],
  [0.158, 0.0605, 0.0705, 0.081], [0.176, 0.042, 0.0475, 0.056], [0.187, 0.0215, 0.024, 0.029],
]);
/** The reference face of the surface coordinates; the measures are those of `person.face`. */
const MEAN = { width: 1, jaw: 1, nose: 1, brow: 1, chin: 1, eye: 1, mouth: 1, smile: 0, noseLong: 0, bridge: 0.5, nostrils: 1, lips: 1, slant: 0, cleft: 0 };
/** Height of the eyes, radius of the ball, and of the mouth. */
const EYE = 0.0725; const BALL = 0.0121; const MOUTH = 0.0085;

/** The lines of a face that its rows follow: heights by distance `x` ≥ 0 from the middle. */
class Lines {
  constructor(F, female, age) {
    this.F = F; this.old = clamp((age - 48) / 34); const size = F.eye * (female ? 1.1 : 1);
    this.ex = 0.0315 * F.width; this.W = Math.min(0.0162, 0.0152 * size); this.up = 0.0054 * size * (1 - 0.2 * this.old) * (female ? 1.06 : 0.94); this.lo = 0.005 * size; this.slant = 0.0013 + 0.0014 * F.slant;
    this.fold = (female ? 0.0043 : 0.0036) * (1 - 0.35 * this.old);
    this.mw = 0.0243 * F.mouth; this.full = F.lips * (female ? 1.18 : 0.94) * (1 - 0.22 * this.old);
  }
  /** Share of the way from the inner to the outer corner of the eye. */
  eyeT(x) { return (x - this.ex + this.W) / (2 * this.W); }
  lidUp(x) { const t = clamp(this.eyeT(x)); return EYE + this.slant * (t * 2 - 1) - 0.0006 + this.up * Math.sin(Math.PI * t ** 0.88) ** 0.68 - 0.0012 * this.old * smooth(0.55, 0.95, t) * (1 - smooth(0.95, 1, t)); }
  lidLow(x) { const t = clamp(this.eyeT(x)); return EYE + this.slant * (t * 2 - 1) - 0.0006 - this.lo * Math.sin(Math.PI * t ** 1.12) ** 0.86; }
  part(x) { const t = x / this.mw; return MOUTH + this.F.smile * 0.003 * Math.min(1.3, t) ** 2 - 0.0007 * gauss(t, 0.17) + 0.0005 * gauss(t - 0.42, 0.2); }
  /** Border of the lips over (+) and under (−) the line between them, `k` 0…1 of the way to it. */
  lip(x, s, k) {
    const t = clamp(x / this.mw); const c = Math.max(0, 1 - t ** (s > 0 ? 1.7 : 2.3)) ** 0.8;
    return this.part(x) + (s > 0 ? 0.008 * (1 - 0.2 * gauss(t, 0.1)) : -0.0092) * this.full * c * k + s * 0.0005 * k;
  }
}
/** Rows from the chin to the crown: a height, or the name of a line with the height to which it goes back beyond the mouth or the eye. */
const LINE = {
  lowBot: (l, x) => l.lip(x, -1, 1), lowIn: (l, x) => l.lip(x, -1, 0.82), lowMid: (l, x) => l.lip(x, -1, 0.45), partLow: (l, x) => l.part(x) - 0.0004, partIn: (l, x) => l.part(x), partUp: (l, x) => l.part(x) + 0.0004,
  upMid: (l, x) => l.lip(x, 1, 0.45), upIn: (l, x) => l.lip(x, 1, 0.8), upTop: (l, x) => l.lip(x, 1, 1),
  bag: (l, x) => l.lidLow(x) - 0.0062, under: (l, x) => l.lidLow(x) - 0.0022, edgeLow: (l, x) => l.lidLow(x), edgeUp: (l, x) => l.lidUp(x), lid: (l, x) => l.lidUp(x) + l.fold * 0.5, crease: (l, x) => l.lidUp(x) + l.fold, over: (l, x) => l.lidUp(x) + l.fold + 0.0022,
};
const IS_LIP = new Set(['lowBot', 'lowIn', 'lowMid', 'partLow', 'partIn', 'partUp', 'upMid', 'upIn', 'upTop']);
const ROWS = [
  [-0.053, -0.03, -0.0125, ['lowBot', -0.001], ['lowMid', 0.0045], ['partIn', 0.0085], ['upMid', 0.012], ['upTop', 0.0162], 0.0265, 0.037, 0.053, ['edgeLow', 0.0665], ['edgeUp', 0.079], 0.0945, 0.119, 0.155, 0.187],
  [-0.053, -0.042, -0.028, -0.0125, ['lowBot', -0.001], ['lowMid', 0.004], ['partIn', 0.0085], ['upMid', 0.0125], ['upTop', 0.0165], 0.026, 0.033, 0.0405, 0.053, ['under', 0.063], ['edgeLow', 0.069], ['edgeUp', 0.0765], ['crease', 0.084], 0.0945, 0.106, 0.124, 0.147, 0.17, 0.187],
  [-0.054, -0.0495, -0.044, -0.038, -0.0315, -0.025, -0.0185, -0.012, -0.0065, ['lowBot', -0.0012], ['lowIn', 0.001], ['lowMid', 0.0042], ['partLow', 0.007], ['partIn', 0.0085], ['partUp', 0.01], ['upMid', 0.0128], ['upIn', 0.0148], ['upTop', 0.0165],
    0.0205, 0.0238, 0.0268, 0.0296, 0.0324, 0.0352, 0.0383, 0.0418, 0.046, 0.0512, 0.0565, ['bag', 0.061], ['under', 0.0655], ['edgeLow', 0.069], ['edgeUp', 0.076], ['lid', 0.0798], ['crease', 0.0832], ['over', 0.0865], 0.0902, 0.094, 0.098, 0.103, 0.11, 0.119, 0.13, 0.142, 0.154, 0.165, 0.174, 0.181, 0.187],
];
const BALD_ROWS = [...ROWS[1].slice(0, -4), 0.122, 0.138, 0.153, 0.167, 0.178, 0.1845, 0.1875];
// Columns: distances from the middle at the height of the eyes, `c`: the corners of the eye; then degrees from the nose to the back.
const COLS = [
  { x: [0, 0.0088, 0.0166, 0.0238, 0.0325, 0.0464], c: [2, 5], deg: [80, 125, 180] }, { x: [0, 0.0078, 0.0166, 0.0246, 0.0355, 0.0464, 0.058, 0.0686], c: [2, 5], deg: [82, 108, 144, 180] },
  { x: [0, 0.0036, 0.007, 0.0102, 0.0134, 0.0166, 0.0204, 0.0247, 0.0292, 0.0337, 0.0382, 0.0425, 0.0464, 0.051, 0.0558, 0.0605, 0.065, 0.069], c: [5, 12], deg: [78, 91, 107, 126, 152, 180] },
  { x: [0, 0.0078, 0.0166, 0.0246, 0.0355, 0.0464, 0.058, 0.0686], c: [2, 5], deg: [80, 98, 118, 138, 159, 180] },
].map(({ x, c, deg }) => { const side = [...x.map((v) => Math.asin((v / WIDE) ** (1 / E)) / RAD), ...deg]; return { side, eye: c, front: x.length }; });

/** Head surface of one person. */
export class HeadShape {
  constructor(person, skel) {
    this.k = skel.headScale;
    this.o = [skel.bindP[B.head * 3], skel.bindP[B.head * 3 + 1], skel.bindP[B.head * 3 + 2]];
    const F = this.face = { ...MEAN, ...person.face };
    this.wide = F.width; this.jaw = F.jaw * (person.female ? 0.95 : 1); this.nose = F.nose; this.female = person.female;
    this.full = person.shape.girth; this.gaunt = clamp((person.age - 45) / 45) * clamp(1.25 - person.shape.girth, 0, 0.4) * 2.5;
    this.lines = new Lines(F, person.female, person.age); this.old = this.lines.old;
    this.ball = this._skull(this.lines.ex, EYE) - 0.0036 - BALL;                    // depth of the middle of the eyeball
  }

  /** Half width and depths at height `y`. */
  radii(y) {
    const r = SKULL(y);
    const low = smooth(0.05, -0.03, y);
    const w = this.wide * lerp(1, this.jaw, low) * lerp(1, lerp(1, this.full, 0.4), smooth(0.07, 0, y));
    return [r[0] * w, r[1], r[2]];
  }
  _skull(x, y) { const [w, f] = this.radii(y); const c = Math.min(0.999, Math.abs(x) / w) ** (1 / E); return Math.sqrt(1 - c * c) ** E * f; }

  /** Metres by which the face stands out at (x, y), over the skull. */
  relief(x, y) {
    const F = this.face; const fem = this.female; const n = F.nose; const L = this.lines; const ax = Math.abs(x) / this.wide; const old = this.old;
    let d = 0;
    // Nose: the ridge from its root to the tip, rounded across, and in under the tip; the wings
    const tip = 0.04 - 0.004 * F.noseLong; const s = clamp((y - tip) / (0.083 - tip));
    if (ax < 0.03 && y > 0.018 && y < 0.105) {
      const long = y > tip ? lerp(1, 0.14 + 0.3 * F.bridge, s ** 0.92) * smooth(0.103, 0.081, y) : smooth(tip - 0.0165 - 0.0022 * gauss(ax, 0.004), tip - 0.0015, y);
      const w = lerp(0.0104, 0.0072, smooth(0, 0.5, s)) * (fem ? 0.88 : 1); d += 0.0232 * n * long * Math.exp(-((ax / w) ** 2.3)) + 0.0012 * n * gauss(ax, 0.0065) * gauss(y - tip - 0.001, 0.006) + 0.0009 * (F.bridge - 0.3) * gauss(ax, 0.006) * gauss(y - 0.063, 0.007);
      d += 0.0088 * n * gauss(ax - 0.0128 * F.nostrils * (fem ? 0.92 : 1), 0.0052) * gauss(y - (tip - 0.0052), y > tip - 0.0052 ? 0.0075 : 0.0055);
      d -= 0.0007 * gauss(ax - 0.0128 * F.nostrils - 0.0066, 0.003) * gauss(y - (tip - 0.004), 0.007);
    }
    d -= 0.0088 * gauss(ax - 0.0315, 0.0185) * gauss(y - 0.0745, 0.0125) + 0.0042 * gauss(ax - 0.0165, 0.0062) * gauss(y - 0.0765, 0.0085);          // eye sockets
    d += (fem ? 0.0026 : 0.0036) * F.brow * gauss(ax - 0.026, 0.021) * gauss(y - 0.0965, 0.0082) + 0.0012 * F.brow * gauss(ax - 0.05, 0.009) * gauss(y - 0.09, 0.008);  // brow ridge
    d -= 0.0014 * gauss(ax, 0.008) * gauss(y - 0.0955, 0.006);
    d += (0.0056 - 0.0012 * this.full) * gauss(ax - 0.0475, 0.0165) * gauss(y - 0.0495, 0.0135);      // cheekbones, and the hollow under them
    d -= (0.0024 + 0.0042 * this.gaunt) * gauss(ax - 0.045, 0.013) * gauss(y - 0.0165, 0.0155) * (2 - this.full);
    d += (this.full - 1) * 0.006 * gauss(ax - 0.037, 0.02) * gauss(y - 0.02, 0.022);
    d += 0.0017 * old * gauss(ax - 0.0305, 0.012) * gauss(y - 0.0585, 0.0042) + 0.0028 * old * gauss(ax - 0.041, 0.011) * gauss(y + 0.016, 0.011);     // bags, jowls
    d -= (0.0004 + 0.0022 * old) * gauss(ax - (0.0185 + 0.33 * (0.04 - y)), 0.0036) * smooth(0.047, 0.035, y) * smooth(-0.004, 0.012, y);      // from the wing of the nose to the corner of the mouth
    // Round the teeth, the lips, and in under the lower one
    d += 0.0046 * gauss(ax, 0.0265) * gauss(y - 0.0105, 0.019);
    if (ax < 0.04 && y > -0.012 && y < 0.03) {
      const p = L.part(Math.abs(x)); const at = Math.abs(x) / L.mw; const c = Math.max(0, 1 - at * at) ** 0.6; const u = L.full;
      d += c * (0.0029 * u * gauss(y - p - 0.0036 * u, 0.0034 * u) + 0.0042 * u * gauss(y - p + 0.0044 * u, 0.0041 * u)) - 0.0026 * gauss(y - p, 0.0012) * smooth(1.0, 0.72, at) - 0.0011 * gauss(at - 1.0, 0.16) * gauss(y - p, 0.0045);
      d -= 0.0009 * gauss(ax, 0.0028) * gauss(y - 0.0215, 0.0045);
    }
    d -= 0.004 * gauss(ax, 0.021) * gauss(y + 0.0098, 0.0062);
    d += 0.0072 * gauss(ax, fem ? 0.0155 : 0.0185) * gauss(y + 0.0275, 0.0115) * F.chin;                             // chin
    if (F.cleft) d -= 0.0016 * F.cleft * gauss(ax, 0.0035) * gauss(y + 0.028, 0.009);
    d -= 0.0026 * gauss(ax - 0.061, 0.012) * gauss(y - 0.1, 0.018);                                   // temples
    return d;
  }
  /** Depth of the skin in front of the middle of the head at (x, y): the skull with its relief, and the lids over the eyeball. */
  _depth(x, y, skull = this._skull(x, y)) {
    const d = skull + this.relief(x, y); const dx = Math.abs(x) - this.lines.ex; const dy = y - EYE; const q = (BALL + 0.001) ** 2 - dx * dx - dy * dy;
    if (q <= 0) return d;
    const e = this.ball + Math.sqrt(q); const h = Math.max(0, 0.0024 - Math.abs(d - e)); return Math.max(d, e) + h * h / 0.0096;
  }
  /** Depth of the surface of the eyeball, `off` metres outside. */
  onBall(x, y, off = 0) { const dx = Math.abs(x) - this.lines.ex; const dy = y - EYE; return this.ball + Math.sqrt(Math.max(1e-6, (BALL + off) ** 2 - dx * dx - dy * dy)); }

  /** Point at column angle `a`, height `y`, `off` metres outside. */
  at(a, y, off = 0, relief = true) {
    const [w, f, bk] = this.radii(y);
    const c = Math.cos(a); const s = Math.sin(a);
    let x = Math.sign(c) * Math.abs(c) ** E * w;
    let z = s > 0 ? -(s ** E) * f : (-s) ** E * bk;
    const neck = smooth(0.03, -0.022, y) * smooth(0.45, -0.35, s); x *= 1 - 0.13 * neck; z *= 1 - 0.2 * neck;       // behind the jaw the skull goes in to the neck
    if (relief && s > 0) { const k = smooth(0, 0.3, s); z = lerp(z, -this._depth(x, y, -z), k); }
    const slope = smooth(0.12, 0.187, y);                        // near the crown "outside" is up
    const l = Math.hypot(x, z) || 1;
    return this.place(x + x / l * off * (1 - slope * 0.55), y + off * slope, z + z / l * off * (1 - slope * 0.55));
  }

  /** Point of the face in front of (x, y). */
  front(x, y, off = 0) { return this.place(x, y, -this._depth(x, y) - off); }

  place(x, y, z) { return [this.o[0] + x * this.k, this.o[1] + y * this.k, this.o[2] + z * this.k]; }
}
/** Where on the reference face the painted layers have to put what lies `u` metres along the skin at height `v`: the distance from the middle. */
export const faceX = (u, v) => SKULL(v)[0] * Math.sin(Math.min(Math.abs(u), 0.1445) / ARC) ** E;
/** The lines of the reference face, for the painted layers. */
export const REFERENCE_LINES = new Lines(MEAN, false, 30);

const HEAD = [B.head, 1];
/** How far the skin at (x, y) goes with the jaw. */
const jawShare = (x, y) => 0.8 * smooth(0.004, -0.012, y) * smooth(0.062, 0.03, Math.abs(x));
const jawWeights = (x, y) => { const j = jawShare(x, y); const n = y < -0.03 ? 0.25 : 0; return j || n ? [B.jaw, j, B.head, 1 - j - n * (1 - j), B.neck, n * (1 - j)] : HEAD; };

/**
 * Skull with ears, lips, lids and the painted face.
 * @param {{ skin: object, hideEars?: boolean, hairy?: function }} M `hairy(degrees from the front)`: height above which hair or a hat covers the skull;
 *   `slit`: `[from, to]`, all that a mask leaves to be seen
 */
export function* buildHead(b, h, person, M) {
  const beard = person.beard; const F = h.face; const L = h.lines; const R = REFERENCE_LINES;
  const brow = mixHex(person.browColor ?? person.hair.color, beard?.color ?? person.browColor ?? person.hair.color, 0.5);
  const skin = M.face = {
    ...M.skin, packed: null, layer: b.low ? null : 'face', tint: brow, scale: Math.max(0.001, 0.255 * clamp((person.age - 30) / 50)),
    hang: beard ? { stubble: 0.62, full: 0.9, goatee: 0.5, moustache: 0.34 }[beard.kind] ?? 0.5 : person.female || person.age < 22 ? 0 : 0.2, crease: clamp(0.62 * F.brow + 0.12 + (person.female ? 0.12 : 0.05), 0.3, 1),
  };
  const old = h.old; const red = person.lips ?? 0x9C443C; const lip = mixHex(person.skin, red, person.lips ? 0.74 : person.female ? 0.4 : 0.27); const mats = new Map();
  /** Skin of another colour; the same layer, so that a triangle may go from one to the other. */
  const tone = (color, t, rough = skin.rough) => { const key = color * 64 + Math.round(t * 8) * 2 + (rough < 0.4 ? 1 : 0); let m = mats.get(key); if (!m) mats.set(key, m = { ...skin, packed: null, color: mixHex(person.skin, color, Math.round(t * 8) / 8), rough }); return m; };
  const cover = M.hairy || (() => 1); const bald = cover(0) > 0.17 && !M.slit && b.detail === 1;           // a bald crown is seen against the sky: rounder
  const { side, eye, front } = COLS[bald ? 3 : b.detail]; const rows = bald ? BALD_ROWS : ROWS[b.detail];
  // Columns from the middle of the face to the left, round the back and to the right; −1 the right half
  const cols = [...side.map((d, i) => ({ d, i, s: -1 })), ...side.slice(1, -1).map((d, i) => ({ d, i: i + 1, s: 1 })).reverse()]; const N = cols.length;
  const xOf = (d, y) => { const c = Math.sin(Math.min(d, 90) * RAD); return c ** E * h.radii(y)[0]; };
  // At the height of the eyes the columns move so that two of them run through the corners.
  const want = [L.ex - L.W, L.ex + L.W].map((x, k) => Math.asin(Math.min(0.99, x / h.radii(EYE)[0]) ** (1 / E)) / RAD - side[eye[k]]);
  const shift = side.map((_, i) => (i === 0 || i >= front ? 0 : i <= eye[0] ? want[0] * i / eye[0] : i <= eye[1] ? lerp(want[0], want[1], (i - eye[0]) / (eye[1] - eye[0])) : want[1] * (front - i) / (front - eye[1])));
  // At the height of the mouth one of them runs through its corner, where lips, line and dent all end (not on Low, whose few columns would make a star of it).
  const lipCol = b.detail === 2 ? 7 : 3; const turn = Math.asin(Math.min(0.99, L.mw * 1.03 / h.radii(MOUTH)[0]) ** (1 / E)) / RAD - side[lipCol]; const gape = side.map((_, i) => (b.low ? 0 : i <= lipCol ? turn * i / lipCol : i < front ? turn * (front - i) / (front - lipCol) : 0));
  const height = (row, l, x, out, d) => {
    let y;
    if (typeof row === 'number') y = row; else { const [name, back] = row; const w = IS_LIP.has(name) ? l.mw : l.ex + l.W; const inner = IS_LIP.has(name) ? 0 : smooth(l.ex - l.W, l.ex - l.W - 0.013, x); y = lerp(LINE[name](l, x), back, Math.max(smooth(w, w + 0.02, x), inner)); }
    if (typeof row === 'number') { if (y > 0.017 && y < 0.05) y -= 0.0035 * l.F.noseLong * smooth(0.017, 0.03, y) * smooth(0.055, 0.045, y); if (y > 0.086 && y < 0.1) y += 0; }
    return y + 0.036 * smooth(24, 96, d) * smooth(0.02, -0.05, y);     // the edge of the jaw rises to the ear
  };
  b.crease(); const HOLE = rows.findIndex((r) => r[0] === 'edgeLow'); const kept = {};
  let prev = null; let before = null;
  for (const [r, def] of rows.entries()) {
    if (b.fine && r % 4 === 3) yield;
    const name = typeof def === 'number' ? '' : def[0]; const heights = [];
    const row = cols.map(({ d, i, s }) => {
      const nominal = Math.sin(Math.min(d, 90) * RAD) ** E; const guess = typeof def === 'number' ? def : def[1];
      const near = i < front ? shift[i] * gauss(guess - EYE, 0.02) + gape[i] * smooth(0.0095, 0.005, Math.abs(guess - 0.0075)) : 0; const D = d + near; const a = (90 - s * D) * RAD; const x = d < 90 ? xOf(D, guess) : 0.2; const y = height(def, L, x, 0, d); heights.push(y);
      const u = d * RAD * ARC; const v = height(def, R, d < 90 ? nominal * SKULL(guess)[0] : 0.2, 0, d);
      const inEye = i >= eye[0] && i <= eye[1] && d < 90; const inLip = IS_LIP.has(name) && x <= L.mw * 1.02;
      let p; const px = Math.sign(s) * x;
      if (inEye && (name === 'edgeLow' || name === 'edgeUp' || name === 'lid')) p = h.place(px, y, -Math.max(h.onBall(px, y, 0.0011), h._depth(px, y) - 0.002)); else p = h.at(a, y);
      let mat = skin; let shade = 1;
      let w = jawWeights(px, y);
      if (d < 90) {
        shade -= 0.05 * gauss(x - 0.0305, 0.013) * gauss(y - 0.0835, 0.006) + 0.1 * gauss(x - 0.0165, 0.005) * gauss(y - 0.0765, 0.008) + 0.06 * gauss(x - 0.03, 0.013) * gauss(y - 0.061, 0.005) + 0.12 * gauss(x, 0.013) * gauss(y - 0.0275, 0.0045) + 0.07 * gauss(x, 0.017) * gauss(y + 0.0095, 0.005);
        if (inLip) {
          const k = name === 'upTop' || name === 'lowBot' ? (b.low ? 0.45 : 0.3) : 1; const mouthEnd = smooth(1.0, 0.8, x / L.mw);
          if (name === 'partIn') { mat = tone(0x2A0F0D, (b.low ? 0.7 : 0.9) * mouthEnd); shade = lerp(1, b.low ? 0.7 : 0.5, mouthEnd); if (b.fine) p[2] += 0.0032 * h.k * mouthEnd; w = [B.jaw, 0.5, B.head, 0.5]; } else mat = tone(lip, k * mouthEnd, person.lips ? 0.3 : 0.38);
          if (name.startsWith('low') || name === 'partLow') { const j = Math.max(name === 'lowBot' ? 0.88 : 1, 0) * smooth(1.05, 0.7, x / L.mw); w = [B.jaw, j, B.head, 1 - j]; } if (name === 'partUp' || name === 'partLow') shade = lerp(1, 0.72, mouthEnd);
        } else if (name && inEye) { mat = tone(mixHex(0x8A4A40, person.hair.color, 0.2), (name === 'under' || name === 'bag' ? 0.12 : 0.2) + 0.12 * old); }
        if (inEye) { const shut = (L.lidUp(x) - L.lidLow(x)) / 0.0165; const share = { edgeUp: 1, lid: 0.72, crease: 0.22 }[name] || 0; if (share) w = [B.lids, share * shut, B.head, 1 - share * shut]; if (name === 'crease') shade -= 0.2; if (name === 'edgeUp') shade -= 0.12; }
      }
      shade -= smooth(-0.03, -0.052, y) * 0.35 * (d < 100 ? 1 : 0.6);
      return b.vertex(p, mat, w, u, v, shade);
    });
    if (inRange(name)) kept[name] = row;
    if (prev) {
      const deg = cols.map((c) => c.d); const y0 = before;
      b.strip(prev, row, true, (i) => {
        const j = (i + 1) % N; const d = Math.max(deg[i], deg[j]); const e = Math.min(deg[i], deg[j]); const low = Math.min(y0[i], y0[j]);
        if (r === HOLE + 1) { const p = cols[i].i; const q = cols[j].i; if (Math.min(p, q) >= eye[0] && Math.max(p, q) <= eye[1]) return true; }
        return low > Math.max(cover(d), cover(e)) + 0.014 || (M.slit && (e > 70 || Math.max(heights[i], heights[j]) < M.slit[0] || low > M.slit[1]));
      });
    } else b.cap([...row].reverse(), h.place(0, -0.03, 0.012), M.skin, [B.head, 0.6, B.neck, 0.4], true, 0.5);
    prev = row; before = heights;
  }
  if (cover(0) > 0.17 && !M.slit) b.cap(prev, h.place(0, 0.19, 0.002), skin, HEAD);
  M.lids = { up: kept.edgeUp, low: kept.edgeLow, cols, eye };
  if (!M.hideEars) for (const s of [1, -1]) ear(b, h, s, M.skin);
}
const inRange = (name) => name === 'edgeUp' || name === 'edgeLow';

/** Eyes, lashes and teeth, after `buildHead` with the same `M`; `M.mouth` false: covered. */
export function buildFace(b, h, person, M) {
  const L = h.lines; const { up, low, cols, eye } = M.lids; const old = h.old;
  const white = { color: mixHex(0xC4BBB0, 0xB79F8A, 0.2 + 0.4 * old), tint: person.eyes, rough: 0.17, layer: 'eye' };
  if (!person.name && (person.skin >> 16) < 0x90 && person.seed % 8) white.tint = mixHex(person.eyes, 0x3A2416, 0.85);              // light eyes are rare in a dark face
  const lash = { color: mixHex(person.hair.color, 0x0E0908, 0.85), rough: 0.75 }; const wet = { color: mixHex(person.skin, 0xC4776A, 0.5), rough: 0.14 };
  for (const s of [1, -1]) {
    // The ball: a cap towards the front, its coordinates metres from its middle
    const of = (row) => cols.map((c, j) => [c, row[j]]).filter(([c]) => c.i >= eye[0] && c.i <= eye[1] && c.s === s && c.d < 90).sort((p, q) => q[0].i - p[0].i).map(([, v]) => v);
    const flip = (list) => (s > 0 ? list : [...list].reverse()); const U = flip(of(up)); const D = flip(of(low));                                     // both to the viewer's right
    const local = (v) => { const p = b.at(v); return [(p[0] - h.o[0]) / h.k, (p[1] - h.o[1]) / h.k, (h.o[2] - p[2]) / h.k]; };
    b.crease(); const m = b.low ? 8 : b.fine ? 14 : 8; let last = b.vertex(h.place(s * L.ex, EYE, -h.ball - BALL), white, HEAD, 0, 0); last = [last];
    const ends = [-1, 1].map((g) => { const [x, y, z] = local(U[g > 0 ? 0 : U.length - 1]); const X = x + g * (b.low ? 0.0003 : 0.0042); return [X, y, b.low ? z - 0.0004 : Math.min(z - 0.0012, h._depth(X, y) - 0.0016)]; });       // behind the two corners; +x is the viewer's left
    for (const e of b.low ? [40, 90] : b.fine ? [15, 30, 45, 90] : [40, 90]) {
      const q = Math.sin(e * RAD) * BALL; const z = Math.cos(e * RAD) * BALL;
      const row = Array.from({ length: m }, (_, i) => {
        const a = i / m * TAU; const c = Math.cos(a);
        if (e < 90) { const x = c * q; const y = Math.sin(a) * q; return b.vertex(h.place(s * L.ex - x, EYE + y, -h.ball - z), white, HEAD, -x, y); }
        // The last row lies behind the lids all round: over and under on the ball, at the corners just behind them, where the pink of the corner shows
        const [ex, ey, ez] = ends[c > 0 ? 0 : 1]; const k = Math.abs(c) ** 1.5; const y = Math.sin(a) * 0.0102 + (ey - EYE) * k; const x = lerp(0, ex - s * L.ex, Math.abs(c) ** 0.8);
        return b.vertex(h.place(s * L.ex + x, EYE + y, -lerp(h.ball + 0.0064, ez, k)), white, HEAD, x, y);
      });
      if (last.length === 1) for (let i = 0; i < m; i++) b.tri(last[0], row[i], row[(i + 1) % m]); else b.strip(row, last);
      last = row;
    }
    // The edges of the lids, turned in to the ball: the upper one dark with the lashes, the lower one wet
    const inward = (list, dy, mat, shade) => list.map((v) => { const [x, y, z] = local(v); return b.vertex(h.place(x, y + dy, -Math.max(h.onBall(x, y + dy, -0.0002), z - 0.0024)), mat, weightsOf(b, v), 0, 0, shade); });
    b.crease(); b.strip(inward(U, -0.0007, lash, 0.6), U.map((v) => b.again(v, lash, 0.8)), false);
    if (!b.low) { b.crease(); b.strip(D.map((v) => b.again(v, wet, 0.95)), inward(D, 0.0008, wet, 0.85), false); }
    if (!b.low) {                                                                        // lashes: a fringe that stands off the edge
      b.crease(); const len = person.female ? 0.0034 : 0.0019; const t = (i) => { const k = i / (U.length - 1); return s > 0 ? 1 - k : k; }; const lift = (v, i, k) => { const p = b.at(v); const q = t(i); const g = k * len * (0.35 + 0.75 * q); return b.vertex([p[0] + s * g * 0.55 * q * h.k, p[1] + g * 0.55 * h.k - 0.0002, p[2] - (0.0004 + g * 0.8) * h.k], lash, weightsOf(b, v), 0, 0, 0.9); };
      b.strip(U.map((v, i) => lift(v, i, 0)), U.map((v, i) => lift(v, i, 1)), false);
    } else {                                                                             // no painted face there
      const mat = { color: mixHex(person.browColor ?? person.hair.color, person.skin, 0.25), rough: 0.9 }; const T = [0, 0.45, 1]; const Y = (t) => EYE + 0.0215 + 0.0045 * Math.sin(Math.PI * (0.15 + 0.7 * t));
      const line = (g) => T.map((t) => { const x = s * (0.0135 + 0.036 * t) * h.wide; return b.vertex(h.front(x, Y(t) + g * 0.0042 * h.face.brow * (1.1 - 0.9 * t), 0.003), mat, HEAD); });
      b.crease(); const a = line(0.5); const c = line(-0.5); if (s > 0) b.strip([...c].reverse(), [...a].reverse(), false); else b.strip(c, a, false);
    }
  }
  if (b.fine && M.mouth !== false) {                                                     // the upper teeth, seen when he talks
    b.crease(); const mat = { color: 0xD9D0C0, rough: 0.25 }; const row = (y, shade) => [1, 0.5, 0, -0.5, -1].map((t) => { const x = t * 0.017; return b.vertex(h.place(x, y, -h._depth(x, 0.0125) + 0.0062), mat, HEAD, 0, 0, shade); });
    b.strip(row(MOUTH - 0.002, 0.75), row(MOUTH + 0.006, 0.3), false);
  }
}
const weightsOf = (b, v) => [0, 1, 2, 3].flatMap((k) => [b.si[v * 4 + k], b.sw[v * 4 + k] / 255]);

/** An ear: the rim, the groove behind it, the fold inside and the hollow; it stands off the head towards the back. */
function ear(b, h, s, skin) {
  b.crease();
  const [w] = h.radii(0.062); const n = b.low ? 6 : b.fine ? 18 : 9; const large = 1 + 0.1 * h.old;
  // Rings from behind over the rim into the hollow: size, distance from the head beside the rim's own, shade
  const rings = b.low ? [[0.7, -0.012, 0.8], [1, 0.0005, 1]] : b.fine ? [[0.6, -0.013, 0.55], [0.97, -0.004, 0.8], [1.02, 0.0002, 1], [0.94, 0.0014, 1.03], [0.83, -0.0012, 0.8], [0.7, -0.0022, 0.78], [0.55, -0.0002, 1], [0.38, -0.0085, 0.55]] : [[0.66, -0.012, 0.6], [1, 0.0005, 1], [0.8, -0.0014, 0.78], [0.58, -0.0008, 0.95]];
  let prev = null;
  for (const [r, o, shade] of rings) {
    const row = Array.from({ length: n }, (_, i) => {
      const a = i / n * TAU; const c = -Math.cos(a); const q = Math.sin(a); const lobe = smooth(-0.2, -1, q); const front = smooth(0.15, -0.85, c);        // c: 1 at the back
      const u = 0.0165 * r * c * (1 - 0.3 * lobe) * (1 + 0.14 * smooth(0, 1, q)) + 0.0045 * q * r - 0.003 * lobe * r; const v = 0.0315 * q * r * large;
      const out = lerp(0.0035 + 0.0125 * smooth(-0.017, 0.016, u) + o * (1 - 0.5 * lobe), 0.0012 + Math.min(0, o) * 0.4 + 0.004 * gauss(q, 0.3) * gauss(r - 0.62, 0.25), front);
      return b.vertex(h.place(s * (w + out - 0.0035), 0.0605 + v, 0.0135 + u), skin, HEAD, c * 0.02 * r, v, shade - 0.12 * front * (r < 0.7 ? 1 : 0));
    });
    if (prev) { if (s < 0) b.strip([...prev].reverse(), [...row].reverse()); else b.strip(prev, row); }
    prev = row;
  }
  const c = h.place(s * (w - 0.002), 0.0585, 0.0095);
  if (s < 0) b.cap([...prev].reverse(), c, skin, HEAD, true, 0.32); else b.cap(prev, c, skin, HEAD, true, 0.32);
}

/** Strips on the face between lines of points, from the top down: `lines` = `[{ pts, mat, weights, off, shade }]`. */
function ribbons(b, h, lines) {
  b.crease(); let prev = null; let mat = null;
  for (const l of lines) {
    const right = l.pts[0][0] > l.pts[l.pts.length - 1][0]; const pts = right ? l.pts : [...l.pts].reverse();   // runs to the viewer's right
    const put = (m) => pts.map(([x, y]) => b.vertex(h.front(x, y, l.off), m, l.weights || HEAD, Math.abs(x) * 1.15, y, l.shade ?? 1, l.thin ?? 1));
    if (prev && mat !== l.mat && l.sharp) prev = prev.map((v) => b.again(v, l.mat));
    const row = put(l.mat);
    if (prev) b.strip(row, prev, false);
    prev = row; mat = l.mat;
  }
}

/**
 * Hair styles: hairline height per column from the front (0°) to the back (180°), thickness, extras.
 * `line` rows: [angle from the front, height].
 */
const LINES = {
  short: [[0, 0.149], [14, 0.151], [30, 0.155], [46, 0.136], [62, 0.11], [74, 0.076], [82, 0.056], [90, 0.074], [106, 0.04], [130, 0.002], [180, -0.012]],
  crop: [[0, 0.151], [14, 0.153], [30, 0.157], [46, 0.138], [62, 0.112], [74, 0.084], [82, 0.07], [90, 0.082], [106, 0.054], [130, 0.02], [180, 0.008]],
  receding: [[0, 0.158], [20, 0.173], [44, 0.156], [62, 0.114], [74, 0.076], [82, 0.058], [90, 0.074], [106, 0.04], [130, 0.0], [180, -0.012]],
  long: [[0, 0.149], [22, 0.147], [43, 0.126], [60, 0.086], [75, 0.03], [90, -0.02], [105, -0.04], [130, -0.046], [180, -0.048]],
  pulled: [[0, 0.15], [25, 0.148], [48, 0.128], [64, 0.102], [76, 0.07], [84, 0.062], [92, 0.078], [106, 0.042], [130, 0.0], [180, -0.018]],
  fringe: [[0, 0.108], [22, 0.106], [40, 0.102], [56, 0.076], [74, 0.02], [90, -0.02], [105, -0.04], [130, -0.046], [180, -0.048]],
};
// thick: on the sides; top: on the crown; sweep: how far the locks lean sideways, + to his left; tips: how far they stand past the line; back: combed that way, 0…1
const STYLES = {
  short: { line: 'short', thick: 0.0095, top: 0.012, quiff: 0.006, locks: 18, sweep: 0.5, tips: 0.007 },
  crop: { line: 'crop', thick: 0.0045, top: 0.005, locks: 0 },
  fade: { line: 'crop', thick: 0.0035, top: 0.014, quiff: 0.005, locks: 15, sweep: 0.35, tips: 0.004, high: true },
  side: { line: 'short', thick: 0.009, top: 0.014, quiff: 0.01, part: 0.01, locks: 18, sweep: 1.1, tips: 0.004 },
  slick: { line: 'short', thick: 0.008, top: 0.012, quiff: 0.004, back: 1, locks: 16, sweep: 0.15, tips: 0.002 },
  quiff: { line: 'short', thick: 0.0065, top: 0.014, quiff: 0.017, back: 0.7, locks: 18, sweep: 0.25, tips: 0.002 },
  curly: { line: 'short', thick: 0.02, top: 0.024, rough: 0.005, locks: 22, sweep: 0, tips: 0.003, curl: true },
  messy: { line: 'short', thick: 0.013, top: 0.017, rough: 0.0035, quiff: 0.009, locks: 24, sweep: 0.5, tips: 0.01, wild: 1 },
  grey: { line: 'receding', thick: 0.0095, top: 0.006, locks: 11, sweep: 0.3, tips: 0.004 },
  receding: { line: 'receding', thick: 0.0075, top: 0.0055, locks: 9, sweep: 0.2, tips: 0.003 },
  bald: { line: 'receding', thick: 0.0065, top: 0, open: 0.112, locks: 0 },
  bob: { line: 'long', thick: 0.015, top: 0.012, fall: -0.062, flare: 0.006, part: 0.006, locks: 16, tips: 0.01 },
  lob: { line: 'long', thick: 0.013, top: 0.011, fall: -0.115, flare: 0.012, part: 0.009, locks: 17, tips: 0.014, wave: 0.003 },
  long: { line: 'long', thick: 0.013, top: 0.011, fall: -0.19, flare: 0.012, part: 0.008, locks: 18, tips: 0.028 },
  wavy: { line: 'long', thick: 0.018, top: 0.014, fall: -0.165, flare: 0.026, rough: 0.0045, part: 0.008, locks: 20, tips: 0.026, wave: 0.008 },
  fringe: { line: 'fringe', thick: 0.014, top: 0.011, fall: -0.1, flare: 0.006, locks: 18, tips: 0.012 },
  ponytail: { line: 'pulled', thick: 0.007, top: 0.007, tail: 0.24, locks: 0 },
  bun: { line: 'pulled', thick: 0.008, top: 0.009, bun: 0.036, locks: 0 },
  topknot: { line: 'pulled', thick: 0.007, top: 0.006, bun: 0.026, high: true, locks: 0 },
  braid: { line: 'pulled', thick: 0.009, top: 0.008, tail: 0.32, braid: true, locks: 0 },
};
/** What else a style of the presets may turn out as, by the seed; the cast keeps to the word. */
const VARIANTS = { short: ['short', 'slick', 'quiff', 'short'], crop: ['crop', 'fade'], side: ['side', 'side', 'slick'], long: ['long', 'lob', 'long'], bob: ['bob', 'lob'] };
/** Name of the style a person's hair is drawn in. */
export const styleOf = (person) => { const v = !person.name && VARIANTS[person.hair.style]; return v ? v[Math.floor(chance(3, (person.seed % 9973) + person.height) * v.length)] : person.hair.style; };
/** Hair style names. */
export const HAIR_STYLES = Object.keys(STYLES);
/** Columns of the cap: four times something, so that one runs down the middle in front, where strands change sides. */
const HCOLS = [16, 20, 32].map((n) => Array.from({ length: n + 1 }, (_, i) => i * TAU / n));
const fromFront = (a) => { const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); return Math.min(180, d); };
const chance = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };

/** Hair that falls over the ears. */
export const coversEars = (style) => STYLES[style]?.fall !== undefined;
/** Height above which the hair hides the skull, by degrees from the front; for `buildHead`. */
export function hairCover(style) {
  const st = STYLES[style]; if (!st || st.open) return null;
  const line = curve(LINES[st.line]); return (d) => line(d)[0];
}

/** @param {number|null} cover height above which a hat covers the hair (kept flat there) */
export function* buildHair(b, h, person, cover = null) {
  const st = STYLES[styleOf(person)];
  if (!st) return;
  const cols = HCOLS[b.detail]; const seed = person.seed + person.height * 97;
  // `hang` is here how far the hair has thinned out to the skin, whose colour is the tint (`materials.js`).
  const base = { color: person.hair.color, rough: 0.5, layer: 'hair', tint: person.skin, hang: 1 };
  const line = curve(LINES[st.line]);
  const noise = (a, u) => (st.rough || 0) * (Math.sin(a * 7 + u * 13) + Math.sin(a * 11 - u * 17 + 1)) * 0.6 * smooth(0, 0.5, u) + (st.curl ? 0.0052 * Math.sin(a * 23 + u * 41) * Math.sin(a * 5 - u * 29) * smooth(0.98, 0.7, u) : 0);
  const U = b.low ? [0, 0.32, 0.62, 0.92, 1] : b.fine ? [0, 0.12, 0.24, 0.36, 0.48, 0.58, 0.68, 0.77, 0.85, 0.92, 0.97, 1] : [0, 0.22, 0.44, 0.64, 0.8, 0.92, 1];
  const tied = st.tail || st.bun; const topY = st.open ?? 0.187; const ragged = b.low || tied ? 0.35 : 1;
  const longLine = st.fall !== undefined;
  // Distance of the hair from the skull at column `a`, share `u` of the way from the crown to the hairline.
  const place = (a, u, extra = 0) => {
    const d = fromFront(a); const y1 = Math.min(st.open ? topY - 0.002 : 9, line(d)[0]) - 0.004 + ragged * (0.0034 * Math.sin(a * 17 + seed) + 0.0028 * Math.sin(a * 29)) * smooth(100, 50, d); const x = Math.cos(a);
    const y = topY - (topY - y1) * (u < 1 ? 1 - Math.cos(u * Math.PI / 2) : 1);
    let off = lerp(st.top, st.thick, st.high && !tied ? smooth(0.145, 0.118, y) : smooth(0.17, 0.1, y)) + noise(a, u);
    off += (st.quiff || 0) * smooth(70, 0, d) * gauss(u - 0.74, 0.28);
    if (st.part) off -= st.part * gauss(x * 0.075 - 0.032, 0.008) * smooth(0.12, 0.16, y) * smooth(150, 60, d);
    // Towards the hairline it lies down, on the skin at last; what falls over the ears and the neck does not.
    const falls = longLine ? smooth(45, 70, d) : 0; off *= lerp(Math.sqrt(Math.max(0, 1 - smooth(0.5, 1.02, u) ** 2)), 1, falls * (u < 1 ? 1 : 0.5));
    if (u === 0 && st.open) off = 0.001;
    if (cover !== null && y > cover - 0.02) off = Math.min(off, 0.004);
    return { y: Math.min(y, 0.187), off: Math.max(0.0014, off) + extra };
  };
  // Strands: from the crown down, or towards where it is tied
  const knot = st.bun ? [0, st.high ? 0.19 : 0.1, st.high ? 0.055 : 0.12] : st.tail ? [0, 0.105, 0.115] : null; const mid = [0, 0.1, 0.012]; const axis = knot && [0, knot[1] - mid[1], knot[2] - mid[2]]; const al = axis && Math.hypot(...axis);
  const strand = (p, a, u) => {
    if (!axis) return [fromFront(a) * RAD * 0.09 * lerp(0.4, 1, Math.min(1, u * 1.6)), u * 0.13];
    const q = [(p[0] - h.o[0]) / h.k, (p[1] - h.o[1]) / h.k - mid[1], (p[2] - h.o[2]) / h.k - mid[2]]; const l = Math.hypot(...q) || 1; const c = (q[1] * axis[1] + q[2] * axis[2]) / al / l;
    const side = Math.abs(q[0]) / l; const up = (q[1] * axis[2] - q[2] * axis[1]) / al / l; return [Math.atan2(side, up) * 0.085, Math.acos(clamp(c, -1, 1)) * 0.1];
  };
  b.crease();
  const rows = []; for (const [r, u] of U.entries()) { if (b.fine && r % 4 === 3) yield; rows.push(cols.map((a) => {
    const { y, off } = place(a, u); const p = h.at(a, y, off, false); const d = fromFront(a); const bare = longLine ? 1 - smooth(45, 66, d) : 1; const thin = st.open ? 1 - smooth(64, 88, d) : st.high && !tied ? 0.42 * smooth(0.14, 0.105, y) : 0;
    const sh = (0.62 + 0.38 * smooth(0, 0.1, y)) * (st.part ? 1 - 0.3 * gauss(Math.cos(a) * 0.075 - 0.032, 0.006) * smooth(0.12, 0.16, y) * smooth(150, 60, d) : 1);
    const edge = u === 1 ? 1 : u > 0.9 ? (b.low ? 0.06 : 0.24) : 0; const [s0, t] = strand(p, a, u); const s = st.curl ? s0 * 0.7 + 0.016 * Math.sin(a * 11 + u * 23) : s0;
    return b.vertex(p, base, HEAD, s, t, sh, st.open && u === 0 ? 1 : Math.max(edge * bare, thin * (st.open ? 1 : 1 - edge)));
  })); }
  // Under a hat there is none.
  const under = cover === null || cover <= 0 ? () => false : (r, i) => Math.min(place(cols[i], U[r + 1]).y, place(cols[i + 1], U[r + 1]).y) > cover + 0.014;
  for (let r = 0; r < rows.length - 1; r++) b.strip(rows[r + 1], rows[r], false, (i) => under(r, i) || (st.open && Math.min(fromFront(cols[i]), fromFront(cols[i + 1])) < 62));
  const solid = { ...base, packed: null, hang: 0 };
  if (!st.open && !under(0, 0)) { const c = h.place(0, 0.19 + (cover !== null ? 0.003 : st.top), 0.002); for (let i = 0; i < rows[0].length - 1; i++) { const p = rows[0][i]; const q = rows[0][i + 1]; b.tri(p, q, b.vertex(c, solid, HEAD, (b.uv[p * 2] + b.uv[q * 2]) / 2, tied ? b.uv[p * 2 + 1] - 0.01 : 0)); } }
  if (!b.low && st.locks && !(cover !== null && st.fall === undefined && cover < 0.12)) {
    const n = b.fine ? Math.round(st.locks * (person.outfit.apron ? 1.9 : 2.5)) : st.locks; const seg = b.fine ? 5 : 3;
    for (let i = 0; i < n; i++) {
      if (i % 16 === 15) yield; const r = (k) => chance(i, seed + k); const d0 = -180 + 360 * (i + 0.7 * r(1)) / n; const d = fromFront((90 + d0) * RAD);
      if ((st.fall && d > 62) || (st.open && d < 66) || (st.line === 'receding' && d < 50)) continue;                          // the curtain has its own
      if (st.high && d > 80) continue;
      const side = smooth(46, 72, d); const lean = (st.sweep ?? 0.2) * smooth(120, 20, d) * 30 + (r(2) - 0.5) * (st.wild ? 44 : 18); const wide = (b.fine ? 0.0088 : 0.014) * (0.75 + 0.5 * r(3));
      const u0 = 0.3 + 0.35 * r(4); const past = (st.tips || 0.004) * (0.3 + 0.9 * r(5)) * (d < 65 || d > 100 ? 1 : 0.4); const up = (st.wild ? 0.002 + 0.006 * r(6) : 0.0018 + 0.002 * r(6)) * (st.quiff && d < 50 ? 1.5 : 1) * (1 - 0.6 * side);
      const pts = []; const back = (st.back || 0) * smooth(100, 60, d);
      for (let k = 0; k <= seg; k++) {
        const t = k / seg; const a = (90 + d0 + lean * t * t + (st.curl ? 9 * Math.sin(t * 7 + r(9) * 6) : 0)) * RAD; const w = back ? 1 - t : t; const u = back ? lerp(0.12, 0.99, w) : lerp(u0, 1, w); const q = place(a, Math.min(0.97, u), 0);          // combed back: from the hairline to the crown
        const curl = st.curl ? 0.006 * Math.sin(t * 8 + r(7) * 6) : 0; const y = q.y - (k === seg && !back ? past : 0); const down = back ? 0 : 0.8 * smooth(0.5, 1, t) * Math.max(side, st.wild ? 0.45 : 0.6);
        pts.push({ p: h.at(a, y, q.off * (1 - down) + (up * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.8 + (k ? 0.0016 : -0.0022) + curl) * (1 - 0.5 * down) * (k < seg ? 1 : 0) - (k < seg ? 0 : q.off * (1 - down) + 0.0045), false), w: wide * Math.sin(Math.PI * Math.min(0.999, 0.2 + 0.8 * t)) ** 0.7, a, sink: Math.min(0.012, (k < seg - 1 ? 0.005 : 0.0075) + up + Math.max(0, curl)) });
      }
      lock(b, h, pts, solid, () => HEAD, 0.8 + 0.3 * r(8), i * 0.013);
    }
  }
  if (st.fall) curtain(b, h, st, solid, noise, seed);
  if (st.bun) {
    const y = st.high ? 0.175 : 0.085; const z = st.high ? 0.06 : 0.118; const r = st.bun * h.k;
    if (!(st.high && cover !== null)) { ball(b, h.place(0, y, z), [r * 1.1, r, r * 0.85], solid, HEAD, b.fine ? 14 : 9, b.fine ? 9 : 6, 1); if (!b.low) ball(b, h.place(0.004, y + st.bun * 0.35, z + st.bun * 0.3), [r * 0.7, r * 0.5, r * 0.62], solid, HEAD, b.fine ? 12 : 7, 5, 1); }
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
      const row = Array.from({ length: m }, (_, k) => { const a = k / m * TAU; const g = 1 + 0.14 * Math.sin(a * 3 + (st.braid ? t * 22 : t * 2)); return b.vertex(h.place(Math.cos(a) * r * 1.15 * g, y, z - Math.sin(a) * r * g), solid, w, a * 0.02, t * st.tail, 0.85 + 0.15 * Math.sin(a * 3)); });
      if (prev) b.strip(row, prev); else b.cap(row, h.place(0, y + 0.006, z - 0.01), solid, w);
      prev = row;
    }
    b.cap([...prev].reverse(), h.place(0, 0.1 - st.tail - 0.026, 0.13), base, [B.head, 0.4, B.neck, 0.25, B.chest, 0.35], true);
  }
}

/** A lock of hair: a strip with a raised middle along `pts` = `[{ p, w }]`, its last point a tip, or with `blunt` an end 4 mm wide: a tip that hangs free would fall under a pixel and flicker. */
function lock(b, h, pts, mat, weights, shade, u0, blunt = false) {
  b.crease();
  const rows = []; let v = 0; const n = pts.length - 1; const c = [h.o[0], h.o[1] + 0.09 * h.k, h.o[2]];
  for (let i = 0; i <= n; i++) {
    const { p, w } = pts[i]; const q = pts[Math.min(n, i + 1)].p; const o = pts[Math.max(0, i - 1)].p; const wt = weights(i / n);
    let t = [q[0] - o[0], q[1] - o[1], q[2] - o[2]]; const l = Math.hypot(...t) || 1; t = t.map((x) => x / l);
    let e = [p[0] - c[0], (p[1] - c[1]) * 0.4, p[2] - c[2]]; const m = Math.hypot(...e) || 1; e = e.map((x) => x / m);
    let s = [t[1] * e[2] - t[2] * e[1], t[2] * e[0] - t[0] * e[2], t[0] * e[1] - t[1] * e[0]]; const k = Math.hypot(...s) || 1; s = s.map((x) => x / k * w * h.k);
    if (i) v += Math.hypot(p[0] - pts[i - 1].p[0], p[1] - pts[i - 1].p[1], p[2] - pts[i - 1].p[2]);
    if (i === n && !blunt) { rows.push([b.vertex(p, mat, wt, u0, v, shade * 1.05)]); break; }
    const at = (g, up) => [p[0] + s[0] * g + e[0] * up, p[1] + s[1] * g + e[1] * up, p[2] + s[2] * g + e[2] * up];
    if (i === n) { const g = 0.0019 * h.k / Math.max(1e-6, w * h.k); rows.push([b.vertex(at(-g, 0), mat, wt, u0 - 0.0019, v, shade * 0.9), b.vertex(at(g, 0), mat, wt, u0 + 0.0019, v, shade * 0.9)]); break; }
    const sink = -(pts[i].sink ?? 0.004) * h.k; rows.push([b.vertex(at(-1, sink), mat, wt, u0 - w, v, shade * 0.72), b.vertex(at(0, 0.0012), mat, wt, u0, v, shade), b.vertex(at(1, sink), mat, wt, u0 + w, v, shade * 0.72)]);
  }
  for (let i = 0; i < n; i++) { const a = rows[i]; const d = rows[i + 1]; if (d.length === 1) { b.tri(a[0], a[1], d[0]); b.tri(a[1], a[2], d[0]); } else if (d.length === 2) { b.tri(a[0], a[1], d[0]); b.tri(a[1], d[1], d[0]); b.tri(a[1], a[2], d[1]); } else { b.quad(d[0], a[0], a[1], d[1]); b.quad(d[1], a[1], a[2], d[2]); } }
}

/** Long hair below the hairline, behind the ears and round the neck. */
function curtain(b, h, st, mat, noise, seed) {
  const n = b.low ? 8 : b.fine ? 24 : 14; const rows = b.low ? 3 : b.fine ? 10 : 5;
  const spot = (g, t, extra = 0) => {                          // g: 0 at the left temple, over the back to 1 at the right one
    const a = (166 + g * 208) * RAD; const s = -Math.sin(a);   // s: 1 at the back
    const y = lerp(0.062, st.fall - 0.012 * Math.cos((g - 0.5) * 6), t);
    const [w, , bk] = h.radii(Math.max(0.0, y));
    const o = st.thick * lerp(0.62, 1, smooth(0, 0.3, t)) + st.flare * t + noise(a, t * 2) + extra + (st.wave || 0) * t * Math.sin(t * 11 + a * 2);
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
  if (b.low) {                                                  // a coarse inside, seen past the jaw, and a thickness for the two edges in front: a sheet seen along its edge breaks up into dots
    b.crease(); for (const r of [0, 1, rows]) { const row = Array.from({ length: n + 1 }, (_, i) => { const { p, wt } = spot(i / n, r / rows); return b.vertex(h.place(p[0] * 0.92, p[1], p[2] * 0.93), mat, wt, i * 0.012, r * 0.03, 0.42); }); if (prevIn) b.strip(prevIn, row, false); prevIn = row; }
    for (const i of [0, n]) { b.crease(); const inn = out.map((_, r) => { const { p, wt } = spot(i / n, r / rows); return b.vertex(h.place(p[0] * 0.92, p[1], p[2] * 0.93), mat, wt, 0.012, r * 0.03, 0.55); }); const edge = out.map((row) => b.again(row[i], null, 0.8)); if (i) b.strip(inn, edge, false); else b.strip(edge, inn, false); }
    return;
  }
  b.crease();
  let was = null;
  for (let r = 0; r <= rows; r++) {                             // the inside, seen past the jaw; it begins higher up, inside the cap, which stands off the temple
    const row = Array.from({ length: n + 1 }, (_, i) => { const { p, wt } = spot(i / n, r / rows); return b.vertex(h.place(p[0] * (r ? 0.86 : 0.97), p[1] + (r === rows ? 0.004 : r ? 0 : 0.034), p[2] * (r ? 0.86 : 0.97)), mat, wt, i * 0.012, r * 0.03, 0.4); });
    if (prevIn) b.strip(prevIn, row, false);
    prevIn = row;
    if (r === rows) b.strip(row, out[r], false);
    if (was) { const o0 = out[r - 1]; const o1 = out[r]; b.quad(was[0], row[0], o1[0], o0[0]); b.quad(row[n], was[n], o0[n], o1[n]); }
    was = row;
  }
  const count = b.fine ? st.locks * 2 : st.locks - 2; const seg = b.fine ? 7 : 3;
  for (let i = 0; i < count; i++) {
    const r = (k) => chance(i + 50, seed + k); const g = 0.03 + 0.94 * clamp((i + r(1)) / count); const drift = (r(2) - 0.5) * 0.05; const len = 1 + (st.tips || 0.01) / 0.2 * (0.3 + r(3)); const from = i % 3 ? 0.35 * r(4) : 0; const pts = [];
    for (let k = 0; k <= seg; k++) { const t = lerp(from, len, k / seg); const q = spot(clamp(g + drift * t), t, k ? 0.0035 : -0.004);              // it comes out of the hair, not from its surface
      pts.push({ p: h.place(...q.p), w: (b.fine ? 0.0085 : 0.012) * (0.7 + 0.6 * r(5)) * Math.sin(Math.PI * Math.min(0.999, 0.1 + 0.9 * k / seg)) ** 0.7, wt: q.wt, sink: 0.0085 }); }
    lock(b, h, pts, mat, (t) => pts[Math.round(t * seg)].wt, 0.82 + 0.3 * r(6), i * 0.017, true);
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
  const { kind, color } = person.beard; const mat = { color, rough: 0.7, layer: 'hair', tint: mixHex(person.skin, color, 0.3), hang: 1 }; const long = person.beard.long || 1;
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
        const x = (p[0] - h.o[0]) / h.k; row.push(b.vertex(p, mat, jawWeights(x, y), a * 0.09, t * 0.05, 0.92 - 0.25 * t, Math.max(r === 0 ? 1 : r === 1 ? 0.3 : 0, kind === 'full' ? smooth(58, span, ad) * 0.8 : smooth(0.6, 1, ad / span))));
      }
      rows.push(row);
    }
    for (let r = 0; r < m; r++) b.strip(rows[r + 1], rows[r], false);
  }
  if (kind === 'full' || kind === 'goatee' || kind === 'moustache') {
    const big = kind === 'moustache' ? 1.3 : 1; const y = 0.0205;
    const X = (b.fine ? [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1] : [-1, -0.6, -0.25, 0, 0.25, 0.6, 1]).map((t) => -t * 0.0265 * big); const fall = kind === 'moustache' ? 0.3 : 0.42;
    ribbons(b, h, [
      { pts: X.map((x) => [x, y + 0.004 - Math.abs(x) * 0.3]), mat, off: 0.0006, shade: 0.9, thin: 0.9 },
      { pts: X.map((x) => [x, y + 0.0002 - Math.abs(x) * 0.36]), mat, off: 0.0042, thin: 0.12 },
      { pts: X.map((x) => [x, y - 0.0038 * big - Math.abs(x) * fall]), mat, off: 0.003, shade: 0.75, thin: 0.55 },
    ]);
  }
}

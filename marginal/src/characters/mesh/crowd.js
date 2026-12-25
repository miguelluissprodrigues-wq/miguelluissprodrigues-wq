/**
 * The reduced figures for middle and far distances. One geometry serves everybody: its vertices refer to
 * colours and lengths that the shader reads per person from the pose texture. Three-free.
 *
 * Vertex attribute `aSel` = colour below, colour above, index of the threshold, value: the fragment shows the
 * first colour while value < threshold. `aBit`: part that is drawn only when the bit is set in the person's
 * flags (0: always), how much the figure's girth moves the vertex, and how much light reaches it. `aBone` = two bones, weights.
 */
import { B, REFERENCE, buildSkeleton, rotate } from '../skeleton.js';
import { Frame } from './body.js';
import { gauss, linear, mixHex, smooth } from './builder.js';

/** Texels of a row of the pose texture: 24 matrices of 3, then `LOOK` colours with a number in w each, then wounds: place on the reference body, radius. */
export const CROWD_BONES = 24;                                // the joints, and the prop as number 23
export const LOOK = { skin: 0, hair: 1, top: 2, sleeve: 3, bottom: 4, shoes: 5, hat: 6, extra: 7 };
export const CROWD_WOUNDS = 2;
export const POSE_WIDTH = CROWD_BONES * 3 + 8 + CROWD_WOUNDS;
/** Numbers in w of the look texels. */
export const PARAM = { sleeve: 0, leg: 1, hem: 2, neck: 3, skirt: 4, girth: 5, flags: 6, fade: 7 };
export const BIT = { hair: 1, long: 2, cap: 3, brim: 4, helmet: 5, skirt: 6, prop: 7, pack: 8, apron: 9, tail: 10, front: 11 };
const PROP = 23; const ALWAYS = 7;                             // threshold 7 (fade) is never reached: one colour

/** @param {boolean} far the simplest version @returns arrays for a BufferGeometry */
export function buildCrowdGeometry(far) {
  const skel = buildSkeleton(REFERENCE);
  const frame = new Frame({ female: false, shape: { girth: 1, belly: 0.06, bust: 0.12, muscle: 0.25, waist: 0.96 } }, skel);   // the same body as near by, in its clothes
  const pos = []; const nor = []; const sel = []; const bit = []; const bone = []; const wei = []; const idx = [];
  const add = (p, n, s, bt, g, b0, b1, w1) => { pos.push(...p); nor.push(...n); sel.push(...s); bit.push(bt, g, shadeAt(p, bt)); bone.push(b0, b1); wei.push(1 - w1, w1); return pos.length / 3 - 1; };
  /** Corners that see little of the sky, and on the head what is left of a face. */
  const shadeAt = ([x, y, z], bt) => {
    if (far || bt) return 1;
    const ax = Math.abs(x); let k = 1 - 0.4 * gauss(y - 1.31, 0.05) * smooth(0.11, 0.15, ax) * smooth(0.24, 0.17, ax) - 0.35 * gauss(y - 0.82, 0.07) * smooth(0.06, 0.015, ax) - 0.35 * gauss(y - 1.52, 0.022) * smooth(0.02, -0.03, z);
    if (y > 1.55 && z < -0.06) k -= 0.42 * gauss(y - 1.634, 0.013) * smooth(0.004, 0.02, ax) + 0.3 * gauss(y - 1.572, 0.008) * gauss(ax, 0.03);
    return k;
  };
  /** Rings: `[centre, axisX, axisZ, rx, rz, sel, bone0, bone1, w1]`. */
  const loft = (rings, cols, { bt = 0, girth = 1, capTop = true, capLow = true, turn = 0 } = {}) => {
    let prev = null;
    rings.forEach(([c, ax, az, rx, rz, s, b0, b1 = b0, w1 = 0], r) => {
      const row = [];
      for (let i = 0; i < cols; i++) {
        const a = turn + i / cols * 2 * Math.PI; const x = Math.cos(a); const z = -Math.sin(a);
        const n = [0, 1, 2].map((j) => ax[j] * x + az[j] * z);
        if (r === 0) n[1] -= 0.4; if (r === rings.length - 1) n[1] += 0.4;
        const l = Math.hypot(...n);
        row.push(add([0, 1, 2].map((j) => c[j] + ax[j] * x * rx + az[j] * z * rz), n.map((v) => v / l), s, bt, girth, b0, b1, w1));
      }
      if (prev) for (let i = 0; i < cols; i++) { const j = (i + 1) % cols; idx.push(prev[i], prev[j], row[j], prev[i], row[j], row[i]); }
      if (r === 0 && capLow) for (let i = 1; i < cols - 1; i++) idx.push(row[0], row[i + 1], row[i]);
      if (r === rings.length - 1 && capTop) for (let i = 1; i < cols - 1; i++) idx.push(row[0], row[i], row[i + 1]);
      prev = row;
    });
  };
  /** Rings through the points of a function of the angle: `[point(angle), sel, bone0, bone1, w1]`. */
  const skin = (rings, cols, girth, flip = false) => {
    let prev = null;
    rings.forEach(([at, s, b0, b1 = b0, w1 = 0], r) => {
      const row = [];
      for (let i = 0; i < cols; i++) {
        const a = i / cols * 2 * Math.PI; const p = at(a); const q = at(a + 0.12); const o = at(a - 0.12); const up = rings[Math.min(rings.length - 1, r + 1)][0](a); const lo = rings[Math.max(0, r - 1)][0](a);
        const u = [0, 1, 2].map((j) => q[j] - o[j]); const v = [0, 1, 2].map((j) => up[j] - lo[j]); const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = (flip ? -1 : 1) * (Math.hypot(...m) || 1);
        row.push(add(p, m.map((x) => x / l), s, 0, girth, b0, b1, w1));
      }
      if (prev) for (let i = 0; i < cols; i++) { const j = (i + 1) % cols; if (flip) idx.push(prev[i], row[j], prev[j], prev[i], row[i], row[j]); else idx.push(prev[i], prev[j], row[j], prev[i], row[j], row[i]); }
      prev = row;
    });
  };
  const X = [1, 0, 0]; const Z = [0, 0, 1];
  const one = (c) => [c, c, ALWAYS, -9];
  const L = LOOK; const P = PARAM;
  const n = far ? 5 : 8;

  // trunk: bottom below the hem, top above it; skin above the neckline
  const low = (h) => [L.bottom, L.top, P.hem, h]; const up = (h) => [L.top, L.skin, P.neck, h];
  const T = far
    ? [[0.86, 0.15, 0.1, low, B.hips], [1.1, 0.135, 0.09, low, B.spine], [1.1, 0.135, 0.09, up, B.spine], [1.4, 0.17, 0.105, up, B.chest], [1.5, 0.06, 0.055, up, B.chest]]
    : [[0.855, 0.13, 0.09, low, B.hips], [0.92, 0.168, 0.112, low, B.hips], [1.04, 0.146, 0.095, low, B.hips, B.spine, 0.6], [1.13, 0.142, 0.092, low, B.spine], [1.13, 0.142, 0.092, up, B.spine],
      [1.3, 0.17, 0.112, up, B.chest], [1.39, 0.172, 0.103, up, B.chest], [1.445, 0.13, 0.08, up, B.chest], [1.485, 0.064, 0.058, up, B.chest, B.neck, 0.6], [1.56, 0.052, 0.053, up, B.neck, B.head, 0.5]];
  if (far) loft(T.map(([h, rx, rz, s, ...w]) => [[0, h, 0.005], X, Z, rx, rz, s(h), ...w]), n, { capTop: far });
  else skin(T.map(([h, , , s, ...w]) => [(a) => frame.trunk(h, a, h > 1.46 ? 0.003 : 0.013, 0.55), s(h), ...w]), 9, 1);

  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    // arm along its bind direction
    const a = B['arm' + S]; const o = [skel.bindP[a * 3], skel.bindP[a * 3 + 1], skel.bindP[a * 3 + 2]];
    const d = rotate(skel.bindQ, a * 4, 0, -1, 0, [0, 0, 0]); const u = rotate(skel.bindQ, a * 4, 1, 0, 0, [0, 0, 0]);
    const at = (t) => o.map((v, j) => v + d[j] * t);
    const arm = (t) => [L.sleeve, L.skin, P.sleeve, t];
    const A = far
      ? [[0.55, 0.03, 0.035, B['hand' + S]], [0.275, 0.045, 0.045, B['fore' + S], B['arm' + S], 0.5], [0, 0.062, 0.06, B['arm' + S]]]
      : [[0.7, 0.014, 0.032, B['fing' + S]], [0.61, 0.018, 0.043, B['hand' + S]], [0.52, 0.025, 0.03, B['hand' + S], B['fore' + S], 0.5]];
    if (far) loft(A.map(([t, rx, rz, ...w]) => [at(t), u, Z, rx, rz, arm(t), ...w]), 3, { girth: 0.45 });
    else {
      loft(A.map(([t, rx, rz, ...w]) => [at(t), u, Z, rx, rz, arm(t), ...w]), 5, { girth: 0.2, capTop: false });
      skin([[0.52, 0, B['hand' + S], B['fore' + S], 0.5], [0.36, 0.006, B['fore' + S]], [0.275, 0.007, B['fore' + S], B['arm' + S], 0.5], [0.18, 0.008, B['arm' + S]], [0.08, 0.009, B['arm' + S]], [0.015, 0.008, B['arm' + S], B['clav' + S], 0.4], [-0.02, -0.012, B['clav' + S], B['arm' + S], 0.4]]
        .map(([t, off, ...w]) => [(a) => frame.arm3(s, t, a, off), arm(t), ...w]), 5, 0.45, s < 0);
    }
    // leg; the value runs downwards
    const x = s * 0.09; const leg = (h) => [L.bottom, L.skin, P.leg, 1 - h];
    const t = B['thigh' + S]; const k = B['shin' + S]; const f = B['foot' + S];
    const G = far && [[0.06, 0.045, 0.05, 0, k], [0.49, 0.06, 0.062, 0, k, t, 0.5], [0.9, 0.09, 0.1, 0, t]];
    if (far) loft(G.map(([h, rx, rz, z, ...w]) => [[x, h, z], X, Z, rx, rz, leg(h), ...w]), 3, { girth: 0.5, capTop: false });
    else skin([[0.05, k, f, 0.4], [0.3, k], [0.49, k, t, 0.5], [0.62, t], [0.76, t], [0.9, t, B.hips, 0.45]].map(([h, ...w]) => [(a) => frame.leg3(s, h, a, 0.009, h < 0.45 ? 0.062 : 0), leg(h), ...w]), 6, 0.5);
    // foot: lofted along z, so its axes lie in x and y
    const F = far ? [[0.055, 0.035, 0.035, f], [-0.2, 0.035, 0.022, f]] : [[0.066, 0.026, 0.03, f], [0.03, 0.037, 0.05, f], [-0.09, 0.044, 0.034, f], [-0.15, 0.045, 0.026, f, B['toe' + S], 0.8], [-0.2, 0.03, 0.02, f, B['toe' + S], 1]];
    loft(F.map(([z, rx, ry, ...w]) => [[x, ry, z], X, [0, -1, 0], rx, ry, one(L.shoes), ...w]), far ? 3 : 5, { girth: 0, capLow: !far });
  }
  // head
  const hy = 1.56; const H = B.head;
  const sph = (rings, c, r, cs, bt, from = -1, to = 1, m = 1) => loft(Array.from({ length: rings }, (_, i) => { const v = from + (to - from) * i / (rings - 1); const e = Math.asin(Math.max(-1, Math.min(1, v * 0.985))); return [[c[0], hy + c[1] + Math.sin(e) * r[1], c[2]], X, Z, r[0] * Math.cos(e) * m, r[2] * Math.cos(e) * m, cs, H]; }), far ? 4 : 7, { bt, girth: 0 });
  sph(far ? 4 : 6, [0, 0.07, -0.004], [0.074, 0.122, 0.094], one(L.skin), 0);
  if (!far) loft([[[0, hy + 0.03, -0.094], X, Z, 0.011, 0.012, one(L.skin), H], [[0, hy + 0.04, -0.106], X, Z, 0.013, 0.013, one(L.skin), H], [[0, hy + 0.08, -0.094], X, Z, 0.006, 0.006, one(L.skin), H]], 4, { girth: 0 });
  // hair: a cap that is lower at the back
  const hair = (bt, r, tilt, from) => { const start = pos.length / 3; sph(far ? 3 : 4, [0, 0.082, 0.012], r, one(L.hair), bt, from, 1); for (let i = start; i < pos.length / 3; i++) { const j = i * 3; pos[j + 1] -= Math.max(0, 1 - (pos[j + 1] - hy) / 0.16) * (pos[j + 2] + 0.05) * tilt; if (pos[j + 2] < -0.06) pos[j + 1] += 0.03 * Math.max(0, 1 - (pos[j + 1] - hy) / 0.16); } };
  if (far) sph(3, [0, 0.088, 0.008], [0.09, 0.121, 0.106], one(L.hat), 0, 0.05, 1);   // hair or hat, whichever is on top
  else hair(BIT.hair, [0.088, 0.121, 0.103], 0.75, 0.12);
  if (!far) hair(BIT.long, [0.095, 0.122, 0.105], 0.6, 0.1);
  loft([[[0, 1.37, 0.085], X, Z, 0.085, 0.02, one(L.hair), H, B.chest, 0.55], ...(far ? [] : [[[0, 1.5, 0.075], X, Z, 0.098, 0.045, one(L.hair), H, B.chest, 0.25]]), [[0, 1.66, 0.05], X, Z, 0.095, 0.062, one(L.hair), H]], far ? 4 : 7, { bt: BIT.long, girth: 0, capTop: far });
  if (!far) loft([[[0, 1.42, 0.15], X, Z, 0.012, 0.012, one(L.hair), H, B.chest, 0.4], [[0, 1.55, 0.14], X, Z, 0.028, 0.024, one(L.hair), H], [[0, 1.67, 0.1], X, Z, 0.02, 0.02, one(L.hair), H]], 5, { bt: BIT.tail, girth: 0 });
  // headgear
  if (!far) sph(4, [0, 0.105, 0], [0.093, 0.107, 0.112], one(L.hat), BIT.cap, 0, 1);
  if (!far) loft([[[0, hy + 0.098, -0.115], X, Z, 0.066, 0.062, one(L.hat), H], [[0, hy + 0.108, -0.11], X, Z, 0.06, 0.058, one(L.hat), H]], 6, { bt: BIT.cap, girth: 0 });
  if (!far) sph(3, [0, 0.11, 0], [0.095, 0.115, 0.112], one(L.hat), BIT.brim, 0, 0.96);
  loft([[[0, hy + 0.1, 0], X, Z, 0.185, 0.2, one(L.hat), H], [[0, hy + 0.116, 0], X, Z, 0.17, 0.185, one(L.hat), H]], far ? 5 : 8, { bt: BIT.brim, girth: 0 });
  if (!far) sph(5, [0, 0.068, -0.004], [0.122, 0.137, 0.144], one(L.hat), BIT.helmet);
  if (!far) loft([[[0, hy + 0.03, -0.045], X, Z, 0.108, 0.108, one(L.shoes), H], [[0, hy + 0.12, -0.045], X, Z, 0.108, 0.108, one(L.shoes), H]], 9, { bt: BIT.helmet, girth: 0, capTop: false, capLow: false });
  // skirt: the value of the last rings is the share of the way to the hem, applied by the shader
  const sk = (t) => [L.bottom, L.bottom, ALWAYS, t];
  const S = far ? [[1, 0.21, 0.19], [0, 0.145, 0.1]] : [[1, 0.215, 0.195], [0.66, 0.2, 0.17], [0.33, 0.185, 0.14], [0, 0.148, 0.1]];
  const cols = far ? 5 : 8;
  {
    const start = pos.length / 3;
    loft(S.map(([t, rx, rz]) => [[0, 1.05 - 0.5 * t, 0.005], X, Z, rx, rz, sk(t), B.hips, B.hips, 0]), cols, { bt: BIT.skirt, girth: 0.9 });
    for (let i = start; i < pos.length / 3; i++) {             // follows the nearer thigh
      const t = sel[i * 4 + 3]; bone[i * 2 + 1] = pos[i * 3] < 0 ? B.thighL : B.thighR; const w = 0.8 * Math.min(1, t * 1.6) * Math.min(1, 0.45 + Math.abs(pos[i * 3]) * 4); wei[i * 2] = 1 - w; wei[i * 2 + 1] = w;
    }
  }
  if (!far) {
    loft([[[0, 0.5, -0.16], X, Z, 0.16, 0.012, one(L.extra), B.hips, B.hips, 0], [[0, 0.8, -0.14], X, Z, 0.17, 0.012, one(L.extra), B.hips], [[0, 1.06, -0.108], X, Z, 0.14, 0.012, one(L.extra), B.hips]], 6, { bt: BIT.apron, girth: 0.9, capTop: false, capLow: false });
    loft([[[0, 0.96, -0.092], X, Z, 0.045, 0.01, one(L.extra), B.hips], [[0, 1.13, -0.088], X, Z, 0.04, 0.01, one(L.extra), B.spine], [[0, 1.33, -0.108], X, Z, 0.075, 0.01, one(L.extra), B.chest], [[0, 1.45, -0.075], X, Z, 0.045, 0.01, one(L.extra), B.chest]], 4, { bt: BIT.front, girth: 0.9, turn: Math.PI / 4, capTop: false, capLow: false });
    loft([[[0, 1.06, 0.18], X, Z, 0.13, 0.075, one(L.extra), B.chest], [[0, 1.4, 0.18], X, Z, 0.13, 0.075, one(L.extra), B.chest], [[0, 1.47, 0.17], X, Z, 0.09, 0.05, one(L.extra), B.chest]], 6, { bt: BIT.pack, girth: 0 });
  }
  const boxy = [[0, 0.13, 0.125], [0, 0.72, 0.125]];
  loft(boxy.map((c) => [c, X, Z, 0.19, 0.14, one(L.extra), PROP]), 4, { bt: BIT.prop, girth: 0, turn: Math.PI / 4 });
  if (!far) loft([[[0, 0.72, 0], X, Z, 0.09, 0.014, one(L.shoes), PROP], [[0, 0.97, 0], X, Z, 0.08, 0.014, one(L.shoes), PROP]], 4, { bt: BIT.prop, girth: 0 });

  return {
    position: Float32Array.from(pos), normal: Float32Array.from(nor), aSel: Float32Array.from(sel), aBit: Float32Array.from(bit),
    aBone: Float32Array.from(bone), aWeight: Float32Array.from(wei), index: Uint16Array.from(idx), triangles: idx.length / 3,
  };
}

/** Write a person's colours and lengths into `out` (8 texels of 4) at `o`. */
export function crowdLook(p, out, o) {
  const { outfit } = p; const { top, bottom, over, shoes, hat, items } = outfit;
  const dress = bottom.kind === 'dress'; const bare = !dress && (!top || top.kind === 'bare');
  const vest = over && ['hivis', 'gilet', 'plate'].includes(over.kind); const coat = over && !vest && over.kind !== 'tied' ? over : null;
  const extra = items.find((i) => ['trolley', 'backpack'].includes(i.kind));
  const upper = coat || (vest ? over : dress ? bottom : bare ? { color: p.skin } : top);
  const avgOf = (g) => (g.pattern ? mixHex(g.color, g.pattern.color, 0.3) : g.color); const avg = (g) => (g === coat ? g.color : avgOf(g));
  const sleeve = coat ? coat.sleeve ?? 0.985 : bare ? 0 : top?.sleeve ?? { tee: 0.4, polo: 0.4, shirt: 1, blouse: 0.6, knit: 1 }[top?.kind] ?? (dress && !bottom.straps ? bottom.sleeve ?? 0.3 : 0);
  const legEnd = { shorts: bottom.length, trunks: 0.79, trousers: 0, dungarees: 0, leggings: 0.1 }[bottom.kind] ?? Math.min(0.88, bottom.length + 0.04);   // under a skirt the thighs have its colour
  const open = ['bare', 'sandal', 'flipflop'].includes(shoes.kind);
  const front = coat && !outfit.apron && !extra && ['blazer', 'overshirt', 'cardigan'].includes(coat.kind) ? (dress ? avgOf(bottom) : bare ? p.skin : avgOf(top)) : null;
  const masked = items.some((i) => i.kind === 'balaclava');
  const colors = [
    masked ? 0x1B1C1F : p.skin, p.hair.color, avg(upper), coat ? coat.color : dress ? avg(bottom) : bare ? p.skin : avg(top), dress ? avg(bottom) : bottom.pattern ? avg(bottom) : bottom.color,
    open ? p.skin : shoes.color, hat ? hat.color : p.hair.style === 'none' ? p.skin : p.hair.color, outfit.apron ? outfit.apron.color : extra ? extra.color : front ?? 0x808080,
  ];
  let flags = 0; const set = (name) => { flags += 2 ** BIT[name]; };
  const style = p.hair.style; const helmet = hat?.kind === 'helmet';
  if (helmet) set('helmet'); else if (hat?.kind === 'scarf' || ['long', 'wavy', 'fringe', 'bob'].includes(style)) set('long'); else if (style !== 'none') set('hair');
  if (!helmet && ['ponytail', 'braid'].includes(style)) set('tail');
  if (hat && ['cap', 'police', 'flatcap', 'hardhat', 'visor', 'chef', 'tactical', 'beret'].includes(hat.kind)) set('cap');
  if (hat && ['straw', 'bucket'].includes(hat.kind)) set('brim');
  if (dress || bottom.kind === 'skirt') set('skirt');
  if (outfit.apron) set('apron');
  if (front !== null) set('front');
  if (extra) set(extra.kind === 'trolley' ? 'prop' : 'pack');
  const params = [
    sleeve >= 0.95 ? 0.525 : sleeve * 0.52, 1 - legEnd, bare || top?.kind === 'bikini' || top?.tuck || dress ? 1.02 : 0.9, bare ? 0 : dress || top?.kind === 'tank' ? 1.4 : 1.47,
    bottom.length ?? 0.5, (p.shape.girth - 1) * 0.09 + p.shape.belly * 0.012, flags, 1,
  ];
  for (let i = 0; i < 8; i++) { const c = linear(colors[i]); out[o + i * 4] = c[0]; out[o + i * 4 + 1] = c[1]; out[o + i * 4 + 2] = c[2]; out[o + i * 4 + 3] = params[i]; }
}

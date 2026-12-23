/**
 * Dresses a person: turns `person.outfit` into the intervals of `buildBody` and the parts on top.
 * Three-free. `buildPerson` is the one entry point; it returns plain arrays.
 */
import { B } from '../skeleton.js';
import { Builder, PATTERNS, clamp, lerp, mixHex, smooth } from './builder.js';
import { Frame, buildBody, buildFoot, buildHand, shell } from './body.js';
import { HeadShape, ball, buildBeard, buildGlasses, buildHair, buildHat, buildHead, hatCover } from './head.js';

const RAD = Math.PI / 180;
const cloth = (g, extra) => ({
  color: g.color, rough: 0.88, pattern: g.pattern ? PATTERNS[g.pattern.type] : 0, tint: g.pattern ? g.pattern.color : g.color,
  scale: g.pattern ? g.pattern.scale ?? { stripe: 0.05, pinstripe: 0.024, check: 0.06, dots: 0.035, floral: 0.085 }[g.pattern.type] : 0.1, ...extra,
});
const darker = (m, k = 0.25) => ({ ...m, color: mixHex(m.color, 0x0C0C10, k), linear: null, tintLinear: null });
const plain = (color, rough = 0.8) => ({ color, rough });
/** Bump of a neckline: 1 in front, falling off to `w` degrees on either side. */
const frontal = (a, w, p = 2) => { const d = Math.abs(a / RAD - 90) / w; return d >= 1 ? 0 : (1 - d ** p); };
const GREY_BAND = { color: 0xC9CDD0, rough: 0.35, pattern: PATTERNS.reflect, tint: 0xC9CDD0 };

const CUTS = { slim: { off: 0.006, cuff: 0.052 }, regular: { off: 0.009, cuff: 0.068 }, wide: { off: 0.012, cuff: 0.084 } };

/**
 * @param {object} person from `makePerson` @param {object} skel from `buildSkeleton`
 * @param {0|1} [detail] 0: about half the triangles
 * @returns {object} arrays of `Builder.finish`
 */
export function buildPerson(person, skel, detail = 1) {
  const b = new Builder(detail === 0);
  const f = new Frame(person, skel);
  const h = new HeadShape(person, skel);
  const o = person.outfit;
  const skin = { color: person.skin, rough: 0.62 };
  const bottom = o.bottom; const dress = bottom.kind === 'dress' ? bottom : null;
  const top = dress ? { ...dress, kind: 'dressTop' } : o.top || { kind: 'bare' };
  const over = o.over || null;
  const topMat = top.kind === 'bare' ? skin : cloth(top);
  const overMat = over ? cloth(over) : null;
  const botMat = cloth(bottom.kind === 'dungarees' && !bottom.color ? top : bottom);
  const has = (kind) => o.items.find((i) => i.kind === kind);

  // --- the layers of the trunk
  const waist = bottom.high || bottom.kind === 'dungarees' ? 1.06 : bottom.kind === 'trunks' && top.kind === 'bikini' ? 0.955 : bottom.kind === 'shorts' && top.kind === 'bare' ? 0.985 : 1.02;
  const trunk = [];
  const loose = { tee: 0.012, polo: 0.011, shirt: 0.013, blouse: 0.012, knit: 0.013, tank: 0.007, bikini: 0.003, swimsuit: 0.002, dressTop: 0.008 }[top.kind] ?? 0.01;
  const drape = { tee: 0.6, polo: 0.6, shirt: 0.6, blouse: 0.45, knit: 0.7, tank: 0.35, dressTop: 0.12 }[top.kind] ?? 0;
  const bareWaist = ['bare', 'bikini'].includes(top.kind);
  const skirted = ['skirt', 'dress'].includes(bottom.kind);
  const cutB = CUTS[bottom.cut] || CUTS.regular;
  const below = bottom.kind === 'trunks' ? { mat: cloth(bottom), off: 0.003 } : skirted ? { mat: darker(botMat, 0.3), off: 0.002 }
    : { mat: botMat, off: bottom.kind === 'leggings' ? 0.003 : bottom.kind === 'shorts' ? 0.011 : cutB.off };
  const tucked = top.tuck || bottom.kind === 'dungarees' || top.kind === 'swimsuit' || skirted || bottom.high || has('dutybelt');
  const belt = has('belt') || has('dutybelt');
  const coat = over && ['cardigan', 'overshirt', 'blazer'].includes(over.kind) ? over : null;
  const layer = over && !coat && !['tied', 'jacket'].includes(over.kind) ? { mat: overMat, off: loose + 0.009 } : null;   // vests
  const closed = over && over.kind === 'jacket' ? { mat: overMat, off: loose + 0.012 } : null;
  const main = layer || closed || (coat ? { mat: overMat, off: loose + 0.007 } : { mat: topMat, off: loose });
  const bodyDrape = layer || closed ? 0.6 : coat ? 0.5 : drape;

  if (top.kind === 'swimsuit' || dress) {
    trunk.push({ to: 1.0, mat: dress ? darker(topMat, 0.2) : topMat, off: dress ? 0.003 : 0.003 });
  } else if (bareWaist || tucked || over?.kind === 'overall') {
    trunk.push({ to: waist, ...below });
    if (belt && !bareWaist) trunk.push({ to: waist + (has('dutybelt') ? 0.045 : 0.028), mat: has('dutybelt') ? plain(0x141518, 0.5) : plain(belt.color ?? 0x3F2A1E, 0.5), off: below.off + 0.005 });
  } else if (top.kind !== 'tank' || !over) trunk.push({ to: 0.9, ...below });
  else trunk.push({ to: waist, ...below });

  // Bands and neckline
  const collar = ['shirt', 'polo', 'blouse'].includes(top.kind) && !top.high;
  const deep = (depth, w, base = 1.482, p = 2) => (a) => base - depth * frontal(a, w, p) - 0.012 * Math.abs(Math.cos(a)) ** 4;
  const necks = {
    tee: deep(0.028, 80), polo: deep(0.03, 40), shirt: deep(top.open || top.sleeve < 0.7 ? 0.075 : 0.022, 34, 1.49), blouse: deep(0.085, 48), knit: deep(0.0, 60, 1.515), dressTop: deep(0.075, 72, 1.475, 3),
    tank: (a) => 1.478 - 0.115 * frontal(a, 62, 3) - 0.07 * frontal(a + (a < 0 ? 0 : 0) - 180 * RAD, 62, 3),
    swimsuit: (a) => 1.47 - 0.14 * frontal(a, 66, 3) - 0.2 * frontal(a - 180 * RAD, 70, 3),
  };
  const last = { mat: skin, off: 0 }; let neckEdge = null;
  if (top.kind === 'bare' && !coat && !layer && !closed) trunk.push({ mat: skin, off: 0 });
  else if (top.kind === 'bikini' && !coat) {
    trunk.push({ to: 1.215, mat: skin, off: 0 }, { to: 1.287, mat: topMat, off: loose }, { mat: skin, off: 0 });
  } else {
    let edge = necks[top.kind] || necks.tee;
    if (layer) {
      if (over.kind === 'hivis') {
        trunk.push({ to: 1.085, mat: main.mat, off: main.off, drape: bodyDrape }, { to: 1.13, mat: GREY_BAND, off: main.off + 0.002, drape: bodyDrape }, { to: 1.2, mat: main.mat, off: main.off, drape: bodyDrape }, { to: 1.245, mat: GREY_BAND, off: main.off + 0.002, drape: bodyDrape });
      }
      const vee = deep(over.kind === 'overall' ? 0.09 : 0.2, 32, 1.47, 1);
      trunk.push({ mat: main.mat, off: main.off, drape: bodyDrape, edge: vee });
      trunk.push({ mat: topMat, off: loose, edge: (a) => Math.max(vee(a) + 0.003, edge(a)) });
    } else if (closed) {
      if (over.trim !== undefined) trunk.push({ to: 1.235, mat: main.mat, off: main.off, drape: bodyDrape }, { to: 1.262, mat: { ...overMat, color: over.trim, pattern: 0, linear: null }, off: main.off + 0.001, drape: bodyDrape });
      const vee = deep(0.12, 30, 1.51, 1);
      trunk.push({ mat: main.mat, off: main.off, drape: bodyDrape, edge: vee });
      trunk.push({ mat: topMat, off: loose, edge: (a) => Math.max(vee(a) + 0.003, edge(a)) });
    } else if (coat) {
      // The open front is a panel of the shirt laid on the coat between raised edges (`overParts`).
      const low = (a) => Math.min(1.474 - 0.02 * frontal(a, 80), edge(a) - 0.006);
      trunk.push({ mat: main.mat, off: main.off, drape: bodyDrape, edge: low });
      trunk.push({ mat: topMat, off: loose * 0.6, edge });
    } else trunk.push({ mat: topMat, off: loose, drape, edge });
    trunk.push(last);
    neckEdge = edge;
  }

  // --- sleeves
  const sleeve = top.sleeve ?? { tee: 0.4, polo: 0.4, shirt: 1, blouse: 0.6, knit: 1, dressTop: dress?.straps ? 0 : 0.3 }[top.kind] ?? 0;
  const arms = [];
  const jacketSleeve = over && ['blazer', 'jacket', 'cardigan', 'overshirt', 'overall'].includes(over.kind) ? over.sleeve ?? 0.985 : 0;
  if (jacketSleeve) arms.push({ to: Math.min(0.985, jacketSleeve), mat: overMat, off: loose + 0.009, cuff: jacketSleeve > 0.8 ? 0.041 : 0.05 });
  if (sleeve > (arms.length ? arms[0].to + 0.02 : 0)) arms.push({ to: Math.min(0.99, sleeve), mat: topMat, off: loose * 0.8, cuff: sleeve > 0.8 ? 0.034 : sleeve > 0.5 ? 0.045 : 0.06 });
  if (has('gloves')) { if (!arms.length || arms[arms.length - 1].to < 0.9) arms.push({ to: 0.9, mat: skin, off: 0 }); }
  if (!arms.length || arms[arms.length - 1].to < 0.98) arms.push({ to: 1, mat: has('gloves') ? plain(0x1E1F22, 0.7) : skin, off: has('gloves') ? 0.004 : 0 });

  // --- legs
  const legs = [];
  const sock = o.shoes.sock ? plain(o.shoes.sock, 0.95) : null;
  const legEnd = { shorts: bottom.length ?? 0.54, trunks: 0.79, dungarees: 0.045, trousers: 0.045, leggings: 0.1 }[bottom.kind];
  if (bottom.kind === 'shorts') legs.push({ to: legEnd, ...below, cuff: bottom.length > 0.62 ? 0.088 : 0.082, close: true });
  else if (bottom.kind === 'trunks') legs.push({ to: legEnd, ...below });
  else if (bottom.kind === 'leggings') legs.push({ to: legEnd, ...below });
  else if (legEnd) {
    if (o.shoes.tall) legs.push({ to: 0.36, ...below, cuff: 0.07 }, { to: 0.05, mat: plain(o.shoes.color, 0.45), off: 0.017, cuff: 0.06 });
    else if (bottom.bands) legs.push({ to: 0.36, ...below, cuff: cutB.cuff }, { to: 0.315, mat: GREY_BAND, off: below.off + 0.002, cuff: cutB.cuff + 0.002 }, { to: legEnd, ...below, cuff: cutB.cuff, close: true });
    else legs.push({ to: legEnd, ...below, cuff: cutB.cuff, close: true });
  } else legs.push({ to: 0.8, ...below }, { to: Math.min(0.78, bottom.length + 0.05), mat: darker(skin, 0.3), off: -0.012 });
  if (!legEnd || legEnd > 0.09) { if (sock) legs.push({ to: 0.17, mat: skin, off: 0 }, { to: 0.075, mat: sock, off: 0.003 }); else legs.push({ to: 0.075, mat: skin, off: 0 }); }
  buildBody(b, f, { trunk, arms, legs });

  // --- hands, feet, head
  const glove = has('gloves') ? plain(0x1E1F22, 0.7) : skin;
  for (const s of [1, -1]) {
    buildHand(b, f, s, glove);
    buildFoot(b, f, s, { ...o.shoes, mat: plain(o.shoes.color ?? person.skin, o.shoes.kind === 'shoe' ? 0.4 : 0.7), soleMat: plain(o.shoes.sole ?? mixHex(o.shoes.color ?? 0x333333, 0x14110F, 0.7), 0.9) }, sock || skin);
  }
  const hat = o.hat || null; const helmet = hat?.kind === 'helmet';
  if (!helmet) {
    buildHead(b, h, person, { skin, hideEars: hat?.kind === 'scarf' });
    if (hat?.kind !== 'scarf') buildHair(b, h, person, hat ? hatCover(hat) : null);
    if (person.beard && person.beard.kind !== 'stubble') buildBeard(b, h, person);
    if (o.glasses) buildGlasses(b, h, o.glasses);
  }
  if (hat) buildHat(b, h, hat);
  if (person.hair.tip !== undefined) tips(b, person, h);

  // --- hanging clothes
  if (bottom.kind === 'skirt') shell(b, f, { top: 1.03, bottom: bottom.length, mat: botMat, off: 0.008, flare: bottom.flare, drape: 0.1, folds: bottom.flare > 0.02 ? 0.012 : 0, legs: 0.95 });
  if (dress) {
    shell(b, f, { top: 1.09, bottom: dress.length, mat: botMat, off: 0.0095, flare: dress.flare, drape: 0.12, folds: 0.014, legs: 0.95, rows: 9 });
    if (!dress.straps) sash(b, f, darker(botMat, 0.35));
  }
  if (over) overParts(b, f, over, overMat, { loose, topMat, off: main.off, drape: bodyDrape, neck: neckEdge, untucked: !tucked && !skirted, botMat });
  if (collar && over?.kind !== 'hivis' && over?.kind !== 'cardigan') collarOf(b, f, topMat, top, loose);
  if (bottom.kind === 'dungarees') dungarees(b, f, botMat, loose);
  if (top.badge) badge(b, f, over ? 0.024 : 0.016);
  if (top.kind === 'bikini' || top.kind === 'swimsuit') {
    for (const s of [1, -1]) ribbon(b, f, [[1.28, 90 - s * 38, 0.004], [1.36, 90 - s * 44, 0.003], [1.45, 90 - s * 58, 0.003], [1.478, 90 - s * 95, 0.004], [1.44, 90 - s * 128, 0.003], [1.36, 90 - s * 140, 0.003], [1.28, 90 - s * 146, 0.004]], 0.012, topMat);
  }
  if ((top.kind === 'shirt' || top.kind === 'polo') && !closed && !layer) placket(b, f, topMat, top.kind === 'polo' || bottom.kind === 'dungarees' ? 1.36 : tucked ? 1.06 : 0.93, coat ? main.off + 0.004 : loose, coat ? bodyDrape : drape);
  if (o.apron) apron(b, f, o.apron, loose);
  for (const item of o.items) accessory(b, f, h, person, item, { loose: main.off, drape: bodyDrape, skin, topMat });
  // A telephone for the `phone` clip; the animator scales the bone to 0 otherwise.
  if (!has('trolley') && !has('stick')) box(b, [0, 0.1, 0], [0.005, 0.07, 0.035], plain(0x17181B, 0.3), [B.prop, 1]);
  return b.finish();
}

/** Coloured hair ends: recolour the lowest vertices of the hair. */
function tips(b, person, h) {
  const from = h.o[1] + 0.0 * h.k; const low = h.o[1] - 0.075 * h.k;
  const hair = b.c; const base = [];
  const m = { color: person.hair.color }; const t = { color: person.hair.tip };
  const lin = (c) => { const v = []; for (const s of [16, 8, 0]) { const x = ((c >> s) & 255) / 255; v.push(x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); } return v; };
  const A = lin(m.color); const T = lin(t.color);
  for (let i = 0; i < b.p.length / 3; i++) {
    base.length = 0;
    const r = hair[i * 3] / A[0]; const g = hair[i * 3 + 1] / A[1]; const u = hair[i * 3 + 2] / A[2];
    if (Math.abs(r - g) > 0.01 || Math.abs(r - u) > 0.01 || r > 1.4) continue;    // not of the hair colour
    const k = smooth(from + 0.03 * h.k, low, b.p[i * 3 + 1]);
    for (let j = 0; j < 3; j++) hair[i * 3 + j] = lerp(A[j], T[j], k) * r;
  }
}

/** Flat band laid on the trunk along `[height, degrees, distance from the skin]`. */
function ribbon(b, f, path, width, mat, { drape = 0, thick = 0.0025, weights = null } = {}) {
  b.crease();
  // Resample so that the band follows the round body.
  const pts = [];
  for (let i = 0; i < path.length - 1; i++) {
    const n = Math.max(1, Math.round((Math.abs(path[i + 1][1] - path[i][1]) / 16 + Math.abs(path[i + 1][0] - path[i][0]) / 0.09) * (b.low ? 0.6 : 1)));
    for (let k = 0; k < n; k++) pts.push([0, 1, 2].map((j) => lerp(path[i][j], path[i + 1][j], k / n)));
  }
  pts.push(path[path.length - 1]);
  const P = pts.map(([h, d, o]) => f.trunk(h, d * RAD, o, drape));
  const lo = []; const hi = []; const loIn = []; const hiIn = [];
  pts.forEach(([h, d], i) => {
    const a = P[Math.max(0, i - 1)]; const c = P[Math.min(P.length - 1, i + 1)];
    const t = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    // Normal: across the skin at this place.
    const e = 0.02; const q = f.trunk(h, d * RAD + e, pts[i][2], drape); const u = f.trunk(h + e * 0.5, d * RAD, pts[i][2], drape);
    const x = [q[0] - P[i][0], q[1] - P[i][1], q[2] - P[i][2]]; const y = [u[0] - P[i][0], u[1] - P[i][1], u[2] - P[i][2]];
    const n = unit(cross(x, y)); const s = unit(cross(n, t));
    const w = weights || f.trunkWeights(h, f.trunk(h, d * RAD)[0] / f.shoulderX);
    const put = (k, up, sh) => b.vertex([0, 1, 2].map((j) => P[i][j] + s[j] * k * width / 2 + n[j] * up), mat, w, k * width / 2, i * 0.05, sh);
    lo.push(put(-1, thick, 1)); hi.push(put(1, thick, 1)); loIn.push(put(-1, -0.004, 0.6)); hiIn.push(put(1, -0.004, 0.6));
  });
  b.strip(lo, hi, false); if (b.low) return; b.strip(loIn, lo, false); b.strip(hi, hiIn, false);
}
const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Box with one weight set. `turn` about Y. */
function box(b, c, half, mat, w, turn = 0, taper = 1) {
  const cs = Math.cos(turn); const sn = Math.sin(turn);
  const at = (x, y, z) => { const k = y > 0 ? taper : 1; return [c[0] + (x * cs + z * sn) * k, c[1] + y, c[2] + (-x * sn + z * cs) * k]; };
  const [X, Y, Z] = half;
  for (const [n, u, v] of [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]]) {
    b.crease();
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const p = [0, 1, 2].map((k) => (n[k] + u[k] * i + v[k] * j)); return b.vertex(at(p[0] * X, p[1] * Y, p[2] * Z), mat, w, (i * (u[0] ? X : Z)), j * Y, n[1] < 0 ? 0.6 : 1); });
    b.quad(...q);
  }
}

/** Tube along points with a radius each. */
function tube(b, pts, r, mat, w, cols = 6) {
  b.crease();
  let prev = null;
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)]; const c = pts[Math.min(pts.length - 1, i + 1)];
    const t = unit([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const u = unit(cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t)); const v = cross(t, u);
    const R = Array.isArray(r) ? r[i] : r; const W = typeof w === 'function' ? w(i) : w;
    const row = Array.from({ length: cols }, (_, k) => { const g = k / cols * 2 * Math.PI; return b.vertex([0, 1, 2].map((j) => p[j] + (u[j] * Math.cos(g) + v[j] * Math.sin(g)) * R), mat, W); });
    if (prev) b.strip(prev, row); else b.cap([...row].reverse(), p, mat, W);
    prev = row;
  });
  b.cap(prev, pts[pts.length - 1], mat, typeof w === 'function' ? w(pts.length - 1) : w);
}

function sash(b, f, mat) {
  ribbon(b, f, Array.from({ length: 13 }, (_, i) => [1.085, i * 30, 0.014]), 0.03, mat);
}

function collarOf(b, f, mat, top, loose) {
  // From behind round to both sides of the opening.
  const open = top.open || top.kind === 'blouse' ? 30 : 14;
  b.crease();
  const n = 14; const rows = [[1.488, loose * 0.5 + 0.004], [1.503, 0.0115], [1.497, 0.018], [1.463, 0.022]];
  let prev = null;
  for (const [h, off] of rows) {
    const row = Array.from({ length: n + 1 }, (_, i) => {
      const d = 90 + open / 2 + (360 - open) * i / n; const a = d * RAD; const fr = frontal((d > 270 ? d - 360 : d) * RAD, 70);
      const low = h - fr * (h < 1.47 ? 0.028 : 0.02) * 1;
      return b.vertex(f.trunk(low, a, off + fr * 0.004), mat, f.trunkWeights(Math.min(low, 1.47), f.trunk(low, a)[0] / f.shoulderX), a * 0.1, h, h < 1.47 ? 1 : 0.93);
    });
    if (prev) b.strip(row, prev, false);
    prev = row;
  }
  // Inside, seen through the opening
  b.crease();
  const a = Array.from({ length: n + 1 }, (_, i) => { const d = (90 + open / 2 + (360 - open) * i / n) * RAD; return b.vertex(f.trunk(1.5, d, 0.0105), mat, f.trunkWeights(1.47, 0), 0, 0, 0.6); });
  const c = Array.from({ length: n + 1 }, (_, i) => { const d = (90 + open / 2 + (360 - open) * i / n) * RAD; return b.vertex(f.trunk(1.465, d, 0.002), mat, f.trunkWeights(1.47, 0), 0, 0, 0.4); });
  b.strip(a, c, false);
}

function placket(b, f, mat, to, loose, drape) {
  ribbon(b, f, [[1.452, 90, loose + 0.0015], [1.3, 90, loose + 0.0015], [to, 90, loose + 0.0015]], 0.026, darker(mat, 0.1), { drape, thick: 0.002 });
}

function dungarees(b, f, mat, loose) {
  const off = loose + 0.006;
  shell(b, f, { top: 1.33, bottom: 1.03, mat, off, drape: 0.75, span: [38, 142], rows: 4, cols: 24, inside: false, legs: 0 });
  shell(b, f, { top: 1.2, bottom: 1.03, mat, off, drape: 0.75, span: [218, 322], rows: 3, cols: 24, inside: false, legs: 0 });
  for (const s of [1, -1]) {
    ribbon(b, f, [[1.32, 90 - s * 40, off + 0.002], [1.4, 90 - s * 48, off], [1.462, 90 - s * 72, off - 0.002], [1.475, 90 - s * 95, off - 0.002], [1.44, 90 - s * 128, off], [1.3, 90 - s * 150, off + 0.002], [1.18, 90 - s * 165, off + 0.004]], 0.036, darker(mat, 0.15), { drape: 0.6 });
    const p = f.trunk(1.31, (90 - s * 40) * RAD, off + 0.005, 0.7); ball(b, p, [0.011, 0.011, 0.006], plain(0xD8C27A, 0.3), f.trunkWeights(1.31, p[0]), 6, 4);
  }
}

function overParts(b, f, over, mat, { loose, topMat, off: body, drape: hang, neck, untucked, botMat }) {
  const off = loose + 0.012;
  const lining = darker(mat, 0.35);
  switch (over.kind) {
    case 'blazer': case 'overshirt': case 'cardigan': {
      const blazer = over.kind === 'blazer';
      const long = blazer ? 0.8 : 0.84;
      // Degrees from the middle to the front edge, by height.
      const edge = (h) => (blazer ? 4 + 27 * smooth(1.13, 1.33, h) - 9 * smooth(1.36, 1.47, h) + 24 * smooth(1.05, 0.82, h) : 27 - 8 * smooth(1.36, 1.47, h) + 3 * smooth(1.1, 0.85, h));
      const span = (h) => [90 - edge(h), 90 + edge(h)];
      const hem = untucked ? 0.9 : 1.03;
      shell(b, f, { top: 1.468, bottom: hem, mat: topMat, off: body + 0.0025, drape: hang, span, cols: 8, rows: 12, legs: 0, inside: false, notch: (a) => neck(a) - 0.002 });
      if (hem > 0.95) shell(b, f, { top: 1.03, bottom: 0.865, mat: botMat, off: body + 0.002, drape: hang * 0.5, span, cols: 8, rows: 3, legs: 0, inside: false });
      // The skirts of the coat, open in front.
      const open = (h) => [90 + edge(h) - 1, 450 - edge(h) + 1];
      shell(b, f, { top: 1.12, bottom: long, mat, off: body + 0.003, flare: 0.01, drape: hang, span: open, cols: 20, rows: 6, legs: 0.35 });
      const L = darker(mat, 0.14);
      for (const s of [1, -1]) {
        const H = [1.47, 1.42, 1.36, 1.3, 1.24, 1.18, 1.12, 1.06, 1.0, 0.94, 0.88, long + 0.012];
        ribbon(b, f, H.map((h) => [h, 90 - s * (edge(h) + 1.2), body + 0.007 + 0.004 * smooth(0.95, 0.85, h)]), 0.016, mat, { drape: hang, thick: 0.004 });
        const at = (h, extra) => [h, 90 - s * (edge(h) + extra), body + 0.0125];
        if (blazer) lapel(b, f, s, [[1.472, 2, 18], [1.44, 0, 19], [1.395, -1, 24], [1.385, -1, 17], [1.31, -1, 13], [1.23, -1, 5], [1.17, 0, 1]].map(([h, i, w]) => [at(h, i), at(h, w)]), L);
        else if (over.kind === 'overshirt') lapel(b, f, s, [[1.478, 2, 20], [1.45, 0, 23], [1.405, 0, 15]].map(([h, i, w]) => [at(h, i), at(h, w)]), L);
      }
      if (over.kind !== 'cardigan') neckBand(b, f, L, body + 0.004);
      if (blazer) for (const h of [1.13, 1.05]) { const p = f.trunk(h, 84 * RAD, body + 0.014, hang); ball(b, p, [0.008, 0.008, 0.004], plain(0x2A2420, 0.4), f.trunkWeights(h, 0), 6, 4); }
      break;
    }
    case 'jacket': {
      neckBand(b, f, darker(mat, 0.2), off + 0.004, 1.515);
      ribbon(b, f, [[1.37, 88, off + 0.004], [1.2, 88, off + 0.004], [0.98, 88, off + 0.004]], 0.012, plain(0xB9BDC2, 0.3), { drape: 0.6 });
      shell(b, f, { top: 1.02, bottom: 0.9, mat, off: off + 0.003, drape: 0.6, rows: 3, cols: 20, legs: 0.2 });
      ribbon(b, f, Array.from({ length: 13 }, (_, i) => [0.915, i * 30, off + 0.004]), 0.035, lining, { drape: 0.6 });
      break;
    }
    case 'hivis': case 'gilet':
      shell(b, f, { top: 1.1, bottom: 0.885, mat, off: body + 0.002, drape: 0.6, rows: 4, cols: 20, legs: 0.2 });
      if (over.kind === 'hivis') for (const s of [1, -1]) ribbon(b, f, [[1.24, 90 - s * 45, off + 0.002], [1.36, 90 - s * 48, off + 0.001], [1.45, 90 - s * 68, off - 0.001], [1.468, 90 - s * 95, off - 0.002], [1.43, 90 - s * 125, off], [1.24, 90 - s * 135, off + 0.002]], 0.04, GREY_BAND, { drape: 0.6 });
      else for (const h of [1.2, 1.12, 1.04]) { const p = f.trunk(h, 90 * RAD, off + 0.003, 0.6); ball(b, p, [0.007, 0.007, 0.004], plain(0x8A8478, 0.4), f.trunkWeights(h, 0), 6, 4); }
      break;
    case 'overall':
      neckBand(b, f, darker(mat, 0.15), off + 0.002, 1.5);
      ribbon(b, f, [[1.36, 90, off], [1.2, 90, off], [1.03, 90, off]], 0.014, plain(0xB9BDC2, 0.4), { drape: 0.6 });
      break;
    case 'tied': {                                            // boiler suit worn round the hips, sleeves knotted in front
      shell(b, f, { top: 1.05, bottom: 0.9, mat, off: 0.02, flare: 0.012, drape: 0.1, rows: 4, legs: 0.25, folds: 0.01 });
      ribbon(b, f, Array.from({ length: 13 }, (_, i) => [1.02 + 0.006 * Math.sin(i * 2), i * 30, 0.03]), 0.05, darker(mat, 0.12));
      ball(b, f.trunk(1.015, 90 * RAD, 0.034), [0.034, 0.028, 0.02], mat, f.trunkWeights(1.0, 0), 8, 5);
      for (const s of [1, -1]) ribbon(b, f, [[1.01, 90 - s * 4, 0.04], [0.93, 90 - s * 13, 0.045], [0.83, 90 - s * 18, 0.04]], 0.052, mat);
      break;
    }
    default:
  }
}

function lapel(b, f, s, rows, mat) {
  b.crease();
  const inner = []; const outer = [];
  for (const [i, o] of rows) for (const [p, list] of [[i, inner], [o, outer]]) { const q = f.trunk(p[0], p[1] * RAD, p[2], 0.72); list.push(b.vertex(q, mat, f.trunkWeights(p[0], q[0] / f.shoulderX), 0, 0, 1)); }
  if (s > 0) b.strip(inner, outer, false); else b.strip(outer, inner, false);
}

function neckBand(b, f, mat, off, top = 1.505) {
  b.crease();
  const n = 14; let prev = null;
  for (const [h, o] of [[1.47, off + 0.002], [top - 0.008, off * 0.7 + 0.008], [top, off * 0.4 + 0.006], [1.48, 0.004]]) {
    const row = Array.from({ length: n + 1 }, (_, i) => { const d = 116 + 308 * i / n; const y = h - 0.022 * frontal((d > 270 ? d - 360 : d) * RAD, 75); return b.vertex(f.trunk(y, d * RAD, o), mat, f.trunkWeights(Math.min(y, 1.475), f.trunk(y, d * RAD)[0] / f.shoulderX), d * 0.002, h, h === 1.48 ? 0.5 : 1); });
    if (prev) b.strip(prev, row, false);
    prev = row;
  }
}

function badge(b, f, off) {
  b.crease();
  const at = (dx, dy) => { const p = f.trunk(1.335 + dy, (90 + 32 + dx) * RAD, off, 0.6); return b.vertex(p, plain(0xD8C27A, 0.3), f.trunkWeights(1.335, p[0] / f.shoulderX)); };
  const v = [at(-5, 0.016), at(5, 0.016), at(5, -0.006), at(0, -0.02), at(-5, -0.006)];
  for (let i = 1; i < 4; i++) { b.tri(v[0], v[i], v[i + 1]); b.tri(v[0], v[i + 1], v[i]); }
}

function apron(b, f, a, loose) {
  const mat = plain(a.color, 0.9); const trim = plain(a.trim ?? mixHex(a.color, 0x101010, 0.25), 0.9); const off = loose + 0.016;
  shell(b, f, { top: 1.06, bottom: a.length, mat, off, drape: 0.5, span: [8, 172], rows: 7, cols: 24, flare: 0.022, legs: 0.95, folds: 0.006 });
  ribbon(b, f, Array.from({ length: 13 }, (_, i) => [1.055, i * 30, off + 0.003]), 0.032, trim, { drape: 0.5 });
  if (!a.bib) return;
  shell(b, f, { top: 1.36, bottom: 1.05, mat, off, drape: 0.6, span: [46, 134], rows: 5, cols: 28, legs: 0, inside: false });
  for (const s of [1, -1]) ribbon(b, f, [[1.355, 90 - s * 42, off + 0.002], [1.44, 90 - s * 50, off - 0.002], [1.482, 90 - s * 85, off - 0.006], [1.488, 90 - s * 150, off - 0.006], [1.49, 90 - s * 180, off - 0.006]], 0.02, trim, { drape: 0.4 });
}

const handBox = (f, s) => { const h = B[s < 0 ? 'handL' : 'handR']; return { h, p: [f.skel.bindP[h * 3], f.skel.bindP[h * 3 + 1], f.skel.bindP[h * 3 + 2]] }; };
/** Place in the frame of a hand, given in the hanging position: down the arm, outwards, forwards. */
function inHand(f, s, down, out, fwd) {
  const { p } = handBox(f, s); const a = 0.82;
  const d = [s * Math.sin(a), -Math.cos(a)]; const u = [s * Math.cos(a), Math.sin(a)];
  return [p[0] + d[0] * down + u[0] * out, p[1] + d[1] * down + u[1] * out, p[2] - fwd];
}

function accessory(b, f, h, person, item, { loose, drape, skin }) {
  const on = (hh, d, o) => f.trunk(hh, d * RAD, o, drape);
  const W = (hh, d) => f.trunkWeights(hh, f.trunk(hh, d * RAD)[0] / f.shoulderX);
  switch (item.kind) {
    case 'camera': {
      for (const s of [1, -1]) ribbon(b, f, [[1.19, 90 - s * 10, loose + 0.03], [1.3, 90 - s * 26, loose + 0.012], [1.43, 90 - s * 48, loose + 0.004], [1.483, 90 - s * 85, 0.01], [1.49, 90 - s * 150, 0.008], [1.49, 90 - s * 180, 0.008]], 0.015, plain(0x1A1A1C), { drape });
      const c = on(1.165, 90, loose + 0.034); box(b, c, [0.056, 0.036, 0.022], plain(0x1C1C1F, 0.5), W(1.18, 90));
      tube(b, [[c[0], c[1], c[2] - 0.02], [c[0], c[1], c[2] - 0.07]], [0.029, 0.027], plain(0x141416, 0.4), W(1.18, 90), 10);
      box(b, [c[0], c[1] + 0.041, c[2]], [0.02, 0.01, 0.016], plain(0x9A9C9F, 0.4), W(1.18, 90));
      break;
    }
    case 'bag': case 'tote': {
      const tote = item.kind === 'tote'; const mat = plain(item.color, 0.6);
      if (tote) {
        ribbon(b, f, [[1.12, 14, loose + 0.05], [1.3, 26, loose + 0.03], [1.44, 32, loose + 0.012], [1.462, 0, loose + 0.012], [1.44, -30, loose + 0.012], [1.3, -24, loose + 0.03], [1.12, -14, loose + 0.05]], 0.022, mat, { drape });
        const c = on(0.99, 0, loose + 0.075); box(b, c, [0.05, 0.15, 0.17], mat, [B.hips, 0.4, B.spine, 0.6], 0, 0.85);
      } else {
        ribbon(b, f, [[1.02, 4, loose + 0.03], [1.12, 40, loose + 0.012], [1.28, 88, loose + 0.012], [1.42, 128, loose + 0.006], [1.468, 172, loose + 0.004], [1.42, 226, loose + 0.006], [1.25, 285, loose + 0.012], [1.1, 330, loose + 0.012], [1.02, 356, loose + 0.03]], 0.017, darker(mat, 0.2), { drape });
        const c = on(0.955, 2, loose + 0.05); box(b, c, [0.036, 0.075, 0.105], mat, [B.hips, 1], 0, 0.88);
        box(b, [c[0] + 0.004, c[1] + 0.03, c[2]], [0.036, 0.04, 0.1], darker(mat, 0.15), [B.hips, 1], 0, 0.9);
      }
      break;
    }
    case 'briefcase': {
      const mat = plain(item.color === 0xD8CDB4 ? 0x2A2522 : item.color, 0.5); const w = [B.handL, 1];
      // Hangs from the left fist; built along the arm.
      const q = (x, y, z) => inHand(f, -1, y, x, z);
      const face = [];
      for (const x of [-0.045, 0.045]) for (const y of [0.13, 0.41]) for (const z of [-0.2, 0.2]) face.push(q(x, y, z));
      const F = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
      for (const l of F) { b.crease(); const v = l.map((i) => b.vertex(face[i], mat, w)); b.quad(...v); b.crease(); const u = l.map((i) => b.vertex(face[i], mat, w)); b.quad(u[3], u[2], u[1], u[0]); }
      tube(b, [q(0, 0.13, -0.06), q(0, 0.098, -0.05), q(0, 0.098, 0.05), q(0, 0.13, 0.06)], 0.008, darker(mat, 0.3), w, 5);
      break;
    }
    case 'backpack': {
      const mat = plain(item.color, 0.85); const c = on(1.27, 270, loose + 0.075);
      ballBox(b, [c[0], c[1], c[2]], [0.135, 0.21, 0.08], mat, [B.chest, 0.8, B.spine, 0.2]);
      ballBox(b, [c[0], c[1] - 0.08, c[2] + 0.07], [0.1, 0.09, 0.035], darker(mat, 0.14), [B.chest, 0.7, B.spine, 0.3]);
      for (const s of [1, -1]) ribbon(b, f, [[1.41, 270 + s * 26, loose + 0.012], [1.458, 270 + s * 62, loose + 0.008], [1.455, 90 - s * 62, loose + 0.006], [1.36, 90 - s * 47, loose + 0.008], [1.22, 90 - s * 58, loose + 0.012], [1.13, 90 - s * 100, loose + 0.014], [1.13, 270 + s * 30, loose + 0.02]], 0.036, darker(mat, 0.25), { drape });
      break;
    }
    case 'towel': ribbon(b, f, [[1.12, 116, loose + 0.024], [1.28, 120, loose + 0.018], [1.41, 128, loose + 0.012], [1.462, 160, loose + 0.012], [1.462, 200, loose + 0.012], [1.41, 232, loose + 0.012], [1.28, 240, loose + 0.016], [1.08, 244, loose + 0.02]], 0.13, { color: item.color, rough: 1, pattern: PATTERNS.stripe, tint: item.tint, scale: 0.05 }, { drape, thick: 0.007 }); break;
    case 'cloth': {                                           // over the belt at the back right
      ribbon(b, f, [[1.03, 322, loose + 0.014], [0.93, 320, loose + 0.022], [0.87, 320, loose + 0.024]], 0.085, plain(item.color ?? 0xE6E0D2, 1), { thick: 0.005 });
      break;
    }
    case 'belt': { const p = on(1.034, 90, loose * 0.4 + 0.012); if (!(person.outfit.top?.tuck || person.outfit.bottom.high) || (person.outfit.over && person.outfit.over.kind !== 'blazer')) break; box(b, p, [0.02, 0.014, 0.003], plain(0xC9C2AE, 0.3), [B.hips, 0.6, B.spine, 0.4]); break; }
    case 'dutybelt':
      for (const [d, x, y] of [[8, 0.02, 0.06], [172, 0.018, 0.045], [140, 0.014, 0.035], [215, 0.016, 0.04]]) { const p = on(1.03, d, 0.03); box(b, [p[0], p[1] - 0.02, p[2]], [x, y, 0.034], plain(0x141518, 0.5), [B.hips, 0.8, B.spine, 0.2], (90 - d) * RAD); }
      break;
    case 'radio': {
      const p = on(1.37, 52, loose + 0.012); box(b, p, [0.018, 0.032, 0.013], plain(0x17181B, 0.5), W(1.37, 52), -0.5);
      tube(b, [[p[0] + 0.01, p[1] + 0.03, p[2]], [p[0] + 0.01, p[1] + 0.085, p[2] + 0.004]], 0.004, plain(0x17181B), W(1.37, 52), 5);
      break;
    }
    case 'lanyard':
      for (const s of [1, -1]) ribbon(b, f, [[1.2, 90, loose + 0.008], [1.32, 90 - s * 16, loose + 0.004], [1.46, 90 - s * 45, loose + 0.004], [1.49, 90 - s * 90, 0.01]], 0.009, plain(0x24508C), { drape });
      box(b, on(1.17, 90, loose + 0.012), [0.027, 0.036, 0.002], plain(0xEDE9E0, 0.4), W(1.17, 90));
      box(b, on(1.177, 90, loose + 0.0148), [0.018, 0.014, 0.001], plain(0xD8B24A, 0.3), W(1.17, 90));
      break;
    case 'tie': {
      const mat = { ...plain(item.color ?? [0x8E3B34, 0x24508C, 0x2E5A5A, 0x55595F][person.seed % 4], 0.6), pattern: PATTERNS.pinstripe, tint: 0xD8D0C0, scale: 0.02 };
      const o = loose + 0.006;
      ribbon(b, f, [[1.462, 90, o - 0.001], [1.44, 90, o]], 0.034, mat, { drape });
      ribbon(b, f, [[1.445, 90, o], [1.3, 90, o], [1.16, 90, o + 0.001]], 0.048, mat, { drape });
      ribbon(b, f, [[1.16, 90, o + 0.001], [1.06, 90, o + 0.002]], 0.062, mat, { drape });
      break;
    }
    case 'cravat': ball(b, f.trunk(1.462, 90 * RAD, 0.012), [0.03, 0.034, 0.018], { ...plain(0x24508C, 0.6), pattern: PATTERNS.dots, tint: 0xF3EBD2, scale: 0.02 }, W(1.45, 90), 8, 5); break;
    case 'pocket': { const p = on(1.345, 123, loose + 0.024); b.crease(); const m = plain(0xF3EBD2, 0.8); const v = [[-0.017, 0], [0.017, 0], [0.012, 0.02], [0, 0.012], [-0.01, 0.024]].map(([x, y]) => b.vertex([p[0] + x * 0.85, p[1] + y, p[2] - x * 0.5 - 0.002], m, W(1.345, 123))); for (let i = 1; i < 4; i++) { b.tri(v[0], v[i], v[i + 1]); b.tri(v[0], v[i + 1], v[i]); } break; }
    case 'chain': for (const s of [1, -1]) ribbon(b, f, [[1.39, 90, loose + 0.016], [1.44, 90 - s * 26, loose + 0.012], [1.49, 90 - s * 70, 0.012], [1.5, 90 - s * 180, 0.012]], 0.008, plain(0xD8B24A, 0.25)); break;
    case 'watch': case 'earrings':
      if (item.kind === 'watch') {
        b.crease(); let prev = null; const m = plain(item.color ?? 0x2A2A2E, 0.35);
        for (const [d, o] of [[0.482, 0.001], [0.483, 0.005], [0.503, 0.005], [0.504, 0.001]]) { const row = Array.from({ length: 10 }, (_, k) => b.vertex(f.arm3(-1, d, k * Math.PI / 5, o), m, f.armWeights(-1, d))); if (prev) b.strip([...row].reverse(), [...prev].reverse()); prev = row; }
        const p = f.arm3(-1, 0.493, 0, 0.007); ball(b, p, [0.008, 0.018, 0.018], plain(0xC9CDD0, 0.2), f.armWeights(-1, 0.493), 8, 4);
      } else for (const s of [1, -1]) { const [w] = h.radii(0.05); ball(b, h.place(s * (w + 0.009), 0.022, 0.008), [0.006, 0.01, 0.006], plain(item.color ?? 0xE0B84A, 0.2), [B.head, 1], 6, 5); }
      break;
    case 'headphones': {
      const m = plain(item.color ?? 0x1D1D20, 0.5); const pts = Array.from({ length: 9 }, (_, i) => { const a = Math.PI * i / 8; const q = h.at(Math.cos(a) > 0 ? 0 : Math.PI, clamp(0.06 + 0.13 * Math.sin(a), 0, 0.185), 0.02, false); return [Math.cos(a) * 0.092 * h.k, h.o[1] + (0.065 + 0.145 * Math.sin(a) ** 0.8) * h.k, q[2] * 0 + h.o[2] + 0.01]; });
      tube(b, pts, 0.007, m, [B.head, 1], 5);
      for (const s of [1, -1]) { const [w] = h.radii(0.06); ball(b, h.place(s * (w + 0.014), 0.06, 0.01), [0.014, 0.034, 0.03], m, [B.head, 1], 8, 6); }
      break;
    }
    case 'stick': break;                                      // a prop on the ground, see below
    case 'trolley': trolley(b, item); break;
    case 'gloves': break;                                     // colour of the hands
    default: throw new Error('unknown item ' + item.kind);
  }
  if (item.kind === 'stick') { tube(b, [[0, 0, 0], [0, 0.5, 0], [0, 1, 0]], [0.011, 0.011, 0.012], plain(0x5A3B28, 0.5), [B.prop, 1], 6); tube(b, [[0, 1, 0.04], [0, 1.015, 0], [0, 1.0, -0.075]], 0.013, plain(0x5A3B28, 0.5), [B.prop, 1], 6); }
}

function ballBox(b, c, r, mat, w) {
  b.crease();
  const n = 12; let prev = null; const rows = [-1, -0.94, -0.75, 0, 0.6, 0.88, 1];
  for (const y of rows) {
    const k = Math.abs(y) > 0.99 ? 0.72 : Math.abs(y) > 0.9 ? 0.88 : 1;
    const row = Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI; const e = 0.45; const x = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e; const z = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e; return b.vertex([c[0] + x * r[0] * k, c[1] + y * r[1], c[2] - z * r[2] * k], mat, w); });
    if (prev) b.strip(prev, row); else b.cap([...row].reverse(), [c[0], c[1] - r[1], c[2]], mat, w, true, 0.6);
    prev = row;
  }
  b.cap(prev, [c[0], c[1] + r[1], c[2]], mat, w);
}

/** Two-wheeled shopping trolley in the frame of the `prop` bone: axle on the ground, handle along +Y at 1. */
function trolley(b, item) {
  const w = [B.prop, 1]; const metal = plain(0xA9ADB2, 0.35);
  const mat = { ...plain(item.color, 0.9), pattern: PATTERNS.check, tint: item.tint, scale: 0.085 };
  for (const s of [1, -1]) {
    tube(b, [[s * 0.12, 0.09, 0], [s * 0.12, 0.8, 0], [s * 0.07, 0.94, 0]], 0.009, metal, w, 5);
    b.crease();
    const rim = Array.from({ length: 14 }, (_, i) => { const a = i / 14 * 2 * Math.PI; return [Math.cos(a) * 0.085, Math.sin(a) * 0.085]; });
    const out = rim.map(([y, z]) => b.vertex([s * 0.185, 0.085 + y, z], plain(0x1E1F22), w)); const inn = rim.map(([y, z]) => b.vertex([s * 0.155, 0.085 + y, z], plain(0x1E1F22), w));
    if (s > 0) b.strip(inn, out); else b.strip(out, inn);
    b.crease();
    const o2 = rim.map(([y, z]) => b.vertex([s * 0.186, 0.085 + y * 0.97, z * 0.97], plain(0x8A8E93), w)); const i2 = rim.map(([y, z]) => b.vertex([s * 0.154, 0.085 + y * 0.97, z * 0.97], plain(0x55585C), w));
    b.cap(s > 0 ? o2 : [...o2].reverse(), [s * 0.19, 0.085, 0], plain(0xB9BDC2, 0.4), w, true); b.cap(s > 0 ? [...i2].reverse() : i2, [s * 0.15, 0.085, 0], plain(0x55585C), w, true);
  }
  tube(b, [[-0.16, 0.085, 0], [0.16, 0.085, 0]], 0.008, metal, w, 5);
  tube(b, [[-0.08, 0.95, 0], [0.08, 0.95, 0]], 0.015, plain(0x1E1F22), w, 6);
  ballBox(b, [0, 0.42, 0.125], [0.155, 0.29, 0.11], mat, w);
  ballBox(b, [0, 0.735, 0.125], [0.158, 0.03, 0.114], plain(mixHex(item.color, 0x101010, 0.3), 0.9), w);
}

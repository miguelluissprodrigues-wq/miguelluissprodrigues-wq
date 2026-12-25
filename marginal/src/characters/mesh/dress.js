/**
 * Dresses a person: turns `person.outfit` into the garments of `body.js` and the parts on top.
 * Three-free. `buildPerson` is the entry point, `personSteps` the same in pieces; both return plain arrays.
 */
import { B, BIND_ARM } from '../skeleton.js';
import { Builder, LAYERS, PATTERNS, clamp, gauss, lerp, linear, mixHex, smooth } from './builder.js';
import { Frame, HIPS_LOW, legsOf, shell, sleeves, torso } from './body.js';
import { HeadShape, ball, buildBeard, buildFace, buildHair, buildHead, coversEars, hairCover, styleOf } from './head.js';
import { buildGlasses, buildHat, hatCover } from './hats.js';
import { buildFoot, buildHand } from './limbs.js';

const RAD = Math.PI / 180;
/** What a garment is made of when its `fabric` does not say: relief, roughness, folds that hang, creases. */
const FABRICS = {
  jersey: { layer: 'jersey', rough: 0.9, hang: 0.55, crease: 0.62 }, poplin: { layer: 'poplin', rough: 0.82, hang: 0.6, crease: 0.85 }, denim: { layer: 'denim', rough: 0.86, hang: 0.25, crease: 0.85 },
  wool: { layer: 'wool', rough: 0.88, hang: 0.3, crease: 0.42 }, nylon: { layer: 'nylon', rough: 0.52, hang: 0.4, crease: 0.8 }, leather: { layer: 'leather', rough: 0.42, hang: 0.2, crease: 0.75 },
  knit: { layer: 'knit', rough: 0.95, hang: 0.3, crease: 0.4 }, canvas: { layer: 'webbing', rough: 0.9, hang: 0.25, crease: 0.7 }, lycra: { layer: 'nylon', rough: 0.55, hang: 0, crease: 0.12 },
};
const MADE_OF = {
  tee: 'jersey', polo: 'jersey', shirt: 'poplin', blouse: 'poplin', knit: 'knit', tank: 'jersey', bikini: 'lycra', swimsuit: 'lycra', dressTop: 'poplin', blazer: 'wool', cardigan: 'knit', overshirt: 'canvas', jacket: 'nylon',
  gilet: 'wool', hivis: 'nylon', overall: 'canvas', tied: 'canvas', plate: 'canvas', parka: 'nylon', trousers: 'poplin', leggings: 'lycra', shorts: 'poplin', trunks: 'lycra', dungarees: 'nylon', skirt: 'poplin', dress: 'poplin',
};
export const FABRIC_NAMES = Object.keys(FABRICS);
const cloth = (g, extra) => ({
  color: g.color, pattern: g.pattern ? PATTERNS[g.pattern.type] : 0, tint: g.pattern ? g.pattern.color : g.color,
  scale: g.pattern ? g.pattern.scale ?? { stripe: 0.05, pinstripe: 0.024, check: 0.06, dots: 0.035, floral: 0.085 }[g.pattern.type] : 0.1, ...FABRICS[g.fabric || MADE_OF[g.kind] || 'poplin'], ...extra,
});
const like = (m, extra) => ({ ...m, ...extra, packed: null });
const darker = (m, k = 0.25) => like(m, { color: mixHex(m.color, 0x0C0C10, k), tint: mixHex(m.tint ?? m.color, 0x0C0C10, k) });
/** The same cloth where it is stiff and lies smooth: collars, lapels, bands. */
const flat = (m) => like(m, { hang: 0, crease: 0.1 });
const plain = (color, rough = 0.8, layer = null) => ({ color, rough, layer });
const leather = (color, rough = 0.42) => ({ color, rough, layer: 'leather' });
/** Bump of a neckline: 1 in front, falling off to `w` degrees on either side. */
const frontal = (a, w, p = 2) => { const d = Math.abs(a / RAD - 90) / w; return d >= 1 ? 0 : (1 - d ** p); };
/** The same at the back, for angles of −90…270°. */
const behind = (a, w, p) => frontal(a / RAD < 90 ? a + 180 * RAD : a - 180 * RAD, w, p);
const GREY_BAND = { color: 0xC9CDD0, rough: 0.35, pattern: PATTERNS.reflect, tint: 0xC9CDD0 };

const CUTS = { slim: { off: 0.005, cuff: 0.05 }, regular: { off: 0.009, cuff: 0.066 }, wide: { off: 0.013, cuff: 0.082 } };
const OPEN_COATS = ['cardigan', 'overshirt', 'blazer'];

/**
 * @param {object} person from `makePerson` @param {object} skel from `buildSkeleton`
 * @param {0|1|2} [detail] 0: about half the triangles; 2: the player
 * @returns {object} arrays of `Builder.finish`
 */
export function buildPerson(person, skel, detail = 1) {
  const steps = personSteps(person, skel, detail);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** The same in pieces, for a scheduler job. @returns {Generator<void, object>} */
export function* personSteps(person, skel, detail = 1) {
  const b = new Builder(detail);
  const f = new Frame(person, skel);
  const h = new HeadShape(person, skel);
  const o = person.outfit; const has = (kind) => o.items.find((i) => i.kind === kind);
  const skin = { color: person.skin, rough: 0.52, layer: 'skin' };
  const bottom = o.bottom; const dress = bottom.kind === 'dress' ? bottom : null; const skirted = !!dress || bottom.kind === 'skirt';
  const top = dress ? { ...dress, kind: 'dressTop' } : o.top || { kind: 'bare' }; const over = o.over || null;
  const topMat = top.kind === 'bare' ? skin : cloth(top); const overMat = over ? cloth(over) : null;
  const botMat = cloth(bottom.kind === 'dungarees' && !bottom.color ? { ...top, kind: 'dungarees' } : bottom);
  const bareWaist = ['bare', 'bikini'].includes(top.kind); const cutB = CUTS[bottom.cut] || CUTS.regular;
  const duty = has('dutybelt'); const belt = duty || has('belt');
  const tucked = top.tuck || bottom.kind === 'dungarees' || top.kind === 'swimsuit' || skirted || bottom.high || !!duty || over?.kind === 'overall' || over?.kind === 'tied';
  const waist = bottom.high || bottom.kind === 'dungarees' ? 1.06 : bottom.kind === 'trunks' && top.kind === 'bikini' ? 0.955 : bottom.kind === 'shorts' && top.kind === 'bare' ? 0.985 : 1.02;

  const coat = over && OPEN_COATS.includes(over.kind) ? over : null;
  const vest = over && ['gilet', 'hivis'].includes(over.kind) ? over : null; const whole = over?.kind === 'overall' ? over : null; const zipped = over && ['jacket', 'parka'].includes(over.kind) ? over : null;
  const loose = { tee: 0.012, polo: 0.0115, shirt: 0.013, blouse: 0.012, knit: 0.013, tank: 0.006, bikini: 0.003, swimsuit: 0.002, dressTop: 0.007 }[top.kind] ?? 0.01;
  const drape = { tee: 0.66, polo: 0.62, shirt: 0.62, blouse: 0.45, knit: 0.7, tank: 0.35, dressTop: 0.12 }[top.kind] ?? 0;
  const outer = vest ? { mat: overMat, off: loose + 0.008 } : whole ? { mat: overMat, off: loose + 0.007 } : zipped ? { mat: overMat, off: loose + (over.kind === 'parka' ? 0.022 : 0.013) } : null;
  const edge = coat ? openingOf(coat.kind) : null; const coatOff = loose + (coat?.kind === 'cardigan' ? 0.009 : 0.012); const coatDrape = coat?.kind === 'blazer' ? 0.42 : 0.62;
  /** What the parts on top lie on. */
  const main = outer ? { ...outer, drape: whole ? 0.45 : 0.62 } : coat ? { mat: overMat, off: coatOff, drape: coatDrape } : { mat: topMat, off: loose, drape };

  // --- from the hips to the waist, and the legs
  const below = bottom.kind === 'trunks' ? { mat: cloth(bottom), off: 0.003 } : skirted ? { mat: darker(botMat, 0.3), off: 0.002 }
    : { mat: botMat, off: bottom.kind === 'leggings' ? 0.0025 : bottom.kind === 'shorts' ? 0.011 : cutB.off };
  const hangs = { tank: 0.9, knit: 0.9, shirt: 0.86 }[top.kind] ?? 0.876;                    // lower edge of a top that hangs out
  const coatLow = { blazer: 0.79, overshirt: 0.835, cardigan: 0.84 }[coat?.kind];
  /** Lower edge of what hangs over the trousers: they go on 4 cm under it, and are left out above that. */
  const hem = vest ? 0.905 : zipped ? (over.kind === 'parka' ? 0.78 : 0.925) : coat ? coatLow : !tucked && !bareWaist ? hangs : null;
  const covered = hem === null ? null : coat ? (hh, d, lo) => lo > Math.max(0.88, hem + 0.04) && d > Math.max(edge(lo), edge(2 * hh - lo)) + 16 : (hh, d, lo) => lo > hem + 0.04;
  const lower = [{ to: waist, ...below, under: hem !== null && !coat ? hem : 0 }]; const belted = belt && (coat || (tucked && hem === null)) && !skirted;
  if (belted) lower.push({ to: waist + (duty ? 0.045 : 0.032), mat: duty ? plain(0x141518, 0.55, 'webbing') : leather(belt.color ?? 0x3F2A1E), off: below.off + (duty ? 0.008 : 0.0045) });
  const seat = yield* torso(b, f, { parts: lower, end: lower[lower.length - 1].to, hidden: skirted ? () => true : covered });
  seat.bottom.mat = below.mat;
  const legs = [];
  const sock = o.shoes.sock ? plain(o.shoes.sock, 0.95, 'knit') : null;
  const legEnd = { shorts: bottom.length ?? 0.54, trunks: 0.79, dungarees: 0.034, trousers: 0.034, leggings: 0.1 }[bottom.kind]; const suit = bottom.kind === 'trousers' && botMat.layer === 'wool';
  if (bottom.kind === 'shorts') legs.push({ to: legEnd, ...below, cuff: bottom.length > 0.62 ? 0.09 : 0.084, close: true });
  else if (bottom.kind === 'trunks' || bottom.kind === 'leggings') legs.push({ to: legEnd, ...below });
  else if (legEnd) {
    if (o.shoes.tall) legs.push({ to: 0.36, ...below, cuff: 0.07 }, { to: 0.05, mat: leather(o.shoes.color), off: 0.017, cuff: 0.058 });
    else if (bottom.bands) legs.push({ to: 0.36, ...below, cuff: cutB.cuff }, { to: 0.315, mat: GREY_BAND, off: below.off + 0.001, cuff: cutB.cuff + 0.001 }, { to: legEnd, ...below, cuff: cutB.cuff, close: true });
    else legs.push({ to: legEnd, ...below, cuff: cutB.cuff, close: true });
  } else legs.push({ to: Math.min(0.78, bottom.length + 0.05), mat: darker(skin, 0.3), off: -0.012, plain: true });
  if (!legEnd || legEnd > 0.09) { if (sock) legs.push({ to: 0.17, mat: skin, off: 0 }, { to: 0.075, mat: sock, off: 0.003 }); else legs.push({ to: 0.075, mat: skin, off: 0 }); }
  yield;
  legsOf(b, f, seat.bottom, legs, { front: suit });
  yield;

  // --- from the waist to the neck
  const collar = ['shirt', 'polo', 'blouse'].includes(top.kind) && !top.high;
  const deep = (depth, w, base = 1.484, p = 2) => (a) => base - depth * frontal(a, w, p) - 0.012 * Math.abs(Math.cos(a)) ** 4;
  const openNeck = top.open || (top.sleeve < 0.7 && !has('tie'));
  const necks = {
    tee: deep(0.038, 58, 1.497, 1.7), polo: deep(0.042, 45, 1.484, 1.15), shirt: deep(openNeck ? 0.08 : 0.022, 45, 1.49, 1.1), blouse: deep(0.095, 60, 1.484, 1.1), knit: deep(0.0, 60, top.high ? 1.522 : 1.5), dressTop: deep(0.075, 72, 1.475, 3),
    tank: (a) => 1.478 - 0.115 * frontal(a, 62, 3) - 0.07 * behind(a, 62, 3),
  };
  const wrap = (fn) => (a) => { const d = ((a / RAD) % 360 + 360) % 360; return fn((d > 270 ? d - 360 : d) * RAD); };
  const neck = wrap(necks[top.kind] || necks.tee); const bareNeck = { mat: skin, off: 0 };
  const vee = outer ? wrap(vest ? deep(0.2, 32, 1.47, 1) : zipped ? deep(over.kind === 'parka' ? 0.03 : 0.1, 30, 1.51, 1) : deep(0.09, 32, 1.47, 1)) : null;     // front of what is worn over the top
  const upper = []; let from = tucked || bareWaist ? lower[lower.length - 1].to - 0.012 : dress ? 1.0 : 0.905; let tail = null;
  if (tucked && !dress && !coat && !outer) f.tuck = from;
  if (top.kind === 'bare' && !outer && !coat) upper.push(bareNeck);
  else if (top.kind === 'bikini' && !coat && !outer) upper.push({ to: 1.215, mat: skin, off: 0 }, { to: 1.287, mat: topMat, off: loose }, bareNeck);
  else if (top.kind === 'swimsuit' && !coat && !outer) upper.push({ to: 1.29, mat: topMat, off: loose }, bareNeck);
  else if (outer) {
    const { mat, off } = outer; const d = main.drape; const chain = (vee) => [{ mat, off, drape: d, edge: vee }, { mat: topMat, off: loose, edge: (a) => Math.max(vee(a) + 0.003, neck(a)) }, bareNeck];
    if (vest) {
      from = hem; tail = { flare: 0.004, legs: 0.25 };
      if (over.kind === 'hivis') upper.push({ to: 1.085, mat, off, drape: d }, { to: 1.13, mat: GREY_BAND, off: off + 0.001, drape: d }, { to: 1.2, mat, off, drape: d }, { to: 1.245, mat: GREY_BAND, off: off + 0.001, drape: d });
      upper.push(...chain(vee));
    } else if (zipped) {
      const long = over.kind === 'parka'; from = hem; tail = long ? { flare: 0.02, legs: 0.5 } : { flare: -0.004, legs: 0.15 };
      if (!long) upper.push({ to: 0.965, mat: { ...darker(mat, 0.3), layer: 'knit', rough: 0.9 }, off: off - 0.003, drape: d });
      if (over.trim !== undefined && over.trim !== null) { const trim = like(overMat, { color: over.trim, tint: over.trim, pattern: over.bands ? PATTERNS.reflect : 0 }); upper.push({ to: 1.235, mat, off, drape: d }, { to: over.bands ? 1.275 : 1.262, mat: trim, off: off + 0.0006, drape: d }); }
      upper.push(...chain(vee));
    } else upper.push(...chain(vee));
  } else {
    upper.push({ mat: topMat, off: loose, drape, edge: neck, tight: tucked && !dress ? from + 0.05 : 0 }, bareNeck);
    if (!tucked && !coat) { from = hangs; tail = { flare: { knit: 0.006, tank: 0.022 }[top.kind] ?? 0.013, legs: 0.3 }; } else if (coat && !tucked) from = 0.92;
  }
  const hiddenUnder = coat ? (hh, d, lo) => hh < 1.474 && d > Math.max(edge(lo), edge(Math.min(1.47, 2 * hh - lo))) + 16 : null;
  const body = yield* torso(b, f, { parts: upper, from, tail, hidden: hiddenUnder });
  yield;
  let holes = body.holes;
  if (coat) {
    const rim = wrap((a) => 1.477 - 0.018 * frontal(a, 80) - 0.01 * Math.abs(Math.cos(a)) ** 4);
    ({ holes } = yield* torso(b, f, { parts: [{ mat: overMat, off: coatOff, drape: coatDrape, edge: rim }], from: coatLow, open: edge, keys: coat.kind === 'blazer' ? [1.14, 1.01] : [], tail: { flare: 0.012, legs: 0.4 } }));
    yield;
  }

  // --- sleeves
  const sleeve = top.sleeve ?? { tee: 0.4, polo: 0.4, shirt: 1, blouse: 0.6, knit: 1, dressTop: dress?.straps ? 0 : 0.3 }[top.kind] ?? 0;
  const arms = []; const lap = coat || zipped || whole; const gloves = has('gloves'); const wristOpen = !gloves;
  const long = lap ? lap.sleeve ?? 0.985 : 0;
  if (long) arms.push({ to: Math.min(0.985, long), mat: overMat, off: loose + 0.008, cuff: long > 0.8 ? 0.041 : 0.052, gather: zipped ? 0.24 : 0, close: long < 0.95 || wristOpen });
  if (sleeve > (arms.length ? arms[0].to + 0.02 : 0)) arms.push({ to: Math.min(0.99, sleeve), mat: topMat, trunk: loose, off: loose * (arms.length ? 0.5 : 0.8), cuff: sleeve > 0.8 ? 0.034 : sleeve > 0.5 ? 0.044 : 0.059, gather: top.kind === 'knit' && sleeve > 0.8 ? 0.2 : 0, close: true });
  if (gloves && (!arms.length || arms[arms.length - 1].to < 0.9)) arms.push({ to: 0.9, mat: skin, off: 0 });
  const glove = gloves ? leather(gloves.color ?? 0x1E1F22, 0.6) : skin;
  if (!arms.length || arms[arms.length - 1].to < 0.98) arms.push({ to: 1, mat: glove, off: gloves ? 0.004 : 0 });
  sleeves(b, f, holes, arms);
  yield;

  // --- hands, feet, head
  const kind = o.shoes.kind; const tone = o.shoes.color ?? person.skin; const shoeMat = kind === 'sneaker' ? plain(tone, 0.75, 'canvas' in FABRICS ? 'webbing' : null) : leather(tone, kind === 'shoe' ? 0.3 : 0.5);
  for (const s of [1, -1]) {
    buildHand(b, f, s, glove, !gloves, gloves ? 0.004 : 0);
    yield;
    buildFoot(b, f, s, {
      ...o.shoes, mat: shoeMat, soleMat: plain(o.shoes.sole ?? mixHex(o.shoes.color ?? 0x333333, 0x14110F, 0.7), 0.85),
      toe: kind === 'sneaker' && o.shoes.sole ? plain(mixHex(tone, o.shoes.sole, 0.8), 0.6) : null,
      laces: ['sneaker', 'boot', 'shoe'].includes(kind) ? { mat: plain(kind === 'sneaker' ? mixHex(tone, 0xF4F1EA, 0.75) : mixHex(tone, 0x0A0A0A, 0.5), 0.9), tongue: plain(mixHex(tone, 0x101010, kind === 'sneaker' ? 0.12 : 0.3), 0.8) } : null,
    }, sock || skin);
    yield;
  }
  const hat = o.hat || null; const helmet = hat?.kind === 'helmet'; const masked = has('balaclava');
  if (!helmet) {
    const cover = hat ? hatCover(hat) : null; const line = hairCover(styleOf(person));
    const hairy = line && hat?.kind !== 'scarf' ? line : cover !== null && cover > 0 ? () => cover + 0.02 : null;
    const M = { skin, hideEars: hat?.kind === 'scarf' || coversEars(styleOf(person)) || !!masked || hat?.kind === 'tactical', hairy, mouth: !masked, slit: masked ? [0.035, 0.105] : null };
    yield* buildHead(b, h, person, M);
    yield;
    buildFace(b, h, person, M);
    yield;
    if (masked) mask(b, h, leather(masked.color ?? 0x17181B, 0.9));
    else {
      if (hat?.kind !== 'scarf') yield* buildHair(b, h, person, cover);
      if (person.beard && person.beard.kind !== 'stubble') buildBeard(b, h, person);
    }
    if (o.glasses) buildGlasses(b, h, o.glasses);
    yield;
  }
  if (hat) buildHat(b, h, hat);
  if (person.hair.tip !== undefined) tips(b, person, h);

  // --- hanging clothes
  if (bottom.kind === 'skirt') shell(b, f, { top: 1.03, bottom: bottom.length, mat: botMat, off: 0.008, flare: bottom.flare, drape: 0.1, folds: bottom.flare > 0.02 ? 0.016 : 0, legs: 0.95, rows: 7 });
  if (dress) {
    shell(b, f, { top: 1.09, bottom: dress.length, mat: botMat, off: 0.0095, flare: dress.flare, drape: 0.12, folds: 0.018, legs: 0.95, rows: 8 });
    if (!dress.straps) sash(b, f, darker(botMat, 0.35));
  }
  yield;
  if (over) overParts(b, f, over, overMat, { edge, off: main.off, drape: main.drape });
  if (collar && !has('nocollar') && !(outer && top.kind === 'blouse')) collarOf(b, f, topMat, neck, top.kind === 'blouse' ? { open: 40, point: 0.042, splay: 14 } : top.kind === 'polo' ? { open: 22, point: 0.042, splay: 16 } : has('tie') || !openNeck ? { open: 9, point: 0.05, splay: 22 } : { open: 28, point: 0.05, splay: 17 }, loose, coat ? 0.7 : 1);
  yield;
  if (bottom.kind === 'dungarees') dungarees(b, f, botMat, loose);
  if (top.badge || over?.badge) badge(b, f, main.off + 0.004, main.drape);
  if (top.kind === 'bikini' || top.kind === 'swimsuit') {
    for (const s of [1, -1]) ribbon(b, f, [[1.28, 90 - s * 38, 0.004], [1.36, 90 - s * 44, 0.003], [1.45, 90 - s * 58, 0.003], [1.478, 90 - s * 95, 0.004], [1.44, 90 - s * 128, 0.003], [1.36, 90 - s * 140, 0.003], [1.28, 90 - s * 146, 0.004]], 0.012, topMat);
  }
  // Down to where the coat closes, the waistcoat begins, or the trousers.
  const closed = coat ? { blazer: 1.15 }[coat.kind] ?? (tucked ? waist + 0.03 : 0.94) : vee ? vee(90 * RAD) + 0.008 : 0;
  if ((top.kind === 'shirt' || top.kind === 'polo') && !has('tie')) placket(b, f, topMat, neck(90 * RAD) - 0.003, Math.max(closed, top.kind === 'polo' || bottom.kind === 'dungarees' ? 1.36 : tucked ? waist + 0.02 : 0.9), loose, drape);
  stitching(b, f, { bottom, botMat, below, top, topMat, tucked, coat, vest: vest || whole || zipped, loose, drape, suit, belt: belt || null, waist });
  yield;
  if (o.apron) apron(b, f, o.apron, loose, dress || bottom.kind === 'skirt' ? (bottom.flare || 0) * 0.6 : 0.022);
  yield;
  for (const item of o.items) { accessory(b, f, h, person, item, { loose: main.off, drape: main.drape, skin, topMat, sleeveMat: arms[0].mat, sleeveOff: arms[0].off, waist, below, belted, shirt: { off: loose, drape, top: neck(90 * RAD), low: closed || waist + 0.03, heights: body.heights } }); yield; }
  // A telephone for the `phone` clip; the animator scales the bone to 0 otherwise.
  if (!has('trolley') && !has('stick')) box(b, [0, 0.1, 0], [0.005, 0.07, 0.035], plain(0x17181B, 0.3), [B.prop, 1]);
  yield;
  return yield* b.finish();
}

/** Degrees from the middle of the chest to the front edge of an open coat, by height. */
function openingOf(kind) {
  return kind === 'blazer' ? (h) => -0.4 + 30.9 * smooth(1.14, 1.33, h) - 7 * smooth(1.36, 1.47, h) + 24 * smooth(1.01, 0.8, h)
    : kind === 'cardigan' ? (h) => 24 - 5 * smooth(1.36, 1.47, h) + 5 * smooth(1.1, 0.85, h) : (h) => 25 - 5 * smooth(1.34, 1.47, h) + 4 * smooth(1.1, 0.85, h);
}

/** Seams, pockets, yoke and pleat: what is sewn on. */
function stitching(b, f, { bottom, botMat, below, top, topMat, tucked, coat, vest, loose: on, drape, suit, belt, waist }) {
  if (b.low) return; const loose = on + 0.002;
  const L = darker(botMat, 0.3); const jeans = botMat.layer === 'denim'; const thread = jeans ? like(botMat, { color: 0xB98A4A, tint: 0xB98A4A, layer: null }) : L;
  if (['trousers', 'shorts'].includes(bottom.kind) && !suit && tucked && !coat) {
    const off = below.off + 0.003;
    for (const s of [1, -1]) {                                 // back pockets
      shell(b, f, { top: 0.985, bottom: 0.9, mat: darker(botMat, 0.07), off: off + 0.001, drape: 0, span: [270 + s * 33 - 14, 270 + s * 33 + 14], rows: 2, cols: b.fine ? 24 : 38, inside: false, legs: 0.5 });
      if (b.fine) ribbon(b, f, [[0.985, 270 + s * 33 - 14, off + 0.002], [0.985, 270 + s * 33 + 14, off + 0.002]], 0.012, darker(botMat, 0.22));
    }
    if (b.fine) {
      ribbon(b, f, [[0.88, 270, off], [0.98, 270, off], [waist - 0.004, 270, off]], 0.004, thread); ribbon(b, f, [[0.89, 90, off + 0.001], [waist - 0.004, 90, off + 0.001]], 0.01, L);
      for (const s of [1, -1]) ribbon(b, f, [[1.012, 90 - s * 42, off], [0.985, 90 - s * 52, off], [0.93, 90 - s * 74, off]], 0.005, L);
    }
    if (belt && belt.kind === 'belt' && tucked && b.fine) for (const d of [40, 140, 215, 270, 325]) ribbon(b, f, [[waist - 0.012, d, below.off + 0.006], [waist + 0.036, d, below.off + 0.0085]], 0.011, botMat);
  }
  if (suit && b.fine && !coat) for (const s of [1, -1]) ribbon(b, f, [[0.965, 270 + s * 22, below.off + 0.001], [0.965, 270 + s * 46, below.off + 0.001]], 0.008, L);
  if (coat || vest) return;
  const T = darker(topMat, 0.2);
  if (top.kind === 'shirt') {
    if (b.fine) ribbon(b, f, Array.from({ length: 7 }, (_, i) => [1.385 - 0.006 * Math.abs(i - 3), 222 + i * 16, loose + 0.0035]), 0.005, T, { drape });
    if (b.fine) ribbon(b, f, [[1.38, 270, loose + 0.001], [1.2, 270, loose + 0.001], [1.02, 270, loose + 0.001]], 0.012, T, { drape });
    if (bottom.kind !== 'dungarees') shell(b, f, { top: 1.355, bottom: 1.265, mat: darker(topMat, 0.06), off: loose + 0.003, drape, span: [118, 143], rows: 2, cols: 40, inside: false, legs: 0 });
  }
}

/** Coloured hair ends: recolour the lowest vertices of the hair. */
function tips(b, person, h) {
  const from = h.o[1]; const low = h.o[1] - 0.075 * h.k;
  const root = (c) => linear(c).map((x) => Math.round(Math.sqrt(x) * 255));
  const A = root(person.hair.color); const T = root(person.hair.tip);
  for (let i = 0; i < b.p.length / 3; i++) {
    if (b.m[i * 4] !== LAYERS.hair || b.c[i * 4] !== A[0]) continue;
    const k = smooth(from + 0.03 * h.k, low, b.p[i * 3 + 1]);
    for (let j = 0; j < 3; j++) b.c[i * 4 + j] = b.t[i * 4 + j] = Math.round(lerp(A[j], T[j], k));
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
  b.strip(lo, hi, false); if (b.low || (!b.fine && width < 0.04)) return; b.strip(loIn, lo, false); b.strip(hi, hiIn, false);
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

/**
 * A turned-down collar: a stand round the neck and a leaf that falls over it from a fold 9 mm off the cloth to two points in front. It follows the neckline, so that it stays
 * on the shirt when that is open. `open`: degrees between its two ends at the fold; `point`: length of the leaf there; `thin` < 1: pressed down under a coat.
 * The strip below the edge of the leaf is its shadow on the shirt: the same cloth, from dark to as it is.
 */
function collarOf(b, f, cloth, neck, { open, point, splay }, loose, thin) {
  const mat = flat(cloth); const under = like(mat, { layer: null });
  const n = b.fine ? 28 : b.low ? 12 : 16; const near = (i) => { const t = 2 * i / n - 1; return 0.5 + 0.5 * Math.sign(t) * (1 - (1 - Math.abs(t)) ** 1.7); };    // closer together towards the ends
  const at = Array.from({ length: n + 1 }, (_, i) => { const d = 90 + open / 2 + (360 - open) * near(i); const from = Math.min(d - 90 - open / 2, 450 - open / 2 - d); return { d, side: d < 270 ? 1 : -1, end: (1 - clamp(from / 58)) ** 1.35, h: neck(d * RAD), front: frontal((d > 270 ? d - 360 : d) * RAD, 75) }; });
  const on = (h) => loose * (1 - smooth(1.42, 1.5, h) * 0.5);
  /** `fn` gives height, distance from the skin and shade; `lean`: share of the way to the points, which lie further out than the ends of the fold. */
  const row = (lean, fn, m = mat) => at.map((q) => { const a = (q.d + q.side * splay * lean * q.end) * RAD; const [h, off, shade] = fn(q); return b.vertex(f.trunk(h, a, off), m, f.trunkWeights(Math.min(h, 1.47), f.trunk(Math.min(h, 1.5), a)[0] / f.shoulderX), a * 0.134, h, shade); });
  const stand = (q) => 0.022 - 0.007 * q.front; const low = (q) => q.h - 0.011 - (point - 0.011) * q.end;
  const lift = (q) => 1 - 0.3 * q.end ** 4;                       // the ends lie down: standing off they would show past the chest from the other side as a line of dots
  const edge = row(1, (q) => [low(q), on(low(q)) + 0.0068 * thin * lift(q), 1]);
  const mid = row(0.35, (q) => [lerp(q.h + stand(q), low(q), 0.42), on(q.h) + 0.0118 * thin * lift(q), 0.98]);
  const fold = row(0, (q) => [q.h + stand(q), 0.0125 * thin, 1]);
  b.crease(); const all = [edge, mid, fold]; b.strip(edge, mid, false); b.strip(mid, fold, false);
  b.crease(); b.strip(all[2].map((v) => b.again(v, null, 0.9)), row(0, (q) => [q.h - 0.012, 0.001, 0.6]), false);
  if (thin < 1 && !b.fine) return;                             // under a coat nobody sees it
  const spot = (q, h, d, off, shade, m) => { const a = d * RAD; return b.vertex(f.trunk(h, a, on(h) + off), m, f.trunkWeights(Math.min(h, 1.47), f.trunk(Math.min(h, 1.5), a)[0] / f.shoulderX), a * 0.134, h, shade); };
  for (const q of [at[0], at[n]]) {                             // and beside its two ends
    const line = [[1, low(q)], [0.35, lerp(q.h + stand(q), low(q), 0.42)], [0.1, q.h + 0.002]]; const dark = line.map(([t, h]) => spot(q, h, q.d + q.side * (splay * t + 0.5), 0.0042, 0.3, under)); const free = line.map(([t, h]) => spot(q, h - 0.003, q.d + q.side * (splay * t - 5), 0.0026, 1, cloth));
    b.crease(); if (q.side > 0) b.strip(dark, free, false); else b.strip(free, dark, false);
  }
  b.crease(); b.strip(row(1.12, (q) => [low(q) - 0.011, on(low(q)) + 0.004, 1], cloth), row(1, (q) => [low(q) - 0.0005, on(low(q)) + 0.0052 * lift(q), 0.3], under), false);
}

/** Strip with the buttons, from the neckline down. */
function placket(b, f, mat, from, to, loose, drape) {
  if (from - to < 0.02) return;
  const n = Math.max(1, Math.round((from - to) / 0.09)); const H = Array.from({ length: n + 1 }, (_, i) => lerp(from, to, i / n));
  ribbon(b, f, H.map((h) => [h, 90, loose + 0.003]), 0.026, flat(darker(mat, 0.07)), { drape, thick: 0.002 });
  if (!b.low) for (const h of b.fine ? [1.41, 1.33, 1.25, 1.17, 1.09, 1.01] : [1.38, 1.27, 1.16]) if (h > to + 0.006 && h < from - 0.006) { const p = f.trunk(h, 90 * RAD, loose + 0.006, drape); ball(b, p, [0.0045, 0.0045, 0.002], plain(0xE9E4D8, 0.3), f.trunkWeights(h, 0), b.fine ? 6 : 4, 2); }
}

/** A tie: a knot between the points of the collar and a blade that widens, arched across and lying on the shirt; it ends where the coat closes or in a point over the belt. */
function tieOf(b, f, mat, { off, drape, top, low, heights }) {
  const dark = darker(mat, 0.18); const end = low > 1.1 ? low - 0.025 : 1.035; const tip = low <= 1.1;
  const cross = (h, w, up, m, shade = 1) => { const [rx] = f.trunk(h, 0, off); return [-1, -0.45, 0.45, 1].map((k) => { const p = f.trunk(h, (90 + k * w / 2 / Math.max(0.05, rx) * 57.3) * RAD, off + up + (Math.abs(k) < 1 ? 0.0045 : 0), drape); return b.vertex(p, m, f.trunkWeights(h, 0), k * w / 2, -h, Math.abs(k) < 1 ? shade : shade * 0.86); }); };
  const lay = (list, m) => { b.crease(); let prev = null; for (const [h, w, up, shade] of list) { const r = cross(h, w, up, m, shade); if (prev) b.strip(r, prev, false); prev = r; } return prev; };
  lay([[top + 0.012, 0.03, 0.003], [top + 0.004, 0.036, 0.0085], [top - 0.018, 0.027, 0.007], [top - 0.024, 0.02, 0.002, 0.7]], dark);
  // Its steps are the rows of the shirt: it bends where that bends, and neither cuts into it nor stands off.
  const from = top - 0.021; const list = []; const at = [from, ...heights.filter((h) => h < from - 0.012 && h > end + 0.012).sort((p, q) => q - p), end];
  for (const h of at) list.push([h, lerp(0.027, 0.076, clamp((from - h) / 0.38) ** 0.8), 0.0016 + 0.0035 * gauss((from - h) / 0.42, 0.12), 1]);
  const last = lay(list, mat); if (tip) { const p = f.trunk(end - 0.032, 90 * RAD, off + 0.006, drape); const v = b.vertex(p, mat, f.trunkWeights(end, 0), 0, 0); for (let i = 0; i < 3; i++) b.tri(last[i + 1], last[i], v); }
}

function dungarees(b, f, mat, loose) {
  const off = loose + 0.006; const up = b.low ? 0.012 : 0.003;                  // fewer points along the strap: further off the shoulder
  shell(b, f, { top: 1.33, bottom: 1.03, mat, off, drape: 0.75, span: [38, 142], rows: 4, cols: 24, inside: false, legs: 0 });
  shell(b, f, { top: 1.2, bottom: 1.03, mat, off, drape: 0.75, span: [218, 322], rows: 3, cols: 24, inside: false, legs: 0 });
  for (const s of [1, -1]) {
    ribbon(b, f, [[1.32, 90 - s * 40, off + 0.002], [1.4, 90 - s * 48, off + up], [1.462, 90 - s * 72, off + up], [1.475, 90 - s * 95, off + up], [1.44, 90 - s * 128, off + up], [1.3, 90 - s * 150, off + 0.002], [1.18, 90 - s * 165, off + 0.004]], 0.036, darker(mat, 0.15), { drape: 0.6 });
    const p = f.trunk(1.31, (90 - s * 40) * RAD, off + 0.005, 0.7); ball(b, p, [0.011, 0.011, 0.006], plain(0xD8C27A, 0.3), f.trunkWeights(1.31, p[0]), 6, 4);
  }
}

function overParts(b, f, over, mat, { edge, off: on, drape }) {
  const off = on + 0.0024;                                      // clear of the ripples of the cloth
  const L = flat(darker(mat, 0.1)); const seam = like(darker(mat, 0.32), { layer: null, hang: 0, crease: 0 }); const zip = plain(0xB9BDC2, 0.3);
  switch (over.kind) {
    case 'blazer': case 'overshirt': case 'cardigan': {
      const blazer = over.kind === 'blazer'; const at = (s, h, extra) => [h, 90 - s * (edge(h) + extra), off + 0.0055];
      for (const s of [1, -1]) {
        if (blazer) lapel(b, f, s, [[1.474, 2, 20], [1.44, 0, 21], [1.4, -1, 26], [1.388, -1, 18], [1.31, -1, 14], [1.23, -1, 5], [1.16, 0, 1]].map(([h, i, w]) => [at(s, h, i), at(s, h, w)]), L, drape);
        else if (over.kind === 'overshirt') {
          lapel(b, f, s, [[1.482, 2, 22], [1.455, -1, 27], [1.41, 0, 18]].map(([h, i, w]) => [at(s, h, i), at(s, h, w)]), L, drape);
          if (!b.low) {
            ribbon(b, f, Array.from({ length: 13 }, (_, i) => 1.44 - i * 0.05).map((h) => [h, 90 - s * (edge(h) + 5), off + 0.004]), 0.026, flat(darker(mat, 0.07)), { drape });
            const d = 90 - s * 47; shell(b, f, { top: 1.345, bottom: 1.245, mat: darker(mat, 0.06), off: off + 0.003, drape, span: [d - 12, d + 12], rows: 2, cols: 40, inside: false, legs: 0 });
            shell(b, f, { top: 1.355, bottom: 1.315, mat: darker(mat, 0.16), off: off + 0.0055, drape, span: [d - 13, d + 13], rows: 1, cols: 40, inside: false, legs: 0 });
          }
        } else ribbon(b, f, [1.47, 1.36, 1.24, 1.12, 1.0, 0.9, 0.85].map((h) => [h, 90 - s * (edge(h) + 2.5), off + 0.002]), 0.026, darker(mat, 0.1), { drape });
        if (blazer && !b.low) {
          const d = 90 - s * 58; ribbon(b, f, [[0.985, d - 13, off + 0.003], [0.985, d + 13, off + 0.003]], 0.03, L, { drape });
          if (s < 0) ribbon(b, f, [[1.33, 90 + 36, off + 0.002], [1.338, 90 + 52, off + 0.002]], 0.016, L, { drape });
        }
      }
      if (!b.low) {                                            // the back: seam, yoke, vent or pleat
        ribbon(b, f, [1.45, 1.36, 1.24, 1.12, 1.0, 0.92, 0.85].filter((h) => over.kind === 'blazer' || (h > 0.9 && (h < 1.4 || over.kind !== 'overshirt'))).map((h) => [h, 270, off + 0.0065]), over.kind === 'overshirt' ? 0.011 : 0.0045, over.kind === 'overshirt' ? like(darker(mat, 0.14), { layer: null, hang: 0, crease: 0 }) : seam, { drape });
        if (over.kind === 'overshirt') {
          ribbon(b, f, Array.from({ length: 9 }, (_, i) => [1.378 - 0.005 * Math.abs(i - 4), 218 + i * 13, off + 0.0065]), 0.0065, seam, { drape });
          if (b.fine) for (const s of [1, -1]) ribbon(b, f, [[1.33, 270 + s * 58, off + 0.005], [1.2, 270 + s * 58, off + 0.005], [1.02, 270 + s * 57, off + 0.005], [0.9, 270 + s * 57, off + 0.005]], 0.004, seam, { drape });
        }
      }
      neckBand(b, f, L, off + 0.004, blazer ? 1.505 : over.kind === 'overshirt' ? 1.518 : 1.492);
      if (blazer) for (const h of [1.12, 1.045]) { const p = f.trunk(h, 86 * RAD, off + 0.005, drape); ball(b, p, [0.008, 0.008, 0.004], plain(0x2A2420, 0.4), f.trunkWeights(h, 0), 6, 4); }
      break;
    }
    case 'jacket': case 'parka': {
      const long = over.kind === 'parka'; const low = long ? 0.8 : 0.95;
      neckBand(b, f, darker(mat, 0.2), off + 0.004, long ? 1.535 : 1.52);
      ribbon(b, f, [1.38, 1.28, 1.16, 1.04, low].map((h) => [h, 90, off + 0.0025]), long ? 0.03 : 0.012, long ? L : zip, { drape });
      if (!b.low) for (const s of [1, -1]) ribbon(b, f, [[1.12, 90 - s * 33, off + 0.002], [1.02, 90 - s * 48, off + 0.002]], 0.014, seam, { drape });
      if (!b.low) ribbon(b, f, Array.from({ length: 7 }, (_, i) => [1.36, 222 + i * 16, off + 0.0012]), 0.006, seam, { drape });
      if (long) hood(b, f, L, off);
      break;
    }
    case 'hivis': case 'gilet':
      if (over.kind === 'hivis') { for (const s of [1, -1]) ribbon(b, f, [[1.25, 90 - s * 45, off + 0.002], [1.36, 90 - s * 48, off + 0.001], [1.45, 90 - s * 68, off - 0.001], [1.468, 90 - s * 95, off - 0.002], [1.43, 90 - s * 125, off], [1.25, 90 - s * 135, off + 0.002]], 0.036, GREY_BAND, { drape }); ribbon(b, f, [1.27, 1.16, 1.04, 0.92].map((h) => [h, 90, off + 0.003]), 0.014, seam, { drape }); } else for (const h of [1.2, 1.12, 1.04]) { const p = f.trunk(h, 90 * RAD, off + 0.003, drape); ball(b, p, [0.007, 0.007, 0.004], plain(0x8A8478, 0.4), f.trunkWeights(h, 0), 6, 4); }
      break;
    case 'overall':
      neckBand(b, f, darker(mat, 0.15), off + 0.002, 1.5);
      ribbon(b, f, [1.36, 1.24, 1.12, 1.02].map((h) => [h, 90, off + 0.001]), 0.014, zip, { drape });
      break;
    case 'plate': plate(b, f, over, mat, off, drape); break;
    case 'tied': {                                            // boiler suit worn round the hips, sleeves knotted in front
      shell(b, f, { top: 1.05, bottom: 0.9, mat, off: 0.02, flare: 0.012, drape: 0.1, rows: 4, legs: 0.25, folds: 0.012 });
      ribbon(b, f, Array.from({ length: 13 }, (_, i) => [1.02 + 0.006 * Math.sin(i * 2), i * 30, 0.03]), 0.05, darker(mat, 0.12));
      ball(b, f.trunk(1.015, 90 * RAD, 0.034), [0.034, 0.028, 0.02], mat, f.trunkWeights(1.0, 0), 8, 5);
      for (const s of [1, -1]) ribbon(b, f, [[1.01, 90 - s * 4, 0.04], [0.93, 90 - s * 13, 0.045], [0.83, 90 - s * 18, 0.04]], 0.052, mat);
      break;
    }
    default:
  }
}

/** Protective vest: two plates, straps over the shoulders and round the sides, a row of pouches. */
function plate(b, f, over, mat, off, drape) {
  const o = off + 0.026; const dark = darker(mat, 0.25);
  for (const c of [90, 270]) {
    shell(b, f, { top: 1.4, bottom: 1.06, mat, off: o, drape, span: (h) => { const w = 46 - 12 * smooth(1.28, 1.4, h); return [c - w, c + w]; }, rows: 4, cols: b.low ? 6 : 9, legs: 0 });
    ribbon(b, f, [[1.402, c - 33, o - 0.004], [1.402, c, o - 0.004], [1.402, c + 33, o - 0.004]], 0.03, dark, { drape, thick: 0.004 });
    label(b, f, c, o + (c === 90 ? 0.017 : 0.0115), over.trim !== undefined ? plain(over.trim, 0.6) : null, mat, drape);
  }
  for (const s of [1, -1]) {
    ribbon(b, f, [[1.385, 90 - s * 31, o], [1.436, 90 - s * 42, o - 0.012], [1.468, 90 - s * 68, off + 0.006], [1.472, 90 - s * 100, off + 0.006], [1.436, 90 - s * 138, o - 0.012], [1.385, 90 - s * 149, o]], 0.05, mat, { drape: 0.5, thick: 0.006 });
    for (const h of [1.12, 1.2]) ribbon(b, f, [[h, 90 - s * 44, o - 0.003], [h, 90 - s * 90, off + 0.008], [h, 90 - s * 136, o - 0.003]], 0.045, dark, { drape });
  }
  for (const d of b.low ? [90] : b.fine ? [58, 80, 102, 124] : [62, 90, 118]) { const p = f.trunk(1.13, d * RAD, o + 0.02, drape); ballBox(b, p, [0.028, 0.055, 0.022], dark, f.trunkWeights(1.16, p[0] / f.shoulderX), (90 - d) * RAD * 0.8); }
}

/** The panel with the three letters of the force on a vest, front and back: as large as the vest allows, to be read across a street. */
const LETTERS = [[[0, 0, 1, 5], [1, 4, 3, 5], [2, 2, 3, 4], [1, 2, 2, 3]], [[0, 0, 1, 5], [2, 0, 3, 5], [1, 4, 2, 5], [1, 0, 2, 1]], [[0, 0, 1, 5], [1, 0, 3, 1]]];
function label(b, f, c, off, ground, mat, drape) {
  if (!ground) return;
  const half = 0.142; const low = 1.222; const high = 1.372; const [rx] = f.trunk(1.29, 0, 0);
  const at = (x, h, up) => { return f.trunk(h, c * RAD + Math.asin(clamp(x / rx, -0.98, 0.98)), off + up, drape); };
  const quad = (x0, h0, x1, h1, up, m, n) => { b.crease(); const row = (h) => Array.from({ length: n + 1 }, (_, i) => { const p = at(lerp(x0, x1, i / n), h, up); return b.vertex(p, m, f.trunkWeights(h, 0), 0, 0); }); b.strip(row(h0), row(h1), false); };
  quad(-half, low, half, high, 0, ground, b.low ? 4 : 5);
  const cell = 0.0225; const letter = 3 * cell; const gap = 0.0215; const x0 = -(3 * letter + 2 * gap) / 2; const y0 = (low + high) / 2 - 2.5 * 0.0245; const ink = like(mat, { layer: null, hang: 0, crease: 0 });
  LETTERS.forEach((list, k) => { for (const [a, e, g, i] of list) quad(x0 + k * (letter + gap) + a * cell, y0 + e * 0.0245, x0 + k * (letter + gap) + g * cell, y0 + i * 0.0245, 0.0045, ink, g - a > 1 ? 2 : 1); });
}

/** Hood of a rain jacket, down on the back. */
function hood(b, f, mat, off) {
  b.crease(); let prev = null; const n = b.low ? 8 : 14;
  for (const [h, o] of [[1.5, 0.006], [1.505, 0.034], [1.47, 0.055], [1.42, 0.048], [1.395, 0.012]]) {
    const row = Array.from({ length: n + 1 }, (_, i) => { const d = 190 + 160 * i / n; const w = Math.sin(Math.PI * i / n) ** 0.6; const y = lerp(1.47, h, w); return b.vertex(f.trunk(y, d * RAD, off + o * w), mat, f.trunkWeights(Math.min(y, 1.46), f.trunk(y, d * RAD)[0] / f.shoulderX), d * 0.002, h, 1 - 0.2 * (h < 1.42 ? 1 : 0)); });
    if (prev) b.strip(row, prev, false); prev = row;
  }
}

/** Balaclava: everything of the head but the eyes. */
function mask(b, h, mat) {
  b.crease(); const cols = Array.from({ length: b.low ? 14 : 20 }, (_, i) => (i + 0.5) * 2 * Math.PI / (b.low ? 14 : 20)); let prev = null; const rows = [-0.056, -0.045, -0.025, 0, 0.02, 0.036, 0.052, 0.092, 0.115, 0.14, 0.165, 0.185];
  for (const y of rows) {
    const row = cols.map((a) => { const p = h.at(a, y, 0.0045, y < 0.05); return b.vertex(p, mat, y < -0.03 ? [B.head, 0.7, B.neck, 0.3] : [B.head, 1], a * 0.09, y); });
    if (prev) b.strip(prev, row, true, (i) => y === 0.092 && Math.sin((cols[i] + cols[(i + 1) % cols.length]) / 2) > 0.62 && i < cols.length / 2); prev = row;
  }
  b.cap(prev, h.place(0, 0.195, 0.002), mat, [B.head, 1]);
}

function lapel(b, f, s, rows, mat, drape) {
  b.crease();
  const inner = []; const outer = [];
  for (const [i, o] of rows) for (const [p, list] of [[i, inner], [o, outer]]) { const q = f.trunk(p[0], p[1] * RAD, p[2], drape); list.push(b.vertex(q, mat, f.trunkWeights(p[0], q[0] / f.shoulderX), 0, 0, 1)); }
  if (s > 0) b.strip(inner, outer, false); else b.strip(outer, inner, false);
}

function neckBand(b, f, mat, off, top = 1.505) {
  b.crease();
  const n = 14; let prev = null;
  for (const [h, o] of [[1.47, off + 0.002], [top - 0.008, off * 0.7 + 0.008], [top, off * 0.4 + 0.006], [1.48, 0.004]]) {
    const row = Array.from({ length: n + 1 }, (_, i) => { const d = 116 + 308 * i / n; const y = h - 0.022 * frontal((d > 270 ? d - 360 : d) * RAD, 75) - (h === 1.47 ? 0.014 * Math.cos(d * RAD) ** 4 : 0);      // down to the rim of the coat, which lies lower over the shoulders
      return b.vertex(f.trunk(y, d * RAD, o), mat, f.trunkWeights(Math.min(y, 1.475), f.trunk(y, d * RAD)[0] / f.shoulderX), d * 0.002, h, h === 1.48 ? 0.5 : 1); });
    if (prev) b.strip(prev, row, false);
    prev = row;
  }
}

function badge(b, f, off, drape) {
  b.crease();
  const at = (dx, dy) => { const p = f.trunk(1.335 + dy, (90 + 32 + dx) * RAD, off, drape); return b.vertex(p, plain(0xD8C27A, 0.3), f.trunkWeights(1.335, p[0] / f.shoulderX)); };
  const v = [at(-5, 0.016), at(5, 0.016), at(5, -0.006), at(0, -0.02), at(-5, -0.006)];
  for (let i = 1; i < 4; i++) { b.tri(v[0], v[i], v[i + 1]); b.tri(v[0], v[i + 1], v[i]); }
}

function apron(b, f, a, loose, flare) {
  const mat = { ...plain(a.color, 0.9, 'poplin'), hang: 0.5, crease: 0.4 }; const trim = plain(a.trim ?? mixHex(a.color, 0x101010, 0.25), 0.9); const off = loose + 0.016;
  shell(b, f, { top: 1.06, bottom: a.length, mat, off, drape: 0.5, span: [8, 172], rows: b.fine ? 5 : 7, cols: b.fine ? 20 : 36, flare, legs: 0.95, folds: 0.006 });
  ribbon(b, f, Array.from({ length: 13 }, (_, i) => [1.055, i * 30, off + 0.003]), 0.032, trim, { drape: 0.5 });
  if (!a.bib) return;
  shell(b, f, { top: 1.36, bottom: 1.05, mat, off, drape: 0.6, span: [46, 134], rows: b.fine ? 3 : 5, cols: b.fine ? 22 : 28, legs: 0, inside: false });
  for (const s of [1, -1]) ribbon(b, f, [[1.355, 90 - s * 42, off + 0.002], [1.44, 90 - s * 50, off - 0.002], [1.482, 90 - s * 85, off - 0.006], [1.488, 90 - s * 150, off - 0.006], [1.49, 90 - s * 180, off - 0.006]], 0.02, trim, { drape: 0.4 });
}

const handBox = (f, s) => { const h = B[s < 0 ? 'handL' : 'handR']; return { h, p: [f.skel.bindP[h * 3], f.skel.bindP[h * 3 + 1], f.skel.bindP[h * 3 + 2]] }; };
/** Place in the frame of a hand, given in the hanging position: down the arm, outwards, forwards. */
function inHand(f, s, down, out, fwd) {
  const { p } = handBox(f, s); const a = BIND_ARM;
  const d = [s * Math.sin(a), -Math.cos(a)]; const u = [s * Math.cos(a), Math.sin(a)];
  return [p[0] + d[0] * down + u[0] * out, p[1] + d[1] * down + u[1] * out, p[2] - fwd];
}

function accessory(b, f, h, person, item, { loose, drape, sleeveMat, sleeveOff, waist, below, belted, shirt }) {
  const on = (hh, d, o) => f.trunk(hh, d * RAD, o, drape);
  const W = (hh, d) => f.trunkWeights(hh, f.trunk(hh, d * RAD)[0] / f.shoulderX);
  switch (item.kind) {
    case 'camera': {
      for (const s of [1, -1]) ribbon(b, f, [[1.19, 90 - s * 10, loose + 0.03], [1.3, 90 - s * 26, loose + 0.012], [1.43, 90 - s * 48, loose + 0.011], [1.483, 90 - s * 85, 0.021], [1.49, 90 - s * 150, 0.02], [1.49, 90 - s * 180, 0.02]], 0.015, plain(0x1A1A1C), { drape });
      const c = on(1.165, 90, loose + 0.034); box(b, c, [0.056, 0.036, 0.022], plain(0x1C1C1F, 0.5), W(1.18, 90));
      tube(b, [[c[0], c[1], c[2] - 0.02], [c[0], c[1], c[2] - 0.07]], [0.029, 0.027], plain(0x141416, 0.4), W(1.18, 90), 8);
      box(b, [c[0], c[1] + 0.041, c[2]], [0.02, 0.01, 0.016], plain(0x9A9C9F, 0.4), W(1.18, 90));
      break;
    }
    case 'bag': case 'tote': {
      const tote = item.kind === 'tote'; const mat = tote ? plain(item.color, 0.9, 'webbing') : leather(item.color, 0.5);
      if (tote) {
        ribbon(b, f, [[1.12, 14, loose + 0.05], [1.3, 26, loose + 0.03], [1.44, 32, loose + 0.012], [1.462, 0, loose + 0.012], [1.44, -30, loose + 0.012], [1.3, -24, loose + 0.03], [1.12, -14, loose + 0.05]], 0.022, mat, { drape });
        const c = on(0.99, 0, loose + 0.075); ballBox(b, c, [0.042, 0.155, 0.17], mat, [B.hips, 0.4, B.spine, 0.6]);
      } else {
        const o = loose + (b.low ? 0.013 : 0.0045);              // on the cloth; on Low clear of its few corners
        ribbon(b, f, [[1.02, 4, loose + 0.03], [1.12, 40, o + 0.0015], [1.27, 88, o], [1.38, 122, o], [1.448, 160, o + 0.001], [1.453, 188, o + 0.001], [1.4, 228, o], [1.25, 285, o], [1.1, 330, o + 0.0015], [1.02, 356, loose + 0.03]], 0.017, darker(mat, 0.2), { drape });
        const c = on(0.955, 2, loose + 0.05); ballBox(b, c, [0.038, 0.08, 0.108], mat, [B.hips, 1]);
        ballBox(b, [c[0] + 0.006, c[1] + 0.028, c[2]], [0.038, 0.048, 0.104], darker(mat, 0.15), [B.hips, 1]);
      }
      break;
    }
    case 'briefcase': {
      const mat = leather(item.color === 0xD8CDB4 ? 0x2A2522 : item.color, 0.42); const w = [B.handL, 1];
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
      const mat = plain(item.color, 0.85, 'webbing'); const c = on(1.27, 270, loose + 0.075);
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
    case 'belt': {
      if (!belted) break;
      const p = f.trunk(waist + 0.016, 90 * RAD, below.off + 0.008); box(b, p, [0.02, 0.015, 0.003], plain(0xC9C2AE, 0.25), [B.hips, 0.6, B.spine, 0.4]); break;
    }
    case 'dutybelt':
      if (['jacket', 'parka'].includes(person.outfit.over?.kind)) break;        // it hangs over them
      for (const [d, x, y] of [[28, 0.02, 0.06], [146, 0.018, 0.045], [122, 0.014, 0.035], [215, 0.016, 0.04], [320, 0.016, 0.035]]) { const p = f.trunk(1.03, d * RAD, 0.024 + below.off); ballBox(b, [p[0], p[1] - 0.012, p[2]], [0.016, y, x + 0.008], leather(0x141518, 0.5), [B.hips, 0.8, B.spine, 0.2], (180 - d) * RAD * 0 - (d - 0) * RAD); }
      break;
    case 'holster': {                                          // on the right thigh
      for (const hh of [0.72, 0.64]) legBand(b, f, 1, hh, 0.028, below.off + 0.004, plain(0x141518, 0.6, 'webbing'));
      const p = f.leg3(1, 0.7, 0, below.off + 0.02); ballBox(b, p, [0.016, 0.095, 0.04], leather(0x17181B, 0.5), [B.thighR, 1]); box(b, [p[0], p[1] + 0.1, p[2] + 0.008], [0.011, 0.028, 0.02], plain(0x0E0F11, 0.5), [B.thighR, 1]);
      break;
    }
    case 'kneepads':
      for (const s of [1, -1]) { legBand(b, f, s, 0.45, 0.02, below.off + 0.008, plain(0x141518, 0.7, 'webbing')); const p = f.leg3(s, 0.485, 90 * RAD, below.off + 0.012); ballBox(b, p, [0.05, 0.07, 0.02], plain(item.color ?? 0x1B1D20, 0.55), [B['knee' + (s < 0 ? 'L' : 'R')], 0.7, B['shin' + (s < 0 ? 'L' : 'R')], 0.3]); }
      break;
    case 'balaclava': case 'nocollar': break;                  // drawn with the head
    case 'patch':                                              // a plain shield on both sleeves
      for (const s of [1, -1]) { b.crease(); const m = plain(item.color ?? 0xE8603C, 0.7); const P = [[0.1, -0.35], [0.1, 0.35], [0.14, 0.35], [0.158, 0], [0.14, -0.35]].map(([d, a]) => b.vertex(f.arm3(s, d, a, sleeveOff + 0.0055, person.outfit.top?.sleeve < 0.7 && !person.outfit.over ? 0.0635 : 0.0465), m, f.armWeights(s, d))); for (let i = 1; i < 4; i++) { b.tri(P[0], P[i], P[i + 1]); b.tri(P[0], P[i + 1], P[i]); } }
      break;
    case 'epaulettes':
      for (const s of [1, -1]) ribbon(b, f, [[1.472, 90 - s * 82, loose + 0.004], [1.458, 90 - s * 89, loose + 0.008], [1.443, 90 - s * 91, loose + 0.012]], 0.036, plain(item.color ?? 0x1B2F5C, 0.8, 'poplin'), { drape, thick: 0.004 });
      break;
    case 'sash': ribbon(b, f, [[1.03, 100, loose + 0.012], [1.16, 74, loose + 0.006], [1.32, 50, loose + 0.005], [1.44, 28, loose + 0.004], [1.462, 0, loose + 0.004], [1.42, -32, loose + 0.004], [1.25, -62, loose + 0.006], [1.05, -80, loose + 0.012]], 0.05, plain(item.color ?? 0xF1EEE4, 0.7, 'webbing'), { drape }); break;
    case 'radio': {
      const vest = person.outfit.over?.kind === 'plate'; const p = vest ? on(1.33, 32, loose + 0.024) : on(1.37, 52, loose + 0.012); box(b, p, [0.018, 0.032, 0.013], plain(0x17181B, 0.5), W(1.37, 52), -0.5);
      tube(b, [[p[0] + 0.01, p[1] + 0.03, p[2]], [p[0] + 0.01, p[1] + 0.085, p[2] + 0.004]], 0.004, plain(0x17181B), W(1.37, 52), 5);
      break;
    }
    case 'lanyard':
      for (const s of [1, -1]) ribbon(b, f, [[1.2, 90, loose + 0.008], [1.32, 90 - s * 16, loose + 0.004], [1.46, 90 - s * 45, loose + 0.004], [1.49, 90 - s * 90, 0.01]], 0.009, plain(0x24508C), { drape });
      box(b, on(1.17, 90, loose + 0.012), [0.027, 0.036, 0.002], plain(0xEDE9E0, 0.4), W(1.17, 90));
      box(b, on(1.177, 90, loose + 0.0148), [0.018, 0.014, 0.001], plain(0xD8B24A, 0.3), W(1.17, 90));
      break;
    case 'tie': {
      const color = item.color ?? [0x8E3B34, 0x24508C, 0x2E5A5A, 0x55595F][person.seed % 4]; const mat = { ...plain(color, 0.6), pattern: PATTERNS.pinstripe, tint: mixHex(color, 0xD8D0C0, 0.55), scale: 0.02 };
      tieOf(b, f, mat, shirt);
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

function ballBox(b, c, r, mat, w, turn = 0) {
  b.crease(); const cs = Math.cos(turn); const sn = Math.sin(turn);
  const large = b.fine && Math.max(...r) > 0.07; const n = large ? 16 : b.fine ? 10 : 8; let prev = null; const rows = large ? [-1, -0.94, -0.75, 0, 0.6, 0.88, 1] : [-1, -0.9, 0.86, 1];
  for (const y of rows) {
    const k = Math.abs(y) > 0.99 ? 0.72 : Math.abs(y) > 0.9 ? 0.88 : y === -0.9 ? 0.94 : 1;
    const row = Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI; const e = 0.45; const x = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e; const z = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e; const X = x * r[0] * k; const Z = -z * r[2] * k; return b.vertex([c[0] + X * cs + Z * sn, c[1] + y * r[1], c[2] - X * sn + Z * cs], mat, w, a * 0.05, y * r[1]); });
    if (prev) b.strip(prev, row); else b.cap([...row].reverse(), [c[0], c[1] - r[1], c[2]], mat, w, true, 0.6);
    prev = row;
  }
  b.cap(prev, [c[0], c[1] + r[1], c[2]], mat, w);
}

/** Strap round a leg. */
function legBand(b, f, s, h, width, off, mat) {
  b.crease(); const n = b.low ? 8 : 12; const row = (hh) => Array.from({ length: n }, (_, k) => { const a = k * 2 * Math.PI / n; return b.vertex(f.leg3(s, hh, a, off), mat, f.legWeights(s, hh), a * 0.08, hh); });
  b.strip(row(h - width / 2), row(h + width / 2));
}

/** Two-wheeled shopping trolley in the frame of the `prop` bone: axle on the ground, handle along +Y at 1. */
function trolley(b, item) {
  const w = [B.prop, 1]; const metal = plain(0xA9ADB2, 0.35);
  const mat = { ...plain(item.color, 0.9), pattern: PATTERNS.check, tint: item.tint, scale: 0.085 };
  for (const s of [1, -1]) {
    tube(b, [[s * 0.12, 0.09, 0], [s * 0.12, 0.8, 0], [s * 0.07, 0.94, 0]], 0.009, metal, w, 5);
    b.crease();
    const rim = Array.from({ length: b.fine ? 14 : 9 }, (_, i, n = b.fine ? 14 : 9) => { const a = i / n * 2 * Math.PI; return [Math.cos(a) * 0.085, Math.sin(a) * 0.085]; });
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

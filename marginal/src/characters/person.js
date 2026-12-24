/**
 * From a preset and a seed to one person: body, face, hair and clothes, all choices drawn.
 * Three-free and deterministic: the same preset, seed and outfit always give the same person.
 */
import { RandomStream, hash32, hashString } from '../core/hash.js';
import { CAST, EYES, GOODS, HAIRS, OUTFITS, POPULATION, PRESETS, SKINS } from '../content/characters.js';
import { mixHex } from './mesh/builder.js';
import { checkOutfit } from './outfit.js';

/** Resolve lists (`pick one`) and ranges in a description. `items` is a list of lists; see below. */
function draw(r, x) {
  if (Array.isArray(x)) return draw(r, r.pick(x));
  if (x && typeof x === 'object') {
    if ('min' in x) return r.range(x.min, x.max);
    const o = {};
    for (const [k, v] of Object.entries(x)) o[k] = k === 'items' ? drawItems(r, v) : draw(r, v);
    return o;
  }
  return x;
}

/** `['a', 'b']` is worn together; `[['a'], ['b']]` is a choice between sets. */
function drawItems(r, list) {
  if (!Array.isArray(list)) return list ?? [];
  const set = Array.isArray(list[0]) ? r.pick(list) : list;
  return set.map((i) => (typeof i === 'string' ? { kind: i } : { ...i }));
}

/** Names accepted by `create({ preset })`. */
export const PRESET_NAMES = [...Object.keys(CAST), ...Object.keys(PRESETS)];

/** Draw a preset for a place. @param {string} context a key of `POPULATION` @param {number} u uniform in [0, 1) */
export function pickPreset(context, u) {
  const table = Object.hasOwn(POPULATION, context) && POPULATION[context];
  if (!table) throw new Error('unknown population context: ' + context);
  let sum = 0;
  for (const w of Object.values(table)) sum += w;
  let left = u * sum;
  for (const [name, w] of Object.entries(table)) { left -= w; if (left < 0) return name; }
  return Object.keys(table)[0];
}

/** Measures of a face around 1 or 0; `noseLong`, `bridge`, `nostrils`: length, height of its root, width of its wings; `slant`: outer corner of the eye; `cleft` in the chin. */
const FACE = { width: 1, jaw: 1, nose: 1, brow: 1, browTilt: 0, chin: 1, eye: 1, mouth: 1, smile: 0, noseLong: 0, bridge: 0.5, nostrils: 1, lips: 1, slant: 0, cleft: 0 };

/**
 * @param {{ seed?: number, preset?: string, outfit?: string|object|null }} o
 *   `outfit`: a name of `OUTFITS`, or parts that replace those of the preset's outfit; null takes a part off
 * @throws {Error} for names and words that do not exist
 */
export function makePerson({ seed = 0, preset = 'casual', outfit = null } = {}) {
  const cast = Object.hasOwn(CAST, preset) ? CAST[preset] : null; const def = cast || (Object.hasOwn(PRESETS, preset) ? PRESETS[preset] : null);
  if (!def) throw new Error('unknown character preset: ' + preset);
  if (typeof outfit === 'string' && !Object.hasOwn(OUTFITS, outfit)) throw new Error('unknown outfit: ' + outfit);
  const r = new RandomStream(hash32(hashString(preset), cast ? 0 : seed));
  // One value per question, always asked in the same order: adding clothes never changes the face.
  const female = r.next() < (cast ? def.female : def.female ?? 0.5);
  const age = Math.round(typeof def.age === 'number' ? def.age : draw(r, def.age));
  const old = Math.max(0, age - 55) / 30;
  const tall = Math.min(1.95, Math.max(1.5, r.gauss(female ? 1.63 : 1.755, 0.062) - old * 0.03));
  const height = typeof def.height === 'number' ? def.height : def.height ? draw(r, def.height) : tall;
  const heavy = Math.min(1.32, Math.max(0.86, r.gauss(0.99 + Math.max(0, age - 30) * 0.0025, 0.085)));
  const girth = typeof def.build === 'number' ? def.build : def.build ? draw(r, def.build) : heavy;
  const fit = Math.min(1, Math.max(0, (def.fit ?? 0.25) + (cast ? 0 : r.range(-0.2, 0.3))));
  const bellyDraw = r.next(); const v = () => (cast ? 0 : r.gauss(0, 1));
  const shape = {
    height, girth, muscle: female ? fit * 0.3 : fit,
    legs: 1 + 0.012 * v(), head: 1 + 0.018 * v(),
    shoulders: (def.shoulders ?? 1) * (female ? 0.885 : 1.02 + 0.03 * fit) + 0.02 * v(),
    hips: (female ? 1.07 : 0.97) + 0.02 * v(),
    waist: female ? 0.9 + Math.max(0, girth - 1) * 0.35 : 0.98,
    belly: def.belly ?? Math.max(0, (girth - 1.02) * 2.4 + old * 0.2 + (bellyDraw - 0.6) * 0.3),
    bust: female ? def.bust ?? Math.min(1.1, Math.max(0.35, 0.62 + (girth - 1) * 1.6 + 0.12 * v())) : 0,
  };
  let skin = def.skin ?? r.pick(def.skins || SKINS); const dark = (skin >> 16) < 0xA8;
  const tan = r.next() * (def.tan || 0); const burn = def.burn ? (cast ? def.burn : r.next() * def.burn) : 0;
  skin = mixHex(mixHex(skin, 0x9A5F3C, tan * 0.6), 0xD9735C, burn * 0.5);
  const drawn = r.pick(def.hairs || HAIRS); const natural = dark ? HAIRS[0] : drawn; const greying = Math.min(1, Math.max(0, (age - 38) / 34 + r.range(-0.25, 0.25)));
  const style = def.hair.style || r.pick(def.hair[female ? 'f' : 'm'] || def.hair.f || def.hair.m);
  const dyed = female && r.chance(0.55);
  const hairColor = def.hair.color ?? mixHex(natural, 0xCFCBC4, dyed ? greying * 0.15 : greying * 0.92);
  const thin = !female && !cast && age > 45 && r.chance((age - 40) / 60);
  const beardDraw = r.next(); const beardKind = r.pick(['stubble', 'stubble', 'full', 'full', 'goatee', 'moustache']);
  const beard = cast ? def.beard || null
    : !female && beardDraw < (def.beard === true ? 0.42 : def.beard || 0) ? { kind: beardKind, color: mixHex(hairColor, 0x1C1512, 0.15) } : null;
  const face = { ...FACE };
  if (!cast) {
    Object.assign(face, {
      width: 1 + 0.03 * r.gauss(), jaw: (female ? 0.95 : 1.03) + 0.04 * r.gauss(), nose: (female ? 0.86 : 1.05) + 0.12 * r.gauss() + old * 0.12, brow: (female ? 0.75 : 1.15) + 0.15 * r.gauss(),
      browTilt: r.gauss(0, 0.5), chin: 1 + 0.3 * r.gauss(), eye: 1 + 0.05 * r.gauss(), mouth: 1 + 0.07 * r.gauss(), smile: r.range(-0.2, 0.5),
    });
    const s = new RandomStream(hash32(hashString(preset), seed, 31)); const g = (sd, most) => Math.max(-most, Math.min(most, s.gauss(0, sd)));   // its own numbers: what else is drawn stays
    Object.assign(face, { noseLong: g(0.5, 1.1), bridge: 0.5 + g(0.3, 0.6), nostrils: 1 + g(0.11, 0.24) + (dark ? 0.1 : 0), lips: 1 + g(0.2, 0.4) + (dark ? 0.22 : 0), slant: g(0.6, 1.3), cleft: !female && s.chance(0.25) ? s.range(0.4, 1) : 0 });
    face.jaw += g(0.035, 0.08); face.width += g(0.02, 0.045); face.chin += g(0.2, 0.45);
  } else Object.assign(face, female ? { jaw: 0.95, nose: 0.88, brow: 0.8 } : { jaw: 1.03, brow: 1.15 }, def.face);
  const eyes = def.eyes ?? r.pick(EYES);
  const lips = def.lips ?? (female && age < 70 && r.chance(0.3) ? r.pick([0xA8383C, 0xB85A50, 0x9A3A50]) : null);

  const person = {
    preset, seed: cast ? 0 : seed, name: cast ? def.name : null, female, age, height, shape, skin, eyes, lips, face, beard,
    hair: { style: thin ? r.pick(['receding', 'bald', 'grey']) : style, color: hairColor, tip: def.hair.tip },
    stoop: Math.max(0, age - 62) / 24,
    // How this person moves: factors for the arms, the hips, the step rate; a phase of its own.
    manner: { arms: 1 + 0.12 * v(), sway: female ? 1.35 : 0.9, phase: r.next(), tempo: 1 + 0.03 * v(), drift: r.range(-1, 1) },
    outfit: dress(new RandomStream(hash32(hashString(preset), cast ? 0 : seed, 77)), def, female, outfit),
  };
  return person;
}

function dress(r, def, female, outfit) {
  const base = typeof def.outfit === 'string' ? def.outfit : null;
  const name = typeof outfit === 'string' ? outfit : base;
  let spec = name ? OUTFITS[name] : def.outfit;
  if (spec.m || spec.f) spec = r.pick(spec[female ? 'f' : 'm'] || spec.m || spec.f);
  if (Array.isArray(spec)) spec = r.pick(spec);
  const whole = spec;
  if (outfit && typeof outfit === 'object') spec = { ...spec, ...outfit };
  const o = draw(r, spec);
  for (const part of ['top', 'bottom', 'over']) {             // 'over', 'top': the colour of another part
    const from = o[part]?.color;
    if (from !== 'over' && from !== 'top' && from !== 'bottom') continue;
    // That part may have been taken off, or replaced by one without a colour: then the colour it had.
    let color = o[from]?.color;
    if (typeof color !== 'number') color = draw(r, whole[from])?.color;
    o[part].color = typeof color === 'number' ? color : 0x3B4654;
  }
  checkOutfit(o);
  o.items = (o.items || []).map((i) => {
    const goods = GOODS[{ tote: 'bag', briefcase: 'bag' }[i.kind] || i.kind];
    const [color, tint] = goods ? r.pick(goods) : [undefined, undefined];
    return { color, tint, ...i };
  });
  return o;
}

/**
 * The class table of the terrain material: how each of the 26 surface classes looks. One authored
 * entry per class; `classUniforms` packs them into the `uTerClass` uniform array. Runs in Node.
 *
 * Uniform vectors are scarce (WebGL 2 promises a fragment shader 224), so the tables travel as 16-bit floats, two to a number:
 * the shader takes them apart with `unpackHalf2x16`. They keep 11 bits, which is an eighth of a step of the screen or less.
 */
import { Color, DataUtils } from 'three';
import { LAYERS } from '../../gfx/matlib/layers.js';

/**
 * a, b: the two tones that large-scale noise mixes (sRGB). c, accent: third tone and its share where the
 * second detail channel is 1 (chips in asphalt, dark setts, pebbles, dry blades). rough: dry
 * roughness. detail: layer of the material library (src/gfx/matlib), tile: metres one repeat covers. contrast: strength of the detail in
 * the albedo. bump: strength of its normals. soak: how much water darkens it (0 metal … 1 dry earth).
 */
export const LOOKS = {
  ground: { a: '#a3936c', b: '#8c875a', c: '#c0b288', accent: 0.35, rough: 0.96, detail: 'soil', tile: 3.4, contrast: 0.6, bump: 0.9, soak: 0.8 },
  sea: { a: '#a59a78', b: '#8a8a70', c: '#c9c2a4', accent: 0.2, rough: 0.9, detail: 'sand', tile: 7, contrast: 0.2, bump: 0.5, soak: 0 },
  sand: { a: '#dccb9f', b: '#d0bb8e', c: '#f3ebd6', accent: 0.75, rough: 0.95, detail: 'sand', tile: 5, contrast: 0.2, bump: 0.7, soak: 1 },
  rock: { a: '#a89d88', b: '#8d8371', c: '#c4b9a2', accent: 0.35, rough: 0.92, detail: 'rock', tile: 6, contrast: 0.7, bump: 1.1, soak: 0.75 },
  lawn: { a: '#5f7639', b: '#728244', c: '#a59a62', accent: 0.35, rough: 0.94, detail: 'grass', tile: 2.6, contrast: 0.55, bump: 0.9, soak: 0.35 },
  meadow: { a: '#928a55', b: '#7b8049', c: '#bdb07c', accent: 0.6, rough: 0.96, detail: 'grass', tile: 3.4, contrast: 0.6, bump: 1, soak: 0.5 },
  scrub: { a: '#6f7a46', b: '#8f8457', c: '#a99b6c', accent: 0.45, rough: 0.96, detail: 'litter', tile: 5, contrast: 0.6, bump: 0.7, soak: 0.5 },
  forest: { a: '#5a573a', b: '#4b5533', c: '#7d6b48', accent: 0.45, rough: 0.96, detail: 'litter', tile: 3.4, contrast: 0.6, bump: 0.7, soak: 0.6 },
  farmland: { a: '#a48d5f', b: '#b3a366', c: '#c9bb80', accent: 0.35, rough: 0.96, detail: 'soil', tile: 5, contrast: 0.5, bump: 1, soak: 0.8 },
  dirt: { a: '#a68a62', b: '#94794f', c: '#c3ad86', accent: 0.4, rough: 0.95, detail: 'soil', tile: 4, contrast: 0.55, bump: 1, soak: 0.9 },
  asphalt: { a: '#626366', b: '#545558', c: '#97948d', accent: 0.35, rough: 0.9, detail: 'asphalt', tile: 1.9, contrast: 0.4, bump: 0.55, soak: 0.8 },
  pavement: { a: '#c2bbab', b: '#b2aa99', c: '#89826f', accent: 0.3, rough: 0.82, detail: 'calcada', tile: 3, contrast: 0.42, bump: 0.8, soak: 0.5 },
  plaza: { a: '#c6bfaf', b: '#b8b09f', c: '#958e7f', accent: 0.25, rough: 0.72, detail: 'calcada', tile: 3, contrast: 0.42, bump: 0.75, soak: 0.45 },
  concrete: { a: '#aaa598', b: '#979286', c: '#79756b', accent: 0.3, rough: 0.88, detail: 'concrete', tile: 4, contrast: 0.26, bump: 0.45, soak: 0.7 },
  ballast: { a: '#837b70', b: '#6f675d', c: '#a59b8d', accent: 0.4, rough: 0.95, detail: 'stones', tile: 2.6, contrast: 0.62, bump: 2, soak: 0.6 },
  garden: { a: '#6a7842', b: '#837f4f', c: '#a69766', accent: 0.45, rough: 0.95, detail: 'grass', tile: 3, contrast: 0.62, bump: 1, soak: 0.45 },
  golf: { a: '#5f8544', b: '#6a8c4c', c: '#879a5c', accent: 0.12, rough: 0.9, detail: 'turf', tile: 2.2, contrast: 0.32, bump: 0.5, soak: 0.3 },
  pitch: { a: '#54774a', b: '#4c6f43', c: '#7d9468', accent: 0.15, rough: 0.9, detail: 'turf', tile: 2, contrast: 0.3, bump: 0.5, soak: 0.4 },
  water: { a: '#3f6f78', b: '#4a7a7c', c: '#5d8c8c', accent: 0, rough: 0.12, detail: 'noise', tile: 8, contrast: 0, bump: 0, soak: 0 },
  dune: { a: '#d6c59a', b: '#bcb07e', c: '#9da067', accent: 0.35, rough: 0.96, detail: 'sand', tile: 6, contrast: 0.17, bump: 0.9, soak: 0.9 },
  parking: { a: '#6b6c6e', b: '#5d5e60', c: '#97948d', accent: 0.35, rough: 0.9, detail: 'asphalt', tile: 2.1, contrast: 0.4, bump: 0.55, soak: 0.8 },
  track: { a: '#4b4c4f', b: '#434447', c: '#77767a', accent: 0.3, rough: 0.86, detail: 'asphalt', tile: 2.2, contrast: 0.3, bump: 0.4, soak: 0.6 },
  bare: { a: '#b19c7c', b: '#a08c6c', c: '#cbbb9d', accent: 0.35, rough: 0.96, detail: 'soil', tile: 4.5, contrast: 0.58, bump: 1, soak: 0.9 },
  pool: { a: '#5bb6c6', b: '#6cc2cf', c: '#9adbe2', accent: 0, rough: 0.1, detail: 'noise', tile: 6, contrast: 0, bump: 0, soak: 0 },
  gravel: { a: '#b9ab8f', b: '#aa9b7f', c: '#d6ccb6', accent: 0.4, rough: 0.95, detail: 'stones', tile: 1.7, contrast: 0.3, bump: 1, soak: 0.7 },
  cobble: { a: '#8b857b', b: '#7a756c', c: '#5e5a55', accent: 0.35, rough: 0.74, detail: 'cobble', tile: 3, contrast: 0.42, bump: 1.4, soak: 0.55 },
};

/** Whether `name` is a surface class with a look; false for names every object inherits. */
export const hasLook = (name) => Object.hasOwn(LOOKS, name);

/** Rows (uvec4) of a class in `uTerClass`. */
export const STRIDE = 2;

/** The nearest 16-bit float. three's own conversion cuts off instead of rounding. */
function half(value) {
  const h = DataUtils.toHalfFloat(value);
  const off = (x) => Math.abs(DataUtils.fromHalfFloat(x) - value);
  return off(h + 1) < off(h) ? h + 1 : h;
}

/** @param {ArrayLike<number>} values an even number of them @returns {Uint32Array} what `unpackHalf2x16` takes apart, filled up to whole rows of four */
export function packHalves(values) {
  const out = new Uint32Array(4 * Math.ceil(values.length / 8));
  for (let i = 0; i < values.length; i++) out[i >> 1] |= half(values[i]) << (i & 1 ? 16 : 0);
  return out;
}

/**
 * Pack the table for the shader, in the order of the class ids:
 * [a, rough] [b, detail layer] [c, accent] [100 · tile, contrast, bump, soak]. Colours are linear. The tile is a whole number of
 * centimetres because it must be exact: it is multiplied with places kilometres from the origin.
 * @param {object[]} surface `world.classes.surface`
 * @param {(name: string) => number} layer number of a layer in the texture (`matlib.layer`)
 * @returns {Uint32Array} `packHalves` of 16 numbers a class
 */
export function classUniforms(surface, layer) {
  return packHalves(surface.flatMap(({ name }) => {
    if (!hasLook(name)) throw new Error(`terrain has no look for surface class ${name}`);
    const k = LOOKS[name];
    const tile = Math.round(100 * k.tile);
    if (Math.abs(tile - 100 * k.tile) > 1e-6 || tile > 2048) throw new RangeError(`terrain: tile of ${name} must be whole centimetres, at most 20.48 m`);
    const colour = (hex) => new Color(hex).toArray();
    return [...colour(k.a), k.rough, ...colour(k.b), layer(k.detail), ...colour(k.c), k.accent, tile, k.contrast, k.bump, k.soak];
  }));
}

/**
 * Average lightness and mask of the detail layer of each class, by id: what stands for it where it is no longer read.
 * @returns {Uint32Array} one number a class, `packHalves` of the two
 */
export function detailMeans(surface) {
  const mean = Object.fromEntries(LAYERS.filter((l) => l.mean).map((l) => [l.name, l.mean]));
  return packHalves(surface.flatMap((c) => mean[LOOKS[c.name].detail]));
}

/** Colours of the classes on the map, for `terrain.showClasses`. @returns {Uint32Array} 0xRRGGBB a class, sRGB, filled up to whole rows of four */
export function flatColours(surface) {
  const out = new Uint32Array(4 * Math.ceil(surface.length / 4));
  surface.forEach((c, id) => { out[id] = new Color(c.color).getHex(); });
  return out;
}

/** Average colour of a class as the shader paints it, linear. */
export function meanColour(name) {
  const k = LOOKS[name];
  if (!hasLook(name)) throw new RangeError(`unknown surface class ${name}`);
  return new Color(k.a).lerp(new Color(k.b), 0.5).lerp(new Color(k.c), 0.25 * k.accent);
}

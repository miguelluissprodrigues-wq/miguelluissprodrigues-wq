/**
 * What a surface of a landmark is made of: the byte codes that the one shared material reads
 * (`material.js`), window patterns and a few colours. Pure data, no three.
 */

/** `aLook.x`: kind of surface. */
export const KIND = {
  PLAIN: 0, ASHLAR: 1, RUBBLE: 2, TILE: 3, RIBBED: 4, PAINT: 5, WOOD: 6, GLASS: 7, WINDOWS: 8, SIGN: 9,
  AWNING: 10, GLOW: 11, MESH: 12, AZULEJO: 13, GRAVEL: 14, SEATS: 15, LEAVES: 16, POOL: 17, PAVE: 18, BARS: 19,
};

/**
 * Window patterns: width, height, sill, frame (metres); arch 0…1, panes across and up, share of windows lit at night.
 * A `WINDOWS` surface has its u in bays and its v in storeys.
 */
export const WINDOW = [
  { name: 'classic', size: [1.15, 1.9, 0.8, 0.18], more: [0, 2, 3, 0.4] },
  { name: 'arched', size: [1.5, 2.5, 0.15, 0.2], more: [1, 2, 3, 0.7] },
  { name: 'ribbon', size: [9, 1.5, 0.95, 0.05], more: [0, 3, 1, 0.5] },
  { name: 'curtain', size: [9, 9, 0, 0], more: [0, 2, 2, 0.75] },
  { name: 'balcony', size: [3.0, 2.3, 0.08, 0.05], more: [0, 3, 1, 0.4] },
  { name: 'loophole', size: [0.7, 0.9, 1.4, 0.16], more: [0, 2, 2, 0.35] },
  { name: 'church', size: [1.0, 2.3, 2.4, 0.2], more: [1, 2, 4, 0.8] },
  { name: 'slot', size: [0.6, 9, 0, 0.04], more: [0, 1, 6, 0.8] },
  { name: 'strip', size: [9, 1.0, 3.0, 0.05], more: [0, 4, 1, 0.3] },
  { name: 'garage', size: [4.6, 3.6, 0, 0.12], more: [0, 1, 7, 0] },
];
/** Pattern name → index in `WINDOW`. */
export const PATTERN = Object.fromEntries(WINDOW.map((w, i) => [w.name, i]));

const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));

/**
 * A look: four bytes of code and four of colour. `a`, `b`, `w` mean what the kind says:
 * WINDOWS a pattern, b storey height / 0.05 m, w bay width / 0.05 m; GLOW a strength (1/16), b 1 = also by day;
 * SIGN a light at night (1/64); AWNING a stripe width / 0.01 m; MESH a height / 0.05 m, b 1 = net, 0 = wire;
 * BARS a height / 0.05 m, b spacing / 0.01 m; AZULEJO a 1 = green instead of blue.
 * @param {number} kind @param {string} color sRGB hex @param {{ seed?: number, a?: number, b?: number, w?: number }} [o]
 */
export function look(kind, color, { seed = 0, a = 0, b = 0, w = 0 } = {}) {
  return { code: [kind, byte(seed) & 255, byte(a), byte(b)], color: [...rgb(color), byte(w)] };
}

/** Colours used by more than one model. */
export const C = {
  white: '#f2eee4', cream: '#ecdfbd', limestone: '#d6ccb4', stone: '#b9a988', clay: '#b9694a', cobalt: '#1f4e8c', red: '#a5342b',
  iron: '#33393d', glass: '#5d7480', concrete: '#a9a59b', zinc: '#9aa3a8', wood: '#8a6242', dark: '#23272a', green: '#2c5a46',
};

/** Ready-made looks. */
export const L = {
  white: look(KIND.PLAIN, C.white), limestone: look(KIND.ASHLAR, C.limestone), trim: look(KIND.PLAIN, C.limestone, { seed: 7 }),
  rubble: look(KIND.RUBBLE, C.stone), tile: look(KIND.TILE, C.clay), gravel: look(KIND.GRAVEL, '#aba69a'),
  concrete: look(KIND.PLAIN, C.concrete, { seed: 3 }), pave: look(KIND.PAVE, '#cdc5b2'), glass: look(KIND.GLASS, C.glass),
  iron: look(KIND.PAINT, C.iron), wood: look(KIND.WOOD, C.wood), dark: look(KIND.PLAIN, C.dark), cobalt: look(KIND.PAINT, C.cobalt),
  paintWhite: look(KIND.PAINT, '#f4f2ec'), red: look(KIND.PAINT, C.red), zinc: look(KIND.PAINT, C.zinc), leaves: look(KIND.LEAVES, '#4c6b34'),
  lamp: look(KIND.GLOW, '#ffd9a0', { a: 80 }), dim: look(KIND.GLOW, '#ffc47e', { a: 26 }),
};

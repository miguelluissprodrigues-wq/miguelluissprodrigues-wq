/**
 * The words an outfit may use, and the check of a drawn outfit. Three-free.
 * It runs when a person is made, so that a wrong word shows at the `create` that contains it, not when the mesh is built.
 */

import { linear, mixHex } from './mesh/builder.js';

/** `kind` by part. */
export const KINDS = {
  top: ['tee', 'polo', 'shirt', 'blouse', 'knit', 'tank', 'bikini', 'swimsuit', 'bare'],
  over: ['blazer', 'cardigan', 'overshirt', 'jacket', 'gilet', 'hivis', 'overall', 'tied', 'plate', 'parka'],
  bottom: ['trousers', 'leggings', 'shorts', 'trunks', 'dungarees', 'skirt', 'dress'],
  shoes: ['sneaker', 'shoe', 'boot', 'sandal', 'flipflop', 'bare'],
  hat: ['cap', 'visor', 'straw', 'bucket', 'flatcap', 'police', 'hardhat', 'chef', 'scarf', 'band', 'helmet', 'beret', 'tactical'],
  glasses: ['sun', 'clear'],
  items: ['bag', 'tote', 'briefcase', 'backpack', 'camera', 'towel', 'cloth', 'belt', 'dutybelt', 'radio', 'lanyard', 'tie', 'cravat', 'pocket',
    'chain', 'watch', 'earrings', 'headphones', 'gloves', 'stick', 'trolley', 'holster', 'kneepads', 'balaclava', 'patch', 'epaulettes', 'sash', 'nocollar'],
};
const PATTERN_TYPES = ['stripe', 'pinstripe', 'check', 'dots', 'floral'];
/** What a garment is made of; left out: what its kind is usually made of. */
const FABRICS = ['jersey', 'poplin', 'denim', 'wool', 'nylon', 'leather', 'knit', 'canvas', 'lycra'];
const CUTS = ['slim', 'regular', 'wide'];
const COLORS = ['color', 'trim', 'sole', 'sock', 'lens', 'tint'];
const NUMBERS = ['sleeve', 'length', 'flare', 'scale'];
/** Lengths that a mesh cannot be made without. */
const DEFAULTS = { shorts: { length: 0.54 }, skirt: { length: 0.5, flare: 0.03 }, dress: { length: 0.45, flare: 0.05 } };

const LIFT = 4.6; const GREY = 0xC3CDD3;
const light = (c) => { const [r, g, b] = linear(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05; };
/** `color`, mixed with a light grey until it is `LIFT` times as light as `dark`. */
function lighter(color, dark) { for (let k = 0; k < 1; k += 0.05) { const c = mixHex(color, GREY, k); if (light(c) >= LIFT * light(dark)) return c; } return GREY; }
const fail = (where, what, words) => { throw new Error(`outfit ${where}: ${what}${words ? ', use one of ' + words.join(' ') : ''}`); };

function garment(where, g) {
  if (typeof g !== 'object' || g === null) fail(where, `expected an object, got ${JSON.stringify(g)}`);
  for (const n of COLORS) if (g[n] !== undefined && g[n] !== null && !(Number.isInteger(g[n]) && g[n] >= 0 && g[n] <= 0xFFFFFF)) fail(where, `${n} must be a number 0xRRGGBB, got ${JSON.stringify(g[n])}`);
  for (const n of NUMBERS) if (g[n] !== undefined && !Number.isFinite(g[n])) fail(where, `${n} must be a number, got ${JSON.stringify(g[n])}`);
  if (g.cut !== undefined && !CUTS.includes(g.cut)) fail(where, `unknown cut '${g.cut}'`, CUTS);
  if (g.fabric !== undefined && !FABRICS.includes(g.fabric)) fail(where, `unknown fabric '${g.fabric}'`, FABRICS);
  if (g.pattern) { if (!PATTERN_TYPES.includes(g.pattern.type)) fail(where, `unknown pattern '${g.pattern.type}'`, PATTERN_TYPES); garment(where + ' pattern', g.pattern); }
}

/**
 * Check a drawn outfit and fill in what may be left out: no `top` is a bare chest, no `shoes` bare feet.
 * @param {object} o changed in place @throws {Error} that names the part and the words that exist
 */
export function checkOutfit(o) {
  for (const part of Object.keys(o)) if (part !== 'apron' && !Object.hasOwn(KINDS, part)) fail(part, 'unknown part', [...Object.keys(KINDS), 'apron']);
  if (!o.bottom) fail('bottom', 'cannot be left out', KINDS.bottom);
  if (!o.shoes) o.shoes = { kind: 'bare' };
  if (!o.top && o.bottom.kind !== 'dress') o.top = { kind: 'bare' };
  for (const part of ['top', 'over', 'bottom', 'shoes', 'hat', 'glasses']) {
    const g = o[part];
    if (!g) continue;
    if (!KINDS[part].includes(g.kind)) fail(part, `unknown kind '${g.kind}'`, KINDS[part]);
    garment(part, g);
    for (const [n, v] of Object.entries(DEFAULTS[g.kind] || {})) g[n] ??= v;
  }
  // What shows under a protective vest is lighter than the vest: the one is read against the other, from afar too.
  if (o.over?.kind === 'plate') for (const g of [o.top, o.bottom]) if (g && g.color !== undefined) g.color = lighter(g.color, o.over.color ?? 0x1B2430);
  if (o.apron) { garment('apron', o.apron); if (o.apron.length === undefined) o.apron.length = 0.45; }
  if (o.items && !Array.isArray(o.items)) fail('items', 'expected a list');
  for (const i of o.items || []) { if (!KINDS.items.includes(i.kind)) fail('items', `unknown item '${i.kind}'`, KINDS.items); garment('items ' + i.kind, i); }
}

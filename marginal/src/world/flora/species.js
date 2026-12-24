/**
 * Plant types: the 14 placed species of `classes.treeSpecies`, the wild and garden shrubs of the
 * scatter, and the clumps that stand for a piece of wood at a distance (three-free).
 *
 * A `type` is an index into `TYPES`; types 0…13 are the ids of `treeSpecies`.
 */

/**
 * Variants per species: those that stand in rows along streets, or make up the woods, get two. Every variant costs a draw call
 * a level and a cascade, and a garden street holds a dozen species: with two of each it goes over the 30 calls of DESIGN A.7.
 */
const VARIANTS = { umbrellaPine: 2, plane: 2, jacaranda: 2, eucalyptus: 2 };

/** Shrubs of the scatter, sizes at scale 1. */
export const SHRUBS = [
  { name: 'lentisk', height: 1.7, crownR: 1.5, trunkR: 0 },
  { name: 'broom', height: 1.6, crownR: 1.0, trunkR: 0 },
  { name: 'hedge', height: 1.3, crownR: 0.8, trunkR: 0 },
  { name: 'oleander', height: 2.2, crownR: 1.3, trunkR: 0 },
  { name: 'pittosporum', height: 1.9, crownR: 1.25, trunkR: 0 },
  { name: 'agave', height: 1.2, crownR: 1.05, trunkR: 0 },
  { name: 'pricklyPear', height: 2.0, crownR: 1.2, trunkR: 0 },
];

/**
 * Dressing: small things and modules that are there near the camera only and have no impostor. `hedgeFace` and the
 * creepers are pieces along x for hedges and walls (`scatter.js`); `hedgeEnd` is a `hedgeFace` with leaves on its +x end too.
 * Types with the same `group` are drawn in one call: every instance carries the vertices of the whole group and shows
 * those of its own type and of the types with `all`, so a group holds small things of about the same size.
 */
export const DRESS = [
  { name: 'lavender', height: 0.62, crownR: 0.5, trunkR: 0, group: 'herbs' },
  { name: 'aloe', height: 0.75, crownR: 0.45, trunkR: 0 },
  { name: 'bedWarm', height: 0.42, crownR: 0.55, trunkR: 0, group: 'herbs' },
  { name: 'bedCool', height: 0.4, crownR: 0.55, trunkR: 0, group: 'herbs' },
  { name: 'weed', height: 0.28, crownR: 0.24, trunkR: 0, group: 'herbs' },
  { name: 'litterDry', height: 0.027, crownR: 0.6, trunkR: 0, group: 'herbs' },
  { name: 'litterViolet', height: 0.027, crownR: 0.6, trunkR: 0, group: 'herbs' },
  { name: 'hedgeFace', height: 1.5, crownR: 0.92, trunkR: 0, group: 'hedge', all: true },
  { name: 'hedgeEnd', height: 1.5, crownR: 0.92, trunkR: 0, group: 'hedge' },
  { name: 'creeperIvy', height: 1.3, crownR: 1.05, trunkR: 0, group: 'creepers' },
  { name: 'creeperMagenta', height: 1.3, crownR: 1.05, trunkR: 0, group: 'creepers' },
];

/** Clumps: what grows in them, [species, share]; `size` = radius of the patch in metres. */
export const CLUMPS = [
  { name: 'clumpPine', size: 11, of: [['umbrellaPine', 5], ['maritimePine', 3]] },
  { name: 'clumpGum', size: 11, of: [['eucalyptus', 6], ['maritimePine', 2]] },
  { name: 'clumpOak', size: 11, of: [['oak', 5], ['maritimePine', 2], ['olive', 1]] },
  // Small, so that it is a heap and not a dash when seen from a hill.
  { name: 'clumpScrub', size: 3.6, of: [['lentisk', 5], ['broom', 1]] },
];

/** Species that get a level of their own for the metres next to the camera. */
export const CLOSE = new Set([
  'umbrellaPine', 'maritimePine', 'datePalm', 'fanPalm', 'plane', 'jacaranda', 'olive', 'cypress', 'eucalyptus', 'oak', 'citrus', 'bougainvillea',
]);

/** How the shadow proxy of a form looks: bottom of the crown (share of the height), kind of cell. */
const PROXY = {
  umbrella: [0.74, 0], conifer: [0.3, 0], palm: [0.66, 1], round: [0.32, 0], spread: [0.48, 0], column: [0.05, 0], shrub: [0, 0],
};

/**
 * @param {object[]} treeSpecies `world.classes.treeSpecies`
 * @returns {{ types: object[], id: Record<string, number>, rows: number, drawn: number }} `types[i]` = `{ name, height, crownR, trunkR,
 *   form, variants, base }`; `base` = the first row of the type in the table of variants. Clumps have `of`, dressing
 *   `dress: true` and the last rows, from `drawn` on: they have no impostors.
 */
export function plantTypes(treeSpecies) {
  const types = [];
  let base = 0;
  const add = (t) => {
    types.push({ ...t, base });
    base += t.variants;
  };
  for (const s of treeSpecies) {
    add({ name: s.name, height: s.height, crownR: s.crownR, trunkR: s.trunkR, form: s.form, variants: VARIANTS[s.name] || 1, proxy: PROXY[s.form] });
  }
  for (const s of SHRUBS) add({ ...s, form: 'shrub', variants: 1, proxy: PROXY.shrub });
  for (const c of CLUMPS) add({ ...c, form: 'clump', variants: 1 });
  const drawn = base;
  for (const s of DRESS) add({ ...s, form: 'shrub', variants: 1, proxy: PROXY.shrub, dress: true });
  return { types, id: Object.fromEntries(types.map((t, i) => [t.name, i])), rows: base, drawn };
}

/** Row of variant `v` of a type, any whole number. */
export function rowOf({ base, variants }, v) {
  return base + (((v % variants) + variants) % variants);
}

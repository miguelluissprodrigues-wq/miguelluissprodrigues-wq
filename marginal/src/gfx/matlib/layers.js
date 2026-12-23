/**
 * The layers of the shared material library, in order. Pure, runs in Node. Documentation: docs/systems/matlib.md.
 *
 * Common layout of a layer: R = lightness around 0.5, G = mask (chips, joints, dry blades, flakes; coverage in the decal
 * sheets), B and A = slope of the relief around 0.5 along u and v. `noise`, `setts` and `stains` have their own
 * (`layout`). `low: false`: not drawn on Low, `as` names what stands in for it there.
 */
export const LAYERS = [
  { name: 'asphalt', metres: 1.9 },
  { name: 'calcada', metres: 3 },
  { name: 'setts', metres: 3, low: false, as: 'calcada', layout: 'offset to the centre of the stone of `calcada` (R, G), its random number (B), joint 0 … top 1 (A)' },
  { name: 'cobble', metres: 3 },
  { name: 'grass', metres: 3.2 },
  { name: 'turf', metres: 2.2 },
  { name: 'soil', metres: 4 },
  { name: 'sand', metres: 5 },
  { name: 'trampled', metres: 4.5, low: false, as: 'sand' },
  { name: 'rock', metres: 7.5 },
  { name: 'strata', metres: 9, low: false, as: 'rock' },
  { name: 'litter', metres: 4 },
  { name: 'stones', metres: 2.2 },
  { name: 'concrete', metres: 4 },
  { name: 'covers', metres: 0, layout: 'four decals: manhole, gully, chamber cover, sealed cracks; G = coverage' },
  { name: 'spills', metres: 0, layout: 'four decals: oil, tyre marks, fallen leaves, damp; G = coverage' },
  { name: 'plaster', metres: 2.4, low: false, as: 'stains' },
  { name: 'roughcast', metres: 1.6, low: false, as: 'stains' },
  { name: 'flaked', metres: 2.6, low: false, as: 'stains' },
  { name: 'ashlar', metres: 2.8, low: false, as: 'stains' },
  { name: 'rubble', metres: 2.4, low: false, as: 'stains' },
  { name: 'boards', metres: 2.6, low: false, as: 'stains' },
  { name: 'ribbed', metres: 1.8, low: false, as: 'stains' },
  { name: 'stains', metres: 11, layout: 'streaks down the wall (R), damp blotches (G), hairline cracks (B), fine noise (A)' },
  { name: 'noise', metres: 83, layout: 'four smooth noises: large, large, medium, fine' },
];

/** Texels a side of every layer. */
export const layerSize = (low) => (low ? 256 : 512);

/** The layers of a tier with their index in the texture: `{ index: { [name]: number }, drawn: number[] }`, `drawn` = numbers in `LAYERS`. */
export function layout(low) {
  const drawn = LAYERS.map((_, k) => k).filter((k) => !low || LAYERS[k].low !== false);
  const index = {};
  drawn.forEach((k, i) => { index[LAYERS[k].name] = i; });
  for (const { name, as } of LAYERS) if (!Object.hasOwn(index, name)) index[name] = index[as];
  return { index, drawn };
}

/** Bytes of the texture with mips. */
export function bytes(low) {
  const size = layerSize(low);
  return (size * size * 4 * layout(low).drawn.length * 4) / 3;
}

/**
 * The knob `vehicles.light` of the pace keeper: how far from the camera the light of head lamps lies on the road. It changes `beam` in the table that the vehicle
 * visuals and the traffic read every frame, and nothing else. It is registered here, by the system that is always at the wheel, until core wires it beside the others of that
 * table (`wiring.js`); a knob of the same id registered later takes its place.
 */
/** Share of the tier's own reach on each level. */
export const LAMP_REACH = [1, 0.55];

/**
 * @param {object} ctx @param {Record<string, { beam: number }>} table `VEHICLE_KNOBS`
 * @returns {() => void} takes the knob away and gives every tier its own reach back
 */
export function lampKnob(ctx, table) {
  const own = Object.fromEntries(Object.entries(table).map(([tier, row]) => [tier, row.beam]));
  const restore = () => { for (const tier of Object.keys(own)) table[tier].beam = own[tier]; };
  ctx.i18n?.register('knobs', { en: { name: { 'vehicles-light': 'Reach of lamps on the road' } }, pt: { name: { 'vehicles-light': 'Alcance dos faróis na estrada' } } });
  const remove = ctx.gfx.knobs.register({
    id: 'vehicles.light', system: 'vehicles', label: 'knobs.name.vehicles-light', levels: ['knobs.level.full', 'knobs.level.less'], start: { low: 0, medium: 0, high: 0, ultra: 0 },
    saves: [null, { reads: 1, triangles: 1500, calls: 0, share: 0.01 }],
    apply(level, tier) { restore(); if (table[tier]) table[tier].beam = own[tier] * LAMP_REACH[level]; },
  });
  return () => { remove(); restore(); };
}

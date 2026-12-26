/**
 * Ids of the systems that exist, in registry order (DESIGN 4.2). The game imports only
 * these. Owned by the integrator. `debugworld` is for the harness only: it draws the same ground,
 * houses, sea and trees, and writes the same channels of the tile mask.
 */
export const MANIFEST = [
  'era', 'physics', 'freedrive', 'environment', 'post', 'terrain', 'ocean', 'buildings', 'flora', 'vehicles', 'characters', 'streets', 'player', 'traffic', 'peds', 'audio',
  'ui', 'landmarks', 'heat', 'police', 'combat', 'missions', 'economy', 'save', 'radio', 'voice',
];

/**
 * Bounds [min, max] of every near model, metres, mirrors included: a vehicle has them without its near
 * model being built. `tests/unit/vehiclevisual.models.test.mjs` compares them with the models and says what
 * to write here when a model changes.
 */
export const BOUNDS = {
  city_a: [[-0.906, 0, -1.837], [0.906, 1.495, 1.703]],
  hatch_a: [[-0.978, 0, -2.132], [0.978, 1.466, 1.988]],
  sedan_a: [[-0.994, 0, -2.277], [0.994, 1.451, 2.469]],
  estate_a: [[-0.994, 0, -2.277], [0.994, 1.463, 2.509]],
  suv_a: [[-1.07, 0, -2.272], [1.07, 1.687, 2.31]],
  coupe_a: [[-0.945, 0, -2.192], [0.945, 1.34, 2.294]],
  super_a: [[-1, 0, -2.427], [1, 1.139, 2.159]],
  classic_a: [[-0.842, 0, -2.053], [0.842, 1.272, 2.243]],
  pickup_a: [[-1.061, 0, -2.527], [1.061, 1.832, 2.827]],
  van_a: [[-1.144, 0, -2.615], [1.144, 2.3, 2.705]],
  minibus_a: [[-1.163, 0, -2.942], [1.163, 2.635, 3.425]],
  tuk_a: [[-0.67, 0, -1.376], [0.67, 1.8, 1.41]],
  bus_a: [[-1.623, 0, -5.376], [1.623, 3.025, 5.573]],
  scooter_a: [[-0.357, 0, -0.906], [0.357, 1.634, 0.949]],
  moto_a: [[-0.41, 0, -1.027], [0.41, 1.734, 1.027]],
  taxi_a: [[-0.994, 0, -2.277], [0.994, 1.563, 2.469]],
  police_a: [[-0.978, 0, -2.132], [0.978, 1.583, 1.99]],
  police_b: [[-1.07, 0, -2.272], [1.07, 1.775, 2.31]],
  ambulance_a: [[-1.144, 0, -2.615], [1.144, 2.384, 2.705]],
};

/** Bounds of a model name (`id` or `id:livery`): what a livery adds stands on top. */
export function boundsOf(name) {
  const [id, livery] = name.split(':');
  if (livery !== 'police') return BOUNDS[id];
  const [lo, hi] = BOUNDS[id];
  return known.get(name) ?? known.set(name, [lo, [hi[0], hi[1] + (id === 'moto_a' ? 0 : 0.12), hi[2] + (id === 'moto_a' ? 0.05 : 0)]]).get(name);
}
const known = new Map();

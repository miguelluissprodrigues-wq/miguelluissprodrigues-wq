/** Which vehicles lie on the grass (three-free). */

const VEHICLE = 2.5;                                // metres that a vehicle presses down around its middle
const taken = new Float64Array(8);                  // squared distances of the vehicles in the places

/**
 * Give the places from `start` on to the vehicles nearest to (x, z), the one the player drives before all others.
 * Allocates nothing.
 * @param {{ set(x, z, r, strength) }[]} places at most 8
 * @param {Iterable<{ object3D, followed }>} vehicles
 * @param {number} reach metres along x and z beyond which a vehicle does not count
 * @returns {number} places taken in all
 */
export function pressVehicles(places, start, vehicles, x, z, reach) {
  let n = start;
  for (const v of vehicles) {
    const at = v.object3D?.position;
    if (!at || Math.abs(at.x - x) >= reach || Math.abs(at.z - z) >= reach) continue;
    const d = v.followed ? -1 : (at.x - x) ** 2 + (at.z - z) ** 2;
    let i = n;
    while (i > start && taken[i - 1] > d) i--;
    if (i >= places.length) continue;
    if (n < places.length) n++;
    for (let k = n - 1; k > i; k--) {
      taken[k] = taken[k - 1];
      places[k].copy(places[k - 1]);
    }
    taken[i] = d;
    places[i].set(at.x, at.z, VEHICLE, 1);
  }
  return n;
}

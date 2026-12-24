/** What callers give to `flora.press` and `flora.plant`: checked at the call, before anything is changed (three-free). */

/**
 * @param {unknown} list what `press()` was given
 * @returns {object[]} its entries; throws TypeError or RangeError naming the one that is wrong
 */
export function checkPress(list) {
  if (list === null || list === undefined) return [];
  if (!Array.isArray(list)) throw new TypeError('flora.press: list must be an array of { x, z, r, strength? } or null');
  list.forEach((p, i) => {
    if (!p || typeof p !== 'object') throw new TypeError(`flora.press: list[${i}] is ${p}, not { x, z, r, strength? }`);
    for (const key of ['x', 'z', 'r']) if (!Number.isFinite(p[key])) throw new TypeError(`flora.press: list[${i}].${key} is ${p[key]}, not a finite number`);
    if (!(p.r > 0)) throw new RangeError(`flora.press: list[${i}].r is ${p.r}, not above 0`);
    if (p.strength !== undefined && !(p.strength >= 0 && p.strength <= 1)) throw new RangeError(`flora.press: list[${i}].strength is ${p.strength}, not 0…1`);
  });
  return list;
}

/**
 * @param {unknown} list what `plant()` was given
 * @param {{ types: object[], id: Record<string, number> }} plants `plantTypes(…)`
 */
export function checkPlants(list, { types, id }) {
  if (list === null || list === undefined) return;
  if (!Array.isArray(list)) throw new TypeError('flora.plant: list must be an array of { type, x, z, … } or null');
  list.forEach((p, i) => {
    if (!p || typeof p !== 'object') throw new TypeError(`flora.plant: list[${i}] is ${p}, not { type, x, z, … }`);
    if (!Object.hasOwn(id, p.type)) throw new RangeError(`flora.plant: list[${i}].type: unknown type ${p.type}; one of ${types.map((o) => o.name).join(', ')}`);
    for (const key of ['x', 'z', 'y', 'scale', 'turn', 'variant', 'tint']) {
      const v = p[key];
      if ((v === undefined || v === null) && key !== 'x' && key !== 'z') continue;
      if (!Number.isFinite(v)) throw new TypeError(`flora.plant: list[${i}].${key} is ${v}, not a finite number`);
    }
    if (p.scale <= 0 && p.scale !== null) throw new RangeError(`flora.plant: list[${i}].scale is ${p.scale}, not above 0`);
    if (p.tint < 0 || p.tint > 1) throw new RangeError(`flora.plant: list[${i}].tint is ${p.tint}, not 0…1`);
    if (p.variant % 1) throw new RangeError(`flora.plant: list[${i}].variant is ${p.variant}, not a whole number`);
  });
}

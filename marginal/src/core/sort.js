/**
 * Stable insertion sort in place, for the short lists of per-frame code: unlike
 * `Array.prototype.sort` it allocates nothing.
 * @template T
 * @param {T[]} list
 * @param {(a: T, b: T) => number} compare
 * @returns {T[]} the same list
 */
export function sortInPlace(list, compare) {
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    let k = i - 1;
    while (k >= 0 && compare(list[k], item) > 0) {
      list[k + 1] = list[k];
      k--;
    }
    list[k + 1] = item;
  }
  return list;
}

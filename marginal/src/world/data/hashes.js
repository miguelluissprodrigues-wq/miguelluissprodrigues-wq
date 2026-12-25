/**
 * `hash32` of core with the same results and without the list that a rest parameter makes for every call: the builders and the planting ask for some
 * hundred thousand hashes a tile. Up to six integers.
 */
function mix(h, k) {
  k = Math.imul(k, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  h ^= Math.imul(k, 0x1b873593);
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

/** Hash integers (taken modulo 2^32) to an unsigned 32-bit integer. */
export function hash32(a, b, c, d, e, f) {
  const n = arguments.length;
  let h = mix(0x9747b28c, a | 0);
  if (n > 1) h = mix(h, b | 0);
  if (n > 2) h = mix(h, c | 0);
  if (n > 3) h = mix(h, d | 0);
  if (n > 4) h = mix(h, e | 0);
  if (n > 5) h = mix(h, f | 0);
  h ^= n * 4;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * `hash32(a, b, c, d)` into `HASH[0]`. A number of 32 bits that a function returns is an object for the garbage collector wherever the compiler does not
 * build the one function into the other; the loops that plant ask for thousands of them a frame.
 */
export const HASH = new Uint32Array(1);
export function hashOf4(a, b, c, d) {
  let h = mix(0x9747b28c, a | 0);
  h = mix(h, b | 0);
  h = mix(h, c | 0);
  h = mix(h, d | 0);
  h ^= 16;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  HASH[0] = h ^ (h >>> 16);
}

/** `hash32(a, b, c)` into `HASH[0]`. */
export function hashOf3(a, b, c) {
  let h = mix(0x9747b28c, a | 0);
  h = mix(h, b | 0);
  h = mix(h, c | 0);
  h ^= 12;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  HASH[0] = h ^ (h >>> 16);
}

/** `hash32(a, b)` into `HASH[0]`. */
export function hashOf2(a, b) {
  let h = mix(0x9747b28c, a | 0);
  h = mix(h, b | 0);
  h ^= 8;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  HASH[0] = h ^ (h >>> 16);
}

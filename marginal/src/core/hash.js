/**
 * Deterministic hashing and pseudo-random numbers (DESIGN 3). World generation derives all
 * variety from these, never from Math.random(). Three-free, runs in Node.
 */

function mix(h, k) {
  k = Math.imul(k, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  h ^= Math.imul(k, 0x1b873593);
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function finish(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Hash integers (taken modulo 2^32) to an unsigned 32-bit integer. @param {...number} ints */
export function hash32(...ints) {
  let h = 0x9747b28c;
  for (let i = 0; i < ints.length; i++) h = mix(h, ints[i] | 0);
  return finish(h ^ (ints.length * 4));
}

/** Hash a string (UTF-16 code units) to an unsigned 32-bit integer. @param {string} s */
export function hashString(s) {
  let h = 0x2f0b4a27;
  for (let i = 0; i < s.length; i++) h = mix(h, s.charCodeAt(i));
  return finish(h ^ s.length);
}

/** @param {number} seed unsigned 32-bit @returns {() => number} generator of numbers in [0, 1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random stream with the usual helpers. Created by `ctx.rng.stream(...)`. */
export class RandomStream {
  constructor(seed) {
    this.next = mulberry32(seed);
  }

  /** Uniform in [min, max). */
  range(min, max) {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max], both included. */
  int(min, max) {
    return min + Math.floor((max - min + 1) * this.next());
  }

  /** True with probability p. */
  chance(p) {
    return this.next() < p;
  }

  /** One element of a non-empty array. */
  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }

  /** Index drawn in proportion to non-negative weights; -1 when they sum to 0. */
  weighted(weights) {
    let sum = 0;
    for (const w of weights) sum += w;
    if (!(sum > 0)) return -1;
    let r = this.next() * sum;
    let last = -1;
    for (let i = 0; i < weights.length; i++) {
      if (!(weights[i] > 0)) continue;
      last = i;
      r -= weights[i];
      if (r < 0) return i;
    }
    return last;
  }

  /** Normal distribution. */
  gauss(mean = 0, deviation = 1) {
    const u = 1 - this.next();
    return mean + deviation * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }

  /** Shuffle an array in place and return it. */
  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}

/**
 * `ctx.rng`.
 * @param {number} seed world seed
 * @returns {{ seed: number, hash: (...keys: (number|string)[]) => number,
 *   value: (...keys: (number|string)[]) => number, stream: (...keys: (number|string)[]) => RandomStream }}
 */
export function createRng(seed) {
  const hash = (...keys) => hash32(seed, ...keys.map((k) => (typeof k === 'string' ? hashString(k) : k)));
  return {
    seed,
    hash,
    value: (...keys) => hash(...keys) / 4294967296,
    stream: (...keys) => new RandomStream(hash(...keys)),
  };
}

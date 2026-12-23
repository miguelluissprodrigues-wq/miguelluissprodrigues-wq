/**
 * The second way to inflate a zlib stream (RFC 1950, 1951), in plain JavaScript: used when `DecompressionStream` is missing,
 * fails, or gives bytes that do not match the checksum of the stream. About ten times slower than the browser's own.
 */

const LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAX_BITS = 15;

/** Decoding table of a code: index = the next 15 bits of the stream, value = symbol << 4 | length; 0 = no such code. */
function table(lengths) {
  const count = new Uint16Array(MAX_BITS + 1);
  for (const l of lengths) count[l]++;
  count[0] = 0;
  const next = new Uint16Array(MAX_BITS + 2);
  for (let l = 1; l <= MAX_BITS; l++) next[l + 1] = (next[l] + count[l]) << 1;
  const out = new Uint16Array(1 << MAX_BITS);
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s];
    if (!l) continue;
    let code = next[l]++;
    let reversed = 0;
    for (let i = 0; i < l; i++, code >>= 1) reversed = (reversed << 1) | (code & 1);
    for (let i = reversed; i < out.length; i += 1 << l) out[i] = (s << 4) | l;
  }
  return out;
}

/** Adler-32 of `bytes`, unsigned. */
export function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length;) {
    const end = Math.min(i + 3800, bytes.length);  // no overflow of 32 bits within that many
    for (; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** The checksum a zlib stream ends with. */
export function zlibChecksum(z) {
  const p = z.length - 4;
  return ((z[p] << 24) | (z[p + 1] << 16) | (z[p + 2] << 8) | z[p + 3]) >>> 0;
}

/**
 * @param {Uint8Array} z zlib stream
 * @param {number} size length of the result; a stream of another length throws
 * @returns {Uint8Array}
 */
export function inflateSlow(z, size) {
  if ((z[0] & 15) !== 8 || ((z[0] << 8) | z[1]) % 31 || z[1] & 32) throw new Error('inflate: not a zlib stream');
  const out = new Uint8Array(size);
  let p = 2;
  let held = 0;                                    // bits not yet used, lowest first
  let n = 0;
  let o = 0;
  const fill = (want) => {
    while (n < want) {
      held |= (p < z.length ? z[p] : 0) << n;
      p++;
      n += 8;
    }
    if (p > z.length + 4) throw new Error('inflate: stream ends early');
  };
  const bits = (want) => {
    if (!want) return 0;
    fill(want);
    const v = held & ((1 << want) - 1);
    held >>>= want;
    n -= want;
    return v;
  };
  const symbol = (t) => {
    fill(MAX_BITS);
    const v = t[held & 0x7fff];
    if (!v) throw new Error('inflate: bad code');
    held >>>= v & 15;
    n -= v & 15;
    return v >> 4;
  };
  let fixed = null;
  for (let last = 0; !last;) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      held >>>= n & 7;
      n -= n & 7;
      const length = bits(16);
      if ((length ^ bits(16)) !== 0xffff) throw new Error('inflate: bad stored block');
      p -= n >> 3;                                 // whole bytes read ahead go back
      held = 0;
      n = 0;
      if (o + length > size || p + length > z.length) throw new Error('inflate: wrong size');
      out.set(z.subarray(p, p + length), o);
      p += length;
      o += length;
      continue;
    }
    if (type === 3) throw new Error('inflate: bad block');
    let literal;
    let distance;
    if (type === 1) {
      if (!fixed) {
        const l = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280);
        fixed = [table(l), table(new Uint8Array(30).fill(5))];
      }
      [literal, distance] = fixed;
    } else {
      const literals = bits(5) + 257;
      const distances = bits(5) + 1;
      const codes = new Uint8Array(19);
      for (let i = 0, c = bits(4) + 4; i < c; i++) codes[ORDER[i]] = bits(3);
      const t = table(codes);
      const lengths = new Uint8Array(literals + distances);
      for (let i = 0; i < lengths.length;) {
        const s = symbol(t);
        if (s < 16) {
          lengths[i++] = s;
          continue;
        }
        const value = s === 16 ? lengths[i - 1] : 0;
        const times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        lengths.fill(value, i, i + times);
        i += times;
      }
      literal = table(lengths.subarray(0, literals));
      distance = table(lengths.subarray(literals));
    }
    for (;;) {
      const s = symbol(literal);
      if (s < 256) {
        if (o >= size) throw new Error('inflate: wrong size');
        out[o++] = s;
        continue;
      }
      if (s === 256) break;
      const length = LENGTH[s - 257] + bits(LENGTH_BITS[s - 257]);
      const d = symbol(distance);
      const back = DISTANCE[d] + bits(d < 2 ? 0 : (d >> 1) - 1);
      if (!(back <= o) || !(o + length <= size)) throw new Error('inflate: bad distance or size');
      for (const end = o + length; o < end; o++) out[o] = out[o - back];
    }
  }
  if (o !== size) throw new Error('inflate: wrong size');
  return out;
}

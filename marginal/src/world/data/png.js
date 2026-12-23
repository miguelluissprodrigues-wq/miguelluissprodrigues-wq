/**
 * The one PNG decoder for data rasters: 8-bit RGB (colour type 2) or RGBA (6),
 * non-interlaced, row filters 0–4. Byte-exact; the browser's image decoder is never used
 * for data, because colour management may change bytes. Runs in Node 22 and browsers.
 *
 * Self-check (docs/PHONE.md §6): the inflated bytes must match the checksum at the end of the zlib stream. When they do not,
 * or the browser cannot inflate, `inflateSlow` does it again; when that fails too, `decodePng` throws.
 */
import { adler32, inflateSlow, zlibChecksum } from './inflate.js';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * Inflate a zlib stream. Node: `zlib.inflateSync`; elsewhere `DecompressionStream`.
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>}
 */
export async function inflate(bytes) {
  const zlib = globalThis.process?.getBuiltinModule?.('node:zlib');
  if (zlib) return zlib.inflateSync(bytes);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Decode a data PNG.
 * @param {ArrayBuffer|Uint8Array} input
 * @param {{ inflate?: (bytes: Uint8Array) => Promise<Uint8Array>|Uint8Array, fallback?: boolean, onFallback?: (error: Error) => void }} [opts]
 *   `inflate`: another first way; then there is no second one unless `fallback` is true.
 *   `onFallback`: is told why the first way to inflate was given up
 * @returns {Promise<{ width: number, height: number, channels: 3|4, data: Uint8Array }>}
 *   `data` holds rows top to bottom, `width·channels` bytes each
 */
export async function decodePng(input, opts = {}) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  for (let i = 0; i < 8; i++) if (b[i] !== SIGNATURE[i]) throw new Error('png: not a PNG file');
  const u32 = (p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  const parts = [];
  let width = 0;
  let height = 0;
  let channels = 0;
  let ended = false;
  for (let p = 8; !ended; ) {
    if (p + 12 > b.length) throw new Error('png: truncated file');
    const len = u32(p);
    const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    const d = p + 8;
    if (d + len + 4 > b.length) throw new Error('png: truncated chunk ' + type);
    if (type === 'IHDR') {
      width = u32(d);
      height = u32(d + 4);
      const depth = b[d + 8];
      const colour = b[d + 9];
      channels = colour === 2 ? 3 : colour === 6 ? 4 : 0;
      if (depth !== 8 || !channels || b[d + 10] || b[d + 11] || b[d + 12]) {
        throw new Error(`png: unsupported format (depth ${depth}, colour type ${colour}, interlace ${b[d + 12]})`);
      }
    } else if (type === 'IDAT') {
      parts.push(b.subarray(d, d + len));
    } else if (type === 'IEND') {
      ended = true;
    }
    p = d + len + 4;
  }
  if (!channels || !parts.length) throw new Error('png: missing IHDR or IDAT');

  let packed = parts[0];
  if (parts.length > 1) {
    packed = new Uint8Array(parts.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of parts) {
      packed.set(a, o);
      o += a.length;
    }
  }
  const stride = width * channels;
  const raw = await checkedInflate(packed, height * (stride + 1), opts);
  // In place: every byte is written before the place it is read from. Saves a second copy of the largest file.
  unfilter(raw, stride, height, channels, raw);
  return { width, height, channels, data: new Uint8Array(raw.buffer, raw.byteOffset, stride * height) };
}

/** The bytes of a zlib stream, verified. Tries the fast way first. */
async function checkedInflate(packed, size, { inflate: first = inflate, fallback = first === inflate, onFallback = () => {} }) {
  const verify = (raw) => {
    if (raw.length !== size) throw new Error('png: wrong inflated size');
    if (adler32(raw) !== zlibChecksum(packed)) throw new Error('png: checksum mismatch');
    return raw;
  };
  let reason;
  try {
    return verify(await first(packed));
  } catch (error) {
    reason = error;
  }
  if (!fallback) throw reason;
  onFallback(reason);
  try {
    return verify(inflateSlow(packed, size));
  } catch (error) {
    throw new Error(`${error.message.startsWith('png:') ? error.message : 'png: ' + error.message} (first: ${reason.message})`, { cause: error });
  }
}

/** Undo the row filters of `h` rows of `stride` bytes; `bpp` = bytes per pixel. `out` may be `raw` itself. */
export function unfilter(raw, stride, h, bpp, out = new Uint8Array(stride * h)) {
  for (let y = 0, s = 0; y < h; y++) {
    const filter = raw[s++];
    const o = y * stride;
    const up = o - stride;
    if (filter === 0) {
      for (let i = 0; i < stride; i++) out[o + i] = raw[s + i];
    } else if (filter === 1) {
      for (let i = 0; i < stride; i++) out[o + i] = raw[s + i] + (i >= bpp ? out[o + i - bpp] : 0);
    } else if (filter === 2) {
      for (let i = 0; i < stride; i++) out[o + i] = raw[s + i] + (y ? out[up + i] : 0);
    } else if (filter === 3) {
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? out[o + i - bpp] : 0;
        out[o + i] = raw[s + i] + ((a + (y ? out[up + i] : 0)) >> 1);
      }
    } else if (filter === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? out[o + i - bpp] : 0;
        const b = y ? out[up + i] : 0;
        const c = y && i >= bpp ? out[up + i - bpp] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        out[o + i] = raw[s + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
    } else {
      throw new Error('png: unknown row filter ' + filter);
    }
    s += stride;
  }
  return out;
}

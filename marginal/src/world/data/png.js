/**
 * The one PNG decoder for data rasters: 8-bit RGB (colour type 2) or RGBA (6),
 * non-interlaced, row filters 0–4. Byte-exact; the browser's image decoder is never used
 * for data, because colour management may change bytes. Runs in Node 22 and browsers.
 */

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
 * @param {{ inflate?: (bytes: Uint8Array) => Promise<Uint8Array>|Uint8Array }} [opts]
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
  const raw = await (opts.inflate || inflate)(packed);
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('png: wrong inflated size');
  return { width, height, channels, data: unfilter(raw, stride, height, channels) };
}

/** Undo the row filters of `h` rows of `stride` bytes; `bpp` = bytes per pixel. */
export function unfilter(raw, stride, h, bpp) {
  const out = new Uint8Array(stride * h);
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

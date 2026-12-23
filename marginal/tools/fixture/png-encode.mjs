/**
 * PNG writer for data rasters, following docs/DATA_FORMAT.md section 14 rule 8: IHDR, one
 * IDAT, IEND; per row the filter with the least sum of absolute signed values (ties to the
 * lower type); zlib level 9, default strategy, window 15. Node only.
 */
import { deflateSync, crc32 } from 'node:zlib';

const paeth = (a, b, c) => {
  const pa = Math.abs(b - c);
  const pb = Math.abs(a - c);
  const pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

function filterRow(type, data, o, stride, bpp, out) {
  const up = o - stride;
  for (let i = 0; i < stride; i++) {
    const a = i >= bpp ? data[o + i - bpp] : 0;
    const b = up >= 0 ? data[up + i] : 0;
    const c = up >= 0 && i >= bpp ? data[up + i - bpp] : 0;
    const p = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c);
    out[i] = data[o + i] - p;
  }
}

/**
 * @param {number} width @param {number} height @param {3|4} channels
 * @param {Uint8Array} data rows top to bottom
 * @param {{ filter?: number }} [opts] force one filter type for every row (tests)
 * @returns {Buffer}
 */
export function encodePng(width, height, channels, data, opts = {}) {
  const stride = width * channels;
  if (data.length !== stride * height) throw new Error('encodePng: wrong data length');
  const raw = Buffer.alloc((stride + 1) * height);
  const rows = Array.from({ length: 5 }, () => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    let best = -1;
    let bestSum = Infinity;
    for (let t = 0; t < 5; t++) {
      if (opts.filter !== undefined && opts.filter !== t) continue;
      filterRow(t, data, y * stride, stride, channels, rows[t]);
      let sum = 0;
      for (const v of rows[t]) sum += v < 128 ? v : 256 - v;
      if (sum < bestSum) {
        bestSum = sum;
        best = t;
      }
    }
    raw[y * (stride + 1)] = best;
    raw.set(rows[best], y * (stride + 1) + 1);
  }
  const chunk = (type, body) => {
    const b = Buffer.alloc(body.length + 12);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, 'latin1');
    b.set(body, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = channels === 4 ? 6 : 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9, windowBits: 15 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

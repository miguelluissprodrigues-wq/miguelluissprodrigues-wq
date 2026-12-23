import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePng, unfilter } from '../../src/world/data/png.js';
import { encodePng } from '../../tools/fixture/png-encode.mjs';

/** Deterministic noise mixed with gradients, so every filter meets wrap-around and carries. */
function pixels(w, h, c) {
  const d = new Uint8Array(w * h * c);
  let s = 12345;
  for (let i = 0; i < d.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    d[i] = i % 7 < 3 ? s >>> 24 : (i * 3) & 255;
  }
  return d;
}

for (const channels of [3, 4]) {
  for (const filter of [0, 1, 2, 3, 4, undefined]) {
    test(`round trip, ${channels} channels, filter ${filter ?? 'adaptive'}`, async () => {
      const data = pixels(37, 23, channels);
      const png = await decodePng(encodePng(37, 23, channels, data, { filter }));
      assert.deepEqual([png.width, png.height, png.channels], [37, 23, channels]);
      assert.deepEqual(png.data, data);
    });
  }
}

test('the browser inflate path gives the same bytes', async () => {
  const data = pixels(20, 20, 3);
  const inflate = async (b) => new Uint8Array(await new Response(
    new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer());
  assert.deepEqual((await decodePng(encodePng(20, 20, 3, data), { inflate })).data, data);
});

test('split IDAT chunks and an ArrayBuffer input are accepted', async () => {
  const data = pixels(16, 9, 4);
  const png = encodePng(16, 9, 4, data);
  const len = png.readUInt32BE(33);
  const body = png.subarray(41, 41 + len);
  const chunk = (b) => {
    const c = Buffer.alloc(b.length + 12);
    c.writeUInt32BE(b.length, 0);
    c.write('IDAT', 4, 'latin1');
    c.set(b, 8);
    return c;
  };
  const split = Buffer.concat([png.subarray(0, 33), chunk(body.subarray(0, 10)), chunk(body.subarray(10)), png.subarray(45 + len)]);
  const ab = split.buffer.slice(split.byteOffset, split.byteOffset + split.length);
  assert.deepEqual((await decodePng(ab)).data, data);
});

test('filters are undone as the PNG specification defines them', () => {
  // One pixel per row, 1 byte each: Up adds the byte above, Average half of it, Paeth = above.
  assert.deepEqual([...unfilter(Uint8Array.from([0, 200, 2, 100, 3, 10, 4, 5]), 1, 4, 1)], [200, 44, 32, 37]);
});

test('unsupported or damaged files are refused', async () => {
  const png = encodePng(4, 4, 3, pixels(4, 4, 3));
  await assert.rejects(decodePng(new Uint8Array(40)), /not a PNG/);
  await assert.rejects(decodePng(png.subarray(0, png.length - 20)), /truncated/);
  for (const [offset, value] of [[24, 16], [25, 3], [28, 1]]) {        // 16-bit, palette, interlaced
    const bad = Buffer.from(png);
    bad[offset] = value;
    await assert.rejects(decodePng(bad), /unsupported format/);
  }
  await assert.rejects(decodePng(png, { inflate: () => deflateSync(Buffer.alloc(3)) }), /inflated size/);
});

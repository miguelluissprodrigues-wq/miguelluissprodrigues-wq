/** The polygon filler of the ground's surface maps: coverage against counting points, holes, overlaps, clean sums, mip levels, whole maps. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Raster, halve, texel } from '../../src/world/terrain/raster.js';

const N = 32;
const put = (r, ring) => ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; r.line(p[0], p[1], q[0], q[1]); });
const inside = (rings, x, y) => {
  let odd = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
};
/** Share of a texel by 32 × 32 points. */
const counted = (rings, i, j) => { let n = 0; for (let a = 0; a < 32; a++) for (let b = 0; b < 32; b++) if (inside(rings, i + (a + 0.5) / 32, j + (b + 0.5) / 32)) n++; return n / 1024; };
const red = texel(255, 0, 0, 0);
const byte = (v) => new Uint8Array(new Uint32Array([v]).buffer);

function against(rings, size = N, r = new Raster(N)) {
  r.begin(size);
  const out = new Uint32Array(size * size);
  for (const ring of rings) put(r, ring);
  r.fill(out, red);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const want = counted(rings, i, j);
    const got = byte(out[i + j * size])[0] / 255;
    assert.ok(Math.abs(got - want) < 0.04, `texel ${i}, ${j}: ${got}, by points ${want}`);
  }
  assert.ok(r.sum.every((v) => v === 0) && r.marks.every((v) => v === 0), 'nothing is left in the sums');
}

test('coverage is the share of the texel that lies inside', () => {
  against([[[3.3, 4.1], [20.7, 6.6], [27.2, 25.9], [9.4, 29.3]]]);
  against([[[2, 2], [30, 2], [30, 30], [2, 30]].reverse(), [[10.5, 10.5], [20.25, 11], [19, 21.75]]]);
  against([[[1, 15.2], [31, 15.6], [31, 16.1], [1, 15.7]]]);                   // thinner than a texel
});

test('what lies outside the square neither shows nor disturbs', () => {
  against([[[-40, -30], [50, -10], [60, 20.5], [-20, 28.4]]]);
  against([[[-9, 5], [-3, 5], [-3, 20], [-9, 20]]]);
  against([[[40, 5], [50, 5], [50, 20], [40, 20]]]);
  against([[[-5.5, -7], [12.3, 40], [5, 39]]]);
  against([[[2.2, 1.7], [14.9, 3.3], [8.8, 15.1]]], 16);                       // a square smaller than the raster
});

test('later polygons lie on earlier ones, and swelling closes the seam between two', () => {
  const r = new Raster(N);
  r.begin(N);
  const seam = (swell) => {
    const out = new Uint32Array(N * N);
    put(r, [[0, 0], [10.5, 0], [10.5, 32], [0, 32]]);
    r.fill(out, red, swell);
    put(r, [[10.5, 0], [32, 0], [32, 32], [10.5, 32]]);
    r.fill(out, red, swell);
    return byte(out[10 + 5 * N])[0];
  };
  assert.ok(Math.abs(seam(0) - 191) <= 1);
  assert.ok(seam(0.2) > 225);
  const out = new Uint32Array(N * N).fill(red);
  put(r, [[4, 4], [8, 4], [8, 8], [4, 8]]);
  r.fill(out, texel(0, 200, 0, 0));
  assert.deepEqual([...byte(out[5 + 5 * N])], [0, 200, 0, 0]);
});

test('shade darkens the first channel once, however many shapes overlap', () => {
  const r = new Raster(N);
  r.begin(N);
  const out = new Uint32Array(N * N).fill(texel(200, 7, 8, 9));
  for (const x of [2, 4, 6]) put(r, [[x, 2], [x + 10, 2], [x + 10, 9], [x, 9]]);
  r.shade(out, 0.5);
  assert.deepEqual([...byte(out[8 + 5 * N])], [100, 7, 8, 9]);
  assert.deepEqual([...byte(out[20 + 5 * N])], [200, 7, 8, 9]);
  // Over several calls only for the values that are named.
  const again = new Uint32Array(N * N).fill(texel(200, 0, 0, 0));
  again.fill(texel(77, 0, 0, 0), 16 * N);
  for (let k = 0; k < 2; k++) {
    put(r, [[0, 0], [32, 0], [32, 32], [0, 32]]);
    r.shade(again, 0.95, [200, 170]);
  }
  assert.deepEqual([byte(again[5])[0], byte(again[20 * N])[0]], [190, 69]);
});

test('halve takes means of four, channel by channel', () => {
  const out = new Uint32Array(1);
  halve(Uint32Array.of(texel(255, 0, 10, 255), texel(255, 0, 20, 255), texel(255, 4, 30, 255), texel(251, 0, 40, 255)), 2, out, 0, 1);
  assert.deepEqual([...byte(out[0])], [254, 1, 25, 255]);
});

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
test('a map of the old town: road and paving are there, every level goes to its layer', { skip: !existsSync(DATA + 'manifest.json') }, async () => {
  const { loadFromDisk } = await import('../lib/node-world.mjs');
  const { MapStore, Painter } = await import('../../src/world/terrain/painter.js');
  const world = await loadFromDisk(DATA);
  const data = await world.loadTile(12, 14);
  const [x0, z0] = [world.bounds.xMin + 6000, world.bounds.zMin + 7000];
  const sent = [];
  const ctx = {
    world, config: { quality: 'high' }, gfx: { track() {}, untrack() {} },
    renderer: { initRenderTarget() {}, copyTextureToTexture(from, to, box, at, level, into) { sent.push([into, box.min.y, box.max.y, at.z, from.image.width]); } },
  };
  const painter = new Painter(ctx, { wear: true });
  const store = new MapStore(ctx, 'test', 512, 3);
  const job = painter.paint({ data }, x0, z0, 250, 4, store, 2);
  while (!job.next().done);
  assert.ok(sent.every(([, , , layer]) => layer === 2));
  assert.deepEqual([...new Set(sent.map(([l]) => l))], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(sent.filter(([l]) => !l).reduce((n, [, a, b]) => n + b - a, 0), 512);
  const px = new Uint8Array(painter.sheets[0].levels[0].texels.buffer);
  let [road, paved, wrong, seen] = [0, 0, 0, 0];
  const names = ['asphalt', 'cobble', 'parking', 'track'];
  for (let j = 20; j < 500; j += 3) for (let i = 20; i < 500; i += 3) {
    const [x, z] = [x0 - 4 + ((i + 0.5) * 258) / 512, z0 - 4 + ((j + 0.5) * 258) / 512];
    const isRoad = names.includes(world.classes.surface[world.surfaceAt(x, z)].name);
    const r = px[4 * (i + j * 512)] / 255;
    const g = px[4 * (i + j * 512) + 1] / 255;
    if (r > 0.5) road++;
    if (g > 0.5) paved++;
    seen++;
    if (isRoad !== r > 0.35) wrong++;
  }
  assert.ok(road > seen * 0.08 && paved > seen * 0.08, `${road} of road, ${paved} of paving in ${seen}`);
  assert.ok(wrong < 0.05 * seen, `${wrong} of ${seen} do not agree with surfaceAt`);          // edges: the grid has cells of 1 m
});

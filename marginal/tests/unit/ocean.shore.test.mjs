/** Depth texture, shore map and the CPU lookup of both. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DataUtils } from 'three';
import { ShoreMap, depthTexels, shoreTexels } from '../../src/world/ocean/shoremap.js';
import { loadFromDisk } from '../lib/node-world.mjs';

function finish(gen) {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

/** A made-up world: `height(x, z)` in metres and a cover class on 5 m nodes. */
function fakeWorld(w, h, height, cover = () => 0) {
  const grid = { step: 5, w, h, scale: 0.02, offset: -100 };
  const heightGrid = new Uint16Array(w * h);
  const coverGrid = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      heightGrid[i + j * w] = Math.round((height(i * 5, j * 5) + 100) / 0.02);
      coverGrid[i + j * w] = cover(i * 5, j * 5);
    }
  }
  return {
    manifest: { grid }, gridW: w, gridH: h, gridStep: 5, heightGrid, coverGrid,
    bounds: { xMin: 0, zMin: 0, xMax: (w - 1) * 5, zMax: (h - 1) * 5 }, ids: { surface: { sand: 2, dune: 19 } },
  };
}

test('depth texels are the height grid upside down', async () => {
  const world = await loadFromDisk();
  const texels = finish(depthTexels(world));
  assert.equal(texels.length, world.gridW * world.gridH);
  const { xMin, zMin } = world.bounds;
  for (const [x, z] of [[350, 150], [550, 350], [-40, 320], [-160, 160], [-280, -480]]) {
    const i = (x - xMin) / 5 + ((z - zMin) / 5) * world.gridW;
    const h = world.heightAt(x, z);                  // a half float has 11 bits
    assert.ok(Math.abs(DataUtils.fromHalfFloat(texels[i]) + h) <= Math.max(0.001, Math.abs(h) / 2048), `${x}, ${z}`);
  }
});

test('the lookup agrees with the terrain near the shore and gives way to open sea outside', async () => {
  const world = await loadFromDisk();
  const map = new ShoreMap(world, finish(shoreTexels(world)));
  for (let k = 0; k < 400; k++) {
    const x = -395 + (k * 37.7) % 990;
    const z = 200 + (k * 13.3) % 195;
    map.sample(x, z);
    // Bilinear here, two triangles there: apart by a share of the cell's twist.
    if (map.d > 1) assert.ok(Math.abs(map.d + world.heightAt(x, z)) < 0.15);
    for (const v of [map.e, map.s, map.o]) assert.ok(v >= 0 && v <= 1.0001);
  }
  map.sample(9000, 9000);
  assert.equal(map.d, 15);
  assert.equal(map.o, 1);
  assert.equal(map.s, 0);
});

test('land shelters what lies behind it, and the sand of the nearest shore is known', () => {
  // Sea everywhere but a wall 20 m thick along x = 600…620, z = 300…900, and a beach along the south.
  const wall = (x, z) => x >= 600 && x <= 620 && z >= 300 && z <= 900;
  const beach = (x, z) => z >= 1150;
  const world = fakeWorld(301, 241, (x, z) => (wall(x, z) || beach(x, z) ? 3 : -5), (x, z) => (beach(x, z) ? 2 : 0));
  const shore = finish(shoreTexels(world));
  assert.deepEqual([shore.w, shore.h, shore.step], [151, 121, 10]);
  const map = new ShoreMap(world, shore);
  const at = (x, z) => ({ ...map.sample(x, z), dist: shore.data[4 * (Math.round(x / 10) + Math.round(z / 10) * shore.w) + 2] * 2 });
  const outside = at(300, 600);
  const lee = at(660, 600);
  assert.ok(outside.e > 0.95, `open to the west: ${outside.e}`);
  assert.ok(lee.e < 0.55 * outside.e, `lee ${lee.e}`);
  assert.ok(lee.o < outside.o);
  assert.ok(at(1400, 200).e > 0.7, 'open to the west and north-west past the end of the wall');
  assert.ok(at(1000, 1130).s > 0.8, 'sandy off the beach');
  assert.ok(at(580, 600).s < 0.05, 'not at the wall');
  assert.ok(at(590, 600).e > 0.7, 'the windward side keeps its exposure up to the wall');
  assert.ok(Math.abs(at(400, 600).dist - 200) <= 14);
});

test('beach gives way to rock over a width that grows with the distance from the shore', () => {
  // A straight coast along z = 800, sand to the west of x = 1000 and rock to the east.
  const world = fakeWorld(401, 201, (x, z) => (z >= 800 ? 3 : -6), (x, z) => (z >= 800 && x < 1000 ? 2 : 0));
  const map = new ShoreMap(world, finish(shoreTexels(world)));
  /** Metres along the coast from nine tenths of sand to one tenth; it never rises on the way. */
  const width = (z) => {
    let first = NaN;
    let last = NaN;
    let before = 1;
    for (let x = 400; x <= 1600; x += 5) {
      const { s } = map.sample(x, z);
      assert.ok(s <= before + 1e-9);
      before = s;
      if (s >= 0.9) first = x;
      if (s > 0.1) last = x;
    }
    return last - first;
  };
  const [near, mid, far] = [width(790), width(740), width(650)];
  assert.ok(near <= 25, `${near} m at the water's edge`);
  assert.ok(mid > 45 && far > 1.8 * mid, `${mid} m wide 60 m out, ${far} m wide 150 m out`);
  assert.ok(map.sample(600, 700).s > 0.99 && map.sample(1400, 700).s < 0.01);
});

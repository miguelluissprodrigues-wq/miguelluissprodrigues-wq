import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFromDisk } from '../lib/node-world.mjs';
import { terrainHeight, coverName, isLand, backdropHeight } from '../../tools/fixture/content.mjs';

const world = await loadFromDisk();
const { bounds: B, gridW, gridH, gridStep: step } = world;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

/** Height from the plane through the triangle that contains (x, z), found by barycentrics. */
function bruteHeight(x, z) {
  const { scale, offset } = world.manifest.grid;
  const H = (i, j) => world.heightGrid[i + j * gridW] * scale + offset;
  const i = Math.min(Math.floor((x - B.xMin) / step), gridW - 2);
  const j = Math.min(Math.floor((z - B.zMin) / step), gridH - 2);
  const P = (a, b) => [B.xMin + a * step, H(a, b), B.zMin + b * step];
  for (const [a, b, c] of [[P(i, j), P(i, j + 1), P(i + 1, j)], [P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)]]) {
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    const s = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d;
    const t = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
    if (s >= -1e-9 && t >= -1e-9 && s + t <= 1 + 1e-9) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n);
      return { y: a[1] + s * u[1] + t * v[1], n: n.map((q) => q / l) };
    }
  }
  throw new Error('no triangle');
}

test('heightAt and normalAt equal the R4 triangles', () => {
  const out = [0, 0, 0];
  for (let k = 0; k < 4000; k++) {                  // low-discrepancy points over the whole world
    const x = B.xMin + ((k * 0.754877666) % 1) * (B.xMax - B.xMin);
    const z = B.zMin + ((k * 0.569840291) % 1) * (B.zMax - B.zMin);
    const want = bruteHeight(x, z);
    near(world.heightAt(x, z), want.y, 1e-9, `at ${x}, ${z}`);
    assert.equal(world.normalAt(x, z, out), out);
    want.n.forEach((v, i) => near(out[i], v, 1e-9, 'normal'));
  }
});

test('heightAt on nodes is the stored value; outside the world it is clamped', () => {
  const { scale, offset } = world.manifest.grid;
  for (const [i, j] of [[0, 0], [gridW - 1, 0], [0, gridH - 1], [gridW - 1, gridH - 1], [57, 91]]) {
    near(world.heightAt(B.xMin + i * step, B.zMin + j * step), world.heightGrid[i + j * gridW] * scale + offset, 1e-12);
  }
  assert.equal(world.heightAt(B.xMin - 100, -300), world.heightAt(B.xMin, -300));
  assert.equal(world.heightAt(B.xMax + 5, B.zMax + 5), world.heightAt(B.xMax, B.zMax));
});

test('height check values of the fixture', () => {
  for (const [x, z, y] of [[-160, 160, 2.66], [-160, -250, 16.6], [-230, -380, 36.34], [-280, -480, 48.02], [-163.2, -247.6, 16.5],
    [40, 215, 1.34], [100, -100, -0.7], [300, -250, 12.5], [285, -250, 19.5], [315, -250, 19.5], [480, -600, 20.9], [480, -300, 13.7],
    [-40, 221, 1.2], [-40, 320, -2.18], [350, 150, -10.7], [550, 350, -15]]) near(world.heightAt(x, z), y, 0.03, `(${x}, ${z})`);
});

test('the whole grid holds the authored terrain and cover', () => {
  for (let j = 0; j < gridH; j++) {
    for (let i = 0; i < gridW; i++) {
      const x = B.xMin + i * step;
      const z = B.zMin + j * step;
      near(world.heightAt(x, z), terrainHeight(x, z), 0.0101);
      assert.equal(world.classes.surface[world.coverGrid[i + j * gridW]].name, coverName(x, z));
    }
  }
});

test('coverAt gives the class of the nearest node', () => {
  const { surface } = world.ids;
  assert.equal(world.coverAt(-280, -480), surface.forest);
  // The shore of the south-east bay lies between the nodes x = 90 and x = 95.
  assert.equal(world.coverAt(92.4, 100), world.coverAt(90, 100));
  assert.equal(world.coverAt(92.6, 100), surface.sea);
  assert.equal(world.coverAt(1e6, 1e6), surface.sea);
});

test('toLocal and toGeo are inverse and put the origin at the projection centre', () => {
  assert.deepEqual(world.toLocal(38.7, -9.42), { x: 0, z: -0 });
  const g = world.toGeo(-430, -400);
  const p = world.toLocal(g.lat, g.lon);
  near(p.x, -430, 1e-6);
  near(p.z, -400, 1e-6);
  assert.ok(g.lat > 38.7 && g.lon < -9.42, 'north-west of the origin');
});

test('backdrop: heights at cell centres and the land mask', async () => {
  const b = await world.loadBackdrop();
  assert.deepEqual([b.w, b.h, b.cell, b.height.length, b.land.length], [64, 64, 125, 4096, 4096]);
  let land = 0;
  for (let j = 0; j < b.h; j++) {
    for (let i = 0; i < b.w; i++) {
      const y = backdropHeight(b.xMin + (i + 0.5) * b.cell, b.zMin + (j + 0.5) * b.cell);
      assert.equal(b.land[i + j * b.w], y === null ? 0 : 1);
      near(b.height[i + j * b.w], y ?? -5, 0.0101);
      land += b.land[i + j * b.w];
    }
  }
  assert.ok(land > 1000 && land < 4000);
  assert.ok(isLand(0, -300));
  assert.equal(await world.loadBackdrop(), b, 'cached');
});

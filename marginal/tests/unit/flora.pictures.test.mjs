/** Choice of the pictures in view: nothing that shows may be missing, near cells come first, blocks come and go. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Frustum, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { mulberry32 } from '../../src/core/hash.js';
import { PictureField, PictureShare, Rings, intoCells } from '../../src/world/flora/pictures.js';
import { quadGeometry } from '../../src/world/flora/pools.js';
import { Block, MODE } from '../../src/world/flora/scatter.js';

const REACH = 20;
const FADE = { x: 60, y: 72, z: 300, w: 350 };
const RING = 1000;

function wood(n, seed, mode, x0 = -500, side = 1000) {
  const rng = mulberry32(seed);
  const b = new Block({ x0, z0: x0, x1: x0 + side, z1: x0 + side });
  for (let i = 0; i < n; i++) b.add(x0 + rng() * side, rng() * 30, x0 + rng() * side, 1, rng() * 6, 0, rng(), mode);
  return b.done();
}

function eye(x, y, z, yaw, pitch = 0) {
  const camera = new PerspectiveCamera(60, 2.1, 0.3, 6000);
  camera.position.set(x, y, z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return { camera, frustum };
}

const field = (capacity = 20000) => new PictureField('t', quadGeometry(), new MeshBasicMaterial(), capacity);
const drawn = ({ pool }) => Array.from({ length: pool.n }, (_, i) => [...pool.data.subarray(8 * i, 8 * i + 3)].join());

test('cells hold every plant once, inside their ball, and know their tile', () => {
  const b = wood(3000, 1, MODE.WILD);
  const before = new Set(Array.from({ length: b.n }, (_, i) => [...b.a.subarray(4 * i, 4 * i + 4), ...b.b.subarray(4 * i, 4 * i + 4)].join()));
  const tileAt = (x, z) => Math.floor((x + 500) / 500) + 2 * Math.floor((z + 500) / 500);
  intoCells(b, 125, REACH, tileAt);
  const { n, start, ball, tile } = b.cells;
  assert.equal(n, 64);
  assert.equal(start[n], 3000);
  for (let c = 0; c < n; c++) {
    for (let i = start[c]; i < start[c + 1]; i++) {
      assert.ok(before.delete([...b.a.subarray(4 * i, 4 * i + 4), ...b.b.subarray(4 * i, 4 * i + 4)].join()));
      assert.ok(Math.hypot(...[0, 1, 2].map((k) => b.a[4 * i + k] - ball[4 * c + k])) <= ball[4 * c + 3] - REACH + 1e-3);
      assert.equal(tileAt(b.a[4 * i], b.a[4 * i + 2]), tile[c]);
    }
  }
  assert.equal(before.size, 0);
  const none = intoCells(new Block({ x0: 0, z0: 0, x1: 1, z1: 1 }).done(), 10, REACH);
  assert.equal(none.cells.n, 0);
});

test('every picture that shows is drawn, from wherever the camera looks, until it is chosen anew', () => {
  const p = field();
  const kinds = [MODE.PLACED, MODE.WILD, MODE.CLUMP, MODE.CLUMP_ALONE].map((mode, k) => p.add(intoCells(wood(1500, k + 2, mode), 125, REACH)));
  const rng = mulberry32(9);
  let [x, y, z, yaw, pitch] = [0, 5, 0, 0, 0];
  let sum = 0;
  for (let step = 0; step < 300; step++) {
    if (step % 30 === 0) [x, y, z, yaw, pitch] = [rng() * 800 - 400, 2 + rng() * 80, rng() * 800 - 400, rng() * 6.28, rng() * 0.8 - 0.6];
    x += 0.5; yaw += 0.01;
    const { camera, frustum } = eye(x, y, z, yaw, pitch);
    p.update(camera, frustum, FADE, RING);
    const there = new Set(drawn(p));
    sum += there.size;
    const at = new Vector3();
    for (const { block: { a, n }, mode } of kinds) {
      for (let i = 0; i < n; i++) {
        at.fromArray(a, 4 * i);
        const d = at.distanceTo(camera.position);
        const shows = mode === MODE.PLACED ? d > FADE.x && d < RING : mode === MODE.WILD ? d > FADE.x && d < FADE.w : mode === MODE.CLUMP ? d > FADE.z : true;
        if (shows && frustum.planes.slice(0, 4).every((q) => q.distanceToPoint(at) > -10)) assert.ok(there.has([...a.subarray(4 * i, 4 * i + 3)].join()), `step ${step}, mode ${mode}`);
      }
    }
  }
  assert.ok(sum / 300 < 0.45 * 6000, `${sum / 300} of 6000 drawn on average: the rest is out of view`);
  assert.equal(p.dropped, 0);
});

test('near cells come first; when the room ends the far ones are left out and counted', () => {
  const p = field();
  p.add(intoCells(wood(4000, 3, MODE.CLUMP_ALONE), 60, REACH));
  const { camera, frustum } = eye(-480, 10, 0, -Math.PI / 2);
  p.update(camera, frustum, FADE, RING);
  const d = Array.from({ length: p.pool.n }, (_, i) => Math.hypot(p.pool.data[8 * i] + 480, p.pool.data[8 * i + 2]));
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(mean(d.slice(0, d.length / 4)) < 0.6 * mean(d.slice((-d.length / 4) | 0)));
  for (let i = 1; i < d.length; i++) assert.ok(d[i] > d[i - 1] - 200);
  const small = field(500);
  small.add(intoCells(wood(4000, 3, MODE.CLUMP_ALONE), 60, REACH));
  small.update(camera, frustum, FADE, RING);
  assert.equal(small.pool.n, 500);
  assert.equal(small.dropped, p.pool.n - 500);
});

test('blocks come and go at once, give their mode, and hide with their tile', () => {
  const p = field();
  const shares = [new PictureShare(p), new PictureShare(p)];
  const { camera, frustum } = eye(-499, 300, -499, (-3 * Math.PI) / 4, -0.6);
  const see = () => p.update(camera, frustum, FADE, RING);
  const a = shares[0].add(intoCells(wood(100, 1, MODE.CLUMP_ALONE), 500, REACH, (x) => (x < 0 ? 0 : 1)));
  const b = shares[1].add(intoCells(wood(50, 2, MODE.CLUMP_ALONE), 500, REACH));
  assert.ok(see());
  assert.equal(p.pool.n, 150);
  assert.equal(see(), false, 'nothing has changed');
  assert.deepEqual([shares[0].used, shares[1].used, p.used], [100, 50, 150]);
  shares[1].setMode(b, MODE.FAR);
  assert.ok(see());
  assert.equal(Array.from({ length: 150 }, (_, i) => p.pool.data[8 * i + 7]).filter((m) => m === MODE.FAR).length, 50);
  p.hidden = new Uint8Array([1, 0]);
  p.dirty = true;
  see();
  assert.ok(p.pool.n > 60 && p.pool.n < 140 && !drawn(p).some((k) => Number(k.split(',')[0]) < 0 && [...a.block.a].includes(Number(k.split(',')[0]))));
  shares[0].remove(a);
  see();
  assert.equal(p.pool.n, 50);
  assert.throws(() => shares[0].remove(a), RangeError);
});

test('rings read from near to far and grow', () => {
  const r = new Rings(10, 1);
  const d = Array.from({ length: 1000 }, (_, i) => (i * 0.618034 * 10) % 12);
  d.forEach((v, i) => assert.equal(r.add(v), i));
  let last = 0;
  let n = 0;
  for (const head of r.head) for (let e = head; e >= 0; e = r.next[e], n++) { assert.ok(Math.min(9, Math.floor(d[e])) >= last); last = Math.min(9, Math.floor(d[e])); }
  assert.equal(n, 1000);
  r.clear();
  assert.ok(r.head.every((v) => v === -1));
});

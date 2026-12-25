/** The quick culling of the world's batches draws what three's own would, and sends its list only when that is another one. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BatchedMesh, BoxGeometry, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera } from 'three';
import { cullPieces, onlyShadow } from '../../src/world/buildings/culling.js';
import { Batch } from '../../src/world/buildings/batch.js';
import { borrow, giveBack } from '../../src/world/buildings/writer.js';
import { mulberry32 } from '../../src/core/hash.js';

function pair(n, seed = 5) {
  const rnd = mulberry32(seed);
  const both = [0, 1].map(() => {
    const m = new BatchedMesh(n, 8 * 24, 8 * 36, new MeshBasicMaterial());
    m.sortObjects = false;
    return m;
  });
  const culled = cullPieces(both[0]);
  for (let g = 0; g < 8; g++) for (const m of both) m.addGeometry(new BoxGeometry(1 + g, 2, 3));
  for (let i = 0; i < n; i++) {
    const at = new Matrix4().makeTranslation(400 * rnd() - 200, 40 * rnd(), 400 * rnd() - 200);
    for (const m of both) m.setMatrixAt(m.addInstance(i % 8), at);
  }
  return { both, culled, rnd };
}
const drawn = (m, camera) => {
  m._updateDrawParameters(camera, m.geometry, m.material);
  const n = m._multiDrawCount;
  return [n, [...m._multiDrawStarts].slice(0, n), [...m._multiDrawCounts].slice(0, n), [...m._indirectTexture.image.data].slice(0, n)];
};
function cameras() {
  const view = new PerspectiveCamera(60, 1.8, 0.2, 5000);
  view.position.set(3, 4, 5);
  const sun = new OrthographicCamera(-60, 60, 60, -60, 0, 5000);
  sun.position.set(0, 1000, 0);
  sun.rotation.x = -Math.PI / 2;
  for (const c of [view, sun]) c.updateMatrixWorld(true);
  return { view, sun };
}

test('the same pieces as three, for a view and for a shadow, through every change', () => {
  const { both: [mine, three], rnd } = pair(100);
  const { view, sun } = cameras();
  const agree = (what) => { for (const c of [view, sun]) assert.deepEqual(drawn(mine, c), drawn(three, c), what); };
  agree('at first');
  for (let k = 0; k < 40; k++) {
    const i = Math.floor(100 * rnd());
    const at = new Matrix4().makeTranslation(200 * rnd() - 100, 0, 200 * rnd() - 100);
    for (const m of [mine, three]) {
      m.setMatrixAt(i, at);
      m.setVisibleAt((i * 7) % 100, k % 3 > 0);
      if (k === 20) m.setGeometryAt(3, new BoxGeometry(60, 2, 60));
      if (k === 25) m.setInstanceCount(300);
      if (k === 26) for (let j = 0; j < 90; j++) m.setMatrixAt(m.addInstance(j % 8), new Matrix4().makeTranslation(3 * j - 100, 0, -40));
      if (k === 30) m.deleteInstance(17);
    }
    view.rotation.y = k;
    view.updateMatrixWorld(true);
    agree('step ' + k);
  }
});

test('the list goes to the GPU when it changes and not otherwise', () => {
  const { both: [mine], culled } = pair(40);
  const { view } = cameras();
  drawn(mine, view);
  const { version } = mine._indirectTexture;
  drawn(mine, view);
  assert.equal(mine._indirectTexture.version, version);
  assert.ok(culled.inView(view));
  mine.setVisibleAt(mine._indirectTexture.image.data[0], false);
  drawn(mine, view);
  assert.equal(mine._indirectTexture.version, version + 1);
  for (let i = 0; i < 40; i++) mine.setVisibleAt(i, false);
  assert.ok(!culled.any() && !culled.inView(view));
});

test('every camera keeps a list of its own: two that take turns send nothing', () => {
  const { both: [mine, three] } = pair(60);
  const { view, sun } = cameras();
  for (const c of [view, sun]) drawn(mine, c);
  const versions = [view, sun].map((c) => { drawn(mine, c); return [mine._indirectTexture, mine._indirectTexture.version]; });
  assert.notEqual(versions[0][0], versions[1][0]);
  for (let k = 0; k < 4; k++) for (const c of [view, sun]) drawn(mine, c);
  for (const [texture, version] of versions) assert.equal(texture.version, version);
  // Cameras beyond the number of lists take over the one that has waited longest, and it is right again when its own comes back.
  for (let k = 0; k < 12; k++) {
    const c = view.clone();
    c.rotation.y = k;
    c.updateMatrixWorld(true);
    assert.deepEqual(drawn(mine, c), drawn(three, c));
  }
  for (const c of [view, sun]) assert.deepEqual(drawn(mine, c), drawn(three, c));
  mine.dispose();
});

test('a camera that sees only the first indices of a piece', () => {
  const m = new BatchedMesh(4, 24, 36, new MeshBasicMaterial());
  m.sortObjects = false;
  const { sun } = cameras();
  cullPieces(m, (c) => c === sun);
  m.addInstance(m.addGeometry(new BoxGeometry(4, 4, 4)));
  m._geometryInfo[0].core = 12;
  assert.deepEqual(drawn(m, sun)[2], [12]);
  const wide = new OrthographicCamera(-60, 60, 60, -60, 0, 5000);
  wide.position.set(0, 1000, 0);
  wide.rotation.x = -Math.PI / 2;
  wide.updateMatrixWorld(true);
  assert.deepEqual(drawn(m, wide)[2], [36]);
});

test('a mesh that only casts is not in the picture', () => {
  const shadow = { _drawing: false };
  const own = new MeshBasicMaterial();
  const mesh = new Mesh(new BoxGeometry(), own);
  onlyShadow(mesh, shadow);
  assert.equal(mesh.material.visible, false);
  shadow._drawing = true;
  assert.equal(mesh.material, own);
});

test('a batch holds what was put into it, also from writers that lend their memory and are used again, through reuse, compaction and growth', () => {
  const rnd = mulberry32(9);
  const batch = new Batch('t', new MeshBasicMaterial(), { pieces: 2, vertices: 1024, indices: 2048 });
  const end = (steps) => { for (;;) { const r = steps.next(); if (r.done) return r.value; } };
  const kept = new Map();
  const memory = new Set();
  for (let k = 0; k < 60; k++) {
    const w = borrow('solid');
    memory.add(w);
    const n = 3 * (5 + Math.floor(120 * rnd()));
    const x0 = 1000 * rnd();
    const points = [];
    for (let v = 0; v < n; v++) {
      const p = [x0 + 30 * rnd(), 20 * rnd(), -500 + 30 * rnd()];
      points.push(p);
      w.vertex(...p, [0, 1, 0], v % 90, 0, [k, v & 255, 0, 0], [1, 2, 3, 4]);
      if (v % 3 === 2) {
        w.fine = v % 2 === 0;
        w.triangle(v - 2, v - 1, v);
      }
    }
    const id = end(batch.addSteps(end(w.takeSteps(true, true))));
    giveBack(w);
    kept.set(id, { points, k });
    if (k % 3 === 1) {
      const [old] = kept.keys();
      batch.remove(old);
      kept.delete(old);
    }
    const at = new Matrix4();
    for (const [i, { points: all, k: mark }] of kept) {
      const { start, count, vertexStart } = batch.mesh._geometryInfo[batch.mesh.getGeometryIdAt(i)];
      const { index, attributes: { position, aLook } } = batch.mesh.geometry;
      batch.mesh.getMatrixAt(i, at);
      assert.equal(count, all.length);
      const seen = new Set();
      for (let j = start; j < start + count; j += 7) {
        const v = index.array[j];
        const p = all[v - vertexStart];
        seen.add(v);
        for (let c = 0; c < 3; c++) assert.ok(Math.abs(position.array[4 * v + c] * at.elements[0] + at.elements[12 + c] - p[c]) < 0.002);
        assert.equal(aLook.array[4 * v], mark);
      }
      assert.ok(seen.size > 1);
    }
  }
  assert.ok(batch.growths > 0 && batch.compactions > 0, JSON.stringify(batch.count()));
  assert.equal(memory.size, 1);
  batch.dispose();
});

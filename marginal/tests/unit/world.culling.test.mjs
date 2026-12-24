/** The quick culling of the world's batches draws what three's own would, and sends its list only when that is another one. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BatchedMesh, BoxGeometry, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera } from 'three';
import { cullPieces, onlyShadow } from '../../src/world/buildings/culling.js';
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

test('a mesh that only casts is not in the picture', () => {
  const shadow = { _drawing: false };
  const own = new MeshBasicMaterial();
  const mesh = new Mesh(new BoxGeometry(), own);
  onlyShadow(mesh, shadow);
  assert.equal(mesh.material.visible, false);
  shadow._drawing = true;
  assert.equal(mesh.material, own);
});

/** The matrix walk: what stands still costs nothing, what moves is right all the same. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, Scene, Vector3 } from 'three';
import { calmScene, still } from '../../src/core/gfx/still.js';

const counted = (o) => {
  let n = 0;
  const { multiplyMatrices } = o.matrixWorld;
  o.matrixWorld.multiplyMatrices = function counting(...a) { n++; return multiplyMatrices.apply(this, a); };
  return () => n;
};
const at = (o) => new Vector3().setFromMatrixPosition(o.matrixWorld).toArray();

test('the root of the scene no longer moves all others', () => {
  const scene = new Scene();
  const early = new Group();
  scene.add(early);
  calmScene(scene);
  const root = new Group();
  const mesh = new Mesh();
  mesh.matrixAutoUpdate = false;
  root.add(mesh);
  scene.add(root);
  scene.updateMatrixWorld();
  const n = counted(mesh);
  for (let i = 0; i < 5; i++) scene.updateMatrixWorld();
  assert.equal(n(), 0);
  root.position.set(3, 0, 0);
  scene.updateMatrixWorld();
  assert.deepEqual([n(), at(mesh)], [1, [3, 0, 0]]);
  early.rotation.y = 1;
  scene.updateMatrixWorld();
  assert.ok(early.matrixWorld.elements[0] < 0.6);
});

test('below a still root nothing is visited until something is added or it is woken', () => {
  const scene = new Scene();
  calmScene(scene);
  const root = new Group();
  const tile = new Group();
  root.add(tile);
  scene.add(root);
  const wake = still(root);
  scene.updateMatrixWorld();
  let seen = 0;
  const { updateMatrixWorld } = tile;
  tile.updateMatrixWorld = function visited(f) { seen++; updateMatrixWorld.call(this, f); };
  scene.updateMatrixWorld();
  assert.equal(seen, 0);
  const house = new Mesh();
  house.position.set(1, 2, 3);
  tile.add(house);                                   // deep down
  scene.updateMatrixWorld();
  assert.deepEqual([seen, at(house)], [1, [1, 2, 3]]);
  house.position.x = 9;
  scene.updateMatrixWorld();
  assert.deepEqual(at(house), [1, 2, 3], 'not told');
  wake();
  scene.updateMatrixWorld();
  assert.deepEqual(at(house), [9, 2, 3]);
});

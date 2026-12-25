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

test('what changes its parent, and a matrix written by hand, are where three would have them', () => {
  const run = (calmly) => {
    const scene = new Scene();
    if (calmly) calmScene(scene);
    const far = new Group();
    far.position.x = 100;
    scene.add(far);
    const o = new Mesh();
    o.position.x = 1;
    scene.add(o);
    const child = new Mesh();
    o.add(child);
    scene.updateMatrixWorld();
    const seen = [at(child)[0]];
    far.add(o);
    scene.updateMatrixWorld();
    seen.push(at(child)[0]);
    scene.add(o);
    scene.updateMatrixWorld();
    seen.push(at(child)[0]);
    const hand = new Mesh();
    hand.matrixAutoUpdate = false;
    hand.matrix.makeTranslation(4, 0, 0);              // before it is added
    scene.add(hand);
    scene.updateMatrixWorld();
    seen.push(at(hand)[0]);
    hand.matrix.makeTranslation(9, 0, 0);
    scene.updateMatrixWorld();
    seen.push(at(hand)[0]);
    return seen;
  };
  assert.deepEqual(run(false), [1, 101, 1, 4, 9]);
  assert.deepEqual(run(true), run(false));
});

/** Instances written every frame: the one empty draw that gets a pool's program and buffers ready behind the loading screen. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MeshBasicMaterial } from 'three';
import { StreamPool, impostorGeometry, quadGeometry } from '../../src/world/flora/pools.js';

test('a pool that has not been drawn draws one instance of size 0, then nothing until it has some', () => {
  const p = new StreamPool('t', quadGeometry(), new MeshBasicMaterial(), 4);
  const block = { a: new Float32Array(4).fill(2), b: new Float32Array(4) };
  assert.deepEqual([p.mesh.visible, p.geometry.instanceCount, p.data[3]], [true, 1, 0]);
  p.begin();
  p.end();
  assert.deepEqual([p.mesh.visible, p.geometry.instanceCount, p.data[3]], [true, 1, 0]);
  p.mesh.onAfterRender();
  p.end();
  assert.deepEqual([p.mesh.visible, p.geometry.instanceCount], [false, 0]);
  p.begin();
  assert.ok(p.push(block, 0));
  p.end();
  assert.deepEqual([p.mesh.visible, p.geometry.instanceCount, p.data[3]], [true, 1, 2]);
  p.begin();
  p.end();
  p.warm();
  assert.deepEqual([p.mesh.visible, p.geometry.instanceCount, p.data[3]], [true, 1, 0]);
});

test('what only throws shadows is never drawn in the main pass, not even to get it ready', () => {
  const p = new StreamPool('t', quadGeometry(), new MeshBasicMaterial(), 4);
  p.shadowOnly = true;
  p.warm();
  assert.deepEqual([p.mesh.visible, p.geometry.instanceCount], [true, 0]);
});

test('the card of a picture: a crown and a stem that meet at y = 0', () => {
  const { position, uv } = impostorGeometry().attributes;
  assert.equal(position.count, 8);
  for (let i = 0; i < 8; i++) {
    const stem = position.getZ(i) === 1;
    assert.ok(stem ? position.getY(i) <= 0 : position.getY(i) >= 0);
    assert.ok(uv.getX(i) === (position.getX(i) + 1) / 2);
  }
});

/** The system object without a browser: what core may do to it before `init` is through. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import create from '../../src/world/flora/index.js';

test('dispose after an init that failed early: no error of its own, nothing left tracked', () => {
  const untracked = [];
  const removed = [];
  const flora = create({ gfx: { untrack: (name) => untracked.push(name) }, scene: { remove: (o) => removed.push(o.name) } });
  flora.preRender();
  flora.dispose();
  assert.deepEqual(untracked.sort(), ['flora.bark', 'flora.ground', 'flora.impostors', 'flora.leaf', 'flora.leafNormal', 'flora.meshes']);
  assert.deepEqual(removed, ['flora']);
});

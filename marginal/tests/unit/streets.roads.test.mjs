/** The ribbons of the main roads that stand in where a quadrant has no markings of its own yet. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { FarRoads, roadPieces } from '../../src/world/streets/farroads.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();
const run = (gen) => { let r; do r = gen.next(); while (!r.done); return r.value; };

test('a ribbon follows its road on the ground, as wide as the road, and lies in the quadrant it is kept in', () => {
  const pieces = run(roadPieces(world));
  assert.ok(pieces.size > 2);
  let seen = 0;
  for (const [key, w] of pieces) {
    const [ix, iz, q] = key.split(/[_.]/).map(Number);
    const half = world.tileSize / 2;
    const [x0, z0] = [world.bounds.xMin + ix * world.tileSize + (q & 1) * half, world.bounds.zMin + iz * world.tileSize + (q >> 1) * half];
    const [position, , road, lane] = w.data;
    for (let k = 0; k < w.indices.length; k += 6) {
      const v = w.indices.view()[k];
      const at = (i) => [0, 1, 2].map((c) => position[3 * (v + i) + c]);
      const [a, b, c, d] = [at(0), at(1), at(2), at(3)];
      const [mx, mz] = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4];
      assert.ok(mx > x0 - 1 && mx < x0 + half + 1 && mz > z0 - 1 && mz < z0 + half + 1, key);
      const wide = Math.hypot(b[0] - a[0], b[2] - a[2]);
      assert.ok(Math.abs(wide - (2 * road[4 * v + 1]) / 1000) < 0.02 * wide + 0.05, `${wide} m wide, not ${(2 * road[4 * v + 1]) / 1000}`);
      const near = world.roads.nearestEdge(mx, mz, { maxDist: 8 });
      assert.ok(near && near.d === undefined ? true : near.d < 4, 'on a road');
      assert.ok(lane[4 * v + 3] <= 7 || lane[4 * v + 3] === 10);
      // Seen from above: the first triangle turns so that its front is up.
      assert.ok((d[2] - a[2]) * (b[0] - a[0]) - (d[0] - a[0]) * (b[2] - a[2]) < 0 || Math.hypot(c[0] - a[0], c[2] - a[2]) < 0.5, 'faces up');
      seen++;
    }
  }
  assert.ok(seen > 50);
});

test('shown within reach, and not where a quadrant has its own', () => {
  const root = new Group();
  const roads = new FarRoads({ world, gfx: { layers: { TERRAIN: 0 } } }, root, new MeshBasicMaterial());
  run(roads.build());
  assert.equal(root.children.length, 1);
  const camera = new PerspectiveCamera(70, 1.7, 0.2, 6e4);
  const first = roads.pieces[0];
  camera.position.set(first.x, 400, first.z);
  camera.rotation.x = -Math.PI / 2;
  camera.updateMatrixWorld(true);
  roads.update(camera, 300);
  const on = () => roads.pieces.filter((p) => roads.batch.live.get(p.id).visible).map((p) => p.key);
  assert.ok(on().includes(first.key));
  assert.ok(on().every((key) => { const p = roads.pieces.find((o) => o.key === key); return Math.abs(p.x - first.x) < 300 && Math.abs(p.z - first.z) < 300; }));
  assert.ok(roads.batch.mesh.visible);
  roads.cover(first.key, true);
  roads.update(camera, 300);
  assert.ok(!on().includes(first.key));
  roads.cover(first.key, false);
  roads.update(camera, 300);
  assert.ok(on().includes(first.key));
  roads.dispose();
  assert.equal(root.children.length, 0);
});

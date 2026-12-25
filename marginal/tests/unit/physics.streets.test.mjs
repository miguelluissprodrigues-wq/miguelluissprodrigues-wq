/** What the street picture and the colliders share: lowered kerbs, columns of bridges, masts of the railway, island platforms. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { rig } from '../lib/physics-rig.mjs';
import { mastsOf } from '../../src/world/data/masts.js';
import { columnsOf } from '../../src/world/data/deckcolumns.js';
import { buildIsland, isPlatform } from '../../src/world/data/platforms.js';

const root = fileURLToPath(new URL('../../data/', import.meta.url));
const skip = await access(root + 'manifest.json').then(() => false, () => 'no data/');
const DOWN = { x: 0, y: -1, z: 0 };

test('masts stand where they are drawn', async () => {
  const r = await rig();
  const m = mastsOf(r.world)[0];
  await r.go(m.x, m.z);
  const hit = r.physics.raycast({ x: m.x + 2, y: m.y + 3, z: m.z }, { x: -1, y: 0, z: 0 }, 4, r.physics.GROUPS.STATIC);
  assert.ok(hit && Math.abs(hit.distance - 1.89) < 0.03, JSON.stringify(hit?.distance));
  assert.equal(hit.tag.source, 'prop');
  r.done();
});

test('real map: columns under bridges and the floor of island platforms are solid', { skip }, async () => {
  const r = await rig({ root, at: [0, 0] });
  const { world, physics } = r;
  const { bounds, tileSize } = world;
  let column = null; let floor = null;
  for (let ix = 0; ix < (bounds.xMax - bounds.xMin) / tileSize && !(column && floor); ix++) {
    for (let iz = 0; iz < (bounds.zMax - bounds.zMin) / tileSize && !(column && floor); iz++) {
      const t = await world.loadTile(ix, iz);
      if (!t || t.empty) continue;
      for (let i = 0; i < t.decks.count && !column; i++) [column] = columnsOf(world, t.decks, i);
      const w = { n: 0, p: [], indices: [], vertex(...v) { this.p.push(v); return this.n++; } };
      for (let i = 0; i < t.kerbs.count && !floor; i++) {
        if (isPlatform(world, t.kerbs, i)) for (const _ of buildIsland(w, world, t.kerbs, i)); // eslint-disable-line no-unused-vars
        if (w.n > 40) floor = [0, 2].map((c) => (w.p[w.n - 4][c] + w.p[w.n - 2][c]) / 2);
      }
    }
  }
  await r.go(column.x, column.z);
  const y = (column.foot + column.top) / 2;
  const hit = physics.raycast({ x: column.x + 3, y, z: column.z }, { x: -1, y: 0, z: 0 }, 5, physics.GROUPS.STATIC);
  assert.ok(hit && hit.tag.source === 'column' && Math.abs(hit.distance - 3 + column.r) < 0.02, JSON.stringify(hit?.tag));
  await r.go(...floor);
  const g = world.heightAt(...floor);
  const top = physics.raycast({ x: floor[0], y: g + 2, z: floor[1] }, DOWN, 4, physics.GROUPS.mask.wheel);
  assert.ok(top.tag.source === 'kerb' && Math.abs(top.point.y - g - world.manifest.constants.kerbHeight) < 0.03, `${top.tag.source} ${top.point.y - g}`);
  r.done();
});

test('real map: where a bridge forks, the parapet of one arm does not stand in the lanes of the other', { skip }, async () => {
  const r = await rig({ root, at: [2229, -346] });
  const { world, physics } = r;
  await r.go(2229, -346);
  const { roads } = world;
  const edge = roads.nearestEdge(2217, -362, { connected: true }).edge;            // the left arm, just off the deck
  for (const from of [roads.nearestEdge(2230, -344).edge, edge]) {
    for (let s = 0.5; s < Math.min(12, roads.edges.length[from]); s += 0.5) {
      for (let k = 0; k < roads.laneCount(2 * from); k++) {
        const [x, z, h] = roads.lanePoint(2 * from, k, s);
        const y = physics.groundAt(x, z, roads.heightAlong(from, s) + 1) + 0.6;
        for (const side of [-1, 1]) {
          const hit = physics.raycast({ x, y, z }, { x: Math.cos(h) * side, y: 0, z: Math.sin(h) * side }, 0.95, physics.GROUPS.STATIC);
          assert.equal(hit, null, `${hit?.tag.source} ${hit?.distance} m beside lane ${k} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
    }
  }
  r.done();
});

test('real map: every mast stands beside its rails at their height, and none on a carriageway', { skip }, async () => {
  const { loadFromDisk } = await import('../lib/node-world.mjs');
  const world = await loadFromDisk(root);
  const { roads } = world;
  const masts = mastsOf(world);
  assert.ok(masts.length > 270, `${masts.length} masts`);
  let widest = 0;
  for (const [i, m] of masts.entries()) {
    const at = `mast at ${m.x.toFixed(1)}, ${m.z.toFixed(1)}`;
    const p = roads.railAlong(m.track, m.s, [0, 0, 0, 0]);
    assert.ok(m.y <= p[1] + 1e-6 && p[1] - m.y <= 1, `${at}: foot ${(p[1] - m.y).toFixed(1)} m below the rails`);
    assert.ok(Math.abs(Math.hypot(m.x - p[0], m.z - p[2]) - 2.75) < 0.01, at);
    if (masts[i + 1]?.track === m.track) widest = Math.max(widest, masts[i + 1].s - m.s);
    for (const e of roads.edgesNear(m.x, m.z, 12)) {
      for (let s = 0; s <= roads.edges.length[e]; s += 0.5) {
        const [x, z] = roads.pointAlong(e, s);
        const y = roads.heightAlong(e, s);
        if (y < m.y - 2.5 || y > m.y + 8.5) continue;      // the street under the bridge that carries the track, or a bridge high above
        assert.ok(Math.hypot(x - m.x, z - m.z) > roads.edges.width[e] / 2 + 0.3, `${at} stands in ${roads.names[roads.edges.name[e]]}`);
      }
    }
  }
  assert.ok(widest < 105, `${widest} m without a mast`);
});

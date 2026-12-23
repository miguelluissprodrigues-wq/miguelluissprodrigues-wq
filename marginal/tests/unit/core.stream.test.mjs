import test from 'node:test';
import assert from 'node:assert/strict';
import { TileStream, inRing, quadRect, rectDistance, tilesWithin } from '../../src/world/stream.js';
import { JobScheduler } from '../../src/core/scheduler.js';
import { EventBus } from '../../src/core/events.js';
import { emptyTile } from '../../src/world/data/index.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const REAL = { tileSize: 500, tilesX: 25, tilesZ: 19, bounds: { xMin: -6500, xMax: 6000, zMin: -7000, zMax: 2500 } };

/** A world of empty tiles with the size of the real one. */
function bigWorld(load) {
  const w = {
    ...REAL, heightAt: () => 0, tileKey: (ix, iz) => ix + '_' + iz, retained: new Map(),
    tileAt: (x, z) => ({ ix: Math.floor((x + 6500) / 500), iz: Math.floor((z + 7000) / 500) }),
    retainTile(ix, iz) { this.retained.set(ix + '_' + iz, 1); }, releaseTile(ix, iz) { this.retained.delete(ix + '_' + iz); },
  };
  w.loadTile = load || (async (ix, iz) => emptyTile(ix, iz, w));
  return w;
}

function rig(world, more = {}) {
  const errors = [];
  const events = new EventBus();
  const scheduler = new JobScheduler({ manual: true, onError: (e) => errors.push(e.message) });
  const log = [];
  events.on('tile:enter', ({ tile }) => {
    assert.ok(tile.alive);
    assert.deepEqual(tile.qlod, [1, 1, 1, 1]);
    log.push('+' + tile.key);
  });
  events.on('quad:lod', ({ tile, q, lod, prevLod }) => {
    assert.ok(tile.alive);
    assert.notEqual(lod, prevLod);
    assert.equal(tile.qlod[q], lod);
    log.push(`${tile.key}.${q}=${lod}`);
  });
  events.on('tile:exit', ({ tile }) => {
    assert.ok(!tile.alive);
    assert.deepEqual(tile.qlod, [1, 1, 1, 1], 'LOD0 quadrants are taken down first');
    log.push('-' + tile.key);
  });
  const camera = { x: 0, z: 0 };
  const stream = new TileStream({
    world, events, scheduler, knobs: () => ({ lod0Radius: 150, lod1Radius: 500 }), slack: 40, camera: () => camera, manual: true,
    onError: (e, where) => errors.push(where + ': ' + e.message), ...more,
  });
  return { stream, scheduler, events, log, camera, errors };
}

test('geometry helpers', () => {
  assert.equal(rectDistance(5, 5, 0, 0, 10, 10), 0);
  assert.equal(rectDistance(-3, 14, 0, 0, 10, 10), 5);
  const tile = { x0: 500, z0: -500, x1: 1000, z1: 0 };
  assert.deepEqual([0, 1, 2, 3].map((q) => Object.values(quadRect(tile, q))), [
    [500, -500, 750, -250], [750, -500, 1000, -250], [500, -250, 750, 0], [750, -250, 1000, 0],
  ]);
  assert.ok(inRing(150, 150, 40, false) && !inRing(151, 150, 40, false) && inRing(190, 150, 40, true) && !inRing(191, 150, 40, true));
});

test('tilesWithin equals brute force and is sorted, also at the world edge and outside', () => {
  for (const [x, z, r] of [[0, 0, 500], [-6500, -7000, 900], [5999, 2499, 1500], [-250, -250, 500], [9000, 0, 500], [1234, -987, 350]]) {
    const want = [];
    for (let iz = 0; iz < 19; iz++) {
      for (let ix = 0; ix < 25; ix++) {
        const x0 = -6500 + 500 * ix;
        const z0 = -7000 + 500 * iz;
        if (rectDistance(x, z, x0, z0, x0 + 500, z0 + 500) <= r) want.push(ix + '_' + iz);
      }
    }
    const got = tilesWithin(REAL, x, z, r);
    assert.deepEqual(got.map((t) => t.ix + '_' + t.iz).sort(), want.sort());
    for (let i = 1; i < got.length; i++) assert.ok(got[i].dist >= got[i - 1].dist);
  }
});

test('nothing is emitted while frozen; settle brings the rings up; nearest first', async () => {
  const world = bigWorld();
  const { stream, log, errors } = rig(world);
  stream.setFocus(100, 100);
  stream.update();
  assert.deepEqual(log, []);
  assert.equal(stream.ready, false);
  stream.setFrozen(false);
  assert.equal(stream.ready, false);
  await stream.settle();
  assert.equal(stream.ready, true);
  assert.equal(stream.playable, true);
  const want = tilesWithin(REAL, 100, 100, 500);
  assert.equal(stream.active.size, want.length);
  assert.equal(world.retained.size, want.length);
  assert.equal(log.indexOf('+13_14'), 0, 'the tile under the focus comes first');
  const lod0 = [...stream.active.values()].flatMap((t) => t.qlod.map((l, q) => [t, q, l])).filter((e) => e[2] === 0);
  for (const [t, q] of lod0) {
    const r = quadRect(t, q);
    assert.ok(rectDistance(100, 100, r.x0, r.z0, r.x1, r.z1) <= 150);
  }
  // Quadrants at 0 m (own), 100 m (W, N), 141 m (NW) and exactly 150 m (E, S); NE and SW are at 180 m.
  assert.equal(lod0.length, 6);
  assert.deepEqual(errors, []);
});

test('hysteresis: swaying across a ring border does not thrash', async () => {
  const { stream, camera, log } = rig(bigWorld());
  stream.setFrozen(false);
  camera.x = 99;                                   // quadrant border at x = 250: 151 m away
  camera.z = 125;
  await stream.settle();
  camera.x = 101;
  await stream.settle();
  log.length = 0;
  for (let i = 0; i < 20; i++) {
    camera.x = i % 2 ? 101 : 62;                   // 149 m … 188 m
    await stream.settle();
  }
  assert.deepEqual(log.filter((l) => l.startsWith('13_14.1')), []);
  camera.x = 59;                                   // 191 m
  await stream.settle();
  assert.deepEqual(log.filter((l) => l.startsWith('13_14.1')), ['13_14.1=1']);
});

test('teleport: every tile leaves before new ones enter; a new activation is a new object', async () => {
  const { stream, log, events, scheduler } = rig(bigWorld());
  const seen = new Map();
  let cancelled = 0;
  events.on('tile:enter', ({ tile }) => {
    if (seen.has(tile.key)) assert.notEqual(seen.get(tile.key), tile);
    seen.set(tile.key, tile);
  });
  stream.setFrozen(false);
  stream.setFocus(0, 0);
  await stream.settle();
  const [first] = stream.active.values();
  scheduler.add(function* () { try { for (;;) yield; } finally { cancelled++; } }, { tile: first });
  assert.equal(stream.ready, false);
  log.length = 0;
  stream.setFocus(4000, -4000);
  stream.update();
  assert.equal(cancelled, 0, 'a job that never started has nothing to clean');
  assert.equal(scheduler.pending, 0);
  await stream.settle();
  const lastExit = log.findLastIndex((l) => l[0] === '-');
  const firstEnter = log.findIndex((l) => l[0] === '+');
  assert.ok(lastExit >= 0 && lastExit < firstEnter);
  stream.setFocus(0, 0);
  await stream.settle();
  stream.reset();
  assert.equal(stream.active.size, 0);
  assert.equal(stream.world.retained.size, 0);
});

test('a tile that leaves while loading emits nothing; failures are retried, then empty', async () => {
  const world = bigWorld();
  let release;
  const gate = new Promise((r) => { release = r; });
  let failures = 0;
  world.loadTile = async (ix, iz) => {
    if (ix === 13 && iz === 14 && failures < 99) {
      failures++;
      throw new Error('offline');
    }
    await gate;
    return emptyTile(ix, iz, world);
  };
  const { stream, log, errors } = rig(world);
  stream.setFrozen(false);
  stream.setFocus(-6000, -6500);
  stream.update();
  stream.setFocus(100, 100);
  stream.update();
  release();
  await stream.settle();
  assert.ok(!log.some((l) => /^[+-]\d_\d$/.test(l)), String(log));
  assert.equal(failures, 3);
  assert.deepEqual(errors, ['loadTile: offline']);
  assert.ok(stream.tileAt(100, 100).data.empty);
});

test('playable waits for LOD0 jobs and colliders only; settle syncs physics', async () => {
  const calls = [];
  const physics = { ensureAround: async (...a) => { calls.push(a); }, sync: () => calls.push('sync') };
  const { stream, scheduler, events } = rig(bigWorld(), { physics: () => physics });
  let far = 0;
  events.on('tile:enter', ({ tile }) => scheduler.add(function* () { yield; far++; }, { tile, priority: 2 }));
  events.on('quad:lod', ({ tile, q, lod }) => { if (lod === 0) scheduler.add(function* () { yield; }, { tile, q, priority: 1 }); });
  stream.setFrozen(false);
  stream.setFocus(100, 100);
  for (let i = 0; i < 30 && !stream.active.size; i++) {
    stream.update();
    await new Promise((r) => { setTimeout(r, 0); });
  }
  assert.equal(stream.playable, false);
  await stream.settlePlayable();
  assert.deepEqual(calls, [[100, 100, 150]]);
  assert.ok(far > 0);
  await stream.settle();
  assert.equal(calls.at(-1), 'sync');
});

test('on the fixture: data arrives, the class grid is built as a job, the missing tile is empty', async () => {
  const world = await loadFromDisk();
  const { stream, log, errors } = rig(world, { knobs: () => ({ lod0Radius: 300, lod1Radius: 900 }) });
  stream.setFrozen(false);
  stream.setFocus(100, 0);
  await stream.settle();
  assert.equal(stream.active.size, 4);
  assert.equal(stream.active.get('1_1').data.empty, true);
  assert.equal(stream.active.get('0_0').data, world.getTile(0, 0));
  assert.ok(log.includes('+1_1'));
  let built = 0;
  world.surfaceGridJob(0, 0).next().done && built++;
  assert.equal(built, 1, 'already built: the job returns at once');
  assert.deepEqual(errors, []);
});

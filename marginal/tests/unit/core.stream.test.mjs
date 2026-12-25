import test from 'node:test';
import assert from 'node:assert/strict';
import { Reach, TileStream, inRing, quadRect, rectDistance, tilesWithin } from '../../src/world/stream.js';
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

test('a quadrant that goes 0 → 1 → 0 between two yields completes one build', async () => {
  const { stream, scheduler, events, camera } = rig(bigWorld());
  scheduler.manual = false;
  const log = [];
  let turn = 0;
  let wholeTiles = 0;
  const settled = [];
  events.on('tile:enter', ({ tile }) => {
    if (tile.key === '13_14') scheduler.add(function* () { yield; yield; yield; wholeTiles++; }, { tile, priority: 2 });
  });
  events.on('quad:lod', ({ tile, q, lod }) => {
    if (tile.key !== '13_14' || q !== 1 || lod !== 0) return;
    const me = ++turn;
    settled.push(scheduler.add(function* () {
      try {
        log.push('start ' + me);
        yield;
        yield;
        yield;
        log.push('done ' + me);
        return me;
      } finally {
        log.push('clean ' + me);
      }
    }, { tile, q, priority: 1 }));
  });
  const move = (x) => { camera.x = x; stream.update(); };
  camera.x = 200;                                  // 50 m from the quadrant that starts at x = 250
  camera.z = 125;
  stream.setFrozen(false);
  for (let i = 0; i < 50 && !turn; i++) {
    stream.update();
    await new Promise((r) => { setTimeout(r, 0); });
  }
  assert.equal(turn, 1);
  while (!log.length) scheduler.run(0);            // the LOD1 of the tile goes first
  assert.deepEqual(log, ['start 1']);
  move(10);                                        // 240 m: LOD1
  assert.deepEqual(log, ['start 1', 'clean 1'], 'its finally block ran at once');
  assert.equal(scheduler.tileJobs((t, q) => q === 1), 0);
  move(200);
  move(10);                                        // away again before the second one started
  move(200);
  while (scheduler.pending) scheduler.run(0);
  assert.deepEqual(log, ['start 1', 'clean 1', 'start 3', 'done 3', 'clean 3']);
  assert.deepEqual(await Promise.all(settled), [undefined, undefined, 3]);
  assert.equal(wholeTiles, 1, 'the job of the whole tile is not touched');
});

test('playable waits for every job of a tile with LOD0 quadrants, also those for its LOD1 parts', async () => {
  const { stream, scheduler, events } = rig(bigWorld());
  scheduler.manual = false;
  const open = new Map();
  events.on('tile:enter', ({ tile }) => {
    for (const q of [undefined, 3, 2, 1, 0]) {         // of 12_13 only quadrant 3 is near: its job comes first
      const key = `${tile.key}.${q}`;
      open.set(key, tile);
      scheduler.add(function* () { yield; }, { tile, q, priority: 2 }).then(() => open.delete(key));   // done, or cancelled
    }
  });
  stream.setFrozen(false);
  stream.setFocus(100, 100);
  for (let i = 0; i < 2000 && !stream.playable; i++) {
    stream.update();
    if (!stream.playable) scheduler.run(0);
    await new Promise((r) => { setTimeout(r, 0); });
  }
  assert.ok(stream.playable);
  const lod0 = (t) => t.qlod.includes(0);
  assert.ok([...stream.active.values()].some((t) => lod0(t) && t.qlod.includes(1)), 'a tile with both');
  assert.deepEqual([...open].filter(([, t]) => lod0(t)).map(([k]) => k), []);
  assert.ok(open.size > 0, 'the tiles further out may still be building');
});

test('hold keeps settle waiting and ready false, until everybody has let go', async () => {
  const { stream, scheduler } = rig(bigWorld());
  stream.setFrozen(false);
  stream.setFocus(100, 100);
  await stream.settle();
  const a = stream.hold('far.terrain');
  const b = stream.hold('far.terrain');
  assert.equal(stream.ready, false);
  assert.equal(stream.playable, true, 'first play does not wait for the far field');
  assert.deepEqual(stream.holds, ['far.terrain', 'far.terrain']);
  let done = false;
  const settled = stream.settle().then(() => { done = true; });
  const later = () => new Promise((r) => { setTimeout(r, 5); });
  a();
  a();
  await later();
  assert.equal(done, false, 'releasing twice lets go of one');
  // The holder may need the scheduler: settle keeps it running.
  await scheduler.add(function* () { yield; }, { label: 'far.build' });
  assert.equal(done, false);
  b();
  await settled;
  assert.equal(stream.ready, true);
  assert.throws(() => stream.hold(), TypeError);
  stream.hold('gone');
  stream.reset();
  assert.deepEqual(stream.holds, [], 'the systems that held are disposed next');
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

test('the rings are drawn in ahead of a fast driver and when work waits, and tiles that are there stay', async () => {
  const reach = new Reach();
  reach.set(350, 1100, false);
  assert.deepEqual([reach.near, reach.far, reach.near_.x, reach.far_.x], [350, 1100, 0, 0], 'on foot: those of the tier');
  for (let i = 0; i < 600; i++) reach.moved(33 / 60, 0, 1 / 60);
  reach.set(350, 1100, false);
  assert.deepEqual([reach.near, reach.far].map(Math.round), [200, 700]);
  assert.ok(Math.abs(reach.near_.x - 66) < 1 && reach.near_.z === 0, 'two seconds ahead');
  reach.moved(4000, 0, 1 / 60);
  assert.equal(reach.vx, 0, 'a teleport is no speed');
  for (let i = 0; i < 8; i++) reach.look(0.5, () => 3);
  reach.set(350, 1100, false);
  assert.deepEqual([reach.near, reach.far], [130, 500], 'late');
  for (let i = 0; i < 12; i++) reach.look(0.5, () => 0);
  reach.set(350, 1100, false);
  assert.deepEqual([reach.near, reach.far], [350, 1100], 'and back');

  // The running game at 120 km/h: nobody who drives past sees a tile go that is within the ring of the tier, and what is near him is there.
  const world = bigWorld();
  let ms = 1;
  const { stream, camera, log, scheduler } = rig(world, { manual: false, nextFrame: async () => {}, clock: () => ms, knobs: () => ({ lod0Radius: 350, lod1Radius: 1100 }) });
  scheduler.manual = false;
  stream.setFrozen(false);
  camera.x = -5000; camera.z = -2000;
  const frame = async () => { ms += 1000 / 60; stream.update(); scheduler.run(1); await null; await null; };
  for (let i = 0; i < 60; i++) await frame();
  log.length = 0;
  for (let i = 0; i < 1800; i++) {
    camera.x += 120 / 3.6 / 60;
    await frame();
    if (i % 20) continue;
    for (const t of stream.active.values()) {
      for (let q = 0; q < 4; q++) { const r = quadRect(t, q); if (rectDistance(camera.x, camera.z, r.x0, r.z0, r.x1, r.z1) < 115) assert.equal(t.qlod[q], 0, `${t.key}.${q} at ${camera.x}`); }
    }
  }
  const seen = new Set();
  for (const l of log) { if (l[0] === '+') { assert.ok(!seen.has(l), 'built twice: ' + l); seen.add(l); } }
  assert.ok(stream.reach.far < 701 && stream.active.size < 34, `${stream.active.size} tiles`);
});

test('a tile that has been fetched is held until it is in play, however full the cache is', async () => {
  const held = [];
  const world = bigWorld(async (ix, iz) => { held.push(world.retained.has(ix + '_' + iz)); return emptyTile(ix, iz, world); });
  const { stream } = rig(world);
  stream.setFrozen(false);
  stream.setFocus(0, 0);
  await stream.settle();
  assert.ok(held.length > 8 && held.every(Boolean), 'the cache throws a tile away that nobody holds, and its ground has no classes then');
  // The real loader with a cache that is always full.
  const small = await loadFromDisk(undefined, { tileCacheSize: 1 });
  const real = rig(small, { knobs: () => ({ lod0Radius: 300, lod1Radius: 900 }) });
  real.stream.setFrozen(false);
  await real.stream.settle();
  for (const t of real.stream.active.values()) assert.equal(small.getTile(t.ix, t.iz), t.data, t.key);
  // Given up on the way: let go of.
  const slow = bigWorld(() => new Promise(() => {}));
  const s = rig(slow).stream;
  s.setFrozen(false);
  s.setFocus(0, 0);
  s.update();
  assert.ok(slow.retained.size > 0);
  s.reset();
  assert.equal(slow.retained.size, 0);
});

test('nothing is built twice when the rings shrink and grow: what was begun is finished, what lies ahead waits', async () => {
  const world = bigWorld();
  let ms = 1;
  const { stream, camera, scheduler, events } = rig(world, { manual: false, nextFrame: async () => {}, clock: () => ms, knobs: () => ({ lod0Radius: 350, lod1Radius: 1100 }) });
  scheduler.manual = false;
  const ran = new Map();
  const burn = (key) => function* () { ran.set(key, (ran.get(key) || 0) + 1); for (let i = 0; i < 30; i++) { ms += 2; yield; } };
  events.on('tile:enter', ({ tile }) => { for (const l of 'ab') scheduler.add(burn(l + tile.key), { priority: 1, tile, label: 'x.tile' }); });
  events.on('quad:lod', ({ tile, q, lod }) => { if (!lod) for (const l of 'abc') scheduler.add(burn(l + tile.key + q), { priority: 1, tile, q, label: 'x.quad' }); });
  const now = performance.now;
  performance.now = () => ms;
  try {
    stream.setFrozen(false);
    camera.x = -5000; camera.z = -2000;
    let late = 0;
    for (let i = 0; i < 5000; i++) {
      ms += 25;
      camera.x += (i % 1500 < 700 ? 120 : 30) / 3.6 / 25;                 // in fits and starts
      if (i % 900 === 0) stream.trim.near = stream.trim.near === 1 ? 0.5 : 1;      // the pace keeper takes and gives
      stream.update();
      scheduler.run(8);
      late = Math.max(late, stream.reach.late);
      await null; await null;
    }
    assert.ok(late > 0.4, 'it was under pressure');
  } finally { performance.now = now; }
  assert.ok(ran.size > 200, String(ran.size));
  assert.deepEqual([...ran].filter(([, n]) => n > 1), []);
});

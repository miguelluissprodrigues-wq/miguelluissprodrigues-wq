/**
 * The real stream, scheduler and budget on the real map and routes, with a virtual clock: jobs do nothing but take the time measured for
 * them at 4x throttling, tile files arrive after `LOAD` ms of that clock. No browser, no noise: the same numbers every time. For comparing versions of the order, the rings and the budget.
 *   node tests/perf/stream.virtual.mjs [--tiers high] [--cost 1] [--frame 1] [--trim 0.72,0.55] [--resize]     PERF_ROOT=<dir>: another copy of the project
 * `--cost`: factor on the time of every job; `--frame`: factor on the frame without its jobs; `--trim`: shares of the two rings, as the pace keeper's knobs `world.*` set them; `--resize`: ground maps are painted again near by.
 */
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const load = (path) => import(new URL(path, root).href);
const { loadFromDisk } = await load('tests/lib/node-world.mjs');
const { laneRoute } = await load('src/vehicles/autodrive.js');
const { TIER_KNOBS, jobBudget } = await load('src/core/config.js');
const { TileStream, rectDistance, quadRect } = await load('src/world/stream.js');
const { JobScheduler } = await load('src/core/scheduler.js');
const { EventBus } = await load('src/core/events.js');
const COST = Number(arg('cost', 1)); const FRAME = Number(arg('frame', 1)); const TRIM = arg('trim', '1,1').split(',').map(Number); const RESIZE = process.argv.includes('--resize');

/** ms a job at 4x, averages of `stream.drive.mjs` (24 December 2026), and the frame without jobs; `bg`: ms of the far field and sounds. */
const COSTS = {
  low: { town: { frame: 23, tile: [165, 212, 8, 39, 15], quad: [50, 191, 73, 45, 4], late: [20, 145] }, a5: { frame: 27, tile: [208, 203, 14, 14, 37], quad: [29, 200, 40, 30, 16], late: [10, 139] }, bg: 6000 },
  medium: { town: { frame: 57, tile: [200, 300, 12, 40, 25], quad: [53, 188, 170, 60, 20], late: [30, 180] }, a5: { frame: 53, tile: [200, 220, 14, 20, 36], quad: [27, 180, 55, 30, 36], late: [20, 150] }, bg: 9000 },
  high: { town: { frame: 75, tile: [200, 300, 12, 40, 25], quad: [53, 188, 194, 60, 20], late: [40, 200] }, a5: { frame: 61, tile: [200, 220, 14, 20, 36], quad: [27, 180, 60, 30, 36], late: [25, 150] }, bg: 11000 },
};
const ROUTES = { town: { from: [-13, 188], to: [1866, -330], kmh: 50, near: 150 }, a5: { from: [-1700, -2465], to: [5200, -2600], kmh: 120, near: 250 } };

const world = await loadFromDisk(new URL('data/', root).pathname);
let clock = 1;
performance.now = () => clock;
/** ms of the virtual clock from asking for a tile file until it is there; on the disk it takes a time of its own, which must not count. */
const LOAD = 150;
const files = [];
const loadTile = world.loadTile;
world.loadTile = (ix, iz) => new Promise((resolve, reject) => { files.push({ due: clock + LOAD, open: () => loadTile.call(world, ix, iz).then(resolve, reject) }); });
/** The end of a frame: files whose time has come are read, one after the other, however long that takes. */
const wait = async () => {
  while (files.length && files[0].due <= clock) await files.shift().open();
  await new Promise((r) => { setImmediate(r); });
};

async function drive(tier, name) {
  const { from, to, kmh, near } = ROUTES[name];
  const c = COSTS[tier][name];
  const knobs = TIER_KNOBS[tier];
  const events = new EventBus((e) => { throw e; });
  const scheduler = new JobScheduler({ onError: (e) => { throw e; } });
  const camera = { x: from[0], z: from[1] };
  let loading = true;
  const stream = new TileStream({ world, events, scheduler, knobs: () => knobs, slack: 40, camera: () => camera, loading: () => loading, nextFrame: wait, clock: () => clock });
  const burn = (ms) => function* () { for (let left = ms * COST; left > 0; left -= 2) { clock += Math.min(left, 2); yield; } };
  const tiles = new Map(); const quads = new Map(); const entered = new Set();
  const all = (list, done) => { let n = list.length; for (const p of list) p.then((v) => { if (v !== false && --n === 0) done(); }); };
  const add = (ms, o) => scheduler.add(function* () { yield* burn(ms)(); return true; }, o).then((v) => v === true);
  const close = (t) => rectDistance(stream.focus.x, stream.focus.z, t.x0, t.z0, t.x1, t.z1) <= knobs.lod0Radius;
  events.on('tile:enter', ({ tile }) => {
    if (tile.data.empty) { tiles.set(tile.key, clock); return; }
    entered.add(tile.key);
    all(c.tile.slice(0, 4).map((ms, i) => add(ms, { priority: close(tile) ? 1 : 2, tile, label: i + '.tile' })), () => tiles.set(tile.key, clock));
  });
  events.on('tile:exit', ({ tile }) => tiles.delete(tile.key));
  events.on('quad:lod', ({ tile, q, lod }) => {
    const key = tile.key + '.' + q;
    quads.delete(key);
    if (lod !== 0) return;
    if (tile.data.empty) { quads.set(key, clock); return; }
    all(c.quad.map((ms, i) => add(ms, { priority: i ? 1 : 0, tile, q, label: i + '.quad' })), () => {
      quads.set(key, clock);
      add(c.late[0], { priority: 2, tile, q, label: 'late' });
      if (RESIZE) add(c.late[1], { priority: 1, tile, q, label: 'resize' });
    });
  });
  if (stream.trim) Object.assign(stream.trim, { near: TRIM[0], far: TRIM[1] });
  stream.setFrozen(false);
  stream.setFocus(...from);
  const bg = Array.from({ length: 60 }, (_, i) => add(COSTS[tier].bg / 60, { priority: 3, label: (i % 2 ? 'audio' : 'far') + '.x' }));
  let bgDone = 0; const t0bg = clock; all(bg, () => { bgDone = clock; });
  let usual = 1 / 60;
  const frame = async (dtMs) => {
    stream.update();
    clock += loading ? 5 : c.frame * FRAME;
    const before = clock;
    usual += (Math.min(dtMs / 1000, 0.1) - usual) * 0.2;
    scheduler.run(loading ? 28 : jobBudget ? jobBudget(4, usual, scheduler.nearest) : 4);
    await wait();
    return clock - before;
  };
  let last = 16;
  // Before Play: as the game does, until what is near is there.
  for (let i = 0; i < 100000 && !(i > 9 && stream._wanted === 0 && scheduler.tileJobs() === 0); i++) { const t = clock; await frame(last); last = clock - t; }
  loading = false; stream.setFocus(null);
  const way = laneRoute(world, { x: from[0], z: from[1] }, { x: to[0], z: to[1] });
  let j = 1; [camera.x, camera.z] = way[0];
  const ran = new Map(); let twice = 0;
  const slice = scheduler._slice; scheduler._slice = function counted(job) { if (!job.gen && job.tile && !job.old) { const k = `${job.label}|${job.tile.key}|${job.q}`; ran.set(k, (ran.get(k) || 0) + 1); if (ran.get(k) > 1) twice++; } slice.call(this, job); };
  // The rule of the scheduler (`RANK.passed`), written down again so that older versions are measured the same way.
  const behind = ({ tile, q, distance }) => { const { vx, vz } = stream.reach; const r = q === null || q === undefined ? tile : quadRect(tile, q); return distance > 120 && ((r.x0 + r.x1) / 2 - camera.x) * vx + ((r.z0 + r.z1) / 2 - camera.z) * vz < 0; };
  const lost = new Set();                          // tiles in play whose data the cache has thrown away: their ground has no classes
  const wantedQ = new Set(); let again = 0; events.on('quad:lod', ({ tile, q, lod }) => { if (lod === 0 && !tile.data.empty) { const k = tile.key + '.' + q; if (wantedQ.has(k)) again++; wantedQ.add(k); } });
  const start = clock; const late = new Map(); let gap = 0; let time = 0; let oldest = 0; let oldestAhead = 0; let overAhead = 0; let jobMs = 0; const waits = [];
  entered.clear();
  while (j < way.length && clock - start < 120000) {
    const t = clock;
    jobMs += await frame(last);
    last = clock - t;
    let left = (kmh / 3.6) * (last / 1000);
    while (left > 0 && j < way.length) { const d = Math.hypot(way[j][0] - camera.x, way[j][1] - camera.z); if (d <= left) { [camera.x, camera.z] = way[j]; j++; left -= d; } else { camera.x += ((way[j][0] - camera.x) * left) / d; camera.z += ((way[j][1] - camera.z) * left) / d; left = 0; } }
    time += last;
    let hole = false;
    const at = world.tileAt(camera.x, camera.z);
    for (let ix = at.ix - 1; ix <= at.ix + 1; ix++) for (let iz = at.iz - 1; iz <= at.iz + 1; iz++) {
      const key = world.tileKey(ix, iz);
      if (!world.tileSet.has(key)) continue;
      const x0 = world.bounds.xMin + ix * world.tileSize; const z0 = world.bounds.zMin + iz * world.tileSize;
      const box = { x0, z0, x1: x0 + world.tileSize, z1: z0 + world.tileSize };
      if (rectDistance(camera.x, camera.z, box.x0, box.z0, box.x1, box.z1) <= near && !late.has(key)) late.set(key, !tiles.has(key));
      for (let q = 0; q < 4; q++) { const r = quadRect(box, q); if (rectDistance(camera.x, camera.z, r.x0, r.z0, r.x1, r.z1) <= 120 && !(tiles.has(key) && quads.has(key + '.' + q))) hole = true; }
    }
    if (hole) gap += last;
    for (const t of stream.active.values()) if (!t.data.empty && world.getTile(t.ix, t.iz) !== t.data) lost.add(t.key);
    let ahead = 0; let old = 0; for (const job of scheduler._queue) { job._at ??= clock; if (job.tile && job.distance <= 300) { old = Math.max(old, clock - job._at); if (!behind(job) && !((job.q ?? null) !== null && job.priority > 1)) ahead = Math.max(ahead, clock - job._at); } }
    oldest = Math.max(oldest, old); oldestAhead = Math.max(oldestAhead, ahead); if (ahead > 2000) overAhead += last; waits.push([old, last]);
  }
  const stop = clock;
  while (!(stream._wanted === 0 && scheduler.tileJobs() === 0) && clock - stop < 60000) { const t = clock; await frame(last); last = clock - t; }
  const drain = (clock - stop) / 1000;
  while (!bgDone && clock - stop < 300000) { const t = clock; await frame(last); last = clock - t; }
  const n = [...late.values()].filter(Boolean).length;
  const over = waits.reduce((s, [o, d]) => s + (o > 2000 ? d : 0), 0);
  console.log(`jobs twice ${twice}, quadrants wanted again ${again} of ${wantedQ.size}, tiles without data ${lost.size} | ${tier.padEnd(7)}${name.padEnd(5)} tiles late ${String(n).padStart(2)} of ${String(late.size).padEnd(3)} hole within 120 m ${((100 * gap) / time).toFixed(0).padStart(3)} %   oldest within 300 m ${(oldest / 1000).toFixed(1).padStart(5)} s, over 2 s ${((100 * over) / time).toFixed(0).padStart(3)} %, of that ahead and no decals ${(oldestAhead / 1000).toFixed(1).padStart(5)} s, ${((100 * overAhead) / time).toFixed(0).padStart(3)} %   jobs ${((1000 * jobMs) / time).toFixed(0).padStart(3)} ms/s   drained after ${drain >= 60 ? '> 60' : drain.toFixed(1)} s   background done after ${bgDone ? ((bgDone - t0bg) / 1000).toFixed(0) : 'never'} s`);
  stream.reset();
}
console.log(`${root} cost ${COST} frame ${FRAME}${RESIZE ? ' with repaints' : ''}`);
for (const tier of arg('tiers', 'low,medium,high').split(',')) for (const name of ['town', 'a5']) await drive(tier, name);

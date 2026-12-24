/**
 * What the drivers, vehicles, bodies and the map in memory keep while the player goes round the same way again and again: no browser, no picture.
 *   node --expose-gc tests/perf/growth.traffic.mjs [rounds = 3] [m/s = 22]
 * GROWTH_NOSOFT=1 leaves out `World.mapNewSoftBodies`. GROWTH_SNAP=dir writes heap snapshots at the start and the end. The player is a point that moves along the streets; one line a leg and one a round after a garbage collection.
 */
import { fileURLToPath } from 'node:url';
import { PerformanceObserver } from 'node:perf_hooks';
import { trafficRig } from '../lib/traffic-rig.mjs';
import { laneRoute } from '../../src/vehicles/autodrive.js';

const gcs = { minor: 0, major: 0, ms: 0, worst: 0 };
new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.detail.flags & 4) continue; if (e.detail.kind === 1) gcs.minor++; else gcs.major++; gcs.ms += e.duration; gcs.worst = Math.max(gcs.worst, e.duration); } }).observe({ entryTypes: ['gc'] });
const [rounds = 3, pace = 22] = process.argv.slice(2).map(Number);
const ROUTE = [[139, -45], [1911, -475], [2560, -185], [139, -45], [-1751, -1425], [-1700, -2465], [-199, -3008], [139, -45]];
const r = await trafficRig({ root: fileURLToPath(new URL('../../data/', import.meta.url)), at: ROUTE[0], quality: 'high', clock: 17 });
const { ctx, traffic, world, physics, vehicles } = r;
r.heard.push = () => 0;
if (process.env.GROWTH_NOSOFT) physics.world.mapNewSoftBodies = () => {};                       // what Rapier's own bookkeeping after each step costs
const MB = (b) => Math.round(b / 10485.76) / 100;
const bytes = (o, seen = new Set()) => { let n = 0; const stack = [o]; while (stack.length) { const q = stack.pop(); if (!q || typeof q !== 'object' || seen.has(q)) continue; seen.add(q); if (ArrayBuffer.isView(q)) { n += q.byteLength + 100; continue; } n += 32; if (q instanceof Map) { for (const [k, v] of q) { n += 24; stack.push(k, v); } continue; } if (q instanceof Set) { for (const v of q) { n += 16; stack.push(v); } continue; } for (const k in q) { n += 8; const v = q[k]; if (v && typeof v === 'object') stack.push(v); else if (typeof v === 'number') n += 8; } } return n; };
let cost = []; let made = 0;
const line = (what) => {
  globalThis.gc(); globalThis.gc(); const m = process.memoryUsage(); const net = traffic._net; const s = traffic.stats(); const p = physics.stats(); cost.sort((a, b) => a - b);
  console.log(JSON.stringify({ what, heap: MB(m.heapUsed), buffers: MB(m.arrayBuffers), external: MB(m.external), lanes: net.lanes.size, clusters: net.clusters.size, strips: net.strips.size, slots: net.slots.size, laneMB: MB(bytes([net.lanes, net.clusters, net.strips], new Set([world, net, net.world, net.roads, traffic._sim]))), cars: s.cars, real: s.real, parked: s.parked, loose: s.loose, gone: traffic._parking.gone.size, records: traffic._parking.records.size, avoid: traffic._sim.avoid.size, walls: traffic._sim.walls.size, list: vehicles.list.length, bodies: p.bodies, colliders: p.colliders, quads: p.quadrants, interpolated: p.interpolated, tick: [0.5, 0.95, 0.99].map((q) => +cost[Math.floor(cost.length * q)]?.toFixed(2)), kBtick: +(made / Math.max(cost.length, 1) / 1024).toFixed(1), gc: { minor: gcs.minor, major: gcs.major, msPerMinute: +((gcs.ms / Math.max(cost.length, 1)) * 3600).toFixed(0), worst: +gcs.worst.toFixed(1) } }));
  Object.assign(gcs, { minor: 0, major: 0, ms: 0, worst: 0 });
  cost = []; made = 0;
};
const snap = async (name) => { if (process.env.GROWTH_SNAP) (await import('node:v8')).writeHeapSnapshot(`${process.env.GROWTH_SNAP}/${name}.heapsnapshot`); };
line('start'); await snap('node0');
for (let k = 1; k <= rounds; k++) {
  for (let i = 1; i < ROUTE.length; i++) {
    const way = laneRoute(world, { x: ROUTE[i - 1][0], z: ROUTE[i - 1][1] }, { x: ROUTE[i][0], z: ROUTE[i][1] });
    let j = 1; let [x, z] = way[0]; let t = 0;
    const camera = ctx.camera.position; ctx.game = { cameraOwner: 'player', subject: () => ({ x, z, heading: 0 }) };
    while (j < way.length) {
      let left = pace / 60; while (left > 0 && j < way.length) { const d = Math.hypot(way[j][0] - x, way[j][1] - z); if (d <= left) { [x, z] = way[j]; j++; left -= d; } else { x += ((way[j][0] - x) * left) / d; z += ((way[j][1] - z) * left) / d; left = 0; } }
      camera.x = x; camera.z = z; if (t++ % 30 === 0) await r.go(x, z);
      const h0 = process.memoryUsage().heapUsed; const t0 = performance.now(); r.run(1 / 60); cost.push(performance.now() - t0); const h = process.memoryUsage().heapUsed - h0; if (h > 0) made += h;
    }
    line(`round ${k} leg ${i} (${Math.round(t / 60)} s)`);
  }
  await r.go(...ROUTE[0]); r.run(20); line(`ROUND ${k}`);
}
await snap('node1');
// What of it are the lanes? Everybody leaves, then the network forgets what it made.
const { _net: net, _sim: sim } = traffic; const lanes = net.lanes.size; const moves = [...net.lanes.values()].reduce((n, l) => n + (l.moves?.length ?? 0), 0);
const now = () => { globalThis.gc(); globalThis.gc(); const m = process.memoryUsage(); return [m.heapUsed, m.external]; };
while (sim.agents.length) sim.remove(sim.agents[0]);
r.run(1 / 30); while (sim.agents.length) sim.remove(sim.agents[0]);
const a = now(); for (const k of ['lanes', 'clusters', 'strips', 'slots']) net[k].clear(); net.zones?.clear?.(); sim.agents.length = 0; const b = now();
console.log(JSON.stringify({ lanes, moves, heapOfNetwork: MB(a[0] - b[0]), externalOfNetwork: MB(a[1] - b[1]), left: MB(b[0]) }));
process.exit(0);

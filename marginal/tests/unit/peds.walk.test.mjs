/** People on the fixture's graph: they stay on it, cross by the rules, and a long run leaves nothing behind. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PathNet } from '../../src/ai/peds/net.js';
import { Crossings, isGreen } from '../../src/ai/peds/crossings.js';
import { Party, Ped } from '../../src/ai/peds/person.js';
import { createRng } from '../../src/core/hash.js';
import { loadFromDisk } from '../lib/node-world.mjs';
import { H, fakeVehicle, pedsRig } from '../lib/peds-rig.mjs';

test('the graph: connected parts, directed geometry, next edges', async () => {
  const world = await loadFromDisk(); await world.loadPaths(); const net = new PathNet(world.paths, world); for (const _ of net.build()) void _;
  const { edges } = world.paths; let total = 0; for (const l of net.componentLength) total += l; assert.ok(Math.abs(total - edges.length.reduce((a, b) => a + b)) < 0.01);
  for (let e = 0; e < edges.count; e++) assert.equal(net.component[edges.a[e]], net.component[edges.b[e]]);
  const a = [0, 0, 0]; const b = [0, 0, 0]; const q = [0, 0, 0];
  for (let de = 0; de < 2 * edges.count; de++) {
    const L = net.length(de); net.point(de, 0.3 * L, 0.4, a); net.point(de ^ 1, 0.7 * L, -0.4, b);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3, 'the same point from both ends'); assert.ok(Math.abs(Math.cos(a[2] - b[2]) + 1) < 1e-6, 'opposite headings');
    net.project(de, a[0], a[1], 0.3 * L, 3, q); assert.ok(Math.abs(q[2] - 0.4) < 0.41 && (edges.vertStart[(de >> 1) + 1] - edges.vertStart[de >> 1] > 2 || (Math.abs(q[0] - 0.3 * L) < 1e-2 && Math.abs(q[1] - 0.4) < 1e-2)), 'projection');
  }
  const s = createRng(1).stream('t'); let de = 0;
  for (let i = 0; i < 20000; i++) { const n = net.choose(de, s.next); assert.equal(world.paths.startNode(n), world.paths.endNode(de)); assert.ok(!net.closed[n >> 1]); de = n; }
  net.closed.fill(1); assert.equal(net.choose(4, s.next), 5, 'nothing open: back');
});

test('may one cross? signal, zebra, gap', async () => {
  const world = await loadFromDisk(); let state = 'red'; let traffic; const c = new Crossings(world, () => traffic); const { crossings } = world.roads;
  let zebra = -1; let signal = -1; for (let i = 0; i < crossings.count; i++) if (crossings.signal[i] >= 0) signal = i; else zebra = i;
  const p = world.roads.pointAlong(crossings.edge[zebra], crossings.s[zebra]); const at = (d, speed) => ({ x: p[0] - Math.sin(p[2]) * d, z: p[1] + Math.cos(p[2]) * d, fx: Math.sin(p[2]), fz: -Math.cos(p[2]), speed, half: 2.1, wide: 0.9 });
  assert.equal(c.clear(zebra, 6, [], 0), true); assert.equal(c.clear(zebra, 6, [at(12, 13)], 0), false, 'too near to stop'); assert.equal(c.clear(zebra, 6, [at(75, 13)], 0), true, 'far enough to stop at a zebra');
  assert.equal(c.clear(zebra, 6, [at(-10, 13)], 0), true, 'gone past'); assert.equal(c.clear(zebra, 6, [at(1, 0)], 0), false, 'stands on the crossing'); assert.equal(c.clear(zebra, 6, [at(8, 0)], 0), true, 'has stopped for us');
  const flags = crossings.flags[zebra]; crossings.flags[zebra] = 0; assert.equal(c.clear(zebra, 6, [at(75, 13)], 0), false, 'unmarked: wait for a gap'); assert.equal(c.clear(zebra, 6, [at(89, 5)], 0), true); crossings.flags[zebra] = flags;
  const calls = []; traffic = { signalState(i, g) { calls.push([i, g]); return state; } };
  assert.equal(c.clear(signal, 6, [], 0), false, 'red'); state = 'amber'; assert.equal(c.clear(signal, 6, [], 0), false); state = 'green'; assert.equal(c.clear(signal, 6, [], 0), true); state = { state: 'green' }; assert.ok(isGreen(state)); assert.equal(c.clear(signal, 6, [], 0), true);
  assert.deepEqual(calls[0], [crossings.signal[signal], 2]);
  c.begin(); c.note(zebra, false); c.note(signal, false); assert.equal(c.count(zebra), 1, 'waits at a zebra'); assert.equal(c.count(signal), 0, 'the signal decides'); c.note(signal, true); assert.equal(c.count(signal), 1); c.begin(); assert.equal(c.count(zebra) + c.count(signal), 0); assert.equal(c.count(-1), 0); assert.equal(c.count(1e6), 0);
  // A zebra close to a junction: people wait for the signal of the street, so drivers do not wait for them.
  const { edges } = world.roads; const e = crossings.edge[zebra]; const s = crossings.s[zebra]; const old = edges.signal[2 * e]; edges.signal[2 * e] = 4; crossings.s[zebra] = edges.length[e] - 6;
  state = 'green'; c.note(zebra, false); assert.equal(c.signal(zebra), false); assert.equal(c.count(zebra), 0, 'green for drivers'); state = 'red'; assert.equal(c.signal(zebra), true); assert.equal(c.count(zebra), 1); state = 'green'; c.note(zebra, true); assert.equal(c.count(zebra), 1, 'on the carriageway he counts'); edges.signal[2 * e] = old; crossings.s[zebra] = s;
});

/** Somebody 6 m before a crossing of the fixture, about to take it. */
function walker(r, wanted) {
  const { net } = r.peds.sim; const { edges } = r.world.paths; const { crossings } = r.world.roads;
  for (let e = 0; e < edges.count; e++) {
    const c = edges.ref[e]; if (c < 0 || !net.isCrossing(2 * e) || (crossings.signal[c] >= 0) !== (wanted === 'signal')) continue; const n = r.world.paths.startNode(2 * e);
    for (let i = r.world.paths.nodes.adjStart[n]; i < r.world.paths.nodes.adjStart[n + 1]; i++) { const out = r.world.paths.nodes.adj[i]; if (out >> 1 === e || net.length(out) < 8) continue; const p = new Ped(r.peds.sim, { preset: 'casual', seed: 1, x: 0, z: 0 }); r.peds.list.push(p); p.put(new Party(r.peds.sim, [out ^ 1, 2 * e]), 0, net.length(out) - 6, 0.2); return { p, c, e }; }
  }
  throw new Error('no crossing');
}

test('waits at the kerb for the signal, then crosses', async () => {
  let state = 'red'; const r = await pedsRig({ at: [100, 130], traffic: { signalState: (i, g) => (g === 2 ? state : 'red') }, fill: false }); const { p, c, e } = walker(r, 'signal');
  r.run(25); assert.equal(p.state, 'kerb'); assert.ok(p.speed === 0); assert.equal(r.peds.waitingAt(c), 1); assert.equal(r.peds.onCrossing(c), 0);
  assert.notEqual(r.world.surfaceAt(p.x, p.z), r.world.ids.surface.asphalt, 'on the pavement'); state = 'green'; let on = 0; r.run(12, () => { if (r.peds.onCrossing(c)) on++; }); assert.ok(on > 60, 'ticks on the crossing: ' + on); assert.notEqual(p.edge() >> 1, e); assert.equal(p.waited, 0, 'the next street is another matter'); r.end();
});
for (const rails of [false, true]) test('waits for a gap in the traffic' + (rails ? ' of vehicles on rails' : ''), async () => {
  const vehicles = { list: [] }; const none = { list: [] };
  const traffic = rails ? { signalState: () => 'green', carsNear(x, z, m, out) { out.length = 0; for (const v of vehicles.list) out.push({ x: v.x, z: v.z, heading: v.heading, speed: v.speed, length: 4.2, width: 1.8, vehicle: null }); return out; } } : undefined;
  const r = await pedsRig({ at: [-60, 140], vehicles: rails ? none : vehicles, traffic, fill: false }); const { p, c } = walker(r, 'zebra'); const { crossings } = r.world.roads;
  const q = r.world.roads.pointAlong(crossings.edge[c], crossings.s[c]); const y = r.world.heightAt(q[0], q[1]); let hit = false; r.ctx.events.on('ped:knockdown', () => { hit = true; });
  // A car every 25 m at 14 m/s that never gives way.
  for (let i = 0; i < 5; i++) vehicles.list.push(fakeVehicle(q[0] - Math.sin(q[2]) * 25 * i, q[1] + Math.cos(q[2]) * 25 * i, q[2], 14, { y, id: i + 1 })); let on = 0;
  r.run(15, () => { for (const v of vehicles.list) { v.step(H); const d = (v.x - q[0]) * Math.sin(q[2]) - (v.z - q[1]) * Math.cos(q[2]); if (d > 40) { v.x -= Math.sin(q[2]) * 125; v.z += Math.cos(q[2]) * 125; } } if (p.onto) on++; });
  assert.equal(on, 0, 'never stepped out'); assert.equal(p.state, 'kerb'); vehicles.list.length = 0; r.run(12, () => { if (p.onto) on++; }); assert.ok(on > 60); assert.equal(hit, false); r.end();
});

test('ten minutes on the fixture: on the graph, outside the buildings, off the carriageway', { timeout: 300000 }, async () => {
  const r = await pedsRig({ at: [0, 100], hour: 18, lod0: 300 }); const { world, peds } = r; const { net, walls } = peds.sim; const S = world.ids.surface; const q = [0, 0, 0];
  const solid = []; for (const t of r.ctx.stream.active.values()) { const b = t.data.bld; for (let i = 0; i < b.count; i++) if (world.classes.buildingKind[b.kind[i]].solid) solid.push([b, i]); }
  const inside = (x, z) => solid.some(([b, i]) => { let c = false; const v0 = b.vertStart[b.ringStart[i]]; const v1 = b.vertStart[b.ringStart[i] + 1]; for (let v = v0, w = v1 - 1; v < v1; w = v++) { const ax = b.xz[2 * v]; const az = b.xz[2 * v + 1]; const bx = b.xz[2 * w]; const bz = b.xz[2 * w + 1]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; });
  const n = { samples: 0, street: 0, inside: 0, off: 0, fast: 0, float: 0, asleep: 0 }; const where = new Set(); let least = 99; let crossed = 0;
  r.run(600, (i) => {
    for (const p of peds.list) { if (Math.hypot(p.x - p.px, p.z - p.pz) > 6.5 * H * p.steps) n.fast++; if (p.state === 'walk' && Math.abs(p.y - p.py) > 0.09 * p.steps) n.float++; }
    if (i % 30) return; least = Math.min(least, peds.list.length);
    for (const p of peds.list) {
      n.samples++; where.add(p.edge() >> 1); if (p.onto) crossed++; const deck = !Number.isNaN(p.deckY); const s = world.surfaceAt(p.x, p.z);
      if (!deck && (s === S.asphalt || s === S.parking) && !p.onto && p.speed < 0.2) n.street++; if (!deck && inside(p.x, p.z)) n.inside++;
      if (p.state === 'walk') { net.project(p.edge(), p.x, p.z, p.d, 5, q); if (q[2] > Math.max(1.6, net.halfWidth(p.edge()) + 0.4)) n.off++; }
      if (!deck && Math.abs(p.y - world.heightAt(p.x, p.z)) > 0.65) n.float++; if (!deck && p.state === 'walk' && walls.clearance(p.x, p.z) < 0.1) n.inside++;
    }
  });
  console.log('soak', JSON.stringify({ ...n, least, edges: where.size, crossed, stats: peds.stats() })); assert.ok(n.samples > 20000); assert.deepEqual({ street: n.street, inside: n.inside, off: n.off, fast: n.fast, float: n.float }, { street: 0, inside: 0, off: 0, fast: 0, float: 0 });
  { const st = peds.stats(); assert.ok(st.stay > 0.6 * st.goal.spot, "places stay taken: " + JSON.stringify(st)); }
  assert.ok(where.size >= 12, 'edges used: ' + where.size); assert.ok(least > 15); const { bodies } = r.physics.stats(); peds.clearArea(0, 0, 1e6); r.tick(2); assert.ok(r.physics.stats().bodies <= bodies - 1 || bodies === 0); assert.equal(r.physics.stats().bodies, 0); r.end();
});

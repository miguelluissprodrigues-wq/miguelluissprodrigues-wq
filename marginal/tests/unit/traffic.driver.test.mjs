/** Drivers under orders: who makes way where only one fits, how they back up, what becomes of one who idles on rails, and of one who is hit. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { givesWay, wayBack } from '../../src/ai/traffic/giveway.js';
import { loadFromDisk } from '../lib/node-world.mjs';
import { trafficRig } from '../lib/traffic-rig.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const skip = existsSync(DATA + 'manifest.json') ? false : 'no data/';

/** An empty town round a place. */
async function empty(at, o = {}) {
  const r = await trafficRig({ at, ...o }); r.ctx.game = { cameraOwner: 'test', subject: () => ({ x: at[0], z: at[1] }) };
  r.traffic.density(0); for (const a of [...r.sim.agents]) r.sim.remove(a);
  return r;
}

/** Two of them, one from either end of an edge, each on to a street beyond the other end. */
async function meet(at, edge, parked = []) {
  const r = await empty(at, { root: DATA }); const { world, traffic, vehicles } = r; const { roads } = world; const L = roads.edges.length[edge]; const { adj, adjStart } = roads.nodes;
  const p = [0, 0, 0]; const q = [0, 0, 0]; roads.lanePoint(2 * edge, 0, L * 0.12, p); roads.lanePoint(2 * edge + 1, 0, L * 0.88, q);
  for (const [t, side] of parked) { const c = [0, 0, 0]; roads.pointAlong(edge, L * t, c, side); vehicles.spawn('van_a', { x: c[0], z: c[1], heading: c[2], parked: true }); }
  const beyond = (de) => {
    const n = roads.endNode(de); const t = [0, 0, 0]; let to = -1;
    for (let i = adjStart[n]; i < adjStart[n + 1]; i++) if ((adj[i] >> 1) !== edge && roads.isPermitted(adj[i]) && roads.edges.length[adj[i] >> 1] > 25) to = adj[i];
    if (to < 0) roads.lanePoint(de, 0, L * (de & 1 ? 0.02 : 0.98), t); else roads.lanePoint(to, 0, to & 1 ? roads.edges.length[to >> 1] - 22 : 22, t);
    return { x: t[0], z: t[1] };
  };
  const pair = [p, q].map(([x, z, heading]) => traffic.spawnScripted('sedan_a', { x, z, heading })); r.run(0.5);
  const out = { yielded: new Set(), touched: 0, back: 0, still: 0, met: Infinity, order: () => pair.map((d) => d.order) };
  r.ctx.events.on('vehicle:impact', ({ vehicle, other }) => { if (pair.some((d) => d.vehicle === vehicle) && pair.some((d) => d.vehicle === other.entity)) out.touched++; });
  pair[0].driveTo(beyond(2 * edge), { speed: 30 }); pair[1].driveTo(beyond(2 * edge + 1), { speed: 30 });
  let still = 0;
  out.seconds = r.run(140, () => {
    still = pair.every((d) => Math.abs(d.vehicle.state.speed) < 0.2) ? still + 1 / 60 : 0; out.still = Math.max(out.still, still);
    for (const d of pair) { if (d.retreat) out.yielded.add(d); out.back = Math.max(out.back, -d.vehicle.state.speed); }
    const [a, b] = pair.map((d) => d.a.body); if (a && b) out.met = Math.min(out.met, Math.hypot(a.x - b.x, a.z - b.z));
    const [A, B] = pair.map((d) => d.vehicle.body.translation()); const along = (A.x - p[0]) * Math.sin(p[2]) - (A.z - p[1]) * Math.cos(p[2]); const his = (B.x - p[0]) * Math.sin(p[2]) - (B.z - p[1]) * Math.cos(p[2]);
    return !(along > his + 6) || !pair.some((d) => d.arrived);
  });
  assert.deepEqual(r.errors, []); return { ...out, r };
}

for (const [name, at, edge, parked] of [['a street of 6 m with vans along one side, near (−70, 795)', [-70, 795], 4593, [0.36, 0.43, 0.5, 0.57, 0.64].map((t) => [t, 2])], ['the lanes of the car park near (2325, −278)', [2325, -278], 2991, []]]) {
  test(`nose to nose in ${name}: one of the two backs up, both get by`, { skip }, async () => {
    const m = await meet(at, edge, parked);
    console.log(`${m.yielded.size} made way, both past after ${m.seconds.toFixed(0)} s, at most ${m.back.toFixed(1)} m/s backwards`);
    assert.equal(m.yielded.size, 1, 'one, not both and not none'); assert.ok(m.seconds < 85, `${m.seconds} s`); assert.equal(m.touched, 0); assert.ok(m.back < 2.8, `${m.back} m/s backwards`);
    m.r.end();
  });
}

// 4 m wide and longer than anybody would look back for a wider place: there is none, and one of them backs round a corner into a side street.
for (const [edge, at] of [[108, [4781, -6676]], [114, [3385, -4231]], [73, [-1062, -1971]], [799, [2119, -5437]]]) {
  test(`nose to nose in a street too narrow for two (edge ${edge}): neither stands for ever`, { skip }, async () => {
    const m = await meet(at, edge); const [a, b] = m.order(); console.log(`edge ${edge}: ${m.yielded.size} made way, past after ${m.seconds.toFixed(0)} s, longest standstill of both ${m.still.toFixed(0)} s`);
    assert.ok(m.r.world.roads.edges.width[edge] < 4.5); assert.ok(m.yielded.size > 0 && (a === 'idle' || b === 'idle'), 'one has arrived'); assert.ok(m.still < 12, `both stood for ${m.still} s`); assert.equal(m.touched, 0); assert.ok(m.back < 3, `${m.back} m/s backwards`);
    m.r.end();
  });
}

test('there is a way back from every narrow street, but for a dead end', { skip }, async () => {
  const world = await loadFromDisk(DATA); const { roads } = world; const car = { dims: { length: 4.7, width: 1.8 } }; const P = [0, 0, 0]; const L = roads.edges.length; let n = 0; let none = 0;
  for (let e = 0; e < L.length; e += 7) {
    if (roads.edges.width[e] > 4.5 || L[e] < 40 || !roads.isPermitted(2 * e) || !roads.isPermitted(2 * e + 1)) continue;
    const ways = [0, 1].map((back) => { roads.pointAlong(e, L[e] / 2, P, 0); const s = back ? -1 : 1; return wayBack(world, { x: P[0] - Math.sin(P[2]) * 3 * s, z: P[1] + Math.cos(P[2]) * 3 * s, heading: P[2] + (back ? Math.PI : 0) }, car, car, []); }); n++;
    for (const w of ways) if (w) for (let i = 2; i < w.pts.length; i += 2) assert.ok(Math.hypot(w.pts[i] - w.pts[i - 2], w.pts[i + 1] - w.pts[i - 1]) < 7, `a jump in the way back on edge ${e}`);
    if (!ways[0] && !ways[1]) none++;
  }
  console.log(`${n} narrow streets, ${none} without a way back for either`); assert.ok(n > 200 && none < 0.02 * n, `${none} of ${n}`);
});

test('who makes way: the shorter way back, then the younger; both come to the same answer', () => {
  for (const [a, b] of [[{ cost: 8, id: 1 }, { cost: 20, id: 2 }], [{ cost: 8, id: 1 }, { cost: 8, id: 2 }], [{ cost: 30, id: 5 }, { cost: Infinity, id: 2 }], [{ cost: 8.2, id: 9 }, { cost: 8, id: 3 }]]) assert.notEqual(givesWay(a, b), givesWay(b, a));
  assert.ok(givesWay({ cost: 8, id: 1 }, { cost: 20, id: 2 }) && givesWay({ cost: 8, id: 3 }, { cost: 8, id: 2 }));
});

test('backs up at a walk, and not into a wall', async () => {
  const r = await empty([-300, 0]); const { traffic, physics } = r; const { RAPIER, GROUPS } = physics; const g = GROUPS.body.static;
  const p = [0, 0, 0]; const near = r.world.roads.nearestEdge(-300, 0); r.world.roads.pointAlong(near.edge, near.s, p, 0); const [x, z, heading] = p; const s = Math.sin(heading); const c = Math.cos(heading);
  for (const wall of [Infinity, 3]) {
    const d = traffic.spawnScripted('sedan_a', { x, z, heading }); const tail = d.a.L - d.a.over - d.a.wb / 2; let block = null; let most = 0; let hit = 0;
    if (wall < Infinity) { const l = tail + wall; block = physics.world.createCollider(RAPIER.ColliderDesc.cuboid(4, 1.5, 0.2).setTranslation(x - s * l, r.world.heightAt(x, z) + 1, z + c * l).setRotation(physics.headingQuat(heading)).setCollisionGroups(g.collision).setSolverGroups(g.solver)); }
    const off = r.ctx.events.on('vehicle:impact', ({ vehicle, other }) => { if (vehicle === d.vehicle && other.kind === 'static' && !other.source) hit++; });
    r.run(0.5); d.order = 'drive'; d.target = { x: x + s * 200, z: z - c * 200 }; d.options = { lawful: true }; const from = d.vehicle.body.translation(); d.backing = 4; d.turn = 0.001;
    r.run(4, () => { most = Math.max(most, -d.vehicle.state.speed); return d.backing > 0; }); const to = d.vehicle.body.translation(); const went = Math.hypot(to.x - from.x, to.z - from.z);
    assert.ok(most > 0.8 && most < 2.2, `${most} m/s`); assert.equal(hit, 0, 'touched the wall'); if (block) { assert.ok(went < wall - 0.05 && went > 1, `${went} m`); physics.world.removeCollider(block, true); } else assert.ok(went > 3, `${went} m`);
    off?.(); d.release(); d.vehicle.despawn(); r.run(0.1);
  }
  r.end();
});

test('idle on rails, and the ground becomes solid: he stands there like any vehicle, and flings nobody away', async () => {
  const r = await empty([0, 0]); const { traffic, vehicles } = r; const p = [0, 0, 0]; const near = r.world.roads.nearestEdge(0, 0); r.world.roads.pointAlong(near.edge, near.s, p, 0); const [x, z, heading] = p;
  const d = traffic.spawnScripted('sedan_a', { x, z, heading }); d.vehicle.setRails(true); d.vehicle.setSpeed(20); assert.equal(d.vehicle.mode, 'rails');
  r.run(0.2); assert.equal(d.order, 'idle'); assert.equal(d.vehicle.mode, 'dynamic'); r.run(2); assert.ok(Math.abs(d.vehicle.state.speed) < 0.1);
  const ram = vehicles.spawn('hatch_a', { x: x - Math.sin(heading) * 9, z: z + Math.cos(heading) * 9, heading, speed: 9 }); let most = 0;
  r.run(3, () => { for (const v of [ram, d.vehicle]) { const u = v.body.linvel(); most = Math.max(most, Math.hypot(u.x, u.y, u.z)); } });
  const at = d.vehicle.body.translation(); assert.ok(Math.hypot(at.x - x, at.z - z) > 0.3, 'it gives way'); assert.ok(most < 10, `${most} m/s`); r.end();
});

test('a driver who is hit lets go of the wheel, whoever he drives for: the car rolls out and stands, the figure lies over the wheel', async () => {
  const r = await empty([0, 0]); const { traffic, vehicles, sim } = r; const down = []; r.ctx.events.on('traffic:driverDown', ({ vehicle }) => down.push(vehicle));
  const p = [0, 0, 0]; const near = r.world.roads.nearestEdge(0, 0); const L = r.world.roads.edges.length[near.edge]; r.world.roads.lanePoint(2 * near.edge, 0, Math.min(near.s, L - 60 > 5 ? L - 60 : 5), p);
  const d = traffic.spawnScripted('sedan_a', { x: p[0], z: p[1], heading: p[2] }); const v = d.vehicle; let told = null; const masks = []; v.visual = { setOccupants: (m) => masks.push(m), setWheel() {}, setLights() {}, dispose() {}, lod() {} };
  d.driveTo({ x: p[0] + Math.sin(p[2]) * 300, z: p[1] - Math.cos(p[2]) * 300 }, { speed: 50 }).then((ok) => { told = ok; }); r.run(5, () => v.state.speed < 7); assert.ok(v.state.speed > 4, `${v.state.speed}`); const before = v.state.speed;
  assert.equal(traffic.knockOut(v), true); assert.equal(d.alive, false); assert.equal(v.driver, null); assert.equal(v.owner, null); assert.ok(v.slumped); assert.equal(masks.at(-1), 65537); assert.equal(traffic.knockOut(v), false, 'once'); await Promise.resolve(); assert.equal(told, false, 'his orders have ended');
  r.run(0.5); assert.ok(v.state.speed < before && v.state.speed > 1, 'it does not stop dead'); r.run(20); assert.ok(Math.abs(v.state.speed) < 0.2, `${v.state.speed}`); assert.ok(v.alive, 'nobody took it away');
  v.driver = 'dummy'; assert.equal(v.slumped, false, 'whoever sits down there takes the place'); assert.equal(masks.at(-1), 1); v.visual = null;
  // One of the traffic.
  traffic.density(1); r.run(60, () => !sim.agents.some((o) => o.phys)); const a = sim.agents.find((o) => o.phys); assert.ok(a, 'a real one drives'); const w = a.phys.vehicle; assert.equal(traffic.knockOut(w), true); assert.equal(w.agent, null); assert.ok(!sim.agents.includes(a)); assert.deepEqual(down, [v, w]);
  // Not the player's.
  const mine = vehicles.spawn('hatch_a', { x: p[0] + 30, z: p[1] }); mine.driver = { player: true }; r.ctx.systems.player = { vehicle: mine }; assert.equal(traffic.knockOut(mine), false); delete r.ctx.systems.player;
  r.end();
});

test('the list of vehicles near a place uses its entries again', async () => {
  const r = await trafficRig({ at: [0, 0] }); r.run(1); const out = []; r.traffic.carsNear(0, 0, 300, out); assert.ok(out.length > 3); const first = [...out]; r.run(0.1); r.traffic.carsNear(0, 0, 300, out);
  for (let i = 0; i < Math.min(first.length, out.length); i++) assert.equal(out[i], first[i]);
  r.end();
});

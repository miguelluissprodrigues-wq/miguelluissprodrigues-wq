import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFromDisk } from '../lib/node-world.mjs';
import * as C from '../../tools/fixture/content.mjs';

const world = await loadFromDisk();
const { roads, ids, classes } = world;
const { edges, nodes } = roads;
const near = (a, b, tol = 0.01, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const byDistance = { metric: 'distance' };
const ids2 = (r) => Array.from(r.edges, (de) => de >> 1);

test('nodes and edges hold the authored table', () => {
  assert.equal(nodes.count, C.NODES.length);
  C.NODES.forEach(([x, z, ...flags], i) => {
    near(nodes.xz[2 * i], x, 1e-4);
    near(nodes.xz[2 * i + 1], z, 1e-4);
    assert.equal(nodes.flags[i], flags.reduce((m, f) => m | (1 << ids.nodeFlag[f]), 0));
  });
  assert.equal(edges.count, C.EDGES.length);
  C.EDGES.forEach((e, i) => {
    assert.deepEqual([edges.a[i], edges.b[i], edges.name[i], classes.roadClass[edges.cls[i]].name, edges.lanesF[i], edges.lanesB[i], edges.speed[i], edges.level[i]],
      [e.a, e.b, e.name, e.cls, e.lanesF, e.lanesB, e.speed, e.level]);
    near(edges.width[i], e.width, 1e-4);
    assert.equal(edges.flags[i], e.flags.reduce((m, f) => m | (1 << ids.edgeFlag[f]), 0));
    assert.deepEqual([classes.control[edges.ctl[2 * i]].name, classes.control[edges.ctl[2 * i + 1]].name], [e.ctlF, e.ctlR]);
    assert.equal(edges.vertStart[i + 1] - edges.vertStart[i], e.via.length + 2);
    assert.equal(edges.yStart[i] >= 0, e.y !== null);
  });
  for (const e of [2, 3, 4, 5]) near(edges.length[e], 18.75, 0.03);
  near(edges.length[9], 240);
});

test('adjacency lists exactly the permitted directions', () => {
  for (let n = 0; n < nodes.count; n++) {
    const leaving = Array.from(nodes.adj.slice(nodes.adjStart[n], nodes.adjStart[n + 1])).sort((a, b) => a - b);
    const want = [];
    for (let e = 0; e < edges.count; e++) {
      if (edges.a[e] === n) want.push(2 * e);
      if (edges.b[e] === n && edges.lanesB[e]) want.push(2 * e + 1);
    }
    assert.deepEqual(leaving, want);
    assert.equal(nodes.degree[n], C.EDGES.filter((e) => e.a === n || e.b === n).length);
    for (const de of leaving) assert.equal(roads.startNode(de), n);
  }
  assert.equal(roads.isPermitted(2 * 21 + 1), false);
});

test('records: controls, signals, crossings, bus stops, turns', () => {
  C.CONTROLS.forEach(([de, s, kind], i) => {
    assert.equal(roads.controlRecord(de), i);
    near(roads.controls.s[i], s, 1e-4);
    assert.equal(classes.control[roads.controls.kind[i]].name, kind);
  });
  C.SIGNALS[0].de.forEach((de, k) => assert.equal(edges.signal[de], C.SIGNALS[0].group[k]));
  assert.equal(edges.signal[2], -1, 'crossing signals are found through crossings');
  assert.deepEqual([...roads.crossings.signal], [-1, 1]);
  assert.deepEqual([roads.crossings.edgeStart[1], roads.crossings.edgeStart[2]], [0, 2]);
  assert.deepEqual([...roads.crossings.flags], [1, 3]);
  assert.deepEqual([roads.busStops.edgeStart[10], roads.busStops.edgeStart[11]], [1, 2]);
  near(roads.busStops.s[1], 100);
  assert.equal(roads.turnAllowed(18, 16), false);
  assert.equal(roads.turnAllowed(18, 20), true);
  assert.equal(roads.turnAllowed(18, 22), false, 'edges do not meet');
  assert.equal(roads.turnAllowed(2 * 15, 2 * 21), true);
  assert.equal(roads.turnAllowed(2 * 6, 2 * 21 + 1), false, 'against the one-way');
});

test('rail section and position along the track', () => {
  const { rail } = roads;
  assert.deepEqual([rail.count, rail.length[0], rail.stations.count], [1, 300, 1]);
  assert.equal(roads.names[rail.stations.name[0]], 'Alto');
  const p = roads.railAlong(0, rail.stations.s[0]);
  near(p[0], 480);
  near(p[2], -340);
  near(p[1], 17.3 - 3.6 * (110 / 150));
  near(Math.abs(p[3]), Math.PI, 1e-6, 'heading south');
});

test('pointAlong, tangentAlong and heightAlong', () => {
  const p = roads.pointAlong(9, 100);
  near(p[0], -300);
  near(p[1], -250);
  near(p[2], Math.PI / 2, 1e-6);
  near(roads.pointAlong(9, 100, [0, 0, 0], 3)[1], -247, 0.01, 'right of eastbound is south');
  assert.deepEqual(roads.pointAlong(9, -5).slice(0, 2), roads.pointAlong(9, 0).slice(0, 2));
  near(roads.pointAlong(9, 1e6)[0], -160);
  for (let e = 0; e < edges.count; e++) {
    const v = edges.vertStart[e + 1] - 1;
    near(roads.pointAlong(e, edges.length[e])[0], edges.xz[2 * v], 1e-3);
    const t = roads.tangentAlong(e, edges.length[e] / 2);
    near(Math.hypot(...t), 1, 1e-6);
    near(Math.sin(roads.pointAlong(e, edges.length[e] / 2)[2]), t[0], 1e-6);
  }
  // Over the bridge the road is the deck, 7 m above the terrain; elsewhere it is the terrain.
  near(roads.heightAlong(12, 15), 19.5, 1e-4);
  near(world.heightAt(300, -250), 12.5);
  near(roads.heightAlong(11, 200), world.heightAt(240, -250), 1e-4);
  near(roads.heightAlong(6, 50, 3), world.heightAt(-157, 98), 1e-3);
});

test('lane model', () => {
  near(roads.laneWidth(9), 3.5);
  near(roads.dividerOffset(9), -1.75);
  near(roads.laneOffset(18, 0), 0);
  near(roads.laneOffset(18, 1), 3.5);
  near(roads.laneOffset(19, 0), -3.5);
  near(roads.laneOffset(2 * 21), 0, 0.01, 'one-way centre');
  near(roads.laneOffset(2 * 8), 0, 0.01, 'narrow edge: shared lane');
  assert.deepEqual([roads.laneCount(18), roads.laneCount(19)], [2, 1]);
  const p = roads.lanePoint(2 * 10 + 1, 0, 100);
  near(p[1], -251.75, 0.01, 'westbound keeps to the north side');
  near(p[2], -Math.PI / 2, 1e-6);
});

/** Nearest edge by brute force over densely tested segments. */
function bruteNearest(x, z, ok = () => true) {
  let best = { d: Infinity, e: -1 };
  for (let e = 0; e < edges.count; e++) {
    if (!ok(e)) continue;
    for (let v = edges.vertStart[e]; v < edges.vertStart[e + 1] - 1; v++) {
      const [ax, az, bx, bz] = edges.xz.slice(2 * v, 2 * v + 4);
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
      const d = Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
      if (d < best.d - 1e-6) best = { d, e };
    }
  }
  return best;
}

test('nearestEdge, edgesNear and nodeNear equal brute force', () => {
  const out = {};
  const noRing = { excludeFlags: roads.flagMask('roundabout', 'bridge') };
  for (let k = 0; k < 1500; k++) {
    const x = -460 + ((k * 0.754877666) % 1) * 1120;       // some points lie outside the world
    const z = -660 + ((k * 0.569840291) % 1) * 1120;
    const want = bruteNearest(x, z);
    const got = roads.nearestEdge(x, z, undefined, out);
    assert.equal(got, out);
    near(got.dist, want.d, 1e-3, `at ${x}, ${z}:`);
    near(Math.hypot(x - got.x, z - got.z), got.dist, 1e-3);
    const p = roads.pointAlong(got.edge, got.s);
    near(p[0], got.x, 2e-3);
    near(p[1], got.z, 2e-3);
    near(roads.nearestEdge(x, z, noRing).dist, bruteNearest(x, z, (e) => !(edges.flags[e] & noRing.excludeFlags)).d, 1e-3);
    const n = roads.nodeNear(x, z);
    const d = (i) => Math.hypot(x - nodes.xz[2 * i], z - nodes.xz[2 * i + 1]);
    for (let i = 0; i < nodes.count; i++) assert.ok(d(n) <= d(i) + 1e-6);
    const r = 60;
    const inside = [];
    for (let e = 0; e < edges.count; e++) if (bruteNearest(x, z, (i) => i === e).d <= r) inside.push(e);
    assert.deepEqual(roads.edgesNear(x, z, r), inside);
  }
  assert.equal(roads.nodeNear(550, 350, 50), -1);
});

test('nearestEdge filters', () => {
  assert.equal(roads.nearestEdge(550, 350, { maxDist: 50 }), null);
  assert.equal(roads.nearestEdge(302, -251).edge, 12);
  assert.equal(roads.nearestEdge(302, -251, { y: 12.5 }).edge, 19, 'a car under the bridge is on the lower street');
  assert.equal(roads.nearestEdge(302, -251, { y: 19.5 }).edge, 12);
  assert.equal(roads.nearestEdge(302, -251, { level: 0 }).edge, 19);
  assert.equal(roads.nearestEdge(302, -251, { heading: 0 }).edge, 19);
  assert.equal(roads.nearestEdge(-160, 206, { named: true }).edge, bruteNearest(-160, 206, (e) => edges.name[e] !== 0).e);
  assert.equal(roads.nearestEdge(0, -250, { classMask: 1 << ids.roadClass.secondary }).edge, 1);
  const west = roads.nearestEdge(-60, -252, { heading: -Math.PI / 2 });
  assert.deepEqual([west.edge, west.dir], [10, 1]);
  near(west.offset, -2, 1e-4, 'left of a→b');
  near(west.heading, -Math.PI / 2, 1e-6);
  // The one-way street is no match for a driver heading east.
  assert.notEqual(roads.nearestEdge(-60, -20, { heading: Math.PI / 2 }).edge, 21);
  assert.equal(roads.nearestEdge(-60, -20, { heading: -Math.PI / 2 }).edge, 21);
});

test('route check values of the fixture', () => {
  const east = roads.route(16, 11, byDistance);
  assert.deepEqual(ids2(east), [0, 4, 5, 1, 15, 16, 11, 12, 13, 14]);
  near(east.length, 1423.5, 0.1);
  const around = roads.route(13, 14, byDistance);
  assert.deepEqual([...around.edges], [13, 6, 8, 10, 2, 30]);
  near(around.length, 592.25, 0.1);
  const direct = roads.route(14, 13, byDistance);
  assert.deepEqual([...direct.edges], [42]);
  near(direct.length, 200);
  assert.equal(roads.route(13, 12).edges.at(-1), 2 * 19 + 1, 'node 12 only through node 2');
  assert.equal(roads.route(12, 13).edges[0], 2 * 19);
});

test('every route obeys one-way streets, turn restrictions and the ring', () => {
  for (let a = 0; a < nodes.count; a++) {
    for (let b = 0; b < nodes.count; b++) {
      const r = roads.route(a, b);
      if (a === b) {
        assert.equal(r.length, 0);
        continue;
      }
      assert.ok(r, `route ${a} → ${b}`);
      assert.equal(roads.startNode(r.edges[0]), a);
      assert.equal(roads.endNode(r.edges.at(-1)), b);
      r.edges.forEach((de, i) => {
        assert.ok(roads.isPermitted(de));
        if (i) assert.ok(roads.turnAllowed(r.edges[i - 1], de));
      });
    }
  }
});

test('the forbidden left turn is refused', () => {
  const r = roads.route({ edge: 9, s: 10, dir: 0 }, { edge: 8, s: 50 }, byDistance);
  for (let i = 1; i < r.edges.length; i++) assert.ok(!(r.edges[i - 1] === 18 && r.edges[i] === 16));
  assert.ok(r.length > 230 + 50 + 100, 'it takes a detour');
  assert.equal(roads.route(6, 3).edges.length, 1);
});

test('distance routes are optimal (against Bellman-Ford over directed edges)', () => {
  const E2 = 2 * edges.count;
  for (const from of [16, 13, 3, 21]) {
    const cost = new Array(E2).fill(Infinity);
    for (let de = 0; de < E2; de++) if (roads.isPermitted(de) && roads.startNode(de) === from) cost[de] = edges.length[de >> 1];
    for (let changed = true; changed;) {
      changed = false;
      for (let p = 0; p < E2; p++) {
        if (cost[p] === Infinity) continue;
        for (let q = 0; q < E2; q++) {
          if (!roads.turnAllowed(p, q) || (q === (p ^ 1) && nodes.degree[roads.endNode(p)] > 1)) continue;
          if (cost[p] + edges.length[q >> 1] < cost[q] - 1e-6) {
            cost[q] = cost[p] + edges.length[q >> 1];
            changed = true;
          }
        }
      }
    }
    for (let to = 0; to < nodes.count; to++) {
      if (to === from) continue;
      const best = Math.min(...cost.filter((_, de) => roads.isPermitted(de) && roads.endNode(de) === to));
      near(roads.route(from, to, byDistance).length, best, 0.01, `${from} → ${to}`);
    }
  }
});

test('routes between positions on edges', () => {
  const ahead = roads.route({ edge: 1, s: 20 }, { edge: 1, s: 120 });
  assert.deepEqual([...ahead.edges], [2]);
  near(ahead.length, 100);
  const back = roads.route({ edge: 1, s: 120 }, { edge: 1, s: 20 });
  assert.deepEqual([...back.edges], [3]);
  near(back.length, 100);
  // On a one-way street the target just behind needs the whole block.
  const block = roads.route({ edge: 21, s: 100 }, { edge: 21, s: 50 }, byDistance);
  assert.deepEqual([block.edges[0], block.edges.at(-1), block.s0, block.s1], [42, 42, 100, 50]);
  near(block.length, 100 + 592.25 + 50, 0.1);
  // Facing the wrong way: no turning on the spot.
  const facing = roads.route({ x: -60, z: -250, heading: -Math.PI / 2 }, { edge: 10, s: 150 });
  assert.equal(facing.edges[0], 21);
  assert.ok(facing.edges.length > 1);
  const line = roads.routeLine(block);
  let len = 0;
  for (let i = 2; i < line.length; i += 2) len += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
  near(len, block.length, 0.1, 'routeLine length');
  near(line[0], -60);
  near(line.at(-2), -10);
});

test('route options: avoid flags, unknown ends', () => {
  const r = roads.route(16, 11, { avoid: roads.flagMask('bridge') });
  assert.equal(r, null, 'the bridge is the only way east');
  assert.ok(!ids2(roads.route(1, 9)).includes(20));
  assert.throws(() => roads.route(0, 99), RangeError);
  assert.throws(() => roads.flagMask('nope'));
  for (const bad of [-1, 1.5, NaN, Infinity, 23, { node: 1.5 }, { edge: 25, s: 0 }, { edge: 0.5, s: 0 }, { edge: 1, s: 2, dir: 2 }]) {
    assert.throws(() => roads.route(bad, 0), RangeError, JSON.stringify(bad));
    assert.throws(() => roads.route(0, bad), RangeError, JSON.stringify(bad));
  }
  for (const bad of [null, undefined, 'a', '3', {}, { node: '3' }, { edge: '1', s: 0 }, { edge: 1, s: NaN }, { x: NaN, z: 0 }, { x: 1 }, { x: 0, z: 0, heading: NaN }]) {
    assert.throws(() => roads.route(bad, 0), TypeError, JSON.stringify(bad));
    assert.throws(() => roads.route(0, bad), TypeError, JSON.stringify(bad));
  }
});

test('circuit edges are used only when asked for', async () => {
  const { exampleRoads, REAL_WORLD } = await import('../lib/example-world.mjs');
  const { createRoadGraph } = await import('../../src/world/data/index.js');
  const j = exampleRoads();
  j.nodes = { xz: [0, 0, 1000, 0, 1000, 1000], flags: [0, 0, 0] };
  const circuit = 1 << ids.edgeFlag.circuit;
  Object.assign(j.edges, {
    a: [0, 1, 0], b: [1, 2, 2], n: [0, 0, 1], xz: [0, 5000], cls: [6, 12, 6], name: [0, 0, 0], lanesF: [1, 1, 1], lanesB: [1, 1, 1], speed: [40, 0, 40],
    width: [60, 120, 60], flags: [0, circuit, 0], level: [0, 0, 0], ctlF: [0, 0, 0], ctlR: [0, 0, 0], yEdge: [], y: [],
  });
  Object.assign(j, {
    turns: [], controls: { de: [], s: [], kind: [] }, signals: { kind: [], ref: [], n: [], de: [], group: [] }, crossings: { edge: [], s: [], flags: [] },
    busStops: { edge: [], s: [], flags: [] },
  });
  const g = createRoadGraph(j, REAL_WORLD);
  assert.deepEqual([...g.route(0, 2).edges], [4]);
  assert.deepEqual([...g.route(0, 2, { circuit: true }).edges], [0, 2]);
});

test('pedestrian graph', async () => {
  assert.equal(world.paths, null);
  const paths = await world.loadPaths();
  assert.equal(world.paths, paths);
  assert.equal(paths.edges.count, C.PATH_EDGES.length);
  C.PATH_EDGES.forEach(([a, b, kind, more = {}], i) => {
    const line = Array.from(paths.edges.xz.slice(2 * paths.edges.vertStart[i], 2 * paths.edges.vertStart[i + 1]), (v) => Math.round(v * 10) / 10);
    assert.deepEqual(line, [C.PATH_NODES[a], ...(more.via ?? []), C.PATH_NODES[b]].flat());
    assert.deepEqual([paths.edges.a[i], paths.edges.b[i], classes.pathKind[paths.edges.kind[i]].name, paths.edges.ref[i]], [a, b, kind, more.ref ?? -1]);
    near(paths.edges.width[i], classes.pathKind[paths.edges.kind[i]].width, 1e-4);
    if (more.y) near(paths.heightAlong(i, 0), more.y[0], 1e-4);
    if (more.y) near(paths.heightAlong(i, 1e9), more.y[1], 1e-4);
  });
  assert.deepEqual(ids2(paths.route(9, 25, byDistance)), [8, 10, 16, 21, 22, 23]);
  assert.equal(paths.route(9, 0), null, 'separate components');
  assert.deepEqual(ids2(paths.route(10, 15, { avoid: 1 << ids.pathKind.crossing })), [9, 6, 5, 7, 20, 18, 15], 'over the footbridge instead');
  near(paths.nearestEdge(-60, 160, { kindMask: 1 << ids.pathKind.path }).dist, 0);
  await world.loadTile(0, 1);
  near(paths.walkHeightAlong(9, 10), world.heightAt(-90, 155.1) + 0.12, 1e-4, 'on the pavement');
  near(paths.walkHeightAlong(7, 20), 6.2, 1e-4, 'on the footbridge');
});

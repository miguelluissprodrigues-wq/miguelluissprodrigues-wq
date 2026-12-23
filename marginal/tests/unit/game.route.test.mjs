/** Routes a car can follow, and roads that lead somewhere: on the fixture and on the real world. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadFromDisk } from '../lib/node-world.mjs';

const DATA = new URL('../../data/manifest.json', import.meta.url);
const real = existsSync(DATA) ? await loadFromDisk('data/') : null;
const skip = !real && 'data/ does not exist';

/** Sharpest turn of a route at a node with another way on, degrees; pieces under 5 m are passed over. */
function sharpest(roads, route) {
  const line = (de) => {
    const e = de >> 1; const L = roads.edges.length[e];
    const a = roads.pointAlong(e, 0); const b = roads.pointAlong(e, Math.min(2, L));
    const c = roads.pointAlong(e, Math.max(L - 2, 0)); const d = roads.pointAlong(e, L);
    const h = (p, q) => Math.atan2(q[0] - p[0], -(q[1] - p[1]));
    return de & 1 ? [h(d, c), h(b, a)] : [h(a, b), h(c, d)];
  };
  let worst = 0;
  let from = null;
  for (let i = 0; i < route.edges.length; i++) {
    const de = route.edges[i];
    if (i > 0 && roads.edges.length[de >> 1] < 5 && i < route.edges.length - 1) continue;
    const [start, end] = line(de);
    const node = roads.startNode(de);
    if (from !== null && roads.nodes.adjStart[node + 1] - roads.nodes.adjStart[node] > 1) {
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(start - from), Math.cos(start - from))) * 180 / Math.PI);
    }
    from = end;
  }
  return worst;
}

test('real world: routes do not turn back between two carriageways', { skip }, () => {
  const { roads, bounds } = real;
  let n = 0;
  let at = 7;
  const next = () => { at = (at * 16807) % 2147483647; return at / 2147483647; };
  const end = () => {
    for (;;) {
      const x = bounds.xMin + next() * (bounds.xMax - bounds.xMin);
      const z = bounds.zMin + next() * (bounds.zMax - bounds.zMin);
      const hit = roads.nearestEdge(x, z, { maxDist: 60, connected: true });
      if (hit) return { edge: hit.edge, s: hit.s };
    }
  };
  for (let i = 0; i < 60; i++) {
    const route = roads.route(end(), end());
    assert.ok(route, 'connected roads have a route between them');
    if (sharpest(roads, route) > 160) n++;
  }
  assert.ok(n <= 1, `${n} of 60 routes turn back on the spot`);
  // The place the vehicles task found, driven past in both directions.
  const near = roads.nodeNear(-359, 608);
  for (const [a, b] of [[[139, -45], [-900, 900]], [[-900, 900], [139, -45]]]) {
    const route = roads.route({ x: a[0], z: a[1] }, { x: b[0], z: b[1] });
    for (let i = 1; i < route.edges.length; i++) {
      if (roads.startNode(route.edges[i]) === near) assert.ok(sharpest(roads, { edges: route.edges.slice(i - 1, i + 1) }) < 160);
    }
  }
});

test('connected: nearestEdge leaves out what has no way back, and only that', { skip }, () => {
  const { roads } = real;
  const { count, length, flags } = roads.edges;
  let out = 0;
  let all = 0;
  for (let e = 0; e < count; e++) {
    all += length[e];
    if (!roads.isConnected(e)) out += length[e];
  }
  assert.ok(out > 0 && out / all < 0.06, `${(out / 1000).toFixed(1)} of ${(all / 1000).toFixed(1)} km`);
  for (let e = 0; e < count; e += 97) {
    const [x, z] = roads.pointAlong(e, length[e] / 2);
    const hit = roads.nearestEdge(x, z, { connected: true });
    assert.ok(roads.isConnected(hit.edge));
    if (roads.isConnected(e)) assert.ok(hit.dist < 0.05);
    assert.equal(flags[hit.edge] & roads.flagMask('circuit'), 0);
  }
});

test('a dead end is still a place to turn round', async () => {
  const world = await loadFromDisk();
  const { roads } = world;
  const { nodes, edges } = roads;
  for (let n = 0; n < nodes.count; n++) {
    if (nodes.adjStart[n + 1] - nodes.adjStart[n] !== 1) continue;
    const out = nodes.adj[nodes.adjStart[n]];
    if (!roads.isPermitted(out ^ 1) || edges.length[out >> 1] < 10 || roads.edges.flags[out >> 1] & roads.flagMask('circuit')) continue;
    const e = out >> 1;
    const s = edges.length[e] / 2;
    const route = roads.route({ edge: e, s, dir: (out ^ 1) & 1 }, { edge: e, s, dir: out & 1 });
    assert.ok(route && route.length <= edges.length[e] + 0.01, `node ${n}: ${route && route.length} m`);
    return;
  }
  assert.fail('the fixture has a dead end');
});

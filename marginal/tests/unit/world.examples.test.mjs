/** Every worked example of docs/DATA_FORMAT.md decodes to the values stated beside it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { hash32 } from '../../src/core/hash.js';
import { hash32 as quick } from '../../src/world/data/hashes.js';
import { REAL_WORLD, TILE, exampleRoads } from '../lib/example-world.mjs';
import { decodeTile, createRoadGraph, createPedGraph } from '../../src/world/data/index.js';
import { decodeFarChunk, decodeChart, decodeBackdrop } from '../../src/world/data/worldwide.js';
import { decodePlaces } from '../../src/world/data/places.js';

const close = (a, b, tol = 0.0006, msg = '') => {
  assert.equal(a.length, b.length, msg + ' length');
  b.forEach((v, i) => assert.ok(Math.abs(a[i] - v) <= tol, `${msg}[${i}]: ${a[i]} vs ${v}`));
};
const DEG = Math.PI / 180;

test('3.2 class entry', () => {
  assert.equal(REAL_WORLD.ids.surface.asphalt, 10);
  assert.deepEqual(REAL_WORLD.classes.surface[10], {
    id: 10, name: 'asphalt', hard: true, family: 'road', layer: 10, mu: 1, muWet: 0.72, roll: 0.013, raise: 0, color: '#55575A',
  });
});

test('6 backdrop pixel', () => {
  const [w, h] = [1024, 1024];
  const data = new Uint8Array(w * h * 4);
  data.set([97, 168, 255, 255], 4 * (700 + 120 * w));
  const b = decodeBackdrop({ width: w, height: h, channels: 4, data }, {
    grid: { scale: 0.02, offset: -100 }, terrain: { backdrop: { w, h, xMin: -40000, zMin: -40000, size: 80000 } },
  });
  close([b.height[700 + 120 * w], b.cell], [400, 78.125]);
  assert.equal(b.land[700 + 120 * w], 1);
  close([b.xMin + 700.5 * b.cell, b.zMin + 120.5 * b.cell], [14726.6, -30585.9], 0.05);
});

test('7 tile 12_13', () => {
  const t = decodeTile(TILE, 12, 13, REAL_WORLD);
  assert.deepEqual([t.key, t.x0, t.z0, t.x1, t.z1, t.empty], ['12_13', -500, -500, 0, 0, false]);

  assert.deepEqual([t.surf.count, ...t.surf.ringStart, ...t.surf.vertStart, ...t.surf.cls], [1, 0, 2, 0, 5, 9, 12]);
  close(t.surf.xz, [-412, -391.5, -412, -377, -404, -372.5, -396.4, -377, -396.4, -391.5,
    -406, -386, -402, -386, -402, -382, -406, -382]);
  close(t.surf.bbox, [-412, -391.5, -396.4, -372.5]);

  close(t.kerbs.width, [1.8]);
  close(t.kerbs.xz, [-431.2, -402.5, -418.7, -402.6, -409.9, -403.4, -404.3, -406.8]);

  assert.deepEqual([[...t.marks.type], [...t.marks.edge], [...t.marks.dir]], [[0, 13, 7], [9051, 9051, 9051], [0, 0, 0]]);
  close(t.marks.s0, [15, 70, 88]);
  close(t.marks.s1, [81.2, 70, 92]);
  close(t.marks.o0, [0, 1.5, -3]);
  close(t.marks.o1, [0, 1.5, 3]);

  const b = t.bld;
  close(b.xz, [-388.4, -412, -388.4, -398.3, -381.2, -398.3, -381.2, -405.5, -376.9, -405.5, -376.9, -412]);
  close([b.base[0], b.eave[0]], [14.3, 23.9]);
  assert.deepEqual([...b.party], [1, 0, 0, 0, 1, 0]);
  assert.deepEqual([b.floors[0], b.kind[0], b.roof[0], b.palette[0], b.style[0], b.mass[0], b.flags[0], b.ref[0]], [3, 3, 2, 2, 2, 18344, 1, -1]);

  close([...t.trees.xz, t.trees.scale[0], t.trees.y[0]], [-398.8, -383.4, 1.15, 14.5]);
  close([...t.props.xz, t.props.heading[0], t.props.y[0]], [-368.8, -399.1, 232 * DEG, 14.5]);
  assert.equal(t.props.ref[0], 69);
  close([...t.barriers.xz, t.barriers.height[0]], [-371.5, -398.3, -371.5, -412.4, -360.2, -412.9, 1.8]);
  close([...t.parking.xz, t.parking.y[0], t.parking.heading[0]], [-275.9, -453.2, 18.5, 99 * DEG]);

  close(t.decks.xz, [-290, -455, -270.4, -451.8, -250, -455]);
  close([...t.decks.y, t.decks.width[0]], [18.6, 18.4, 18.2, 9]);
  assert.deepEqual([t.decks.endA[0], t.decks.endB[0], t.decks.edge[0]], [1, 0, 9120]);

  close(t.rail.xz, [-500, -143.6, -441.3, -139.2, -375, -131]);
  close([...t.rail.y, t.rail.s0[0]], [4.1, 4.1, 4.2, 3120.4]);
  assert.deepEqual([...t.rail.qStart], [0, 0, 0, 1, 1]);
});

test('8 road graph records', () => {
  const g = createRoadGraph(exampleRoads(), REAL_WORLD);
  const v = g.edges.vertStart[9051];
  close(g.edges.xz.slice(2 * v, 2 * v + 10), [-452.3, -402.9, -431, -405.1, -409.6, -411.8, -390.2, -426.7, -371.8, -446]);
  close(g.edges.cum.slice(v, v + 5), [0, 21.413, 43.838, 68.299, 94.965]);
  const p = g.pointAlong(9051, 50);
  close([p[0], p[1], p[2] / DEG], [-404.71, -415.55, 52.5], 0.05);
  close(g.pointAlong(9051, 50, [0, 0, 0], 1.5).slice(0, 2), [-403.8, -414.36], 0.006);
  assert.equal(g.laneOffset(2 * 9051), 1.5);
  close(g.tangentAlong(9051, 50), [0.793, -0.609], 0.001);
  assert.equal(g.names[g.edges.name[9051]], 'Rua das Flores');
  const { control } = REAL_WORLD.ids;
  assert.equal(g.controlAt(18102), control.giveWay);
  assert.equal(g.controlAt(18103), control.free);

  close([g.heightAlong(9120, 0), g.heightAlong(9120, 1e9)], [18.6, 18.2]);
  close([g.edges.y[g.edges.yStart[9120] + 1]], [18.4]);
  assert.equal(g.heightAlong(9051, 10), 14.5);

  assert.equal(g.turnAllowed(18102, 18221), false);
  assert.equal(g.turnAllowed(18102, 18103), true);
  close([g.controls.s[g.controlRecord(18102)]], [93]);
  assert.equal(g.controlRecord(18103), -1);

  assert.deepEqual([...g.signals.de.slice(g.signals.appStart[17], g.signals.appStart[18])], [18240, 18251, 18306]);
  assert.deepEqual([18240, 18251, 18306].map((de) => g.edges.signal[de]), [68, 69, 68]);
  assert.equal(69 >> 2, 17);

  assert.deepEqual([g.crossings.edgeStart[9051], g.crossings.edgeStart[9052]], [0, 1]);
  close([g.crossings.s[0], g.busStops.s[0]], [90, 41.2]);
  assert.equal(g.busStops.flags[0], 1 << REAL_WORLD.ids.busStopFlag.shelter);

  const r = g.rail;
  close(r.xz.slice(4), [5978, -821, 5236, -658, 4241, -414]);
  close(r.y.slice(2), [6.2, 5.3, 4.1]);
  close([r.stations.s[0]], [1387]);
  assert.equal(g.names[r.stations.name[0]], 'Rua 2391');
});

test('9 path edge', () => {
  const nodes = [-4301, -4012, -4130, -4010];
  const g = createPedGraph({
    v: 1, nodes: { xz: nodes }, edges: { a: [0], b: [1], n: [1], xz: [84, 3], kind: [0], width: [18], ref: [], yEdge: [], y: [] },
  }, REAL_WORLD);
  close(g.edges.xz, [-430.1, -401.2, -421.7, -400.9, -413, -401]);
  close([g.edges.length[0], g.edges.width[0]], [17.11, 1.8], 0.006);
  assert.equal(g.edges.ref[0], -1);
  close([g.walkHeightAlong(0, 3)], [14.62]);
});

test('10 far chunk', () => {
  const f = decodeFarChunk({
    v: 1, cx: 2, cz: 2, tiles: [12, 13, 0, 1], n: [4], xz: [1112, 1588, 0, 14, 11, 0, 0, -14], base: [14], height: [11], tone: [2], area: [154],
  }, 2, 2, REAL_WORLD);
  assert.deepEqual([...f.xz], [-388, -412, -388, -398, -377, -398, -377, -412]);
  assert.deepEqual([f.count, f.base[0], f.top[0], f.tone[0], f.area[0]], [1, 14, 25, 2, 154]);
});

test('11 places', () => {
  const p = decodePlaces({
    v: 1,
    zones: { name: ['Monte Estoril'], kind: [3], label: [20510, -3320], area: [4201], rings: [1], n: [5], xz: [21990, -7530, -5770, 590, -310, 3980, 3620, 2870, 4410, -2260] },
    landmarks: { id: ['boca_do_inferno'], kind: [0], name: ['Boca do Inferno'], xz: [-8870, 9550], radius: [60] },
    facilities: { kind: [3], xz: [10420, -15930], heading: [270] },
    anchors: { id: ['spawn.default'], kind: [0], type: [0], xz: [1850, -640], heading: [215], zone: [0], y: [] },
  }, REAL_WORLD);
  close(p.zones.xz, [2199, -753, 1622, -694, 1591, -296, 1953, -9, 2394, -235]);
  close(p.zones.bbox, [1591, -753, 2394, -9]);
  close([...p.zones.label, p.zones.area[0]], [2051, -332, 420100]);
  close([...p.landmarks.xz, p.landmarks.radius[0]], [-887, 955, 60]);
  close([...p.facilities.xz, p.facilities.heading[0]], [1042, -1593, 270 * DEG]);
  close([...p.anchors.xz, p.anchors.heading[0], p.anchors.y[0]], [185, -64, 215 * DEG, 14.5]);
});

test('12 chart', () => {
  const c = decodeChart({
    v: 1, land: { n: [4], xz: [-31250, 14820, -60, 90, 110, 40, 30, -120] }, beach: { n: [], xz: [] },
    depth: { level: [-50], n: [3], xz: [-21500, 19000, 4000, 600, 3900, -900] },
  });
  close(c.land.xz, [-3125, 1482, -3131, 1491, -3120, 1495, -3117, 1483]);
  close([...c.depth.xz, c.depth.level[0]], [-2150, 1900, -1750, 1960, -1360, 1870, -5]);
  assert.equal(c.beach.count, 0);
});

test('the quick hash of the world is that of core', () => {
  const list = [0, 1, -7, 65535, 3e9, -2.7, 1e6 + 0.5];
  for (let n = 1; n <= 6; n++) for (let k = 0; k < 40; k++) { const a = Array.from({ length: n }, (_, i) => list[(k * 3 + i * 5) % 7] + k); assert.equal(quick(...a), hash32(...a)); }
});

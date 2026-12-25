/** The world before something was built: masks by year on the real map, and nothing left of them today. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { MASKS } from '../../src/content/eras.js';
import { masksOn } from '../../src/gameplay/era.js';
import { dayOf } from '../../src/gameplay/era/calendar.js';
import { Dress } from '../../src/gameplay/era/dress.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const REAL = 'data/';
const real = { skip: !existsSync(REAL + 'manifest.json') };

/** Everything of a tile that can be compared. */
const sum = (o) => JSON.stringify(o, (k, v) => (ArrayBuffer.isView(v) ? [v.constructor.name, ...v] : v));

/** The invariants of DATA_FORMAT 7.12 that readers rely on. */
function sound(t) {
  for (const [name, s] of Object.entries(t)) {
    if (!s || typeof s !== 'object') continue;
    const where = `${t.key} ${name}`;
    if (s.qStart) { assert.equal(s.qStart[4], s.count, where); for (let q = 0; q < 4; q++) assert.ok(s.qStart[q] <= s.qStart[q + 1], where); }
    const verts = s.vertStart ? s.vertStart[s.vertStart.length - 1] : s.count;
    if (s.xz) assert.equal(s.xz.length, 2 * verts, where);
    if (s.ringStart) { assert.equal(s.ringStart.length, s.count + 1, where); assert.equal(s.vertStart.length, s.ringStart[s.count] + 1, where); } else if (s.vertStart) assert.equal(s.vertStart.length, s.count + 1, where);
    if (s.bbox) assert.equal(s.bbox.length, 4 * s.count, where);
    for (const [k, a] of Object.entries(s)) if (ArrayBuffer.isView(a) && !['qStart', 'vertStart', 'ringStart', 'xz', 'bbox', 'party', 'y'].includes(k)) assert.equal(a.length, s.count, where + '.' + k);
    if (s.party) assert.equal(s.party.length, verts, where);
    if (s.y && s.vertStart) assert.equal(s.y.length, verts, where);
  }
}

test('what is not there, by year', () => {
  const on = (d) => masksOn(dayOf(d));
  assert.deepEqual(on('1987-06-12'), ['motorway', 'ring', 'shopping', 'marina', 'cabin']);
  assert.deepEqual(on('1996-06-12'), ['marina', 'cabin']);
  assert.deepEqual(on('1999-08-05'), ['marina', 'cabin']);
  assert.deepEqual(on('1999-08-06'), ['cabin']);
  assert.deepEqual(on('2011-06-12'), ['cabin']);
  assert.deepEqual(on('2026-06-22'), []);
});

test('the fixture world, which has none of it, stays as it is', async () => {
  const world = await loadFromDisk(); const plain = await loadFromDisk();
  const dress = new Dress(world);
  assert.equal(dress.wear(MASKS.map((m) => m.id)), true);
  const { tiles } = world.manifest;
  for (let i = 0; i < tiles.length; i += 2) assert.equal(sum(await world.loadTile(tiles[i], tiles[i + 1])), sum(await plain.loadTile(tiles[i], tiles[i + 1])));
});

test('1987 on the real map: no motorway, no marina, no shopping centre; then today again, to the byte', { ...real, timeout: 300000 }, async () => {
  const world = await loadFromDisk(REAL, { tileCacheSize: 4 }); const plain = await loadFromDisk(REAL, { tileCacheSize: 4 });
  await plain.loadPaths(); await world.loadPaths();
  const { ids, roads } = world; const { edges } = roads; const { motorway, motorwayLink } = ids.roadClass;
  const wasConnected = Uint8Array.from({ length: edges.count }, (_, e) => (roads.isConnected(e) ? 1 : 0));
  const dress = new Dress(world);
  dress.wear(masksOn(dayOf('1987-06-12')));

  // Roads: every motorway and link has gone, and no query, route or driver finds one.
  let cut = 0;
  for (let e = 0; e < edges.count; e++) {
    const fast = edges.cls[e] === motorway || edges.cls[e] === motorwayLink;
    if (fast) assert.ok(dress.closed[e], 'edge ' + e);
    if (dress.closed[e]) { assert.equal(roads.isPermitted(2 * e), false); assert.equal(roads.isConnected(e), false); } else if (wasConnected[e] && !roads.isConnected(e)) cut += edges.length[e];
  }
  assert.ok(cut < 700, `streets cut off: ${Math.round(cut)} m`);
  const station = world.anchor('meet.station') ?? world.anchor('spawn.default'); const far = world.anchor('meet.view_parede');
  const route = roads.route(station, far); assert.ok(route, 'the coast road still leads to Parede');
  for (const de of route.edges) assert.equal(dress.closed[de >> 1], 0);
  assert.equal(roads.nearestEdge(-250, -3000, { maxDist: 60, classMask: 1 << motorway }), null);
  for (const n of roads.nodes.degree) assert.ok(n < 20);

  // Places.
  for (const id of ['meet.fish_quay', 'venue.mare_store', 'venue.nigel_boat', 'venue.site_cabin']) assert.equal(world.anchor(id), null, id);
  for (const id of ['venue.nortada', 'meet.boca', 'venue.quintela', 'spawn.default']) assert.ok(world.anchor(id), id);

  // The sea is back where the quays were; the citadel stands where it stood.
  const sea = [[230, 780], [406, 745], [100, 900], [150, 1000], [540, 760], [230, 660]];
  for (const [x, z] of sea) { assert.ok(world.heightAt(x, z) < -1, `${x}, ${z}: ${world.heightAt(x, z)}`); assert.equal(world.coverAt(x, z), ids.surface.sea); }
  for (const [x, z] of [[60, 700], [-60, 750], [0, 600]]) assert.equal(world.heightAt(x, z), plain.heightAt(x, z));
  let wet = 0; for (let e = 0; e < world.paths.edges.count; e++) { const p = world.paths.pointAlong(e, world.paths.edges.length[e] / 2); if (dress.regionAt(p[0], p[1]) && world.paths.edgesNear(p[0], p[1], 0.5).includes(e) && world.heightAt(p[0], p[1]) < -1) wet++; }
  assert.equal(wet, 0, 'paths over the water');

  // Records of every tile.
  let fences = 0; let decks = 0; const { tiles } = world.manifest;
  for (let i = 0; i < tiles.length; i += 2) {
    const t = await world.loadTile(tiles[i], tiles[i + 1]); const was = await plain.loadTile(tiles[i], tiles[i + 1]); sound(t);
    for (const e of t.marks.edge) assert.equal(dress.closed[e], 0);
    for (const e of t.decks.edge) if (e >= 0) assert.equal(dress.closed[e], 0);
    decks += was.decks.count - t.decks.count; fences += Math.max(0, t.barriers.count - was.barriers.count);
    for (const s of ['props', 'parking']) for (let k = 0; k < t[s].count; k++) assert.equal(dress.regionAt(t[s].xz[2 * k], t[s].xz[2 * k + 1]), null);
    for (let k = 0; k < t.bld.count; k++) assert.ok(!(t.bld.flags[k] & (1 << ids.bldFlag.landmark)) || world.places.landmarks.id[t.bld.ref[k]] !== 'shopping_alcabideche');
  }
  assert.ok(decks > 60, 'pontoons and motorway bridges ' + decks); assert.ok(fences >= 20, 'fences ' + fences);
  assert.equal(world.classes.surface[world.surfaceAt(-250, -2975)]?.name === 'asphalt', false);

  // Far houses and chart.
  const c = await world.loadFarChunk(2, 3); const d = await plain.loadFarChunk(2, 3); assert.ok(c.count < d.count);
  let n = 0; for (let r = 0; r < c.tiles.length; r += 4) { assert.equal(c.tiles[r + 2], n); n += c.tiles[r + 3]; } assert.equal(n, c.count); assert.equal(c.vertStart.length, c.count + 1);
  const chart = await world.loadChart(); assert.equal(chart.land.vertStart[chart.land.vertStart.length - 1] * 2, chart.land.xz.length);

  // Today again.
  assert.equal(dress.wear([]), true); assert.equal(dress.wear([]), false); assert.equal(world.dress, null);
  assert.deepEqual(world.heightGrid, plain.heightGrid); assert.deepEqual(world.coverGrid, plain.coverGrid);
  for (const [a, b] of [[world.roads, plain.roads], [world.paths, plain.paths]]) {
    for (const k of ['adjStart', 'adj']) assert.deepEqual(a.nodes[k], b.nodes[k]);
    assert.deepEqual(a._segCells.items, b._segCells.items); assert.deepEqual(a._segCells.start, b._segCells.start); assert.ok(!Object.hasOwn(a, 'isPermitted'));
  }
  assert.deepEqual(world.roads.edges.flags, plain.roads.edges.flags); assert.deepEqual(world.roads.nodes.degree, plain.roads.nodes.degree);
  for (const [ix, iz] of [[13, 15], [13, 14], [16, 5], [12, 8]]) assert.equal(sum(await world.loadTile(ix, iz)), sum(await plain.loadTile(ix, iz)));
  assert.ok(world.anchor('meet.fish_quay')); assert.equal(await world.loadFarChunk(2, 3).then((q) => q.count), d.count);
});

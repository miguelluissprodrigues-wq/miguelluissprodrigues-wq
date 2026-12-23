/**
 * The assembled real world (`data/`, or the root named by MARGINAL_DATA) read with the
 * game's own loader and checked with the format validator. Skipped when there is none.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFromDisk } from '../lib/node-world.mjs';
import { validateWorld } from '../lib/validate-world.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const root = resolve(project, process.env.MARGINAL_DATA ?? 'data');
const skip = existsSync(join(root, 'manifest.json')) ? false : `no data in ${root}`;
const world = skip ? null : await loadFromDisk(root);
const MIB = 2 ** 20;

/** Every file below the root as { name, size }. */
function files() {
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
    const path = join(f.parentPath ?? f.path, f.name);
    return { name: relative(root, path), size: statSync(path).size };
  });
}

/** Seeded generator, so that a failure can be repeated. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('manifest', { skip }, () => {
  const m = world.manifest;
  assert.equal(m.format, 1);
  assert.equal(m.name, 'costa-do-sol');
  assert.deepEqual(m.world, { xMin: -6500, xMax: 6000, zMin: -7000, zMax: 2500 });
  assert.deepEqual([m.tilesX, m.tilesZ, m.chunksX, m.chunksZ, m.grid.w, m.grid.h], [25, 19, 5, 4, 2501, 1901]);
  assert.ok(m.attribution.length > 0);
  for (const k of ['surf', 'kerbs', 'marks', 'bld', 'trees', 'props', 'barriers', 'parking', 'decks', 'rail', 'roadEdges', 'pathEdges', 'zones', 'landmarks',
    'facilities', 'anchors', 'farBuildings']) assert.ok(m.counts[k] > 0, `no ${k}`);
});

test('every rule of the format', { skip }, () => {
  const r = validateWorld(root);
  assert.deepEqual(r.errors.map((e) => `[${e.rule}] ${e.file}: ${e.message}`), []);
  assert.deepEqual(r.skipped, []);
});

test('budgets', { skip }, () => {
  const all = files();
  const size = (name) => all.filter((f) => f.name.startsWith(name)).map((f) => f.size);
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  assert.ok(all.length <= 420, `${all.length} files`);
  assert.ok(sum(all.map((f) => f.size)) <= 48 * MIB);
  for (const f of all) assert.ok(f.size <= (f.name === 'terrain/height.png' ? 6 : 4) * MIB, `${f.name}: ${f.size}`);
  for (const f of all) if (f.name.startsWith('tiles/')) assert.ok(f.size <= 600_000, `${f.name}: ${f.size}`);
  assert.ok(sum(size('terrain/overview')) <= 1_200_000);
  assert.ok(sum(size('chart.json')) <= 400_000);
  assert.ok(sum(size('far/')) <= 4_000_000);
});

test('height field: no land node at or below 0, no sea node at or above 0', { skip }, () => {
  const { heightGrid, coverGrid, ids, manifest: { grid } } = world;
  const zero = Math.round(-grid.offset / grid.scale);
  let bad = 0;
  let sea = 0;
  for (let i = 0; i < heightGrid.length; i++) {
    const wet = coverGrid[i] === ids.surface.sea;
    sea += wet;
    if (wet ? heightGrid[i] >= zero : heightGrid[i] <= zero) bad++;
  }
  assert.equal(bad, 0);
  assert.ok(sea / heightGrid.length > 0.25 && sea / heightGrid.length < 0.35, `sea ${sea / heightGrid.length}`);
});

test('beaches slope into the water', { skip }, () => {
  // from the landmark towards the sea: positions 60 m apart in height order must reach the water
  for (const id of ['praia_do_guincho', 'praia_do_tamariz', 'praia_da_ribeira', 'praia_da_conceicao', 'praia_da_poca', 'praia_da_cresmina']) {
    const i = world.places.landmarks.id.indexOf(id);
    assert.ok(i >= 0, id);
    const [x, z] = [world.places.landmarks.xz[2 * i], world.places.landmarks.xz[2 * i + 1]];
    // the shortest way to the water, then the slope of its last 20 m on land
    let best = null;
    for (let a = 0; a < 72; a++) {
      const [dx, dz] = [Math.sin((a * Math.PI) / 36), -Math.cos((a * Math.PI) / 36)];
      let s = 0;
      while (s < 400 && world.heightAt(x + dx * s, z + dz * s) > 0) s += 0.5;
      if (s < 400 && s > 0 && (!best || s < best.s)) best = { s, dx, dz };
    }
    assert.ok(best, `${id}: no water within 400 m`);
    const at = (back) => world.heightAt(x + best.dx * (best.s - back), z + best.dz * (best.s - back));
    assert.ok(at(0.5) < 0.15, `${id}: ${at(0.5)} m half a metre from the water`);
    if (best.s > 8) assert.ok(at(8) > 0.1 && at(8) < 1.5, `${id}: ${at(8)} m eight metres from the water`);
    assert.ok(at(-8) < 0, `${id}: ${at(-8)} m eight metres out`);
  }
});

test('every tile, far chunk, the pedestrian graph and the chart decode', { skip }, async () => {
  const m = world.manifest;
  const got = { surf: 0, kerbs: 0, marks: 0, bld: 0, trees: 0, props: 0, barriers: 0, parking: 0, decks: 0, rail: 0 };
  for (let k = 0; k < m.tiles.length; k += 2) {
    const t = await world.loadTile(m.tiles[k], m.tiles[k + 1]);
    assert.equal(t.empty, false);
    for (const s of Object.keys(got)) got[s] += t[s].count;
  }
  for (const s of Object.keys(got)) assert.equal(got[s], m.counts[s], s);
  let far = 0;
  for (let k = 0; k < m.far.length; k += 2) far += (await world.loadFarChunk(m.far[k], m.far[k + 1])).count;
  assert.equal(far, m.counts.farBuildings);
  const paths = await world.loadPaths();
  assert.equal(paths.edges.count, m.counts.pathEdges);
  const chart = await world.loadChart();
  assert.ok(chart.land.count >= 1 && chart.beach.count >= 10, `${chart.land.count} land, ${chart.beach.count} beaches`);
  const back = await world.loadBackdrop();
  assert.ok(back.height.reduce((a, v) => Math.max(a, v), 0) > 400, 'the Serra de Sintra is missing');
});

test('surfaceAt on 2000 random points of centrelines is a carriageway', { skip }, async () => {
  const { edges } = world.roads;
  const { ids } = world;
  const road = new Set(['asphalt', 'cobble', 'parking', 'dirt', 'gravel', 'track'].map((n) => ids.surface[n]));
  const up = (1 << ids.edgeFlag.bridge) | (1 << ids.edgeFlag.tunnel);
  const total = new Float64Array(edges.count + 1);
  for (let e = 0; e < edges.count; e++) total[e + 1] = total[e] + (edges.flags[e] & up || edges.level[e] ? 0 : edges.length[e]);
  const next = random(20261216);
  const points = Array.from({ length: 2000 }, () => {
    const d = next() * total[edges.count];
    let [lo, hi] = [0, edges.count];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (total[mid] <= d) lo = mid;
      else hi = mid;
    }
    const [x, z] = world.roads.pointAlong(lo, d - total[lo]);
    return { x, z, edge: lo, tile: world.tileAt(x, z) };
  }).sort((a, b) => a.tile.iz - b.tile.iz || a.tile.ix - b.tile.ix);
  const off = [];
  for (const p of points) {
    await world.loadTile(p.tile.ix, p.tile.iz);
    const c = world.surfaceAt(p.x, p.z);
    if (!road.has(c)) off.push(`edge ${p.edge} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}): ${world.classes.surface[c].name}`);
  }
  assert.ok(off.length <= 20, `${off.length} of 2000 off the carriageway: ${off.slice(0, 10).join('; ')}`);
});

test('roads: roundabouts, one-way rings, records within their edges', { skip }, () => {
  const { roads, ids } = world;
  const { edges } = roads;
  const ring = 1 << ids.edgeFlag.roundabout;
  const next = new Map();
  for (let e = 0; e < edges.count; e++) {
    if (!(edges.flags[e] & ring)) continue;
    assert.equal(edges.lanesB[e], 0, `ring edge ${e} is two-way`);
    next.set(e, edges.b[e]);
  }
  // rings = connected components of the ring edges
  const parent = new Map();
  const find = (n) => {
    while ((parent.get(n) ?? n) !== n) n = parent.get(n);
    return n;
  };
  for (const e of next.keys()) parent.set(find(edges.a[e]), find(edges.b[e]));
  const count = new Set([...next.keys()].map((e) => find(edges.a[e]))).size;
  assert.ok(count >= 170, `${count} roundabouts`);
  const inside = (what, edge, s) => assert.ok(edge >= 0 && edge < edges.count && s >= 0 && s <= edges.length[edge] + 0.1, `${what}: edge ${edge}, s ${s}`);
  roads.controls.s.forEach((s, i) => inside('control', roads.controls.de[i] >> 1, s));
  roads.crossings.s.forEach((s, i) => inside('crossing', roads.crossings.edge[i], s));
  roads.busStops.s.forEach((s, i) => inside('bus stop', roads.busStops.edge[i], s));
});

test('marks lie within their edges', { skip }, async () => {
  const { edges } = world.roads;
  const m = world.manifest;
  for (let k = 0; k < m.tiles.length; k += 2) {
    const { marks, key } = await world.loadTile(m.tiles[k], m.tiles[k + 1]);
    for (let i = 0; i < marks.count; i++) {
      const e = marks.edge[i];
      assert.ok(e < edges.count && marks.s0[i] >= 0 && marks.s0[i] <= marks.s1[i] && marks.s1[i] <= edges.length[e] + 0.11, `tile ${key} mark ${i}`);
    }
  }
});

test('routes between landmarks, there and back', { skip }, () => {
  const { landmarks } = world.places;
  const place = (id) => {
    const i = landmarks.id.indexOf(id);
    assert.ok(i >= 0, id);
    return { x: landmarks.xz[2 * i], z: landmarks.xz[2 * i + 1] };
  };
  for (const [a, b] of [['station_cascais', 'praia_do_guincho'], ['casino', 'farol_de_santa_marta'], ['station_parede', 'boca_do_inferno'],
    ['hospital', 'station_estoril'], ['church_malveira', 'marina_de_cascais']]) {
    const [p, q] = [place(a), place(b)];
    const straight = Math.hypot(p.x - q.x, p.z - q.z);
    for (const [from, to, name] of [[p, q, `${a} → ${b}`], [q, p, `${b} → ${a}`]]) {
      const r = world.roads.route(from, to);
      assert.ok(r, `no route ${name}`);
      assert.ok(r.length > 0.6 * straight && r.length < 2.2 * straight + 1000, `${name}: ${r.length.toFixed(0)} m for ${straight.toFixed(0)} m`);
      for (let i = 1; i < r.edges.length; i++) assert.ok(world.roads.turnAllowed(r.edges[i - 1], r.edges[i]), `${name}: turn ${i}`);
    }
  }
});

test('zoneAt names known places', { skip }, () => {
  for (const [x, z, name] of [[110, 230, 'Cascais'], [-2336, -1721, 'Birre'], [-3060, -300, 'Quinta da Marinha'], [3000, -90, 'São João do Estoril'],
    [4400, 650, 'São Pedro do Estoril'], [-2447, -5828, 'Malveira da Serra'], [-1700, -3540, 'Murches'], [-4750, -2850, 'Cresmina'],
    [5538, 1127, 'Parede'], [230, 830, 'Gandarinha']]) assert.equal(world.zoneAt(x, z), name, `(${x}, ${z})`);
  assert.equal(world.streetAt(4400, 650), 'Avenida Marginal');
});

/** Whether a point lies on one of the decks of a tile, at its height. */
function onDeck(decks, p) {
  for (let i = 0; i < decks.count; i++) {
    for (let k = decks.vertStart[i]; k < decks.vertStart[i + 1] - 1; k++) {
      const [ax, az, bx, bz] = decks.xz.slice(2 * k, 2 * k + 4);
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / l2));
      const y = decks.y[k] + (decks.y[k + 1] - decks.y[k]) * t;
      if (Math.hypot(ax + (bx - ax) * t - p.x, az + (bz - az) * t - p.z) <= decks.width[i] / 2 + 0.1 && Math.abs(y - p.y) < 0.2) return true;
    }
  }
  return false;
}

test('decks: no ground through the surface, no road that ends in the air', { skip }, async () => {
  const { ids, manifest: m } = world;
  const through = [];
  const air = [];
  for (let k = 0; k < m.tiles.length; k += 2) {
    const { decks } = await world.loadTile(m.tiles[k], m.tiles[k + 1]);
    for (let i = 0; i < decks.count; i++) {
      if (decks.kind[i] !== ids.deckKind.road && decks.kind[i] !== ids.deckKind.rail) continue;
      const half = decks.width[i] / 2 - 0.3;
      for (let v = decks.vertStart[i]; v < decks.vertStart[i + 1] - 1; v++) {
        const [ax, az, bx, bz] = decks.xz.slice(2 * v, 2 * v + 4);
        const l = Math.hypot(bx - ax, bz - az);
        const [dx, dz] = [(bx - ax) / l, (bz - az) / l];
        for (let s = 0; s < l; s += 1) {
          const y = decks.y[v] + ((decks.y[v + 1] - decks.y[v]) * s) / l;
          const up = Math.max(...[-half, 0, half].map((o) => world.heightAt(ax + dx * s - dz * o, az + dz * s + dx * o) - y));
          if (up > 0.2) through.push(`(${(ax + dx * s).toFixed(0)}, ${(az + dz * s).toFixed(0)}): ${up.toFixed(2)} m`);
        }
      }
      for (const [end, v] of [[decks.endA[i], decks.vertStart[i]], [decks.endB[i], decks.vertStart[i + 1] - 1]]) {
        const [x, z] = [decks.xz[2 * v], decks.xz[2 * v + 1]];
        const rise = decks.y[v] - Math.max(0, world.heightAt(x, z));
        if (end === ids.deckEnd.free && rise > 3) air.push(`(${x.toFixed(0)}, ${z.toFixed(0)}): ${rise.toFixed(1)} m`);
      }
    }
  }
  assert.deepEqual(through, []);
  assert.deepEqual(air, []);
});

test('places: anchors of the game design, landmarks, facilities', { skip }, async () => {
  const { places } = world;
  const doc = readFileSync(join(project, 'docs/GAME_DESIGN.md'), 'utf8').split(/^## /m).find((s) => s.startsWith('9.'));
  const wanted = new Set([...doc.matchAll(/`((?:spawn|respawn|venue|meet|activity)\.[a-z0-9_]+)`/g)].map((g) => g[1]));
  assert.ok(wanted.size >= 30, `${wanted.size} anchors in the document`);
  for (const id of wanted) assert.ok(world.anchor(id), `anchor ${id}`);
  for (const id of places.anchors.id) {
    const a = world.anchor(id);
    // over water only on a deck: on the land the ground has to be dry
    if (world.heightAt(a.x, a.z) <= 0) {
      const { ix, iz } = world.tileAt(a.x, a.z);
      const { decks } = await world.loadTile(ix, iz);
      assert.ok(onDeck(decks, a), `${id} stands in the water`);
    } else assert.ok(a.y > 0, `${id} lies at ${a.y} m`);
    if (a.kind !== 'meet') continue;
    await world.loadTile(world.tileAt(a.x, a.z).ix, world.tileAt(a.x, a.z).iz);
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = world.surfaceAt(a.x + dx, a.z + dz);
      assert.notEqual(c, world.ids.surface.garden, `${id} stands on a garden, or less than a metre from one`);
    }
  }
  for (const id of places.anchors.id) {
    const a = world.anchor(id);
    const near = world.roads.nearestEdge(a.x, a.z, { maxDist: 160 });
    assert.ok(near, `${id}: no street within 160 m`);
  }
  assert.ok(places.landmarks.count >= 60 && places.facilities.count >= 1000 && places.zones.count >= 100);
});

test('no road surface at or below sea level except on a deck', { skip }, () => {
  const { edges } = world.roads;
  const low = [];
  for (let e = 0; e < edges.count; e++) {
    if (edges.yStart[e] >= 0) continue;
    for (let s = 0; s <= edges.length[e]; s += 3) {
      for (const o of [-edges.width[e] / 2, 0, edges.width[e] / 2]) if (world.roads.heightAlong(e, s, o) <= 0) low.push(`${e}@${s}`);
    }
  }
  assert.deepEqual(low, []);
});

test('every anchor has a way out: a footway for a person, streets there and back for a car', { skip }, async () => {
  const paths = await world.loadPaths();
  const { roads, places, ids } = world;
  const lap = 1 << ids.edgeFlag.circuit;
  const start = world.anchor('spawn.default');
  const bad = [];
  for (const id of places.anchors.id) {
    const a = world.anchor(id);
    const walk = paths.nearestEdge(a.x, a.z, { maxDist: 40 });
    if (!walk && ['spawn', 'respawn', 'meet'].includes(a.kind)) bad.push(`${id}: no footway within 40 m`);
    // the nearest street itself, the circuit apart, has to lead there and back
    const near = roads.nearestEdge(a.x, a.z, { maxDist: 160, excludeFlags: lap });
    if (!near) bad.push(`${id}: no street within 160 m`);
    else if (!roads.route(start, near) || !roads.route(near, start)) bad.push(`${id}: edge ${near.edge}, the nearest, does not lead there and back`);
  }
  assert.deepEqual(bad, []);
});

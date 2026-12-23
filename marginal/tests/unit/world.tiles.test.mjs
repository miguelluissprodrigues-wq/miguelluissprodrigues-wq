/** Tiles of the fixture against the tables its generator works from, and the surface grid. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURE, fetchBytes, fetchJson, loadFromDisk } from '../lib/node-world.mjs';
import { buildSurfaceGrid, surfaceGridJob, emptyTile } from '../../src/world/data/index.js';
import * as C from '../../tools/fixture/content.mjs';

const world = await loadFromDisk();
const { ids, classes } = world;
const all = [];
for (let iz = 0; iz < world.tilesZ; iz++) for (let ix = 0; ix < world.tilesX; ix++) all.push(await world.loadTile(ix, iz));
const DEG = Math.PI / 180;
const round = (v) => Math.floor(v * 10 + 0.5) / 10;
const near = (a, b, tol = 1e-3, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

/** All records of a section over all tiles, via `f(section, i, tile)`. */
const every = (name, f) => all.flatMap((t) => Array.from({ length: t[name].count }, (_, i) => f(t[name], i, t)));
const line = (s, i) => Array.from(s.xz.slice(2 * s.vertStart[i], 2 * s.vertStart[i + 1]));
const outer = (s, i) => line(s, s.ringStart[i]);
const lengthOf = (l) => { let d = 0; for (let i = 2; i < l.length; i += 2) d += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]); return d; };
const findPoint = (list, x, z) => {
  const hits = list.filter((r) => Math.abs(r.x - round(x)) < 1e-3 && Math.abs(r.z - round(z)) < 1e-3);
  assert.equal(hits.length, 1, `one record at ${x}, ${z}`);
  return hits[0];
};

test('tile addressing', () => {
  assert.equal(world.tileKey(1, 0), '1_0');
  assert.deepEqual(world.tileAt(0, 0), { ix: 0, iz: 1 });
  assert.deepEqual(world.tileAt(100, -100), { ix: 1, iz: 1 });
  assert.deepEqual(world.tileAt(-9999, 9999), { ix: 0, iz: 1 });
  assert.deepEqual([[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [-1, 0]].map(([x, z]) => world.hasTile(x, z)), [true, true, true, false, false, false]);
});

test('the sea tile is an EMPTY TileData of the full shape', async () => {
  const t = await world.loadTile(1, 1);
  assert.equal(t.empty, true);
  assert.deepEqual([t.x0, t.z0, t.x1, t.z1], [100, -100, 600, 400]);
  const full = await world.loadTile(0, 0);
  assert.deepEqual(Object.keys(t), Object.keys(full));
  for (const [name, s] of Object.entries(t)) {
    if (typeof s !== 'object') continue;
    assert.deepEqual(Object.keys(s).sort(), Object.keys(full[name]).sort(), name);
    assert.equal(s.count, 0);
    for (const [k, a] of Object.entries(s)) {
      if (k === 'count') continue;
      assert.equal(a.constructor, full[name][k].constructor, `${name}.${k}`);
      assert.deepEqual([...a], k === 'qStart' ? [0, 0, 0, 0, 0] : k === 'ringStart' || k === 'vertStart' ? [0] : []);
    }
  }
});

test('qStart ranges hold exactly the records of their quadrant', () => {
  for (const t of all) {
    const q = (x, z) => (x >= t.x0 + 250 ? 1 : 0) + 2 * (z >= t.z0 + 250 ? 1 : 0);
    for (const name of ['trees', 'props', 'parking']) {
      const s = t[name];
      assert.equal(s.qStart[4], s.count);
      for (let k = 0; k < 4; k++) for (let i = s.qStart[k]; i < s.qStart[k + 1]; i++) assert.equal(q(s.xz[2 * i], s.xz[2 * i + 1]), k);
    }
    for (const name of ['kerbs', 'barriers', 'decks', 'rail']) {
      const s = t[name];
      assert.equal(s.qStart[4], s.count);
      for (let k = 0; k < 4; k++) {
        for (let i = s.qStart[k]; i < s.qStart[k + 1]; i++) {
          const l = line(s, i);
          assert.equal(q((l[0] + l[l.length - 2]) / 2, (l[1] + l[l.length - 1]) / 2), k);
        }
      }
    }
  }
});

test('props', () => {
  const got = every('props', (s, i) => ({
    x: s.xz[2 * i], y: s.y[i], z: s.xz[2 * i + 1], heading: s.heading[i], ref: s.ref[i], type: classes.propType[s.type[i]].name,
  }));
  assert.equal(got.length, C.PROPS.length + C.CONTROLS.length);
  for (const p of C.PROPS) {
    const g = findPoint(got.filter((r) => r.type === p.type), p.x, p.z);
    near(g.heading, p.heading * DEG, 1e-6, 'heading');
    near(g.y, p.y ?? world.heightAt(g.x, g.z), 1e-4, 'y');
    assert.equal(g.ref, p.anchor ? world.places.anchors.index.get(p.anchor) : p.ref ?? -1);
  }
  // Every sign faces the traffic it addresses and stands outside the carriageway on its right.
  C.CONTROLS.forEach(([de, s, kind]) => {
    const edge = de >> 1;
    const c = world.roads.pointAlong(edge, s);
    const travel = c[2] + (de & 1 ? Math.PI : 0);
    const g = got.filter((r) => r.type === (kind === 'stop' ? 'signStop' : 'signGiveWay')).find((r) => Math.hypot(r.x - c[0], r.z - c[1]) < 5);
    near(Math.cos(g.heading - travel), -1, 1e-4, 'faces the driver');
    const right = (g.x - c[0]) * Math.cos(travel) + (g.z - c[1]) * Math.sin(travel);
    near(right, world.roads.edges.width[edge] / 2 + 0.6, 0.08, 'right of the road');
  });
});

test('trees and parking slots', () => {
  const trees = every('trees', (s, i) => ({ x: s.xz[2 * i], y: s.y[i], z: s.xz[2 * i + 1], scale: s.scale[i], species: classes.treeSpecies[s.species[i]].name }));
  assert.equal(trees.length, C.TREES.length);
  for (const t of C.TREES) {
    const g = findPoint(trees, t.x, t.z);
    assert.equal(g.species, t.species);
    near(g.scale, t.scale / 100, 1e-6);
    near(g.y, world.heightAt(g.x, g.z), 1e-4);
  }
  const slots = every('parking', (s, i) => ({ x: s.xz[2 * i], y: s.y[i], z: s.xz[2 * i + 1], heading: s.heading[i], kind: classes.parkingKind[s.kind[i]].name }));
  assert.equal(slots.length, C.PARKING.length);
  for (const p of C.PARKING) {
    const g = findPoint(slots, p.x, p.z);
    assert.equal(g.kind, p.kind);
    near(g.heading, p.heading * DEG, 1e-6);
    near(g.y, p.y ?? world.heightAt(g.x, g.z), 1e-4);
  }
});

test('kerbs and barriers keep their length when cut, and both pieces share the cut vertex', () => {
  const total = (list) => list.reduce((s, l) => s + lengthOf(l.flat()), 0);
  near(every('kerbs', (s, i) => lengthOf(line(s, i))).reduce((a, b) => a + b), total(C.KERBS.map((k) => k.line)), 0.2);
  near(every('barriers', (s, i) => lengthOf(line(s, i))).reduce((a, b) => a + b), total(C.BARRIERS.map((k) => k.line)), 0.2);
  for (const b of C.BARRIERS) {
    const g = every('barriers', (s, i) => ({ type: classes.barrierType[s.type[i]].name, height: s.height[i] })).filter((r) => r.type === b.type);
    assert.ok(g.length && g.every((r) => Math.abs(r.height - b.height) < 1e-6));
  }
  const ends = every('barriers', (s, i) => ({ type: s.type[i], l: line(s, i) })).filter((r) => r.type === ids.barrierType.guardRail).map((r) => r.l);
  assert.ok(ends.some((a) => ends.some((b) => a[2] === 350 && b[0] === 350 && a[3] === b[1])), 'guard rail cut at x = 350');
  const closed = every('kerbs', (s, i) => line(s, i)).filter((l) => l[0] === l[l.length - 2] && l[1] === l[l.length - 1]);
  assert.equal(closed.length, 1);
});

test('buildings: masses, party walls, courtyard, refs', () => {
  const got = every('bld', (s, i, t) => ({ s, i, t, mass: s.mass[i] }));
  assert.equal(got.length, 24);
  C.MASSES.forEach((m, n) => {
    const parts = got.filter((g) => g.mass === n);
    assert.equal(parts.length, m.parts.length, 'mass ' + n);
    for (const p of m.parts) {
      const [x0, x1, z0, z1] = p.rect;
      const g = parts.find(({ s, i }) => {
        const r = outer(s, i);
        const xs = r.filter((_, k) => !(k & 1));
        const zs = r.filter((_, k) => k & 1);
        return Math.abs(Math.min(...xs) - x0) + Math.abs(Math.max(...xs) - x1) + Math.abs(Math.min(...zs) - z0) + Math.abs(Math.max(...zs) - z1) < 0.01;
      });
      assert.ok(g, 'footprint of mass ' + n);
      const { s, i } = g;
      const annex = p.flags.includes('annex');
      assert.deepEqual(
        [classes.buildingKind[s.kind[i]].name, s.floors[i], classes.roofType[s.roof[i]].name, classes.palette[s.palette[i]].name, classes.style[s.style[i]].name],
        [m.kind, annex ? 1 : m.floors, annex ? 'flat' : m.roof, m.palette, annex ? 'blank' : m.style],
      );
      assert.equal(s.flags[i], p.flags.reduce((f, k) => f | (1 << ids.bldFlag[k]), 0));
      assert.equal(s.ringStart[i + 1] - s.ringStart[i], p.hole ? 2 : 1);
      const k = classes.buildingKind[s.kind[i]];
      near(s.eave[i] - s.base[i], m.height ?? k.groundH + ((annex ? 1 : m.floors) - 1) * k.floorH, 0.051, 'height');
      for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) assert.ok(s.base[i] <= world.heightAt(x, z) + 0.051, 'base is the lowest ground');
      const ref = p.flags.includes('landmark') ? world.places.landmarks.index.get(p.ref) : p.flags.includes('venue') ? world.places.anchors.index.get(p.ref) : -1;
      assert.equal(s.ref[i], ref);
    }
  });
  const partyCount = ({ s, i }) => s.party.slice(s.vertStart[s.ringStart[i]], s.vertStart[s.ringStart[i + 1]]).reduce((a, b) => a + b, 0);
  const byMass = (n) => got.filter((g) => g.mass === n);
  const villa = byMass(1).find(({ s, i }) => s.floors[i] === 2);
  assert.equal(outer(villa.s, villa.i).length / 2, 6, 'two inserted vertices');
  assert.equal(partyCount(villa), 1);
  assert.deepEqual(byMass(2).map(partyCount), [2, 2, 2, 2]);
  assert.deepEqual(byMass(10).map(partyCount).sort(), [1, 1, 2, 2, 2, 2]);
  assert.deepEqual([...new Set(byMass(4).map((g) => g.t.key))], ['0_0', '0_1'], 'a mass spans two tiles');
});

test('decks and rail', () => {
  const decks = every('decks', (s, i) => ({
    kind: classes.deckKind[s.kind[i]].name, width: s.width[i], ends: [s.endA[i], s.endB[i]].map((e) => classes.deckEnd[e].name),
    edge: s.edge[i], xz: line(s, i).map((v) => Math.round(v * 10) / 10), y: Array.from(s.y.slice(s.vertStart[i], s.vertStart[i + 1]), (v) => Math.round(v * 10) / 10),
  }));
  const of = (k) => decks.filter((d) => d.kind === k);
  assert.deepEqual(of('road'), [{ kind: 'road', width: 9, ends: ['abutment', 'abutment'], edge: 12, xz: [280, -250, 320, -250], y: [19.5, 19.5] }]);
  assert.deepEqual(of('pier'), [{ kind: 'pier', width: 2.5, ends: ['abutment', 'free'], edge: -1, xz: [-40, 221, -40, 320], y: [1.2, 1.2] }]);
  assert.deepEqual(of('foot').map((d) => [d.xz, d.ends, d.y]), [
    [[-60, 140, -60, 150], ['stairs', 'cut'], [6.2, 6.2]], [[-60, 150, -60, 180], ['cut', 'stairs'], [6.2, 6.2]],
  ]);
  const rail = every('rail', (s, i) => ({ track: s.track[i], s0: s.s0[i], xz: line(s, i), y: Array.from(s.y.slice(s.vertStart[i], s.vertStart[i + 1]), round) }));
  assert.deepEqual(rail, [
    { track: 0, s0: 0, xz: [480, -600, 480, -450, 480, -350], y: [20.9, 17.3, 14.9] }, { track: 0, s0: 250, xz: [480, -350, 480, -300], y: [14.9, 13.7] },
  ]);
});

test('marks: every type occurs, lines keep their length when cut', () => {
  const got = every('marks', (s, i) => ({ type: classes.markType[s.type[i]].name, edge: s.edge[i], s0: s.s0[i], s1: s.s1[i], o0: s.o0[i], o1: s.o1[i], dir: s.dir[i] }));
  assert.equal(new Set(got.map((m) => m.type)).size, classes.markType.length);
  for (const m of C.MARKS) {
    const pieces = got.filter((g) => g.type === m.type && g.edge === m.edge && g.dir === m.dir && g.s0 >= m.s0 - 0.06 && g.s1 <= m.s1 + 0.06
      && Math.abs(g.o0 - m.o0) < 1e-4 && Math.abs(g.o1 - m.o1) < 1e-4);
    assert.ok(pieces.length, `${m.type} on edge ${m.edge}`);
    near(pieces.reduce((s, p) => s + p.s1 - p.s0, 0), m.s1 - m.s0, 0.11, m.type);
  }
  assert.equal(got.length, C.MARKS.length + 1, 'one mark crosses x = 350');
});

test('surf polygons: bounding boxes, holes, painter order', () => {
  for (const t of all) {
    const { surf } = t;
    let last = -1;
    for (let i = 0; i < surf.count; i++) {
      const { layer } = classes.surface[surf.cls[i]];
      assert.ok(layer >= last);
      last = layer;
      const r = outer(surf, i);
      near(surf.bbox[4 * i], Math.min(...r.filter((_, k) => !(k & 1))), 1e-6);
      near(surf.bbox[4 * i + 3], Math.max(...r.filter((_, k) => k & 1)), 1e-6);
    }
  }
  const names = new Set(every('surf', (s, i) => classes.surface[s.cls[i]].name));
  for (const n of Object.keys(C.SURFACES)) assert.ok(names.has(n), n);
  const holed = every('surf', (s, i) => s.ringStart[i + 1] - s.ringStart[i]).filter((n) => n > 1);
  assert.equal(holed.length, 1);
});

test('surfaceAt at known points', () => {
  const at = (x, z) => classes.surface[world.surfaceAt(x, z)].name;
  for (const [x, z, name] of [
    [-300, 160, 'asphalt'], [-160, 160, 'lawn'], [-160, 152, 'lawn'], [-160, 148, 'asphalt'], [-160, 172, 'asphalt'],
    [-100, 155.5, 'pavement'], [-100, 157.5, 'asphalt'], [-100, 164.3, 'pavement'], [-60, -20, 'cobble'], [-170.5, -300.5, 'dirt'],
    [-211, -314, 'pool'], [-205, -310, 'garden'], [-15, 110, 'water'], [-15.5, 95.5, 'gravel'], [-45, 70, 'lawn'], [135, -190, 'pitch'],
    [50, 230, 'concrete'], [480, -500, 'ballast'], [440, -330, 'plaza'], [-180, 225, 'parking'], [-160, 215, 'pavement'],
    [-200, 265, 'sand'], [300, -250, 'asphalt'], [300, -111, 'rock'], [-280, -480, 'forest'], [-350, 0, 'ground'], [50, 330, 'sea'], [350, 150, 'sea'],
  ]) assert.equal(at(x, z), name, `(${x}, ${z})`);
});

test('the class grid equals a point-in-polygon test at every cell centre', () => {
  for (const t of all.filter((a) => !a.empty)) {
    const grid = buildSurfaceGrid(t, world);
    const { surf } = t;
    const inside = (k, x, z) => {
      let c = false;
      for (let r = surf.ringStart[k]; r < surf.ringStart[k + 1]; r++) {
        for (let v = surf.vertStart[r], w = surf.vertStart[r + 1] - 1; v < surf.vertStart[r + 1]; w = v++) {
          const [ax, az, bx, bz] = [surf.xz[2 * v], surf.xz[2 * v + 1], surf.xz[2 * w], surf.xz[2 * w + 1]];
          if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c;
        }
      }
      return c;
    };
    let wrong = 0;
    for (let j = 0; j < 500; j++) {
      for (let i = 0; i < 500; i++) {
        const [x, z] = [t.x0 + i + 0.5, t.z0 + j + 0.5];
        let want = world.coverAt(x, z);
        for (let k = 0; k < surf.count; k++) {
          const b = 4 * k;
          if (x >= surf.bbox[b] && x <= surf.bbox[b + 2] && z >= surf.bbox[b + 1] && z <= surf.bbox[b + 3] && inside(k, x, z)) want = surf.cls[k];
        }
        if (want !== grid[i + 500 * j]) wrong++;
      }
    }
    assert.ok(wrong <= 5, `${t.key}: ${wrong} cells differ`);      // Float32 ties exactly on a boundary
  }
});

test('the sets of tiles and far chunks with a file; indices must be integers', async () => {
  assert.deepEqual([...world.tileSet], ['0_0', '1_0', '0_1']);
  assert.deepEqual([...world.farSet], ['0_0']);
  for (const [ix, iz] of [['0', '0'], [0.5, 0], [NaN, 0], [0, undefined], [0, null]]) {
    await assert.rejects(world.loadTile(ix, iz), RangeError);
    for (const f of ['hasTile', 'getTile', 'retainTile', 'releaseTile', 'surfaceGrid']) assert.throws(() => world[f](ix, iz), RangeError, f);
    assert.throws(() => world.surfaceGridJob(ix, iz).next(), RangeError);
    await assert.rejects(world.loadFarChunk(ix, iz), RangeError);
  }
});

test('an EMPTY tile gets no class grid', async () => {
  const fresh = await loadFromDisk();
  assert.ok((await fresh.loadTile(1, 1)).empty);
  assert.deepEqual(fresh.surfaceGridJob(1, 1).next(), { value: null, done: true });
  assert.equal(fresh.surfaceGrid(1, 1), null);
  assert.equal(fresh.surfaceAt(350, 150), fresh.coverAt(350, 150));
  assert.equal(fresh.surfaceGrid(1, 1), null, 'nor by asking for a surface');
});

test('surfaceAt falls back to the coarse cover until the tile is loaded', async () => {
  const fresh = await loadFromDisk();
  const { surface } = fresh.ids;
  assert.equal(fresh.surfaceAt(-300, 160), surface.ground);
  await fresh.loadTile(0, 1);
  assert.equal(fresh.surfaceAt(-300, 160), surface.asphalt);
  assert.equal(fresh.surfaceAt(-60, -250), surface.ground, 'the neighbour is still unloaded');
});

test('the grid job yields, installs its grid once and matches the synchronous builder', async () => {
  const fresh = await loadFromDisk();
  const t = await fresh.loadTile(0, 1);
  const job = fresh.surfaceGridJob(0, 1);
  let steps = 0;
  let r = job.next();
  for (; !r.done; r = job.next()) steps++;
  assert.ok(steps >= 3);
  assert.equal(fresh.surfaceGrid(0, 1), r.value);
  assert.deepEqual(r.value, buildSurfaceGrid(t, fresh));
  // Two interleaved jobs do not disturb each other.
  const [a, b] = [surfaceGridJob(t, fresh), surfaceGridJob(await fresh.loadTile(0, 0), fresh)];
  let [ra, rb] = [a.next(), b.next()];
  while (!ra.done || !rb.done) [ra, rb] = [ra.done ? ra : a.next(), rb.done ? rb : b.next()];
  assert.deepEqual(ra.value, r.value);
  assert.equal(fresh.surfaceGrid(1, 0), null, 'not loaded');
});

test('tile cache: shared promises, least recently used leaves first, retained tiles stay', async () => {
  let reads = 0;
  const w = await (await import('../../src/world/data/index.js')).loadWorld({
    baseUrl: FIXTURE, fetchBytes, tileCacheSize: 2, fetchJson: (p) => { if (p.includes('/tiles/')) reads++; return fetchJson(p); },
  });
  const [a, b] = await Promise.all([w.loadTile(0, 0), w.loadTile(0, 0)]);
  assert.equal(a, b);
  assert.equal(reads, 1);
  await w.loadTile(1, 0);
  await w.loadTile(0, 0);                           // refreshes 0_0
  await w.loadTile(0, 1);
  assert.equal(w.getTile(1, 0), null);
  assert.equal(w.getTile(0, 0), a);
  w.retainTile(0, 0);
  await w.loadTile(1, 0);
  await w.loadTile(0, 1);
  assert.equal(w.getTile(0, 0), a);
  w.releaseTile(0, 0);
  await w.loadTile(1, 1);
  assert.equal(w.getTile(0, 0), null);
  await assert.rejects(w.loadTile(5, 0), RangeError);
});

test('a failed tile load rejects and can be retried', async () => {
  let broken = true;
  const { loadWorld } = await import('../../src/world/data/index.js');
  const w = await loadWorld({ baseUrl: FIXTURE, fetchBytes, fetchJson: (p) => (broken && p.includes('/tiles/') ? Promise.reject(new Error('offline')) : fetchJson(p)) });
  await assert.rejects(w.loadTile(0, 0), /offline/);
  broken = false;
  assert.equal((await w.loadTile(0, 0)).key, '0_0');
  assert.equal(emptyTile(1, 1, w).empty, true);
});

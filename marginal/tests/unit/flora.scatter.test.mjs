/** Where wild plants grow: determinism, borders between quadrants and tiles, exclusions. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { quadRect } from '../../src/world/stream.js';
import { BLOCK, COVER, COVERS, GRASS, GARDEN_BORDER, MODE, WILD_MAX, createScatter, occupancyJob } from '../../src/world/flora/scatter.js';
import { grassShare } from '../../src/world/flora/cover.js';
import { plantTypes } from '../../src/world/flora/species.js';
import { gateStretches, shapeOf } from '../../src/world/flora/walls.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();
const plants = plantTypes(world.classes.treeSpecies);
const S = world.ids.surface;
const all = (job) => {
  let r = job.next();
  while (!r.done) r = job.next();
  return r.value;
};
const points = (b) => Array.from({ length: b.n }, (_, i) => [b.a[4 * i], b.a[4 * i + 2]]);
const keys = (b) => points(b).map(([x, z]) => `${x.toFixed(3)},${z.toFixed(3)}`);

/** Flat dry land; `cls(x, z)` is its surface. */
function flat(cls, height = 20) {
  const w = {
    ids: world.ids, classes: world.classes, toGeo: (x, z) => world.toGeo(x, z), heightAt: typeof height === 'function' ? height : () => height,
  };
  const grid = (x0, z0, size) => {
    const g = { x0, z0, size, cls: new Uint8Array(size * size), block: new Uint8Array(size * size) };
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) g.cls[i + j * size] = cls(x0 + i + 0.5, z0 + j + 0.5);
    return g;
  };
  return { scatter: createScatter(w, plants, 42), grid };
}

/** Calls `fn(x, y, z, scale, turn, kind, tint)` for what `plant(cell)` has written. */
function each(plant, fn) {
  const c = { n: 0, a: new Float32Array(4 * 256), b: new Float32Array(4 * 256) };
  plant(c);
  for (let i = 0; i < c.n; i++) fn(...c.a.subarray(4 * i, 4 * i + 4), ...c.b.subarray(4 * i, 4 * i + 3));
}

test('the same tile gives the same plants, another seed gives others', async () => {
  const data = await world.loadTile(0, 0);
  const rect = quadRect(data, 0);
  const make = (seed) => all(createScatter(world, plants, seed).wild(all(occupancyJob(world, data)), rect, 1));
  const a = make(1);
  assert.ok(a.n > 200, String(a.n));
  assert.deepEqual(make(1), a);
  assert.notDeepEqual(make(2).a, a.a);
});

test('quadrants and neighbouring tiles neither repeat nor miss a plant', () => {
  const { scatter, grid } = flat(() => S.forest);
  const whole = grid(-500, 0, 1000);
  const want = keys(all(scatter.wild(whole, { x0: -500, z0: 0, x1: 500, z1: 500 }, 1))).sort();
  const got = [];
  for (const [x0, g] of [[-500, grid(-500, 0, 500)], [0, grid(0, 0, 500)]]) {
    for (const dx of [0, 250]) for (const z0 of [0, 250]) got.push(...keys(all(scatter.wild(g, { x0: x0 + dx, z0, x1: x0 + dx + 250, z1: z0 + 250 }, 1))));
  }
  assert.equal(new Set(got).size, got.length, 'no plant twice');
  assert.deepEqual(got.sort(), want);
});

test('nothing grows on hard, wet or sandy ground, nor close to it', () => {
  const soft = new Set([S.forest, S.scrub, S.garden, S.meadow, S.dune, S.ground, S.bare, S.farmland, S.lawn, S.golf, S.dirt, S.rock]);
  for (const s of world.classes.surface) {
    // Stripes: 20 m of forest, 6 m of the class under test.
    const { scatter, grid } = flat((x) => (((x % 26) + 26) % 26 < 20 ? S.forest : s.id));
    const g = grid(0, 0, 500);
    const rect = { x0: 0, z0: 0, x1: 250, z1: 250 };
    const wild = all(scatter.wild(g, rect, 1));
    const cover = [];
    for (let i = 0; i < 6; i++) each((c) => scatter.cover(() => g, i, 3, 10, 100, true, c), (x, y, z) => cover.push([x, z]));
    const { n } = wild;
    assert.ok(n > 300 && cover.length > 10, s.name);
    for (const [x, z] of [...points(wild), ...cover]) {
      const m = x % 26;
      if (soft.has(s.id)) continue;
      assert.ok(m < 20, `${s.name}: a plant at ${x}, ${z}`);
    }
    if (!soft.has(s.id)) for (const [x] of points(wild)) assert.ok(x % 26 > 1.19 || x < 2, `${s.name}: ${x % 26} m from the edge`);
  }
  const bare = flat(() => S.asphalt);
  assert.equal(all(bare.scatter.wild(bare.grid(0, 0, 500), { x0: 0, z0: 0, x1: 250, z1: 250 }, 1)).n, 0);
});

test('nothing below the tide line, nothing in occupied cells, nothing without data', () => {
  const beach = flat(() => S.scrub, (x) => x / 50 - 2);
  const g = beach.grid(0, 0, 500);
  const rect = { x0: 0, z0: 0, x1: 250, z1: 250 };
  const got = all(beach.scatter.wild(g, rect, 1));
  assert.ok(got.n > 50 && points(got).every(([x]) => x >= 130), 'height 0.6 m is at x = 130');
  g.block.fill(BLOCK.BUILDING);
  assert.equal(all(beach.scatter.wild(g, rect, 1)).n, 0);
  assert.equal(all(beach.scatter.wild(null, rect, 1)).n, 0);
  assert.equal(beach.scatter.canopy(null, rect, 1).n, 0);
  assert.equal(all(occupancyJob(world, { empty: true })), null);
});

/** Distance from a point to a polyline of a section. */
function lineDistance(xz, v0, v1, x, z) {
  let best = Infinity;
  for (let v = v0; v + 1 < v1; v++) {
    const [ax, az, bx, bz] = [xz[2 * v], xz[2 * v + 1], xz[2 * v + 2], xz[2 * v + 3]];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
  }
  return best;
}

test('nothing grows under or close beside a deck, though the class grid says forest there', () => {
  const { scatter } = flat(() => S.forest);
  const size = 500;
  const none = { count: 0 };
  const xz = new Float32Array([-10, 100, 120, 130, 260, 90]);       // reaches in from the next tile
  const width = 14;
  const data = {
    ix: 0, iz: 0, x0: 0, z0: 0, bld: none, barriers: none, parking: none, props: none, trees: none,
    decks: { count: 1, width: [width], vertStart: [0, 3], xz, y: new Float32Array([26, 26, 26]) },
  };
  const fake = { tileSize: size, surfaceGrid: () => new Uint8Array(size * size).fill(S.forest) };
  const rect = { x0: 0, z0: 0, x1: 250, z1: 250 };
  const near = (grid) => {
    const cover = [];
    for (let i = 0; i < 25; i++) for (let j = 5; j < 17; j++) each((c) => scatter.cover(() => grid, i, j, 10, 100, true, c), (x, y, z) => cover.push([x, z]));
    const least = (list) => Math.min(...list.map(([x, z]) => lineDistance(xz, 0, 3, x, z)));
    return { wild: least(points(all(scatter.wild(grid, rect, 1)))), canopy: least(points(scatter.canopy(grid, rect, 1))), cover: least(cover) };
  };
  const free = near(all(occupancyJob(fake, { ...data, decks: none })));
  assert.ok(free.wild < 2 && free.canopy < 5 && free.cover < 1, 'the wood would fill the place ' + JSON.stringify(free));
  const kept = near(all(occupancyJob(fake, data)));
  assert.ok(kept.wild > width / 2 + 3.5, `wild ${kept.wild}`);
  assert.ok(kept.canopy > width / 2 + 2, `canopy ${kept.canopy}`);
  assert.ok(kept.cover > width / 2 + 2, `cover ${kept.cover}`);
});

test('garden shrubs keep clear of the tile border, beyond which houses are unknown', () => {
  const { scatter, grid } = flat(() => S.garden);
  const g = grid(0, 0, 500);
  g.block.fill(BLOCK.EDGE);                         // hedges everywhere
  const got = points(all(scatter.wild(g, { x0: 0, z0: 0, x1: 500, z1: 500 }, 1)));
  assert.ok(got.length > 1000);
  for (const [x, z] of got) assert.ok(Math.min(x, z, 500 - x, 500 - z) >= GARDEN_BORDER, `${x}, ${z}`);
});

test('every kind of ground cover has its row, and grass an existing class', () => {
  assert.deepEqual(Object.values(COVER).sort((a, b) => a - b), COVERS.map((_, i) => i));
  for (const c of COVERS) assert.ok(c.c1 && c.c2, JSON.stringify(c));
  assert.ok(GRASS.length <= 6, 'the picture of the ground has six fields');
  for (const g of GRASS) assert.ok(g.surface in S, g.surface);
});

const DATA = new URL('../../data/manifest.json', import.meta.url);

test('real world: no wild plant, clump or tuft on a carriageway, a footpath or a deck', { skip: !existsSync(DATA) && 'data/ does not exist' }, async () => {
  const real = await loadFromDisk('data/');
  await real.loadPaths();
  const underpass = 1 << real.ids.pathKind.underpass;
  const scatter = createScatter(real, plantTypes(real.classes.treeSpecies), 12345);
  const { edges } = real.roads;
  const tunnel = 1 << real.ids.edgeFlag.tunnel;
  const seen = { tiles: 0, wild: 0, decks: 0 };
  const hit = {};
  const step = {};
  let turn = 0;
  for (let iz = 0; iz < real.tilesZ; iz++) {
    for (let ix = 0; ix < real.tilesX; ix++) {
      if (!real.hasTile(ix, iz)) continue;
      const data = await real.loadTile(ix, iz);
      const { decks } = data;
      if (!decks.count && turn++ % 4) continue;    // every tile with a deck, a quarter of the others
      seen.tiles++;
      seen.decks += decks.count;
      const grid = all(occupancyJob(real, data));
      const onDeck = (x, z) => {
        for (let i = 0; i < decks.count; i++) if (lineDistance(decks.xz, decks.vertStart[i], decks.vertStart[i + 1], x, z) < decks.width[i] / 2) return true;
        return false;
      };
      for (let q = 0; q < 4; q++) {
        const rect = quadRect(data, q);
        for (const [x, z] of points(all(scatter.wild(grid, rect, 1)))) {
          seen.wild++;
          const near = real.roads.nearestEdge(x, z, { maxDist: 14, excludeFlags: tunnel }, hit);
          assert.ok(!near || near.dist >= edges.width[near.edge] / 2, `plant on road ${near && near.edge} at ${x}, ${z}`);
          assert.ok(!onDeck(x, z), `plant on a deck at ${x}, ${z}`);
          const path = real.paths.nearestEdge(x, z, { maxDist: 8, kindMask: ~underpass }, step);
          assert.ok(!path || path.dist >= real.paths.edges.width[path.edge] / 2 - 0.01, `plant on path ${path && path.edge} at ${x}, ${z}`);
        }
        for (const [x, z] of points(scatter.canopy(grid, rect, 1))) assert.ok(!onDeck(x, z), `clump on a deck at ${x}, ${z}`);
      }
      // Tufts around the middle of every deck.
      for (let i = 0; i < decks.count; i++) {
        const v = (decks.vertStart[i] + decks.vertStart[i + 1]) >> 1;
        const inside = (x, z) => (x >= data.x0 && x < data.x1 && z >= data.z0 && z < data.z1 ? grid : null);
        each((c) => scatter.cover(inside, Math.floor(decks.xz[2 * v] / 10), Math.floor(decks.xz[2 * v + 1] / 10), 10, 100, true, c), (x, y, z) => {
          assert.ok(!onDeck(x, z), `tuft on a deck at ${x}, ${z}`);
        });
      }
    }
  }
  assert.ok(seen.decks > 100 && seen.wild > 100000, JSON.stringify(seen));
});

test('density: never more than the pools are made for, and it scales', () => {
  for (const c of [S.forest, S.scrub, S.garden, S.dune, S.meadow]) {
    const { scatter, grid } = flat(() => c);
    const g = grid(0, 0, 500);
    const n = (d) => all(scatter.wild(g, { x0: 0, z0: 0, x1: 500, z1: 500 }, d)).n;
    assert.ok(n(1) <= WILD_MAX * 250000, `${world.classes.surface[c].name}: ${n(1)}`);
    assert.ok(n(0.5) < n(1) * 0.7 + 5);
    assert.equal(n(0), 0);
  }
  const { scatter, grid } = flat(() => S.garden);
  assert.ok(all(scatter.wild(grid(0, 0, 500), { x0: 0, z0: 0, x1: 500, z1: 500 }, 1)).n < 0.02 * 250000, 'open gardens stay lawns with islands');
});

test('fixture: wild plants keep off buildings, parking slots, streets and pools', async () => {
  const scatter = createScatter(world, plants, 7);
  let seen = 0;
  for (const [ix, iz] of [[0, 0], [1, 0], [0, 1]]) {
    const data = await world.loadTile(ix, iz);
    const grid = all(occupancyJob(world, data));
    const { bld, parking } = data;
    for (let q = 0; q < 4; q++) {
      const block = all(scatter.wild(grid, quadRect(data, q), 1));
      for (const [x, z] of points(block)) {
        seen++;
        assert.ok(!world.classes.surface[world.surfaceAt(x, z)].hard, `${x}, ${z}`);
        for (let i = 0; i < bld.count; i++) {
          let inside = false;
          for (let r = bld.ringStart[i]; r < bld.ringStart[i + 1]; r++) {
            for (let a = bld.vertStart[r], b = bld.vertStart[r + 1] - 1; a < bld.vertStart[r + 1]; b = a++) {
              const [xa, za, xb, zb] = [bld.xz[2 * a], bld.xz[2 * a + 1], bld.xz[2 * b], bld.xz[2 * b + 1]];
              if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za) + xa) inside = !inside;
            }
          }
          assert.ok(!inside, `in building ${i} at ${x}, ${z}`);
        }
        for (let i = 0; i < parking.count; i++) assert.ok(Math.hypot(parking.xz[2 * i] - x, parking.xz[2 * i + 1] - z) > 1.2);
      }
    }
  }
  assert.ok(seen > 500, String(seen));
});

test('placed trees: position, height, scale and species of the data', async () => {
  const scatter = createScatter(world, plants, 7);
  const data = await world.loadTile(0, 1);
  let n = 0;
  for (let q = 0; q < 4; q++) {
    const b = scatter.placed(data, q, quadRect(data, q));
    for (let i = 0; i < b.n; i++) {
      const t = data.trees.qStart[q] + i;
      const x = data.trees.xz[2 * t];
      const z = data.trees.xz[2 * t + 1];
      const raise = world.classes.surface[world.surfaceAt(x, z)].raise || 0;
      assert.deepEqual([b.a[4 * i], b.a[4 * i + 2]], [x, z]);
      assert.ok(Math.abs(b.a[4 * i + 1] - world.heightAt(x, z) - raise) < 1e-3);
      assert.equal(b.a[4 * i + 3], data.trees.scale[t]);
      const type = plants.types[data.trees.species[t]];
      assert.ok(b.b[4 * i + 1] >= type.base && b.b[4 * i + 1] < type.base + type.variants);
      assert.equal(b.b[4 * i + 3], MODE.PLACED);
      n++;
    }
  }
  assert.equal(n, data.trees.count);
});

test('far clumps stand on forest only and never on a tile border', () => {
  const far = all(createScatter(world, plants, 7).far(40));
  assert.ok(far.n > 10);
  for (const [x, z] of points(far)) {
    assert.equal(world.coverAt(x, z), S.forest);
    assert.ok(Math.abs((x - world.bounds.xMin) % world.tileSize) > 0.5 && Math.abs((z - world.bounds.zMin) % world.tileSize) > 0.5);
  }
});

test('far scrub: only where asked for, on scrub only, never on a tile border, the clumps of the woods unchanged', () => {
  const w = Object.create(world, { coverGrid: { value: world.coverGrid.map((c) => (c === S.meadow || c === S.garden || c === S.lawn ? S.scrub : c)) } });
  const make = (more) => all(createScatter(w, plants, 7).far(40, more));
  const row = plants.types[plants.id.clumpScrub].base;
  const kinds = (b) => Array.from({ length: b.n }, (_, i) => b.b[4 * i + 1]);
  const [none, some, dense] = [make(0), make(30), make(20)];
  assert.ok(!kinds(none).includes(row));
  const n = (b) => kinds(b).filter((k) => k === row).length;
  assert.ok(n(some) > 20 && n(dense) > 1.6 * n(some), `${n(some)}, ${n(dense)}`);
  assert.deepEqual([...some.a.slice(0, 4 * none.n)], [...none.a]);
  points(some).forEach(([x, z], i) => {
    if (i < none.n) return;
    assert.equal(kinds(some)[i], row);
    assert.equal(w.coverGrid[Math.round((x - 1.3 - world.bounds.xMin) / world.gridStep) + Math.round((z - 1.3 - world.bounds.zMin) / world.gridStep) * world.gridW], S.scrub);
    assert.ok(Math.abs((x - world.bounds.xMin) % world.tileSize) > 0.5 && Math.abs((z - world.bounds.zMin) % world.tileSize) > 0.5);
  });
});

test('grass: only on its classes, never across an edge, every beginning of a cell spread evenly', () => {
  // The edge between lawn and pavement runs at an angle, as it does in the town: cells are the 1 m staircase of it.
  const hard = (x, z) => x > 30 + 0.4 * z;
  const { scatter, grid } = flat((x, z) => (hard(x, z) ? S.pavement : S.lawn));
  const g = grid(0, 0, 100);
  const got = [];
  for (let i = 0; i < 33; i++) for (let j = 0; j < 10; j++) each((c) => scatter.grass(() => g, i, j, 3, 216, c), (x, y, z, scale, turn, kind) => got.push([x, z, kind]));
  assert.ok(got.length > 10000);
  let over = 0;
  for (const [x, z, kind] of got) {
    assert.equal(GRASS[kind].surface, 'lawn');
    if (x > 30 + 0.4 * z) over = Math.max(over, x - 30 - 0.4 * z);
  }
  assert.ok(over < 0.35, `a blade ${over} m into the pavement`);
  const cell = [];
  each((c) => scatter.grass(() => g, 2, 2, 3, 216, c), (x, y, z) => cell.push([x, z]));
  for (const n of [24, 60, 216]) {
    const quarters = [0, 0, 0, 0];
    for (const [x, z] of cell.slice(0, n)) quarters[(x > 7.5 ? 1 : 0) + (z > 7.5 ? 2 : 0)]++;
    assert.ok(Math.min(...quarters) > 0.7 * (n / 4), `${n}: ${quarters}`);
  }
  assert.deepEqual(grassShare(0, 18), 1);
  assert.ok(grassShare(18, 18) < 0.4 && grassShare(10, 18) < 1);
  const bare = flat(() => S.asphalt);
  each((c) => bare.scatter.grass(() => bare.grid(0, 0, 100), 3, 3, 3, 216, c), () => assert.fail('grass on asphalt'));
});

test('dressing: hedges are covered from end to end, creepers lie on the tops of garden walls, beds in gardens only', async () => {
  const { scatter, grid } = flat(() => S.garden);
  const type = (name) => world.ids.barrierType[name];
  const lines = [['hedge', 1.5, [20, 20, 60, 20]], ['hedge', 1.2, [20, 40, 20, 70]], ['gardenWall', 1.6, [5, 100, 240, 130]]];
  const data = {
    trees: { qStart: [0, 0, 0, 0, 0] },
    barriers: { qStart: [0, 3, 3, 3, 3], type: lines.map(([n]) => type(n)), height: lines.map((l) => l[1]), vertStart: [0, 2, 4, 6], xz: lines.flatMap((l) => l[2]) },
  };
  const rect = { x0: 0, z0: 0, x1: 250, z1: 250 };
  const g = grid(0, 0, 500);
  const list = (density, on = g) => {
    const b = all(scatter.dress(data, on, 0, rect, density));
    return Array.from({ length: b.n }, (_, i) => ({ name: plants.types.find((t) => t.base === b.b[4 * i + 1]).name, x: b.a[4 * i], y: b.a[4 * i + 1], z: b.a[4 * i + 2], s: b.a[4 * i + 3], turn: b.b[4 * i], ...shapeOf(b.b[4 * i + 2]) }));
  };
  const full = list(1);
  const faces = full.filter((p) => p.name.startsWith('hedge'));
  const long = faces.filter((p) => p.z === 20).map((p) => p.x).sort((a, b) => a - b);
  const width = 2 * 0.72 * plants.types[plants.id.hedgeFace].crownR;
  for (let i = 1; i < long.length; i++) assert.ok(long[i] - long[i - 1] <= width, 'a gap in the hedge');
  assert.ok(long[0] - 20 < width / 2 + 0.05 && 60 - long[long.length - 1] < width / 2 + 0.05);
  for (const p of faces.filter((q) => q.x === 20)) {
    // The piece lies along the hedge, here along z, and is as high as the hedge.
    assert.ok(Math.abs(Math.sin(p.turn)) > 0.999 && Math.abs(p.tall * 1.5 - 1.2) < 1e-6 && p.s === 1, 'its thickness is that of the box');
  }
  const creepers = full.filter((p) => p.name.startsWith('creeper'));
  assert.ok(creepers.length > 3, 'creepers ' + creepers.length);
  for (const p of creepers) {
    assert.ok(Math.abs(p.z - 100 - ((p.x - 5) * 30) / 235) < 0.01, 'off the wall');
    assert.ok(Math.abs(p.y + 0.78 * 1.3 * p.s - 21.6) < 1e-3, 'not on its top');
  }
  assert.ok(full.some((p) => p.name === 'weed'));
  assert.deepEqual([...new Set(list(0).map((p) => p.name.replace(/Ivy|Magenta/, '')))].sort(), ['creeper', 'hedgeEnd', 'hedgeFace'], 'density 0: hedges and creepers only');
  const gates = gateStretches({ classes: world.classes, heightAt: () => 20 }, data, 2);
  assert.ok(gates.length > 2);
  for (const p of creepers) {
    const at = Math.hypot(p.x - 5, p.z - 100);
    const reach = plants.types[plants.id.creeperIvy].crownR * p.s;
    for (const [from, to] of gates) assert.ok(at + reach <= from + 0.01 || at - reach >= to - 0.01, `a creeper at ${at} m over the gate ${from} to ${to}`);
  }
  g.block.fill(BLOCK.EDGE);
  assert.ok(list(1).filter((p) => /lavender|aloe|bed/.test(p.name)).length > 200);
  const paved = flat(() => S.plaza);
  assert.ok(!list(1, paved.grid(0, 0, 500)).some((p) => /lavender|aloe|bed|creeper/.test(p.name)));
});

test('scrub has clumps beyond the single shrubs, of its own kind', () => {
  const { scatter, grid } = flat(() => S.scrub);
  const b = scatter.canopy(grid(0, 0, 500), { x0: 0, z0: 0, x1: 250, z1: 250 }, 1);
  assert.ok(b.n > 60, String(b.n));
  for (let i = 0; i < b.n; i++) assert.equal(b.b[4 * i + 1], plants.types[plants.id.clumpScrub].base);
});

/** The memory of the builders (`src/world/data/arena.js`): lent things come back, results do not depend on it, and the hashes and lengths without garbage are those of core and Math. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { hash32 as coreHash } from '../../src/core/hash.js';
import { Arena, FREE, hypot, sort } from '../../src/world/data/arena.js';
import { HASH, hash32, hashOf2, hashOf3, hashOf4 } from '../../src/world/data/hashes.js';
import { buildRecord } from '../../src/world/buildings/builder.js';
import { placeFinder } from '../../src/world/buildings/character.js';
import { FootprintGrid, massIndex, insideOuter } from '../../src/world/buildings/footprint.js';
import { softClasses } from '../../src/world/buildings/furnish.js';
import { palettes } from '../../src/world/buildings/palette.js';
import { Writer } from '../../src/world/buildings/writer.js';
import { triangulate } from '../../src/world/buildings/roofs.js';
import { ShapeUtils, Vector2 } from 'three';
import { loadFromDisk } from '../lib/node-world.mjs';

const world = await loadFromDisk();
const REAL = fileURLToPath(new URL('../../data/', import.meta.url));
/** Numbers 0…1 that are the same in every run. */
const dice = (seed) => { let k = 0; return () => coreHash(seed, k++) / 4294967296; };

test('an arena lends the same things again after a reset, and never twice before it', () => {
  const PAIR = sort(() => ({ a: 0.5, b: null }));
  const arena = new Arena();
  const first = [arena.two(1, 2), arena.two(3, 4), arena.three(1, 2, 3), arena.four(1, 2, 3, 4), arena.list(5), arena.list(5), arena.flat(6), arena.of(PAIR), arena.of(PAIR)];
  assert.equal(new Set(first).size, first.length);
  assert.deepEqual(first[1], [3, 4]);
  assert.equal(first[4].length, 5);
  arena.reset();
  const again = [arena.two(5, 6), arena.two(7, 8), arena.three(4, 5, 6), arena.four(5, 6, 7, 8), arena.list(5), arena.list(5), arena.flat(6), arena.of(PAIR), arena.of(PAIR)];
  again.forEach((thing, k) => assert.equal(thing, first[k]));
  assert.deepEqual(again[0], [5, 6]);
  const kept = FREE.two(1, 2);
  assert.notEqual(FREE.two(1, 2), kept);
  assert.notEqual(FREE.of(PAIR), FREE.of(PAIR));
});

test('lists of unknown length nest', () => {
  const arena = new Arena();
  const outer = arena.top;
  arena.push('a');
  const inner = arena.top;
  arena.push(1);
  arena.push(2);
  assert.deepEqual(arena.since(inner), [1, 2]);
  arena.push('b');
  assert.deepEqual(arena.since(outer), ['a', 'b']);
  assert.equal(arena.top, 0);
  assert.equal(arena.since(0).length, 0);
});

test('a forgotten reset costs garbage, not memory', () => {
  const arena = new Arena();
  for (let i = 0; i < 20000; i++) arena.two(i, i);
  assert.ok(arena.twos.length <= 6000);
});

test('hypot is Math.hypot to the last bit, the hashes are those of core', () => {
  const roll = dice(7);
  for (let i = 0; i < 40000; i++) {
    const s = 10 ** (6 * roll() - 3);
    const [x, y] = [(roll() - 0.5) * s, roll() - 0.5];
    assert.equal(hypot(x, y), Math.hypot(x, y));
    const [a, b, c, d] = [roll() * 1e6 | 0, -roll() * 1e6 | 0, roll() * 99 | 0, roll() * 1e9 | 0];
    assert.equal(hash32(a, b, c, d), coreHash(a, b, c, d));
    hashOf4(a, b, c, d);
    assert.equal(HASH[0], coreHash(a, b, c, d));
    hashOf3(a, b, c);
    assert.equal(HASH[0], coreHash(a, b, c));
    hashOf2(a, b);
    assert.equal(HASH[0], coreHash(a, b));
  }
  assert.equal(hypot(0, 0), 0);
});

test('triangles of simple shapes are those of earcut', () => {
  const roll = dice(11);
  let shapes = 0;
  for (let i = 0; i < 1500; i++) {
    // Stars with inward corners, now and then with points in one line or in the wrong direction.
    const n = 4 + Math.floor(roll() * 20);
    let ring = Array.from({ length: n }, (_, k) => {
      const r = roll() < 0.3 ? 3 : 8 + 4 * roll();
      return [Math.cos((2 * Math.PI * k) / n) * r, Math.sin((2 * Math.PI * k) / n) * r];
    });
    if (roll() < 0.3) ring = ring.map((p) => p.map(Math.round));
    if (roll() < 0.5) ring.reverse();
    if (ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1]) continue;
    const area = ([a, b, c]) => (ring[b][0] - ring[a][0]) * (ring[c][1] - ring[a][1]) - (ring[c][0] - ring[a][0]) * (ring[b][1] - ring[a][1]);
    const wanted = ShapeUtils.triangulateShape(ring.map((p) => new Vector2(p[0], p[1])), []).filter((t) => Math.abs(area(t)) >= 1e-7).map((t) => (area(t) < 0 ? t : [t[0], t[2], t[1]]));
    assert.deepEqual(triangulate([ring]).map((t) => [...t]), wanted);
    shapes++;
  }
  assert.ok(shapes > 1000);
});

test('houses are the same with and without an arena', async () => {
  let houses = await compare(world, [...world.tileSet]);
  if (existsSync(REAL + 'manifest.json')) houses += await compare(await loadFromDisk(REAL), ['12_14', '15_6']);
  assert.ok(houses > 40, `${houses} houses`);
});

async function compare(world, keys) {
  const flag = world.ids.bldFlag;
  let houses = 0;
  for (const key of keys) {
    const [ix, iz] = key.split('_').map(Number);
    const data = await world.loadTile(ix, iz);
    const { bld } = data;
    if (!bld.count) continue;
    const masses = massIndex(bld);
    const grid = new FootprintGrid(bld);
    const hit = {};
    const site = {
      world, palettes: palettes(world), placesNear: placeFinder(world), soft: softClasses(world),
      street: (x, z) => (world.roads.nearestEdge(x, z, { maxDist: 80 }, hit) ? hit : null),
      other: (x, z, self, solid) => grid.eaveAt(x, z, self, solid ? world.ids.buildingKind.canopy : -1),
      eaveAt(mass, x, z, self) {
        let eave = NaN;
        for (const j of masses.get(mass) || []) if (j !== self && !(eave >= bld.eave[j]) && insideOuter(bld, j, x, z)) eave = bld.eave[j];
        return eave;
      },
    };
    const lent = { ...site, arena: new Arena() };
    for (const detail of [
      { overhang: true, trim: true, steps: 2, balconies: true, chimneys: 2, clutter: true, posts: true, sheds: 2, apron: 2, things: true },
      { overhang: true, trim: false, balconies: false, chimneys: 1, clutter: false, posts: false, sheds: 1, apron: 0, things: false },
    ]) {
      const take = (from) => {
        const out = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow'), bars: new Writer('solid') };
        for (let i = 0; i < bld.count; i++) if (!(bld.flags[i] & ((1 << flag.landmark) | (1 << flag.venue)))) buildRecord(out, from, bld, i, detail);
        return Object.values(out).map((w) => w.take());
      };
      assert.deepEqual(take(lent), take(site));
    }
    houses += bld.count;
  }
  return houses;
}

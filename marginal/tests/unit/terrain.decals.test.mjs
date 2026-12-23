/** Decals and raised pavements: nothing lies under a pavement, covers lie on one level, grates against the kerb; the batches hold the real town. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { buildKerbMesh } from '../../src/world/data/index.js';
import { KIND, LEVELS, Pavements, decalPiece, placeDecals } from '../../src/world/terrain/decals.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const REAL = fileURLToPath(new URL('../../data/', import.meta.url));
const real = existsSync(REAL + 'manifest.json');
const run = (job) => { for (;;) { const r = job.next(); if (r.done) return r.value; } };
const HALF = (world) => world.tileSize / 2;

async function load(world, ix, iz) {
  if (!world.hasTile(ix, iz)) return null;
  if (!world.getTile(ix, iz)) {
    await world.loadTile(ix, iz);
    for (const _ of world.surfaceGridJob(ix, iz)) { /* to the end */ }
  }
  return world.getTile(ix, iz);
}

/** Height of the raised pavements of a tile and its neighbours, from the mesh that streets and physics use, by cells of 5 m. */
function raised(world, ix, iz) {
  const cells = new Map();
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const data = world.hasTile(ix + dx, iz + dz) && world.getTile(ix + dx, iz + dz);
    if (!data || !data.kerbs) continue;
    for (let q = 0; q < 4; q++) {
      const { positions: p, indices, groups: { top } } = buildKerbMesh(data, q, world);
      for (let k = top.start; k < top.start + top.count; k += 3) {
        const t = [0, 1, 2].flatMap((c) => [...p.subarray(3 * indices[k + c], 3 * indices[k + c] + 3)]);
        for (let i = Math.floor(Math.min(t[0], t[3], t[6]) / 5); i <= Math.max(t[0], t[3], t[6]) / 5; i++) {
          for (let j = Math.floor(Math.min(t[2], t[5], t[8]) / 5); j <= Math.max(t[2], t[5], t[8]) / 5; j++) {
            const key = `${i},${j}`;
            if (cells.has(key)) cells.get(key).push(t);
            else cells.set(key, [t]);
          }
        }
      }
    }
  }
  /** `rim`: share of a triangle next to its sides that is left out. */
  return (x, z, rim = 1e-3) => {
    let best = -Infinity;
    for (const t of cells.get(`${Math.floor(x / 5)},${Math.floor(z / 5)}`) || []) {
      const det = (t[3] - t[0]) * (t[8] - t[2]) - (t[6] - t[0]) * (t[5] - t[2]);
      if (Math.abs(det) < 1e-6) continue;
      const u = ((x - t[0]) * (t[8] - t[2]) - (t[6] - t[0]) * (z - t[2])) / det;
      const v = ((t[3] - t[0]) * (z - t[2]) - (x - t[0]) * (t[5] - t[2])) / det;
      if (u < rim || v < rim || u + v > 1 - rim) continue;
      best = Math.max(best, t[1] + u * (t[4] - t[1]) + v * (t[7] - t[1]));
    }
    return best;
  };
}

/** The decals of all quadrants of a tile, looked at one by one. */
async function inspect(world, ix, iz, seen) {
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) await load(world, ix + dx, iz + dz);
  const data = world.getTile(ix, iz);
  const top = raised(world, ix, iz);
  const half = HALF(world);
  const tile = { ix, iz, key: data.key, data };
  const { surface } = world.classes;
  for (let q = 0; q < 4; q++) {
    const [x0, z0] = [data.x0 + (q & 1) * half, data.z0 + (q >> 1) * half];
    const pavements = new Pavements(world, tile, x0, z0, half);
    const list = run(placeDecals(world, tile, q, x0, z0, half, 1, pavements));
    for (const d of list) {
      const at = (s, o) => [d.x + s * d.ux - o * d.uz, d.z + s * d.uz + o * d.ux];
      if (d.kind === KIND.gully) {
        seen.gullies++;
        // The kerb stands within a centimetre of the grate's left side and nowhere over it.
        for (const s of [-0.3, 0, 0.3]) {
          const [x, z] = at(s, -d.wide - 0.03);
          assert.ok(top(x, z, 0) > world.heightAt(x, z) + 0.06, `gully at ${d.x.toFixed(1)}, ${d.z.toFixed(1)}: no kerb face beside it`);
          assert.equal(top(...at(s, -d.wide + 0.02)), -Infinity, `gully at ${d.x.toFixed(1)}, ${d.z.toFixed(1)}: under the pavement`);
        }
        assert.equal(surface[world.surfaceAt(d.x, d.z)].family, 'road');
      }
      if (d.kind === KIND.chamber) {
        const on = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => top(...at(a * d.half, b * d.wide), 0) > -Infinity));
        assert.ok(on.every((v) => v === on[4]), `chamber at ${d.x.toFixed(1)}, ${d.z.toFixed(1)} lies on two levels`);
        seen[on[4] ? 'raised' : 'level']++;
      }
    }
    const piece = run(decalPiece(world, list, Object.values(KIND), pavements));
    if (!piece) continue;
    const p = piece.attributes.position.array;
    const kinds = piece.attributes.aKind.array;
    for (let k = 0; k < piece.index.length; k += 3) {
      const [a, b, c] = [3 * piece.index[k], 3 * piece.index[k + 1], 3 * piece.index[k + 2]];
      for (const [u, v] of [[0.33, 0.33], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8]]) {
        const [x, y, z] = [0, 1, 2].map((o) => p[a + o] + u * (p[b + o] - p[a + o]) + v * (p[c + o] - p[a + o]));
        const over = top(x, z);
        const kind = kinds[4 * piece.index[k]];
        assert.ok(over < y + 1e-3, `kind ${kind} at ${x.toFixed(2)}, ${z.toFixed(2)} lies ${(over - y).toFixed(3)} m under the pavement`);
        if (kind === KIND.leaves) seen[over > -Infinity ? 'leavesUp' : 'leavesDown']++;
        // And it floats nowhere: on the pavement where there is one, else on the ground.
        const ground = Math.max(over, world.heightAt(x, z));
        const beside = [[0, 0], [4e-3, 0], [-4e-3, 0], [0, 4e-3], [0, -4e-3]].some(([dx, dz]) => top(x + dx, z + dz, 0) > -Infinity);      // on a seam
        assert.ok(y - ground < 0.03 || beside, `kind ${kind} at ${x.toFixed(2)}, ${z.toFixed(2)} floats ${(y - ground).toFixed(3)} m`);
      }
    }
  }
}
const nothing = () => ({ gullies: 0, raised: 0, level: 0, leavesUp: 0, leavesDown: 0 });

test('fixture: no decal lies under a raised pavement, grates stand against the kerb', async () => {
  const world = await loadFromDisk();
  const seen = nothing();
  for (let ix = 0; ix < world.tilesX; ix++) for (let iz = 0; iz < world.tilesZ; iz++) if (world.hasTile(ix, iz)) await inspect(world, ix, iz, seen);
  assert.ok(seen.gullies > 5 && seen.raised > 0, JSON.stringify(seen));
});

test('real world: the same in Cascais, Estoril, Birre and Parede', { skip: !real }, async () => {
  const world = await loadFromDisk(REAL);
  const seen = nothing();
  for (const [x, z] of [[100, 0], [1900, -450], [1300, -480], [-2335, -1721], [5540, 1127]]) {
    const { ix, iz } = world.tileAt(x, z);
    await inspect(world, ix, iz, seen);
  }
  assert.ok(seen.gullies > 200 && seen.raised > 100 && seen.leavesUp > 500 && seen.leavesDown > 500, JSON.stringify(seen));
});

test('a tile beside the square that is not loaded: no cover near it', async () => {
  const world = await loadFromDisk();
  const data = await load(world, 0, 1);
  const lone = new Pavements(world, { ix: 0, iz: 1, data }, data.x0, data.z0, HALF(world));
  assert.equal(lone.known(data.x0 + 100, data.z0 + 100, 1), true);
  assert.equal(lone.known(data.x0 + 100, data.z0 + 1, 1), !world.hasTile(0, 0));
});

test('real world: the batches hold the densest ring of every tier with room to spare', { skip: !real }, async () => {
  const world = await loadFromDisk(REAL);
  const half = HALF(world);
  const up = (n, k) => Math.ceil(n / k) * k;        // what a piece takes in `Batch`
  // Radius of the ring of LOD0 and its slack (`src/core/config.js`, `RING_SLACK`), and what is reserved.
  const rings = { few: 150 + 40, half: 300 + 40, full: 350 + 40, most: 500 + 40 };
  const quads = [];
  for (let ix = 0; ix < world.tilesX; ix++) for (let iz = 0; iz < world.tilesZ; iz++) await load(world, ix, iz);
  for (let ix = 0; ix < world.tilesX; ix++) for (let iz = 0; iz < world.tilesZ; iz++) {
    const data = world.hasTile(ix, iz) && world.getTile(ix, iz);
    if (!data) continue;
    for (let q = 0; q < 4; q++) {
      const [x0, z0] = [data.x0 + (q & 1) * half, data.z0 + (q >> 1) * half];
      const tile = { ix, iz, key: data.key, data };
      const pavements = new Pavements(world, tile, x0, z0, half);
      const lists = new Map();
      const size = {};
      for (const [name, { share, kinds }] of Object.entries(LEVELS)) {
        if (!lists.has(share)) lists.set(share, run(placeDecals(world, tile, q, x0, z0, half, share, pavements)));
        const codes = kinds.map((k) => KIND[k]);
        size[name] = [codes.filter((k) => k !== KIND.gully), [KIND.gully]].flatMap((own) => {
          const p = run(decalPiece(world, lists.get(share), own, pavements));
          return p ? [up(p.vertices, 256), up(p.index.length, 512), 1] : [0, 0, 0];
        });
      }
      quads.push({ x0, z0, size });
    }
  }
  for (const [name, { room, grates }] of Object.entries(LEVELS)) {
    const most = new Array(6).fill(0);
    for (let x = world.bounds.xMin; x < world.bounds.xMax; x += 125) for (let z = world.bounds.zMin; z < world.bounds.zMax; z += 125) {
      const sum = new Array(6).fill(0);
      for (const o of quads) {
        if (Math.hypot(Math.max(o.x0 - x, x - o.x0 - half, 0), Math.max(o.z0 - z, z - o.z0 - half, 0)) > rings[name]) continue;
        o.size[name].forEach((v, k) => { sum[k] += v; });
      }
      sum.forEach((v, k) => { most[k] = Math.max(most[k], v); });
    }
    const reserved = [room.vertices, room.indices, room.pieces, grates.vertices, grates.indices, grates.pieces];
    most.forEach((v, k) => assert.ok(v <= (k % 3 === 2 ? 1 : 0.8) * reserved[k], `${name}: ${most} of ${reserved}`));
  }
});

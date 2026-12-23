/** Generated plants and the leaf atlas. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ATLAS_COLS, ATLAS_ROWS, CELL, CELLS, leafAtlas } from '../../src/world/flora/atlas.js';
import { CLUMPS, plantTypes } from '../../src/world/flora/species.js';
import { PLANTS, buildPlant } from '../../src/world/flora/treegen.js';

const manifest = JSON.parse(await readFile(new URL('../fixtures/world/manifest.json', import.meta.url), 'utf8'));
const { types, id, rows } = plantTypes(manifest.classes.treeSpecies);
const single = types.filter((t) => !t.of);

test('types keep the ids of the species table and number the variants without gaps', () => {
  manifest.classes.treeSpecies.forEach((s, i) => assert.equal(types[i].name, s.name));
  let at = 0;
  for (const t of types) {
    assert.equal(t.base, at);
    at += t.variants;
  }
  assert.equal(at, rows);
  assert.deepEqual(single.map((t) => t.name).sort(), [...PLANTS].sort());
  for (const c of CLUMPS) for (const [name] of c.of) assert.ok(id[name] !== undefined, name);
});

/** Edges of the wood that do not belong to exactly two triangles, by position. */
function openEdges(p) {
  const key = (i) => [0, 1, 2].map((k) => Math.round(p.position[3 * i + k] * 1e4)).join();
  const edges = new Map();
  for (let i = 0; i < p.woodCount; i += 3) {
    const t = [0, 1, 2].map((k) => key(p.index[i + k]));
    for (let k = 0; k < 3; k++) {
      const a = t[k];
      const b = t[(k + 1) % 3];
      if (a === b) continue;
      edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) || 0) + 1);
    }
  }
  let open = 0;
  for (const [e, n] of edges) {
    const [a, b] = e.split('>');
    if ((edges.get(`${b}>${a}`) || 0) !== n) open++;
  }
  return open;
}

test('every plant: finite, closed wood, bounded triangles, the size of the table', () => {
  for (const t of single) {
    for (let v = 0; v < t.variants; v++) {
      for (const [detail, most] of [[1, 1150], [0, 460]]) {
        const p = buildPlant(t.name, t, v, detail);
        const what = `${t.name} ${v} detail ${detail}`;
        const n = p.position.length / 3;
        for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['cell', 1], ['c1', 4], ['c2', 4]]) {
          assert.equal(p[name].length, size * n, what + name);
          assert.ok(p[name].every(Number.isFinite), what + name);
        }
        assert.ok(p.index.every((i) => i < n), what);
        assert.ok(p.triangles > 10 && p.triangles <= most, `${what}: ${p.triangles} triangles`);
        assert.equal(openEdges(p), 0, what + ': wood is not closed');
        if (t.trunkR > 0) assert.ok(p.woodCount > 0, what);
        assert.ok(p.radius <= t.crownR * 1.13 && p.radius >= t.crownR * 0.75, `${what}: radius ${p.radius}`);
        assert.ok(p.y1 <= t.height * 1.05 && p.y1 >= t.height * 0.85, `${what}: height ${p.y1}`);
        assert.ok(p.y0 >= -0.55 && p.y0 <= 0.12, `${what}: foot ${p.y0}`);
      }
    }
  }
});

test('plants are reproducible and variants differ', () => {
  const t = types[id.umbrellaPine];
  assert.deepEqual(buildPlant(t.name, t, 0, 1), buildPlant(t.name, t, 0, 1));
  assert.notDeepEqual(buildPlant(t.name, t, 0, 1).position, buildPlant(t.name, t, 1, 1).position);
  assert.throws(() => buildPlant('baobab', t), RangeError);
});

test('leaf atlas: full mip chain, opaque bark, coverage kept in every level', () => {
  const levels = leafAtlas(64);
  assert.deepEqual(levels.map((l) => l.width), [256, 128, 64, 32]);
  const cover = (l, cell) => {
    const n = levels[l].width / ATLAS_COLS;
    let hit = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = (cell % ATLAS_COLS) * n + i + (Math.floor(cell / ATLAS_COLS) * n + j) * levels[l].width;
        if (levels[l].data[4 * k + 3] >= 127.5) hit++;
      }
    }
    return hit / (n * n);
  };
  assert.equal(CELLS.length, ATLAS_COLS * ATLAS_ROWS);
  for (const [name, cell] of Object.entries(CELL)) {
    const c = cover(0, cell);
    if (name.startsWith('bark')) for (let l = 0; l < levels.length; l++) assert.equal(cover(l, cell), 1, name);
    else assert.ok(c > 0.12 && c < 0.92, `${name}: ${c}`);
    assert.ok(cover(2, cell) > c - 0.06, `${name} thins out: ${c} → ${cover(2, cell)}`);
  }
});

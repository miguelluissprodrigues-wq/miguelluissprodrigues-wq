/** Generated plants and the leaf atlas. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ATLAS_COLS, ATLAS_ROWS, CELL, CELLS, leafAtlas } from '../../src/world/flora/atlas.js';
import { BARKS, barkJob } from '../../src/world/flora/bark.js';
import { UV_RANGE, plantGeometry } from '../../src/world/flora/pools.js';
import { LOWER, splitOf } from '../../src/world/flora/materials.js';
import { CLOSE, CLUMPS, DRESS, plantTypes } from '../../src/world/flora/species.js';
import { DETAIL, PLANTS, buildPlant, widthBelow } from '../../src/world/flora/treegen.js';

const manifest = JSON.parse(await readFile(new URL('../fixtures/world/manifest.json', import.meta.url), 'utf8'));
const { types, id, rows, drawn } = plantTypes(manifest.classes.treeSpecies);
const single = types.filter((t) => !t.of);

test('types keep the ids of the species table and number the variants without gaps', () => {
  manifest.classes.treeSpecies.forEach((s, i) => assert.equal(types[i].name, s.name));
  let at = 0;
  for (const t of types) {
    assert.equal(t.base, at);
    at += t.variants;
  }
  assert.equal(at, rows);
  // Rows without an impostor come last.
  for (const t of types) assert.equal(!!t.dress, t.base >= drawn, t.name);
  assert.equal(types.filter((t) => t.dress).length, DRESS.length);
  for (const name of CLOSE) assert.ok(id[name] !== undefined && !types[id[name]].dress, name);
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
      for (const [detail, most] of [[DETAIL.CLOSE, 6400], [DETAIL.MID, 1250], [DETAIL.LOW, 460], [DETAIL.SHADE, 400]]) {
        if (detail === DETAIL.CLOSE && !CLOSE.has(t.name)) continue;
        const p = buildPlant(t.name, t, v, detail);
        const what = `${t.name} ${v} detail ${detail}`;
        const n = p.position.length / 3;
        for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['cell', 1], ['c1', 4], ['c2', 4], ['card', 4]]) {
          assert.equal(p[name].length, size * n, what + name);
          assert.ok(p[name].every(Number.isFinite), what + name);
        }
        assert.ok(p.index.every((i) => i < n), what);
        assert.ok(p.triangles >= (t.dress ? 2 : 10) && p.triangles <= most, `${what}: ${p.triangles} triangles`);
        assert.equal(openEdges(p), 0, what + ': wood is not closed');
        if (t.trunkR > 0) assert.ok(p.woodCount > 0, what);
        assert.ok(p.radius <= t.crownR * 1.13 && p.radius >= t.crownR * 0.75, `${what}: radius ${p.radius}`);
        assert.ok(p.y1 <= t.height * 1.05 && p.y1 >= t.height * 0.85, `${what}: height ${p.y1}`);
        assert.ok(p.y0 >= -0.55 && p.y0 <= (t.name.startsWith('creeper') ? 0.4 : 0.12), `${what}: foot ${p.y0}`);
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

test('all levels of a plant share the course of the stem and the outline of the crown', () => {
  for (const name of CLOSE) {
    const t = types[id[name]];
    const [mid, close, shade] = [DETAIL.MID, DETAIL.CLOSE, DETAIL.SHADE].map((d) => buildPlant(name, t, 0, d));
    for (const p of [close, shade]) {
      assert.ok(Math.abs(p.radius - mid.radius) < 0.2 * mid.radius, `${name}: radius ${p.radius}, ${mid.radius}`);
      assert.ok(Math.abs(p.y1 - mid.y1) < 0.08 * mid.y1, `${name}: height ${p.y1}, ${mid.y1}`);
    }
    assert.ok(close.triangles > 2.5 * mid.triangles && shade.triangles < 0.6 * mid.triangles, name);
  }
});

test('cards shrink one after the other to a point of their own; wood goes last, to its axis', () => {
  const t = types[id.plane];
  const p = buildPlant(t.name, t, 0, DETAIL.MID);
  const turns = [];
  let cores = 0;
  let i = p.woodCount;
  // The dark cores are drawn first and are the first to go.
  for (; p.cell[p.index[i]] >= 32; i += 3, cores++) assert.ok(Math.abs(p.card[4 * p.index[i] + 3] - 0.98) < 1e-6);
  assert.equal(cores, 16 * 8, 'eight triangles in every mass of leaves');
  for (; i < p.index.length; i += 6) turns.push(p.card[4 * p.index[i] + 3]);
  turns.sort((a, b) => a - b);
  // Evenly spread: at any share that share of the cards is there.
  turns.forEach((v, i) => assert.ok(v >= 0 && v < 0.99 && Math.abs(v - (0.98 * i) / turns.length) < 0.03, `${i}: ${v}`));
  for (let i = 0; i < p.woodCount; i++) assert.equal(p.card[4 * p.index[i] + 3], 1);
});

test('cards are drawn from the outside of the crown inwards', () => {
  const t = types[id.oak];
  const p = buildPlant(t.name, t, 0, DETAIL.MID);
  const outs = [];
  for (let i = p.woodCount; i < p.index.length; i += 6) if (p.cell[p.index[i]] < 32) outs.push(Math.hypot(p.card[4 * p.index[i]], p.card[4 * p.index[i] + 2]));
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(mean(outs.slice(0, outs.length / 3)) > 1.4 * mean(outs.slice((-outs.length / 3) | 0)));
});

test('the picture of a bare stem is as narrow as the stem', () => {
  for (const [name, share] of [['umbrellaPine', 0.4], ['fanPalm', 0.25]]) {
    const t = types[id[name]];
    const p = buildPlant(t.name, t, 0, DETAIL.MID);
    const wide = widthBelow(p, t.height * (t.proxy[0] - 0.1));
    assert.ok(wide >= t.trunkR && wide < share * p.radius, `${name}: ${wide} of ${p.radius}`);
  }
});

test('packed vertices: 40 bytes, true to the plant', () => {
  const t = types[id.oak];
  const p = buildPlant(t.name, t, 0, DETAIL.CLOSE);
  const { attributes: a } = plantGeometry(p);
  const n = p.cell.length;
  assert.equal(Object.values(a).reduce((sum, v) => sum + v.array.byteLength, 0), 40 * n);
  for (let i = 0; i < n; i += 7) {
    assert.ok(Math.abs(a.uv.getX(i) * UV_RANGE - p.uv[2 * i]) < 1e-3 && Math.abs(a.uv.getY(i) * UV_RANGE - p.uv[2 * i + 1]) < 1e-3);
    assert.ok(Math.abs(a.aCard.getY(i) * 8 - (p.card[4 * i + 1] - p.position[3 * i + 1])) < 1e-3);
    assert.equal(a.aMeta.array[4 * i], p.cell[i]);
    assert.equal(a.aMeta.array[4 * i + 1] > 0, !!p.leafy[i]);
    assert.ok(Math.abs(a.aC1.getX(i) ** 2 - Math.min(1, p.c1[4 * i])) < 0.01);
  }
});

test('impostors give a bare stem the lower part of the picture and the crown the rest', () => {
  const row = { radius: 2, mid: 7.5, half: 7.5, split: 9 };
  assert.ok(Math.abs(splitOf(row, 0) - 0.2) < 1e-9);
  assert.ok(splitOf(row, 0.8) < splitOf(row, 0), 'from above the crown reaches lower in the picture');
  assert.equal(splitOf({ ...row, split: 0 }, 0.5), 2 * LOWER - 1, 'without a split the scale is even');
});

test('bark: every layer tiles, has relief and a middle brightness', () => {
  const res = 64;
  const job = barkJob(res);
  let r = job.next();
  while (!r.done) r = job.next();
  const { value } = r;
  assert.equal(value.length, 4 * res * res * BARKS.length);
  BARKS.forEach((name, l) => {
    const at = (i, j, c) => value[4 * (l * res * res + i + j * res) + c];
    let mean = 0; let relief = 0; let seam = 0; let inner = 0;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        mean += at(i, j, 0) / 255 / res / res;
        relief += (Math.abs(at(i, j, 2) - 128) + Math.abs(at(i, j, 3) - 128)) / res / res;
        const step = Math.abs(at(i, j, 0) - at((i + 1) % res, j, 0));
        if (i === res - 1) seam += step / res;
        else inner = Math.max(inner, step);
      }
    }
    assert.ok(mean > 0.2 && mean < 0.6, `${name}: ${mean}`);
    assert.ok(relief > 2, `${name}: relief ${relief}`);
    assert.ok(seam <= inner, `${name}: seam ${seam}, steps within ${inner}`);
  });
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
  assert.ok(CELLS.length <= 32, 'the cell shares a byte with the layer of the bark');
  for (const l of levels) assert.equal(l.normal.length, 2 * l.width * l.height);
  assert.equal(leafAtlas(16, false)[0].normal, null);
  for (const [name, cell] of Object.entries(CELL)) {
    const c = cover(0, cell);
    if (name.startsWith('bark') || name === 'blade' || name === 'pad') for (let l = 0; l < levels.length; l++) assert.equal(cover(l, cell), 1, name);
    else assert.ok(c > (name === 'litter' ? 0.03 : 0.12) && c < 0.92, `${name}: ${c}`);
    assert.ok(cover(2, cell) > c - 0.06, `${name} thins out: ${c} → ${cover(2, cell)}`);
  }
});

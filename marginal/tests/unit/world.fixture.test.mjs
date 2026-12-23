/** The committed fixture: reproducible, valid, and the validator notices damage. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FIXTURE, loadFromDisk, fetchBytes, fetchJson } from '../lib/node-world.mjs';
import { validateWorld } from '../lib/validate-world.mjs';
import { buildFixture, writeFixture } from '../../tools/fixture/generate.mjs';
import { encodePng } from '../../tools/fixture/png-encode.mjs';
import { decodePng, loadWorld } from '../../src/world/data/index.js';

const ENUMS = 'surface buildingKind roofType palette style treeSpecies propType barrierType markType deckKind deckEnd parkingKind roadClass control signalKind pathKind zoneKind landmarkKind facilityKind anchorKind meetType edgeFlag nodeFlag bldFlag crossingFlag busStopFlag'.split(' ');

test('classes.json: 26 enumerations in order, ids equal indices, unique names', () => {
  const text = readFileSync(new URL('../../tools/pipeline/overrides/classes.json', import.meta.url), 'utf8');
  const classes = JSON.parse(text);
  assert.equal(ENUMS.length, 26);
  assert.deepEqual(Object.keys(classes), ENUMS);
  for (const [name, list] of Object.entries(classes)) {
    assert.ok(list.length > 0);
    list.forEach((e, i) => assert.equal(e.id, i, name));
    assert.equal(new Set(list.map((e) => e.name)).size, list.length, name);
    const keys = Object.keys(list[0]).join();
    for (const e of list) assert.equal(Object.keys(e).join(), keys, `${name}.${e.name} has the columns of its table`);
  }
  const manifest = JSON.parse(readFileSync(join(FIXTURE, 'manifest.json'), 'utf8'));
  assert.equal(JSON.stringify(manifest.classes), JSON.stringify(classes), 'embedded verbatim');
});

test('the generator is deterministic and reproduces the committed files byte for byte', () => {
  const a = buildFixture();
  const b = buildFixture();
  const listed = readdirSync(FIXTURE, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
  assert.equal(a.size, listed);
  for (const [path, data] of a) {
    assert.ok(data.equals(b.get(path)), path);
    assert.ok(data.equals(readFileSync(join(FIXTURE, path))), path + ' differs from the committed file; run tools/fixture/generate.mjs');
  }
});

test('the generator refuses to replace a directory that is not a fixture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'marginal-world-'));
  try {
    writeFileSync(join(dir, 'precious.txt'), 'x');
    assert.throws(() => writeFixture(dir), /holds no fixture/);
    assert.equal(readdirSync(dir).length, 1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the validator passes on the fixture and names what it skipped', () => {
  const r = validateWorld(FIXTURE);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.skipped.map((s) => s.rule), [
    '13.2 bounds are multiples of tileSize', '13.6 at least 170 roundabout rings',
    '13.7 every anchor of GAME_DESIGN.md section 9 is present', '13.7 no meet anchor on a garden or inside a footprint',
  ]);
});

/** Validate a damaged copy. The build hash is renewed, so only the damage itself can be reported. */
function damaged(change) {
  const dir = mkdtempSync(join(tmpdir(), 'marginal-world-'));
  try {
    cpSync(FIXTURE, dir, { recursive: true });
    const edit = (path, f) => {
      const j = JSON.parse(readFileSync(join(dir, path), 'utf8'));
      f(j);
      writeFileSync(join(dir, path), JSON.stringify(j));
    };
    change({ dir, edit });
    const sha = (b) => createHash('sha256').update(b).digest('hex');
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(dir.length + 1)).filter((p) => p !== 'manifest.json').sort();
    const build = sha(files.map((p) => `${p}\n${sha(readFileSync(join(dir, p)))}\n`).join('')).slice(0, 16);
    edit('manifest.json', (m) => { m.build = build; });
    const r = validateWorld(dir);
    assert.equal(r.ok, false);
    return [...new Set(r.errors.map((e) => e.rule))];
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const png = await decodePng(readFileSync(join(FIXTURE, 'terrain/height.png')));

test('damage: one land node pushed below the sea', () => {
  const rules = damaged(({ dir }) => {
    const data = png.data.slice();
    const p = 3 * (100 + 20 * png.width);
    [data[p], data[p + 1]] = [18, 229];
    writeFileSync(join(dir, 'terrain/height.png'), encodePng(png.width, png.height, 3, data));
  });
  assert.deepEqual(rules, ['13.3 height']);
});

test('damage: a building footprint stored clockwise', () => {
  const rules = damaged(({ edit }) => edit('tiles/t_1_0.json', (t) => {
    const [x, z, , d, w] = t.bld.xz.slice(0, 5);
    t.bld.xz.splice(0, 8, x, z, w, 0, 0, d, -w, 0);
  }));
  assert.deepEqual(rules, ['13.4 rings']);
});

test('damage: a mark on an edge that does not exist', () => {
  assert.deepEqual(damaged(({ edit }) => edit('tiles/t_0_1.json', (t) => { t.marks.edge[t.marks.q[0] - 1] = 25; })), ['13.8 references']);
});

test('damage: other kinds are caught by their own rule', () => {
  for (const [rule, change] of [
    ['13.1 files', ({ dir }) => writeFileSync(join(dir, 'notes.txt'), 'x')],
    ['2.3 json', ({ dir }) => writeFileSync(join(dir, 'chart.json'), readFileSync(join(dir, 'chart.json'), 'utf8') + '\n')],
    ['13.4 quadrants', ({ edit }) => edit('tiles/t_0_0.json', (t) => { t.trees.q[0]--; t.trees.q[1]++; })],
    ['13.4 lengths', ({ edit }) => edit('tiles/t_0_0.json', (t) => t.bld.base.pop())],
    ['13.4 columns', ({ edit }) => edit('tiles/t_0_0.json', (t) => { t.trees.scale[0] = 1.5; })],
    ['13.5 party', ({ edit }) => edit('tiles/t_1_0.json', (t) => { t.bld.party[0] = 1; })],
    ['13.6 ctl', ({ edit }) => edit('roads.json', (r) => { r.edges.ctlF[0] = 0; })],
    ['13.6 turns', ({ edit }) => edit('roads.json', (r) => { r.turns = [18, 0]; })],
    ['13.6 signals', ({ edit }) => edit('roads.json', (r) => { r.signals.de[0] = 12; })],
    ['13.7 anchors', ({ edit }) => edit('places.json', (p) => { p.anchors.zone[0] = 2; })],
    ['13.2 counts', ({ edit }) => edit('manifest.json', (m) => { m.max.quad.bld--; })],
    ['13.5 decks', ({ edit }) => edit('tiles/t_1_0.json', (t) => { t.decks.y[0] += 5; })],
  ]) assert.ok(damaged(change).includes(rule), rule);
  // A stale build id is itself an error.
  const dir = mkdtempSync(join(tmpdir(), 'marginal-world-'));
  cpSync(FIXTURE, dir, { recursive: true });
  writeFileSync(join(dir, 'roads.json'), readFileSync(join(dir, 'roads.json'), 'utf8').replace('Alto', 'Alta'));
  assert.ok(validateWorld(dir).errors.some((e) => e.rule === '13.2 build'));
  rmSync(dir, { recursive: true });
});

test('end to end: boot files only at first, the rest on demand', async () => {
  const seen = [];
  const note = (f) => (p) => { seen.push(p.slice(FIXTURE.length)); return f(p); };
  const w = await loadWorld({ baseUrl: FIXTURE, fetchJson: note(fetchJson), fetchBytes: note(fetchBytes) });
  assert.deepEqual(seen.sort(), ['manifest.json', 'places.json', 'roads.json', 'terrain/height.png']);
  seen.length = 0;
  await w.loadTile(1, 1);
  assert.deepEqual(seen, [], 'no request for a tile without a file');
  await Promise.all([w.loadTile(0, 0), w.loadPaths(), w.loadChart(), w.loadBackdrop(), w.loadFarChunk(0, 0), w.loadChart(), w.loadPaths()]);
  assert.deepEqual(seen.sort(), ['chart.json', 'far/f_0_0.json', 'paths.json', 'terrain/backdrop.png', 'tiles/t_0_0.json']);
  await assert.rejects(loadWorld({ baseUrl: FIXTURE, fetchBytes, fetchJson: async (p) => ({ ...(await fetchJson(p)), format: 2 }) }), /format 2/);
  await assert.rejects(loadWorld({ baseUrl: FIXTURE }), /fetchJson/);
  assert.ok((await loadFromDisk()).roads.edges.count > 0);
});

test('src/world/data imports nothing but its own files', () => {
  const dir = new URL('../../src/world/data/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) assert.match(spec, /^\.\/[a-z]+\.js$/, f);
  }
});

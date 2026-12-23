/** The committed fixture: reproducible, valid, and the validator notices damage. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURE, loadFromDisk, fetchBytes, fetchJson } from '../lib/node-world.mjs';
import { validateWorld } from '../lib/validate-world.mjs';
import { buildFixture, writeFixture } from '../../tools/fixture/generate.mjs';
import { encodePng } from '../../tools/fixture/png-encode.mjs';
import { decodePng, loadWorld } from '../../src/world/data/index.js';

/** Parent of the temporary copies. */
const OUT = fileURLToPath(new URL('../out/world/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const temporary = () => mkdtempSync(join(OUT, 'copy-'));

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

test('the generator is deterministic and reproduces the committed files', async () => {
  const a = buildFixture();
  const b = buildFixture();
  const listed = readdirSync(FIXTURE, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
  assert.equal(a.size, listed);
  for (const [path, data] of a) {
    assert.ok(data.equals(b.get(path)), path);
    const committed = readFileSync(join(FIXTURE, path));
    const stale = path + ' differs from the committed file; run tools/fixture/generate.mjs';
    if (path.endsWith('.png')) {
      // Pixels, not bytes: the deflate stream depends on the zlib that comes with Node.
      const [x, y] = [await decodePng(data), await decodePng(committed)];
      assert.deepEqual([x.width, x.height, x.channels], [y.width, y.height, y.channels], stale);
      assert.ok(Buffer.from(x.data).equals(Buffer.from(y.data)), stale);
    } else if (path === 'manifest.json') {
      // `build` hashes the PNG bytes.
      const [x, y] = [data, committed].map((bytes) => ({ ...JSON.parse(bytes), build: '' }));
      assert.equal(JSON.stringify(x), JSON.stringify(y), stale);
    } else {
      assert.ok(data.equals(committed), stale);
    }
  }
});

test('the generator refuses to replace a directory that is not a fixture', () => {
  const dir = temporary();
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
    '13.6 at least 170 roundabout rings',
    '13.7 every anchor of GAME_DESIGN.md section 9 is present', '13.7 no meet anchor on a garden',
  ]);
});

/** Validate a damaged copy. The build hash is renewed, so only the damage itself can be reported. */
function damaged(change, opts) {
  return [...new Set(inspect(change, opts).errors.map((e) => e.rule))];
}
/** The whole result for a changed copy; `check(dir)` replaces the validator. */
function inspect(change, opts, check = (dir) => validateWorld(dir, opts)) {
  const dir = temporary();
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
    return check(dir);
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
  const dir = temporary();
  cpSync(FIXTURE, dir, { recursive: true });
  writeFileSync(join(dir, 'roads.json'), readFileSync(join(dir, 'roads.json'), 'utf8').replace('Alto', 'Alta'));
  assert.ok(validateWorld(dir).errors.some((e) => e.rule === '13.2 build'));
  rmSync(dir, { recursive: true });
});

/** Move an anchor of places.json (`y` null: none) and set its zone to match. */
const moveAnchor = (name, x, z, y = null) => ({ edit }) => edit('places.json', ({ anchors: a, zones }) => {
  const i = a.id.indexOf(name);
  [a.xz[2 * i], a.xz[2 * i + 1]] = [Math.round(10 * x), Math.round(10 * z)];
  a.zone[i] = zones.name.indexOf(world.zoneAt(x, z));
  const own = new Map(Array.from({ length: a.y.length / 2 }, (_, k) => [a.y[2 * k], a.y[2 * k + 1]]));
  own.delete(i);
  if (y !== null) own.set(i, Math.round(10 * y));
  a.y = [...own].sort((p, q) => p[0] - q[0]).flat();
});
const world = await loadFromDisk();

test('spawn, respawn and meet anchors: under a canopy yes, inside a solid building no', () => {
  for (const name of ['meet.station', 'spawn.default', 'respawn.police']) {
    assert.deepEqual(damaged(moveAnchor(name, 449, -314)), [], `${name} under the canopy`);
    const inside = inspect(moveAnchor(name, 395, -321)).errors;
    assert.deepEqual(inside.map((e) => `${e.rule}: ${e.message}`), [`13.7 anchors: ${name} lies inside a solid building`]);
  }
  assert.deepEqual(damaged(moveAnchor('activity.bridge', 395, -321)), [], 'no rule for the other kinds');
});

const PYTHON = fileURLToPath(new URL('../../.venv/bin/python', import.meta.url));

test('the pipeline validator agrees on canopies and solid buildings', { skip: !existsSync(PYTHON) && 'no .venv' }, () => {
  const python = (change) => inspect(change, {}, (dir) => {
    const r = spawnSync(PYTHON, ['-m', 'tools.pipeline.common.validate', dir], { cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8' });
    return { status: r.status, errors: r.stdout.split('\n').filter((l) => l.startsWith('ERROR')) };
  });
  assert.deepEqual(python(moveAnchor('spawn.default', 449, -314)), { status: 0, errors: [] });
  for (const name of ['meet.station', 'spawn.default', 'respawn.police']) {
    const r = python(moveAnchor(name, 395, -321));
    assert.equal(r.status, 1);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], new RegExp(name.replace('.', '\\.') + ' stands inside a solid building'));
  }
});

test('spawn, respawn and meet anchors need 2 m of clear ground', () => {
  const errors = (...at) => inspect(moveAnchor(...at)).errors;
  for (const [what, x, near, clear] of [
    ['prop \\d+ \\(lamp\\)', -10, 154.5, 153.7],
    ['tree \\d+ \\(plane\\)', -25, 154.5, 153.6],
    ['prop \\d+ \\(busShelter\\)', -38, 168, 168.3],
    ['parking slot \\d+ \\(kerb\\)', 44.1, -204.2, -205],
    ['barrier \\d+ \\(hedge\\)', -20, 58, 57.5],
    ['building \\d+', 155, -406.2, -405.8],
  ]) {
    const found = errors('spawn.default', x, near);
    assert.equal(found.length, 1, what);
    assert.equal(found[0].rule, '13.7 clear ground');
    assert.match(found[0].message, new RegExp(`^spawn\\.default: ${what} stands `));
    assert.deepEqual(errors('spawn.default', x, clear), [], `${what}: far enough`);
  }
  // Things on the bridge are not in the way of someone in the street below, nor the reverse.
  assert.deepEqual(errors('spawn.default', 300, -253.4), []);
  assert.equal(errors('spawn.default', 300, -252.5, 19.5).length, 2, 'the lamp and the parking slot on the deck');
  // Other kinds of anchor may stand next to anything.
  assert.deepEqual(damaged(moveAnchor('venue.kiosk', 432, -325)), []);
});

/** The same object with its first two keys exchanged. */
const swapped = (o) => {
  const [a, b, ...rest] = Object.entries(o);
  return Object.fromEntries([b, a, ...rest]);
};

test('damage: keys out of the documented order, in every file and section', () => {
  const cases = [
    ...['roads', 'paths', 'places', 'chart', 'tiles/t_0_0', 'far/f_0_0', 'manifest'].map((f) => [f + '.json', []]),
    ...['nodes', 'edges', 'controls', 'signals', 'crossings', 'busStops', 'rail'].map((s) => ['roads.json', [s]]), ['roads.json', ['rail', 'stations']],
    ['paths.json', ['edges']], ...['zones', 'landmarks', 'facilities', 'anchors'].map((s) => ['places.json', [s]]),
    ...['land', 'beach', 'depth'].map((s) => ['chart.json', [s]]),
    ...['surf', 'kerbs', 'marks', 'bld', 'trees', 'props', 'barriers', 'parking', 'decks', 'rail'].map((s) => ['tiles/t_1_0.json', [s]]),
    ...['source', 'projection', 'world', 'grid', 'terrain', 'constants', 'counts', 'max', 'classes'].map((s) => ['manifest.json', [s]]),
    ['manifest.json', ['terrain', 'backdrop']], ['manifest.json', ['max', 'quad']], ['manifest.json', ['classes', 'roadClass', 3]],
  ];
  for (const [file, path] of cases) {
    const r = inspect(({ dir }) => {
      const at = join(dir, file);
      const whole = { j: JSON.parse(readFileSync(at, 'utf8')) };
      const keys = ['j', ...path];
      const parent = keys.slice(0, -1).reduce((o, k) => o[k], whole);
      parent[keys.at(-1)] = swapped(parent[keys.at(-1)]);
      writeFileSync(at, JSON.stringify(whole.j));
    });
    assert.deepEqual([...new Set(r.errors.map((e) => `${e.rule} ${e.file}`))], ['2.3 json ' + file], `${file} ${path.join('.')}`);
  }
});

test('an unknown key is no error', () => {
  assert.deepEqual(inspect(({ edit }) => edit('chart.json', (c) => { c.land.note = 1; })).errors, []);
});

test('the real world is the one named costa-do-sol; partial worlds skip what they have nothing of', () => {
  const rename = (name) => ({ edit }) => edit('manifest.json', (m) => { m.name = name; });
  assert.equal(inspect(rename('synthetic')).ok, true);
  const real = inspect(rename('costa-do-sol'));
  assert.deepEqual([...new Set(real.errors.map((e) => e.rule))].sort(), ['13.6 roundabouts', '13.7 anchors']);
  assert.deepEqual(real.skipped, []);
  // Without roads and anchors neither the ring count nor the anchor list applies.
  const partial = inspect(({ edit }) => {
    rename('costa-do-sol')({ edit });
    edit('roads.json', (r) => {
      const empty = (o) => { for (const [k, v] of Object.entries(o)) if (Array.isArray(v)) o[k] = []; else if (typeof v === 'object') empty(v); };
      empty(r);
      r.names = [''];
    });
    edit('places.json', (p) => { for (const k of Object.keys(p.anchors)) p.anchors[k] = []; });
  }, { all: true });
  assert.deepEqual(partial.errors.filter((e) => /roundabout rings|is missing|road node|no edge -1/.test(e.message)), []);
  assert.deepEqual(partial.skipped.map((s) => s.rule), [
    '13.6 at least 170 roundabout rings', '13.7 every anchor of GAME_DESIGN.md section 9 is present', '13.5, 13.8 edges and nodes of road decks',
  ]);
});

test('the size of the world must be a multiple of tileSize, its bounds need not', () => {
  const r = inspect(({ edit }) => edit('manifest.json', (m) => { m.world.xMax += 100; }));
  assert.ok(r.errors.some((e) => /width and depth/.test(e.message)));
});

test('20 errors per rule are listed, all of them when asked', () => {
  const change = ({ edit }) => ['0_0', '1_0', '0_1'].forEach((k) => edit(`tiles/t_${k}.json`, (t) => { t.marks.edge = t.marks.edge.map(() => 99); }));
  const some = inspect(change);
  const all = inspect(change, { all: true });
  assert.equal(some.errors.filter((e) => e.rule === '13.8 references').length, 20);
  assert.ok(all.errors.length > 20);
  assert.equal(all.errors.length, some.stats.errorCount);
});

test('a bridge cut inside its abutment metres: both pieces are exempt there, and held to the terrain', () => {
  // The fixture's road deck with its west end moved to `x`, so that the quadrant line x = 350 cuts
  // it `350 - x` metres from the end; edge 12 starts 5 m in. The bank there is flattened to match.
  const cut = (west, spoil = () => {}) => inspect(({ edit, dir }) => {
    const y = 185;
    const [x0, x1, x2] = [10 * west, 3500, 3900];
    const { data, width, height } = png;
    const d = data.slice();
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const [x, z] = [-400 + 5 * i, -600 + 5 * j];
        if (x < west - 5 || x > 395 || Math.abs(z + 250) > 10) continue;
        const v = Math.round((x > 355 && x < 385 ? 12 : y / 10) * 50 + 5000);
        [d[3 * (i + j * width)], d[3 * (i + j * width) + 1]] = [v >> 8, v & 255];
      }
    }
    writeFileSync(join(dir, 'terrain/height.png'), encodePng(width, height, 3, d));
    edit('roads.json', (r) => {
      r.nodes.xz[16] = x0 + 50;                      // nodes 8 and 9, the ends of edge 12
      r.nodes.xz[18] = x2 - 50;
      assert.deepEqual(r.edges.yEdge, [12]);
      r.edges.y = [y, 0];
    });
    edit('tiles/t_1_0.json', (t) => {
      const s = t.decks;
      s.q = [0, 0, 1, 1];                            // z = -250 lies in the southern quadrants
      Object.assign(s, {
        kind: [0, 0], width: [90, 90], ends: [1, 4], edge: [12, 12], n: [2, 2],
        xz: [x0 - 1000, 3500, x1 - x0, 0, x1 - 1000, 3500, x2 - x1, 0], y: [y, 0, y, 0],
      });
      spoil(t);
    });
  }, { all: true }).errors.filter((e) => /^deck \d/.test(e.message)).map((e) => `${e.rule} ${e.message}`);
  for (const west of [346, 347, 348, 344]) assert.deepEqual(cut(west), [], 'cut ' + (350 - west) + ' m in');
  // Off the terrain inside those metres, on the piece without the abutment.
  assert.ok(cut(347, (t) => { t.decks.y = [185, 0, 188, -3]; }).some((m) => m.startsWith('13.5 decks deck 1') && /off the terrain/.test(m)));
  // Off its edge where it has to follow it.
  assert.ok(cut(347, (t) => { t.decks.xz[7] = 10; }).some((m) => m.startsWith('13.8 geometry deck 1')));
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

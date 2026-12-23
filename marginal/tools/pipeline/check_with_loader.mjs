/**
 * Reads an assembled data root with the game's own loader and with the independent
 * validator of the test library:
 *
 *   node tools/pipeline/check_with_loader.mjs <data root>
 *
 * Every tile, far chunk, the pedestrian graph, chart and backdrop are loaded; decoded
 * record counts are compared with manifest.counts; the kerb, deck and mark builders and
 * `surfaceAt` run on every tile. Prints one line per part and exits 1 on a problem, 2
 * when the loader does not exist.
 *
 * Rules of the validator that only the complete real world can meet (170 roundabout rings,
 * the anchor list of GAME_DESIGN.md) count as problems only when manifest.name is
 * "costa-do-sol" and the root has road edges or anchors at all: a partial run without
 * them is noted, not failed, as common/validate.py does. Without road edges the same
 * holds for the edge that a road deck should name and for its cuts at road nodes.
 */
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = (path) => new URL('../../' + path, import.meta.url);
const RINGS = (e) => e.rule === '13.6 roundabouts' && / roundabout rings$/.test(e.message);
const DECKS = (e) => (e.rule === '13.8 references' && /^deck \d+: no edge -1$/.test(e.message))
  || (e.rule === '13.5 decks' && /is on no quadrant line or road node$/.test(e.message));
const ANCHORS = (e) => e.rule === '13.7 anchors' && /^anchor `.*` is missing$/.test(e.message);

/**
 * @param {string} root data root
 * @returns {Promise<{ problems: string[], notes: string[] }>}
 */
export async function checkWithLoader(root) {
  const base = resolve(root) + '/';
  const problems = [];
  const notes = [];
  const m = JSON.parse(readFileSync(base + 'manifest.json', 'utf8'));
  if (!existsSync(project('src/world/data/index.js'))) return { problems, notes: ['src/world/data does not exist'], absent: true };
  const data = await import(project('src/world/data/index.js'));
  const world = await data.loadWorld({
    baseUrl: base, fetchJson: async (p) => JSON.parse(await readFile(p, 'utf8')), fetchBytes: (p) => readFile(p),
  });
  const got = { tiles: 0, farChunks: 0, farBuildings: 0 };
  const sections = ['surf', 'kerbs', 'marks', 'bld', 'trees', 'props', 'barriers', 'parking', 'decks', 'rail'];
  for (const s of sections) got[s] = 0;
  const finite = (what, a) => { if (a.some((v) => !Number.isFinite(v))) problems.push(`${what}: not finite`); };
  const masses = new Set();
  let samples = 0;
  for (let iz = 0; iz < m.tilesZ; iz++) for (let ix = 0; ix < m.tilesX; ix++) {
    const t = await world.loadTile(ix, iz);
    const has = world.hasTile(ix, iz);
    if (t.empty === has) problems.push(`tile ${ix}_${iz}: empty is ${t.empty}, listed is ${has}`);
    if (!has) continue;
    got.tiles++;
    for (const s of sections) {
      got[s] += t[s].count;
      for (const k of ['xz', 'y', 'heading', 's0', 'eave']) if (t[s][k]) finite(`tile ${ix}_${iz} ${s}.${k}`, t[s][k]);
      if (t[s].qStart && t[s].qStart[4] !== t[s].count) problems.push(`tile ${ix}_${iz} ${s}: qStart`);
    }
    for (const v of t.bld.mass) masses.add(v);
    try {
      for (let q = 0; q < 4; q++) finite(`tile ${ix}_${iz} kerb mesh`, data.buildKerbMesh(t, q, world).positions);
      for (let i = 0; i < t.decks.count; i++) finite(`tile ${ix}_${iz} deck mesh ${i}`, data.buildDeckMesh(t, i, world).positions);
      for (let i = 0; i < t.marks.count; i++) finite(`tile ${ix}_${iz} mark ${i}`, Array.from(data.buildMarkOutline(t, i, world)));
    } catch (e) {
      problems.push(`tile ${ix}_${iz}: a geometry builder throws: ${e.message}`);
    }
    for (let k = 0; k < 25; k++, samples++) {
      const c = world.surfaceAt(t.x0 + 10 + (k % 5) * 0.24 * m.tileSize, t.z0 + 10 + Math.floor(k / 5) * 0.24 * m.tileSize);
      if (!(c >= 0 && c < m.classes.surface.length)) problems.push(`tile ${ix}_${iz}: surfaceAt gives ${c}`);
    }
  }
  got.masses = masses.size;
  for (let cz = 0; cz < m.chunksZ; cz++) for (let cx = 0; cx < m.chunksX; cx++) {
    const f = await world.loadFarChunk(cx, cz);
    if (f.count) got.farChunks++;
    got.farBuildings += f.count;
    finite(`far ${cx}_${cz}`, f.xz);
  }
  const paths = await world.loadPaths();
  const chart = await world.loadChart();
  const back = await world.loadBackdrop();
  Object.assign(got, {
    roadNodes: world.roads.nodes.count, roadEdges: world.roads.edges.count, pathNodes: paths.nodes.count, pathEdges: paths.edges.count,
    zones: world.places.zones.count, landmarks: world.places.landmarks.count, facilities: world.places.facilities.count,
    anchors: world.places.anchors.count,
  });
  for (const k of Object.keys(m.counts)) if (got[k] !== m.counts[k]) problems.push(`counts.${k}: loader finds ${got[k]}, manifest says ${m.counts[k]}`);
  finite('roads.xz', world.roads.edges.xz);
  finite('chart.land', chart.land.xz);
  finite('backdrop', back.height);
  for (const id of world.places.anchors.id) {
    const a = world.anchor(id);
    const zone = world.zoneAt(a.x, a.z);
    if ((zone ?? null) !== a.zone) problems.push(`anchor ${id}: zoneAt says ${zone}, file says ${a.zone}`);
  }
  notes.push(`loader: ${got.tiles} tiles, ${got.bld} buildings, ${got.roadEdges} road edges, ${got.pathEdges} path edges, ${samples} surface samples`);

  if (existsSync(project('tests/lib/validate-world.mjs'))) {
    const { validateWorld } = await import(project('tests/lib/validate-world.mjs'));
    const r = validateWorld(resolve(root));
    const real = m.name === 'costa-do-sol';
    const waive = (e) => (RINGS(e) && !(real && m.counts.roadEdges)) || (DECKS(e) && !m.counts.roadEdges)
      || (ANCHORS(e) && !(real && m.counts.anchors));
    const counted = r.errors.filter((e) => !waive(e));
    const waived = r.errors.length - counted.length;
    // the validator lists at most 20 errors per rule: more than that hides others of the same rule
    const hidden = r.stats.errorCount - r.errors.length;
    for (const e of counted) problems.push(`validate-world [${e.rule}] ${e.file}: ${e.message}`);
    notes.push(`validate-world: ${counted.length} errors, ${r.warnings.length} warnings, ${r.skipped.length} rules skipped`
      + (waived ? `; ${waived} messages of real-world rules not applicable (${real ? 'PARTIAL DATA: no road edges or no anchors' : `world "${m.name}"`})` : '')
      + (hidden ? `; ${hidden} more messages hidden by the limit of 20 per rule` : ''));
  } else notes.push('tests/lib/validate-world.mjs does not exist: not run');
  return { problems, notes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2];
  if (!root || !existsSync(resolve(root) + '/manifest.json')) {
    console.error('usage: node tools/pipeline/check_with_loader.mjs <data root>');
    process.exit(2);
  }
  const { problems, notes, absent } = await checkWithLoader(root);
  for (const n of notes) console.log(n);
  for (const p of problems.slice(0, 50)) console.log('PROBLEM ' + p);
  console.log(problems.length ? `${problems.length} problems` : absent ? 'loader absent' : 'OK');
  process.exit(problems.length ? 1 : absent ? 2 : 0);
}

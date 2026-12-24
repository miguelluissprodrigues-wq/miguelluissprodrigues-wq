/**
 * Script time per tile and system in Node, best of five, for the ten densest tiles: decode, class grid, colliders, buildings, flora.
 * (`streets` and `terrain` need a browser: `stream.cost.mjs`.)   node tests/perf/stream.node.mjs [--tier high] [--n 10]
 */
import { readFile } from 'node:fs/promises';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const root = 'file://' + (process.env.PERF_ROOT || new URL('../../', import.meta.url).pathname).replace(/\/?$/, '/');
const load = (path) => import(new URL(path, root).href);
const tier = arg('tier', 'high'); const n = Number(arg('n', 10)); const passes = Number(arg('passes', 5));
const dir = new URL('data/', root).pathname;
const { loadFromDisk } = await load('tests/lib/node-world.mjs');
const { decodeTile, buildSurfaceGrid, surfaceGridJob } = await load('src/world/data/index.js');
const { rig } = await load('tests/lib/physics-rig.mjs');
const { recordSteps } = await load('src/world/buildings/builder.js');
const { Writer } = await load('src/world/buildings/writer.js');
const { palettes } = await load('src/world/buildings/palette.js');
const { placeFinder } = await load('src/world/buildings/character.js');
const { softClasses } = await load('src/world/buildings/furnish.js');
const { insideOuter, massIndex } = await load('src/world/buildings/footprint.js');
const { quadRect } = await load('src/world/stream.js');
const { createScatter, occupancyJob } = await load('src/world/flora/scatter.js');
const names = await readFile(new URL('src/world/flora/index.js', root), 'utf8');
const from = /import \{[^}]*plantTypes[^}]*\} from '([^']+)'/.exec(names)[1];
const { plantTypes } = await load('src/world/flora/' + from);

const world = await loadFromDisk(dir);
await world.loadPaths();
const all = [];
for (const key of world.tileSet) {
  const [ix, iz] = key.split('_').map(Number);
  const text = await readFile(`${dir}tiles/t_${key}.json`, 'utf8');
  const t = decodeTile(JSON.parse(text), ix, iz, world);
  all.push({ key, ix, iz, text, bld: t.bld.count, weight: t.bld.xz.length / 2 + t.surf.count * 8 + t.kerbs.count * 6 + t.barriers.count * 4 + t.props.count * 4 + t.trees.count });
}
all.sort((a, b) => b.weight - a.weight);
const list = all.slice(0, n);
const run = (gen) => { let r; do r = gen.next(); while (!r.done); return r.value; };
const best = (fn, reset = () => {}) => { let m = Infinity; for (let i = 0; i < passes; i++) { reset(); const t = performance.now(); fn(); m = Math.min(m, performance.now() - t); } return m; };
const low = tier === 'low'; const high = tier === 'high' || tier === 'ultra';
const NEAR = { overhang: true, trim: !low, steps: low ? 1 : 2, balconies: high, chimneys: low ? 1 : 2, clutter: !low, posts: true, sheds: low ? 1 : 2, apron: low ? 1 : 2, things: !low };
const MID = { overhang: !low, trim: false, balconies: false, chimneys: low ? 0 : 1, clutter: false, posts: false, sheds: low ? 0 : 1, apron: 0, things: false };
const flag = world.ids.bldFlag;
const site = {
  world, palettes: palettes(world), skip: (1 << flag.landmark) | (1 << flag.venue),
  street: (x, z) => { const h = {}; return world.roads.nearestEdge(x, z, { maxDist: 80 }, h) ? h : null; }, placesNear: placeFinder(world), soft: softClasses(world),
  other: () => NaN,
};
const plants = plantTypes(world.classes.treeSpecies);
const scatter = createScatter(world, plants, 12345);
const phys = await rig({ given: world, at: [0, 0], lod0: 1, lod1: 1 });
console.log(`Node ${process.version}, ${tier}, best of ${passes}, ms a tile`);
console.log(['tile', 'houses', 'decode', 'grid', 'colliders', 'houses LOD1', 'houses LOD0', 'flora LOD1', 'flora LOD0'].map((s) => s.padStart(12)).join(''));
const totals = [];
for (const t of list) {
  const data = await world.loadTile(t.ix, t.iz);
  world.retainTile(t.ix, t.iz);
  const x0 = world.bounds.xMin + t.ix * world.tileSize; const z0 = world.bounds.zMin + t.iz * world.tileSize;
  const tile = { ix: t.ix, iz: t.iz, x0, z0, x1: x0 + world.tileSize, z1: z0 + world.tileSize, data };
  const out = [best(() => decodeTile(JSON.parse(t.text), t.ix, t.iz, world)), best(() => run(surfaceGridJob(data, world)))];
  world.surfaceGrid(t.ix, t.iz);
  const masses = massIndex(data.bld);
  const here = { ...site, eaveAt: (mass, x, z, self) => { let e = NaN; for (const j of masses.get(mass) || []) if (j !== self && insideOuter(data, j, x, z)) e = Number.isNaN(e) ? data.bld.eave[j] : Math.max(e, data.bld.eave[j]); return e; } };
  here.eaveAt = (mass, x, z, self) => { let e = NaN; for (const j of masses.get(mass) || []) if (j !== self && insideOuter(data.bld, j, x, z)) e = Number.isNaN(e) ? data.bld.eave[j] : Math.max(e, data.bld.eave[j]); return e; };
  const houses = (detail, shadow) => { const o = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: shadow ? new Writer('shadow') : null, bars: shadow ? new Writer('solid') : null }; for (let i = 0; i < data.bld.count; i++) run(recordSteps(o, here, data.bld, i, detail)); };
  // colliders: the real system through the real scheduler, all four quadrants
  let coll = Infinity;
  for (let i = 0; i < passes; i++) {
    await phys.go(-6400, -6900);
    const { scheduler } = phys.ctx; const slice = scheduler._slice; let ms = 0;
    scheduler._slice = function s(job) { const a = performance.now(); slice.call(this, job); if (job.label === 'physics.quad') ms += performance.now() - a; };
    await phys.go(x0 + 250, z0 + 250);
    scheduler._slice = slice;
    coll = Math.min(coll, ms);
  }
  out.push(coll, best(() => houses(MID, false)), best(() => houses(NEAR, !low)));
  let grid;
  const rects = [0, 1, 2, 3].map((q) => quadRect(tile, q));
  out.push(best(() => { grid = run(occupancyJob(world, data)); rects.forEach((r, q) => { scatter.placed(data, q, r); scatter.canopy(grid, r, low ? 0.5 : 1); }); }));
  out.push(best(() => rects.forEach((r) => run(scatter.wild(grid, r, low ? 0.5 : 1)))));
  world.releaseTile(t.ix, t.iz);
  totals.push(out);
  console.log([t.key, t.bld, ...out.map((v) => v.toFixed(1))].map((s) => String(s).padStart(12)).join(''));
}
console.log(['mean', '', ...totals[0].map((_, i) => (totals.reduce((s, r) => s + r[i], 0) / totals.length).toFixed(1))].map((s) => String(s).padStart(12)).join(''));

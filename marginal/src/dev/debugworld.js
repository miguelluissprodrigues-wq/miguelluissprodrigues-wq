/**
 * debugworld: flat-shaded view of everything in the world data, for checking it (DESIGN 6).
 * Off once the real renderers exist. Documentation: docs/systems/debugworld.md.
 *
 * Public API: `show(name, on)`, `names`, `check()`, `count()`; the same as debug commands
 * `debugworld.show|list|check|count|far`.
 * Events consumed: tile:enter, quad:lod, tile:exit, game:ready, quality:change. Emits none.
 * Tier knobs: `KNOBS` below, plus core's `terrainStep1`, `terrainStepFar` and ring radii.
 */
import { Group, Mesh } from 'three';
import { buildBuilding, massIndex, paletteColours } from './debugworld/buildings.js';
import { FarField, patchGeometry } from './debugworld/far.js';
import { SurfacePainter, allSea, patchArrays, patchSize, writePatch } from './debugworld/ground.js';
import { Overlays } from './debugworld/overlays.js';
import { InstancePool } from './debugworld/pool.js';
import { rectDistance } from '../world/stream.js';
import { TREE_FORMS, propInstances, propShape, treeInstances, treeShape } from './debugworld/shapes.js';
import { buildDecals, buildSolids } from './debugworld/streetwork.js';
import { Writer, pacer } from './debugworld/writer.js';

/** quadTexels: colour texture of an LOD0 quadrant; tileTexels: of an LOD1 tile; roofs1: pitched roofs at LOD1. */
const KNOBS = {
  low: { quadTexels: 1024, tileTexels: 512, roofs1: false },
  medium: { quadTexels: 1024, tileTexels: 512, roofs1: true },
  high: { quadTexels: 1024, tileTexels: 512, roofs1: true },
  ultra: { quadTexels: 1024, tileTexels: 512, roofs1: true },
};
const SKIRT0 = 6;                                   // A.2
const SKIRT1 = 12;
const LAYERS = ['terrain', 'far', 'sea', 'buildings', 'solids', 'marks', 'trees', 'props'];
const OVERLAYS = ['roads', 'paths', 'places', 'tiles'];

export default function create(ctx) {
  const root = new Group();
  root.name = 'debugworld';
  const layers = {};
  const records = new Map();                        // tile key → record
  const pools = { trees: new Map(), treesFar: new Map(), props: new Map() };
  let materials = {};
  let palette = null;
  let far = null;
  let overlays = null;
  let knobs = null;
  let painters = null;
  let surfaceMode = 'polygons';
  let disposed = false;

  // --- meshes ----------------------------------------------------------------------------

  /** Storeys as darker window bands, from the `aLevel` vertex attribute. */
  function facade(material) {
    return ctx.gfx.extendMaterial(material, {
      key: 'debugworld.facade',
      vertexHead: 'attribute float aLevel; varying float vLevel;',
      vertexTransform: 'vLevel = aLevel;',
      fragmentHead: 'varying float vLevel;',
      fragmentColor: `
  if (vLevel > 0.0) {
    float band = fract(vLevel);
    float soft = fwidth(vLevel);
    float shown = smoothstep(0.6, 0.2, soft);
    diffuseColor.rgb *= 1.0 - 0.22 * shown * smoothstep(0.3 - soft, 0.3 + soft, band) * (1.0 - smoothstep(0.78 - soft, 0.78 + soft, band));
  }`,
    });
  }

  /** Instanced shapes: vertices with `aLevel` 1 (tree trunks) ignore the instance colour. */
  function ownColour(material) {
    return ctx.gfx.extendMaterial(material, {
      key: 'debugworld.shape', vertexHead: 'attribute float aLevel;', vertexTransform: 'if (aLevel > 0.5) vColor.rgb = color.rgb;',
    });
  }

  function lit(params) {
    return ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ roughness: 0.9, ...params }));
  }

  function mesh(geometry, material, layer, { cast = false, order = 0, name = '' } = {}) {
    if (!geometry) return null;
    const m = new Mesh(geometry, material);
    m.name = name;
    m.castShadow = cast;
    m.receiveShadow = true;
    m.renderOrder = order;
    m.visible = false;                              // shown by the swap
    layers[layer].add(m);
    return m;
  }

  function drop(m) {
    if (!m) return;
    m.removeFromParent();
    m.geometry.dispose();
    if (m.userData.ownMaterial) {
      ctx.gfx.untrack(m.userData.ownMaterial);
      m.material.map.dispose();
      m.material.dispose();
    }
  }

  function groundMesh(out, texture, name) {
    const material = lit({ map: texture, roughness: 0.95 });
    const m = mesh(patchGeometry(out), material, 'terrain', { order: ctx.gfx.layers.TERRAIN, name });
    m.userData.ownMaterial = 'debugworld.ground.' + name;
    ctx.gfx.track(m.userData.ownMaterial, (texture.image.width * texture.image.height * 16) / 3);
    return m;
  }

  /** Give a tile-wide mesh its index ranges per quadrant, so that quadrants can be left out. */
  function byQuadrant(m, starts) {
    if (!m) return;
    m.userData.full = m.geometry.index.array.slice();
    m.userData.starts = starts;
  }

  /** Draw only the quadrants of the bit mask. */
  function keepQuadrants(m, mask) {
    if (!m) return;
    const { full, starts } = m.userData;
    const { index } = m.geometry;
    let n = 0;
    for (let q = 0; q < 4; q++) {
      if (!(mask & (1 << q))) continue;
      index.array.set(full.subarray(starts[q], starts[q + 1]), n);
      n += starts[q + 1] - starts[q];
    }
    m.geometry.setDrawRange(0, n);
    index.needsUpdate = true;
    m.visible = n > 0;
  }

  // --- jobs ------------------------------------------------------------------------------

  /** LOD1 of a whole tile, then the hand-over from the far field in one go (S5). */
  function* tileJob(rec) {
    const { world } = ctx;
    const { tile } = rec;
    const { data } = tile;
    const due = pacer();
    const parts = { terrain: null, buildings: null, trees: [] };
    const ts = world.tileSize;
    const sea = allSea(world, tile.x0, tile.z0, ts);
    let ground = null;
    if (!sea) {
      const half = ts / 2;
      const step = ctx.config.knobs.terrainStep1;
      const one = patchSize(half / step);
      ground = patchArrays({ vertices: 4 * one.vertices, indices: 4 * one.indices });
      const uvOf = (x, z) => [(x - tile.x0) / ts, (z - tile.z0) / ts];
      for (let q = 0; q < 4; q++) {
        const r = ctx.stream.quadRect(tile, q);
        writePatch(ground, world, r.x0, r.z0, half, step, SKIRT1, uvOf);
        if (due()) yield;
      }
      ground.starts = [0, 1, 2, 3, 4].map((q) => q * one.indices);
    }
    const w = new Writer();
    const starts = [0];
    const masses = massIndex(data.bld);
    for (let q = 0; q < 4; q++) {
      for (let i = data.bld.qStart[q]; i < data.bld.qStart[q + 1]; i++) {
        buildBuilding(w, world, data.bld, i, { palette, masses, roofs: knobs.roofs1, detail: false });
        if (due()) yield;
      }
      starts.push(w.indices.length);
    }
    const walls = w.geometry({ level: true });
    yield;
    for (let q = 0; q < 4; q++) parts.trees.push(treeInstances(world, data, q, ctx.rng.value));
    let texture = null;
    if (ground) {
      yield* painters.tile.paint(tile, tile.x0, tile.z0, ts);
      texture = painters.tile.texture();           // nothing yields from here on
      parts.terrain = groundMesh(ground, texture, 'lod1.' + tile.key);
      byQuadrant(parts.terrain, ground.starts);
    }
    parts.buildings = mesh(walls, materials.building, 'buildings', { name: 'lod1.' + tile.key });
    byQuadrant(parts.buildings, starts);
    rec.lod1 = parts;
    ctx.gfx.tileMask.set('terrain', tile.ix, tile.iz, true);
    ctx.gfx.tileMask.set('buildings', tile.ix, tile.iz, true);
    swap(rec);
  }

  /**
   * LOD0 of one quadrant. The scheduler cancels it when the quadrant changes LOD; `turn` tells it
   * from a rebuild at the same LOD (`show('grid')`).
   */
  function* quadJob(rec, q, turn) {
    const { world } = ctx;
    const { tile } = rec;
    const { data } = tile;
    const wanted = () => tile.qlod[q] === 0 && rec.turn[q] === turn;
    const due = pacer();
    if (!wanted()) return;
    const r = ctx.stream.quadRect(tile, q);
    const size = world.tileSize / 2;
    const name = `lod0.${tile.key}.${q}`;

    const w = new Writer();
    const masses = massIndex(data.bld);
    for (let i = data.bld.qStart[q]; i < data.bld.qStart[q + 1]; i++) {
      buildBuilding(w, world, data.bld, i, { palette, masses });
      if (due()) {
        yield;
        if (!wanted()) return;
      }
    }
    const solids = new Writer();
    for (const _ of buildSolids(solids, world, data, q)) {
      yield;
      if (!wanted()) return;
    }
    const decals = new Writer();
    for (const _ of buildDecals(decals, world, data, q)) {
      yield;
      if (!wanted()) return;
    }
    const geometry = [w.geometry({ level: true }), solids.geometry(), decals.geometry()];
    const trees = treeInstances(world, data, q, ctx.rng.value);
    yield;
    if (!wanted()) return;
    const props = propInstances(world, data, q);

    let ground = null;
    let texture = null;
    if (!allSea(world, r.x0, r.z0, size)) {
      // Always the 5 m nodes, on Low too: kerbs, marks and props are draped on that surface.
      ground = patchArrays(patchSize(size / world.gridStep));
      writePatch(ground, world, r.x0, r.z0, size, world.gridStep, SKIRT0, (x, z) => [(x - r.x0) / size, (z - r.z0) / size]);
      yield;
      if (!wanted()) return;
      for (const _ of painters.quad.paint(tile, r.x0, r.z0, size, surfaceMode)) {
        yield;
        if (!wanted()) return;
      }
      texture = painters.quad.texture();           // nothing yields from here on
    }
    dropQuad(rec, q);
    rec.quads[q] = {
      shown: false, trees, props,
      meshes: [
        ground && groundMesh(ground, texture, name),
        mesh(geometry[0], materials.building, 'buildings', { cast: true, name }),
        mesh(geometry[1], materials.solid, 'solids', { cast: true, name }),
        mesh(geometry[2], materials.decal, 'marks', { order: ctx.gfx.layers.DECAL, name }),
      ].filter(Boolean),
    };
    swap(rec);
  }

  // --- swaps -----------------------------------------------------------------------------

  function setPools(kind, key, lists) {
    for (const [name, pool] of pools[kind]) pool.set(key, lists ? lists[name] : null);
  }

  /**
   * Make the scene match what is built: each quadrant shows its LOD0 when that is complete
   * and still wanted, else its LOD1 part. Until the LOD1 of the tile is complete the far
   * field covers the whole tile (the mask has one bit per tile), so finished LOD0
   * quadrants wait for it.
   */
  function swap(rec) {
    if (!rec.lod1) return;
    let mask = 0;
    for (let q = 0; q < 4; q++) {
      const key = rec.tile.key + '.' + q;
      let quad = rec.quads[q];
      if (quad && rec.tile.qlod[q] !== 0) {
        dropQuad(rec, q);
        quad = null;
      }
      if (quad && !quad.shown) {
        quad.shown = true;
        for (const m of quad.meshes) m.visible = true;
        setPools('trees', key, quad.trees);
        setPools('props', key, quad.props);
      }
      setPools('treesFar', key, quad ? null : rec.lod1.trees[q]);
      if (!quad) mask |= 1 << q;
    }
    if (mask !== rec.mask) {
      rec.mask = mask;
      keepQuadrants(rec.lod1.terrain, mask);
      keepQuadrants(rec.lod1.buildings, mask);
    }
  }

  function dropQuad(rec, q) {
    const quad = rec.quads[q];
    if (!quad) return;
    rec.quads[q] = null;
    for (const m of quad.meshes) drop(m);
    const key = rec.tile.key + '.' + q;
    setPools('trees', key, null);
    setPools('props', key, null);
  }

  function queueQuad(rec, q) {
    const turn = ++rec.turn[q];
    ctx.scheduler.add(() => quadJob(rec, q, turn), { priority: 1, tile: rec.tile, q, label: 'debugworld.quad' });
  }

  // --- events ----------------------------------------------------------------------------

  function onEnter({ tile }) {
    const rec = { tile, lod1: null, mask: -1, quads: [null, null, null, null], turn: [0, 0, 0, 0] };
    records.set(tile.key, rec);
    overlays.stamp++;
    // A tile that is about to have LOD0 quadrants goes first: they are shown only after its LOD1.
    const { focus } = ctx.stream;
    const near = rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius;
    ctx.scheduler.add(() => tileJob(rec), { priority: near ? 1 : 2, tile, label: 'debugworld.tile' });
  }

  function onLod({ tile, q, lod }) {
    const rec = records.get(tile.key);
    overlays.stamp++;
    if (lod === 0) {
      queueQuad(rec, q);
      return;
    }
    rec.turn[q]++;                                  // stops a job in progress
    if (rec.lod1) swap(rec);
    else dropQuad(rec, q);                          // was never shown
  }

  function onExit({ tile }) {
    const rec = records.get(tile.key);
    records.delete(tile.key);
    overlays.stamp++;
    ctx.gfx.tileMask.set('terrain', tile.ix, tile.iz, false);
    ctx.gfx.tileMask.set('buildings', tile.ix, tile.iz, false);
    for (let q = 0; q < 4; q++) {
      dropQuad(rec, q);
      setPools('treesFar', tile.key + '.' + q, null);
    }
    if (!rec.lod1) return;
    drop(rec.lod1.terrain);
    drop(rec.lod1.buildings);
  }

  // --- commands --------------------------------------------------------------------------

  /** Run a promise to its end also where no frame loop drives the scheduler. */
  const finish = (promise) => ctx.stream.drain(promise);

  async function show(name, on = true) {
    if (layers[name]) {
      layers[name].visible = !!on;
      return true;
    }
    if (OVERLAYS.includes(name)) {
      await finish(overlays.show(name, !!on));
      return true;
    }
    if (name === 'grid') {
      surfaceMode = on ? 'grid' : 'polygons';
      for (const rec of records.values()) {
        for (let q = 0; q < 4; q++) if (rec.tile.qlod[q] === 0) queueQuad(rec, q);
      }
      await finish(ctx.stream.settle());
      return true;
    }
    if (name === 'colliders') {
      const { physics } = ctx.systems;
      if (!physics || !physics.debugDraw) return false;
      physics.debugDraw(!!on);
      return true;
    }
    throw new RangeError(`debugworld.show: unknown name ${name}; one of ${names().join(', ')}`);
  }

  const names = () => [...LAYERS, ...OVERLAYS, 'grid', 'colliders'];

  /** Breaches of S5: tiles or quadrants drawn twice or not at all. Empty when all is well. */
  function check() {
    const bad = [];
    const { tileMask } = ctx.gfx;
    const { world, stream } = ctx;
    for (let iz = 0; iz < world.tilesZ; iz++) {
      for (let ix = 0; ix < world.tilesX; ix++) {
        const key = world.tileKey(ix, iz);
        const rec = records.get(key);
        const near = !!(rec && rec.lod1);
        if (!!rec !== stream.active.has(key)) bad.push(`${key}: record ${!!rec}, stream ${!rec}`);
        for (const channel of ['terrain', 'buildings']) {
          if (tileMask.get(channel, ix, iz) !== near) bad.push(`${key}: ${channel} mask ${!near}, near mesh ${near}`);
        }
        if (!rec) continue;
        for (let q = 0; q < 4; q++) {
          const quad = rec.quads[q];
          const visible = quad ? quad.meshes.filter((m) => m.visible).length : 0;
          if (!near && visible) bad.push(`${key}.${q}: LOD0 over the far field`);
          if (near && quad && visible !== quad.meshes.length) bad.push(`${key}.${q}: LOD0 not shown`);
          if (near && !!(rec.mask & (1 << q)) === !!quad) bad.push(`${key}.${q}: LOD1 part ${quad ? 'under' : 'missing without'} LOD0`);
          if (quad && rec.tile.qlod[q] !== 0) bad.push(`${key}.${q}: stale LOD0`);
        }
      }
    }
    return bad;
  }

  /** What is in the scene now. */
  function count() {
    const geometries = new Set();
    const out = { tiles: 0, quads: 0, meshes: 0, geometries: 0, vertices: 0, trees: 0, props: 0 };
    root.traverse((o) => {
      if (!o.geometry) return;
      out.meshes++;
      if (!geometries.has(o.geometry)) out.vertices += o.geometry.attributes.position.count;
      geometries.add(o.geometry);
    });
    out.geometries = geometries.size;
    for (const rec of records.values()) {
      if (rec.lod1) out.tiles++;
      for (const quad of rec.quads) if (quad) out.quads++;
    }
    for (const kind of ['trees', 'treesFar', 'props']) for (const p of pools[kind].values()) out[kind === 'props' ? 'props' : 'trees'] += p.count;
    return out;
  }

  // --- system ----------------------------------------------------------------------------

  return {
    id: 'debugworld',

    init() {
      const { world, events, debug, config } = ctx;
      knobs = KNOBS[config.quality];
      palette = paletteColours(world);
      for (const name of LAYERS) {
        layers[name] = new Group();
        layers[name].name = 'debugworld.' + name;
        root.add(layers[name]);
      }
      materials = {
        building: facade(lit({ vertexColors: true })),
        solid: lit({ vertexColors: true }),
        shape: ownColour(lit({ vertexColors: true })),
        decal: lit({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      };
      painters = { quad: new SurfacePainter(ctx, knobs.quadTexels), tile: new SurfacePainter(ctx, knobs.tileTexels) };
      for (const form of TREE_FORMS) {
        pools.trees.set(form, new InstancePool(layers.trees, 'trees.' + form, treeShape(form).geometry({ level: true }), materials.shape, true));
        pools.treesFar.set(form, new InstancePool(layers.trees, 'treesFar.' + form, treeShape(form, true).geometry({ level: true }), materials.shape, false));
      }
      for (const type of world.classes.propType) {
        pools.props.set(type.name, new InstancePool(layers.props, 'props.' + type.name, propShape(type).geometry({ level: true }), materials.shape, true));
      }
      far = new FarField(ctx, palette);
      layers.far.add(far.terrain, far.buildings);
      layers.sea.add(far.sea);
      overlays = new Overlays(ctx, root);
      ctx.scene.add(root);

      events.on('tile:enter', onEnter);
      events.on('quad:lod', onLod);
      events.on('tile:exit', onExit);
      events.on('game:ready', () => { far.load(); });
      events.on('quality:change', ({ quality, prev }) => {
        if (disposed || (quality === 'low') !== (prev === 'low')) return;     // core re-creates us then
        knobs = KNOBS[quality];
        far.buildTerrain();
        far.load();
      });

      debug.register('debugworld.show', show);
      debug.register('debugworld.list', names);
      debug.register('debugworld.check', check);
      debug.register('debugworld.count', count);
      debug.register('debugworld.far', () => finish(far.loading));
    },

    preRender() {
      for (const kind of ['trees', 'treesFar', 'props']) for (const pool of pools[kind].values()) pool.flush();
      far.preRender();
      overlays.update();
    },

    /** Show or hide a layer or overlay by name. @returns {Promise<boolean>} false when unavailable */
    show,
    /** @returns {string[]} names that `show` accepts */
    get names() { return names(); },
    check,
    count,

    dispose() {
      disposed = true;
      for (const rec of [...records.values()]) onExit(rec);
      overlays.dispose();
      far.dispose();
      for (const kind of ['trees', 'treesFar', 'props']) for (const pool of pools[kind].values()) pool.dispose();
      for (const m of Object.values(materials)) m.dispose();
      for (const p of Object.values(painters)) p.dispose();
      ctx.scene.remove(root);
      root.clear();
    },
  };
}

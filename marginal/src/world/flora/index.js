/**
 * flora: trees, woods, shrubs and ground cover (DESIGN 6). Documentation: docs/systems/flora.md.
 *
 * Public API: `count()`, `check()`, `typeNames`, `plant(list)`; debug commands `flora.*`.
 * Events consumed: tile:enter, quad:lod, tile:exit, game:teleport, quality:change. Emits none.
 * Tier knobs: `KNOBS` below, plus core's `lod0Radius`, `lod1Radius`, `shadowDistance`.
 *
 * Every plant within `near` metres is a mesh; beyond it is an impostor. Woods are single trees in
 * LOD0 quadrants, clumps in the rest of the ring, and clumps again beyond it (tile mask, channel B).
 */
import {
  CanvasTexture, Color, DataTexture, Frustum, Group, LinearFilter, LinearMipmapLinearFilter, Matrix4, NoColorSpace, RGBAFormat, Sprite,
  SpriteMaterial, UnsignedByteType,
} from 'three';
import { mulberry32 } from '../../core/hash.js';
import { quadRect, rectDistance } from '../stream.js';
import { CELL, leafAtlasJob } from './atlas.js';
import { GroundCover } from './cover.js';
import { bakeImpostors } from './impostors.js';
import { createMaterials } from './materials.js';
import { BlockPool, StreamPool, casterGeometry, plantGeometry, quadGeometry } from './pools.js';
import { Block, COVERS, MODE, WILD_MAX, createScatter, occupancyJob } from './scatter.js';
import { plantTypes } from './species.js';
import { buildPlant, linear } from './treegen.js';

/**
 * leaf, cell: pixels of a cell of the leaf and of the impostor atlas · detail: of the meshes ·
 * near: metres to which plants are meshes, reduced where they stand so close that all of them,
 * whatever the direction, exceed `nearTriangles` · wild: density of the scatter · canopy, far: density
 * and spacing (m) of the clumps · casters: most shadow proxies · cover: radius (m), tufts per 100 m², quads
 */
const KNOBS = {
  low: { leaf: 128, cell: 96, detail: 0, near: 48, nearTriangles: 30000, wild: 0.45, canopy: 0.55, far: 75, casters: 0, cover: { radius: 30, per: 16, grass: false, quads: 2 }, sway: false },
  medium: { leaf: 256, cell: 128, detail: 1, near: 65, nearTriangles: 320000, wild: 0.75, canopy: 0.8, far: 50, casters: 1200, cover: { radius: 34, per: 50, grass: false, quads: 3 }, sway: true },
  high: { leaf: 256, cell: 128, detail: 1, near: 95, nearTriangles: 650000, wild: 1, canopy: 1, far: 40, casters: 2600, cover: { radius: 55, per: 100, grass: true, quads: 3 }, sway: true },
  ultra: { leaf: 256, cell: 128, detail: 1, near: 130, nearTriangles: 1100000, wild: 1.1, canopy: 1, far: 40, casters: 4000, cover: { radius: 70, per: 144, grass: true, quads: 3 }, sway: true },
};
const BIN = 2;                                      // metres, for choosing the mesh radius
const NEAR_FADE = 0.8;                              // cross-fade from this share of the mesh radius
const WILD_FADE = 50;                               // metres over which single trees become clumps
const SHRUB_SHADOW = 60;                            // metres beyond which shrubs cast no shadow
const CASTER_STEP = 5;                              // metres of movement between choices of casters

export default function create(ctx) {
  const root = new Group();
  root.name = 'flora';
  const records = new Map();                        // tile key → record
  const byIndex = [];                               // the same by ix + iz · tilesX, for lookups without a key
  const shown = [];                                 // the records whose tiles are in the scene
  const hit = { n: 0, blocks: [], counts: [] };     // result of `blocksNear`
  const tune = { density: 1, near: null, wind: true, shown: true };
  const frustum = new Frustum();
  const viewProjection = new Matrix4();
  const bins = new Float64Array(200);
  const casterAt = { x: NaN, z: NaN, dirty: true };
  let knobs; let plants; let scatter; let materials; let leaf; let impostors;
  let rows = [];                                    // per variant: type, mesh, measures
  let pools = null;                                 // { placed, wild, canopy, far, near: [], caster }
  let cover = null;
  let own = null;                                   // plants put there by `plant()`
  let labels = null;
  let nearRadius = 0;
  let windTime = 0;
  let bakes = 0;
  let disposed = false;
  let waiting = null;                               // tile jobs until the path graph is in

  // --- resources -------------------------------------------------------------------------------

  /** Meshes of all variants, and what the impostors and proxies need to know about them. */
  function* buildRows() {
    const { types } = plants;
    const list = [];
    types.forEach((t, type) => {
      for (let v = 0; v < t.variants; v++) list.push({ type, variant: v, clump: !!t.of });
    });
    for (const r of list) {
      if (r.clump) continue;
      const t = types[r.type];
      const p = buildPlant(t.name, t, r.variant, knobs.detail);
      r.geometry = plantGeometry(p);
      r.triangles = p.triangles;
      r.parts = [{ geometry: r.geometry, x: 0, z: 0, turn: 0, scale: 1 }];
      Object.assign(r, { radius: p.radius * 1.03, mid: (p.y0 + p.y1) / 2, half: ((p.y1 - p.y0) / 2) * 1.03, mean: meanColour(p) });
      Object.assign(r, { trunkR: t.trunkR, height: t.height, crownR: t.crownR, bottom: t.proxy[0], star: t.proxy[1] });
      yield;
    }
    for (const r of list) {
      if (!r.clump) continue;
      const t = types[r.type];
      const rng = mulberry32(97 + r.type);
      const kinds = t.of.flatMap(([name, n]) => Array(n).fill(name));
      r.parts = kinds.map((name, i) => {
        const species = types[plants.id[name]];
        const row = list[species.base + (i % species.variants)];
        const a = i * 2.399963;
        const d = t.size * 0.86 * Math.sqrt((i + 0.4) / kinds.length);
        return { row, geometry: row.geometry, x: Math.cos(a) * d, z: Math.sin(a) * d, turn: rng() * 6.28, scale: 0.72 + 0.4 * rng() };
      });
      const top = Math.max(...r.parts.map((p) => (p.row.mid + p.row.half) * p.scale));
      const radius = Math.max(...r.parts.map((p) => Math.hypot(p.x, p.z) + p.row.radius * p.scale));
      Object.assign(r, { radius, mid: top / 2 - 0.2, half: top / 2 + 0.2, mean: r.parts[0].row.mean, trunkR: 0, height: 1, crownR: 1, bottom: 0, star: 0, triangles: 0 });
    }
    return list;
  }

  function meanColour(p) {
    const c = new Color(0, 0, 0);
    let n = 0;
    for (let i = 0; i < p.c1.length; i += 4) {
      if (p.c2[i + 3] === 0) continue;
      c.r += p.c1[i]; c.g += p.c1[i + 1]; c.b += p.c1[i + 2];
      n++;
    }
    return n ? c.multiplyScalar(0.8 / n) : c;
  }

  /** Average colour of a surface class as the ground is painted, linear r, g, b. */
  function groundColour(name) {
    const { terrain } = ctx.systems;
    if (terrain) return terrain.surfaceLook(name).color.toArray();
    return linear(ctx.world.classes.surface[ctx.world.ids.surface[name]].color);
  }

  function leafTexture(levels) {
    const t = new DataTexture(levels[0].data, levels[0].width, levels[0].height, RGBAFormat, UnsignedByteType);
    t.name = 'flora.leaf';
    t.mipmaps = levels;
    t.generateMipmaps = false;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = knobs.detail ? 4 : 1;
    t.colorSpace = NoColorSpace;
    t.needsUpdate = true;
    ctx.gfx.track('flora.leaf', levels.reduce((sum, l) => sum + l.data.byteLength, 0));
    return t;
  }

  /** Largest number of tiles, and of LOD0 quadrants, that the rings can hold (with their hysteresis). */
  function ringCounts() {
    const { lod0Radius, lod1Radius } = ctx.config.knobs;
    const { world } = ctx;
    const within = (radius, size) => Math.ceil((Math.PI * radius * radius + 4 * radius * size + size * size) / (size * size) * 1.1) + 1;
    return {
      tiles: Math.min(world.tilesX * world.tilesZ, within(lod1Radius + 40, world.tileSize)),
      quads: Math.min(4 * world.tilesX * world.tilesZ, within(lod0Radius + 40, world.tileSize / 2)),
    };
  }

  /** Pools of the current tier. */
  function buildPools(farBlock) {
    const { world } = ctx;
    const { max, counts } = world.manifest;
    const ring = ringCounts();
    const quad = (world.tileSize / 2) ** 2;
    const pool = (name, capacity) => {
      const p = new BlockPool('flora.' + name, quadGeometry(), materials.impostor, Math.ceil(capacity));
      root.add(p.mesh);
      return p;
    };
    const placed = Math.min(counts.trees, ring.tiles * max.tile.trees) + 256;
    const density = Math.max(1, tune.density);
    pools = {
      placed: pool('placed', placed),
      wild: pool('wild', ring.quads * quad * WILD_MAX * knobs.wild * density),
      canopy: pool('canopy', Math.min((ring.tiles * 4 * quad * knobs.canopy * density) / 15 ** 2, 40000)),
      far: pool('far', farBlock.n),
      near: rows.map((r) => {
        if (r.clump) return null;
        const s = new StreamPool('flora.near.' + plants.types[r.type].name + r.variant, r.geometry, materials.mesh, Math.ceil(knobs.nearTriangles / r.triangles) + 1);
        root.add(s.mesh);
        return s;
      }),
      caster: null,
    };
    pools.far.add(farBlock);
    if (knobs.casters) {
      const c = new StreamPool('flora.casters', casterGeometry(), materials.caster, knobs.casters, { receive: false });
      c.mesh.castShadow = true;
      c.mesh.customDepthMaterial = materials.caster.userData.depthMaterial;
      // Only the shadow pass draws them: no instances outside it (DESIGN 4.4, shadow policy).
      c.mesh.onBeforeShadow = () => { c.geometry.instanceCount = c.n; };
      c.mesh.onAfterShadow = () => { c.geometry.instanceCount = 0; };
      pools.caster = c;
      root.add(c.mesh);
    }
    if (knobs.cover) {
      cover = new GroundCover({ ...knobs.cover, scatter, material: materials.cover, gridAt });
      root.add(cover.pool.mesh);
    }
  }

  function dropPools() {
    if (!pools) return;
    for (const p of [pools.placed, pools.wild, pools.canopy, pools.far, pools.caster, ...pools.near]) if (p) p.dispose();
    pools = null;
    own = null;
    if (cover) cover.dispose();
    cover = null;
  }

  /** Occupancy grid at a point: undefined while its tile is not built, null when nothing grows there. */
  function gridAt(x, z) {
    const { bounds, tileSize, tilesX, tilesZ } = ctx.world;
    const ix = Math.floor((x - bounds.xMin) / tileSize);
    const iz = Math.floor((z - bounds.zMin) / tileSize);
    if (ix < 0 || iz < 0 || ix >= tilesX || iz >= tilesZ) return null;
    const rec = byIndex[ix + iz * tilesX];
    return rec && rec.shown ? rec.grid : undefined;
  }

  // --- tiles -----------------------------------------------------------------------------------

  function* gridOf(rec) {
    if (rec.grid === undefined) rec.grid = yield* occupancyJob(ctx.world, rec.tile.data);
    return rec.grid;
  }

  /** LOD1 of a tile: placed trees and clumps, handed over from the far field in one slice (S5). */
  function* tileJob(rec) {
    const { tile } = rec;
    const grid = yield* gridOf(rec);
    const placed = [];
    const canopy = [];
    for (let q = 0; q < 4; q++) {
      const rect = quadRect(tile, q);
      placed.push(scatter.placed(tile.data, q, rect));
      yield;
      canopy.push(scatter.canopy(grid, rect, knobs.canopy * tune.density));
      yield;
    }
    if (rec.dead) return;                           // built anew meanwhile
    rec.placed = placed;                            // nothing yields from here on
    rec.placedSlots = placed.map((b) => pools.placed.add(b));
    rec.canopySlots = canopy.map((b) => pools.canopy.add(b));
    rec.canopyCount = canopy.reduce((n, b) => n + b.n, 0);
    rec.shown = true;
    shown.push(rec);
    ctx.gfx.tileMask.set('flora', tile.ix, tile.iz, true);
    for (let q = 0; q < 4; q++) if (rec.wild[q]) showQuad(rec, q);
    casterAt.dirty = true;
  }

  /** LOD0 of a quadrant: its single wild trees and shrubs. */
  function* quadJob(rec, q) {
    const grid = yield* gridOf(rec);
    const block = yield* scatter.wild(grid, quadRect(rec.tile, q), knobs.wild * tune.density);
    if (rec.dead) return;
    rec.wild[q] = block;
    if (rec.shown) showQuad(rec, q);                // else it waits for the LOD1 of its tile
  }

  /** Swap: single trees in, and the clumps give way to them within the LOD0 radius. */
  function showQuad(rec, q) {
    rec.wildSlots[q] = pools.wild.add(rec.wild[q]);
    pools.canopy.setMode(rec.canopySlots[q], MODE.CLUMP);
    casterAt.dirty = true;
  }

  function hideQuad(rec, q) {
    if (rec.wildSlots[q]) {
      pools.wild.remove(rec.wildSlots[q]);
      pools.canopy.setMode(rec.canopySlots[q], MODE.CLUMP_ALONE);
      casterAt.dirty = true;
    }
    rec.wildSlots[q] = null;
    rec.wild[q] = null;
  }

  /** The path graph is the last file of the boot: tile jobs asked for before it is in wait for it. */
  function withPaths(fn) {
    if (waiting) waiting.push(fn);
    else fn();
  }
  function loadPaths() {
    if (ctx.world.paths || !ctx.world.loadPaths) return;
    waiting = [];
    const release = ctx.stream.hold('flora.paths');
    ctx.world.loadPaths().catch((error) => ctx.debug.error('flora', error, 'paths')).finally(() => {     // plants on paths, then
      const list = waiting;
      waiting = null;
      if (!disposed) for (const fn of list) fn();
      release();
    });
  }

  function onEnter({ tile }) {
    const rec = {
      tile, grid: undefined, shown: false, dead: false, placed: null, placedSlots: null, canopySlots: null, canopyCount: 0,
      wild: [null, null, null, null], wildSlots: [null, null, null, null], turn: [0, 0, 0, 0],
    };
    records.set(tile.key, rec);
    byIndex[tile.ix + tile.iz * ctx.world.tilesX] = rec;
    const { focus } = ctx.stream;
    const close = rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius;
    withPaths(() => {
      if (!rec.dead) ctx.scheduler.add(() => tileJob(rec), { priority: close ? 1 : 2, tile, label: 'flora.tile' });
    });
  }

  function onLod({ tile, q, lod }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    if (lod !== 0) {
      hideQuad(rec, q);
      return;
    }
    const turn = ++rec.turn[q];
    withPaths(() => {
      if (!rec.dead && tile.qlod[q] === 0 && turn === rec.turn[q]) ctx.scheduler.add(() => quadJob(rec, q), { priority: 1, tile, q, label: 'flora.quad' });
    });
  }

  function onExit({ tile }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    records.delete(tile.key);
    byIndex[tile.ix + tile.iz * ctx.world.tilesX] = null;
    rec.dead = true;
    for (let q = 0; q < 4; q++) hideQuad(rec, q);
    ctx.gfx.tileMask.set('flora', tile.ix, tile.iz, false);
    if (!rec.shown) return;
    rec.shown = false;
    shown.splice(shown.indexOf(rec), 1);
    for (const s of rec.placedSlots) pools.placed.remove(s);
    for (const s of rec.canopySlots) pools.canopy.remove(s);
    casterAt.dirty = true;
  }

  function* farJob() {
    return yield* scatter.far(knobs.far / Math.sqrt(Math.max(0.05, tune.density)));
  }

  /** Build everything anew with the current knobs: after a change of tier or density. */
  async function rebuild() {
    const release = ctx.stream.hold('flora.rebuild');
    try {
      const far = await ctx.scheduler.add(farJob, { priority: 1, label: 'flora.far' });
      if (disposed || !far) return;
      const tiles = [...ctx.stream.active.values()];
      for (const tile of tiles) onExit({ tile });
      dropPools();
      buildPools(far);
      setDistances();
      for (const tile of tiles) {
        onEnter({ tile });
        for (let q = 0; q < 4; q++) if (tile.qlod[q] === 0) onLod({ tile, q, lod: 0 });
      }
    } finally {
      release();
    }
  }

  // --- per frame ---------------------------------------------------------------------------------

  function setDistances() {
    const { lod0Radius, lod1Radius } = ctx.config.knobs;
    const u = materials.uniforms;
    u.uFade.value.z = Math.max(20, lod0Radius - WILD_FADE);
    u.uFade.value.w = lod0Radius;
    u.uRing.value.set(lod1Radius * 0.84, lod1Radius);
    if (cover) u.uCoverFade.value.set(cover.radius * 0.62, cover.radius * 0.98);
  }

  /** Fills `hit` with the blocks of single plants within `reach` metres of (x, z). Allocates nothing. */
  function blocksNear(x, z, reach) {
    const before = hit.n;
    hit.n = 0;
    for (let i = 0; i < shown.length; i++) {
      const rec = shown[i];
      const { tile } = rec;
      if (rectDistance(x, z, tile.x0, tile.z0, tile.x1, tile.z1) > reach) continue;
      for (let q = 0; q < 4; q++) {
        const b = rec.placed[q];
        if (rectDistance(x, z, b.x0, b.z0, b.x1, b.z1) > reach) continue;
        if (b.n) put(b, rec.placedSlots[q].count);
        if (rec.wildSlots[q] && rec.wildSlots[q].count) put(rec.wild[q], rec.wildSlots[q].count);
      }
    }
    if (own) put(own.block, own.slots.count);
    for (let i = hit.n; i < before; i++) hit.blocks[i] = null;           // keep no block of a tile that left
  }

  function put(block, count) {
    hit.blocks[hit.n] = block;
    hit.counts[hit.n++] = count;
  }

  /** Radius ≤ `most` within which the plants, weighed by `weigh(row, bin)`, stay within `budget`. */
  function radiusFor(x, y, z, most, budget, weigh) {
    const n = Math.min(bins.length, Math.ceil(most / BIN));
    bins.fill(0, 0, n);
    blocksNear(x, z, most);
    for (let h = 0; h < hit.n; h++) {
      const { a, b } = hit.blocks[h];
      const count = hit.counts[h];
      for (let i = 0; i < count; i++) {
        const dx = a[4 * i] - x; const dy = a[4 * i + 1] - y; const dz = a[4 * i + 2] - z;
        const k = Math.floor(Math.sqrt(dx * dx + dy * dy + dz * dz) / BIN);
        if (k < n) bins[k] += weigh(b[4 * i + 1], k);
      }
    }
    let sum = 0;
    for (let k = 0; k < n; k++) {
      sum += bins[k];
      if (sum > budget) return Math.max(BIN, k * BIN);
    }
    return most;
  }

  const trianglesOf = (row) => rows[row].triangles;
  const casts = (row, bin) => (bin * BIN < SHRUB_SHADOW || plants.types[rows[row].type].form !== 'shrub' ? 1 : 0);

  function chooseNear(camera) {
    const { x, y, z } = camera.position;
    const most = tune.near ?? knobs.near;
    const allowed = radiusFor(x, y, z, most, knobs.nearTriangles, trianglesOf);
    // Shrinks at once (the pools are sized by the budget), grows slowly, so that nothing pops.
    nearRadius = Math.min(allowed, nearRadius + 0.4);
    materials.uniforms.uFade.value.x = nearRadius * NEAR_FADE;
    materials.uniforms.uFade.value.y = nearRadius;
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection, camera.coordinateSystem, camera.reversedDepth);
    const { planes } = frustum;
    for (const p of pools.near) if (p) p.begin();
    const r2 = nearRadius * nearRadius;
    blocksNear(x, z, nearRadius);
    for (let h = 0; h < hit.n; h++) {
      const block = hit.blocks[h];
      const count = hit.counts[h];
      const { a, b } = block;
      for (let i = 0; i < count; i++) {
        const px = a[4 * i]; const py = a[4 * i + 1]; const pz = a[4 * i + 2];
        if ((px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2 >= r2) continue;
        const row = b[4 * i + 1];
        const m = rows[row];
        const s = a[4 * i + 3];
        const cy = py + m.mid * s;
        const reach = Math.hypot(m.radius, m.half) * s + 0.5;
        let inside = true;
        for (let k = 0; k < 4 && inside; k++) {
          const { normal, constant } = planes[k];
          inside = normal.x * px + normal.y * cy + normal.z * pz + constant > -reach;
        }
        if (inside) pools.near[row].push(block, i);
      }
    }
    for (const p of pools.near) if (p) p.end();
  }

  function chooseCasters({ x, y, z }) {
    const c = pools.caster;
    if (!c) return;
    if (!casterAt.dirty && Math.hypot(x - casterAt.x, z - casterAt.z) < CASTER_STEP) return;
    casterAt.x = x;
    casterAt.z = z;
    casterAt.dirty = false;
    const reach = radiusFor(x, y, z, Math.min(ctx.config.knobs.shadowDistance + 20, bins.length * BIN), knobs.casters, casts);
    c.begin();
    blocksNear(x, z, reach);
    for (let h = 0; h < hit.n; h++) {
      const block = hit.blocks[h];
      const count = hit.counts[h];
      const { a, b } = block;
      for (let i = 0; i < count; i++) {
        const d = Math.sqrt((a[4 * i] - x) ** 2 + (a[4 * i + 1] - y) ** 2 + (a[4 * i + 2] - z) ** 2);
        if (d < reach && casts(b[4 * i + 1], Math.floor(d / BIN))) c.push(block, i);
      }
    }
    c.end(false);
  }

  // --- commands ------------------------------------------------------------------------------------

  /** Breaches of the hand-over (S5). Empty when all is well. */
  function check() {
    const bad = [];
    const { world, stream, gfx } = ctx;
    for (let iz = 0; iz < world.tilesZ; iz++) {
      for (let ix = 0; ix < world.tilesX; ix++) {
        const key = world.tileKey(ix, iz);
        const rec = records.get(key);
        if (!!rec !== stream.active.has(key)) bad.push(`${key}: record ${!!rec}`);
        if (gfx.tileMask.get('flora', ix, iz) !== !!(rec && rec.shown)) bad.push(`${key}: mask`);
        if (!rec) continue;
        for (let q = 0; q < 4; q++) {
          if (rec.wild[q] && rec.tile.qlod[q] !== 0) bad.push(`${key}.${q}: stale wild plants`);
          if (rec.shown && !!rec.wild[q] !== !!rec.wildSlots[q]) bad.push(`${key}.${q}: wild plants not shown`);
          if (!rec.shown && rec.wildSlots[q]) bad.push(`${key}.${q}: wild plants over the far field`);
        }
      }
    }
    let placed = own ? own.slots.count : 0; let wild = 0; let canopy = 0;
    for (const rec of records.values()) {
      if (rec.shown) for (let q = 0; q < 4; q++) placed += rec.placedSlots[q].count;
      if (rec.shown) for (let q = 0; q < 4; q++) canopy += rec.canopySlots[q].count;
      for (const s of rec.wildSlots) if (s) wild += s.count;
    }
    for (const [name, n] of [['placed', placed], ['wild', wild], ['canopy', canopy]]) {
      if (pools[name].slots.used !== n) bad.push(`${name}: ${pools[name].slots.used} slots used, ${n} owned`);
    }
    return bad;
  }

  /** What is in the scene now. */
  function count() {
    const species = {};
    for (const rec of records.values()) {
      if (!rec.shown) continue;
      for (const b of [...rec.placed, ...rec.wild]) {
        if (!b) continue;
        for (let i = 0; i < b.n; i++) {
          const { name } = plants.types[rows[b.b[4 * i + 1]].type];
          species[name] = (species[name] || 0) + 1;
        }
      }
    }
    const near = pools.near.reduce((n, p) => n + (p ? p.n : 0), 0);
    return {
      tiles: shown.length,
      placed: pools.placed.slots.used, wild: pools.wild.slots.used, canopy: pools.canopy.slots.used, far: pools.far.slots.used,
      dropped: pools.placed.slots.dropped + pools.wild.slots.dropped + pools.canopy.slots.dropped,
      capacity: { placed: pools.placed.slots.capacity, wild: pools.wild.slots.capacity, canopy: pools.canopy.slots.capacity },
      near, nearRadius: Math.round(nearRadius * 10) / 10,
      nearTriangles: pools.near.reduce((n, p, i) => n + (p ? p.n * rows[i].triangles : 0), 0),
      casters: pools.caster ? pools.caster.n : 0, cover: cover ? cover.live : 0, bakes, species,
    };
  }

  /**
   * Put single plants anywhere, for tests and contact sheets; null removes them.
   * @param {{ type: string, x: number, z: number, y?: number, scale?: number, turn?: number, variant?: number, tint?: number }[] | null} list
   */
  function plant(list) {
    if (own) pools.placed.remove(own.slots);
    own = null;
    casterAt.dirty = true;
    if (!list || !list.length) return 0;
    const block = new Block({ x0: 0, z0: 0, x1: 0, z1: 0 });
    for (const p of list) {
      const t = plants.types[plants.id[p.type]];
      if (!t) throw new RangeError(`flora.plant: unknown type ${p.type}; one of ${plants.types.map((o) => o.name).join(', ')}`);
      block.add(p.x, p.y ?? ctx.world.heightAt(p.x, p.z), p.z, p.scale ?? 1, p.turn ?? 0, t.base + ((p.variant ?? 0) % t.variants), p.tint ?? 0.5, MODE.PLACED);
    }
    block.done();
    own = { block, slots: pools.placed.add(block) };
    return own.slots.count;
  }

  /** Names of the species over the nearest 40 plants, and one colour per variant. */
  function showIds(on = true) {
    if (materials) materials.uniforms.uIds.value = on ? 1 : 0;
    if (labels) {
      labels.removeFromParent();
      for (const s of labels.children) {
        s.material.map.dispose();
        s.material.dispose();
      }
      labels = null;
    }
    if (!on) return 0;
    const { x, z } = ctx.camera.position;
    const found = [];
    blocksNear(x, z, 150);
    for (let h = 0; h < hit.n; h++) {
      const { a, b } = hit.blocks[h];
      for (let i = 0; i < hit.counts[h]; i++) found.push([Math.hypot(a[4 * i] - x, a[4 * i + 2] - z), a[4 * i], a[4 * i + 1], a[4 * i + 2], a[4 * i + 3], b[4 * i + 1]]);
    }
    found.sort((p, q) => p[0] - q[0]);
    labels = new Group();
    for (const [, px, py, pz, s, row] of found.slice(0, 40)) {
      const t = plants.types[rows[row].type];
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 40;
      const g = canvas.getContext('2d');
      g.font = '26px sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.fillText(`${rows[row].type} ${t.name}`, 128, 29);
      const sprite = new Sprite(new SpriteMaterial({ map: new CanvasTexture(canvas), depthTest: false, fog: false }));
      sprite.position.set(px, py + t.height * s + 0.8, pz);
      sprite.scale.set(4.5, 0.7, 1);
      sprite.renderOrder = ctx.gfx.layers.FX;
      labels.add(sprite);
    }
    root.add(labels);
    return labels.children.length;
  }

  // --- system --------------------------------------------------------------------------------------

  return {
    id: 'flora',

    async init() {
      const { world, config, events, gfx, scheduler, debug } = ctx;
      knobs = KNOBS[config.quality];
      plants = plantTypes(world.classes.treeSpecies);
      scatter = createScatter(world, plants, ctx.rng.hash('flora'));
      const job = (fn, name) => scheduler.add(fn, { priority: 1, label: 'flora.' + name });
      leaf = leafTexture(await job(() => leafAtlasJob(knobs.leaf), 'atlas'));
      rows = await job(buildRows, 'plants');
      const far = await job(farJob, 'far');
      materials = createMaterials(ctx, {
        leaf, rows, sway: knobs.sway,
        coverRows: knobs.cover ? COVERS.map((c) => ({ ...c, cellId: CELL[c.cell], rgb1: c.ground ? groundColour(c.ground) : linear(c.c1), rgb2: c.ground ? groundColour(c.ground) : linear(c.c2) })) : null,
      });
      impostors = bakeImpostors(ctx, rows, leaf, knobs.cell);
      bakes++;
      for (const r of rows) if (r.geometry) r.geometry.dispose();      // the pools upload the same arrays again
      gfx.track('flora.impostors', impostors.bytes);
      materials.uniforms.uImpostorColour.value = impostors.colour;
      materials.uniforms.uImpostorNormal.value = impostors.normal;
      materials.uniforms.uImpostorGrid.value.copy(impostors.grid);
      nearRadius = knobs.near;
      buildPools(far);
      setDistances();
      ctx.scene.add(root);

      loadPaths();
      events.on('tile:enter', onEnter);
      events.on('quad:lod', onLod);
      events.on('tile:exit', onExit);
      events.on('game:teleport', () => { nearRadius = knobs.near; });
      events.on('quality:change', ({ quality, prev }) => {
        if ((quality === 'low') !== (prev === 'low')) return;           // core re-creates us then
        knobs = KNOBS[quality];
        nearRadius = knobs.near;
        rebuild();
      });

      debug.register('flora.density', async (k = 1) => {
        tune.density = Math.min(4, Math.max(0, k));
        await ctx.stream.drain(rebuild());
        await ctx.stream.settle();
      });
      debug.register('flora.lod', (near = null) => {
        tune.near = near === null ? null : Math.min(bins.length * BIN, Math.max(0, near));
        nearRadius = tune.near ?? knobs.near;
        return { near: nearRadius, wild: materials.uniforms.uFade.value.w, ring: materials.uniforms.uRing.value.y };
      });
      debug.register('flora.ids', showIds);
      debug.register('flora.wind', (on = tune.wind) => {
        tune.wind = !!on;
        return windTime;
      });
      debug.register('flora.show', (on = true) => { root.visible = !!on; });
      debug.register('flora.count', count);
      debug.register('flora.check', check);
      debug.register('flora.plant', plant);
    },

    update(dt) {
      if (tune.wind) windTime = (windTime + dt) % 3600;
    },

    preRender() {
      if (!pools) return;
      materials.uniforms.uFloraTime.value = windTime;
      chooseNear(ctx.camera);
      chooseCasters(ctx.camera.position);
      if (cover) cover.update(ctx.camera.position.x, ctx.camera.position.z);
    },

    count,
    check,
    plant,
    /** Names of all plant types; the first ones are the `treeSpecies`, in the order of their ids. */
    get typeNames() { return plants.types.map((t) => t.name); },

    dispose() {
      disposed = true;
      showIds(false);
      for (const rec of [...records.values()]) onExit(rec);
      dropPools();
      for (const r of rows) if (r.geometry) r.geometry.dispose();
      // Core also calls this after an `init` that failed half-way.
      if (materials) materials.dispose();
      if (leaf) leaf.dispose();
      if (impostors) impostors.dispose();
      ctx.gfx.untrack('flora.leaf');
      ctx.gfx.untrack('flora.impostors');
      ctx.scene.remove(root);
      root.clear();
    },
  };
}

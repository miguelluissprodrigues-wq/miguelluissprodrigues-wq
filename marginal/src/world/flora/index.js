/**
 * flora: trees, woods, shrubs, gardens, grass and ground cover (DESIGN 6). Documentation: docs/systems/flora.md.
 *
 * Public API: `count()`, `check()`, `typeNames`, `plant(list)`, `press(list)`; debug commands `flora.*`.
 * Events consumed: tile:enter, quad:lod, tile:exit, game:teleport, quality:change. Emits none.
 * Tier knobs: `KNOBS` below, plus core's `lod0Radius`, `lod1Radius`, `shadowDistance`.
 *
 * Every plant within `near` metres is a mesh, common trees within `close` metres one with single twigs; beyond it is an impostor. Woods are single trees in
 * LOD0 quadrants, clumps in the rest of the ring, and clumps again beyond it (tile mask, channel B).
 */
import {
  CanvasTexture, Color, DataArrayTexture, DataTexture, Frustum, Group, LinearFilter, LinearMipmapLinearFilter, Matrix4, NoColorSpace, RGBAFormat, RGFormat,
  RepeatWrapping, Sprite, SpriteMaterial, UnsignedByteType,
} from 'three';
import { mulberry32 } from '../../core/hash.js';
import { onlyShadow, stay } from '../buildings/culling.js';
import { quadRect, rectDistance } from '../stream.js';
import { CELL, leafAtlasJob } from './atlas.js';
import { BARKS, barkJob } from './bark.js';
import { GrassField, GroundCover } from './cover.js';
import { GroundColours } from './ground.js';
import { bakeImpostors } from './impostors.js';
import { createMaterials } from './materials.js';
import { checkPlants, checkPress } from './checks.js';
import { pressVehicles } from './press.js';
import { PictureField, PictureShare, Rings, intoCells } from './pictures.js';
import { StreamPool, casterGeometry, impostorGeometry, plantGeometry, quadGeometry } from './pools.js';
import { Block, COVERS, GRASS, MODE, SCRUB_CLUMPS, WILD_MAX, createScatter, occupancyJob } from './scatter.js';
import { CLOSE, plantTypes, rowOf } from './species.js';
import { DETAIL, buildPlant, linear, mergePlants, widthBelow } from './treegen.js';

/**
 * leaf, cell: pixels of a cell of the leaf and of the impostor atlas · bark: pixels of a bark layer, 0 = none, bark of the leaf
 * atlas · detail: of the meshes ·
 * near: metres to which plants are meshes, reduced where they stand so close that all of them,
 * whatever the direction, exceed `nearTriangles` · close, closeTriangles: the same for the level with twigs ·
 * wild: density of the scatter · canopy, far, farScrub: density
 * and spacing (m) of the clumps, those of scrub beyond the ring apart (0 = none) · casters: most shadow proxies · leafy: metres to which trees cast the shadow of their
 * leaves, and most triangles of those · cover: radius (m), tufts per 100 m², quads · grass: radius (m), tufts per m² ·
 * dress: radius (m) and density of beds, weeds and litter; hedges and creepers are always there · blobs: Low's stain under trees ·
 * taps: comparisons of a shadow lookup, 1, 2 or 4 · fine: relief and gloss of leaves near the camera, and normals of the pictures
 */
const KNOBS = {
  low: { leaf: 128, bark: 0, cell: 96, detail: 0, near: 48, nearTriangles: 30000, close: 0, closeTriangles: 0, wild: 0.45, canopy: 0.55, far: 75, farScrub: 0, casters: 0, leafy: null, cover: { radius: 30, per: 16, grass: false, quads: 2 }, grass: null, dress: { radius: 26, density: 0 }, blobs: 60, sway: false, taps: 1, fine: true },
  medium: { leaf: 256, bark: 256, cell: 128, detail: 1, near: 56, nearTriangles: 150000, close: 14, closeTriangles: 40000, wild: 0.75, canopy: 0.8, far: 50, farScrub: 40, casters: 1200, leafy: { radius: 25, triangles: 8000 }, cover: { radius: 34, per: 50, grass: false, quads: 3 }, grass: { radius: 11, per: 11 }, dress: { radius: 32, density: 0.6 }, blobs: 0, sway: true, taps: 1, fine: false },
  high: { leaf: 256, bark: 256, cell: 128, detail: 1, near: 72, nearTriangles: 300000, close: 24, closeTriangles: 120000, wild: 1, canopy: 1, far: 40, farScrub: 30, casters: 2000, leafy: { radius: 36, triangles: 14000 }, cover: { radius: 55, per: 100, grass: true, quads: 3 }, grass: { radius: 18, per: 24 }, dress: { radius: 45, density: 1 }, blobs: 0, sway: true, taps: 4, fine: true },
  ultra: { leaf: 256, bark: 256, cell: 128, detail: 1, near: 130, nearTriangles: 1100000, close: 40, closeTriangles: 300000, wild: 1.1, canopy: 1, far: 40, farScrub: 30, casters: 2800, leafy: { radius: 60, triangles: 24000 }, cover: { radius: 70, per: 144, grass: true, quads: 3 }, grass: { radius: 26, per: 24 }, dress: { radius: 60, density: 1 }, blobs: 0, sway: true, taps: 4, fine: true },
};
/**
 * On a phone Ultra keeps the triangles and draw calls of High (DESIGN A.7), and in the pine wood the ground and the sea take
 * most of them: there it has the plants of High, and only core's sharper picture and shadows are its own.
 */
const knobsOf = ({ quality, phone }) => KNOBS[phone && quality === 'ultra' ? 'high' : quality];
const BIN = 2;                                      // metres, for choosing the mesh radius
const CLOSE_FADE = 0.78;                            // the same for the level with twigs
const NEAR_FADE = 0.87;                             // cross-fade from this share of the mesh radius
const FADES = 64;                                   // steps of a cross-fade
const WILD_FADE = 50;                               // metres over which single trees become clumps
const SHRUB_SHADOW = 60;                            // metres beyond which shrubs cast no shadow
const SHRUB_LEAVES = 0.6;                           // shrubs cast leafy shadows to this share of the trees' distance
const DRESS_MOST = 900;                             // instances of one group of dressing in view
const BLOB_STEP = 0.5;                              // metres of movement between choices of stains
const CASTER_STEP = 5;                              // metres of movement between choices of casters
const CELLS = 4;                                    // to a side of a quadrant, for the pictures
const REACH = 26;                                   // metres the crown of a tree or a clump stands out from its foot at most, any way
/** `renderOrder`: after everything solid, what is never cut out before what is, and the near before the far. */
const ORDER = { grass: 1, close: 2, near: 3, cover: 4, plants: 5, clumps: 6 };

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
  const casterAt = { x: NaN, z: NaN, dirty: true };        // of the last choice of casters, or of stains
  const chosen = { rings: new Rings(bins.length + 1, BIN), block: [], i: new Int32Array(1024), d: new Float32Array(1024) };      // plants in view, by distance
  const pressed = [];                               // from `press()`
  let knobs; let plants; let scatter; let materials; let leaf; let leafNormal; let bark; let impostors;
  let rows = [];                                    // per variant: type, mesh, measures
  let pools = null;                                 // { placed, wild, canopy, far, near: [], caster }
  let cover = null;
  let grass = null;
  let ground = null;                                // its colours, for the grass
  let own = null;                                   // plants put there by `plant()`
  let labels = null;
  /** What `chooseNear` saw last. While camera and plants stand still it has nothing to do; how far the meshes may reach is worked out every metre. */
  const seen = { stale: true, settled: false, view: new Float64Array(32), x: NaN, z: NaN, allowed: 0, twigs: 0 };
  const touch = () => {
    casterAt.dirty = true;
    seen.stale = true;
  };
  let nearRadius = 0;
  let closeRadius = 0;
  const cold = [];                                  // pools made in play, to be drawn once: a few in every frame
  let blades = true;                                // the pace keeper may leave the grass out, its planting and its drawing
  let unregister = null;
  let fresh = true;                                 // grass and ground cover may be planted all at once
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
      for (let v = 0; v < t.variants; v++) list.push({ type, variant: v, clump: !!t.of, dress: !!t.dress });
    });
    for (const r of list) {
      if (r.clump) continue;
      const t = types[r.type];
      if (t.group) continue;
      const p = buildPlant(t.name, t, r.variant, knobs.detail);
      yield;
      r.geometry = plantGeometry(p);
      r.triangles = p.triangles;
      r.closeGeometry = null;
      r.shadeGeometry = null;
      if (knobs.detail && CLOSE.has(t.name)) {
        yield;
        const c = buildPlant(t.name, t, r.variant, DETAIL.CLOSE);
        yield;
        r.closeGeometry = plantGeometry(c);
        r.closeTriangles = c.triangles;
      }
      if (knobs.detail && t.form === 'shrub' && !r.dress) {
        Object.assign(r, shrubShade());
      } else if (knobs.detail && !r.dress) {
        const c = buildPlant(t.name, t, r.variant, DETAIL.SHADE);
        r.shadeGeometry = plantGeometry(c);
        r.shadeTriangles = c.triangles;
      }
      measure(r, p);
      yield;
    }
    // Dressing of one group shares a mesh.
    for (const group of new Set(types.map((t) => t.group).filter(Boolean))) {
      const members = list.filter((r) => types[r.type].group === group);
      const made = members.map((r) => {
        const t = types[r.type];
        return { plant: buildPlant(t.name, t, r.variant, knobs.detail), kind: t.all ? 0 : t.base + r.variant + 1 };
      });
      const whole = mergePlants(made);
      const geometry = plantGeometry(whole);
      members.forEach((r, i) => {
        Object.assign(r, { geometry, triangles: whole.triangles, closeGeometry: null, shadeGeometry: null });
        measure(r, types[r.type].name === 'hedgeEnd' ? whole : made[i].plant);
      });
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
      Object.assign(r, { radius, mid: top / 2 - 0.2, half: top / 2 + 0.2, reach: Math.hypot(radius, top / 2 + 0.2), mean: r.parts[0].row.mean, trunkR: 0, height: 1, crownR: 1, bottom: 0, star: 0, split: 0, triangles: 0 });
    }
    return list;
  }

  function measure(r, p) {
    const t = plants.types[r.type];
    r.parts = [{ geometry: r.geometry, x: 0, z: 0, turn: 0, scale: 1 }];
    Object.assign(r, { radius: p.radius * 1.03, mid: (p.y0 + p.y1) / 2, half: ((p.y1 - p.y0) / 2) * 1.03, mean: meanColour(p) });
    r.reach = Math.hypot(r.radius, r.half);
    Object.assign(r, { trunkR: t.trunkR, height: t.height, crownR: t.crownR, bottom: t.proxy[0], star: t.proxy[1], split: t.proxy[0] > 0.6 ? t.height * (t.proxy[0] - 0.1) : 0 });
    r.stem = r.split ? 1.08 * widthBelow(p, r.split) : r.radius;
  }

  /** All shrubs cast the shadow of one heap of leaves, stretched to their size: one draw a cascade instead of eight. */
  let shade = null;
  function shrubShade() {
    if (!shade) {
      const t = plants.types[plants.id.lentisk];
      const p = buildPlant(t.name, t, 0, DETAIL.SHADE);
      for (let i = 0; i < p.position.length; i += 3) {
        p.position[i] /= t.crownR;
        p.position[i + 1] /= t.height;
        p.position[i + 2] /= t.crownR;
      }
      p.kind = new Uint8Array(p.cell.length).fill(255);
      shade = { shadeGeometry: plantGeometry(p), shadeTriangles: p.triangles };
    }
    return shade;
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

  /** Average colour of a surface class as the ground is painted. */
  function groundColour(name) {
    const { terrain } = ctx.systems;
    if (terrain) return terrain.surfaceLook(name).color;
    return new Color().fromArray(linear(ctx.world.classes.surface[ctx.world.ids.surface[name]].color));
  }

  /** Once a picture is on the GPU its copy in memory goes (16 MB for all). A lost context has the systems made anew, pictures and all. */
  function giveBack(t) {
    t.onUpdate = () => {
      t.onUpdate = null;
      t.image.data = null;
      for (const level of t.mipmaps) level.data = null;
    };
  }

  function leafTexture(levels, field, format, name) {
    const mipmaps = field === 'data' ? levels : levels.map((l) => ({ data: l[field], width: l.width, height: l.height }));
    const t = new DataTexture(mipmaps[0].data, mipmaps[0].width, mipmaps[0].height, format, UnsignedByteType);
    t.name = name;
    t.mipmaps = mipmaps;
    t.generateMipmaps = false;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = knobs.detail ? 4 : 1;
    t.colorSpace = NoColorSpace;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    giveBack(t);
    ctx.gfx.track(name, mipmaps.reduce((sum, l) => sum + l.data.byteLength, 0));
    return t;
  }

  function barkTexture(data, res) {
    const t = new DataArrayTexture(data, res, res, BARKS.length);
    t.name = 'flora.bark';
    t.format = RGBAFormat;
    t.type = UnsignedByteType;
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 4;
    t.colorSpace = NoColorSpace;
    t.needsUpdate = true;
    giveBack(t);
    ctx.gfx.track('flora.bark', (data.byteLength * 4) / 3);
    return t;
  }

  /** What the shared vertices of all levels take. */
  function meshBytes() {
    let sum = 0;
    for (const g of new Set(rows.flatMap((r) => (r.clump ? [] : [r.geometry, r.closeGeometry, r.shadeGeometry])))) {
      if (!g) continue;
      for (const name in g.attributes) sum += g.attributes[name].array.byteLength;
      sum += g.index.array.byteLength;
    }
    return sum;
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
    // Clumps have no split in their pictures: two triangles do.
    const pictures = (name, capacity, order, geometry = impostorGeometry()) => {
      const p = new PictureField('flora.' + name, geometry, materials.impostor, Math.ceil(capacity), { receive: knobs.casters > 0, order });
      root.add(p.mesh);
      return p;
    };
    const placed = Math.min(counts.trees, ring.tiles * max.tile.trees) + 256;
    const density = Math.max(1, tune.density);
    const stream = (kind, r, geometry, material, capacity, receive = true) => {
      const s = new StreamPool(`flora.${kind}.${plants.types[r.type].name}${r.variant}`, geometry, material, capacity, { receive });
      s.mesh.renderOrder = ORDER[kind] || 0;
      root.add(s.mesh);
      return s;
    };
    // Only the shadow pass draws them: no instances outside it (DESIGN 4.4, shadow policy).
    // Leaf by leaf in the near cascade, where a texel is 2 to 5 cm; all trees as proxies in the others, those with leaves of their own come last.
    const near0 = ctx.gfx.lights.sun.shadow.getCamera(0);
    const onlyInShadow = (c, material, leaves) => {
      c.mesh.castShadow = true;
      c.shadowOnly = true;
      onlyShadow(c.mesh, ctx.gfx.lights.sun.shadow);
      c.mesh.customDepthMaterial = material.userData.depthMaterial;
      c.mesh.onAfterRender = () => {};
      c.geometry.instanceCount = 0;
      c.mesh.onBeforeShadow = (_r, _s, _c, view) => {
        c.geometry.instanceCount = c.cold ? c.n || 1 : view === near0 ? (leaves ? c.n : c.far) : leaves ? 0 : c.n;
      };
      c.mesh.onAfterShadow = () => {
        c.geometry.instanceCount = 0;
        c.cold = false;
      };
    };
    /** One pool for all rows with the same geometry. `make(row)` may refuse with null. */
    const perGeometry = (key, make) => {
      const made = new Map();
      const of = rows.map((r) => {
        if (!r[key] || r.clump) return null;
        if (!made.has(r[key])) made.set(r[key], make(r));
        return made.get(r[key]);
      });
      return { of, all: [...made.values()].filter(Boolean) };
    };
    const near = perGeometry('geometry', (r) => stream('near', r, r.geometry, materials.mesh, r.dress ? DRESS_MOST : Math.min(1500, Math.ceil(knobs.nearTriangles / r.triangles) + 1)));
    const close = perGeometry('closeGeometry', (r) => (knobs.close ? stream('close', r, r.closeGeometry, materials.mesh, Math.min(150, Math.ceil(knobs.closeTriangles / r.closeTriangles) + 1)) : null));
    const leafy = perGeometry('shadeGeometry', (r) => {
      if (!knobs.leafy) return null;
      const s = stream('leafy', r, r.shadeGeometry, materials.leafCaster.userData.unseen, Math.min(400, Math.ceil(knobs.leafy.triangles / r.shadeTriangles) + 1), false);
      onlyInShadow(s, materials.leafCaster, true);
      return s;
    });
    const plantsPool = pictures('plants', placed + Math.ceil(ring.quads * quad * WILD_MAX * knobs.wild * density), ORDER.plants);
    const clumpsPool = pictures('clumps', Math.min((ring.tiles * 4 * quad * knobs.canopy * density) / SCRUB_CLUMPS ** 2, 40000) + farBlock.n, ORDER.clumps, quadGeometry());
    clumpsPool.hidden = new Uint8Array(world.tilesX * world.tilesZ);
    pools = {
      pictures: [plantsPool, clumpsPool], clumps: clumpsPool,
      placed: new PictureShare(plantsPool),
      wild: new PictureShare(plantsPool),
      canopy: new PictureShare(clumpsPool),
      far: new PictureShare(clumpsPool),
      // By row; and each once in `meshes`, `twigs`, `shades`.
      near: near.of, close: close.of, leafy: leafy.of,
      meshes: near.all, twigs: close.all, shades: leafy.all,
      blobs: null,
      caster: null,
    };
    pools.far.add(farBlock);
    if (knobs.casters) {
      const c = new StreamPool('flora.casters', casterGeometry(), materials.caster.userData.unseen, knobs.casters, { receive: false });
      c.far = 0;                                    // proxies of the trees without leaves of their own
      onlyInShadow(c, materials.caster, false);
      pools.caster = c;
      root.add(c.mesh);
    }
    if (knobs.blobs) {
      pools.blobs = new StreamPool('flora.blobs', quadGeometry(), materials.blob, knobs.blobs, { receive: false });
      pools.blobs.mesh.renderOrder = ctx.gfx.layers.DECAL;
      root.add(pools.blobs.mesh);
    }
    if (knobs.grass) {
      grass = new GrassField({ ...knobs.grass, scatter, material: materials.grass, gridAt });
      ground = new GroundColours(ctx, GRASS.map((g) => g.surface), knobs.grass.radius, groundColour);
      ctx.gfx.track('flora.ground', ground.bytes);
      materials.uniforms.uGround.value = ground.target.texture;
      materials.uniforms.uGrassReach.value = knobs.grass.radius;
      grass.pool.mesh.renderOrder = ORDER.grass;
      root.add(grass.pool.mesh);
    }
    if (knobs.cover) {
      cover = new GroundCover({ ...knobs.cover, scatter, material: materials.cover, gridAt });
      cover.pool.mesh.renderOrder = ORDER.cover;
      root.add(cover.pool.mesh);
    }
  }

  function dropPools() {
    if (!pools) return;
    for (const p of [...pools.pictures, pools.caster, pools.blobs, ...pools.meshes, ...pools.twigs, ...pools.shades]) if (p) p.dispose();
    pools = null;
    cold.length = 0;
    own = null;
    if (cover) cover.dispose();
    cover = null;
    if (grass) grass.dispose();
    grass = null;
    if (ground) ground.dispose();
    ground = null;
    ctx.gfx.untrack('flora.ground');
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
    const side = ctx.world.tileSize / 2 / CELLS;
    for (let q = 0; q < 4; q++) {
      const rect = quadRect(tile, q);
      placed.push(intoCells(scatter.placed(tile.data, q, rect), side, REACH));
      yield;
      canopy.push(intoCells(scatter.canopy(grid, rect, knobs.canopy * tune.density), side, REACH));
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
    hideFar(tile, 1);
    for (let q = 0; q < 4; q++) if (rec.wild[q]) showQuad(rec, q);
    touch();
  }

  /** The far clumps of a tile give way to its own, as the mask says. */
  function hideFar({ ix, iz }, on) {
    pools.clumps.hidden[ix + iz * ctx.world.tilesX] = on;
    pools.clumps.dirty = true;
  }

  /** LOD0 of a quadrant: its single wild trees and shrubs. */
  function* quadJob(rec, q) {
    const grid = yield* gridOf(rec);
    const block = intoCells(yield* scatter.wild(grid, quadRect(rec.tile, q), knobs.wild * tune.density), ctx.world.tileSize / 2 / CELLS, REACH);
    yield;
    const dress = yield* scatter.dress(rec.tile.data, grid, q, quadRect(rec.tile, q), knobs.dress.density * Math.min(1, tune.density));
    if (rec.dead) return;
    rec.dress[q] = dress;
    rec.wild[q] = block;
    if (rec.shown) showQuad(rec, q);                // else it waits for the LOD1 of its tile
  }

  /** Swap: single trees in, and the clumps give way to them within the LOD0 radius. */
  function showQuad(rec, q) {
    rec.wildSlots[q] = pools.wild.add(rec.wild[q]);
    pools.canopy.setMode(rec.canopySlots[q], MODE.CLUMP);
    touch();
  }

  function hideQuad(rec, q) {
    if (rec.wildSlots[q]) {
      pools.wild.remove(rec.wildSlots[q]);
      pools.canopy.setMode(rec.canopySlots[q], MODE.CLUMP_ALONE);
      touch();
    }
    rec.wildSlots[q] = null;
    rec.wild[q] = null;
    rec.dress[q] = null;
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
      wild: [null, null, null, null], dress: [null, null, null, null], wildSlots: [null, null, null, null], turn: [0, 0, 0, 0],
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
    hideFar(tile, 0);
    if (!rec.shown) return;
    rec.shown = false;
    shown.splice(shown.indexOf(rec), 1);
    for (const s of rec.placedSlots) pools.placed.remove(s);
    for (const s of rec.canopySlots) pools.canopy.remove(s);
    touch();
  }

  function* farJob() {
    const k = Math.sqrt(Math.max(0.05, tune.density));
    const { bounds, tileSize, tilesX } = ctx.world;
    const block = yield* scatter.far(knobs.far / k, knobs.farScrub / k);
    yield;
    return intoCells(block, tileSize / 2, 2 * REACH, (x, z) => Math.floor((x - bounds.xMin) / tileSize) + Math.floor((z - bounds.zMin) / tileSize) * tilesX);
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
      if (ctx.game?.phase === 'play') {
        cold.push(...pools.meshes, ...pools.twigs, ...pools.shades);
        for (const p of cold) p.warm(false);
      }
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
    touch();
    const { lod0Radius, lod1Radius } = ctx.config.knobs;
    const u = materials.uniforms;
    u.uFade.value.z = Math.max(20, lod0Radius - WILD_FADE);
    u.uFade.value.w = lod0Radius;
    u.uRing.value.set(lod1Radius * 0.84, lod1Radius);
    u.uFloraTaps.value = knobs.taps;
    u.uFloraFine.value = knobs.fine ? 1 : 0;
    if (cover) u.uCoverFade.value.set(cover.radius * 0.62, cover.radius * 0.98);
  }

  /** Fills `hit` with the blocks of single plants, or of the dressing, within `reach` metres of (x, z). Allocates nothing. */
  function blocksNear(x, z, reach, dress = false) {
    const before = hit.n;
    hit.n = 0;
    for (let i = 0; i < shown.length; i++) {
      const rec = shown[i];
      const { tile } = rec;
      if (rectDistance(x, z, tile.x0, tile.z0, tile.x1, tile.z1) > reach) continue;
      for (let q = 0; q < 4; q++) {
        if (dress) {
          const d = rec.dress[q];
          if (d && d.n && rec.wildSlots[q] && rectDistance(x, z, d.x0, d.z0, d.x1, d.z1) <= reach) put(d, d.n);
          continue;
        }
        const b = rec.placed[q];
        if (rectDistance(x, z, b.x0, b.z0, b.x1, b.z1) > reach) continue;
        if (b.n) put(b, rec.placedSlots[q].count);
        if (rec.wildSlots[q] && rec.wildSlots[q].count) put(rec.wild[q], rec.wildSlots[q].count);
      }
    }
    if (own) put(dress ? own.dress : own.block, dress ? own.dress.n : own.slots.count);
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
        if (k < n) bins[k] += weigh(b[4 * i + 1] | 0, k);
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
  const shadeOf = (row) => rows[row].shadeTriangles || 0;
  const closeOf = (row) => rows[row].closeTriangles || 0;
  const casts = (row, bin) => (!rows[row].dress && (bin * BIN < SHRUB_SHADOW || plants.types[rows[row].type].form !== 'shrub') ? 1 : 0);
  /** 0 below a, 1 above b, straight between. */
  const rise = (a, b, v) => Math.min(1, Math.max(0, (v - a) / (b - a)));
  /** The same in steps too small to see: the camera of somebody who stands still sways by millimetres, and no pool is sent again for that. */
  const fading = (a, b, v) => Math.floor(rise(a, b, v) * FADES) / FADES;

  /** Is plant i of a block in view? */
  function inView({ a, b }, i) {
    const { planes } = frustum;
    const m = rows[b[4 * i + 1] | 0];
    const s = a[4 * i + 3];
    const px = a[4 * i];
    const cy = a[4 * i + 1] + m.mid * s;
    const pz = a[4 * i + 2];
    const reach = m.reach * s + 0.5;
    for (let k = 0; k < 4; k++) {
      const { normal, constant } = planes[k];
      if (normal.x * px + normal.y * cy + normal.z * pz + constant <= -reach) return false;
    }
    return true;
  }

  /**
   * Meshes of this frame. Levels hand over in two halves of a band: first the cards of the next level grow, then
   * those of the old one shrink away, so that there is never less of the plant than there should be.
   */
  function chooseNear(camera) {
    const { x, y, z } = camera.position;
    let same = !seen.stale && seen.settled;
    const view = camera.matrixWorld.elements;
    const lens = camera.projectionMatrix.elements;
    for (let k = 0; k < 16; k++) {
      if (seen.view[k] === view[k] && seen.view[16 + k] === lens[k]) continue;
      same = false;
      seen.view[k] = view[k];
      seen.view[16 + k] = lens[k];
    }
    if (same) return;
    const most = tune.near ?? knobs.near;
    if (seen.stale || !(Math.abs(x - seen.x) + Math.abs(z - seen.z) < 1)) {
      seen.x = x;
      seen.z = z;
      seen.allowed = radiusFor(x, y, z, most, knobs.nearTriangles, trianglesOf);
      seen.twigs = knobs.close ? radiusFor(x, y, z, Math.min(knobs.close, seen.allowed * 0.7), knobs.closeTriangles, closeOf) : 0;
    }
    seen.stale = false;
    const { allowed } = seen;
    // Shrinks at once (the pools are sized by the budget), grows slowly, so that nothing pops.
    nearRadius = Math.min(allowed, nearRadius + 0.4);
    const twigs = Math.min(seen.twigs, nearRadius * 0.7);
    closeRadius = Math.min(twigs, closeRadius + 0.2);
    seen.settled = nearRadius === allowed && closeRadius === twigs;
    materials.uniforms.uFade.value.x = nearRadius * NEAR_FADE;
    materials.uniforms.uFade.value.y = nearRadius;
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection, camera.coordinateSystem, camera.reversedDepth);
    for (const p of pools.meshes) p.begin();
    for (const p of pools.twigs) p.begin();
    const nearMid = nearRadius * (1 + NEAR_FADE) / 2;
    const closeMid = closeRadius * (1 + CLOSE_FADE) / 2;
    const { rings } = chosen;
    rings.clear();
    let picked = 0;
    blocksNear(x, z, nearRadius);
    for (let h = 0; h < hit.n; h++) {
      const block = hit.blocks[h];
      const count = hit.counts[h];
      const { a, b } = block;
      for (let i = 0; i < count; i++) {
        const px = a[4 * i]; const py = a[4 * i + 1]; const pz = a[4 * i + 2];
        const d2 = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
        if (d2 >= nearRadius * nearRadius || !inView(block, i)) continue;
        const d = Math.sqrt(d2);
        const e = rings.addTo(Math.min(rings.head.length - 1, Math.floor(d / rings.width)));
        if (e === chosen.i.length) {
          const [more, far] = [new Int32Array(2 * e), new Float32Array(2 * e)];
          more.set(chosen.i);
          far.set(chosen.d);
          chosen.i = more;
          chosen.d = far;
        }
        if (e === chosen.block.length) chosen.block.push(block);
        else chosen.block[e] = block;
        picked = e + 1;
        chosen.i[e] = i;
        chosen.d[e] = d;
      }
    }
    // The nearest first: what stands behind them is then hidden before it is shaded.
    for (let r = 0; r < rings.head.length; r++) {
      for (let e = rings.head[r]; e >= 0; e = rings.next[e]) {
        const block = chosen.block[e];
        const i = chosen.i[e];
        const d = chosen.d[e];
        const row = block.b[4 * i + 1] | 0;
        if (pools.close[row] && d < closeRadius) {
          const twigs = 1 - fading(closeMid, closeRadius, d);
          if (twigs > 0) pools.close[row].push(block, i, d < closeMid ? 1 : -twigs);
          const share = fading(closeRadius * CLOSE_FADE, closeMid, d);
          if (share > 0) pools.near[row].push(block, i, d < closeMid ? -share : share);
        } else pools.near[row].push(block, i, 1.001 - fading(nearMid, nearRadius, d));
      }
    }
    for (let e = 0; e < picked; e++) chosen.block[e] = null;       // keep no block of a tile that left
    const { radius } = knobs.dress;
    blocksNear(x, z, radius, true);
    for (let h = 0; h < hit.n; h++) {
      const block = hit.blocks[h];
      const count = hit.counts[h];
      const { a, b } = block;
      for (let i = 0; i < count; i++) {
        const px = a[4 * i]; const py = a[4 * i + 1]; const pz = a[4 * i + 2];
        const d2 = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
        if (d2 >= radius * radius || !inView(block, i)) continue;
        pools.near[b[4 * i + 1] | 0].push(block, i, 1.001 - fading(radius * 0.72, radius, Math.sqrt(d2)));
      }
    }
    for (const p of pools.meshes) p.end();
    for (const p of pools.twigs) p.end();
  }

  /** Low: the stains under the nearest trees. */
  function chooseBlobs({ x, y, z }) {
    const p = pools.blobs;
    const r2 = nearRadius * nearRadius;
    // Low has no casters, and so the mark to itself. Half a metre is nothing at the edge of their circle, and a standing camera sways.
    if (!casterAt.dirty && seen.settled && Math.abs(casterAt.x - x) + Math.abs(casterAt.z - z) < BLOB_STEP) return;
    casterAt.x = x;
    casterAt.z = z;
    casterAt.dirty = false;
    p.begin();
    p.fresh = true;
    blocksNear(x, z, nearRadius);
    const { world } = ctx;
    for (let h = 0; h < hit.n; h++) {
      const { a, b } = hit.blocks[h];
      for (let i = 0; i < hit.counts[h] && p.n < p.capacity; i++) {
        const px = a[4 * i]; const py = a[4 * i + 1]; const pz = a[4 * i + 2];
        if ((px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2 >= r2) continue;
        const row = b[4 * i + 1];
        const reach = 0.7 * rows[row].crownR * a[4 * i + 3];
        const o = 8 * p.n++;
        p.data[o] = px; p.data[o + 1] = py; p.data[o + 2] = pz; p.data[o + 3] = a[4 * i + 3];
        p.data[o + 4] = (world.heightAt(px + reach, pz) - world.heightAt(px - reach, pz)) / (2 * reach);
        p.data[o + 5] = (world.heightAt(px, pz + reach) - world.heightAt(px, pz - reach)) / (2 * reach);
        p.data[o + 6] = row; p.data[o + 7] = b[4 * i];
      }
    }
    p.end();
  }

  /** What presses the grass down: what `press()` was given, then the player's vehicle and the nearest others. */
  function pressGrass({ x, z }) {
    const { value } = materials.uniforms.uPush;
    let n = 0;
    for (const p of pressed) if (n < value.length) value[n++].set(p.x, p.z, p.r, p.strength ?? 1);
    const list = ctx.systems.vehicles?.list;
    if (list) n = pressVehicles(value, n, list, x, z, knobs.grass.radius + 3);
    for (; n < value.length; n++) value[n].set(0, 0, 0, 0);
  }

  function chooseCasters({ x, y, z }) {
    const c = pools.caster;
    if (!c) return;
    if (!casterAt.dirty && Math.hypot(x - casterAt.x, z - casterAt.z) < CASTER_STEP) return;
    casterAt.x = x;
    casterAt.z = z;
    casterAt.dirty = false;
    const reach = radiusFor(x, y, z, Math.min(ctx.config.knobs.shadowDistance + 20, bins.length * BIN), knobs.casters, casts);
    const leafy = radiusFor(x, y, z, knobs.leafy.radius, knobs.leafy.triangles, shadeOf);
    for (const p of pools.shades) p.begin();
    c.begin();
    blocksNear(x, z, reach);
    // Twice over the same plants: the proxies of those with leaves of their own go to the end of the list.
    for (let pass = 0; pass < 2; pass++) {
      const last = pass === 1;
      if (last) c.far = c.n;
      for (let h = 0; h < hit.n; h++) {
        const block = hit.blocks[h];
        const count = hit.counts[h];
        const { a, b } = block;
        for (let i = 0; i < count; i++) {
          const d = Math.sqrt((a[4 * i] - x) ** 2 + (a[4 * i + 1] - y) ** 2 + (a[4 * i + 2] - z) ** 2);
          if (d >= reach) continue;
          const row = b[4 * i + 1] | 0;
          const leaves = d < leafy && pools.leafy[row] && (plants.types[rows[row].type].form !== 'shrub' || d < leafy * SHRUB_LEAVES);
          if (!!leaves !== last || (!leaves && !casts(row, Math.floor(d / BIN)))) continue;
          if (leaves) pools.leafy[row].push(block, i);
          c.push(block, i);
        }
      }
    }
    c.end(false);
    for (const p of pools.shades) p.end(false);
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
      if (pools[name].used !== n) bad.push(`${name}: ${pools[name].used} pictures kept, ${n} owned`);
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
    /** Sum over the pools of a level; `of(row)` = what one instance counts. */
    const sum = (of, weigh) => {
      const seen = new Set();
      return of.reduce((n, p, i) => {
        if (!p || seen.has(p)) return n;
        seen.add(p);
        return n + p.n * weigh(rows[i]);
      }, 0);
    };
    return {
      tiles: shown.length,
      placed: pools.placed.used, wild: pools.wild.used, canopy: pools.canopy.used, far: pools.far.used,
      dropped: pools.pictures[0].dropped + pools.pictures[1].dropped,
      capacity: { plants: pools.pictures[0].capacity, clumps: pools.pictures[1].capacity },
      drawn: { plants: pools.pictures[0].pool.n, clumps: pools.pictures[1].pool.n, cover: cover ? cover.pool.n : 0 },
      near: sum(pools.near, (r) => (r.dress ? 0 : 1)), nearRadius: Math.round(nearRadius * 10) / 10,
      nearTriangles: sum(pools.near, (r) => r.triangles),
      close: sum(pools.close, () => 1), closeRadius: Math.round(closeRadius * 10) / 10,
      closeTriangles: sum(pools.close, (r) => r.closeTriangles),
      dress: sum(pools.near, (r) => (r.dress ? 1 : 0)),
      casters: pools.caster ? pools.caster.n : 0, leafy: sum(pools.leafy, () => 1), cover: cover ? cover.live : 0,
      shadowTriangles: (pools.caster ? pools.caster.far * 14 : 0) + sum(pools.leafy, (r) => r.shadeTriangles),
      grass: grass ? grass.pool.n : 0, bakes, species,
    };
  }

  /**
   * Put single plants anywhere, for tests and contact sheets; null removes them.
   * @param {{ type: string, x: number, z: number, y?: number, scale?: number, turn?: number, variant?: number, tint?: number }[] | null} list
   */
  function plant(list) {
    checkPlants(list, plants);
    if (own) pools.placed.remove(own.slots);
    own = null;
    touch();
    if (!list || !list.length) return 0;
    const block = new Block({ x0: 0, z0: 0, x1: 0, z1: 0 });
    const dress = new Block({ x0: 0, z0: 0, x1: 0, z1: 0 });
    for (const p of list) {
      const t = plants.types[plants.id[p.type]];
      (t.dress ? dress : block).add(p.x, p.y ?? ctx.world.heightAt(p.x, p.z), p.z, p.scale ?? 1, p.turn ?? 0, rowOf(t, p.variant ?? 0), p.tint ?? 0.5, MODE.PLACED);
    }
    intoCells(block.done(), 1e6, REACH);
    dress.done();
    own = { block, dress, slots: pools.placed.add(block) };
    return own.slots.count + dress.n;
  }

  /**
   * Things that press the grass down, instead of the nearest vehicles taking all four places.
   * @param {{ x: number, z: number, r: number, strength?: number }[] | null} list the first four count; kept until the next call
   */
  function press(list) {
    const next = checkPress(list);
    pressed.length = 0;
    pressed.push(...next);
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
    labels.updateMatrixWorld(true);
    return labels.children.length;
  }

  // --- system --------------------------------------------------------------------------------------

  return {
    id: 'flora',

    async init() {
      const { world, config, events, gfx, scheduler, debug } = ctx;
      knobs = knobsOf(config);
      plants = plantTypes(world.classes.treeSpecies);
      scatter = createScatter(world, plants, ctx.rng.hash('flora'));
      const job = (fn, name) => scheduler.add(fn, { priority: 1, label: 'flora.' + name });
      const levels = await job(() => leafAtlasJob(knobs.leaf, knobs.detail > 0), 'atlas');
      leaf = leafTexture(levels, 'data', RGBAFormat, 'flora.leaf');
      if (knobs.detail) leafNormal = leafTexture(levels, 'normal', RGFormat, 'flora.leafNormal');
      if (knobs.bark) bark = barkTexture(await job(() => barkJob(knobs.bark), 'bark'), knobs.bark);
      rows = await job(buildRows, 'plants');
      const far = await job(farJob, 'far');
      materials = createMaterials(ctx, {
        leaf, leafNormal: leafNormal || null, bark: bark || null, rows, drawn: plants.drawn, sway: knobs.sway, blobs: knobs.blobs > 0,
        grassRows: knobs.grass ? GRASS : null,
        coverRows: knobs.cover ? COVERS.map((c) => ({ ...c, cellId: CELL[c.cell], rgb1: linear(c.c1), rgb2: linear(c.c2) })) : null,
      });
      impostors = bakeImpostors(ctx, rows.slice(0, plants.drawn), leaf, knobs.cell);
      bakes++;
      for (const r of rows) if (r.geometry) r.geometry.dispose();      // the pools upload the same arrays again
      gfx.track('flora.meshes', meshBytes());
      gfx.track('flora.impostors', impostors.bytes);
      materials.uniforms.uImpostorColour.value = impostors.colour;
      materials.uniforms.uImpostorNormal.value = impostors.normal;
      materials.uniforms.uImpostorGrid.value.copy(impostors.grid);
      nearRadius = knobs.near;
      closeRadius = knobs.close;
      buildPools(far);
      setDistances();
      ctx.scene.add(root);
      stay(root);

      loadPaths();
      events.on('tile:enter', onEnter);
      events.on('quad:lod', onLod);
      events.on('tile:exit', onExit);
      events.on('game:teleport', () => {
        touch();
        nearRadius = knobs.near;
        closeRadius = knobs.close;
        fresh = true;
      });
      events.on('quality:change', ({ quality, prev }) => {
        if ((quality === 'low') !== (prev === 'low')) return;           // core re-creates us then
        knobs = knobsOf(config);
        nearRadius = knobs.near;
        closeRadius = knobs.close;
        rebuild();
      });

      debug.register('flora.density', async (k = 1) => {
        tune.density = Math.min(4, Math.max(0, k));
        await ctx.stream.drain(rebuild());
        await ctx.stream.settle();
      });
      debug.register('flora.lod', (near = null) => {
        tune.near = near === null ? null : Math.min(bins.length * BIN, Math.max(0, near));
        touch();
        nearRadius = tune.near ?? knobs.near;
        closeRadius = knobs.close;
        return { near: nearRadius, wild: materials.uniforms.uFade.value.w, ring: materials.uniforms.uRing.value.y };
      });
      debug.register('flora.ids', showIds);
      debug.register('flora.wind', (on = tune.wind) => {
        tune.wind = !!on;
        return windTime;
      });
      debug.register('flora.show', (on = true) => { root.visible = !!on; });
      ctx.i18n?.register('knobs', { en: { name: { 'flora-grass': 'Blades of grass' } }, pt: { name: { 'flora-grass': 'Folhas de relva' } } });
      unregister = gfx.knobs?.register({
        id: 'flora.grass', system: 'flora', label: 'knobs.name.flora-grass', levels: ['knobs.level.on', 'knobs.level.off'],
        start: { medium: 0, high: 0, ultra: 0 }, saves: [null, { triangles: 25000, calls: 2, share: 0.015 }], ready: () => !!pools,
        apply(level) { blades = level === 0; },
      });
      debug.register('flora.count', count);
      debug.register('flora.check', check);
      debug.register('flora.plant', plant);
      debug.register('flora.press', press);
    },

    update(dt) {
      if (tune.wind) windTime = (windTime + dt) % 3600;
    },

    preRender() {
      if (!pools) return;
      materials.uniforms.uFloraTime.value = windTime;
      for (let i = 0; i < 3 && cold.length; i++) cold.pop().warm();
      chooseNear(ctx.camera);
      chooseCasters(ctx.camera.position);
      if (pools.blobs) chooseBlobs(ctx.camera.position);
      for (const p of pools.pictures) p.update(ctx.camera, frustum, materials.uniforms.uFade.value, materials.uniforms.uRing.value.y);
      const all = fresh || ctx.flags?.test;
      fresh = false;
      if (cover) cover.update(ctx.camera, frustum, all ? Infinity : 3);
      if (grass && !blades) grass.pool.mesh.visible = false;       // the ground under it is green too
      if (grass && blades) {
        if (grass.pool.n) grass.pool.mesh.visible = true;
        const { uGroundAt } = materials.uniforms;
        uGroundAt.value.w = Math.max(1, ctx.gfx.height * ctx.gfx.pixelRatio);
        ground.update(ctx.camera.position, uGroundAt.value);
        pressGrass(ctx.camera.position);
        grass.update(ctx.camera, frustum, all ? Infinity : 10);
      }
    },

    count,
    check,
    plant,
    press,
    /** Names of all plant types; the first ones are the `treeSpecies`, in the order of their ids. */
    get typeNames() { return plants.types.map((t) => t.name); },

    dispose() {
      disposed = true;
      unregister?.();
      showIds(false);
      for (const rec of [...records.values()]) onExit(rec);
      dropPools();
      for (const r of rows) for (const g of [r.geometry, r.closeGeometry, r.shadeGeometry]) if (g) g.dispose();
      // Core also calls this after an `init` that failed half-way.
      if (materials) materials.dispose();
      for (const t of [leaf, leafNormal, bark]) if (t) t.dispose();
      if (impostors) impostors.dispose();
      for (const name of ['leaf', 'leafNormal', 'bark', 'impostors', 'meshes', 'ground']) ctx.gfx.untrack('flora.' + name);
      ctx.scene.remove(root);
      root.clear();
    },
  };
}

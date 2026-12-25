/**
 * terrain: the ground of the whole world (DESIGN 6, 6.4). Roads, pavements, squares, sand and grass are surface
 * classes painted on one height field. Documentation: docs/systems/terrain.md.
 *
 * Public API: `surfaceLook(name)`, `surfaceMaterial(name, params)`, `check()`, `count()`, `vertices(key, q)`.
 * Events consumed: tile:enter, quad:lod, tile:exit, quality:change. Emits none.
 * Debug commands: terrain.showClasses, terrain.wireframe, terrain.tint, terrain.atlas, terrain.check, terrain.count,
 * terrain.vertices, terrain.sizes, terrain.overview.
 * Tier knobs: `KNOBS` below, plus core's `terrainStep1`, `terrainStepFar` and ring radii.
 */
import {
  BatchedMesh, BufferAttribute, BufferGeometry, Color, DataTexture, GLSL3, Group,
  LinearFilter, Mesh, NearestFilter, NoColorSpace, PlaneGeometry, RGBAFormat, ShaderMaterial, SRGBColorSpace, Texture, UnsignedByteType, UnsignedShort4444Type,
  Vector3, Vector4, WebGLArrayRenderTarget,
} from 'three';
import { rectDistance } from '../stream.js';
import { acquireMatlib } from '../../gfx/matlib/index.js';
import { cullPieces, stay } from '../buildings/culling.js';
import { Decals } from './decals.js';
import { Facts, patternPlaces } from './facts.js';
import { backdropRings, farChunk, highest, patchIndex, patchSize, patchVertices, roadNodes } from './grid.js';
import { LOOKS, classUniforms, detailMeans, flatColours, hasLook, meanColour } from './looks.js';
import { ID_SIZE, MARGIN0, MARGIN1, Pool, familyTable, fillIds, mapSize, ringCapacity } from './maps.js';
import { landOverview } from './overview.js';
import { MapStore, Painter } from './painter.js';
import { backdropShader, farShader, lookShader, nearFragment, nearVertex } from './shader.js';

/**
 * near1024: quadrants up to this distance get 1024² maps (A.6), the other LOD0 quadrants 512².
 * normals: relief in the light. rich: second detail octave, trodden sand, ragged borders of the sand, cliffs from two sides, walls on grass.
 * stones: patterns made of whole stones.
 * rings: drops on standing water. wear: wheel tracks. decals: covers, gullies, trenches … (`LEVELS` in decals.js). fade: where the
 * overview picture takes over, as shares of the LOD1 radius. relief: metres to which normals act.
 * overview: scale of the overview picture. coarse, first, grow: rings of the backdrop (grid.js).
 */
const KNOBS = {
  low: { near1024: 100, normals: false, rich: false, stones: false, rings: false, decals: 'few', wear: true, fade: [0.4, 0.95], relief: 1, overview: 0.5, coarse: 250, first: 250, grow: 1.22 },
  medium: { near1024: 100, normals: true, rich: false, stones: true, rings: false, decals: 'half', wear: true, fade: [0.35, 0.95], relief: 160, overview: 0.6, coarse: 250, first: 150, grow: 1.09 },
  high: { near1024: 150, normals: true, rich: true, stones: true, rings: true, decals: 'full', wear: true, fade: [0.35, 0.95], relief: 220, overview: 0.8, coarse: 125, first: 100, grow: 1.06 },
  ultra: { near1024: 150, normals: true, rich: true, stones: true, rings: true, decals: 'most', wear: true, fade: [0.35, 0.95], relief: 280, overview: 1, coarse: 125, first: 100, grow: 1.05 },
};
/** Skirt depths in metres (A.2). */
const SKIRT = { lod0: 6, lod1: 12, far: 25 };
/** Hysteresis of the stream's rings (4.8) and of the map size, metres. */
const RING_SLACK = 40;
const MAP_SLACK = 20;
/** Faster than this, metres a second, maps are not painted again in their larger size: a road at 60 km/h is no blurrier for it. */
const FAST = 17;
/** Nothing in the game moves faster than this, metres a second: more is a jump to another place. */
const JUMP = 90;
/** Drawn before everything else that is solid: the ribbons of roads (`streets`) lie on it, one place later. */
const EARLY = 2;
/** Sea bed below this depth is not drawn near the camera: no light comes back from there. */
const DEEP = -9;
const TINTS = { lod0: 0x40ff60, lod1: 0xffa030, far: 0x5080ff };

export default function create(ctx) {
  const root = new Group();
  root.name = 'terrain';
  const records = new Map();                        // tile key → record
  let knobs = null;
  let table = null;
  let shared = null;                                // uniform objects used by every material
  let near = null;                                  // meshes, stores and pools of LOD0 and LOD1
  let far = null;
  let painter = null;
  let lib = null;                                   // src/gfx/matlib
  let places = null;                                // where pavements have patterns
  let decals = null;
  let overview = null;
  let under = null;                                 // nodes of the height grid under roads
  let backdropData = null;
  let backdropMesh = null;
  let farMaterial = null;                           // kept over a change of tier: their programs are the same on all but Low
  let backdropMaterial = null;
  let compiling = false;                            // the near ground waits for its programs after a change of tier
  let atlas = null;
  let generation = 0;                               // jobs of an older generation stop at their next yield
  let disposed = false;
  const lastFocus = { x: Infinity, z: Infinity };   // where map sizes were last looked at; Infinity: look again
  let short = false;                                // a quadrant waits for a layer of the other map size
  const pace = { x: 0, z: 0, speed: 0 };            // of the camera, m/s, over about half a second

  const seen = (quality) => KNOBS[quality];
  const u = (value) => ({ value });
  const corner = new Vector3();

  // --- materials -------------------------------------------------------------------------

  function lit(params) {
    return ctx.gfx.litMaterial({ color: 0xffffff, roughness: 1, metalness: 0, ...params });
  }

  function nearMaterial(name, uniforms, holes) {
    const code = nearFragment(ctx.world, knobs, lib, holes);
    const material = ctx.gfx.extendMaterial(lit(), {
      key: `terrain.near.${holes ? 'holes.' : ''}${knobs.rich ? 'rich' : knobs.stones ? 'plain' : 'low'}`,
      uniforms: { ...shared, ...uniforms },
      vertexHead: nearVertex.head, vertexTransform: nearVertex.transform,
      fragmentHead: code.head, fragmentColor: code.color, fragmentEmissive: code.emissive, replace: code.replace,
    });
    material.name = 'terrain.' + name;
    return material;
  }

  // --- near ground -----------------------------------------------------------------------

  /** BatchedMesh with `count` slots of one patch topology; slot k is geometry k and instance k. */
  function slotMesh(name, count, n, material) {
    const { vertices, indices } = patchSize(n);
    const blank = new BufferGeometry();
    blank.setAttribute('position', new BufferAttribute(new Float32Array(3 * vertices), 3));
    blank.setAttribute('normal', new BufferAttribute(new Float32Array(3 * vertices), 3));
    blank.setIndex(new BufferAttribute(patchIndex(n), 1));
    const mesh = new BatchedMesh(count, count * vertices, count * indices, material);
    mesh.name = 'terrain.' + name;
    mesh.sortObjects = false;
    mesh.frustumCulled = false;                     // each patch is culled by itself
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = ctx.gfx.layers.TERRAIN - EARLY;
    mesh.matrixAutoUpdate = false;
    for (let k = 0; k < count; k++) {
      mesh.addInstance(mesh.addGeometry(blank));
      mesh.setVisibleAt(k, false);
    }
    mesh.userData = { index: blank.index, n, culled: cullPieces(mesh) };
    root.add(mesh);
    return mesh;
  }

  /**
   * A second mesh over the buffers of `mesh`, with its own list of what is shown and another material: the quadrants with
   * basins of the ocean need `discard`, which costs hidden-surface removal on tile-based GPUs, so the others go without.
   * BatchedMesh has no such view; the fields used here are those of three 0.187 (terrain.stream tests them).
   */
  function twinMesh(mesh, count, material) {
    const twin = new BatchedMesh(count, 3, 3, material);
    twin.name = mesh.name;                          // whoever looks for the near ground by name finds both
    const own = twin.geometry;
    twin.geometry = mesh.geometry;
    own.dispose();
    twin._geometryInfo = mesh._geometryInfo;
    twin._geometryCount = mesh._geometryCount;
    twin._geometryInitialized = true;
    twin._maxVertexCount = mesh._maxVertexCount;
    twin._maxIndexCount = mesh._maxIndexCount;
    twin._nextVertexStart = mesh._nextVertexStart;
    twin._nextIndexStart = mesh._nextIndexStart;
    for (let k = 0; k < count; k++) {
      twin.addInstance(k);
      twin.setVisibleAt(k, false);
    }
    for (const key of ['sortObjects', 'frustumCulled', 'receiveShadow', 'castShadow', 'renderOrder', 'matrixAutoUpdate']) twin[key] = mesh[key];
    twin.userData.culled = cullPieces(twin);
    root.add(twin);
    return twin;
  }

  function writeSlot(mesh, slot, data) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(data.position, 3));
    g.setAttribute('normal', new BufferAttribute(data.normal, 3));
    g.setIndex(mesh.userData.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    mesh.setGeometryAt(slot, g);
    if (mesh === near?.mesh0) near.twin0.userData.culled.forget();
  }

  function buildNear() {
    const { world, config } = ctx;
    const { lod0Radius, lod1Radius, terrainStep1 } = config.knobs;
    const ts = world.tileSize;
    const half = ts / 2;
    const tiles = world.tilesX * world.tilesZ;
    const inner = ringCapacity(half, knobs.near1024 + MAP_SLACK).all;
    const ring = ringCapacity(half, lod0Radius + RING_SLACK, knobs.near1024);
    const quads = Math.min(ring.all, 4 * tiles);
    const slots1 = Math.min(ringCapacity(ts, lod1Radius + RING_SLACK).all, tiles);
    if (quads > 64 || slots1 > 64) throw new RangeError('terrain: more than 64 patches; raise uTerPatch');
    const big = new MapStore(ctx, 'map1024', 1024, Math.min(inner, quads));
    const small = new MapStore(ctx, 'map512', 512, Math.min(ring.outer, quads) + 1);      // one to spare: a near and a far quadrant change places through it
    const tile = new MapStore(ctx, 'map256', 256, slots1);
    const layers = quads + slots1;
    // Render targets only because three then allocates the layers without a copy of them in memory (18 MB on High).
    const cells = (name, type, filter) => {
      const target = new WebGLArrayRenderTarget(ID_SIZE, ID_SIZE, layers, {
        depthBuffer: false, generateMipmaps: false, format: RGBAFormat, type, minFilter: filter, magFilter: filter, colorSpace: NoColorSpace,
      });
      target.texture.name = 'terrain.' + name;
      return target;
    };
    const idCells = cells('ids', UnsignedByteType, NearestFilter);
    const factCells = cells('facts', UnsignedShort4444Type, LinearFilter);
    const ids = idCells.texture;
    const facts = factCells.texture;
    ctx.gfx.track('terrain.ids', 6 * ID_SIZE * ID_SIZE * layers);

    const patches0 = new Float32Array(4 * 64);
    const patches1 = new Float32Array(4 * 64);
    const radius = lod1Radius;
    const fade = [knobs.fade[0] * radius, knobs.fade[1] * radius, knobs.relief, 0];
    const u0 = {
      uTerPatch: u(patches0), uTerParts: u(1), uTerMapA: u(big.texture), uTerMapB: u(small.texture), uTerIds: u(ids), uTerFacts: u(facts),
      uTerSpan: u(new Vector4(half, MARGIN0, big.size, small.size)), uTerFade: u(new Vector4(...fade)), uTerTint: u(new Color(TINTS.lod0)),
    };
    const u1 = {
      uTerPatch: u(patches1), uTerParts: u(4), uTerMapA: u(tile.texture), uTerMapB: u(tile.texture), uTerIds: u(ids), uTerFacts: u(facts),
      uTerSpan: u(new Vector4(ts, MARGIN1, tile.size, tile.size)), uTerFade: u(new Vector4(...fade)), uTerTint: u(new Color(TINTS.lod1)),
    };
    near = {
      big, small, tile, ids, idCells, factCells, patches0, patches1, u0, u1,
      layers: new Pool(layers), slots0: new Pool(quads), slots1: new Pool(slots1),
      mesh0: slotMesh('lod0', quads, half / world.gridStep, nearMaterial('lod0', u0, false)),
      mesh1: slotMesh('lod1', 4 * slots1, half / terrainStep1, nearMaterial('lod1', u1, false)),
    };
    decals = new Decals(ctx, lib, knobs.decals, root);
    near.twin0 = twinMesh(near.mesh0, quads, nearMaterial('lod0.holes', u0, true));
    near.meshes = [near.mesh0, near.twin0, near.mesh1];
  }

  function disposeNear() {
    near.twin0.geometry = new BufferGeometry();     // the buffers are those of mesh0
    for (const mesh of [near.twin0, near.mesh0, near.mesh1]) {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.material.dispose();
    }
    for (const store of [near.big, near.small, near.tile]) store.dispose();
    near.idCells.dispose();
    near.factCells.dispose();
    decals.dispose();
    decals = null;
    ctx.gfx.untrack('terrain.ids');
    near = null;
  }

  function setPatch(patches, slot, x0, z0, layer, id) {
    patches.set([x0, z0, layer, id], 4 * slot);
  }

  /** What `fillIds` made of a quadrant or a tile, to its layer. */
  function uploadIds(n, layer, { ids, texels }) {
    const { renderer } = ctx;
    corner.set(0, 0, layer);
    for (const [target, texture] of [[n.idCells, ids], [n.factCells, texels]]) {
      renderer.initRenderTarget(target);
      renderer.copyTextureToTexture(texture, target.texture, null, corner);
    }
  }

  // --- jobs ------------------------------------------------------------------------------

  /** Work buffers of finished jobs, a megabyte each: at most two jobs are half done at a time. A cancelled job simply lets go of its own. */
  const spare = [];
  const takeFacts = () => {
    if (spare.length) return spare.pop();
    const facts = new Facts(ID_SIZE);
    facts.ids = new DataTexture(new Uint8Array(4 * ID_SIZE * ID_SIZE), ID_SIZE, ID_SIZE, RGBAFormat, UnsignedByteType);
    facts.texels = new DataTexture(new Uint16Array(ID_SIZE * ID_SIZE), ID_SIZE, ID_SIZE, RGBAFormat, UnsignedShort4444Type);
    return facts;
  };

  /** Whether a pool, a pond or a stream lies in a quadrant: only then does it need holes. */
  function watery(tile, r, half) {
    const { surf } = tile.data;
    for (let p = 0; p < surf.count; p++) {
      const b = 4 * p;
      if (table[surf.cls[p]].family !== 2) continue;
      if (surf.bbox[b] <= r.x0 + half && surf.bbox[b + 2] >= r.x0 && surf.bbox[b + 1] <= r.z0 + half && surf.bbox[b + 3] >= r.z0) return true;
    }
    const { world } = ctx;
    const g = world.gridStep;
    for (let z = r.z0; z <= r.z0 + half; z += g) for (let x = r.x0; x <= r.x0 + half; x += g) if (table[world.coverAt(x, z)].family === 2) return true;
    return false;
  }

  /** LOD1 of a whole tile, then the hand-over from the far field in one go (S5). */
  function* tileJob(rec, turn) {
    const { world } = ctx;
    const { tile } = rec;
    const n = near;
    const stale = () => turn !== generation;
    if (stale()) return;
    const ts = world.tileSize;
    const half = ts / 2;
    const step = ctx.config.knobs.terrainStep1;
    const top = highest(world, tile.x0, tile.z0, ts);
    const taken = { slot: -1, map: -1, id: -1 };
    let done = false;
    try {
      if (top > DEEP) {
        taken.slot = n.slots1.take();
        for (let q = 0; q < 4; q++) {
          const r = ctx.stream.quadRect(tile, q);
          writeSlot(n.mesh1, 4 * taken.slot + q, patchVertices(world, r.x0, r.z0, half, step, SKIRT.lod1, undefined, 0, under));
          yield;
          if (stale()) return;
        }
        if (top > 0) {
          taken.map = n.tile.pool.take();
          taken.id = n.layers.take();
          const facts = takeFacts();
          for (const _ of fillIds(world, tile, tile.x0, tile.z0, ts, table, facts.ids.image.data, facts, places, facts.texels.image.data)) {
            yield;
            if (stale()) return;
          }
          yield;
          if (stale()) return;
          uploadIds(n, taken.id, facts);
          spare.push(facts);
          yield;
          if (stale()) return;
          for (const _ of painter.paint(tile, tile.x0, tile.z0, ts, MARGIN1, n.tile, taken.map)) {
            yield;
            if (stale()) return;
          }
        }
        setPatch(n.patches1, taken.slot, tile.x0, tile.z0, taken.map, taken.id);
      }
      done = true;
    } finally {
      if (!done) giveTile(n, taken);
    }
    rec.lod1 = taken;
    ctx.gfx.tileMask.set('terrain', tile.ix, tile.iz, true);
    show(rec);
  }

  /**
   * LOD0 of one quadrant, or (`resize`) a new coverage map of another size for one that stands.
   * The scheduler cancels the job when the quadrant changes LOD.
   */
  function* quadJob(rec, q, turn, resize) {
    const { world } = ctx;
    const { tile } = rec;
    const n = near;
    const stale = () => turn !== generation || tile.qlod[q] !== 0;
    const old = rec.quads[q];
    if (stale() || (resize ? !old || old.map < 0 : old)) return;
    const r = ctx.stream.quadRect(tile, q);
    const half = world.tileSize / 2;
    const top = highest(world, r.x0, r.z0, half);
    const taken = { slot: -1, map: -1, id: -1, store: null, shown: false, wet: false };
    let done = false;
    try {
      if (top > 0) {
        const wanted = (resize || !fast()) && mapSize(quadDistance(tile, q), knobs.near1024) === 1024 ? n.big : n.small;
        if (resize && wanted === old.store) return;
        taken.store = wanted;
        taken.map = wanted.pool.take();
        if (taken.map < 0) {
          short = true;                             // looked at again when a layer is given back
          if (resize) return;
          taken.store = wanted === n.big ? n.small : n.big;
          taken.map = taken.store.pool.take();
          if (taken.map < 0) throw new Error('terrain: no surface map left');
        }
      }
      if (!resize && top > DEEP) {
        taken.slot = n.slots0.take();
        writeSlot(n.mesh0, taken.slot, patchVertices(world, r.x0, r.z0, half, world.gridStep, SKIRT.lod0));
        taken.wet = watery(tile, r, half);
        yield;
        if (stale()) return;
        if (top > 0) {
          taken.id = n.layers.take();
          const facts = takeFacts();
          for (const _ of fillIds(world, tile, r.x0, r.z0, half, table, facts.ids.image.data, facts, places, facts.texels.image.data)) {
            yield;
            if (stale()) return;
          }
          yield;
          if (stale()) return;
          uploadIds(n, taken.id, facts);
          spare.push(facts);
          yield;
          if (stale()) return;
        }
      }
      if (taken.map >= 0) {
        for (const _ of painter.paint(tile, r.x0, r.z0, half, MARGIN0, taken.store, taken.map)) {
          yield;
          if (stale()) return;
        }
      }
      done = true;
    } finally {
      rec.sizing[q] = false;
      if (!done) giveQuad(n, taken);
    }
    const layer = taken.map < 0 ? -1 : taken.map + (taken.store === n.small ? 1000 : 0);
    if (resize) {
      giveMap(old);
      old.store = taken.store;
      old.map = taken.map;
      setPatch(n.patches0, old.slot, r.x0, r.z0, layer, old.id);
      lookAgain();                                  // the focus may have moved meanwhile
      return;
    }
    if (taken.slot >= 0) setPatch(n.patches0, taken.slot, r.x0, r.z0, layer, taken.id);
    rec.quads[q] = taken;
    lookAgain();
    show(rec);
    if (taken.map < 0 || !decals) return;
    const mine = decals;
    ctx.scheduler.add(() => mine.build(tile, q, r, half, () => mine === decals && rec.quads[q] === taken), { priority: 2, tile, q, label: 'terrain.decals' });
  }

  function giveTile(n, t) {
    n.slots1.give(t.slot);
    n.tile.pool.give(t.map);
    n.layers.give(t.id);
  }

  function lookAgain() {
    lastFocus.x = Infinity;
  }

  function giveMap(t) {
    t.store.pool.give(t.map);
    if (!short) return;
    short = false;
    lookAgain();
  }

  function giveQuad(n, t) {
    n.slots0.give(t.slot);
    if (t.store) giveMap(t);
    n.layers.give(t.id);
  }

  // --- swaps -----------------------------------------------------------------------------

  /**
   * Make the scene match what is built: each quadrant shows its LOD0 when that is complete, else its
   * part of the LOD1. Until the LOD1 of the tile is there, the far field covers the whole tile.
   */
  function show(rec) {
    if (!rec.lod1) return;
    for (let q = 0; q < 4; q++) {
      const quad = rec.quads[q];
      if (quad) {
        quad.shown = true;
        if (quad.slot >= 0) (quad.wet ? near.twin0 : near.mesh0).setVisibleAt(quad.slot, true);
      }
      if (rec.lod1.slot >= 0) near.mesh1.setVisibleAt(4 * rec.lod1.slot + q, !quad);
    }
  }

  function dropQuad(rec, q) {
    const quad = rec.quads[q];
    if (!quad) return;
    rec.quads[q] = null;
    if (decals) decals.drop(rec.tile, q);
    if (quad.slot >= 0) (quad.wet ? near.twin0 : near.mesh0).setVisibleAt(quad.slot, false);
    giveQuad(near, quad);
  }

  function dropTile(rec) {
    ctx.gfx.tileMask.set('terrain', rec.tile.ix, rec.tile.iz, false);
    for (let q = 0; q < 4; q++) dropQuad(rec, q);
    if (!rec.lod1) return;
    if (rec.lod1.slot >= 0) for (let q = 0; q < 4; q++) near.mesh1.setVisibleAt(4 * rec.lod1.slot + q, false);
    giveTile(near, rec.lod1);
    rec.lod1 = null;
  }

  // --- events ----------------------------------------------------------------------------

  const rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
  function quadDistance(tile, q) {
    const { focus } = ctx.stream;
    const half = ctx.world.tileSize / 2;
    rect.x0 = tile.x0 + (q & 1 ? half : 0);
    rect.z0 = tile.z0 + (q & 2 ? half : 0);
    return rectDistance(focus.x, focus.z, rect.x0, rect.z0, rect.x0 + half, rect.z0 + half);
  }

  function queueTile(rec) {
    if (compiling) return;                          // `rebuild` asks for all of them when it is ready
    const { tile } = rec;
    const { focus } = ctx.stream;
    // LOD0 is shown only over a complete LOD1, so tiles about to have LOD0 quadrants go first (S5).
    const close = rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius;
    const turn = generation;
    ctx.scheduler.add(() => tileJob(rec, turn), { priority: close ? 1 : 2, tile, label: 'terrain.tile' });
  }

  function queueQuad(rec, q, resize = false) {
    if (compiling) return;
    const turn = generation;
    if (resize) rec.sizing[q] = true;
    // A map of another size makes the ground a little crisper: it comes after everything that is missing.
    ctx.scheduler.add(() => quadJob(rec, q, turn, resize), { priority: resize ? 2 : 1, tile: rec.tile, q, label: resize ? 'terrain.resize' : 'terrain.quad' });
  }

  function onEnter({ tile }) {
    const rec = { tile, lod1: null, quads: [null, null, null, null], sizing: [false, false, false, false] };
    records.set(tile.key, rec);
    queueTile(rec);
  }

  function onLod({ tile, q, lod }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    if (lod === 0) {
      queueQuad(rec, q);
      return;
    }
    rec.sizing[q] = false;
    dropQuad(rec, q);
    show(rec);
  }

  function onExit({ tile }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    records.delete(tile.key);
    dropTile(rec);
  }

  const fast = () => pace.speed > FAST;

  /** How fast the camera moves (the focus of the stream goes in steps): a jump is no speed. */
  function measurePace(dt) {
    const { elements: e } = ctx.camera.matrixWorld;
    const [x, z] = [e[12], e[14]];
    const way = Math.hypot(x - pace.x, z - pace.z);
    pace.x = x;
    pace.z = z;
    if (!(dt > 0)) return;
    const before = fast();
    if (way > JUMP * dt) pace.speed = 0;
    else pace.speed += (way / dt - pace.speed) * Math.min(1, 2 * dt);
    if (before && !fast()) lookAgain();
  }

  /**
   * Quadrants that have come near get the large map (A.6), but not at speed. One that is left behind keeps its map while it stands; only when
   * a near one finds no layer free does the farthest give its own back.
   */
  function resizeMaps() {
    const { focus } = ctx.stream;
    if (fast() || Math.abs(focus.x - lastFocus.x) + Math.abs(focus.z - lastFocus.z) < 5) return;
    lastFocus.x = focus.x;
    lastFocus.z = focus.z;
    let free = near.big.pool.size - near.big.pool.used;
    let coming = 0;                                 // layers that quadrants farther off are about to give back
    const spareOnes = [];
    const wanting = [];
    for (const rec of records.values()) {
      for (let q = 0; q < 4; q++) {
        const quad = rec.quads[q];
        if (!quad || quad.map < 0) continue;
        const d = quadDistance(rec.tile, q);
        const large = quad.store === near.big;
        if (rec.sizing[q] && large) coming++;
        else if (rec.sizing[q]) free--;
        else if (large && d > knobs.near1024 + MAP_SLACK) spareOnes.push({ rec, q, d });
        else if (!large && d <= knobs.near1024) wanting.push({ rec, q, d });
      }
    }
    if (!wanting.length) return;
    wanting.sort((a, b) => a.d - b.d);
    spareOnes.sort((a, b) => b.d - a.d);
    // One that finds no layer free now is asked for again when one comes back (`giveMap`): a job that has to wait would only be made over and over.
    for (const { rec, q } of wanting) {
      if (free > 0) {
        free--;
        queueQuad(rec, q, true);
        continue;
      }
      short = true;
      if (coming-- > 0) continue;
      const far = spareOnes.shift();
      if (!far) break;
      queueQuad(far.rec, far.q, true);
    }
  }

  // --- far field -------------------------------------------------------------------------

  function* buildFar() {
    const { world, config } = ctx;
    under ??= yield* roadNodes(world);
    const { chunksX, chunksZ } = world.manifest;
    const chunks = [];
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const c = farChunk(world, cx, cz, config.knobs.terrainStepFar, SKIRT.far, under);
        if (c) chunks.push(c);
        yield;
      }
    }
    const material = farMaterial ??= ctx.gfx.extendMaterial(lit(), {
      key: 'terrain.far', uniforms: { ...shared, uTileMask: ctx.gfx.uniforms.uTileMask, uTerTint: u(new Color(TINTS.far)) }, ...farShader(world, knobs, lib),
    });
    material.name = 'terrain.far';
    const sum = (f) => chunks.reduce((s, c) => s + f(c), 0);
    const mesh = new BatchedMesh(Math.max(1, chunks.length), sum((c) => c.position.length / 3), sum((c) => c.index.length), material);
    mesh.name = 'terrain.far';
    mesh.sortObjects = false;
    mesh.frustumCulled = false;
    mesh.receiveShadow = false;                     // far beyond the shadow distance
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = ctx.gfx.layers.TERRAIN - EARLY;
    for (const c of chunks) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(c.position, 3));
      g.setAttribute('normal', new BufferAttribute(c.normal, 3));
      g.setAttribute('aTile', new BufferAttribute(c.tile, 2));
      g.setIndex(new BufferAttribute(c.index, 1));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      mesh.addInstance(mesh.addGeometry(g));
      yield;
    }
    cullPieces(mesh);
    if (disposed) return;
    disposeFar();
    far = mesh;
    root.add(mesh);
  }

  function disposeFar() {
    if (!far) return;
    far.removeFromParent();
    far.dispose();
    far = null;
  }

  function buildBackdrop() {
    if (!backdropData || disposed) return;
    disposeBackdrop();
    const { world, config } = ctx;
    const data = backdropRings(world, backdropData, {
      step: config.knobs.terrainStepFar, coarse: knobs.coarse, first: knobs.first, grow: knobs.grow, skirt: SKIRT.far,
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(data.position, 3));
    g.setAttribute('normal', new BufferAttribute(data.normal, 3));
    g.setIndex(new BufferAttribute(data.index, 1));
    const material = backdropMaterial ??= ctx.gfx.extendMaterial(lit(), { key: 'terrain.backdrop', uniforms: shared, ...backdropShader(world, knobs, lib) });
    material.name = 'terrain.backdrop';
    backdropMesh = new Mesh(g, material);
    backdropMesh.name = 'terrain.backdrop';
    backdropMesh.frustumCulled = false;             // it surrounds the camera
    backdropMesh.matrixAutoUpdate = false;
    backdropMesh.renderOrder = ctx.gfx.layers.TERRAIN - EARLY;
    root.add(backdropMesh);
  }

  function disposeBackdrop() {
    if (!backdropMesh) return;
    backdropMesh.removeFromParent();
    backdropMesh.geometry.dispose();
    backdropMesh = null;
  }

  /** @param {Texture} texture @param {{ dispose: () => void }} [owner] what to dispose of with it, when not the texture itself */
  function setOverview(texture, w, h, owner = texture) {
    if (overview) overview.dispose();
    overview = owner;
    shared.uTerOverview.value = texture;
    ctx.gfx.track('terrain.overview', (w * h * 16) / 3);
  }

  /** The picture as a texture, land colours drawn out over the sea. */
  async function setPicture(bitmap) {
    const { width: w, height: h } = bitmap;
    const texture = new Texture(bitmap);
    texture.flipY = false;
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    try {
      const target = await ctx.scheduler.add(() => landOverview(ctx, texture, w, h), { priority: 3, label: 'terrain.overview' });
      if (!target) return;
      if (disposed) target.dispose();
      else setOverview(target.texture, w, h, target);
    } finally {
      texture.dispose();
      bitmap.close();
    }
  }

  /** A bitmap scaled on a canvas; closes the one it is given. */
  async function shrink(bitmap, w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const pen = canvas.getContext('2d', { alpha: false });
    pen.imageSmoothingQuality = 'medium';
    pen.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const small = await createImageBitmap(canvas);
    canvas.width = 0;
    canvas.height = 0;
    return small;
  }

  /** The overview picture and the backdrop; `settle()` waits for them. */
  async function loadFar() {
    const { world, assets } = ctx;
    const picture = async () => {
      let bitmap = await assets.bitmap(world.manifest.terrain.overview.file);
      if (knobs.overview !== 1 && bitmap.width > 1024) {
        const full = bitmap;
        const w = Math.round(full.width * knobs.overview);
        const h = Math.round(full.height * knobs.overview);
        bitmap = await createImageBitmap(full, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }).catch(() => null);
        if (!bitmap || bitmap.width !== w) bitmap = await shrink(bitmap || full, w, h);     // Safari before 17 ignores the options
        full.close();
      }
      if (disposed) bitmap.close();
      else await setPicture(bitmap);
    };
    const relief = async () => {
      backdropData = await world.loadBackdrop();
      buildBackdrop();
    };
    const results = await Promise.allSettled([picture(), relief()]);
    for (const r of results) if (r.status === 'rejected' && !disposed) ctx.debug.error('terrain', r.reason, 'far field');
  }

  // --- tier ------------------------------------------------------------------------------

  /** Everything a change between medium, high and ultra touches. The far field covers until it is done. */
  async function rebuild(quality) {
    generation++;
    const turn = generation;
    const release = ctx.stream.hold('terrain.far');
    try {
      for (const rec of records.values()) dropTile(rec);
      knobs = seen(quality);
      disposeNear();
      buildNear();
      // The new programs are compiled while the far field still covers the ground, not at the first draw.
      const shy = [...near.meshes, ...decals.meshes];
      compiling = true;
      for (const m of shy) m.visible = false;
      await ctx.gfx.compile();
      if (disposed || turn !== generation) return;
      compiling = false;
      for (const m of shy) m.visible = true;
      applyDebug();
      lookAgain();
      for (const rec of records.values()) {
        rec.sizing.fill(false);
        queueTile(rec);
        for (let q = 0; q < 4; q++) if (rec.tile.qlod[q] === 0) queueQuad(rec, q);
      }
      await ctx.scheduler.add(buildFar, { priority: 3, label: 'terrain.far' });
      buildBackdrop();
      applyDebug();
    } finally {
      release();
    }
  }

  // --- looks for other systems -----------------------------------------------------------

  /**
   * How a surface class looks, for systems that draw things standing on the ground.
   * @param {string} name surface class name, for example 'pavement'; or `null` for a class per vertex, taken
   *   from the float attribute `aSurface` (a surface id)
   * @returns {{ name, id, color: Color, roughness: number, extension: object }} `color`: average, linear;
   *   `extension`: for `ctx.gfx.extendMaterial` on a white `ctx.gfx.litMaterial`
   */
  function surfaceLook(name) {
    const { world, config } = ctx;
    const attribute = name === null;
    if (!attribute && !hasLook(name)) throw new RangeError(`terrain.surfaceLook: unknown surface class ${name}`);
    const id = attribute ? -1 : world.ids.surface[name];
    return {
      name, id,
      color: attribute ? new Color(1, 1, 1) : meanColour(name),
      roughness: attribute ? 0.9 : LOOKS[name].rough,
      extension: {
        key: `terrain.look.${attribute ? 'vertex' : 'class'}.${config.quality}`,
        uniforms: {
          uTerClass: shared.uTerClass, uTerMean: shared.uTerMean, uMatlib: shared.uMatlib, uEnvMap: shared.uEnvMap, uTime: shared.uTime, uWetness: shared.uWetness, uRain: shared.uRain,
          uTerLook: u(id), uTerRelief: u(knobs.relief),
        },
        ...lookShader(world, knobs, lib, attribute),
      },
    };
  }

  /** A finished lit material with that look. The caller owns it. @returns {import('three').Material} */
  function surfaceMaterial(name, params = {}) {
    const material = ctx.gfx.extendMaterial(lit(params), surfaceLook(name).extension);
    material.name = `terrain.look.${name || 'vertex'}`;
    return material;
  }

  // --- debugging -------------------------------------------------------------------------

  /** Map size of every LOD0 quadrant that has a map, and its distance from the focus. */
  function sizes() {
    const out = [];
    for (const rec of records.values()) {
      rec.quads.forEach((quad, q) => {
        if (quad && quad.map >= 0) out.push({ key: `${rec.tile.key}.${q}`, distance: quadDistance(rec.tile, q), size: quad.store.size });
      });
    }
    return out;
  }

  /** The overview picture in use, read back: `data` holds sRGB bytes, RGBA, row 0 in the north. */
  function readOverview() {
    if (!overview.isRenderTarget) throw new Error('terrain.overview: not loaded yet');
    const { width: w, height: h } = overview;
    const data = new Uint8Array(4 * w * h);
    ctx.renderer.readRenderTargetPixels(overview, 0, 0, w, h, data);
    return { w, h, data };
  }

  const debugState = { mode: 0, wire: false };
  function applyDebug() {
    shared.uTerDebug.value = debugState.mode;
    if (decals) decals.visible = debugState.mode !== 1;      // class colours are for the ground alone
    for (const m of [near && near.mesh0, near && near.twin0, near && near.mesh1, far, backdropMesh]) if (m) m.material.wireframe = debugState.wire;
  }

  function setMode(mode, on) {
    debugState.mode = on ? mode : 0;
    applyDebug();
    return true;
  }

  /** Overlay of all map layers. @param {'map1024' | 'map512' | 'map256' | 'ids' | 'detail' | false} which */
  function showAtlas(which) {
    if (atlas) {
      atlas.removeFromParent();
      atlas.geometry.dispose();
      atlas.material.dispose();
      atlas = null;
    }
    if (!which) return 0;
    const pick = {
      map1024: near.big.texture, map512: near.small.texture, map256: near.tile.texture, ids: near.ids, detail: lib.texture,
    }[which];
    if (!pick) throw new RangeError('terrain.atlas: map1024, map512, map256, ids, detail or false');
    const layers = pick.image.depth;
    const columns = Math.ceil(Math.sqrt(layers * 1.6));
    atlas = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      glslVersion: GLSL3, depthTest: false, depthWrite: false,
      uniforms: { uMap: u(pick), uGrid: u(new Vector4(columns, Math.ceil(layers / columns), layers, which === 'ids' ? 1 : 0)) },
      vertexShader: 'out vec2 vUv; void main() { vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray uMap; uniform vec4 uGrid; in vec2 vUv; out vec4 outColor;
void main() {
  vec2 p = vUv * uGrid.xy;
  float layer = floor(p.x) + floor(p.y) * uGrid.x;
  vec2 f = fract(p);
  if (layer >= uGrid.z || min(f.x, f.y) < 0.01) { outColor = vec4(0.05, 0.05, 0.05, 1.0); return; }
  vec4 t = textureLod(uMap, vec3(f, layer), 0.0);
  outColor = vec4(uGrid.w > 0.5 ? vec3(fract(t.r * 7.3), t.g * 9.0, 0.3) : t.rgb + vec3(0.5, 0.5, 0.0) * (${which.startsWith('map') ? 't.a' : '0.0'}), 1.0);
}`,
    }));
    atlas.frustumCulled = false;
    atlas.renderOrder = 1e6;
    root.add(atlas);
    return layers;
  }

  /** Breaches of S5: ground drawn twice or not at all, masks that do not match. Empty when all is well. */
  function check() {
    const bad = [];
    const { world, stream, gfx } = ctx;
    const shown = (k) => near.mesh0.getVisibleAt(k) || near.twin0.getVisibleAt(k);
    for (let iz = 0; iz < world.tilesZ; iz++) {
      for (let ix = 0; ix < world.tilesX; ix++) {
        const key = world.tileKey(ix, iz);
        const rec = records.get(key);
        const ready = !!(rec && rec.lod1);
        if (!!rec !== stream.active.has(key)) bad.push(`${key}: record ${!!rec}, stream ${!rec}`);
        if (gfx.tileMask.get('terrain', ix, iz) !== ready) bad.push(`${key}: mask ${!ready}, LOD1 ${ready}`);
        if (!rec) continue;
        for (let q = 0; q < 4; q++) {
          const quad = rec.quads[q];
          const shown0 = !!quad && (quad.slot < 0 ? ready : shown(quad.slot));
          const part = ready && rec.lod1.slot >= 0 ? near.mesh1.getVisibleAt(4 * rec.lod1.slot + q) : ready && !quad;
          if (shown0 && !ready) bad.push(`${key}.${q}: LOD0 over the far field`);
          if (ready && shown0 === part) bad.push(`${key}.${q}: ${part ? 'LOD1 under LOD0' : 'nothing shown'}`);
          if (quad && rec.tile.qlod[q] !== 0) bad.push(`${key}.${q}: stale LOD0`);
        }
      }
    }
    let visible = 0;
    for (let k = 0; k < near.slots0.size; k++) if (shown(k)) visible++;
    for (let k = 0; k < near.slots0.size; k++) if (near.mesh0.getVisibleAt(k) && near.twin0.getVisibleAt(k)) bad.push(`LOD0 patch ${k} drawn twice`);
    if (visible > near.slots0.used) bad.push(`${visible} LOD0 patches shown, ${near.slots0.used} in use`);
    return bad;
  }

  /** What is in use now. */
  function count() {
    const out = {
      tiles: 0, quads: 0, quads1024: 0, slots0: near.slots0.used, slots1: near.slots1.used, ids: near.layers.used,
      map1024: near.big.pool.used, map512: near.small.pool.used, map256: near.tile.pool.used,
      capacity: { map1024: near.big.pool.size, map512: near.small.pool.size, map256: near.tile.pool.size, slots0: near.slots0.size, slots1: near.slots1.size },
      paint: { ...painter.times },
    };
    for (const rec of records.values()) {
      if (rec.lod1) out.tiles++;
      for (const quad of rec.quads) {
        if (quad) out.quads++;
        if (quad && quad.store === near.big) out.quads1024++;
      }
    }
    out.decals = decals.count();
    return out;
  }

  /** Surface vertices (no skirt) of a shown LOD0 quadrant as x, y, z triples, read from the mesh; null if none. */
  function vertices(key, q) {
    const rec = records.get(key);
    const quad = rec && rec.quads[q];
    if (!quad || quad.slot < 0 || !quad.shown) return null;
    const { vertexStart } = near.mesh0.getGeometryRangeAt(quad.slot);
    const n = near.mesh0.userData.n + 1;
    return Array.from(near.mesh0.geometry.attributes.position.array.subarray(3 * vertexStart, 3 * (vertexStart + n * n)));
  }

  // --- system ----------------------------------------------------------------------------

  return {
    id: 'terrain',

    async init() {
      const { world, events, debug, gfx, config } = ctx;
      knobs = seen(config.quality);
      table = familyTable(world);
      const { xMin, xMax, zMin, zMax } = world.bounds;
      lib = acquireMatlib(ctx);
      places = patternPlaces(world);
      shared = {
        uTerClass: u(classUniforms(world.classes.surface, lib.layer)), uTerMean: u(detailMeans(world.classes.surface)), ...lib.uniforms, uEnvMap: gfx.uniforms.uEnvMap, uTerFlat: u(flatColours(world.classes.surface)),
        uTime: gfx.uniforms.uTime, uWetness: gfx.uniforms.uWetness, uRain: gfx.uniforms.uRain,
        uTerOverview: u(null), uTerWorld: u(new Vector4(xMin, zMin, 1 / (xMax - xMin), 1 / (zMax - zMin))), uTerDebug: u(0),
        uTerShore: u(null), uTerShoreGrid: u(new Vector4(1, 1, 0, 0)), uTerRunUp: u(-1),
      };
      const plain = new DataTexture(new Uint8Array([140, 140, 104, 255]), 1, 1);       // until the picture is in
      plain.colorSpace = SRGBColorSpace;
      plain.needsUpdate = true;
      setOverview(plain, 1, 1);
      painter = new Painter(ctx, { wear: knobs.wear });
      buildNear();
      ctx.scene.add(root);
      stay(root);

      events.on('tile:enter', onEnter);
      events.on('quad:lod', onLod);
      events.on('tile:exit', onExit);
      events.on('quality:change', ({ quality, prev }) => {
        if (disposed || (quality === 'low') !== (prev === 'low')) return undefined;     // core re-creates us then
        return rebuild(quality).catch((error) => ctx.debug.error('terrain', error, 'quality:change'));
      });

      debug.register('terrain.showClasses', (on = true) => setMode(1, on));
      debug.register('terrain.tint', (on = true) => setMode(2, on));
      debug.register('terrain.wireframe', (on = true) => { debugState.wire = !!on; applyDebug(); return true; });
      debug.register('terrain.atlas', (which = 'map1024') => showAtlas(which));
      debug.register('terrain.overview', readOverview);
      debug.register('terrain.sizes', sizes);
      debug.register('terrain.check', check);
      debug.register('terrain.count', count);
      debug.register('terrain.vertices', vertices);

      await lib.ready;
      await ctx.scheduler.add(buildFar, { priority: 3, label: 'terrain.far' });
      const release = ctx.stream.hold('terrain.far');
      loadFar().finally(release);
    },

    preRender() {
      if (!near) return;
      const { ocean } = ctx.systems;
      near.u0.uTerFade.value.w = ocean ? 1 : 0;                   // the ocean draws basins there
      const shore = ocean && ocean.shoreMap;
      if (shore) {
        shared.uTerShore.value = shore.texture;
        shared.uTerShoreGrid.value = shore.grid;
      }
      shared.uTerRunUp.value = shore ? ocean.runUp : -1;
      measurePace(ctx.time.realDt);
      resizeMaps();
      painter.tick();
      if (ctx.game?.phase !== 'play' || compiling) return;
      near.twin0.visible = near.twin0.userData.culled.any();       // hardly ever is there water near by
      decals.settle(ctx.camera);
    },

    surfaceLook,
    surfaceMaterial,
    check,
    count,
    vertices,

    dispose() {
      disposed = true;
      generation++;
      showAtlas(false);
      for (const rec of [...records.values()]) onExit(rec);
      disposeNear();
      disposeFar();
      disposeBackdrop();
      if (farMaterial) farMaterial.dispose();
      if (backdropMaterial) backdropMaterial.dispose();
      if (painter) painter.dispose();
      if (lib) lib.release();
      if (overview) overview.dispose();
      ctx.gfx.untrack('terrain.overview');
      ctx.scene.remove(root);
      root.clear();
    },
  };
}

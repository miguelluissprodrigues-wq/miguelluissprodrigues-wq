/**
 * buildings: the footprints of the world data as architecture (DESIGN 6, 5.4 `bld`, 5.5, 7).
 * Documentation: docs/systems/buildings.md.
 *
 * Public API: `pick(x, z)`, `look()`, `colour(mode)`, `check()`, `count()`, `doorsOf(tile, index)`, `doorsNear(x, z, r)`,
 * `lightsNear(x, z, r)`; the same as debug commands `buildings.*`.
 * Events consumed: tile:enter, quad:lod, tile:exit, game:ready, quality:change. Emits none.
 * Tier knobs: `KNOBS` below, plus core's ring radii and `shadowDistance`.
 */
import { BatchedMesh, BufferAttribute, CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, MeshBasicMaterial, NoColorSpace, RedFormat, Vector4 } from 'three';
import { acquireMatlib } from '../../gfx/matlib/index.js';
import { quadRect, rectDistance } from '../stream.js';
import { Batch } from './batch.js';
import { onlyShadow, stay } from './culling.js';
import { Arena } from '../data/arena.js';
import { layoutRecord, recordSteps } from './builder.js';
import { placeFinder } from './character.js';
import { FarBuildings } from './far.js';
import { extentOf, FootprintGrid, insideOuter, massIndex } from './footprint.js';
import { softClasses } from './furnish.js';
import { Kit } from './kit.js';
import { createPictures } from './layers.js';
import { doorList } from './openings.js';
import { debugColour, palettes } from './palette.js';
import { drawSigns, ROOM_PAINTERS, SIGNS, TILE_PAINTERS, TRADES } from './pictures.js';
import { barsMaterial, farMaterial, kitMaterial, solidMaterial, tables, wallMaterial } from './shaders.js';
import { borrow, giveBack, pacer } from './writer.js';

/**
 * near / mid: what is built at LOD0 / LOD1 (`Detail` in builder.js); shader: detail level of the near
 * façades; farArea m², farBoxes, farRange m: far field (A.5); room: first size of
 * the buffers, in vertices per footprint vertex of the fullest quadrant (near) or tile (mid): what
 * the fullest place of the real world needs with a margin for tiles that leave late, so that they do not grow in play (docs/systems/buildings.md).
 * kit: metres around the camera within which surrounds, shutters and roller boxes are built, and within which they cast shadows.
 * signs: width of the sign atlas. pictures: texels a side of tile designs and rooms.
 */
const KNOBS = {
  low: {
    near: { overhang: true, trim: false, steps: 1, balconies: false, chimneys: 1, clutter: false, posts: true, sheds: 1, apron: 1, things: false },
    mid: { overhang: false, trim: false, balconies: false, chimneys: 0, clutter: false, posts: false, sheds: 0, apron: 0, things: false },
    shader: 1, kit: [0, 0], signs: 512, pictures: 128, farArea: 270, farBoxes: true, farRange: 3000, room: { nearWall: 21, nearSolid: 28, nearShadow: 0, nearBars: 0.5, midWall: 36, midSolid: 19 },
  },
  medium: {
    near: { overhang: true, trim: true, steps: 2, balconies: false, chimneys: 2, clutter: true, posts: true, sheds: 2, apron: 2, things: true },
    mid: { overhang: true, trim: false, balconies: false, chimneys: 1, clutter: false, posts: false, sheds: 1, apron: 0, things: false },
    shader: 2, kit: [0, 0], signs: 1024, pictures: 256, farArea: 80, farBoxes: true, farRange: Infinity, room: { nearWall: 44, nearSolid: 235, nearShadow: 97, nearBars: 7, midWall: 54, midSolid: 45 },
  },
  high: {
    near: { overhang: true, trim: true, steps: 2, balconies: true, chimneys: 2, clutter: true, posts: true, sheds: 2, apron: 2, things: true },
    mid: { overhang: true, trim: false, balconies: false, chimneys: 1, clutter: false, posts: false, sheds: 1, apron: 0, things: false },
    shader: 3, kit: [48, 32], signs: 1024, pictures: 256, farArea: 40, farBoxes: false, farRange: Infinity, room: { nearWall: 50, nearSolid: 310, nearShadow: 137, nearBars: 28, midWall: 66, midSolid: 57 },
  },
  ultra: {
    near: { overhang: true, trim: true, steps: 2, balconies: true, chimneys: 2, clutter: true, posts: true, sheds: 2, apron: 2, things: true },
    mid: { overhang: true, trim: false, balconies: false, chimneys: 1, clutter: true, posts: true, sheds: 1, apron: 0, things: false },
    shader: 4, kit: [90, 30], signs: 1024, pictures: 256, farArea: 20, farBoxes: false, farRange: Infinity, room: { nearWall: 73, nearSolid: 460, nearShadow: 200, nearBars: 40, midWall: 92, midSolid: 105 },
  },
};
/** A phone has the rings of `high` on `ultra` (core.md): room for those, or 47 MB lie idle, twice. */
const PHONE_ULTRA = { ...KNOBS.ultra, room: { ...KNOBS.high.room, midSolid: 62 } };
const knobsOf = ({ quality, phone }) => (phone && quality === 'ultra' ? PHONE_ULTRA : KNOBS[quality]);
const PIECE = 8000;                                  // vertices after which a new piece of a batch begins
const CELL = 125;                                   // metres: pieces are cut along this grid, for culling
const CAST_BEYOND = 100;                            // casters stand within the shadow distance plus this (4.4)
const STREET = 80;                                  // metres: how far a front looks for its street
const MODES = ['kind', 'floors', 'mass', 'lod', 'style', 'roof', 'palette'];
const LAYERS = ['wall', 'solid', 'shadow', 'bars'];
const NEAR = ['nearWall', 'nearSolid', 'nearShadow', 'nearBars'];
const MID = ['midWall', 'midSolid', null, null];
const INDICES = { nearWall: 1.45, nearSolid: 1.6, nearShadow: 1.55, nearBars: 1.6, midWall: 1.6, midSolid: 1.7 };      // to a vertex
const SHADOW = 2;                                   // place of the casters in the lists of ids

export default function create(ctx) {
  const root = new Group();
  root.name = 'buildings';
  const records = new Map();                        // tile key → record
  const indexes = new WeakMap();                    // TileData.bld → mass index
  const grids = new WeakMap();                      // TileData.bld → FootprintGrid
  let batches = null;                               // { nearWall, nearSolid, nearShadow, nearBars, midWall, midSolid }
  let materials = null;
  let knobs = null;
  let far = null;
  let kit = null;
  let nearMaterials = null;                         // detail → [wall, solid]; kept, so that a tier that comes back needs no new shader
  let tex = null;                                   // { lib, pictures, signs, kit }: what the materials share
  let pictures = null;
  let gone = false;
  let swaps = 0;                                    // changes of tier so far
  let site = null;
  let mode = null;                                  // debug colours
  let landmarks = false;                            // debug: also draw what `landmarks` will draw
  let worst = { ms: 0, slice: 0, key: '' };         // slowest job so far
  const hit = {};
  const arenas = [];                                // memory of jobs, one each (`data/arena.js`)
  const near = { maxDist: STREET };

  const massesOf = (bld) => {
    let m = indexes.get(bld);
    if (!m) indexes.set(bld, m = massIndex(bld));
    return m;
  };

  const gridOf = (data) => {
    let g = grids.get(data);
    if (!g) grids.set(data, g = new FootprintGrid(data));
    return g;
  };

  /** Does any footprint of a tile reach as far as a point? Of nine tiles most do not. */
  const over = (bld, x, z) => {
    const e = extentOf(bld);
    return x >= e[0] && z >= e[1] && x <= e[2] && z <= e[3];
  };

  /** Highest eave of the mass at a point, not counting `self`; looks into neighbouring tiles too. */
  function eaveIn(bld) {
    const { world } = ctx;
    const none = [];
    const search = (data, mass, x, z, self) => {
      let eave = NaN;
      const list = massesOf(data).get(mass) || none;
      for (let k = 0; k < list.length; k++) {
        const j = list[k];
        if (j !== self && !(eave >= data.eave[j]) && insideOuter(data, j, x, z)) eave = data.eave[j];
      }
      return eave;
    };
    const at = { ix: 0, iz: 0 };
    return (mass, x, z, self) => {
      const own = search(bld, mass, x, z, self);
      if (!Number.isNaN(own)) return own;
      world.tileAt(x, z, at);
      for (let iz = at.iz - 1; iz <= at.iz + 1; iz++) {
        for (let ix = at.ix - 1; ix <= at.ix + 1; ix++) {
          if (ix < 0 || iz < 0 || ix >= world.tilesX || iz >= world.tilesZ) continue;
          const t = world.getTile(ix, iz);
          if (!t || t.bld === bld || !over(t.bld, x, z)) continue;
          const other = search(t.bld, mass, x, z, -1);
          if (!Number.isNaN(other)) return other;
        }
      }
      return NaN;
    };
  }

  /** Highest eave of any other footprint at a point, in this tile or a loaded one beside it; NaN when there is none. */
  function otherIn(bld) {
    const { world } = ctx;
    const { canopy } = world.ids.buildingKind;
    const at = { ix: 0, iz: 0 };
    return (x, z, self, solid) => {
      let eave = NaN;
      world.tileAt(x, z, at);
      for (let iz = at.iz - 1; iz <= at.iz + 1; iz++) {
        for (let ix = at.ix - 1; ix <= at.ix + 1; ix++) {
          if (ix < 0 || iz < 0 || ix >= world.tilesX || iz >= world.tilesZ) continue;
          const t = world.getTile(ix, iz);
          if (!t || !over(t.bld, x, z)) continue;
          const y = gridOf(t.bld).eaveAt(x, z, t.bld === bld ? self : -1, solid ? canopy : -1);
          if (!(eave >= y) && !Number.isNaN(y)) eave = y;
        }
      }
      return eave;
    };
  }

  function debugTint(bld, lod) {
    if (!mode) return null;
    return (b, i) => {
      if (mode === 'lod') return lod ? [235, 160, 60] : [90, 190, 110];
      if (mode === 'floors') return debugColour(bld.floors[i] * 5 + 1);
      return debugColour(mode === 'mass' ? bld.mass[i] : bld[mode][i] + 100);
    };
  }

  /** What `layoutRecord` needs to know about the surroundings of the records of a tile. */
  const siteOf = (bld) => ({ ...site, eaveAt: eaveIn(bld), other: otherIn(bld) });

  /** Is this the camera of the last cascade (65 m and more away on High, 35 m on Medium)? Its texels are 30 to 40 cm wide: walls and roofs will do. */
  const distant = (camera) => {
    const { _cameras: cameras, splits } = ctx.gfx.lights.sun.shadow;
    return splits?.length > 1 && !!cameras && camera === cameras[splits.length - 1];
  };

  const drawn = (bld, i) => landmarks || !(bld.flags[i] & site.skip);

  // --- jobs ------------------------------------------------------------------------------

  /** Build quadrant q of a tile into batches; returns the ids. Yields; `into` collects them for cleaning up. */
  function* buildQuadrant(tile, q, lod, into, memo = null) {
    const { bld } = tile.data;
    const detail = lod ? knobs.mid : knobs.near;
    if (detail.apron) yield* ctx.world.surfaceGridJob(tile.ix, tile.iz);
    const targets = batchesOf(lod);
    const out = { wall: borrow('wall'), solid: borrow('solid'), shadow: targets[SHADOW] ? borrow('shadow') : null, bars: targets[3] ? borrow('solid') : null };
    // What is kept for the near level must not lie in memory that the next house uses.
    const arena = memo ? null : arenas.pop() || new Arena();
    const here = { ...siteOf(bld), debug: debugTint(bld, lod), memo, keep: !!memo && !!lod, arena: arena || undefined };
    const cell = (i) => {
      const v = bld.vertStart[bld.ringStart[i]];
      return Math.floor((bld.xz[2 * v] - tile.x0) / CELL) + 64 * Math.floor((bld.xz[2 * v + 1] - tile.z0) / CELL);
    };
    const order = [];
    for (let i = bld.qStart[q]; i < bld.qStart[q + 1]; i++) if (drawn(bld, i)) order.push([cell(i), i]);
    order.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    try {
      const due = pacer();
      const flush = function* (k) {
        yield;
        const piece = yield* out[LAYERS[k]].takeSteps(true, true);
        yield;
        const id = yield* targets[k].addSteps(piece);
        if (id !== null) into[k].push(id);            // nothing yields between the two: `into` knows every piece
      };
      for (let j = 0; j < order.length; j++) {
        const steps = recordSteps(out, here, bld, order[j][1], detail);
        while (!steps.next().done) if (due()) yield;
        const last = j === order.length - 1;
        // LOD1 pieces are whole quadrants; near ones end with their cell when they are worth a piece.
        const cut = !last && !lod && order[j + 1][0] !== order[j][0];
        for (let k = 0; k < LAYERS.length; k++) {
          const w = out[LAYERS[k]];
          if (!w) continue;
          if (last || w.n > PIECE || (cut && w.n > PIECE / 6)) {
            yield* flush(k);
          }
        }
        if (due()) yield;
      }
    } finally {
      for (const w of Object.values(out)) if (w) giveBack(w);
      if (arena) arenas.push(arena);
    }
  }

  const noIds = () => LAYERS.map(() => []);
  const batchesOf = (lod) => (lod ? MID : NEAR).map((name) => (name ? batches[name] : null));

  function release(ids, lod) {
    if (!ids) return;
    batchesOf(lod).forEach((batch, k) => ids[k].forEach((id) => batch.remove(id)));
  }

  function showIds(ids, lod, on) {
    batchesOf(lod).forEach((batch, k) => { if (k !== SHADOW) ids[k].forEach((id) => batch.show(id, on)); });
  }

  /** Time the slices of a job, for `count().worst`. */
  function* timed(gen, key) {
    let total = 0;
    let slice = 0;
    try {
      for (;;) {
        const t = performance.now();
        const { done } = gen.next();
        const d = performance.now() - t;
        total += d;
        slice = Math.max(slice, d);
        if (done) break;
        yield;
      }
    } finally {
      gen.return();
    }
    if (total > worst.ms) worst = { ms: Math.round(total * 10) / 10, slice: Math.round(slice * 10) / 10, key };
  }

  /** Is there a loading screen, or a pause for loading? */
  const waiting = () => ctx.game?.phase !== 'play' || !!ctx.game.isPausedFor?.('loading');

  /** LOD1 of a whole tile in four parts, then the hand-over from the far field (S5). */
  function* tileJob(rec, turn) {
    const parts = [noIds(), noIds(), noIds(), noIds()];
    let kept = false;
    try {
      for (let q = 0; q < 4; q++) {
        // While the game waits for its surroundings the near level comes next: what the two share is kept for it. In play the houses of a tile, held for
        // seconds, would cost the garbage collector pauses of 8 ms (30 on a slow phone).
        const memo = waiting() && rec.tile.qlod[q] === 0 && !rec.quads[q] ? rec.memo[q] = new Map() : null;
        yield* buildQuadrant(rec.tile, q, 1, parts[q], memo);
        yield;
      }
      if (turn !== rec.turn1) return;
      const old = rec.lod1;
      rec.lod1 = parts;                             // nothing yields from here on
      kept = true;
      if (old) for (const ids of old) release(ids, 1);
      ctx.gfx.tileMask.set('buildings', rec.tile.ix, rec.tile.iz, true);
      swap(rec);
    } finally {
      if (!kept) for (const ids of parts) release(ids, 1);
    }
  }

  function* quadJob(rec, q, turn) {
    const ids = noIds();
    let kept = false;
    try {
      const memo = rec.memo[q];
      rec.memo[q] = null;
      yield* buildQuadrant(rec.tile, q, 0, ids, memo);
      if (turn !== rec.turn[q] || rec.tile.qlod[q] !== 0) return;
      release(rec.quads[q], 0);
      rec.quads[q] = ids;
      kept = true;
      swap(rec);
    } finally {
      if (!kept) release(ids, 0);
    }
  }

  // --- swaps -----------------------------------------------------------------------------

  /** Every quadrant shows its LOD0 when that is built and wanted, else its LOD1; nothing before the LOD1 is in. */
  function swap(rec) {
    if (!rec.lod1) return;
    for (let q = 0; q < 4; q++) {
      if (rec.quads[q] && rec.tile.qlod[q] !== 0) dropQuad(rec, q);
      if (rec.quads[q]) rec.memo[q] = null;
      const quad = rec.quads[q];
      showIds(rec.lod1[q], 1, !quad);
      if (quad) showIds(quad, 0, true);
    }
    casters(rec);
    kit.stale();
  }

  /** Shadow casters: shown LOD0 quadrants within the shadow distance plus 100 m of the focus. */
  function casters(rec) {
    if (!batches.nearShadow) return;
    const reach = ctx.config.knobs.shadowDistance + CAST_BEYOND;
    const { x, z } = ctx.stream.focus;
    for (let q = 0; q < 4; q++) {
      const quad = rec.quads[q];
      if (!quad) continue;
      const r = rec.rects[q];
      const on = !!rec.lod1 && rectDistance(x, z, r.x0, r.z0, r.x1, r.z1) <= reach;
      if (quad.casting === on) continue;
      quad.casting = on;
      for (const id of quad[SHADOW]) batches.nearShadow.show(id, on);
    }
  }

  function dropQuad(rec, q) {
    release(rec.quads[q], 0);
    rec.quads[q] = null;
  }

  function queueTile(rec) {
    const { tile } = rec;
    const { focus } = ctx.stream;
    const close = rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius;
    const turn = ++rec.turn1;
    ctx.scheduler.add(() => timed(tileJob(rec, turn), tile.key + ' lod1'), { priority: close ? 1 : 2, tile, label: 'buildings.tile' });
  }

  function queueQuad(rec, q) {
    const turn = ++rec.turn[q];
    ctx.scheduler.add(() => timed(quadJob(rec, q, turn), `${rec.tile.key}.${q} lod0`), { priority: 1, tile: rec.tile, q, label: 'buildings.quad' });
  }

  // --- events ----------------------------------------------------------------------------

  function onEnter({ tile }) {
    const rec = {
      tile, lod1: null, quads: [null, null, null, null], turn: [0, 0, 0, 0], turn1: 0, memo: [null, null, null, null],
      rects: [0, 1, 2, 3].map((q) => quadRect(tile, q)),
    };
    records.set(tile.key, rec);
    queueTile(rec);
  }

  function onLod({ tile, q, lod }) {
    const rec = records.get(tile.key);
    if (lod === 0) {
      queueQuad(rec, q);
      return;
    }
    rec.turn[q]++;
    rec.memo[q] = null;
    if (rec.lod1) swap(rec);
    else dropQuad(rec, q);
  }

  function onExit({ tile }) {
    const rec = records.get(tile.key);
    if (!rec) return;
    records.delete(tile.key);
    ctx.gfx.tileMask.set('buildings', tile.ix, tile.iz, false);
    for (let q = 0; q < 4; q++) dropQuad(rec, q);
    if (rec.lod1) for (const ids of rec.lod1) release(ids, 1);
  }

  /** Build everything in the rings again; what is there stays until its successor is ready. */
  function rebuild() {
    for (const rec of records.values()) {
      queueTile(rec);
      for (let q = 0; q < 4; q++) if (rec.tile.qlod[q] === 0) queueQuad(rec, q);
    }
    far.debug = mode === 'lod' ? [20, 50, 200] : null;
    far.load({ minArea: knobs.farArea, boxes: knobs.farBoxes, range: knobs.farRange });
  }

  // --- houses near a point ---------------------------------------------------------------

  function circle(name, x, z, r) {
    if (![x, z, r].every(Number.isFinite) || r < 0) throw new RangeError(`buildings.${name}(x, z, r): metres, got ${x}, ${z}, ${r}`);
  }

  /** Records whose footprint has a cell within r metres (square) of a point: `[{ key, tile, index, layout() }]`. */
  function housesNear(x, z, r) {
    const out = [];
    for (const { tile } of records.values()) {
      if (rectDistance(x, z, tile.x0, tile.z0, tile.x1, tile.z1) > r + 60) continue;
      const { bld } = tile.data;
      let around = null;
      gridOf(bld).near(x, z, r, (i) => {
        if (!drawn(bld, i)) return;
        out.push({ key: `${tile.key}:${i}`, tile, index: i, layout: () => layoutRecord(around ??= siteOf(bld), bld, i) });
      });
    }
    return out;
  }

  /**
   * The doors of a building: `tile` a key such as `'12_14'`, `index` its record there, as in `pick()`; the tile must be active.
   * @returns {object[]} see `doorList` in openings.js: world coordinates, metres
   */
  function doorsOf(tile, index) {
    if (!Number.isInteger(index)) throw new RangeError(`buildings.doorsOf(tile, index): index ${index} is not a whole number`);
    const rec = records.get(tile);
    if (!rec || !(index >= 0 && index < rec.tile.data.bld.count)) return [];
    const { bld } = rec.tile.data;
    const { b, panels, shops, shed } = layoutRecord(siteOf(bld), bld, index);
    return doorList(b, panels, shops, shed, (x, z) => ctx.world.heightAt(x, z)).map((d) => ({ tile, index, mass: b.mass, ...d }));
  }

  /** The doors within r metres of a point, nearest first, each with its `distance`. */
  function doorsNear(x, z, r) {
    circle('doorsNear', x, z, r);
    const out = [];
    for (const h of housesNear(x, z, r)) {
      for (const d of doorsOf(h.tile.key, h.index)) {
        d.distance = Math.hypot(d.x - x, d.z - z);
        if (d.distance <= r) out.push(d);
      }
    }
    return out.sort((p, q) => p.distance - q.distance);
  }

  /** Shop fronts within r metres that give light at night, in the shape of `streets.lightsNear`. */
  function lightsNear(x, z, r) {
    circle('lightsNear', x, z, r);
    const out = [];
    const t = Math.min(1, Math.max(0, (ctx.env.night - 0.1) / 0.3));
    const on = t * t * (3 - 2 * t);                 // as the façade shader
    for (const h of housesNear(x, z, r)) {
      if (!(h.tile.data.bld.floors[h.index] > 0)) continue;
      const { b, panels, shops } = h.layout();
      for (const w of shops) {
        for (const { c0, n, open } of w.shops) {
          if (!open) continue;                      // drawn dark
          const a = w.start + (c0 + n / 2) * w.bay;
          const px = w.p[0] + w.edge.dx * a + w.edge.nx * 0.3;
          const pz = w.p[1] + w.edge.dz * a + w.edge.nz * 0.3;
          if (Math.hypot(px - x, pz - z) > r) continue;
          out.push({
            kind: 'shop', x: px, y: b.floor0 + 1.7, z: pz, dir: [w.edge.nx * 0.94, -0.34, w.edge.nz * 0.94], cone: 1.2, color: [1, 0.80, 0.58],
            candela: 9 * n * w.bay, reach: 9, on, width: n * w.bay,
          });
        }
      }
    }
    return out;
  }

  /**
   * Medium, High and Ultra have shaders of their own. A new one is compiled beside the running game; the old one draws until it is ready,
   * so that a change of tier in the middle of a drive does not stop the picture.
   */
  function changeMaterials(next) {
    const turn = ++swaps;
    const release = ctx.stream.hold('buildings.shaders');
    const put = () => {
      if (gone || turn !== swaps) return;
      [materials.wall, materials.solid] = next;
      batches.nearWall.mesh.material = materials.wall;
      batches.nearSolid.mesh.material = materials.solid;
    };
    compile(next).then(put, (error) => { ctx.debug.error('buildings', error, 'shaders'); put(); }).finally(release);
  }

  /** Compile materials of batches as the picture will use them, without waiting for them in a frame. */
  async function compile(list) {
    const { renderer, sceneRT } = ctx.gfx;
    const holder = new Group();
    for (const m of list) {
      const mesh = new BatchedMesh(1, 3, 3, m);
      mesh.receiveShadow = true;
      for (const name of ['position', 'normal']) mesh.geometry.setAttribute(name, new BufferAttribute(new Float32Array(9), 3));      // three looks at them when it picks a program
      holder.add(mesh);
    }
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(sceneRT);
    try {
      const done = renderer.compileAsync(holder, ctx.camera, ctx.scene);
      renderer.setRenderTarget(before);
      await done;
    } finally {
      renderer.setRenderTarget(before);
      for (const mesh of holder.children) mesh.dispose();
    }
  }

  // --- commands --------------------------------------------------------------------------

  const settle = () => ctx.scheduler.drain(ctx.stream.settle());

  /** Colour buildings by a property of their record, or null for the real look. */
  async function colour(next = null) {
    if (next !== null && !MODES.includes(next)) throw new RangeError(`buildings.colour: one of ${MODES.join(', ')} or null`);
    mode = next;
    rebuild();
    await settle();
    return mode;
  }

  /** Readable record of building i of a tile. */
  function describe(tile, i) {
    const { bld } = tile.data;
    const { classes } = ctx.world;
    const v = bld.vertStart[bld.ringStart[i]];
    return {
      tile: tile.key, index: i, mass: bld.mass[i], kind: classes.buildingKind[bld.kind[i]].name, floors: bld.floors[i],
      roof: classes.roofType[bld.roof[i]].name, palette: classes.palette[bld.palette[i]].name, style: classes.style[bld.style[i]].name,
      base: bld.base[i], eave: bld.eave[i], flags: classes.bldFlag.filter((f, k) => bld.flags[i] & (1 << k)).map((f) => f.name),
      vertices: bld.vertStart[bld.ringStart[i + 1]] - v, x: bld.xz[2 * v], z: bld.xz[2 * v + 1], ref: bld.ref[i],
    };
  }

  /** The building at a point of the map, among the active tiles. @returns {object|null} */
  function pick(x, z) {
    for (const { tile } of records.values()) {
      const { bld } = tile.data;
      for (let i = 0; i < bld.count; i++) if (insideOuter(bld, i, x, z)) return describe(tile, i);
    }
    return null;
  }

  /** The building in the middle of the picture, up to 600 m away. @returns {object|null} */
  function look() {
    const e = ctx.camera.matrixWorld.elements;
    const [ox, oy, oz] = [e[12], e[13], e[14]];
    const [dx, dy, dz] = [-e[8], -e[9], -e[10]];
    for (let t = 0.5; t < 600; t += 0.5) {
      const [x, y, z] = [ox + dx * t, oy + dy * t, oz + dz * t];
      if (y < ctx.world.heightAt(x, z)) return null;
      const found = pick(x, z);
      if (found && y < found.eave + 1) return { ...found, distance: t };
    }
    return null;
  }

  /** Breaches of S5 in what is drawn now. Empty when all is well. */
  function check() {
    const bad = [];
    const { world, stream, gfx } = ctx;
    const visible = (ids, lod) => {
      const states = batchesOf(lod).flatMap((batch, k) => (k === SHADOW ? [] : ids[k].map((id) => batch.live.get(id).visible)));
      return states.length ? (states.every(Boolean) ? 1 : states.some(Boolean) ? 0.5 : 0) : null;
    };
    for (let iz = 0; iz < world.tilesZ; iz++) {
      for (let ix = 0; ix < world.tilesX; ix++) {
        const key = world.tileKey(ix, iz);
        const rec = records.get(key);
        if (!!rec !== stream.active.has(key)) bad.push(`${key}: record ${!!rec}, stream ${!rec}`);
        if (gfx.tileMask.get('buildings', ix, iz) !== !!(rec && rec.lod1)) bad.push(`${key}: mask does not match`);
        if (!rec) continue;
        for (let q = 0; q < 4; q++) {
          const quad = rec.quads[q];
          if (quad && rec.tile.qlod[q] !== 0) bad.push(`${key}.${q}: stale LOD0`);
          const v0 = quad ? visible(quad, 0) : null;
          if (!rec.lod1) {
            if (v0) bad.push(`${key}.${q}: LOD0 over the far field`);
            continue;
          }
          const v1 = visible(rec.lod1[q], 1);
          if (v1 !== null && v1 !== (quad ? 0 : 1)) bad.push(`${key}.${q}: LOD1 ${v1} with LOD0 ${!!quad}`);
          if (v0 !== null && v0 !== 1) bad.push(`${key}.${q}: LOD0 not shown`);
        }
      }
    }
    return bad;
  }

  function count() {
    const out = { tiles: 0, quads: 0, worst, far: far.count(), kit: kit.count() };
    for (const rec of records.values()) {
      if (rec.lod1) out.tiles++;
      for (const quad of rec.quads) if (quad) out.quads++;
    }
    for (const [name, batch] of Object.entries(batches)) if (batch) out[name] = batch.count();
    return out;
  }

  /** The sign atlas: one channel, letters white on black. Drawn again once the lettering face is there, at most 1.5 s later. */
  function signAtlas(width) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = (width * SIGNS.height) / SIGNS.width;
    const texture = new CanvasTexture(canvas);
    Object.assign(texture, {
      name: 'buildings.signs', format: RedFormat, colorSpace: NoColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      anisotropy: ctx.config.quality === 'low' ? 1 : 4,
    });
    ctx.gfx.track('buildings.signs', (canvas.width * canvas.height * 4) / 3);
    drawSigns(canvas);
    texture.needsUpdate = true;
    const free = () => {
      texture.onUpdate = () => { texture.onUpdate = null; canvas.width = 0; };          // give the canvas back after the upload
      texture.needsUpdate = true;
    };
    const { fonts } = document;
    if (!fonts || !fonts.load) free();
    else {
      let timer;
      const late = new Promise((done) => { timer = setTimeout(done, 1500); });
      Promise.race([fonts.load('600 58px "Barlow Condensed"'), late]).catch(() => {}).then(() => {
        clearTimeout(timer);
        if (gone) return;
        drawSigns(canvas);
        free();
      });
    }
    return texture;
  }

  /** First capacities of a batch on the present tier. */
  function caps(name) {
    const { max } = ctx.world.manifest;
    const vertices = (name.startsWith('near') ? max.quad : max.tile).bldVerts * knobs.room[name];
    return { pieces: 64, vertices: Math.ceil(vertices / 256) * 256, indices: Math.ceil((vertices * INDICES[name]) / 512) * 512 };
  }

  function createBatches() {
    batches = {
      nearWall: new Batch('buildings.near.wall', materials.wall, caps('nearWall')),
      nearSolid: new Batch('buildings.near.solid', materials.solid, caps('nearSolid')),
      nearShadow: ctx.config.knobs.shadowDistance > 0
        ? new Batch('buildings.near.shadow', materials.shadow, { ...caps('nearShadow'), casts: true, distant }) : null,
      nearBars: new Batch('buildings.near.bars', materials.bars, caps('nearBars')),
      midWall: new Batch('buildings.mid.wall', materials.wallFar, caps('midWall')),
      midSolid: new Batch('buildings.mid.solid', materials.solidFar, caps('midSolid')),
    };
    for (const b of Object.values(batches)) if (b) root.add(b.mesh);
    if (batches.nearShadow) onlyShadow(batches.nearShadow.mesh, ctx.gfx.lights.sun.shadow);
  }

  // --- system ----------------------------------------------------------------------------

  return {
    id: 'buildings',

    init() {
      const { world, events, debug, config } = ctx;
      const { shadow } = ctx.gfx.lights.sun;
      if (!Array.isArray(shadow._cameras) || !Array.isArray(shadow.splits)) debug.error('buildings', new Error('the shadow of the sun keeps its cascades elsewhere now: `distant` cannot tell the last one, which would draw every small thing'), 'shadows');
      knobs = knobsOf(config);
      const tab = tables(world);
      const pal = palettes(world);
      const flag = world.ids.bldFlag;
      site = {
        world, palettes: pal, skip: (1 << flag.landmark) | (1 << flag.venue),
        street: (x, z) => (world.roads.nearestEdge(x, z, near, hit) ? hit : null),
        placesNear: placeFinder(world), soft: softClasses(world),
      };
      const low = config.quality === 'low';
      pictures = createPictures(ctx, { size: knobs.pictures, painters: low ? TILE_PAINTERS : [...TILE_PAINTERS, ...ROOM_PAINTERS], anisotropy: low ? 1 : 4 });
      tex = { lib: acquireMatlib(ctx), pictures: { value: pictures.texture }, signs: { value: signAtlas(knobs.signs) }, kit: { value: new Vector4() } };
      const drawing = ctx.stream.hold('buildings.pictures');
      ctx.scheduler.add(() => pictures.draw(), { priority: 3, label: 'buildings.pictures' }).finally(drawing);
      materials = {
        wall: null, solid: null, bars: barsMaterial(ctx), shadow: new MeshBasicMaterial(),                // of `shadow` only the depth is ever drawn
        wallFar: wallMaterial(ctx, tab, tex, 0), solidFar: solidMaterial(ctx, tex, 0),
      };
      nearMaterials = (detail) => {
        const key = 'near' + detail;
        materials[key] ??= wallMaterial(ctx, tab, tex, detail);
        const solid = `near${Math.min(detail, 3)}solid`;                          // Ultra differs in the façades only
        materials[solid] ??= solidMaterial(ctx, tex, Math.min(detail, 3));
        return [materials[key], materials[solid]];
      };
      [materials.wall, materials.solid] = nearMaterials(knobs.shader);
      createBatches();
      far = new FarBuildings(ctx, farMaterial(ctx), pal);
      root.add(far.group);
      kit = new Kit(ctx, kitMaterial(ctx, tex), tex.kit, pal, housesNear, distant);
      kit.setReach(...knobs.kit);
      root.add(kit.group);
      ctx.scene.add(root);
      stay(root);

      events.on('tile:enter', onEnter);
      events.on('quad:lod', onLod);
      events.on('tile:exit', onExit);
      events.on('game:ready', () => { far.load({ minArea: knobs.farArea, boxes: knobs.farBoxes, range: knobs.farRange }); });
      events.on('quality:change', ({ quality, prev }) => {
        if ((quality === 'low') !== (prev === 'low')) return;                      // core re-creates us then
        knobs = knobsOf(config);
        kit.setReach(...knobs.kit);
        changeMaterials(nearMaterials(knobs.shader));
        for (const [name, batch] of Object.entries(batches)) if (batch) batch.want(caps(name));       // grown one a frame, in preRender
        rebuild();
      });

      debug.register('buildings.colour', colour);
      debug.register('buildings.pick', pick);
      debug.register('buildings.look', look);
      debug.register('buildings.check', check);
      debug.register('buildings.count', count);
      debug.register('buildings.doorsOf', doorsOf);
      debug.register('buildings.doorsNear', doorsNear);
      debug.register('buildings.lightsNear', lightsNear);
      debug.register('buildings.far', () => ctx.scheduler.drain(far.loading));
      debug.register('buildings.landmarks', async (on = true) => {
        landmarks = !!on;
        rebuild();
        await settle();
        return landmarks;
      });
    },

    preRender() {
      Object.values(batches).some((batch) => batch?.grow());                         // new buffers go to the GPU whole: one batch a frame
      for (const rec of records.values()) casters(rec);
      // Until play begins all of them are drawn, so that everything is on the GPU before anybody looks.
      if (ctx.game?.phase === 'play') for (const name in batches) if (name !== 'nearShadow') batches[name].settle(ctx.camera, name !== 'nearBars');      // the paint of cars mirrors walls and roofs
      far.update(ctx.camera, ctx.game?.phase === 'play');
      const { elements } = ctx.camera.matrixWorld;
      kit.update(elements[12], elements[14]);
    },

    pick,
    look,
    colour,
    check,
    count,
    doorsOf,
    doorsNear,
    lightsNear,

    dispose() {
      gone = true;
      for (const rec of [...records.values()]) onExit(rec);
      for (const b of Object.values(batches)) if (b) b.dispose();
      far.dispose();
      kit.dispose();
      pictures.dispose();
      tex.signs.value.dispose();
      ctx.gfx.untrack('buildings.signs');
      tex.lib.release();
      for (const m of new Set(Object.values(materials))) m.dispose();
      ctx.scene.remove(root);
      root.clear();
    },
  };
}

/**
 * Where plants grow (three-free, deterministic).
 *
 * Everything here depends only on the seed, on world coordinates, on the data of ONE tile and on
 * the world-wide height grid, cover grid and road graph: the same tile gives the same plants whatever is loaded
 * around it. Candidates lie on grids aligned to the world, one per cell, and belong to the
 * quadrant their point falls in, so neighbours neither repeat nor miss any.
 *
 * A block of plants is `{ n, a, b, x0, z0, x1, z1 }`:
 *   a = x, y, z, scale · b = turn (radians), row of the table of variants, tint 0…1, mode
 */
import { hash32 } from '../../core/hash.js';

/** Instance modes of the impostor shader (`materials.js`). */
export const MODE = { PLACED: 0, WILD: 1, CLUMP_ALONE: 2, CLUMP: 3, FAR: 4 };

/** Bits of the occupancy grid. */
export const BLOCK = { BUILDING: 1, OBSTACLE: 2, EDGE: 4, TREE: 8, DECK: 16 };

/** Classes a plant may stand on. Everything else, sand and water included, is never planted. */
const SOFT = ['ground', 'lawn', 'meadow', 'scrub', 'forest', 'farmland', 'garden', 'golf', 'dune', 'bare', 'dirt', 'rock'];
const WOOD_SPACING = 7.2;                            // metres between candidates
const SCRUB_SPACING = 4.6;
/** Most wild plants per square metre at density 1 (one in a hundred candidates more than the rules give). */
export const WILD_MAX = Math.max(1.21 / WOOD_SPACING ** 2, 0.91 / SCRUB_SPACING ** 2);
const MIN_HEIGHT = 0.6;                             // above the sea: nothing below the tide line
const DECK_CLEAR = 3;                               // metres beside a deck kept free, on top of the clear radius of the plant
/** Metres along the tile border without garden shrubs: houses of the next tile, unknown here, reach over it. */
export const GARDEN_BORDER = 12;

const PATH_CLEAR = 0.3;                             // m on either side of a footpath
const STEPS = 150;                                  // stamps between two yields: about 1 ms
const part = (h, k) => ((h >>> (k * 8)) & 255) / 256;

/** Smooth value noise 0…1 with features of `size` metres. */
export function noise(seed, x, z, size) {
  const u = x / size;
  const v = z / size;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const f = (t) => t * t * (3 - 2 * t);
  const a = f(u - i);
  const b = f(v - j);
  const at = (m, n) => hash32(seed, m, n) / 4294967296;
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}

/** Growing list of instances. */
export class Block {
  constructor(rect) {
    Object.assign(this, { n: 0, a: [], b: [], x0: rect.x0, z0: rect.z0, x1: rect.x1, z1: rect.z1 });
  }

  add(x, y, z, scale, turn, row, tint, mode) {
    this.a.push(x, y, z, scale);
    this.b.push(turn, row, tint, mode);
    this.n++;
  }

  /** Freeze into typed arrays. */
  done() {
    this.a = Float32Array.from(this.a);
    this.b = Float32Array.from(this.b);
    return this;
  }
}

/**
 * What stands in a tile, on the 1 m cells of its class grid.
 * Generator; yields after every few buildings.
 * @returns {Generator<void, { x0, z0, size, cls: Uint8Array, block: Uint8Array } | null>} null for a tile without data
 */
export function* occupancyJob(world, data) {
  if (!data || data.empty) return null;
  const cls = world.surfaceGrid(data.ix, data.iz);
  if (!cls) return null;
  const size = world.tileSize;
  const grid = { x0: data.x0, z0: data.z0, size, cls, block: new Uint8Array(size * size) };
  yield;
  const { bld, barriers, parking, props, trees } = data;
  let work = 0;
  for (let i = 0; i < bld.count; i++) {
    const r0 = bld.ringStart[i];
    const r1 = bld.ringStart[i + 1];
    fillRings(grid, bld, r0, r1, BLOCK.BUILDING);
    for (let r = r0; r < r1; r++) {
      const v0 = bld.vertStart[r];
      const n = bld.vertStart[r + 1] - v0;
      for (let k = 0; k < n; k++) {
        const a = 2 * (v0 + k);
        const b = 2 * (v0 + ((k + 1) % n));
        work += stampLine(grid, bld.xz[a], bld.xz[a + 1], bld.xz[b], bld.xz[b + 1], 0.8, BLOCK.BUILDING, 2.8);
      }
    }
    if (work > STEPS) {
      work = 0;
      yield;
    }
  }
  for (let i = 0; i < barriers.count; i++) {
    for (let k = barriers.vertStart[i]; k + 1 < barriers.vertStart[i + 1]; k++) {
      work += stampLine(grid, barriers.xz[2 * k], barriers.xz[2 * k + 1], barriers.xz[2 * k + 2], barriers.xz[2 * k + 3], 0.7, BLOCK.OBSTACLE, 2.6);
    }
    if (work > STEPS) {
      work = 0;
      yield;
    }
  }
  yield;
  for (let i = 0; i < parking.count; i++) {
    const h = parking.heading[i];
    const x = parking.xz[2 * i];
    const z = parking.xz[2 * i + 1];
    stampLine(grid, x - 1.8 * Math.sin(h), z + 1.8 * Math.cos(h), x + 1.8 * Math.sin(h), z - 1.8 * Math.cos(h), 1.5, BLOCK.OBSTACLE, 0);
    if (i % STEPS === STEPS - 1) yield;
  }
  yield;
  yield* stampRoads(grid, world, data.decks);
  yield* stampPaths(grid, world);
  for (let i = 0; i < props.count; i++) disc(grid, props.xz[2 * i], props.xz[2 * i + 1], 1.1, BLOCK.OBSTACLE);
  for (let i = 0; i < trees.count; i++) disc(grid, trees.xz[2 * i], trees.xz[2 * i + 1], 2.2, BLOCK.TREE);
  return grid;
}

/**
 * Decks and carriageways. The class grid shows what lies UNDER a deck, and not every road is painted as
 * wide as it is. The records of the tile know all its decks; the road graph also knows the bridges whose
 * edge reaches over from the next tile. Tunnels stay free.
 */
function* stampRoads(grid, world, decks) {
  let work = 0;
  for (let i = 0; i < decks.count; i++) {
    for (let k = decks.vertStart[i]; k + 1 < decks.vertStart[i + 1]; k++) {
      work += stampLine(grid, decks.xz[2 * k], decks.xz[2 * k + 1], decks.xz[2 * k + 2], decks.xz[2 * k + 3], decks.width[i] / 2 + DECK_CLEAR, BLOCK.DECK, 0);
    }
    if (work > STEPS) {
      work = 0;
      yield;
    }
  }
  const { roads, ids } = world;
  if (!roads) return;
  const { edges } = roads;
  const bridge = 1 << ids.edgeFlag.bridge;
  const tunnel = 1 << ids.edgeFlag.tunnel;
  const half = grid.size / 2;
  for (const e of roads.edgesNear(grid.x0 + half, grid.z0 + half, half * Math.SQRT2 + 25)) {
    if (edges.flags[e] & tunnel) continue;
    const over = (edges.flags[e] & bridge) !== 0;
    const r = edges.width[e] / 2 + (over ? DECK_CLEAR : 0);
    for (let v = edges.vertStart[e]; v + 1 < edges.vertStart[e + 1]; v++) {
      work += stampLine(grid, edges.xz[2 * v], edges.xz[2 * v + 1], edges.xz[2 * v + 2], edges.xz[2 * v + 3], r, over ? BLOCK.DECK : BLOCK.OBSTACLE, 0);
    }
    if (work > STEPS) {
      work = 0;
      yield;
    }
  }
}

/** Footpaths, where the path graph is loaded: many are not painted in the class grid. Underpasses stay free. */
function* stampPaths(grid, world) {
  const { paths, ids } = world;
  if (!paths) return;
  const { edges } = paths;
  const half = grid.size / 2;
  let work = 0;
  for (const e of paths.edgesNear(grid.x0 + half, grid.z0 + half, half * Math.SQRT2 + 8)) {
    if (edges.kind[e] === ids.pathKind.underpass) continue;
    for (let v = edges.vertStart[e]; v + 1 < edges.vertStart[e + 1]; v++) {
      work += stampLine(grid, edges.xz[2 * v], edges.xz[2 * v + 1], edges.xz[2 * v + 2], edges.xz[2 * v + 3], edges.width[e] / 2 + PATH_CLEAR, BLOCK.OBSTACLE, 0);
    }
    if (work > STEPS) {
      work = 0;
      yield;
    }
  }
}

/** Set a bit in all cells whose centre lies within r of a point. */
function disc(grid, x, z, r, bit) {
  const { size, block } = grid;
  const u = x - grid.x0;
  const v = z - grid.z0;
  const i0 = Math.max(0, Math.ceil(u - r - 0.5));
  const i1 = Math.min(size - 1, Math.floor(u + r - 0.5));
  const j0 = Math.max(0, Math.ceil(v - r - 0.5));
  const j1 = Math.min(size - 1, Math.floor(v + r - 0.5));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) if ((i + 0.5 - u) ** 2 + (j + 0.5 - v) ** 2 <= r * r) block[i + j * size] |= bit;
  }
}

/** `bit` within r of a segment and EDGE within `edge`. Returns the number of steps. */
function stampLine(grid, ax, az, bx, bz, r, bit, edge) {
  const reach = Math.max(r, edge);
  const { x0, z0, size } = grid;
  if (Math.max(ax, bx) < x0 - reach || Math.min(ax, bx) > x0 + size + reach || Math.max(az, bz) < z0 - reach || Math.min(az, bz) > z0 + size + reach) return 0;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n;
    const z = az + ((bz - az) * k) / n;
    disc(grid, x, z, r, bit);
    if (edge) disc(grid, x, z, edge, BLOCK.EDGE);
  }
  return n;
}

/** Even-odd scanline fill of rings r0…r1−1. */
function fillRings(grid, s, r0, r1, bit) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = s.vertStart[r0]; k < s.vertStart[r1]; k++) {
    lo = Math.min(lo, s.xz[2 * k + 1]);
    hi = Math.max(hi, s.xz[2 * k + 1]);
  }
  const { size, block } = grid;
  const j0 = Math.max(0, Math.floor(lo - grid.z0));
  const j1 = Math.min(size - 1, Math.floor(hi - grid.z0));
  const cuts = [];
  for (let j = j0; j <= j1; j++) {
    const z = grid.z0 + j + 0.5;
    cuts.length = 0;
    for (let r = r0; r < r1; r++) {
      const v0 = s.vertStart[r];
      const n = s.vertStart[r + 1] - v0;
      for (let k = 0; k < n; k++) {
        const a = 2 * (v0 + k);
        const b = 2 * (v0 + ((k + 1) % n));
        const za = s.xz[a + 1];
        const zb = s.xz[b + 1];
        if ((za <= z) !== (zb <= z)) cuts.push(s.xz[a] + ((z - za) / (zb - za)) * (s.xz[b] - s.xz[a]) - grid.x0);
      }
    }
    cuts.sort((p, q) => p - q);
    for (let c = 0; c + 1 < cuts.length; c += 2) {
      const i1 = Math.min(size - 1, Math.floor(cuts[c + 1] - 0.5));
      for (let i = Math.max(0, Math.ceil(cuts[c] - 0.5)); i <= i1; i++) block[i + j * size] |= bit;
    }
  }
}

/**
 * Rules of the scatter for one world.
 * @param {object} world WorldData
 * @param {{ types: object[], id: Record<string, number> }} plants `plantTypes(…)`
 * @param {number} seed
 */
export function createScatter(world, plants, seed) {
  const surface = world.ids.surface;
  const soft = new Uint8Array(256);
  for (const name of SOFT) soft[surface[name]] = 1;
  const { types, id } = plants;

  const cell = (grid, x, z) => {
    const i = Math.min(grid.size - 1, Math.max(0, Math.floor(x - grid.x0)));
    const j = Math.min(grid.size - 1, Math.max(0, Math.floor(z - grid.z0)));
    return i + j * grid.size;
  };

  /** Only soft ground without obstacles within r (cells beyond the tile are not known and not asked). */
  function clear(grid, x, z, r, bits) {
    const { size, cls, block } = grid;
    const u = x - grid.x0;
    const v = z - grid.z0;
    const i0 = Math.max(0, Math.floor(u - r));
    const i1 = Math.min(size - 1, Math.floor(u + r));
    const j0 = Math.max(0, Math.floor(v - r));
    const j1 = Math.min(size - 1, Math.floor(v + r));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = i + j * size;
        if (soft[cls[k]] && !(block[k] & bits)) continue;
        // Distance from the point to the 1 m cell.
        const dx = Math.max(i - u, 0, u - i - 1);
        const dz = Math.max(j - v, 0, v - j - 1);
        if (dx * dx + dz * dz <= r * r) return false;
      }
    }
    return true;
  }

  /** Species shares of a wood at a place: pines by the western sea, gums and oaks on the hills. */
  function wood(x, z, y) {
    const stand = noise(seed + 71, x, z, 130);
    const { lon } = world.toGeo(x, z);
    const coast = lon < -9.445 && y < 110;
    if (coast) return { umbrellaPine: 0.35 + 0.5 * stand, maritimePine: 0.9 - 0.6 * stand, tamarisk: 0.03 };
    const hill = Math.min(1, Math.max(0, (y - 60) / 90));
    return {
      umbrellaPine: 0.55 * (1 - hill) * (0.4 + stand),
      maritimePine: 0.35 + 0.15 * hill,
      eucalyptus: (0.1 + 0.6 * hill) * (stand > 0.5 ? 1.7 : 0.25),
      oak: 0.22 + (stand < 0.35 ? 0.35 : 0),
    };
  }

  function pick(shares, t) {
    let sum = 0;
    for (const k in shares) sum += shares[k];
    let left = t * sum;
    for (const k in shares) {
      left -= shares[k];
      if (left < 0) return k;
    }
    return Object.keys(shares)[0];
  }

  const rowOf = (name, h) => {
    const t = types[id[name]];
    return t.base + (h % t.variants);
  };

  /** Calls `fn(x, z, hash)` once per cell of a world-aligned grid for the points inside the rectangle. */
  function each(rect, spacing, salt, fn) {
    const i1 = Math.floor(rect.x1 / spacing);
    const j1 = Math.floor(rect.z1 / spacing);
    for (let j = Math.floor(rect.z0 / spacing); j <= j1; j++) {
      for (let i = Math.floor(rect.x0 / spacing); i <= i1; i++) {
        const h = hash32(seed, salt, i, j);
        const x = (i + 0.08 + 0.84 * part(h, 0)) * spacing;
        const z = (j + 0.08 + 0.84 * part(h, 1)) * spacing;
        if (x >= rect.x0 && x < rect.x1 && z >= rect.z0 && z < rect.z1) fn(x, z, h);
      }
    }
  }

  const { forest, scrub, dune, garden, meadow, ground, bare } = surface;

  /** Plants of one kind of ground: [name, salt, spacing m, class test, clear radius, chooser → [name, scale] or null, border m]. */
  const RULES = [
    ['forest', 1, WOOD_SPACING, (c) => c === forest, 2.0, (x, z, y, t, s) => (t < 0.1 ? null : [pick(wood(x, z, y), (t - 0.1) / 0.9), 0.62 + 0.5 * s])],
    ['under', 2, WOOD_SPACING, (c) => c === forest, 1.2, (x, z, y, t, s) => (t < 0.3 ? ['lentisk', 0.6 + 0.6 * s] : null)],
    ['scrub', 3, SCRUB_SPACING, (c) => c === scrub, 1.1, (x, z, y, t, s) => {
      const patch = noise(seed + 72, x, z, 45);
      if (t < 0.018) return ['maritimePine', 0.3 + 0.3 * s];
      if (t < 0.03) return ['olive', 0.6 + 0.4 * s];
      if (t > 0.45 + 0.45 * patch) return null;
      return patch > 0.66 && t > 0.3 ? ['broom', 0.7 + 0.7 * s] : ['lentisk', 0.5 + 0.75 * s];
    }],
    ['dune', 4, 11, (c) => c === dune, 1.1, (x, z, y, t, s) => (t < 0.05 ? ['lentisk', 0.35 + 0.35 * s] : null)],
    ['garden', 5, 4.6, (c) => c === garden, 1.25, (x, z, y, t, s, edge) => {
      if (t > (edge ? 0.3 : 0.022)) return null;
      const u = edge ? t / 0.3 : t / 0.022;
      return u < 0.62 ? ['hedge', 0.65 + 0.6 * s] : u < 0.86 ? ['oleander', 0.6 + 0.45 * s] : ['lentisk', 0.5 + 0.3 * s];
    }, GARDEN_BORDER],
    ['open', 6, 13, (c) => c === meadow || c === ground || c === bare, 1.4, (x, z, y, t, s) => {
      if (noise(seed + 73, x, z, 60) < 0.5) return null;
      return t < 0.13 ? ['broom', 0.6 + 0.6 * s] : t < 0.3 ? ['lentisk', 0.45 + 0.7 * s] : null;
    }],
  ];

  const shareOfGums = (x, z, y) => {
    const w = wood(x, z, y);
    const sum = Object.values(w).reduce((p, q) => p + q, 0);
    if ((w.eucalyptus || 0) / sum > 0.38) return 'clumpGum';
    return (w.oak || 0) / sum > 0.36 ? 'clumpOak' : 'clumpPine';
  };

  return {
    clear,
    cell,

    /** Placed trees of quadrant q. */
    placed(data, q, rect) {
      const out = new Block(rect);
      const { trees } = data;
      for (let i = trees.qStart[q]; i < trees.qStart[q + 1]; i++) {
        const x = trees.xz[2 * i];
        const z = trees.xz[2 * i + 1];
        const h = hash32(seed, 9, Math.round(x * 10), Math.round(z * 10));
        const t = types[trees.species[i]];
        const raise = world.classes.surface[world.surfaceAt(x, z)].raise || 0;
        out.add(x, trees.y[i] + raise, z, trees.scale[i], part(h, 0) * Math.PI * 2, t.base + ((h >>> 8) % t.variants), part(h, 2), MODE.PLACED);
      }
      return out.done();
    },

    /**
     * Wild trees and shrubs of a quadrant. Generator, yields after every rule and 50 m.
     * @param {number} density 1 = natural
     */
    * wild(grid, rect, density) {
      const out = new Block(rect);
      if (!grid || !(density > 0)) return out.done();
      const bits = BLOCK.BUILDING | BLOCK.OBSTACLE | BLOCK.TREE | BLOCK.DECK;
      for (const [, salt, spacing, on, r, choose, border = 0] of RULES) {
        const grow = (x, z, h) => {
          if (border && Math.min(x - grid.x0, z - grid.z0, grid.x0 + grid.size - x, grid.z0 + grid.size - z) < border) return;
          const k = cell(grid, x, z);
          if (!on(grid.cls[k]) || grid.block[k] & bits) return;
          const more = hash32(h, 5);
          const y = world.heightAt(x, z);
          if (y < MIN_HEIGHT) return;
          const plant = choose(x, z, y, part(h, 2) + part(h, 3) / 256, part(more, 0), (grid.block[k] & BLOCK.EDGE) !== 0);
          if (!plant || !clear(grid, x, z, r, bits)) return;
          out.add(x, y, z, plant[1], part(more, 1) * Math.PI * 2, rowOf(plant[0], more >>> 16), part(more, 3), MODE.WILD);
        };
        for (let z0 = rect.z0; z0 < rect.z1; z0 += 50) {
          each({ x0: rect.x0, z0, x1: rect.x1, z1: Math.min(rect.z1, z0 + 50) }, spacing / Math.sqrt(density), salt, grow);
          yield;
        }
      }
      return out.done();
    },

    /** Clumps that stand for the woods of a quadrant beyond the LOD0 ring. */
    canopy(grid, rect, density) {
      const out = new Block(rect);
      if (!grid || !(density > 0)) return out.done();
      each(rect, 15 / Math.sqrt(density), 21, (x, z, h) => {
        let hits = 0;
        for (const [dx, dz] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) {
          const k = cell(grid, x + dx, z + dz);
          if (grid.block[k] & BLOCK.DECK) return;
          if (grid.cls[k] === forest && !(grid.block[k] & BLOCK.BUILDING)) hits++;
          else if (!dx && !dz) return;
        }
        if (hits < 4) return;
        const y = world.heightAt(x, z);
        if (y < MIN_HEIGHT) return;
        out.add(x, y - 0.3, z, 0.72 + 0.3 * part(h, 2), part(hash32(h, 6), 0) * Math.PI * 2, rowOf(shareOfGums(x, z, y), 0), part(h, 3), MODE.CLUMP_ALONE);
      });
      return out.done();
    },

    /**
     * Clumps of the whole world, from the cover raster. Generator.
     * @param {number} step metres between clumps, rounded to the 5 m nodes
     */
    * far(step) {
      const { coverGrid, gridW, gridH, gridStep, bounds } = world;
      const out = new Block({ x0: bounds.xMin, z0: bounds.zMin, x1: bounds.xMax, z1: bounds.zMax });
      const s = Math.max(2, Math.round(step / gridStep));
      const near = Math.max(1, Math.round(s / 4));
      const node = (i, j) => coverGrid[Math.min(gridW - 1, Math.max(0, i)) + Math.min(gridH - 1, Math.max(0, j)) * gridW];
      for (let j = s >> 1; j < gridH - 1; j += s) {
        for (let i = s >> 1; i < gridW - 1; i += s) {
          const h = hash32(seed, 22, i, j);
          const a = i + Math.round((part(h, 0) - 0.5) * s * 0.7);
          const b = j + Math.round((part(h, 1) - 0.5) * s * 0.7);
          if (a <= 0 || b <= 0 || a >= gridW - 1 || b >= gridH - 1 || node(a, b) !== forest) continue;
          let hits = 0;
          for (const [p, q] of [[near, 0], [-near, 0], [0, near], [0, -near]]) if (node(a + p, b + q) === forest) hits++;
          if (hits < 3) continue;
          // Off the node, so that no clump stands on a tile border.
          const x = bounds.xMin + a * gridStep + 1.3;
          const z = bounds.zMin + b * gridStep + 1.3;
          const y = world.heightAt(x, z);
          if (y < MIN_HEIGHT) continue;
          out.add(x, y - 1.2, z, (0.85 + 0.3 * part(h, 2)) * (step > 45 ? 1.25 : 1), part(hash32(h, 6), 0) * Math.PI * 2, rowOf(shareOfGums(x, z, y), 0), part(h, 3), MODE.FAR);
        }
        if (j % (8 * s) < s) yield;
      }
      return out.done();
    },

    /**
     * Ground cover of one square cell around the camera.
     * @param {(x: number, z: number) => object | null} gridAt occupancy grid of a loaded tile
     * @param {number} side cell side, metres
     * @param {number} per slots per cell
     * @param {boolean} grass whether grass grows too, or only heath and dune plants
     * @param {(x, y, z, scale, turn, kind, tint) => void} put
     */
    cover(gridAt, cx, cz, side, per, grass, put) {
      const n = Math.floor(Math.sqrt(per));
      const step = side / n;
      const bits = BLOCK.BUILDING | BLOCK.OBSTACLE | BLOCK.DECK;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const h = hash32(seed, 31, cx * n + i, cz * n + j);
          const x = cx * side + (i + part(h, 0)) * step;
          const z = cz * side + (j + part(h, 1)) * step;
          const grid = gridAt(x, z);
          if (!grid) continue;
          const k = cell(grid, x, z);
          if (grid.block[k] & bits) continue;
          const kind = coverKind(grid.cls[k], part(h, 2), x, z, grass);
          if (kind < 0 || !clear(grid, x, z, 0.45, bits)) continue;
          const y = world.heightAt(x, z);
          if (y < (kind === COVER.dune || kind === COVER.mat ? 1.2 : MIN_HEIGHT)) continue;
          const more = hash32(h, 7);
          put(x, y, z, 0.65 + 0.7 * part(h, 3), part(more, 0) * Math.PI * 2, kind, part(more, 1));
        }
      }
    },
  };

  function coverKind(c, t, x, z, grass) {
    const patch = noise(seed + 74, x, z, 9);
    switch (c) {
      case dune: return t < 0.75 * patch ? COVER.dune : t > 0.9 ? COVER.mat : -1;
      case scrub: return t < 0.3 + 0.35 * patch ? COVER.heath : grass && t < 0.9 ? COVER.dry : -1;
      case forest: return t < 0.12 * patch ? COVER.heath : grass && t < 0.12 + 0.25 * patch ? COVER.wood : -1;
      case meadow: return grass && t < 0.35 + 0.65 * patch ? COVER.dry : -1;
      case ground: case bare: return grass && t < 0.45 * patch ? COVER.dry : -1;
      case surface.farmland: return grass && t < 0.3 ? COVER.dry : -1;
      case surface.lawn: return grass && t < 0.8 ? COVER.lawn : -1;
      case garden: return grass && t < 0.3 + 0.5 * patch ? COVER.garden : -1;
      default: return -1;
    }
  }
}

/** Kinds of ground cover: rows of `COVERS`. */
export const COVER = { dry: 0, lawn: 1, dune: 2, heath: 3, mat: 4, garden: 5, wood: 6 };
/** Half width, height (m), atlas cell, flat (0 crossed cards, 1 lying mat, 2 short turf); two colours, or the surface class whose colour it takes. */
export const COVERS = [
  { half: 0.42, height: 0.42, cell: 'grassDry', flat: 0, c1: '#a5a05a', c2: '#d6c68c' },
  { half: 0.24, height: 0.1, cell: 'grassGreen', flat: 2, ground: 'lawn' },
  { half: 0.62, height: 0.85, cell: 'dune', flat: 0, c1: '#8d9a62', c2: '#cdbd85' },
  { half: 0.5, height: 0.52, cell: 'heath', flat: 0, c1: '#66783f', c2: '#a98a9c' },
  { half: 0.75, height: 0.1, cell: 'mat', flat: 1, c1: '#7d8f4c', c2: '#cf6a86' },
  { half: 0.24, height: 0.13, cell: 'grassGreen', flat: 2, ground: 'garden' },
  { half: 0.38, height: 0.36, cell: 'grassDry', flat: 0, c1: '#5f6038', c2: '#8a7d52' },
];

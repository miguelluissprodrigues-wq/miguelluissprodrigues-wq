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
 * The tint of pieces of hedges and creepers also holds their height and slope (`shaped`).
 * Turn is about the vertical, from +z towards +x; a module along x lies in the direction (cos turn, -sin turn).
 */
import { hypot } from '../data/arena.js';
import { HASH, hash32, hashOf2, hashOf3, hashOf4 } from '../data/hashes.js';
import { gateStretches, hedgePieces, shaped } from './walls.js';

/** Instance modes of the impostor shader (`materials.js`). */
export const MODE = { PLACED: 0, WILD: 1, CLUMP_ALONE: 2, CLUMP: 3, FAR: 4 };

/** Bits of the occupancy grid. */
export const BLOCK = { BUILDING: 1, OBSTACLE: 2, EDGE: 4, TREE: 8, DECK: 16 };

/** Classes a plant may stand on. Everything else, sand and water included, is never planted. */
const SOFT = ['ground', 'lawn', 'meadow', 'scrub', 'forest', 'farmland', 'garden', 'golf', 'dune', 'bare', 'dirt', 'rock'];
const WOOD_SPACING = 7.2;                            // metres between candidates
const SCRUB_SPACING = 4.6;
const GARDEN_SPACING = 3.1;
const CLUMP_SPACING = 15;                           // clumps of wood in the ring, and those of scrub, which are smaller
export const SCRUB_CLUMPS = 11;
/** Most wild plants per square metre at density 1: garden beds along walls have the most. */
export const WILD_MAX = 0.065;
const MIN_HEIGHT = 0.6;                             // above the sea: nothing below the tide line
const DECK_CLEAR = 3;                               // metres beside a deck kept free, on top of the clear radius of the plant
/** Metres along the tile border without garden shrubs: houses of the next tile, unknown here, reach over it. */
export const GARDEN_BORDER = 12;

const PATH_CLEAR = 0.3;                             // m on either side of a footpath
const STEPS = 150;                                  // stamps between two yields: about 1 ms
const part = (h, k) => ((h >>> (k * 8)) & 255) / 256;

/** What the loops below hand over: a place `[x, y, z]`, the hash of the candidate there. Numbers handed over one by one are objects for the garbage collector. */
const AT = new Float64Array(3);
const DICE = new Uint32Array(1);

/** Smooth value noise 0…1 with features of `size` metres. */
export function noise(seed, x, z, size) {
  SPOT[0] = x;
  SPOT[2] = z;
  noiseOf(seed, SPOT, size);
  return NOISE[0];
}
const SPOT = new Float64Array(3);
const NOISE = new Float64Array(1);

/** `noise` at p = [x, ·, z] into `NOISE[0]`: it runs some ten thousand times a second while cover is planted, and must leave nothing behind. */
function noiseOf(seed, p, size) {
  const u = p[0] / size;
  const v = p[2] / size;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const a = (u - i) * (u - i) * (3 - 2 * (u - i));
  const b = (v - j) * (v - j) * (3 - 2 * (v - j));
  hashOf3(seed, i, j);
  const n00 = HASH[0] / 4294967296;
  hashOf3(seed, i + 1, j);
  const n10 = HASH[0] / 4294967296;
  hashOf3(seed, i, j + 1);
  const n01 = HASH[0] / 4294967296;
  hashOf3(seed, i + 1, j + 1);
  const n11 = HASH[0] / 4294967296;
  NOISE[0] = (n00 * (1 - a) + n10 * a) * (1 - b) + (n01 * (1 - a) + n11 * a) * b;
}

/** @typedef {{ n: number, a: Float32Array, b: Float32Array }} Cell what `cover` and `grass` write into: x, y, z, scale; turn, kind, tint, 0 */

/** Growing list of instances. */
export class Block {
  constructor(rect) {
    Object.assign(this, { n: 0, a: rooms.pop() || new Float32Array(1024), b: rooms.pop() || new Float32Array(1024), x0: rect.x0, z0: rect.z0, x1: rect.x1, z1: rect.z1 });
  }

  add(x, y, z, scale, turn, row, tint, mode) {
    const k = 4 * this.n++;
    if (k === this.a.length) {
      this.a = doubled(this.a);
      this.b = doubled(this.b);
    }
    const { a, b } = this;
    a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = scale;
    b[k] = turn; b[k + 1] = row; b[k + 2] = tint; b[k + 3] = mode;
  }

  /** Freeze: arrays of its own length. */
  done() {
    const { a, b } = this;
    this.a = a.slice(0, 4 * this.n);
    this.b = b.slice(0, 4 * this.n);
    rooms.push(a, b);
    return this;
  }
}
/** Memory of blocks that grow. */
const rooms = [];
const doubled = (old) => {
  const next = new Float32Array(2 * old.length);
  next.set(old);
  return next;
};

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
  const n = Math.max(1, Math.ceil(hypot(bx - ax, bz - az)));
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n;
    const z = az + ((bz - az) * k) / n;
    disc(grid, x, z, r, bit);
    if (edge) disc(grid, x, z, edge, BLOCK.EDGE);
  }
  return n;
}

const CUTS = new Float64Array(512);                 // of one row; more than a building has walls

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
  const cuts = CUTS;
  for (let j = j0; j <= j1; j++) {
    const z = grid.z0 + j + 0.5;
    let count = 0;
    for (let r = r0; r < r1; r++) {
      const v0 = s.vertStart[r];
      const n = s.vertStart[r + 1] - v0;
      for (let k = 0; k < n; k++) {
        const a = 2 * (v0 + k);
        const b = 2 * (v0 + ((k + 1) % n));
        const za = s.xz[a + 1];
        const zb = s.xz[b + 1];
        if ((za <= z) !== (zb <= z)) cuts[count++] = s.xz[a] + ((z - za) / (zb - za)) * (s.xz[b] - s.xz[a]) - grid.x0;
      }
    }
    for (let c = 1; c < count; c++) {         // two or four of them
      const v = cuts[c];
      let i = c;
      for (; i > 0 && cuts[i - 1] > v; i--) cuts[i] = cuts[i - 1];
      cuts[i] = v;
    }
    for (let c = 0; c + 1 < count; c += 2) {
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
  const heightOf = world.heightOf ?? ((p) => { p[1] = world.heightAt(p[0], p[2]); });

  /** `cell` of p = [x, ·, z]. */
  const cellOf = (grid, p) => {
    const i = Math.min(grid.size - 1, Math.max(0, Math.floor(p[0] - grid.x0)));
    const j = Math.min(grid.size - 1, Math.max(0, Math.floor(p[2] - grid.z0)));
    return i + j * grid.size;
  };

  const cell = (grid, x, z) => {
    const i = Math.min(grid.size - 1, Math.max(0, Math.floor(x - grid.x0)));
    const j = Math.min(grid.size - 1, Math.max(0, Math.floor(z - grid.z0)));
    return i + j * grid.size;
  };

  /** Only soft ground without obstacles within r (cells beyond the tile are not known and not asked). */
  function clear(grid, x, z, r, bits) {
    SPOT[0] = x;
    SPOT[2] = z;
    return clearAt(grid, SPOT, r, bits);
  }

  /** `clear` at p = [x, ·, z]. */
  function clearAt(grid, p, r, bits) {
    const { size, cls, block } = grid;
    const u = p[0] - grid.x0;
    const v = p[2] - grid.z0;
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

  const grassOf = new Int8Array(256).fill(-1);
  GRASS.forEach((g, i) => { grassOf[surface[g.surface]] = i; });

  /** Share of soft ground around a point p = [x, ·, z], 0…1, into `NOISE[0]`: 0.5 on the edge, which runs smoothly through the 1 m cells. */
  function softness(grid, p) {
    const { size, cls } = grid;
    const u = Math.min(size - 1.001, Math.max(0, p[0] - grid.x0 - 0.5));
    const v = Math.min(size - 1.001, Math.max(0, p[2] - grid.z0 - 0.5));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const k = i + j * size;
    NOISE[0] = (soft[cls[k]] * (1 - a) + soft[cls[k + 1]] * a) * (1 - b) + (soft[cls[k + size]] * (1 - a) + soft[cls[k + size + 1]] * a) * b;
  }

  /** Does the edge of the soft ground run here? */
  function partly(grid, x, z) {
    SPOT[0] = x;
    SPOT[2] = z;
    softness(grid, SPOT);
    return NOISE[0] < 0.99 && NOISE[0] > 0.01;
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

  /**
   * Calls `fn()` once per cell of a world-aligned grid for the points inside the rectangle, which lie in `AT` with their hash in `DICE`; with `kinds` (1 by surface class) only for
   * those on such ground of the occupancy `grid`: a call for every point of a quadrant would leave megabytes of boxed numbers behind.
   */
  function each(rect, spacing, salt, fn, grid = null, kinds = null) {
    const i1 = Math.floor(rect.x1 / spacing);
    const j1 = Math.floor(rect.z1 / spacing);
    for (let j = Math.floor(rect.z0 / spacing); j <= j1; j++) {
      for (let i = Math.floor(rect.x0 / spacing); i <= i1; i++) {
        hashOf4(seed, salt, i, j);
        const h = HASH[0];
        const x = (i + 0.08 + 0.84 * part(h, 0)) * spacing;
        const z = (j + 0.08 + 0.84 * part(h, 1)) * spacing;
        if (!(x >= rect.x0 && x < rect.x1 && z >= rect.z0 && z < rect.z1)) continue;
        if (kinds !== null) {
          const a = Math.min(grid.size - 1, Math.max(0, Math.floor(x - grid.x0)));
          const b = Math.min(grid.size - 1, Math.max(0, Math.floor(z - grid.z0)));
          if (!kinds[grid.cls[a + b * grid.size]]) continue;
        }
        AT[0] = x;
        AT[2] = z;
        DICE[0] = h;
        fn();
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
      if (t < 0.045 && y < 60) return [s < 0.6 ? 'agave' : 'pricklyPear', 0.6 + 0.6 * s];
      if (t > 0.45 + 0.45 * patch) return null;
      return patch > 0.66 && t > 0.3 ? ['broom', 0.7 + 0.7 * s] : ['lentisk', 0.5 + 0.75 * s];
    }],
    ['dune', 4, 11, (c) => c === dune, 1.1, (x, z, y, t, s) => (t < 0.05 ? ['lentisk', 0.35 + 0.35 * s] : t < 0.075 ? ['agave', 0.6 + 0.5 * s] : null)],
    // Along walls and houses borders of mixed shrubs, by groups of about 9 m; on the open lawn a few islands.
    ['garden', 5, GARDEN_SPACING, (c) => c === garden, 1.0, (x, z, y, t, s, edge) => {
      const group = noise(seed + 75, x, z, 9);
      const island = noise(seed + 76, x, z, 13);
      if (t > (edge ? 0.5 : island > 0.8 ? 0.6 : 0.005)) return null;
      const near = y < 45 && noise(seed + 77, x, z, 120) > 0.45;       // dry gardens by the sea
      const pickOf = group < 0.3 ? 'hedge' : group < 0.47 ? 'pittosporum' : group < 0.6 ? 'oleander' : group < 0.72 ? (near ? 'agave' : 'pittosporum') : group < 0.8 && near ? 'pricklyPear' : 'lentisk';
      return [pickOf, (pickOf === 'lentisk' ? 0.42 : 0.55) + 0.45 * s];
    }, GARDEN_BORDER],
    ['open', 6, 13, (c) => c === meadow || c === ground || c === bare, 1.4, (x, z, y, t, s) => {
      if (noise(seed + 73, x, z, 60) < 0.5) return null;
      return t < 0.13 ? ['broom', 0.6 + 0.6 * s] : t < 0.3 ? ['lentisk', 0.45 + 0.7 * s] : null;
    }],
  ];
  /** The class tests of the rules as tables, and those of beds and clumps. */
  const table = (on) => Uint8Array.from({ length: 256 }, (_, c) => (on(c) ? 1 : 0));
  const GROUNDS = RULES.map(([, , , on]) => table(on));
  const BEDS = table((c) => c === garden);
  const WOODS = table((c) => c === forest);
  const HEATH = table((c) => c === scrub);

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
      for (let n = 0; n < RULES.length; n++) {
        const [, salt, spacing, , r, choose, border = 0] = RULES[n];
        const grow = () => {
          const x = AT[0];
          const z = AT[2];
          if (border && Math.min(x - grid.x0, z - grid.z0, grid.x0 + grid.size - x, grid.z0 + grid.size - z) < border) return;
          const k = cellOf(grid, AT);
          if (grid.block[k] & bits) return;
          const h = DICE[0];
          const more = hash32(h, 5);
          heightOf(AT);
          const y = AT[1];
          if (y < MIN_HEIGHT) return;
          const plant = choose(x, z, y, part(h, 2) + part(h, 3) / 256, part(more, 0), (grid.block[k] & BLOCK.EDGE) !== 0);
          if (!plant || !clearAt(grid, AT, r, bits)) return;
          out.add(x, y, z, plant[1], part(more, 1) * Math.PI * 2, rowOf(plant[0], more >>> 16), part(more, 3), MODE.WILD);
        };
        for (let z0 = rect.z0; z0 < rect.z1; z0 += 50) {
          each({ x0: rect.x0, z0, x1: rect.x1, z1: Math.min(rect.z1, z0 + 50) }, spacing / Math.sqrt(density), salt, grow, grid, GROUNDS[n]);
          yield;
        }
      }
      return out.done();
    },

    /** Clumps that stand for the woods and the scrub of a quadrant beyond the LOD0 ring. */
    canopy(grid, rect, density) {
      const out = new Block(rect);
      if (!grid || !(density > 0)) return out.done();
      const put = (x, z, h, wanted) => {
        const kind = grid.cls[cell(grid, x, z)];
        if (kind !== wanted || (kind === scrub && part(h, 2) > 0.35 + 0.5 * noise(seed + 72, x, z, 45))) return;
        let hits = 0;
        for (const [dx, dz] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) {
          const k = cell(grid, x + dx, z + dz);
          if (grid.block[k] & BLOCK.DECK) return;
          if (grid.cls[k] === kind && !(grid.block[k] & BLOCK.BUILDING)) hits++;
          else if (!dx && !dz) return;
        }
        if (hits < 4) return;
        const y = world.heightAt(x, z);
        if (y < MIN_HEIGHT) return;
        out.add(x, y - (kind === scrub ? 0.1 : 0.3), z, 0.72 + 0.3 * part(h, 2), part(hash32(h, 6), 0) * Math.PI * 2, rowOf(kind === scrub ? 'clumpScrub' : shareOfGums(x, z, y), 0), part(h, 3), MODE.CLUMP_ALONE);
      };
      each(rect, CLUMP_SPACING / Math.sqrt(density), 21, () => put(AT[0], AT[2], DICE[0], forest), grid, WOODS);
      each(rect, SCRUB_CLUMPS / Math.sqrt(density), 24, () => put(AT[0], AT[2], DICE[0], scrub), grid, HEATH);
      return out.done();
    },

    /**
     * Clumps of the whole world, from the cover raster. Generator.
     * @param {number} step metres between clumps of wood, rounded to the 5 m nodes
     * @param {number} [scrubStep] the same for scrub; 0 = none
     */
    * far(step, scrubStep = 0) {
      const { coverGrid, gridW, gridH, gridStep, bounds } = world;
      const out = new Block({ x0: bounds.xMin, z0: bounds.zMin, x1: bounds.xMax, z1: bounds.zMax });
      const node = (i, j) => coverGrid[Math.min(gridW - 1, Math.max(0, i)) + Math.min(gridH - 1, Math.max(0, j)) * gridW];
      const kinds = [{ kind: forest, salt: 22, step }];
      if (scrubStep) kinds.push({ kind: scrub, salt: 23, step: scrubStep });
      for (const { kind, salt, step: apart } of kinds) {
        const s = Math.max(2, Math.round(apart / gridStep));
        const near = Math.max(1, Math.round(s / 4));
        for (let j = s >> 1, line = 0; j < gridH - 1; j += s, line++) {
          for (let i = s >> 1; i < gridW - 1; i += s) {
            const h = hash32(seed, salt, i, j);
            const a = i + Math.round((part(h, 0) - 0.5) * s * 0.7);
            const b = j + Math.round((part(h, 1) - 0.5) * s * 0.7);
            if (a <= 0 || b <= 0 || a >= gridW - 1 || b >= gridH - 1 || node(a, b) !== kind) continue;
            let hits = 0;
            for (const [p, q] of [[near, 0], [-near, 0], [0, near], [0, -near]]) if (node(a + p, b + q) === kind) hits++;
            if (hits < 3) continue;
            // Off the node, so that no clump stands on a tile border.
            const x = bounds.xMin + a * gridStep + 1.3;
            const z = bounds.zMin + b * gridStep + 1.3;
            const y = world.heightAt(x, z);
            if (y < MIN_HEIGHT) continue;
            const turn = part(hash32(h, 6), 0) * Math.PI * 2;
            if (kind === scrub) {
              // The patches of `canopy`, larger because there are fewer.
              if (part(h, 2) > 0.45 + 0.5 * noise(seed + 72, x, z, 45)) continue;
              out.add(x, y - 0.3, z, 1.15 + 0.5 * part(h, 3), turn, rowOf('clumpScrub', 0), part(h, 3), MODE.FAR);
            } else out.add(x, y - 1.2, z, (0.85 + 0.3 * part(h, 2)) * (step > 45 ? 1.25 : 1), turn, rowOf(shareOfGums(x, z, y), 0), part(h, 3), MODE.FAR);
          }
          if (line % 4 === 3) yield;
        }
      }
      return out.done();
    },

    /**
     * Tufts of grass of one square cell. Any first part of them is spread evenly over the cell.
     * @param {Cell} into gets them; the sixth number is the row of `GRASS`
     */
    grass(gridAt, cx, cz, side, per, into) {
      const bits = BLOCK.BUILDING | BLOCK.OBSTACLE | BLOCK.DECK;
      const start = hash32(seed, 41, cx, cz);
      let grid = null;
      for (let i = 0; i < per; i++) {
        const u = (part(start, 0) + i * 0.7548776662) % 1;
        const v = (part(start, 1) + i * 0.569840291) % 1;
        const x = (cx + u) * side;
        const z = (cz + v) * side;
        if (!grid || x < grid.x0 || z < grid.z0 || x >= grid.x0 + grid.size || z >= grid.z0 + grid.size) grid = gridAt(x, z);
        if (!grid) continue;
        AT[0] = x;
        AT[2] = z;
        const k = cellOf(grid, AT);
        const kind = grassOf[grid.cls[k]];
        if (kind < 0 || grid.block[k] & bits) continue;
        hashOf2(start, i);
        const h = HASH[0];
        const { share, patch } = GRASS[kind];
        noiseOf(seed + 78, AT, 2.6);
        const thick = NOISE[0];
        if (part(h, 0) > share * (1 - patch + 2 * patch * thick)) continue;
        softness(grid, AT);
        if (NOISE[0] < 0.72) continue;
        heightOf(AT);
        const y = AT[1];
        if (y < MIN_HEIGHT) continue;
        const o = 4 * into.n++;
        const { a, b } = into;
        a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = (0.7 + 0.3 * part(h, 1)) * (0.75 + 0.5 * thick);
        b[o] = part(h, 2) * Math.PI * 2; b[o + 1] = kind; b[o + 2] = part(h, 3); b[o + 3] = 0;
      }
    },

    /**
     * Dressing of a quadrant, for the metres around the camera: leaves on hedges, creepers on garden walls, flowers and
     * herbs in beds, weeds at the foot of walls, fallen leaves. Generator.
     * @param {number} density 0…1; at 0 only hedges and creepers
     */
    * dress(data, grid, q, rect, density) {
      const out = new Block(rect);
      if (!grid) return out.done();
      const { barriers, trees } = data;
      const names = world.classes.barrierType.map((t) => t.name);
      const row = (name) => types[id[name]].base;
      const classAt = (x, z) => grid.cls[cell(grid, x, z)];
      /** Metres the ground rises per metre along (ex, ez). */
      const steep = (x, z, ex, ez) => (world.heightAt(x + 0.6 * ex, z + 0.6 * ez) - world.heightAt(x - 0.6 * ex, z - 0.6 * ez)) / 1.2;
      let work = 0;
      for (let i = barriers.qStart[q]; i < barriers.qStart[q + 1]; i++) {
        const name = names[barriers.type[i]];
        const { thickness } = world.classes.barrierType[barriers.type[i]];
        const h = barriers.height[i];
        const hedge = name === 'hedge';
        const wall = (name === 'gardenWall' || name === 'wall') && h >= 1;
        const first = barriers.vertStart[i];
        const last = barriers.vertStart[i + 1] - 1;
        let gates = null;                           // worked out when the first creeper asks
        let along = 0;                              // metres from the start of the barrier
        for (let k = first; k < last; k++) {
          const ax = barriers.xz[2 * k];
          const az = barriers.xz[2 * k + 1];
          const dx = barriers.xz[2 * k + 2] - ax;
          const dz = barriers.xz[2 * k + 3] - az;
          const l = Math.hypot(dx, dz);
          const start = along;
          along += l;
          if (l < (hedge ? 0.35 : 0.6)) continue;
          const turn = Math.atan2(-dz, dx);
          const [ex, ez] = [dx / l, dz / l];
          if (hedge) {
            hedgePieces(barriers.xz, first, last, k, thickness / 2, (t, end, long) => {
              const [x, z] = [ax + ex * t, az + ez * t];
              const g = hash32(seed, 42, Math.round(x * 8), Math.round(z * 8));
              // Half of the pieces lie the other way round; one with an end has it on its +x side.
              const back = end ? end < 0 : (g & 1) === 1;
              out.add(x, world.heightAt(x, z), z, 1, turn + (back ? Math.PI : 0), row(end ? 'hedgeEnd' : 'hedgeFace'),
                shaped(0.35 + 0.3 * part(g, 2), h / types[id.hedgeFace].height, (back ? -1 : 1) * steep(x, z, ex, ez), long), MODE.PLACED);
            });
          }
          const long = types[id.creeperIvy].crownR * 1.35;
          if (wall && l > long) {
            const n = Math.floor(l / long);
            for (let m = 0; m < n; m++) {
              const t = ((m + 0.5) / n) * l;
              const [x, z] = [ax + ex * t, az + ez * t];
              if (noise(seed + 79, x, z, 11) < 0.7) continue;
              const [gx, gz] = [-ez * 1.4, ex * 1.4];
              if (classAt(x + gx, z + gz) !== garden && classAt(x - gx, z - gz) !== garden) continue;
              const g = hash32(seed, 43, Math.round(x * 8), Math.round(z * 8));
              const kind = noise(seed + 80, x, z, 23) > 0.5 ? 'creeperMagenta' : 'creeperIvy';
              const s = 0.9 + 0.35 * part(g, 1);
              const reach = types[id[kind]].crownR * s;
              gates ??= gateStretches(world, data, i);
              if (gates.some(([from, to]) => start + t + reach > from && start + t - reach < to)) continue;
              out.add(x, world.heightAt(x, z) + h - 0.78 * types[id[kind]].height * s, z, s, turn + (g & 1 ? Math.PI : 0), row(kind), shaped(part(g, 2), 1, (g & 1 ? -1 : 1) * steep(x, z, ex, ez)), MODE.PLACED);
            }
          }
          if (density > 0 && (wall || name === 'fence' || name === 'retainingWall')) {
            const n = Math.floor((l / 1.4) * density);
            for (let m = 0; m < n; m++) {
              const g = hash32(seed, 44, Math.round(ax * 8) + m * 977, Math.round(az * 8));
              if (part(g, 0) > 0.34) continue;
              const t = ((m + part(g, 1)) / n) * l;
              const off = (thickness / 2 + 0.09) * (g & 1 ? 1 : -1);
              const [x, z] = [ax + ex * t - ez * off, az + ez * t + ex * off];
              const kind = world.classes.surface[classAt(x, z)];
              if (kind.family === 'road' || kind.family === 'water' || kind.family === 'sand') continue;
              const y = world.heightAt(x, z);
              if (y < MIN_HEIGHT) continue;
              out.add(x, y + (kind.raise || 0), z, 0.5 + 0.7 * part(g, 2), part(g, 3) * 6.28, row('weed'), part(g, 3), MODE.PLACED);
            }
          }
          work += l;
          if (work > 260) {
            work = 0;
            yield;
          }
        }
      }
      if (!(density > 0)) return out.done();
      yield;
      // Beds: the shares of herbs and flowers follow the borders of the shrubs.
      const bits = BLOCK.BUILDING | BLOCK.OBSTACLE | BLOCK.DECK;
      for (let z0 = rect.z0; z0 < rect.z1; z0 += 25) {
        each({ x0: rect.x0, z0, x1: rect.x1, z1: Math.min(rect.z1, z0 + 25) }, 1.15 / Math.sqrt(density), 45, () => {
          const k = cellOf(grid, AT);
          if (grid.block[k] & bits) return;
          const g = DICE[0];
          const edge = (grid.block[k] & BLOCK.EDGE) !== 0;
          if (part(g, 2) > 0.6) return;             // whatever the noise says
          if (!edge) {
            noiseOf(seed + 76, AT, 13);
            if (part(g, 2) > (NOISE[0] > 0.78 ? 0.6 : 0)) return;
          } else if (part(g, 2) > 0.55) return;
          noiseOf(seed + 81, AT, 6);
          if (NOISE[0] < 0.58 || !clearAt(grid, AT, 0.4, bits)) return;
          heightOf(AT);
          const x = AT[0];
          const y = AT[1];
          const z = AT[2];
          if (y < MIN_HEIGHT) return;
          noiseOf(seed + 82, AT, 7);
          const kind = NOISE[0];
          const name = kind < 0.45 ? 'lavender' : kind < 0.55 ? 'bedCool' : kind < 0.65 ? 'bedWarm' : 'aloe';
          const more = hash32(g, 8);
          out.add(x, y, z, 0.75 + 0.5 * part(more, 0), part(more, 1) * 6.28, row(name), part(more, 2), MODE.PLACED);
        }, grid, BEDS);
        yield;
      }
      for (let i = trees.qStart[q]; i < trees.qStart[q + 1]; i++) {
        const t = types[trees.species[i]];
        const violet = t.name === 'jacaranda';
        if (!violet && t.name !== 'plane' && t.name !== 'oak' && t.name !== 'eucalyptus') continue;
        const n = Math.round((violet ? 9 : 5) * density);
        for (let m = 0; m < n; m++) {
          const g = hash32(seed, 46, Math.round(trees.xz[2 * i] * 8) + m, Math.round(trees.xz[2 * i + 1] * 8));
          const a = part(g, 0) * 6.28;
          const d = (0.5 + t.crownR * 0.85 * Math.sqrt(part(g, 1))) * trees.scale[i];
          const x = trees.xz[2 * i] + Math.cos(a) * d;
          const z = trees.xz[2 * i + 1] + Math.sin(a) * d;
          if (x < rect.x0 || x >= rect.x1 || z < rect.z0 || z >= rect.z1) continue;
          const k = cell(grid, x, z);
          const kind = world.classes.surface[grid.cls[k]];
          if (kind.family === 'water' || grid.block[k] & (BLOCK.BUILDING | BLOCK.DECK) || partly(grid, x, z)) continue;
          out.add(x, world.heightAt(x, z) + (kind.raise || 0), z, 0.7 + 0.5 * part(g, 2), part(g, 3) * 6.28, row(violet ? 'litterViolet' : 'litterDry'), part(g, 3), MODE.PLACED);
        }
        if (i % 40 === 39) yield;
      }
      return out.done();
    },

    /**
     * Ground cover of one square cell around the camera.
     * @param {(x: number, z: number) => object | null} gridAt occupancy grid of a loaded tile
     * @param {number} side cell side, metres
     * @param {number} per slots per cell
     * @param {boolean} grass whether grass grows too, or only heath and dune plants
     * @param {Cell} into gets them; the sixth number is a kind of `COVER`
     */
    cover(gridAt, cx, cz, side, per, grass, into) {
      const n = Math.floor(Math.sqrt(per));
      const step = side / n;
      let grid = null;
      const bits = BLOCK.BUILDING | BLOCK.OBSTACLE | BLOCK.DECK;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          hashOf4(seed, 31, cx * n + i, cz * n + j);
          const h = HASH[0];
          const x = cx * side + (i + part(h, 0)) * step;
          const z = cz * side + (j + part(h, 1)) * step;
          if (!grid || x < grid.x0 || z < grid.z0 || x >= grid.x0 + grid.size || z >= grid.z0 + grid.size) grid = gridAt(x, z);
          if (!grid) continue;
          AT[0] = x;
          AT[2] = z;
          const k = cellOf(grid, AT);
          if (grid.block[k] & bits) continue;
          const kind = coverKind(grid.cls[k], (h >>> 16) & 255, grass);
          if (kind < 0 || !clearAt(grid, AT, 0.45, bits)) continue;
          heightOf(AT);
          const y = AT[1];
          if (y < (kind === COVER.dune || kind === COVER.mat ? 1.2 : MIN_HEIGHT)) continue;
          hashOf2(h, 7);
          const more = HASH[0];
          const o = 4 * into.n++;
          const { a, b } = into;
          a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = 0.65 + 0.7 * part(h, 3);
          b[o] = part(more, 0) * Math.PI * 2; b[o + 1] = kind; b[o + 2] = part(more, 1); b[o + 3] = 0;
        }
      }
    },
  };

  /** Kind of cover at `AT` on ground of class c, -1 none; `dice` 0…255. */
  function coverKind(c, dice, grass) {
    if (c !== dune && c !== scrub && c !== forest && c !== meadow && c !== ground && c !== bare && c !== surface.farmland) return -1;
    const t = dice / 256;
    noiseOf(seed + 74, AT, 9);
    const patch = NOISE[0];
    switch (c) {
      case dune: return t < 0.75 * patch ? COVER.dune : t > 0.9 ? COVER.mat : -1;
      case scrub: return t < 0.3 + 0.35 * patch ? COVER.heath : grass && t < 0.9 ? COVER.dry : -1;
      case forest: return t < 0.12 * patch ? COVER.heath : grass && t < 0.12 + 0.25 * patch ? COVER.wood : -1;
      case meadow: return grass && t < 0.35 + 0.65 * patch ? COVER.dry : -1;
      case ground: case bare: return grass && t < 0.45 * patch ? COVER.dry : -1;
      case surface.farmland: return grass && t < 0.3 ? COVER.dry : -1;
      default: return -1;
    }
  }
}

/** Kinds of ground cover: rows of `COVERS`. */
export const COVER = { dry: 0, dune: 1, heath: 2, mat: 3, wood: 4 };
/** Half width, height (m), atlas cell, flat (0 crossed cards, 1 lying mat); two colours. */
export const COVERS = [
  { half: 0.42, height: 0.42, cell: 'grassDry', flat: 0, c1: '#a5a05a', c2: '#d6c68c' },
  { half: 0.62, height: 0.85, cell: 'dune', flat: 0, c1: '#8d9a62', c2: '#cdbd85' },
  { half: 0.5, height: 0.52, cell: 'heath', flat: 0, c1: '#66783f', c2: '#a98a9c' },
  { half: 0.75, height: 0.1, cell: 'mat', flat: 1, c1: '#7d8f4c', c2: '#cf6a86' },
  { half: 0.38, height: 0.36, cell: 'grassDry', flat: 0, c1: '#5f6038', c2: '#8a7d52' },
];

/**
 * Grass of solid blades, by the class it grows on, whose colour it takes: height and width of a blade (m), share of
 * dry blades, radius of a tuft (m), share of the tufts that grow, and how patchy they are (0 even … 0.5).
 */
export const GRASS = [
  { surface: 'lawn', height: 0.11, width: 0.0065, dry: 0.15, spread: 0.27, share: 1, patch: 0 },
  { surface: 'garden', height: 0.16, width: 0.007, dry: 0.35, spread: 0.25, share: 0.9, patch: 0.25 },
  { surface: 'golf', height: 0.045, width: 0.004, dry: 0.05, spread: 0.27, share: 1, patch: 0 },
  { surface: 'meadow', height: 0.36, width: 0.005, dry: 0.8, spread: 0.17, share: 0.7, patch: 0.4 },
  { surface: 'forest', height: 0.2, width: 0.0045, dry: 0.6, spread: 0.14, share: 0.32, patch: 0.5 },
  { surface: 'scrub', height: 0.26, width: 0.005, dry: 0.7, spread: 0.15, share: 0.4, patch: 0.45 },
];

/**
 * From a `bld` record to something the builders can work with: rings, edges with their
 * neighbours, storey heights, the front of the house, the wall panels and their window bays.
 * No three, no DOM: runs in Node.
 */
import { mulberry32 } from '../../core/hash.js';
import { FREE, hypot, sort } from '../data/arena.js';
import { hash32 } from '../data/hashes.js';

const SINK = 0.8;                                   // walls start this far below the lowest ground
const EDGE_MARGIN = 0.4;                            // no opening closer than this to the end of a wall
const ROW_BAY = 7.2;                                // width of one house in a long row
const GRID = 16;                                    // metres, cells of the search for neighbours
const CLOSE = 0.35;                                 // metres: a neighbour nearer than this leaves no room for an eave
const DOOR_DROP = 2.2;                              // metres a flight of steps climbs to a door
const GARAGE = [-0.45, 0.35];                       // metres the floor of a garage may stand above the ground before it
const DOOR_SUNK = 0.5;                              // metres the ground may stand above the floor at a door
const byte = (v) => Math.floor(v * 20 + 1e-6) / 20; // storey heights as the façade shader gets them
const ROW_MIN = 14;                                 // walls longer than this are rows of houses

/** Records of one tile by mass id. */
export function massIndex(bld) {
  const map = new Map();
  for (let i = 0; i < bld.count; i++) {
    const list = map.get(bld.mass[i]);
    if (list) list.push(i);
    else map.set(bld.mass[i], [i]);
  }
  return map;
}

const boxes = new WeakMap();
/** Bounds x0, z0, x1, z1 of the outer ring of every record of a tile, worked out once. */
export function boxesOf(bld) {
  let box = boxes.get(bld);
  if (box) return box;
  box = new Float32Array(4 * bld.count);
  for (let i = 0; i < bld.count; i++) {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let v = bld.vertStart[bld.ringStart[i]], e = bld.vertStart[bld.ringStart[i] + 1]; v < e; v++) {
      x0 = Math.min(x0, bld.xz[2 * v]);
      x1 = Math.max(x1, bld.xz[2 * v]);
      z0 = Math.min(z0, bld.xz[2 * v + 1]);
      z1 = Math.max(z1, bld.xz[2 * v + 1]);
    }
    box.set([x0, z0, x1, z1], 4 * i);
  }
  boxes.set(bld, box);
  return box;
}

const extents = new WeakMap();
/** Bounds x0, z0, x1, z1 of all footprints of a tile and a little more, worked out once. */
export function extentOf(bld) {
  let e = extents.get(bld);
  if (e) return e;
  e = new Float64Array([Infinity, Infinity, -Infinity, -Infinity]);
  const box = boxesOf(bld);
  for (let k = 0; k < box.length; k++) e[k & 3] = k & 2 ? Math.max(e[k & 3], box[k] + 0.02) : Math.min(e[k & 3], box[k] - 0.02);
  extents.set(bld, e);
  return e;
}

/** Is (x, z) inside the outer ring of record i? */
export function insideOuter(bld, i, x, z) {
  SPOT[0] = x;
  SPOT[1] = z;
  return holds(bld, i, SPOT);
}
const SPOT = new Float64Array(2);

/** `insideOuter` of p = [x, z]: numbers handed over one by one are objects for the garbage collector. */
export function holds(bld, i, p) {
  const x = p[0];
  const z = p[1];
  const box = boxesOf(bld);
  const b = 4 * i;
  if (x < box[b] - 0.01 || z < box[b + 1] - 0.01 || x > box[b + 2] + 0.01 || z > box[b + 3] + 0.01) return false;
  const r = bld.ringStart[i];
  const { xz } = bld;
  let inside = false;
  for (let v = bld.vertStart[r], e = bld.vertStart[r + 1], u = e - 1; v < e; u = v++) {
    const zv = xz[2 * v + 1];
    const zu = xz[2 * u + 1];
    if (zv > z !== zu > z && x < ((xz[2 * u] - xz[2 * v]) * (z - zv)) / (zu - zv) + xz[2 * v]) inside = !inside;
  }
  return inside;
}

/** Records of one tile by place: `at(x, z, visit(i))` calls for every footprint over a point. */
export class FootprintGrid {
  constructor(bld) {
    this.bld = bld;
    this.cells = new Map();
    const box = boxesOf(bld);
    for (let i = 0; i < bld.count; i++) {
      const x0 = box[4 * i];
      const z0 = box[4 * i + 1];
      const x1 = box[4 * i + 2];
      const z1 = box[4 * i + 3];
      for (let cx = Math.floor(x0 / GRID); cx <= Math.floor(x1 / GRID); cx++) {
        for (let cz = Math.floor(z0 / GRID); cz <= Math.floor(z1 / GRID); cz++) {
          const key = cx * 65536 + cz;
          const list = this.cells.get(key);
          if (list) list.push(i);
          else this.cells.set(key, [i]);
        }
      }
    }
  }

  /** `visit(i)` once for every footprint with a cell that touches the square of r metres around a point. */
  near(x, z, r, visit) {
    const seen = new Set();
    for (let cx = Math.floor((x - r) / GRID); cx <= Math.floor((x + r) / GRID); cx++) {
      for (let cz = Math.floor((z - r) / GRID); cz <= Math.floor((z + r) / GRID); cz++) {
        for (const i of this.cells.get(cx * 65536 + cz) || []) {
          if (seen.has(i)) continue;
          seen.add(i);
          visit(i);
        }
      }
    }
  }

  /** Highest eave of a footprint over a point, but for record `self` and those of kind `without`; NaN when there is none. */
  eaveAt(x, z, self = -1, without = -1) {
    let eave = NaN;
    const list = this.cells.get(Math.floor(x / GRID) * 65536 + Math.floor(z / GRID));
    if (!list) return eave;
    const { bld } = this;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      if (i === self || bld.kind[i] === without || eave >= bld.eave[i] || !insideOuter(bld, i, x, z)) continue;
      eave = bld.eave[i];
    }
    return eave;
  }

  at(x, z, visit) {
    for (const i of this.cells.get(Math.floor(x / GRID) * 65536 + Math.floor(z / GRID)) || []) {
      if (insideOuter(this.bld, i, x, z)) visit(i);
    }
  }
}

/** Hash of a building: its first vertex in world decimetres (DATA_FORMAT 7.5, D 8). */
export function buildingSeed(bld, i) {
  const v = bld.vertStart[bld.ringStart[i]];
  return hash32(Math.round(bld.xz[2 * v] * 10), Math.round(bld.xz[2 * v + 1] * 10));
}

/**
 * @typedef {object} Building
 * @property {number} i record, `mass`, `seed` (of the footprint), `rnd()` a stream of its own
 * @property {object} kind, roof, style class entries; `palette` the id
 * @property {{shop,annex,blank}} is flags as booleans
 * @property {number} base lowest ground, `eave`, `floors`, `floorH`, `groundH` (multiples of 5 cm, so that geometry
 *   and façade shader agree); `floor0` = height of the ground floor
 * @property {object[][]} rings edges per ring; `other` eave of the neighbour behind a party edge, `close` of one
 *   that stands within 35 cm of a free edge, else NaN
 */

const EDGE = sort(() => ({ p: null, q: null, l: 0.5, dx: 0.5, dz: 0.5, nx: 0.5, nz: 0.5, party: false, other: 0.5, close: 0.5 }));

/** Shares of an edge at which `readBuilding` looks for a neighbour. */
const BESIDE = [0.15, 0.5, 0.85];

/**
 * @param {object} world WorldData
 * @param {object} bld `TileData.bld`
 * @param {number} i
 * @param {(mass: number, x: number, z: number, self: number) => number} eaveAt eave of the building of the same
 *   mass at a point; NaN when none is known there. It may have a method `of(mass, p, self)` that puts the same for p = [x, z] into p[2]
 * @param {Arena} [arena] what the building is made of (`data/arena.js`)
 * @returns {Building}
 */
export function readBuilding(world, bld, i, eaveAt, arena = FREE) {
  const { classes, ids } = world;
  const flags = bld.flags[i];
  const { bldFlag } = ids;
  const annex = (flags & (1 << bldFlag.annex)) !== 0;
  const kind = classes.buildingKind[bld.kind[i]];
  const seed = buildingSeed(bld, i);
  const base = bld.base[i];
  const eave = bld.eave[i];
  const floors = Math.max(1, bld.floors[i]);
  let { floorH, groundH } = annex ? classes.buildingKind[ids.buildingKind.annex] : kind;
  const stack = groundH + (floors - 1) * floorH;
  if (eave - base < stack - 0.05) {                 // lower than its floors need: lower ceilings
    const s = (eave - base) / stack;
    floorH = byte(floorH * s);
    groundH = byte(Math.max(eave - base - (floors - 1) * floorH, 0.05));           // the ground floor takes what rounding leaves
  }
  const all = arena.top;
  let sx = 0;
  let sz = 0;
  let perimeter = 0;
  for (let r = bld.ringStart[i]; r < bld.ringStart[i + 1]; r++) {
    const from = bld.vertStart[r];
    const n = bld.vertStart[r + 1] - from;
    const start = arena.top;
    for (let k = 0; k < n; k++) {
      const v = from + k;
      const w = from + ((k + 1) % n);
      const lx = bld.xz[2 * w] - bld.xz[2 * v];
      const lz = bld.xz[2 * w + 1] - bld.xz[2 * v + 1];
      const l = hypot(lx, lz);
      if (l < 1e-3) continue;
      const p = arena.two(bld.xz[2 * v], bld.xz[2 * v + 1]);
      const q = arena.two(bld.xz[2 * w], bld.xz[2 * w + 1]);
      const dx = lx / l;
      const dz = lz / l;
      const e = arena.of(EDGE);
      e.p = p;
      e.q = q;
      e.l = l;
      e.dx = dx;
      e.dz = dz;
      e.nx = -dz;                                   // outwards
      e.nz = dx;
      e.party = !!bld.party[v];
      e.other = NaN;
      e.close = NaN;
      if (e.party) e.other = neighbour(eaveAt, bld.mass[i], e, lx, lz, 0.5, i);
      else {                                        // not touching, but too near for an eave between the two
        let near = 0;
        let least = Infinity;
        for (let j = 0; j < 3; j++) {
          const t = BESIDE[j];
          const y = neighbour(eaveAt, bld.mass[i], e, lx, lz, t, i);
          if (Number.isNaN(y)) continue;
          near++;
          if (y < least) least = y;
        }
        if (near > 1) e.close = least;
      }
      if (r === bld.ringStart[i]) {
        sx += ((p[0] + q[0]) / 2) * l;
        sz += ((p[1] + q[1]) / 2) * l;
        perimeter += l;
      }
      arena.push(e);
    }
    arena.push(arena.since(start));
  }
  const rings = arena.since(all);
  return {
    i, mass: bld.mass[i], seed, rnd: mulberry32(seed), kind, roof: classes.roofType[bld.roof[i]],
    style: classes.style[bld.style[i]], palette: bld.palette[i],
    is: { shop: (flags & (1 << bldFlag.shop)) !== 0, annex, dado: false, blank: annex || (flags & (1 << bldFlag.blank)) !== 0 || bld.style[i] === ids.style.blank },
    base, eave, floors, floorH, groundH, floor0: eave - groundH - (floors - 1) * floorH,
    rings, cx: sx / perimeter, cz: sz / perimeter, styleId: 0, trade: 0, centre: 0, coping: false,
  };
}

const ASKED = new Float64Array(3);
/** Eave of what stands behind an edge at share t of it. */
function neighbour(eaveAt, mass, e, lx, lz, t, self) {
  ASKED[0] = e.p[0] + lx * t + e.nx * CLOSE;
  ASKED[1] = e.p[1] + lz * t + e.nz * CLOSE;
  if (!eaveAt.of) return eaveAt(mass, ASKED[0], ASKED[1], self);
  eaveAt.of(mass, ASKED, self);
  return ASKED[2];
}

/** Bottom of the wall on an edge: below the ground, or the neighbour's eave on a party edge. */
export function wallBottom(b, e) {
  if (!e.party || Number.isNaN(e.other)) return b.base - SINK;            // unknown neighbour: a full blank wall
  return e.other;
}

/** Height of the floor of storey k. */
export const storeyFloor = (b, k) => (k ? b.floor0 + b.groundH + (k - 1) * b.floorH : b.floor0);

/**
 * The free edges of a building that are long enough for a door, best front first: the front faces the nearest street.
 * @param {Building} b
 * @param {(x: number, z: number) => { x, z } | null} street nearest point of a street
 * @returns {object[]}
 */
export function rankFronts(b, street, arena = FREE) {
  const at = street(b.cx, b.cz);
  const tx = at ? at.x : 0;                          // `at` may be the same object at every call
  const tz = at ? at.z : 0;
  const top = arena.top;
  let n = 0;
  for (const e of b.rings[0]) {
    if (e.party || e.l < 2.2) continue;
    let score = Math.min(e.l, 9) * 0.05;
    if (at) {
      const x = tx - (e.p[0] + e.q[0]) / 2;
      const z = tz - (e.p[1] + e.q[1]) / 2;
      const d = hypot(x, z) || 1;
      score += (x * e.nx + z * e.nz) / d - d * 0.01;
    }
    arena.push(e);
    const { stack } = arena;
    if (n === SCORES.length) SCORES.push(0.5);
    let j = n++;                                    // into its place, equals in order
    for (; j && SCORES[j - 1] < score; j--) {
      SCORES[j] = SCORES[j - 1];
      stack[top + j] = stack[top + j - 1];
    }
    SCORES[j] = score;
    stack[top + j] = e;
  }
  return arena.since(top);
}
const SCORES = [];

/** The front of a building, or null. */
export const findFront = (b, street) => rankFronts(b, street)[0] ?? null;

/**
 * Cut the free walls into panels and lay out the window bays. Bays never reach a corner:
 * the outer `EDGE_MARGIN` of a panel is always plain wall.
 * @param {Building} b
 * @param {object} o
 * @param {object|null} o.front from `findFront`
 * @param {object[]} [o.fronts] from `rankFronts`: where to put the door when the front has no place for one
 * @param {(x: number, z: number) => boolean} [o.taken] is there a building at this point?
 * @param {(x: number, z: number) => number} o.ground terrain height
 * @param {Arena} [arena] @returns {object[]} panels `{ edge, p, q, l, n, bay, start, seed, front, low, door, garage, balcony, ground0, ground1 }`:
 *   `n` bays of `bay` metres, the first beginning `start` metres after `p`; `low` storeys hidden by the
 *   slope; `door` a bay or -1, in storey `low`; `doorGround` the terrain before it; `garage` a bay of the ground floor or -1; `shops` from `placeShops` or undefined; `balcony` = `{ period, phase, run }` or null
 */
export function wallPanels(b, { front, fronts = NONE, ground, taken = null }, arena = FREE) {
  const from = arena.top;
  const row = ROWS.includes(b.kind.name) && !b.is.blank;
  const openings = b.kind.windows && !b.is.blank && b.style.bay > 0;
  for (const ring of b.rings) {
    for (const e of ring) {
      if (e.party) continue;
      const parts = row && e.l > ROW_MIN ? Math.round(e.l / ROW_BAY) : 1;
      for (let j = 0; j < parts; j++) {
        const p = j ? between(e, j / parts, arena) : e.p;
        const q = j < parts - 1 ? between(e, (j + 1) / parts, arena) : e.q;
        const l = e.l / parts;
        const seed = parts > 1 ? hash32(b.seed, Math.round(p[0] * 10), Math.round(p[1] * 10)) : b.seed;
        const panel = arena.of(PANEL);
        panel.edge = e;
        panel.p = p;
        panel.q = q;
        panel.l = l;
        panel.n = 0;
        panel.bay = 3;
        panel.start = 0;
        panel.seed = seed;
        panel.parts = parts;
        panel.front = e === front;
        panel.low = 0;
        panel.door = -1;
        panel.doorGround = 0;
        panel.garage = -1;
        panel.shops = undefined;
        panel.balcony = null;
        panel.ground0 = ground(p[0], p[1]);
        panel.ground1 = ground(q[0], q[1]);
        arena.push(panel);
        if (openings) layBays(b, panel);
      }
    }
  }
  const out = arena.since(from);
  if (openings) {
    for (const w of out) if (w.front) placeDoor(b, w, ground, taken);
    // The slope or a neighbour is in the way there: any other free wall, the best one first.
    let found = false;
    for (const w of out) if (w.door >= 0) found = true;
    for (let k = 0; k < fronts.length && !found; k++) {
      if (fronts[k] === front) continue;
      for (let j = 0; j < out.length && !found; j++) {
        const w = out[j];
        if (w.edge !== fronts[k]) continue;
        if (!w.n) layBays(b, w, true);
        found = placeDoor(b, w, ground, taken);
      }
    }
  }
  return out;
}
const NONE = [];
const ROWS = ['terrace', 'townhouse', 'house'];
const PANEL = sort(() => ({
  edge: null, p: null, q: null, l: 0.5, n: 0, bay: 0.5, start: 0.5, seed: 0, parts: 0, front: false, low: 0, door: -1, doorGround: 0.5, garage: -1,
  shops: undefined, balcony: null, ground0: 0.5, ground1: 0.5,
}));
const between = (e, t, arena) => arena.two(e.p[0] + (e.q[0] - e.p[0]) * t, e.p[1] + (e.q[1] - e.p[1]) * t);

/** Put the door into a bay of a panel: the preferred one, else the nearest where the ground is right. */
function placeDoor(b, w, ground, taken) {
  if (!w.n || w.low >= b.floors) return false;
  const h = hash32(w.seed, 11);
  const e = w.edge;
  const want = b.floors > 2 ? w.n >> 1 : (h >>> 4) % w.n;
  const floor = storeyFloor(b, w.low);
  // From the wanted bay outwards: 0, -1, 1, -2, 2…
  for (let step = 0; step < 2 * w.n; step++) {
    const c = want + (step % 2 ? -(step + 1) / 2 : step / 2);
    if (c < 0 || c >= w.n) continue;
    const a = w.start + (c + 0.5) * w.bay;
    const x = w.p[0] + e.dx * a;
    const z = w.p[1] + e.dz * a;
    const y = ground(x + e.nx * 0.5, z + e.nz * 0.5);
    if (floor - y > DOOR_DROP || y - floor > DOOR_SUNK || (taken && taken(x + e.nx * 0.6, z + e.nz * 0.6))) continue;
    w.door = c;
    w.doorGround = y;
    if (!w.low && (b.kind.name === 'house' || b.kind.name === 'villa') && w.n > 1 && w.bay >= 2.7 && (h >>> 8) % 100 < 45) {
      const level = (g) => {                        // a car has to get in
        if (g < 0 || g >= w.n) return false;
        const s = w.start + (g + 0.5) * w.bay;
        const gx = w.p[0] + e.dx * s;
        const gz = w.p[1] + e.dz * s;
        const up = floor - ground(gx + e.nx * 0.5, gz + e.nz * 0.5);
        return up >= GARAGE[0] && up <= GARAGE[1] && !(taken && taken(gx + e.nx * 0.6, gz + e.nz * 0.6));
      };
      w.garage = level(c + 1) ? c + 1 : level(c - 1) ? c - 1 : -1;
    }
    return true;
  }
  return false;
}

/** `always`: also where chance would leave a plain wall. */
function layBays(b, w, always = false) {
  const { style } = b;
  const space = w.l - 2 * EDGE_MARGIN;
  const h = hash32(w.seed, 11);
  let n = Math.floor(space / style.bay + 0.15);
  if (n < 1 && space >= 1.3) n = 1;
  if (n < 1) return;
  // A house has windows where rooms are: some side walls stay plain.
  if (!always && !w.front && b.floors < 3 && w.l < 7 && h % 5 === 0) return;
  const bay = Math.floor(Math.min(space / n, style.bay * 1.4) * 20) / 20;
  w.n = Math.min(n, 250);
  w.bay = bay;
  w.start = (w.l - w.n * bay) / 2;
  const high = Math.max(w.ground0, w.ground1);
  if (high > b.floor0 + 0.9) w.low = Math.min(b.floors, 1 + Math.floor((high - b.floor0 - 0.9) / b.floorH));
  w.balcony = balconies(b, w, h);
}

/** Which columns of bays carry balconies: column c when `(c + phase) % period < run`. */
function balconies(b, w, h) {
  if (!b.style.balconies || b.floors < 2 || w.l < 4) return null;
  const r = (h >>> 12) % 100;
  const flats = b.kind.name === 'apartments' || b.kind.name === 'hotel';
  if (!flats && !w.front) return null;
  if (flats && !w.front && (w.l < 9 || r < 25)) return null;
  if (b.style.name === 'azulejo') return r % 2 ? BALCONIES[1] : BALCONIES[0];
  if (b.style.name === 'villa') return r < 60 ? { period: 4, phase: r % 3, run: Math.min(2, w.n) } : null;
  return w.n < 3 ? BALCONIES[0] : BALCONIES[r % 5];
}
const BALCONIES = [
  { period: 1, phase: 0, run: 1 }, { period: 2, phase: 0, run: 1 }, { period: 3, phase: 0, run: 2 },
  { period: 4, phase: 0, run: 3 }, { period: 3, phase: 1, run: 2 },
];

/** Does column c of a panel have a balcony? The façade shader does the same sum. */
export const hasBalcony = (p, c) => !!p && (c + p.phase) % p.period < p.run;

/** Is (x, z) inside a polygon of `[x, z]` rings and at least `margin` from every edge? */
export function insideRings(rings, x, z, margin = 0) {
  let inside = false;
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[i][0];
      const az = ring[i][1];
      const bx = ring[j][0];
      const bz = ring[j][1];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      if (margin > 0) {
        const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
        if (hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z) < margin) return false;
      }
    }
  }
  return inside;
}

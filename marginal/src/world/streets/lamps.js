/**
 * Street lamps as sources of light: where their heads are, what they light on the ground (draped pools), what falls on
 * the walls beside them (stored per vertex), and which of them get a real light. Three-free.
 */
import { hash32 } from '../data/hashes.js';

/**
 * Lamp models: heads as `[forward, height]` in the frame of the prop, radius of the pool, height that counts for the
 * light, power: factor on the candela of the real light and the brightness of the pool.
 */
export const LAMPS = {
  lamp: { heads: [[1.62, 7.78]], radius: 15, power: 1 },
  lampDouble: { heads: [[1.75, 9.72], [-1.75, 9.72]], radius: 19, power: 1.15 },
  lampOld: { heads: [[0, 3.62]], radius: 9, power: 0.62 },
};
/** Colours of the two kinds of lamp light, sRGB. */
export const WARM = '#FFD9A0';
export const SODIUM = '#FF9A3C';
const CANDELA = 115;                                // of a lamp of power 1 with its head 7.8 m up
/** Full light of a lamp in candela, on the scale of the scene's point lights. */
export const candelaOf = (lamp) => CANDELA * LAMPS[lamp.model].power * ((lamp.y - lamp.foot) / 7.8) ** 2;
/** Metres after which the light of a lamp counts as nothing. */
export const reachOf = (lamp) => LAMPS[lamp.model].radius * 2.2;
const LIFT = 0.16;                                  // over road and raised pavement alike
const DECK_REACH = 5;                               // pools on a bridge end with its slab
const OLD = new Set(['plaza', 'cobble', 'gravel']);
const CELL = 24;

/** Share of its light a lamp gives at a night value of 0…1: each has its own moment at dusk. Same as `lampOn` in GLSL. */
export function lampOn(seed, night) {
  const t = 0.1 + 0.5 * seed;
  const k = Math.max(0, Math.min(1, (night - t) / 0.04));
  return k * k * (3 - 2 * k);
}

const hit = {};
const near = { maxDist: 14 };

/**
 * The model that stands for a data lamp: an old lantern on squares, setts and in shared streets of the old towns, else
 * the column with an arm.
 */
export function lampModel(world, type, x, z) {
  if (type !== 'lamp') return type;
  if (OLD.has(world.classes.surface[world.surfaceAt(x, z)].name)) return 'lampOld';
  if (!world.roads.nearestEdge(x, z, near, hit)) return 'lampOld';
  const { edges } = world.roads;
  const cls = world.classes.roadClass[edges.cls[hit.edge]].name;
  if (cls === 'livingStreet' || cls === 'alley') return 'lampOld';
  return edges.width[hit.edge] < 4.3 && cls === 'residential' ? 'lampOld' : 'lamp';
}

/** Colour of the light of a street, 0 warm white … 1 sodium orange: the same along a named street. */
export function lampTint(world, x, z) {
  const { roads } = world;
  const key = roads.nearestEdge(x, z, near, hit) ? roads.edges.name[hit.edge] || hit.edge + 70000 : Math.floor(x / 90) * 31 + Math.floor(z / 90);
  const h = hash32(key, 17) % 100;
  return h < 55 ? 0.12 + h / 500 : 0.75 + h / 500;
}

/**
 * Light sources of one prop. `ground` is the height its foot stands on.
 * @returns {{ x, y, z, foot, deck, model, seed, tint }[]}
 */
export function headsOf(model, x, ground, z, heading, deck, tint, seed) {
  const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
  return LAMPS[model].heads.map(([f, h]) => ({ x: x + fx * f, y: ground + h, z: z + fz * f, foot: ground, deck, model, seed, tint }));
}

const PLACE = new Float64Array(6);

/** Lamps by place, to ask what light falls on a point. */
export class LampGrid {
  constructor() {
    this.cells = new Map();
    this.list = [];
  }

  add(lamp) {
    this.list.push(lamp);
    const r = LAMPS[lamp.model].radius * 1.2;
    for (let i = Math.floor((lamp.x - r) / CELL); i <= Math.floor((lamp.x + r) / CELL); i++) {
      for (let j = Math.floor((lamp.z - r) / CELL); j <= Math.floor((lamp.z + r) / CELL); j++) {
        const key = i * 4096 + j;
        const cell = this.cells.get(key);
        if (cell) cell.push(lamp);
        else this.cells.set(key, [lamp]);
      }
    }
  }

  /** Light on a surface at a point with a normal, 0…255; 255 = straight below a lamp. */
  at(x, y, z, nx, ny, nz) {
    const p = PLACE;
    p[0] = x; p[1] = y; p[2] = z;
    p[3] = nx; p[4] = ny; p[5] = nz;
    return this.on(p);
  }

  /** `at` for a vertex of a writer, `[x, y, z, nx, ny, nz]`. */
  on(p) {
    const x = p[0];
    const y = p[1];
    const z = p[2];
    const cell = this.cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (!cell) return 0;
    let sum = 0;
    for (let k = 0; k < cell.length; k++) {
      const lamp = cell[k];
      const { radius, power } = LAMPS[lamp.model];
      const dx = lamp.x - x;
      const dy = lamp.y - y;
      const dz = lamp.z - z;
      const r = radius * 1.2;
      const flat = dx * dx + dz * dz;
      if (flat > r * r || dy < -0.5) continue;
      const d2 = flat + dy * dy;
      const d = Math.sqrt(d2) || 1;
      const facing = (dx * p[3] + dy * p[4] + dz * p[5]) / d;
      if (facing <= 0) continue;
      const h = lamp.y - lamp.foot;
      const edge = 1 - flat / (r * r);
      sum += (facing * power * h * h * edge * edge) / Math.max(d2, h * h * 0.25);
    }
    return Math.min(255, Math.round(sum * 255));
  }
}

const OFFSET = [0, 0];

/**
 * The pool of light of one lamp: a square patch of n × n cells draped on the ground, into a `pool` writer.
 */
export function buildPool(w, world, lamp, n) {
  const radius = lamp.deck ? DECK_REACH : LAMPS[lamp.model].radius;
  const full = LAMPS[lamp.model].radius;
  const slope = lamp.deck ? deckSlope(world, lamp) : null;
  const first = w.n;
  const off = OFFSET;
  const p = PLACE;
  const look = [Math.round(lamp.seed * 255), Math.round(lamp.tint * 255), Math.round((full / 32) * 255), Math.round(Math.min(1, LAMPS[lamp.model].power / 1.5) * 255)];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const dx = ((2 * i) / n - 1) * radius;
      const dz = ((2 * j) / n - 1) * radius;
      const y = slope ? slope(lamp.x + dx, lamp.z + dz) : world.heightAt(lamp.x + dx, lamp.z + dz);
      off[0] = Math.round(dx * 100);
      off[1] = Math.round(dz * 100);
      p[0] = lamp.x + dx;
      p[1] = y + LIFT;
      p[2] = lamp.z + dz;
      w.columns(p, off, look);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = first + j * (n + 1) + i;
      const c = a + n + 1;
      // The corners of the square lie outside the circle.
      if ((i === 0 || i === n - 1) && (j === 0 || j === n - 1)) {
        const west = i === 0;
        const north = j === 0;
        if (north && west) w.indices.push(a + 1, c, c + 1);
        else if (north) w.indices.push(a, c, c + 1);
        else if (west) w.indices.push(a, c + 1, a + 1);
        else w.indices.push(a, c, a + 1);
      } else if ((i + j) & 1) w.indices.push(a, c, a + 1, a + 1, c, c + 1);
      else w.indices.push(a, c, c + 1, a, c + 1, a + 1);
    }
  }
}

/** Height of the deck a lamp stands on, along the road it carries. */
function deckSlope(world, lamp) {
  const e = { ...(world.roads.nearestEdge(lamp.x, lamp.z, { maxDist: 14, y: lamp.foot }) || { edge: -1 }) };
  if (e.edge < 0) return () => lamp.foot;
  const p = [0, 0, 0];
  world.roads.pointAlong(e.edge, e.s, p);
  const [tx, tz] = [Math.sin(p[2]), -Math.cos(p[2])];
  const a = world.roads.heightAlong(e.edge, Math.max(0, e.s - 5));
  const b = world.roads.heightAlong(e.edge, Math.min(world.roads.edges.length[e.edge], e.s + 5));
  const g = (b - a) / 10;
  return (x, z) => (a + b) / 2 + ((x - p[0]) * tx + (z - p[1]) * tz) * g;
}

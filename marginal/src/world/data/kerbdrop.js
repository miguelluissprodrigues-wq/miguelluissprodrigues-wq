/**
 * Where kerbs are lowered: at the marked crossings of the road graph, the places of the zebra marks (DATA_FORMAT 7.4, 8.6).
 * They come from the graph, which is there for the whole world, and not from the marks of one tile: the kerb of a zebra can lie
 * in the next tile, and picture and collider must agree whatever is loaded. Three-free.
 */

/** Height of a lowered kerb above the ground, metres. */
export const LOW = 0.025;
/** Length of the slope along the kerb on either side of the crossing. */
export const RAMP = 0.6;
const HALF = 2;                                     // half a zebra, along the road
const INSIDE = 0.6;                                 // a kerb counts from this far inside the edge of the carriageway …
const BEYOND = 1.2;                                 // … to this far outside
const STANDING = 3;                                 // the same for posts and signs on the pavement
const CELL = 32;

const grids = new WeakMap();

/** The crossings of a world by cells of `CELL` metres: `[x, z, dx, dz, half width]`, d along the road. */
function gridOf(world) {
  let grid = grids.get(world);
  if (grid) return grid;
  grid = new Map();
  grids.set(world, grid);
  if (!world.roads?.crossings) return grid;
  const { crossings, edges } = world.roads;
  const marked = 1 << world.ids.crossingFlag.marked;
  const at = [0, 0, 0];
  for (let i = 0; i < crossings.edge.length; i++) {
    const e = crossings.edge[i];
    if (!(crossings.flags[i] & marked) || edges.yStart[e] >= 0) continue;           // none on bridges: a deck has no kerb
    world.roads.pointAlong(e, crossings.s[i], at);
    const zone = [at[0], at[1], Math.sin(at[2]), -Math.cos(at[2]), edges.width[e] / 2];
    const r = Math.hypot(HALF + RAMP, zone[4] + STANDING);
    for (let cx = Math.floor((at[0] - r) / CELL); cx <= Math.floor((at[0] + r) / CELL); cx++) {
      for (let cz = Math.floor((at[1] - r) / CELL); cz <= Math.floor((at[1] + r) / CELL); cz++) {
        const key = cx * 65536 + cz;
        if (grid.has(key)) grid.get(key).push(zone);
        else grid.set(key, [zone]);
      }
    }
  }
  return grid;
}

const NONE = [];
const zonesAt = (world, x, z) => gridOf(world).get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) || NONE;

/**
 * How far a kerb line is lowered at a point of it: 0 full height … 1 lowered to `LOW`.
 * @param {object} world @param {number} x @param {number} z metres
 * @param {number} [beyond] metres outside the carriageway that still count: a kerb line lies close to it, things on the pavement
 *   further back @returns {number}
 */
export function kerbDrop(world, x, z, beyond = BEYOND) {
  let most = 0;
  for (const [cx, cz, dx, dz, half] of zonesAt(world, x, z)) {
    const across = Math.abs((z - cz) * dx - (x - cx) * dz) - half;
    if (across < -INSIDE || across > beyond) continue;
    const along = Math.abs((x - cx) * dx + (z - cz) * dz) - HALF;
    if (along < RAMP) most = Math.max(most, along <= 0 ? 1 : 1 - along / RAMP);
  }
  return most;
}

/**
 * Where the slope of the kerb changes on a straight piece of it, as shares of its length, ascending, without 0 and 1.
 * @returns {number[]}
 */
export function dropCuts(world, x0, z0, x1, z1) {
  const cuts = [];
  const seen = new Set();
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / CELL));
  for (let k = 0; k <= n; k++) {
    for (const zone of zonesAt(world, x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n)) {
      if (seen.has(zone)) continue;
      seen.add(zone);
      const [cx, cz, dx, dz, half] = zone;
      const [a0, a1] = [(x0 - cx) * dx + (z0 - cz) * dz, (x1 - cx) * dx + (z1 - cz) * dz];
      const [o0, o1] = [(z0 - cz) * dx - (x0 - cx) * dz, (z1 - cz) * dx - (x1 - cx) * dz];
      const len = Math.hypot(x1 - x0, z1 - z0);
      for (const a of [-HALF - RAMP, -HALF, HALF, HALF + RAMP]) {
        const t = (a - a0) / (a1 - a0);
        const o = Math.abs(o0 + (o1 - o0) * t) - half;
        if (t * len > 0.05 && (1 - t) * len > 0.05 && o >= -INSIDE && o <= BEYOND) cuts.push(t);
      }
    }
  }
  return cuts.sort((a, b) => a - b).filter((t, i) => !i || t - cuts[i - 1] > 1e-3);
}

/**
 * Height above the ground at which something thin stands that is placed on a raised surface: that of the surface, and as deep as the
 * kerb at a crossing, so that a post there reaches into the slope and does not hang over it.
 */
export function standingRaise(world, x, z) {
  const raise = world.classes.surface[world.surfaceAt(x, z)].raise || 0;
  return raise > LOW ? raise - (raise - LOW) * kerbDrop(world, x, z, STANDING) : raise;
}

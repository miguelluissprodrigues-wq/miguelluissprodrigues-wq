/**
 * Places where people stay: benches, terrace tables, bus stops, shop windows, viewpoints, towels on the sand, the
 * shallows, squares, quays. Found tile by tile from the world data, always the same for the same tile. Three-free.
 *
 * A spot: `{ kind, x, z, y, heading, slots: [{ x, z, y, heading, front: { x, z } }], context, who: [ped | null], edge, d }`.
 * `y` is NaN on the ground (follow the terrain), a height on a deck. `front`: where one stands before sitting down.
 */
import { pause } from './pause.js';

/** Hip height above the ground of people on a bench or a chair (m). */
export const SEAT = 0.47;
/** Distance of the chairs from the middle of a terrace table (m); one along the table's heading, the others at right angles. */
export const CHAIR = 0.95;

const FORBIDDEN = ['sea', 'asphalt', 'parking', 'track', 'ballast', 'water', 'pool'];

/** Surfaces on which nobody stands about. */
export function forbiddenSurfaces(world) { const out = new Uint8Array(256); for (const n of FORBIDDEN) if (world.ids.surface[n] !== undefined) out[world.ids.surface[n]] = 1; return out; }

/**
 * Generator returning the spots of a tile. @param {{ world, net, walls, field, rng }} o @param {object} tile
 */
export function* findSpots(o, tile) {
  const { world, net, walls, field, rng } = o; const { props } = tile.data; const P = world.ids.propType; const S = world.ids.surface;
  const { paths } = net; const spots = []; const no = forbiddenSurfaces(world); const hit = {}; const p = pause();
  const ok = (x, z, room = 0.28) => !no[world.surfaceAt(x, z)] && world.heightAt(x, z) > 0.2 && walls.clearance(x, z) > room;
  const near = { maxDist: 6, kindMask: net.offStreet };
  /** The nearest point of the paths with a free straight way from (x, z), into `hit`. */
  const found = []; const q = [0, 0, 0];
  const access = function* (x, z, reach) {
    near.maxDist = reach; const e = paths.nearestEdge(x, z, near, hit); if (!e) return false;
    if (net.usable(e.edge) && walls.free(x, z, e.x, e.z)) return true;
    let best = Infinity; const step = reach > 20 ? 5 : 1.5; const { edges } = paths;
    for (const k of paths.edgesNear(x, z, Math.min(reach, 40), found)) {
      if (!net.usable(k) || net.isCrossing(2 * k)) continue; if (p.due()) { yield; p.begin(); }
      for (let s = 0.5; s < edges.length[k]; s += step) { paths.pointAlong(k, s, q); const d = Math.hypot(q[0] - x, q[1] - z); if (d < best && d < reach && walls.free(x, z, q[0], q[1])) { best = d; hit.edge = k; hit.s = s; hit.x = q[0]; hit.z = q[1]; } }
    }
    return best < Infinity;
  };
  /** Link to the network; without a way to the paths nobody could leave. */
  const add = function* (kind, x, z, heading, slots, reach = 6) {
    if (p.due()) { yield; p.begin(); } if (!(yield* access(slots[0].front.x, slots[0].front.z, reach))) return null;
    const spot = { kind, x, z, y: NaN, heading, slots, context: null, who: slots.map(() => null), edge: hit.edge, s: hit.s, key: spots.length, tile };
    spot.context = kind === 'towel' || kind === 'shallow' ? 'beach' : field.contextAt(x, z, -1);
    spots.push(spot); return spot;
  };
  const slot = (x, z, heading, front = null, y = NaN) => ({ x, z, y, heading, front: front || { x, z } });

  for (let i = 0; i < props.count; i++) {
    const type = props.type[i]; const x = props.xz[2 * i]; const z = props.xz[2 * i + 1]; const h = props.heading[i];
    const fx = Math.sin(h); const fz = -Math.cos(h);
    if (type === P.bench) {
      const seats = [];
      for (const s of [-0.42, 0.42]) { const sx = x - fz * s + fx * 0.02; const sz = z + fx * s + fz * 0.02; seats.push(slot(sx, sz, h, { x: sx + fx * 0.62, z: sz + fz * 0.62 })); }
      if (walls.free(x, z, x + fx * 1.2, z + fz * 1.2)) yield* add('bench', x, z, h, seats, 7);
    } else if (type === P.table) {
      const seats = [];
      for (let k = 0; k < 4; k++) {
        const a = h + k * Math.PI / 2; const ox = Math.sin(a); const oz = -Math.cos(a);
        seats.push(slot(x + ox * CHAIR, z + oz * CHAIR, a + Math.PI, { x: x + ox * (CHAIR + 0.6), z: z + oz * (CHAIR + 0.6) }));
      }
      yield* add('table', x, z, h, seats, 14);
      const a = h + Math.PI / 4; yield* add('serve', x, z, h, [slot(x + Math.sin(a) * 1.25, z - Math.cos(a) * 1.25, a + Math.PI)], 14);
    } else if (type === P.busStopPole || type === P.busShelter) {
      const seats = [];
      const options = type === P.busShelter ? [[-1.3, 1.02], [0.1, 1.05], [1.4, 1.0], [-2.6, 0.1], [2.6, 0.2]] : [[-0.8, -0.15], [0.9, -0.2], [1.8, -0.1], [-1.7, -0.2]];
      const road = world.roads.nearestEdge(x, z, { maxDist: 14 }); const face = road ? Math.atan2(road.x - x, z - road.z) : h;
      for (const [a, b] of options) { const px = x - fz * a + fx * b; const pz = z + fx * a + fz * b; if (seats.length < 3 && ok(px, pz)) seats.push(slot(px, pz, face)); }
      if (seats.length) yield* add('bus', x, z, h, seats, 8);
    } else if (type === P.viewpoint) {
      // The railing: people stand on the side of the path, looking over it.
      const e = paths.nearestEdge(x, z, { maxDist: 14 }); const side = e && (e.x - x) * fx + (e.z - z) * fz > 0 ? 1 : -1; const seats = [];
      for (const a of [-0.9, -0.1, 0.8]) { const px = x - fz * a + fx * side * 0.5; const pz = z + fx * a + fz * side * 0.5; if (ok(px, pz, 0.1)) seats.push(slot(px, pz, side > 0 ? h + Math.PI : h)); }
      if (seats.length) yield* add('view', x, z, h, seats, 14);
    }
    if (p.due()) { yield; p.begin(); }
  }
  yield; p.begin();

  // Shop windows: the middle of a façade on a pavement or a square.
  const { bld } = tile.data; const shop = 1 << world.ids.bldFlag.shop;
  for (let i = 0; i < bld.count; i++) {
    if (!(bld.flags[i] & shop)) continue;
    const a = bld.vertStart[bld.ringStart[i]]; const b = bld.vertStart[bld.ringStart[i] + 1]; let found = 0;
    let area = 0; for (let v = a; v < b; v++) { const w = v + 1 < b ? v + 1 : a; area += bld.xz[2 * v] * bld.xz[2 * w + 1] - bld.xz[2 * w] * bld.xz[2 * v + 1]; }
    for (let v = a; v < b && found < 2; v++) {
      const w = v + 1 < b ? v + 1 : a; const dx = bld.xz[2 * w] - bld.xz[2 * v]; const dz = bld.xz[2 * w + 1] - bld.xz[2 * v + 1]; const l = Math.hypot(dx, dz);
      if (l < 3) continue;
      const out = area > 0 ? 1 : -1; const nx = out * dz / l; const nz = -out * dx / l; const u = 0.3 + 0.4 * rng.value('peds.window', tile.ix, tile.iz, i, v);
      const x = bld.xz[2 * v] + dx * u + nx * 0.62; const z = bld.xz[2 * v + 1] + dz * u + nz * 0.62; const s = world.surfaceAt(x, z);
      if (s !== S.pavement && s !== S.plaza && s !== S.cobble) continue;
      if (!ok(x, z, 0.4)) continue;
      const face = Math.atan2(-nx, nz); const tx = dx / l * 0.75; const tz = dz / l * 0.75; const seats = [slot(x, z, face)];
      if (ok(x + tx, z + tz, 0.4)) seats.push(slot(x + tx, z + tz, face));
      if (yield* add('shop', x, z, face, seats, 4)) found++;
    }
    if (p.due()) { yield; p.begin(); }
  }
  yield; p.begin();

  // Sand, shallow water and squares, on a jittered grid.
  const STEP = 5; const n = Math.floor((tile.x1 - tile.x0) / STEP); const free = { maxDist: 1.7 };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (p.due()) { yield; p.begin(); }
      const r = rng.hash('peds.grid', tile.ix, tile.iz, i, j);
      const x = tile.x0 + (i + 0.15 + 0.7 * (r & 255) / 255) * STEP; const z = tile.z0 + (j + 0.15 + 0.7 * ((r >>> 8) & 255) / 255) * STEP;
      const s = world.surfaceAt(x, z); const y = world.heightAt(x, z); const u = (r >>> 16) / 65536;
      if (y < 0) {
        if (y > -0.6 && y < -0.15 && u < 0.6) {
          let sand = false; for (let k = 0; k < 8 && !sand; k++) { const px = x + Math.cos(k * 0.785) * 9; const pz = z + Math.sin(k * 0.785) * 9; sand = world.heightAt(px, pz) > 0.15 && world.surfaceAt(px, pz) === S.sand; }
          if (sand && walls.clearance(x, z) > 0.5) yield* add('shallow', x, z, u * 20, [slot(x, z, u * 20)], 90);
        }
      } else if (s === S.sand) {
        if (y > 0.55 && y < 6 && walls.clearance(x, z) > 0.69 && !paths.nearestEdge(x, z, free, hit) && Math.abs(world.heightAt(x + 1.2, z) - world.heightAt(x - 1.2, z)) + Math.abs(world.heightAt(x, z + 1.2) - world.heightAt(x, z - 1.2)) < 0.8) {
          // Most lie with the feet to the sea, in the sun's direction or as they like: here down the slope, more or less.
          const g = world.normalAt(x, z); const down = Math.hypot(g[0], g[2]) > 0.01 ? Math.atan2(g[0], -g[2]) : 0; const h = down + (u - 0.5) * 0.9;
          const seats = [slot(x, z, h)]; if (u > 0.4) seats.push(slot(x + Math.cos(h) * 0.95, z + Math.sin(h) * 0.95, h + 0.08));
          yield* add('towel', x, z, h, seats, 70);
        }
      } else if (s === S.plaza && (i + j) % 2 === 0 && u < 0.6) {
        free.maxDist = 1.0; const clear = ok(x, z, 0.6) && !paths.nearestEdge(x, z, free, hit); free.maxDist = 1.7;
        if (clear) {
          const h = u * 60;
          if (u < 0.36) { const m = u < 0.08 ? 3 : 2; const seats = []; for (let k = 0; k < m; k++) { const a = h + k * 2 * Math.PI / m; const q = m === 3 ? 0.62 : 0.5; seats.push(slot(x + Math.sin(a) * q, z - Math.cos(a) * q, a + Math.PI)); } if (seats.every((q) => ok(q.x, q.z))) yield* add('chat', x, z, h, seats, 7); } else yield* add('phone', x, z, h, [slot(x, z, h)], 7);
        }
      }
    }
  }
  yield; p.begin();

  // Fishing: from piers and quays, at the edge of the water.
  const cx = (tile.x0 + tile.x1) / 2; const cz = (tile.z0 + tile.z1) / 2; const K = world.ids.pathKind; const at3 = [0, 0, 0];
  for (const e of paths.edgesNear(cx, cz, 360, [])) {
    const k = paths.edges.kind[e]; if (k === K.pavement || k === K.crossing || k === K.steps || k === K.beach || !net.usable(e)) continue;
    const deck = paths.edges.yStart[e] >= 0; const L = paths.edges.length[e];
    for (let s = 5; s < L - 2; s += 7) {
      if (p.due()) { yield; p.begin(); } paths.pointAlong(e, s, at3); const [x, z, h] = at3;
      if (x < tile.x0 || x >= tile.x1 || z < tile.z0 || z >= tile.z1) continue;
      if (!deck && field.contextAt(x, z, k) !== 'quay') continue;
      for (const side of [-1, 1]) {
        const rx = Math.cos(h) * side; const rz = Math.sin(h) * side; let at = -1;
        if (deck) { const w = paths.edges.width[e] / 2; if (world.heightAt(x + rx * (w + 2), z + rz * (w + 2)) < -0.4) at = w - 0.4; } else {
          for (let d = 1.5; d < 9; d += 0.5) if (world.heightAt(x + rx * d, z + rz * d) < 0.1) { at = d - 1; break; }
          if (at > 0 && (world.heightAt(x + rx * at, z + rz * at) < 0.4 || world.heightAt(x + rx * (at + 5), z + rz * (at + 5)) > -0.4 || !walls.free(x, z, x + rx * (at + 1), z + rz * (at + 1)))) at = -1;
        }
        if (at < 0.5) continue;
        const px = x + rx * at; const pz = z + rz * at; const y = deck ? paths.heightAlong(e, s) : NaN;
        spots.push({ kind: 'fish', x: px, z: pz, y, heading: Math.atan2(rx, -rz), slots: [slot(px, pz, Math.atan2(rx, -rz), null, y)], context: 'quay', who: [null], edge: e, s, key: spots.length, tile });
      }
    }
  }
  return spots;
}

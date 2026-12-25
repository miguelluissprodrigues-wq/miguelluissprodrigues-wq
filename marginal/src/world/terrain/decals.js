/**
 * What roads collect: manholes, gullies at the kerb, chamber covers, repaired trenches along the street, cracks sealed with
 * tar, oil in parking bays, tyre marks before stop lines, fallen leaves. Placed by rule along the road graph, seeded by edge and
 * place, so that a street always looks the same; cut along the triangles of the ground and of the raised pavements that `streets`
 * builds from the same kerbs; near quadrants only. Two batches: the grates lie over the gutter stones and the edge lines, the rest under them.
 * `placeDecals`, `drapeDecal`, `Pavements` and `decalPiece` are pure and run in Node.
 */
import { Batch } from '../buildings/batch.js';
import { buildKerbMesh, kerbDrop } from '../data/index.js';

/** Kind codes; 0…3 are the cells of the `covers` layer, 4…7 those of `spills` of the material library. */
export const KIND = { manhole: 0, gully: 1, chamber: 2, crack: 3, oil: 4, tyre: 5, leaves: 6, damp: 7, trench: 8 };

/** Lies on pavements: raised where they are. What lies on the road ends at the kerb. */
const ON_PAVING = new Set([KIND.chamber, KIND.leaves, KIND.damp]);
const LIFT = 0.006;                                 // metres over the surface

const K = 1024;
/** Room for a ring of quadrants of the real town: the densest one of the tier holds three quarters of it (`terrain.decals.test.mjs`). */
const room = (pieces, vertices, indices) => ({ pieces, vertices: vertices * K, indices: indices * K });
/**
 * share: how many of the less important ones are kept; kinds: what is drawn; reach: metres to which small things are drawn; room,
 * grates: what the two batches are made for.
 */
export const LEVELS = {
  few: { share: 0.6, kinds: ['manhole', 'gully', 'trench'], reach: 60, room: room(12, 8, 13), grates: room(12, 6, 10) },
  half: { share: 0.55, kinds: Object.keys(KIND), reach: 110, room: room(20, 32, 47), grates: room(20, 9, 13) },
  full: { share: 1, kinds: Object.keys(KIND), reach: 150, room: room(24, 52, 77), grates: room(24, 10, 15) },
  most: { share: 1, kinds: Object.keys(KIND), reach: 150, room: room(36, 85, 124), grates: room(36, 15, 23) },
};

function hash(a, b, c) {
  let h = Math.imul((a | 0) + 32768, 1597334677) ^ Math.imul((b | 0) + 32768, 3812015801) ^ Math.imul((c | 0) + 7, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Part of a convex polygon (x, z, …) where a·x + b·z ≤ c. */
function clip(poly, a, b, c) {
  const out = [];
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const d0 = a * poly[j] + b * poly[j + 1] - c;
    const d1 = a * poly[i] + b * poly[i + 1] - c;
    if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
      const t = d0 / (d0 - d1);
      out.push(poly[j] + (poly[i] - poly[j]) * t, poly[j + 1] + (poly[i + 1] - poly[j + 1]) * t);
    }
    if (d1 <= 0) out.push(poly[i], poly[i + 1]);
  }
  return out;
}

/** Twice the signed area of a polygon. */
function area2(poly) {
  let sum = 0;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) sum += poly[j] * poly[i + 1] - poly[i] * poly[j + 1];
  return sum;
}
const TINY = 2e-4;                                  // m²: twice the area of what is not worth a triangle

/** The corners of a decal: x, z of four. */
function outline(d) {
  const [lx, lz, wx, wz] = [d.ux * d.half, d.uz * d.half, -d.uz * d.wide, d.ux * d.wide];
  return [d.x - lx - wx, d.z - lz - wz, d.x + lx - wx, d.z + lz - wz, d.x + lx + wx, d.z + lz + wz, d.x - lx + wx, d.z - lz + wz];
}

/** Pieces of a kerb line that are built in one go. */
const STRETCH = 6;

/**
 * The raised pavements near a square: the walking surface of `buildKerbMesh`, a stretch of a kerb at a time and only where asked for. The ribbons of
 * other quadrants and tiles reach up to 3 m into a square; a tile beside it that is not loaded is unknown ground (`known`).
 */
export class Pavements {
  /** @param {object} world @param {object} tile stream tile @param {number} x0 @param {number} z0 @param {number} span metres */
  constructor(world, tile, x0, z0, span) {
    this.world = world;
    this.stretches = [];                            // of kerbs: { kerbs, i, from, to, box, tris }
    this.unknown = [];                              // squares of tiles that are not there
    const margin = 8;                               // the largest decal on paving, and a ribbon
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [ix, iz] = [tile.ix + dx, tile.iz + dz];
        if ((dx || dz) && !world.hasTile(ix, iz)) continue;
        const ts = world.tileSize;
        const [ax, az] = [world.bounds.xMin + ix * ts, world.bounds.zMin + iz * ts];
        if (ax > x0 + span + margin || az > z0 + span + margin || ax + ts < x0 - margin || az + ts < z0 - margin) continue;
        const data = dx || dz ? world.getTile(ix, iz) : tile.data;
        if (!data) {
          this.unknown.push([ax, az, ax + ts, az + ts]);
          continue;
        }
        const { kerbs } = data;
        if (!kerbs) continue;
        for (let i = 0; i < kerbs.width.length; i++) {
          const w = 1.5 * kerbs.width[i];            // a mitre reaches farther than the width
          const last = kerbs.vertStart[i + 1] - 1;
          for (let from = kerbs.vertStart[i]; from < last; from += STRETCH) {
            const to = Math.min(from + STRETCH, last);
            const box = [Infinity, Infinity, -Infinity, -Infinity];
            for (let v = 2 * from; v <= 2 * to; v += 2) {
              box[0] = Math.min(box[0], kerbs.xz[v] - w); box[1] = Math.min(box[1], kerbs.xz[v + 1] - w);
              box[2] = Math.max(box[2], kerbs.xz[v] + w); box[3] = Math.max(box[3], kerbs.xz[v + 1] + w);
            }
            if (box[0] > x0 + span + margin || box[1] > z0 + span + margin || box[2] < x0 - margin || box[3] < z0 - margin) continue;
            this.stretches.push({ kerbs, i, from, to, box, tris: null });
          }
        }
      }
    }
  }

  /** Whether all pavements that may lie within `r` metres of a place are known. */
  known(x, z, r) {
    return !this.unknown.some((b) => x + r > b[0] - 3 && z + r > b[1] - 3 && x - r < b[2] + 3 && z - r < b[3] + 3);
  }

  /**
   * Generator that returns the triangles of the walking surface that may touch a rectangle: `{ xz, plane: [a, b, c], box }`,
   * y = a·x + b·z + c, corners running so that the inside is where `side` is negative.
   */
  * near(x0, z0, x1, z1) {
    const out = [];
    for (const k of this.stretches) {
      if (k.box[0] > x1 || k.box[1] > z1 || k.box[2] < x0 || k.box[3] < z0) continue;
      if (!k.tris) {
        yield;
        k.tris = this._triangles(k);
        yield;
      }
      for (const t of k.tris) if (t.box[0] < x1 && t.box[1] < z1 && t.box[2] > x0 && t.box[3] > z0) out.push(t);
    }
    return out;
  }

  _triangles({ kerbs, i, from, to }) {
    // With the piece before and the one after, which bend its ends; their triangles are left out, by the way along the kerb (u).
    const { xz: all } = kerbs;
    const [v0, v1] = [kerbs.vertStart[i], kerbs.vertStart[i + 1] - 1];
    const loop = v1 - v0 > 2 && all[2 * v0] === all[2 * v1] && all[2 * v0 + 1] === all[2 * v1 + 1];
    const line = [];
    const before = from > v0 ? from - 1 : loop ? v1 - 1 : -1;
    const after = to < v1 ? to + 1 : loop ? v0 + 1 : -1;
    if (before >= 0) line.push(all[2 * before], all[2 * before + 1]);
    for (let v = from; v <= to; v++) line.push(all[2 * v], all[2 * v + 1]);
    if (after >= 0) line.push(all[2 * after], all[2 * after + 1]);
    const u0 = before >= 0 ? Math.hypot(line[2] - line[0], line[3] - line[1]) : 0;
    let u1 = u0;
    for (let v = from; v < to; v++) u1 += Math.hypot(all[2 * v + 2] - all[2 * v], all[2 * v + 3] - all[2 * v + 1]);
    const kerb = { qStart: [0, 1], vertStart: [0, line.length / 2], xz: Float64Array.from(line), width: [kerbs.width[i]] };
    const { positions: p, uvs, indices, groups: { top } } = buildKerbMesh({ kerbs: kerb }, 0, this.world, true);
    const out = [];
    for (let k = top.start; k < top.start + top.count; k += 3) {
      const u = (uvs[2 * indices[k]] + uvs[2 * indices[k + 1]] + uvs[2 * indices[k + 2]]) / 3;
      if (u < u0 || u > u1) continue;
      const a = 3 * indices[k];
      const b = 3 * indices[k + 1];
      const c = 3 * indices[k + 2];
      const ux = p[b] - p[a];
      const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a];
      const vz = p[c + 2] - p[a + 2];
      const det = ux * vz - vx * uz;
      if (Math.abs(det) < 1e-5) continue;
      const uy = p[b + 1] - p[a + 1];
      const vy = p[c + 1] - p[a + 1];
      const sx = (uy * vz - vy * uz) / det;
      const sz = (ux * vy - vx * uy) / det;
      const second = det < 0 ? b : c;
      const third = det < 0 ? c : b;
      out.push({
        sides: [sideOf(p, a, second), sideOf(p, second, third), sideOf(p, third, a)],
        plane: [sx, sz, p[a + 1] - sx * p[a] - sz * p[a + 2]],
        box: [Math.min(p[a], p[b], p[c]), Math.min(p[a + 2], p[b + 2], p[c + 2]), Math.max(p[a], p[b], p[c]), Math.max(p[a + 2], p[b + 2], p[c + 2])],
      });
    }
    return out;
  }
}

/** `[a, b, c]` of the line through two corners of a mesh: a·x + b·z ≤ c inside. */
function sideOf(p, i, j) {
  const dx = p[j] - p[i];
  const dz = p[j + 2] - p[i + 2];
  const l = Math.hypot(dx, dz) || 1;
  const nx = -dz / l;
  const nz = dx / l;
  return [nx, nz, nx * p[i] + nz * p[i + 2]];
}

const holds = (t, x, z) => t.sides.every(([a, b, c]) => a * x + b * z <= c + 1e-6);
const planeAt = ([a, b, c], x, z) => a * x + b * z + c;

/** The highest of some triangles of `Pavements` over a place, or null. */
export function topAt(tris, x, z) {
  let best = null;
  for (const t of tris) if (holds(t, x, z) && (!best || planeAt(t.plane, x, z) > planeAt(best.plane, x, z))) best = t;
  return best;
}

/**
 * Generator that cuts a decal at the pavements: `onto(part, plane)` for what lies on a raised one; returns the parts that lie on the ground.
 * @param {number[]} poly @param {object[]} tris of `Pavements.near`
 */
function* cutAtPavements(poly, tris, onto) {
  const middle = (part) => {
    let [x, z] = [0, 0];
    for (let i = 0; i < part.length; i += 2) { x += part[i]; z += part[i + 1]; }
    return [(2 * x) / part.length, (2 * z) / part.length];
  };
  let rest = [poly];
  for (const t of tris) {
    const left = [];
    for (const piece of rest) {
      let inner = piece;
      const cut = [];
      for (const [a, b, c] of t.sides) {
        const outside = clip(inner, -a, -b, -c);
        if (outside.length >= 6 && Math.abs(area2(outside)) > TINY) cut.push(outside);
        inner = clip(inner, a, b, c);
        if (inner.length < 6) break;
      }
      if (inner.length < 6 || Math.abs(area2(inner)) < TINY) {
        left.push(piece);
        continue;
      }
      // Where two pavements overlap only the upper one is seen.
      const top = topAt(tris, ...middle(inner));
      if (top === t || !top) onto(inner, t.plane);
      else onto(inner, top.plane);
      left.push(...cut);
    }
    rest = left;
    if (!rest.length) break;
  }
  yield;
  return rest.filter((part) => !topAt(tris, ...middle(part)));
}

/**
 * Generator that returns the decals whose middle lies in a square.
 * @param {object} world
 * @param {object} tile stream tile
 * @param {number} q quadrant
 * @param {number} x0 @param {number} z0 @param {number} span metres
 * @param {number} share 0…1 of trenches, cracks and spills that are kept
 * @param {Pavements} pavements the raised ones around the square
 * @returns {Generator<void, { kind: number, x: number, z: number, ux: number, uz: number, half: number, wide: number, seed: number }[]>}
 *   `ux, uz`: direction of the length; `half`, `wide`: half length and half width in metres
 */
export function* placeDecals(world, tile, q, x0, z0, span, share = 1, pavements = new Pavements(world, tile, x0, z0, span)) {
  const { roads } = world;
  const ids = world.ids.surface;
  const surface = world.classes.surface;
  const out = [];
  const inside = (x, z) => x >= x0 && z >= z0 && x < x0 + span && z < z0 + span;
  const put = (kind, x, z, ux, uz, half, wide, seed) => out.push({ kind: KIND[kind], x, z, ux, uz, half, wide, seed });
  const road = (x, z) => {
    const c = world.surfaceAt(x, z);
    return c === ids.asphalt || c === ids.parking;
  };
  const paved = (x, z) => surface[world.surfaceAt(x, z)].family === 'hardscape';
  const at = [0, 0, 0];
  const dir = [0, 0];
  /**
   * Whether a rectangle on paving lies on one level: 1 all of it on a raised pavement (behind its kerb stone and not on the slope of a
   * crossing), 0 all of it on the ground, −1 neither.
   */
  function* level(x, z, ux, uz, half, wide) {
    const r = Math.hypot(half, wide) + 0.2;
    if (!pavements.known(x, z, r)) return -1;
    const tris = yield* pavements.near(x - r, z - r, x + r, z + r);
    let on = 0;
    for (const [a, b] of [[-1, -1], [-1, 1], [1, 1], [1, -1], [0, 1], [0, -1], [1, 0], [-1, 0], [0, 0]]) {
      const [px, pz] = [x + a * (half + 0.03) * ux - b * (wide + 0.17) * uz, z + a * (half + 0.03) * uz + b * (wide + 0.17) * ux];
      if (!paved(px, pz) || kerbDrop(world, px, pz, 3)) return -1;
      if (topAt(tris, px, pz)) on++;
    }
    return on === 9 ? 1 : on ? -1 : 0;
  }
  if (roads) {
    const e = roads.edges;
    const skip = roads.flagMask('unpaved', 'bridge', 'tunnel', 'circuit', 'garage');
    for (const edge of roads.edgesNear(x0 + span / 2, z0 + span / 2, span * 0.71 + 2)) {
      if ((e.flags[edge] & skip) || e.level[edge]) continue;
      const length = e.length[edge];
      const w = e.width[edge] / 2;
      /** Place of edge coordinates (s, o): fills `at` and `dir`; false outside the square. */
      const go = (s, o) => {
        roads.pointAlong(edge, s, at, o);
        roads.tangentAlong(edge, s, dir);
        return inside(at[0], at[1]);
      };
      // Covers in one lane, away from the wheels.
      const lane = Math.max(0.9, w * 0.5) * (hash(edge, 0, 1) < 0.5 ? 1 : -1);
      for (let k = 0, s = 6 + 22 * hash(edge, 0, 2); s < length - 4; k++, s += 26 + 18 * hash(edge, k, 3)) {
        const o = w < 2 ? 0 : lane + 0.5 * (hash(edge, k, 4) - 0.5);
        if (go(s, o) && road(at[0], at[1])) put('manhole', at[0], at[1], dir[0], dir[1], 0.36, 0.36, hash(edge, k, 5));
      }
      // Chamber covers of water and telephone on both pavements, moved until they lie on one level.
      for (const side of [-1, 1]) {
        for (let k = 0, s = 12 + 60 * hash(edge, side, 12); s < length - 3; k++, s += 55 + 60 * hash(edge, k, 13 + side)) {
          const o = w + 1.1 + 0.4 * hash(edge, k, 15);
          for (const by of [0, -0.25, 0.25, -0.5, 0.5, 0.8, 1.2]) {
            if (!go(s, side * (o + by)) || !paved(at[0], at[1])) continue;
            const [x, z, ux, uz] = [at[0], at[1], dir[0], dir[1]];
            if ((yield* level(x, z, ux, uz, 0.5, 0.36)) < 0) continue;
            put('chamber', x, z, ux, uz, 0.5, 0.36, hash(edge, k, 16 + side));
            break;
          }
        }
      }
      // Trenches: along the street for gas and water, across it for a house.
      for (let k = 0, s = 70 * hash(edge, 0, 20); s < length - 6; k++, s += 45 + 120 * hash(edge, k, 21)) {
        if (hash(edge, k, 22) > 0.62 * share) continue;
        const across = hash(edge, k, 23) < 0.4;
        const o = across ? 0 : (hash(edge, k, 24) - 0.5) * 1.3 * w;
        const l = across ? w * (hash(edge, k, 25) < 0.5 ? 0.5 : 0.96) : Math.min((length - s) / 2, 3 + 14 * hash(edge, k, 26));
        const wide = 0.32 + 0.3 * hash(edge, k, 27);
        const seed = hash(edge, k, 28);
        if (across) {
          if (go(s, o) && road(at[0], at[1])) put('trench', at[0], at[1], -dir[1], dir[0], l, wide, seed);
          continue;
        }
        // Follows the bends in pieces of up to 12 m that share their seams (`seed` + 1: no end on this side).
        const pieces = Math.ceil((2 * l) / 12);
        for (let p = 0; p < pieces; p++) {
          const step = (2 * l) / pieces;
          const a = [...roads.pointAlong(edge, s + p * step, at, o)];
          const b = roads.pointAlong(edge, s + (p + 1) * step, at, o);
          const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
          const m = Math.hypot(dx, dz);
          const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          if (m > 0.5 && inside(mx, mz) && road(mx, mz)) {
            put('trench', mx, mz, dx / m, dz / m, m / 2, wide, seed);
            out[out.length - 1].open = (p > 0 ? 1 : 0) | (p < pieces - 1 ? 2 : 0);
          }
        }
      }
      for (let k = 0, s = 30 * hash(edge, 0, 30); s < length - 3; k++, s += 16 + 40 * hash(edge, k, 31)) {
        if (hash(edge, k, 32) > 0.6 * share || !go(s, (hash(edge, k, 33) - 0.5) * 1.2 * w) || !road(at[0], at[1])) continue;
        const turn = 6.2832 * hash(edge, k, 34);
        const size = 1.1 + 1.3 * hash(edge, k, 35);
        put('crack', at[0], at[1], Math.cos(turn), Math.sin(turn), size, size * 0.8, hash(edge, k, 36));
      }
      yield;
      // Braking for the stop line.
      for (const de of [2 * edge, 2 * edge + 1]) {
        const r = roads.controlRecord(de);
        if (r < 0 || length < 14 || !roads.laneCount(de)) continue;
        const back = de & 1 ? 1 : -1;               // away from the line, along a→b
        for (let k = 0; k < roads.laneCount(de); k++) {
          if (hash(de, k, 40) > 0.75 * share) continue;
          const l = 2.2 + 2.6 * hash(de, k, 41);
          const s = roads.controls.s[r] + back * (l + 0.6 + 5 * hash(de, k, 42));
          if (s < l || s > length - l || !go(s, roads.laneOffset(de, k) + 0.3 * (hash(de, k, 43) - 0.5)) || !road(at[0], at[1])) continue;
          put('tyre', at[0], at[1], -back * dir[0], -back * dir[1], l, 1.45, hash(de, k, 44));
        }
      }
    }
    yield;
  }
  const { parking, trees, props, kerbs } = tile.data;
  if (kerbs) {
    // Grates in the gutter, their long side against the face of the kerb, where that is straight and not lowered.
    const [half, wide] = [0.34, 0.2];
    for (let i = kerbs.qStart[q]; i < kerbs.qStart[q + 1]; i++) {
      const [from, to] = [kerbs.vertStart[i], kerbs.vertStart[i + 1] - 1];
      const { xz } = kerbs;
      // By place, not by number: the same street has the same grates whatever the file is cut into.
      const [hx, hz] = [Math.round(10 * xz[2 * from]), Math.round(10 * xz[2 * from + 1])];
      let next = 3 + 22 * hash(hx, hz, 6);
      let along = 0;
      for (let v = from, k = 0; v < to; v++) {
        const [ax, az] = [xz[2 * v], xz[2 * v + 1]];
        const l = Math.hypot(xz[2 * v + 2] - ax, xz[2 * v + 3] - az);
        const [dx, dz] = [(xz[2 * v + 2] - ax) / l, (xz[2 * v + 3] - az) / l];
        while (l > 2 * half + 0.1 && next < along + l) {
          const s = Math.min(Math.max(next - along, half + 0.05), l - half - 0.05);
          const [x, z] = [ax + dx * s - dz * (wide + 0.005), az + dz * s + dx * (wide + 0.005)];       // the road is on the right
          const far = [x - dz * wide, z + dx * wide];
          if (inside(x, z) && road(x, z) && road(...far) && !kerbDrop(world, ax + dx * s, az + dz * s)) put('gully', x, z, dx, dz, half, wide, hash(hx, hz, 9 + k));
          next += 24 + 12 * hash(hx, hz, 100 + k++);
        }
        along += l;
      }
      if (i % 16 === 0) yield;
    }
    yield;
  }
  if (parking) {
    for (let i = parking.qStart[q]; i < parking.qStart[q + 1]; i++) {
      if (hash(i, tile.ix, 50 + tile.iz) > 0.34 * share) continue;
      const turn = 6.2832 * hash(i, tile.ix, 51);
      const [x, z] = [parking.xz[2 * i] + 0.9 * (hash(i, 1, 52) - 0.5), parking.xz[2 * i + 1] + 0.9 * (hash(i, 2, 52) - 0.5)];
      const size = 0.45 + 0.6 * hash(i, 3, 53);
      if (surface[world.surfaceAt(x, z)].family === 'road') put('oil', x, z, Math.cos(turn), Math.sin(turn), size, size, hash(i, 4, 54));
    }
  }
  yield;
  if (trees) {
    for (let i = trees.qStart[q]; i < trees.qStart[q + 1]; i++) {
      if (hash(i, tile.ix, 60 + tile.iz) > 0.45 * share) continue;
      const [x, z] = [trees.xz[2 * i], trees.xz[2 * i + 1]];
      const turn = 6.2832 * hash(i, 1, 61);
      const r = 1.6 + 1.2 * hash(i, 2, 62);
      const [px, pz] = [x + 1.6 * Math.cos(turn), z + 1.6 * Math.sin(turn)];
      const f = surface[world.surfaceAt(px, pz)].family;
      if (f === 'road' || f === 'hardscape') put('leaves', px, pz, Math.cos(turn * 3), Math.sin(turn * 3), r, r, hash(i, 3, 63));
    }
  }
  if (props) {
    const wet = new Set([world.ids.propType.recycling, world.ids.propType.bin]);
    for (let i = props.qStart[q]; i < props.qStart[q + 1]; i++) {
      if (!wet.has(props.type[i]) || hash(i, tile.ix, 70) > 0.7 * share) continue;
      const [x, z] = [props.xz[2 * i], props.xz[2 * i + 1]];
      if (paved(x, z)) put('damp', x, z, 1, 0, 0.9, 0.7, hash(i, 1, 71));
    }
  }
  return out;
}

/** `emit(part)` for the pieces of a decal that lie on one triangle of the height field each. `poly`: what of it lies on the ground. */
export function drapeDecal(world, d, emit, poly = outline(d)) {
  const g = world.gridStep;
  const { xMin, zMin } = world.bounds;
  const xs = poly.filter((_, i) => i % 2 === 0);
  const zs = poly.filter((_, i) => i % 2);
  const j1 = Math.floor((Math.max(...zs) - zMin) / g);
  const i1 = Math.floor((Math.max(...xs) - xMin) / g);
  for (let j = Math.floor((Math.min(...zs) - zMin) / g); j <= j1; j++) {
    const top = zMin + j * g;
    const row = clip(clip(poly, 0, -1, -top), 0, 1, top + g);
    if (row.length < 6) continue;
    for (let i = Math.floor((Math.min(...xs) - xMin) / g); i <= i1; i++) {
      const left = xMin + i * g;
      const cell = clip(clip(row, -1, 0, -left), 1, 0, left + g);
      if (cell.length < 6) continue;
      const diagonal = left + top + g;              // the triangles meet along x + z = const (R4)
      for (const side of [1, -1]) {
        const part = clip(cell, side, side, side * diagonal);
        if (part.length >= 6) emit(part);
      }
    }
  }
}

/**
 * Generator that turns decals into a piece for `Batch.addSteps`: `aBox` = place in the decal along and across, and its half
 * length and width, metres; with `pavements` cut at them. `aKind` = kind, seed, direction of the length (1/255 turn), bits of open ends. Null when empty.
 */
export function* decalPiece(world, list, kinds, pavements = null) {
  const corners = [];                               // eight numbers a corner
  const whose = [];
  const index = [];
  const n = [0, 1, 0];
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let count = 0;
  let k = 0;
  for (const d of list) {
    if (!kinds.includes(d.kind)) continue;
    /** A part in one plane, seen from above; `plane`: that of a raised pavement, else the ground. */
    const add = (part, plane) => {
      const twice = area2(part);
      if (Math.abs(twice) < TINY) return;
      const m = part.length / 2;
      if (plane) {
        const l = Math.hypot(plane[0], 1, plane[1]);
        n[0] = -plane[0] / l; n[1] = 1 / l; n[2] = -plane[1] / l;
      } else {
        let [cx, cz] = [0, 0];
        for (let i = 0; i < m; i++) { cx += part[2 * i] / m; cz += part[2 * i + 1] / m; }
        world.normalAt(cx, cz, n);
      }
      const first = count;
      for (let i = 0; i < m; i++) {
        const x = part[2 * i];
        const z = part[2 * i + 1];
        const y = (plane ? planeAt(plane, x, z) : world.heightAt(x, z)) + LIFT;
        corners.push(x, y, z, n[0], n[1], n[2], (x - d.x) * d.ux + (z - d.z) * d.uz, -(x - d.x) * d.uz + (z - d.z) * d.ux);
        whose.push(d);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.min(box[2], z);
        box[3] = Math.max(box[3], x); box[4] = Math.max(box[4], y); box[5] = Math.max(box[5], z);
        count++;
      }
      for (let i = 2; i < m; i++) {
        if (twice < 0) index.push(first, first + i - 1, first + i);
        else index.push(first, first + i, first + i - 1);
      }
    };
    const whole = outline(d);
    let ground = [whole];
    if (pavements) {
      const r = Math.hypot(d.half, d.wide);
      const tris = yield* pavements.near(d.x - r, d.z - r, d.x + r, d.z + r);
      if (tris.length) ground = yield* cutAtPavements(whole, tris, ON_PAVING.has(d.kind) ? add : () => {});
    }
    for (const poly of ground) drapeDecal(world, d, add, poly);
    if (++k % 24 === 0) yield;
  }
  if (!index.length) return null;
  yield;
  const position = new Float32Array(3 * count);
  const normal = new Int8Array(4 * count);
  const aBox = new Float32Array(4 * count);
  const aKind = new Uint8Array(4 * count);
  let last = null;
  let turn = 0;
  for (let i = 0; i < count; i++) {
    if (i % 512 === 511) yield;
    const c = 8 * i;
    const d = whose[i];
    if (d !== last) {
      last = d;
      turn = Math.round((((Math.atan2(d.uz, d.ux) / (2 * Math.PI)) % 1) + 1) * 255) % 255;
    }
    position[3 * i] = corners[c]; position[3 * i + 1] = corners[c + 1]; position[3 * i + 2] = corners[c + 2];
    for (let q = 0; q < 3; q++) normal[4 * i + q] = Math.round(corners[c + 3 + q] * 127);
    aBox[4 * i] = corners[c + 6]; aBox[4 * i + 1] = corners[c + 7]; aBox[4 * i + 2] = d.half; aBox[4 * i + 3] = d.wide;
    aKind[4 * i] = d.kind; aKind[4 * i + 1] = Math.floor(d.seed * 255); aKind[4 * i + 2] = turn; aKind[4 * i + 3] = d.open || 0;
  }
  yield;
  return {
    vertices: count, index: count > 65535 ? new Uint32Array(index) : new Uint16Array(index), box,
    attributes: {
      position: { array: position, itemSize: 3, normalized: false }, normal: { array: normal, itemSize: 4, normalized: true },
      aBox: { array: aBox, itemSize: 4, normalized: false }, aKind: { array: aKind, itemSize: 4, normalized: false },
    },
  };
}

function decalMaterial(ctx, lib, low, reach) {
  const { gfx } = ctx;
  const material = gfx.litMaterial({ transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.name = 'terrain.decals';
  return gfx.extendMaterial(material, {
    key: `terrain.decals.${low ? 'low' : 'full'}`,
    uniforms: { ...lib.uniforms, uWetness: gfx.uniforms.uWetness, uTerReach: { value: reach } },
    vertexHead: 'attribute vec4 aBox; attribute vec4 aKind; varying vec4 vDecBox; flat varying vec4 vDecKind; varying vec3 vDecN;',
    vertexTransform: 'vDecBox = aBox; vDecKind = aKind; vDecN = normal;',
    fragmentHead: `
${lib.glsl}
varying vec4 vDecBox; flat varying vec4 vDecKind; varying vec3 vDecN;
uniform float uWetness; uniform float uTerReach;
vec3 decTilt;`,
    fragmentColor: `
{
  int kind = int(vDecKind.x + 0.5);
  float seed = vDecKind.y / 255.0;
  float turn = vDecKind.z / 255.0 * 6.2831853;
  vec2 at = vDecBox.xy;
  vec2 half_ = vDecBox.zw;
  float px = max(length(dFdx(at)), length(dFdy(at)));
  float dist = distance(vGfxWorldPos, cameraPosition);
  vec2 dx = dFdx(at) / half_ * 0.25;
  vec2 dy = dFdy(at) / half_ * 0.25;
  vec3 c;
  float alpha;
  float rough = 0.9;
  float metal = 0.0;
  vec2 slope = vec2(0.0);
  vec2 wp = vGfxWorldPos.xz;
  if (kind == ${KIND.trench}) {
    // New asphalt with a seam of tar around it; it has sunk a little.
    vec4 t = matTexGrad(MAT_ASPHALT, wp / 1.7 + seed, dFdx(wp) / 1.7, dFdy(wp) / 1.7);
    // A wavering edge and patches of tone without a second read.
    vec2 m = 0.5 + 0.25 * vec2(sin(wp.x * 5.1 + 2.0 * sin(wp.y * 3.7)) + sin(wp.y * 11.3 + wp.x * 4.0), sin(wp.x * 1.1 + 1.7 * sin(wp.y * 0.9)) + sin(wp.y * 1.7));
    int open_ = int(vDecKind.w + 0.5);
    vec2 rim = half_ - abs(at);
    if ((open_ & 1) != 0 && at.x < 0.0 || (open_ & 2) != 0 && at.x > 0.0) rim.x = 9.0;
    float edge = min(rim.x, rim.y) - 0.035 * m.x;
    float w = max(px, 0.012);
    alpha = smoothstep(-w, w, edge) * 0.96;
    float seam = smoothstep(0.05 + w, 0.02, edge) * smoothstep(0.25, 0.05, px);
    float age = fract(seed * 7.3);
    c = mix(vec3(0.034, 0.034, 0.036), vec3(0.105, 0.105, 0.104), age) * (0.75 + 0.5 * m.y);
    c *= 1.0 + 0.75 * (t.r - 0.5);
    c = mix(c, vec3(0.014), seam * (0.9 - 0.5 * age));
    rough = 0.92 - 0.3 * seam;
    slope = matSlope(t) * 0.5;
  } else {
    vec2 uv = clamp(at / half_, -0.985, 0.985) * 0.25 + 0.25 + 0.5 * vec2(float(kind & 1), float((kind >> 1) & 1));
    vec4 t = matTexGrad(kind < 4 ? MAT_COVERS : MAT_SPILLS, uv, dx, dy);
    alpha = t.g;
    float near_ = smoothstep(uTerReach, uTerReach * 0.6, dist);
    slope = matSlope(t) * (kind < 3 ? 1.6 : 0.7);
    if (kind == ${KIND.manhole} || kind == ${KIND.gully}) {
      c = mix(vec3(0.115, 0.103, 0.092), vec3(0.13, 0.085, 0.055), 0.6 * step(0.6, seed)) * (0.3 + 1.4 * t.r);
      rough = 0.55; metal = 0.45;
      alpha *= near_;
    } else if (kind == ${KIND.chamber}) {
      c = vec3(0.27, 0.255, 0.225) * (0.25 + 1.4 * t.r) * (0.75 + 0.4 * seed);
      rough = 0.75; metal = 0.1;
      alpha *= near_;
    } else if (kind == ${KIND.crack}) {
      c = vec3(0.017, 0.017, 0.018) * (0.6 + 1.4 * t.r);
      rough = 0.5; alpha *= 0.85;
    } else if (kind == ${KIND.oil}) {
      c = vec3(0.022, 0.020, 0.018); rough = 0.42; alpha *= (0.45 + 0.4 * seed) * near_;
    } else if (kind == ${KIND.tyre}) {
      c = vec3(0.016); rough = 0.75; alpha *= 0.3 + 0.35 * seed;
    } else if (kind == ${KIND.leaves}) {
      c = mix(vec3(0.42, 0.24, 0.08), vec3(0.30, 0.27, 0.10), seed) * (0.3 + 1.4 * t.r);
      rough = 0.85; alpha *= near_ * 0.95;
    } else {
      c = vec3(0.06, 0.055, 0.045); rough = 0.6; alpha *= 0.4 * near_;
    }
  }
  c *= 1.0 - 0.4 * uWetness * (1.0 - metal);
  rough = mix(rough, min(rough, metal > 0.2 ? 0.16 : 0.3), uWetness * 0.9);
  diffuseColor = vec4(max(c, vec3(0.002)), alpha);
#ifdef STANDARD
  roughnessFactor = rough;
  metalnessFactor = metal;
#endif
  float relief = smoothstep(40.0, 12.0, dist);
  vec2 l = vec2(cos(turn), sin(turn));
  if (kind == ${KIND.trench}) l = vec2(1.0, 0.0);
  vec2 s = (l * slope.x + vec2(-l.y, l.x) * slope.y) * relief;
  decTilt = -vec3(s.x, 0.0, s.y);
}`,
    replace: [['lights_fragment_begin', `
#ifdef STANDARD
  normal = normalize((viewMatrix * vec4(normalize(normalize(vDecN) + decTilt), 0.0)).xyz);
#endif
#include <lights_fragment_begin>`]],
  });
}

/** Runs a generator and passes on only the yields that come after a millisecond of work. */
function* paced(job) {
  let begun = performance.now();
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
    if (performance.now() - begun < 1) continue;
    yield;
    begun = performance.now();
  }
}

/** Gives an empty batch its attributes with a triangle of no size: only then does `gfx.compile` make the program the decals are drawn with. */
function prime(batch) {
  const attribute = (array, itemSize, normalized = false) => ({ array, itemSize, normalized });
  const job = batch.addSteps({
    vertices: 3, index: new Uint16Array([0, 1, 2]), box: [0, 0, 0, 0, 0, 0],
    attributes: {
      position: attribute(new Float32Array(9), 3), normal: attribute(new Int8Array(12), 4, true),
      aBox: attribute(new Float32Array(12), 4), aKind: attribute(new Uint8Array(12), 4),
    },
  });
  let step;
  do step = job.next(); while (!step.done);
  batch.remove(step.value);
}

/** The decals of the shown LOD0 quadrants. */
export class Decals {
  /** @param {object} ctx @param {object} lib material library @param {keyof LEVELS} level @param {import('three').Object3D} root */
  constructor(ctx, lib, level, root) {
    this.ctx = ctx;
    this.level = LEVELS[level];
    const kinds = this.level.kinds.map((k) => KIND[k]);
    this.material = decalMaterial(ctx, lib, level === 'few', this.level.reach);
    const { DECAL } = ctx.gfx.layers;
    const batch = (name, order, own, room) => {
      const b = new Batch(name, this.material, room);
      b.mesh.renderOrder = order;
      prime(b);
      root.add(b.mesh);
      return { batch: b, kinds: own };
    };
    /** Under the gutter stones and the markings; over both. */
    this.parts = [
      batch('terrain.decals', DECAL - 2, kinds.filter((k) => k !== KIND.gully), this.level.room),
      batch('terrain.grates', DECAL + 0.5, [KIND.gully], this.level.grates),
    ];
    this.ids = new Map();                           // 'tile.q' → ids in the two batches
    this.shown = true;
  }

  get meshes() {
    return this.parts.map(({ batch }) => batch.mesh);
  }

  set visible(on) {
    this.shown = on;
    for (const mesh of this.meshes) mesh.visible = on;
  }

  /** Once a frame: neither batch is drawn while none of it is in view. */
  settle(camera) {
    if (this.shown) for (const { batch } of this.parts) batch.settle(camera);
  }

  /** Scheduler job: the decals of one quadrant. */
  * build(tile, q, rect, span, valid) {
    const { world } = this.ctx;
    const pavements = new Pavements(world, tile, rect.x0, rect.z0, span);
    yield;
    const list = yield* paced(placeDecals(world, tile, q, rect.x0, rect.z0, span, this.level.share, pavements));
    yield;
    const key = `${tile.key}.${q}`;
    const ids = [];
    let kept = false;
    try {
      for (const { batch, kinds } of this.parts) {
        const piece = yield* paced(decalPiece(world, list, kinds, pavements));
        yield;
        if (!valid()) return;
        ids.push(yield* batch.addSteps(piece));
        yield;
      }
      if (!valid() || this.ids.has(key)) return;
      this.ids.set(key, ids);
      kept = true;
      this.parts.forEach(({ batch }, k) => batch.show(ids[k], true));
    } finally {
      if (!kept) ids.forEach((id, k) => this.parts[k].batch.remove(id));
    }
  }

  drop(tile, q) {
    const key = `${tile.key}.${q}`;
    if (!this.ids.has(key)) return;
    this.ids.get(key).forEach((id, k) => this.parts[k].batch.remove(id));
    this.ids.delete(key);
  }

  count() {
    const all = this.parts.map(({ batch }) => batch.count());
    const sum = (f) => all.reduce((s, c) => s + c[f], 0);
    return { quads: this.ids.size, triangles: sum('triangles'), growths: sum('growths'), vertices: all.map((c) => c.vertices), capacity: all.map((c) => c.capacity) };
  }

  dispose() {
    for (const { batch } of this.parts) batch.dispose();
    this.material.dispose();
  }
}

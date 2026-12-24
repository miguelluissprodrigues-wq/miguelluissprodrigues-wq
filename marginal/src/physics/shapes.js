/**
 * Collision geometry computed from tile records (DESIGN 6.3 R5): building prisms, barrier
 * walls, mesh splitting. No Rapier here; everything returns plain arrays and numbers.
 * Kerb and deck meshes come from the shared builders of `src/world/data`.
 */
import { ShapeUtils, Vector2 } from 'three';
import { mitres } from '../world/data/meshbuilder.js';

/** Most triangles handed to one `createCollider` call: it cannot be interrupted, and 3,000 take up to 20 ms on a phone's better days. */
export const MAX_TRIANGLES = 600;
const SKIRT = 1;                       // building walls start this far below the base
const SINK = 0.5;                      // barriers reach this far below the terrain
const MIN_THICKNESS = 0.2;
const BEND = 0.1;                      // terrain deviation that splits a barrier segment
const MIN_PIECE = 5;
const PARTY_CLEAR = 2.5;               // party walls start at least this far above the base
const PARTY_REACH = 0.35;              // a party edge has its neighbour within 0.3 m (DATA_FORMAT 7.5)
const INSET = 0.05;                    // gap around the end wall of a barrier at a quadrant line

/** Rotation of heading `h` (compass, radians) with pitch `p` (positive raises the front, −Z). */
export function headingQuat(h, p = 0) {
  const s = Math.sin(-h / 2);
  const c = Math.cos(-h / 2);
  const sp = Math.sin(p / 2);
  const cp = Math.cos(p / 2);
  return { x: c * sp, y: s * cp, z: -s * sp, w: c * cp };
}

/** tile data → mass id → its records */
const MASSES = new WeakMap();
function massesOf(data) {
  let masses = MASSES.get(data);
  if (masses) return masses;
  masses = new Map();
  const { mass } = data.bld;
  for (let i = 0; i < mass.length; i++) {
    const list = masses.get(mass[i]);
    if (list) list.push(i);
    else masses.set(mass[i], [i]);
  }
  MASSES.set(data, masses);
  return masses;
}

/**
 * Group the solid buildings of a quadrant into 125 m sub-chunks of at most
 * `MAX_TRIANGLES` triangles, unless one terrace has more: houses that touch stay in one mesh, or a vehicle that
 * slides along them catches on the joint.
 * @param {object} data TileData
 * @param {number} q quadrant
 * @param {object} world
 * @returns {number[][]} lists of `bld` record indices
 */
export function buildingGroups(data, q, world) {
  const b = data.bld;
  const cell = world.tileSize / 4;
  const open = new Map();
  const groups = [];
  const terraces = new Map();                      // mass → { size, x, z of the first house, ids }
  for (let i = b.qStart[q]; i < b.qStart[q + 1]; i++) {
    if (!world.classes.buildingKind[b.kind[i]].solid) continue;
    const v0 = b.vertStart[b.ringStart[i]];
    const size = 3 * (b.vertStart[b.ringStart[i + 1]] - v0) + 2 * (b.ringStart[i + 1] - b.ringStart[i]);
    let t = terraces.get(b.mass[i]);
    if (!t) {
      const v1 = b.vertStart[b.ringStart[i] + 1];
      let x = 0;
      let z = 0;
      for (let v = v0; v < v1; v++) {
        x += b.xz[2 * v];
        z += b.xz[2 * v + 1];
      }
      terraces.set(b.mass[i], t = { size: 0, x: x / (v1 - v0), z: z / (v1 - v0), ids: [] });
    }
    t.size += size;
    t.ids.push(i);
  }
  for (const t of terraces.values()) {
    const key = Math.floor((t.x - data.x0) / cell) + ',' + Math.floor((t.z - data.z0) / cell);
    let g = open.get(key);
    if (!g || g.size + t.size > MAX_TRIANGLES) {
      g = { size: 0, ids: [] };
      open.set(key, g);
      groups.push(g);
    }
    g.size += t.size;
    g.ids.push(...t.ids);
  }
  return groups.map((g) => g.ids);
}

/**
 * Prisms of the given buildings: walls from 1 m below the base to the eave plus a flat cap
 * at the eave, front faces outwards.
 *
 * A party wall ends in the middle of a façade line, and a vehicle sliding along the row
 * catches on it (measured: 25 m/s to 2 m/s at the first joint). It is therefore built only
 * above the eave of the neighbour behind it, and never below `PARTY_CLEAR`. A neighbour in
 * another tile is unknown here: the wall then stands from `PARTY_CLEAR` up.
 * @returns {{ positions: Float32Array, indices: Uint32Array }}
 */
export function buildingPrisms(data, ids) {
  const b = data.bld;
  const positions = [];
  const indices = [];
  const masses = massesOf(data);
  for (const i of ids) {
    const lo = b.base[i] - SKIRT;
    const hi = b.eave[i];
    const first = positions.length / 3;
    const rings = [];
    const party = [];                              // walls whose vertices follow those of the rings
    for (let r = b.ringStart[i]; r < b.ringStart[i + 1]; r++) {
      const ring = [];
      const base = positions.length / 3;
      const v0 = b.vertStart[r];
      const n = b.vertStart[r + 1] - v0;
      for (let k = 0; k < n; k++) {
        const x = b.xz[2 * (v0 + k)];
        const z = b.xz[2 * (v0 + k) + 1];
        positions.push(x, lo, z, x, hi, z);
        ring.push(new Vector2(x, z));
      }
      // Outer rings run counter-clockwise and holes clockwise seen from above, so the
      // outside is on the right of every edge.
      for (let k = 0; k < n; k++) {
        const a = base + 2 * k;
        const c = base + 2 * ((k + 1) % n);
        if (!b.party[v0 + k]) {
          indices.push(a, c, c + 1, a, c + 1, a + 1);
          continue;
        }
        const next = neighbourEave(b, masses.get(b.mass[i]), i, (ring[k].x + ring[(k + 1) % n].x) / 2, (ring[k].y + ring[(k + 1) % n].y) / 2);
        const from = Math.max(next, b.base[i] + PARTY_CLEAR);
        if (from <= hi - 0.1) party.push([a, c, from]);
      }
      rings.push(ring);
    }
    for (const [a, c, d] of ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
      const A = first + 2 * a + 1;
      const C = first + 2 * c + 1;
      const D = first + 2 * d + 1;
      const up = cross(positions, A, C, D);
      if (up > 1e-6) indices.push(A, C, D);
      else if (up < -1e-6) indices.push(A, D, C);
    }
    for (const [a, c, from] of party) {
      const d = positions.length / 3;
      positions.push(positions[3 * a], from, positions[3 * a + 2], positions[3 * c], from, positions[3 * c + 2]);
      indices.push(d, d + 1, c + 1, d, c + 1, a + 1);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/**
 * Lowest eave among the other records `ids` whose footprint passes the point (x, z);
 * −Infinity when none does.
 */
function neighbourEave(b, ids, self, x, z) {
  let eave = Infinity;
  for (const i of ids) {
    if (i !== self && b.eave[i] < eave && touches(b, i, x, z)) eave = b.eave[i];
  }
  return eave === Infinity ? -Infinity : eave;
}

/** Does an edge of footprint `i` pass within `PARTY_REACH` of the point? */
function touches(b, i, x, z) {
  for (let r = b.ringStart[i]; r < b.ringStart[i + 1]; r++) {
    const v1 = b.vertStart[r + 1];
    for (let v = b.vertStart[r], u = v1 - 1; v < v1; u = v++) {
      const ux = b.xz[2 * u];
      const uz = b.xz[2 * u + 1];
      const dx = b.xz[2 * v] - ux;
      const dz = b.xz[2 * v + 1] - uz;
      const t = Math.min(1, Math.max(0, ((x - ux) * dx + (z - uz) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ux + dx * t - x, uz + dz * t - z) <= PARTY_REACH) return true;
    }
  }
  return false;
}

/** Twice the upward component of a triangle's normal. */
function cross(p, a, b, c) {
  return (p[3 * b + 2] - p[3 * a + 2]) * (p[3 * c] - p[3 * a]) - (p[3 * b] - p[3 * a]) * (p[3 * c + 2] - p[3 * a + 2]);
}

/** Split a mesh into index ranges of at most `max` triangles, each with its own vertices. */
export function splitMesh({ positions, indices }, max = MAX_TRIANGLES) {
  if (indices.length === 0) return [];
  if (indices.length <= 3 * max) return [{ positions, indices }];
  const parts = [];
  for (let start = 0; start < indices.length; start += 3 * max) {
    const map = new Map();
    const pos = [];
    const idx = new Uint32Array(Math.min(3 * max, indices.length - start));
    for (let k = 0; k < idx.length; k++) {
      const v = indices[start + k];
      let n = map.get(v);
      if (n === undefined) {
        n = map.size;
        map.set(v, n);
        pos.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]);
      }
      idx[k] = n;
    }
    parts.push({ positions: new Float32Array(pos), indices: idx });
  }
  return parts;
}

/**
 * Wall mesh of one barrier record: closed prism around the polyline, `height` above the
 * draped terrain, with extra sections where the terrain bends.
 *
 * One mesh and not a row of boxes: a vehicle pressed against a row of boxes catches on
 * the hidden end faces at every joint (measured: 25 m/s to under 2 m/s), while Rapier
 * smooths the inner edges of a mesh.
 * @returns {{ positions: Float32Array, indices: Uint32Array }}
 */
export function barrierMesh(data, i, world) {
  const b = data.barriers;
  const half = Math.max(world.classes.barrierType[b.type[i]].thickness, MIN_THICKNESS) / 2;
  const line = [];
  const add = (x, z) => {
    const n = line.length;
    if (n && Math.hypot(x - line[n - 2], z - line[n - 1]) < 0.02) return;
    line.push(x, z);
  };
  const refine = (x0, z0, x1, z1) => {
    if (bends(world, x0, z0, x1, z1)) {
      const xm = (x0 + x1) / 2;
      const zm = (z0 + z1) / 2;
      refine(x0, z0, xm, zm);
      refine(xm, zm, x1, z1);
    } else {
      add(x1, z1);
    }
  };
  const v0 = b.vertStart[i];
  const v1 = b.vertStart[i + 1];
  add(b.xz[2 * v0], b.xz[2 * v0 + 1]);
  for (let v = v0 + 1; v < v1; v++) refine(b.xz[2 * v - 2], b.xz[2 * v - 1], b.xz[2 * v], b.xz[2 * v + 1]);

  const positions = [];
  const indices = [];
  const n = line.length / 2;
  if (n > 1) {
    const closed = n > 3 && Math.hypot(line[0] - line[2 * n - 2], line[1] - line[2 * n - 1]) < 0.02;
    const m = mitres(line, closed);                            // to the right of the line
    for (let k = 0; k < n; k++) {
      const x = line[2 * k];
      const z = line[2 * k + 1];
      const y = world.heightAt(x, z);
      const lo = y - SINK;
      const hi = y + b.height[i];
      const ox = m[2 * k] * half;
      const oz = m[2 * k + 1] * half;
      positions.push(x + ox, lo, z + oz, x + ox, hi, z + oz, x - ox, lo, z - oz, x - ox, hi, z - oz);
    }
    for (let k = 0; k < n - 1; k++) {
      const a = 4 * k;
      const c = a + 4;
      indices.push(a, c, c + 1, a, c + 1, a + 1);              // right face
      indices.push(c + 2, a + 2, a + 3, c + 2, a + 3, c + 3);  // left face
      indices.push(a + 1, c + 1, c + 3, a + 1, c + 3, a + 3);  // top
    }
    if (!closed) {
      // At a quadrant line the barrier may go on in another record, perhaps of a tile that is
      // not loaded. An end wall there stands back from the faces: it closes the prism, but a
      // vehicle pressed against the barrier does not reach it.
      const inset = Math.min(INSET, half / 2);
      const end = (k) => {
        const v = 4 * k;
        if (!onCut(data, line[2 * k], line[2 * k + 1])) return v;
        const to = positions.length / 3;
        for (let j = 0; j < 4; j++) {
          const side = (j < 2 ? 1 : -1) * (half - inset);
          positions.push(line[2 * k] + m[2 * k] * side, positions[3 * (v + j) + 1] - (j % 2) * inset, line[2 * k + 1] + m[2 * k + 1] * side);
        }
        return to;
      };
      const s = end(0);
      const e = end(n - 1);
      indices.push(s + 2, s, s + 1, s + 2, s + 1, s + 3);
      indices.push(e, e + 2, e + 3, e, e + 3, e + 1);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** Is a point on a border of the tile's quadrants? */
function onCut(data, x, z) {
  const half = (data.x1 - data.x0) / 2;
  const off = (v) => Math.abs(v / half - Math.round(v / half)) * half;
  return off(x - data.x0) < 0.01 || off(z - data.z0) < 0.01;
}

/** Does the terrain leave the straight line between two points by more than `BEND`? */
function bends(world, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len <= MIN_PIECE) return false;
  const y0 = world.heightAt(x0, z0);
  const y1 = world.heightAt(x1, z1);
  const n = Math.ceil(len / 2.5);
  for (let k = 1; k < n; k++) {
    const t = k / n;
    if (Math.abs(world.heightAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t) - (y0 + (y1 - y0) * t)) > BEND) return true;
  }
  return false;
}

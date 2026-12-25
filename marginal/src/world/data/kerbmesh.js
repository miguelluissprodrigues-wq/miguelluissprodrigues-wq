/**
 * Raised pavements: the ribbon between a kerb polyline and its left offset, `kerbHeight`
 * above the draped terrain, with the kerb face on the polyline (DATA_FORMAT 7.3). Shared
 * by physics and the street renderer. At a marked crossing the kerb edge goes down to about 2 cm (`kerbdrop.js`) while the
 * far side of the ribbon stays up, so that the pavement slopes towards the road. Three-free.
 */
import { Arena, hypot, sort } from './arena.js';
import { LOW, dropCuts, kerbDrop } from './kerbdrop.js';
import { MeshBuilder, mitres } from './meshbuilder.js';

const MAX_STEP = 4;                                 // metres between draped cross-sections
const MIN_STEP = 1;
const MAX_ERROR = 0.02;                             // metres of terrain bulge that force a finer step
const SKIRT = 0.04;                                 // faces reach this far below the terrain

/**
 * Mesh of every kerb of one quadrant.
 * @param {object} tileData TileData
 * @param {number} q quadrant 0…3
 * @param {object} world
 * @param {boolean} [topOnly] the walking surface alone; the other two groups are then empty
 * @param {MeshBuilder} [lent] of the caller: the mesh is then a view of its memory, true until it is used again
 * @returns {{ positions: Float32Array, normals: Float32Array, uvs: Float32Array,
 *   indices: Uint32Array, groups: { top, face, back } }}
 *   index ranges `{ start, count }`: `top` (the walking surface), `face` (carriageway
 *   side), `back` (far side and open ends). Empty arrays when the quadrant has no kerb.
 */
export function buildKerbMesh(tileData, q, world, topOnly = false, lent = null) {
  const { qStart, vertStart, xz, width } = tileData.kerbs;
  const raise = world.manifest.constants.kerbHeight;
  arena.reset();
  const strips = arena.list(qStart[q + 1] - qStart[q]);
  for (let i = qStart[q]; i < qStart[q + 1]; i++) strips[i - qStart[q]] = sections(xz.subarray(2 * vertStart[i], 2 * vertStart[i + 1]), width[i], world);
  const mesh = (lent || own).reset();
  const { at } = mesh;
  for (let i = 0; i < strips.length; i++) {
    const s = strips[i];
    let a = -1;
    let b = -1;
    for (let k = 0; k < s.rows.length; k++) {
      const r = s.rows[k];
      // The slope of a lowered pavement, as a share of its width: the normal leans towards the road.
      const lean = (raise - r.edge) / (s.width * Math.max(hypot(r.x - r.bx, r.z - r.bz), 1e-3));
      let c = 0;
      for (let far = 0; far < 2; far++) {
        const x = far ? r.bx : r.x;
        const z = far ? r.bz : r.z;
        world.normalAt(x, z, normal);
        const nx = normal[0] + (r.x - r.bx) * lean;
        const nz = normal[2] + (r.z - r.bz) * lean;
        const l = lean ? Math.hypot(nx, normal[1], nz) : 1;
        at[0] = x;
        at[1] = world.heightAt(x, z) + (far ? raise : r.edge);
        at[2] = z;
        at[3] = nx / l;
        at[4] = normal[1] / l;
        at[5] = nz / l;
        at[6] = r.u;
        at[7] = far ? s.width : 0;
        const v = mesh.put(at);
        if (!far) c = v;
        else {
          if (k) {
            up(mesh, a, c, v);
            up(mesh, a, v, b);
          }
          a = c;
          b = v;
        }
      }
    }
  }
  mesh.endGroup('top');
  if (!topOnly) for (let i = 0; i < strips.length; i++) along(mesh, world, strips[i], false, raise);
  mesh.endGroup('face');
  for (let i = 0; i < strips.length && !topOnly; i++) {
    const s = strips[i];
    along(mesh, world, s, true, raise);
    if (s.closed) continue;
    for (let end = 0; end < 2; end++) {
      const last = s.rows.length - 1;
      const p = s.rows[end ? last : 0];
      const o = s.rows[end ? last - 1 : 1];
      const l = hypot(p.x - o.x, p.z - o.z) || 1;
      foot(world, 0, p.x, p.z, p.edge);
      foot(world, 1, p.bx, p.bz, raise);
      FACING[0] = (p.x - o.x) / l;
      FACING[2] = (p.z - o.z) / l;
      mesh.quad(FOOT[0], FOOT[1], FOOT[2], FOOT[3], FACING, 0, s.width, -SKIRT, raise);
    }
  }
  mesh.endGroup('back');
  return mesh.finish(!!lent);
}

const arena = new Arena();                          // what `buildKerbMesh` needs until it returns
const own = new MeshBuilder();
const normal = [0, 1, 0];
const FACING = [0.5, 0, 0.5];
/** An upright face: its foot at both ends, and the top above the second and the first. */
const FOOT = [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]];
function foot(world, end, x, z, rise) {
  const h = world.heightAt(x, z);
  const low = FOOT[end];
  const high = FOOT[3 - end];
  low[0] = high[0] = x;
  low[1] = h - SKIRT;
  high[1] = h + rise;
  low[2] = high[2] = z;
}

/** The upright faces along a strip: on the kerb, or `back` on its far side. */
function along(mesh, world, s, back, raise) {
  const sign = back ? -1 : 1;
  for (let k = 1; k < s.rows.length; k++) {
    const p = s.rows[k - 1];
    const r = s.rows[k];
    const x0 = back ? p.bx : p.x;
    const z0 = back ? p.bz : p.z;
    const x1 = back ? r.bx : r.x;
    const z1 = back ? r.bz : r.z;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const l = hypot(dx, dz);
    if (l < 0.01) continue;
    foot(world, 0, x0, z0, back ? raise : p.edge);
    foot(world, 1, x1, z1, back ? raise : r.edge);
    FACING[0] = (-dz / l) * sign;
    FACING[2] = (dx / l) * sign;
    mesh.quad(FOOT[0], FOOT[1], FOOT[2], FOOT[3], FACING, p.u, r.u, -SKIRT, raise);
  }
}

/**
 * Triangle of the walking surface. Where a pavement is wider than the inside of a bend the
 * offset line runs backwards; those triangles face down and are dropped, the neighbours
 * already cover the area.
 */
function up(mesh, a, b, c) {
  const p = mesh.positions;
  const ny = (p[3 * b + 2] - p[3 * a + 2]) * (p[3 * c] - p[3 * a]) - (p[3 * b] - p[3 * a]) * (p[3 * c + 2] - p[3 * a + 2]);
  if (ny > 1e-5) mesh.index(a, b, c);
}

/** A cross-section: the kerb, the back, metres along, height of the kerb edge above the ground. */
const ROW = sort(() => ({ x: 0.5, z: 0.5, bx: 0.5, bz: 0.5, u: 0.5, edge: 0.5 }));
const STRIP = sort(() => ({ rows: null, width: 0.5, closed: false }));

/** Cross-sections of one kerb, close enough to follow the terrain. */
function sections(pts, width, world) {
  const raise = world.manifest.constants.kerbHeight;
  const n = pts.length / 2;
  const closed = n > 2 && pts[0] === pts[2 * n - 2] && pts[1] === pts[2 * n - 1];
  const m = mitres(pts, closed);
  const from = arena.top;
  let u = 0;
  let row = null;
  for (let i = 0; i < n; i++) {
    const kx = pts[2 * i];
    const kz = pts[2 * i + 1];
    const next = arena.of(ROW);
    next.x = kx;
    next.z = kz;
    next.bx = kx - m[2 * i] * width;
    next.bz = kz - m[2 * i + 1] * width;
    const len = i ? hypot(kx - pts[2 * i - 2], kz - pts[2 * i - 1]) : 0;
    u += len;
    next.u = u;
    if (!i) arena.push(next);
    else {
      const stops = dropCuts(world, row.x, row.z, kx, kz);
      for (let c = 0, a = 0; c <= stops.length; a = stops[c++]) {
        const share = (c < stops.length ? stops[c] : 1) - a;
        const pieces = Math.ceil((len * share) / MAX_STEP - 1e-6) || 1;
        for (let k = 1; k <= pieces; k++) {
          split(lerp(row, next, a + (share * (k - 1)) / pieces), lerp(row, next, a + (share * k) / pieces), (len * share) / pieces, world);
        }
      }
    }
    row = next;
  }
  const s = arena.of(STRIP);
  s.rows = arena.since(from);
  s.width = width;
  s.closed = closed;
  for (let k = 0; k < s.rows.length; k++) s.rows[k].edge = raise + (Math.min(LOW, raise) - raise) * kerbDrop(world, s.rows[k].x, s.rows[k].z);
  return s;
}

function lerp(a, b, t) {
  const r = arena.of(ROW);
  r.x = a.x + (b.x - a.x) * t;
  r.z = a.z + (b.z - a.z) * t;
  r.bx = a.bx + (b.bx - a.bx) * t;
  r.bz = a.bz + (b.bz - a.bz) * t;
  r.u = a.u + (b.u - a.u) * t;
  return r;
}

/** Does the ground bulge between two points, seen from the middle of the line between them? */
const bulges = (world, x, z, x0, z0, x1, z1) => Math.abs(world.heightAt(x, z) - (world.heightAt(x0, z0) + world.heightAt(x1, z1)) / 2) > MAX_ERROR;

/** Push `b`, first halving the span from `a` where the terrain bulges between them. */
function split(a, b, len, world) {
  if (len >= 2 * MIN_STEP) {
    const mid = lerp(a, b, 0.5);
    if (bulges(world, mid.x, mid.z, a.x, a.z, b.x, b.z) || bulges(world, mid.bx, mid.bz, a.bx, a.bz, b.bx, b.bz)) {
      split(a, mid, len / 2, world);
      split(mid, b, len / 2, world);
      return;
    }
  }
  arena.push(b);
}

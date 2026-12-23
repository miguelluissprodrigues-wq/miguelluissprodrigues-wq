/**
 * Geometry of pools and fresh water (three-free but for its triangulator): for the `surf` polygons of
 * class `pool` and `water` in one quadrant, the basin (floor and walls; a stone rim for pools, a lip
 * of bare earth on the banks of fresh water) and the water surface.
 *
 * Still water is level: floor and surface lie 0.6 m and 0.15 m below the lowest point of the rim, and
 * the walls rise from there to the ground. A pool on a slope is a terrace, half dug in and half built
 * up: see `poolLevel`. Fresh water that falls more than 0.5 m along its banks (streams) follows the
 * ground instead, cell by cell of the 5 m grid.
 */
import { ShapeUtils, Vector2 } from 'three';

export const FLOOR = 0.6;
export const SURFACE = 0.15;
const DRAPE = 0.5;                                  // m of fall along the rim above which water follows the ground
const WALL_STEP = 1.25;                             // m between wall sections
const RIM = 0.32;                                   // m, width of the stone rim of a pool
const RIM_TOP = 0.05;                               // m above the ground
const TERRACE = 1;                                  // m of fall along the rim from which a pool is built up
const RAISE = 0.6;                                  // share of the fall beyond it that is built up; the rest is dug in
const LIP = 0.6;                                    // m, width of the earth along a bank, of which the outer part is in the ground
const LIP_TOP = 0.04;                               // m above the ground at the water
const WALL_TOP = 0.005;                             // m above the ground
const EPS = 1e-6;
/** `kind` of a basin vertex. `sandBed`, `sandBank`: fresh water on a beach. `wall`: masonry of a terrace. */
export const KIND = { sandBed: -1, bed: 0, tile: 1, rim: 2, wall: 3, bank: 4, sandBank: 5 };

/**
 * Height that the depths of a pool count from, for ground between `min` and `max` along its rim: the
 * lowest ground, and on a slope a part of the way up, so that neither the wall above the water nor the
 * one below the downhill rim takes the whole fall.
 */
export const poolLevel = (min, max) => min + RAISE * Math.max(0, max - min - TERRACE);

/** Clip a ring of x, z pairs to the half plane a·x + b·z ≤ c (Sutherland and Hodgman). */
function clipHalf(ring, a, b, c) {
  const out = [];
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const x0 = ring[2 * i];
    const z0 = ring[2 * i + 1];
    const j = (i + 1) % n;
    const x1 = ring[2 * j];
    const z1 = ring[2 * j + 1];
    const d0 = a * x0 + b * z0 - c;
    const d1 = a * x1 + b * z1 - c;
    if (d0 <= 0) out.push(x0, z0);
    if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
      const t = d0 / (d0 - d1);
      out.push(x0 + t * (x1 - x0), z0 + t * (z1 - z0));
    }
  }
  return out;
}

/** Clip a ring to a rectangle `{ x0, z0, x1, z1 }`. */
export function clipRect(ring, r) {
  let out = clipHalf(ring, -1, 0, -r.x0);
  out = clipHalf(out, 1, 0, r.x1);
  out = clipHalf(out, 0, -1, -r.z0);
  return clipHalf(out, 0, 1, r.z1);
}

/** Twice the signed area; negative for a ring that is counter-clockwise from above. */
export function area2(ring) {
  let s = 0;
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    s += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
  }
  return s;
}

/** Triangles facing up over rings (first the outer one), as a list of [x, z] triples. */
function triangles(rings, emit) {
  const clean = rings.map((ring) => {
    const points = [];
    for (let i = 0; i < ring.length; i += 2) {
      const last = points[points.length - 1];
      if (!last || Math.abs(last.x - ring[i]) > EPS || Math.abs(last.y - ring[i + 1]) > EPS) points.push(new Vector2(ring[i], ring[i + 1]));
    }
    while (points.length > 1 && points[0].distanceTo(points[points.length - 1]) < EPS) points.pop();
    return points;
  }).filter((points, i) => i === 0 || points.length > 2);
  if (clean[0].length < 3) return;
  const all = clean.flat();
  for (const [a, b, c] of ShapeUtils.triangulateShape(clean[0], clean.slice(1))) {
    const p = all[a];
    const q = all[b];
    const r = all[c];
    // Up means (q − p) × (r − p) has a positive y: z of the first times x of the second minus the rest.
    const up = (q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y);
    if (Math.abs(up) < 1e-9) continue;
    if (up > 0) emit(p, q, r); else emit(p, r, q);
  }
}

class Buffers {
  constructor() {
    this.position = [];
    this.normal = [];
    this.uv = [];
    this.kind = [];
    this.index = [];
  }

  vertex(x, y, z, nx, ny, nz, u, v, kind) {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.uv.push(u, v);
    this.kind.push(kind);
    return this.kind.length - 1;
  }

  quad(a, b, c, d) {
    this.index.push(a, b, c, a, c, d);
  }

  /** @returns {{ position, normal, uv: Float32Array, kind: Float32Array, index: Uint32Array }} */
  arrays() {
    return {
      position: Float32Array.from(this.position), normal: Float32Array.from(this.normal), uv: Float32Array.from(this.uv),
      kind: Float32Array.from(this.kind), index: Uint32Array.from(this.index),
    };
  }
}

/** The rings of `surf` polygon i, as arrays of x, z pairs. */
function ringsOf(surf, i) {
  const rings = [];
  for (let r = surf.ringStart[i]; r < surf.ringStart[i + 1]; r++) {
    rings.push(Array.from(surf.xz.subarray(2 * surf.vertStart[r], 2 * surf.vertStart[r + 1])));
  }
  return rings;
}

/** Lowest and highest ground along a ring. */
function rimHeights(ring, heightAt) {
  let min = Infinity;
  let max = -Infinity;
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const parts = Math.max(1, Math.ceil(Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]) / WALL_STEP));
    for (let k = 0; k < parts; k++) {
      const h = heightAt(ring[i] + (ring[j] - ring[i]) * k / parts, ring[i + 1] + (ring[j + 1] - ring[i + 1]) * k / parts);
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
  }
  return { min, max };
}

/**
 * Basins and water of one quadrant.
 * @param {object} surf `tile.data.surf`
 * @param {{ x0: number, z0: number, x1: number, z1: number }} rect the quadrant
 * @param {object} world `heightAt`, `coverAt`, `gridStep`, `ids`, `bounds`
 * @returns {Generator<void, { basin: object, water: object, count: number }>} two sets of arrays
 *   (`position, normal, uv, kind, index`); `count` polygons drawn. `kind` of basin vertices: `KIND`; of
 *   water vertices: 1 pool, 0 fresh water
 */
export function* buildBasins(surf, rect, world) {
  const { pool, water, sand, dune } = world.ids.surface;
  const heightAt = (x, z) => world.heightAt(x, z);
  const basin = new Buffers();
  const top = new Buffers();
  let count = 0;
  for (let i = 0; i < surf.count; i++) {
    const cls = surf.cls[i];
    if (cls !== pool && cls !== water) continue;
    if (surf.bbox[4 * i] >= rect.x1 || surf.bbox[4 * i + 2] <= rect.x0 || surf.bbox[4 * i + 1] >= rect.z1 || surf.bbox[4 * i + 3] <= rect.z0) continue;
    const full = ringsOf(surf, i);
    const rings = full.map((ring) => clipRect(ring, rect));
    if (rings[0].length < 6 || Math.abs(area2(rings[0])) < 0.02) continue;
    count++;
    const isPool = cls === pool;
    // From the whole polygon, so that both sides of a quadrant border agree.
    const { min, max } = rimHeights(full[0], heightAt);
    const draped = !isPool && max - min > DRAPE;
    const level = isPool ? poolLevel(min, max) : min;
    const terrace = level > min;
    const surfaceAt = draped ? (x, z) => heightAt(x, z) - SURFACE : () => level - SURFACE;
    const floorAt = draped ? (x, z) => heightAt(x, z) - FLOOR : () => level - FLOOR;
    const sandy = (x, z) => {
      const cover = world.coverAt(x, z);
      return cover === sand || cover === dune;
    };
    const kindAt = isPool ? () => KIND.tile : (x, z) => (sandy(x, z) ? KIND.sandBed : KIND.bed);

    const flat = (out, yAt, kAt) => (p, q, r) => {
      const ids = [p, q, r].map((v) => out.vertex(v.x, yAt(v.x, v.y), v.y, 0, 1, 0, v.x, v.y, kAt(v.x, v.y)));
      out.index.push(...ids);
    };
    const patch = (part) => {
      triangles(part, flat(basin, floorAt, kindAt));
      triangles(part, flat(top, surfaceAt, () => (isPool ? 1 : 0)));
    };
    if (draped) {
      for (const cell of cellsOf(rings, world)) {
        patch(cell);
        yield;
      }
    } else {
      patch(rings);
    }
    yield;
    for (const ring of rings) walls(basin, ring, rect, heightAt, floorAt, kindAt, isPool ? WALL_TOP : LIP_TOP, terrace);
    yield;
    for (const ring of full) {
      if (isPool) yield* border(ring, rect, RIM, stoneRim(basin, heightAt, level, terrace));
      else yield* border(ring, rect, LIP, bankLip(basin, heightAt, sandy, (x, z) => inOtherWater(surf, i, world.ids.surface, x, z)));
    }
    yield;
  }
  return { basin: basin.arrays(), water: top.arrays(), count };
}

/** Pieces of a polygon, one per terrain triangle it touches. */
function* cellsOf(rings, world) {
  const { gridStep: s, bounds } = world;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < rings[0].length; k += 2) {
    x0 = Math.min(x0, rings[0][k]);
    x1 = Math.max(x1, rings[0][k]);
    z0 = Math.min(z0, rings[0][k + 1]);
    z1 = Math.max(z1, rings[0][k + 1]);
  }
  for (let j = Math.floor((z0 - bounds.zMin) / s); bounds.zMin + j * s < z1; j++) {
    for (let i = Math.floor((x0 - bounds.xMin) / s); bounds.xMin + i * s < x1; i++) {
      const cx = bounds.xMin + i * s;
      const cz = bounds.zMin + j * s;
      const cell = { x0: cx, z0: cz, x1: cx + s, z1: cz + s };
      const inCell = rings.map((ring) => clipRect(ring, cell));
      if (inCell[0].length < 6) continue;
      // The diagonal runs from (x0, z1) to (x1, z0): x + z = cx + cz + s.
      for (const sign of [1, -1]) {
        const part = inCell.map((ring) => clipHalf(ring, sign, sign, sign * (cx + cz + s)));
        if (part[0].length >= 6 && Math.abs(area2(part[0])) > 1e-4) yield part.filter((ring, k) => k === 0 || ring.length >= 6);
      }
    }
  }
}

const near = (a, b) => Math.abs(a - b) < 1e-4;

/**
 * Walls from the floor to `above` m over the ground along a clipped ring; none where the quadrant border cut it. Of a
 * terrace the tiles end at the level of the rim, with masonry up to the ground above.
 */
function walls(out, ring, r, heightAt, floorAt, kindAt, above, terrace) {
  const n = ring.length;
  let u = 0;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const ax = ring[i];
    const az = ring[i + 1];
    const dx = ring[j] - ax;
    const dz = ring[j + 1] - az;
    const length = Math.hypot(dx, dz);
    if (length < 1e-4) continue;
    const cut = (near(ax, r.x0) && near(ring[j], r.x0)) || (near(ax, r.x1) && near(ring[j], r.x1))
      || (near(az, r.z0) && near(ring[j + 1], r.z0)) || (near(az, r.z1) && near(ring[j + 1], r.z1));
    if (cut) continue;
    // The water is on the left of the ring, seen from above: that is where the wall faces.
    const nx = dz / length;
    const nz = -dx / length;
    const parts = Math.max(1, Math.ceil(length / WALL_STEP));
    let last = null;
    for (let k = 0; k <= parts; k++) {
      const x = ax + dx * k / parts;
      const z = az + dz * k / parts;
      const y0 = floorAt(x, z);
      const y2 = Math.max(heightAt(x, z), y0 + FLOOR) + above;
      const y1 = terrace ? y0 + FLOOR + above : y2;
      const s = u + length * k / parts;
      const kind = kindAt(x, z);
      const now = [out.vertex(x, y0, z, nx, 0, nz, s, y0, kind), out.vertex(x, y1, z, nx, 0, nz, s, y1, kind)];
      if (terrace) now.push(out.vertex(x, y1, z, nx, 0, nz, s, y1, KIND.wall), out.vertex(x, y2, z, nx, 0, nz, s, y2, KIND.wall));
      if (last) for (let c = 0; c < now.length; c += 2) out.quad(last[c], last[c + 1], now[c + 1], now[c]);
      last = now;
    }
    u += length;
  }
}

/** Is a point inside a polygon of water other than number `self`? */
function inOtherWater(surf, self, { pool, water }, x, z) {
  for (let i = 0; i < surf.count; i++) {
    if (i === self || (surf.cls[i] !== pool && surf.cls[i] !== water)) continue;
    if (x < surf.bbox[4 * i] || z < surf.bbox[4 * i + 1] || x > surf.bbox[4 * i + 2] || z > surf.bbox[4 * i + 3]) continue;
    let inside = false;
    for (let r = surf.ringStart[i]; r < surf.ringStart[i + 1]; r++) {
      const v0 = surf.vertStart[r];
      const v1 = surf.vertStart[r + 1];
      for (let a = v0, b = v1 - 1; a < v1; b = a++) {
        const za = surf.xz[2 * a + 1];
        const zb = surf.xz[2 * b + 1];
        if (za > z !== zb > z && x < surf.xz[2 * a] + (z - za) / (zb - za) * (surf.xz[2 * b] - surf.xz[2 * a])) inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

/**
 * Walk along a strip of `width` m on the dry side of a ring, with mitred corners, in sections as long
 * as those of the walls. Only sections whose middle is in the quadrant are made.
 * @param {{ out: Buffers, section: Function, skip?: Function }} maker `section(p)` makes the vertices of one
 *   cross-section and returns them in pairs, joined to those of the next one; `skip(p)`: leave the section
 *   around p out. `p`: `x, z` on the ring, `ex, ez` on the outer edge, `ox, oz` outward, `s, se` metres
 *   along the side there
 * @returns {Generator}
 */
function* border(ring, r, width, { out, section, skip }) {
  const n = ring.length / 2;
  const at = (i) => [ring[2 * ((i + n) % n)], ring[2 * ((i + n) % n) + 1]];
  const outward = (a, b) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  const mitre = (i) => {
    const p = outward(at(i - 1), at(i));
    const q = outward(at(i), at(i + 1));
    const k = width / Math.max(0.35, 1 + p[0] * q[0] + p[1] * q[1]);
    return [(p[0] + q[0]) * k, (p[1] + q[1]) * k];
  };
  let done = 0;
  for (let i = 0; i < n; i++) {
    const a = at(i);
    const b = at(i + 1);
    if (Math.max(a[0], b[0]) < r.x0 || Math.min(a[0], b[0]) > r.x1 || Math.max(a[1], b[1]) < r.z0 || Math.min(a[1], b[1]) > r.z1) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.05) continue;
    const ma = mitre(i);
    const mb = mitre(i + 1);
    const [ox, oz] = outward(a, b);
    const parts = Math.max(1, Math.ceil(length / WALL_STEP));
    const point = (t) => {
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[1] + (b[1] - a[1]) * t;
      const ex = x + ma[0] + (mb[0] - ma[0]) * t;
      const ez = z + ma[1] + (mb[1] - ma[1]) * t;
      const se = ((ex - a[0]) * (b[0] - a[0]) + (ez - a[1]) * (b[1] - a[1])) / length;      // joints stay square to the edge
      return { x, z, ex, ez, ox, oz, s: length * t, se };
    };
    let last = null;
    for (let k = 0; k < parts; k++) {
      const m = point((k + 0.5) / parts);
      if (m.x < r.x0 || m.x >= r.x1 || m.z < r.z0 || m.z >= r.z1 || (skip && skip(m))) {
        last = null;
        continue;
      }
      if (!last) last = section(point(k / parts));
      const now = section(point((k + 1) / parts));
      for (let c = 0; c < now.length; c += 2) out.quad(last[c], last[c + 1], now[c + 1], now[c]);
      last = now;
      if ((++done & 63) === 0) yield;
    }
  }
}

/** The stone rim of a pool: inner face, top and outer face, which is a retaining wall below a terrace. */
function stoneRim(out, heightAt, level, terrace) {
  return {
    out,
    section({ x, z, ex, ez, ox, oz, s, se }) {
      const inner = Math.max(heightAt(x, z), level);
      const foot = heightAt(ex, ez) - 0.1;
      const y = Math.max(inner, heightAt(ex, ez)) + RIM_TOP;
      const under = Math.min(y - 0.12, inner + WALL_TOP - 0.02);     // never above the top of the wall
      const [face, v0, v1] = terrace ? [KIND.wall, y, foot] : [KIND.rim, RIM, RIM + 0.15];
      return [
        out.vertex(x, under, z, -ox, 0, -oz, s, -0.12, KIND.rim),
        out.vertex(x, y, z, -ox, 0, -oz, s, 0, KIND.rim),
        out.vertex(x, y, z, 0, 1, 0, s, 0, KIND.rim),
        out.vertex(ex, y, ez, 0, 1, 0, se, RIM, KIND.rim),
        out.vertex(ex, y, ez, ox, 0, oz, se, v0, face),
        out.vertex(ex, foot, ez, ox, 0, oz, se, v1, face),
      ];
    },
  };
}

/**
 * Bare earth along fresh water, a low bead that dips into the ground after 0.25 to 0.5 m. It covers the
 * edge of terrain's cut-out, which is as coarse as its maps: slits beside the wall, and spots of its flat
 * water colour on the bank.
 */
function bankLip(out, heightAt, sandy, wet) {
  return {
    out,
    section({ x, z, ex, ez, s, se }) {
      const kind = sandy(ex, ez) ? KIND.sandBank : KIND.bank;
      const dip = 0.03 + 0.02 * Math.sin(1.7 * ex + 2.3 * ez);     // of the place alone: quadrants agree
      return [
        out.vertex(x, heightAt(x, z) + LIP_TOP, z, 0, 1, 0, s, 0, kind),
        out.vertex(ex, heightAt(ex, ez) - dip, ez, 0, 1, 0, se, LIP, kind),
      ];
    },
    // Not across the water of a neighbouring polygon.
    skip: ({ ex, ez }) => wet(ex, ez),
  };
}

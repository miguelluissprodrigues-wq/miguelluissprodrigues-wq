/**
 * Everything that is not a wall: roof coverings, eaves, ridge tiles, parapets, balconies,
 * awnings, chimneys, clutter on flat roofs, canopies. Writes "solid" vertices.
 */
import { hypot, temp } from '../data/arena.js';
import { hash32 } from '../data/hashes.js';
import { SOLID } from './shaders.js';
import { ACCENTS, accentOf } from './palette.js';
import { centre, cornersOf, minAreaRect, planeAt, roofHeight, shrinkRings, straight, triangulate } from './roofs.js';
import { hasBalcony, insideRings, storeyFloor } from './footprint.js';
import { columnRuns, wallBytes, wallStrip } from './walls.js';
import { shopAt } from './openings.js';

const SLAB = 0.3;                                   // canopy thickness
const COPING = 0.22;                                // thickness of a parapet
const FASCIA = 0.13;
const WHITE = [232, 228, 218];
const GREYS = [[176, 170, 160], [150, 148, 144], [190, 184, 172], [168, 158, 146]];
const PAVING = [[178, 120, 92], [190, 170, 145], [172, 166, 156]];
const HOLED = new Set([SOLID.BARS, SOLID.AERIAL, SOLID.WASHING]);
const LEDGE = 0.07;                                 // metres a coping rises above its parapet: thinner ones break into dashes from afar
const accent = (id) => [1, 3, 5].map((k) => parseInt(ACCENTS[id].slice(k, k + 2), 16));

// Everything below is drawn at once: points, normals and colours are in `temp`, which the builder resets between its parts.

/** Four corners as a list. */
export function four(a, b, c, d) {
  const l = temp.list(4);
  l[0] = a;
  l[1] = b;
  l[2] = c;
  l[3] = d;
  return l;
}

/** Coordinates of the corners of a rectangle of w by h metres. */
export const patch = (w, h) => four(temp.two(0, 0), temp.two(w, 0), temp.two(w, h), temp.two(0, h));

/** A list the other way round. */
export function turned(list) {
  const l = temp.list(list.length);
  for (let k = 0; k < l.length; k++) l[k] = list[l.length - 1 - k];
  return l;
}

/** Polygon of `[x, y, z]` corners (counter-clockwise from its front) with metric uv per corner. */
export function solidPoly(out, corners, normal, uvs, look, tint, shadow = true) {
  const to = HOLED.has(look[0]) && out.bars ? out.bars : out.solid;                  // things with holes have a batch of their own
  to.poly(corners, normal, uvs, look, tint);
  if (shadow && out.shadow) out.shadow.poly(corners, normal, uvs, look, tint);
}

export const rgba = (c) => temp.four(c[0], c[1], c[2], 255);
/** Frame of a `box` at a point, along the long side of a `minAreaRect`. */
export const frameAt = (x, z, r) => ({ x, z, ux: r.ux, uz: r.uz });

/** Upright sheet seen from both faces: `p` its lower left corner, `[ux, uz]` along it, l long, h high. */
export function sheet(out, p, [ux, uz], l, h, look, tint) {
  put(0, p[0], p[1], p[2]);
  put(1, p[0] + ux * l, p[1], p[2] + uz * l);
  put(2, p[0] + ux * l, p[1] + h, p[2] + uz * l);
  put(3, p[0], p[1] + h, p[2]);
  bothFaces(out, -uz, ux, l, h, look, tint);
}

/** The upright sheet over the corners 0 to 3, l by h, seen from the side of its normal and from the other, with the picture the same way round in space. */
function bothFaces(out, nx, nz, l, h, look, tint) {
  side(out, 0, 1, 2, 3, nx, 0, nz, l, h, look, tint, false);
  FACE[0] = CORNERS[1];
  FACE[1] = CORNERS[0];
  FACE[2] = CORNERS[3];
  FACE[3] = CORNERS[2];
  ACROSS[0] = -nx;
  ACROSS[1] = 0;
  ACROSS[2] = -nz;
  BACK[0][0] = BACK[3][0] = l;
  BACK[2][1] = BACK[3][1] = h;
  solidPoly(out, FACE, ACROSS, BACK, look, tint, false);
}

/**
 * Box standing at `y0`…`y1` on the frame `{ x, z, ux, uz }`: a0…a1 along (ux, uz), c0…c1 along its
 * left-hand normal (uz, -ux) reversed, that is outwards of a wall whose edge runs along u.
 * `skip` leaves out faces: b(ottom) t(op) f(ront, at c1) k (back, at c0) l r.
 */
export function box(out, f, a0, a1, y0, y1, c0, c1, look, tint, skip = '', shadow = true) {
  const la = a1 - a0;
  const lc = c1 - c0;
  const h = y1 - y0;
  // The eight corners: bit 0 the far end along a, bit 1 the top, bit 2 the far side along c.
  for (let k = 0; k < 8; k++) {
    const a = k & 1 ? a1 : a0;
    const c = k & 4 ? c1 : c0;
    const p = CORNERS[k];
    p[0] = f.x + f.ux * a - f.uz * c;
    p[1] = k & 2 ? y1 : y0;
    p[2] = f.z + f.uz * a + f.ux * c;
  }
  if (!skip.includes('f')) side(out, 4, 5, 7, 6, -f.uz, 0, f.ux, la, h, look, tint, shadow);
  if (!skip.includes('k')) side(out, 1, 0, 2, 3, f.uz, 0, -f.ux, la, h, look, tint, shadow);
  if (!skip.includes('r')) side(out, 5, 1, 3, 7, f.ux, 0, f.uz, lc, h, look, tint, shadow);
  if (!skip.includes('l')) side(out, 0, 4, 6, 2, -f.ux, 0, -f.uz, lc, h, look, tint, shadow);
  if (!skip.includes('t')) side(out, 6, 7, 3, 2, 0, 1, 0, la, lc, look, tint, shadow);
  if (!skip.includes('b')) side(out, 0, 1, 5, 4, 0, -1, 0, la, lc, look, tint, shadow);
}

/** Memory of `box`: corners, and one face with its normal and coordinates. */
const CORNERS = Array.from({ length: 8 }, () => [0.5, 0.5, 0.5]);
const FACE = [null, null, null, null];
const ACROSS = [0.5, 0.5, 0.5];
const PLACE = [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]];
const BACK = [[0.5, 0], [0, 0], [0, 0.5], [0.5, 0.5]];

/** The face of a box over four of its corners, w by h metres. */
function side(out, a, b, c, d, nx, ny, nz, w, h, look, tint, shadow) {
  FACE[0] = CORNERS[a];
  FACE[1] = CORNERS[b];
  FACE[2] = CORNERS[c];
  FACE[3] = CORNERS[d];
  ACROSS[0] = nx;
  ACROSS[1] = ny;
  ACROSS[2] = nz;
  PLACE[1][0] = PLACE[2][0] = w;
  PLACE[2][1] = PLACE[3][1] = h;
  solidPoly(out, FACE, ACROSS, PLACE, look, tint, shadow);
}

/** What covers a roof: `{ type, tint, p }`. */
export function covering(b, roof, roofColour) {
  const h = hash32(b.seed, 31);
  const pitchedType = ['industrial', 'grandstand'].includes(b.kind.name) || b.roof.name === 'sawtooth' || b.roof.name === 'shed';
  if (b.is.annex) {
    return h % 3 && roof.pitched ? { type: SOLID.TILE, tint: roofColour, p: 0 } : { type: SOLID.METAL, tint: [168, 166, 160], p: 0 };
  }
  if (roof.pitched) return pitchedType ? { type: SOLID.METAL, tint: [172, 176, 178], p: 1 } : { type: SOLID.TILE, tint: roofColour, p: 0 };
  if (b.kind.name === 'industrial') return { type: SOLID.METAL, tint: [178, 180, 180], p: 1 };
  const home = ['house', 'villa', 'terrace', 'townhouse'].includes(b.kind.name);
  if (home && h % 3) return { type: SOLID.PAVE, tint: PAVING[(h >>> 4) % PAVING.length], p: 0 };
  return { type: SOLID.GRAVEL, tint: GREYS[(h >>> 4) % GREYS.length], p: 0 };
}

const PLACED = new Float64Array(5);                 // x, y, z, u, v of the vertex in hand

/** The roof faces themselves. */
export function roofFaces(out, b, roof, cover) {
  const look = [cover.type, b.seed & 255, cover.p, 0];
  const tint = rgba(cover.tint);
  const { solid, shadow } = out;
  for (let i = 0; i < roof.faces.length; i++) {
    const f = roof.faces[i];
    const k = f.slope;
    const s = hypot(1, k);
    const normal = temp.three((-k * f.uz) / s, 1 / s, (k * f.ux) / s);
    const v = solid.n;                              // the vertices of a writer follow each other
    const w = shadow ? shadow.n : 0;
    for (let j = 0; j < f.points.length; j++) {
      const p = f.points[j];
      const along = (p[0] - f.ox) * f.ux + (p[2] - f.oz) * f.uz;
      const inward = (p[0] - f.ox) * f.uz - (p[2] - f.oz) * f.ux;
      PLACED[0] = p[0];
      PLACED[1] = p[1];
      PLACED[2] = p[2];
      PLACED[3] = along;
      PLACED[4] = inward * s;
      solid.put(PLACED, normal, look, tint);
      if (shadow) shadow.put(PLACED);
    }
    for (let j = 0; j < f.tris.length; j++) {
      const t = f.tris[j];
      solid.triangle(v + t[0], v + t[1], v + t[2]);
      if (shadow) shadow.triangle(w + t[0], w + t[1], w + t[2]);
    }
  }
}

/** Risers between the teeth of a sawtooth roof (glazed). */
export function sawtoothRisers(out, b, roof) {
  const { teeth } = roof;
  if (!teeth) return;
  const [ax, az] = teeth.axis;
  const rings = cornersOf(b.rings, temp);
  for (let j = 1; j < teeth.faces.length; j++) {
    const s = teeth.lo + j * teeth.w;
    const cuts = [];
    for (const ring of rings) ring.forEach((p, k) => {
      const q = ring[(k + 1) % ring.length];
      const dp = p[0] * ax + p[1] * az - s;
      const dq = q[0] * ax + q[1] * az - s;
      if (dp >= 0 !== dq >= 0) cuts.push(-(p[0] + ((q[0] - p[0]) * dp) / (dp - dq)) * az + (p[1] + ((q[1] - p[1]) * dp) / (dp - dq)) * ax);
    });
    cuts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const at = (c, y) => temp.three(ax * s - az * c, y, az * s + ax * c);
      const [c0, c1] = [cuts[k], cuts[k + 1]];
      const y1 = b.eave + roof.slope * teeth.w;
      solidPoly(out, four(at(c1, b.eave), at(c0, b.eave), at(c0, y1), at(c1, y1)), temp.three(ax, 0, az),
        patch(c1 - c0, y1 - b.eave), temp.four(SOLID.GLASS, b.seed & 255, 0, 0), rgba(WHITE));
    }
  }
}

const meets = (q, p) => (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) < 0.03 ? 1 : 0);
/** Does an end of a line meet no other? */
function open(lines, p) {
  let n = 0;
  for (let i = 0; i < lines.length; i++) n += meets(lines[i].a, p) + meets(lines[i].b, p);
  return n < 2;
}

/** Fascia and soffit along eaves and gable rakes; an end that meets no other eave is closed. */
export function eaves(out, b, roof) {
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const tint = rgba(WHITE);
  const { lines } = roof;
  for (let i = 0; i < lines.length; i++) {
    const { a, b: c, wall, rake, y } = lines[i];
    const lx = c[0] - a[0];
    const lz = c[1] - a[1];
    const l = hypot(lx, lz);
    if (l < 0.02) continue;
    const ux = lx / l;
    const uz = lz / l;
    const tops = rake ? roof.top(a, c) : straight(y, y);
    if (rake) {                                     // the outline of the roof itself, not clamped to the eave
      for (const p of tops) {
        const h = roofHeight(roof.faces, a[0] + ux * l * mid(p[0]) + uz * 0.02, a[1] + uz * l * mid(p[0]) - ux * 0.02);
        if (!Number.isNaN(h)) p[1] = h;
      }
    }
    for (let j = 0; j < 2; j++) {
      const p = j ? c : a;
      const w = wall[j];
      const s = j ? 1 : -1;
      const h = tops[j ? tops.length - 1 : 0][1];
      const d = hypot(p[0] - w[0], p[1] - w[1]);
      if (d < 0.03 || !open(lines, p)) continue;
      const end = four(temp.three(w[0], h - FASCIA, w[1]), temp.three(p[0], h - FASCIA, p[1]), temp.three(p[0], h + 0.02, p[1]), temp.three(w[0], rake ? h : b.eave, w[1]));
      // Outwards is along the eave, square to the end itself, which lies on the party line.
      let n = temp.three((p[1] - w[1]) / d, 0, -(p[0] - w[0]) / d);
      if ((n[0] * ux + n[2] * uz) * s < 0) n = temp.three(-n[0], 0, -n[2]);
      solidPoly(out, s > 0 ? turned(end) : end, n, patch(d, FASCIA), look, tint, false);
    }
    const ax = wall[0][0];
    const az = wall[0][1];
    const wx = wall[1][0] - ax;
    const wz = wall[1][1] - az;
    for (let k = 1; k < tops.length; k++) {
      const t0 = tops[k - 1][0];
      const y0 = tops[k - 1][1];
      const t1 = tops[k][0];
      const y1 = tops[k][1];
      const w = l * (t1 - t0);
      put(0, a[0] + lx * t0, y0 - FASCIA, a[1] + lz * t0);
      put(1, a[0] + lx * t1, y1 - FASCIA, a[1] + lz * t1);
      put(2, a[0] + lx * t1, y1 + 0.02, a[1] + lz * t1);
      put(3, a[0] + lx * t0, y0 + 0.02, a[1] + lz * t0);
      side(out, 0, 1, 2, 3, -uz, 0, ux, w, FASCIA, look, tint, false);
      const tilt = (y1 - y0) / w;
      const down = hypot(1, tilt);
      put(4, ax + wx * t0, y0 - FASCIA, az + wz * t0);
      put(5, ax + wx * t1, y1 - FASCIA, az + wz * t1);
      side(out, 4, 5, 1, 0, (ux * tilt) / down, -1 / down, (uz * tilt) / down, w, 0.4, look, tint, true);
    }
  }
}

function put(k, x, y, z) {
  const p = CORNERS[k];
  p[0] = x;
  p[1] = y;
  p[2] = z;
}

const mid = (t) => Math.min(0.998, Math.max(0.002, t));

/** Half-round tiles along ridges and hips, as a low tent. */
export function ridgeTiles(out, b, roof, tint) {
  const look = temp.four(SOLID.RIDGE, b.seed & 255, 0, 0);
  const colour = rgba(tint);
  for (let i = 0; i < roof.ridges.length; i++) {
    const p = roof.ridges[i][0];
    const q = roof.ridges[i][1];
    const lx = q[0] - p[0];
    const lz = q[2] - p[2];
    const l = hypot(lx, lz);
    const len = hypot(l, q[1] - p[1]);
    const nx = -lz / l;
    const nz = lx / l;
    for (let s = 1; s > -2; s -= 2) {
      const a = s > 0 ? p : q;
      const c = s > 0 ? q : p;
      put(0, c[0], c[1] + 0.08, c[2]);
      put(1, a[0], a[1] + 0.08, a[2]);
      put(2, a[0] + nx * s * 0.15, a[1] - 0.05, a[2] + nz * s * 0.15);
      put(3, c[0] + nx * s * 0.15, c[1] - 0.05, c[2] + nz * s * 0.15);
      solidPoly(out, four(CORNERS[0], CORNERS[1], CORNERS[2], CORNERS[3]), temp.three(nx * s * 0.6, 0.8, nz * s * 0.6), four(temp.two(len, 0.2), temp.two(0, 0.2), temp.two(0, 0), temp.two(len, 0)), look, colour, false);
    }
  }
}

/** Has the parapet of height h a coping of its own (`cornice`)? */
const coped = (b, h) => b.coping && h > 0.5;

/** Parapet of a flat roof: coping and inner face. `heights` per edge of `b.rings`. */
export function parapets(out, b, tintOf, rise, { inner = true } = NO_OPTIONS) {
  const rings = cornersOf(b.rings, temp);
  const heights = temp.list(rings.length);
  const widths = temp.list(rings.length);
  let any = false;
  for (let r = 0; r < rings.length; r++) {
    const n = rings[r].length;
    heights[r] = temp.list(n);
    widths[r] = temp.list(n);
    for (let k = 0; k < n; k++) {
      const h = heights[r][k] = rise(b.rings[r][k]);
      widths[r][k] = h > 0 ? COPING : 0;
      if (h > 0) any = true;
    }
  }
  if (!any) return;
  const small = shrinkRings(rings, widths, temp);
  const c = tintOf(b.seed);
  const bytes = wallBytes(b, temp.three(c[0] * 0.93, c[1] * 0.93, c[2] * 0.93), b.seed, null);
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  for (let r = 0; r < rings.length; r++) {
    const ring = b.rings[r];
    for (let k = 0; k < ring.length; k++) {
      const e = ring[k];
      const h = heights[r][k];
      if (!(h > 0)) continue;
      const y = b.eave + h;
      const m = (k + 1) % ring.length;
      const p = small ? small[r][k] : e.p;
      const q = small ? small[r][m] : e.q;
      if (small && !coped(b, h)) {
        solidPoly(out, four(temp.three(e.p[0], y, e.p[1]), temp.three(e.q[0], y, e.q[1]), temp.three(q[0], y, q[1]), temp.three(p[0], y, p[1])), UP,
          patch(e.l, COPING), look, rgba(WHITE), false);
      }
      if (inner) wallStrip(out, b, e, p, q, b.eave, straight(y, y), bytes, 0, true);
    }
  }
}
const NO_OPTIONS = {};
const UP = [0, 1, 0];

/** What closes the balconies of a building: 0 a wall, 1 glass, 2 dark bars, 3 light bars. The painted ones show the same. */
export function balconyKind(b) {
  if (b.style.name === 'azulejo') return 2;
  const h = hash32(b.seed, 41);
  const kind = [0, 1, 2, 0, 2][(h >>> 4) % 5];
  return kind === 2 && !((h >>> 10) % 2) ? 3 : kind;
}

const UNTIL = new Float64Array(256);                // by bay, 250 at most

/**
 * Slabs, rails and glass of the balconies of one panel. Where a slab would run into a building the tall window
 * gets a rail on the wall instead.
 * @param {(x: number, z: number) => number} [other] highest eave of another footprint at a point, or NaN
 */
export function balconyGeometry(out, b, w, other = () => NaN) {
  const h = hash32(b.seed, 41);
  const old = b.style.name === 'azulejo';
  const depth = old ? 0.42 : b.style.name === 'villa' ? 1.5 : 1.1 + 0.1 * (h % 4);
  const type = balconyKind(b);
  const kind = ['solid', 'glass', 'bars', 'bars'][type];
  const e = w.edge;
  const f = { x: w.p[0], z: w.p[1], ux: e.dx, uz: e.dz };
  const joined = !old && (h >>> 8) % 2 === 0;
  const wall = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const slab = rgba(WHITE);
  const paint = rgba((h >>> 9) % 3 ? WHITE : [214, 208, 196]);
  const bar = rgba(type === 2 ? [38, 42, 42] : [205, 205, 200]);
  const rings = cornersOf(b.rings, temp);
  const until = UNTIL.fill(-Infinity);                              // height up to which something is in the way
  for (let c = 0; c < w.n; c++) {
    if (!hasBalcony(w.balcony, c)) continue;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        const d = j ? depth + 0.05 : depth / 2;
        const a = w.start + c * w.bay + (i === 0 ? 0.1 : i === 1 ? w.bay / 2 : w.bay - 0.1);
        const x = f.x + f.ux * a + e.nx * d;
        const z = f.z + f.uz * a + e.nz * d;
        const eave = insideRings(rings, x, z) ? Infinity : other(x, z);
        if (eave > until[c]) until[c] = eave;
      }
    }
  }
  for (let k = Math.max(1, w.low); k < b.floors; k++) {
    const y = storeyFloor(b, k);
    const wanted = (c) => hasBalcony(w.balcony, c) && !(k === w.low && c === w.door);
    for (const [c] of columnRuns(w, false, (j) => wanted(j) && until[j] > y - 0.2)) {
      const half = Math.min(0.95, w.bay / 2 - 0.12);
      const at = w.start + (c + 0.5) * w.bay;
      rail(out, f, at - half, at + half, y + 0.04, 0.09, temp.four(SOLID.BARS, b.seed & 255, 100, old ? 1 : 0), bar);
    }
    for (const [c, count] of columnRuns(w, joined || w.balcony.period > 1, (j) => wanted(j) && !(until[j] > y - 0.2))) {
      const a0 = w.start + c * w.bay + 0.1;
      const a1 = w.start + (c + count) * w.bay - 0.1;
      if (kind === 'solid') {
        box(out, f, a0, a1, y - 0.16, y + 1.0, 0, depth, wall, paint, 'tk');
        box(out, f, a0 + 0.1, a1 - 0.1, y + 0.04, y + 0.05, 0, depth - 0.1, wall, slab, 'bfklr');
        // Inside of the parapet, and its top.
        const at = (a, yy, d) => temp.three(f.x + f.ux * a - f.uz * d, yy, f.z + f.uz * a + f.ux * d);
        const l = a1 - a0;
        solidPoly(out, four(at(a1, y, depth - 0.1), at(a0, y, depth - 0.1), at(a0, y + 1, depth - 0.1), at(a1, y + 1, depth - 0.1)),
          temp.three(f.uz, 0, -f.ux), patch(l, 1), wall, paint);
        solidPoly(out, four(at(a0, y + 1, depth), at(a1, y + 1, depth), at(a1, y + 1, depth - 0.1), at(a0, y + 1, depth - 0.1)),
          temp.three(0, 1, 0), patch(l, 0.1), wall, paint, false);
        for (let s = 1; s > -2; s -= 2) {
          const a = s > 0 ? a0 + 0.1 : a1 - 0.1;
          const ring = four(at(a, y, 0), at(a, y, depth), at(a, y + 1, depth), at(a, y + 1, 0));
          solidPoly(out, s > 0 ? turned(ring) : ring, temp.three(f.ux * s, 0, f.uz * s), patch(1, 1), wall, paint, false);
        }
        continue;
      }
      box(out, f, a0, a1, y - (old ? 0.12 : 0.16), y + 0.04, 0, depth, wall, slab, 'k');
      const look = temp.four(kind === 'bars' ? SOLID.BARS : SOLID.GLASS, b.seed & 255, 100, old ? 1 : 0);
      rail(out, f, a0 + 0.04, a1 - 0.04, y + 0.04, depth - 0.05, look, bar);
    }
  }
}

/** Upright rail on three sides of a slab, seen from both faces. */
function rail(out, f, a0, a1, y, depth, look, tint) {
  const from = (k, a, c) => {
    put(k, f.x + f.ux * a - f.uz * c, y, f.z + f.uz * a + f.ux * c);
    put(3 - k, f.x + f.ux * a - f.uz * c, y + 1, f.z + f.uz * a + f.ux * c);
  };
  from(0, a0, depth);
  from(1, a1, depth);
  bothFaces(out, -f.uz, f.ux, a1 - a0, 1, look, tint);
  from(0, a1, depth);
  from(1, a1, 0);
  bothFaces(out, f.ux, f.uz, depth, 1, look, tint);
  from(0, a0, 0);
  from(1, a0, depth);
  bothFaces(out, -f.ux, -f.uz, depth, 1, look, tint);
}

/** Moulded cornice of a flat-roofed old building, and the coping that sticks out over the wall. */
export function cornice(out, b, w, rise) {
  const old = b.style.cornice;
  const e = w.edge;
  const f = { x: w.p[0], z: w.p[1], ux: e.dx, uz: e.dz };
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  if (old) box(out, f, 0, w.l, b.eave - 0.24, b.eave + 0.02, 0, 0.16, look, rgba(WHITE), 'k');
  if (rise > 0.5 && b.coping) box(out, f, -0.05, w.l + 0.05, b.eave + rise - 0.02, b.eave + rise + LEDGE, -COPING - 0.02, 0.05, look, rgba(WHITE), '', false);
}

/** Fabric awnings over shop fronts, one per run of one to three bays. */
export function awnings(out, b, w) {
  const h = hash32(w.seed, 53);
  const e = w.edge;
  const f = { x: w.p[0], z: w.p[1], ux: e.dx, uz: e.dz };
  const top = b.floor0 + b.groundH - 0.72;
  for (let c = 0, j = 0; c < w.n; j++) {
    // Runs stop at the end of a shop: the house door has a porch of its own.
    const shop = shopAt(w, c);
    const count = shop ? Math.min(shop.c0 + shop.n - c, 1 + (hash32(h, j) % 3)) : 1;
    if (shop && hash32(h, j, 1) % 100 < 58) {
      const a0 = w.start + c * w.bay + 0.12;
      const a1 = w.start + (c + count) * w.bay - 0.12;
      const l = a1 - a0;
      const d = 1.25;
      const at = (a, y, o) => temp.three(f.x + f.ux * a - f.uz * o, y, f.z + f.uz * a + f.ux * o);
      const look = temp.four(SOLID.AWNING, b.seed & 255, (h >>> 5) % 2, 0);
      const tint = rgba(accent(accentOf(hash32(w.seed, j))));
      const s = hypot(d, 0.55);
      const n = temp.three((-f.uz * 0.55) / s, d / s, (f.ux * 0.55) / s);
      const sheet = four(at(a0, top - 0.55, d), at(a1, top - 0.55, d), at(a1, top, 0.02), at(a0, top, 0.02));
      const uv = patch(l, s);
      solidPoly(out, sheet, n, uv, look, tint);
      solidPoly(out, turned(sheet), temp.three(-n[0], -n[1], -n[2]), turned(uv), look, temp.four(tint[0] * 0.75, tint[1] * 0.75, tint[2] * 0.75, tint[3]));
      const lip = four(at(a0, top - 0.75, d), at(a1, top - 0.75, d), at(a1, top - 0.55, d), at(a0, top - 0.55, d));
      solidPoly(out, lip, temp.three(-f.uz, 0, f.ux), uv, look, tint, false);
      solidPoly(out, turned(lip), temp.three(f.uz, 0, -f.ux), turned(uv), look, tint, false);
    }
    c += count;
  }
}

/** Slab over the entrance of a block of flats, a tiled porch over the door of a house. Its steps: `steps`. */
export function porch(out, b, w) {
  if (w.door < 0) return;
  const e = w.edge;
  const f = { x: w.p[0], z: w.p[1], ux: e.dx, uz: e.dz };
  const a = w.start + (w.door + 0.5) * w.bay;
  const floor = storeyFloor(b, w.low);
  const y = floor + Math.min(2.35, (w.low ? b.floorH : b.groundH) - 0.3) + 0.14;
  const half = b.floors > 2 ? 1.3 : 0.85;
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  if (b.floors > 2 || hash32(b.seed, 61) % 3 === 0) box(out, f, a - half, a + half, y, y + 0.12, 0, b.floors > 2 ? 1.4 : 0.75, look, rgba(WHITE), 'k');
}

/**
 * A step or a short flight before every door of a panel, house and shops, where the ground lies below the threshold.
 * `full`: treads; else one block with a landing and a slope, for the lowest tier.
 */
export function steps(out, b, w, full) {
  const f = { x: w.p[0], z: w.p[1], ux: w.edge.dx, uz: w.edge.dz };
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const tint = temp.four(196, 190, 178, 255);
  const flight = (col, half, floor, ground) => {
    const drop = floor - ground;
    if (drop <= 0.12) return;
    const a = w.start + (col + 0.5) * w.bay;
    const [a0, a1] = [a - half, a + half];
    const count = Math.min(12, Math.ceil(drop / 0.18));
    if (full) {
      for (let s = 0; s < count; s++) {
        const top = floor - s * (drop / count);
        box(out, f, a0, a1, ground - 0.4, top, s ? 0.5 + (s - 1) * 0.3 : 0, 0.5 + s * 0.3, look, tint, 'kb', false);
      }
      return;
    }
    const foot = ground - 0.4;                      // the slope runs on below the ground, as that may fall away
    const c1 = 0.5 + count * 0.3;
    const at = (s, y, c) => temp.three(f.x + f.ux * s - f.uz * c, y, f.z + f.uz * s + f.ux * c);
    const c2 = 0.5 + (c1 - 0.5) * (floor - foot) / drop;
    const l = Math.hypot(c2 - 0.5, floor - foot);
    const [rise, run] = [(c2 - 0.5) / l, (floor - foot) / l];
    const face = (corners, normal, uv) => solidPoly(out, corners, normal, uv, look, tint, false);
    face(four(at(a0, floor, 0.5), at(a1, floor, 0.5), at(a1, floor, 0), at(a0, floor, 0)), temp.three(0, 1, 0), patch(2 * half, 0.5));
    face(four(at(a0, foot, c2), at(a1, foot, c2), at(a1, floor, 0.5), at(a0, floor, 0.5)), temp.three(-f.uz * run, rise, f.ux * run), patch(2 * half, l));
    const side = [[0, foot], [c2, foot], [0.5, floor], [0, floor]];
    face(side.map(([c, y]) => at(a1, y, c)).reverse(), temp.three(f.ux, 0, f.uz), side.map(([c, y]) => [c, y - foot]).reverse());
    face(side.map(([c, y]) => at(a0, y, c)), temp.three(-f.ux, 0, -f.uz), side.map(([c, y]) => [c, y - foot]));
  };
  if (w.door >= 0) flight(w.door, b.floors > 2 ? 1.3 : 0.85, storeyFloor(b, w.low), w.doorGround);
  for (const s of w.shops || []) flight(s.door, Math.min(0.95, w.bay / 2), b.floor0, s.ground);
}

/** Roller doors of a warehouse, on its front. */
export function loadingDoors(out, b, w) {
  const h = Math.min(4.2, b.eave - b.floor0 - 0.8);
  const ground = Math.max(w.ground0, w.ground1);
  if (w.l < 7 || h < 2.4 || ground > b.floor0 + 0.8) return;
  const f = { x: w.p[0], z: w.p[1], ux: w.edge.dx, uz: w.edge.dz };
  const n = Math.min(5, Math.floor(w.l / 9) || 1);
  const step = w.l / n;
  const colour = rgba(accent(accentOf(b.seed)).map((c) => c * 0.5 + 95));
  for (let k = 0; k < n; k++) {
    const a = (k + 0.5) * step;
    const y = Math.min(w.ground0, w.ground1) - 0.2;
    box(out, f, a - 2, a + 2, y, b.floor0 + h, 0, 0.07, temp.four(SOLID.METAL, b.seed & 255, 0, 0), colour, 'kb', false);
    box(out, f, a - 2.2, a + 2.2, b.floor0 + h, b.floor0 + h + 0.35, 0, 0.35, temp.four(SOLID.PLAIN, b.seed & 255, 0, 0), temp.four(120, 122, 122, 255), 'k', false);
  }
}

const AREAS = [];

/** Chimneys on pitched homes. */
export function chimneys(out, b, roof, tint, simple) {
  if (!roof.pitched || b.is.annex || !['house', 'villa', 'terrace', 'townhouse', 'farm'].includes(b.kind.name)) return;
  const h = hash32(b.seed, 71);
  if (h % 100 > 82) return;
  const from = temp.top;
  for (let i = 0; i < roof.faces.length; i++) {     // the largest first, equals in order
    const f = roof.faces[i];
    if (f.points.length < 3 || !f.tris.length) continue;
    const a = area(f);
    let j = temp.top - from;
    temp.push(f);
    if (j === AREAS.length) AREAS.push(0.5);
    for (; j && AREAS[j - 1] < a; j--) {
      AREAS[j] = AREAS[j - 1];
      temp.stack[from + j] = temp.stack[from + j - 1];
    }
    AREAS[j] = a;
    temp.stack[from + j] = f;
  }
  const faces = temp.since(from);
  const count = b.kind.name === 'villa' && faces.length > 3 ? 2 : 1;
  for (let j = 0; j < count; j++) {
    const f = faces[(j + (h >>> 7)) % Math.min(faces.length, 2)];
    if (!f || area(f) < 6) continue;
    const c = centre(f, temp.three(0, 0, 0));
    let high = f.points[0];
    for (let k = 1; k < f.points.length; k++) if (f.points[k][1] > high[1]) high = f.points[k];
    const x = c[0] + (high[0] - c[0]) * 0.3;
    const z = c[2] + (high[2] - c[2]) * 0.3;
    const y = roofHeight(roof.faces, x, z);
    if (Number.isNaN(y)) continue;
    const frame = { x, z, ux: f.ux, uz: f.uz };
    const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
    const top = Math.max(y + 0.95, Math.min(b.eave + roof.rise + 0.45, y + 1.7));
    const [a, d] = [0.45, 0.28];
    box(out, frame, -a, a, y - 0.35, top, -d, d, look, rgba(tint), simple ? 'b' : 'bt');
    if (simple) continue;
    box(out, frame, -a, a, top, top + 0.2, -d + 0.14, d - 0.14, look, temp.four(70, 62, 56, 255), 'tb', false);
    box(out, frame, -a - 0.08, a + 0.08, top + 0.2, top + 0.29, -d - 0.08, d + 0.08, look, temp.four(170, 92, 66, 255), '', false);
  }
}

function area(f) {
  let a = 0;
  for (let i = 0; i < f.tris.length; i++) {
    const t = f.tris[i];
    const p = f.points[t[0]];
    const q = f.points[t[1]];
    const r = f.points[t[2]];
    a += Math.abs((q[0] - p[0]) * (r[2] - p[2]) - (r[0] - p[0]) * (q[2] - p[2])) / 2;
  }
  return a;
}

/** Solar panels on the slope of a home that looks south. */
export function solar(out, b, roof) {
  if (!roof.pitched || b.is.annex || b.roof.name === 'shed' || hash32(b.seed, 83) % 100 > 16) return;
  let best = null;
  for (const f of roof.faces) {
    const south = f.ux;                             // z part of the down-slope normal
    if (south > 0.45 && area(f) > 18 && (!best || area(f) > area(best))) best = f;
  }
  if (!best) return;
  const f = best;
  const s = Math.hypot(1, f.slope);
  const c = centre(f);
  const at = (a, d) => {
    const x = c[0] + f.ux * a + f.uz * d;
    const z = c[2] + f.uz * a - f.ux * d;
    return [x, planeAt(f, x, z) + 0.12, z];
  };
  for (let n = 4; n >= 2; n--) {
    const corners = [[-n / 2, -0.75], [n / 2, -0.75], [n / 2, 0.75], [-n / 2, 0.75]];
    if (corners.some(([a, d]) => {
      const p = at(a * 1.15, d * 1.2);
      const h = roofHeight([f], p[0], p[2]);
      return Number.isNaN(h);
    })) continue;
    solidPoly(out, corners.map(([a, d]) => at(a, d)), temp.three((-f.slope * f.uz) / s, 1 / s, (f.slope * f.ux) / s),
      patch(n, 1.65), temp.four(SOLID.SOLAR, b.seed & 255, 0, 0), rgba(WHITE), false);
    return;
  }
}

/** Stair heads, tanks and machines on the flat roofs of larger buildings. */
export function clutter(out, b, tint) {
  if (b.is.annex || b.kind.name === 'canopy') return;
  const rings = cornersOf(b.rings, temp);
  const r = minAreaRect(rings[0], temp);
  const size = 4 * r.hl * r.hw;
  if (size < 60) return;
  const big = ['apartments', 'commercial', 'hotel', 'civic', 'industrial'].includes(b.kind.name);
  const frame = (x, z) => ({ x, z, ux: r.ux, uz: r.uz });
  const used = [];
  const place = (radius) => {
    for (let n = 0; n < 9; n++) {
      const a = (b.rnd() * 2 - 1) * (r.hl - radius);
      const c = (b.rnd() * 2 - 1) * (r.hw - radius);
      const x = r.cx + a * r.ux - c * r.uz;
      const z = r.cz + a * r.uz + c * r.ux;
      if (r.hw < radius || !insideRings(rings, x, z, radius)) continue;
      if (used.some((u) => hypot(u[0] - x, u[1] - z) < u[2] + radius)) continue;
      used.push([x, z, radius]);
      return [x, z];
    }
    return null;
  };
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const y = b.eave;
  if (big && b.floors > 2) {
    const p = place(2.6);
    if (p) {
      const f = frame(...p);
      box(out, f, -2.1, 2.1, y, y + 2.5, -1.5, 1.5, look, rgba(tint), 'tb');
      box(out, f, -2.25, 2.25, y + 2.5, y + 2.66, -1.65, 1.65, look, temp.four(188, 184, 176, 255), 'b', false);
      box(out, f, -1.9, -1.0, y, y + 2.05, 1.5, 1.53, look, temp.four(96, 100, 104, 255), 'kblrt', false);
    }
  }
  const machines = big ? Math.min(6, 1 + Math.floor(size / 160)) : 0;
  for (let k = 0; k < machines; k++) {
    const p = place(0.9);
    if (!p) continue;
    const metal = temp.four(SOLID.METAL, b.seed & 255, 0, 0);
    if (b.rnd() < 0.35) tank(out, p[0], p[1], y, 0.6 + 0.25 * b.rnd(), 1.5, look, temp.four(206, 208, 206, 255));
    else box(out, frame(...p), -0.6, 0.6, y + 0.12, y + 0.95, -0.4, 0.4, metal, temp.four(196, 198, 196, 255), '', false);
  }
  if (!big && b.rnd() < 0.2) {                      // a lift head or a pergola-high store on a villa terrace
    const p = place(1.6);
    if (p) box(out, frame(...p), -1.3, 1.3, y, y + 2.3, -1, 1, look, rgba(tint), 'b');
  }
}

function tank(out, x, z, y, radius, height, look, tint) {
  const n = 8;
  const at = (k, h) => temp.three(x + radius * Math.cos((-2 * Math.PI * k) / n), y + h, z + radius * Math.sin((-2 * Math.PI * k) / n));
  for (let k = 0; k < n; k++) {
    const a = (-2 * Math.PI * (k + 0.5)) / n;
    solidPoly(out, four(at(k, 0.3), at(k + 1, 0.3), at(k + 1, height), at(k, height)), temp.three(Math.cos(a), 0, Math.sin(a)),
      patch(0.5, 1), look, tint, false);
  }
  solidPoly(out, Array.from({ length: n }, (_, k) => at(k, height)), temp.three(0, 1, 0), Array.from({ length: n }, () => [0, 0]), look, tint, false);
}

/** Canopy: a slab with an underside, on posts that reach the ground. */
export function canopy(out, b, ground, { posts = true } = {}) {
  const rings = cornersOf(b.rings, temp);
  const flat = rings.flat();
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const top = temp.four(SOLID.GRAVEL, b.seed & 255, 0, 0);
  const light = temp.four(214, 214, 210, 255);
  for (const t of triangulate(rings, temp)) {
    const c = t.map((k) => flat[k]);
    const uv = [[0, 0], [1, 0], [1, 1]];
    solidPoly(out, c.map((p) => temp.three(p[0], b.eave + SLAB, p[1])), temp.three(0, 1, 0), uv, top, temp.four(186, 184, 178, 255));
    solidPoly(out, c.slice().reverse().map((p) => temp.three(p[0], b.eave, p[1])), temp.three(0, -1, 0), uv, look, light);
  }
  for (const ring of b.rings) {
    for (const e of ring) {
      solidPoly(out, [temp.three(e.p[0], b.eave, e.p[1]), temp.three(e.q[0], b.eave, e.q[1]), temp.three(e.q[0], b.eave + SLAB, e.q[1]), temp.three(e.p[0], b.eave + SLAB, e.p[1])],
        temp.three(e.nx, 0, e.nz), patch(e.l, SLAB), look, temp.four(228, 228, 224, 255));
    }
  }
  if (!posts) return;
  for (const e of b.rings[0]) {
    const n = Math.max(1, Math.round(e.l / 6));
    for (let k = 0; k < n; k++) {
      const a = Math.min(e.l * 0.5, 0.35) + (k * e.l) / n;
      const x = e.p[0] + e.dx * a - e.nx * 0.35;
      const z = e.p[1] + e.dz * a - e.nz * 0.35;
      if (!insideRings(rings, x, z, 0.1)) continue;
      box(out, { x, z, ux: e.dx, uz: e.dz }, -0.1, 0.1, ground(x, z) - 0.3, b.eave, -0.1, 0.1, look, temp.four(150, 152, 152, 255), 'tb');
    }
  }
}

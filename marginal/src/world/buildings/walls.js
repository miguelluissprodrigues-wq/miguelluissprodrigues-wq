/**
 * Walls: one flat quad per panel with the bytes the façade shader needs, a strip up to the roof
 * line where the roof rises above the eave, parapets. Party edges get a blank wall above the
 * neighbour's eave only. No three.
 */
import { hypot, sort, temp } from '../data/arena.js';
import { hash32 } from '../data/hashes.js';
import { WALL } from './shaders.js';
import { accentOf } from './palette.js';
import { wallBottom } from './footprint.js';
import { shopByte } from './openings.js';
import { straight } from './roofs.js';

const cm = 0.02;
const OVERLAP = 0.015;                              // metres a wall runs on into the neighbour's, against pinholes

/** The byte columns of a wall panel. `panel` null: a blank wall. `extra`: trade of its shops + 64 × kind of its balconies. It lives in `temp`. The last byte of `more`: `shopByte` with the bit SHOP, else 1 + bay of the garage. */
export function wallBytes(b, tint, seed, panel, bits = 0, extra = 0) {
  const styleByte = b.styleId + 16 * b.palette;
  const n = panel ? panel.n : 0;
  const bal = panel && panel.balcony;
  const o = temp.of(BYTES);
  o.bay = temp.four(n, panel ? Math.round(panel.bay * 20) : 60, Math.min(b.floors, 255), Math.min(255, Math.round(b.floorH * 20)));
  o.look = temp.four(styleByte, seed & 255, bits | (n ? 0 : WALL.BLANK), panel && panel.door >= 0 ? panel.door : 255);
  o.more = temp.four(
    Math.min(255, Math.round(b.groundH * 20)), bal ? (bal.period << 4) | (bal.phase << 2) | bal.run : 0,
    accentOf(seed) + 16 * Math.min(15, panel ? panel.low : 0), !panel ? 0 : bits & WALL.SHOP ? shopByte(panel) : panel.garage + 1,
  );
  o.tint = temp.four(tint[0], tint[1], tint[2], extra);
  return o;
}
const BYTES = sort(() => ({ bay: null, look: null, more: null, tint: null }));

/**
 * A wall between two points: `low` to the profile `[t, y]…`; `u0` is the wall coordinate of p.
 * @param {object} out `{ wall, shadow }` writers
 */
export function wallStrip(out, b, e, p, q, low, tops, bytes, u0, flip = false) {
  const lx = q[0] - p[0];
  const lz = q[1] - p[1];
  STRIP.wall = out.wall;
  STRIP.shadow = out.shadow;
  STRIP.x = p[0];
  STRIP.z = p[1];
  STRIP.lx = lx;
  STRIP.lz = lz;
  STRIP.l = hypot(lx, lz);
  STRIP.eave = b.eave;
  STRIP.u0 = u0;
  STRIP.bytes = bytes;
  NORMAL[0] = flip ? -e.nx : e.nx;
  NORMAL[2] = flip ? -e.nz : e.nz;
  let body = Infinity;
  for (let k = 0; k < tops.length; k++) if (tops[k][1] < body) body = tops[k][1];
  if (body > low + cm) {
    const v = STRIP.wall.n;
    const s = STRIP.shadow ? STRIP.shadow.n : 0;
    wallPoint(0, low);
    wallPoint(1, low);
    wallPoint(1, body);
    wallPoint(0, body);
    wallFan(v, s, 4, flip);
  }
  const from = Math.max(low, body);
  for (let k = 1; k < tops.length; k++) {
    const t0 = tops[k - 1][0];
    const t1 = tops[k][0];
    if (t1 - t0 < 1e-6) continue;
    const a = Math.max(tops[k - 1][1], from);
    const c = Math.max(tops[k][1], from);
    if (a - from < cm && c - from < cm) continue;
    const v = STRIP.wall.n;
    const s = STRIP.shadow ? STRIP.shadow.n : 0;
    let n = 2;
    wallPoint(t0, from);
    wallPoint(t1, from);
    if (c - from > 1e-3) { wallPoint(t1, c); n++; }
    if (a - from > 1e-3) { wallPoint(t0, a); n++; }
    wallFan(v, s, n, flip);
  }
}

/** The strip in hand. Nothing of it outlives a call of `wallStrip`. */
const STRIP = { wall: null, shadow: null, x: 0.5, z: 0.5, lx: 0.5, lz: 0.5, l: 0.5, eave: 0.5, u0: 0.5, bytes: null };
const NORMAL = [0.5, 0, 0.5];
const POINT = new Float64Array(5);

function wallPoint(t, y) {
  const x = STRIP.x + STRIP.lx * t;
  const z = STRIP.z + STRIP.lz * t;
  const { bytes } = STRIP;
  POINT[0] = x;
  POINT[1] = y;
  POINT[2] = z;
  POINT[3] = STRIP.u0 + STRIP.l * t;
  POINT[4] = STRIP.eave - y;
  STRIP.wall.put(POINT, NORMAL, bytes.look, bytes.tint, bytes.bay, bytes.more);
  if (STRIP.shadow) STRIP.shadow.put(POINT);
}

/** Triangles of a convex polygon of n corners, the first of them vertex v of the wall and s of the shadow. */
function wallFan(v, s, n, flip) {
  for (let k = 2; k < n; k++) {
    const c = flip ? k : k - 1;
    const d = flip ? k - 1 : k;
    STRIP.wall.triangle(v, v + c, v + d);
    if (STRIP.shadow) STRIP.shadow.triangle(s, s + c, s + d);
  }
}

/** Part of a profile between t0 and t1, stretched to 0…1; it lives in `temp`. */
export function cutProfile(tops, t0, t1) {
  if (t0 <= 0 && t1 >= 1) return tops;
  const from = temp.top;
  temp.push(temp.two(0, heightOn(tops, t0)));
  for (let k = 0; k < tops.length; k++) {
    const t = tops[k][0];
    if (t > t0 + 1e-6 && t < t1 - 1e-6) temp.push(temp.two((t - t0) / (t1 - t0), tops[k][1]));
  }
  temp.push(temp.two(1, heightOn(tops, t1)));
  return temp.since(from);
}

function heightOn(tops, t) {
  for (let k = 1; k < tops.length; k++) {
    const a = tops[k - 1][0];
    const c = tops[k][0];
    if (t <= c && c > a) return tops[k - 1][1] + ((tops[k][1] - tops[k - 1][1]) * (t - a)) / (c - a);
  }
  return tops[tops.length - 1][1];
}

/**
 * All walls of a building.
 * @param {object} out writers
 * @param {object} b building
 * @param {object} roof from `buildRoof`
 * @param {object[]} panels from `wallPanels`
 * @param {object} o `tintOf(seed)` wall colour, `rise(edge)` parapet height, `geometry` balconies are built,
 *   `shops` set of panels with shop fronts, `balconies` their kind (`balconyKind`)
 */
export function buildWalls(out, b, roof, panels, { tintOf, rise, geometry, shops, balconies = 0 }) {
  const shut = b.kind.name !== 'apartments' && hash32(b.seed, 23) % 12 === 0;      // a closed-up summer house
  let ring = null;
  for (const w of panels) {
    const e = w.edge;
    let bits = 0;
    if (shops.has(w)) bits |= WALL.SHOP;
    if (geometry) bits |= WALL.GEOMETRY;
    if (shut) bits |= WALL.CLOSED;
    if (roof.pitched && roof.lines.length) bits |= WALL.NOCROWN;
    if (b.is.dado) bits |= WALL.DADO;
    const bytes = wallBytes(b, tintOf(w.seed), w.seed, w.n ? w : null, bits, (b.trade || 0) + 64 * balconies);
    const index = Math.round((((w.p[0] - e.p[0]) * e.dx + (w.p[1] - e.p[1]) * e.dz) / e.l) * w.parts);
    const up = rise(e);
    const tops = up ? straight(b.eave + up, b.eave + up) : cutProfile(roof.top(e.p, e.q), index / w.parts, (index + 1) / w.parts);
    if (!ring || !ring.includes(e)) ring = ringWith(b.rings, e);      // the panels follow the rings
    const k = ring.indexOf(e);
    const o0 = index === 0 && ring[(k + ring.length - 1) % ring.length].party ? OVERLAP : 0;
    const o1 = index === w.parts - 1 && ring[(k + 1) % ring.length].party ? OVERLAP : 0;
    const p = o0 ? temp.two(w.p[0] - e.dx * o0, w.p[1] - e.dz * o0) : w.p;
    const q = o1 ? temp.two(w.q[0] + e.dx * o1, w.q[1] + e.dz * o1) : w.q;
    wallStrip(out, b, e, p, q, wallBottom(b, e), tops, bytes, -w.start - o0);
  }
  const plain = wallBytes(b, tintOf(b.seed), b.seed, null);
  for (const ring of b.rings) {
    for (const e of ring) {
      if (!e.party) continue;
      const low = wallBottom(b, e);
      const up = rise(e);
      const tops = up ? straight(b.eave + up, b.eave + up) : roof.top(e.p, e.q);
      let high = -Infinity;
      for (let k = 0; k < tops.length; k++) if (tops[k][1] > high) high = tops[k][1];
      if (high < low + cm) continue;
      wallStrip(out, b, e, e.p, e.q, low, tops, plain, 0);
    }
  }
}

const ringWith = (rings, e) => {
  for (let r = 0; r < rings.length; r++) if (rings[r].includes(e)) return rings[r];
  return null;
};

/** Runs of the columns of a panel that `has(c)` accepts: `[first column, count]`, in `temp`. */
export function columnRuns(w, joined, has) {
  const from = temp.top;
  let last = null;
  for (let c = 0; c < w.n; c++) {
    if (!has(c)) continue;
    if (last && last[0] + last[1] === c && joined) last[1]++;
    else temp.push(last = temp.two(c, 1));
  }
  return temp.since(from);
}

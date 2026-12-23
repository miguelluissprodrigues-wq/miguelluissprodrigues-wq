/**
 * Walls: one flat quad per panel with the bytes the façade shader needs, a strip up to the roof
 * line where the roof rises above the eave, parapets. Party edges get a blank wall above the
 * neighbour's eave only. No three.
 */
import { hash32 } from '../../core/hash.js';
import { WALL } from './shaders.js';
import { accentOf } from './palette.js';
import { wallBottom } from './footprint.js';
import { shopByte } from './openings.js';

const cm = 0.02;
const OVERLAP = 0.015;                              // metres a wall runs on into the neighbour's, against pinholes

/** The byte columns of a wall panel. `panel` null: a blank wall. `extra`: trade of its shops + 64 × kind of its balconies. The last byte of `more`: `shopByte` with the bit SHOP, else 1 + bay of the garage. */
export function wallBytes(b, tint, seed, panel, bits = 0, extra = 0) {
  const styleByte = b.styleId + 16 * b.palette;
  const n = panel ? panel.n : 0;
  const bal = panel && panel.balcony;
  return {
    bay: [n, panel ? Math.round(panel.bay * 20) : 60, Math.min(b.floors, 255), Math.min(255, Math.round(b.floorH * 20))],
    look: [styleByte, seed & 255, bits | (n ? 0 : WALL.BLANK), panel && panel.door >= 0 ? panel.door : 255],
    more: [
      Math.min(255, Math.round(b.groundH * 20)), bal ? (bal.period << 4) | (bal.phase << 2) | bal.run : 0,
      accentOf(seed) + 16 * Math.min(15, panel ? panel.low : 0), !panel ? 0 : bits & WALL.SHOP ? shopByte(panel) : panel.garage + 1,
    ],
    tint: [tint[0], tint[1], tint[2], extra],
  };
}

/**
 * A wall between two points: `low` to the profile `[t, y]…`; `u0` is the wall coordinate of p.
 * @param {object} out `{ wall, shadow }` writers
 */
export function wallStrip(out, b, e, p, q, low, tops, bytes, u0, flip = false) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const normal = flip ? [-e.nx, 0, -e.nz] : [e.nx, 0, e.nz];
  const at = (t, y) => {
    const x = p[0] + (q[0] - p[0]) * t;
    const z = p[1] + (q[1] - p[1]) * t;
    return [
      out.wall.vertex(x, y, z, normal, u0 + l * t, b.eave - y, bytes.look, bytes.tint, bytes.bay, bytes.more),
      out.shadow ? out.shadow.vertex(x, y, z) : 0,
    ];
  };
  const poly = (corners) => {
    const v = corners.map(([t, y]) => at(t, y));
    for (let k = 2; k < v.length; k++) {
      const [a, c, d] = flip ? [0, k, k - 1] : [0, k - 1, k];
      out.wall.triangle(v[a][0], v[c][0], v[d][0]);
      if (out.shadow) out.shadow.triangle(v[a][1], v[c][1], v[d][1]);
    }
  };
  const body = Math.min(...tops.map(([, y]) => y));
  if (body > low + cm) poly([[0, low], [1, low], [1, body], [0, body]]);
  const from = Math.max(low, body);
  for (let k = 1; k < tops.length; k++) {
    const [t0, y0] = tops[k - 1];
    const [t1, y1] = tops[k];
    if (t1 - t0 < 1e-6) continue;
    const a = Math.max(y0, from);
    const c = Math.max(y1, from);
    if (a - from < cm && c - from < cm) continue;
    const corners = [[t0, from], [t1, from]];
    if (c - from > 1e-3) corners.push([t1, c]);
    if (a - from > 1e-3) corners.push([t0, a]);
    poly(corners);
  }
}

/** Part of a profile between t0 and t1, stretched to 0…1. */
export function cutProfile(tops, t0, t1) {
  if (t0 <= 0 && t1 >= 1) return tops;
  const y = (t) => {
    for (let k = 1; k < tops.length; k++) {
      const [a, ya] = tops[k - 1];
      const [c, yc] = tops[k];
      if (t <= c && c > a) return ya + ((yc - ya) * (t - a)) / (c - a);
    }
    return tops[tops.length - 1][1];
  };
  const inner = tops.filter(([t]) => t > t0 + 1e-6 && t < t1 - 1e-6).map(([t, v]) => [(t - t0) / (t1 - t0), v]);
  return [[0, y(t0)], ...inner, [1, y(t1)]];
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
    const tops = up ? [[0, b.eave + up], [1, b.eave + up]] : cutProfile(roof.top(e.p, e.q), index / w.parts, (index + 1) / w.parts);
    const ring = b.rings.find((r) => r.includes(e));
    const k = ring.indexOf(e);
    const o0 = index === 0 && ring[(k + ring.length - 1) % ring.length].party ? OVERLAP : 0;
    const o1 = index === w.parts - 1 && ring[(k + 1) % ring.length].party ? OVERLAP : 0;
    const p = o0 ? [w.p[0] - e.dx * o0, w.p[1] - e.dz * o0] : w.p;
    const q = o1 ? [w.q[0] + e.dx * o1, w.q[1] + e.dz * o1] : w.q;
    wallStrip(out, b, e, p, q, wallBottom(b, e), tops, bytes, -w.start - o0);
  }
  const plain = wallBytes(b, tintOf(b.seed), b.seed, null);
  for (const ring of b.rings) {
    for (const e of ring) {
      if (!e.party) continue;
      const low = wallBottom(b, e);
      const up = rise(e);
      const tops = up ? [[0, b.eave + up], [1, b.eave + up]] : roof.top(e.p, e.q);
      if (tops.every(([, y]) => y < low + cm)) continue;
      wallStrip(out, b, e, e.p, e.q, low, tops, plain, 0);
    }
  }
}

/** Runs of the columns of a panel that `has(c)` accepts: `[first column, count]`. */
export function columnRuns(w, joined, has) {
  const runs = [];
  for (let c = 0; c < w.n; c++) {
    if (!has(c)) continue;
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1] === c && joined) last[1]++;
    else runs.push([c, 1]);
  }
  return runs;
}

/**
 * Building shells for `debugworld`: footprints extruded from base to eave with holes, and a
 * roof by type. The roof is a height function over the footprint's minimum-area rectangle
 * (long axis = ridge direction), trimmed to the footprint, so L-shapes and courtyards stay
 * closed; walls rise to meet it (gables). Party edges get a wall only above the
 * neighbour's eave. No DOM, runs in Node.
 */
import { Vector2 } from 'three';
import { blend, rgb, shade, trianglesUp } from './writer.js';

const SINK = 0.6;                                   // walls start this far below the base
const MAX_RISE = 4.5;                               // a wide building gets a lower pitch instead
const SLAB = 0.3;                                   // canopy thickness

/**
 * Minimum-area rectangle around points.
 * @param {ArrayLike<number>} xz x, z pairs
 * @returns {{ cx, cz, ux, uz, hl, hw }} centre, unit long axis, half length ≥ half width
 */
export function minAreaRect(xz) {
  const hull = convexHull(xz);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const ux = (b[0] - a[0]) / l;
    const uz = (b[1] - a[1]) / l;
    let a0 = Infinity;
    let a1 = -Infinity;
    let b0 = Infinity;
    let b1 = -Infinity;
    for (const [x, z] of hull) {
      const s = x * ux + z * uz;
      const t = -x * uz + z * ux;
      a0 = Math.min(a0, s);
      a1 = Math.max(a1, s);
      b0 = Math.min(b0, t);
      b1 = Math.max(b1, t);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area - 1e-6) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  const { ux, uz, a0, a1, b0, b1 } = best;
  const s = (a0 + a1) / 2;
  const t = (b0 + b1) / 2;
  const r = { cx: s * ux - t * uz, cz: s * uz + t * ux, ux, uz, hl: (a1 - a0) / 2, hw: (b1 - b0) / 2 };
  if (r.hw > r.hl) [r.ux, r.uz, r.hl, r.hw] = [-r.uz, r.ux, r.hw, r.hl];
  return r;
}

function convexHull(xz) {
  const pts = [];
  for (let i = 0; i < xz.length; i += 2) pts.push([xz[i], xz[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.reverse())];
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/**
 * Roof over a rectangle: plane faces, each valid where all its `half` planes
 * `[na, nb, c]`: `na·a + nb·b + c ≥ 0` hold; height above the eave `h0 + ha·a + hb·b`.
 * `a` runs along the long axis, `b` across it, both from the centre.
 */
export function roofFaces(name, pitchDeg, { hl, hw }) {
  const k = Math.min(Math.tan((pitchDeg * Math.PI) / 180), MAX_RISE / (name === 'shed' ? 2 * hw : hw));
  const lowest = (planes) => planes.map((h, i) => ({
    h, half: planes.filter((_, j) => j !== i).map((o) => [o[1] - h[1], o[2] - h[2], o[0] - h[0]]),
  }));
  const sides = [[k * hw, 0, -k], [k * hw, 0, k]];
  if (!(k > 0)) return [{ h: [0, 0, 0], half: [] }];
  switch (name) {
    case 'hip': return lowest([...sides, [k * hl, -k, 0], [k * hl, k, 0]]);
    case 'gable': return lowest(sides);
    case 'pyramid': return lowest([...sides, [k * hw, (-k * hw) / hl, 0], [k * hw, (k * hw) / hl, 0]]);
    case 'shed': return [{ h: [k * hw, 0, k], half: [] }];
    case 'sawtooth': {
      const n = Math.max(1, Math.round((2 * hl) / 8));
      const w = hl / n;                             // half a tooth
      const faces = [];
      for (let i = 0; i < 2 * n; i++) {
        const a0 = -hl + i * w;
        const half = [];
        if (i > 0) half.push([1, 0, -a0]);
        if (i < 2 * n - 1) half.push([-1, 0, a0 + w]);
        faces.push({ h: i % 2 ? [k * (a0 + w), -k, 0] : [-k * a0, k, 0], half });
      }
      return faces;
    }
    default: return [{ h: [0, 0, 0], half: [] }];
  }
}

/** Height of a roof above the eave at rectangle coordinates (a, b). */
export function roofHeight(faces, a, b) {
  let best = -Infinity;
  let height = 0;
  for (const f of faces) {
    let slack = Infinity;
    for (const [na, nb, c] of f.half) slack = Math.min(slack, na * a + nb * b + c);
    if (slack > best) {
      best = slack;
      height = f.h[0] + f.h[1] * a + f.h[2] * b;
    }
  }
  return height;
}

/** Part of a convex polygon (`[a, b]` points) on the positive side of `[na, nb, c]`. */
function clip(points, [na, nb, c]) {
  const out = [];
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const p = points[j];
    const q = points[i];
    const dp = na * p[0] + nb * p[1] + c;
    const dq = na * q[0] + nb * q[1] + c;
    if ((dp >= 0) !== (dq >= 0)) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
    if (dq >= 0) out.push(q);
  }
  return out;
}

/** Records of one tile by mass id, for the neighbour lookup at party walls. */
export function massIndex(bld) {
  const map = new Map();
  for (let i = 0; i < bld.count; i++) {
    const list = map.get(bld.mass[i]);
    if (list) list.push(i);
    else map.set(bld.mass[i], [i]);
  }
  return map;
}

function insideOuter(bld, i, x, z) {
  const r = bld.ringStart[i];
  const { xz } = bld;
  let inside = false;
  for (let v = bld.vertStart[r], e = bld.vertStart[r + 1], u = e - 1; v < e; u = v++) {
    const zv = xz[2 * v + 1];
    const zu = xz[2 * u + 1];
    if (zv > z !== zu > z && x < ((xz[2 * u] - xz[2 * v]) * (z - zv)) / (zu - zv) + xz[2 * v]) inside = !inside;
  }
  return inside;
}

/** Linear colours of every palette entry. */
export function paletteColours(world) {
  return world.classes.palette.map((p) => {
    const roof = rgb(p.roof);
    const trim = rgb(p.trim);
    return { wall: rgb(p.wall), trim, roof, flat: blend(shade(trim, 0.62), roof, 0.12) };
  });
}

/**
 * Append building record i to a Writer. `aLevel` of wall vertices is the storey coordinate
 * (0 at the base, `floors` at the eave), −1 where there are no storeys to show.
 * @param {import('./writer.js').Writer} w
 * @param {object} world
 * @param {object} bld `TileData.bld`
 * @param {number} i
 * @param {object} o
 * @param {object[]} o.palette from `paletteColours`
 * @param {Map<number, number[]>} o.masses from `massIndex`
 * @param {boolean} [o.roofs] false: a flat cap in the roof colour (distant buildings on Low)
 * @param {boolean} [o.detail] shop fronts, parapets, canopy posts
 */
export function buildBuilding(w, world, bld, i, { palette, masses, roofs = true, detail = true }) {
  const kind = world.classes.buildingKind[bld.kind[i]];
  const roof = world.classes.roofType[bld.roof[i]];
  const flags = bld.flags[i];
  const colours = palette[bld.palette[i]];
  const tint = 0.94 + 0.012 * ((bld.mass[i] * 7) % 11);        // neighbours stay distinguishable
  const wall = shade(colours.wall, tint);
  const pitched = roof.pitch > 0;
  const cover = shade(pitched ? colours.roof : colours.flat, tint);
  const base = bld.base[i];
  const eave = bld.eave[i];
  const r0 = bld.ringStart[i];
  const r1 = bld.ringStart[i + 1];
  const outer = bld.xz.subarray(2 * bld.vertStart[r0], 2 * bld.vertStart[r0 + 1]);
  const rings = [];
  for (let r = r0; r < r1; r++) {
    const ring = [];
    for (let v = bld.vertStart[r]; v < bld.vertStart[r + 1]; v++) ring.push(new Vector2(bld.xz[2 * v], bld.xz[2 * v + 1]));
    rings.push(ring);
  }
  const points = rings.flat();
  const faces2d = trianglesUp(rings);

  if (kind.name === 'canopy') {
    canopy(w, world, rings, points, faces2d, eave, wall, cover, detail);
    return;
  }

  const rect = minAreaRect(outer);
  const faces = roofFaces(roofs ? roof.name : 'flat', roof.pitch, rect);
  const local = (x, z) => {
    const dx = x - rect.cx;
    const dz = z - rect.cz;
    return [dx * rect.ux + dz * rect.uz, -dx * rect.uz + dz * rect.ux];
  };
  const top = (x, z) => {
    if (faces.length === 1 && !faces[0].h[2]) return eave;
    const [a, b] = local(x, z);
    return eave + Math.max(0, roofHeight(faces, a, b));
  };

  // --- roof: every triangle of the footprint cut along the ridges and hips
  for (const [ia, ib, ic] of faces2d) {
    const tri = [ia, ib, ic].map((k) => local(points[k].x, points[k].y));
    for (const f of faces) {
      let part = tri;
      for (const half of f.half) {
        part = clip(part, half);
        if (part.length < 3) break;
      }
      if (part.length < 3) continue;
      w.poly(part.map(([a, b]) => [
        rect.cx + a * rect.ux - b * rect.uz, eave + f.h[0] + f.h[1] * a + f.h[2] * b, rect.cz + a * rect.uz + b * rect.ux,
      ]), cover);
    }
  }

  // --- walls
  const storeys = kind.windows && !(flags & (1 << world.ids.bldFlag.annex)) && !(flags & (1 << world.ids.bldFlag.blank));
  const level = (y) => (storeys ? Math.max(0, ((y - base) / (eave - base)) * bld.floors[i]) : -1);
  const parapet = detail && roofs && !pitched ? roof.parapet : 0;
  const shop = detail && (flags & (1 << world.ids.bldFlag.shop)) ? Math.min(base + kind.groundH, eave) : 0;
  let v = bld.vertStart[r0];
  for (const ring of rings) {
    for (let k = 0; k < ring.length; k++, v++) {
      const p = ring[k];
      const q = ring[(k + 1) % ring.length];
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len < 1e-3) continue;
      let bottom = base - SINK;
      if (bld.party[v]) {
        const x = (p.x + q.x) / 2 - ((q.y - p.y) / len) * 0.35;           // outwards = (−dz, dx)
        const z = (p.y + q.y) / 2 + ((q.x - p.x) / len) * 0.35;
        bottom = -Infinity;
        for (const j of masses.get(bld.mass[i])) if (j !== i && insideOuter(bld, j, x, z)) bottom = Math.max(bottom, bld.eave[j]);
        if (bottom === -Infinity) bottom = eave;                          // the neighbour is in another tile
      }
      const rise = bld.party[v] ? 0 : parapet;
      const cuts = wallCuts(faces, local(p.x, p.y), local(q.x, q.y), (t) => top(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t));
      for (let c = 1; c < cuts.length; c++) {
        const [t0, h0] = cuts[c - 1];
        const [t1, h1] = cuts[c];
        const at = (t, y) => [p.x + (q.x - p.x) * t, y, p.y + (q.y - p.y) * t];
        let low = bottom;
        if (shop && low < shop && !bld.party[v]) {
          panel(w, at, t0, t1, low, shop, shop, blend(colours.trim, [0.05, 0.08, 0.1], 0.45), () => -1);
          low = shop;
        }
        panel(w, at, t0, t1, low, h0 + rise, h1 + rise, wall, level);
        if (rise) w.poly([at(t1, h1), at(t0, h0), at(t0, h0 + rise), at(t1, h1 + rise)], wall);
      }
    }
  }
}

/** Wall panel between parameters t0 and t1, from `low` up to y0 / y1. */
function panel(w, at, t0, t1, low, y0, y1, colour, level) {
  const a = Math.max(y0, low);
  const b = Math.max(y1, low);
  if (a - low < 0.02 && b - low < 0.02) return;
  const corners = [at(t0, low), at(t1, low)];
  if (b - low > 1e-3) corners.push(at(t1, b));
  if (a - low > 1e-3) corners.push(at(t0, a));
  w.poly(corners, colour, corners.map((c) => level(c[1])));
}

/** `[t, top]` along an edge, with an entry wherever the roof line bends. */
function wallCuts(faces, p, q, top) {
  const ts = [0, 1];
  for (const f of faces) {
    for (const [na, nb, c] of f.half) {
      const dp = na * p[0] + nb * p[1] + c;
      const dq = na * q[0] + nb * q[1] + c;
      if ((dp > 1e-6 && dq < -1e-6) || (dp < -1e-6 && dq > 1e-6)) ts.push(dp / (dp - dq));
    }
  }
  const all = [...new Set(ts)].sort((a, b) => a - b).map((t) => [t, top(t)]);
  const out = [all[0]];
  for (let k = 1; k < all.length; k++) {
    if (k < all.length - 1) {
      if (all[k][0] - out[out.length - 1][0] < 1e-5) continue;
      const a = out[out.length - 1];
      const b = all[k + 1];
      const straight = a[1] + ((b[1] - a[1]) * (all[k][0] - a[0])) / (b[0] - a[0]);
      if (Math.abs(straight - all[k][1]) < 1e-4) continue;
    }
    out.push(all[k]);
  }
  return out;
}

/** A slab with a visible underside on thin posts at the corners. */
function canopy(w, world, rings, points, faces2d, eave, wall, cover, detail) {
  for (const [a, b, c] of faces2d) {
    const tri = [points[a], points[b], points[c]];
    w.poly(tri.map((v) => [v.x, eave + SLAB, v.y]), cover);
    w.poly(tri.reverse().map((v) => [v.x, eave, v.y]), shade(cover, 0.7));
  }
  for (const ring of rings) {
    ring.forEach((p, k) => {
      const q = ring[(k + 1) % ring.length];
      w.poly([[p.x, eave, p.y], [q.x, eave, q.y], [q.x, eave + SLAB, q.y], [p.x, eave + SLAB, p.y]], wall);
    });
  }
  if (!detail) return;
  const ring = rings[0];
  const every = Math.ceil(ring.length / 8);
  let cx = 0;
  let cz = 0;
  for (const p of ring) {
    cx += p.x / ring.length;
    cz += p.y / ring.length;
  }
  for (let k = 0; k < ring.length; k += every) {
    const p = ring[k];
    const l = Math.hypot(cx - p.x, cz - p.y) || 1;
    const x = p.x + ((cx - p.x) / l) * 0.5;
    const z = p.y + ((cz - p.y) / l) * 0.5;
    w.cylinder(x, z, world.heightAt(x, z) - 0.2, eave, 0.12, 0.12, 4, shade(wall, 0.55), { top: false });
  }
}

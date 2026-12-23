/**
 * The small things people add to buildings: doors of sheds, paving around houses, hanging signs, machines, aerials and washing.
 * Writes "solid" vertices; things with holes go to the `bars` writer.
 */
import { hash32 } from '../../core/hash.js';
import { box, frameAt, rgba, sheet, solidPoly } from './details.js';
import { hasBalcony, insideRings, storeyFloor } from './footprint.js';
import { openingAt, OPENING, shopRuns } from './openings.js';
import { ACCENTS } from './palette.js';
import { ICONS, TRADES } from './pictures.js';
import { growRings, minAreaRect, roofHeight } from './roofs.js';
import { SOLID } from './shaders.js';

const APRON = 0.9;                                  // metres of paving around a house
const LIFT = 0.035;                                 // metres it lies above the ground
const STEP = 1.7;                                   // metres between two points that follow the ground
const SOFT = ['garden', 'lawn', 'meadow', 'scrub', 'bare', 'forest', 'farmland'];
const SLABS = [[188, 178, 160], [172, 108, 80], [168, 164, 156], [198, 184, 156]];
const WOOD = [[106, 74, 48], [84, 66, 50], [70, 92, 78], [120, 128, 128], [128, 62, 46]];
const PALE = [206, 208, 204];
const UP = [0, 1, 0];
const bytes = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));

/** Ids of the classes a paved strip may lie on, as a Set. */
export const softClasses = (world) => new Set(SOFT.map((n) => world.ids.surface[n]).filter((id) => id !== undefined));

/** Door, or garage door, of a shed, and a small barred window beside it. `shed` from `shedDoor`. */
export function shedFront(out, b, shed, full) {
  if (!shed) return;
  const e = shed.edge;
  const f = { x: e.p[0], z: e.p[1], ux: e.dx, uz: e.dz };
  const h = hash32(b.seed, 93);
  const tint = rgba(shed.garage ? [[214, 212, 204], [120, 126, 122], [128, 84, 58], [58, 84, 74]][h % 4] : WOOD[h % WOOD.length]);
  const front = (a0, a1, y0, y1, d, look, colour) => {
    const at = (a, y) => [f.x + f.ux * a + e.nx * d, y, f.z + f.uz * a + e.nz * d];
    solidPoly(out, [at(a0, y0), at(a1, y0), at(a1, y1), at(a0, y1)], [e.nx, 0, e.nz], [[0, 0], [a1 - a0, 0], [a1 - a0, y1 - y0], [0, y1 - y0]], look, colour, false);
  };
  const [a0, a1] = [shed.a - shed.w / 2, shed.a + shed.w / 2];
  const frame = [SOLID.PLAIN, b.seed & 255, 0, 0];
  const pale = rgba([186, 180, 168]);
  if (full) {                                        // frame of 9 cm that stands out 6 cm, the leaf 2 cm before the wall
    box(out, f, a0 - 0.09, a0, shed.y, shed.y + shed.h, 0, 0.06, frame, pale, 'kbt', false);
    box(out, f, a1, a1 + 0.09, shed.y, shed.y + shed.h, 0, 0.06, frame, pale, 'kbt', false);
    box(out, f, a0 - 0.09, a1 + 0.09, shed.y + shed.h, shed.y + shed.h + 0.1, 0, 0.08, frame, pale, 'k', false);
  }
  front(a0, a1, shed.y - 0.12, shed.y + shed.h, 0.02, [SOLID.DOOR, b.seed & 255, shed.garage ? 1 : 0, Math.min(255, Math.round(shed.w * 50))], tint);
  if (!shed.window) return;
  const y = shed.y + 1.25;
  front(shed.window - 0.35, shed.window + 0.35, y, y + 0.55, 0.02, [SOLID.DOOR, b.seed & 255, 2, 0], pale);
  if (full) box(out, f, shed.window - 0.43, shed.window + 0.43, y - 0.07, y, 0, 0.08, frame, pale, 'kb', false);
}

/**
 * Paving around a house that stands in a garden, a path from its door and a drive from its garage to the street.
 * `skirts`: edges down to the ground, and points close enough to follow it well.
 * @param {{ surfaceAt, heightAt }} world @param {Set<number>} soft @param {(x, z) => boolean} taken another building there
 */
export function apron(out, b, panels, world, soft, taken, street, skirts = true) {
  if (!['house', 'villa', 'farm'].includes(b.kind.name) || b.is.annex) return;
  const h = hash32(b.seed, 111);
  const tint = rgba(SLABS[h % SLABS.length]);
  const look = [SOLID.PATH, b.seed & 255, 0, 0];
  const step = skirts ? STEP : 2 * STEP;
  let lift = LIFT;
  const ground = (x, z) => world.heightAt(x, z) + lift;
  const free = (x, z) => soft.has(world.surfaceAt(x, z)) && !taken(x, z);
  // Strips share the points between their pieces. `rows` = [[outer], [inner]] points with uv; `open[j]`: nothing between j and j + 1.
  const strip = (outer, inner, uvOuter, uvInner, open, edge) => {
    const put = (p, uv, normal, drop) => out.solid.vertex(p[0], ground(p[0], p[1]) - drop, p[1], normal, uv[0], uv[1], look, tint);
    const ids = outer.map((p, j) => (open[j] && (!j || open[j - 1]) ? null
      : [put(p, uvOuter[j], UP, 0), put(inner[j], uvInner[j], UP, 0), ...(edge && skirts ? [put(p, uvOuter[j], edge, 0), put(p, uvOuter[j], edge, 0.12)] : [])]));
    for (let j = 0; j + 1 < outer.length; j++) {
      if (open[j]) continue;
      const [a, c] = [ids[j], ids[j + 1]];
      out.solid.quad(a[0], c[0], c[1], a[1]);
      if (edge && skirts) out.solid.quad(a[3], c[3], c[2], a[2]);
    }
  };
  const rings = b.rings.map((r) => r.map((e) => e.p));
  const wide = growRings(rings, b.rings.map((r, k) => r.map((e) => (k || e.party ? 0 : APRON))));
  const count = b.rings[0].length;
  b.rings[0].forEach((e, k) => {
    if (e.party || e.l < 0.4) return;
    // Mitred corners; where the outline is too intricate for them the strips of two walls overlap, each at a height of its own.
    const ends = wide ? null : [b.rings[0][(k + count - 1) % count], b.rings[0][(k + 1) % count]].map((o) => (o.party ? 0 : APRON));
    const out0 = (p, along) => [p[0] + e.nx * APRON + e.dx * along, p[1] + e.nz * APRON + e.dz * along];
    const [P, Q] = wide ? [wide[0][k], wide[0][(k + 1) % count]] : [out0(e.p, -ends[0]), out0(e.q, ends[1])];
    const [p, q] = wide ? [e.p, e.q] : [[e.p[0] - e.dx * ends[0], e.p[1] - e.dz * ends[0]], [e.q[0] + e.dx * ends[1], e.q[1] + e.dz * ends[1]]];
    lift = wide ? LIFT : LIFT + 0.004 * (k % 4);
    const n = Math.max(1, Math.ceil(Math.hypot(Q[0] - P[0], Q[1] - P[1]) / step));
    const mix = (a, c, t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
    const ts = Array.from({ length: n + 1 }, (_, j) => j / n);
    const outer = ts.map((t) => mix(P, Q, t));
    const inner = ts.map((t) => mix(p, q, t));
    const uv = (v) => [(v[0] - e.p[0]) * e.dx + (v[1] - e.p[1]) * e.dz, (v[0] - e.p[0]) * e.nx + (v[1] - e.p[1]) * e.nz];
    strip(outer, inner, outer.map(uv), inner.map(uv), ts.map((t, j) => j === n || !free(...mix(P, Q, t + 0.5 / n))), [e.nx, 0, e.nz]);
  });
  lift = LIFT + 0.018;
  const walk = (x, z, nx, nz, half) => {
    const tries = [[nx, nz]];
    const to = street(x, z);
    if (to) {
      const l = Math.hypot(to.x - x, to.z - z) || 1;
      if (((to.x - x) * nx + (to.z - z) * nz) / l > 0.5) tries.push([(to.x - x) / l, (to.z - z) / l]);
    }
    for (const [ux, uz] of tries) {
      let end = 0;
      for (let d = APRON + 0.3; d < 18; d += 0.5) {
        const [px, pz] = [x + ux * d, z + uz * d];
        if (taken(px, pz)) break;
        if (!soft.has(world.surfaceAt(px, pz))) { end = d; break; }
      }
      if (end < 1.6) continue;
      const n = Math.max(1, Math.ceil((end - APRON) / step));
      const ds = Array.from({ length: n + 1 }, (_, j) => APRON + ((end - APRON) * j) / n);
      const side = (s) => ds.map((d) => [x + ux * d + uz * s * half, z + uz * d - ux * s * half]);
      strip(side(-1), side(1), ds.map((d) => [0, d]), ds.map((d) => [2 * half, d]), ds.map((_, j) => j === n), null);
      return;
    }
  };
  for (const w of panels) {
    for (const [c, half] of [[w.low ? -1 : w.door, 0.6], [w.garage, 1.25]]) {
      if (c < 0 || !w.n) continue;
      const a = w.start + (c + 0.5) * w.bay;
      walk(w.p[0] + w.edge.dx * a, w.p[1] + w.edge.dz * a, w.edge.nx, w.edge.nz, half);
    }
  }
}

/** Signs that hang out over the street, one for some of the shops of a panel. */
export function hangingSigns(out, b, w) {
  const h = hash32(w.seed, 121);
  const e = w.edge;
  shopRuns(w).forEach(([c0, n], k) => {
    const trade = (b.trade + (c0 ? 17 : 0)) % TRADES.length;
    const chemist = TRADES[trade].icon === 'cross';
    if (!chemist && (h >>> k) % 5 > 2) return;
    const col = (h >>> (4 + k)) % 2 ? c0 : c0 + n;
    if (hasBalcony(w.balcony, Math.min(col, w.n - 1)) || hasBalcony(w.balcony, Math.max(0, col - 1))) return;
    const a = Math.min(w.l - 0.12, Math.max(0.12, w.start + col * w.bay));
    const size = chemist ? 0.72 : 0.58;
    const y = b.floor0 + b.groundH - 0.12;
    const f = { x: w.p[0] + e.dx * a, z: w.p[1] + e.dz * a, ux: e.dx, uz: e.dz };
    const c1 = 0.18;                                 // metres from the wall
    const at = (s, yy, d) => [f.x + f.ux * s - f.uz * d, yy, f.z + f.uz * s + f.ux * d];
    const look = [SOLID.SIGN, b.seed & 255, ICONS.indexOf(TRADES[trade].icon), Math.round(size * 100)];
    const tint = rgba(chemist ? [238, 242, 236] : (h >>> 9) % 3 ? bytes(ACCENTS[(h >>> 11) % ACCENTS.length]) : [232, 224, 204]);
    const uv = [[0, 0], [size, 0], [size, size], [0, size]];
    const u = [f.ux, 0, f.uz];
    solidPoly(out, [at(0.03, y, c1 + size), at(0.03, y, c1), at(0.03, y + size, c1), at(0.03, y + size, c1 + size)], u, uv, look, tint, false);
    solidPoly(out, [at(-0.03, y, c1), at(-0.03, y, c1 + size), at(-0.03, y + size, c1 + size), at(-0.03, y + size, c1)], u.map((v) => -v), uv, look, tint, false);
    const metal = [SOLID.PLAIN, b.seed & 255, 0, 0];
    box(out, f, -0.03, 0.03, y - 0.005, y + size, c1 + size, c1 + size + 0.012, metal, rgba([40, 42, 44]), 'kblr', false);
    box(out, f, -0.015, 0.015, y + size, y + size + 0.03, 0, c1 + size, metal, rgba([40, 42, 44]), 'k', false);
  });
}

/** Air conditioners, dishes and washing on the walls that do not face the street (some on those that do). */
export function wallThings(out, b, w) {
  const flats = ['apartments', 'hotel', 'commercial'].includes(b.kind.name);
  if (!w.n || b.is.blank || b.style.name === 'glass' || b.floors < 2) return;
  const e = w.edge;
  const f = { x: w.p[0], z: w.p[1], ux: e.dx, uz: e.dz };
  const share = (flats ? 15 : 6) * (w.front ? 0.3 : 1);
  for (let k = Math.max(1, w.low); k < b.floors; k++) {
    const floor = storeyFloor(b, k);
    for (let c = 0; c < w.n; c++) {
      const h = hash32(w.seed, k * 256 + c, 131);
      const pick = h % 1000;
      if (pick >= share * 10 + (w.front ? 0 : 70)) continue;
      if (hasBalcony(w.balcony, c) || (c + 1 < w.n && hasBalcony(w.balcony, c + 1))) continue;
      const o = openingAt(b.style.name, w.seed & 255, { bay: w.bay, height: b.floorH, floors: b.floors, col: c, storey: k, low: w.low, door: w.door, garage: w.garage, shop: false, balcony: w.balcony });
      if (o.kind !== OPENING.WINDOW) continue;
      const mid = w.start + (c + 0.5) * w.bay;
      if (pick < share * 10) {
        const room = w.bay - o.w - 2 * o.frame - 2 * o.shutter;
        if (room > 0.95) {
          const a = mid + w.bay / 2;
          if (a + 0.45 > w.l) continue;
          const y = floor + 0.25 + 0.3 * ((h >>> 12) % 3);
          const look = [SOLID.PLAIN, b.seed & 255, 0, 0];
          const tint = rgba(PALE);
          box(out, f, a - 0.4, a + 0.4, y, y + 0.54, 0.08, 0.36, look, tint, 'fk', false);
          const at = (s, yy) => [f.x + f.ux * (a + s) - f.uz * 0.36, yy, f.z + f.uz * (a + s) + f.ux * 0.36];
          solidPoly(out, [at(-0.4, y), at(0.4, y), at(0.4, y + 0.54), at(-0.4, y + 0.54)], [e.nx, 0, e.nz], [[0, 0], [0.8, 0], [0.8, 0.54], [0, 0.54]], [SOLID.FAN, b.seed & 255, 0, 0], tint, false);
        } else if (o.sill > 0.9) dish(out, f, mid - o.w / 2 - 0.1, floor + o.sill - 0.35, 0.32, b.seed);
      } else if (o.sill > 0.6) {                    // washing under the window
        const y = floor + o.sill - 1.02;
        const l = Math.min(1.9, w.bay - 0.3);
        sheet(out, [f.x + f.ux * (mid - l / 2) + e.nx * 0.34, y, f.z + f.uz * (mid - l / 2) + e.nz * 0.34], [f.ux, f.uz], l, 0.97, [SOLID.WASHING, b.seed & 255, h & 255, 0], rgba([200, 200, 200]));
      }
    }
  }
}

/** Satellite dish on an arm; faces out of the wall and up. */
function dish(out, f, a, y, off, seed) {
  const [nx, nz] = [-f.uz, f.ux];
  const c = [f.x + f.ux * a + nx * off, y, f.z + f.uz * a + nz * off];
  const n = [nx * 0.85, 0.53, nz * 0.85];
  const v = [-nx * 0.53, 0.85, -nz * 0.53];
  const at = (k, d) => {
    const t = (k * Math.PI) / 4;
    return [0, 1, 2].map((i) => c[i] + 0.36 * Math.cos(t) * [f.ux, 0, f.uz][i] + 0.36 * Math.sin(t) * v[i] + n[i] * d);
  };
  const look = [SOLID.PLAIN, seed & 255, 0, 0];
  const rim = Array.from({ length: 8 }, (_, k) => at(k, 0));
  const uv = Array.from({ length: 8 }, () => [0, 0]);
  solidPoly(out, rim, n, uv, look, rgba([222, 222, 216]), false);
  solidPoly(out, rim.slice().reverse(), n.map((q) => -q), uv, look, rgba([150, 150, 148]), false);
  box(out, f, a - 0.02, a + 0.02, y - 0.03, y + 0.02, 0, off, look, rgba([120, 122, 122]), 'k', false);
}

/** Aerials on roofs; skylights, vents and washing lines on flat ones. */
export function roofThings(out, b, roof) {
  if (b.is.annex || b.is.blank || b.kind.name === 'industrial') return;
  const h = hash32(b.seed, 141);
  const aerial = (x, y, z) => {
    const t = ((h >>> 3) % 16) * 0.39;
    const [ux, uz] = [Math.cos(t), Math.sin(t)];
    sheet(out, [x - ux * 0.7, y - 0.12, z - uz * 0.7], [ux, uz], 1.4, 1.98, [SOLID.AERIAL, b.seed & 255, 0, 0], rgba([128, 130, 132]));
  };
  const r = minAreaRect(b.rings[0].map((e) => e.p));
  const rings = b.rings.map((ring) => ring.map((e) => e.p));
  if (roof.pitched) {
    if (h % 100 > 34 || b.floors > 3) return;
    const x = r.cx + r.ux * r.hl * 0.35;
    const z = r.cz + r.uz * r.hl * 0.35;
    const y = roofHeight(roof.faces, x, z);
    if (!Number.isNaN(y)) aerial(x, y, z);
    return;
  }
  const spot = (n, margin) => {
    for (let k = 0; k < 5; k++) {
      const g = hash32(b.seed, 151, n * 8 + k);
      const a = (((g & 1023) / 1023) * 2 - 1) * (r.hl - margin);
      const c = ((((g >>> 10) & 1023) / 1023) * 2 - 1) * (r.hw - margin);
      const [x, z] = [r.cx + a * r.ux - c * r.uz, r.cz + a * r.uz + c * r.ux];
      if (r.hw > margin && insideRings(rings, x, z, margin)) return [x, z];
    }
    return null;
  };
  const y = b.eave;
  const look = [SOLID.PLAIN, b.seed & 255, 0, 0];
  const put = (n, margin, f) => { const p = spot(n, margin); if (p) f(...p); };
  if (h % 100 < 55) put(0, 0.9, (x, z) => aerial(x, y, z));
  const area = 4 * r.hl * r.hw;
  if (area < 45) return;
  if ((h >>> 7) % 100 < 40) {
    put(1, 1.1, (x, z) => {                          // skylight
      const f = frameAt(x, z, r);
      box(out, f, -0.6, 0.6, y, y + 0.28, -0.45, 0.45, look, rgba([196, 194, 188]), 'bt', false);
      box(out, f, -0.55, 0.55, y + 0.28, y + 0.36, -0.4, 0.4, [SOLID.GLASS, b.seed & 255, 0, 0], rgba([180, 190, 190]), 'b', false);
    });
  }
  const vents = Math.min(5, Math.floor(area / 110) + 1);
  for (let n = 0; n < vents; n++) {
    put(2 + n, 0.6, (x, z) => {
      const f = frameAt(x, z, r);
      const s = 0.13 + 0.08 * ((h >>> n) % 3);
      const t = 0.45 + 0.2 * ((h >>> (n + 2)) % 3);
      box(out, f, -s, s, y, y + t, -s, s, look, rgba([186, 180, 170]), 'b', false);
      box(out, f, -s - 0.05, s + 0.05, y + t, y + t + 0.06, -s - 0.05, s + 0.05, look, rgba([120, 116, 110]), '', false);
    });
  }
  if (['apartments', 'terrace', 'townhouse', 'house'].includes(b.kind.name) && (h >>> 13) % 100 < 34) {
    put(9, 2.4, (x, z) => {                          // washing between two posts
      const f = frameAt(x, z, r);
      for (const s of [-2.1, 2.1]) box(out, { ...f, x: f.x + f.ux * s, z: f.z + f.uz * s }, -0.03, 0.03, y, y + 1.9, -0.03, 0.03, look, rgba([110, 112, 112]), 'b', false);
      sheet(out, [f.x - f.ux * 2.1, y + 0.9, f.z - f.uz * 2.1], [f.ux, f.uz], 4.2, 0.97, [SOLID.WASHING, b.seed & 255, h & 255, 0], rgba([200, 200, 200]));
    });
  }
}


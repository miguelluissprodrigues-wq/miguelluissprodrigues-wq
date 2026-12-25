/**
 * The small things people add to buildings: doors of sheds, paving around houses, hanging signs, machines, aerials and washing.
 * Writes "solid" vertices; things with holes go to the `bars` writer.
 */
import { hypot, temp } from '../data/arena.js';
import { hash32 } from '../data/hashes.js';
import { box, four, frameAt, patch, rgba, sheet, solidPoly, turned } from './details.js';
import { hasBalcony, insideRings, storeyFloor } from './footprint.js';
import { openingAt, OPENING } from './openings.js';
import { ACCENTS } from './palette.js';
import { ICONS, TRADES } from './pictures.js';
import { cornersOf, growRings, minAreaRect, roofHeight } from './roofs.js';
import { SOLID } from './shaders.js';

const APRON = 0.9;                                  // metres of paving around a house
const LIFT = 0.035;                                 // metres it lies above the ground
const STEP = 1.7;                                   // metres between two points that follow the ground
const SOFT = ['garden', 'lawn', 'meadow', 'scrub', 'bare', 'forest', 'farmland'];
const SLABS = [[188, 178, 160], [172, 108, 80], [168, 164, 156], [198, 184, 156]];
const WOOD = [[106, 74, 48], [84, 66, 50], [70, 92, 78], [120, 128, 128], [128, 62, 46]];
const PALE = [206, 208, 204];
const UP = [0, 1, 0];
const GARDENED = ['house', 'villa', 'farm'];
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
    const at = (a, y) => temp.three(f.x + f.ux * a + e.nx * d, y, f.z + f.uz * a + e.nz * d);
    solidPoly(out, four(at(a0, y0), at(a1, y0), at(a1, y1), at(a0, y1)), temp.three(e.nx, 0, e.nz), patch(a1 - a0, y1 - y0), look, colour, false);
  };
  const [a0, a1] = [shed.a - shed.w / 2, shed.a + shed.w / 2];
  const frame = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const pale = temp.four(186, 180, 168, 255);
  if (full) {                                        // frame of 9 cm that stands out 6 cm, the leaf 2 cm before the wall
    box(out, f, a0 - 0.09, a0, shed.y, shed.y + shed.h, 0, 0.06, frame, pale, 'kbt', false);
    box(out, f, a1, a1 + 0.09, shed.y, shed.y + shed.h, 0, 0.06, frame, pale, 'kbt', false);
    box(out, f, a0 - 0.09, a1 + 0.09, shed.y + shed.h, shed.y + shed.h + 0.1, 0, 0.08, frame, pale, 'k', false);
  }
  front(a0, a1, shed.y - 0.12, shed.y + shed.h, 0.02, temp.four(SOLID.DOOR, b.seed & 255, shed.garage ? 1 : 0, Math.min(255, Math.round(shed.w * 50))), tint);
  if (!shed.window) return;
  const y = shed.y + 1.25;
  front(shed.window - 0.35, shed.window + 0.35, y, y + 0.55, 0.02, temp.four(SOLID.DOOR, b.seed & 255, 2, 0), pale);
  if (full) box(out, f, shed.window - 0.43, shed.window + 0.43, y - 0.07, y, 0, 0.08, frame, pale, 'kb', false);
}

/**
 * Paving around a house that stands in a garden, a path from its door and a drive from its garage to the street.
 * `skirts`: edges down to the ground, and points close enough to follow it well.
 * @param {{ surfaceAt, heightAt }} world @param {Set<number>} soft @param {(x, z) => boolean} taken another building there
 */
export function apron(out, b, panels, world, soft, taken, street, skirts = true) {
  if (!GARDENED.includes(b.kind.name) || b.is.annex) return;
  const h = hash32(b.seed, 111);
  const tint = rgba(SLABS[h % SLABS.length]);
  const look = temp.four(SOLID.PATH, b.seed & 255, 0, 0);
  const step = skirts ? STEP : 2 * STEP;
  const strip = STRIP;
  Object.assign(strip, { out: out.solid, world, look, tint, skirts, lift: LIFT, edge: null });
  const free = (x, z) => soft.has(world.surfaceAt(x, z)) && !taken(x, z);
  const rings = cornersOf(b.rings, temp);
  const by = temp.list(rings.length);
  for (let r = 0; r < by.length; r++) {
    by[r] = temp.list(rings[r].length);
    for (let k = 0; k < by[r].length; k++) by[r][k] = r || b.rings[r][k].party ? 0 : APRON;
  }
  const wide = growRings(rings, by, temp);
  const ring = b.rings[0];
  const count = ring.length;
  for (let k = 0; k < count; k++) {
    const e = ring[k];
    if (e.party || e.l < 0.4) continue;
    // Mitred corners; where the outline is too intricate for them the strips of two walls overlap, each at a height of its own.
    let { p, q } = e;
    let P;
    let Q;
    if (wide) {
      P = wide[0][k];
      Q = wide[0][(k + 1) % count];
    } else {
      const a = ring[(k + count - 1) % count].party ? 0 : APRON;
      const c = ring[(k + 1) % count].party ? 0 : APRON;
      P = temp.two(p[0] + e.nx * APRON + e.dx * -a, p[1] + e.nz * APRON + e.dz * -a);
      Q = temp.two(q[0] + e.nx * APRON + e.dx * c, q[1] + e.nz * APRON + e.dz * c);
      p = temp.two(p[0] - e.dx * a, p[1] - e.dz * a);
      q = temp.two(q[0] + e.dx * c, q[1] + e.dz * c);
    }
    strip.lift = wide ? LIFT : LIFT + 0.004 * (k % 4);
    strip.edge = temp.three(e.nx, 0, e.nz);
    const n = Math.max(1, Math.ceil(Math.hypot(Q[0] - P[0], Q[1] - P[1]) / step));
    strip.n = 0;
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const o = strip.row(j);
      o.x = P[0] + (Q[0] - P[0]) * t;
      o.z = P[1] + (Q[1] - P[1]) * t;
      o.ix = p[0] + (q[0] - p[0]) * t;
      o.iz = p[1] + (q[1] - p[1]) * t;
      o.u = (o.x - e.p[0]) * e.dx + (o.z - e.p[1]) * e.dz;
      o.v = (o.x - e.p[0]) * e.nx + (o.z - e.p[1]) * e.nz;
      o.iu = (o.ix - e.p[0]) * e.dx + (o.iz - e.p[1]) * e.dz;
      o.iv = (o.ix - e.p[0]) * e.nx + (o.iz - e.p[1]) * e.nz;
      const m = t + 0.5 / n;
      o.open = j === n || !free(P[0] + (Q[0] - P[0]) * m, P[1] + (Q[1] - P[1]) * m);
    }
    strip.draw();
  }
  strip.lift = LIFT + 0.018;
  strip.edge = null;
  /** A strip out of the wall at (x, z) until the soft ground ends, straight ahead or towards the street. */
  const walk = (x, z, nx, nz, half) => {
    let ux = nx;
    let uz = nz;
    let end = 0;
    for (let turn = 0; turn < 2 && end < 1.6; turn++) {
      if (turn) {
        const to = street(x, z);
        if (!to) return;
        const l = Math.hypot(to.x - x, to.z - z) || 1;
        ux = (to.x - x) / l;
        uz = (to.z - z) / l;
        if (!(((to.x - x) * nx + (to.z - z) * nz) / l > 0.5)) return;
      }
      end = 0;
      for (let d = APRON + 0.3; d < 18; d += 0.5) {
        const px = x + ux * d;
        const pz = z + uz * d;
        if (taken(px, pz)) break;
        if (!soft.has(world.surfaceAt(px, pz))) { end = d; break; }
      }
    }
    if (end < 1.6) return;
    const n = Math.max(1, Math.ceil((end - APRON) / step));
    strip.n = 0;
    for (let j = 0; j <= n; j++) {
      const d = APRON + ((end - APRON) * j) / n;
      const o = strip.row(j);
      o.x = x + ux * d - uz * half;
      o.z = z + uz * d + ux * half;
      o.ix = x + ux * d + uz * half;
      o.iz = z + uz * d - ux * half;
      o.u = 0;
      o.v = d;
      o.iu = 2 * half;
      o.iv = d;
      o.open = j === n;
    }
    strip.draw();
  };
  for (const w of panels) {
    if (!w.n) continue;
    for (let k = 0; k < 2; k++) {
      const c = k ? w.garage : w.low ? -1 : w.door;
      if (c < 0) continue;
      const a = w.start + (c + 0.5) * w.bay;
      walk(w.p[0] + w.edge.dx * a, w.p[1] + w.edge.dz * a, w.edge.nx, w.edge.nz, k ? 1.25 : 0.6);
    }
  }
}

/** A strip of paving that follows the ground: pairs of points, outer and inner, with their coordinates; the pieces share them. */
const STRIP = {
  out: null, world: null, look: null, tint: null, skirts: false, edge: null, lift: 0.5, n: 0, rows: [], at: new Float64Array(5),
  /** Row j, to be filled in; `open`: nothing between it and the next. */
  row(j) {
    this.n = j + 1;
    if (j === this.rows.length) this.rows.push({ x: 0.5, z: 0.5, ix: 0.5, iz: 0.5, u: 0.5, v: 0.5, iu: 0.5, iv: 0.5, open: false, id: 0 });
    return this.rows[j];
  },
  point(o, inner, normal, drop) {
    const { at } = this;
    at[0] = inner ? o.ix : o.x;
    at[2] = inner ? o.iz : o.z;
    at[1] = this.world.heightAt(at[0], at[2]) + this.lift - drop;
    at[3] = inner ? o.iu : o.u;
    at[4] = inner ? o.iv : o.v;
    this.out.put(at, normal, this.look, this.tint);
  },
  draw() {
    const { rows, n, edge, skirts, out } = this;
    for (let j = 0; j < n; j++) {
      const o = rows[j];
      if (o.open && (!j || rows[j - 1].open)) continue;
      o.id = out.n;
      this.point(o, false, UP, 0);
      this.point(o, true, UP, 0);
      if (!edge || !skirts) continue;
      this.point(o, false, edge, 0);
      this.point(o, false, edge, 0.12);
    }
    for (let j = 0; j + 1 < n; j++) {
      if (rows[j].open) continue;
      const a = rows[j].id;
      const c = rows[j + 1].id;
      out.quad(a, c, c + 1, a + 1);
      if (edge && skirts) out.quad(a + 3, c + 3, c + 2, a + 2);
    }
  },
};

/** Signs that hang out over the street, one for some of the shops of a panel. */
export function hangingSigns(out, b, w) {
  const h = hash32(w.seed, 121);
  const e = w.edge;
  w.shops.forEach(({ c0, n, trade }, k) => {
    const chemist = TRADES[trade].icon === 'cross';
    if (!chemist && (h >>> k) % 5 > 2) return;
    const col = (h >>> (4 + k)) % 2 ? c0 : c0 + n;
    if (hasBalcony(w.balcony, Math.min(col, w.n - 1)) || hasBalcony(w.balcony, Math.max(0, col - 1))) return;
    const a = Math.min(w.l - 0.12, Math.max(0.12, w.start + col * w.bay));
    const size = chemist ? 0.72 : 0.58;
    const y = b.floor0 + b.groundH - 0.12;
    const f = { x: w.p[0] + e.dx * a, z: w.p[1] + e.dz * a, ux: e.dx, uz: e.dz };
    const c1 = 0.18;                                 // metres from the wall
    const at = (s, yy, d) => temp.three(f.x + f.ux * s - f.uz * d, yy, f.z + f.uz * s + f.ux * d);
    const look = temp.four(SOLID.SIGN, b.seed & 255, ICONS.indexOf(TRADES[trade].icon), Math.round(size * 100));
    const tint = rgba(chemist ? [238, 242, 236] : (h >>> 9) % 3 ? bytes(ACCENTS[(h >>> 11) % ACCENTS.length]) : [232, 224, 204]);
    const uv = [[0, 0], [size, 0], [size, size], [0, size]];
    const u = temp.three(f.ux, 0, f.uz);
    solidPoly(out, four(at(0.03, y, c1 + size), at(0.03, y, c1), at(0.03, y + size, c1), at(0.03, y + size, c1 + size)), u, uv, look, tint, false);
    solidPoly(out, four(at(-0.03, y, c1), at(-0.03, y, c1 + size), at(-0.03, y + size, c1 + size), at(-0.03, y + size, c1)), u.map((v) => -v), uv, look, tint, false);
    const metal = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
    box(out, f, -0.03, 0.03, y - 0.005, y + size, c1 + size, c1 + size + 0.012, metal, temp.four(40, 42, 44, 255), 'kblr', false);
    box(out, f, -0.015, 0.015, y + size, y + size + 0.03, 0, c1 + size, metal, temp.four(40, 42, 44, 255), 'k', false);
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
          const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
          const tint = rgba(PALE);
          box(out, f, a - 0.4, a + 0.4, y, y + 0.54, 0.08, 0.36, look, tint, 'fk', false);
          const at = (s, yy) => temp.three(f.x + f.ux * (a + s) - f.uz * 0.36, yy, f.z + f.uz * (a + s) + f.ux * 0.36);
          solidPoly(out, four(at(-0.4, y), at(0.4, y), at(0.4, y + 0.54), at(-0.4, y + 0.54)), temp.three(e.nx, 0, e.nz), patch(0.8, 0.54), temp.four(SOLID.FAN, b.seed & 255, 0, 0), tint, false);
        } else if (o.sill > 0.9) dish(out, f, mid - o.w / 2 - 0.1, floor + o.sill - 0.35, 0.32, b.seed);
      } else if (o.sill > 0.6) {                    // washing under the window
        const y = floor + o.sill - 1.02;
        const l = Math.min(1.9, w.bay - 0.3);
        sheet(out, temp.three(f.x + f.ux * (mid - l / 2) + e.nx * 0.34, y, f.z + f.uz * (mid - l / 2) + e.nz * 0.34), [f.ux, f.uz], l, 0.97, temp.four(SOLID.WASHING, b.seed & 255, h & 255, 0), temp.four(200, 200, 200, 255));
      }
    }
  }
}

/** Satellite dish on an arm; faces out of the wall and up. */
function dish(out, f, a, y, off, seed) {
  const [nx, nz] = [-f.uz, f.ux];
  const c = [f.x + f.ux * a + nx * off, y, f.z + f.uz * a + nz * off];
  const n = temp.three(nx * 0.85, 0.53, nz * 0.85);
  const v = temp.three(-nx * 0.53, 0.85, -nz * 0.53);
  const at = (k, d) => {
    const t = (k * Math.PI) / 4;
    return [0, 1, 2].map((i) => c[i] + 0.36 * Math.cos(t) * [f.ux, 0, f.uz][i] + 0.36 * Math.sin(t) * v[i] + n[i] * d);
  };
  const look = temp.four(SOLID.PLAIN, seed & 255, 0, 0);
  const rim = Array.from({ length: 8 }, (_, k) => at(k, 0));
  const uv = Array.from({ length: 8 }, () => [0, 0]);
  solidPoly(out, rim, n, uv, look, temp.four(222, 222, 216, 255), false);
  solidPoly(out, rim.slice().reverse(), n.map((q) => -q), uv, look, temp.four(150, 150, 148, 255), false);
  box(out, f, a - 0.02, a + 0.02, y - 0.03, y + 0.02, 0, off, look, temp.four(120, 122, 122, 255), 'k', false);
}

/** Aerials on roofs; skylights, vents and washing lines on flat ones. */
export function roofThings(out, b, roof) {
  if (b.is.annex || b.is.blank || b.kind.name === 'industrial') return;
  const h = hash32(b.seed, 141);
  const aerial = (x, y, z) => {
    const t = ((h >>> 3) % 16) * 0.39;
    const [ux, uz] = [Math.cos(t), Math.sin(t)];
    sheet(out, temp.three(x - ux * 0.7, y - 0.12, z - uz * 0.7), [ux, uz], 1.4, 1.98, temp.four(SOLID.AERIAL, b.seed & 255, 0, 0), temp.four(128, 130, 132, 255));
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
  const look = temp.four(SOLID.PLAIN, b.seed & 255, 0, 0);
  const put = (n, margin, f) => { const p = spot(n, margin); if (p) f(...p); };
  if (h % 100 < 55) put(0, 0.9, (x, z) => aerial(x, y, z));
  const area = 4 * r.hl * r.hw;
  if (area < 45) return;
  if ((h >>> 7) % 100 < 40) {
    put(1, 1.1, (x, z) => {                          // skylight
      const f = frameAt(x, z, r);
      box(out, f, -0.6, 0.6, y, y + 0.28, -0.45, 0.45, look, temp.four(196, 194, 188, 255), 'bt', false);
      box(out, f, -0.55, 0.55, y + 0.28, y + 0.36, -0.4, 0.4, temp.four(SOLID.GLASS, b.seed & 255, 0, 0), temp.four(180, 190, 190, 255), 'b', false);
    });
  }
  const vents = Math.min(5, Math.floor(area / 110) + 1);
  for (let n = 0; n < vents; n++) {
    put(2 + n, 0.6, (x, z) => {
      const f = frameAt(x, z, r);
      const s = 0.13 + 0.08 * ((h >>> n) % 3);
      const t = 0.45 + 0.2 * ((h >>> (n + 2)) % 3);
      box(out, f, -s, s, y, y + t, -s, s, look, temp.four(186, 180, 170, 255), 'b', false);
      box(out, f, -s - 0.05, s + 0.05, y + t, y + t + 0.06, -s - 0.05, s + 0.05, look, temp.four(120, 116, 110, 255), '', false);
    });
  }
  if (['apartments', 'terrace', 'townhouse', 'house'].includes(b.kind.name) && (h >>> 13) % 100 < 34) {
    put(9, 2.4, (x, z) => {                          // washing between two posts
      const f = frameAt(x, z, r);
      for (const s of [-2.1, 2.1]) box(out, { ...f, x: f.x + f.ux * s, z: f.z + f.uz * s }, -0.03, 0.03, y, y + 1.9, -0.03, 0.03, look, temp.four(110, 112, 112, 255), 'b', false);
      sheet(out, temp.three(f.x - f.ux * 2.1, y + 0.9, f.z - f.uz * 2.1), [f.ux, f.uz], 4.2, 0.97, temp.four(SOLID.WASHING, b.seed & 255, h & 255, 0), temp.four(200, 200, 200, 255));
    });
  }
}


/**
 * What the ground shader wants to know about a place besides its class: which pattern a pavement is laid in and which way,
 * how near the next house wall is, whether water would stand there, and whether anything changes near by at all. One value per
 * cell of the id texture (maps.js). Pure, runs in Node.
 *
 * Byte B of the id texture: low 4 bits `style`, high 4 bits `angle` (sixteenths of half a turn). Cells beside paving carry its style.
 * Byte A, bit 7 `calm`: the class and the pattern are the same for some cells around (and no wall is near natural ground), so
 * that the shader needs no other look-up. The lower bits, what lies beside the cell, are those of maps.js.
 *
 * The facts texture (RGBA4, filtered): R nearness of a house wall, 1 at the wall, 0 from 2.1 m on; G how likely water stands
 * here; B 0 on plazas without a drawing, else 1; A how near the edge of the road or paving is, 1 at the edge, 0 from 1.5 cells on.
 */

/** Styles of `plaza` cells; from `PLAZA_YARD` on: plain stone in four tones. */
export const PLAZA = { plain: 0, waves: 1, bands: 2, grid: 3, compass: 4, scales: 5 };
export const PLAZA_YARD = 8;
/** Styles of `concrete` cells: big cast panels, slabs of 1.2 m, washed gravel, terrazzo tiles. */
export const CONCRETE = { panels: 0, slabs: 1, washed: 2, terrazzo: 3 };
/** Cells to the next change from which on a cell is calm: natural ground, whose borders are ragged, and roads and paving. */
export const CALM = 4;
export const CALM_HARD = 2;
/** Direction of the promenades: the coast from Cascais to Parede. */
const COAST = 0.3;
/** Metres from the sea within which a paved place is a promenade, and how high above the water it may lie. */
const PROMENADE = 45;
const PROMENADE_TOP = 14;

export const packStyle = (style, angle) => style | (toAngle(angle) << 4);
const COAST_STYLE = PLAZA.waves | (toAngle(COAST) << 4);
/** Radians → sixteenths of half a turn. */
export function toAngle(radians) {
  return ((Math.round((radians / Math.PI) * 16) % 16) + 16) % 16;
}
/** A texel of the facts texture from four numbers 0…15. */
export const packFacts = (wall, low, drawn, edge) => (wall << 12) | (low << 8) | (drawn << 4) | edge;

function hashText(text) {
  let h = 2166136261;
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}
function hash2(a, b) {
  let h = Math.imul(a + 32768, 1597334677) ^ Math.imul(b + 32768, 3812015801);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Metres around a landmark in which plazas are laid in its pattern, by kind; `squares`: chosen from the list by name. */
const LANDMARK_STYLE = {
  station: [48, 'grid'], casino: [70, 'compass'], market: [45, 'bands'], beach: [0, 'waves'], church: [24, 'grid'], fort: [45, 'bands'],
  harbour: [0, 'waves'], hotel: [40, 'scales'], viewpoint: [30, 'compass'],
};
const SQUARE_STYLES = ['waves', 'compass', 'scales', 'grid', 'bands'];

/**
 * The places whose paving is laid in a pattern: squares, stations, beaches and a few landmarks of `places.json`. The direction
 * is that of the nearest street.
 * @returns {{ x, z, r, byte: number }[]} radius in metres, `packStyle` of pattern and direction
 */
export function patternPlaces(world) {
  const { places, classes, roads } = world;
  const out = [];
  if (!places) return out;
  const heading = (x, z) => {
    const hit = roads ? roads.nearestEdge(x, z, { maxDist: 90 }) : null;
    if (!hit) return 0;
    const t = roads.tangentAlong(hit.edge, hit.s);
    return Math.atan2(t[1], t[0]);
  };
  const add = (x, z, r, style, angle) => {
    // A square that is a landmark too, or is given twice, keeps its first entry.
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < Math.max(20, 0.7 * p.r))) return;
    out.push({ x, z, r, byte: packStyle(PLAZA[style], angle ?? heading(x, z)) });
  };
  const { landmarks: l, facilities: f } = places;
  const byCoast = (r) => Math.max(45, r + 25);
  for (let i = 0; l && i < l.count; i++) {
    const kind = classes.landmarkKind[l.kind[i]].name;
    const id = l.id[i];
    const [x, z] = [l.xz[2 * i], l.xz[2 * i + 1]];
    if (/^(praca|largo)_/.test(id)) {
      // The large square of a bay is the one with the waves.
      const style = l.radius[i] >= 35 ? 'waves' : SQUARE_STYLES[hashText(id) % SQUARE_STYLES.length];
      add(x, z, Math.max(26, l.radius[i] + 12), style);
    } else if (LANDMARK_STYLE[kind] && l.radius[i] < 200) {
      const [r, style] = LANDMARK_STYLE[kind];
      add(x, z, r || byCoast(l.radius[i]), style, style === 'waves' ? COAST : undefined);
    }
  }
  for (let i = 0; f && i < f.count; i++) {
    if (classes.facilityKind[f.kind[i]].name !== 'square') continue;
    const [x, z] = [f.xz[2 * i], f.xz[2 * i + 1]];
    add(x, z, 26, SQUARE_STYLES[hash2(Math.round(x), Math.round(z)) % SQUARE_STYLES.length]);
  }
  return out;
}

/** Longest wall of a building part, as a direction 0…π. */
function wallDirection(b, i) {
  const from = b.vertStart[b.ringStart[i]];
  const to = b.vertStart[b.ringStart[i] + 1];
  let best = 0;
  let angle = 0;
  for (let v = from, w = to - 1; v < to; w = v++) {
    const dx = b.xz[2 * v] - b.xz[2 * w];
    const dz = b.xz[2 * v + 1] - b.xz[2 * w + 1];
    const l = dx * dx + dz * dz;
    if (l > best) {
      best = l;
      angle = Math.atan2(dz, dx);
    }
  }
  return angle;
}

const NONE = 0xffff;
/** Metres from a wall to which its nearness is counted. */
const REACH = 2.1;

/** Two passes over a grid that carry the nearest label along (steps of 2 and 3 for straight and slanting). */
function spreadOn(label, dist, n) {
  for (let j = 0, p = 0; j < n; j++) {
    for (let i = 0; i < n; i++, p++) {
      let best = dist[p];
      if (best < 2) continue;
      let from = p;
      if (i > 0 && dist[p - 1] + 2 < best) { best = dist[p - 1] + 2; from = p - 1; }
      if (j > 0) {
        if (dist[p - n] + 2 < best) { best = dist[p - n] + 2; from = p - n; }
        if (i > 0 && dist[p - n - 1] + 3 < best) { best = dist[p - n - 1] + 3; from = p - n - 1; }
        if (i < n - 1 && dist[p - n + 1] + 3 < best) { best = dist[p - n + 1] + 3; from = p - n + 1; }
      }
      dist[p] = best;
      label[p] = label[from];
    }
  }
}

/** The second half: towards the first cell. */
function spreadBack(label, dist, n) {
  for (let j = n - 1, p = n * n - 1; j >= 0; j--) {
    for (let i = n - 1; i >= 0; i--, p--) {
      let best = dist[p];
      if (best < 2) continue;
      let from = p;
      if (i < n - 1 && dist[p + 1] + 2 < best) { best = dist[p + 1] + 2; from = p + 1; }
      if (j < n - 1) {
        if (dist[p + n] + 2 < best) { best = dist[p + n] + 2; from = p + n; }
        if (i < n - 1 && dist[p + n + 1] + 3 < best) { best = dist[p + n + 1] + 3; from = p + n + 1; }
        if (i > 0 && dist[p + n - 1] + 3 < best) { best = dist[p + n - 1] + 3; from = p + n - 1; }
      }
      dist[p] = best;
      label[p] = label[from];
    }
  }
}

/** Buffers of one job; jobs of different priority may be half done at the same time, so each brings its own. */
export class Facts {
  constructor(n) {
    const cells = n * n;
    this.n = n;
    this.own = new Uint8Array(cells);               // class of the cell
    this.style = new Uint8Array(cells);             // byte B
    this.label = new Uint16Array(cells);            // nearest building part
    this.dist = new Uint16Array(cells);
    this.wall = new Uint8Array(cells);
    /** For measuring: yield after every step of the loops that otherwise go on for a millisecond. */
    this.each = false;
  }
}

// The loops over cells stand in plain functions: engines do not optimise long generators well.

/** Walls of building part `i`: nearest part, distance (half cells) and nearness of the wall in the cells around them. */
function markWalls(b, i, f, wx, wz, cell) {
  const { n, label, dist, wall } = f;
  const { xz } = b;
  const limit = REACH / cell + 0.2;                 // cells
  const near = Math.ceil(limit);
  const most = limit * limit;
  const scale = (cell / REACH) * 7;
  const from = b.vertStart[b.ringStart[i]];
  const to = b.vertStart[b.ringStart[i] + 1];
  for (let v = from, w = to - 1; v < to; w = v++) {
    const ax = (xz[2 * w] - wx) / cell;
    const az = (xz[2 * w + 1] - wz) / cell;
    const bx = (xz[2 * v] - wx) / cell;
    const bz = (xz[2 * v + 1] - wz) / cell;
    if (Math.max(ax, bx) < -near || Math.min(ax, bx) > n + near || Math.max(az, bz) < -near || Math.min(az, bz) > n + near) continue;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx)) - near);
    const i1 = Math.min(n - 1, Math.ceil(Math.max(ax, bx)) + near);
    const j0 = Math.max(0, Math.floor(Math.min(az, bz)) - near);
    const j1 = Math.min(n - 1, Math.ceil(Math.max(az, bz)) + near);
    const dx = bx - ax;
    const dz = bz - az;
    const ll = 1 / Math.max(1e-6, dx * dx + dz * dz);
    for (let j = j0; j <= j1; j++) {
      // Only the cells of the row within reach of the line.
      let k0 = i0;
      let k1 = i1;
      if (Math.abs(dz) > 0.1) {
        const at = ax + ((j - az) / dz) * dx;
        const wide = limit * Math.sqrt(1 + (dx * dx) / (dz * dz)) + 1;
        k0 = Math.max(i0, Math.floor(at - wide));
        k1 = Math.min(i1, Math.ceil(at + wide));
      }
      const rz = j - az;
      const row = j * n;
      const zz = rz * dz;
      for (let k = k0; k <= k1; k++) {
        const rx = k - ax;
        let s = (rx * dx + zz) * ll;
        s = s < 0 ? 0 : s > 1 ? 1 : s;
        const ex = s * dx - rx;
        const ez = s * dz - rz;
        const dd = ex * ex + ez * ez;
        if (dd > most) continue;
        const p = k + row;
        const d = Math.sqrt(dd);
        const steps = (2 * d + 0.5) | 0;
        if (steps > dist[p]) continue;
        dist[p] = steps;
        label[p] = i;
        const at = d * scale;                       // 0 at the wall, 7 where it counts no more
        if (at < 7) {
          const v = 7 - (at | 0);
          if (v > wall[p]) wall[p] = v;
        }
      }
    }
  }
}

/** Pattern and direction of the paved cells of row `j`. `houses`: remembered byte per building part, 0 = not asked yet. */
function styleRow(world, f, j, what, places, coast, b, houses, wx, wz, cell) {
  const { n, own, style, label, dist } = f;
  const z = wz + j * cell;
  for (let i = 0, p = j * n; i < n; i++, p++) {
    const c = own[p];
    style[p] = 0;
    if (c !== what.plaza && c !== what.concrete) continue;
    const x = wx + i * cell;
    if (c === what.plaza) {
      let best = 1;
      let found = null;
      for (let k = 0; k < places.length; k++) {
        const q = places[k];
        const d = ((q.x - x) * (q.x - x) + (q.z - z) * (q.z - z)) / (q.r * q.r);
        if (d < best) {
          best = d;
          found = q;
        }
      }
      if (found) {
        style[p] = found.byte;
        continue;
      }
      if (coast && coast(x, z) < PROMENADE && world.heightAt(x, z) < PROMENADE_TOP) {
        style[p] = COAST_STYLE;
        continue;
      }
    }
    // Yards: the paving goes with the house.
    const house = label[p];
    const plaza = c === what.plaza;
    if (house === NONE || dist[p] * cell > 80) {
      style[p] = plaza ? PLAZA_YARD : CONCRETE.panels;
      continue;
    }
    if (!houses[house]) houses[house] = 0x10000 | yardOf(b, house);
    style[p] = plaza ? houses[house] & 255 : (houses[house] >> 8) & 255;
  }
}

/** Low byte: what a paved yard of this house looks like, high byte: a cast one. */
function yardOf(b, house) {
  const angle = wallDirection(b, house);
  const at = b.vertStart[b.ringStart[house]];
  const k = hash2(b.mass ? b.mass[house] : Math.round(b.xz[2 * at]), 77);
  const pick = (k >>> 4) % 16;
  const cast = pick < 6 ? CONCRETE.panels : pick < 11 ? CONCRETE.slabs : pick < 14 ? CONCRETE.washed : CONCRETE.terrazzo;
  return packStyle(PLAZA_YARD + (k & 3), angle) | (packStyle(cast, angle) << 8);
}

/** `dist` = 0 where class or pattern of two neighbouring cells differ. */
function markChanges({ n, own, style, dist }) {
  dist.fill(NONE - 8);
  for (let j = 0, p = 0; j < n; j++) {
    for (let i = 0; i < n; i++, p++) {
      if (i + 1 < n && (own[p] !== own[p + 1] || style[p] !== style[p + 1])) dist[p] = dist[p + 1] = 0;
      if (j + 1 < n && (own[p] !== own[p + n] || style[p] !== style[p + n])) dist[p] = dist[p + n] = 0;
    }
  }
}

/** The same along the outline of polygon `p`: the cells miss strips narrower than themselves. */
function markOutline(s, p, { n, own, dist }, wx, wz, cell) {
  const { xz } = s;
  const c = s.cls[p];
  const step = 0.7 * cell;
  const off = 0.75;                                 // cells to either side
  const edge = n - 0.5;
  for (let r = s.ringStart[p]; r < s.ringStart[p + 1]; r++) {
    const last = s.vertStart[r + 1];
    for (let v = s.vertStart[r], w = last - 1; v < last; w = v++) {
      const ax = (xz[2 * w] - wx) / cell + 0.5;
      const az = (xz[2 * w + 1] - wz) / cell + 0.5;
      const bx = (xz[2 * v] - wx) / cell + 0.5;
      const bz = (xz[2 * v + 1] - wz) / cell + 0.5;
      if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > edge || Math.max(az, bz) < 0 || Math.min(az, bz) > edge) continue;
      const dx = bx - ax;
      const dz = bz - az;
      const l = Math.sqrt(dx * dx + dz * dz);
      if (l < 1e-3) continue;
      const nx = (-dz / l) * off;
      const nz = (dx / l) * off;
      const m = Math.ceil((l * cell) / step);
      for (let k = 0; k <= m; k++) {
        const x = ax + (dx * k) / m;
        const z = az + (dz * k) / m;
        if (x < 1 || z < 1 || x >= n - 1 || z >= n - 1) continue;
        const at = (x | 0) + (z | 0) * n;
        if (dist[at] === 0) continue;
        // Two pieces of one class that abut change nothing.
        if (own[((x + nx) | 0) + ((z + nz) | 0) * n] !== c || own[((x - nx) | 0) + ((z - nz) | 0) * n] !== c) dist[at] = 0;
      }
    }
  }
}

/** What the eight cells around `p` tell: the style of paving beside a cell that has none, and the share of them in other families. */
function around({ n, own, style }, p, what, out) {
  const c = own[p];
  const mine = what.family[c];
  let paving = c === what.plaza || c === what.concrete ? style[p] : -1;
  let other = 0;
  for (let dj = -n; dj <= n; dj += n) {
    for (let di = -1; di <= 1; di++) {
      const q = p + di + dj;
      if (what.family[own[q]] !== mine) other++;
      if (paving < 0 && own[q] === what.plaza) paving = style[q];
    }
  }
  out[4 * p + 2] = paving < 0 ? style[p] : paving;
  return Math.min(15, other * 5);
}

function writeRow(f, j, what, low, out, facts, wz, cell, wx) {
  const { n, own, style, dist, wall } = f;
  const { plaza, natural: soft } = what;
  const row = low.row(wz + j * cell);
  const inner = j >= 1 && j < n - 1;
  const step = cell / low.g;
  let u = (wx - low.x) / low.g;
  for (let i = 0, p = j * n; i < n; i++, p++, u += step) {
    const c = own[p];
    const d = inner && i >= 1 && i < n - 1 ? dist[p] : 0;
    const natural = soft[c];
    const s = style[p];
    const near = wall[p];
    out[4 * p + 2] = s;
    const edge = d < 4 && inner && i >= 1 && i < n - 1 ? around(f, p, what, out) : 0;
    if (d >= 2 * (natural ? CALM : CALM_HARD) && !(natural && near)) out[4 * p + 3] |= 128;
    else out[4 * p + 3] &= 127;
    const plain = c === plaza && ((s & 15) < PLAZA.waves || (s & 15) > PLAZA.scales);
    const k = u < 0 ? 0 : u > row.length - 2 ? row.length - 2 : u | 0;
    const t = u - k;
    facts[p] = packFacts(near ? 2 * near + 1 : 0, (15 * (row[k] * (1 - t) + row[k + 1] * t) + 0.5) | 0, plain ? 0 : 15, edge);
  }
}

/**
 * Generator (it yields `true` where it looks at the clock): fills byte B and bit 7 of byte A of `out` (4 bytes a cell; the rest is left alone) and the facts texture.
 * @param {object} world
 * @param {object} tile stream tile
 * @param {{ x0: number, z0: number, cell: number, gutter: number }} grid west and north edge of the square, metres a cell
 * @param {Facts} f with `own` filled
 * @param {{ places: ReturnType<typeof patternPlaces>, plaza: number, concrete: number, sea: number, natural: Uint8Array }} what class ids;
 *   `natural`: 1 for classes without a hard edge, `family`: number of the family of each class
 * @param {Uint8Array} out
 * @param {Uint16Array} facts one number a cell, `packFacts`
 */
export function* fillFacts(world, tile, grid, f, what, out, facts) {
  const { n, label, dist, wall } = f;
  const { x0, z0, cell, gutter } = grid;
  const wx = x0 + (0.5 - gutter) * cell;            // centre of cell 0
  const wz = z0 + (0.5 - gutter) * cell;
  const extent = n * cell;
  let t = performance.now();
  const due = () => f.each || performance.now() - t > 1;

  label.fill(NONE);
  dist.fill(NONE - 8);
  wall.fill(0);
  const b = tile.data && tile.data.bld;
  for (let i = 0; b && i < b.count; i++) {
    markWalls(b, i, f, wx, wz, cell);
    if (i % 16 === 15 && due()) {
      yield true;
      t = performance.now();
    }
  }
  yield;
  spreadOn(label, dist, n);
  yield;
  spreadBack(label, dist, n);
  yield;

  const half = extent / 2;
  const places = what.places.filter((p) => Math.abs(p.x - wx - half) < half + p.r && Math.abs(p.z - wz - half) < half + p.r);
  const coast = seaDistance(world, wx, wz, extent, what.sea);
  yield;
  t = performance.now();
  const houses = new Uint32Array(b ? b.count : 0);
  for (let j = 0; j < n; j++) {
    styleRow(world, f, j, what, places, coast, b, houses, wx, wz, cell);
    if (due()) {
      yield true;
      t = performance.now();
    }
  }
  yield;
  markChanges(f);
  yield;
  t = performance.now();
  const s = tile.data && tile.data.surf;
  for (let p = 0; s && p < s.count; p++) {
    const o = 4 * p;
    if (s.bbox[o] > wx + extent || s.bbox[o + 2] < wx || s.bbox[o + 1] > wz + extent || s.bbox[o + 3] < wz) continue;
    markOutline(s, p, f, wx, wz, cell);
    if (due()) {
      yield true;
      t = performance.now();
    }
  }
  yield;
  spreadOn(label, dist, n);                         // the labels are not needed any more
  yield;
  spreadBack(label, dist, n);
  yield;
  t = performance.now();
  const low = hollows(world, wx, wz, extent);
  if (due()) {
    yield true;
    t = performance.now();
  }
  for (let j = 0; j < n; j++) {
    writeRow(f, j, what, low, out, facts, wz, cell, wx);
    if (due()) {
      yield true;
      t = performance.now();
    }
  }
}

/** Metres to the next sea node, bilinear; null when there is no sea within `PROMENADE` of the square. */
function seaDistance(world, wx, wz, extent, sea) {
  const g = world.gridStep;
  const { xMin, zMin } = world.bounds;
  const pad = Math.ceil(PROMENADE / g) + 1;
  const i0 = Math.floor((wx - xMin) / g) - pad;
  const j0 = Math.floor((wz - zMin) / g) - pad;
  const m = Math.ceil(extent / g) + 2 * pad + 2;
  const dist = new Uint16Array(m * m).fill(NONE - 8);
  let any = false;
  for (let j = 0, p = 0; j < m; j++) {
    for (let i = 0; i < m; i++, p++) {
      const [x, z] = [xMin + (i0 + i) * g, zMin + (j0 + j) * g];
      if (x < xMin || z < zMin || x > world.bounds.xMax || z > world.bounds.zMax) continue;
      if (world.coverAt(x, z) === sea) { dist[p] = 0; any = true; }
    }
  }
  if (!any) return null;
  const none = new Uint16Array(m * m);
  spreadOn(none, dist, m);
  spreadBack(none, dist, m);
  return (x, z) => bilinear(dist, m, (x - xMin) / g - i0, (z - zMin) / g - j0) * (g / 2);
}

function bilinear(a, m, u, v) {
  const i = Math.min(m - 2, Math.max(0, Math.floor(u)));
  const j = Math.min(m - 2, Math.max(0, Math.floor(v)));
  const [s, t] = [u - i, v - j];
  const p = i + j * m;
  return (a[p] * (1 - s) + a[p + 1] * s) * (1 - t) + (a[p + m] * (1 - s) + a[p + m + 1] * s) * t;
}

/** How likely water stands somewhere, 0…1, from the shape of the height field: hollows and flat ground, never a slope. `(x, z) → share`, and `row(z)`. */
export function hollows(world, wx, wz, extent) {
  const g = world.gridStep;
  const { xMin, zMin } = world.bounds;
  const i0 = Math.floor((wx - xMin) / g) - 1;
  const j0 = Math.floor((wz - zMin) / g) - 1;
  const m = Math.ceil(extent / g) + 4;
  const h = new Float32Array((m + 4) * (m + 4));
  const w = m + 4;
  for (let j = 0, p = 0; j < w; j++) for (let i = 0; i < w; i++, p++) h[p] = world.heightAt(xMin + (i0 + i - 2) * g, zMin + (j0 + j - 2) * g);
  const out = new Float32Array(m * m);
  for (let j = 0, q = 0; j < m; j++) {
    for (let i = 0; i < m; i++, q++) {
      const p = i + 2 + (j + 2) * w;
      const close = (h[p - 1] + h[p + 1] + h[p - w] + h[p + w]) / 4 - h[p];
      const wide = (h[p - 2] + h[p + 2] + h[p - 2 * w] + h[p + 2 * w]) / 4 - h[p];
      const ex = h[p + 1] - h[p - 1];
      const ez = h[p + w] - h[p - w];
      const slope = Math.sqrt(ex * ex + ez * ez) / (2 * g);
      const flat = Math.min(1, Math.max(0, (0.05 - slope) / 0.035));
      out[q] = flat * Math.min(1, Math.max(0, 0.42 + close / 0.09 + wide / 0.3));
    }
  }
  const at = (x, z) => bilinear(out, m, (x - xMin) / g - i0, (z - zMin) / g - j0);
  const line = new Float32Array(m);
  /** Values at the nodes along x for one z: what lies between two of them is their mix. The array is written anew by each call. */
  at.row = (z) => {
    const v = (z - zMin) / g - j0;
    const j = Math.min(m - 2, Math.max(0, Math.floor(v)));
    const t = v - j;
    for (let i = 0; i < m; i++) line[i] = out[i + j * m] * (1 - t) + out[i + (j + 1) * m] * t;
    return line;
  };
  at.g = g;
  at.x = xMin + i0 * g;
  return at;
}

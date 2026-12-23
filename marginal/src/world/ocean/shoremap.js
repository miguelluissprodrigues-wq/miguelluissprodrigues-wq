/**
 * What the sea needs to know about the coast, built once from the world height and cover grids
 * (three-free but for the half-float conversion):
 *
 * - depth texture, one texel per 5 m node: metres below sea level, negative on land;
 * - shore map, one texel per 10 m (every second node), RGBA8:
 *   R exposure to the Atlantic swell, G sandiness of the shore nearby, B distance to the shore
 *   (0…510 m), A openness to wind waves.
 *
 * Exposure comes from sweeping the sea from the directions swell arrives from; land stops it, and
 * a little lateral spreading lets it bend round headlands and breakwaters.
 */
import { DataUtils } from 'three';

const DIRS = [                                      // where waves come from, share of the swell
  { x: -1, z: 0, swell: 0.38 },                     // W
  { x: -1, z: -1, swell: 0.38 },                    // NW
  { x: -1, z: 1, swell: 0.22 },                     // SW
  { x: 0, z: 1, swell: 0.13 },                      // S
  { x: 1, z: 1, swell: 0.12 },                      // SE: the little that finds its way into Cascais bay
  { x: 1, z: 0, swell: 0 },
  { x: 1, z: -1, swell: 0 },
  { x: 0, z: -1, swell: 0 },
];
const MIX = 0.7;                                    // sandiness: radius of the shores that count, per distance from them
const MIX_MAX = 24;                                 // cells
const SPREAD = 0.13;                                // share that leaks to each side per cell
const DEEP = 15;                                    // m, off the edge of the world
const BLEND = 1500;                                 // m over which the edge values give way to open sea
const OUT_E = 0.9;                                  // exposure of the open sea

/** Depth as half floats, a job. @returns {Generator<void, Uint16Array>} */
export function* depthTexels(world) {
  const { heightGrid, manifest } = world;
  const { scale, offset } = manifest.grid;
  const lut = new Uint16Array(65536);
  for (let v = 0; v < 65536; v++) {
    const d = Math.min(Math.max(-(v * scale + offset), -60), 60);
    const half = DataUtils.toHalfFloat(d);          // cut off, not rounded: the next one may be nearer
    lut[v] = Math.abs(DataUtils.fromHalfFloat(half + 1) - d) < Math.abs(DataUtils.fromHalfFloat(half) - d) ? half + 1 : half;
  }
  yield;
  const out = new Uint16Array(heightGrid.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = lut[heightGrid[i]];
    if ((i & 0x3ffff) === 0x3ffff) yield;
  }
  return out;
}

/**
 * Build the shore map, a job.
 * @returns {Generator<void, { data: Uint8Array, w: number, h: number, step: number }>}
 */
export function* shoreTexels(world) {
  const { gridW, gridH, heightGrid, coverGrid, ids, manifest } = world;
  const { scale, offset } = manifest.grid;
  const zero = Math.round(-offset / scale);         // v of sea level
  const w = ((gridW - 1) >> 1) + 1;
  const h = ((gridH - 1) >> 1) + 1;
  const n = w * h;
  const water = new Uint8Array(n);                  // 1 open water, 0 land in the cell
  const sand = new Uint8Array(n);
  const { sand: SAND, dune: DUNE } = ids.surface;
  for (let j = 0, c = 0; j < h; j++) {
    const gj = 2 * j;
    const b0 = gj > 0 ? gj - 1 : 0;
    const b1 = gj < gridH - 1 ? gj + 1 : gj;
    for (let i = 0; i < w; i++, c++) {
      const gi = 2 * i;
      const a0 = gi > 0 ? gi - 1 : 0;
      const a1 = gi < gridW - 1 ? gi + 1 : gi;
      let land = 0;
      let sandy = 0;
      for (let b = b0; b <= b1; b++) {
        for (let p = a0 + b * gridW; p <= a1 + b * gridW; p++) {
          if (heightGrid[p] < zero) continue;
          land++;
          if (coverGrid[p] === SAND || coverGrid[p] === DUNE) sandy++;
        }
      }
      const centre = heightGrid[gi + gj * gridW] >= zero;
      water[c] = centre || land > 1 ? 0 : 1;
      sand[c] = land && 2 * sandy >= land ? 255 : 0;
    }
    if ((j & 15) === 15) yield;
  }

  const swell = new Float32Array(n);
  const open = new Float32Array(n);
  yield;
  // One cell of open sea all round, so that the sweep needs no tests at the border.
  const e = new Float32Array((w + 2) * (h + 2)).fill(1);
  yield;
  for (const dir of DIRS) {
    yield* sweep(e, water, w, h, dir.x, dir.z);
    for (let j = 0; j < h; j++) {
      const row = j * w;
      const pad = (j + 1) * (w + 2) + 1;
      for (let i = 0; i < w; i++) {
        swell[row + i] += dir.swell * e[pad + i];
        open[row + i] += 0.125 * e[pad + i];
      }
      if ((j & 31) === 31) yield;
    }
  }
  yield* fillShore([swell, open], water, w, h);

  // Nearest land cell of every sea cell, by two passes of neighbour propagation.
  yield;
  const from = new Int32Array(n).fill(-1);
  yield;
  const fromI = new Int16Array(n);
  const fromJ = new Int16Array(n);
  yield;
  const dist = new Float32Array(n).fill(1e9);       // cells, squared
  yield;
  for (let c = 0; c < n; c++) {
    if (!water[c]) {
      from[c] = c;
      fromI[c] = c % w;
      fromJ[c] = (c / w) | 0;
      dist[c] = 0;
    }
    if ((c & 0x1ffff) === 0x1ffff) yield;
  }
  const reach = (c, i, j, m) => {
    if (from[m] < 0) return;
    const di = fromI[m] - i;
    const dj = fromJ[m] - j;
    const d = di * di + dj * dj;
    if (d < dist[c]) {
      dist[c] = d;
      from[c] = from[m];
      fromI[c] = fromI[m];
      fromJ[c] = fromJ[m];
    }
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const c = i + j * w;
      if (i > 0) reach(c, i, j, c - 1);
      if (j > 0) {
        reach(c, i, j, c - w);
        if (i > 0) reach(c, i, j, c - w - 1);
        if (i < w - 1) reach(c, i, j, c - w + 1);
      }
    }
    if ((j & 15) === 15) yield;
  }
  for (let j = h - 1; j >= 0; j--) {
    for (let i = w - 1; i >= 0; i--) {
      const c = i + j * w;
      if (i < w - 1) reach(c, i, j, c + 1);
      if (j < h - 1) {
        reach(c, i, j, c + w);
        if (i > 0) reach(c, i, j, c + w - 1);
        if (i < w - 1) reach(c, i, j, c + w + 1);
      }
    }
    if ((j & 15) === 0) yield;
  }

  // Of the nearest shore alone, beach would turn into rock along straight lines out to sea. Average the
  // sea cells around, farther the farther out: sums over rectangles from the origin give any box at once.
  const sandy = (q) => (from[q] >= 0 ? sand[from[q]] : 0);
  const p1 = w + 1;
  yield;
  const sums = new Int32Array(p1 * (h + 1));        // sandy sea cells
  yield;
  const cells = new Int32Array(p1 * (h + 1));       // sea cells
  yield;
  for (let j = 0; j < h; j++) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < w; i++) {
      const c = i + j * w;
      if (water[c]) {
        b++;
        if (sandy(c)) a++;
      }
      const m = i + 1 + (j + 1) * p1;
      sums[m] = sums[m - p1] + a;
      cells[m] = cells[m - p1] + b;
    }
    if ((j & 15) === 15) yield;
  }
  const box = (f, i0, j0, i1, j1) => f[i1 + j1 * p1] - f[i0 + j1 * p1] - f[i1 + j0 * p1] + f[i0 + j0 * p1];

  const data = new Uint8Array(4 * n);
  const step = 2 * manifest.grid.step;
  yield;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const c = i + j * w;
      const i0 = i > 0 ? c - 1 : c;
      const i1 = i < w - 1 ? c + 1 : c;
      const j0 = j > 0 ? c - w : c;
      const j1 = j < h - 1 ? c + w : c;
      // Inland: nothing of the sea is near enough to be sampled together with it.
      if (!water[c] && swell[c] + swell[i0] + swell[i1] + swell[j0] + swell[j1] + open[c] === 0 && water[i0] + water[i1] + water[j0] + water[j1] === 0) continue;
      const blur = (f) => 0.4 * f[c] + 0.15 * (f[i0] + f[i1] + f[j0] + f[j1]);
      data[4 * c] = Math.min(255, Math.round(255 * blur(swell)));
      const r = Math.min(Math.round(MIX * Math.sqrt(dist[c])), MIX_MAX);
      if (r < 2) data[4 * c + 1] = Math.round(0.4 * sandy(c) + 0.15 * (sandy(i0) + sandy(i1) + sandy(j0) + sandy(j1)));
      else {
        const a0 = Math.max(i - r, 0);
        const b0 = Math.max(j - r, 0);
        const a1 = Math.min(i + r + 1, w);
        const b1 = Math.min(j + r + 1, h);
        data[4 * c + 1] = Math.round(255 * box(sums, a0, b0, a1, b1) / box(cells, a0, b0, a1, b1));
      }
      data[4 * c + 2] = Math.min(255, Math.round(Math.sqrt(dist[c]) * step / 2));
      data[4 * c + 3] = Math.min(255, Math.round(255 * blur(open)));
    }
    if ((j & 7) === 7) yield;
  }
  return { data, w, h, step };
}

/**
 * Waves from one direction (−1, 0 or 1 per axis) across the padded field `e`: each cell takes what its
 * upwind neighbour and the two beside that one pass on; land passes nothing.
 */
function* sweep(e, water, w, h, dx, dz) {
  const p = w + 2;
  const middle = dx + dz * p;
  // The two neighbours beside the upwind one, seen from the cell.
  const a = dx === 0 ? dz * p - 1 : dz === 0 ? dx - p : dx;
  const b = dx === 0 ? dz * p + 1 : dz === 0 ? dx + p : dz * p;
  const si = dx > 0 ? -1 : 1;
  const sj = dz > 0 ? -1 : 1;
  const keep = 1 - 2 * SPREAD;
  // Westerlies and easterlies need the whole column upwind of them first.
  const byColumn = dz === 0;
  const outer = byColumn ? w : h;
  const inner = byColumn ? h : w;
  for (let m = 0; m < outer; m++) {
    for (let k = 0; k < inner; k++) {
      const i = byColumn ? (si > 0 ? m : w - 1 - m) : (si > 0 ? k : w - 1 - k);
      const j = byColumn ? k : (sj > 0 ? m : h - 1 - m);
      const c = i + 1 + (j + 1) * p;
      e[c] = water[i + j * w] ? keep * e[c + middle] + SPREAD * (e[c + a] + e[c + b]) : 0;
    }
    if ((m & 63) === 63) yield;
  }
}

/** Give the cells at the water's edge, which the sweeps count as land, the value of the sea beside them. */
function* fillShore(fields, water, w, h) {
  const known = water.slice();
  for (let pass = 1; pass <= 3; pass++) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const c = i + j * w;
        if (known[c]) continue;
        if (i > 0 && j > 0 && i < w - 1 && j < h - 1 && !(known[c - 1] | known[c + 1] | known[c - w] | known[c + w]
          | known[c - w - 1] | known[c - w + 1] | known[c + w - 1] | known[c + w + 1])) continue;
        let count = 0;
        let s0 = 0;
        let s1 = 0;
        for (let b = Math.max(j - 1, 0); b <= Math.min(j + 1, h - 1); b++) {
          for (let a = Math.max(i - 1, 0); a <= Math.min(i + 1, w - 1); a++) {
            const m = a + b * w;
            if (!known[m] || known[m] > pass) continue;
            count++;
            s0 += fields[0][m];
            s1 += fields[1][m];
          }
        }
        if (!count) continue;
        fields[0][c] = s0 / count;
        fields[1][c] = s1 / count;
        known[c] = pass + 1;
      }
      if ((j & 31) === 31) yield;
    }
  }
}

/** GLSL twin of `ShoreMap.sample`: `vec4 seaShore(vec2 p, out float d)` → exposure, sand, distance m, openness. */
export const shoreGlsl = /* glsl */`
uniform sampler2D uDepth;
uniform sampler2D uShore;
uniform vec4 uWorldRect;      // xMin, zMin, xMax, zMax
uniform vec4 uGrid;           // 1 / size of the depth grid in m, 1 / its texels
uniform vec4 uShoreGrid;
vec4 seaShore(vec2 p, out float d) {
  vec2 q = max(max(uWorldRect.xy - p, p - uWorldRect.zw), 0.0);
  float off = smoothstep(0.0, ${BLEND.toFixed(1)}, max(q.x, q.y));
  vec2 c = clamp(p, uWorldRect.xy, uWorldRect.zw) - uWorldRect.xy;
  d = mix(textureLod(uDepth, c * uGrid.xy + 0.5 * uGrid.zw, 0.0).r, ${DEEP.toFixed(1)}, off);
  vec4 s = textureLod(uShore, c * uShoreGrid.xy + 0.5 * uShoreGrid.zw, 0.0);
  s.b *= 510.0;
  return mix(s, vec4(${OUT_E}, 0.0, 510.0, 1.0), off);
}
float seaSand(vec2 p) {          // sandiness alone, inside the world
  vec2 c = clamp(p, uWorldRect.xy, uWorldRect.zw) - uWorldRect.xy;
  return textureLod(uShore, c * uShoreGrid.xy + 0.5 * uShoreGrid.zw, 0.0).g;
}
`;

/** CPU side of the two textures. */
export class ShoreMap {
  /** @param {object} world @param {{ data: Uint8Array, w: number, h: number, step: number }} shore */
  constructor(world, shore) {
    this.world = world;
    this.shore = shore;
    const { xMin, xMax, zMin, zMax } = world.bounds;
    this.rect = [xMin, zMin, xMax, zMax];
    /** Filled by `sample`: depth m, exposure, sandiness, openness. */
    this.d = 0;
    this.e = 0;
    this.s = 0;
    this.o = 0;
  }

  /** Bilinear lookup of both maps, as the shader does it. Results in the fields; no allocation. */
  sample(x, z) {
    const { rect, shore, world } = this;
    const { heightGrid, gridW, gridH, gridStep } = world;
    const { scale, offset } = world.manifest.grid;
    const off = Math.max(rect[0] - x, x - rect[2], rect[1] - z, z - rect[3], 0);
    const cx = Math.min(Math.max(x, rect[0]), rect[2]) - rect[0];
    const cz = Math.min(Math.max(z, rect[1]), rect[3]) - rect[1];

    let fx = cx / gridStep;
    let fz = cz / gridStep;
    let i = Math.min(Math.floor(fx), gridW - 2);
    let j = Math.min(Math.floor(fz), gridH - 2);
    fx -= i;
    fz -= j;
    let p = i + j * gridW;
    const v = (1 - fz) * ((1 - fx) * heightGrid[p] + fx * heightGrid[p + 1])
      + fz * ((1 - fx) * heightGrid[p + gridW] + fx * heightGrid[p + gridW + 1]);
    this.d = -(v * scale + offset);

    fx = cx / shore.step;
    fz = cz / shore.step;
    i = Math.min(Math.floor(fx), shore.w - 2);
    j = Math.min(Math.floor(fz), shore.h - 2);
    fx -= i;
    fz -= j;
    p = 4 * (i + j * shore.w);
    const row = 4 * shore.w;
    const a = (1 - fx) * (1 - fz) / 255;
    const b = fx * (1 - fz) / 255;
    const c = (1 - fx) * fz / 255;
    const e = fx * fz / 255;
    const { data } = shore;
    this.e = a * data[p] + b * data[p + 4] + c * data[p + row] + e * data[p + row + 4];
    this.s = a * data[p + 1] + b * data[p + 5] + c * data[p + row + 1] + e * data[p + row + 5];
    this.o = a * data[p + 3] + b * data[p + 7] + c * data[p + row + 3] + e * data[p + row + 7];

    if (off > 0) {
      const t = Math.min(off / BLEND, 1);
      const m = t * t * (3 - 2 * t);
      this.d += (DEEP - this.d) * m;
      this.e += (OUT_E - this.e) * m;
      this.s -= this.s * m;
      this.o += (1 - this.o) * m;
    }
    return this;
  }
}

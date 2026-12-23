/**
 * What roads collect: manholes, gullies at the kerb, chamber covers, repaired trenches along the street, cracks sealed with
 * tar, oil in parking bays, tyre marks before stop lines, fallen leaves. Placed by rule along the road graph, seeded by edge and
 * place, so that a street always looks the same; cut along the triangles of the ground, one batch, near quadrants only.
 * `placeDecals` and `drapeDecal` are pure and run in Node.
 */
import { Batch } from '../buildings/batch.js';

/** Kind codes; 0…3 are the cells of the `covers` layer, 4…7 those of `spills` of the material library. */
export const KIND = { manhole: 0, gully: 1, chamber: 2, crack: 3, oil: 4, tyre: 5, leaves: 6, damp: 7, trench: 8 };

/** share: how many of the less important ones are kept; kinds: what is drawn; reach: metres to which small things are drawn. */
const LEVELS = {
  few: { share: 0.6, kinds: ['manhole', 'gully', 'trench'], reach: 60 },
  half: { share: 0.55, kinds: Object.keys(KIND), reach: 110 },
  full: { share: 1, kinds: Object.keys(KIND), reach: 150 },
};

function hash(a, b, c) {
  let h = Math.imul((a | 0) + 32768, 1597334677) ^ Math.imul((b | 0) + 32768, 3812015801) ^ Math.imul((c | 0) + 7, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generator that returns the decals whose middle lies in a square.
 * @param {object} world
 * @param {object} tile stream tile
 * @param {number} q quadrant
 * @param {number} x0 @param {number} z0 @param {number} span metres
 * @param {number} share 0…1 of trenches, cracks and spills that are kept
 * @returns {Generator<void, { kind: number, x: number, z: number, ux: number, uz: number, half: number, wide: number, seed: number }[]>}
 *   `ux, uz`: direction of the length; `half`, `wide`: half length and half width in metres
 */
export function* placeDecals(world, tile, q, x0, z0, span, share = 1) {
  const { roads } = world;
  const ids = world.ids.surface;
  const surface = world.classes.surface;
  const out = [];
  const inside = (x, z) => x >= x0 && z >= z0 && x < x0 + span && z < z0 + span;
  const put = (kind, x, z, ux, uz, half, wide, seed) => out.push({ kind: KIND[kind], x, z, ux, uz, half, wide, seed });
  const road = (x, z) => {
    const c = world.surfaceAt(x, z);
    return c === ids.asphalt || c === ids.parking;
  };
  const paved = (x, z) => surface[world.surfaceAt(x, z)].family === 'hardscape';
  const at = [0, 0, 0];
  const dir = [0, 0];
  if (roads) {
    const e = roads.edges;
    const skip = roads.flagMask('unpaved', 'bridge', 'tunnel', 'circuit', 'garage');
    for (const edge of roads.edgesNear(x0 + span / 2, z0 + span / 2, span * 0.71 + 2)) {
      if ((e.flags[edge] & skip) || e.level[edge]) continue;
      const length = e.length[edge];
      const w = e.width[edge] / 2;
      /** Place of edge coordinates (s, o): fills `at` and `dir`; false outside the square. */
      const go = (s, o) => {
        roads.pointAlong(edge, s, at, o);
        roads.tangentAlong(edge, s, dir);
        return inside(at[0], at[1]);
      };
      // Covers in one lane, away from the wheels.
      const lane = Math.max(0.9, w * 0.5) * (hash(edge, 0, 1) < 0.5 ? 1 : -1);
      for (let k = 0, s = 6 + 22 * hash(edge, 0, 2); s < length - 4; k++, s += 26 + 18 * hash(edge, k, 3)) {
        const o = w < 2 ? 0 : lane + 0.5 * (hash(edge, k, 4) - 0.5);
        if (go(s, o) && road(at[0], at[1])) put('manhole', at[0], at[1], dir[0], dir[1], 0.36, 0.36, hash(edge, k, 5));
      }
      // Grates at both kerbs, where there is a pavement beside them.
      for (const side of [-1, 1]) {
        for (let k = 0, s = 4 + 24 * hash(edge, side, 6); s < length - 3; k++, s += 24 + 12 * hash(edge, k, 7 + side)) {
          let kerb = 0;
          for (let o = w - 1.2; o < w + 2.4 && !kerb; o += 0.3) {
            go(s, side * o);
            if (paved(at[0], at[1])) kerb = o;
          }
          if (kerb < 1.4 || !go(s, side * (kerb - 0.62))) continue;
          if (road(at[0], at[1])) put('gully', at[0], at[1], dir[0], dir[1], 0.34, 0.22, hash(edge, k, 9 + side));
        }
        for (let k = 0, s = 12 + 60 * hash(edge, side, 12); s < length - 3; k++, s += 55 + 60 * hash(edge, k, 13 + side)) {
          if (go(s, side * (w + 1.1 + 0.4 * hash(edge, k, 15))) && paved(at[0], at[1])) put('chamber', at[0], at[1], dir[0], dir[1], 0.5, 0.36, hash(edge, k, 16 + side));
        }
      }
      // Trenches: along the street for gas and water, across it for a house.
      for (let k = 0, s = 70 * hash(edge, 0, 20); s < length - 6; k++, s += 45 + 120 * hash(edge, k, 21)) {
        if (hash(edge, k, 22) > 0.62 * share) continue;
        const across = hash(edge, k, 23) < 0.4;
        const o = across ? 0 : (hash(edge, k, 24) - 0.5) * 1.3 * w;
        const l = across ? w * (hash(edge, k, 25) < 0.5 ? 0.5 : 0.96) : Math.min((length - s) / 2, 3 + 14 * hash(edge, k, 26));
        const wide = 0.32 + 0.3 * hash(edge, k, 27);
        const seed = hash(edge, k, 28);
        if (across) {
          if (go(s, o) && road(at[0], at[1])) put('trench', at[0], at[1], -dir[1], dir[0], l, wide, seed);
          continue;
        }
        // Follows the bends in pieces of up to 12 m that share their seams (`seed` + 1: no end on this side).
        const pieces = Math.ceil((2 * l) / 12);
        for (let p = 0; p < pieces; p++) {
          const step = (2 * l) / pieces;
          const a = [...roads.pointAlong(edge, s + p * step, at, o)];
          const b = roads.pointAlong(edge, s + (p + 1) * step, at, o);
          const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
          const m = Math.hypot(dx, dz);
          const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          if (m > 0.5 && inside(mx, mz) && road(mx, mz)) {
            put('trench', mx, mz, dx / m, dz / m, m / 2, wide, seed);
            out[out.length - 1].open = (p > 0 ? 1 : 0) | (p < pieces - 1 ? 2 : 0);
          }
        }
      }
      for (let k = 0, s = 30 * hash(edge, 0, 30); s < length - 3; k++, s += 16 + 40 * hash(edge, k, 31)) {
        if (hash(edge, k, 32) > 0.6 * share || !go(s, (hash(edge, k, 33) - 0.5) * 1.2 * w) || !road(at[0], at[1])) continue;
        const turn = 6.2832 * hash(edge, k, 34);
        const size = 1.1 + 1.3 * hash(edge, k, 35);
        put('crack', at[0], at[1], Math.cos(turn), Math.sin(turn), size, size * 0.8, hash(edge, k, 36));
      }
      yield;
      // Braking for the stop line.
      for (const de of [2 * edge, 2 * edge + 1]) {
        const r = roads.controlRecord(de);
        if (r < 0 || length < 14 || !roads.laneCount(de)) continue;
        const back = de & 1 ? 1 : -1;               // away from the line, along a→b
        for (let k = 0; k < roads.laneCount(de); k++) {
          if (hash(de, k, 40) > 0.75 * share) continue;
          const l = 2.2 + 2.6 * hash(de, k, 41);
          const s = roads.controls.s[r] + back * (l + 0.6 + 5 * hash(de, k, 42));
          if (s < l || s > length - l || !go(s, roads.laneOffset(de, k) + 0.3 * (hash(de, k, 43) - 0.5)) || !road(at[0], at[1])) continue;
          put('tyre', at[0], at[1], -back * dir[0], -back * dir[1], l, 1.45, hash(de, k, 44));
        }
      }
    }
    yield;
  }
  const { parking, trees, props } = tile.data;
  if (parking) {
    for (let i = parking.qStart[q]; i < parking.qStart[q + 1]; i++) {
      if (hash(i, tile.ix, 50 + tile.iz) > 0.34 * share) continue;
      const turn = 6.2832 * hash(i, tile.ix, 51);
      const [x, z] = [parking.xz[2 * i] + 0.9 * (hash(i, 1, 52) - 0.5), parking.xz[2 * i + 1] + 0.9 * (hash(i, 2, 52) - 0.5)];
      const size = 0.45 + 0.6 * hash(i, 3, 53);
      if (surface[world.surfaceAt(x, z)].family === 'road') put('oil', x, z, Math.cos(turn), Math.sin(turn), size, size, hash(i, 4, 54));
    }
  }
  yield;
  if (trees) {
    for (let i = trees.qStart[q]; i < trees.qStart[q + 1]; i++) {
      if (hash(i, tile.ix, 60 + tile.iz) > 0.45 * share) continue;
      const [x, z] = [trees.xz[2 * i], trees.xz[2 * i + 1]];
      const turn = 6.2832 * hash(i, 1, 61);
      const r = 1.6 + 1.2 * hash(i, 2, 62);
      const [px, pz] = [x + 1.6 * Math.cos(turn), z + 1.6 * Math.sin(turn)];
      const f = surface[world.surfaceAt(px, pz)].family;
      if (f === 'road' || f === 'hardscape') put('leaves', px, pz, Math.cos(turn * 3), Math.sin(turn * 3), r, r, hash(i, 3, 63));
    }
  }
  if (props) {
    const wet = new Set([world.ids.propType.recycling, world.ids.propType.bin]);
    for (let i = props.qStart[q]; i < props.qStart[q + 1]; i++) {
      if (!wet.has(props.type[i]) || hash(i, tile.ix, 70) > 0.7 * share) continue;
      const [x, z] = [props.xz[2 * i], props.xz[2 * i + 1]];
      if (paved(x, z)) put('damp', x, z, 1, 0, 0.9, 0.7, hash(i, 1, 71));
    }
  }
  return out;
}

/** Part of a convex polygon (x, z, …) where a·x + b·z ≤ c. */
function clip(poly, a, b, c) {
  const out = [];
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const d0 = a * poly[j] + b * poly[j + 1] - c;
    const d1 = a * poly[i] + b * poly[i + 1] - c;
    if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
      const t = d0 / (d0 - d1);
      out.push(poly[j] + (poly[i] - poly[j]) * t, poly[j + 1] + (poly[i + 1] - poly[j + 1]) * t);
    }
    if (d1 <= 0) out.push(poly[i], poly[i + 1]);
  }
  return out;
}

/** `emit(part)` for the pieces of a decal that lie on one triangle of the height field each. */
export function drapeDecal(world, d, emit) {
  const [lx, lz, wx, wz] = [d.ux * d.half, d.uz * d.half, -d.uz * d.wide, d.ux * d.wide];
  const poly = [d.x - lx - wx, d.z - lz - wz, d.x + lx - wx, d.z + lz - wz, d.x + lx + wx, d.z + lz + wz, d.x - lx + wx, d.z - lz + wz];
  const g = world.gridStep;
  const { xMin, zMin } = world.bounds;
  const xs = [poly[0], poly[2], poly[4], poly[6]];
  const zs = [poly[1], poly[3], poly[5], poly[7]];
  const j1 = Math.floor((Math.max(...zs) - zMin) / g);
  const i1 = Math.floor((Math.max(...xs) - xMin) / g);
  for (let j = Math.floor((Math.min(...zs) - zMin) / g); j <= j1; j++) {
    const top = zMin + j * g;
    const row = clip(clip(poly, 0, -1, -top), 0, 1, top + g);
    if (row.length < 6) continue;
    for (let i = Math.floor((Math.min(...xs) - xMin) / g); i <= i1; i++) {
      const left = xMin + i * g;
      const cell = clip(clip(row, -1, 0, -left), 1, 0, left + g);
      if (cell.length < 6) continue;
      const diagonal = left + top + g;              // the triangles meet along x + z = const (R4)
      for (const side of [1, -1]) {
        const part = clip(cell, side, side, side * diagonal);
        if (part.length >= 6) emit(part);
      }
    }
  }
}

/**
 * Generator that turns decals into a piece for `Batch.addSteps`: `aBox` = place in the decal along and across, and its half
 * length and width, metres; `aKind` = kind, seed, direction of the length (1/255 turn), bits of open ends. Null when empty.
 */
export function* decalPiece(world, list, kinds) {
  const corners = [];
  const index = [];
  const n = [0, 1, 0];
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let count = 0;
  let k = 0;
  for (const d of list) {
    if (!kinds.includes(d.kind)) continue;
    const turn = Math.round((((Math.atan2(d.uz, d.ux) / (2 * Math.PI)) % 1) + 1) * 255) % 255;
    drapeDecal(world, d, (part) => {
      const m = part.length / 2;
      let [cx, cz] = [0, 0];
      for (let i = 0; i < m; i++) { cx += part[2 * i] / m; cz += part[2 * i + 1] / m; }
      world.normalAt(cx, cz, n);
      const first = count;
      let area = 0;
      for (let i = 0; i < m; i++) {
        const [x, z] = [part[2 * i], part[2 * i + 1]];
        const o = (i + 1) % m;
        area += x * part[2 * o + 1] - part[2 * o] * z;
        const y = world.heightAt(x, z) + 0.006;
        corners.push([x, y, z, n[0], n[1], n[2], (x - d.x) * d.ux + (z - d.z) * d.uz, -(x - d.x) * d.uz + (z - d.z) * d.ux, d, turn]);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.min(box[2], z);
        box[3] = Math.max(box[3], x); box[4] = Math.max(box[4], y); box[5] = Math.max(box[5], z);
        count++;
      }
      if (Math.abs(area) < 1e-4) return;
      for (let i = 2; i < m; i++) {
        if (area < 0) index.push(first, first + i - 1, first + i);
        else index.push(first, first + i, first + i - 1);
      }
    });
    if (++k % 24 === 0) yield;
  }
  if (!index.length) return null;
  const position = new Float32Array(3 * count);
  const normal = new Int8Array(4 * count);
  const aBox = new Float32Array(4 * count);
  const aKind = new Uint8Array(4 * count);
  for (let i = 0; i < count; i++) {
    const [x, y, z, nx, ny, nz, s, o, d, turn] = corners[i];
    position.set([x, y, z], 3 * i);
    normal.set([Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127), 0], 4 * i);
    aBox.set([s, o, d.half, d.wide], 4 * i);
    aKind.set([d.kind, Math.floor(d.seed * 255), turn, d.open || 0], 4 * i);
  }
  return {
    vertices: count, index: count > 65535 ? new Uint32Array(index) : new Uint16Array(index), box,
    attributes: {
      position: { array: position, itemSize: 3, normalized: false }, normal: { array: normal, itemSize: 4, normalized: true },
      aBox: { array: aBox, itemSize: 4, normalized: false }, aKind: { array: aKind, itemSize: 4, normalized: false },
    },
  };
}

function decalMaterial(ctx, lib, low, reach) {
  const { gfx } = ctx;
  const material = gfx.litMaterial({ transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.name = 'terrain.decals';
  return gfx.extendMaterial(material, {
    key: `terrain.decals.${low ? 'low' : 'full'}`,
    uniforms: { ...lib.uniforms, uWetness: gfx.uniforms.uWetness, uTerReach: { value: reach } },
    vertexHead: 'attribute vec4 aBox; attribute vec4 aKind; varying vec4 vDecBox; flat varying vec4 vDecKind; varying vec3 vDecN;',
    vertexTransform: 'vDecBox = aBox; vDecKind = aKind; vDecN = normal;',
    fragmentHead: `
${lib.glsl}
varying vec4 vDecBox; flat varying vec4 vDecKind; varying vec3 vDecN;
uniform float uWetness; uniform float uTerReach;
vec3 decTilt;`,
    fragmentColor: `
{
  int kind = int(vDecKind.x + 0.5);
  float seed = vDecKind.y / 255.0;
  float turn = vDecKind.z / 255.0 * 6.2831853;
  vec2 at = vDecBox.xy;
  vec2 half_ = vDecBox.zw;
  float px = max(length(dFdx(at)), length(dFdy(at)));
  float dist = distance(vGfxWorldPos, cameraPosition);
  vec2 dx = dFdx(at) / half_ * 0.25;
  vec2 dy = dFdy(at) / half_ * 0.25;
  vec3 c;
  float alpha;
  float rough = 0.9;
  float metal = 0.0;
  vec2 slope = vec2(0.0);
  vec2 wp = vGfxWorldPos.xz;
  if (kind == ${KIND.trench}) {
    // New asphalt with a seam of tar around it; it has sunk a little.
    vec4 t = matTexGrad(MAT_ASPHALT, wp / 1.7 + seed, dFdx(wp) / 1.7, dFdy(wp) / 1.7);
    vec4 m = matTexGrad(MAT_NOISE, wp / 9.0, dFdx(wp) / 9.0, dFdy(wp) / 9.0);
    int open_ = int(vDecKind.w + 0.5);
    vec2 rim = half_ - abs(at);
    if ((open_ & 1) != 0 && at.x < 0.0 || (open_ & 2) != 0 && at.x > 0.0) rim.x = 9.0;
    float edge = min(rim.x, rim.y) - 0.035 * m.a;
    float w = max(px, 0.012);
    alpha = smoothstep(-w, w, edge) * 0.96;
    float seam = smoothstep(0.05 + w, 0.02, edge) * smoothstep(0.25, 0.05, px);
    float age = fract(seed * 7.3);
    c = mix(vec3(0.034, 0.034, 0.036), vec3(0.105, 0.105, 0.104), age) * (0.75 + 0.5 * m.b);
    c *= 1.0 + 0.75 * (t.r - 0.5);
    c = mix(c, vec3(0.014), seam * (0.9 - 0.5 * age));
    rough = 0.92 - 0.3 * seam;
    slope = matSlope(t) * 0.5;
  } else {
    vec2 uv = clamp(at / half_, -0.985, 0.985) * 0.25 + 0.25 + 0.5 * vec2(float(kind & 1), float((kind >> 1) & 1));
    vec4 t = matTexGrad(kind < 4 ? MAT_COVERS : MAT_SPILLS, uv, dx, dy);
    alpha = t.g;
    float near_ = smoothstep(uTerReach, uTerReach * 0.6, dist);
    slope = matSlope(t) * (kind < 3 ? 1.6 : 0.7);
    if (kind == ${KIND.manhole} || kind == ${KIND.gully}) {
      c = mix(vec3(0.115, 0.103, 0.092), vec3(0.13, 0.085, 0.055), 0.6 * step(0.6, seed)) * (0.3 + 1.4 * t.r);
      rough = 0.55; metal = 0.45;
      alpha *= near_;
    } else if (kind == ${KIND.chamber}) {
      c = vec3(0.27, 0.255, 0.225) * (0.25 + 1.4 * t.r) * (0.75 + 0.4 * seed);
      rough = 0.75; metal = 0.1;
      alpha *= near_;
    } else if (kind == ${KIND.crack}) {
      c = vec3(0.017, 0.017, 0.018) * (0.6 + 1.4 * t.r);
      rough = 0.5; alpha *= 0.85;
    } else if (kind == ${KIND.oil}) {
      c = vec3(0.022, 0.020, 0.018); rough = 0.42; alpha *= (0.45 + 0.4 * seed) * near_;
    } else if (kind == ${KIND.tyre}) {
      c = vec3(0.016); rough = 0.75; alpha *= 0.3 + 0.35 * seed;
    } else if (kind == ${KIND.leaves}) {
      c = mix(vec3(0.42, 0.24, 0.08), vec3(0.30, 0.27, 0.10), seed) * (0.3 + 1.4 * t.r);
      rough = 0.85; alpha *= near_ * 0.95;
    } else {
      c = vec3(0.06, 0.055, 0.045); rough = 0.6; alpha *= 0.4 * near_;
    }
  }
  c *= 1.0 - 0.4 * uWetness * (1.0 - metal);
  rough = mix(rough, min(rough, metal > 0.2 ? 0.16 : 0.3), uWetness * 0.9);
  diffuseColor = vec4(max(c, vec3(0.002)), alpha);
#ifdef STANDARD
  roughnessFactor = rough;
  metalnessFactor = metal;
#endif
  float relief = smoothstep(40.0, 12.0, dist);
  vec2 l = vec2(cos(turn), sin(turn));
  if (kind == ${KIND.trench}) l = vec2(1.0, 0.0);
  vec2 s = (l * slope.x + vec2(-l.y, l.x) * slope.y) * relief;
  decTilt = -vec3(s.x, 0.0, s.y);
}`,
    replace: [['lights_fragment_begin', `
#ifdef STANDARD
  normal = normalize((viewMatrix * vec4(normalize(normalize(vDecN) + decTilt), 0.0)).xyz);
#endif
#include <lights_fragment_begin>`]],
  });
}

/** Runs a generator and passes on only the yields that come after a millisecond of work. */
function* paced(job) {
  let begun = performance.now();
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
    if (performance.now() - begun < 1) continue;
    yield;
    begun = performance.now();
  }
}

/** The batch of decals of the shown LOD0 quadrants. */
export class Decals {
  /** @param {object} ctx @param {object} lib material library @param {keyof LEVELS} level @param {import('three').Object3D} root */
  constructor(ctx, lib, level, root) {
    this.ctx = ctx;
    this.level = LEVELS[level];
    this.kinds = this.level.kinds.map((k) => KIND[k]);
    this.material = decalMaterial(ctx, lib, level === 'few', this.level.reach);
    this.batch = new Batch('terrain.decals', this.material, { pieces: 24, vertices: 24 * 1024, indices: 48 * 1024 });
    this.batch.mesh.renderOrder = ctx.gfx.layers.DECAL - 2;       // under the gutter stones and the markings
    root.add(this.batch.mesh);
    this.ids = new Map();                           // 'tile.q' → id
    this.placed = 0;
  }

  /** Scheduler job: the decals of one quadrant. */
  * build(tile, q, rect, span, valid) {
    const { world } = this.ctx;
    const list = yield* paced(placeDecals(world, tile, q, rect.x0, rect.z0, span, this.level.share));
    yield;
    const piece = yield* paced(decalPiece(world, list, this.kinds));
    yield;
    if (!valid()) return;
    const id = yield* this.batch.addSteps(piece);
    const key = `${tile.key}.${q}`;
    if (id === null) return;
    if (!valid() || this.ids.has(key)) {
      this.batch.remove(id);
      return;
    }
    this.ids.set(key, id);
    this.batch.show(id, true);
  }

  drop(tile, q) {
    const key = `${tile.key}.${q}`;
    if (!this.ids.has(key)) return;
    this.batch.remove(this.ids.get(key));
    this.ids.delete(key);
  }

  dispose() {
    this.batch.dispose();
    this.material.dispose();
  }
}

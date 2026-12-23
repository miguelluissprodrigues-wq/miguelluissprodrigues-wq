/**
 * Plant generator (three-free): one mesh of trunk, branches and textured leaf cards per species,
 * variant and detail level.
 *
 * Sizes come from `classes.treeSpecies` (trunk radius, height, crown radius at scale 1). A mesh stands
 * on y = 0, reaches at most 0.5 m below, and stays within its crown radius.
 *
 * Vertex layout (one Float32Array per attribute):
 *   position 3 · normal 3 · uv 2 (inside the atlas cell; bark repeats) · aCell 1 (atlas cell id)
 *   aC1 4 = first colour (linear RGB), shade by depth in the crown
 *   aC2 4 = second colour (flowers, fruit, stalks), flutter 0…1 (0 on wood)
 */
import { hash32, mulberry32 } from '../../core/hash.js';
import { CELL } from './atlas.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** '#rrggbb' to linear RGB. */
export function linear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

class Mesh {
  constructor(seed, detail) {
    this.rng = mulberry32(seed);
    this.high = detail > 0;
    this.p = []; this.n = []; this.uv = []; this.cell = []; this.c1 = []; this.c2 = []; this.idx = [];
    /** First index of the foliage; everything before is closed tubes. */
    this.wood = 0;
  }

  r(a = 0, b = 1) {
    return a + (b - a) * this.rng();
  }

  /** Card count for the detail level. */
  many(n) {
    return this.high ? n : Math.max(3, Math.round(n * 0.4));
  }

  /** Card size: fewer cards are larger. */
  big(s) {
    return this.high ? s : s * 1.45;
  }

  vertex(p, n, u, v, cell, c1, ao, c2, flutter) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.cell.push(cell);
    this.c1.push(c1[0], c1[1], c1[2], ao);
    this.c2.push(c2[0], c2[1], c2[2], flutter);
    return this.cell.length - 1;
  }

  /**
   * Closed tube through `points` [x, y, z, radius]; ends are capped (a radius near 0 makes a tip).
   */
  tube(points, sides, cell, c1, c2 = c1, { ao = 0.85, repeat = 1 } = {}) {
    const rings = [];
    let along = 0;
    let side = null;
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      if (!side) side = unit(cross(d, Math.abs(d[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0]));
      const k = side[0] * d[0] + side[1] * d[1] + side[2] * d[2];
      side = unit([side[0] - k * d[0], side[1] - k * d[1], side[2] - k * d[2]]);
      const up = cross(d, side);
      const [x, y, z, r] = points[i];
      if (i) along += Math.hypot(x - points[i - 1][0], y - points[i - 1][1], z - points[i - 1][2]);
      const ring = [];
      for (let s = 0; s <= sides; s++) {
        const t = (s % sides) / sides * TAU;
        const n = [0, 1, 2].map((m) => side[m] * Math.cos(t) + up[m] * Math.sin(t));
        ring.push(this.vertex([x + n[0] * r, y + n[1] * r, z + n[2] * r], n, (s / sides) * repeat, along / 1.6, cell, c1, ao, c2, 0));
      }
      rings.push(ring);
      if (i === 0 || i === points.length - 1) {
        const out = i === 0 ? d.map((v) => -v) : d;
        const mid = this.vertex([x, y, z], out, 0.5, 0.5, cell, c1, ao, c2, 0);
        for (let s = 0; s < sides; s++) {
          if (i === 0) this.idx.push(mid, ring[s + 1], ring[s]);
          else this.idx.push(mid, ring[s], ring[s + 1]);
        }
      }
    }
    for (let i = 1; i < rings.length; i++) {
      for (let s = 0; s < sides; s++) {
        const a = rings[i - 1][s]; const b = rings[i - 1][s + 1]; const c = rings[i][s]; const d = rings[i][s + 1];
        this.idx.push(a, b, c, b, d, c);
      }
    }
  }

  /** Trunk with a slight curve from the ground to (x, y, z). Returns the point at height share t. */
  trunk([x, y, z], r0, r1, cell, c1, c2, { sides = this.high ? 7 : 5, steps = this.high ? 4 : 2, flare = 1.35, bow = 0, repeat = 1 } = {}) {
    const at = (t) => [x * t * t + bow * Math.sin(t * Math.PI), y * t, z * t * t, lerp(r0, r1, t)];
    const points = [[0, -0.4, 0, r0 * flare], [0, Math.min(0.35, 0.06 * y), 0, r0 * lerp(1, flare, 0.35)]];
    for (let i = 1; i <= steps; i++) points.push(at(i / steps));
    this.tube(points, sides, cell, c1, c2, { repeat });
    return at;
  }

  /** Branch from a to b, rising in an arc. */
  branch(a, b, r0, r1, cell, c1, c2, { lift = 0.1, sides = this.high ? 4 : 3 } = {}) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const m = [0, 1, 2].map((k) => (a[k] + b[k]) / 2);
    m[1] -= lift * l;
    this.tube([[a[0], a[1], a[2], r0], [m[0], m[1], m[2], (r0 + r1) / 2], [b[0], b[1], b[2], r1]], sides, cell, c1, c2, { ao: 0.7 });
  }

  /** Quad with corners p − u − v, p + u − v, p + u + v, p − u + v; `shade(corner)` → [normal, ao]. */
  quad(p, u, v, cell, c1, c2, shade, { flutter = 1, flip = false } = {}) {
    const base = this.cell.length;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const q = [0, 1, 2].map((k) => p[k] + a * u[k] + b * v[k]);
      const [n, ao] = shade(q);
      this.vertex(q, n, (flip ? -a : a) * 0.496 + 0.5, b * 0.496 + 0.5, cell, c1, ao, c2, flutter);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * An ellipsoid of leaf cards.
   * @param {number[]} c centre
   * @param {number[]} rad radii x, y, z
   * @param {object} o `n` cards, `size` half side, `cell`, `c1`, `c2`, `crown` { y0, y1, r }: extent of the
   *   whole crown, for shading; `under` lowest direction (−1…1), `upright` 0…1, `aspect`, `face` 0…1
   */
  leaves(c, rad, { n, size, cell, c1, c2 = c1, crown, under = -0.7, upright = 0.3, aspect = 1, face = 0.6, flutter = 1 }) {
    const count = this.many(n);
    const half = this.big(size);
    const turn = this.r(0, TAU);
    for (let i = 0; i < count; i++) {
      const y = lerp(1, under, (i + 0.5) / count);
      const a = turn + i * 2.399963 + this.r(-0.3, 0.3);
      const h = Math.sqrt(Math.max(0, 1 - y * y));
      const dir = [h * Math.cos(a), y, h * Math.sin(a)];
      const depth = this.r(0.62, 1);
      // Keep the corners inside the ellipsoid as far as the card size allows.
      const p = [0, 1, 2].map((k) => c[k] + dir[k] * Math.max(0.12 * rad[k], rad[k] * depth - half * 0.55));
      const plane = unit([0, 1, 2].map((k) => dir[k] * face + this.r(-1, 1) * (1 - face) * 1.2));
      let up = [0, 1, 0];
      const roll = this.r(-1, 1) * (1 - upright) * Math.PI;
      let u = cross(up, plane);
      if (Math.hypot(...u) < 0.15) u = cross([Math.cos(a), 0, Math.sin(a)], plane);
      u = unit(u);
      up = cross(plane, u);
      const s = half * this.r(0.82, 1.18);
      const cu = Math.cos(roll) * s; const su = Math.sin(roll) * s;
      const uu = [0, 1, 2].map((k) => (u[k] * cu + up[k] * su) * aspect);
      const vv = [0, 1, 2].map((k) => up[k] * cu - u[k] * su);
      const tone = this.r(0.88, 1.12);
      this.quad(p, uu, vv, cell, c1.map((k) => k * tone), c2, (q) => {
        const local = [0, 1, 2].map((k) => (q[k] - c[k]) / rad[k]);
        const whole = [q[0] / crown.r, (q[1] - lerp(crown.y0, crown.y1, 0.35)) / (crown.y1 - crown.y0), q[2] / crown.r];
        const nn = unit([0, 1, 2].map((k) => local[k] / (Math.hypot(...local) + 0.2) + 0.75 * whole[k]));
        const out = clamp01(Math.hypot(...local));
        const high = clamp01((q[1] - crown.y0) / (crown.y1 - crown.y0));
        return [nn, lerp(0.42, 1, smooth(0.25, 1, out) * 0.55 + smooth(-0.1, 0.75, high) * 0.45)];
      }, { flutter, flip: i % 2 === 1 });
    }
  }

  /** Arching strip (palm frond, tier branch): from p, compass `a`, start pitch, `droop` over its length. */
  strip(p, a, len, width, pitch, droop, cell, c1, c2, { steps = this.high ? 4 : 3, fold = 0.35, ao = 0.9, flutter = 1 } = {}) {
    const side = [-Math.sin(a), 0, Math.cos(a)];
    const at = p.slice();
    let angle = pitch;
    const base = this.cell.length;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const dir = [Math.cos(a) * Math.cos(angle), Math.sin(angle), Math.sin(a) * Math.cos(angle)];
      const up = unit(cross(side, dir));
      const s = up[1] < 0 ? -1 : 1;
      for (const w of [-1, 0, 1]) {
        const q = [0, 1, 2].map((k) => at[k] + side[k] * w * width - s * up[k] * Math.abs(w) * width * fold);
        const n = unit([0, 1, 2].map((k) => s * up[k] + side[k] * w * 0.45 + (k === 1 ? 0.3 : 0)));
        this.vertex(q, n, 0.004 + 0.992 * t, 0.5 + w * 0.496, cell, c1, ao * lerp(0.62, 1, smooth(0, 0.45, t)), c2, flutter * t);
      }
      const step = len / steps;
      for (let k = 0; k < 3; k++) at[k] += dir[k] * step;
      angle -= droop / steps;
    }
    for (let i = 0; i < steps; i++) {
      for (const w of [0, 1]) {
        const v = base + 3 * i + w;
        this.idx.push(v, v + 1, v + 4, v, v + 4, v + 3);
      }
    }
  }

  done() {
    const position = new Float32Array(this.p);
    let r = 0; let y0 = Infinity; let y1 = -Infinity;
    for (let i = 0; i < position.length; i += 3) {
      position[i + 1] = Math.max(-0.5, position[i + 1]);           // low cards end just below the ground
      r = Math.max(r, Math.hypot(position[i], position[i + 2]));
      y0 = Math.min(y0, position[i + 1]);
      y1 = Math.max(y1, position[i + 1]);
    }
    return {
      position, normal: new Float32Array(this.n), uv: new Float32Array(this.uv), cell: new Float32Array(this.cell),
      c1: new Float32Array(this.c1), c2: new Float32Array(this.c2), index: new Uint16Array(this.idx),
      woodCount: this.wood, triangles: this.idx.length / 3, radius: r, y0, y1,
    };
  }
}

const HUES = {
  umbrellaPine: ['#5c7a33', '#8b6a4a', '#83614c'],
  maritimePine: ['#5f7640', '#7a624a', '#6b5142'],
  datePalm: ['#5e7d3c', '#a89c5c', '#8d785a'],
  fanPalm: ['#6a8a45', '#a7a468', '#92867a'],
  plane: ['#6f8f3e', '#8f8a62', '#bdb59c'],
  jacaranda: ['#7c9a52', '#8a74dc', '#8b7c6a'],
  olive: ['#8b9b78', '#a5ab93', '#877c6a'],
  cypress: ['#42602f', '#5f7040', '#705c4a'],
  eucalyptus: ['#6d8a66', '#a08a6c', '#cdbda2'],
  oak: ['#587339', '#7c7a4c', '#6c6153'],
  citrus: ['#4b7c2e', '#f58a14', '#7d705c'],
  araucaria: ['#446a3a', '#5d5a40', '#6d5e50'],
  tamarisk: ['#879c72', '#dba5b4', '#75614f'],
  bougainvillea: ['#58843a', '#dc2288', '#7c6a56'],
  lentisk: ['#5e7a38', '#a2573c', '#6b5b49'],
  broom: ['#6d8a3a', '#f3cf1c', '#6b5b49'],
  hedge: ['#4d7a31', '#7a9a4a', '#6b5b49'],
  oleander: ['#577a42', '#f07fa6', '#7a6a55'],
};

/** Branches from the trunk to every cluster, then the clusters. */
function crownOf(m, clusters, from, dims, hue, leaf, { r0 = 0.45, r1 = 0.12, wood = CELL.bark, limbs = 99 } = {}) {
  const [c1, c2, bark] = hue;
  clusters.slice(0, m.high ? limbs : Math.min(limbs, 3)).forEach((c) => {
    const start = from(c);
    m.branch(start, [c.p[0] * 0.9, c.p[1] - c.r[1] * 0.35, c.p[2] * 0.9], dims.trunkR * r0, dims.trunkR * r1, wood, bark, bark, { lift: c.lift ?? 0.1 });
  });
  m.wood = m.idx.length;
  for (const c of clusters) m.leaves(c.p, c.r, { c1, c2, ...leaf, ...(c.leaf || {}) });
}

/** Rings of clusters: `rows` = [count, distance, height, radii]. */
function ringed(m, rows, wobble = 0.12) {
  const out = [];
  for (const [count, dist, y, r] of rows) {
    const turn = m.r(0, TAU);
    for (let i = 0; i < count; i++) {
      const a = turn + (i / count) * TAU + m.r(-0.35, 0.35);
      const d = dist * (1 + m.r(-wobble, wobble));
      const s = 1 + m.r(-wobble, wobble);
      out.push({ p: [Math.cos(a) * d, y + m.r(-wobble, wobble) * r[1] * 1.6, Math.sin(a) * d], r: r.map((v) => v * s) });
    }
  }
  return out;
}

const MAKERS = {
  /** Stone pine: bare leaning trunk, limbs like umbrella ribs, a flat dome of dense pads. */
  umbrellaPine(m, d, hue) {
    const [, , bark] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const top = [m.r(-0.7, 0.7), H * 0.66, m.r(-0.7, 0.7)];
    const at = m.trunk(top, t, t * 0.62, CELL.bark, bark, bark, { bow: m.r(-0.35, 0.35) });
    const y = H * 0.84;
    const clusters = [
      { p: [0, H * 0.895, 0], r: [R * 0.45, H * 0.105, R * 0.45] },
      ...ringed(m, [[5, R * 0.43, H * 0.865, [R * 0.37, H * 0.105, R * 0.37]], [9, R * 0.71, y * 0.985, [R * 0.31, H * 0.085, R * 0.31]]], 0.09),
    ];
    crownOf(m, clusters, () => at(m.r(0.84, 1)).slice(0, 3), d, hue, {
      n: 21, size: 0.92, cell: CELL.needle, crown: { y0: H * 0.74, y1: H, r: R }, under: -0.35, face: 0.5, upright: 0.4,
    }, { r0: 0.42, limbs: 9 });
  },

  maritimePine(m, d, hue) {
    const [, , bark] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.9, 0.9), H * 0.92, m.r(-0.9, 0.9)], t, t * 0.3, CELL.bark, bark, bark, { bow: m.r(-0.3, 0.3), steps: m.high ? 5 : 3 });
    const rows = [[2, 0.62, 0.52, 0.4], [4, 0.56, 0.63, 0.44], [4, 0.5, 0.74, 0.46], [3, 0.36, 0.84, 0.46], [1, 0, 0.92, 0.46]];
    const clusters = ringed(m, rows.map(([n, dist, y, r]) => [n, R * dist, H * y, [R * r, H * 0.078, R * r]]), 0.28);
    crownOf(m, clusters, (c) => at(clamp01(c.p[1] / (H * 0.92) - 0.05)).slice(0, 3), d, hue, {
      n: 15, size: 0.86, cell: CELL.needle, crown: { y0: H * 0.42, y1: H, r: R }, under: -0.5, face: 0.45, upright: 0.5,
    }, { r0: 0.3 });
  },

  /** Canary palm: stout patterned trunk, a full ball of long arching feathers. */
  datePalm(m, d, hue) {
    const [leaf, stalk, bark] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const y = H * 0.8;
    m.trunk([m.r(-0.15, 0.15), y - 0.4, m.r(-0.15, 0.15)], t, t * 0.95, CELL.barkPalm, bark, bark, { flare: 1.25, repeat: 2, sides: m.high ? 9 : 6 });
    m.tube([[0, y - 0.9, 0, t * 0.95], [0, y - 0.35, 0, t * 1.5], [0, y + 0.25, 0, t * 0.7]], m.high ? 8 : 5, CELL.barkPalm, stalk.map((v) => v * 0.6), stalk, { ao: 0.7, repeat: 2 });
    m.wood = m.idx.length;
    const n = m.high ? 50 : 20;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) / n;                     // 0 = young, upright; 1 = old, hanging
      const pitch = lerp(1.35, -0.45, s ** 0.8);
      const len = Math.min(R * 1.28, R * lerp(1.0, 1.2, Math.sin(s * Math.PI)));
      m.strip([0, y + lerp(0.25, -0.15, s), 0], i * 2.399963 + m.r(-0.15, 0.15), len, m.big(0.5) * lerp(0.75, 1, s), pitch, lerp(1.0, 1.45, 1 - s), CELL.frond,
        s > 0.93 ? linear('#a08c55') : leaf.map((v) => v * m.r(0.9, 1.12)), stalk, { ao: lerp(1, 0.72, s) });
    }
  },

  /** Mexican fan palm: a mast with a skirt of dead leaves and a small round head. */
  fanPalm(m, d, hue) {
    const [leaf, stalk, bark] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const y = H * 0.89;
    const at = m.trunk([m.r(-0.5, 0.5), y, m.r(-0.5, 0.5)], t, t * 0.62, CELL.bark, bark, bark, { flare: 1.9, bow: m.r(-0.2, 0.2) });
    m.wood = m.idx.length;
    const [x, , z] = at(1);
    const fan = (a, pitch, stem, s, colour, ao) => {
      const dir = [Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch)];
      const side = [-Math.sin(a), 0, Math.cos(a)];
      const up = cross(side, dir);
      const lean = unit([0, 1, 2].map((k) => dir[k] * 0.9 - Math.abs(up[k]) * 0.25 * (k === 1 ? 1 : 0)));
      const p = [x + dir[0] * (stem + s * 0.8), y + dir[1] * (stem + s * 0.8), z + dir[2] * (stem + s * 0.8)];
      m.quad(p, side.map((v) => v * s), lean.map((v) => v * s), CELL.fan, colour, stalk, (q) => [unit([q[0] - x, (q[1] - y) + 0.6, q[2] - z]), ao]);
    };
    const n = m.high ? 54 : 18;
    const s = m.big(0.52);
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      fan(i * 2.399963, lerp(1.4, -0.6, k), R - 2 * s * 0.9, s * lerp(0.85, 1.05, k), leaf.map((v) => v * m.r(0.88, 1.12)), lerp(1, 0.68, k));
    }
    const dead = linear('#a58d62');
    const skirt = m.high ? 16 : 7;
    for (let i = 0; i < skirt; i++) fan(i * 2.399963, m.r(-1.3, -1.05), 0.1 + (i % 3) * 0.32, m.big(0.45), dead.map((v) => v * m.r(0.7, 1.1)), 0.75);
  },

  /** London plane: mottled trunk, tall full crown. */
  plane(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.3, 0.3), H * 0.62, m.r(-0.3, 0.3)], t, t * 0.45, CELL.barkPale, hue[2], hue[1]);
    const clusters = ringed(m, [
      [5, R * 0.6, H * 0.44, [R * 0.4, H * 0.12, R * 0.4]], [6, R * 0.58, H * 0.62, [R * 0.42, H * 0.13, R * 0.42]],
      [4, R * 0.4, H * 0.79, [R * 0.4, H * 0.12, R * 0.4]], [1, 0, H * 0.89, [R * 0.38, H * 0.11, R * 0.38]],
    ], 0.12);
    crownOf(m, clusters, (c) => at(clamp01(c.p[1] / (H * 0.62) * 0.62)).slice(0, 3), d, hue, {
      n: 17, size: 1.0, cell: CELL.broad, c2: hue[0], crown: { y0: H * 0.3, y1: H, r: R }, under: -0.75, face: 0.55,
    }, { wood: CELL.barkPale, limbs: 8 });
  },

  /** Jacaranda: forks low, wide open vase, violet panicles. */
  jacaranda(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.4, 0.4), H * 0.34, m.r(-0.4, 0.4)], t, t * 0.85, CELL.bark, hue[2], hue[2], { bow: m.r(-0.15, 0.15) });
    const clusters = ringed(m, [
      [7, R * 0.7, H * 0.62, [R * 0.3, H * 0.1, R * 0.3]], [6, R * 0.46, H * 0.78, [R * 0.34, H * 0.12, R * 0.34]], [1, 0, H * 0.88, [R * 0.36, H * 0.11, R * 0.36]],
    ], 0.17);
    crownOf(m, clusters, () => at(m.r(0.85, 1)).slice(0, 3), d, hue, {
      n: 19, size: 0.68, cell: CELL.jacaranda, crown: { y0: H * 0.5, y1: H, r: R }, under: -0.6, face: 0.5,
    }, { r0: 0.55, limbs: 9 });
  },

  /** Olive: short gnarled double trunk, silver, ragged. */
  olive(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const lean = m.r(0, TAU);
    const at = m.trunk([Math.cos(lean) * 0.35, H * 0.42, Math.sin(lean) * 0.35], t, t * 0.6, CELL.bark, hue[2], hue[2], { flare: 1.7, bow: m.r(-0.18, 0.18) });
    m.branch([0, H * 0.12, 0], [-Math.cos(lean) * R * 0.4, H * 0.52, -Math.sin(lean) * R * 0.4], t * 0.6, t * 0.3, CELL.bark, hue[2], hue[2], { sides: m.high ? 5 : 3 });
    const clusters = ringed(m, [[5, R * 0.58, H * 0.58, [R * 0.38, H * 0.17, R * 0.38]], [3, R * 0.34, H * 0.78, [R * 0.4, H * 0.18, R * 0.4]]], 0.2);
    crownOf(m, clusters, () => at(m.r(0.8, 1)).slice(0, 3), d, hue, {
      n: 20, size: 0.5, cell: CELL.small, crown: { y0: H * 0.36, y1: H, r: R }, under: -0.7, face: 0.5,
    }, { r0: 0.4, limbs: 5 });
  },

  /** Italian cypress: a dark green flame. */
  cypress(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    m.trunk([0, H * 0.6, 0], t, t * 0.4, CELL.bark, hue[2], hue[2], { steps: 1 });
    const radius = (k) => R * 0.86 * Math.min(1, 0.5 + 3.2 * k) * Math.sqrt(Math.max(0.004, 1 - k ** 1.7));
    // Dark closed body, so that the thin crown is never seen through.
    const body = [];
    for (const k of m.high ? [0, 0.12, 0.35, 0.6, 0.82, 0.97] : [0, 0.2, 0.6, 0.95]) body.push([0, H * (0.05 + 0.93 * k), 0, radius(k) * 0.72]);
    m.tube(body, m.high ? 7 : 5, CELL.barkPale, hue[0].map((v) => v * 0.5), hue[0].map((v) => v * 0.42), { ao: 0.8 });
    m.wood = m.idx.length;
    const rows = m.high ? 11 : 6;
    const around = m.high ? 9 : 5;
    for (let j = 0; j < rows; j++) {
      const k = (j + 0.3) / rows;
      const r = radius(k);
      const half = (H * 0.98 / rows) * (m.high ? 0.95 : 0.85);
      for (let i = 0; i < around; i++) {
        const a = (i / around) * TAU + j * 0.7 + m.r(-0.2, 0.2);
        const out = [Math.cos(a), 0, Math.sin(a)];
        const y = Math.min(H - half * 0.96, H * (0.05 + 0.95 * k) + half * (0.35 + m.r(-0.3, 0.3)));
        const w = Math.max(0.16, r * (m.high ? 0.52 : 0.8));
        const tone = m.r(0.85, 1.15);
        const inward = Math.min(0.3, (r / (H * (1 - k * 0.6))) * 1.1);
        m.quad([out[0] * r * 0.8, y, out[2] * r * 0.8], [-out[2] * w, 0, out[0] * w], [-out[0] * inward * half, half, -out[2] * inward * half], CELL.cypress, hue[0].map((v) => v * tone), hue[1],
          (q) => [unit([q[0] / (R * 0.5), 0.35, q[2] / (R * 0.5)]), lerp(0.75, 1, k)], { flutter: 0.35, flip: i % 2 === 1 });
      }
    }
  },

  /** Blue gum: tall pale stem, separate drooping masses high up. */
  eucalyptus(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-1.2, 1.2), H * 0.86, m.r(-1.2, 1.2)], t, t * 0.28, CELL.barkPale, hue[2], hue[1], { bow: m.r(-0.4, 0.4), steps: m.high ? 5 : 3 });
    const clusters = ringed(m, [
      [2, R * 0.66, H * 0.48, [R * 0.34, H * 0.075, R * 0.34]], [3, R * 0.64, H * 0.61, [R * 0.38, H * 0.085, R * 0.38]],
      [4, R * 0.55, H * 0.75, [R * 0.42, H * 0.09, R * 0.42]], [2, R * 0.32, H * 0.87, [R * 0.44, H * 0.085, R * 0.44]], [1, 0, H * 0.94, [R * 0.3, H * 0.055, R * 0.3]],
    ], 0.18);
    crownOf(m, clusters, (c) => at(clamp01(c.p[1] / (H * 0.86) - 0.14)).slice(0, 3), d, hue, {
      n: 21, size: 0.92, cell: CELL.gum, crown: { y0: H * 0.38, y1: H, r: R }, under: -0.8, face: 0.4, upright: 0.9,
    }, { wood: CELL.barkPale, r0: 0.34, limbs: 9 });
  },

  /** Holm oak: short stem, dense dark dome. */
  oak(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.3, 0.3), H * 0.4, m.r(-0.3, 0.3)], t, t * 0.7, CELL.bark, hue[2], hue[2], { flare: 1.5 });
    const clusters = ringed(m, [
      [7, R * 0.62, H * 0.48, [R * 0.38, H * 0.17, R * 0.38]], [5, R * 0.42, H * 0.68, [R * 0.42, H * 0.18, R * 0.42]], [1, 0, H * 0.8, [R * 0.45, H * 0.19, R * 0.45]],
    ], 0.12);
    crownOf(m, clusters, () => at(m.r(0.8, 1)).slice(0, 3), d, hue, {
      n: 19, size: 0.78, cell: CELL.small, crown: { y0: H * 0.28, y1: H, r: R }, under: -0.7, face: 0.65,
    }, { r0: 0.5, limbs: 7 });
  },

  /** Orange tree: a clipped globe with fruit. */
  citrus(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([0, H * 0.42, 0], t, t * 0.8, CELL.bark, hue[2], hue[2], { flare: 1.2 });
    const clusters = ringed(m, [[5, R * 0.45, H * 0.57, [R * 0.5, H * 0.24, R * 0.5]], [1, 0, H * 0.76, [R * 0.58, H * 0.23, R * 0.58]]], 0.08);
    crownOf(m, clusters, () => at(1).slice(0, 3), d, hue, {
      n: 17, size: 0.38, cell: CELL.citrus, crown: { y0: H * 0.3, y1: H, r: R }, under: -0.8, face: 0.7,
    }, { limbs: 3, r0: 0.6 });
  },

  /** Norfolk pine: straight mast, even star-shaped tiers. */
  araucaria(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    m.trunk([0, H * 0.985, 0], t, t * 0.12, CELL.bark, hue[2], hue[2], { flare: 1.2 });
    m.wood = m.idx.length;
    const tiers = m.high ? 19 : 9;
    for (let j = 0; j < tiers; j++) {
      const k = j / (tiers - 1);
      const y = H * lerp(0.13, 0.96, k ** 0.92);
      const len = R * lerp(0.98, 0.14, k ** 1.15);
      const n = j > tiers - 3 ? 5 : m.high ? 7 : 5;
      for (let i = 0; i < n; i++) {
        m.strip([0, y, 0], (i / n) * TAU + j * 0.45, len, Math.max(0.2, len * (m.high ? 0.23 : 0.42)), lerp(0.02, 0.5, k), -0.35, CELL.araucaria,
          hue[0].map((v) => v * m.r(0.88, 1.12)), hue[1], { steps: 2, fold: i % 2 ? -0.9 : 0.75, ao: lerp(0.8, 1, k), flutter: 0.5 });
      }
    }
  },

  /** Tamarisk: several leaning stems, soft grey plumes with pink tips. */
  tamarisk(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const n = 4;
    const turn = m.r(0, TAU);
    const clusters = [];
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * TAU + m.r(-0.3, 0.3);
      const e = [Math.cos(a) * R * 0.45, H * m.r(0.5, 0.62), Math.sin(a) * R * 0.45];
      if (i === 0) m.trunk(e, t, t * 0.5, CELL.bark, hue[2], hue[2]);
      else m.branch([0, -0.2, 0], e, t * 0.75, t * 0.35, CELL.bark, hue[2], hue[2], { lift: -0.06 });
      clusters.push({ p: [e[0] * 1.15, e[1] + H * 0.06, e[2] * 1.15], r: [R * 0.46, H * 0.24, R * 0.46] });
    }
    m.wood = m.idx.length;
    clusters.push({ p: [0, H * 0.74, 0], r: [R * 0.5, H * 0.25, R * 0.5] });
    for (const c of clusters) {
      m.leaves(c.p, c.r, { n: 18, size: 0.72, cell: CELL.tamarisk, c1: hue[0], c2: hue[1], crown: { y0: H * 0.25, y1: H, r: R }, under: -0.75, face: 0.35, upright: 0.92, flutter: 1.4 });
    }
  },

  /** Bougainvillea: a sprawling heap of magenta. */
  bougainvillea(m, d, hue) {
    const { height: H, crownR: R } = d;
    for (let i = 0; i < 3; i++) {
      const a = m.r(0, TAU);
      m.branch([Math.cos(a) * 0.1, -0.2, Math.sin(a) * 0.1], [Math.cos(a) * R * 0.4, H * 0.55, Math.sin(a) * R * 0.4], 0.05, 0.02, CELL.bark, hue[2], hue[2]);
    }
    m.wood = m.idx.length;
    const crown = { y0: 0, y1: H, r: R };
    const leaf = { cell: CELL.bougain, c1: hue[0], c2: hue[1], crown };
    const clusters = ringed(m, [[6, R * 0.52, H * 0.31, [R * 0.45, H * 0.34, R * 0.45]], [3, R * 0.3, H * 0.66, [R * 0.44, H * 0.3, R * 0.44]]], 0.16);
    for (const c of clusters) m.leaves(c.p, c.r, { ...leaf, n: 17, size: 0.42, under: -0.85, face: 0.6 });
  },

  lentisk(m, d, hue) {
    mound(m, d, hue, { cell: CELL.small, n: 24, size: 0.36, rows: [[5, 0.52, 0.27, 0.46, 0.34], [2, 0.24, 0.55, 0.52, 0.4]] });
  },
  broom(m, d, hue) {
    const { height: H, crownR: R } = d;
    m.wood = 0;
    const n = m.high ? 15 : 7;
    for (let i = 0; i < n; i++) {
      const a = i * 2.399963;
      const out = [Math.cos(a), 0, Math.sin(a)];
      const w = R * 0.52;
      const half = H * 0.49 * m.r(0.8, 1);
      const lean = m.r(0.1, 0.4);
      const dist = R * 0.42 * Math.sqrt((i + 0.5) / n);
      m.quad([out[0] * (dist + lean * half * 0.5), half - 0.05, out[2] * (dist + lean * half * 0.5)], [-out[2] * w, 0, out[0] * w], [out[0] * lean * half * 0.6, half, out[2] * lean * half * 0.6],
        CELL.broom, hue[0].map((v) => v * m.r(0.85, 1.15)), hue[1], (q) => [unit([q[0] / R, 0.9, q[2] / R]), lerp(0.45, 1, smooth(0, H * 0.8, q[1]))]);
    }
  },
  /** Garden shrub, clipped round. */
  hedge(m, d, hue) {
    mound(m, d, hue, { cell: CELL.small, n: 30, size: 0.3, face: 0.8, rows: [[4, 0.42, 0.3, 0.56, 0.36], [1, 0, 0.58, 0.72, 0.42]] });
  },
  oleander(m, d, hue) {
    mound(m, d, hue, { cell: CELL.oleander, n: 13, size: 0.55, face: 0.4, upright: 0.9, rows: [[5, 0.46, 0.36, 0.5, 0.4], [2, 0.18, 0.62, 0.5, 0.38]] });
  },
};

/** Low shrub without a visible stem; rows of [count, distance, height, radius, half height], in crown units. */
function mound(m, { height: H, crownR: R }, hue, { rows, ...leaf }) {
  m.wood = 0;
  const clusters = ringed(m, rows.map(([n, dist, y, r, h]) => [n, R * dist, H * y, [R * r, H * h, R * r]]), 0.12);
  for (const c of clusters) m.leaves(c.p, c.r, { under: -0.8, face: 0.6, ...leaf, c1: hue[0], c2: hue[1], crown: { y0: 0, y1: H, r: R } });
}

/** Names `buildPlant` knows. */
export const PLANTS = Object.keys(MAKERS);

/**
 * Build one plant.
 * @param {string} name a `treeSpecies` name, or one of the wild shrubs `lentisk broom hedge oleander`
 * @param {{ height: number, crownR: number, trunkR: number }} dims metres
 * @param {number} variant seed of the individual
 * @param {number} detail 0 low, 1 full
 * @returns {{ position, normal, uv, cell, c1, c2: Float32Array, index: Uint16Array, woodCount: number,
 *   triangles: number, radius: number, y0: number, y1: number }} `woodCount`: indices of closed wood
 */
export function buildPlant(name, dims, variant = 0, detail = 1) {
  if (!MAKERS[name]) throw new RangeError('no plant called ' + name);
  const m = new Mesh(hash32(PLANTS.indexOf(name), variant, 4177), detail);
  MAKERS[name](m, dims, HUES[name].map(linear));
  const out = m.done();
  // Cards may stick out of the nominal crown: pull the whole mesh in to its size.
  const kx = out.radius > dims.crownR * 1.12 ? (dims.crownR * 1.12) / out.radius : 1;
  const ky = out.y1 > dims.height * 1.04 ? (dims.height * 1.04) / out.y1 : 1;
  if (kx < 1 || ky < 1) {
    const { position } = out;
    for (let i = 0; i < position.length; i += 3) {
      position[i] *= kx;
      if (position[i + 1] > 0) position[i + 1] *= ky;
      position[i + 2] *= kx;
    }
    out.radius *= kx;
    out.y1 *= ky;
  }
  return out;
}

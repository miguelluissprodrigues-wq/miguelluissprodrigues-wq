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
 *   aCard 4 = the point a leaf card (or a ring of a trunk) shrinks to when its level of detail fades, and its turn
 *     in that, 0…1. Wood has turn 1.
 * On wood aCell also carries the layer of the bark textures: atlas cell + 32 · layer.
 */
import { mulberry32 } from '../../core/hash.js';
import { hash32 } from '../data/hashes.js';
import { CELL } from './atlas.js';
import { BARKS, BARK_TILE } from './bark.js';

/** Levels of detail: shadows only, far (all there is on Low), usual, close to the camera. */
export const DETAIL = Object.freeze({ SHADE: -1, LOW: 0, MID: 1, CLOSE: 2 });

const TAU = Math.PI * 2;
/** Kinds of bark: cell of the atlas (Low, shadows) and layer of the bark textures. */
const bark = (cell, name) => cell + 32 * BARKS.indexOf(name);
const PLATES = bark(CELL.bark, 'plates');
const RIDGES = bark(CELL.bark, 'ridges');
const MOTTLED = bark(CELL.barkPale, 'mottled');
const RINGS = bark(CELL.bark, 'rings');
const SCARS = bark(CELL.barkPalm, 'scars');
/** Added to the cell of a leaf: the holes between the leaves are not cut out. */
const SOLID = 32;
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
    this.close = detail === DETAIL.CLOSE;
    this.shade = detail === DETAIL.SHADE;
    this.p = []; this.n = []; this.uv = []; this.cell = []; this.c1 = []; this.c2 = []; this.card = []; this.idx = [];
    this.pin = [0, 0, 0, 1];                       // `aCard` of the next vertices
    this.cards = 0;
    /** First index of the foliage; everything before is closed tubes. */
    this.wood = 0;
    /** Phase of the relief of the stem; not from `rng`, so that all levels of a plant share their course. */
    this.turn = (seed % 628) / 100;
  }

  r(a = 0, b = 1) {
    return a + (b - a) * this.rng();
  }

  /** Card count for the detail level: close by all of them, else a core fills the gaps. */
  many(n) {
    return this.close ? n : Math.max(3, Math.round(n * (this.high ? 0.6 : this.shade ? 0.34 : 0.4)));
  }

  /** Card size: fewer cards are larger. */
  big(s) {
    return this.close || this.shade ? s : s * (this.high ? 1.1 : 1.45);
  }

  /** Begin a card that shrinks to `p`. The order in which cards go is spread evenly, whatever their number. */
  hold(p) {
    this.pin = [p[0], p[1], p[2], (0.37 + ++this.cards * 0.618034) % 1 * 0.98];
  }

  vertex(p, n, u, v, cell, c1, ao, c2, flutter) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.cell.push(cell);
    this.c1.push(c1[0], c1[1], c1[2], ao);
    this.c2.push(c2[0], c2[1], c2[2], flutter);
    this.card.push(...this.pin);
    return this.cell.length - 1;
  }

  /**
   * Closed tube through `points` [x, y, z, radius]; ends are capped (a radius near 0 makes a tip).
   */
  tube(points, sides, cell, c1, c2 = c1, { ao = 0.85, repeat = 0, relief = null } = {}) {
    const rings = [];
    const [, , , wide] = points[Math.min(1, points.length - 1)];
    const turns = this.high ? repeat || Math.max(0.25, Math.round((TAU * wide * 4) / BARK_TILE) / 4) : repeat || 1;
    const metres = this.high ? BARK_TILE : 1.6;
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
      this.pin = [x, y, z, 1];
      for (let s = 0; s <= sides; s++) {
        const t = (s % sides) / sides * TAU;
        const n = [0, 1, 2].map((m) => side[m] * Math.cos(t) + up[m] * Math.sin(t));
        const q = relief ? r * relief(t, i) : r;
        ring.push(this.vertex([x + n[0] * q, y + n[1] * q, z + n[2] * q], n, (s / sides) * turns, along / metres, cell, c1, ao, c2, 0));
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
  trunk([x, y, z], r0, r1, cell, c1, c2, { sides = this.close ? 14 : this.high ? 8 : this.shade ? 3 : 5, steps = this.high ? 4 : 2, flare = 1.35, bow = 0, repeat = 0, knots = 0.05 } = {}) {
    const at = (t) => [x * t * t + bow * Math.sin(t * Math.PI), y * t, z * t * t, lerp(r0, r1, t)];
    const points = [[0, -0.4, 0, r0 * flare]];
    let relief = null;
    if (this.close) {
      // Roots: a flare with five lobes that ends at knee height; above it the stem is a little uneven.
      points.push([0, 0, 0, r0 * lerp(1, flare, 0.72)], [0, 0.04 + Math.min(0.18, 0.04 * y), 0, r0 * lerp(1, flare, 0.36)], [0, 0.1 + Math.min(0.5, 0.12 * y), 0, r0 * lerp(1, flare, 0.12)]);
      steps *= 2;
      const turn = this.turn;
      relief = (t, i) => 1 + (i < 4 ? [0.2, 0.17, 0.1, 0.05][i] * (flare - 1) * 2.2 * Math.sin(5 * t + turn) : 0) + (i ? knots * (Math.sin(2 * t + 1.7 * i + turn) + 0.6 * Math.sin(3 * t - 2.3 * i)) : 0);
    } else points.push([0, Math.min(0.35, 0.06 * y), 0, r0 * lerp(1, flare, 0.35)]);
    for (let i = 1; i <= steps; i++) if (at(i / steps)[1] > points[points.length - 1][1] + 0.05) points.push(at(i / steps));
    this.tube(points, sides, cell, c1, c2, { repeat, relief });
    return at;
  }

  /** Branch from a to b, rising in an arc. */
  branch(a, b, r0, r1, cell, c1, c2, { lift = 0.1, sides = this.close ? 6 : this.high ? 4 : 3 } = {}) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const m = [0, 1, 2].map((k) => (a[k] + b[k]) / 2);
    m[1] -= lift * l;
    this.tube([[a[0], a[1], a[2], r0], [m[0], m[1], m[2], (r0 + r1) / 2], [b[0], b[1], b[2], r1]], sides, cell, c1, c2, { ao: 0.7 });
  }

  /** Quad with corners p − u − v, p + u − v, p + u + v, p − u + v; `shade(corner)` → [normal, ao]. */
  quad(p, u, v, cell, c1, c2, shade, { flutter = 1, flip = false } = {}) {
    const base = this.cell.length;
    this.hold(p);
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
  leaves(c, rad, { n, size, cell, c1, c2 = c1, crown, under = -0.7, upright = 0.3, aspect = 1, face = 0.6, flutter = 1, parent = null }) {
    const count = parent ? n : this.many(n);
    const half = parent ? size : this.big(size);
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
        let nn = [0, 1, 2].map((k) => local[k] / (Math.hypot(...local) + 0.2) + 0.75 * whole[k]);
        let out = clamp01(Math.hypot(...local));
        if (parent) {
          // A spray of a larger mass: its own roundness shows, but the light falls on the whole.
          const wide = [0, 1, 2].map((k) => (q[k] - parent.p[k]) / parent.r[k]);
          const far = Math.hypot(...wide);
          nn = [0, 1, 2].map((k) => 0.55 * nn[k] + wide[k] / (far + 0.2) + 0.35 * whole[k]);
          out = clamp01(far) * lerp(0.72, 1, out);
        }
        nn = unit(nn);
        const high = clamp01((q[1] - crown.y0) / (crown.y1 - crown.y0));
        return [nn, lerp(0.42, 1, smooth(0.25, 1, out) * 0.55 + smooth(-0.1, 0.75, high) * 0.45)];
      }, { flutter, flip: i % 2 === 1 });
    }
  }

  /**
   * The dark inside of a mass of leaves: eight solid triangles that hide the cards behind it before they are shaded. They
   * go like a card, first of all, when the level of the plant fades.
   */
  core(c, rad, cell, c1, c2, { under = -1, share = 0.62 } = {}) {
    if (!this.high) return;
    this.pin = [c[0], c[1], c[2], 0.98];
    const base = this.cell.length;
    for (const n of [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) {
      const u = 2 + 2 * n[0];
      const v = 2 + 2 * n[2];
      const far = n[1] < 0 ? Math.min(share, 0.6 * -under) : share;       // no lower than the leaves hang
      this.vertex([0, 1, 2].map((k) => c[k] + n[k] * rad[k] * far), n, u, v, cell + SOLID, c1.map((v) => 0.8 * v), n[1] > 0 ? 0.6 : 0.4, c2, 0.3);
    }
    for (let i = 0; i < 4; i++) this.idx.push(base + i, base + 4, base + (i + 1) % 4, base + i, base + (i + 1) % 4, base + 5);
  }

  /**
   * Leaves in the order they are drawn: cores first, then the cards from the outside of the crown inwards, so that those on the
   * near side hide what is behind them.
   */
  outsideIn() {
    const { idx, card, wood } = this;
    const box = [Infinity, -Infinity];
    let wide = 0.01;
    const cards = new Map();
    for (let i = wood; i < idx.length; i += 3) {
      const o = 4 * idx[i];
      const key = card.slice(o, o + 4).join();
      if (!cards.has(key)) {
        cards.set(key, { at: card.slice(o, o + 3), last: card[o + 3], list: [] });
        box[0] = Math.min(box[0], card[o + 1]);
        box[1] = Math.max(box[1], card[o + 1]);
        wide = Math.max(wide, Math.hypot(card[o], card[o + 2]));
      }
      cards.get(key).list.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    const mid = (box[0] + box[1]) / 2;
    const half = Math.max(0.01, (box[1] - box[0]) / 2);
    for (const c of cards.values()) c.out = c.last === 0.98 ? 9 : Math.hypot(c.at[0] / wide, c.at[2] / wide, (c.at[1] - mid) / half);
    const sorted = [...cards.values()].sort((a, b) => b.out - a.out);
    idx.length = wood;
    for (const c of sorted) for (const v of c.list) idx.push(v);
  }

  /** Arching strip (palm frond, tier branch): from p, compass `a`, start pitch, `droop` over its length. */
  strip(p, a, len, width, pitch, droop, cell, c1, c2, { steps = this.high ? 4 : this.shade ? 2 : 3, fold = 0.35, ao = 0.9, flutter = 1, taper = null } = {}) {
    const side = [-Math.sin(a), 0, Math.cos(a)];
    const at = p.slice();
    let angle = pitch;
    const base = this.cell.length;
    this.hold(p);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const wide = taper ? width * taper(t) : width;
      const dir = [Math.cos(a) * Math.cos(angle), Math.sin(angle), Math.sin(a) * Math.cos(angle)];
      const up = unit(cross(side, dir));
      const s = up[1] < 0 ? -1 : 1;
      for (const w of [-1, 0, 1]) {
        const q = [0, 1, 2].map((k) => at[k] + side[k] * w * wide - s * up[k] * Math.abs(w) * wide * fold);
        const n = unit([0, 1, 2].map((k) => s * up[k] + side[k] * w * 0.45 + (k === 1 ? 0.3 : 0)));
        const [u, v] = taper ? [0.5 + w * 0.47, 0.02 + 0.96 * t] : [0.004 + 0.992 * t, 0.5 + w * 0.496];
        this.vertex(q, n, u, v, cell, c1, ao * lerp(0.62, 1, smooth(0, 0.45, t)), c2, flutter * t);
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

  /**
   * A feather of single leaflets, solid geometry: like `strip`, with `pairs` leaflets of `width` length on a rib. Four triangles a pair.
   */
  feather(p, a, len, width, pitch, droop, c1, c2, { pairs = 22, steps = 5, fold = 0.35, ao = 0.9 } = {}) {
    const side = [-Math.sin(a), 0, Math.cos(a)];
    this.hold(p);
    const spine = [];
    const at = p.slice();
    let angle = pitch;
    const fine = 12;
    for (let i = 0; i <= fine; i++) {
      const dir = [Math.cos(a) * Math.cos(angle), Math.sin(angle), Math.sin(a) * Math.cos(angle)];
      let up = unit(cross(side, dir));
      if (up[1] < 0) up = up.map((v) => -v);
      spine.push({ at: at.slice(), dir, up });
      for (let k = 0; k < 3; k++) at[k] += (dir[k] * len) / fine;
      angle -= droop / fine;
    }
    const on = (t) => {
      const i = Math.min(fine - 1, Math.floor(t * fine));
      const f = t * fine - i;
      return { p: [0, 1, 2].map((k) => lerp(spine[i].at[k], spine[i + 1].at[k], f)), dir: spine[i].dir, up: spine[i].up };
    };
    // Rib: a roof of two faces, tapering to the tip.
    const rib = this.cell.length;
    for (let i = 0; i <= steps; i++) {
      const o = on(i / steps);
      const w = 0.035 * (1.05 - i / steps);
      for (const k of [-1, 0, 1]) {
        this.vertex([0, 1, 2].map((m) => o.p[m] + side[m] * k * w + o.up[m] * (k ? -0.6 * w : 0.5 * w)), unit([0, 1, 2].map((m) => o.up[m] + 0.8 * k * side[m])), 0.5 + 0.1 * k, 0.5, CELL.blade, c2, ao * 0.9, c2, 0.4 * (i / steps));
      }
    }
    for (let i = 0; i < steps; i++) for (const w of [0, 1]) this.idx.push(rib + 3 * i + w, rib + 3 * i + w + 1, rib + 3 * i + w + 4, rib + 3 * i + w, rib + 3 * i + w + 4, rib + 3 * i + w + 3);
    for (let i = 0; i < pairs; i++) {
      const t = 0.1 + 0.89 * ((i + 0.5) / pairs);
      const o = on(t);
      const l = width * Math.min(1, 0.4 + 2.6 * t) * Math.sqrt(Math.max(0.05, 1 - t ** 3)) * this.r(0.88, 1.06);
      const lean = lerp(1.15, 0.5, t);
      const w = 0.46 * (len / pairs);
      for (const s of [-1, 1]) {
        const lift = fold * this.r(0.3, 1.2) - 0.25;
        const d = unit([0, 1, 2].map((k) => o.dir[k] * Math.cos(lean) + s * side[k] * Math.sin(lean) - o.up[k] * lift));
        const n = unit([0, 1, 2].map((k) => o.up[k] + s * side[k] * 0.45 + (k === 1 ? 0.25 : 0) + this.r(-0.12, 0.12)));
        const across = unit(cross(n, d));
        const tone = this.r(0.84, 1.16);
        const c = c1.map((v) => v * tone);
        const root = lerp(0.62, 1, smooth(0, 0.45, t)) * ao;
        const base = this.cell.length;
        const mid = [0, 1, 2].map((k) => o.p[k] + d[k] * l * 0.4);
        this.vertex(o.p, n, 0.5, 0.05, CELL.blade, c, root * 0.8, c2, t);
        this.vertex([0, 1, 2].map((k) => mid[k] + across[k] * w), n, 0.8, 0.4, CELL.blade, c, root, c2, t);
        this.vertex([0, 1, 2].map((k) => mid[k] - across[k] * w), n, 0.2, 0.4, CELL.blade, c, root, c2, t);
        this.vertex([o.p[0] + d[0] * l, o.p[1] + d[1] * l - 0.12 * l, o.p[2] + d[2] * l], n, 0.5, 0.95, CELL.blade, c, root, c2, t);
        this.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
  }

  /** A flat, thick, oval pad standing on `p`, leaning along compass `a`: two shallow cones. */
  pad(p, a, tilt, h, w, cell, c1, c2, ao = 0.9) {
    const out = [Math.cos(a), 0, Math.sin(a)];
    const side = [-out[2], 0, out[0]];
    const up = [out[0] * Math.sin(tilt), Math.cos(tilt), out[2] * Math.sin(tilt)];
    const n = unit(cross(side, up));
    this.hold(p);
    const c = [0, 1, 2].map((k) => p[k] + up[k] * h * 0.5);
    const round = this.high ? 9 : 4;
    for (const f of [-1, 1]) {
      const mid = this.vertex([0, 1, 2].map((k) => c[k] + f * n[k] * w * 0.2), n.map((v) => v * f), 0.5, 0.5, cell, c1, ao, c2, 0.05);
      for (let i = 0; i <= round; i++) {
        const t = (i / round) * TAU;
        const e = [Math.cos(t), Math.sin(t) * (1 + 0.12 * Math.sin(t))];
        const q = [0, 1, 2].map((k) => c[k] + side[k] * e[0] * w * 0.5 + up[k] * e[1] * h * 0.5);
        this.vertex(q, unit([0, 1, 2].map((k) => f * n[k] * 0.7 + side[k] * e[0] + up[k] * e[1])), 0.5 + 0.48 * e[0], 0.5 + 0.44 * e[1], cell, c1, ao, c2, 0.05);
        if (i) this.idx.push(mid, mid + i, mid + i + 1);
      }
    }
    return [0, 1, 2].map((k) => p[k] + up[k] * h * 0.94);
  }

  done() {
    if (!this.shade) this.outsideIn();
    const position = new Float32Array(this.p);
    let r = 0; let y0 = Infinity; let y1 = -Infinity;
    for (let i = 0; i < position.length; i += 3) {
      position[i + 1] = Math.max(-0.5, position[i + 1]);           // low cards end just below the ground
      r = Math.max(r, Math.hypot(position[i], position[i + 2]));
      y0 = Math.min(y0, position[i + 1]);
      y1 = Math.max(y1, position[i + 1]);
    }
    // Whether a vertex belongs to leaves: a stiff leaf has no flutter, but fades like the others.
    const leafy = new Uint8Array(this.cell.length);
    for (let i = this.wood; i < this.idx.length; i++) leafy[this.idx[i]] = 1;
    return {
      position, leafy, normal: new Float32Array(this.n), uv: new Float32Array(this.uv), cell: new Float32Array(this.cell),
      c1: new Float32Array(this.c1), c2: new Float32Array(this.c2), card: new Float32Array(this.card), index: new Uint16Array(this.idx),
      woodCount: this.wood, triangles: this.idx.length / 3, radius: r, y0, y1,
    };
  }
}

const HUES = {
  umbrellaPine: ['#5c7a33', '#8b6a4a', '#a18672', '#6b4631'],
  maritimePine: ['#5f7640', '#7a624a', '#8a7466', '#553c2f'],
  datePalm: ['#5e7d3c', '#a89c5c', '#9a8a70', '#4d4132'],
  fanPalm: ['#6a8a45', '#a7a468', '#a0958a', '#5e5348'],
  plane: ['#6f8f3e', '#8f8a62', '#968f78', '#dcd5bb'],
  jacaranda: ['#7c9a52', '#8a74dc', '#9b8e80', '#5a4d42'],
  olive: ['#8b9b78', '#a5ab93', '#958c7c', '#4d443a'],
  cypress: ['#42602f', '#5f7040', '#857362', '#4c3d32'],
  eucalyptus: ['#6d8a66', '#a08a6c', '#c6b9a4', '#9a7c62'],
  oak: ['#587339', '#7c7a4c', '#7e756a', '#40382f'],
  citrus: ['#4b7c2e', '#f58a14', '#8b8071', '#5f5548'],
  araucaria: ['#446a3a', '#5d5a40', '#7d6e60', '#4b3f36'],
  tamarisk: ['#879c72', '#dba5b4', '#857160', '#4c4036'],
  bougainvillea: ['#58843a', '#dc2288', '#8a7864', '#5a4a3c'],
  lentisk: ['#5e7a38', '#a2573c', '#6b5b49'],
  broom: ['#6d8a3a', '#f3cf1c', '#6b5b49'],
  hedge: ['#4d7a31', '#7a9a4a', '#6b5b49'],
  oleander: ['#577a42', '#f07fa6', '#7a6a55'],
  pittosporum: ['#5f8a3c', '#dfe3c0', '#6b5b49'],
  agave: ['#7f9c86', '#c9c68e', '#6b5b49'],
  pricklyPear: ['#7d9a5c', '#d9cf9a', '#6b5b49'],
  lavender: ['#8a9a78', '#7a62b8', '#6b5b49'],
  aloe: ['#7d9560', '#e2572b', '#6b5b49'],
  bedWarm: ['#5f8a3e', '#c8482f', '#6b5b49'],
  bedCool: ['#5f8a3e', '#f3ecf4', '#6b5b49'],
  weed: ['#7f8f4c', '#e0c24a', '#6b5b49'],
  litterDry: ['#a07a48', '#7a5a36', '#6b5b49'],
  litterViolet: ['#8f7fe0', '#a898ea', '#6b5b49'],
  hedgeFace: ['#4f7432', '#6f8f44', '#6b5b49'],
  hedgeEnd: ['#4f7432', '#6f8f44', '#6b5b49'],
  creeperIvy: ['#4a7030', '#6f8a40', '#6b5b49'],
  creeperMagenta: ['#58843a', '#d8248c', '#6b5b49'],
};

/** Branches from the trunk to every cluster, then the clusters. */
function crownOf(m, clusters, from, dims, hue, leaf, { r0 = 0.45, r1 = 0.12, wood = RIDGES, limbs = 99, twigs = 6 } = {}) {
  const [c1, c2, bark1, bark2 = bark1] = hue;
  const tips = [];
  clusters.slice(0, m.close ? 99 : m.high ? limbs : Math.min(limbs, m.shade ? 4 : 3)).forEach((c, i) => {
    const start = from(c);
    const end = [c.p[0] * 0.9, c.p[1] - c.r[1] * 0.35, c.p[2] * 0.9];
    m.branch(start, end, dims.trunkR * (i < limbs ? r0 : r0 * 0.7), dims.trunkR * r1, wood, bark1, bark2, { lift: c.lift ?? 0.1 });
    tips.push(end);
  });
  const shape = { ...leaf };
  if (!m.close) {
    m.wood = m.idx.length;
    for (const c of clusters) {
      m.core(c.p, c.r, shape.cell, c1, c2, { under: shape.under });
      m.leaves(c.p, c.r, { c1, c2, ...shape, ...(c.leaf || {}) });
    }
    return;
  }
  // Close to the camera every mass of leaves is a set of sprays at the ends of twigs, with gaps between them.
  const sprays = [];
  clusters.forEach((c, i) => {
    const turn = m.r(0, TAU);
    for (let k = 0; k < twigs; k++) {
      const y = lerp(0.95, Math.max(-0.75, (leaf.under ?? -0.7) - 0.1), (k + 0.5) / twigs);
      const a = turn + k * 2.399963 + m.r(-0.35, 0.35);
      const h = Math.sqrt(1 - y * y);
      const d = m.r(0.56, 0.74);
      const p = [c.p[0] + h * Math.cos(a) * c.r[0] * d, c.p[1] + y * c.r[1] * d, c.p[2] + h * Math.sin(a) * c.r[2] * d];
      const s = m.r(0.4, 0.54);
      sprays.push({ p, r: [c.r[0] * s, Math.max(c.r[1] * s, 0.3 * c.r[0] * s), c.r[2] * s], parent: c });
      m.branch(tips[i], p, dims.trunkR * r1 * 0.75, 0.008, wood, bark1, bark2, { sides: 3, lift: -0.08 });
    }
  });
  m.wood = m.idx.length;
  for (const c of clusters) m.core(c.p, c.r, shape.cell, c1, c2, { under: shape.under, share: 0.5 });
  const size = leaf.size * 0.5;
  const n = Math.round((leaf.n * 4 * 0.72) / twigs);
  for (const s of sprays) m.leaves(s.p, s.r, { c1, c2, ...shape, n, size, face: (leaf.face ?? 0.6) * 0.7, under: -0.85, parent: s.parent });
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
    const [, , wood, split] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const top = [m.r(-0.7, 0.7), H * 0.66, m.r(-0.7, 0.7)];
    const at = m.trunk(top, t, t * 0.62, PLATES, wood, split, { bow: m.r(-0.35, 0.35) });
    const y = H * 0.84;
    const clusters = [
      { p: [0, H * 0.895, 0], r: [R * 0.45, H * 0.105, R * 0.45] },
      ...ringed(m, [[5, R * 0.43, H * 0.865, [R * 0.37, H * 0.105, R * 0.37]], [9, R * 0.71, y * 0.985, [R * 0.31, H * 0.085, R * 0.31]]], 0.09),
    ];
    crownOf(m, clusters, () => at(m.r(0.84, 1)).slice(0, 3), d, hue, {
      n: 21, size: 0.92, cell: CELL.needle, crown: { y0: H * 0.74, y1: H, r: R }, under: -0.35, face: 0.5, upright: 0.4,
    }, { r0: 0.42, limbs: 9, wood: PLATES });
  },

  maritimePine(m, d, hue) {
    const [, , wood, split] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.9, 0.9), H * 0.92, m.r(-0.9, 0.9)], t, t * 0.3, PLATES, wood, split, { bow: m.r(-0.3, 0.3), steps: m.high ? 5 : 3 });
    const rows = [[2, 0.62, 0.52, 0.4], [4, 0.56, 0.63, 0.44], [4, 0.5, 0.74, 0.46], [3, 0.36, 0.84, 0.46], [1, 0, 0.92, 0.46]];
    const clusters = ringed(m, rows.map(([n, dist, y, r]) => [n, R * dist, H * y, [R * r, H * 0.078, R * r]]), 0.28);
    crownOf(m, clusters, (c) => at(clamp01(c.p[1] / (H * 0.92) - 0.05)).slice(0, 3), d, hue, {
      n: 15, size: 0.86, cell: CELL.needle, crown: { y0: H * 0.42, y1: H, r: R }, under: -0.5, face: 0.45, upright: 0.5,
    }, { r0: 0.3, wood: PLATES, twigs: 5 });
  },

  /** Canary palm: stout patterned trunk, a full ball of long arching feathers. */
  datePalm(m, d, hue) {
    const [leaf, stalk, wood, split] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const y = H * 0.8;
    m.trunk([m.r(-0.15, 0.15), y - 0.4, m.r(-0.15, 0.15)], t, t * 0.95, SCARS, wood, split, { flare: 1.25, repeat: 2, sides: m.high ? 9 : 6 });
    m.tube([[0, y - 0.9, 0, t * 0.95], [0, y - 0.35, 0, t * 1.5], [0, y + 0.25, 0, t * 0.7]], m.high ? 8 : 5, SCARS, stalk.map((v) => v * 0.6), split, { ao: 0.7, repeat: 2 });
    m.wood = m.idx.length;
    const n = m.close ? 44 : m.high ? 50 : m.shade ? 18 : 20;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) / n;                     // 0 = young, upright; 1 = old, hanging
      const pitch = lerp(1.35, -0.45, s ** 0.8);
      const len = Math.min(R * 1.28, R * lerp(1.0, 1.2, Math.sin(s * Math.PI)));
      const at = [0, y + lerp(0.25, -0.15, s), 0];
      const a = i * 2.399963 + m.r(-0.15, 0.15);
      const colour = s > 0.93 ? linear('#a08c55') : leaf.map((v) => v * m.r(0.9, 1.12));
      if (m.close) m.feather(at, a, len, 0.66 * lerp(0.8, 1, s), pitch, lerp(1.0, 1.45, 1 - s), colour, stalk, { pairs: 25, ao: lerp(1, 0.72, s) });
      else m.strip(at, a, len, m.big(0.5) * lerp(0.75, 1, s), pitch, lerp(1.0, 1.45, 1 - s), CELL.frond, colour, stalk, { ao: lerp(1, 0.72, s) });
    }
    if (m.close) {
      // Old fronds that hang dry against the stem.
      const dry = linear('#8f7a4e');
      for (let i = 0; i < 9; i++) m.feather([0, y - 0.25, 0], i * 0.7 + m.r(-0.2, 0.2), R * m.r(0.5, 0.75), 0.4, m.r(-1.0, -0.7), 0.75, dry.map((v) => v * m.r(0.7, 1.1)), dry, { pairs: 14, ao: 0.6 });
    }
  },

  /** Mexican fan palm: a mast with a skirt of dead leaves and a ragged head of single fans on long stalks. */
  fanPalm(m, d, hue) {
    const [leaf, stalk, wood, split] = hue;
    const { height: H, crownR: R, trunkR: t } = d;
    const y = H * 0.89;
    const at = m.trunk([m.r(-0.5, 0.5), y, m.r(-0.5, 0.5)], t, t * 0.62, RINGS, wood, split, { flare: 1.9, bow: m.r(-0.2, 0.2) });
    m.wood = m.idx.length;
    const [x, , z] = at(1);
    /** A leaf of half size `s` whose stalk of length `stem` leaves the head along (a, pitch); its fingers hang by `hang`. */
    const fan = (a, pitch, stem, s, colour, ao, hang) => {
      const dir = [Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch)];
      // Turned about its stalk, each its own way: level tiers would show bands of sky.
      const roll = m.r(-0.75, 0.75);
      const flat = [-Math.sin(a), 0, Math.cos(a)];
      const over = cross(flat, dir);
      const side = flat.map((v, k) => v * Math.cos(roll) + over[k] * Math.sin(roll));
      let fall = unit(cross(side, dir));
      if (fall[1] > 0) fall = fall.map((v) => -v);
      const n = unit([dir[0], dir[1] + 0.55, dir[2]]);
      const rows = m.close ? 3 : 2;
      m.hold([x, y, z]);
      const base = m.cell.length;
      for (let j = 0; j < rows; j++) {
        const v = j / (rows - 1);                    // 0 at the stalk, 1 at the tips
        const down = hang * v * v;
        const p = [0, 1, 2].map((k) => [x, y, z][k] + dir[k] * (stem + 2 * s * v * (1 - 0.2 * hang)) + fall[k] * s * down - (k === 1 ? 0.7 * s * down : 0));
        for (const w of [-1, 0, 1]) {
          const q = [0, 1, 2].map((k) => p[k] + side[k] * w * s * 0.96 + fall[k] * Math.abs(w) * s * 0.36);
          m.vertex(q, unit([0, 1, 2].map((k) => n[k] + 0.5 * w * side[k] + 0.4 * v * dir[k])), 0.5 + 0.496 * w, 0.004 + 0.992 * v, CELL.fan, colour, ao * lerp(0.72, 1, v), stalk, 1);
        }
      }
      for (let j = 0; j < rows - 1; j++) for (const w of [0, 1]) m.idx.push(base + 3 * j + w, base + 3 * j + w + 1, base + 3 * j + w + 4, base + 3 * j + w, base + 3 * j + w + 4, base + 3 * j + w + 3);
      if (!m.high || stem < 0.2) return;
      const foot = [0, 1, 2].map((k) => [x, y, z][k] + dir[k] * (stem + 0.1 * s));
      const b = m.cell.length;
      for (const [q, w] of [[[x, y, z], -1], [[x, y, z], 1], [foot, 0]]) m.vertex([0, 1, 2].map((k) => q[k] + side[k] * w * 0.028), n, 0.5, 0.5, CELL.blade, stalk, ao * 0.8, stalk, 0.5);
      m.idx.push(b, b + 1, b + 2);
    };
    const n = m.close ? 52 : m.high ? 36 : m.shade ? 14 : 15;
    const s = m.close ? 0.54 : m.high ? 0.6 : 0.72;
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;                     // 0 = young, upright; 1 = old, hanging
      const long = lerp(0.72, 1.08, (i * 0.618034) % 1);
      fan(i * 2.399963 + m.r(-0.2, 0.2), lerp(1.35, -0.75, k ** 0.9) + m.r(-0.14, 0.14), Math.max(0.25, (R * 1.12 - 1.75 * s) * long), s * lerp(0.8, 1.08, k) * m.r(0.9, 1.08), leaf.map((v) => v * m.r(0.82, 1.14)), lerp(1, 0.62, k), lerp(0.25, 0.95, k));
    }
    const dead = linear('#a58d62');
    const skirt = m.close ? 34 : m.high ? 14 : 6;
    for (let i = 0; i < skirt; i++) fan(i * 2.399963, m.r(-1.42, -1.15), 0.05 + (i % (m.close ? 6 : 3)) * (m.close ? 0.2 : 0.36), m.big(0.4), dead.map((v) => v * m.r(0.6, 1.05)), 0.75, 0.2);
  },

  /** London plane: mottled trunk, tall full crown. */
  plane(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.3, 0.3), H * 0.62, m.r(-0.3, 0.3)], t, t * 0.45, MOTTLED, hue[2], hue[3]);
    const clusters = ringed(m, [
      [5, R * 0.6, H * 0.44, [R * 0.4, H * 0.12, R * 0.4]], [6, R * 0.58, H * 0.62, [R * 0.42, H * 0.13, R * 0.42]],
      [4, R * 0.4, H * 0.79, [R * 0.4, H * 0.12, R * 0.4]], [1, 0, H * 0.89, [R * 0.38, H * 0.11, R * 0.38]],
    ], 0.12);
    crownOf(m, clusters, (c) => at(clamp01(c.p[1] / (H * 0.62) * 0.62)).slice(0, 3), d, hue, {
      n: 17, size: 1.0, cell: CELL.broad, c2: hue[0], crown: { y0: H * 0.3, y1: H, r: R }, under: -0.75, face: 0.55,
    }, { wood: MOTTLED, limbs: 8 });
  },

  /** Jacaranda: forks low, wide open vase, violet panicles. */
  jacaranda(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.4, 0.4), H * 0.34, m.r(-0.4, 0.4)], t, t * 0.85, RIDGES, hue[2], hue[3] || hue[2], { bow: m.r(-0.15, 0.15) });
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
    const at = m.trunk([Math.cos(lean) * 0.35, H * 0.42, Math.sin(lean) * 0.35], t, t * 0.6, RIDGES, hue[2], hue[3] || hue[2], { flare: 1.7, bow: m.r(-0.18, 0.18) });
    m.branch([0, H * 0.12, 0], [-Math.cos(lean) * R * 0.4, H * 0.52, -Math.sin(lean) * R * 0.4], t * 0.6, t * 0.3, RIDGES, hue[2], hue[3] || hue[2], { sides: m.high ? 5 : 3 });
    const clusters = ringed(m, [[5, R * 0.58, H * 0.58, [R * 0.38, H * 0.17, R * 0.38]], [3, R * 0.34, H * 0.78, [R * 0.4, H * 0.18, R * 0.4]]], 0.2);
    crownOf(m, clusters, () => at(m.r(0.8, 1)).slice(0, 3), d, hue, {
      n: 20, size: 0.5, cell: CELL.small, crown: { y0: H * 0.36, y1: H, r: R }, under: -0.7, face: 0.5,
    }, { r0: 0.4, limbs: 5 });
  },

  /** Italian cypress: a dark green flame. */
  cypress(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    m.trunk([0, H * 0.6, 0], t, t * 0.4, RIDGES, hue[2], hue[3] || hue[2], { steps: 1 });
    const radius = (k) => R * 0.86 * Math.min(1, 0.5 + 3.2 * k) * Math.sqrt(Math.max(0.004, 1 - k ** 1.7));
    // Dark closed body, so that the thin crown is never seen through.
    const body = [];
    for (const k of m.high ? [0, 0.12, 0.35, 0.6, 0.82, 0.97] : [0, 0.2, 0.6, 0.95]) body.push([0, H * (0.05 + 0.93 * k), 0, radius(k) * 0.72]);
    m.tube(body, m.high ? 7 : 5, MOTTLED, hue[0].map((v) => v * 0.5), hue[0].map((v) => v * 0.42), { ao: 0.8 });
    m.wood = m.idx.length;
    const rows = m.close ? 24 : m.high ? 11 : m.shade ? 4 : 6;
    const around = m.close ? 17 : m.high ? 9 : 5;
    for (let j = 0; j < rows; j++) {
      const k = (j + 0.3) / rows;
      const r = radius(k);
      const half = (H * 0.98 / rows) * (m.close ? 1.3 : m.high ? 0.95 : 0.85);
      for (let i = 0; i < around; i++) {
        const a = (i / around) * TAU + j * 0.7 + m.r(-0.2, 0.2);
        const out = [Math.cos(a), 0, Math.sin(a)];
        const y = Math.min(H - half * 0.96, H * (0.05 + 0.95 * k) + half * (0.35 + m.r(-0.3, 0.3)));
        const w = Math.max(0.16, r * (m.close ? 0.36 : m.high || m.shade ? 0.52 : 0.8));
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
    const at = m.trunk([m.r(-1.2, 1.2), H * 0.86, m.r(-1.2, 1.2)], t, t * 0.28, MOTTLED, hue[2], hue[3], { bow: m.r(-0.4, 0.4), steps: m.high ? 5 : 3 });
    const clusters = ringed(m, [
      [2, R * 0.66, H * 0.48, [R * 0.34, H * 0.075, R * 0.34]], [3, R * 0.64, H * 0.61, [R * 0.38, H * 0.085, R * 0.38]],
      [4, R * 0.55, H * 0.75, [R * 0.42, H * 0.09, R * 0.42]], [2, R * 0.32, H * 0.87, [R * 0.44, H * 0.085, R * 0.44]], [1, 0, H * 0.94, [R * 0.3, H * 0.055, R * 0.3]],
    ], 0.18);
    crownOf(m, clusters, (c) => at(clamp01(c.p[1] / (H * 0.86) - 0.14)).slice(0, 3), d, hue, {
      n: 21, size: 0.92, cell: CELL.gum, crown: { y0: H * 0.38, y1: H, r: R }, under: -0.8, face: 0.4, upright: 0.9,
    }, { wood: MOTTLED, r0: 0.34, limbs: 9 });
  },

  /** Holm oak: short stem, dense dark dome. */
  oak(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    const at = m.trunk([m.r(-0.3, 0.3), H * 0.4, m.r(-0.3, 0.3)], t, t * 0.7, RIDGES, hue[2], hue[3] || hue[2], { flare: 1.5 });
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
    const at = m.trunk([0, H * 0.42, 0], t, t * 0.8, RIDGES, hue[2], hue[3] || hue[2], { flare: 1.2 });
    const clusters = ringed(m, [[5, R * 0.45, H * 0.57, [R * 0.5, H * 0.24, R * 0.5]], [1, 0, H * 0.76, [R * 0.58, H * 0.23, R * 0.58]]], 0.08);
    crownOf(m, clusters, () => at(1).slice(0, 3), d, hue, {
      n: 17, size: 0.38, cell: CELL.citrus, crown: { y0: H * 0.3, y1: H, r: R }, under: -0.8, face: 0.7,
    }, { limbs: 3, r0: 0.6 });
  },

  /** Norfolk pine: straight mast, even star-shaped tiers. */
  araucaria(m, d, hue) {
    const { height: H, crownR: R, trunkR: t } = d;
    m.trunk([0, H * 0.985, 0], t, t * 0.12, RIDGES, hue[2], hue[3] || hue[2], { flare: 1.2 });
    m.wood = m.idx.length;
    const tiers = m.high ? 19 : m.shade ? 7 : 9;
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
      if (i === 0) m.trunk(e, t, t * 0.5, RIDGES, hue[2], hue[3] || hue[2]);
      else m.branch([0, -0.2, 0], e, t * 0.75, t * 0.35, RIDGES, hue[2], hue[3] || hue[2], { lift: -0.06 });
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
      m.branch([Math.cos(a) * 0.1, -0.2, Math.sin(a) * 0.1], [Math.cos(a) * R * 0.4, H * 0.55, Math.sin(a) * R * 0.4], 0.05, 0.02, RIDGES, hue[2], hue[3] || hue[2]);
    }
    m.wood = m.idx.length;
    const crown = { y0: 0, y1: H, r: R };
    const leaf = { cell: CELL.bougain, c1: hue[0], c2: hue[1], crown };
    const clusters = ringed(m, [[6, R * 0.52, H * 0.31, [R * 0.45, H * 0.34, R * 0.45]], [3, R * 0.3, H * 0.66, [R * 0.44, H * 0.3, R * 0.44]]], 0.16);
    for (const c of clusters) m.core(c.p, c.r, leaf.cell, hue[0], hue[1]);
    for (const c of clusters) m.leaves(c.p, c.r, { ...leaf, n: m.close ? 64 : 17, size: m.close ? 0.23 : 0.42, under: -0.85, face: m.close ? 0.45 : 0.6 });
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
    mound(m, d, hue, { cell: CELL.oleander, n: 16, size: 0.55, face: 0.4, upright: 0.9, rows: [[5, 0.46, 0.36, 0.5, 0.4], [2, 0.18, 0.62, 0.5, 0.38]] });
  },
  pittosporum(m, d, hue) {
    mound(m, d, hue, { cell: CELL.box, n: 26, size: 0.42, face: 0.75, rows: [[5, 0.46, 0.34, 0.5, 0.38], [3, 0.24, 0.62, 0.52, 0.38]] });
  },
  /** Rosette of thick blue-green swords. */
  agave(m, d, hue) {
    m.wood = 0;
    const n = m.high ? 26 : 12;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) / n;
      m.strip([0, 0.05, 0], i * 2.399963, d.crownR * lerp(1.25, 1.05, s), 0.11 * d.crownR * (m.high ? 1 : 1.4), lerp(1.45, 0.25, s), lerp(-0.1, 0.35, s), CELL.blade,
        hue[0].map((v) => v * m.r(0.85, 1.12)), hue[1], { steps: m.high ? 4 : 2, fold: -0.55, ao: lerp(0.85, 1, s), flutter: 0.06, taper: (t) => (t < 0.35 ? lerp(0.7, 1, t / 0.35) : Math.max(0.03, 1 - ((t - 0.35) / 0.65) ** 1.7)) });
    }
  },
  /** Thicket of oval pads. */
  pricklyPear(m, d, hue) {
    m.wood = 0;
    const { height: H, crownR: R } = d;
    const grow = (p, a, size, left) => {
      const colour = hue[0].map((v) => v * m.r(0.82, 1.15));
      const top = m.pad(p, a, m.r(0.05, 0.5), size, size * 0.62, CELL.pad, colour, hue[1], lerp(0.65, 1, clamp01(p[1] / H)));
      if (!left) return;
      const n = left > 1 || m.r() < 0.6 ? 2 : 1;
      for (let k = 0; k < n; k++) grow([top[0] + m.r(-0.06, 0.06), top[1] - 0.05, top[2] + m.r(-0.06, 0.06)], a + (k ? 1 : -1) * m.r(0.5, 1.3), size * m.r(0.78, 0.95), left - 1);
    };
    const stems = m.high ? 5 : 3;
    for (let i = 0; i < stems; i++) {
      const a = i * 2.4 + m.r(-0.3, 0.3);
      const e = R * 0.42 * (i ? 1 : 0);
      grow([Math.cos(a) * e, -0.05, Math.sin(a) * e], a, H * 0.33, 3);
    }
  },
  lavender(m, d, hue) {
    tuft(m, d, hue, CELL.lavender, 7, 0.55);
  },
  aloe(m, d, hue) {
    m.wood = 0;
    const n = m.high ? 15 : 8;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) / n;
      m.strip([0, 0.02, 0], i * 2.399963, d.crownR * 1.15, 0.045, lerp(1.35, 0.4, s), lerp(-0.2, 0.2, s), CELL.blade, hue[0].map((v) => v * m.r(0.85, 1.1)), hue[0], { steps: 3, fold: -0.7, flutter: 0.05, taper: (t) => Math.max(0.04, 1 - t ** 1.6) });
    }
    // Slim torches of hanging tubes on thin stalks, the older ones taller.
    for (let i = 0; i < 4; i++) {
      const a = i * 2.1;
      const [x, z] = [0.07 * Math.cos(a), 0.07 * Math.sin(a)];
      const tall = d.height * [1, 0.86, 0.93, 0.72][i];
      m.pad([x, 0, z], a, 0.08, tall * 0.78, 0.018, CELL.blade, hue[0], hue[0]);
      m.pad([x * 1.7, tall * 0.7, z * 1.7], a, 0.08, tall * 0.3, 0.052, CELL.blade, hue[1].map((v) => v * m.r(0.75, 1.05)), hue[1]);
    }
  },
  bedWarm(m, d, hue) {
    tuft(m, d, hue, CELL.flowers, 7, 0.5);
  },
  bedCool(m, d, hue) {
    tuft(m, d, hue, CELL.flowers, 7, 0.5);
  },
  weed(m, d, hue) {
    tuft(m, d, hue, CELL.weed, 3, 0.2);
  },
  litterDry(m, d, hue) {
    m.wood = 0;
    m.quad([0, 0.025, 0], [d.crownR * 0.98 * Math.SQRT1_2, 0, 0], [0, 0, -d.crownR * 0.98 * Math.SQRT1_2], CELL.litter, hue[0], hue[1], () => [[0, 1, 0], 1], { flutter: 0.02 });
  },
  litterViolet(m, d, hue) {
    MAKERS.litterDry(m, d, hue);
  },
  /** `HEDGE_PIECE` metres of a clipped hedge along x: leaves that lie on the faces and the top of the box `streets` draws. */
  hedgeFace(m, d, hue) {
    hedgeSides(m, d, hue);
  },
  /** Leaves on the end of a hedge at +x. Drawn together with the sides, which every type of the group shows. */
  hedgeEnd(m, d, hue) {
    m.wood = 0;
    const s = m.high ? 0.17 : 0.24;
    const [rows, across] = m.high ? [6, 4] : [4, 2];
    for (let j = 0; j < rows; j++) {
      const y = lerp(s * 0.4, d.height - s * 1.15, j / (rows - 1));
      const w = HEDGE_BOX(y, d.height)[0];
      for (let i = 0; i < across; i++) hedgeCard(m, hue, s, [HEDGE_PIECE / 2 + m.r(0.03, 0.06), y, ((i + 0.5) / across - 0.5) * 2 * w], [1, 0, 0], y / d.height);
    }
  },
  creeperIvy(m, d, hue) {
    curtain(m, d, hue, CELL.ivy);
  },
  creeperMagenta(m, d, hue) {
    curtain(m, d, hue, CELL.bougain);
  },
};

/** Metres that one piece of hedge covers along the hedge. */
export const HEDGE_PIECE = 1.28;
/**
 * Profile of the box of a hedge `h` high as `streets/barriers.js` draws it, 0.8 m thick whatever its height.
 * @returns {[number, number]} half its width at height y, and how much that grows per metre of height
 */
export function HEDGE_BOX(y, h) {
  const [foot, belly, shoulder] = [0.4 * 0.86, 0.4 * 1.04, 0.4 * 0.72];
  const bend = 0.55 * h;
  if (y < bend) return [lerp(foot, belly, (y + 0.1) / (bend + 0.1)), (belly - foot) / (bend + 0.1)];
  return [lerp(belly, shoulder, Math.min(1, (y - bend) / (h - bend))), (shoulder - belly) / (h - bend)];
}

/** A leaf card that lies on a face of a hedge, tilted a little: `out` = the way the face looks, `high` 0…1. */
function hedgeCard(m, hue, s, p, out, high, tilt = 0.13) {
  const n = unit(out.map((k) => k + m.r(-tilt, tilt)));
  const u = unit(cross(Math.abs(n[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0], n));
  const v = cross(n, u);
  const roll = m.r(0, TAU);
  const [c, k0] = [Math.cos(roll) * s, Math.sin(roll) * s];
  // Every card looks its own way in the light, or the face would read as one board. The few large ones of Low less so, or each shows.
  const own = m.high ? 1 : 0.3;
  const lit = unit([n[0] + own * m.r(-0.45, 0.45), n[1] + 0.35 + own * m.r(-0.3, 0.3), n[2] + own * m.r(-0.3, 0.3)]);
  m.quad(p, [0, 1, 2].map((k) => u[k] * c + v[k] * k0), [0, 1, 2].map((k) => v[k] * c - u[k] * k0), CELL.box, hue[0].map((k) => k * (1 + own * m.r(-0.22, 0.18))), hue[1], () => [lit, lerp(0.62, 1, clamp01(high * 1.4))], { flutter: 0.1 });
}

function hedgeSides(m, { height: H }, hue) {
  m.wood = 0;
  const s = m.high ? 0.17 : 0.26;
  const [rows, along] = m.high ? [6, 7] : [4, 3];
  for (const f of [-1, 1]) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < along; i++) {
        const y = lerp(s * 0.4, H - s * 1.15, clamp01((j + m.r(-0.25, 0.25)) / (rows - 1)));
        const [w, slope] = HEDGE_BOX(y, H);
        // Bricks, not a grid; in the hollow of the face a card stands out a little more.
        const x = ((i + (j % 2 ? 0.75 : 0.25)) / along - 0.5) * HEDGE_PIECE + m.r(-0.05, 0.05);
        hedgeCard(m, hue, s * m.r(0.9, 1.1), [x, y, f * (w + m.r(0.035, 0.075))], unit([0, -slope, f]), y / H, m.high ? 0.12 : 0.08);
      }
    }
  }
  // The rim between face and top, where neither lies flat.
  const rim = m.high ? 9 : 4;
  const [w] = HEDGE_BOX(H, H);
  for (const f of [-1, 1]) for (let i = 0; i < rim; i++) hedgeCard(m, hue, m.high ? 0.115 : 0.19, [((i + 0.5) / rim - 0.5) * HEDGE_PIECE, H - (m.high ? 0.075 : 0.14), f * (w + (m.high ? 0.09 : 0.13))], unit([0, 0.75, f]), 1, 0.05);
  const top = m.high ? 10 : 4;
  for (let i = 0; i < top; i++) hedgeCard(m, hue, s, [((i + 0.5) / top - 0.5) * HEDGE_PIECE, H + m.r(0.02, 0.04), (i % 2 ? 1 : -1) * 0.14], [0, 1, 0], 1, 0.04);
}

/** Upright cards crossed at the middle. */
function tuft(m, { height: H, crownR: R }, hue, cell, n, share) {
  m.wood = 0;
  const count = m.high ? n : 3;
  for (let i = 0; i < count; i++) {
    const a = i * 2.399963;
    const w = R * lerp(0.95, 0.62, share);
    const e = count > 3 ? R * 0.32 * Math.sqrt(i / count) : 0;
    const half = (H * (i ? 0.97 * m.r(0.82, 1) : 1)) / 2;
    m.quad([Math.cos(a) * e, half - 0.03, Math.sin(a) * e], [-Math.sin(a) * w, 0, Math.cos(a) * w], [Math.cos(a) * 0.12 * half, half, Math.sin(a) * 0.12 * half], cell, hue[0].map((v) => v * m.r(0.88, 1.1)), hue[1],
      (q) => [unit([q[0] / R, 1.1, q[2] / R]), lerp(0.5, 1, clamp01(q[1] / (H * 0.7)))], { flip: i % 2 === 1, flutter: 0.8 });
  }
}

/**
 * Creeper that lies over the top of a wall along x and hangs down on both sides. The top of the wall is at 78 % of the
 * height; walls are 0.25 m thick.
 */
function curtain(m, { height: H, crownR: R }, hue, cell) {
  m.wood = 0;
  const top = H * 0.78;
  const long = R * 0.7;
  const put = (p, out, s, ao) => {
    const u = unit(cross([0, 1, 0], out));
    const v = cross(out, u);
    const roll = cell === CELL.ivy ? m.r(-0.35, 0.35) : m.r(0, TAU);
    const [c, k0] = [Math.cos(roll) * s, Math.sin(roll) * s];
    m.quad(p, [0, 1, 2].map((k) => u[k] * c + v[k] * k0), [0, 1, 2].map((k) => v[k] * c - u[k] * k0), cell, hue[0].map((k) => k * m.r(0.84, 1.14)), hue[1], () => [unit([out[0] * 0.5, out[1] + 0.4, out[2]]), ao], { flutter: 0.4 });
  };
  for (const f of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const down = (i % 3) / 3;
      const s = R * 0.3;
      put([(((i * 0.382) % 1) - 0.5) * 2 * long, top + 0.02 - down * top * 0.75 * m.r(0.7, 1), f * m.r(0.17, 0.27)], unit([m.r(-0.3, 0.3), m.r(0, 0.3), f]), s, lerp(1, 0.75, down));
    }
  }
  for (let i = 0; i < 6; i++) put([((i + 0.5) / 6 - 0.5) * 2 * long, top + H * 0.08, m.r(-0.08, 0.08)], unit([m.r(-0.5, 0.5), 1.1, m.r(-0.6, 0.6)]), H * 0.17, 1);
}

/** Low shrub without a visible stem; rows of [count, distance, height, radius, half height], in crown units. */
function mound(m, { height: H, crownR: R }, hue, { rows, ...leaf }) {
  m.wood = 0;
  const clusters = ringed(m, rows.map(([n, dist, y, r, h]) => [n, R * dist, H * y, [R * r, H * h, R * r]]), 0.12);
  for (const c of clusters) {
    m.core(c.p, c.r, leaf.cell, hue[0], hue[1], { share: 0.6 });
    m.leaves(c.p, c.r, { under: -0.8, face: 0.6, ...leaf, c1: hue[0], c2: hue[1], crown: { y0: 0, y1: H, r: R } });
  }
}

/** Farthest that a plant reaches from its axis below a height. */
export function widthBelow({ position, index }, height) {
  let wide = 0;
  for (let i = 0; i < index.length; i++) {
    const a = 3 * index[i];
    const b = 3 * index[i % 3 === 2 ? i - 2 : i + 1];
    const below = position[a + 1] < height;
    if (below) wide = Math.max(wide, Math.hypot(position[a], position[a + 2]));
    if (below === position[b + 1] < height) continue;
    // The side of a triangle crosses the height.
    const t = (height - position[a + 1]) / (position[b + 1] - position[a + 1]);
    wide = Math.max(wide, Math.hypot(lerp(position[a], position[b], t), lerp(position[a + 2], position[b + 2], t)));
  }
  return wide;
}

/**
 * Several plants in one mesh. `kind` says which instances show a vertex: 0 all of them, else those with row `kind` − 1.
 * @param {{ plant: object, kind: number }[]} list `plant`: result of `buildPlant`
 */
export function mergePlants(list) {
  const out = { woodCount: 0, triangles: 0, radius: 0, y0: Infinity, y1: -Infinity };
  const vertices = list.reduce((n, { plant }) => n + plant.cell.length, 0);
  for (const name of ['position', 'normal', 'uv', 'cell', 'c1', 'c2', 'card', 'leafy']) {
    const { constructor: Type, length } = list[0].plant[name];
    out[name] = new Type((length / list[0].plant.cell.length) * vertices);
    let at = 0;
    for (const { plant } of list) {
      out[name].set(plant[name], at);
      at += plant[name].length;
    }
  }
  out.kind = new Uint8Array(vertices);
  out.index = new Uint16Array(list.reduce((n, { plant }) => n + plant.index.length, 0));
  let base = 0;
  let at = 0;
  for (const { plant, kind } of list) {
    out.kind.fill(kind, base, base + plant.cell.length);
    for (let i = 0; i < plant.index.length; i++) out.index[at++] = plant.index[i] + base;
    base += plant.cell.length;
    out.triangles += plant.triangles;
    out.radius = Math.max(out.radius, plant.radius);
    out.y0 = Math.min(out.y0, plant.y0);
    out.y1 = Math.max(out.y1, plant.y1);
  }
  return out;
}

/** Names `buildPlant` knows. */
export const PLANTS = Object.keys(MAKERS);

/**
 * Build one plant.
 * @param {string} name a `treeSpecies` name, or one of `SHRUBS` or `DRESS` (`species.js`)
 * @param {{ height: number, crownR: number, trunkR: number }} dims metres
 * @param {number} variant seed of the individual
 * @param {number} detail one of `DETAIL`
 * @returns {{ position, normal, uv, cell, c1, c2, card: Float32Array, leafy: Uint8Array, index: Uint16Array, woodCount: number,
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
    for (const [list, step] of [[out.position, 3], [out.card, 4]]) {
      for (let i = 0; i < list.length; i += step) {
        list[i] *= kx;
        if (list[i + 1] > 0) list[i + 1] *= ky;
        list[i + 2] *= kx;
      }
    }
    out.radius *= kx;
    out.y1 *= ky;
  }
  return out;
}

/**
 * The pedestrian graph as people use it: connected parts, directed walking geometry, the choice of the next
 * edge. Three-free. A directed edge is `de = 2·edge + dir`; `d` is the distance walked along it.
 */

import { hyp, pause } from './pause.js';

/** A part of the network shorter than this is left empty (m). */
export const MIN_COMPONENT = 300;
export const OVER = 1; export const ALONG = 2;

export class PathNet {
  /** @param {object} paths `world.paths` @param {object} world */
  constructor(paths, world) {
    this.paths = paths; this.world = world;
    const kind = world.ids.pathKind;
    this.K = kind;
    /** `kindMask` of the paths on which people may stop, for `nearestEdge`. */
    this.offStreet = ~((1 << kind.crossing) | (1 << kind.underpass));
    /** 1 = nobody walks there: the line runs into a wall or a building. Filled tile by tile. */
    this.closed = new Uint8Array(paths.edges.count);
    // An underpass has no geometry: people in it would walk over the road or the rails above it.
    for (let e = 0; e < paths.edges.count; e++) if (paths.edges.kind[e] === kind.underpass) this.closed[e] = 1;
    /**
     * Paths that are no crossings but lie on a carriageway: `OVER`, a short one over a quiet street without a crossing record; `ALONG`, one that runs
     * in the road, which people avoid. Filled tile by tile, when the surfaces are known.
     */
    this.street = new Uint8Array(paths.edges.count);
    this.component = new Int32Array(paths.nodes.count).fill(-1);
    this.componentLength = [];
    this.ready = false;
  }

  /** Generator: finds the connected parts. */
  * build() {
    const { nodes, edges } = this.paths; const { component } = this; const stack = []; const p = pause(); let work = 0;
    for (let n = 0; n < nodes.count; n++) {
      if (component[n] >= 0) continue;
      const id = this.componentLength.length; let length = 0;
      component[n] = id; stack.push(n);
      while (stack.length) {
        const m = stack.pop();
        for (let i = nodes.adjStart[m]; i < nodes.adjStart[m + 1]; i++) {
          const de = nodes.adj[i]; const to = this.paths.endNode(de);
          if (!(de & 1)) length += edges.length[de >> 1];
          if (component[to] < 0) { component[to] = id; stack.push(to); }
        }
        if (++work % 64 === 0 && p.due()) { yield; p.begin(); }
      }
      this.componentLength.push(length);
    }
    let longest = 0; for (const l of this.componentLength) if (l > longest) longest = l;
    this.minimum = Math.min(MIN_COMPONENT, longest);
    this.ready = true;
  }

  componentOf(e) { return this.component[this.paths.edges.a[e]]; }
  usable(e) { return !this.closed[e] && this.componentLength[this.componentOf(e)] >= this.minimum; }
  length(de) { return this.paths.edges.length[de >> 1]; }
  kind(de) { return this.paths.edges.kind[de >> 1]; }
  halfWidth(de) { return this.paths.edges.width[de >> 1] / 2; }
  /** Index into `roads.crossings`, or −1. */
  crossing(de) { return this.paths.edges.ref[de >> 1]; }
  /** Over a carriageway: the whole edge has to be walked without a stop. */
  isCrossing(de) { const k = this.paths.edges.kind[de >> 1]; return k === this.K.crossing || k === this.K.underpass; }
  /** One looks before one enters it, and does not stop on it. */
  inRoad(de) { return this.isCrossing(de) || this.street[de >> 1] !== 0; }
  onDeck(de) { return this.paths.edges.yStart[de >> 1] >= 0; }

  /** Point after `d` metres, `side` metres to the right of the walker. `out` = [x, z, heading of travel]. */
  point(de, d, side, out) {
    const e = de >> 1;
    if (de & 1) { this.paths.pointAlong(e, this.paths.edges.length[e] - d, out, -side); out[2] += out[2] > 0 ? -Math.PI : Math.PI; } else this.paths.pointAlong(e, d, out, side);
    return out;
  }

  /** Height of the profile on a deck or a flight of stairs. */
  deckHeight(de, d) { const e = de >> 1; return this.paths.heightAlong(e, de & 1 ? this.paths.edges.length[e] - d : d); }

  /**
   * Where (x, z) is on `de`, looked for within `reach` metres round `d`. `out` = [d, side (+ right), distance].
   */
  project(de, x, z, d, reach, out) {
    const { edges } = this.paths; const e = de >> 1; const L = edges.length[e]; const back = de & 1;
    const s = back ? L - d : d; const v0 = edges.vertStart[e]; const v1 = edges.vertStart[e + 1] - 1;
    let best = Infinity; let bs = s; let bo = 0;
    for (let v = v0; v < v1; v++) {
      if (edges.cum[v + 1] < s - reach || edges.cum[v] > s + reach) continue;
      const ax = edges.xz[2 * v]; const az = edges.xz[2 * v + 1]; const dx = edges.xz[2 * v + 2] - ax; const dz = edges.xz[2 * v + 3] - az;
      const l2 = dx * dx + dz * dz; if (l2 === 0) continue;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = x - ax - dx * t; const qz = z - az - dz * t; const q = qx * qx + qz * qz;
      if (q < best) { best = q; const l = Math.sqrt(l2); bs = edges.cum[v] + l * t; bo = (dx * qz - dz * qx) / l; }
    }
    out[0] = back ? L - bs : bs; out[1] = back ? -bo : bo; out[2] = Math.sqrt(best);
    return out;
  }

  /**
   * The next directed edge after `de`, drawn by weight.
   * @param {number} de @param {() => number} next uniform numbers
   * @param {{ likes?: Float32Array, from?: {x,z}, to?: {x,z}, cross?: number }} [o] `likes`: factor per path kind; `from`: walk away from
   *   there; `to`: walk towards there; `cross`: factor on crossings
   * @returns {number} the reverse of `de` at a dead end
   */
  choose(de, next, o = {}) {
    const { nodes, edges } = this.paths; const n = this.paths.endNode(de);
    const p = P1; this.point(de, this.length(de), 0, p); const h = p[2];
    const nx = p[0]; const nz = p[1];
    let sum = 0; const from = nodes.adjStart[n]; const to = nodes.adjStart[n + 1];
    if (W.length < to - from) W = new Float64Array(2 * (to - from));
    for (let i = from; i < to; i++) {
      const c = nodes.adj[i]; let w = 0;
      if ((c ^ de) !== 1 && !this.closed[c >> 1]) {
        this.point(c, 0, 0, p);
        const turn = Math.cos(p[2] - h);
        w = 0.12 + (1 + turn) * (1 + turn) * 0.5;
        const k = edges.kind[c >> 1];
        if (o.likes) w *= o.likes[k];
        if (this.isCrossing(c)) w *= o.cross ?? 0.35; else if (this.street[c >> 1] === ALONG) w *= 0.03;
        if (nodes.adjStart[this.paths.endNode(c) + 1] - nodes.adjStart[this.paths.endNode(c)] === 1) w *= edges.length[c >> 1] < 25 ? 0.02 : 0.1;
        const goal = o.to || o.from;
        if (goal) {
          this.point(c, Math.min(12, this.length(c)), 0, p);
          const gx = goal.x - nx; const gz = goal.z - nz; const l = hyp(gx, gz) || 1;
          const q = hyp(p[0] - nx, p[1] - nz) || 1;
          const along = ((p[0] - nx) * gx + (p[1] - nz) * gz) / l / q * (o.to ? 1 : -1);
          w *= Math.exp(3 * along);
        }
      }
      W[i - from] = w; sum += w;
    }
    if (!(sum > 0)) return de ^ 1;
    let r = next() * sum;
    for (let i = from; i < to; i++) { r -= W[i - from]; if (r < 0 && W[i - from] > 0) return nodes.adj[i]; }
    for (let i = to - 1; i >= from; i--) if (W[i - from] > 0) return nodes.adj[i];
    return de ^ 1;
  }
}
const P1 = [0, 0, 0]; let W = new Float64Array(16);

/**
 * Shared base of the road graph and the pedestrian graph: decoding of node/edge columns
 * (docs/DATA_FORMAT.md 8.9), a uniform spatial hash over segments and nodes, geometry
 * along edges, and A* over directed edges. Three-free.
 *
 * A directed edge is `de = 2·edge + dir`: dir 0 travels a→b, dir 1 travels b→a.
 * `s` is always measured in metres from node a, whatever the travel direction.
 */
import { decodePoints } from './decode.js';

const CELL = 32;                                    // metres per spatial-hash cell
const TIE = 1e-9;

/** Node/edge columns → decoded geometry; both ends included in every polyline. */
export function decodeGraph(j) {
  const e = j.edges;
  const N = j.nodes.xz;
  const E = e.a.length;
  const k = 0.1;
  const vertStart = new Uint32Array(E + 1);
  for (let i = 0; i < E; i++) vertStart[i + 1] = vertStart[i] + e.n[i] + 2;
  const V = vertStart[E];
  const xz = new Float32Array(2 * V);
  const cum = new Float32Array(V);
  const length = new Float32Array(E);
  for (let i = 0, p = 0; i < E; i++) {              // p = next interior vertex in e.xz
    let X = N[2 * e.a[i]];
    let Z = N[2 * e.a[i] + 1];
    let len = 0;
    const v = vertStart[i];
    xz[2 * v] = X * k;
    xz[2 * v + 1] = Z * k;
    for (let m = 1; m <= e.n[i] + 1; m++) {
      const last = m > e.n[i];
      const nx = last ? N[2 * e.b[i]] : X + e.xz[2 * p];
      const nz = last ? N[2 * e.b[i] + 1] : Z + e.xz[2 * p + 1];
      if (!last) p++;
      len += Math.hypot(nx - X, nz - Z) * k;
      X = nx;
      Z = nz;
      xz[2 * (v + m)] = X * k;
      xz[2 * (v + m) + 1] = Z * k;
      cum[v + m] = len;
    }
    length[i] = len;
  }
  const yStart = new Int32Array(E).fill(-1);
  const y = new Float32Array(e.y.length);
  for (let q = 0, p = 0; q < e.yEdge.length; q++) {
    yStart[e.yEdge[q]] = p;
    for (let m = 0, h = 0, c = e.n[e.yEdge[q]] + 2; m < c; m++, p++) {
      h += e.y[p];
      y[p] = h * k;
    }
  }
  return { nodeXZ: decodePoints(N, 0, 0, k), vertStart, xz, cum, length, yStart, y };
}

/** Compressed lists of items per cell of a uniform grid. */
class Cells {
  constructor(bounds) {
    this.x0 = bounds.xMin;
    this.z0 = bounds.zMin;
    this.nx = Math.max(1, Math.ceil((bounds.xMax - bounds.xMin) / CELL));
    this.nz = Math.max(1, Math.ceil((bounds.zMax - bounds.zMin) / CELL));
    this.start = new Uint32Array(this.nx * this.nz + 1);
    this.items = new Uint32Array(0);
  }

  cx(x) {
    const c = Math.floor((x - this.x0) / CELL);
    return c < 0 ? 0 : c >= this.nx ? this.nx - 1 : c;
  }

  cz(z) {
    const c = Math.floor((z - this.z0) / CELL);
    return c < 0 ? 0 : c >= this.nz ? this.nz - 1 : c;
  }

  /** `visit(put)` must call put(cell, item) for every pair, identically on both passes. */
  fill(visit) {
    const { start } = this;
    visit((c) => { start[c + 1]++; });
    for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c];
    this.items = new Uint32Array(start[start.length - 1]);
    const next = start.slice();
    visit((c, item) => { this.items[next[c]++] = item; });
  }
}

// Turning on the spot at a node that is no dead end: no car can do it, so a route goes round the block for it.
const TURN_BACK_S = 120;
const TURN_BACK_M = 1500;
const COS_BACK = Math.cos((150 * Math.PI) / 180);
const DIRECTION = [0, 0];

/** Base class of `RoadGraph` and `PedGraph`. */
export class EdgeGraph {
  /**
   * @param {object} nodes `{ count, xz, adjStart, adj, … }`
   * @param {object} edges `{ count, a, b, vertStart, xz, cum, length, yStart, y, … }`
   * @param {{ bounds: object, heightAt: Function }} world
   */
  constructor(nodes, edges, world) {
    this.nodes = nodes;
    this.edges = edges;
    this._world = world;
    this._indexSegments(world.bounds);
    this._stamp = new Uint32Array(edges.count);
    this._stampId = 0;
    this._t = new Float64Array(1);
    this._search = null;
  }

  _indexSegments(bounds) {
    const { count, vertStart, xz } = this.edges;
    const segEdge = new Uint32Array(vertStart[count]);
    for (let e = 0; e < count; e++) segEdge.fill(e, vertStart[e], vertStart[e + 1]);
    this._segEdge = segEdge;
    const cells = new Cells(bounds);
    const reach = CELL * Math.SQRT1_2 + 0.01;
    cells.fill((put) => {
      for (let e = 0; e < count; e++) {
        for (let v = vertStart[e]; v < vertStart[e + 1] - 1; v++) {
          const ax = xz[2 * v];
          const az = xz[2 * v + 1];
          const dx = xz[2 * v + 2] - ax;
          const dz = xz[2 * v + 3] - az;
          const l = Math.hypot(dx, dz) || 1;
          const i0 = cells.cx(Math.min(ax, ax + dx));
          const i1 = cells.cx(Math.max(ax, ax + dx));
          const j0 = cells.cz(Math.min(az, az + dz));
          const j1 = cells.cz(Math.max(az, az + dz));
          const single = i0 === i1 || j0 === j1;
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              if (!single) {                        // skip cells the segment's line stays clear of
                const px = cells.x0 + (i + 0.5) * CELL - ax;
                const pz = cells.z0 + (j + 0.5) * CELL - az;
                if (Math.abs(px * dz - pz * dx) / l > reach) continue;
              }
              put(i + j * cells.nx, v);
            }
          }
        }
      }
    });
    this._segCells = cells;
    const nodeCells = new Cells(bounds);
    const { nodes } = this;
    nodeCells.fill((put) => {
      for (let n = 0; n < nodes.count; n++) {
        put(nodeCells.cx(nodes.xz[2 * n]) + nodeCells.cz(nodes.xz[2 * n + 1]) * nodeCells.nx, n);
      }
    });
    this._nodeCells = nodeCells;
  }

  // ---- hooks for subclasses -------------------------------------------------------------

  /** Whether travel along directed edge `de` is allowed. */
  isPermitted(de) {
    return de >= 0 && de < 2 * this.edges.count;
  }

  /** Whether directed edge `to` may follow directed edge `from`. */
  turnAllowed(from, to) {
    return this.isPermitted(from) && this.isPermitted(to) && this.endNode(from) === this.startNode(to);
  }

  _filter() { return null; }                       // compiled edge filter of nearestEdge options

  _accepts() { return true; }                      // (filter, edge, segment); position on it in _t[0]

  _perMetre() { return 1; }                        // routing cost of one metre of edge e

  _minPerMetre() { return 1; }                     // lower bound of _perMetre over all edges

  _nodePenalty() { return 0; }                     // routing cost of passing the end of de

  _excluded() { return false; }                    // edges a route may not use

  // ---- topology -------------------------------------------------------------------------

  /** Node a directed edge leaves. */
  startNode(de) {
    return de & 1 ? this.edges.b[de >> 1] : this.edges.a[de >> 1];
  }

  /** Node a directed edge arrives at. */
  endNode(de) {
    return de & 1 ? this.edges.a[de >> 1] : this.edges.b[de >> 1];
  }

  // ---- geometry along an edge -----------------------------------------------------------

  /** Index of the first vertex of the segment that contains arc length s (clamped). */
  segmentAt(edge, s) {
    const { vertStart, cum } = this.edges;
    let lo = vertStart[edge];
    let hi = vertStart[edge + 1] - 2;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (cum[m] <= s) lo = m;
      else hi = m - 1;
    }
    return lo;
  }

  /**
   * Point at arc length s (clamped to the edge), `offset` metres right of the centreline.
   * @param {number} edge @param {number} s @param {number[]|Float32Array} [out]
   * @param {number} [offset]
   * @returns `out` = [x, z, heading of the a→b direction]
   */
  pointAlong(edge, s, out = [0, 0, 0], offset = 0) {
    const { xz, cum } = this.edges;
    const v = this.segmentAt(edge, s);
    const dx = xz[2 * v + 2] - xz[2 * v];
    const dz = xz[2 * v + 3] - xz[2 * v + 1];
    let t = (s - cum[v]) / (cum[v + 1] - cum[v]);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const k = offset === 0 ? 0 : offset / Math.sqrt(dx * dx + dz * dz);
    out[0] = xz[2 * v] + dx * t - dz * k;
    out[1] = xz[2 * v + 1] + dz * t + dx * k;
    out[2] = Math.atan2(dx, -dz);
    return out;
  }

  /** Unit direction a→b at arc length s. @returns `out` = [dx, dz] */
  tangentAlong(edge, s, out = [0, 0]) {
    const { xz } = this.edges;
    const v = this.segmentAt(edge, s);
    const dx = xz[2 * v + 2] - xz[2 * v];
    const dz = xz[2 * v + 3] - xz[2 * v + 1];
    const l = 1 / Math.sqrt(dx * dx + dz * dz);
    out[0] = dx * l;
    out[1] = dz * l;
    return out;
  }

  /**
   * Height of the way at arc length s, metres above sea level: the stored profile where the
   * edge has one (level across its width), else the terrain at the (offset) point.
   */
  heightAlong(edge, s, offset = 0) {
    const { xz, cum, yStart, y, vertStart } = this.edges;
    const v = this.segmentAt(edge, s);
    let t = (s - cum[v]) / (cum[v + 1] - cum[v]);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (yStart[edge] >= 0) {
      const p = yStart[edge] + v - vertStart[edge];
      return y[p] + (y[p + 1] - y[p]) * t;
    }
    const dx = xz[2 * v + 2] - xz[2 * v];
    const dz = xz[2 * v + 3] - xz[2 * v + 1];
    const k = offset === 0 ? 0 : offset / Math.sqrt(dx * dx + dz * dz);
    return this._world.heightAt(xz[2 * v] + dx * t - dz * k, xz[2 * v + 1] + dz * t + dx * k);
  }

  // ---- spatial queries ------------------------------------------------------------------

  /**
   * Ids of the edges whose centreline passes within r metres of (x, z), ascending.
   * @param {number[]} [out] cleared and filled
   */
  edgesNear(x, z, r, out = []) {
    out.length = 0;
    const c = this._segCells;
    const { xz } = this.edges;
    const id = ++this._stampId;
    const r2 = r * r;
    const i1 = c.cx(x + r);
    const j1 = c.cz(z + r);
    for (let j = c.cz(z - r); j <= j1; j++) {
      for (let i = c.cx(x - r); i <= i1; i++) {
        const cell = i + j * c.nx;
        for (let p = c.start[cell]; p < c.start[cell + 1]; p++) {
          const v = c.items[p];
          const e = this._segEdge[v];
          if (this._stamp[e] === id) continue;
          const ax = xz[2 * v];
          const az = xz[2 * v + 1];
          const dx = xz[2 * v + 2] - ax;
          const dz = xz[2 * v + 3] - az;
          let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = x - ax - dx * t;
          const qz = z - az - dz * t;
          if (qx * qx + qz * qz <= r2) {
            this._stamp[e] = id;
            out.push(e);
          }
        }
      }
    }
    return out.sort((a, b) => a - b);
  }

  /**
   * Nearest edge to (x, z), or null when none qualifies within `opts.maxDist`.
   * Allocation-free when `out` is given. Equal distances resolve to the lower edge id.
   * @param {object} [opts] `maxDist` (m, default no limit) and the filters of the subclass
   * @param {object} [out] result object to reuse
   * @returns {{ edge, s, dist, offset, x, z, dir, heading }|null} `s` metres from node a;
   *   `offset` metres right of the centreline; (x, z) the point on it; `dir` the travel
   *   direction that `heading` (radians) describes
   */
  nearestEdge(x, z, opts, out) {
    const c = this._segCells;
    const { xz, cum } = this.edges;
    const filter = opts ? this._filter(opts) : null;
    const maxDist = opts && opts.maxDist !== undefined ? opts.maxDist : Infinity;
    let best = maxDist * maxDist;
    let bestV = -1;
    let bestE = -1;
    let bestT = 0;
    const ci = c.cx(x);
    const cj = c.cz(z);
    const lx = x - c.x0 - ci * CELL;
    const lz = z - c.z0 - cj * CELL;
    const border = Math.min(lx, lz, CELL - lx, CELL - lz);   // negative outside the world: conservative
    const rings = Math.max(ci, cj, c.nx - 1 - ci, c.nz - 1 - cj);
    for (let ring = 0; ring <= rings; ring++) {
      const clear = (ring - 1) * CELL + border;     // nothing in this ring is nearer than this
      if (clear > 0 && clear * clear > best) break;
      for (let j = cj - ring; j <= cj + ring; j++) {
        if (j < 0 || j >= c.nz) continue;
        const step = ring && j !== cj - ring && j !== cj + ring ? 2 * ring : 1;
        for (let i = ci - ring; i <= ci + ring; i += step) {
          if (i < 0 || i >= c.nx) continue;
          const cell = i + j * c.nx;
          for (let p = c.start[cell]; p < c.start[cell + 1]; p++) {
            const v = c.items[p];
            const ax = xz[2 * v];
            const az = xz[2 * v + 1];
            const dx = xz[2 * v + 2] - ax;
            const dz = xz[2 * v + 3] - az;
            let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const qx = x - ax - dx * t;
            const qz = z - az - dz * t;
            const d2 = qx * qx + qz * qz;
            if (d2 > best + TIE) continue;
            const e = this._segEdge[v];
            if (bestE >= 0 && d2 >= best - TIE && e >= bestE) continue;
            this._t[0] = t;                         // by scratch array: a double argument would be boxed
            if (filter && !this._accepts(filter, e, v)) continue;
            best = Math.min(best, d2);
            bestV = v;
            bestE = e;
            bestT = t;
          }
        }
      }
    }
    if (bestE < 0) return null;
    const o = out || {
      edge: 0, s: 0, dist: 0, offset: 0, x: 0, z: 0, dir: 0, heading: 0,
    };
    const dx = xz[2 * bestV + 2] - xz[2 * bestV];
    const dz = xz[2 * bestV + 3] - xz[2 * bestV + 1];
    o.edge = bestE;
    o.s = cum[bestV] + (cum[bestV + 1] - cum[bestV]) * bestT;
    o.x = xz[2 * bestV] + dx * bestT;
    o.z = xz[2 * bestV + 1] + dz * bestT;
    const px = x - o.x;
    const pz = z - o.z;
    o.dist = Math.sqrt(px * px + pz * pz);
    o.offset = (pz * dx - px * dz) / Math.sqrt(dx * dx + dz * dz);
    const wanted = opts && opts.heading !== undefined ? opts.heading : null;
    o.dir = 0;
    if (wanted !== null && this.isPermitted(2 * bestE + 1)
        && Math.sin(wanted) * dx - Math.cos(wanted) * dz < 0) o.dir = 1;
    o.heading = o.dir ? Math.atan2(-dx, dz) : Math.atan2(dx, -dz);
    return o;
  }

  /** Id of the nearest node within `maxDist` metres, or −1. */
  nodeNear(x, z, maxDist = Infinity) {
    const c = this._nodeCells;
    const { xz } = this.nodes;
    let best = maxDist * maxDist;
    let id = -1;
    const ci = c.cx(x);
    const cj = c.cz(z);
    const lx = x - c.x0 - ci * CELL;
    const lz = z - c.z0 - cj * CELL;
    const border = Math.min(lx, lz, CELL - lx, CELL - lz);
    const rings = Math.max(ci, cj, c.nx - 1 - ci, c.nz - 1 - cj);
    for (let ring = 0; ring <= rings; ring++) {
      const clear = (ring - 1) * CELL + border;
      if (clear > 0 && clear * clear > best) break;
      for (let j = cj - ring; j <= cj + ring; j++) {
        if (j < 0 || j >= c.nz) continue;
        const step = ring && j !== cj - ring && j !== cj + ring ? 2 * ring : 1;
        for (let i = ci - ring; i <= ci + ring; i += step) {
          if (i < 0 || i >= c.nx) continue;
          const cell = i + j * c.nx;
          for (let p = c.start[cell]; p < c.start[cell + 1]; p++) {
            const n = c.items[p];
            const dx = x - xz[2 * n];
            const dz = z - xz[2 * n + 1];
            const d2 = dx * dx + dz * dz;
            if (d2 < best || (d2 === best && (id < 0 || n < id))) {
              best = d2;
              id = n;
            }
          }
        }
      }
    }
    return id;
  }

  // ---- routing --------------------------------------------------------------------------

  /** Normalise a route end to `{ node }` or `{ edge, s, dir }` (dir −1 = either). */
  _terminal(t, opts) {
    if (typeof t === 'number') t = { node: t };
    if (!t || typeof t !== 'object') throw new TypeError('route: an end must be a node id or an object, not ' + String(t));
    const index = (id, count, what) => {
      if (typeof id !== 'number') throw new TypeError(`route: ${what} must be a number, not ${String(id)}`);
      if (!(Number.isInteger(id) && id >= 0 && id < count)) throw new RangeError(`route: no ${what} ${id}`);
    };
    for (const k of ['s', 'x', 'z', 'y', 'heading']) {
      if (t[k] !== undefined && !Number.isFinite(t[k])) throw new TypeError(`route: ${k} must be a finite number, not ${String(t[k])}`);
    }
    if (t.node !== undefined) {
      index(t.node, this.nodes.count, 'node');
      return { node: t.node, edge: -1, s: 0, dir: -1 };
    }
    if (t.edge !== undefined) {
      index(t.edge, this.edges.count, 'edge');
      if (![undefined, -1, 0, 1].includes(t.dir)) throw new RangeError('route: dir must be 0 or 1, not ' + String(t.dir));
      const s = Math.min(Math.max(t.s ?? 0, 0), this.edges.length[t.edge]);
      return { node: -1, edge: t.edge, s, dir: t.dir ?? -1 };
    }
    if (t.x === undefined || t.z === undefined) throw new TypeError('route: an end needs a node, an edge, or x and z');
    const hit = this.nearestEdge(t.x, t.z, this._snapOptions(t, opts));
    if (!hit) return null;
    return { node: -1, edge: hit.edge, s: hit.s, dir: t.heading === undefined ? -1 : hit.dir };
  }

  _snapOptions() { return {}; }

  /**
   * Is going from `from` into `to` a turn on the spot, sharper than 150°? A piece of road shorter than 5 m
   * between two others does not count: then the direction before it, on `before` (−1 none), is taken.
   */
  _turnsBack(before, from, to) {
    const short = before >= 0 && this.edges.length[from >> 1] < 5;
    const a = this._endDirection(short ? before : from, 1);
    const ax = a[0]; const az = a[1];
    const b = this._endDirection(to, 0);
    return ax * b[0] + az * b[1] < COS_BACK;
  }

  /** Unit direction of travel at the start (0) or end (1) of a directed edge, over its last 3 m or so. */
  _endDirection(de, end) {
    const edge = de >> 1;
    const back = de & 1;
    const L = this.edges.length[edge];
    const at = (back ? 1 - end : end) * L;               // arc length of that end
    const t = this.tangentAlong(edge, at > 0 ? Math.max(L - 1.5, 0) : Math.min(1.5, L), DIRECTION);
    if (back) { t[0] = -t[0]; t[1] = -t[1]; }
    return t;
  }

  /**
   * Cheapest route (A* over directed edges).
   * @param {number|object} from node id, `{ node }`, `{ edge, s, dir? }` or
   *   `{ x, z, heading? }` (snapped to the nearest usable edge)
   * @param {number|object} to the same forms
   * @param {object} [opts] `metric`: 'distance' = metres only; `uTurns`: allow turning back
   *   at any node (default: only at a dead end); more in the subclass
   * @returns {{ edges: Uint32Array, s0: number, s1: number, length: number, cost: number }|null}
   *   directed edges in driving order; the first is entered at arc length s0 and the last
   *   left at s1 (both from node a of their edge); null when there is no route
   * @throws {RangeError} when a node or an edge does not exist
   * @throws {TypeError} when an end is malformed (wrong type, NaN, no position)
   */
  route(from, to, opts = {}) {
    const A = this._terminal(from, opts);
    const B = this._terminal(to, opts);
    if (!A || !B) return null;
    const { nodes, edges } = this;
    const E2 = 2 * edges.count;
    const plain = opts.metric === 'distance';
    const per = (e) => (plain ? 1 : this._perMetre(e));
    const minPer = plain ? 1 : this._minPerMetre();
    if (A.node >= 0 && A.node === B.node) {
      return { edges: new Uint32Array(0), s0: 0, s1: 0, length: 0, cost: 0 };
    }
    const gx = B.node >= 0 ? nodes.xz[2 * B.node] : this.pointAlong(B.edge, B.s)[0];
    const gz = B.node >= 0 ? nodes.xz[2 * B.node + 1] : this.pointAlong(B.edge, B.s)[1];

    // States: 0…E2−1 = "at the end of directed edge de"; E2, E2+1 = goal on B.edge by dir.
    const S = this._search || (this._search = {
      g: new Float64Array(E2 + 2), parent: new Int32Array(E2 + 2), seen: new Uint32Array(E2 + 2),
      done: new Uint32Array(E2 + 2), run: 0, heap: new Heap(),
    });
    const run = ++S.run;
    const { heap } = S;
    heap.clear();
    const push = (state, cost, parent) => {
      if (S.done[state] === run || (S.seen[state] === run && cost >= S.g[state])) return;
      S.seen[state] = run;
      S.g[state] = cost;
      S.parent[state] = parent;
      let h = 0;
      if (state < E2) {
        const n = this.endNode(state);
        h = Math.hypot(nodes.xz[2 * n] - gx, nodes.xz[2 * n + 1] - gz) * minPer;
      }
      heap.push(cost + h, state);
    };
    const enter = (de, cost, parent) => {           // drive de from its start node
      const e = de >> 1;
      if (e === B.edge && (B.dir < 0 || B.dir === (de & 1))) {
        push(E2 + (de & 1), cost + (de & 1 ? edges.length[e] - B.s : B.s) * per(e), parent);
      }
      if (e !== B.edge && e !== A.edge && this._excluded(e, opts)) return;
      push(de, cost + edges.length[e] * per(e), parent);
    };

    if (A.node >= 0) {
      for (let p = nodes.adjStart[A.node]; p < nodes.adjStart[A.node + 1]; p++) enter(nodes.adj[p], 0, -1);
    } else {
      for (let dir = 0; dir < 2; dir++) {
        const de = 2 * A.edge + dir;
        if ((A.dir >= 0 && A.dir !== dir) || !this.isPermitted(de)) continue;
        const ahead = dir ? A.s - B.s : B.s - A.s;
        if (A.edge === B.edge && ahead >= 0 && (B.dir < 0 || B.dir === dir)) push(E2 + dir, ahead * per(A.edge), -1);
        push(de, (dir ? A.s : edges.length[A.edge] - A.s) * per(A.edge), -1);
      }
    }

    let end = -1;
    while (heap.size) {
      const state = heap.pop();
      if (S.done[state] === run) continue;
      S.done[state] = run;
      if (state >= E2 || (B.node >= 0 && this.endNode(state) === B.node)) {
        end = state;
        break;
      }
      const n = this.endNode(state);
      const a0 = nodes.adjStart[n];
      const a1 = nodes.adjStart[n + 1];
      const cost = S.g[state] + (plain ? 0 : this._nodePenalty(state));
      for (let p = a0; p < a1; p++) {
        const de = nodes.adj[p];
        if (de === (state ^ 1) && !opts.uTurns && a1 - a0 > 1) continue;
        if (!this.turnAllowed(state, de)) continue;
        const back = !opts.uTurns && a1 - a0 > 1 && this._turnsBack(S.parent[state], state, de);
        enter(de, back ? cost + (plain ? TURN_BACK_M : TURN_BACK_S) : cost, state);
      }
    }
    if (end < 0) return null;

    const list = [];
    for (let s = end; s >= 0; s = S.parent[s]) list.push(s >= E2 ? 2 * B.edge + (s - E2) : s);
    list.reverse();
    const first = list[0];
    const last = list[list.length - 1];
    const s0 = A.node >= 0 ? (first & 1 ? edges.length[first >> 1] : 0) : A.s;
    const s1 = B.node >= 0 ? (last & 1 ? 0 : edges.length[last >> 1]) : B.s;
    let length = 0;
    for (const de of list) length += edges.length[de >> 1];
    length -= first & 1 ? edges.length[first >> 1] - s0 : s0;
    length -= last & 1 ? s1 : edges.length[last >> 1] - s1;
    return { edges: Uint32Array.from(list), s0, s1, length: Math.max(0, length), cost: S.g[end] };
  }

  /** Centreline of a route in driving order, `x, z` pairs in metres, no repeated points. */
  routeLine(route) {
    const { vertStart, xz, cum } = this.edges;
    const pts = [];
    const add = (x, z) => {
      const n = pts.length;
      if (!n || Math.hypot(pts[n - 2] - x, pts[n - 1] - z) > 1e-3) pts.push(x, z);
    };
    const p = [0, 0, 0];
    route.edges.forEach((de, i) => {
      const e = de >> 1;
      const back = de & 1;
      const L = this.edges.length[e];
      const from = i === 0 ? route.s0 : back ? L : 0;
      const to = i === route.edges.length - 1 ? route.s1 : back ? 0 : L;
      this.pointAlong(e, from, p);
      add(p[0], p[1]);
      const n = vertStart[e + 1] - vertStart[e];
      for (let k = 0; k < n; k++) {
        const v = back ? vertStart[e + 1] - 1 - k : vertStart[e] + k;
        if (back ? cum[v] < from && cum[v] > to : cum[v] > from && cum[v] < to) add(xz[2 * v], xz[2 * v + 1]);
      }
      this.pointAlong(e, to, p);
      add(p[0], p[1]);
    });
    return Float32Array.from(pts);
  }
}

/** Binary min-heap of (key, id); equal keys pop the lower id first, so routes are stable. */
class Heap {
  constructor() {
    this.keys = new Float64Array(256);
    this.ids = new Int32Array(256);
    this.size = 0;
  }

  clear() { this.size = 0; }

  push(key, id) {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(2 * this.size);
      const ids = new Int32Array(2 * this.size);
      keys.set(this.keys);
      ids.set(this.ids);
      this.keys = keys;
      this.ids = ids;
    }
    const { keys, ids } = this;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] < key || (keys[p] === key && ids[p] <= id)) break;
      keys[i] = keys[p];
      ids[i] = ids[p];
      i = p;
    }
    keys[i] = key;
    ids[i] = id;
  }

  pop() {
    const { keys, ids } = this;
    const top = ids[0];
    const n = --this.size;
    const key = keys[n];
    const id = ids[n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && (keys[c + 1] < keys[c] || (keys[c + 1] === keys[c] && ids[c + 1] < ids[c]))) c++;
      if (keys[c] > key || (keys[c] === key && ids[c] >= id)) break;
      keys[i] = keys[c];
      ids[i] = ids[c];
      i = c;
    }
    keys[i] = key;
    ids[i] = id;
    return top;
  }
}

/**
 * `world.roads`: the drivable road graph, its rules (controls, signals, crossings, bus
 * stops, turn restrictions), the lane model and the railway (docs/DATA_FORMAT.md 8).
 */
import { prefix, scaled, decodeLines, decodeRuns } from './decode.js';
import { decodeGraph, EdgeGraph } from './graph.js';

const DEFAULT_SPEED = 50;                           // km/h used for routing where no limit exists
const HEADING_TOL = Math.PI / 3;

/** First record of every group for a column sorted by group. */
function groupStart(column, groups) {
  const start = new Uint32Array(groups + 1);
  for (const g of column) start[g + 1]++;
  for (let i = 0; i < groups; i++) start[i + 1] += start[i];
  return start;
}

/** The road graph. Construct with `createRoadGraph`. */
export class RoadGraph extends EdgeGraph {
  /**
   * @param {object} j parsed `roads.json`
   * @param {{ bounds: object, classes: object, ids: object, heightAt: Function }} world
   */
  constructor(j, world) {
    const g = decodeGraph(j);
    const e = j.edges;
    const E = e.a.length;
    const N = j.nodes.xz.length / 2;
    const flag = world.ids.edgeFlag;
    const oneway = 1 << flag.oneway;

    const adjStart = new Uint32Array(N + 1);
    const degree = new Uint8Array(N);
    for (let i = 0; i < E; i++) {
      adjStart[e.a[i] + 1]++;
      if (!(e.flags[i] & oneway)) adjStart[e.b[i] + 1]++;
      degree[e.a[i]]++;
      degree[e.b[i]]++;
    }
    for (let i = 0; i < N; i++) adjStart[i + 1] += adjStart[i];
    const adj = new Uint32Array(adjStart[N]);
    const next = adjStart.slice();
    const ctl = new Uint8Array(2 * E);
    for (let i = 0; i < E; i++) {
      adj[next[e.a[i]]++] = 2 * i;
      if (!(e.flags[i] & oneway)) adj[next[e.b[i]]++] = 2 * i + 1;
      ctl[2 * i] = e.ctlF[i];
      ctl[2 * i + 1] = e.ctlR[i];
    }

    super(
      { count: N, xz: g.nodeXZ, flags: Uint8Array.from(j.nodes.flags), degree, adjStart, adj },
      {
        count: E, a: Uint32Array.from(e.a), b: Uint32Array.from(e.b), vertStart: g.vertStart, xz: g.xz,
        cum: g.cum, length: g.length, width: scaled(e.width, 0.1), cls: Uint8Array.from(e.cls),
        lanesF: Uint8Array.from(e.lanesF), lanesB: Uint8Array.from(e.lanesB), speed: Uint8Array.from(e.speed),
        name: Uint16Array.from(e.name), flags: Uint16Array.from(e.flags), level: Int8Array.from(e.level),
        ctl, signal: new Int32Array(2 * E).fill(-1), yStart: g.yStart, y: g.y,
      },
      world,
    );
    this._oneway = oneway;
    this._circuit = 1 << flag.circuit;
    this._narrow = 1 << flag.narrow;

    /** Street and station names; `names[0]` is "". @type {string[]} */
    this.names = j.names;
    /** Forbidden (deFrom, deTo) pairs, sorted. @type {Uint32Array} */
    this.turns = Uint32Array.from(j.turns);
    this._hasTurn = new Uint8Array(2 * E);
    for (let i = 0; i < this.turns.length; i += 2) this._hasTurn[this.turns[i]] = 1;

    const c = j.controls;
    this.controls = {
      count: c.de.length, de: Uint32Array.from(c.de), s: scaled(c.s, 0.1), kind: Uint8Array.from(c.kind),
      deStart: groupStart(c.de, 2 * E),
    };
    const s = j.signals;
    this.signals = {
      count: s.kind.length, kind: Uint8Array.from(s.kind), ref: Uint32Array.from(s.ref), appStart: prefix(s.n),
      de: Uint32Array.from(s.de), group: Uint8Array.from(s.group),
    };
    const x = j.crossings;
    this.crossings = {
      count: x.edge.length, edge: Uint32Array.from(x.edge), s: scaled(x.s, 0.1), flags: Uint8Array.from(x.flags),
      signal: new Int32Array(x.edge.length).fill(-1), edgeStart: groupStart(x.edge, E),
    };
    const junction = world.ids.signalKind.junction;
    for (let i = 0; i < this.signals.count; i++) {
      if (s.kind[i] !== junction) this.crossings.signal[s.ref[i]] = i;
      else for (let p = this.signals.appStart[i]; p < this.signals.appStart[i + 1]; p++) this.edges.signal[s.de[p]] = 4 * i + s.group[p];
    }
    const b = j.busStops;
    this.busStops = {
      count: b.edge.length, edge: Uint32Array.from(b.edge), s: scaled(b.s, 0.1), flags: Uint8Array.from(b.flags),
      edgeStart: groupStart(b.edge, E),
    };
    this.rail = decodeRail(j.rail);

    const { classes, ids } = world;
    const priv = 1 << flag.private;
    const unpaved = 1 << flag.unpaved;
    this._cost = new Float32Array(E);               // seconds per metre × class weight
    let min = Infinity;
    for (let i = 0; i < E; i++) {
      const f = e.flags[i];
      const w = (1 + 0.04 * classes.roadClass[e.cls[i]].rank) * (f & priv ? 2 : 1) * (f & unpaved ? 1.5 : 1)
        * (f & this._narrow ? 1.25 : 1);
      this._cost[i] = (3.6 / (e.speed[i] || DEFAULT_SPEED)) * w;
      min = Math.min(min, this._cost[i]);
    }
    this._minCost = min;
    // Seconds lost at the end of a directed edge, by control id.
    const penalty = { free: 0, yieldRight: 2, giveWay: 3, stop: 5, signal: 8, roundabout: 3, end: 5, noEntry: 0 };
    this._penalty = Float32Array.from(classes.control, (k) => penalty[k.name] ?? 0);
    this._noEntry = ids.control.noEntry;
  }

  // ---- rules ----------------------------------------------------------------------------

  /** Whether traffic may drive directed edge `de` (false against a one-way edge). */
  isPermitted(de) {
    return de >= 0 && de < 2 * this.edges.count && !((de & 1) && (this.edges.flags[de >> 1] & this._oneway));
  }

  /**
   * Whether `to` may follow `from`: `to` leaves the node where `from` arrives, both
   * directions are permitted and no turn restriction lists the pair.
   */
  turnAllowed(from, to) {
    if (!super.turnAllowed(from, to)) return false;
    if (!this._hasTurn[from]) return true;
    const t = this.turns;
    let lo = 0;
    let hi = t.length / 2 - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      const d = t[2 * m] - from || t[2 * m + 1] - to;
      if (d === 0) return false;
      if (d < 0) lo = m + 1;
      else hi = m - 1;
    }
    return true;
  }

  /**
   * Can the rest of the network be reached from this edge, and this edge from there? False for one-way roads that
   * leave the world, courtyards with a one-way exit, islands, and the circuit. Worked out at the first call (some 30 ms).
   */
  isConnected(edge) {
    if (!this._connected) this._connected = this._mainPart();
    return this._connected[edge] === 1;
  }

  /** Edges with a directed edge in the largest strongly connected part (Tarjan, without recursion). */
  _mainPart() {
    const { nodes, edges } = this;
    const n = 2 * edges.count;
    const index = new Int32Array(n);                 // 0: not seen yet
    const low = new Int32Array(n);
    const part = new Int32Array(n).fill(-1);
    const at = new Uint32Array(n);                   // next neighbour to look at
    const stack = [];
    const path = [];
    let count = 0;
    let parts = 0;
    let best = -1;
    let most = 0;
    const usable = (de) => this.isPermitted(de) && !(edges.flags[de >> 1] & this._circuit);
    const visit = (de) => {
      index[de] = low[de] = ++count;
      at[de] = nodes.adjStart[this.endNode(de)];
      stack.push(de);
      path.push(de);
    };
    for (let root = 0; root < n; root++) {
      if (index[root] || !usable(root)) continue;
      visit(root);
      while (path.length) {
        const de = path[path.length - 1];
        const node = this.endNode(de);
        const end = nodes.adjStart[node + 1];
        if (at[de] < end) {
          const to = nodes.adj[at[de]++];
          if ((to === (de ^ 1) && end - nodes.adjStart[node] > 1) || !usable(to) || !this.turnAllowed(de, to)) continue;
          if (!index[to]) visit(to);
          else if (part[to] < 0) low[de] = Math.min(low[de], index[to]);
          continue;
        }
        path.pop();
        if (path.length) low[path[path.length - 1]] = Math.min(low[path[path.length - 1]], low[de]);
        if (low[de] !== index[de]) continue;
        let size = 0;
        let m;
        do {
          m = stack.pop();
          part[m] = parts;
          size++;
        } while (m !== de);
        if (size > most) { most = size; best = parts; }
        parts++;
      }
    }
    const out = new Uint8Array(edges.count);
    for (let de = 0; de < n; de++) if (part[de] === best) out[de >> 1] = 1;
    return out;
  }

  /** `control` id met at the end of directed edge `de`. */
  controlAt(de) {
    return this.edges.ctl[de];
  }

  /**
   * Index into `controls` of the give-way or stop record nearest the end of `de`, or −1.
   */
  controlRecord(de) {
    const i0 = this.controls.deStart[de];
    const i1 = this.controls.deStart[de + 1];
    return i0 === i1 ? -1 : de & 1 ? i0 : i1 - 1;
  }

  /** Bit mask of `edgeFlag` names, for the `excludeFlags` / `requireFlags` / `avoid` options. */
  flagMask(...names) {
    return names.reduce((m, n) => {
      const id = this._world.ids.edgeFlag[n];
      if (id === undefined) throw new Error('no edgeFlag ' + n);
      return m | (1 << id);
    }, 0);
  }

  // ---- lane model (DATA_FORMAT 2.10) ----------------------------------------------------

  /** Number of lanes in the direction of `de`. */
  laneCount(de) {
    return de & 1 ? this.edges.lanesB[de >> 1] : this.edges.lanesF[de >> 1];
  }

  /** Lane width in metres; a `narrow` edge is one shared lane of the full width. */
  laneWidth(edge) {
    const e = this.edges;
    return e.flags[edge] & this._narrow ? e.width[edge] : e.width[edge] / (e.lanesF[edge] + e.lanesB[edge]);
  }

  /** Lateral offset (right of a→b) of the line between the two directions. */
  dividerOffset(edge) {
    const e = this.edges;
    if (e.flags[edge] & this._narrow) return 0;
    return ((e.lanesB[edge] - e.lanesF[edge]) * this.laneWidth(edge)) / 2;
  }

  /** Lateral offset (right of a→b) of the centre of lane k of `de`; k = 0 next to the divider. */
  laneOffset(de, k = 0) {
    const edge = de >> 1;
    if (this.edges.flags[edge] & this._narrow) return 0;
    const d = (k + 0.5) * this.laneWidth(edge);
    return this.dividerOffset(edge) + (de & 1 ? -d : d);
  }

  /**
   * Point on the centre of lane k of `de` at arc length s (from node a).
   * @returns `out` = [x, z, heading of travel]
   */
  lanePoint(de, k, s, out = [0, 0, 0]) {
    this.pointAlong(de >> 1, s, out, this.laneOffset(de, k));
    if (de & 1) out[2] = out[2] > 0 ? out[2] - Math.PI : out[2] + Math.PI;
    return out;
  }

  // ---- railway --------------------------------------------------------------------------

  /** Position on a railway track. @returns `out` = [x, y, z, heading of increasing s] */
  railAlong(track, s, out = [0, 0, 0, 0]) {
    const { vertStart, cum, xz, y } = this.rail;
    let lo = vertStart[track];
    let hi = vertStart[track + 1] - 2;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (cum[m] <= s) lo = m;
      else hi = m - 1;
    }
    let t = (s - cum[lo]) / (cum[lo + 1] - cum[lo]);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = xz[2 * lo + 2] - xz[2 * lo];
    const dz = xz[2 * lo + 3] - xz[2 * lo + 1];
    out[0] = xz[2 * lo] + dx * t;
    out[1] = y[lo] + (y[lo + 1] - y[lo]) * t;
    out[2] = xz[2 * lo + 1] + dz * t;
    out[3] = Math.atan2(dx, -dz);
    return out;
  }

  // ---- hooks ----------------------------------------------------------------------------

  _filter(opts) { return opts; }

  _accepts(o, e, v) {
    const E = this.edges;
    const f = E.flags[e];
    if (o.excludeFlags && f & o.excludeFlags) return false;
    if (o.requireFlags && (f & o.requireFlags) !== o.requireFlags) return false;
    if (o.classMask !== undefined && !((o.classMask >> E.cls[e]) & 1)) return false;
    if (o.named && E.name[e] === 0) return false;
    if (o.connected && !this.isConnected(e)) return false;
    if (o.level !== undefined && E.level[e] !== o.level) return false;
    if (o.heading !== undefined) {
      const dx = E.xz[2 * v + 2] - E.xz[2 * v];
      const dz = E.xz[2 * v + 3] - E.xz[2 * v + 1];
      let c = (Math.sin(o.heading) * dx - Math.cos(o.heading) * dz) / Math.sqrt(dx * dx + dz * dz);
      if (!(f & this._oneway)) c = Math.abs(c);
      if (c < Math.cos(o.headingTol === undefined ? HEADING_TOL : o.headingTol)) return false;
    }
    if (o.y !== undefined) {
      const s = E.cum[v] + (E.cum[v + 1] - E.cum[v]) * this._t[0];
      if (Math.abs(this.heightAlong(e, s) - o.y) > (o.maxDy === undefined ? 3 : o.maxDy)) return false;
    }
    return true;
  }

  _perMetre(e) { return this._cost[e]; }

  _minPerMetre() { return this._minCost; }

  _nodePenalty(de) { return this._penalty[this.edges.ctl[de]]; }

  _excluded(e, opts) {
    const f = this.edges.flags[e];
    return (!opts.circuit && (f & this._circuit) !== 0) || (opts.avoid !== undefined && (f & opts.avoid) !== 0);
  }

  _snapOptions(t, opts) {
    return {
      excludeFlags: (opts.circuit ? 0 : this._circuit) | (opts.avoid || 0), heading: t.heading, y: t.y,
    };
  }
}

function decodeRail(r) {
  const g = decodeLines(r.n, r.xz, 0, 0, 0.1);
  const cum = new Float32Array(g.xz.length / 2);
  const length = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++) {
    let len = 0;
    for (let v = g.vertStart[i] + 1; v < g.vertStart[i + 1]; v++) {
      len += Math.hypot(r.xz[2 * v], r.xz[2 * v + 1]) * 0.1;      // deltas: exact decimetres
      cum[v] = len;
    }
    length[i] = len;
  }
  const s = r.stations;
  return {
    ...g, y: decodeRuns(r.n, r.y, 0.1), cum, length,
    stations: { count: s.track.length, track: Uint8Array.from(s.track), s: scaled(s.s, 0.1), name: Uint16Array.from(s.name) },
  };
}

/** Decode `roads.json`. @returns {RoadGraph} */
export function createRoadGraph(j, world) {
  if (j.v !== 1) throw new Error('roads.json version');
  return new RoadGraph(j, world);
}

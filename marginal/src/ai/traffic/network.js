/**
 * The network traffic drives on: lanes (stretches of an edge between junction areas), moves (ways across a junction from
 * one lane to another) and clusters (junctions; nodes that stand so close that no car fits between them are one). Built from
 * `world.roads`: the clusters of the whole world once, lanes and moves when somebody needs them. Three-free.
 *
 * Positions on a lane or move count along the direction of travel, in metres. The end of a lane is where moves start to
 * bend; the line where a driver waits lies `move.hold` metres further on.
 */
import { Track, boxesOverlap, overlap, roundCorners } from './track.js';

const NEED = 7;                        // m of lane between two junctions; with less they are one
const WIDTH = 0.95;                    // half width of a car with mirrors
const GAP = 0.25;                      // m between two passing vehicles
const LARGE = 0.7;                     // extra half width of a bus or minibus, with what its tail sweeps
const BEND = 0.2;                      // m more in a bend, where the corners stick out
const BUS = { length: 11, wb: 5.5, over: 2.6, hw: 1.35 };
const BUS_R = Math.hypot(BUS.length / 2, BUS.hw + 0.2);   // m from its middle to a corner
const BUS_BOX = { x: 0, z: 0, s: 0, c: 0, hl: BUS.length / 2, hw: 0 };
const PACE = 1.6;                      // m that the middle of a bus moves, at most, while its front goes 1 m
const OFF_ROAD = 0.5;                  // m that a corner of a long vehicle may leave the carriageway in a bend; where it is more, it does not go
const SHARED = 2.42;                   // m; lanes narrower than that are one shared lane
const LONGS = 2.9;                     // m; lanes narrower than that take one bus at a time
const PASS = 4;                        // m before and after parked cars over which a driver moves aside
const PARKED = 1.0;                    // half the width of a kerb slot
const STREETWISE = 9;                  // m/s beside parked cars
const TURN_R = 6;                      // m, right turns: kerbs have a radius of 3 m
const TURN_L = 12;

const MID = [0, 0, 0];
const SPOT = [0, 0, 0, 0];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Network {
  /** @param {object} world WorldData */
  constructor(world) {
    this.world = world;
    this.roads = world.roads;
    const { roads, ids } = world;
    const { count } = roads.edges;
    /** Edges that ambient traffic knows. */
    this.usable = new Uint8Array(count);
    /** Directed edges from which a driver can go on for ever without turning round, or leave the world. */
    this.alive = new Uint8Array(2 * count);
    this.lineA = new Float32Array(count);               // m from node a / b to the waiting line
    this.lineB = new Float32Array(count);
    this.trimA = new Float32Array(count);               // m from node a / b to the end of the lane
    this.trimB = new Float32Array(count);
    this.interior = new Uint8Array(count);              // swallowed by a junction
    this.cluster = new Int32Array(roads.nodes.count).fill(-1);
    this.members = new Map();                           // root node → all nodes, for junctions of more than one
    this.clusters = new Map();                          // root node → cluster object, on demand
    this.strips = new Map();
    this.lanes = new Map();                             // de * 4 + k → lane
    this.slots = new Map();                             // tile key → Map edge → [{ s, inner, side }]
    this.flags = {
      no: roads.flagMask('circuit', 'private', 'garage', 'unpaved'), ring: roads.flagMask('roundabout'),
      narrow: roads.flagMask('narrow'), world: roads.flagMask('worldEdge'), oneway: roads.flagMask('oneway'),
    };
    const c = ids.roadClass;
    this.never = new Set([c.driveway, c.alley, c.parkingAisle, c.circuit]);
    this.kerbClasses = (1 << c.residential) | (1 << c.unclassified) | (1 << c.livingStreet);
    this.weight = world.classes.roadClass.map((k) => k.traffic);
    this.rank = world.classes.roadClass.map((k) => k.rank);
    this.nextId = 1;
    /** Edges whose lanes were built before the parked cars of their tile were known. */
    this.stale = new Set();
    this.crossings = [];                                // level crossings: { edge, s, id }, set by the train
    this.ready = false;
  }

  // ---- once for the world -----------------------------------------------------------------

  /** Work out junctions. A generator: yields every few hundred nodes. */
  * prepare() {
    const { roads, usable } = this;
    const { nodes, edges } = roads;
    const E = edges.count; const N = nodes.count;
    for (let e = 0; e < E; e++) usable[e] = edges.flags[e] & this.flags.no || this.never.has(edges.cls[e]) ? 0 : 1;
    this.armStart = new Uint32Array(N + 1);
    for (let e = 0; e < E; e++) if (usable[e]) { this.armStart[edges.a[e] + 1]++; this.armStart[edges.b[e] + 1]++; }
    for (let n = 0; n < N; n++) this.armStart[n + 1] += this.armStart[n];
    this.arms = new Uint32Array(this.armStart[N]);      // directed edges that LEAVE the node (permitted or not)
    const at = this.armStart.slice();
    for (let e = 0; e < E; e++) if (usable[e]) { this.arms[at[edges.a[e]]++] = 2 * e; this.arms[at[edges.b[e]]++] = 2 * e + 1; }
    yield;
    yield* this._peel();
    yield;
    for (let n = 0; n < N; n++) { this._node(n); if (n % 400 === 399) yield; }
    const root = new Int32Array(N).map((_, i) => i);
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (let e = 0; e < E; e++) {
      if (e % 3000 === 2999) yield;
      if (!usable[e]) continue;
      const len = edges.length[e];
      const a = edges.a[e]; const b = edges.b[e];
      const dead = nodeArms(this, a) < 2 || nodeArms(this, b) < 2;
      const line = this.lineA[e] + this.lineB[e];
      if (!dead && len < line + NEED) {
        this.interior[e] = 1;
        root[find(a)] = find(b);
      } else {
        // The room for wide turns gives way first, then the lines.
        const most = Math.max(len - 3, len * 0.6);
        if (line > most) { const k = most / line; this.lineA[e] *= k; this.lineB[e] *= k; }
        const l = this.lineA[e] + this.lineB[e];
        const more = this.trimA[e] + this.trimB[e] - l;
        const k = more > 0 ? Math.max(0, Math.min(1, (most - l) / more)) : 0;
        this.trimA[e] = this.lineA[e] + (this.trimA[e] - this.lineA[e]) * k;
        this.trimB[e] = this.lineB[e] + (this.trimB[e] - this.lineB[e]) * k;
      }
    }
    for (let n = 0; n < N; n++) {
      const r = this.cluster[n] = find(n);
      if (r !== n) this.members.set(r, [...(this.members.get(r) ?? [r]), n]);
    }
    this.ready = true;
  }

  /** Leave out directed edges that lead only into dead ends. */
  * _peel() {
    const { roads, usable, alive } = this;
    const { nodes, edges } = roads;
    const E = edges.count;
    const world = 1 << this.world.ids.nodeFlag.worldEdge;
    const queue = [];
    const out = new Uint16Array(2 * E);
    for (let de = 0; de < 2 * E; de++) if (usable[de >> 1] && roads.isPermitted(de)) alive[de] = 1;
    const follows = (de, fn) => {
      const n = roads.endNode(de);
      for (let i = this.armStart[n]; i < this.armStart[n + 1]; i++) {
        const to = this.arms[i];
        if (to !== (de ^ 1) && alive[to] && roads.turnAllowed(de, to)) fn(to);
      }
    };
    for (let de = 0; de < 2 * E; de++) {
      if (de % 4000 === 3999) yield;
      if (!alive[de]) continue;
      follows(de, () => { out[de]++; });
      if (nodes.flags[roads.endNode(de)] & world) out[de] = 1000;
      else if (!out[de]) queue.push(de);
    }
    while (queue.length) {
      const de = queue.pop();
      if (!alive[de]) continue;
      alive[de] = 0;
      const n = roads.startNode(de);
      for (let i = this.armStart[n]; i < this.armStart[n + 1]; i++) {
        const from = this.arms[i] ^ 1;                  // arrives at the node
        if (from === (de ^ 1) || !alive[from] || !roads.turnAllowed(from, de)) continue;
        if (--out[from] === 0) queue.push(from);
      }
    }
  }

  /** Lines and trims of all arms of a node. */
  _node(n) {
    const { roads, arms, armStart } = this;
    const { edges } = roads;
    const i0 = armStart[n]; const i1 = armStart[n + 1];
    const deg = i1 - i0;
    if (deg < 2) {
      if (deg) this._set(arms[i0], 0, 0);
      return;
    }
    const signal = roads.nodes.flags[n] & (1 << this.world.ids.nodeFlag.signal);
    const dirs = [];
    let widest = 0;
    for (let i = i0; i < i1; i++) {
      const e = arms[i] >> 1;
      dirs.push(this._leaving(arms[i], Math.min(10, edges.length[e] * 0.6)));
      widest = Math.max(widest, edges.width[e]);
    }
    for (let i = 0; i < deg; i++) {
      const de = arms[i0 + i];
      const e = de >> 1;
      const hw = edges.width[e] / 2;
      let line = 0; let cut = 0;
      for (let j = 0; j < deg; j++) {
        if (j === i) continue;
        const other = edges.width[arms[i0 + j] >> 1] / 2;
        const angle = Math.abs(wrap(dirs[i] - dirs[j]));                       // π = straight on
        const turn = Math.PI - angle;
        if (deg > 2 && angle < 2.6) {
          const s = Math.max(Math.sin(angle), 0.12);
          const clear = angle < Math.PI / 2 ? (other + hw * Math.cos(angle)) / s : (other + Math.max(0, hw * Math.cos(angle))) / s;
          line = Math.max(line, Math.min(clear, angle < 0.45 ? 40 : 14) + 0.5);
        }
        if (turn < 2.4) cut = Math.max(cut, (deg > 2 ? 2 : 0.3) + Math.min(11, (deg > 2 ? 7 : 10) * Math.tan(turn / 2)));
      }
      const arriving = de ^ 1;
      if (roads.isPermitted(arriving) && deg > 2) {
        const rec = roads.controlRecord(arriving);
        const { length } = edges;
        if (rec >= 0) {
          const s = roads.controls.s[rec];
          const back = arriving & 1 ? s : length[e] - s;
          if (back < 16) line = Math.max(2, back);
        } else if (signal) line = Math.max(line, widest / 2 + 2);
      }
      this._set(de, line, Math.max(line, cut));
    }
  }

  /** Heading of a directed edge over its first metres. */
  _leaving(de, d) {
    const { roads } = this;
    const e = de >> 1;
    const len = roads.edges.length[e];
    const a = roads.pointAlong(e, de & 1 ? len : 0);
    const b = roads.pointAlong(e, de & 1 ? len - d : d);
    return Math.atan2(b[0] - a[0], a[1] - b[1]);
  }

  _set(leaving, line, trim) {
    const e = leaving >> 1;
    if (leaving & 1) { this.lineB[e] = line; this.trimB[e] = trim; } else { this.lineA[e] = line; this.trimA[e] = trim; }
  }

  /** The junction a node belongs to. */
  clusterOf(node) {
    const root = this.cluster[node];
    let c = this.clusters.get(root);
    if (!c) {
      c = {
        id: root, nodes: this.members.get(root) ?? [root], x: this.roads.nodes.xz[2 * root], z: this.roads.nodes.xz[2 * root + 1],
        holders: [], waiting: [], allWay: false, open: false, turn: 0,
      };
      this.clusters.set(root, c);
    }
    return c;
  }

  // ---- parked cars that narrow a street ----------------------------------------------------

  /** Kerb slots of a tile by edge; empty while the tile is not loaded (`null` then). */
  _tileSlots(ix, iz) {
    const { world, roads } = this;
    const key = world.tileKey(ix, iz);
    const known = this.slots.get(key);
    if (known) return known;
    const tile = world.getTile(ix, iz);
    if (!tile) return null;
    const map = new Map();
    const { parking } = tile;
    const { kerb, taxi, moto } = world.ids.parkingKind;   // ranks of taxis and motorcycles lie on the carriageway, too
    const hit = {};
    const near = { maxDist: 7, classMask: this.kerbClasses };
    for (let i = 0; i < parking.count; i++) {
      const kind = parking.kind[i];
      if ((kind !== kerb && kind !== taxi && kind !== moto) || !roads.nearestEdge(parking.xz[2 * i], parking.xz[2 * i + 1], near, hit)) continue;
      const half = roads.edges.width[hit.edge] / 2;
      const inner = Math.abs(hit.offset) - PARKED;
      if (inner > half - 0.2) continue;                 // beside the carriageway
      if (!map.has(hit.edge)) map.set(hit.edge, []);
      map.get(hit.edge).push({ s: hit.s, inner, side: Math.sign(hit.offset) });
    }
    this.slots.set(key, map);
    return map;
  }

  /** Stretches of an edge with parked cars: `[{ s0, s1, offset }]`, `offset` = middle of what they leave free. */
  parkedStretches(edge) {
    const { world, roads } = this;
    if (!((this.kerbClasses >> roads.edges.cls[edge]) & 1)) return [];
    const { vertStart, xz, length, width } = roads.edges;
    let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
    for (let v = vertStart[edge]; v < vertStart[edge + 1]; v++) {
      x0 = Math.min(x0, xz[2 * v]); x1 = Math.max(x1, xz[2 * v]); z0 = Math.min(z0, xz[2 * v + 1]); z1 = Math.max(z1, xz[2 * v + 1]);
    }
    const a = world.tileAt(x0 - 4, z0 - 4); const b = world.tileAt(x1 + 4, z1 + 4);
    const list = [];
    for (let iz = a.iz; iz <= b.iz; iz++) for (let ix = a.ix; ix <= b.ix; ix++) list.push(...(this._tileSlots(ix, iz)?.get(edge) ?? []));
    list.sort((p, q) => p.s - q.s);
    const out = [];
    for (const slot of list) {
      const last = out[out.length - 1];
      const s0 = Math.max(0, slot.s - 2.9); const s1 = Math.min(length[edge], slot.s + 2.9);
      if (last && last.side === slot.side && s0 - last.s1 < 16) { last.s1 = s1; last.inner = Math.min(last.inner, slot.inner); } else out.push({ s0, s1, inner: slot.inner, side: slot.side });
    }
    for (const o of out) o.offset = (o.side * (o.inner - width[edge] / 2)) / 2;
    return out;
  }

  /** A tile has come: lanes built without its parked cars are made anew. */
  tileLoaded(ix, iz) {
    const slots = this._tileSlots(ix, iz);
    if (!slots) return;
    for (const edge of slots.keys()) this.stale.add(edge);
    this.refresh();
  }

  /** Make lanes anew that wait for it, as soon as nobody is on them or about to be. The objects stay the same: others hold them. */
  refresh() {
    for (const edge of this.stale) {
      const lanes = this._lanesOf(edge);
      if (lanes.some((l) => l.occ.length || l.blocks.length || l.used > 0)) continue;
      this.stale.delete(edge);
      if (!lanes.length || lanes.some((l) => l.zones.length && !l.narrow) || !this.parkedStretches(edge).length) continue;
      for (const lane of lanes) {
        const { id } = lane;
        Object.assign(lane, this._build(lane.de, lane.k), { id });                 // `moves` goes with it
        lane.from.open = lane.to.open = false;
        lane.from.turn++; lane.to.turn++;
        // The ways into it end where it begins. Nobody is on them: he would be about to be here.
        for (const node of lane.from.nodes) {
          for (let i = this.armStart[node]; i < this.armStart[node + 1]; i++) {
            const de = this.arms[i] ^ 1;
            for (let k = 0; k < 4; k++) {
              const from = this.lanes.get(de * 4 + k);
              if (!from?.moves || !from.moves.some((m) => m.to === lane)) continue;
              const anew = this._moves(from);
              from.moves = from.moves.map((m) => (m.to === lane ? anew.find((q) => q.to === lane) ?? m : m));
            }
          }
        }
      }
    }
  }

  _lanesOf(edge) {
    const out = [];
    for (let k = 0; k < 4; k++) for (let dir = 0; dir < 2; dir++) { const l = this.lanes.get((2 * edge + dir) * 4 + k); if (l) out.push(l); }
    return out;
  }

  // ---- lanes ------------------------------------------------------------------------------

  /** Lane k of a directed edge (0 next to the middle of the road). Null inside a junction or against a one-way street. */
  lane(de, k = 0) {
    if (k < 0 || k > 3) return null;
    const key = de * 4 + k;
    let lane = this.lanes.get(key);
    if (lane) return lane;
    const { roads } = this;
    const e = de >> 1;
    if (this.interior[e] || !this.usable[e] || !roads.isPermitted(de) || k >= roads.laneCount(de)) return null;
    lane = this._build(de, k);
    this.lanes.set(key, lane);
    return lane;
  }

  /**
   * What an edge has for itself, right of a→b, sampled every 2 m: `{ lo, hi }`. Less than its width where the map draws another
   * carriageway over it, as along the Marginal: then both share what there is.
   */
  _strip(e) {
    const known = this.strips.get(e);
    if (known) return known;
    const { roads } = this;
    const { edges } = roads;
    const len = edges.length[e]; const half = edges.width[e] / 2;
    const n = Math.max(1, Math.ceil(len / 2));
    let lo = new Float32Array(n + 1).fill(-half); let hi = new Float32Array(n + 1).fill(half);
    const mid = roads.pointAlong(e, len / 2);
    const others = [];
    for (const o of roads.edgesNear(mid[0], mid[1], len / 2 + 9)) if (o !== e && this.usable[o] && !this.interior[o] && edges.level[o] === edges.level[e] && edges.length[o] > 12) others.push(o);
    // Every 2 m of a street against every piece of all others near it takes 0.2 s on the motorway: ten points at a time, by their box.
    const { vertStart, xz } = edges;
    let touched = false;
    if (others.length) {
      const p = [0, 0, 0];
      const px = new Float64Array(n + 1); const pz = new Float64Array(n + 1); const dirx = new Float64Array(n + 1); const dirz = new Float64Array(n + 1);
      const boxes = new Float64Array(4 * Math.ceil((n + 1) / 10));
      for (let k = 0; k < boxes.length; k += 4) { boxes[k] = boxes[k + 2] = Infinity; boxes[k + 1] = boxes[k + 3] = -Infinity; }
      for (let i = 0; i <= n; i++) {
        roads.pointAlong(e, (len * i) / n, p);
        px[i] = p[0]; pz[i] = p[1]; dirx[i] = Math.sin(p[2]); dirz[i] = -Math.cos(p[2]);
        const k = 4 * Math.floor(i / 10);
        boxes[k] = Math.min(boxes[k], p[0]); boxes[k + 1] = Math.max(boxes[k + 1], p[0]); boxes[k + 2] = Math.min(boxes[k + 2], p[1]); boxes[k + 3] = Math.max(boxes[k + 3], p[1]);
      }
      for (const o of others) {
        const his = edges.width[o] / 2;
        const far = half + his + 0.01;
        for (let v = vertStart[o]; v < vertStart[o + 1] - 1; v++) {
          const ax = xz[2 * v]; const az = xz[2 * v + 1]; const bx = xz[2 * v + 2]; const bz = xz[2 * v + 3];
          const x0 = Math.min(ax, bx) - far; const x1 = Math.max(ax, bx) + far; const z0 = Math.min(az, bz) - far; const z1 = Math.max(az, bz) + far;
          const ux = bx - ax; const uz = bz - az;
          const l = Math.hypot(ux, uz) || 1;
          for (let k = 0; k < boxes.length; k += 4) {
            if (boxes[k] > x1 || boxes[k + 1] < x0 || boxes[k + 2] > z1 || boxes[k + 3] < z0) continue;
            for (let i = (k / 4) * 10, end = Math.min(n + 1, i + 10); i < end; i++) {
              const dx = dirx[i]; const dz = dirz[i];
              if (Math.abs(ux * dx + uz * dz) < 0.85 * l) continue;                // not side by side
              const ex = px[i] - ax; const ez = pz[i] - az;
              const t = (ex * ux + ez * uz) / l;
              if (t < 0 || t > l) continue;
              const wx = ax + (ux * t) / l - px[i]; const wz = az + (uz * t) / l - pz[i];
              const side = -wx * dz + wz * dx;                                     // + the other road is on the right
              const d = Math.abs(side);
              if (d < 0.8 || d > half + his) continue;
              touched = true;
              const mid2 = (half + d - his) / 2;                                   // half way between the two edges
              if (side > 0) hi[i] = Math.min(hi[i], mid2); else lo[i] = Math.max(lo[i], -mid2);
            }
          }
        }
      }
    }
    if (touched) { lo = soften(lo); hi = soften(hi); }
    const strip = { lo, hi, n, touched };
    this.strips.set(e, strip);
    return strip;
  }

  _build(de, k) {
    const { roads } = this;
    const { edges } = roads;
    const e = de >> 1; const back = (de & 1) === 1;
    const len = edges.length[e];
    const a = this.trimA[e]; const b = len - this.trimB[e];                     // from node a
    const parked = this.parkedStretches(e);
    const strip = this._strip(e);
    const middle = roads.laneOffset(de, k);
    const total = edges.lanesF[e] + edges.lanesB[e];
    const place = (edges.flags[e] & this.flags.narrow ? 0.5 : ((back ? edges.lanesB[e] - 1 - k : edges.lanesB[e] + k) + 0.5) / total);
    const offset = (s) => {
      let own = middle;
      if (strip.touched) { const i = Math.round((s / len) * strip.n); own = strip.lo[i] + (strip.hi[i] - strip.lo[i]) * place; }
      let o = own;
      for (const p of parked) {
        const out = s < p.s0 ? (p.s0 - s) / PASS : s > p.s1 ? (s - p.s1) / PASS : 0;
        if (out < 1) { const w = 0.5 + 0.5 * Math.cos(Math.PI * out); o += (p.offset - own) * w; }
      }
      return o;
    };
    const n = Math.max(1, Math.ceil((b - a) / 2));
    const pts = [];
    const p = [0, 0, 0]; const u = [0, 0]; const v = [0, 0];
    for (let i = 0; i <= n; i++) {
      const s = back ? b - ((b - a) * i) / n : a + ((b - a) * i) / n;
      const o = offset(s);
      roads.pointAlong(e, s, p);
      roads.tangentAlong(e, Math.max(0, s - 1.6), u); roads.tangentAlong(e, Math.min(len, s + 1.6), v);
      const dx = u[0] + v[0]; const dz = u[1] + v[1];
      const l = Math.hypot(dx, dz) || 1;
      pts.push(p[0] - (dz / l) * o, p[1] + (dx / l) * o);
    }
    const limit = Math.max(edges.speed[e] || 40, 15) / 3.6;
    const track = new Track(pts, 2, limit, 1);
    const lane = {
      id: this.nextId++, kind: 'lane', de, k, edge: e, len: track.len, track, limit, occ: [], blocks: [], parked, used: 0,
      deck: edges.yStart[e] >= 0, from: this.clusterOf(roads.startNode(de)), to: this.clusterOf(roads.endNode(de)),
      narrow: false, longs: null, zones: [], stops: [], bus: [], moves: null, cls: edges.cls[e], sig: edges.signal[de], control: edges.ctl[de],
      scale: track.len / Math.max(b - a, 0.1), s0: a, s1: b, length: len,
    };
    const pos = (s) => (back ? b - s : s - a) * lane.scale;
    // ---- shared stretches
    if (!(edges.flags[e] & this.flags.oneway)) {
      const tight = edges.flags[e] & this.flags.narrow || roads.laneWidth(e) < SHARED;
      if (tight) {
        lane.narrow = true;
        lane.zones.push({ u0: 0, u1: lane.len, zone: this._zone(e, 0), dir: de & 1 });
      } else {
        parked.forEach((q, i) => {
          const s0 = Math.max(a, q.s0 - PASS); const s1 = Math.min(b, q.s1 + PASS);
          if (s1 <= s0) return;
          lane.zones.push({ u0: Math.max(0, Math.min(pos(s0), pos(s1))), u1: Math.min(lane.len, Math.max(pos(s0), pos(s1))), zone: this._zone(e, i + 1), dir: de & 1 });
        });
        lane.zones.sort((x, y) => x.u0 - y.u0);
        // Two cars pass each other here, two long vehicles do not.
        if (!lane.zones.length && roads.laneWidth(e) < LONGS) lane.longs = this._zone(e, 0);
      }
    }
    for (const q of parked) if (q.s1 > a && q.s0 < b) track.slow(Math.min(pos(q.s0), pos(q.s1)), Math.max(pos(q.s0), pos(q.s1)), STREETWISE);
    // ---- crossings, level crossings, bus stops
    const { crossings, busStops } = roads;
    for (let i = crossings.edgeStart[e]; i < crossings.edgeStart[e + 1]; i++) {
      if (crossings.s[i] > a && crossings.s[i] < b) lane.stops.push({ at: pos(crossings.s[i]), crossing: i, signal: crossings.signal[i], marked: (crossings.flags[i] & 1) === 1 });
    }
    for (const c of this.crossings) if (c.edge === e && c.s > a && c.s < b) lane.stops.push({ at: pos(c.s), crossing: -1, signal: -1, rail: c });
    lane.stops.sort((x, y) => x.at - y.at);
    const left = 1 << this.world.ids.busStopFlag.left;
    if (k === roads.laneCount(de) - 1) {
      for (let i = busStops.edgeStart[e]; i < busStops.edgeStart[e + 1]; i++) {
        const s = busStops.s[i];
        if (s > a + 3 && s < b - 3 && (busStops.flags[i] & left ? 1 : 0) === (de & 1)) lane.bus.push(pos(s));
      }
    }
    lane.end = this.roads.nodes.flags[roads.endNode(de)] & (1 << this.world.ids.nodeFlag.worldEdge) ? 'world' : '';
    return lane;
  }

  /** Metres of free carriageway left and right of the line of a lane at s, parked cars left out: `out` = [left, right]. */
  room(lane, s, out) {
    const e = lane.edge; const back = lane.de & 1;
    const u = s / lane.scale;
    const at = back ? lane.s1 - u : lane.s0 + u;
    const strip = this._strip(e);
    const i = Math.max(0, Math.min(strip.n, Math.round((at / lane.length) * strip.n)));
    let lo = strip.lo[i]; let hi = strip.hi[i];
    for (const p of lane.parked) if (at > p.s0 - 1 && at < p.s1 + 1) { if (p.side > 0) hi = Math.min(hi, p.inner); else lo = Math.max(lo, -p.inner); }
    this.roads.pointAlong(e, at, MID);
    lane.track.at(s, SPOT);
    const off = (SPOT[0] - MID[0]) * Math.cos(MID[2]) + (SPOT[1] - MID[1]) * Math.sin(MID[2]);
    out[0] = back ? hi - off : off - lo;
    out[1] = back ? off - lo : hi - off;
    return out;
  }

  /**
   * How far a corner of a long body leaves the carriageway in the bends of a lane, on the outer side for the nose and on the inner one for its middle, in m; 0 where it
   * stays on it. Worked out once for a lane and a length. @param {{ length, width, wheelbase, overhangF }} dims
   */
  overrun(lane, dims) {
    const known = lane.over ??= new Map(); let most = known.get(dims.length); if (most !== undefined) return most;
    most = 0; const { track } = lane; const f = [0, 0, 0, 0]; const r = [0, 0, 0, 0]; const near = [0, 0];
    if (track.minRadius < 60) {
      const { edges } = this.roads; const o = this.roads.laneOffset(lane.de, lane.k); const half = edges.width[lane.edge] / 2; const right = half - o; const left = half + o; const hw = dims.width / 2; const rear = dims.length - dims.overhangF - dims.wheelbase;
      for (let s = dims.length; s <= track.len; s += 1) {
        track.at(s - dims.overhangF, f); track.at(s - dims.overhangF - dims.wheelbase, r); if (f[2] * r[2] + f[3] * r[3] > 0.99) continue;      // as good as straight
        const l = Math.hypot(f[0] - r[0], f[1] - r[1]) || 1; const dx = (f[0] - r[0]) / l; const dz = (f[1] - r[1]) / l;
        for (const along of [dims.overhangF, -dims.wheelbase / 2, -dims.wheelbase - rear]) for (const side of [-1, 1]) {
          track.project(f[0] + dx * along - dz * hw * side, f[1] + dz * along + dx * hw * side, s - dims.overhangF + along, 4, near); if (near[0] <= 0 || near[0] >= track.len) continue;
          most = Math.max(most, near[1] - right, -near[1] - left);
        }
      }
    }
    known.set(dims.length, most); return most;
  }

  /** Is this lane one that a vehicle of these measures gets round without leaving the carriageway? */
  fits(lane, dims) { return dims.length <= 5.8 || this.overrun(lane, dims) <= OFF_ROAD; }

  /** Height of the road surface at s along a lane. */
  laneY(lane, s) {
    const e = lane.edge;
    const u = s / lane.scale;
    return this.roads.heightAlong(e, lane.de & 1 ? lane.s1 - u : lane.s0 + u, this.roads.laneOffset(lane.de, lane.k));
  }

  /** Height of the road at s along a lane or move, and at (x, z) where it lies on the ground. */
  height(seg, s, x, z) {
    if (!seg.deck) return this.world.heightAt(x, z);
    if (seg.kind === 'lane') return this.laneY(seg, Math.max(0, Math.min(seg.len, s)));
    return seg.y0 + (seg.y1 - seg.y0) * Math.max(0, Math.min(1, s / seg.len));
  }

  _zone(edge, i) {
    if (!this.zones) this.zones = new Map();
    const key = edge * 64 + i;
    if (!this.zones.has(key)) this.zones.set(key, { id: key, edge, holders: [], waiting: [] });
    return this.zones.get(key);
  }

  // ---- moves ------------------------------------------------------------------------------

  /** Ways on from the end of a lane. */
  movesOf(lane) {
    if (!lane.moves) lane.moves = this._moves(lane);
    return lane.moves;
  }

  _exits(de) {
    const { roads } = this;
    const found = new Map();
    const walk = (from, via) => {
      const n = roads.endNode(from);
      for (let i = this.armStart[n]; i < this.armStart[n + 1]; i++) {
        const to = this.arms[i];
        if (to === (from ^ 1) || !roads.turnAllowed(from, to)) continue;
        if (this.interior[to >> 1]) {
          if (via.length < 9 && !via.includes(to) && !via.includes(to ^ 1)) walk(to, [...via, to]);
        } else if (!found.has(to) || found.get(to).length > via.length) found.set(to, via);
      }
    };
    walk(de, []);
    return found;
  }

  _moves(lane) {
    const { roads } = this;
    const { edges } = roads;
    const count = roads.laneCount(lane.de);
    const arrive = this._leaving(lane.de ^ 1, Math.min(10, edges.length[lane.edge] * 0.6)) + Math.PI;
    const exits = [];
    for (const [to, via] of this._exits(lane.de)) {
      if (!this.alive[to]) continue;
      const turn = wrap(this._leaving(to, Math.min(10, edges.length[to >> 1] * 0.6)) - arrive);
      const back = (to ^ 1) === lane.de;
      if (!via.length && Math.abs(turn) > 2.6) continue;                        // nobody turns on the spot
      exits.push({ to, via, turn, back });
    }
    if (exits.length > 1) for (let i = exits.length - 1; i >= 0; i--) if (exits[i].back) exits.splice(i, 1);
    let ahead = null;
    for (const x of exits) if (Math.abs(x.turn) < 0.9 && (!ahead || score(this, lane, x) < score(this, lane, ahead))) ahead = x;
    const moves = [];
    for (const x of exits) {
      const into = roads.laneCount(x.to);
      const through = x === ahead;
      const right = x.turn > (ahead ? ahead.turn : 0);
      if (count > 1 && !through && exits.length > 1 && lane.k !== (right ? count - 1 : 0)) {
        // the lane in the middle, or one without a way of its own, may take it when nothing else is left
        if (ahead) continue;
      }
      const targets = through ? (into >= count ? (lane.k === count - 1 ? range(lane.k, into) : [lane.k]) : [Math.min(lane.k, into - 1)]) : [right ? into - 1 : 0];
      for (const k of targets) {
        const next = this.lane(x.to, k);
        if (next) moves.push(this._move(lane, next, x, through, targets.length));
      }
    }
    return moves;
  }

  _move(lane, next, { to, via, turn, back }, through, share) {
    const { roads } = this;
    const e0 = [0, 0, 0, 0]; const e1 = [0, 0, 0, 0];
    lane.track.at(lane.len, e0); next.track.at(0, e1);
    // One line per piece of road; corners where two of them meet.
    const legs = [{ x: e0[0], z: e0[1], dx: e0[2], dz: e0[3] }];
    const mid = [0, 0, 0];
    const points = [e0[0], e0[1]];
    for (const de of via) {
      const e = de >> 1; const len = roads.edges.length[e];
      const k = Math.min(lane.k, roads.laneCount(de) - 1);
      const n = Math.max(1, Math.round(len / 7));
      for (let i = 0; i < n; i++) {
        const s = (len * (i + 0.5)) / n;
        roads.lanePoint(de, k, de & 1 ? len - s : s, mid);
        legs.push({ x: mid[0], z: mid[1], dx: Math.sin(mid[2]), dz: -Math.cos(mid[2]) });
      }
    }
    legs.push({ x: e1[0], z: e1[1], dx: e1[2], dz: e1[3] });
    for (let i = 1; i < legs.length; i++) {
      const p = legs[i - 1]; const q = legs[i];
      const cross = p.dx * q.dz - p.dz * q.dx;
      const wx = q.x - p.x; const wz = q.z - p.z;
      const d = Math.hypot(wx, wz);
      if (d < 0.5) continue;
      const s = Math.abs(cross) > 0.12 ? (wx * q.dz - wz * q.dx) / cross : -1;
      const t = Math.abs(cross) > 0.12 ? (wx * p.dz - wz * p.dx) / cross : -1;  // q + t·dir is the corner, t ≤ 0 before q
      if (s > 0.2 && t < -0.2 && s < d * 1.6 && -t < d * 1.6) points.push(p.x + p.dx * s, p.z + p.dz * s);
      else points.push(p.x + p.dx * d * 0.33, p.z + p.dz * d * 0.33, q.x - q.dx * d * 0.33, q.z - q.dz * d * 0.33);
      if (i < legs.length - 1) points.push(q.x, q.z);
    }
    points.push(e1[0], e1[1]);
    const track = new Track(roundCorners(points, (a) => (a > 0 ? TURN_R : TURN_L)), 1, Math.min(lane.limit, next.limit) + 2, via.length ? 6 : 2);
    const edge = lane.edge;
    const hold = lane.de & 1 ? this.trimA[edge] - this.lineA[edge] : this.trimB[edge] - this.lineB[edge];
    const move = {
      id: this.nextId++, kind: 'move', from: lane, to: next, cluster: lane.to, track, len: track.len, occ: [], hold: Math.max(0, Math.min(hold, track.len * 0.5)),
      extra: 0, sweeps: false, turn, through, back, via, share, sig: lane.sig, control: lane.control, stops: [], deck: false, y0: 0, y1: 0, conf: new Map(), bus: null, minRadius: track.minRadius,
      heading: Math.atan2(e0[2], -e0[3]), ring: via.some((de) => roads.edges.flags[de >> 1] & this.flags.ring) || Boolean(roads.edges.flags[next.edge] & this.flags.ring),
      out: Boolean(roads.edges.flags[lane.edge] & this.flags.ring) && !(roads.edges.flags[next.edge] & this.flags.ring),
    };
    if (lane.deck || next.deck || via.some((de) => roads.edges.yStart[de >> 1] >= 0)) {
      move.deck = true;
      move.y0 = this.laneY(lane, lane.len); move.y1 = this.laneY(next, 0);
    }
    this._moveStops(move, lane, next, via);
    return move;
  }

  /** Crossings on the pieces of road that a move covers. */
  _moveStops(move, lane, next, via) {
    const { crossings, edges } = this.roads;
    const p = [0, 0, 0]; const q = [0, 0];
    const look = (e, s0, s1) => {
      for (let i = crossings.edgeStart[e]; i < crossings.edgeStart[e + 1]; i++) {
        const s = crossings.s[i];
        if (s < s0 || s > s1) continue;
        this.roads.pointAlong(e, s, p);
        move.track.project(p[0], p[1], move.len / 2, move.len, q);
        if (Math.abs(q[1]) < 6 && q[0] >= -0.5 && q[0] <= move.len + 0.5) move.stops.push({ at: q[0], crossing: i, signal: crossings.signal[i], marked: (crossings.flags[i] & 1) === 1 });
      }
    };
    const { length } = edges;
    if (lane.de & 1) look(lane.edge, 0, this.trimA[lane.edge]); else look(lane.edge, length[lane.edge] - this.trimB[lane.edge], length[lane.edge]);
    for (const de of via) look(de >> 1, 0, length[de >> 1]);
    if (next.de & 1) look(next.edge, length[next.edge] - this.trimB[next.edge], length[next.edge]); else look(next.edge, 0, this.trimA[next.edge]);
    move.stops.sort((a, b) => a.at - b.at);
  }

  /**
   * Where two moves of a junction get in each other's way: `[a0, a1, b0, b1]` or null.
   * @param {number} large how many of the two are long vehicles, 0…2
   */
  conflict(A, B, large = 0) {
    const key = B.id * 4 + large;
    let c = A.conf.get(key);
    if (c !== undefined) return c;
    c = A === B ? [0, A.len, 0, A.len] : overlap(A.track, B.track, clearance(A, B, large));
    if (c && A.to === B.to) { c[1] = A.len; c[3] = B.len; }
    if (c && A.from === B.from) { c[0] = 0; c[2] = 0; }
    A.conf.set(key, c);
    B.conf.set(A.id * 4 + large, c && [c[2], c[3], c[0], c[1]]);
    return c;
  }

  /**
   * Streets that meet at a sharp angle run side by side closer than two cars are wide before the junction begins. There
   * the line moves back, and whoever leaves keeps his grant until he is clear.
   */
  _merging(moves) {
    const ways = new Map();                             // lane → 1 arrives, 0 leaves
    for (const m of moves) { ways.set(m.from, 1); if (!ways.has(m.to)) ways.set(m.to, 0); }
    const list = [...ways.keys()];
    const near = (l, tail, i) => (tail ? l.track.n - i : i);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const A = list[i]; const B = list[j];
        if (A.edge === B.edge) continue;
        const ta = ways.get(A) === 1; const tb = ways.get(B) === 1;
        let da = -1; let db = -1;                       // reach of the overlap from the junction, m
        const na = Math.min(A.track.n, Math.ceil(50 / A.track.step)); const nb = Math.min(B.track.n, Math.ceil(50 / B.track.step));
        for (let p = 0; p <= na && p * A.track.step <= da + 6; p++) {            // from the junction on, without a break
          const x = A.track.xs[near(A, ta, p)]; const z = A.track.zs[near(A, ta, p)];
          for (let q = 0; q <= nb; q++) {
            const d2 = (B.track.xs[near(B, tb, q)] - x) ** 2 + (B.track.zs[near(B, tb, q)] - z) ** 2;
            if (d2 < 5.3 && q * B.track.step <= db + 8) { da = Math.max(da, p * A.track.step); db = Math.max(db, q * B.track.step); }
          }
        }
        if (da < 0) continue;
        for (const m of moves) {
          for (const [lane, d] of [[A, da], [B, db]]) {
            if (m.from === lane) m.hold = Math.min(m.hold, -Math.min(d + 1.5, lane.len * 0.7));
            if (m.to === lane) m.extra = Math.max(m.extra, Math.min(d + 1.5, lane.len * 0.7));
          }
        }
        const uses = (m, lane) => m.from === lane || m.to === lane;
        for (const m of moves) {
          for (const o of moves) {
            if (m.from === o.from || !uses(m, A) || !uses(o, B)) continue;
            for (let large = 0; large < 3; large++) {
              const c = this.conflict(m, o, large) ?? [Infinity, -Infinity, Infinity, -Infinity];
              const a0 = m.from === A ? -da - 1 : m.len; const a1 = m.from === A ? 0 : m.len + da + 1;
              const b0 = o.from === B ? -db - 1 : o.len; const b1 = o.from === B ? 0 : o.len + db + 1;
              const u = [Math.min(c[0], a0), Math.max(c[1], a1), Math.min(c[2], b0), Math.max(c[3], b1)];
              m.conf.set(o.id * 4 + large, u);
              o.conf.set(m.id * 4 + large, [u[2], u[3], u[0], u[1]]);
            }
          }
        }
      }
    }
  }

  /**
   * Look at a junction as a whole, once, before anybody drives through it: whoever waits at a line must not stand in the
   * way of the others, and where every approach has a stop or give-way sign the first to come goes first.
   */
  open(cluster) {
    if (cluster.open) return;
    for (const steps = this.openSteps(cluster); !steps.next().done;);
  }

  /** The same in slices, for a job. Somebody who cannot wait calls `open` meanwhile: then this ends, and does nothing twice. */
  * openSteps(cluster) {
    if (cluster.open) return;
    const { turn } = cluster;                           // goes up when a lane here is made anew: then from the start
    const { roads } = this;
    const { control } = this.world.ids;
    const moves = [];
    let n = 0; let all = true;
    for (const node of cluster.nodes) {
      for (let i = this.armStart[node]; i < this.armStart[node + 1]; i++) {
        const de = this.arms[i] ^ 1;
        if (this.interior[de >> 1] || !roads.isPermitted(de)) continue;
        n++;
        const c = roads.edges.ctl[de];
        if (c !== control.stop && c !== control.giveWay) all = false;
        for (let k = 0; k < roads.laneCount(de); k++) { const lane = this.lane(de, k); if (!lane) continue; yield; moves.push(...this.movesOf(lane)); }
        yield;
        if (cluster.open || cluster.turn !== turn) { yield* this.openSteps(cluster); return; }
      }
    }
    // What takes long, without a change to anything that is read meanwhile: the pairs, kept in `conf`, and the ways of the buses.
    for (const m of moves) {
      if (m.hold > 0) for (const o of moves) if (o.from !== m.from) this.conflict(m, o);
      this._sweep(m, false);
      yield;
      if (cluster.open || cluster.turn !== turn) { yield* this.openSteps(cluster); return; }
    }
    cluster.open = true;
    cluster.allWay = all && n > 1;
    this._merging(moves);
    for (const m of moves) {
      for (const o of moves) {
        if (o.from === m.from || m.hold <= 0) continue;
        const c = this.conflict(m, o);
        if (c && c[0] < m.hold + 0.4) m.hold = Math.max(0, c[0] - 0.4);
      }
    }
    // Would a bus on this way brush past those who wait at the other lines?
    const p = [0, 0, 0, 0];
    const box = { x: 0, z: 0, s: 0, c: 0, hl: 2.7, hw: 1.15 };
    const waits = (o, back) => {
      const at = o.hold - back - box.hl;
      (at < 0 ? o.from.track : o.track).at(at < 0 ? o.from.len + at : at, p);
      box.x = p[0]; box.z = p[1]; box.s = p[2]; box.c = -p[3];
      return box;
    };
    for (const m of moves) for (const o of moves) if (o.from !== m.from && !m.sweeps) m.sweeps = this.brushes(m, waits(o, 0));
    // It does not, but its tail cuts the bend a little: they wait a little further back.
    for (const m of moves) {
      if (m.sweeps || m.minRadius < 4.8) continue;
      for (const o of moves) {
        if (o.from === m.from || o.from.len < 12 || !this.brushes(m, waits(o, 0), true)) continue;
        let back = 0.5;
        while (back < 2.6 && this.brushes(m, waits(o, back), true)) back += 0.5;
        if (back < 2.6) o.hold -= back;
      }
    }
    for (const m of moves) if (!m.sweeps) m.bus = null;       // only where a bus sweeps is its way asked for again
  }

  /**
   * Let go of the ways across junctions that lie farther than `reach` from a place, or they pile up with every street he has ever been near.
   * The lanes stay the same objects; whoever comes back has the ways worked out again. Junctions that somebody uses or holds stay.
   * @returns {number} junctions
   */
  forget(x, z, reach) {
    let n = 0;
    const busy = (s) => s.occ.length > 0 || s.used > 0;
    const into = [];
    for (const c of this.clusters.values()) {
      if (!c.open || c.holders.length || c.waiting.length || (c.x - x) ** 2 + (c.z - z) ** 2 < reach * reach) continue;
      into.length = 0;
      for (const node of c.nodes) for (let i = this.armStart[node]; i < this.armStart[node + 1]; i++) for (let k = 0; k < 4; k++) { const l = this.lanes.get((this.arms[i] ^ 1) * 4 + k); if (l?.moves) into.push(l); }
      if (into.some((l) => busy(l) || l.moves.some((m) => m.occ.length || busy(m.to)))) continue;
      for (const l of into) l.moves = null;
      c.open = false;
      n++;
    }
    return n;
  }

  /**
   * Does a bus that drives this move touch a box `{ x, z, s, c, hl, hw }` with its body, which swings out at both ends?
   * @param {boolean} [cuts] with the rear axle dragged after the front one, as real wheels are: the tail cuts the bend. Else both keep to the line.
   */
  brushes(move, box, cuts = false) {
    const way = cuts ? this._sweep(move, true) : this._sweep(move, false);
    const near = BUS_R + Math.hypot(box.hl, box.hw);
    BUS_BOX.hw = BUS.hw + (cuts ? 0.2 : 0);
    for (let i = 0; i < way.length;) {
      const dx = way[i] - box.x; const dz = way[i + 1] - box.z;
      const d = Math.sqrt(dx * dx + dz * dz) - near;
      if (d > 0) { i += 4 * Math.max(1, Math.floor(d / PACE)); continue; }
      BUS_BOX.x = way[i]; BUS_BOX.z = way[i + 1]; BUS_BOX.s = way[i + 2]; BUS_BOX.c = way[i + 3];
      if (boxesOverlap(BUS_BOX, box)) return true;
      i += 4;
    }
    return false;
  }

  /** Where a bus is on this move, metre by metre: x, z, sine and cosine of its heading. Kept, but for the tail: only `open` asks for that. */
  _sweep(move, cuts) {
    if (!cuts && move.bus) return move.bus;
    if (cuts && TAIL.move === move) return TAIL.way;
    const f = [0, 0, 0, 0]; const r = [0, 0, 0, 0];
    const point = (s, out) => (s < 0 ? move.from.track.at(move.from.len + s, out) : s > move.len ? move.to.track.at(s - move.len, out) : move.track.at(s, out));
    const n = Math.floor(move.len + BUS.length) + 1;
    const way = new Float64Array(4 * n);
    point(-BUS.over - BUS.wb, r);
    for (let s = 0; s < n; s++) {
      point(s - BUS.over, f);
      if (!cuts) point(s - BUS.over - BUS.wb, r);
      const l = Math.hypot(f[0] - r[0], f[1] - r[1]) || 1;
      const sin = (f[0] - r[0]) / l; const cos = (r[1] - f[1]) / l;
      if (cuts) { r[0] = f[0] - sin * BUS.wb; r[1] = f[1] + cos * BUS.wb; }
      const ahead = BUS.wb / 2 + BUS.over - BUS.length / 2;
      const i = 4 * s;
      way[i] = (f[0] + r[0]) / 2 + sin * ahead; way[i + 1] = (f[1] + r[1]) / 2 - cos * ahead; way[i + 2] = sin; way[i + 3] = cos;
    }
    if (cuts) { TAIL.move = move; TAIL.way = way; } else move.bus = way;
    return way;
  }
}

const TAIL = { move: null, way: null };  // of the last move asked for

/** Distance two moves must keep to be driven at the same time. */
function clearance(A, B, large) {
  const bends = (A.minRadius < 15 ? 1 : 0) + (B.minRadius < 15 ? 1 : 0);
  return 2 * WIDTH + GAP + large * (LARGE + (bends ? 0.5 : 0)) + bends * BEND;
}

const nodeArms = (net, n) => net.armStart[n + 1] - net.armStart[n];
/** Mean over 10 m, so that nobody jumps aside. */
function soften(a) {
  return a.map((_, i) => {
    let sum = 0; let n = 0;
    for (let k = -3; k <= 3; k++) { const v = a[Math.min(a.length - 1, Math.max(0, i + k))]; sum += v; n++; }
    return sum / n;
  });
}

const range = (a, b) => Array.from({ length: b - a }, (_, i) => b - 1 - i);

/** How far an exit is from "going on": the angle, and whether the street keeps its class and name. */
function score(net, lane, x) {
  const { edges } = net.roads;
  const e = x.to >> 1;
  return Math.abs(x.turn) + 0.25 * Math.abs(net.rank[edges.cls[e]] - net.rank[lane.cls]) - (edges.name[e] && edges.name[e] === edges.name[lane.edge] ? 0.3 : 0);
}

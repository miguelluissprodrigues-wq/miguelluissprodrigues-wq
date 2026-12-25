/**
 * Straight skeleton of a polygon with holes, by simulating the shrinking outline. Every edge
 * moves inwards at speed 1 or stands still (speed 0: gable ends and party walls), so one
 * routine gives hipped roofs, gables and rows of houses for any footprint shape.
 * No three, no DOM. Points, edges and corners come from the arena of the job (`data/arena.js`).
 *
 * Coordinates are (x, z) as in DATA_FORMAT 2.4: outer rings counter-clockwise seen from above,
 * holes clockwise, so the inward normal of an edge with direction (dx, dz) is (dz, -dx).
 */

import { FREE, hypot, sort } from '../data/arena.js';

const PARALLEL = 1e-3;                              // |sine| below which two edges are parallel
const NEAR = 1e-4;                                  // metres
const WELD = 6e-3;                                  // nodes closer than this are one

/** Velocity of the corner between two edges with inward normals and speeds, into `out`; false when antiparallel. */
export function cornerVelocity(a, b, out) {
  const det = a.nx * b.nz - a.nz * b.nx;
  if (Math.abs(det) < PARALLEL) {
    if (a.nx * b.nx + a.nz * b.nz < 0) return false;
    const s = (a.s + b.s) / 2;
    out[0] = a.nx * s;
    out[1] = a.nz * s;
    return true;
  }
  out[0] = (a.s * b.nz - b.s * a.nz) / det;
  out[1] = (a.nx * b.s - b.nx * a.s) / det;
  return true;
}

/** The last seven are for the skeleton: ring and place, ends, and the list of its arcs. */
const EDGE = sort(() => ({ ox: 0.5, oz: 0.5, dx: 0.5, dz: 0.5, nx: 0.5, nz: 0.5, s: 0.5, l: 0.5, ring: 0, k: 0, from: 0, to: 0, first: -1, last: -1, arcs: 0 }));

/** Unit direction, inward normal and length of the edge p → q. */
export function edgeOf(p, q, s = 1, arena = FREE) {
  const lx = q[0] - p[0];
  const lz = q[1] - p[1];
  const l = hypot(lx, lz);
  const dx = lx / l;
  const dz = lz / l;
  const e = arena.of(EDGE);
  e.ox = p[0];
  e.oz = p[1];
  e.dx = dx;
  e.dz = dz;
  e.nx = dz;
  e.nz = -dx;
  e.s = s;
  e.l = l;
  e.ring = e.k = e.from = e.to = e.arcs = 0;
  e.first = e.last = -1;
  return e;
}

/** Signed area in (x, z): negative for outer rings. */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

/**
 * @param {number[][][]} rings `[x, z]` vertices per ring, outer ring first
 * @param {number[][]} speeds 0 or 1 per edge (edge k starts at vertex k)
 * @returns {{ faces: { edge: [number, number], points: number[][] }[], depth: number } | null}
 *   one face per moving edge: `points` are `[x, z, t]`, t the distance from the edge; they start
 *   with the two ends of the edge and keep the orientation of the rings. `depth` is the largest t.
 *   Null when the simulation did not end in a clean partition of the polygon.
 */
export function straightSkeleton(rings, speeds) {
  return finish(skeletonSteps(rings, speeds));
}

/** Run a generator to its end. @returns its return value */
export function finish(steps) {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

const CORNER = sort(() => ({ x: 0.5, z: 0.5, t: 0.5, ea: 0, eb: 0, node: 0, vx: 0.5, vz: 0.5, inf: false, reflex: false, prev: null, next: null, dead: false }));
const SPEED = [0.5, 0.5];

/** One shrinking outline. */
class Shrinking {
  constructor() {
    this.arena = null;
    this.time = 0.5;
    this.edges = [];
    this.edgeCount = 0;
    this.nodes = [];
    this.nodeCount = 0;
    this.live = [];
    this.alive = 0;
    this.arcs = new Int32Array(192);                // pairs of nodes
    this.after = new Int32Array(192);               // the next arc of the same edge, by edge of the pair
    this.arcCount = 0;
  }

  begin(arena) {
    this.arena = arena;
    this.time = 0;
    this.edgeCount = this.nodeCount = this.alive = this.arcCount = 0;
    return this;
  }

  addEdge(e) {
    const k = this.edgeCount++;
    if (k === this.edges.length) this.edges.push(e);
    else this.edges[k] = e;
  }

  node(x, z, t) {
    const k = this.nodeCount++;
    const p = this.arena.three(x, z, t);
    if (k === this.nodes.length) this.nodes.push(p);
    else this.nodes[k] = p;
    return k;
  }

  corner(x, z, t, ea, eb, n) {
    const a = this.edges[ea];
    const b = this.edges[eb];
    const moves = cornerVelocity(a, b, SPEED);
    const v = this.arena.of(CORNER);
    v.x = x;
    v.z = z;
    v.t = t;
    v.ea = ea;
    v.eb = eb;
    v.node = n;
    v.vx = moves ? SPEED[0] : 0;
    v.vz = moves ? SPEED[1] : 0;
    v.inf = !moves;
    v.reflex = a.nx * b.nz - a.nz * b.nx > PARALLEL;
    v.prev = v.next = null;
    v.dead = false;
    return v;
  }

  addLive(v) {
    if (this.alive === this.live.length) this.live.push(v);
    else this.live[this.alive] = v;
    this.alive++;
  }

  px(v) { return v.x + v.vx * (this.time - v.t); }

  pz(v) { return v.z + v.vz * (this.time - v.t); }

  /** The line from node a to node b belongs to the edges e and f. */
  arc(a, b, e, f) {
    if (a === b) return;
    this.arcOf(a, b, this.edges[e]);
    this.arcOf(a, b, this.edges[f]);
  }

  arcOf(a, b, e) {
    const k = this.arcCount++;
    if (2 * k + 2 > this.arcs.length) {
      const more = new Int32Array(this.arcs.length * 2);
      more.set(this.arcs);
      this.arcs = more;
      const after = new Int32Array(more.length);
      after.set(this.after);
      this.after = after;
    }
    this.arcs[2 * k] = a;
    this.arcs[2 * k + 1] = b;
    this.after[k] = -1;
    if (e.last < 0) e.first = k;
    else this.after[e.last] = k;
    e.last = k;
    e.arcs++;
  }

  /** Close a loop of two corners: what is left is a ridge (or a point). */
  close(v) {
    const w = v.next;
    if (v.dead) return;
    if (w === v) {
      v.dead = true;
      return;
    }
    if (w.next !== v) return;
    const a = this.node(this.px(v), this.pz(v), this.time);
    const b = this.node(this.px(w), this.pz(w), this.time);
    this.arc(v.node, a, v.ea, v.eb);
    this.arc(w.node, b, w.ea, w.eb);
    this.arc(a, b, v.ea, v.eb);
    v.dead = true;
    w.dead = true;
  }

  link(u, prev, next) {
    u.prev = prev;
    u.next = next;
    prev.next = u;
    next.prev = u;
    this.addLive(u);
  }

  /** Corners v and v.next meet at (x, z): their common edge is used up. */
  collapse(v, x, z) {
    const w = v.next;
    const n = this.node(x, z, this.time);
    this.arc(v.node, n, v.ea, v.eb);
    this.arc(w.node, n, w.ea, w.eb);
    v.dead = true;
    w.dead = true;
    if (w.next === v) return;
    const u = this.corner(x, z, this.time, v.ea, w.eb, n);
    this.link(u, v.prev, w.next);
    this.close(u);
  }

  split(v, a) {
    const x = this.px(v);
    const z = this.pz(v);
    const n = this.node(x, z, this.time);
    const b = a.next;
    const e = a.eb;
    this.arc(v.node, n, v.ea, v.eb);
    v.dead = true;
    const { prev, next } = v;
    const v1 = this.corner(x, z, this.time, v.ea, e, n);
    const v2 = this.corner(x, z, this.time, e, v.eb, n);
    // Two rings: prev → v1 → b and a → v2 → next.
    this.link(v1, prev, b);
    this.link(v2, a, next);
    this.close(v1);
    this.close(v2);
  }

  /** The next thing that happens. @returns {boolean} false: nothing does, and corners are left over */
  event() {
    const { edges, live, alive, time } = this;
    let best = Infinity;
    let first = null;
    let hit = null;
    for (let i = 0; i < alive; i++) {
      const v = live[i];
      const w = v.next;
      const e = edges[v.eb];
      const l = (this.px(w) - this.px(v)) * e.dx + (this.pz(w) - this.pz(v)) * e.dz;
      const rate = (w.vx - v.vx) * e.dx + (w.vz - v.vz) * e.dz;
      const t = l <= NEAR && rate < 1e-9 ? time : rate < -1e-9 ? time + Math.max(l, 0) / -rate : Infinity;
      if (t < best - 1e-9) {
        best = t;
        first = v;
      }
    }
    for (let i = 0; i < alive; i++) {
      const v = live[i];
      if (!v.reflex) continue;
      const x = this.px(v);
      const z = this.pz(v);
      for (let j = 0; j < alive; j++) {
        const a = live[j];
        const b = a.next;
        if (a === v || b === v) continue;
        const e = edges[a.eb];
        const rate = v.vx * e.nx + v.vz * e.nz - e.s;
        if (rate > -1e-9) continue;
        const d = (x - e.ox) * e.nx + (z - e.oz) * e.nz - e.s * time;
        if (d < -NEAR) continue;
        const t = time + Math.max(d, 0) / -rate;
        if (t >= best - 1e-7) continue;
        const u = (v.x + v.vx * (t - v.t) - e.ox) * e.dx + (v.z + v.vz * (t - v.t) - e.oz) * e.dz;
        const u0 = (a.x + a.vx * (t - a.t) - e.ox) * e.dx + (a.z + a.vz * (t - a.t) - e.oz) * e.dz;
        const u1 = (b.x + b.vx * (t - b.t) - e.ox) * e.dx + (b.z + b.vz * (t - b.t) - e.oz) * e.dz;
        if (u < u0 - NEAR || u > u1 + NEAR) continue;
        best = t;
        first = v;
        hit = a;
      }
    }
    if (!Number.isFinite(best)) return false;
    this.time = best;
    if (hit) this.split(first, hit);
    else {
      const w = first.next;
      this.collapse(first, (this.px(first) + this.px(w)) / 2, (this.pz(first) + this.pz(w)) / 2);
    }
    return true;
  }
}
const SHRINKING = sort(() => new Shrinking());

/** `straightSkeleton` as a generator that yields after every few events, for jobs that share a frame. */
export function* skeletonSteps(rings, speeds, arena = FREE) {
  const s = arena.of(SHRINKING).begin(arena);
  const { edges, live } = s;
  let moving = false;
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const first = s.edgeCount;
    const n = ring.length;
    for (let k = 0; k < n; k++) {
      const e = edgeOf(ring[k], ring[(k + 1) % n], speeds[r][k], arena);
      e.ring = r;
      e.k = k;
      s.addEdge(e);
      if (e.s > 0) moving = true;
    }
    const from = s.alive;
    for (let k = 0; k < n; k++) {
      const p = ring[k];
      s.addLive(s.corner(p[0], p[1], 0, first + ((k + n - 1) % n), first + k, s.node(p[0], p[1], 0)));
    }
    for (let k = 0; k < n; k++) {
      const v = live[from + k];
      v.prev = live[from + ((k + n - 1) % n)];
      v.next = live[from + ((k + 1) % n)];
      edges[v.eb].from = v.node;
      edges[v.eb].to = v.next.node;
    }
  }
  if (!moving) return null;

  const limit = 12 * s.edgeCount + 40;
  for (let step = 0; ; step++) {
    let alive = 0;
    let stuck = null;
    for (let i = 0; i < s.alive; i++) {
      const v = live[i];
      if (v.dead) continue;
      live[alive++] = v;
      if (v.inf && !stuck) stuck = v;
    }
    s.alive = alive;
    if (!alive) break;
    if (step > limit) return null;
    if (step % 4 === 3) yield;

    if (stuck) {                                    // both its edges lie on one line: a ridge runs to the nearer corner
      const { prev, next } = stuck;
      const x = s.px(stuck);
      const z = s.pz(stuck);
      const dp = hypot(s.px(prev) - x, s.pz(prev) - z);
      const dn = hypot(s.px(next) - x, s.pz(next) - z);
      if (dn <= dp) s.collapse(stuck, s.px(next), s.pz(next));
      else s.collapse(prev, s.px(prev), s.pz(prev));
      continue;
    }
    if (!s.event()) return null;
  }

  yield;
  return assemble(rings, s, arena);
}

/** Memory of `assemble`: which node a node is welded to, the two nodes that follow it along the arcs of the edge in hand, and how many it has. */
let ids = new Int32Array(256);
let one = new Int32Array(256);
let two = new Int32Array(256);
let many = new Uint8Array(256);

const FACE = sort(() => ({ edge: [0, 0], points: null }));
const PLANES = sort(() => ({ faces: null, depth: 0.5 }));

/** Chain the arcs of every moving edge into its face and check that the faces fill the polygon. */
function assemble(rings, s, arena) {
  const { nodes, nodeCount: count, edges, arcs, after } = s;
  if (count > ids.length) {
    ids = new Int32Array(2 * count);
    one = new Int32Array(2 * count);
    two = new Int32Array(2 * count);
    many = new Uint8Array(2 * count);
  }
  const id = ids;
  many.fill(0);                                     // a face that did not close has left something
  for (let i = 0; i < count; i++) {
    id[i] = i;
    const x = nodes[i][0];
    const z = nodes[i][1];
    for (let j = 0; j < i; j++) {
      const dx = x - nodes[j][0];
      const dz = z - nodes[j][1];
      if (id[j] === j && dx < WELD && dx > -WELD && dx * dx + dz * dz < WELD * WELD) {
        id[i] = j;
        break;
      }
    }
  }
  const all = arena.top;
  let area = 0;
  let depth = 0;
  for (let i = 0; i < s.edgeCount; i++) {
    const e = edges[i];
    if (!(e.s > 0)) continue;
    for (let k = e.first; k >= 0; k = after[k]) {
      const a = id[arcs[2 * k]];
      const c = id[arcs[2 * k + 1]];
      if (a === c) continue;
      if (many[a] === 0) one[a] = c;
      else if (many[a] === 1) two[a] = c;
      if (many[a] < 3) many[a]++;
      if (many[c] === 0) one[c] = a;
      else if (many[c] === 1) two[c] = a;
      if (many[c] < 3) many[c]++;
    }
    const start = id[e.from];
    let at = id[e.to];
    let from = start;
    const mine = arena.top;
    arena.push(nodes[start]);
    arena.push(nodes[at]);
    for (let guard = 0; at !== start; guard++) {
      const n = many[at];
      if (!n || n > 2 || guard > e.arcs) return fail(arena, all);
      let next = one[at];
      if (n === 2 && next === from) next = two[at];
      if (n === 2 && next === from) return fail(arena, all);
      from = at;
      at = next;
      if (at !== start) arena.push(nodes[at]);
    }
    for (let k = e.first; k >= 0; k = after[k]) many[id[arcs[2 * k]]] = many[id[arcs[2 * k + 1]]] = 0;
    const points = arena.since(mine);
    if (points.length < 3) {
      if (e.l > 0.05) return fail(arena, all);
      continue;
    }
    const a = ringArea(points);
    if (a > 1e-3) return fail(arena, all);
    area += a;
    // Heights from the plane of the face: a corner between two edges at rest never moved, but the roof is not at 0 there.
    const lifted = arena.list(points.length);
    for (let k = 0; k < points.length; k++) {
      const x = points[k][0];
      const z = points[k][1];
      const t = k < 2 ? 0 : Math.max(0, (x - e.ox) * e.nx + (z - e.oz) * e.nz);
      if (t > depth) depth = t;
      lifted[k] = arena.three(x, z, t);
    }
    const f = arena.of(FACE);
    f.edge[0] = e.ring;
    f.edge[1] = e.k;
    f.points = lifted;
    arena.push(f);
  }
  const out = arena.of(PLANES);
  out.faces = arena.since(all);
  out.depth = depth;
  let whole = 0;
  for (let r = 0; r < rings.length; r++) whole += ringArea(rings[r]);
  if (Math.abs(area - whole) > 0.02 + 0.002 * Math.abs(whole)) return null;
  return out;
}

function fail(arena, top) {
  arena.top = top;
  return null;
}

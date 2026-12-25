/**
 * Straight skeleton of a polygon with holes, by simulating the shrinking outline. Every edge
 * moves inwards at speed 1 or stands still (speed 0: gable ends and party walls), so one
 * routine gives hipped roofs, gables and rows of houses for any footprint shape.
 * No three, no DOM.
 *
 * Coordinates are (x, z) as in DATA_FORMAT 2.4: outer rings counter-clockwise seen from above,
 * holes clockwise, so the inward normal of an edge with direction (dx, dz) is (dz, -dx).
 */

const PARALLEL = 1e-3;                              // |sine| below which two edges are parallel
const NEAR = 1e-4;                                  // metres
const WELD = 6e-3;                                  // nodes closer than this are one

/** Velocity of the corner between two edges with inward normals and speeds; null when antiparallel. */
export function cornerVelocity(a, b) {
  const det = a.nx * b.nz - a.nz * b.nx;
  if (Math.abs(det) < PARALLEL) {
    if (a.nx * b.nx + a.nz * b.nz < 0) return null;
    const s = (a.s + b.s) / 2;
    return [a.nx * s, a.nz * s];
  }
  return [(a.s * b.nz - b.s * a.nz) / det, (a.nx * b.s - b.nx * a.s) / det];
}

/** Unit direction, inward normal and length of the edge p → q. */
export function edgeOf(p, q, s = 1) {
  const lx = q[0] - p[0];
  const lz = q[1] - p[1];
  const l = Math.hypot(lx, lz);                     // to the last bit: which of two equal faces carries the chimney hangs on it
  const dx = lx / l;
  const dz = lz / l;
  return { ox: p[0], oz: p[1], dx, dz, nx: dz, nz: -dx, s, l, ring: 0, k: 0, from: 0, to: 0, arcs: null };         // the last five are for the skeleton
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

/** `straightSkeleton` as a generator that yields after every few events, for jobs that share a frame. */
export function* skeletonSteps(rings, speeds) {
  const edges = [];
  const nodes = [];
  const live = [];
  const node = (x, z, t) => nodes.push([x, z, t]) - 1;

  const corner = (x, z, t, ea, eb, n) => {
    const v = cornerVelocity(edges[ea], edges[eb]);
    const a = edges[ea];
    const b = edges[eb];
    const det = a.nx * b.nz - a.nz * b.nx;
    return { x, z, t, ea, eb, node: n, vx: v ? v[0] : 0, vz: v ? v[1] : 0, inf: !v, reflex: det > PARALLEL, prev: null, next: null, dead: false };
  };
  rings.forEach((ring, r) => {
    const first = edges.length;
    const n = ring.length;
    for (let k = 0; k < n; k++) {
      const e = edgeOf(ring[k], ring[(k + 1) % n], speeds[r][k]);
      e.ring = r;
      e.k = k;
      e.arcs = [];                                  // ends of its arcs, two numbers each
      edges.push(e);
    }
    const from = live.length;
    for (let k = 0; k < n; k++) {
      const p = ring[k];
      live.push(corner(p[0], p[1], 0, first + ((k + n - 1) % n), first + k, node(p[0], p[1], 0)));
    }
    for (let k = 0; k < n; k++) {
      const v = live[from + k];
      v.prev = live[from + ((k + n - 1) % n)];
      v.next = live[from + ((k + 1) % n)];
      edges[v.eb].from = v.node;
      edges[v.eb].to = v.next.node;
    }
  });
  if (!edges.some((e) => e.s > 0)) return null;

  const px = (v, t) => v.x + v.vx * (t - v.t);
  const pz = (v, t) => v.z + v.vz * (t - v.t);
  const arc = (a, b, e, f) => {
    if (a === b) return;
    edges[e].arcs.push(a, b);
    edges[f].arcs.push(a, b);
  };
  let time = 0;

  /** Close a loop of two corners: what is left is a ridge (or a point). */
  const close = (v) => {
    const w = v.next;
    if (v.dead) return true;
    if (w === v) {
      v.dead = true;
      return true;
    }
    if (w.next !== v) return false;
    const a = node(px(v, time), pz(v, time), time);
    const b = node(px(w, time), pz(w, time), time);
    arc(v.node, a, v.ea, v.eb);
    arc(w.node, b, w.ea, w.eb);
    arc(a, b, v.ea, v.eb);
    v.dead = true;
    w.dead = true;
    return true;
  };
  const link = (u, prev, next) => {
    u.prev = prev;
    u.next = next;
    prev.next = u;
    next.prev = u;
    live.push(u);
  };
  /** Corners v and v.next meet at (x, z): their common edge is used up. */
  const collapse = (v, x, z) => {
    const w = v.next;
    const n = node(x, z, time);
    arc(v.node, n, v.ea, v.eb);
    arc(w.node, n, w.ea, w.eb);
    v.dead = true;
    w.dead = true;
    if (w.next === v) return;
    const u = corner(x, z, time, v.ea, w.eb, n);
    link(u, v.prev, w.next);
    close(u);
  };
  const split = (v, a) => {
    const x = px(v, time);
    const z = pz(v, time);
    const n = node(x, z, time);
    const b = a.next;
    const e = a.eb;
    arc(v.node, n, v.ea, v.eb);
    v.dead = true;
    const { prev, next } = v;
    const v1 = corner(x, z, time, v.ea, e, n);
    const v2 = corner(x, z, time, e, v.eb, n);
    // Two rings: prev → v1 → b and a → v2 → next.
    link(v1, prev, b);
    link(v2, a, next);
    close(v1);
    close(v2);
  };

  const limit = 12 * edges.length + 40;
  for (let step = 0; ; step++) {
    let alive = 0;
    let stuck = null;
    for (let i = 0; i < live.length; i++) {
      const v = live[i];
      if (v.dead) continue;
      live[alive++] = v;
      if (v.inf && !stuck) stuck = v;
    }
    live.length = alive;
    if (!alive) break;
    if (step > limit) return null;
    if (step % 4 === 3) yield;

    if (stuck) {                                    // both its edges lie on one line: a ridge runs to the nearer corner
      const { prev, next } = stuck;
      const x = px(stuck, time);
      const z = pz(stuck, time);
      const dp = Math.hypot(px(prev, time) - x, pz(prev, time) - z);
      const dn = Math.hypot(px(next, time) - x, pz(next, time) - z);
      if (dn <= dp) collapse(stuck, px(next, time), pz(next, time));
      else collapse(prev, px(prev, time), pz(prev, time));
      continue;
    }

    let best = Infinity;
    let first = null;
    let hit = null;
    for (const v of live) {
      const w = v.next;
      const e = edges[v.eb];
      const l = (px(w, time) - px(v, time)) * e.dx + (pz(w, time) - pz(v, time)) * e.dz;
      const rate = (w.vx - v.vx) * e.dx + (w.vz - v.vz) * e.dz;
      const t = l <= NEAR && rate < 1e-9 ? time : rate < -1e-9 ? time + Math.max(l, 0) / -rate : Infinity;
      if (t < best - 1e-9) {
        best = t;
        first = v;
      }
    }
    for (const v of live) {
      if (!v.reflex) continue;
      const x = px(v, time);
      const z = pz(v, time);
      for (const a of live) {
        const b = a.next;
        if (a === v || b === v) continue;
        const e = edges[a.eb];
        const rate = v.vx * e.nx + v.vz * e.nz - e.s;
        if (rate > -1e-9) continue;
        const d = (x - e.ox) * e.nx + (z - e.oz) * e.nz - e.s * time;
        if (d < -NEAR) continue;
        const t = time + Math.max(d, 0) / -rate;
        if (t >= best - 1e-7) continue;
        const u = (px(v, t) - e.ox) * e.dx + (pz(v, t) - e.oz) * e.dz;
        const u0 = (px(a, t) - e.ox) * e.dx + (pz(a, t) - e.oz) * e.dz;
        const u1 = (px(b, t) - e.ox) * e.dx + (pz(b, t) - e.oz) * e.dz;
        if (u < u0 - NEAR || u > u1 + NEAR) continue;
        best = t;
        first = v;
        hit = a;
      }
    }
    if (!Number.isFinite(best)) return null;
    time = best;
    if (hit) split(first, hit);
    else {
      const w = first.next;
      collapse(first, (px(first, time) + px(w, time)) / 2, (pz(first, time) + pz(w, time)) / 2);
    }
  }

  yield;
  return assemble(rings, edges, nodes);
}

/** Chain the arcs of every moving edge into its face and check that the faces fill the polygon. */
function assemble(rings, edges, nodes) {
  const id = new Int32Array(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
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
  const faces = [];
  let area = 0;
  let depth = 0;
  // The two nodes that follow a node along the arcs of the edge in hand, and how many it has.
  const one = new Int32Array(nodes.length);
  const two = new Int32Array(nodes.length);
  const many = new Uint8Array(nodes.length);
  for (const e of edges) {
    if (!(e.s > 0)) continue;
    const { arcs } = e;
    for (let k = 0; k < arcs.length; k += 2) {
      const a = id[arcs[k]];
      const c = id[arcs[k + 1]];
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
    const points = [nodes[start], nodes[at]];
    for (let guard = 0; at !== start; guard++) {
      const n = many[at];
      if (!n || n > 2 || guard > arcs.length / 2) return null;
      let next = one[at];
      if (n === 2 && next === from) next = two[at];
      if (n === 2 && next === from) return null;
      from = at;
      at = next;
      if (at !== start) points.push(nodes[at]);
    }
    for (let k = 0; k < arcs.length; k++) many[id[arcs[k]]] = 0;
    if (points.length < 3) {
      if (e.l > 0.05) return null;
      continue;
    }
    const a = ringArea(points);
    if (a > 1e-3) return null;
    area += a;
    // Heights from the plane of the face: a corner between two edges at rest never moved, but the roof is not at 0 there.
    const lifted = [];
    for (let k = 0; k < points.length; k++) {
      const x = points[k][0];
      const z = points[k][1];
      const t = k < 2 ? 0 : Math.max(0, (x - e.ox) * e.nx + (z - e.oz) * e.nz);
      if (t > depth) depth = t;
      lifted.push([x, z, t]);
    }
    faces.push({ edge: [e.ring, e.k], points: lifted });
  }
  const whole = rings.reduce((sum, r) => sum + ringArea(r), 0);
  if (Math.abs(area - whole) > 0.02 + 0.002 * Math.abs(whole)) return null;
  return { faces, depth };
}

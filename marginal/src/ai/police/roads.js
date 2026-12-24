/** Where on the road network: the way he will probably take, a place for a road block, a place for a unit to start from. Three-free. */
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The way straight on from where he is: at each junction the arm that needs the least turning and is the larger street.
 * @returns {{ de: number, edge: number, from: number, s0: number, s1: number }[]} `from`: metres from him to the start of the piece
 */
export function predict(world, x, z, heading, metres = 400, y = undefined) {
  const { roads } = world;
  const { edges, nodes } = roads;
  const hit = roads.nearestEdge(x, z, { maxDist: 25, heading, headingTol: Math.PI / 2, ...(Number.isFinite(y) ? { y } : {}) }) ?? roads.nearestEdge(x, z, { maxDist: 25 });
  if (!hit) return [];
  const rank = (e) => world.classes.roadClass[edges.cls[e]].rank;
  const bar = roads.flagMask('circuit', 'private');
  let de = 2 * hit.edge + (Math.cos(roads.pointAlong(hit.edge, hit.s)[2] - heading) >= 0 ? 0 : 1);
  let s = hit.s; let from = 0;
  const out = []; const seen = new Set();
  while (from < metres && !seen.has(de) && out.length < 80) {
    seen.add(de);
    const e = de >> 1; const s1 = de & 1 ? 0 : edges.length[e];
    out.push({ de, edge: e, from, s0: s, s1 });
    from += Math.abs(s1 - s);
    const end = roads.pointAlong(e, s1)[2] + (de & 1 ? Math.PI : 0);
    const n = roads.endNode(de);
    let best = -1; let least = Infinity;
    for (let p = nodes.adjStart[n]; p < nodes.adjStart[n + 1]; p++) {
      const next = nodes.adj[p];
      if (next >> 1 === e || !roads.turnAllowed(de, next) || edges.flags[next >> 1] & bar) continue;
      const start = roads.pointAlong(next >> 1, next & 1 ? edges.length[next >> 1] : 0)[2] + (next & 1 ? Math.PI : 0);
      const cost = Math.abs(wrap(start - end)) + Math.max(0, rank(next >> 1) - rank(e)) * 0.35;
      if (cost < least) { least = cost; best = next; }
    }
    if (best < 0) break;
    de = best;
    s = de & 1 ? edges.length[de >> 1] : 0;
  }
  return out;
}

/** Point `metres` further on along a predicted way: `{ x, z, heading, edge, s }`, or null beyond its end. */
export function pointOn(world, way, metres) {
  for (const p of way) {
    const l = Math.abs(p.s1 - p.s0);
    if (metres > p.from + l) continue;
    const s = p.s0 + Math.sign(p.s1 - p.s0) * Math.max(0, metres - p.from);
    const q = world.roads.pointAlong(p.edge, s);
    return { x: q[0], z: q[1], heading: q[2] + (p.de & 1 ? Math.PI : 0), edge: p.edge, de: p.de, s };
  }
  return null;
}

/**
 * How a road is closed: vehicles across it, nose to one side, and a gap. Each covers the same part of its length.
 * @param {number} width of all that can be driven on, m @param {{ length: number, width: number }[]} dims of the vehicles that are there
 * @param {number} gap m left free @param {number} side −1, 1: at which edge the gap lies
 * @returns {{ s: number, a: number, turn: number, unit: number }[]} s m right of the middle, a m along the road, turn rad to the road
 */
export function closeRoad(width, dims, gap, side) {
  const cover = width + 0.8 - gap;                       // from the edge that is not the gap's
  const all = dims.reduce((n, d) => n + d.length, 0);
  let at = -side * (width / 2 + 0.4);
  return dims.map((d, unit) => {
    const across = (cover * d.length) / all;
    const turn = Math.asin(Math.min(1, Math.max(0.35, (across - d.width * 0.25) / d.length)));
    const s = at + (side * across) / 2; at += side * across;
    return { s, a: (unit % 2) * 0.8, turn: turn * (unit % 2 ? -1 : 1), unit };
  });
}

/** How many of these vehicles, in this order, it takes to leave only the gap; Infinity when there are too few. */
export function howMany(width, dims, gap) {
  let left = width + 0.8 - gap;
  for (let n = 0; n < dims.length; n++) { left -= dims[n].length * 0.97; if (left <= 0) return n + 1; }
  return Infinity;
}

const DRIVEN = ['asphalt', 'cobble', 'track', 'parking', 'concrete'];
const FINE = 0.25;                                       // m between two looks across a road

/**
 * All that can be driven on beside each other at a place: this carriageway and whatever lies next to it without a kerb, the other direction first of all.
 * @param {{ x, z, heading }} q in the road @param {number} width of its own carriageway, m @param {number} most m
 * @returns {{ x, z, width, edges: number[] } | null} middle and width, edges: the streets that lie in it. Null: wider than `most`, or another carriageway goes on behind an island
 */
export function across(world, q, width, most) {
  const { surface } = world.ids; const { roads } = world; const c = Math.cos(q.heading); const n = Math.sin(q.heading);
  const driven = (s) => { const u = world.surfaceAt(q.x + c * s, q.z + n * s); return DRIVEN.some((k) => surface[k] === u); };
  const end = (k) => {
    let s = Math.max(0, width / 2 - 1);
    while (s <= most && (driven(k * (s + FINE)) || s + FINE <= width / 2)) s += FINE;
    return s;
  };
  const left = end(-1); const right = end(1);
  if (left + right > most) return null;
  const mid = (right - left) / 2; const half = (left + right) / 2;
  const x = q.x + c * mid; const z = q.z + n * mid;
  const edges = [];
  for (const e of roads.edgesNear(x, z, half + ISLAND)) {
    const l = roads.edges.length[e];
    for (let s = 0; s <= l; s += 3) {                    // the point of it that lies beside the place
      const p = roads.pointAlong(e, s); const dx = p[0] - x; const dz = p[1] - z;
      if (Math.abs(dx * n - dz * c) > 1.6 || Math.abs(Math.sin(p[2] - q.heading)) > 0.4) continue;
      const beside = Math.abs(dx * c + dz * n);
      if (beside > half + ISLAND) continue;
      if (beside > half) return null;                    // a carriageway of its own behind a strip that a car crosses easily
      edges.push(e); break;
    }
  }
  return { x, z, width: 2 * half, edges };
}
const BESIDE = 22;                                       // m from him to a street he could be on in a moment
const ISLAND = 6;                                        // m from the edge of the asphalt to the middle of another street beside it

/**
 * Where a block can stand on the way he takes: a straight piece, away from junctions, that can be closed over all its width.
 * @param {(p: { x, z, heading, edge, width, edges }) => boolean} ok seen, taken, not loaded …
 * @returns {{ x, z, heading, edge, width, edges, metres } | null} x, z, width: of all that is driven on there, both directions; `edges`: the streets in it
 */
export function blockSpot(world, way, { ahead: [near, far], room, most }, ok) {
  const { roads } = world; const { edges } = roads;
  const no = roads.flagMask('roundabout', 'tunnel', 'bridge', 'private', 'circuit', 'link');
  for (const p of way) {
    const l = Math.abs(p.s1 - p.s0);
    if (p.from + l < near) continue;
    if (p.from > far) break;
    if (edges.flags[p.edge] & no || edges.length[p.edge] < room * 2.4 || edges.width[p.edge] < 4.4) continue;
    for (let d = Math.max(near - p.from, p.from ? room : 0); d < l - room && p.from + d < far; d += 8) {
      const q = pointOn(world, way, p.from + d + 0.01); const b = pointOn(world, way, p.from + Math.min(l - 0.1, d + 9));
      if (!q || !b || Math.abs(wrap(b.heading - q.heading)) > 0.12) continue;
      const all = across(world, q, edges.width[p.edge], most);
      if (!all) continue;
      const spot = { ...q, ...all, metres: p.from + d };
      if (ok(spot)) return spot;
    }
  }
  return null;
}

/**
 * The streets that lead away from him, each as a way of one piece for `blockSpot`: what a car reaches between `near` and `far` metres by the lanes, larger ones first.
 * @returns {{ de: number, edge: number, from: number, s0: number, s1: number }[]}
 */
export function exits(world, x, z, near, far, least = 5) {
  const { roads } = world; const { edges, nodes } = roads;
  const bar = roads.flagMask('circuit', 'private', 'garage', 'deadEnd'); const rank = (e) => world.classes.roadClass[edges.cls[e]].rank;
  const at = new Map(); const open = [];                 // directed street → metres to its start
  const put = (de, from) => { if (from < (at.get(de) ?? far)) { at.set(de, from); open.push(de); } };
  const on = (de, end) => { const n = roads.endNode(de); for (let p = nodes.adjStart[n]; p < nodes.adjStart[n + 1]; p++) { const next = nodes.adj[p]; if (next >> 1 !== de >> 1 && roads.turnAllowed(de, next) && !(edges.flags[next >> 1] & bar)) put(next, end); } };
  for (const e of roads.edgesNear(x, z, BESIDE)) {        // from the street he is on, and from the other direction of it: he can turn round
    if (edges.flags[e] & bar) continue;
    let s = 0; let best = Infinity;
    for (let k = 0; k <= edges.length[e]; k += 4) { const p = roads.pointAlong(e, k); const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < best) { best = d; s = k; } }
    on(2 * e, edges.length[e] - s); if (roads.isPermitted(2 * e + 1)) on(2 * e + 1, s);
  }
  while (open.length) {
    let k = 0; for (let i = 1; i < open.length; i++) if (at.get(open[i]) < at.get(open[k])) k = i;
    const de = open[k]; open[k] = open[open.length - 1]; open.pop();
    on(de, at.get(de) + edges.length[de >> 1]);
  }
  const out = [];
  for (const [de, from] of at) {
    const e = de >> 1; const l = edges.length[e];
    if (from + l < near || rank(e) > least) continue;
    const a = roads.pointAlong(e, de & 1 ? l : 0); const ax = a[0]; const az = a[1]; const b = roads.pointAlong(e, de & 1 ? 0 : l);
    if (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(ax - x, az - z) + l * 0.4) continue;                          // it does not lead away
    out.push({ de, edge: e, from, s0: de & 1 ? l : 0, s1: de & 1 ? 0 : l });
  }
  return out.sort((p, q) => rank(p.edge) - rank(q.edge) || p.from - q.from);
}

/**
 * Places on lanes at which a unit can enter the scene, in random order.
 * @param {{ x, z, heading }} he @param {number} near @param {number} far m @param {() => number} random
 * @param {{ main?: boolean, tries?: number }} [o] `main`: streets of the larger classes only
 */
export function* entries(world, he, near, far, random, { main = false, tries = 14 } = {}) {
  const { roads } = world; const { edges } = roads;
  const no = roads.flagMask('private', 'circuit', 'tunnel', 'deadEnd', 'garage', 'unpaved');
  const list = roads.edgesNear(he.x, he.z, far).filter((e) => !(edges.flags[e] & no) && edges.length[e] > 14 && world.classes.roadClass[edges.cls[e]].rank <= (main ? 4 : 7) && roads.isConnected(e));
  let sum = 0;
  const weight = list.map((e) => { const w = edges.length[e] * (8 - Math.min(7, world.classes.roadClass[edges.cls[e]].rank)); sum += w; return w; });
  for (let i = 0; i < tries && list.length; i++) {
    let r = random() * sum; let k = 0;
    while (k < list.length - 1 && (r -= weight[k]) > 0) k++;
    const e = list[k]; const s = 6 + random() * (edges.length[e] - 12);
    const q = roads.pointAlong(e, s);
    // The direction that leads towards him, where the street allows both.
    const to = Math.atan2(he.x - q[0], q[1] - he.z);
    const dir = Math.cos(to - q[2]) >= 0 || !roads.isPermitted(2 * e + 1) ? 0 : 1;
    const de = 2 * e + dir;
    const p = roads.lanePoint(de, roads.laneCount(de) - 1, s);
    const d = Math.hypot(p[0] - he.x, p[1] - he.z);
    if (d < near || d > far) continue;
    yield { x: p[0], z: p[1], y: roads.heightAlong(e, s, roads.laneOffset(de, roads.laneCount(de) - 1)), heading: p[2], edge: e, d };
  }
}

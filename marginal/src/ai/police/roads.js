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
 * How a road is closed: vehicles across it, nose to one side, and a gap.
 * @param {number} width carriageway, m @param {{ length: number, width: number }[]} dims of the vehicles that are there
 * @param {number} gap m left free @param {number} side −1, 1: at which edge the gap lies
 * @returns {{ s: number, a: number, turn: number, unit: number }[]} s m right of the middle, a m along the road, turn rad to the road
 */
export function closeRoad(width, dims, gap, side) {
  const out = [];
  let left = width + 0.8 - gap;                          // to be covered, from the edge that is not the gap's
  let at = -side * (width / 2 + 0.4);
  dims.forEach((d, unit) => {
    if (left < 0.9) { out.push({ s: -side * (width / 2 + d.width * 0.75), a: 5 + unit * 3, turn: 0.15 * side, unit }); return; }   // no room left: it waits at the edge
    const reach = Math.min(left, d.length);
    const turn = Math.asin(Math.min(1, Math.max(0.35, (reach - d.width * 0.25) / d.length)));
    const across = Math.min(left, d.length * Math.sin(turn) + d.width * Math.cos(turn) * 0.5);
    out.push({ s: at + (side * across) / 2, a: unit * 0.8, turn: turn * (unit % 2 ? -1 : 1), unit });
    at += side * across; left -= across;
  });
  return out;
}

/**
 * Where a block can stand on the way he takes: a straight piece, away from junctions, wide enough for the gap.
 * @param {(p: { x, z, heading, edge }) => boolean} ok seen, taken, not loaded …
 */
export function blockSpot(world, way, { ahead: [near, far], room }, ok) {
  const { roads } = world; const { edges } = roads;
  const no = roads.flagMask('roundabout', 'tunnel', 'bridge', 'private', 'circuit', 'link');
  for (const p of way) {
    const l = Math.abs(p.s1 - p.s0);
    if (p.from + l < near) continue;
    if (p.from > far) break;
    if (edges.flags[p.edge] & no || edges.length[p.edge] < room * 2.4 || edges.width[p.edge] < 4.4) continue;
    for (let d = Math.max(near - p.from, p.from ? room : 0); d < l - room && p.from + d < far; d += 12) {
      const q = pointOn(world, way, p.from + d + 0.01); const b = pointOn(world, way, p.from + Math.min(l - 0.1, d + 9));
      if (!q || !b || Math.abs(wrap(b.heading - q.heading)) > 0.12) continue;
      if (ok(q)) return { ...q, width: edges.width[p.edge], metres: p.from + d };
    }
  }
  return null;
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

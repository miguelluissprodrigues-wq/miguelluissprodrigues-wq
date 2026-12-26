/**
 * Places that a mission names by rule, worked out on the map: no coordinates in the content. Three-free. A place is an anchor id, or one of
 *   `{ anchor, right?, ahead?, face?, loose? }`  metres in the frame of the anchor; `face`: radians added to its heading; `loose`: the nearest clear ground from there
 *   `{ lane, toward?, right?, ahead?, face? }`  in the nearest lane of the nearest public street to an anchor; `toward`: on that side of it from which another anchor is soonest reached
 *   `{ kerb, reach?, right?, ahead? }`  where a vehicle can stand near an anchor, or near a point in its frame: beside the street on hard ground, in a bay, at the kerb
 *   `{ from, toward, on, aside? }`  on the way that the streets make from one anchor to another: `on` metres along it, `aside` metres to its right
 *   `{ shore }`     the nearest dry ground to an anchor that lies on the water
 *   `{ sand, right?, ahead? }`  the wet edge of the nearest beach, looking out to sea
 *   `{ behind }`    so many metres behind the player on the streets
 */
const TAU = 2 * Math.PI;
const REACH = 8;                         // m that `loose` looks round a point
const anchorOf = (world, id) => { const a = world.anchor(id); if (!a) throw new RangeError('unknown anchor: ' + id); return a; };

/** A point in the frame of something with a heading. */
export const offset = (a, right, ahead) => ({ x: a.x + Math.cos(a.heading) * right + Math.sin(a.heading) * ahead, z: a.z + Math.sin(a.heading) * right - Math.cos(a.heading) * ahead });

/** Everything solid of the map round a point, from loaded tiles: `[x, z, radius]` and the corners of houses and walls. */
function* solids(world, x, z, r) {
  const a = world.tileAt(x - r, z - r); const b = world.tileAt(x + r, z + r);
  for (let i = a.ix; i <= b.ix; i++) for (let j = a.iz; j <= b.iz; j++) {
    const t = world.getTile(i, j); if (!t) continue;
    for (const list of [t.trees, t.props]) for (let k = 0; k < list.count; k++) { const px = list.xz[2 * k]; const pz = list.xz[2 * k + 1]; if (Math.abs(px - x) < r + 1 && Math.abs(pz - z) < r + 1) yield [px, pz, px, pz, 0.3]; }
    const lines = function* (starts, xz, from, to, closed) { for (let k = from; k < to; k++) { const s = starts[k]; const n = starts[k + 1] - s; for (let q = 0; q < (closed ? n : n - 1); q++) { const u = s + q; const v = s + ((q + 1) % n); yield [xz[2 * u], xz[2 * u + 1], xz[2 * v], xz[2 * v + 1], 0.15]; } } };
    yield* lines(t.barriers.vertStart, t.barriers.xz, 0, t.barriers.count, false);
    for (let k = 0; k < t.bld.count; k++) { const s = t.bld.vertStart[t.bld.ringStart[k]]; if (Math.abs(t.bld.xz[2 * s] - x) > 150 || Math.abs(t.bld.xz[2 * s + 1] - z) > 150) continue; yield* lines(t.bld.vertStart, t.bld.xz, t.bld.ringStart[k], t.bld.ringStart[k] + 1, true); }
  }
}
function away(px, pz, [ax, az, bx, bz]) { const dx = bx - ax; const dz = bz - az; const l = dx * dx + dz * dz; const t = l ? Math.min(Math.max(((px - ax) * dx + (pz - az) * dz) / l, 0), 1) : 0; return Math.hypot(ax + dx * t - px, az + dz * t - pz); }

/** Metres from a point to the nearest solid thing of the map, at most `r`. */
export function room(world, x, z, r) { let d = r; for (const s of solids(world, x, z, r)) d = Math.min(d, away(x, z, s) - s[4]); return d; }

const T = { ix: 0, iz: 0 };
/** Are all tiles loaded from which `clearNear` would read round a point? Before that it knows of nothing that stands there. */
export function known(world, x, z, r = REACH + 2) {
  for (let i = -1; i < 2; i += 2) for (let j = -1; j < 2; j += 2) { const t = world.tileAt(x + i * r, z + j * r, T); if (world.hasTile(t.ix, t.iz) && !world.getTile(t.ix, t.iz)) return false; }
  return true;
}

const surfaces = (world, names) => new Set(names.map((n) => world.ids.surface[n]).filter((v) => v !== undefined));
const walkable = (world) => surfaces(world, ['pavement', 'plaza', 'concrete', 'parking', 'cobble', 'lawn', 'gravel', 'track', 'dirt', 'bare', 'meadow', 'boardwalk', 'ground', 'sand']);
const hard = (world) => surfaces(world, ['asphalt', 'concrete', 'parking', 'gravel', 'track', 'dirt', 'bare']);

/** The nearest place with clear ground round it where somebody or something can stand, off the carriageway. @returns {{ x, z }} the point itself when there is none */
export function clearNear(world, x, z, { r = 1, reach = REACH } = {}) {
  const good = walkable(world);
  for (let d = 0; d <= reach; d += 0.8) for (let k = 0; k < (d ? 12 : 1); k++) {
    const px = x + Math.sin((k * TAU) / 12) * d; const pz = z - Math.cos((k * TAU) / 12) * d;
    if (good.has(world.surfaceAt(px, pz)) && room(world, px, pz, r) >= r) return { x: px, z: pz };
  }
  return { x, z };
}

const streetOf = (world, x, z, more = {}) => world.roads.nearestEdge(x, z, { connected: true, maxDist: 250, excludeFlags: world.roads.flagMask('circuit'), ...more });

/** In the lane, or in the middle of a narrow street. */
export function laneAt(world, edge, s, dir) {
  const { roads } = world; const de = roads.isPermitted(2 * edge + dir) ? 2 * edge + dir : 2 * edge + 1 - dir; const p = roads.lanePoint(de, roads.laneCount(de) - 1, s);
  return { x: p[0], z: p[1], y: roads.heightAlong(edge, s, roads.laneOffset(de, roads.laneCount(de) - 1)), heading: p[2] };
}

/** Of the lanes past a point the one from which the way to another is shortest. */
function sideFor(world, a, to) {
  const { roads } = world; const plain = resolve(world, { lane: a.id }); let best = plain; let least = Infinity; const c = world.ids.roadClass; const small = new Set([c.driveway, c.parkingAisle, c.alley, c.circuit]);
  const mine = roads.nearestEdge(plain.x, plain.z, { connected: true }); const name = roads.edges.name?.[mine.edge]; const p = [0, 0, 0];
  for (const e of roads.edgesNear(plain.x, plain.z, 26)) {
    if (small.has(roads.edges.cls[e]) || !roads.isConnected(e) || (roads.edges.name && roads.edges.name[e] !== name) || roads.edges.length[e] < 12) continue;
    let s = 0; let near = Infinity; for (let q = 5; q <= roads.edges.length[e] - 5; q += 2) { roads.pointAlong(e, q, p); const d = Math.hypot(p[0] - plain.x, p[1] - plain.z); if (d < near) { near = d; s = q; } } if (near > 26) continue;
    for (const dir of [0, 1]) { if (!roads.isPermitted(2 * e + dir)) continue; const q = laneAt(world, e, s, dir); const way = roads.route({ x: q.x, z: q.z, heading: q.heading, y: q.y }, { x: to.x, z: to.z }); const cost = way ? way.cost + near * 0.3 : Infinity; if (cost < least) { least = cost; best = q; } }
  }
  return best;
}

/** Where a vehicle can stand near a point, best first. Only the map is asked; `fits()` (slow, so one after the other) tells whether the ground and what stands there allow it. @returns {{ x, y, z, heading, score, fits: () => boolean }[]} */
export function standings(world, x, z, dims, reach = 45) {
  const { roads } = world; const { edges } = roads; const c = world.ids.roadClass; const out = []; const p = [0, 0, 0];
  const firm = hard(world); const asphalt = world.ids.surface.asphalt;
  const never = new Set([c.motorway, c.motorwayLink, c.circuit]); const closed = roads.flagMask('garage', 'roundabout', 'tunnel');
  const half = dims.width / 2;
  /** All corners on such ground, and nothing in it. */
  const fits = (px, pz, h) => {
    const l = dims.length / 2; const sx = Math.sin(h); const cx = Math.cos(h);
    for (let a = -1; a <= 1; a += 0.5) for (const b of [-1, 0, 1]) { const qx = px + cx * half * b + sx * l * a; const qz = pz + sx * half * b - cx * l * a; if (!firm.has(world.surfaceAt(qx, qz)) || room(world, qx, qz, 0.6) < 0.6) return false; }
    return true;
  };
  for (const e of roads.edgesNear(x, z, reach)) {
    if (never.has(edges.cls[e]) || edges.flags[e] & closed || !roads.isConnected(e)) continue;
    const w = edges.width[e]; const length = edges.length[e]; const open = [roads.isPermitted(2 * e), roads.isPermitted(2 * e + 1)]; const both = open[0] && open[1];
    const end = Math.min(6 + dims.length / 2, length / 2);
    for (let s = end; s <= length - end + 0.01; s += 2) for (const side of [1, -1]) {
      const dir = both ? (side > 0 ? 0 : 1) : open[0] ? 0 : 1;
      for (const [off, extra, off2] of [[w / 2 + half + 0.5, 0, true], [w / 2 - half - 0.2, 5 + Math.max(0, (both ? 5.4 : 3.1) - (w - dims.width)) * 2, false]]) {
        if (off < 0) continue;
        roads.pointAlong(e, s, p, side * off); const d = Math.hypot(p[0] - x, p[1] - z); if (d > reach) continue;
        const heading = p[2] + (dir ? Math.PI : 0);
        out.push({ x: p[0], z: p[1], y: roads.heightAlong(e, s, side * off), heading, score: d + extra, beside: off2 });
      }
    }
  }
  const kinds = world.classes.parkingKind; const a = world.tileAt(x - reach, z - reach); const b = world.tileAt(x + reach, z + reach);
  for (let i = a.ix; i <= b.ix; i++) for (let j = a.iz; j <= b.iz; j++) {
    const park = world.getTile(i, j)?.parking; if (!park) continue;
    for (let k = 0; k < park.count; k++) { const kind = kinds[park.kind[k]]; const px = park.xz[2 * k]; const pz = park.xz[2 * k + 1]; const d = Math.hypot(px - x, pz - z); if (d <= reach && kind.name !== 'private' && kind.length >= dims.length + 0.2 && kind.width >= dims.width + 0.1) out.push({ x: px, z: pz, y: park.y[k], heading: park.heading[k], score: d - 3 }); }
  }
  out.sort((m, n) => m.score - n.score);
  return out.map((q) => ({ ...q, fits: () => !q.beside || (world.surfaceAt(q.x, q.z) !== asphalt && fits(q.x, q.z, q.heading)) }));
}

/** Places on the streets behind somebody, for cars that come after him: about `metres` away, a way there that is not much longer, out of `seen`. */
export function behind(world, me, metres, { seen = () => false, taken = [] } = {}) {
  const { roads } = world; const { edges } = roads; const c = world.ids.roadClass; const small = new Set([c.driveway, c.parkingAisle, c.alley, c.circuit, c.motorway, c.motorwayLink]); const closed = roads.flagMask('private', 'garage', 'tunnel', 'circuit');
  const list = [];
  for (const e of roads.edgesNear(me.x, me.z, metres * 1.5)) {
    if (small.has(edges.cls[e]) || edges.flags[e] & closed || !roads.isConnected(e)) continue;
    for (let s = 6; s < edges.length[e] - 6; s += 14) for (const dir of [0, 1]) {
      if (!roads.isPermitted(2 * e + dir)) continue;
      const q = laneAt(world, e, s, dir); const dx = q.x - me.x; const dz = q.z - me.z; const d = Math.hypot(dx, dz);
      if (d < metres * 0.6 || d > metres * 1.5 || taken.some((t) => Math.hypot(t.x - q.x, t.z - q.z) < 9)) continue;
      const ahead = (dx * Math.sin(me.heading) - dz * Math.cos(me.heading)) / d; const facing = -(dx * Math.sin(q.heading) - dz * Math.cos(q.heading)) / d;
      list.push({ ...q, edge: e, s, dir, score: Math.abs(d - metres) / metres + ahead * 1.2 - facing + (seen(q) ? 3 : 0) });
    }
  }
  list.sort((a, b) => a.score - b.score);
  for (const q of list.slice(0, 14)) { const way = roads.route({ edge: q.edge, s: q.s, dir: q.dir ? -1 : 1 }, { x: me.x, z: me.z, y: me.y }); if (way && way.length < metres * 2.6) return q; }
  return list[0] ?? null;
}

/** A point in the frame of a place, turned by `face`. */
const beside = (world, p, def) => { const q = offset(p, def.right ?? 0, def.ahead ?? 0); return { ...q, y: world.heightAt(q.x, q.z), heading: p.heading + (def.face ?? 0) }; };

const ways = new WeakMap();              // world → Map: a way is asked for often, and the streets change only with the year

/** On the way between two anchors: so many metres along, so many to the right of it. */
function onWay(world, def) {
  const { roads } = world; const a = anchorOf(world, def.from); const b = anchorOf(world, def.toward); let kept = ways.get(world); if (!kept) ways.set(world, kept = new Map());
  const key = `${def.from} ${def.toward} ${world.gone?.size ?? 0}`; let line = kept.get(key);
  if (!line) { const way = roads.route({ x: a.x, z: a.z }, { x: b.x, z: b.z }); if (!way) return { x: a.x, z: a.z, heading: a.heading }; line = roads.routeLine(way); kept.set(key, line); }
  let left = def.on ?? 0; let i = 0; let l = 0; const n = line.length / 2;
  for (; i < n - 1; i++) { l = Math.hypot(line[2 * i + 2] - line[2 * i], line[2 * i + 3] - line[2 * i + 1]); if (left <= l && l > 0.01) break; if (i < n - 2) left -= l; else { left = l; break; } }
  const dx = (line[2 * i + 2] - line[2 * i]) / (l || 1); const dz = (line[2 * i + 3] - line[2 * i + 1]) / (l || 1); const heading = Math.atan2(dx, -dz); const p = { x: line[2 * i] + dx * left, z: line[2 * i + 1] + dz * left, heading };
  const near = roads.nearestEdge(p.x, p.z, { connected: true, maxDist: 12 }); const y = near ? roads.heightAlong(near.edge, near.s, 0) : world.heightAt(p.x, p.z);
  return def.aside ? { ...offset(p, def.aside, 0), y, heading } : { ...p, y };
}

/** Where a beach is wet: the nearest sand to an anchor that lies about a metre over the sea. Without a loaded tile there, or a beach, the anchor itself. */
function beach(world, def) {
  const a = anchorOf(world, def.sand); const { sand } = world.ids.surface; let p = { x: a.x, z: a.z, heading: a.heading };
  find: for (let d = 4; d < 180; d += 2) for (let k = 0; k < 48; k++) {
    const u = (k * TAU) / 48; const x = a.x + Math.sin(u) * d; const z = a.z - Math.cos(u) * d; const h = world.heightAt(x, z); if (h < 0.7 || h > 1.6 || world.surfaceAt(x, z) !== sand) continue;
    let low = Infinity; let heading = 0; for (let q = 0; q < 24; q++) { const v = (q * TAU) / 24; const g = world.heightAt(x + Math.sin(v) * 6, z - Math.cos(v) * 6); if (g < low) { low = g; heading = v; } }
    p = { x, z, heading }; break find;
  }
  return beside(world, p, def);
}

/** @param {object} world @param {string|object} def @returns {{ x: number, z: number, y?: number, heading: number }} of `kerb` the middle of the search */
export function resolve(world, def) {
  if (typeof def === 'string') { const a = anchorOf(world, def); return { x: a.x, z: a.z, y: a.y, heading: a.heading }; }
  if (def.from) return onWay(world, def);
  if (def.sand) return beach(world, def);
  if (def.toward) return sideFor(world, anchorOf(world, def.lane), anchorOf(world, def.toward));
  if (def.lane) { const a = anchorOf(world, def.lane); const e = streetOf(world, a.x, a.z, { y: a.y }) ?? streetOf(world, a.x, a.z); const p = e ? laneAt(world, e.edge, e.s, e.dir) : { x: a.x, z: a.z, heading: a.heading }; return def.right || def.ahead || def.face ? beside(world, p, def) : p; }
  if (def.shore) {
    const a = anchorOf(world, def.shore); const { sea } = world.ids.surface; const wet = (x, z) => world.surfaceAt(x, z) === sea || world.surfaceAt(x, z) === world.ids.surface.water || world.heightAt(x, z) < 0.5;
    for (let d = 0; d < 80; d += 1) for (let k = 0; k < 24; k++) {
      const u = (k * TAU) / 24; const x = a.x + Math.sin(u) * d; const z = a.z - Math.cos(u) * d;
      // A little way in from the edge, looking out at what lies there.
      if (!wet(x, z) && !wet(x + Math.sin(u) * 2.5, z - Math.cos(u) * 2.5)) return { x: x + Math.sin(u) * 2, z: z - Math.cos(u) * 2, heading: u + Math.PI, ...shift(def, x + Math.sin(u) * 2, z - Math.cos(u) * 2, u + Math.PI) };
    }
    return { x: a.x, z: a.z, heading: a.heading };
  }
  const a = anchorOf(world, def.anchor ?? def.kerb);
  let p = offset(a, def.right ?? 0, def.ahead ?? 0);
  if (def.kerb) return { ...p, ...(def.right || def.ahead ? {} : { y: a.y }), heading: a.heading };
  if (def.loose) p = clearNear(world, p.x, p.z, { r: def.r ?? 1 });
  return { ...p, heading: a.heading + (def.face ?? 0) };
}
function shift(def, x, z, heading) { return def.right || def.ahead ? offset({ x, z, heading }, def.right ?? 0, def.ahead ?? 0) : {}; }

/** The streets between places, one after the other: seconds at their limits. @returns {number} */
export function par(world, { from, to, factor, plus = 0 }) {
  let at = resolve(world, from); let sum = 0;
  for (const q of to) { const b = resolve(world, q); const way = world.roads.route({ x: at.x, z: at.z }, { x: b.x, z: b.z }); sum += (way ? way.cost : Math.hypot(b.x - at.x, b.z - at.z) / 9) * factor + plus; at = b; }
  return Math.round(sum);
}

/** The way to a goal as a line of points, or null when it is near enough to see: `goal.r` metres round it count. */
export function wayTo(world, me, goal, foot) { const job = wayJob(world, me, goal, foot); let r = job.next(); while (!r.done) r = job.next(); return r.value; }

/** The same as a job: it rests after each way that it has tried. `me` is read at once. */
export function* wayJob(world, me, goal, foot) {
  if (goal.straight) return null;
  const d = Math.hypot(goal.x - me.x, goal.z - me.z);
  if (foot || !me.vehicle) {
    if (d < 25 || d > 2500 || !world.paths) return null;
    const way = world.paths.route({ x: me.x, z: me.z }, { x: goal.x, z: goal.z });
    return way && way.length < d * 3 + 200 ? world.paths.routeLine(way) : null;
  }
  const { roads } = world; const start = { x: me.x, z: me.z, heading: me.heading, y: me.y }; let best = null;
  const tryTo = (to) => { const way = roads.route(start, to) ?? roads.route({ x: me.x, z: me.z, y: me.y }, to); if (way && (!best || way.cost < best.cost)) best = way; };
  // Either side of the street does.
  if (goal.r > 8) {
    const near = roads.edgesNear(goal.x, goal.z, goal.r).filter((e) => roads.isConnected(e)).slice(0, 5); const p = [0, 0, 0];
    for (const e of near) { let s = 0; let least = Infinity; for (let q = 0; q <= roads.edges.length[e]; q += 3) { roads.pointAlong(e, q, p); const l = Math.hypot(p[0] - goal.x, p[1] - goal.z); if (l < least) { least = l; s = q; } } if (least < goal.r - 2) { yield; tryTo({ edge: e, s }); } }
  }
  yield;
  if (!best) tryTo({ x: goal.x, z: goal.z, ...(Number.isFinite(goal.y) ? { y: goal.y } : {}) });
  yield;
  return best && best.edges.length ? roads.routeLine(best) : null;
}

/**
 * Where something can happen, worked out on the map (pure, three-free): public ground, clear of walls and trees, never inside a house, never in the player's view.
 * `find` is a generator for the scheduler: it rests after every candidate. A plan is `{ place, people: { role: spot }, cars: { role: spot } }`.
 *
 * `spread`: `[right, ahead, size?]` of its things, which must be out of sight, too.
 * Rules (`place` of a happening), all distances in metres from the player:
 *   `{ on: 'path', kinds, from, to, room }`            beside a public path
 *   `{ on: 'lane', classes, straight, from, to, name, prefer }` in the right-hand lane of a straight piece of public street
 *   `{ on: 'anchors', ids, from, to, room, long }`     at one of these anchors; `long`: a clear strip of so many metres for vehicles
 *   `{ on: 'behind', from, to }`                       in a lane behind him, for who comes after him
 *   `{ on: 'through', from, to }`                      in a lane from which a way leads past him
 */
const TAU = 2 * Math.PI;
const CELL = 16;
export const hyp = (x, z) => Math.sqrt(x * x + z * z);
export const headingTo = (dx, dz) => Math.atan2(dx, -dz);
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A point in the frame of something with a heading. */
export const offset = (a, right, ahead, face = 0) => ({ x: a.x + Math.cos(a.heading) * right + Math.sin(a.heading) * ahead, z: a.z + Math.sin(a.heading) * right - Math.cos(a.heading) * ahead, heading: wrap(a.heading + face) });

function lineDistance(px, pz, ax, az, bx, bz) { const dx = bx - ax; const dz = bz - az; const l = dx * dx + dz * dz; const t = l ? Math.min(Math.max(((px - ax) * dx + (pz - az) * dz) / l, 0), 1) : 0; return hyp(ax + dx * t - px, az + dz * t - pz); }

/** Questions about the ground, answered from loaded tiles. */
export class Ground {
  constructor(world) {
    this.world = world; this.cells = new Map(); const s = world.ids.surface; const set = (...n) => new Set(n.map((k) => s[k]).filter((v) => v !== undefined));
    this.feet = set('pavement', 'plaza', 'concrete', 'parking', 'cobble', 'boardwalk', 'sand', 'gravel', 'bare', 'ground', 'dirt', 'track'); this.lawn = s.lawn;
    this.never = set('sea', 'water', 'pool', 'garden', 'golf', 'pitch', 'farmland', 'ballast');
    this.road = set('asphalt', 'cobble', 'parking'); this.asphalt = s.asphalt;
    const c = world.ids.roadClass; this.closed = new Set([c.driveway, c.parkingAisle, c.alley, c.circuit, c.motorway, c.motorwayLink]);
    this.shut = world.roads.flagMask('private', 'garage', 'tunnel', 'circuit', 'worldEdge'); this.lonely = this.shut | world.roads.flagMask('roundabout', 'bridge');
    this.privateSlot = world.classes.parkingKind.findIndex((k) => k.name === 'private'); this._a = {}; this._b = {}; this._n = {}; this._m = {};
  }

  *tiles(x, z, r) { const { world } = this; const a = world.tileAt(x - r, z - r, this._a); const b = world.tileAt(x + r, z + r, this._b); const [i0, i1, j0, j1] = [a.ix, b.ix, a.iz, b.iz]; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) yield world.getTile(i, j); }
  /** Is the map known here? */
  known(x, z) { const t = this.world.tileAt(x, z, this._a); return Boolean(this.world.getTile(t.ix, t.iz)); }

  /** Everything solid of the map in a square of 16 m and 5 m round it, gathered once: points, lines `ax az bx bz`, rings of houses. Null while a tile is missing. */
  cell(x, z) {
    const i = Math.floor(x / CELL); const j = Math.floor(z / CELL); const key = i * 8192 + j; const c = this.cells.get(key); if (c !== undefined) return c; const x0 = i * CELL - 5; const z0 = j * CELL - 5; const x1 = x0 + CELL + 10; const z1 = z0 + CELL + 10; const out = { points: [], lines: [], rings: [] };
    const near = (ax, az, bx, bz) => Math.max(ax, bx) > x0 && Math.min(ax, bx) < x1 && Math.max(az, bz) > z0 && Math.min(az, bz) < z1;
    for (const t of this.tiles(x, z, CELL + 5)) {
      if (!t) return null;
      for (const list of [t.trees, t.props]) for (let k = 0; k < list.count; k++) { const px = list.xz[2 * k]; const pz = list.xz[2 * k + 1]; if (px > x0 && px < x1 && pz > z0 && pz < z1) out.points.push(px, pz); }
      const { barriers: q, bld: b } = t; for (let k = 0; k < q.count; k++) for (let v = q.vertStart[k]; v < q.vertStart[k + 1] - 1; v++) if (near(q.xz[2 * v], q.xz[2 * v + 1], q.xz[2 * v + 2], q.xz[2 * v + 3])) out.lines.push(q.xz[2 * v], q.xz[2 * v + 1], q.xz[2 * v + 2], q.xz[2 * v + 3]);
      for (let k = 0; k < b.count; k++) { const s = b.vertStart[b.ringStart[k]]; const e = b.vertStart[b.ringStart[k] + 1]; let ax = Infinity; let az = Infinity; let bx = -Infinity; let bz = -Infinity; for (let v = s; v < e; v++) { const px = b.xz[2 * v]; const pz = b.xz[2 * v + 1]; if (px < ax) ax = px; if (px > bx) bx = px; if (pz < az) az = pz; if (pz > bz) bz = pz; } if (near(ax, az, bx, bz)) out.rings.push(b.xz.subarray(2 * s, 2 * e)); }
    }
    this.cells.set(key, out); return out;
  }

  /** Inside a house (a canopy is none), or nearer than `r` (4 m at most) to a wall, a tree, a post. */
  blocked(x, z, r) {
    const c = this.cell(x, z); if (!c) return true; const { points: p, lines: l } = c;
    for (let k = 0; k < p.length; k += 2) if (hyp(p[k] - x, p[k + 1] - z) < r + 0.3) return true; for (let k = 0; k < l.length; k += 4) if (lineDistance(x, z, l[k], l[k + 1], l[k + 2], l[k + 3]) < r + 0.15) return true;
    for (const q of c.rings) { let inside = false; const n = q.length / 2; for (let v = 0, w = n - 1; v < n; w = v++) { const ax = q[2 * v]; const az = q[2 * v + 1]; const bx = q[2 * w]; const bz = q[2 * w + 1]; if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside; if (lineDistance(x, z, ax, az, bx, bz) < r + 0.1) return true; } if (inside) return true; }
    return false;
  }
  /** Tiles have come or gone. */
  forget() { this.cells.clear(); }

  /** Public ground: a surface for people, and what serves it is a public path or street, not a drive or a private road. */
  open(x, z) {
    const { world } = this; const b = world.bounds; if (x < b.xMin + 20 || x > b.xMax - 20 || z < b.zMin + 20 || z > b.zMax - 20 || !this.known(x, z)) return false;
    if (this.never.has(world.surfaceAt(x, z)) || world.heightAt(x, z) < 0.6) return false;
    for (const t of this.tiles(x, z, 4)) if (t) { const { parking: p } = t; for (let k = 0; k < p.count; k++) if (p.kind[k] === this.privateSlot && hyp(p.xz[2 * k] - x, p.xz[2 * k + 1] - z) < 3.5) return false; }
    const path = world.paths?.nearestEdge(x, z, { maxDist: 9 }, this._n); const road = world.roads.nearestEdge(x, z, { maxDist: 16 }, this._m);
    const drive = road && (world.roads.edges.flags[road.edge] & this.shut || world.roads.edges.cls[road.edge] === world.ids.roadClass.driveway);
    if (path && path.dist < 6) return !(drive && road.dist < path.dist);
    return Boolean(road) && !drive;
  }
  /** May somebody stand there? On grass only beside a path: a public garden. */
  stand(x, z, r = 0.5) { const s = this.world.surfaceAt(x, z); return (this.feet.has(s) || (s === this.lawn && (this.world.paths?.nearestEdge(x, z, { maxDist: 9 }, this._n)?.dist ?? 9) < 6)) && this.open(x, z) && !this.blocked(x, z, r); }
  /** Can one walk there from the path or street that serves it, without climbing over a wall? */
  reached(x, z) {
    const { world } = this; const e = world.paths?.nearestEdge(x, z, { maxDist: 14 }, this._n) ?? null; const r = e ? null : world.roads.nearestEdge(x, z, { maxDist: 16 }, this._m); const p = e ? world.paths.pointAlong(e.edge, e.s) : r ? world.roads.pointAlong(r.edge, r.s) : null; if (!p) return false;
    const l = hyp(p[0] - x, p[1] - z); const n = Math.ceil(l / 0.4); for (let i = 1; i < n; i++) if (this.blocked(x + ((p[0] - x) * i) / n, z + ((p[1] - z) * i) / n, 0.05)) return false; return true;
  }
  /** A strip for vehicles: `long` metres ahead and behind together, `wide` across. */
  strip(p, long, wide) { for (let a = -long / 2; a <= long / 2 + 0.01; a += 1.5) for (const w of [-wide / 2, 0, wide / 2]) { const q = offset(p, w, a); const s = this.world.surfaceAt(q.x, q.z); if ((!this.feet.has(s) && !this.road.has(s)) || this.world.heightAt(q.x, q.z) < 0.6 || this.blocked(q.x, q.z, 0.35)) return false; } return this.open(p.x, p.z); }
  /** The nearest place to stand to a wish, off the carriageway, or null. */
  near(x, z, o) { const g = this.nearest(x, z, o); let q = g.next(); while (!q.done) q = g.next(); return q.value; }
  /** The same as a job: it rests after each ring. */
  *nearest(x, z, { r = 0.5, reach = 4, taken = [] } = {}) {
    for (let d = 0; d <= reach; d += 0.7) for (let k = 0; k < (d ? 10 : 1); k++) { if (k === 5) yield; const u = (k * TAU) / 10; const px = x + Math.sin(u) * d; const pz = z - Math.cos(u) * d; if (taken.every((t) => hyp(t.x - px, t.z - pz) > 0.9) && this.stand(px, pz, r)) return { x: px, z: pz }; }
    return null;
  }
}

/** The right-hand lane of an edge at `s`: `{ x, y, z, heading, edge, s, dir }`. */
export function laneSpot(world, edge, s, dir) {
  const { roads } = world; const de = 2 * edge + dir; const k = roads.laneCount(de) - 1; const p = roads.lanePoint(de, k, s);
  return { x: p[0], z: p[1], y: roads.heightAlong(edge, s, roads.laneOffset(de, k)), heading: p[2], edge, s, dir };
}

/** Does the street run straight for so many metres before and behind, away from junctions? */
function straight(world, edge, s, dir, metres) {
  const { roads } = world; const L = roads.edges.length[edge]; if (s - metres / 2 < 7 || s + metres / 2 > L - 7) return false;
  const a = roads.pointAlong(edge, s - metres / 2); const b = roads.pointAlong(edge, s + metres / 2); const m = roads.pointAlong(edge, s);
  return lineDistance(m[0], m[1], a[0], a[1], b[0], b[1]) < 0.5 && Math.abs(wrap(a[2] - b[2])) < 0.09;
}

const shuffled = (list, rng) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
const NOON = { kinds: ['pavement', 'promenade', 'plaza', 'path'] };

/** Candidates of a rule, in a seeded order. `me`: `{ x, z, heading, speed }`. */
export function* candidates(ground, rule, me, rng) {
  const { world } = ground; const { roads } = world; const { from = 40, to = 120 } = rule;
  // Someone who drives gets there soon: farther off, and in the direction he goes.
  const lead = Math.min(80, Math.abs(me.speed ?? 0) * 4); const cx = me.x + Math.sin(me.heading) * lead; const cz = me.z - Math.cos(me.heading) * lead;
  const far = (x, z) => { const d = hyp(x - me.x, z - me.z); return d >= from + lead * 0.4 && hyp(x - cx, z - cz) <= to; };
  if (rule.on === 'anchors') {
    for (const id of shuffled([...rule.ids], rng)) { const a = world.anchor(id); if (a && far(a.x, a.z)) yield { x: a.x, y: a.y, z: a.z, heading: a.heading, anchor: id }; }
    return;
  }
  if (rule.on === 'path') {
    const { paths } = world; if (!paths) return; const kinds = new Set((rule.kinds ?? NOON.kinds).map((k) => world.ids.pathKind[k])); const list = shuffled(paths.edgesNear(cx, cz, to).filter((e) => kinds.has(paths.edges.kind[e]) && paths.edges.length[e] > 8), rng); const p = [0, 0, 0];
    for (const e of list) { const L = paths.edges.length[e]; paths.pointAlong(e, L * (0.25 + 0.5 * rng.next()), p); if (far(p[0], p[1])) yield { x: p[0], z: p[1], y: world.heightAt(p[0], p[1]), heading: p[2], edge: e }; }
    return;
  }
  const c = world.ids.roadClass; const classes = new Set((rule.classes ?? ['primary', 'secondary', 'tertiary', 'unclassified', 'residential']).map((k) => c[k]));
  const list = shuffled(roads.edgesNear(cx, cz, to).filter((e) => classes.has(roads.edges.cls[e]) && !(roads.edges.flags[e] & ground.lonely) && roads.isConnected(e) && !/particular/i.test(roads.names?.[roads.edges.name?.[e]] ?? '') && (!rule.name || rule.name === roads.names?.[roads.edges.name[e]])), rng);
  if (rule.prefer) { const mine = (e) => (roads.names?.[roads.edges.name?.[e]] === rule.prefer ? 0 : 1); list.sort((p, q) => mine(p) - mine(q)); }
  for (const e of list) for (const dir of rng.next() < 0.5 ? [0, 1] : [1, 0]) {
    if (!roads.isPermitted(2 * e + dir)) continue; const L = roads.edges.length[e]; const s = rule.straight ? L / 2 + (rng.next() - 0.5) * Math.max(0, L - rule.straight - 14) : 6 + rng.next() * Math.max(0, L - 12);
    if (L < 14 || (rule.straight && !straight(world, e, s, dir, rule.straight))) continue;
    const q = laneSpot(world, e, s, dir); if (!far(q.x, q.z)) continue;
    if (rule.on === 'behind') { const ahead = (q.x - me.x) * Math.sin(me.heading) - (q.z - me.z) * Math.cos(me.heading); if (ahead > -10) continue; }
    if (rule.on === 'behind' || rule.on === 'through') { const way = roads.route({ edge: e, s, dir: dir ? -1 : 1 }, { x: me.x, z: me.z }); if (!way || way.length > (rule.on === 'through' ? 1.8 * hyp(q.x - me.x, q.z - me.z) + 40 : to * 3)) continue; }
    yield q;
  }
}

/** Off the carriageway, on the right of a place in a lane: how far to the side one has to go. */
export function kerbside(ground, place, ahead) {
  for (let r = 1.6; r < 7; r += 0.4) { const q = offset(place, r, ahead); const s = ground.world.surfaceAt(q.x, q.z); if (s !== ground.asphalt && ground.stand(q.x, q.z, 0.45)) return q; }
  return null;
}

/**
 * Everybody and everything of a happening round a place, or null when somebody finds no room or could be seen.
 * @param {(x, y, z, size) => boolean} hidden asked for each of them @param {{ people: string[], cars: string[] }} who the roles that take part
 */
export function* arrange(ground, def, place, hidden, who) {
  const { world } = ground; const lane = def.place.on === 'lane'; const plan = { place, people: {}, cars: {} }; const taken = [];
  for (const [r, a, size = 0.9] of def.place.spread ?? []) { const q = offset(place, r, a); if (!hidden(q.x, lane ? place.y : world.heightAt(q.x, q.z), q.z, size)) return null; }
  for (const role of who.cars) {
    const at = def.cars[role].at ?? [0, 0]; const q = offset(place, at[0], at[1], at[2] ?? 0); const y = lane || def.place.on === 'behind' || def.place.on === 'through' ? place.y : world.heightAt(q.x, q.z);
    if (!hidden(q.x, y, q.z, 2.6)) return null; if (at[1] && (!ground.road.has(world.surfaceAt(q.x, q.z)) || ground.blocked(q.x, q.z, 0.9))) return null;
    plan.cars[role] = { ...q, y }; taken.push(q);
  }
  for (const role of who.people) {
    yield; const { at } = def.people[role]; let q;
    if (at === 'in') { plan.people[role] = { in: Object.keys(plan.cars)[0] }; continue; }
    const wish = offset(place, at[0], at[1], at[2] ?? 0);
    if (lane && at[3] !== 'road') q = kerbside(ground, place, at[1]); else if (at[3] === 'road') q = wish; else q = yield* ground.nearest(wish.x, wish.z, { taken });
    if (!q) return null; q = { x: q.x, z: q.z, y: world.heightAt(q.x, q.z), heading: wish.heading }; if (!hidden(q.x, q.y, q.z, 0.6)) return null;
    plan.people[role] = q; taken.push(q);
  }
  return plan;
}

/** A plan for one happening, or null after `tries` candidates. @returns {Generator<void, object|null>} */
export function* find(ground, def, me, rng, hidden, who, tries = 28) {
  const rule = def.place; let n = 0; ground.forget();
  for (const place of candidates(ground, rule, me, rng)) {
    if (n++ >= tries) return null; yield;
    if (rule.on === 'anchors' && rule.long) {
      let good = null; for (let r = 0; r <= 12 && !good; r += 4) { for (let k = 0; k < 12 && !good; k++) { yield; const q = { ...place, ...offset(place, Math.sin(k) * r, Math.cos(k) * r), heading: place.heading + (k * TAU) / 12 }; if (ground.strip(q, rule.long, rule.wide ?? 2.4)) good = q; } yield; }
      if (!good || !ground.reached(good.x, good.z)) continue; Object.assign(place, good);
    } else if (rule.on === 'path' || rule.on === 'anchors') { const q = yield* ground.nearest(place.x, place.z, { r: rule.room ?? 1, reach: rule.on === 'anchors' ? 14 : 5 }); if (!q || !ground.reached(q.x, q.z)) continue; Object.assign(place, q); }
    yield; const plan = yield* arrange(ground, def, place, hidden, who); if (plan) return plan;
  }
  return null;
}

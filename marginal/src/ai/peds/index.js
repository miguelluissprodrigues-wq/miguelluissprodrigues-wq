/**
 * Pedestrians (DESIGN 6, id `peds`): the people of the town on the pedestrian graph.
 *
 * Public API: `list`, `nearest`, `onCrossing`, `waitingAt`, `density`, `clearArea`, `spawnScripted`, `alarm`, `threaten`,
 * `knockDown`, `stats`. Full description: `docs/systems/peds.md`.
 * Events emitted: `ped:knockdown`, `ped:flee`, `vehicle:impact` (people), `crime` (hit and run; with `witnessed: true` after a call).
 * Events consumed: `game:ready`, `game:teleport`, `tile:enter`, `tile:exit`, `quality:change`, `crime`, `vehicle:wrecked`, `vehicle:impact`,
 * `contact:start` of physics.
 * Hooks: `fixedUpdate` (all movement), `update` (poses). Knobs per tier: `tiers.js`; knob of the pace keeper: `peds.people`.
 */
import { hyp } from './pause.js';
import { rectDistance } from '../../world/stream.js';
import { PathNet } from './net.js';
import { PlaceField } from './places.js';
import { Crossings, quiet } from './crossings.js';
import { Near, vehicleGap } from './steer.js';
import { TileWalls, Walls, closeEdges } from './walls.js';
import { findSpots, forbiddenSurfaces } from './spots.js';
import { Party, Ped, headingTo } from './person.js';
import { Actor } from './scripted.js';
import { draw, groupSize, occupancy, presetWeights, spotPresets, targets, walkSpeed, walkers } from './population.js';
import { STRINGS } from './strings.js';
import { createThings } from './things.js';
import { tierOf } from './tiers.js';
import { registerDebug } from './debug.js';

export { TIERS, PHONE_TIERS } from './tiers.js';

const WALL_REACH = 60;                              // walls are known this much further than people live (m)
const HIT = 2; const DRIVE_BY = 3; const BRUSH = 6;                  // m/s
const LOUD = new Set(['gunfire', 'shot', 'shooting', 'explosion']);
const PERSON = 75;                                  // kg

export default function create(ctx) {
  const { world, events, scheduler } = ctx;
  let level = 0; let tier = tierOf(ctx.config);
  const list = []; const actors = new Set(); const offs = [];
  const tiles = new Map();                          // key → { tile, spots } once built
  const spotsOn = new Map();                        // path edge → spots
  let net = null; let field = null; let started = false; let filled = false; let disposed = false;
  let things = null; let debug = null; let releaseHold = null;
  let scale = 1; let serial = 0; let random = ctx.rng.stream('peds').next; const closedAreas = [];
  let incidents = []; const wedged = new Set();
  /** Middle of the populated circle: the player, at speed up to 55 m ahead of him. */
  const here = { x: 0, z: 0, fx: NaN, fz: NaN, vx: 0, vz: 0 };

  // ------------------------------------------------------------ what people know of the world
  const raise = Float32Array.from({ length: 256 }, (_, i) => world.classes.surface[i]?.raise || 0);
  const forbidden = forbiddenSurfaces(world);
  const sim = {
    ctx, world, physics: null, characters: null, net: null, walls: new Walls(world), field: null, near: new Near(), vehicles: [], player: null,
    crossings: new Crossings(world, () => ctx.systems.traffic), count: 0, ids: 0, thinkEvery: tier.think, stats: { stuck: 0, spawned: 0, removed: 0, knocked: 0, fled: 0, ms: 0 },
    random: () => random(),
    raiseAt: (x, z) => raise[world.surfaceAt(x, z)],
    inside(x, z) { const b = world.bounds; return x > b.xMin + 1 && x < b.xMax - 1 && z > b.zMin + 1 && z < b.zMax - 1; },
    ui: () => ctx.systems.ui,
    /** Height of a deck under somebody at (x, y, z), or NaN on the ground. */
    deckAt(x, y, z) { const g = world.heightAt(x, z) + raise[world.surfaceAt(x, z)]; return y - g > 0.4 ? y : NaN; },
    mayCross(p, c, de) {
      const length = net.length(de); 
      if (c < 0) {
        // After a while a smaller gap will do, never one that a vehicle closes before they are over the middle; whoever runs for his life looks at the nearest only.
        net.point(de, length / 2, 0, mid); const over = Math.min(4, length / 1.3);
        return p.fear ? quiet(mid[0], mid[1], 1.2, sim.vehicles, 3) : p.waited > 12 ? quiet(mid[0], mid[1], Math.max(1.6, over * 0.7), sim.vehicles, 3.5) : quiet(mid[0], mid[1], over, sim.vehicles);
      }
      return sim.crossings.clear(c, length / Math.max(1.25, p.fear ? p.flight : p.pace), sim.vehicles, p.waited, !!p.fear);
    },
    nowhereToStand(p) { return Number.isNaN(p.deckY) && (forbidden[world.surfaceAt(p.x, p.z)] === 1 || p.onto); },
    sees, local, seat, unseat, drop: remove, shout,
    giveRod: (p) => things.giveRod(p), takeRod: (p) => things.takeRod(p),
    spotFreed() { things.dirty = true; },
    actorResumed() {}, released(a) { actors.delete(a); },
    /** Somebody got wedged on this path: the second time nobody chooses it any more. */
    blocked(e) { if (wedged.has(e)) net.closed[e] = 1; else wedged.add(e); },
    /** With places empty that should be taken, people stay on. */
    staysOn: () => have.stay < goal().spot && random() < 0.8,
    passing, enterSpot, dip, fled, knocked, reported,
  };

  /** Free line between somebody's eyes and a point? */
  const ray = { o: { x: 0, y: 0, z: 0 }, d: { x: 0, y: 0, z: 0 }, opts: { exclude: null, out: {} } };
  function sees(p, x, y, z, target = null) {
    const { physics } = sim; const { o, d, opts } = ray; o.x = p.x; o.y = p.y + p.height - 0.15; o.z = p.z; d.x = x - o.x; d.y = y - o.y; d.z = z - o.z;
    const l = Math.hypot(d.x, d.y, d.z); if (l < 0.5) return true; opts.exclude = p.body; const { GROUPS } = physics;
    const hit = physics.raycast(o, d, l - 0.3, GROUPS.TERRAIN | GROUPS.STATIC | GROUPS.VEHICLE, opts); opts.exclude = null;
    return !hit || (target && hit.collider.parent?.()?.handle === target.handle);
  }
  /** A point of the vehicle's frame on the ground, and its heading. */
  function local(v, x, z) {
    const t = v.body.translation(); const f = v.forward; const l = hyp(f.x, f.z) || 1; const fx = f.x / l; const fz = f.z / l;
    return { x: t.x - fz * x - fx * z, z: t.z + fx * x - fz * z, h: headingTo(fx, fz) };
  }
  function seat(p, v, i) {
    p.group?.leave(p); p.group = null; p.freeSpot(); p.vehicle = v; p.seat = i; p.state = 'ride'; p.speed = 0; p.turn = 0; const s = v.seats[i]; const c = p.character; p.dropBody();
    if (v.object3D) v.object3D.add(c.object3D); c.object3D.position.set(s.x, s.y, s.z); c.object3D.rotation.set(0, 0, 0);
    const cockpit = i === 0 && things.cockpitOf ? things.cockpitOf(v.type) : null;
    if (cockpit) c.play('drive', { fade: 0, floor: cockpit.floor, wheel: cockpit.wheel }); else c.play('sit', { fade: 0, floor: 0.33 });
    v.setOccupant?.(i, p);
  }
  function unseat(p, side) {
    const v = p.vehicle; const s = v.seats[p.seat]; const c = p.character; if (v.alive) v.setOccupant?.(p.seat, null);
    const at = v.alive ? local(v, s.x + side, s.z) : { x: p.x, z: p.z, h: p.h };
    if (sim.characters.root) sim.characters.root.add(c.object3D); else ctx.scene.add(c.object3D);
    p.vehicle = null; p.seat = -1; p.x = p.px = at.x; p.z = p.pz = at.z; p.h = p.ph = p.aim = at.h; p.deckY = sim.deckAt(at.x, sim.physics.groundAt(at.x, at.z), at.z); p.settleHeight(); p.state = 'stay'; p.until = Infinity; p.draw(1);
  }

  // ------------------------------------------------------------ tiles: walls and places to stay
  const wanted = (tile) => { const f = ctx.stream.focus; return rectDistance(f.x, f.z, tile.x0, tile.z0, tile.x1, tile.z1) < tier.radius + WALL_REACH; };
  function build(tile) {
    if (!started || tiles.has(tile.key) || !wanted(tile)) return;
    const entry = { tile, spots: null }; tiles.set(tile.key, entry);
    scheduler.add(function* () {
      const walls = new TileWalls(tile); yield* walls.build(world); sim.walls.add(walls); if (field.learn(tile)) contexts.clear(); yield;
      yield* closeEdges(net, sim.walls, tile);
      const spots = yield* findSpots({ world, net, walls: sim.walls, field, rng: ctx.rng }, tile);
      entry.spots = spots; for (const s of spots) { const a = spotsOn.get(s.edge); if (a) a.push(s); else spotsOn.set(s.edge, [s]); }
      scan.valid = false;
    }, { priority: 2, tile, label: 'peds.tile' }).catch(() => {});
  }
  function release(tile) {
    const entry = tiles.get(tile.key); if (!entry || entry.tile !== tile) return; tiles.delete(tile.key); sim.walls.remove(tile);
    if (entry.spots) for (const s of entry.spots) {
      for (const p of s.who) if (p) remove(p);
      const a = spotsOn.get(s.edge); const i = a.indexOf(s); a.splice(i, 1); if (!a.length) spotsOn.delete(s.edge);
    }
    scan.valid = false;
  }

  // ------------------------------------------------------------ how many, and where
  const contexts = new Map();                       // edge → context, while its tile's walls are known
  const mid = [0, 0, 0];
  function contextOf(e) {
    let c = contexts.get(e); if (c) return c;
    world.paths.pointAlong(e, world.paths.edges.length[e] / 2, mid); c = field.contextAt(mid[0], mid[1], world.paths.edges.kind[e]);
    if (sim.walls.known(mid[0], mid[1])) contexts.set(e, c); return c;
  }
  /** The look around: edges and free places with their weights, taken in slices of `SLICE` edges, then a tile, a tick. */
  const scan = { valid: false, at: 0, x: 0, z: 0, hour: -1, kind: '', edges: [], next: null, now: null };
  const SLICE = 96; const FIRST = 10;                 // an edge whose context is not known yet counts for ten
  const fresh = () => ({ edges: [], weights: [], spots: [], sw: [], walk: 0, stay: 0, fair: { walk: 0, spot: 0 }, reach: 0, x: 0, z: 0, tiles: null, t: 0 }); scan.now = fresh();
  function look(all = false) {
    const f = here; const hour = ctx.time.clock ?? 12; const w = ctx.env?.weather;
    if (!scan.next) {
      const rain = Math.round((w?.rain || 0) * 5); const kind = (w?.kind || 'clear') + rain;
      if (scan.valid && hyp(f.x - scan.x, f.z - scan.z) < 18 && Math.abs(hour - scan.hour) < 0.2 && kind === scan.kind) return;
      for (const t of ctx.stream.active.values()) build(t);
      scan.valid = true; scan.x = f.x; scan.z = f.z; scan.hour = hour; scan.kind = kind; scan.at = 0;
      world.paths.edgesNear(f.x, f.z, tier.radius, scan.edges); scan.next = fresh(); scan.next.x = f.x; scan.next.z = f.z;
      if (!all) return;
    }
    const n = scan.next; const { edges } = world.paths; let left = all ? Infinity : SLICE; const reading = scan.at < scan.edges.length;
    for (; scan.at < scan.edges.length && left > 0; scan.at++) {
      const e = scan.edges[scan.at]; left--; if (!net.usable(e) || net.inRoad(2 * e)) continue; if (!contexts.has(e)) left -= FIRST;
      const c = contextOf(e); const l = edges.length[e] / 100; const m = l * walkers(c, hour, w); n.fair.walk += l * walkers(c, hour, null); if (!(m > 0)) continue;
      const v = edges.vertStart[e]; const d = hyp(edges.xz[2 * v] - n.x, edges.xz[2 * v + 1] - n.z);
      n.walk += m; n.edges.push(e); n.weights.push(m, d);
    }
    if (!all && reading) return; n.tiles ||= [...tiles.values()];
    for (; n.t < n.tiles.length; n.t++) if (n.tiles[n.t].spots) for (const s of n.tiles[n.t].spots) {
      const d = hyp(s.x - n.x, s.z - n.z); if (d > tier.radius) continue;
      const people = s.kind === 'table' || s.kind === 'chat' ? s.slots.length : s.kind === 'bench' || s.kind === 'towel' ? 1.5 : 1;
      const q = occupancy(s.kind, hour, w); n.fair.spot += people * occupancy(s.kind, hour, null); if (!(q > 0)) continue;
      n.stay += q * people; n.spots.push(s); n.sw.push(q * people, d);
    } else if (!all) { n.t++; return; }
    gather(n); scan.now = n; scan.next = null;
  }
  /**
   * Weights by distance. Where the table asks for more people than there may be, they live nearer to the player instead of thinly all over: the circle shrinks
   * until it asks for what there is, and its middle fills first.
   */
  function gather(n) {
    const { cap, radius, hidden } = tier; const over = (n.fair.walk + n.fair.spot) * scale / Math.max(1, cap);
    n.reach = over > CROWD ? Math.max(hidden - 25, radius * Math.sqrt(CROWD / over)) : radius; const near = over > 1 ? n.reach * 0.3 : Infinity;
    for (const list of [n.weights, n.sw]) {
      let k = 0; for (let i = 0; i < list.length; i += 2) { const d = list[i + 1]; const q = d / near; list[k++] = d > n.reach + 15 ? 0 : list[i] / (1 + q * q); } list.length = k;
    }
  }
  const CROWD = 1.5;
  const pick = (weights) => { let sum = 0; for (const w of weights) sum += w; let r = random() * sum; for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0) return i; } return weights.length - 1; };

  // ------------------------------------------------------------ out of sight
  const eye = { o: { x: 0, y: 0, z: 0 }, d: { x: 0, y: 0, z: 0 }, opts: { out: {} } };
  /** Can the camera see somebody who stands there? */
  function visible(x, y, z) {
    const c = ctx.camera; const q = c.quaternion; const dx = x - c.position.x; const dy = y + 1 - c.position.y; const dz = z - c.position.z; const l = Math.hypot(dx, dy, dz);
    if (l > 260 || !q) return false; if (l < 4) return true;
    const f = things.forward(c); const cos = (dx * f.x + dy * f.y + dz * f.z) / l; const half = Math.atan(Math.tan((c.fov || 60) * Math.PI / 360) * hyp(1, c.aspect || 1.78));
    if (cos < Math.cos(Math.min(3, half + 0.08 + 2 / l))) return false;
    const { physics } = sim; const { o, d, opts } = eye; o.x = c.position.x; o.y = c.position.y; o.z = c.position.z;
    for (const up of [1.7, 1.15, 0.6]) { d.x = dx; d.y = y + up - o.y; d.z = dz; if (!physics.raycast(o, d, l - 0.5, physics.GROUPS.TERRAIN | physics.GROUPS.STATIC, opts)) return true; }
    return false;
  }
  /** May somebody appear there? 0 no, 1 at once, 2 dissolving. `first`: 0 in play, 1 behind the loading screen, 2 the town fills up late. */
  function entrance(x, y, z, first) {
    const c = ctx.camera.position; const l = hyp(x - c.x, z - c.z);
    for (const a of closedAreas) if (hyp(x - a.x, z - a.z) < a.r) return 0;
    if (sim.player && hyp(sim.player.x - x, sim.player.z - z) < 3) return 0;
    for (const v of sim.vehicles) if (vehicleGap(v, x, z) < 0.6 && !(Math.abs(v.y - y) >= 3)) return 0;
    if (first === 1) return l > 3 ? 1 : 0;
    if (first === 2) return l < 9 ? 0 : visible(x, y, z) ? 2 : 1;
    if (l < 14) return 0; if (!visible(x, y, z)) return 1; return l > tier.hidden ? 2 : 0;
  }

  // ------------------------------------------------------------ coming and going
  /** One of the few faces of a preset, if possible one that nobody near wears. */
  function faceFor(preset) {
    let s = 0;
    for (let k = 0; k < 5; k++) { s = Math.floor(random() * tier.faces); let worn = false; for (const p of list) if (p.seed === s && p.preset === preset) { worn = true; break; } if (!worn) break; }
    return s;
  }
  function person(preset, context, at) {
    const wet = (ctx.env?.weather?.rain || 0) > 0.15 && preset !== 'beach' && preset !== 'waiter' && random() < 0.7;
    const p = new Ped(sim, { preset, context, seed: faceFor(preset), outfit: wet ? 'rain' : null, ...at }); list.push(p); sim.stats.spawned++;
    return p;
  }
  const likesOf = (context) => {
    const k = net.K; const l = new Float32Array(16).fill(1); l[k.path] = 0.8; l[k.steps] = 0.7;
    if (context === 'promenade' || context === 'coast') { l[k.promenade] = 6; l[k.path] = 1.6; l[k.pavement] = 0.35; }
    if (context === 'centre' || context === 'station') { l[k.plaza] = 1.8; l[k.path] = 0.4; }
    if (context === 'beach') l[k.beach] = 3;
    if (context === 'park') l[k.path] = 2.5;
    return l;
  };
  function spawnWalkers(first) {
    const n = scan.now; if (!n.edges.length) return 0;
    const e = n.edges[pick(n.weights)]; const L = world.paths.edges.length[e]; const de = 2 * e + (random() < 0.5 ? 1 : 0); const d = L * random();
    net.point(de, d, 0, mid); const x = mid[0]; const z = mid[1]; if (hyp(x - here.x, z - here.z) > n.reach || !sim.walls.known(x, z)) return 0;
    if (forbidden[world.surfaceAt(x, z)] && !net.onDeck(de)) return 0;            // never first seen in a street
    const y = net.onDeck(de) ? net.deckHeight(de, d) : world.heightAt(x, z); const how = entrance(x, y, z, first); if (!how) return 0;
    if (Number.isFinite(y) && y < 0) return 0;
    const hour = ctx.time.clock ?? 12; const w = ctx.env?.weather; const context = contextOf(e);
    const preset = draw(presetWeights(context, hour, w), random()) || 'casual'; const size = groupSize(context, preset, hour, random());
    const party = new Party(sim, [de], { likes: likesOf(context) }); party.speed = walkSpeed(preset, context, random(), w?.rain || 0);
    if (preset === 'business' && field.stations.length && random() < 0.7) {
      // Commuters walk to the station in the morning and away from it later.
      let best = null; let bd = 700; for (const s of field.stations) { const q = hyp(s.x - x, s.z - z); if (q < bd) { bd = q; best = s; } }
      if (best && bd > 60) { if (hour < 13) party.to = best; else party.from = best; }
    }
    const half = Math.max(0, net.halfWidth(de) - 0.35); const wide = half >= 0.5;
    const middle = size > 1 && wide ? Math.min(half - 0.36, 0.15 + random() * half * 0.6) : 0.08 + random() * 0.8 * half;
    for (let i = 0; i < size; i++) {
      const row = wide ? Math.floor(i / 2) * 1.05 : i * 0.95; const lane = size > 1 && wide ? middle + (i % 2 ? 0.36 : -0.36) : middle;
      const p = person(i && draw(presetWeights(context, hour, w), random()) !== null && preset !== 'jogger' ? companion(preset) : preset, context, { x, z });
      p.put(party, 0, Math.max(0, d - row), lane, row); if (how === 2) dissolveIn(p);
    }
    return size;
  }
  /** Who goes with somebody: people of a kind, but not all dressed alike. */
  const companion = (preset) => (preset === 'oldMan' ? 'oldLady' : preset === 'oldLady' ? 'oldMan' : preset === 'evening' && random() < 0.5 ? 'casual' : preset);
  function dissolveIn(p) { p.character.fadeOut?.(0.001); p.character.fadeIn?.(1.2); }
  function spawnStaying(first) {
    const n = scan.now; if (!n.spots.length) return 0; const k = pick(n.sw); const s = n.spots[k];
    if (s.who.some(Boolean) || !tiles.has(s.tile.key)) return 0;
    const y = Number.isNaN(s.slots[0].y) ? world.heightAt(s.x, s.z) : s.slots[0].y; const how = entrance(s.x, y, s.z, first); if (!how) return 0;
    const hour = ctx.time.clock ?? 12; const w = ctx.env?.weather; const weights = spotPresets(s.kind, s.context, hour, w); const preset = draw(weights, random()) || 'casual';
    let size = s.slots.length; if (s.kind === 'bench' || s.kind === 'shop' || s.kind === 'towel') size = Math.min(size, random() < 0.5 ? 2 : 1); else if (s.kind === 'table') size = 2 + Math.floor(random() * 3); else if (s.kind === 'bus' || s.kind === 'view') size = 1 + Math.floor(random() * s.slots.length);
    const seconds = (s.kind === 'towel' ? 60 : s.kind === 'fish' || s.kind === 'table' ? 180 : 30) + random() * 120; const e = s.edge; const dir = random() < 0.5 ? 1 : 0; const L = world.paths.edges.length[e];
    const party = new Party(sim, [2 * e + dir], { likes: likesOf(s.context) }); party.speed = walkSpeed(preset, s.context, random(), w?.rain || 0);
    for (let i = 0; i < size; i++) {
      const p = person(i ? companion(draw(weights, random()) || preset) : preset, s.context, { x: s.x, z: s.z });
      party.join(p); p.d = dir ? L - s.s : s.s; p.pace = party.speed; p.lane = size > 1 ? 0.15 + (i % 2 ? 0.36 : -0.36) : 0.2 + 0.2 * random(); p.row = Math.floor(i / 2) * 1.05;
      p.take(s, i, seconds, true); if (how === 2) dissolveIn(p);
    }
    things.dirty = true; return size;
  }
  function remove(p) {
    const i = list.indexOf(p); if (i < 0) return; list[i] = list[list.length - 1]; list.pop(); if (p.actor) { actors.delete(p.actor); p.actor.finish(false); }
    if (p.vehicle?.alive) p.vehicle.setOccupant?.(p.seat, null);
    p.dispose(); sim.stats.removed++; things.dirty = true;
  }

  const have = { walk: 0, stay: 0, total: 0 };
  function census() { have.walk = have.stay = 0; for (const p of list) if (!p.scripted && p.state !== 'down') { if (p.spot) have.stay++; else have.walk++; } have.total = have.walk + have.stay; }
  const aim = { of: null, cap: 0, scale: 0, is: null };
  function goal() {
    const few = ctx.era?.number('peds.density') ?? 1; const [cap, much] = [Math.round(tier.cap * few), scale * few];      // the year that is played
    if (aim.of !== scan.now || aim.cap !== cap || aim.scale !== much) { aim.of = scan.now; aim.cap = cap; aim.scale = much; aim.is = targets(scan.now.walk, scan.now.stay, cap, much, undefined, scan.now.fair); } return aim.is;
  }
  /** Bring the number of people to what the place asks for. */
  function populate(first, tries) {
    const g = goal(); census(); if (rest > 0) { rest--; return; }
    for (let k = 0; k < tries && have.total < g.walk + g.spot; k++) {
      const stay = g.spot - have.stay > g.walk - have.walk; let n = 0;
      if (stay && have.stay < g.spot) { n = spawnStaying(first); have.stay += n; } else if (have.walk < g.walk) { n = spawnWalkers(first); have.walk += n; } else break;
      have.total += n; if (!n && !first) rest = 3;
    }
  }
  let rest = 0; let sweep = 0;
  /** Take away who is too far, no longer wanted, or too many; a few looks a tick. */
  function thin() {
    if (!list.length) return; const c = ctx.camera.position; const f = here; const g = goal();
    for (let k = 0; k < 3; k++) {
      sweep = (sweep + 1) % list.length; const p = list[sweep]; if (p.scripted) continue;
      const far = hyp(p.x - f.x, p.z - f.z); const l = hyp(p.x - c.x, p.z - c.z);
      if (p.fading && p.age > p.goneAt) { remove(p); return; }
      if (p.fading) continue;
      const over = far > (scan.now.reach || tier.radius) + 25; const many = !filled || p.fear || p.stays || l < 25 ? false : p.spot ? have.stay > g.spot * 1.12 + Math.min(3, g.spot) : have.walk > g.walk * 1.12 + Math.min(3, g.walk);
      const dead = p.stays && p.state === 'down'; const late = dead ? p.t > 15 || l > 60 : p.gone;
      if (!over && !late && !many) continue;
      const hidden = l > 12 && !visible(p.x, p.y, p.z);
      if (hidden) { if (p.spot) have.stay--; else have.walk--; have.total--; remove(p); return; }
      if (over || (late && l > 45)) { p.fading = true; p.goneAt = p.age + 1.1; p.character.fadeOut?.(1); } else if (many && p.spot && p.until > p.t + 20 && p.state === 'stay') p.until = p.t + 5 + 15 * random();
    }
  }
  /** Everybody new: at the start and after a jump. `late`: the player is looking already. */
  function fill(late = false) {
    if (!net?.ready || !started) return; for (const p of [...list]) if (!p.scripted) remove(p);
    for (const t of ctx.stream.active.values()) build(t);
    let missing = false; for (const t of ctx.stream.active.values()) if (wanted(t) && !tiles.get(t.key)?.spots) missing = true;
    focus(0); scan.next = null; scan.valid = false; look(true); if (missing) scan.valid = false;
    refreshVehicles(); things.dirty = true; rest = 0; if (late) arriving = ARRIVE; else populate(1, 600); filled = true; refill = missing;
  }
  const ARRIVE = 300;                                 // ticks in which people may dissolve in before the player's eyes
  let refill = false; let arriving = 0;
  function focus(h) {
    const f = ctx.stream.focus; const dx = f.x - here.fx; const dz = f.z - here.fz;
    if (!(h > 0) || !(dx * dx + dz * dz < 100)) here.vx = here.vz = 0; else { here.vx += (dx / h - here.vx) * 0.04; here.vz += (dz / h - here.vz) * 0.04; }
    here.fx = f.x; here.fz = f.z; const v = hyp(here.vx, here.vz); const k = v > 4 ? Math.min(1.8, 55 / v) : 0; here.x = f.x + here.vx * k; here.z = f.z + here.vz * k;
  }

  // ------------------------------------------------------------ on the way: a stop at a bench or a shop
  function passing(p, de) {
    const g = p.group; if (p.scripted || p.fear || p.visit || p !== g.members[0] || g.members.length > 2 || p.preset === 'jogger' || p.limp > 0) return;
    const spots = spotsOn.get(de >> 1); if (!spots || random() > 0.4) return; const t = goal(); if (have.stay >= t.spot) return;
    const s = spots[Math.floor(random() * spots.length)]; if (s.kind === 'towel' || s.kind === 'shallow' || s.kind === 'serve' || s.kind === 'fish' || s.kind === 'table') return;
    if (s.who.some(Boolean) || s.slots.length < g.members.length || !(occupancy(s.kind, ctx.time.clock ?? 12, ctx.env?.weather) > 0) || (s.kind === 'chat' && g.members.length < 2) || hyp(s.x - p.x, s.z - p.z) > 60) return;
    const L = net.length(de); if ((de & 1 ? L - s.s : s.s) < p.d + 1) return;
    for (const m of g.members) m.visit = s;
  }
  function enterSpot(p) {
    const s = p.visit; p.visit = null; const k = s.who.findIndex((w, i) => !w && s.slots[i]); const mine = s.who.some((w) => w && w.group === p.group);
    if (k < 0 || (!mine && s.who.some(Boolean)) || !sim.walls.free(p.x, p.z, s.slots[k].front.x, s.slots[k].front.z)) return;
    p.take(s, k, (s.kind === 'shop' ? 8 : 20) + 50 * random()); have.stay++; have.walk--;
  }
  /** Somebody on a towel goes to the water and comes back. */
  function dip(p) {
    const home = p.spot; const slot = p.slot; let best = null; let bd = 80;
    for (const t of tiles.values()) if (t.spots) for (const s of t.spots) if (s.kind === 'shallow' && !s.who[0]) { const d = hyp(s.x - p.x, s.z - p.z) * (0.7 + 0.6 * random()); if (d < bd && sim.walls.free(p.x, p.z, s.x, s.z)) { bd = d; best = s; } }
    if (!best) return false;
    best.who[0] = p;                                    // both places are theirs meanwhile
    const back = () => { if (best.who[0] === p) best.who[0] = null; p.dipping = null; if (home.who[slot] !== p) { p.leaveSpot(); return; } p.take(home, slot, 60 + 100 * random()); };
    p.standUp(() => p.go(best.x, best.z, () => { p.state = 'stay'; p.t = 0; p.nextAct = 1e9; p.until = 14 + 25 * random(); p.aim = best.slots[0].heading; p.after = back; }, { near: 0.5, fail: back }));
    p.dipping = best; return true;
  }

  // ------------------------------------------------------------ vehicles and the player
  const pool = []; const since = new WeakMap();        // vehicle → step in which it was first seen
  function refreshVehicles() {
    const all = ctx.systems.vehicles?.list; sim.vehicles.length = 0; rails(); if (!all) return; const f = here; let n = 0;
    for (const v of all) {
      if (!v.alive || !v.body) continue; const t = v.body.translation(T); if (Math.abs(t.x - f.x) > tier.radius + 60 || Math.abs(t.z - f.z) > tier.radius + 60) continue;
      const r = pool[n] ||= { x: 0, y: 0, z: 0, fx: 0, fz: 0, speed: 0, half: 0, wide: 0, yaw: 0, vehicle: null, id: 0, since: 0 }; n++;
      const q = v.body.rotation(Q); let fx = -2 * (q.x * q.z + q.w * q.y); let fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); const l = hyp(fx, fz) || 1; fx /= l; fz /= l;
      const d = v.spec.dims; const lv = v.body.linvel(V); r.speed = v.mode === 'rails' ? v.state.speed : lv.x * fx + lv.z * fz;
      // The body's origin lies midway between the axles, the shell reaches further on one side.
      const nose = d.wheelbase / 2 + d.overhangF; const shift = nose - d.length / 2;
      r.x = t.x + fx * shift; r.y = t.y; r.z = t.z + fz * shift; r.fx = fx; r.fz = fz; r.half = d.length / 2; r.wide = d.width / 2; r.id = v.id; let t0 = since.get(v); if (t0 === undefined) since.set(v, t0 = sim.count); r.since = t0; const yaw = v.body.angvel(V).y; if (r.vehicle === v) r.yaw += (yaw - r.yaw) * 0.12; else { r.vehicle = v; r.yaw = yaw; } sim.vehicles.push(r);
    }
  }
  const spare = []; const onRails = []; const cars = []; let railsAt = -99;
  /** Vehicles of the traffic without a body, too far off for one: people wait for them at the kerb. Asked for now and then, moved on in between. */
  function rails() {
    const t = ctx.systems.traffic; if (!t?.carsNear) return;
    if (sim.count - railsAt >= 12 || sim.count < railsAt) {
      railsAt = sim.count; onRails.length = 0; t.carsNear(here.x, here.z, tier.radius + 60, cars);
      for (const c of cars) if (!c.vehicle) { const v = spare[onRails.length] ||= { x: 0, y: NaN, z: 0, fx: 0, fz: 0, speed: 0, half: 0, wide: 0, yaw: 0, vehicle: null, id: -2 - onRails.length, since: 0 }; v.x = c.x; v.z = c.z; v.fx = Math.sin(c.heading); v.fz = -Math.cos(c.heading); v.speed = c.speed; v.half = c.length / 2; v.wide = c.width / 2; onRails.push(v); }
    } else for (const v of onRails) { v.x += v.fx * v.speed / 60; v.z += v.fz * v.speed / 60; }
    for (const v of onRails) sim.vehicles.push(v);
  }
  const T = { x: 0, y: 0, z: 0 }; const Q = { x: 0, y: 0, z: 0, w: 1 }; const V = { x: 0, y: 0, z: 0 }; const HERE = [];
  /**
   * Whom does a vehicle hit now, and what do those do whom it is going to hit? Drivers look out for people on crossings only, so everybody looks after himself:
   * who would walk into its way stands and lets it pass, who is in its way jumps out of it.
   */
  function traffic() {
    for (const v of sim.vehicles) {
      const speed = Math.abs(v.speed); const ours = !v.vehicle || Boolean(v.vehicle.agent); if (speed < (ours ? 0.8 : HIT)) continue;      // `ours`: a driver of the traffic, on rails or not
      const s = v.speed < 0 ? -1 : 1;
      // From here on a driver who has not begun to brake cannot stop any more.
      const look = Math.min(34, speed * speed / 7 + 0.5 * speed + 1); const ahead = look / 2; sim.near.query(v.x + v.fx * s * ahead, v.z + v.fz * s * ahead, v.half + ahead + 1.5, HERE, 48);
      let road = -1;
      for (const p of HERE) {
        if (p.immune > 0 || p.state === 'ride' || Math.abs(p.y - v.y) > 2.2) continue;
        const rx = p.x - v.x; const rz = p.z - v.z; const f = (rx * v.fx + rz * v.fz) * s; const side = rz * v.fx - rx * v.fz;
        if (Math.abs(f) < v.half + 0.22 && Math.abs(side) < v.wide + 0.22) { if (v.vehicle && p.state !== 'down' && !(p.state === 'rise' && ours)) touched(p, v, speed); continue; }
        if (speed < DRIVE_BY && !ours) continue; if (f < -v.half - 0.5 || p.busyBody() || p.scripted) continue;
        const gap = f - v.half; if (gap > look) continue; let moves = 0;                 // m/s to the right of the vehicle
        if (p.state === 'walk' || p.state === 'goto') { const u = Math.max(p.speed, p.hold > 0 ? p.pace : 0); moves = (-Math.cos(p.aim) * v.fx - Math.sin(p.aim) * v.fz) * u; }
        if (gap < 0.3) { if (moves * side < 0 && Math.abs(side) < v.wide + 1.2) p.hold = 0.25; continue; }      // it is passing: not into its flank
        // Its way bends as it turns now; `lat`: metres to the right of that way.
        const lat = side - s * bendAt(v, speed, f); if (Math.abs(lat) > v.wide + 6) continue;
        if (road < 0) road = onStreet(v.x, v.z) && onStreet(v.x + v.fx * s * (v.half + 1.5), v.z + v.fz * s * (v.half + 1.5)) ? 1 : 0; const safe = road === 1 && !onStreet(p.x, p.z);
        const inWay = v.wide + (p.seated || p.lying ? 0.15 : 0.4); const t1 = gap / speed; const t2 = (f + v.half + 0.5) / speed;
        const inIt = Math.abs(lat) < inWay || (Math.abs(side) < inWay && gap < 3);
        if (!inIt) {
          // Would he walk into it, whether it goes on turning or straight on? Whoever has stopped for it waits until it is past.
          if (moves && (meets(lat, moves, t1, t2, inWay + 0.15) || meets(side, moves, t1, t2, inWay + 0.15) || (p.hold > 0 && moves * lat < 0 && Math.abs(lat) < inWay + 1.5))) p.hold = 0.25;
          continue;
        }
        if (moves * lat > 0 && (inWay + 0.2 - Math.abs(lat)) / Math.abs(moves) < 0.6 * t1) continue;      // out of it in good time
        // On the pavement one trusts a driver on the street until he really comes up: most of them only go round a bend.
        if (safe && gap > 0.65 * speed) continue;
        const { id } = v; if (p.dodged === id && p.age - p.dodgedAt < (p.blind === id ? 1.5 : 0.5)) continue; p.dodged = id; p.dodgedAt = p.age; p.blind = -1;
        if (!ours && random() < 0.12) { p.blind = id; continue; }  // did not see it coming
        const from = { x: v.x, z: v.z }; if (p.seated || p.lying || p.state === 'settle') { p.startFlee(from); continue; }
        const way = wayOut(p, v, lat, inWay + 0.35, !onStreet(p.x, p.z) && onStreet(v.x, v.z)); if (!way) { p.glance(v.x, v.y + 1, v.z, 2); continue; }
        if (p.dodge(-v.fz * way, v.fx * way, Math.min(1.1, 0.25 + (inWay + 0.35 - lat * way) / 3))) { p.glance(v.x, v.y + 1, v.z, 2.5); if (random() < 0.5) shout(p, 'car'); if (!road && random() < 0.5) p.fearAfter = from; }
      }
    }
  }
  /** The horn of the player's vehicle: who stands or walks before it on the street gets out of its way, the others look round. Three times a second while it sounds. */
  function horn() {
    const car = ctx.systems.player?.vehicle; if (!car?.input?.horn || sim.count % 20) return;
    let v = null; for (const o of sim.vehicles) if (o.vehicle === car) { v = o; break; } if (!v) return;
    sim.near.query(v.x + v.fx * 9, v.z + v.fz * 9, 17, HERE, 48);
    for (const p of HERE) {
      if (p.state === 'ride' || p.scripted || p.fear || p.busyBody() || Math.abs(p.y - v.y) > 2.2) continue;
      const rx = p.x - v.x; const rz = p.z - v.z; const gap = rx * v.fx + rz * v.fz - v.half; const lat = rz * v.fx - rx * v.fz; const need = v.wide + 0.9;
      if (gap > 0 && gap < 15 && Math.abs(lat) < need && onStreet(p.x, p.z) && !p.seated && !p.lying && p.state !== 'dodge') {
        const way = wayOut(p, v, lat, need, false); if (way && p.dodge(-v.fz * way, v.fx * way, Math.min(1.1, 0.25 + (need - lat * way) / 2.4))) { p.glance(v.x, v.y + 1, v.z, 2.5); if (random() < 0.4) shout(p, 'car'); continue; }
      }
      if (!(p.lookFor > 0) && random() < 0.6) p.glance(v.x, v.y + 1, v.z, 1.5 + random());
    }
  }

  /** Who comes past somebody lying there looks, and some do not stay to look. Once a second. */
  function bodiesSeen() {
    if (sim.count % 60) return;
    for (const b of list) {
      if (b.state !== 'down') continue;
      sim.near.query(b.x, b.z, 8, HERE, 24);
      for (const p of HERE) {
        if (p === b || p.scripted || p.fear || p.state === 'ride' || p.busyBody() || p.shockedBy === b.id) continue;
        p.shockedBy = b.id; if (random() < 0.35) p.startFlee({ x: b.x, z: b.z }, 5); else p.glance(b.x, b.y + 0.3, b.z, 4 + 3 * random());
      }
    }
  }

  /** Does somebody `lat` metres beside the way who moves `u` m/s to the right come nearer than `r` to its middle between the times t1 and t2? */
  function meets(lat, u, t1, t2, r) { const a = lat + u * t1; const b = lat + u * t2; return (a < r && a > -r) || (b < r && b > -r) || a * b < 0; }
  /** How far to the right of a straight line a vehicle is after `f` metres when it goes on turning; not more than a quarter turn. */
  function bendAt(v, speed, f) { const k = -v.yaw / speed; const c = k > 0.25 ? 0.25 : k < -0.25 ? -0.25 : k; const u = Math.min(f, 1.2 / Math.max(0.01, Math.abs(c))); return c * u * u * 0.5 + (f - u) * c * u; }
  /** To which side does somebody jump, `need` metres from the middle of its way: 1 right of the vehicle, −1 left, 0 stay where he is. Never off the pavement into the street. */
  function wayOut(p, v, lat, need, safe) {
    let best = 0; let least = Infinity;
    for (let k = -1; k <= 1; k += 2) {
      const l = Math.max(0.8, need - lat * k); const x = p.x - v.fz * k * l; const z = p.z + v.fx * k * l; if (Number.isNaN(p.deckY) && !sim.walls.free(p.x, p.z, x, z)) continue;
      let cost = l; if (onStreet(x, z)) { if (safe) continue; cost += 1.2; } if (cost < least) { least = cost; best = k; }
    }
    return best;
  }
  function onStreet(x, z) { const s = world.surfaceAt(x, z); const { asphalt, parking, track, cobble } = world.ids.surface; return s === asphalt || s === parking || s === track || s === cobble; }
  /** The shell is upon him. Its nose knocks him down; the flank of one that goes by slowly only pushes him aside, and so does whoever creeps up to him: a bumper at a walker's pace is no crime. */
  function touched(p, v, speed) {
    if (speed < HIT) return; if (v.vehicle.agent && sim.count - v.since < 45) { p.immune = 1; return; }      // the traffic has put it down where he stands, out of sight
    const s = v.speed < 0 ? -1 : 1; const rx = p.x - v.x; const rz = p.z - v.z; const f = (rx * v.fx + rz * v.fz) * s; const side = rz * v.fx - rx * v.fz;
    if (speed > BRUSH || (f > v.half - 0.7 && speed >= DRIVE_BY)) { struck(p, v, speed); return; }
    if (p.seated || p.lying || p.state === 'settle' || p.state === 'rise') return; const k = side < 0 ? -1 : 1; const l = v.wide + 0.25 - Math.abs(side); if (!(l > 0)) return;
    const x = p.x - v.fz * k * l; const z = p.z + v.fx * k * l; if (Number.isNaN(p.deckY) && !sim.walls.free(p.x, p.z, x, z)) { if (speed > DRIVE_BY) struck(p, v, speed); return; }
    const q = Math.min(1, 0.06 / l); p.x += (x - p.x) * q; p.z += (z - p.z) * q; p.hold = 0.25; if (p.bumped <= 0 && !p.fear) { p.bumped = 4; p.glance(v.x, v.y + 1, v.z, 2); shout(p, 'car'); }
  }
  function struck(p, v, speed) {
    const vehicle = v.vehicle; p.immune = 1; const s = v.speed < 0 ? -1 : 1; const side = (p.z - v.z) * v.fx - (p.x - v.x) * v.fz; const k = Math.max(-1, Math.min(1, side / v.wide)) * 0.6;
    const dx = v.fx * s - v.fz * k; const dz = v.fz * s + v.fx * k; if (!p.knock({ dx, dz, speed, by: vehicle })) return;
    const l = hyp(dx, dz); events.emit('vehicle:impact', { vehicle, other: { kind: 'character', entity: p }, impulse: PERSON * speed, point: { x: p.x, y: p.y + 0.8, z: p.z }, normal: { x: dx / l, y: 0, z: dz / l } });
    if (ctx.systems.player?.vehicle === vehicle || ctx.systems.freedrive?.car === vehicle) events.emit('crime', { kind: 'hitAndRun', x: p.x, z: p.z, severity: 2, witnessed: false, victim: p, vehicle });
    else alarm(p.x, p.z, { severity: 1 });
  }
  function findPlayer() {
    const pl = ctx.systems.player; const q = pl?.position; if (!q || (pl.state && pl.state !== 'foot')) { sim.player = null; return; }
    const o = sim.playerRecord ||= { x: 0, y: 0, z: 0, h: 0, speed: 0, group: null, seen: 0 }; const dx = q.x - o.x; const dz = q.z - o.z; const v = hyp(dx, dz) * 60;
    o.speed = v > 12 ? 0 : o.speed * 0.8 + v * 0.2; if (v > 0.2) o.h = headingTo(dx, dz); o.x = q.x; o.y = q.y ?? 0; o.z = q.z; sim.player = o;
    sim.near.query(o.x, o.z, 0.62, HERE, 6);
    for (const p of HERE) { if (p.bumped > 0 || p.busyBody() || p.seated || p.lying || p.fear || Math.abs(p.y - o.y) > 1.5 || o.speed < 0.6) continue; bump(p, o); }
  }
  function bump(p, by) { p.bumped = 4; p.glance(by.x, by.y + 1.6, by.z, 2.2); p.gesticulate('talk', 1.5); p.stuck = 0; p.thin = true; shout(p, 'bump'); }

  // ------------------------------------------------------------ danger
  let lastShout = -10;
  /** A cry: sound where there is an audio system, a subtitle when it is near. */
  function shout(p, key) {
    ctx.systems.audio?.play?.('shout', { position: p.position, pitch: p.character.person?.female ? 1.2 : 0.95 }); const c = ctx.camera.position;
    if (ctx.time.now - lastShout < 6 || hyp(c.x - p.x, c.z - p.z) > 14) return; lastShout = ctx.time.now; sim.ui()?.subtitle?.('peds.passerby', 'peds.shout.' + key, 2.2); events.emit('speech', { kind: 'street', speaker: 'peds.passerby', key: 'peds.shout.' + key, seconds: 2.2, body: p });
  }
  function fled(p) { sim.stats.fled++; events.emit('ped:flee', { ped: p, from: p.fear }); if (random() < 0.3) shout(p, 'flee'); }
  function knocked(p, by, speed) {
    if (p.stays) { let n = 0; let old = null; for (const q of list) if (q.stays && q.state === 'down' && !q.fading) { n++; if (!old || q.t > old.t) old = q; } if (n > tier.dead) old.limit = 0; }
    sim.stats.knocked++; events.emit('ped:knockdown', { ped: p, by, speed }); p.actor?.interrupt(); }
  /**
   * Something frightening at (x, z). `severity` 1: people look and keep away; 2: those near run, others look; 3 and more: all within
   * `radius` run, cower or, further off, stare.
   */
  function alarm(x, z, { severity = 3, radius = severity >= 3 ? 45 : severity >= 2 ? 16 : 4, except = null } = {}) {
    const from = { x, z }; let n = 0;
    for (const p of [...list]) {
      if (p.scripted || p === except || p.busyBody() || (p.state === 'hands' && severity < 3)) continue; const d = hyp(p.x - x, p.z - z); if (d > radius * 1.8 + 10) continue;
      if (d < radius) { const u = random(); if (severity >= 3 && d < 18 && u < 0.16 && p.cower(from, 4 + 4 * random())) { n++; continue; } p.startFlee(from); n++; } else p.glance(x, world.heightAt(x, z) + 1, z, 3 + 3 * random());
    }
    return n;
  }
  function onCrime(c) {
    if (!net?.ready || !c || c.witnessed || !Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
    const severity = LOUD.has(c.kind) ? Math.max(3, c.severity || 0) : c.severity || 1;
    alarm(c.x, c.z, { severity, except: c.victim }); if (c.npc) return;                   // shots of others frighten; nobody need tell the police of their own
    // One call for one thing: a shot every quarter of a second is not forty reports.
    for (const i of incidents) if (i.crime.kind === c.kind && hyp(i.crime.x - c.x, i.crime.z - c.z) < 45) { if (!i.done) i.crime = c; return; }
    incidents.push({ crime: c, severity, t: 0, caller: null }); if (incidents.length > 6) incidents.shift();
  }
  /** Find somebody who saw it and will phone. */
  function witnesses(h) {
    for (const i of incidents) {
      i.t += h; if (i.done || (i.caller && i.caller.alive && i.caller.report === i && !i.caller.busyBody())) continue; i.caller = null;
      if (sim.count % 30) continue; let best = null; let bd = i.severity >= 3 ? 60 : 38;
      for (const p of list) {
        if (p.scripted || p.busyBody() || p.report || p.state === 'settle' || p.seated || p.lying || p === i.crime.victim) continue; const d = hyp(p.x - i.crime.x, p.z - i.crime.z);
        if (d < bd && sees(p, i.crime.x, world.heightAt(i.crime.x, i.crime.z) + 1.2, i.crime.z)) { bd = d; best = p; }
      }
      if (!best) continue; i.caller = best; best.report = i;
      if (!best.fear) { best.freeSpot(); things.takeRod(best); if (best.group && best.state !== 'goto') best.call(); else best.report = null; }
    }
    if (incidents.length && (incidents[0].done || incidents[0].t > 30)) incidents.shift();
  }
  function reported(p, i) { if (i.done) return; i.done = true; const { crime: c } = i; events.emit('crime', { ...c, witnessed: true, by: p }); }

  // ------------------------------------------------------------ bodies
  function bodies() {
    const { physics } = sim; const f = ctx.stream.focus;
    for (let k = 0; k < 8 && list.length; k++) {
      const p = list[(sim.count * 8 + k) % list.length]; const d = hyp(p.x - f.x, p.z - f.z);
      if (!p.body && d < tier.bodies && p.state !== 'ride') p.body = physics.createCharacterBody(p.height, { x: p.x, y: p.y + 0.02, z: p.z, heading: p.h, entity: p });
      else if (p.body && d > tier.bodies + 12) p.dropBody();
    }
    if (sim.count % 15) return;
    const o = sim.player || f; CLOSE.length = 0;
    for (const p of list) { p.near2 = (p.x - o.x) ** 2 + (p.z - o.z) ** 2; if (p.body && p.near2 < 225 && p.unsteer <= 0 && (p.state === 'walk' || p.state === 'dodge') && Number.isNaN(p.deckY) && solid(p.x, p.z)) CLOSE.push(p); }
    CLOSE.sort((a, b) => a.near2 - b.near2); if (CLOSE.length > tier.steered) CLOSE.length = tier.steered;
    for (const p of list) { const on = CLOSE.includes(p); if (on && !p.steered) p.fall = 0; p.steered = on; p.next = p.body || p.scripted || p.fear || p.speed > 3 ? 1 : p.near2 < 8100 ? 2 : 3; }
  }
  const CLOSE = [];
  function solid(x, z) { const t = ctx.stream.tileAt(x, z); if (!t) return false; const q = (x >= (t.x0 + t.x1) / 2 ? 1 : 0) + (z >= (t.z0 + t.z1) / 2 ? 2 : 0); return sim.physics.isBuilt(t, q); }

  // ------------------------------------------------------------ the system
  const now = () => (typeof performance === 'undefined' ? 0 : performance.now());
  async function start() {
    try {
      await world.loadPaths(); if (disposed) return;
      net = sim.net = new PathNet(world.paths, world); field = sim.field = new PlaceField(world);
      await scheduler.add(() => net.build(), { priority: 2, label: 'peds.graph' }); if (disposed || !net.ready) return;
      started = true; for (const t of ctx.stream.active.values()) build(t); if (wantFill) fill(ctx.game?.phase === 'play');
    } catch (error) { ctx.debug.error('peds', error, 'start'); } finally { releaseHold?.(); releaseHold = null; }
  }
  let wantFill = false;
  function setTier() { tier = tierOf(ctx.config, level); sim.thinkEvery = tier.think; scan.valid = false; things.tier(tier); }

  const system = {
    id: 'peds',
    /** Everybody alive, in no particular order; read only. */
    list,
    sim,

    init() {
      sim.physics = ctx.systems.physics; sim.characters = ctx.systems.characters;
      if (!sim.physics || !sim.characters) throw new Error('peds needs physics and characters');
      ctx.i18n?.register('peds', STRINGS); things = createThings(ctx, sim, tier); system.root = things.root;
      const on = (t, f) => offs.push(events.on(t, f));
      on('tile:enter', ({ tile }) => build(tile)); on('tile:exit', ({ tile }) => release(tile));
      on('game:ready', () => { wantFill = true; fill(); }); on('game:teleport', () => { if (wantFill) fill(); });
      on('quality:change', () => { setTier(); });
      offs.push(ctx.gfx?.knobs?.register({
        id: 'peds.people', system: 'peds', label: 'peds.knob', levels: ['knobs.level.full', 'knobs.level.less', 'knobs.level.least'], start: { low: 0, medium: 0, high: 0, ultra: 0 },
        saves: [null, { triangles: 20000, calls: 6, share: 0.01 }, { triangles: 15000, calls: 4, share: 0.01 }], apply(k) { if (k === level) return; level = k; setTier(); },
      }) || (() => {}));
      on('crime', onCrime); on('vehicle:wrecked', ({ vehicle }) => { const t = vehicle.body?.translation(); if (t) alarm(t.x, t.z, { severity: 3, radius: 25 }); });
      on('vehicle:impact', ({ vehicle, other, impulse }) => { if (other.kind === 'character' || !(impulse > 4000)) return; const t = vehicle.body?.translation(); if (!t) return; for (const p of list) if (!p.busyBody() && hyp(p.x - t.x, p.z - t.z) < 30) p.glance(t.x, t.y + 1, t.z, 2 + 2 * random()); });
      offs.push(sim.physics.events.on('contact:start', ({ a, b }) => {
        const p = a.kind === 'character' ? a.entity : b.kind === 'character' ? b.entity : null; const v = a.kind === 'vehicle' ? a.entity : b.kind === 'vehicle' ? b.entity : null;
        if (!p || !v || !(p instanceof Ped) || !p.alive || p.immune > 0 || p.busyBody()) return; const r = sim.vehicles.find((q) => q.vehicle === v); if (r && !(p.state === 'rise' && v.agent)) touched(p, r, Math.abs(r.speed));
      }));
      debug = registerDebug(ctx, system, sim, { populate: () => { look(true); populate(1, 400); }, fill, goal, have, tiles, scan, contextOf: (e) => contextOf(e), tier: () => tier });
      releaseHold = ctx.stream.hold?.('peds.paths') || null; start();
    },

    fixedUpdate(h) {
      if (!started) return; const t0 = now(); sim.count++; focus(h);
      refreshVehicles(); sim.near.fill(list); findPlayer();
      sim.crossings.begin(); for (const p of list) {
        if (!p.group || p.state === 'ride') continue; const de = p.state === 'kerb' ? p.group.at(p.i + 1) : p.onto ? p.edge() : -1;
        if (de >= 0 && net.isCrossing(de)) sim.crossings.note(net.crossing(de), p.state !== 'kerb');
      }
      traffic(); horn(); bodiesSeen(); bodies();
      for (let i = list.length - 1; i >= 0; i--) { const p = list[i]; if (++p.phase < p.stride) continue; p.tick(h * p.stride); if (p.fearAfter && p.state !== 'dodge') { const f = p.fearAfter; p.fearAfter = null; p.startFlee(f, 5); } }
      for (const a of actors) a.tick(h);
      if (incidents.length) witnesses(h);
      for (let i = closedAreas.length - 1; i >= 0; i--) if ((closedAreas[i].t -= h) <= 0) closedAreas.splice(i, 1);
      if (filled) {
        look();
        // Places were found after the town had been filled: people come to them now.
        if (refill && sim.count % 10 === 0) { let ready = true; for (const t of tiles.values()) if (!t.spots) ready = false; if (ready) { refill = false; scan.valid = false; arriving = ARRIVE; } }
        if (arriving > 0) { arriving--; rest = 0; populate(2, 2); } else populate(0, 1);
      }
      thin();
      const ms = now() - t0; sim.stats.ms += (ms - sim.stats.ms) * 0.05; sim.stats.last = ms;
    },
    update() { const a = ctx.time.alpha ?? 1; for (const p of list) p.draw(a); things.update(list, tiles); debug.update(); },

    // ---------------------------------------------------------- API
    /** Nearest person to a point. @param {(ped) => boolean} [filter] @returns {Ped | null} */
    nearest(x, z, r = 20, filter = null) { let best = null; let d = r; for (const p of list) { const q = hyp(p.x - x, p.z - z); if (q <= d && p.alive && (!filter || filter(p))) { d = q; best = p; } } return best; },
    /** People a driver has to stop for at crossing `i` of `world.roads.crossings`: on the carriageway, and waiting at a zebra without signal. */
    onCrossing: (i) => sim.crossings.count(i),
    /** People who wait at the kerb of crossing `i`. */
    waitingAt: (i) => sim.crossings.waiting[i] || 0,
    /** Factor on the number of people, 0…4 (1 = the table); without argument the present one. */
    density(k) { if (k !== undefined) { if (!Number.isFinite(k) || k < 0) throw new RangeError('density must be 0 or more'); scale = Math.min(4, k); } return scale; },
    /** Take the ambient people out of a circle at once, and keep it empty for `seconds`. @returns {number} how many went */
    clearArea(x, z, r, seconds = 0) { let n = 0; for (const p of [...list]) if (!p.scripted && hyp(p.x - x, p.z - z) < r) { remove(p); n++; } if (seconds > 0) closedAreas.push({ x, z, r, t: seconds }); return n; },
    /** Somebody who obeys. @param {string} preset or name of the cast @param {{ x, z, y?, heading?, seed?, outfit?, name? }} opts @returns {Actor} */
    spawnScripted(preset, { x, z, y = NaN, heading = 0, seed = ++serial, outfit = null, name = null } = {}) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new TypeError('spawnScripted needs x and z');
      const p = new Ped(sim, { preset, seed, outfit, x, z, y: Number.isFinite(y) ? sim.deckAt(x, y, z) : NaN, heading }); list.push(p); const a = new Actor(sim, p, { name }); actors.add(a); p.draw(1); return a;
    },
    alarm,
    /** Somebody aims at a person (call it again while it lasts): hands up. */
    threaten(ped, from) { if (typeof ped?.threatened !== 'function') throw new TypeError('threaten: no person'); if (!Number.isFinite(from?.x) || !Number.isFinite(from.z)) throw new TypeError('threaten: from needs x and z'); ped.threatened(from); },
    /** Knock a person down. @param {{ dx, dz, speed?, by?, stay? }} o */
    knockDown(ped, o) { if (typeof ped?.knock !== 'function') throw new TypeError('knockDown: no person'); return ped.knock(o); },
    /** @returns numbers for tests and the overlay */
    stats() {
      census(); const states = {}; const spots = {}; for (const p of list) { states[p.state] = (states[p.state] || 0) + 1; if (p.spot) spots[p.spot.kind] = (spots[p.spot.kind] || 0) + 1; }
      return { count: list.length, scripted: actors.size, goal: net?.ready ? goal() : null, ...have, states, spots, bodies: list.filter((p) => p.body).length, steered: list.filter((p) => p.steered).length, ...sim.stats };
    },

    dispose() {
      disposed = true; releaseHold?.(); for (const f of offs) f(); offs.length = 0; for (const p of [...list]) remove(p); actors.clear(); debug?.dispose(); things?.dispose(); tiles.clear(); spotsOn.clear(); contexts.clear(); incidents = [];
    },
  };
  return system;
}

/**
 * traffic — driving vehicles, parked vehicles, signals and the suburban train (DESIGN 5.6, 6; exact API and numbers in
 * docs/systems/traffic.md).
 *
 * Public: `signalState`, `signalRemaining`, `density`, `clearArea`, `reserve`, `spawnScripted`, `release`, `knockOut`, `carsNear`, `agentOf`,
 * `levelCrossings`, `trains`, `stats`.
 * Emits `traffic:spawn`, `traffic:despawn`, `traffic:horn`, `traffic:crossing`, `traffic:driverDown`. Consumes `game:ready`, `game:teleport`, `tile:enter`,
 * `tile:exit`, `quality:change`, `config:change`, `crime`, `vehicle:impact`, `player:enterVehicle`, `physics` `contact:start`.
 * Tier knobs: `knobs.js`. Debug: `traffic.stats|show|at|signals|train|density|clear|force`.
 *
 * Files: `network.js` lanes and junctions, `sim.js` the drivers' rules, `signals.js`, `wheelman.js` steering and pedals of real
 * vehicles, `fleet.js` which types where, `parking.js`, `train.js` timetable, `trainmodel.js`, `driver.js` scripted drivers.
 */
import { Group, Quaternion, Vector3 } from 'three';
import { hash32 } from '../../core/hash.js';
import { tableOf } from './knobs.js';
import { Network } from './network.js';
import { Signals } from './signals.js';
import { Sim } from './sim.js';
import { isFoggy, isMurky } from '../../vehicles/vehicle.js';
import { drive, measure } from './wheelman.js';
import { look, pickType, rush, specOf } from './fleet.js';
import { Parking, basis, fill } from './parking.js';
import { TRAIN, Trains } from './train.js';
import { Driver } from './driver.js';
import { hyp } from './track.js';

const PER_KM = 26;                     // vehicles per km of lane on a main road at rush hour, before the cap
const EVERY = 0.25;                    // s between two looks at the population
const SMOOTH = 0.49;                   // of a new speed of the player, at every look
const NEAREST = 28;                    // m from the player: nothing starts nearer, even at the start
const SEE = 0.05;                      // slack of the view cone
const HOUR = 120;                      // s of play in a game hour
const RAIL_BODY = 160;                 // m within which the train is solid
const TRAIN_SEEN = 1300;               // m
const TOUCH = 15;                      // m round the player within which every vehicle has a body, however many that makes
const AHEAD = 1.2;                     // s for which the way of the player and that of a vehicle are looked ahead
const CLOSE = 8;                       // m between the two then: they may meet
const SWAP = 4;                        // m by which somebody has to be nearer than the one whose body he takes
const BESIDE = 0.7;                    // m from his line at which a driver counts as something in the way of others, wherever he is
const FULL = 3;                        // ticks between two looks at the things on the road; in between they go on as they went
const REST = 4;                        // frames between two poses of a vehicle that nobody sees
const OUT = 25;                        // m beyond the reach of bodies from which a vehicle on rails is asked in every fourth frame only whether it comes near
const DISTANT = 28;                    // m from the player beyond which the wheels of a real vehicle look at the ground in every fourth tick; nearer in every other

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const at = { x: 0, y: 0, z: 0 };
const turned = { x: 0, y: 0, z: 0, w: 1 };
const speedOf = { x: 0, y: 0, z: 0 };
const P = [-0, -0, -0, -0];
const POSE = { x: -0, y: -0, z: -0, heading: -0, fx: -0, fz: -0, rx: -0, rz: -0, steer: -0, pitch: -0, shown: false, quaternion: null };
const view = new Vector3();
const eye = new Vector3();
const s3 = new Vector3(); const u3 = new Vector3(); const a3 = new Vector3();
const quat = new Quaternion();

export default function create(ctx) {
  const root = new Group();
  root.name = 'traffic';
  const { world, events } = ctx;
  const net = new Network(world);
  let casts = null; let hooked = 0; let hookedLast = null;            // see `spareFar`
  const obstacles = [];
  const people = [];
  const walkers = [];                                  // pedestrians on the carriageway
  const reserved = new Set();
  const drivers = new Set();
  const spare = [];
  let physics = null; let vehicles = null;
  let sim = null; let signals = null; let trains = null; let parking = null; let batch = null; let trainModel = null; let overlay = null;
  let ready = false; let started = false;
  let scale = 1; let setting = 1; let forced = null;
  let since = 0; let draws = 0; let ms = 0; let tickMs = 0;
  let round = 0; let trainAt = NaN; let trainNear = true; let trainRests = 0;
  let offs = [];
  let lanesNear = []; let lanesAt = { x: Infinity, z: Infinity }; let lanesKm = 0;
  let industry = new Map();
  let clock = 0; let clockSeen = NaN; let drift = 0;
  let opening = false;                                 // a job works out the junctions in reach
  const trainBodies = new Map();
  const shownCars = []; const carPool = [];
  const live = new Set();                              // carriages near the player in this tick
  const movers = [];                                   // vehicles that may hit a parked one
  const knobs = () => { const table = tableOf(ctx.config); return table[ctx.config.quality] ?? table.low; };

  /** Seconds that follow the game clock; where no clock runs, play time. */
  function readClock(dt) {
    const seen = ((ctx.time.day ?? 1) * 24 + (ctx.time.clock ?? 12)) * HOUR;
    if (seen !== clockSeen) { if (clockSeen === clockSeen) drift = 0; clockSeen = seen; } else drift += dt;
    clock = seen + drift;
  }

  // ---- what the player sees ---------------------------------------------------------------

  const focusOf = () => {
    const c = ctx.game?.cameraOwner && ctx.game.cameraOwner !== 'debugcam' ? ctx.game.subject?.() : null;
    return c ?? ctx.stream.focus ?? ctx.camera.position;
  };

  /** Could the camera not see something of a car's size here? Distance (`far`: beyond it nobody minds), view cone, then what stands in between. */
  function hidden(x, y, z, far = knobs().appear) {
    const c = ctx.camera;
    if (!c?.position) return true;
    const dx = x - c.position.x; const dy = y - c.position.y; const dz = z - c.position.z;
    const d = hyp(dx, dy, dz);
    if (d > far) return true;
    if (c.getWorldDirection && d > 18) {
      c.getWorldDirection(view);
      const half = Math.atan(Math.tan(((c.fov ?? 60) * Math.PI) / 360) * Math.max(1, c.aspect ?? 1)) + SEE + 4 / d;
      if ((dx * view.x + dy * view.y + dz * view.z) / d < Math.cos(Math.min(half, 2.6))) return true;
    }
    if (d < 40 || !physics) return false;
    eye.copy(c.position);
    const { STATIC, TERRAIN } = physics.GROUPS;
    for (const up of [0.4, 1.7]) {
      const hit = physics.raycast(eye, { x: dx, y: dy + up, z: dz }, d - 2, STATIC | TERRAIN, HIDE);
      if (!hit || hit.tag.source === 'prop' || hit.tag.source === 'tree') return false;
    }
    return true;
  }

  const unseen = (a) => { sim.point(a, a.X - a.L / 2, P); return hidden(P[0], net.height(sim.segAt(a, a.X).seg, 0, P[0], P[1]) + 0.6, P[1]); };

  function closed(edge) {
    for (const r of reserved) if (r.edges.has(edge)) return true;
    return false;
  }

  // ---- population -------------------------------------------------------------------------

  /** Lanes in reach with the traffic they carry. Who drives fast is soon out of reach: on fast roads more have to start for as many to be there. */
  function survey(focus) {
    const { radius } = knobs();
    if (hyp(focus.x - lanesAt.x, focus.z - lanesAt.z) < 40 && lanesNear.length) return;
    lanesAt = { x: focus.x, z: focus.z };
    net.forget(focus.x, focus.z, 2 * radius + 400);
    lanesNear = [];
    lanesKm = 0;
    const { edges } = world.roads;
    for (const e of world.roads.edgesNear(focus.x, focus.z, radius)) {
      if (!net.usable[e] || net.interior[e]) continue;
      for (let dir = 0; dir < 2; dir++) {
        const de = 2 * e + dir;
        if (!net.alive[de]) continue;
        const w = net.weight[edges.cls[e]] * edges.length[e] * world.roads.laneCount(de) * (edges.flags[e] & net.flags.narrow ? 0.15 : 1);
        if (w <= 0) continue;
        lanesNear.push({ de, w: w * clamp(((edges.speed[e] || 50) / 50) ** 2, 1, 5), x: (edges.xz[2 * edges.vertStart[e]] + edges.xz[2 * edges.vertStart[e + 1] - 2]) / 2, z: (edges.xz[2 * edges.vertStart[e] + 1] + edges.xz[2 * edges.vertStart[e + 1] - 1]) / 2 });
        lanesKm += w / 1000;
      }
    }
  }

  /**
   * Work out the junctions in reach before anybody drives up to them, nearest first: a driver who finds one that is not
   * open yet has to do it within his tick.
   */
  function prepare() {
    if (opening) return;
    opening = true;
    ctx.scheduler.add(function* junctions() {
      try {
        const seen = new Set();
        const list = [];
        for (const { de, x, z } of lanesNear) {
          for (const end of [world.roads.startNode(de), world.roads.endNode(de)]) {
            const root = net.cluster[end];
            if (seen.has(root) || net.clusters.get(root)?.open) continue;
            seen.add(root);
            list.push([hyp(x - lanesAt.x, z - lanesAt.z), root]);
          }
        }
        yield;
        list.sort((a, b) => a[0] - b[0]);
        for (const [, root] of list) { yield* net.openSteps(net.clusterOf(root)); yield; }
      } finally { opening = false; }
    }, { priority: 1, label: 'traffic.junctions' });
  }

  function wanted() {
    if (forced !== null) return forced;
    const k = knobs();
    return Math.round(Math.min(k.cars, lanesKm * PER_KM) * rush(ctx.time.clock ?? 12) * scale * setting * (ctx.era?.number('traffic.density') ?? 1));   // fewer cars in the earlier parts of the story (docs/systems/era.md)
  }

  const chance = () => hash32(world.manifest.seed ?? 20260, 907, draws++) / 4294967296;

  /** What kind of place is this, for the choice of the type? */
  function district(x, z, e) {
    const { roads } = world;
    const t = world.tileAt(x, z);
    const key = world.tileKey(t.ix, t.iz);
    let d = industry.get(key);
    if (!d) {
      const tile = world.getTile(t.ix, t.iz);
      let works = 0; let shops = 0; let n = 0;
      if (tile) {
        const { bld } = tile;
        n = bld.count;
        for (let i = 0; i < n; i++) { if (bld.kind[i] === world.ids.buildingKind.industrial) works++; if (bld.flags[i] & (1 << world.ids.bldFlag.shop)) shops++; }
      }
      d = { industry: n > 5 && works / n > 0.12, old: shops > 6 };
      if (tile) industry.set(key, d);
    }
    const name = roads.names[roads.edges.name[e]] ?? '';
    let station = false;
    const f = world.places?.facilities;
    if (f) for (let i = 0; i < f.count && !station; i++) station = f.kind[i] === world.ids.facilityKind.trainStation && hyp(f.xz[2 * i] - x, f.xz[2 * i + 1] - z) < 260;
    return {
      ...d, station, coast: /Marginal|Guincho/.test(name), hour: ctx.time.clock ?? 12, rank: net.rank[roads.edges.cls[e]], only: knobs().variety,
      bus: roads.busStops.edgeStart[e + 1] > roads.busStops.edgeStart[e], wide: roads.laneWidth(e) >= 3 && net.weight[roads.edges.cls[e]] >= 0.5,
    };
  }

  /** Try to put one more vehicle on the road. `open`: the player cannot see yet (start, teleport). */
  function spawn(focus, open) {
    if (!lanesNear.length) return false;
    const { radius } = knobs();
    const v = ctx.game?.subject ? player.speed : 0;
    let sum = 0;
    for (const l of lanesNear) {
      const dx = l.x - focus.x; const dz = l.z - focus.z;
      const d = hyp(dx, dz) || 1;
      // Most of them near the player; driving fast, most of what one meets comes from ahead.
      l.now = (l.w / (1 + (d / 170) ** 2)) * (v > 8 && (dx * player.vx + dz * player.vz) / (d * v) > 0.3 ? 2.5 : 1) * (closed(l.de >> 1) ? 0 : 1);
      sum += l.now;
    }
    for (let tries = 0; tries < (open ? 12 : 5); tries++) {
      let r = chance() * sum;
      const l = lanesNear.find((q) => (r -= q.now) <= 0);
      if (!l || !l.now) continue;
      const lane = net.lane(l.de, Math.floor(chance() * world.roads.laneCount(l.de)));
      if (!lane || (!lane.end && !net.movesOf(lane).length)) continue;             // no way on from there
      const s = 3 + chance() * (lane.len - 4);
      lane.track.at(s, P);
      const d = hyp(P[0] - focus.x, P[1] - focus.z);
      if (d > radius || d < NEAREST || !world.getTile(world.tileAt(P[0], P[1]).ix, world.tileAt(P[0], P[1]).iz)) continue;
      if (blocked(P[0], P[1], 9) || (!open && ctx.systems.peds?.nearest?.(P[0], P[1], 5))) continue;      // nor on top of people who talk in a lane
      if (!open && !hidden(P[0], net.height(lane, s, P[0], P[1]) + 0.6, P[1])) continue;
      const key = hash32(world.manifest.seed ?? 20260, 331, draws++);
      const type = pickType(key, district(P[0], P[1], lane.edge));
      const spec = specOf(type);
      if (spec.dims.length > 7 && (lane.zones.length || lane.track.minRadius < 25)) continue;
      if (!net.fits(lane, spec.dims)) continue;
      if (lane.end === 'world' && hyp(P[0] - focus.x, P[1] - focus.z) < 250 && s > lane.len * 0.5) continue;
      const a = sim.add(spec, lane, s, lane.track.speedAt(s) * 0.85);
      if (!a) continue;
      a.look = look(type, key);
      a.slow = spec.cls === 'tuktuk' || spec.cls === 'scooter';
      show(a);
      events.emit('traffic:spawn', { car: a, vehicle: null });
      return true;
    }
    return false;
  }

  function populate(focus, all = false) {
    const from = lanesNear;
    survey(focus);
    if (net.stale.size) net.refresh();
    if (from !== lanesNear && !all) prepare();
    const want = wanted();
    const { agents } = sim;
    const far = knobs().radius * 1.25;
    for (let i = agents.length - 1; i >= 0; i--) {
      const a = agents[i];
      sim.point(a, a.X, P);
      const d = hyp(P[0] - focus.x, P[1] - focus.z);
      if (d > far || (d > 60 && agents.length > want + 2 && unseen(a)) || (a.away > 12 && unseen(a))) sim.remove(a);
    }
    for (let i = agents.length, n = 0; i < want && n < (all ? want * 3 : 2); n++) if (spawn(focus, all)) i++;
  }

  // ---- rails and real vehicles ------------------------------------------------------------

  function show(a) {
    if (!batch || a.item || a.phys) return;
    poseOf(a, a.X);
    a.item = batch.add({ type: a.type, x: POSE.x, y: POSE.y, z: POSE.z, quaternion: quat, ...a.look });
    batch.setOccupants(a.item, 1);
  }

  /** Pose at X on rails, standing on the road: `POSE` and `quat`. */
  function poseOf(a, X) {
    const p = sim.pose(a, X, POSE);
    const f = sim.segAt(a, X - a.over); const r = sim.segAt(a, X - a.over - a.wb);
    const yf = net.height(f.seg, X - a.over - f.x0, p.fx, p.fz); const yr = net.height(r.seg, X - a.over - a.wb - r.x0, p.rx, p.rz);
    const s = Math.sin(p.heading); const c = Math.cos(p.heading);
    p.y = (yf + yr) / 2;
    a3.set(s * a.wb, yf - yr, -c * a.wb).normalize();
    let tilt = 0;
    if (!f.seg.deck) { const w = 0.75; tilt = (world.heightAt(p.x + c * w, p.z + s * w) - world.heightAt(p.x - c * w, p.z - s * w)) / (2 * w); }
    if (a.wb < 1.6 && a.v > 2) tilt = -clamp((a.v * a.v * Math.tan(p.steer)) / (a.wb * 9.81), -0.45, 0.45);       // a rider leans
    s3.set(c, tilt, s).normalize();
    u3.crossVectors(s3, a3).normalize();
    s3.crossVectors(a3, u3);
    basis(s3, u3, a3, quat);
    return p;
  }

  const headingOf = (v) => { const f = v.forward; return Math.atan2(f.x, -f.z); };
  const solid = (a, x, z, heading) => {
    const s = Math.sin(heading); const c = Math.cos(heading); const l = a.wb / 2 + 2;
    return vehicles.solidAt(x, z) && vehicles.solidAt(x + s * l, z - c * l) && vehicles.solidAt(x - s * l, z + c * l);
  };

  /** From the rails into the physics: same place, same speed. */
  function promote(a) {
    const p = poseOf(a, a.X);
    const vehicle = vehicles.spawn(a.type, { x: p.x, y: p.y, z: p.z, heading: p.heading, ...a.look, speed: a.v });
    vehicle.driver = 'dummy';
    vehicle.owner = 'traffic';
    vehicle.wheels.forEach((w) => { w.spin = w.spin0 = a.spin / vehicle.spec.dims.wheelRadius; });
    a.phys = { vehicle, input: { throttle: 0, brake: 0, steer: 0, handbrake: 0, horn: false, lights: undefined }, lamps: {}, trim: 0 };
    vehicle.agent = a;
    a.body = { x: p.x, y: p.y, z: p.z, heading: p.heading, climb: 0 };
    a.off = a.lat; a.away = 0;
    if (a.item) { batch.remove(a.item); a.item = 0; }
    events.emit('traffic:spawn', { car: a, vehicle });
  }

  /** And back. */
  function demote(a) {
    const { vehicle } = a.phys;
    if (!a.slides) { a.lat = clamp(a.off, -3, 3); a.latR = a.lat; a.latTo = 0; if (a.lat) a.goal = NaN; }      // from where he is back to his line
    a.phys = null; a.body = null; a.away = 0;
    vehicle.agent = null;
    vehicle.despawn();
    show(a);
  }

  /** The vehicle is somebody else's now, or a wreck: it stays, the driver of the simulation goes. */
  function letGo(vehicle) {
    const a = vehicle.agent;
    if (!a) return;
    vehicle.agent = null;
    vehicle.distant = 0;
    vehicle.ghost = false;
    vehicle.owner = null;
    if (vehicle.driver === 'dummy') vehicle.driver = null;
    a.phys = null;
    sim.remove(a);
    parking?.leave(vehicle);
  }

  /** Is he on a piece of road that is not free, or just before it? */
  function walled(a) {
    for (let i = 0; i < a.segs.length && a.segs[i].x0 < a.X + 14; i++) { const { seg } = a.segs[i]; if (sim.walls.has(seg.kind === 'lane' ? seg.edge : seg.to.edge)) return true; }
    return false;
  }

  /**
   * Vehicles cast up to 50 or 60 m: a cascade of the sun's shadow that begins there gets none of them, and the first, which ends near the
   * camera, only those that can throw a shadow into it.
   */
  function spareFar() {
    const { children } = batch.object3D;
    if (hooked === children.length && hookedLast === children[children.length - 1]) return;
    hooked = children.length; hookedLast = children[hooked - 1];
    const { shadow } = ctx.gfx.lights.sun;
    const cascades = [0, 1, 2].map((i) => shadow.getCamera(i));
    for (const mesh of children) {
      if (!mesh.castShadow || mesh.userData.spared) continue;
      mesh.userData.spared = true;
      const before = mesh.onBeforeShadow;
      mesh.onBeforeShadow = (r, o, c, view, g, m, group) => {
        before(r, o, c, view, g, m, group);
        const { splits } = shadow;
        if (view === cascades[0]) mesh.count = Math.min(mesh.count, mesh.userData.close ?? mesh.count);
        for (let i = 1; i < splits.length; i++) if (view === cascades[i] && splits[i - 1] >= casts[ctx.config.quality].shadow) mesh.count = 0;
      };
    }
  }

  /**
   * How near a vehicle at (x, z) comes to the player, in metres: now, or within the next moments if both go on as they do. Who drives
   * at him counts as standing just outside the circle of those he can touch.
   */
  function nearness(a, x, z, focus) {
    const dx = x - focus.x; const dz = z - focus.z;
    const d = hyp(dx, dz);
    if (d < TOUCH) return d;
    const { seg, x0 } = a.segs[a.front];
    seg.track.at(a.X - x0, P);
    const vx = P[2] * a.v - player.vx; const vz = P[3] * a.v - player.vz;
    const vv = vx * vx + vz * vz;
    if (vv < 1) return d;
    const t = clamp(-(dx * vx + dz * vz) / vv, 0, AHEAD);
    return hyp(dx + vx * t, dz + vz * t) < CLOSE ? TOUCH - 0.01 : d;
  }

  /** All bodies are taken: the farthest one gives its body up if it is farther away than `beyond` metres. */
  function makeRoom(beyond) {
    let far = null; let most = beyond;
    for (const a of sim.agents) {
      if (!a.phys || !a.body || a.near <= most || a.near < TOUCH || a.away !== 0 || a.halt > 0 || a.reverse !== -Infinity || Math.abs(a.off - a.lat) > 0.5) continue;
      most = a.near; far = a;
    }
    if (far) demote(far);
    return far !== null;
  }

  const next = [];                                     // on rails and in reach

  /** Does somebody who is not ours drive within r metres? He may run into anybody, far from the player too. */
  function foreign(x, z, r) {
    for (const o of obstacles) if (o.vehicle && !o.still && hyp(x - o.x, z - o.z) < r) return true;
    return false;
  }

  function modes(focus) {
    const { real, dynamic } = knobs();
    const outside = real + OUT;
    let bodies = 0;
    next.length = 0;
    for (const a of sim.agents) {
      if (a.phys && a.body) { bodies++; a.near = nearness(a, a.body.x, a.body.z, focus); }
    }
    for (const a of sim.agents) {
      if (a.phys) {
        const { vehicle } = a.phys;
        if (!vehicle.alive) { a.phys = null; sim.remove(a); return; }
        if (vehicle.driver !== 'dummy' || vehicle.state.wrecked) { letGo(vehicle); return; }
        const d = hyp(a.body.x - focus.x, a.body.z - focus.z);
        a.lazy = false;
        vehicle.distant = d > (vehicle.distant > 1 ? DISTANT : DISTANT + 6) ? 2 : 1;
        if (d > 25 && ((a.wedges > 1 && a.push > 4) || (sim.walls.size && walled(a) && Math.abs(a.off - a.lat) < 0.5))) {     // he does not get free by himself: over the obstacle on rails, if nobody is close by
          a.wedges = 0; a.still = 0; a.slides = false; a.onRails = sim.time + 6;
          demote(a);
          continue;
        }
        // With the player close by he goes through it: a post or the end of a wall in the lane must not shut the street.
        const shut = sim.walls.size > 0 && walled(a);
        if (!vehicle.ghost && (shut || (a.wedges > 0 && a.push > 1.5))) { vehicle.ghost = true; a.ghostX = a.X; }
        if (vehicle.ghost && !shut && a.X > a.ghostX + 8) vehicle.ghost = false;
        const reach = 3 + a.v * 0.5;
        const leaving = !vehicles.solidAt(a.body.x + Math.sin(a.body.heading) * reach, a.body.z - Math.cos(a.body.heading) * reach);
        if (((d > real * 1.25 && a.near >= TOUCH && !foreign(a.body.x, a.body.z, 55)) || leaving || vehicle.frozen) && a.away === 0 && a.halt <= 0 && Math.abs(a.off - a.lat) < (a.slides ? 0.25 : 1.5) && a.reverse === -Infinity) demote(a);
        continue;
      }
      a.lazy = a.near > outside;
      if (a.lazy && ((round + a.id) & 3)) continue;
      sim.point(a, a.X - a.L / 2, P);
      const x = P[0]; const z = P[1];
      const away = hyp(x - focus.x, z - focus.z);
      if ((a.onRails > sim.time || (sim.walls.size && walled(a))) && away > 22) { a.near = 0; continue; }
      a.near = nearness(a, x, z, focus);
      if (away < real || a.near < TOUCH || foreign(x, z, 45)) next.push(a);
    }
    // Two get a body in a frame, the nearest first; whoever the player may touch does not wait for his turn, nor for a free one.
    for (let left = 2; next.length; left--) {
      let i = 0;
      for (let k = 1; k < next.length; k++) if (next[k].near < next[i].near) i = k;
      const a = next[i];
      next[i] = next[next.length - 1]; next.length--;
      const touch = a.near < TOUCH;
      if (!touch && left <= 0) break;
      sim.point(a, a.X - a.L / 2, P);
      if (!solid(a, P[0], P[1], Math.atan2(P[2], -P[3]))) { left++; continue; }
      if (bodies >= dynamic) { if (makeRoom(a.near + SWAP)) bodies--; else if (!touch) break; }
      promote(a);
      bodies++;
    }
  }

  // ---- things on the road that follow no rules of ours --------------------------------------

  const player = { x: 0, z: 0, vx: 0, vz: 0, speed: 0, foot: false };

  function note(o) { obstacles.push(o); }
  const box = () => spare.pop() ?? { x: -0, y: -0, z: -0, heading: -0, vx: -0, vz: -0, hl: -0, hw: -0, person: false, agent: null, vehicle: null, still: false, key: null, since: undefined };

  /** Between two looks: everybody goes on as he went. */
  function goOn(h) {
    for (const o of obstacles) { o.x += o.vx * h; o.z += o.vz * h; }
  }

  /** `h`: s since the last look. */
  function gather(h) {
    for (const o of obstacles) spare.push(o);
    obstacles.length = 0;
    people.length = 0;
    if (vehicles) {
      for (const v of vehicles.list) {
        const a = v.agent;
        // Those of ours that are where the others expect them, on their line, are known to them by it. The last: on its way out.
        if (v.slot || (a ? a.away < 0.6 && !a.bypass && a.reverse === -Infinity && Math.abs(a.off) < BESIDE : v.owner === 'traffic')) continue;
        if (!physics.isAlive(v.body)) continue;
        const p = v.body.translation(at); const q = v.body.rotation(turned); const u = v.body.isSleeping() ? NONE : v.body.linvel(speedOf);
        const heading = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
        const { dims } = v.spec;
        const o = box();
        const mid = dims.wheelbase / 2 + dims.overhangF - dims.length / 2;
        o.x = p.x + Math.sin(heading) * mid; o.z = p.z - Math.cos(heading) * mid; o.y = p.y; o.heading = heading; o.vx = u.x; o.vz = u.z;
        o.hl = dims.length / 2; o.hw = dims.width / 2; o.person = false; o.agent = a ?? null; o.vehicle = v; o.still = hyp(u.x, u.z) < 0.5; o.key = null;
        if (!o.still) v.stoodSince = -1; else if (!(v.stoodSince >= 0)) v.stoodSince = sim.time;
        o.since = o.still ? v.stoodSince : undefined;
        note(o);
      }
    }
    for (const a of sim.agents) {                       // rails: one that drives round something
      if (a.phys || !a.bypass) continue;
      const p = sim.pose(a, a.X - 0, POSE);
      const o = box();
      const mid = a.wb / 2 + a.over - a.L / 2;
      const s = Math.sin(p.heading); const c = Math.cos(p.heading);
      o.x = p.x + s * mid; o.y = NaN; o.z = p.z - c * mid; o.heading = p.heading; o.vx = s * a.v; o.vz = -c * a.v; o.hl = a.L / 2; o.hw = a.hw;
      o.person = false; o.agent = a; o.vehicle = null; o.still = a.v < 0.5; o.key = a; o.since = undefined;
      note(o);
    }
    // ---- the player on foot, and people on the carriageway if somebody tells
    const s = ctx.game?.subject?.();
    if (s) {
      const vx = (s.x - player.x) / h; const vz = (s.z - player.z) / h;
      if (hyp(vx, vz) < 90) { player.vx += (vx - player.vx) * SMOOTH; player.vz += (vz - player.vz) * SMOOTH; } else { player.vx = 0; player.vz = 0; }
      player.x = s.x; player.z = s.z;
      player.speed = hyp(player.vx, player.vz);
    }
    const who = ctx.systems.player;
    player.foot = Boolean(who) && !who.vehicle;
    if (player.foot && s) { person(player.x, player.z, player.vx, player.vz, player); people.push(player); }
    const { peds } = ctx.systems;
    if (peds?.list && sim.tick % 6 === 0) {
      walkers.length = 0;
      const { asphalt, cobble } = world.ids.surface;
      for (const p of peds.list) {
        if (Math.abs(p.x - player.x) > 90 || Math.abs(p.z - player.z) > 90 || AT_REST.has(p.state)) continue;
        const under = world.surfaceAt(p.x, p.z);
        if (under === asphalt || under === cobble) walkers.push(p);
      }
    }
    for (const p of walkers) if (p.alive !== false) person(p.x, p.z, Math.sin(p.h ?? 0) * (p.speed ?? 0), -Math.cos(p.h ?? 0) * (p.speed ?? 0), p);
  }

  function person(x, z, vx, vz, key) {
    const o = box();
    o.x = x; o.y = NaN; o.z = z; o.heading = 0; o.vx = vx; o.vz = vz; o.hl = 0.35; o.hw = 0.35;
    o.person = true; o.agent = null; o.vehicle = null; o.still = false; o.key = key; o.since = undefined;
    note(o);
  }

  const blocked = (x, z, r) => obstacles.some((o) => hyp(o.x - x, o.z - z) < r + o.hl) || [...reserved].some((q) => q.r && hyp(q.x - x, q.z - z) < q.r);

  /**
   * Boxes of everything that drives, stands or is parked near a place, for the scripted drivers, into `out`: the entries of the call before are used again.
   */
  function boxes(x, z, r, not, out) {
    let n = 0;
    for (const a of sim.agents) {
      const p = a.body ?? sim.pose(a, a.X, BOXPOSE);
      if (hyp(p.x - x, p.z - z) > r) continue;
      const mid = a.wb / 2 + a.over - a.L / 2;
      const s = Math.sin(p.heading); const c = Math.cos(p.heading);
      fill(out, n++, p.x + s * mid, p.z - c * mid, p.heading, s * a.v, -c * a.v, a.L / 2, a.hw, a, false);
    }
    if (parking) n = parking.boxes(x, z, r, out, n);
    for (const o of obstacles) if (!o.agent && (!not || o.vehicle !== not) && hyp(o.x - x, o.z - z) < r) fill(out, n++, o.x, o.z, o.heading, o.vx, o.vz, o.hl, o.hw, null, o.person, o.vehicle);
    out.length = n;
    return out;
  }

  /** Blue light behind me: to the side and slow. */
  function sirens() {
    for (const o of obstacles) {
      const L = o.vehicle?.input.lights;
      if (!L || typeof L !== 'object' || !L.siren) continue;
      const v = hyp(o.vx, o.vz);
      if (v < 2) continue;
      for (const a of sim.agents) {
        sim.point(a, a.X, P);
        const dx = P[0] - o.x; const dz = P[1] - o.z;
        const d = hyp(dx, dz);
        if (d > 65 || d < 3) continue;
        const { seg } = a.segs[a.front];
        if (seg.kind === 'move') continue;                                       // not in the middle of a junction
        if ((dx * o.vx + dz * o.vz) / (d * v) > 0.75) a.pull = 1.5;
      }
    }
  }

  // ---- events of the world ----------------------------------------------------------------

  function onImpact({ vehicle, other, impulse }) {
    const a = vehicle.agent;
    if (!a) return;
    const dv = impulse / vehicle.mass;
    if (other.kind === 'static' && dv > 2 && a.v > 1 && a.halt <= 0 && !a.bypass && Math.abs(a.off - a.lat) < 0.6) sim.wall(a.segs[a.front].seg);     // a wall in his lane
    if ((dv < 0.6 && other.kind !== 'character') || other.kind === 'static' || other.kind === 'prop') return;
    if (other.entity?.agent) sim.stats.bumps = (sim.stats.bumps ?? 0) + 1;
    a.halt = Math.max(a.halt, 4 + 5 * a.mood);
    a.hazard = a.halt + 2;
    a.horn = 0.8;
    a.hits++;
    if (a.hits > 2 && !other.entity?.agent) { a.halt = 0; a.panic = 15; }        // enough: away from here
  }

  function onCrime({ kind, x, z, severity = 1 }) {
    const reach = kind === 'gunfire' || kind === 'shot' || severity >= 2 ? 90 : 45;
    for (const a of sim.agents) {
      sim.point(a, a.X, P);
      if (hyp(P[0] - x, P[1] - z) > reach) continue;
      a.panic = 14 + 8 * a.mood;
      a.halt = 0;
      a.bias = (m) => { const { xs, zs, n } = m.to.track; return hyp(xs[n] - x, zs[n] - z) > hyp(xs[0] - x, zs[0] - z) ? 1 : 0.05; };
    }
  }

  function onRemove(a) {
    if (a.item) { batch.remove(a.item); a.item = 0; }
    if (a.phys) { a.phys.vehicle.agent = null; a.phys.vehicle.despawn(); }
    events.emit('traffic:despawn', { car: a });
  }

  // ---- the train --------------------------------------------------------------------------

  function trainTick(focus) {
    // The timetable goes by the clock, which stands still between two ticks of a frame. Far from any train its crossings can wait a moment, too.
    if (clock === trainAt) return;
    if (!trainNear && ++trainRests % 4) return;
    trainAt = clock; trainNear = false;
    trains.update();
    for (const c of trains.crossings) {
      if (c.closed !== c.was) {
        if (c.was !== undefined || c.closed) events.emit('traffic:crossing', { x: c.x, z: c.z, closed: c.closed });
        c.was = c.closed;
        if (c.closed) ctx.systems.audio?.play?.('bell', { x: c.x, z: c.z });
      }
    }
    if (!physics) return;
    live.clear();
    for (const t of trains.list) {
      for (let i = 0; i < TRAIN.cars; i++) {
        const p = trains.car(t, i, POSE);
        const d = hyp(p.x - focus.x, p.z - focus.z);
        if (d < 2 * RAIL_BODY) trainNear = true; else break;         // the other carriages are no nearer than its own length
        if (!p.shown || d > RAIL_BODY) continue;
        const key = t.id * 8 + i;
        live.add(key);
        let body = trainBodies.get(key);
        turnOf(p, turned);
        if (!body) {
          const { RAPIER } = physics;
          const hull = RAPIER.ColliderDesc.cuboid(TRAIN.width / 2, 1.5, TRAIN.car / 2 - 0.2).setTranslation(0, 2.1, 0).setFriction(0.3).setMass(32000);
          body = physics.createBody({ kind: 'vehicle', type: 'kinematic', x: p.x, y: p.y, z: p.z, rotation: turned, colliders: hull, entity: { train: true, id: t.id } });
          trainBodies.set(key, body);
        } else {
          at.x = p.x; at.y = p.y; at.z = p.z;
          const was = body.translation(speedOf);
          if (hyp(was.x - p.x, was.z - p.z) > 3) physics.setPose(body, { x: p.x, y: p.y, z: p.z, rotation: turned });
          else { body.setNextKinematicTranslation(at); body.setNextKinematicRotation(turned); }
        }
      }
    }
    if (trainBodies.size > live.size) for (const [key, body] of trainBodies) if (!live.has(key)) { physics.removeBody(body); trainBodies.delete(key); }
  }

  function turnOf(p, out) {
    const sy = Math.sin(-p.heading / 2); const cy = Math.cos(p.heading / 2);
    const sp = Math.sin(p.pitch / 2); const cp = Math.cos(p.pitch / 2);
    out.x = cy * sp; out.y = sy * cp; out.z = -sy * sp; out.w = cy * cp;
    return out;
  }

  function drawTrain() {
    if (!trainModel) return;
    shownCars.length = 0;
    const c = ctx.camera.position;
    let n = 0;
    for (const t of trains.list) {
      for (let i = 0; i < TRAIN.cars; i++) {
        const o = carPool[n] ?? (carPool[n] = { pose: {}, index: 0 });
        trains.car(t, i, o.pose);
        if (!o.pose.shown || hyp(o.pose.x - c.x, o.pose.z - c.z) >= TRAIN_SEEN) continue;
        o.index = i;
        shownCars.push(o);
        n++;
      }
    }
    trainModel.draw(shownCars);
  }

  // ---- system -----------------------------------------------------------------------------

  const headlamps = () => (ctx.env?.night ?? 0) > 0.25 || isMurky(ctx.env?.weather) || (ctx.env?.dusk ?? 0) > 0.75;

  function start(focus) {
    for (let i = sim.agents.length - 1; i >= 0; i--) sim.remove(sim.agents[i]);
    parking?.reset();
    lanesAt.x = Infinity; trainAt = NaN; trainNear = true;
    survey(focus);
    gather(1 / 60);
    readClock(0);
    trainTick(focus);
    populate(focus, true);
    parking?.update(1, focus, true);
    started = true;
  }

  const shared = { ctx, get sim() { return sim; }, get signals() { return signals; }, get vehicles() { return vehicles; }, boxes, lamps: headlamps, focus: focusOf, driverOf: (v) => { for (const d of drivers) if (d.vehicle === v) return d; return null; }, release: (d) => { drivers.delete(d); const v = d.vehicle; if (v.alive) { v.owner = null; if (v.driver === 'dummy') v.driver = null; if (v.mode === 'rails') v.despawn(); else parking?.leave(v); } } };

  const traffic = {
    id: 'traffic',

    async init() {
      physics = ctx.systems.physics ?? null;
      vehicles = ctx.systems.vehicles ?? null;
      setting = ctx.config.get('traffic.density', 1);
      signals = new Signals(world, () => clock);
      trains = new Trains(world, () => clock);
      net.crossings = trains.crossings;
      await ctx.scheduler.add(() => net.prepare(), { label: 'traffic.network' });
      sim = new Sim({ net, signals, seed: world.manifest.seed ?? 20260, crossing: (i) => ctx.systems.peds?.onCrossing?.(i) || 0, unseen });
      sim.obstacles = obstacles;
      sim.closed = closed;
      sim.pull = (m) => {                               // towards the player rather than away from him
        const { xs, zs, n } = m.to.track; const f = lanesAt;
        const d0 = hyp(xs[0] - f.x, zs[0] - f.z);
        return d0 > 60 && hyp(xs[n] - f.x, zs[n] - f.z) < d0 ? 1.8 : 1;
      };
      sim.onRemove = onRemove;
      if (ctx.gfx) {
        const [visual, model] = await Promise.all([import('../../vehicles/visual/index.js'), import('./trainmodel.js')]);
        batch = visual.createVehicleBatch(ctx);
        casts = visual.VEHICLE_KNOBS;
        root.add(batch.object3D);
        trainModel = new model.TrainModel(ctx, ctx.config.quality !== 'low');
        root.add(trainModel.object3D);
        ctx.scene.add(root);
      } else batch = BLIND();
      parking = new Parking({ ctx, batch, physics, vehicles, knobs, hidden, closed: (x, z) => [...reserved].some((r) => r.r && hyp(r.x - x, r.z - z) < r.r) });
      events.on('game:ready', () => { ready = true; start(focusOf()); });
      events.on('game:teleport', ({ x, z }) => {
        if (!ready) return;
        const f = focusOf();
        if (hyp(lanesAt.x - x, lanesAt.z - z) > 120 || hyp(f.x - x, f.z - z) > 120) start({ x, z }); else traffic.clearArea(x, z, 9);
      });
      events.on('tile:enter', ({ tile }) => net.tileLoaded(tile.ix, tile.iz));
      events.on('tile:exit', ({ tile }) => { parking.dropTile(tile.ix, tile.iz); });
      events.on('quality:change', () => { lanesAt.x = Infinity; });
      events.on('config:change', ({ key, value }) => { if (key === 'traffic.density') setting = clamp(+value || 0, 0, 2); });
      events.on('crime', onCrime);
      events.on('vehicle:impact', onImpact);
      events.on('player:enterVehicle', ({ vehicle }) => { if (vehicle?.agent) letGo(vehicle); });
      if (physics) {
        offs.push(physics.events.on('contact:start', ({ a, b }) => {
          for (const [x, y] of [[a, b], [b, a]]) if (x.entity?.slot && x.entity.body && y.kind !== 'character' && y.kind !== 'static') parking.wake(x.entity);
        }));
      }
      register();
    },

    fixedUpdate(h) {
      if (!started) return;
      const t0 = performance.now();
      const full = sim.tick % FULL === 0;
      if (full) gather(FULL * h); else goOn(h);
      if (sim.tick % 15 === 0) sirens();
      const focus = focusOf();
      trainTick(focus);
      // Beyond `DISTANT` hands, feet and eyes of a driver work in every other tick.
      const odd = sim.tick & 1;
      for (const a of sim.agents) if (a.phys?.vehicle.alive) { const far = a.phys.vehicle.distant > 1; if (!far || ((a.id ^ odd) & 1)) measure(a, sim, far ? 2 * h : h); }
      sim.step(h);
      const lamps = headlamps();
      for (const a of sim.agents) {
        if (a.phys?.vehicle.alive) { const far = a.phys.vehicle.distant > 1; if (!far || ((a.id ^ odd) & 1)) drive(a, sim, lamps, far ? 2 * h : h); }
        if (a.horn > 0 && !a.sounded) { a.sounded = true; sim.point(a, a.X, P); events.emit('traffic:horn', { x: P[0], z: P[1], type: a.type }); } else if (a.horn <= 0) a.sounded = false;
      }
      for (const d of drivers) d.tick(h);
      if (full) {
        movers.length = 0;
        for (const o of obstacles) if (o.vehicle && !o.agent && !o.still) movers.push(o);
        parking.tick(people, movers);
      }
      tickMs += (performance.now() - t0 - tickMs) * 0.05;
    },

    update(dt) {
      readClock(dt);
      if (!started) return;
      const t0 = performance.now();
      const focus = focusOf();
      round++;
      since += dt;
      if (since >= EVERY) { since = 0; populate(focus); }
      if (vehicles) modes(focus);
      parking.update(dt, focus);
      // ---- those on rails, between two ticks
      const back = (1 - (ctx.time.alpha ?? 1)) / 60;
      const lamps = headlamps() ? 1 : 0; const fog = lamps && isFoggy(ctx.env?.weather) ? 1 : 0;
      const blink = (ctx.time.now * 1.4) % 1 < 0.5 ? 1 : 0;
      for (const a of sim.agents) {
        if (!a.item || (!batch.seen(a.item) && (round + a.id) % REST)) continue;
        const p = poseOf(a, a.X - a.v * back);
        POSE.quaternion = quat;
        batch.setPose(a.item, POSE);
        batch.setWheels(a.item, p.steer, a.spin / WHEEL(a));
        LAMPS.head = lamps; LAMPS.fog = fog; LAMPS.brake = a.brakeLamp ? 1 : 0; LAMPS.reverse = a.reverse > -Infinity ? 1 : 0;
        LAMPS.indL = (a.blinkL || a.hazard > 0) ? blink : 0; LAMPS.indR = (a.blinkR || a.hazard > 0) ? blink : 0;
        batch.setLights(a.item, LAMPS);
      }
      ms += (performance.now() - t0 - ms) * 0.05;
    },

    preRender() {
      if (!started || !ctx.gfx) return;
      drawTrain();
      batch.update(ctx.camera);
      spareFar();
      if (overlay) overlay.draw(net, sim, focusOf());
    },

    dispose() {
      for (const off of offs) off();
      offs = [];
      for (const d of [...drivers]) if (d.owned && d.vehicle.alive) d.vehicle.despawn();
      drivers.clear();
      if (sim) for (let i = sim.agents.length - 1; i >= 0; i--) sim.remove(sim.agents[i]);
      parking?.dispose();
      for (const body of trainBodies.values()) physics.removeBody(body);
      trainBodies.clear();
      overlay?.dispose();
      batch?.dispose();
      trainModel?.dispose();
      ctx.scene?.remove(root);
      started = false;
    },

    // ---- API ------------------------------------------------------------------------------

    /**
     * Lamp of a signal of `world.roads.signals`.
     * @param {number} signal @param {number} group 0 or 1 for vehicles, 2 for pedestrians
     * @returns {'green'|'amber'|'red'|'flash'} `flash` only for group 2: finish, do not start
     */
    signalState: (signal, group) => signals.state(signal, group),
    /** Seconds until that lamp changes. */
    signalRemaining: (signal, group) => signals.remaining(signal, group),

    /** Multiply the number of driving vehicles, 0…4; missions put it back to 1. @returns {number} the value in force */
    density(value) {
      if (value !== undefined) { finite('density', value); scale = clamp(value, 0, 4); }
      return scale;
    },

    /** Take away every driving and parked vehicle of ours within r metres, seen or not. @returns {number} how many */
    clearArea(x, z, r) {
      finite('clearArea', x, z, r);
      let n = 0;
      for (let i = sim.agents.length - 1; i >= 0; i--) {
        const a = sim.agents[i];
        sim.point(a, a.X - a.L / 2, P);
        if (hyp(P[0] - x, P[1] - z) > r + a.L / 2) continue;
        sim.remove(a);
        n++;
      }
      return n + parking.clear(x, z, r);
    },

    /**
     * Keep streets free, for a race or a mission: nobody starts there or turns into them unless he has no other way; who is there drives on.
     * @param {{ edges?: Iterable<number>, x?: number, z?: number, r?: number }} area edge ids, or a circle, or both
     * @returns {() => void} release
     */
    reserve({ edges = [], x = 0, z = 0, r = 0 }) {
      finite('reserve', x, z, r);
      const set = new Set(edges);
      if (r > 0) for (const e of world.roads.edgesNear(x, z, r)) set.add(e);
      const entry = { edges: set, x, z, r };
      reserved.add(entry);
      for (const a of sim?.agents ?? []) { const next = a.segs.slice(a.front + 1).find((p) => p.seg.kind === 'lane' && set.has(p.seg.edge)); if (next) sim.reroute(a); }
      return () => { reserved.delete(entry); };
    },

    /**
     * A driver under orders.
     * @param {string|object} type catalogue id, or a vehicle that exists
     * @param {{ x: number, z: number, y?: number, heading?: number, color?: number, plate?: string, seed?: number, driver?: any }} [o]
     * @returns {Driver} `driveTo`, `follow`, `flee`, `ram`, `stop`, `release`, `vehicle`, `order`, `arrived`, `alive`
     */
    spawnScripted(type, o = {}) {
      const mine = typeof type === 'string';
      if (mine) finite('spawnScripted', o.x, o.z); else if (!type?.alive) throw new TypeError('traffic.spawnScripted: a type or a vehicle that exists');
      const vehicle = mine ? vehicles.spawn(type, { heading: 0, ...o }) : type;
      if (vehicle.agent) letGo(vehicle);
      if (vehicle.slot) { vehicle.slot.vehicle = null; vehicle.slot.full = false; vehicle.slot = null; }
      vehicle.owner = 'traffic.driver';
      vehicle.parked = false;
      vehicle.driver = o.driver ?? vehicle.driver ?? 'dummy';
      const d = new Driver(shared, vehicle, mine);
      d.heading = o.heading ?? 0;
      if (!vehicles.solidAt(o.x ?? vehicle.body.translation().x, o.z ?? vehicle.body.translation().z)) vehicle.setRails(true);
      drivers.add(d);
      return d;
    },

    /**
     * The driver of a vehicle is hit and lets go of the wheel: one of the traffic, one under orders, or a figure of somebody else's. His orders end, the
     * figure sinks in its seat, the vehicle rolls out and belongs to nobody. Emits `traffic:driverDown { vehicle }`.
     * @returns {boolean} false: nobody drives it, or the player does
     */
    knockOut(vehicle) {
      if (!vehicle?.alive || !vehicle.driver || vehicle === ctx.systems.player?.vehicle) return false;
      if (vehicle.mode === 'rails') {                    // out of everybody's reach: no body to roll out
        if (!solid({ wb: vehicle.spec.dims.wheelbase }, vehicle.body.translation(at).x, at.z, headingOf(vehicle))) return false;
        vehicle.setRails(false);
      }
      const mine = Boolean(vehicle.agent) || vehicle.owner === 'traffic.driver';
      if (vehicle.agent) letGo(vehicle);
      for (const d of [...drivers]) if (d.vehicle === vehicle) d.release();
      vehicle.slump();
      if (mine) { vehicle.owner = null; parking.leave(vehicle); }
      events.emit('traffic:driverDown', { vehicle });
      return true;
    },

    /** Give a vehicle of the traffic away: its driver stops being one of ours and nobody removes it while it has a driver. */
    release: (vehicle) => { if (vehicle.agent) letGo(vehicle); },

    /**
     * Driving vehicles near a point, on rails or real, for pedestrians and the map.
     * @param {object[]} [out] an array of an earlier call: its entries are written over
     * @returns {{ x, z, heading, speed, length, width, type, vehicle }[]} `out`, or a new array
     */
    carsNear(x, z, r, out = []) {
      let n = 0;
      for (const a of sim?.agents ?? NOBODY) {
        const p = a.body ?? sim.pose(a, a.X, BOXPOSE);
        if (hyp(p.x - x, p.z - z) > r) continue;
        const o = out[n] ??= { x: -0, z: -0, heading: -0, speed: -0, length: -0, width: -0, type: '', vehicle: null };
        o.x = p.x; o.z = p.z; o.heading = p.heading; o.speed = a.v; o.length = a.L; o.width = a.hw * 2; o.type = a.type; o.vehicle = a.phys?.vehicle ?? null;
        n++;
      }
      out.length = n;
      return out;
    },

    /** The agent that drives a vehicle, or null. */
    agentOf: (vehicle) => vehicle?.agent ?? null,

    /** Where the railway crosses a street at grade: `{ x, z, edge, s, closed }`, live. */
    get levelCrossings() { return trains?.crossings ?? []; },

    /** Trains there are now: `{ id, x, y, z, heading, speed, stopped, station }`. */
    trains() {
      return (trains?.list ?? []).map((t) => { const p = trains.car(t, 0, {}); return { id: t.id, x: p.x, y: p.y, z: p.z, heading: p.heading, speed: t.v, stopped: t.stopped, station: t.station, shown: p.shown }; });
    },

    /** Counts and costs. */
    stats() {
      const s = sim.stats;
      return {
        cars: sim.agents.length, wanted: wanted(), real: sim.agents.filter((a) => a.phys).length, parked: parking.count, parkedBodies: parking.bodies,
        parkedReal: [...parking.records.values()].filter((r) => r.vehicle).length, loose: parking.loose.length, drivers: drivers.size, trains: trains.list.length, lanes: net.lanes.size,
        meanSpeed: s.seconds ? s.distance / s.seconds : 0, ...s, tickMs, frameMs: ms,
      };
    },

    /** For tests and debugging: the simulation itself. Not for other systems. */
    get _sim() { return sim; },
    get _net() { return net; },
    get _parking() { return parking; },
  };

  function register() {
    const { debug } = ctx;
    debug.register('traffic.stats', () => traffic.stats());
    debug.register('traffic.show', (on) => {
      const want = on ?? !overlay;
      if (want && !overlay && ctx.gfx) import('./overlay.js').then((m) => { overlay = new m.Overlay(ctx, root); });
      if (!want && overlay) { overlay.dispose(); overlay = null; }
      return want;
    });
    debug.register('traffic.at', (x, z, r = 30) => traffic.carsNear(x, z, r).map(({ vehicle, ...c }) => ({ ...c, real: Boolean(vehicle) })));
    debug.register('traffic.agents', () => sim.agents.map((a) => ({ id: a.id, type: a.type, v: a.v, reason: a.reason, still: a.still, real: Boolean(a.phys), off: a.off - a.lat })));
    debug.register('traffic.signals', () => signals.clocks.map((c) => ({ x: c.x, z: c.z, junction: c.junction, groups: [0, 1, 2].map((g) => signals.state(c.members[0], g)) })));
    debug.register('traffic.train', () => traffic.trains());
    debug.register('traffic.density', (v) => traffic.density(v));
    debug.register('traffic.clear', (x, z, r) => traffic.clearArea(x, z, r));
    debug.register('traffic.force', (n = null) => { forced = n; return n; });
    debug.register('traffic.visible', (reach = 200) => {
      const c = ctx.camera.position;
      const out = { moving: 0, parked: 0, within25: 0 };
      const look = (x, y, z, kind) => {
        const d = hyp(x - c.x, y - c.y, z - c.z);
        if (d > reach || hidden(x, y + 0.6, z)) return;
        out[kind]++;
        if (d < 25) out.within25++;
      };
      for (const a of sim.agents) { const p = a.body ?? poseOf(a, a.X); look(p.x, p.y, p.z, 'moving'); }
      for (const r of parking.records.values()) if (r.full && r.pose && (r.item || r.vehicle)) look(r.pose.x, r.pose.y, r.pose.z, 'parked');
      return out;
    });
    debug.register('traffic.collisions', (slack = 0.1) => sim.collisions(slack).map(([a, b]) => [a.id, b.id]));
  }

  return traffic;
}

/** Refuse what is no number where it is asked for, not some ticks later. */
function finite(what, ...values) {
  for (const v of values) if (!Number.isFinite(v)) throw new RangeError(`traffic.${what}: ${v} is no finite number`);
}

const HIDE = { out: { collider: null, tag: null, distance: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 } } };
const NONE = { x: 0, y: 0, z: 0 };
const NOBODY = [];
/** Pedestrians in these states sit, talk or wait: they step out of nobody's way and into nobody's. */
const AT_REST = new Set(['stay', 'settle', 'busy', 'kerb']);
const BOXPOSE = {};
const LAMPS = { head: 0, fog: 0, brake: 0, reverse: 0, indL: 0, indR: 0, siren: 0 };
const WHEEL = (a) => a.spec.dims.wheelRadius;

/** Stands in for the picture where there is none (Node). */
const BLIND = () => ({ n: 0, add() { return ++this.n; }, remove() { return true; }, setPose() {}, setWheels() {}, setLights() {}, setOccupants() {}, seen() { return true; }, update() {}, dispose() {} });

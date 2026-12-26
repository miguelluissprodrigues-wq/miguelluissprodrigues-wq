/**
 * police — patrols, pursuit, road blocks, officers on foot, arrest (GAME_DESIGN 5, 7.11; exact API in docs/systems/police.md).
 *
 * Public: `sees`, `units`, `officers`, `blocks`, `unitOf`, `isOfficer`, `spawnUnit`, `arrest`, `forget`, `suspend`, `stats`.
 * Emits `police:spawn { unit }`, `police:gone { unit }`, `police:order { by }`, `police:block { x, z, level, exit }`, `police:arrest { level, fine }`; tells `heat` who
 * sees the player and of `failToStop`, `officerPunch`, `officerDown`.
 * Consumes `game:ready`, `game:teleport`, `heat:change`, `player:enterVehicle`, `player:attack`, `player:respawn`, `vehicle:despawn`, `combat:hit`, `contact:start` of physics.
 * Needs `physics vehicles traffic player heat`; null-checked: `characters combat environment audio ui map`. Tier knobs: `tierRow` in src/content/police.js; `police.units` for the pace keeper.
 *
 * Files: `unit.js` a vehicle and its crew, `officer.js` somebody on foot, `pursuit.js` and `roads.js` the arithmetic, `block.js` road blocks and spikes,
 * `kit.js` what is drawn, `heli.js`, `strings.js`.
 */
import { Group, Vector3 } from 'three';
import { CHECK, CRIMES, HEAT, KINDS, PLAN, POLICE, POSTS, RESPONSE, STOP, tierRow } from '../../content/police.js';
import { money } from '../../ui/format.js';
import { Block } from './block.js';
import { Heli } from './heli.js';
import { hyp } from './helm.js';
import { Kit } from './kit.js';
import { Memory } from './memory.js';
import { Officer } from './officer.js';
import { Plan, against } from './plan.js';
import { Powers } from './powers.js';
import { Trail, arrestMeter, givePlaces, grabMeter } from './pursuit.js';
import { blockSpot, entries, exits, pointOn, predict } from './roads.js';
import { Squad } from './squad.js';
import { Stop } from './stop.js';
import { COUNT, STRINGS } from './strings.js';
import { part, temperOf } from './temper.js';
import { Unit } from './unit.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const PEOPLE = 130;                      // m round him in which people on foot are looked out for
const WALKER = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, hl: 0.9, hw: 0.9, vehicle: null };
const PEEP = [[0.5, 0], [1.6, 0], [1, 2], [1, -2]];     // up, sideways: points of a vehicle that a look from the camera could meet
const EVERY = 0.5;                       // s between two decisions about who is needed
const at = { x: 0, y: 0, z: 0 }; const vel = { x: 0, y: 0, z: 0 }; const eye = { x: 0, y: 0, z: 0 }; const dir = { x: 0, y: 0, z: 0 };
const view = new Vector3(); const door = {}; const quat = { x: 0, y: 0, z: 0, w: 1 }; const STILL = { x: 0, y: 0, z: 0 };

export default function create(ctx) {
  const { world, events, systems } = ctx;
  const root = new Group(); root.name = 'police'; root.userData.world = world;
  const units = []; const officers = []; const blocks = []; const offs = [];
  const trail = new Trail(POLICE.crumbs);
  let physics = null; let vehicles = null; let traffic = null; let player = null; let heat = null;
  let kit = null; let liveries = null; let heli = null; let random = () => 0.5;
  let started = false; let since = 0; let ticks = 0; let plans = 0; let ms = 0; let slow = 0;
  let sees = false; let known = null;                    // what they know him by: a vehicle, or 'foot'
  let wait = 0; let blockWait = 0; let exitWait = 0; let exitAt = 0; let meter = 0; let busy = false;
  const quiet = new Set();                               // who keeps them away: one token for each `suspend`
  let stop = null;                                       // the stop that is under way (`stop.js`), at level 1 or a check at level 0
  let stops = 0;                                         // small offences that ended in a word or a fine
  let offence = null;                                    // the last small one
  const memory = new Memory(); let mind = null; let told = ''; let checked = -Infinity; let gunAt = -Infinity; let spotted = 0; let asking = null;
  const taken = new WeakSet();                           // vehicles he has stolen
  let plan = null; let planT = 0; let cutT = 0; let queue = []; let ways = [];
  let hands = 0; let lineAt = -9; let missed = 0; let show = null; let look = 0;
  let way = [];                                          // where he will probably drive
  const him = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, heading: 0, vehicle: null, foot: true, wrong: false };
  let row = null; let rowOf = ''; let shed = 0;          // `shed`: by the pace keeper
  const tier = () => { const { quality } = ctx.config; if (!row || rowOf !== quality) { rowOf = quality; row = tierRow(quality, Boolean(ctx.config.phone), shed); } return row; };
  const rules = () => RESPONSE[heat?.level ?? 0];
  /** A figure of the year, today's when there is no system `era`. */
  const year = (name, other) => ctx.era?.number?.(name, other) ?? other;
  const fineAt = (level) => ctx.era?.money?.('fines')?.[level] ?? HEAT.fines[level];
  const badge = () => heat?.badge ?? null;
  /** He carries the badge, and nobody has a reason yet to treat him as somebody else. */
  const colleague = () => Boolean(badge()?.trusted);
  const night = () => 1 - (1 - POLICE.night) * (ctx.env?.night ?? 0);

  // ---- what stands and drives about -----------------------------------------------------------

  const boxes = []; const pool = []; const rails = []; const railPool = []; const cars = []; let boxAt = -1; let railAt = -99;
  const people = []; const peoplePool = []; let peopleAt = -9;
  /** Boxes of all vehicles, once a tick and only when somebody asks. */
  function gather() {
    if (boxAt === ticks) return; boxAt = ticks;
    let n = 0;
    const all = vehicles.list;
    for (let i = 0; i < all.length; i++) {
      const v = all[i];
      if (!v.body || !physics.isAlive(v.body)) continue;
      const p = v.body.translation(at); if (Math.abs(p.x - him.x) > 360 || Math.abs(p.z - him.z) > 360) continue;
      const q = v.body.rotation(quat); const { dims } = v.spec; const mid = dims.wheelbase / 2 + dims.overhangF - dims.length / 2;
      const o = pool[n] ?? (pool[n] = {}); n++;
      const h = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
      o.x = p.x + Math.sin(h) * mid; o.z = p.z - Math.cos(h) * mid; o.heading = h; o.hl = dims.length / 2; o.hw = dims.width / 2; o.vehicle = v;
      const u = v.body.isSleeping() ? STILL : v.body.linvel(vel); o.vx = u.x; o.vz = u.z;
    }
    for (let i = 0; i < officers.length; i++) {          // their own people on foot: nobody runs his colleague over
      const c = officers[i]; const o = pool[n] ?? (pool[n] = {}); n++; const v = c.down ? 0 : c.speed;
      o.x = c.x; o.z = c.z; o.heading = c.heading; o.hl = o.hw = 0.75; o.vehicle = null; o.vx = Math.sin(c.heading) * v; o.vz = -Math.cos(c.heading) * v;
    }
    boxes.length = 0; for (let i = 0; i < n; i++) boxes.push(pool[i]);
    if (ticks - railAt >= 12) {                          // those on rails are far away and keep their line
      railAt = ticks; rails.length = 0;
      for (const c of traffic.carsNear(him.x, him.z, 340, cars)) {
        if (c.vehicle) continue;
        const o = railPool[rails.length] ?? (railPool[rails.length] = { vehicle: null }); rails.push(o);
        o.x = c.x; o.z = c.z; o.heading = c.heading; o.vx = Math.sin(c.heading) * c.speed; o.vz = -Math.cos(c.heading) * c.speed; o.hl = c.length / 2; o.hw = c.width / 2;
      }
    } else for (let i = 0; i < rails.length; i++) { const o = rails[i]; o.x += o.vx / 60; o.z += o.vz / 60; }
    for (let i = 0; i < rails.length; i++) boxes.push(rails[i]);
    crowd(); for (let i = 0; i < people.length; i++) boxes.push(people[i]);
    if (him.foot) { WALKER.x = him.x; WALKER.z = him.z; WALKER.vx = him.vx; WALKER.vz = him.vz; boxes.push(WALKER); }
  }
  /** People on foot round him, six times a second; between that they go on as they went. */
  function crowd() {
    const l = systems.peds?.list; if (!l) { people.length = 0; return; } const t = ticks - peopleAt;
    if (t < 10) { for (let i = 0; i < people.length; i++) { const o = people[i]; const p = o.ped; o.x = p.x; o.z = p.z; } return; }
    peopleAt = ticks; people.length = 0;
    for (let i = 0; i < l.length; i++) {
      const p = l[i]; if (p.vehicle || Math.abs(p.x - him.x) > PEOPLE || Math.abs(p.z - him.z) > PEOPLE) continue;
      const o = peoplePool[people.length] ?? (peoplePool[people.length] = { hl: 0.55, hw: 0.55, vehicle: null, ped: null, x: 0, z: 0, vx: 0, vz: 0, heading: 0 }); people.push(o);
      o.ped = p; o.x = p.x; o.z = p.z; o.heading = p.h; const v = p.speed ?? 0; o.vx = Math.sin(p.h) * v; o.vz = -Math.cos(p.h) * v;
    }
  }

  // ---- seeing ---------------------------------------------------------------------------------

  const solid = (collider) => { const { source } = physics.tagOf(collider); return source !== 'prop' && source !== 'tree' && source !== 'kerb'; };
  const notKerb = { filter: (collider) => physics.tagOf(collider).source !== 'kerb' }; let hull = null;
  const cast = { filter: solid, out: {} }; const plain = { out: {} };
  function free(x, y, z, tx, ty, tz) {
    eye.x = x; eye.y = y; eye.z = z; dir.x = tx - x; dir.y = ty - y; dir.z = tz - z;
    const l = hyp(dir.x, dir.y, dir.z);
    if (l < 0.8) return true;
    // A filter is asked of every collider along the ray: only when a post or a tree is the first thing in the way.
    const { TERRAIN, STATIC } = physics.GROUPS; const hit = physics.raycast(eye, dir, l - 0.4, TERRAIN | STATIC, plain);
    if (!hit) return true;
    if (solid(hit.collider)) return false;
    return !physics.raycast(eye, dir, l - 0.4, TERRAIN | STATIC, cast);
  }

  /** How well is he known in what he drives or wears now? */
  const familiar = () => (known === null || known === (him.vehicle ?? 'foot') ? 1 : POLICE.unknown);

  /** Is he in range, and where one looks? Whether anything solid is between is known already. @param {{ x, y, z, heading }} who @param {{ sight, back }} def */
  function canSee(who, def, wide = 1.25) {
    const dx = him.x - who.x; const dz = him.z - who.z; const d = hyp(dx, dz);
    const ahead = Math.abs(wrap(Math.atan2(dx, -dz) - who.heading)) < wide;
    const range = (ahead ? def.sight : def.back) * night() * (heat.level && d > 12 ? familiar() : 1) * (him.foot && player.crouching ? POLICE.crouch : 1);
    return d <= range && player.state !== 'down';
  }

  function lookOut() {
    let any = false; const every = heat.level || stop ? POLICE.look : 2 * POLICE.look;      // at peace half as often
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if ((ticks + i) % every === 0 && u.vehicle.alive) {
        u.d = hyp(him.x - u.x, him.z - u.z);
        const awake = u.vehicle.driver || u.mode === 'block';
        u.clear = u.d < 110 && free(u.x, u.y + 1.3, u.z, him.x, him.y + (him.foot ? 1.3 : 1.1), him.z);
        u.open = Boolean(heat.level || stop) && u.clear && u.d < 42 && free(u.x, u.y + 0.55, u.z, him.x, him.y + 0.6, him.z);
        u.sees = Boolean(awake) && u.clear && u.mode !== 'lost' && canSee(u, u.def);
      }
      any ||= u.sees && u.vehicle.alive;
    }
    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];
      if ((ticks + i * 2 + 3) % every === 0) {
        o.d = hyp(him.x - o.x, him.z - o.z);
        o.clear = o.d < 60 && free(o.x, o.y + 1.6, o.z, him.x, him.y + (him.foot ? 1.35 : 1.0), him.z);
        o.sees = o.clear && !o.down && canSee(o, o.def, 1.4);
      }
      any ||= o.sees && !o.down;
    }
    if (heli?.sees) any = true;
    sees = any && !busy;
  }

  /** Could the camera see a vehicle appear or go here? */
  function hidden(x, y, z, far = tier().appear) {
    const c = ctx.camera;
    if (!c?.position) return true;
    const dx = x - c.position.x; const dy = y + 0.8 - c.position.y; const dz = z - c.position.z; const d = hyp(dx, dy, dz);
    if (d > far) return true;
    if (d > 14 && c.getWorldDirection) {
      c.getWorldDirection(view);
      const half = Math.atan(Math.tan(((c.fov ?? 60) * Math.PI) / 360) * Math.hypot(1, c.aspect ?? 1)) + 0.08 + 4 / d;
      if ((dx * view.x + dy * view.y + dz * view.z) / d < Math.cos(Math.min(half, 2.6))) return true;
    }
    if (d < 45) return false;
    for (const [up, s] of PEEP) {
      if (free(c.position.x, c.position.y, c.position.z, x - (dz / d) * s, y + up, z + (dx / d) * s)) return false;
    }
    return true;
  }

  // ---- units come and go ----------------------------------------------------------------------

  /** Somebody of the force: there are two dozen faces of each kind, so one meets them again. */
  const face = () => 1 + Math.floor(random() * 24);
  const typeOf = (def) => {
    for (const t of def.prefer) { try { if (vehicles.specOf(t)) return t; } catch { /* not in the catalogue yet */ } }
    return def.vehicle[Math.floor(random() * def.vehicle.length)];
  };

  /**
   * A unit at a place. @param {string} kind @param {{ x, z, y?, heading }} o @param {{ driver?: boolean, speed?: number }} [how]
   * @returns {Unit}
   */
  function make(kind, o, { driver = true, speed = 0 } = {}) {
    const def = KINDS[kind];
    if (!def?.vehicle) throw new RangeError('police: no vehicle for ' + kind);
    const type = typeOf(def);
    const dressed = liveries?.[def.livery]?.includes(type) && vehicles.specOf(type).service !== 'police';
    const color = (dressed && def.livery === 'police' ? undefined : def.color) ?? (def.colors && def.colors[Math.floor(random() * def.colors.length)]);
    const place = { x: o.x, z: o.z, ...(Number.isFinite(o.y) ? { y: o.y } : {}), heading: o.heading, seed: 1 + Math.floor(random() * 900), ...(color === undefined ? {} : { color }) };
    let d = null; let vehicle;
    if (driver) { d = traffic.spawnScripted(type, place); vehicle = d.vehicle; if (speed && vehicle.mode !== 'rails') vehicle.setSpeed(speed); } else { vehicle = vehicles.spawn(type, { ...place, parked: true }); vehicle.owner = 'police'; }
    vehicle.locked = false;
    const unit = new Unit(sys, kind, vehicle, d, [face(), face(), face()]);
    unit.d = hyp(him.x - unit.x, him.z - unit.z);
    if (dressed && vehicle.visual?.setLivery) vehicle.visual.setLivery(def.livery); else kit?.dress(unit, vehicles.specOf(type).service === 'police');
    units.push(unit);
    events.emit('police:spawn', { unit });
    return unit;
  }

  function remove(unit) {
    const i = units.indexOf(unit);
    if (i >= 0) units.splice(i, 1);
    kit?.undress(unit);
    if (stop?.unit === unit) endStop();
    for (const o of officers) if (o.unit === unit) o.unit = null;
    unit.drop();
    if (unit.vehicle.alive && unit.vehicle.owner !== 'player' && player.vehicle !== unit.vehicle) unit.vehicle.despawn();
    events.emit('police:gone', { unit });
  }

  /** Enter the scene somewhere out of sight. @returns {Unit|null} */
  function enter(kind, near, far, fits = null) {
    const def = KINDS[kind]; const p = heat.level && !sees ? heat.last : him;
    const c = { x: p.x, z: p.z, heading: him.heading };
    for (const q of entries(world, c, near, far, random, { main: def.mainRoads, tries: 8 })) {
      const mine = hyp(q.x - him.x, q.z - him.z);
      if (mine < near * 0.8) continue;
      const ahead = Math.abs(wrap(Math.atan2(q.x - him.x, him.z - q.z) - him.heading));
      if (him.speed > 4 && ahead < POLICE.spawn.ahead && mine < 160) continue;                       // never before his bumper
      if (him.speed > 8 && ahead > 2 && random() < 0.65) continue;                                   // from behind he would never catch up
      if (!hidden(q.x, q.y, q.z) || vehicles.nearest(q.x, q.z, POLICE.spawn.clear) || (traffic.carsNear(q.x, q.z, POLICE.spawn.clear).length > 0) || (fits && !fits(q))) continue;
      return make(kind, q, { speed: heat.level ? 13 : 6 });
    }
    return null;
  }

  function officer(kind, o) {
    if (officers.length >= tier().officers) return null;
    const one = new Officer(sys, kind, { seed: face(), ...o });
    one.d = hyp(him.x - one.x, him.z - one.z);
    officers.push(one);
    return one;
  }

  function dismiss(one, seconds = 1.2) { const i = officers.indexOf(one); if (i >= 0) officers.splice(i, 1); if (stop?.officer === one) stop.officer = null; one.leave(seconds); }

  /** Somebody gets out. */
  function getOut(unit) {
    if (unit.v > 1.6 || officers.length >= tier().officers) return null;
    let seat = -1;
    for (let i = 1; i < unit.vehicle.seats.length; i++) if (unit.vehicle.seats[i].occupant === 'dummy') { seat = i; break; }
    const solo = seat < 0 && unit.def.crew === 1 && unit.vehicle.driver && Math.abs(unit.v) < 0.4;       // the rider of a motorcycle gets off
    if (solo) seat = 0; else if (seat < 0 || unit.out.filter((o) => o.alive).length >= unit.def.out) return null;
    unit.door(seat, door);
    if (physics.raycast({ x: unit.x, y: unit.y + 1, z: unit.z }, { x: door.x - unit.x, y: 0, z: door.z - unit.z }, hyp(door.x - unit.x, door.z - unit.z) + 0.3, physics.GROUPS.STATIC, cast)) return null;
    const one = officer(unit.kind, { x: door.x, y: physics.groundAt(door.x, door.z, unit.y + 1.4), z: door.z, heading: door.heading, unit, seed: unit.crew[Math.min(seat, unit.crew.length - 1)] });
    if (!one) return null;
    unit.vehicle.setOccupant(seat, null);
    if (solo) unit.stop();
    one.seat = seat;
    one.play('exitCar', { side: door.side === 'R' ? 'R' : 'L', fade: 0, speed: 2, time: 0.75 });
    unit.out.push(one);
    systems.audio?.play?.('door.close', { x: door.x, y: unit.y + 1, z: door.z, delay: 0.5 });
    return one;
  }

  /** Back to the vehicle, and in. @returns {boolean} done */
  function getIn(one) {
    const { unit } = one;
    if (!unit?.fit || unit.vehicle.driver === null && one.seat !== 0 || unit.vehicle.seats[one.seat].occupant) { one.unit = null; return false; }
    unit.door(one.seat, door);
    const d = hyp(door.x - one.x, door.z - one.z);
    if (d > 40 || Math.abs(unit.v) > 5) { one.unit = null; return false; }
    if (d < 1) { unit.vehicle.setOccupant(one.seat, 'dummy'); unit.out = unit.out.filter((o) => o !== one); dismiss(one, 0); return true; }
    one.go(door.x, door.z, POLICE.officer.run * 0.8, 0.5);
    return false;
  }

  const calling = () => units.filter((u) => u.fit && u.mode !== 'block' && u.mode !== 'free' && u.mode !== 'stop');

  /** Who is needed, who is not. Twice a second. */
  function director() {
    const { level } = heat; const r = rules(); const t = tier();
    const moving = calling();
    // ---- those that have become useless
    for (const u of [...units]) {
      if (u.mode === 'free' || u.mode === 'stop') continue;
      const far = u.d > POLICE.lostAt || (u.d > POLICE.leave && hidden(u.x, u.y, u.z, t.appear * 1.1));
      const idle = !u.fit || u.mode === 'leave' || u.mode === 'lost';
      if ((u.mode === 'block' && !blocks.some((b) => b.units.includes(u)) && far) || (u.mode !== 'block' && ((idle && far) || u.d > POLICE.lostAt || !u.vehicle.alive || (u.mode === 'patrol' && u.d > t.appear * 1.35)))) remove(u);
    }
    for (const o of [...officers]) {
      if (o.post || o.unit?.fit || o.free || o === stop?.officer) continue;
      const bored = level === 0 || (!o.sees && o.d > POLICE.officer.forget);
      if ((bored && o.d > 35 && hidden(o.x, o.y, o.z, 70)) || o.d > 130 || (o.down && o.lies === Infinity && o.age > 12 && o.d > 18)) dismiss(o);
    }
    if (busy || quiet.size) return;
    remember();
    // ---- the town at peace: a patrol or two, and somebody on foot at a public place
    if (!level) {
      for (const u of moving) if (u.mode !== 'patrol' && u.mode !== 'leave') standDown(u);
      if (moving.filter((u) => u.mode === 'patrol').length < t.patrols && units.length < t.patrols + 2) { const u = enter('patrol', t.appear * 0.55, t.appear * 1.05); if (u) u.mode = 'patrol'; }
      posts();
      return;
    }
    posts();
    // ---- an alert: who is near comes first, then others are sent
    // The vehicles of a second block are taken from those that drive after him, never below three: two ways are closed at the price of one.
    const across = blocks.filter((b) => !b.exit); const full = Math.max(1, t.units[Math.min(level, 5)] + year('police.units', 0));
    const cap = Math.max(Math.min(full, 3), full - across.slice(1).reduce((n, b) => n + b.units.length, 0));
    let active = moving.filter((u) => u.mode !== 'leave' && u.mode !== 'patrol').length;
    for (const [kind, most] of Object.entries(r.units)) {
      let have = moving.filter((u) => u.kind === kind && u.mode !== 'leave' && u.mode !== 'patrol').length;
      for (const u of [...moving].sort((a, b) => a.d - b.d)) if (have < most && active < cap && u.kind === kind && (u.mode === 'patrol' || u.mode === 'leave') && u.d < 320) { call(u); have++; active++; }
    }
    wait -= EVERY;
    if (wait <= 0 && active < cap) {
      const need = Object.entries(r.units).map(([kind, most]) => ({ kind, lack: most - moving.filter((u) => u.kind === kind && u.mode !== 'leave' && u.mode !== 'patrol').length })).filter((n) => n.lack > 0);
      if (need.length) {
        need.sort((a, b) => b.lack / r.units[b.kind] - a.lack / r.units[a.kind]);
        const u = enter(need[0].kind, POLICE.spawn.near, Math.min(POLICE.spawn.far, (ctx.config.knobs?.lod0Radius ?? 300) * 0.97));
        if (u) { call(u); active++; wait = r.every * (0.8 + 0.4 * random()) * year('police.delay', 1); } else wait = 0.5;
      }
    }
    // ---- left behind, or too many for the level
    for (const u of moving) if (u.mode === 'chase' && u.d > 250 && !u.sees && him.speed > 6 && moving.some((o) => o !== u && o.d < 90)) standDown(u);
    let over = active - cap;
    for (const u of [...moving].sort((a, b) => b.d - a.d)) if (over > 0 && u.mode !== 'patrol' && u.mode !== 'leave' && u.d > 60) { standDown(u); over--; }
    // ---- road blocks
    blockWait -= EVERY;
    if (r.block && across.length < r.block && blockWait <= 0 && him.vehicle && him.speed > 8 && heat.state === 'seen') { if (setBlock(r)) blockWait = across.length + 1 < r.block ? POLICE.block.pair : r.blockEvery; else blockWait = 0; }      // else look again in half a second: on Low only some twenty metres of a straight road are both solid and out of sight
    exitWait -= EVERY;
    if (r.close && him.vehicle && exitWait <= 0) closeExits(r, t.closed);
  }

  function call(u) { u.mode = 'chase'; u.siren = true; u.arrived = false; }

  function standDown(u) { u.mode = 'leave'; u.siren = false; u.to = null; u.goal = null; }

  function setBlock(r) {
    // On the likeliest way out that is still open, then on the second.
    for (const w of ways.length ? ways : [way]) {
      if (blocks.some((b) => !b.exit && w.some((p) => b.edges.includes(p.edge)))) continue;
      const spot = blockSpot(world, w, POLICE.block, (q) => vacant(q, 90)); if (spot) { place(spot, r); return true; }
    }
    return false;
  }

  function place(spot, r, exit = false) {
    const b = new Block(sys, spot, r, { make, officer, kit, traffic, random, exit });
    blocks.push(b);
    events.emit('police:block', { x: spot.x, z: spot.z, level: heat.level, exit });
    return b;
  }

  /** May a block stand here: ground to stand on, nobody there, no other block near, out of sight over all its width, and a way through the gap? */
  function vacant(q, apart) {
    const r = q.width / 2 + 4;
    if (!vehicles.solidAt(q.x, q.z) || vehicles.nearest(q.x, q.z, r + 3) || traffic.carsNear(q.x, q.z, r + 3, cars).length || blocks.some((b) => hyp(b.x - q.x, b.z - q.z) < apart)) return false;
    const c = Math.cos(q.heading); const n = Math.sin(q.heading); const y = physics.groundAt(q.x, q.z);
    for (const s of [0, -1, 1]) { const k = s * (q.width / 2 - 1.5); if (!hidden(q.x + c * k, y, q.z + n * k)) return false; }
    q.side = opening(q);
    return q.side !== 0;
  }

  /** At which edge is there nothing solid in the gap? −1, 1, or 0 for neither. */
  function opening(q) {
    const { gap } = POLICE.block; const c = Math.cos(q.heading); const n = Math.sin(q.heading); const first = random() < 0.5 ? -1 : 1;
    for (const side of [first, -first]) {
      let clear = true;
      for (const e of [-1, 0, 1]) {
        const k = side * (q.width / 2 + 0.2 - gap / 2) + e; const x = q.x + c * k; const z = q.z + n * k;
        const ax = x - n * 14; const az = z + c * 14; const bx = x + n * 14; const bz = z - c * 14; const ay = physics.groundAt(ax, az) + 0.7;
        dir.x = bx - ax; dir.y = physics.groundAt(bx, bz) + 0.7 - ay; dir.z = bz - az; eye.x = ax; eye.y = ay; eye.z = az;
        if (physics.raycast(eye, dir, hyp(dir.x, dir.y, dir.z), physics.GROUPS.STATIC)) { clear = false; break; }
      }
      if (clear) return side;
    }
    return 0;
  }

  /** Level 5: the streets that lead away from him are closed one after the other; a few are looked at at a time. */
  function closeExits(r, most) {
    exitWait = 1;
    if (blocks.reduce((n, b) => n + (b.exit ? 1 : 0), 0) >= most) return;
    const [near, far] = POLICE.block.ahead; const list = exits(world, him.x, him.z, near, far);
    if (exitAt >= list.length) exitAt = 0;
    for (let k = 0; k < 5 && exitAt < list.length; k++) {
      const p = list[exitAt++];
      if (blocks.some((b) => b.edges.includes(p.edge))) continue;
      const spot = blockSpot(world, [p], POLICE.block, (q) => vacant(q, 80));
      if (!spot) continue;
      place(spot, r, true); exitAt = 0;
      return;
    }
  }

  /** Officers who stand about at public places. */
  function posts(open = false) {
    const t = tier();
    for (const o of [...officers]) if (o.post && hyp(o.post.x - him.x, o.post.z - him.z) > 140 && hidden(o.x, o.y, o.z, 90)) dismiss(o, 0);
    if (officers.filter((o) => o.post).length >= t.posts) return;
    for (const id of POSTS) {
      const a = world.anchor(id);
      if (!a || officers.some((o) => o.post && o.post.id !== id)) continue;
      const d = hyp(a.x - him.x, a.z - him.z);
      if (d > 105) continue;
      const first = officers.filter((o) => o.post).length;
      for (let k = 0, i = first; k < 14 && i < t.posts; k++) {
        // Beside the place, not on it: it is where others stand and wait.
        const h = a.heading + 2.1 + k * 2.4 + random() * 0.8; const r = 7 + 6 * random();
        const x = a.x + Math.sin(h) * r; const z = a.z - Math.cos(h) * r;
        const y = physics.groundAt(x, z, a.y + 1.6);
        if (Math.abs(y - a.y) > 1 || !vehicles.solidAt(x, z) || !free(a.x, a.y + 0.9, a.z, x, y + 0.9, z) || road(x, z)) continue;
        const mine = hyp(x - him.x, z - him.z);
        if (mine < 7 || officers.some((o) => hyp(o.x - x, o.z - z) < 1.5) || (!open && !hidden(x, y, z, 75))) continue;
        const o = officer('foot', { x, y, z, heading: a.heading + i });
        if (!o) return;
        o.post = { id, x, z, y, cx: a.x, cz: a.z, t: 4 + random() * 6 }; i++;
      }
      return;
    }
  }
  const road = (x, z) => { const s = world.surfaceAt(x, z); const { asphalt, cobble, track } = world.ids.surface; return s === asphalt || s === cobble || s === track; };

  // ---- what units and officers do -------------------------------------------------------------

  /** Where to meet somebody who is `d` metres off. */
  const meeting = {};
  function meet(d) {
    if (heat.state !== 'seen') return heat.zone ?? heat.last;
    const q = way.length && him.vehicle ? pointOn(world, way, Math.min(him.speed * clamp(d / 28, 0, 7), 260)) : null;
    meeting.x = q?.x ?? him.x; meeting.z = q?.z ?? him.z; meeting.y = q ? undefined : him.y;
    return meeting;
  }

  function drivers(h) {
    const { level, state } = heat; const seen = state === 'seen';
    if (seen && him.vehicle && ticks % 20 === 0) {
      const near = units.filter((u) => u.fit && (u.mode === 'chase' || u.mode === 'search') && u.d < 60);
      if (near.length) {
        const fx = Math.sin(him.heading); const fz = -Math.cos(him.heading);
        const places = givePlaces(near.map((u) => ({ along: (u.x - him.x) * fx + (u.z - him.z) * fz, side: -(u.x - him.x) * fz + (u.z - him.z) * fx, role: u.def.role })), Boolean(rules().box) && him.speed < 24);
        near.forEach((u, i) => { u.place = places[i]; });
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      // Far off, and in a town at peace, everything about it happens every other tick.
      const slow = (!level || u.d > 90) && u !== stop?.unit && u.mode !== 'free' && u.mode !== 'stop'; if (slow && ticks % 2) { if (u.mode === 'chase' || u.mode === 'search') u.hold(); continue; }
      u.tick(slow ? 2 * h : h);
      if (!u.driver || u.mode === 'free') continue;                               // a road block, or somebody else gives the orders
      if (u.vehicle.driver === null && u.mode !== 'lost') { if (u.driver.order !== 'idle') u.stop(); continue; }           // the rider is on foot
      if (!u.fit) { if (u.siren && u.vehicle.state.wrecked) u.siren = false; continue; }
      if (stop && u === stop.unit) { if (ticks % 2 === 0) { u.mode = 'stop'; u.signals(2 * h); u.pullUp(2 * h, him); } else u.hold(); continue; }
      if (u.mode === 'stop') { u.beacon = false; u.siren = false; u.mode = level > 1 ? 'chase' : 'patrol'; u.driver.stop(); u.since = 0; }
      if (u.mode === 'patrol' || u.mode === 'leave') { cruise(u); continue; }
      if (!level) { standDown(u); continue; }
      if (busy) { u.stop(); continue; }
      // A driver decides thirty times a second near him, fifteen farther off; between that wheel and pedals stay as they are.
      const every = u.d < 70 || u.vehicle.mode === 'rails' ? 2 : 4; if (ticks % every) { u.hold(); continue; }
      if (seen) { u.mode = 'chase'; u.goal = null; u.pursue(every * h, him, rules()); } else seek(u, every * h);
      u.siren = u.kind !== 'detective' || u.d < 70;
    }
  }

  /** About the town, by the rules; or away from here. */
  function cruise(u) {
    // Nobody drives off without the one who got out.
    if (u.out.length && (u.out = u.out.filter((o) => o.alive && !o.down)).length) { if ((u.waited += 1 / 30) < STOP.leave) { if (u.driver.order !== 'idle' || Math.abs(u.v) > 0.3) u.stop(); return; } for (const o of u.out) o.unit = null; u.out = []; } u.waited = 0;
    if (u.driver.order === 'drive' && !(u.age > 150 && u.mode === 'patrol')) return;
    if (u.since < 1.5 || !sys.mayPlan()) return;
    u.since = 0;
    if (u.mode === 'patrol' && u.age > 150) { u.mode = 'leave'; }
    const reach = u.mode === 'patrol' ? 220 : 480;
    const a = u.mode === 'patrol' ? random() * 6.283 : Math.atan2(u.x - him.x, him.z - u.z) + (random() - 0.5);
    const c = u.mode === 'patrol' ? him : u;
    const { xMin, xMax, zMin, zMax } = world.bounds;
    const e = world.roads.nearestEdge(clamp(c.x + Math.sin(a) * reach, xMin + 80, xMax - 80), clamp(c.z - Math.cos(a) * reach, zMin + 80, zMax - 80), { connected: true });
    if (e) u.driver.driveTo({ x: e.x, z: e.z }, { speed: 45, lawful: true });
  }

  /** Nobody sees him: to where he was, then about the zone. */
  function seek(u, h) {
    const { zone, last } = heat;
    u.mode = 'search';
    const i = trail.near(u.x, u.z, POLICE.crumbs.reach);
    if (missed < POLICE.warm.follow && i >= 0 && u.vehicle.mode !== 'rails' && (trail.pts.length - i) * trail.step > 8 && trail.pts[i].wheels) {      // the way he took is still warm
      const e = trail.pts[trail.pts.length - 1];
      him2.x = e.x; him2.z = e.z; him2.y = e.y; him2.speed = 14; him2.vehicle = him.vehicle ?? NOBODY; him2.heading = him.heading;
      const { open } = u; u.open = false; u.cut = null; u.pursue(h, him2, RESPONSE[0]); u.open = open;
      if (u.how === 'trail') return;
    }
    const g = u.goal;
    if (!g || hyp(g.x - u.x, g.z - u.z) < 14 || u.arrived || u.driver.arrived || u.age - g.t > 14) {
      const z = zone ?? { x: last.x, z: last.z, r: 60 };
      const first = !g && hyp(last.x - u.x, last.z - u.z) > 25;
      const a = random() * 6.283; const r = first ? 0 : z.r * (0.3 + 0.6 * random());
      const e = world.roads.nearestEdge(z.x + Math.sin(a) * r, z.z - Math.cos(a) * r, { connected: true, maxDist: 160 });
      u.goal = { x: e?.x ?? z.x, z: e?.z ?? z.z, t: u.age }; u.arrived = false;
    }
    u.road(u.goal.x, u.goal.z, u.d > 160 ? 110 : 62);
  }
  const him2 = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, heading: 0, vehicle: null, wrong: false }; const NOBODY = { spec: { dims: { length: 4 } } };

  // ---- a stop: a small offence, or a check ------------------------------------------------------

  /** Level 1: who saw it stops him. Level 0: now and then a check, and whoever they know. */
  function halts(h) {
    if (busy || heat.level > 1) { if (stop) endStop(); return; }
    if (stop) { if (!stop.tick(h)) endStop(); return; }
    if (heat.level === 1) {
      if (heat.state !== 'seen') return;
      const by = closest(45, 25); if (!by) return;
      begin({ ...by, offence: offence ?? 'other' });
      return;
    }
    checks(h);
  }

  /** The nearest who sees him: a vehicle first. */
  function closest(car, foot) {
    let u = null; for (const q of units) if (q.fit && q.sees && q.d < (u?.d ?? car) && q.mode !== 'leave' && q.mode !== 'free' && q.mode !== 'block') u = q;
    let o = null; if (!u) for (const q of officers) if (q.sees && !q.down && !q.free && q.d < (o?.d ?? foot)) o = q;
    return u || o ? { unit: u, officer: o } : null;
  }

  function begin(o) {
    endStop(); stop = new Stop(sys, o); const from = o.unit ?? o.officer; if (o.unit) { o.unit.mode = 'stop'; o.unit.parked = false; }
    if (stop.gun) { stop.drop = 0; } else say(stop.by, him.vehicle ? 'order' : 'foot', 3.5, true, undefined, from);
    const { audio } = systems; audio?.play?.('whistle', { x: from.x, y: from.y + 1.6, z: from.z }); audio?.play?.('shout', { x: from.x, y: from.y + 1.6, z: from.z, delay: 0.3 });
    events.emit('police:order', { by: stop.by, check: !stop.offence, temper: stop.temper });
  }

  function endStop() { if (!stop) return; const { unit } = stop; stop._over(); if (unit) unit.beacon = false; stop = null; pin(null); card(null); if (!heat.level) heat.notice?.(null); }

  /**
   * Without an offence: somebody who is wanted is recognised; now and then a patrol behind him wants to see his papers, sooner when they remember him; a weapon in the hand is an order to put it away.
   */
  function checks(h) {
    if (colleague() || quiet.size || player.state === 'down' || ctx.game?.phase !== 'play') return; const now = ctx.time.now;
    if (him.foot && player.armed?.clip !== undefined && now - gunAt > CHECK.gun) { let o = null; for (const q of officers) if (q.sees && !q.free && q.d < (o?.d ?? 22)) o = q; if (o) { gunAt = now; begin({ officer: o, gun: true }); } return; }
    if (ticks % 6) return; const known = mind;
    if (known) {                                                          // the plate is read from near, a face from nearer
      let near = false; for (const u of units) if (u.sees && u.fit && u.d < (known.by === 'face' ? CHECK.face : CHECK.plate)) near = true; for (const o of officers) if (o.sees && o.d < (known.by === 'face' ? CHECK.face : CHECK.plate * 0.6)) near = true;
      spotted = near ? spotted + 6 * h : Math.max(0, spotted - 3 * h);
      if (spotted > CHECK.sure && known.record.level >= 3) { spotted = 0; memory.drop(known.record); offence = 'wanted'; heat.add('wanted', { seen: true }); return; }
    } else spotted = 0;
    if (now - checked < CHECK.apart || now < CHECK.first || systems.missions?.current) return;
    if (random() > 6 * h * CHECK.chance * (known && spotted > 0 ? CHECK.known : 1)) return;
    if (him.vehicle ? him.speed < 3 || him.speed > 30 || service(him.vehicle) : him.speed > 3 || !known) return;      // on foot only whom they know
    const by = closest(him.vehicle ? CHECK.near : 0, him.vehicle ? 0 : CHECK.face); if (!by || (by.unit && by.unit.mode !== 'patrol')) return;
    checked = now; begin({ ...by, offence: null, record: known?.record ?? null });
  }
  const service = (v) => Boolean(v.spec.service);

  /** What the force knows of him now, once every half second, and what he is told of it. */
  function remember() {
    const look = looks(); memory.tick(EVERY, look); const was = mind; mind = memory.knows(look);
    if (heat.level || stop || colleague()) return; const key = mind ? mind.by : '';
    if (key === told) return;
    if (mind && mind.record.level >= 2) tell('police.mind.' + mind.by, 'warning'); else if (told && !mind) tell('police.mind.none', 'info'); else if (mind) return;
    told = key; void was;
  }
  const tell = (text, kind) => { if (systems.ui?.notify) systems.ui.notify({ text, kind, seconds: 5 }); else heat.say(null, text, 4); };
  const LOOK = { plate: null, type: null, color: null, clothes: null }; let dressed = null; let clothes = null;
  function looks() {
    const v = player.vehicle; LOOK.plate = v ? String(v.plate ?? v.id) : null; LOOK.type = v?.type ?? null; LOOK.color = v?.color ?? null; const person = player.character?.person ?? null;
    if (person !== dressed || clothes === null) { dressed = person; clothes = person ? JSON.stringify([person.outfit ?? null, person.hat ?? null]) : '-'; } LOOK.clothes = clothes; return LOOK;
  }
  /** An offence they know of goes into the book, with what was seen of him. */
  function note(kind, level) { const l = looks(); let near = him.foot; for (const u of units) near ||= u.sees && u.d < 22; for (const o of officers) near ||= o.sees && o.d < 22; memory.note({ ...l, clothes: near ? l.clothes : null }, kind, level); }

  let pinned = '';
  /** The place at the kerb on the map and the tape. */
  function pin(at) { const key = at ? `${Math.round(at.x)},${Math.round(at.z)}` : ''; if (key === pinned) return; pinned = key; systems.ui?.setMarker?.('police.stop', at ? { kind: 'waypoint', x: at.x, z: at.z, active: true } : null); }

  /** Ahead of him, where he can still stop, away from the mouths of streets: the edge of his lane. */
  function kerb() {
    const { roads } = world; const line = predict(world, him.x, him.z, him.heading, STOP.kerb[1] + 40, him.y); const from = Math.min(STOP.kerb[1] - 20, Math.max(STOP.kerb[0], (him.speed * him.speed) / 4 + 20));
    for (let m = from; m < STOP.kerb[1] + 30; m += 7) {
      const q = pointOn(world, line, m); if (!q) break; const l = roads.edges.length[q.edge]; if (l > 30 && Math.min(q.s, l - q.s) < 11) continue;
      const w = roads.edges.width[q.edge] / 2; const p = roads.pointAlong(q.edge, q.s, KERB, q.de & 1 ? -(w - 1.1) : w - 1.1); return { x: p[0], z: p[1], y: him.y };
    }
    return null;
  }
  const KERB = [0, 0, 0]; const ONROAD = { maxDist: 16, y: 0 }; const HIT = {};
  /** Does he stand in a lane of a fast road, away from its edge? */
  function inLane() {
    const v = him.vehicle; if (!v) return false; const { roads } = world; ONROAD.y = him.y; const e = roads.nearestEdge(him.x, him.z, ONROAD, HIT); if (!e || (roads.edges.speed[e.edge] || 50) < STOP.fast) return false;
    const w = roads.edges.width[e.edge] / 2; return w - Math.abs(e.offset) - v.spec.dims.width / 2 > 1.1;
  }

  let hudCard = null;
  /** The card of a talk: at most three answers. */
  function card(o) { if (o === hudCard) return; hudCard = o; asking = o; heat.ask?.(o); }

  const spot = {};
  /** Where to stand to talk to him, or to get at him: at his door, or in front of him. */
  function beside(o) {
    const v = him.vehicle; spot.there = true;
    if (!v) { const d = hyp(him.x - o.x, him.z - o.z) || 1; spot.x = him.x - ((him.x - o.x) / d) * 1.15; spot.z = him.z - ((him.z - o.z) / d) * 1.15; return spot; }
    const s = v.seats[0]; const w = v.spec.dims.width / 2 + 0.55; const c = Math.cos(him.heading); const n = Math.sin(him.heading);
    const sides = v.spec.wheels === 2 ? [-1, 1] : [s.door === 'R' ? 1 : -1];
    let best = Infinity;
    for (const k of sides) {
      const x = him.x + c * w * k - n * s.z; const z = him.z + n * w * k + c * s.z; const d = hyp(x - o.x, z - o.z);
      if (d < best) { best = d; spot.x = x; spot.z = z; }
    }
    // Round the vehicle, not through it: by the nearer end first when he stands on the other side.
    const lx = (o.x - him.x) * c + (o.z - him.z) * n; const lz = -(o.x - him.x) * n + (o.z - him.z) * c;                    // + right, + back
    const mx = (spot.x - him.x) * c + (spot.z - him.z) * n;
    if (lx * mx < 0 || Math.abs(lx) < v.spec.dims.width / 2) {
      spot.there = false; const { dims } = v.spec; const nose = -(dims.wheelbase / 2 + dims.overhangF) - 0.8; const tail = nose + dims.length + 1.6;
      const end = lz < (nose + tail) / 2 ? nose : tail; const past = end === nose ? lz < nose + 0.5 : lz > tail - 0.5;
      const px = past ? Math.sign(mx) * w : Math.sign(lx || mx) * w;
      spot.x = him.x + c * px - n * end; spot.z = him.z + n * px + c * end;
    }
    return spot;
  }

  // ---- on foot: `squad.js` ----------------------------------------------------------------------

  function rest(o, h) {
    o.watch(null); o.crouch(false);
    if (o.unit) { getIn(o); return; }
    if (!o.post) { if (o.state === 'go') o.stand(); return; }
    o.post.t -= h;
    if (o.post.t > 0) return;
    o.post.t = 7 + random() * 12;
    if (random() < 0.35) { o.stand(random() * 6.283); return; }
    const a = random() * 6.283; const x = o.post.cx + Math.sin(a) * (5 + 6 * random()); const z = o.post.cz - Math.cos(a) * (5 + 6 * random());
    if (!road(x, z) && Math.abs(physics.groundAt(x, z, o.y + 1.5) - o.y) < 0.5) o.go(x, z, POLICE.officer.walk, 0.8);
  }

  /** Nobody fires at him: he stands or lies there with empty hands, or sits in a vehicle that stands. Wherever they are, and whether or not he is in reach. */
  const harmless = () => (him.vehicle ? him.speed < 1.5 : player.state === 'down' || player.state === 'swim' || (him.speed < POLICE.surrender.calm && !player.armed));

  function shoot(o) {
    o.stand(Math.atan2(him.x - o.x, o.z - him.z)); o.aim = POLICE.fire.stance;
    o.shot = POLICE.fire.every * (0.7 + 0.6 * random());
    try {
      if (!o.armed) { o.armed = true; systems.combat.give?.(o, 'pistol', 60); }
      systems.combat.fire(o, him.vehicle ?? player);
    } catch (error) { ctx.debug.error('police', error, 'fire'); }
  }

  // ---- arrest ----------------------------------------------------------------------------------

  function holding(h) {
    if (busy || heat.level < 1) { meter = 0; hands = 0; return; }
    if (heat.level === 1 && !stop) meter = Math.max(0, meter - h * POLICE.grab.ease);
    const { grab, baton, arrest: A, surrender } = POLICE; const { level } = heat;
    let first = null; for (const o of officers) if (!o.down && o.d < (first?.d ?? 60)) first = o;
    if (him.vehicle) {
      hands = 0;
      if (level < 2) return;
      let atDoor = 0; for (const o of officers) if (!o.down && o.d < 40 && distanceToBody(o) < 1.7) atDoor++;
      let round = 0; for (const u of units) if (u.d < 30 && u.fit && u.mode !== 'block' && distanceBetween(u) < A.unit - 5) round++;
      held.speed = him.speed; held.units = round; held.officers = atDoor; held.seen = heat.state === 'seen';
      meter = arrestMeter(meter, held, A, h);
      if (atDoor && meter > 0.3 && !doorSaid) { doorSaid = true; say(first.kind, null, 2, true, 'police.door', first); }
      if (meter === 0) doorSaid = false;
      if (meter >= 1) void arrest(first?.kind ?? 'patrol', first);
      return;
    }
    // ---- he stands still with empty hands: he gives up
    const still = him.speed < surrender.still && !player.armed && player.state === 'foot' && heat.state === 'seen';
    const was = hands;
    hands = still ? hands + h : 0;
    if (level > 1 && was < surrender.seconds && hands >= surrender.seconds) { player.character?.play('handsUp', { layer: 'upper', fade: 0.3 }); say(first?.kind ?? nearest()?.kind ?? 'patrol', 'up', 2.5, true, undefined, first); }
    if (was >= surrender.seconds && hands === 0) player.character?.stop?.({ layer: 'upper', fade: 0.2 });
    if (level < 2) return;
    up = player.state === 'down' ? 0 : up + h; let by = null; let near = 0;
    for (let i = 0; i < officers.length; i++) { const o = officers[i]; if (!o.down && o.reel <= 0 && Math.abs(o.y - him.y) < 1.4 && hyp(o.x - him.x, o.z - him.z) < (player.state === 'down' ? 2.2 : grab.reach)) { near++; by ??= o; } }
    reach.near = near; reach.speed = him.speed; reach.down = player.state === 'down' && player.health > 0; reach.rising = up < grab.rise;
    meter = grabMeter(meter, reach, grab, h);
    if (meter >= 1 && by && player.state === 'foot') { void arrest(by.kind, by); return; }
    if (!near || him.speed <= 1.5 || hands > 0 || player.state === 'down') return;
    for (let i = 0; i < officers.length; i++) {
      const o = officers[i]; if (o.down || o.reel > 0 || o.swing > 0 || Math.abs(o.y - him.y) >= 1.4 || hyp(o.x - him.x, o.z - him.z) >= grab.reach) continue;
      o.swing = near >= grab.pack ? baton.every : baton.alone;
      o.play('punch', { layer: 'upper', fade: 0.06 });
      const harm = Math.min(baton.harm[level], player.health - baton.leaves);
      if (harm > 0) player.hurt(harm, { cause: 'baton', by: o });
      o.hits++;
      if (o.hits % 3 === 0 && near >= grab.pack) player.knockDown({ x: him.x - o.x, z: him.z - o.z }, { speed: 2.6, cause: 'baton', by: o });
      systems.audio?.play?.('punch', { x: him.x, y: him.y + 1.2, z: him.z });
    }
  }
  let pushed = 0; let doorSaid = false; const held = { speed: 0, units: 0, officers: 0, seen: false }; const reach = { near: 0, speed: 0, down: false, rising: false }; let up = 9;                         // s since he got up

  /** From an officer to the outside of his vehicle. */
  function distanceToBody(o) {
    const { dims } = him.vehicle.spec; const c = Math.cos(him.heading); const n = Math.sin(him.heading);
    const dx = o.x - him.x; const dz = o.z - him.z; const x = dx * c + dz * n; const z = -dx * n + dz * c; const nose = -(dims.wheelbase / 2 + dims.overhangF);
    return hyp(Math.max(Math.abs(x) - dims.width / 2, 0), Math.max(nose - z, z - nose - dims.length, 0));
  }
  /** Between two vehicles, bumper to bumper at the best. */
  const distanceBetween = (u) => Math.max(0, hyp(u.x - him.x, u.z - him.z) - u.vehicle.spec.dims.length / 2 - him.vehicle.spec.dims.length / 2);

  /** It is over: hands up, the slip, the station. @param {string} [by] kind that did it @returns {Promise<void>} */
  async function arrest(by = 'patrol', who = null) {
    if (busy || !started || player.health <= 0) return;
    busy = true;
    const safe = shelter();
    const level = Math.max(1, heat.level); const fine = fineAt(level); endStop();
    const release = player.lock('arrest');
    try {
      say(by, 'arrest', 3.5, true, undefined, who);
      if (!him.vehicle && player.state !== 'down') player.character?.play('handsUp', { layer: 'upper', fade: 0.25 });
      systems.audio?.play?.('ui.arrested');
      const { combat } = systems;
      const weapons = Boolean(combat?.disarm ? combat.disarm(player, { all: true }) ?? true : player.armed);
      player.setArmed(null);
      const zone = world.zoneAt(him.x, him.z);
      events.emit('police:arrest', { level, fine });
      heat.charge(fine, 'fine');
      await heat.paper({ kind: 'arrest', zone, level, amount: fine, weapons }, async () => {
        const left = player.vehicle ?? player.lastVehicle;
        heat.clear('arrest'); memory.clear();                                     // he has paid for it
        clean();
        player.character?.stop?.({ layer: 'upper', fade: 0 });
        await player.respawn('respawn.police', { health: Math.max(60, player.health) });
        if (left?.alive && left.owner === 'player') left.owner = null;             // kept as evidence
        systems.environment?.skip?.(POLICE.hoursLater);
      });
    } catch (error) { ctx.debug.error('police', error, 'arrest'); } finally { safe(); release(); busy = false; meter = 0; hands = 0; }
  }

  /**
   * Whoever is in their hands comes to no more harm until he stands before the station: nobody can hurt him or knock him down, vehicles stop short of him (`halt`), and should he
   * fall all the same nobody takes him to the hospital. @returns {() => void} release
   */
  function shelter() {
    const { hurt, knockDown, autoRespawn } = player;
    player.hurt = () => player.health; player.knockDown = () => false; player.autoRespawn = false;
    return () => { player.hurt = hurt; player.knockDown = knockDown; if (autoRespawn) player.autoRespawn = true; };
  }

  /** Whatever drives at him while he is held brakes hard enough. */
  function halt() {
    for (const v of vehicles.list) {
      if (!v.body || v === him.vehicle || !physics.isAlive(v.body)) continue;
      const p = v.body.translation(at); const dx = him.x - p.x; const dz = him.z - p.z; const d = hyp(dx, dz);
      if (d > 45) continue;
      const u = v.body.linvel(vel); const speed = hyp(u.x, u.z);
      if (speed < 1.2 || u.x * dx + u.z * dz < speed * d * 0.3) continue;
      const free = d - v.spec.dims.length * 0.7 - (him.vehicle ? him.vehicle.spec.dims.length / 2 : 0.5) - 1;
      const most = free > 0 ? 1 + Math.sqrt(2 * 13 * free) : 1;
      if (speed > most) { u.x *= most / speed; u.z *= most / speed; v.body.setLinvel(u, true); }
    }
  }

  /** Everybody gone, at once: only behind a covered picture. */
  function clean() {
    for (const b of blocks.splice(0)) b.end();
    for (const o of [...officers]) dismiss(o, 0);
    for (const u of [...units]) remove(u);
    trail.clear(); known = null; endStop(); way = []; ways = []; queue = [];
  }

  // ---- words -----------------------------------------------------------------------------------

  /** @param {string} kind who @param {string|null} what of `say.<kind>` @param {boolean} [now] also right after another line @param {object} [who] the officer, or his vehicle: whose mouth and temper it is */
  function say(kind, what, seconds = 3, now = false, key = `police.say.${kind}.${what}`, who = null) {
    if (!now && ctx.time.now - lineAt < 7) return;
    speak(kind, key, seconds, who);
  }

  /** Who of a crew speaks: the one who gets out. */
  const speaker = (u) => u.crew[u.def.crew > 1 ? 1 : 0];
  function speak(kind, key, seconds, who, vars, temper) {
    lineAt = ctx.time.now;
    const body = who instanceof Officer ? who : null; const mood = temper ?? body?.temper ?? (who?.crew ? temperOf(who.kind, speaker(who)) : undefined); const seed = body?.seed ?? (who?.crew ? speaker(who) : undefined);
    heat.say('police.name.' + kind, key, seconds, vars);
    ctx.events.emit('speech', { kind: 'police', speaker: 'police.name.' + kind, key, seconds, ...(vars ? { vars } : {}), ...(body ? { body } : {}), ...(mood ? { temper: mood } : {}), ...(seed ? { seed } : {}) });
  }

  /** One of several lines under a key. */
  const one = (key) => `${key}.${Math.floor(random() * (COUNT[key] ?? 1))}`;
  /** The line for somebody on foot, where there is one of its own. */
  const spoken = (temper, what) => { const own = `police.talk.${temper}.foot.${what}`; return !him.vehicle && COUNT[own] ? own : `police.talk.${temper}.${what}`; };
  /** What an officer says to him, in his own way. @param {object|null} who @param {string} what of `police.talk.<temper>` */
  function talk(who, what, temper, { by, reason = null, seconds = STOP.line + 0.6 } = {}) {
    const key = one(spoken(temper, what));
    if (reason) speak(by, 'police.both', seconds + 0.6, who, { a: ctx.t(key), b: ctx.t('police.reason.' + (REASONS.has(reason) ? reason : 'other')) }, temper); else speak(by, key, seconds, who, undefined, temper);
  }
  /** What one of them calls to the others. */
  function shout(who, what) { if (ctx.time.now - lineAt < 2.5 || (who.d ?? 0) > 90) return; speak(who.kind, one('police.call.' + what), 2.4, who); systems.audio?.play?.('shout', { x: who.x, y: who.y + 1.6, z: who.z, gain: 0.7 }); }

  function nearest() {
    let n = null;
    for (const u of units) if (u.fit && u.d < (n?.d ?? Infinity)) n = u;
    for (const o of officers) if (!o.down && o.d < (n?.d ?? Infinity)) n = o;
    return n;
  }

  // ---- the system ------------------------------------------------------------------------------

  const sys = {
    ctx, trail, meet, him, units, officers, memory, random: () => random(),
    // ---- for `stop.js` and `squad.js`
    get heat() { return heat; }, get player() { return player; }, get busy() { return busy; }, get order() { return stop; }, get rules() { return rules(); }, get missed() { return missed; }, get ticks() { return ticks; }, get hands() { return hands; }, get known() { return known; },
    get stops() { return stops; }, set stops(n) { stops = n; }, get offence() { return offence; }, get asking() { return Boolean(asking); }, get canFire() { return Boolean(systems.combat?.fire); },
    say, talk, shout, card, getOut, getIn, beside, rest, dismiss, shoot, harmless, kerb, inLane, fineAt, arrest, make, officer, enter, place, vacant, blocks,
    /** Colleagues of the player: `police.badge.<what>`. @param {object|null} who an Officer, a Unit, or nobody that is seen */
    shoutBadge(who, what) { speak(who?.kind ?? 'patrol', one('police.badge.' + what), 3, who); },
    patience(k) { hudCard && (hudCard.value = k); },
    /** The bar of an arrest at a stop: full? */
    hold(h) { if (player.state !== 'down') meter = Math.min(1, meter + h / (him.vehicle ? POLICE.arrest.seconds : POLICE.grab.seconds)); return meter >= 1; },
    ease(h) { meter = Math.max(0, meter - h * POLICE.grab.ease); },
    told: (type, e) => events.emit(type, e),
    stolen: (v) => taken.has(v),
    /** A weapon in his hand; at the wheel only while he holds it out. */
    inHand: () => Boolean(player.armed && (!him.vehicle || player.aiming)),
    /** Somebody who does not move any more on a seat, or what a mission has put there: `vehicle.load = { body: true }`. */
    bodyIn: (v) => Boolean(v.load?.body) || v.seats.some((s, i) => i && s.occupant && typeof s.occupant === 'object' && (s.occupant.stays || s.occupant.dead)),
    /** Firearms that he carries out of sight. */
    pockets() { const own = systems.combat?.owned?.(player); return Array.isArray(own) ? own.some((w) => (systems.combat.weapons?.[w.id ?? w]?.clip ?? w.clip) !== undefined) : false; },
    purse: () => (systems.economy ? systems.economy.money : Infinity),
    /** What a note between two papers is worth to this one. */
    bribe(id) { const [lo, hi] = ctx.era?.money?.('patrol') ?? STOP.bribe; let h = 0; for (let i = 0; i < id.length; i++) h = h * 31 + id.charCodeAt(i) | 0; const step = lo >= 500 ? 500 : 5; return Math.round((lo + (hi - lo) * part(h, 3)) / step) * step; },
    sum: (n) => (ctx.i18n?.number ? money(ctx.i18n, n) : String(n)),
    /** Everything that stands and drives about, as boxes. */
    boxes() { gather(); return boxes; },
    people() { crowd(); return people; },
    /** Free ground for somebody on foot as far as he can see? */
    way(o, x, z) { const y = physics.groundAt(x, z, o.y + 1.6); return Number.isFinite(y) && Math.abs(y - o.y) < 2.2 && free(o.x, o.y + 0.7, o.z, x, y + 0.7, z); },
    /** m to the next wall along a bearing. */
    wall(x, z, a, most) { eye.x = x; eye.y = physics.groundAt(x, z, him.y + 1.6) + 1; eye.z = z; dir.x = Math.sin(a); dir.y = 0; dir.z = -Math.cos(a); return physics.raycast(eye, dir, most, physics.GROUPS.STATIC, plain)?.distance ?? most; },
    get physics() { return physics; }, get vehicles() { return vehicles; }, get traffic() { return traffic; }, get peds() { return systems.peds; }, get kit() { return kit; }, get systems() { return systems; }, clearOf: (x, z) => free(him.x, him.y + 1.4, him.z, x, him.y + 1.2, z), hidden,
    /** Grip of the road today. */
    get grip() { return 1 - 0.3 * (ctx.env?.weather?.wetness ?? 0); },
    solidAt: (x, z) => vehicles.solidAt(x, z),
    /** One of them at a time pushes him, and not again for so many seconds. */
    mayPush(seconds) { if (ctx.time.now - pushed < seconds) return false; pushed = ctx.time.now; return true; },
    /** One plan of a way a tick for all of them. */
    mayPlan() { if (plans > 0) return false; plans++; return true; },
    /** Could a unit go straight to a point without a post, a trunk or a wall in its way? */
    room(u, x, z) {
      const l = hyp(x - u.x, z - u.z); if (l < 1) return true; hull ??= new physics.RAPIER.Ball(0.95);
      eye.x = u.x; eye.y = u.y + 1.15; eye.z = u.z; dir.x = (x - u.x) / l; dir.y = 0; dir.z = (z - u.z) / l;
      return !physics.shapeCast(hull, eye, null, dir, l, physics.GROUPS.STATIC, notKerb);
    },
things() { gather(); return boxes; },
  };

  const squad = new Squad(sys); let powers = null; const REASONS = new Set(Object.keys(STRINGS.en.reason));

  const police = {
    id: 'police',
    /** Does any of them see the player now? */
    get sees() { return sees; },
    units, officers, blocks,
    /** 0…1 towards an arrest. */
    get holding() { return meter; },
    get helicopter() { return heli?.active ? heli : null; },
    /** From the hand on his shoulder until he stands before the station. */
    get arresting() { return busy; },
    /** The Unit a vehicle belongs to, or null. */
    unitOf: (vehicle) => vehicle?.police ?? null,
    isOfficer: (o) => o instanceof Officer,

    /**
     * A unit at a place, for missions and tests; it takes part at once. @param {string} kind `patrol traffic detective intervention`
     * @param {{ x: number, z: number, y?: number, heading?: number }} [o] default: out of sight, near the player @returns {Unit|null}
     */
    spawnUnit(kind = 'patrol', o) {
      if (!KINDS[kind]?.vehicle) throw new RangeError('police.spawnUnit: ' + kind);
      const u = o ? make(kind, { heading: 0, ...o }) : enter(kind, 60, 260);
      if (u && heat.level) call(u);
      return u;
    },
    /** Arrest him now. @returns {Promise<void>} when he stands before the station */
    arrest: (by) => arrest(by),
    /** They do not know any more what he drives: new paint. What they remember of the vehicle is gone, of him himself it fades. */
    forget() { known = NEVER; memory.respray(); },
    /** What the force remembers of him as he looks now: `{ by: 'plate'|'car'|'face', kind, level, seconds }` or null. */
    get remembers() { const m = memory.knows(looks()); return m && { by: m.by, kind: m.record.kind, level: m.record.level, seconds: m.record.left }; },
    /** The stop that is under way, read only: `{ phase, temper, offence, officer, unit, run, … }` or null. */
    get stop() { return stop; },
    /** A check now, by the nearest who sees him, whatever the clock says. @returns {boolean} */
    check() { if (stop || busy || heat.level || quiet.size) return false; const by = closest(CHECK.near, 25); if (!by) return false; checked = ctx.time.now; begin({ ...by, offence: null, record: mind?.record ?? null }); return true; },
    /** An answer on the card. @param {'papers'|'talk'|'money'} id @returns {boolean} */
    answer(id) { if (!stop || stop.phase !== 'ask') return false; stop._answer(id); return true; },

    /** Nobody new comes, those who are there leave, until everybody who asked for it has called his `release()`. */
    suspend(reason = 'mission') { const token = { reason }; quiet.add(token); endStop(); for (const u of units) if (u.driver) standDown(u); return () => { quiet.delete(token); }; },

    stats() {
      return {
        units: units.map((u) => ({ id: u.id, kind: u.kind, mode: u.mode, how: u.how, place: u.place, x: u.x, z: u.z, v: u.v, d: hyp(him.x - u.x, him.z - u.z), sees: u.sees, rails: u.vehicle.mode === 'rails', wrecked: u.vehicle.state.wrecked })),
        officers: officers.map((o) => ({ kind: o.kind, state: o.state, x: o.x, z: o.z, d: hyp(him.x - o.x, him.z - o.z), sees: o.sees, post: Boolean(o.post) })),
        blocks: blocks.map((b) => ({ x: b.x, z: b.z, heading: b.heading, gap: b.gap, width: b.width, exit: b.exit, spikes: Boolean(b.strip), vehicles: b.units.length })), helicopter: Boolean(heli?.active), suspended: [...quiet].map((t) => t.reason), sees, meter, hands, stops, order: stop && { t: stop.t, run: stop.run, still: stop.still, phase: stop.phase, temper: stop.temper, offence: stop.offence, near: stop.near, result: stop.result ?? null }, memory: memory.list.map((r) => ({ ...r })), knows: police.remembers, cuts: units.filter((u) => u.cut).map((u) => ({ id: u.id, x: u.cut.x, z: u.cut.z, spare: u.cut.spare, how: u.how })), badge: powers?.stats() ?? null, tickMs: ms, longest: slow,
      };
    },

    async init() {
      ({ physics, vehicles, traffic, player, heat } = systems);
      if (!physics || !vehicles || !traffic || !player || !heat) throw new Error('police needs physics, vehicles, traffic, player and heat');
      ctx.i18n?.register('police', STRINGS);
      random = ctx.rng.stream('police').next;
      if (ctx.gfx) {
        kit = new Kit(ctx, root); ctx.scene.add(root);
        // Script more than drawing: its `calls` count that script in draw calls, as those of `traffic.bodies` do.
        const drop = ctx.gfx.knobs?.register({
          id: 'police.units', system: 'police', label: 'police.knobs.units', levels: ['knobs.level.full', 'knobs.level.less'], start: { low: 0, medium: 0, high: 0, ultra: 0 },
          saves: [null, { calls: 8, triangles: 15000, share: 0.005 }], apply(level) { shed = level; row = null; },
        });
        if (drop) offs.push(drop);
        // The vehicle models have clothes of the force for ordinary types; without them `Kit` puts lamps and a band on.
        const visual = await import('../../vehicles/visual/index.js');
        liveries = visual.LIVERIES ?? null;
        const names = Object.values(KINDS).flatMap((k) => (k.vehicle ?? []).filter((t) => liveries?.[k.livery]?.includes(t)).map((t) => `${t}:${k.livery}`));
        if (names.length) visual.warmVehicleVisuals(ctx, names).catch((error) => ctx.debug.error('police', error, 'warm'));
      }
      heli = new Heli(sys, kit, root); plan = new Plan(world);
      powers = new Powers(sys); Object.defineProperties(police, Object.getOwnPropertyDescriptors(powers.api())); offs.push(() => powers.dispose());
      events.on('game:ready', () => { started = true; track(1 / 60); posts(true); });
      events.on('game:teleport', ({ x, z }) => {
        if (!started || hyp(x - him.x, z - him.z) < 60) return;
        if (!heat.level) { clean(); track(1 / 60); posts(true); } else trail.clear();
      });
      events.on('heat:crime', ({ kind, seen, level }) => { if (CRIMES[kind].level <= 1) offence = kind; if ((seen || sees) && kind !== 'failToStop') note(kind, level); });
      events.on('crime', (c) => { if ((c?.kind === 'carTheft' || c?.kind === 'carjack') && c.vehicle && !c.npc) taken.add(c.vehicle); });
      events.on('heat:change', ({ level, prev, reason }) => {
        if (level > prev) { wait = Math.min(wait, prev ? 1 : 2.5); if (level === 3) blockWait = 6; const n = nearest(); if (level > 1 && prev >= 1 && n && n.d < 90) say(n.kind, 'chase', 3, false, undefined, n); }
        if (!level) { for (const u of units) if (u.driver && u.mode !== 'patrol' && u.mode !== 'free') standDown(u); meter = 0; known = null; if (reason === 'down') { hands = 0; } }
      });
      events.on('heat:state', ({ state }) => { if (state === 'search') { const n = nearest(); if (n && n.d < 120) say(n.kind, 'lost', 3, false, undefined, n); missed = 0; } });
      events.on('player:enterVehicle', ({ vehicle }) => {
        const u = vehicle?.police;
        if (!u) return;
        for (let i = 1; i < vehicle.seats.length; i++) if (vehicle.seats[i].occupant === 'dummy') vehicle.setOccupant(i, null);
        for (const o of u.out) o.unit = null;
        const i = units.indexOf(u); if (i >= 0) units.splice(i, 1);
        kit?.keep(u); kit?.beacon(vehicle, false);
        u.drop();
        vehicle.owner = 'player';
        if (stop?.unit === u) endStop();
        events.emit('police:gone', { unit: u });
      });
      events.on('player:attack', ({ armed, x, z, heading }) => {
        if (armed) return;
        for (const o of officers) {
          const d = hyp(o.x - x, o.z - z);
          if (o.down || d > 1.7 || (meter < 0.05 && Math.abs(wrap(Math.atan2(o.x - x, z - o.z) - heading)) > 0.9)) continue;      // whoever holds him is met from any side
          heat.add('officerPunch', { x: o.x, z: o.z });
          meter = Math.max(0, meter - POLICE.grab.shove);
          o.stagger({ x: (o.x - x) / (d || 1), z: (o.z - z) / (d || 1) }, POLICE.grab.reel);
          o.hurt(34, { x: (o.x - x) / (d || 1), z: (o.z - z) / (d || 1) });
          return;
        }
      });
      events.on('combat:hit', ({ target, amount = 0, by }) => { if (target instanceof Officer && by !== target && !(by instanceof Officer)) { if (target.hurt(amount)) heat.add('officerDown', { x: target.x, z: target.z }); if (heat.level > 1 && (target.down || target.health < 55)) { squad.call(target.down ? squad.nearest() ?? target : target, 'help', 15); wait = Math.min(wait, 0.5); } } });
      events.on('vehicle:despawn', ({ vehicle }) => { const u = vehicle.police; if (u && units.includes(u)) { units.splice(units.indexOf(u), 1); kit?.undress(u); u.drop(); } });
      offs.push(physics.events.on('contact:start', ({ a, b }) => {
        const o = a.entity instanceof Officer ? a.entity : b.entity instanceof Officer ? b.entity : null;
        const v = (o === a.entity ? b : a).entity;
        if (!o || o.down || !v?.body || !v.spec) return;
        const u = v.body.linvel(vel); const speed = hyp(u.x, u.z);
        const closing = (u.x * (o.x - v.body.translation(at).x) + u.z * (o.z - at.z)) / (hyp(o.x - at.x, o.z - at.z) || 1);
        if (closing < 2.5) return;
        o.hurt(closing * 9, { x: u.x / speed, z: u.z / speed }, Math.min(speed * 0.8, 11) + 3);
        events.emit('vehicle:impact', { vehicle: v, other: { kind: 'character', entity: o }, impulse: 75 * closing, point: { x: o.x, y: o.y + 0.7, z: o.z }, normal: { x: u.x / speed, y: 0, z: u.z / speed } });
        if (v === player.vehicle) heat.add('officerDown', { x: o.x, z: o.z });
      }));
      commands();
    },

    fixedUpdate(h) {
      if (!started) return;
      const t0 = performance.now();
      ticks++; plans = 0;
      track(h);
      lookOut();
      heat.sight(sees || busy, him.x, him.z);
      if (sees && heat.level) known = him.vehicle ?? 'foot';
      if (heat.state === 'seen') missed = 0; else missed += h;
      since += h;
      if (since > EVERY) { since = 0; think(); director(); }
      halts(h);
      assign();
      drivers(h);
      squad.tick(h);
      powers.tick(h);
      for (let i = blocks.length - 1; i >= 0; i--) if (!(blocks[i].whose ? blocks[i].tick(h, blocks[i].whose, 3) : blocks[i].tick(h, him, heat.level))) blocks.splice(i, 1)[0].end();
      if (busy) halt();
      heli.tick(h, him, Boolean(rules().heli) && year('police.helicopter', 1) > 0 && !busy && !quiet.size, heat, free);
      holding(h);
      if (heat.state === 'seen' && ctx.time.now - lineAt > 22) { const n = nearest(); if (n && n.d < 50) say(n.kind, him.vehicle ? 'chase' : 'foot', 3, false, undefined, n); }
      const took = performance.now() - t0; ms += (took - ms) * 0.05; slow = Math.max(slow * 0.999, took);
    },

    update(dt) {
      if (!started) return;
      if (kit) for (const u of units) if (u.beacon !== u.shown) { u.shown = u.beacon; if (!kit.parts.has(u)) kit.beacon(u.vehicle, u.beacon); }
      kit?.update(dt, ctx.time.now);
      heli.update(dt);
      feed(dt); shine(); tellHim(dt);
      if (show) show.draw(units, officers, him, way, trail);
    },

    dispose() {
      started = false;
      for (const off of offs.splice(0)) off();
      for (const b of blocks.splice(0)) b.end();
      for (const o of officers.splice(0)) o.leave(0);
      for (const u of units.splice(0)) { kit?.undress(u); u.drop(); if (u.vehicle.alive && u.vehicle.owner !== 'player') u.vehicle.despawn(); }
      show?.dispose(); show = null;
      heli?.dispose(); kit?.dispose(); kit = null;
      ctx.scene?.remove(root);
    },
  };
  const NEVER = Symbol('never seen');

  /** Twice a second: the ways he can take from here; the likeliest is where they go to meet him. */
  function think() {
    if (heat.level < 2 || !him.vehicle) { way = []; ways = []; queue.length = 0; him.wrong = false; for (const u of units) u.cut = null; return; }
    him.wrong = him.speed > 5 && against(world, him.x, him.y, him.z, him.heading);
    const on = plan.look(him); ways = on ? plan.ways(2) : []; way = ways[0] ?? [];
    cutT -= EVERY; if (heat.state !== 'seen' || !on || him.speed < 5) { queue.length = 0; if (him.speed < 5) for (const u of units) u.cut = null; return; } if (cutT > 0) return; cutT = PLAN.every;
    // The nearest stays with him; the others look for a shorter way to where he will be.
    queue = units.filter((u) => u.fit && u.mode === 'chase').sort((a, b) => a.d - b.d).slice(1).filter((u) => u.d > 40 || !u.open);
  }
  /** One of them a tick. */
  function assign() {
    if (!queue.length) return; const u = queue.shift(); if (!u.fit || u.mode !== 'chase') return;
    if (u.how === 'wait') return; const had = u.cut; const others = []; for (const q of units) if (q !== u && q.cut) others.push(q.cut);
    u.cut = plan.cut(u, others, had); if (u.cut && !had) { u.waited = 0; if (ctx.time.now - cutSaid > 25) { cutSaid = ctx.time.now; say(u.kind, null, 3, false, one('police.call.cut'), u); } events.emit('police:cut', { unit: u, x: u.cut.x, z: u.cut.z, spare: u.cut.spare }); }
  }
  let cutSaid = -99;

  /** Where he is and how he moves; the way behind him while they know it. */
  function track(h) {
    const v = player.vehicle; const p = player.position;
    him.vehicle = v; him.foot = !v;
    if (v?.body) { const u = v.body.linvel(vel); him.vx = u.x; him.vz = u.z; } else { const l = Math.max(h, 1e-3); const ax = (p.x - him.x) / l; const az = (p.z - him.z) / l; const jump = hyp(ax, az) > 40; him.vx = jump ? 0 : him.vx * 0.8 + ax * 0.2; him.vz = jump ? 0 : him.vz * 0.8 + az * 0.2; }
    him.x = p.x; him.y = p.y; him.z = p.z; him.speed = hyp(him.vx, him.vz); him.heading = player.heading;
    if (heat.level && (heat.state === 'seen' || missed < POLICE.warm.known)) trail.add(p.x, p.y, p.z, Boolean(v)); else if (!heat.level) trail.clear();
    look += h;
  }

  /** Markers of the maps, five times a second: those who are after him, and those who see him. */
  function feed(dt) {
    fed += dt;
    if (fed < 0.2) return;
    fed = 0;
    marks.length = 0;
    if (heat.level) {
      for (const u of units) if (u.vehicle.alive && !u.vehicle.state.wrecked && u.mode !== 'patrol' && u.mode !== 'leave' && u.d < 420) marks.push({ x: u.x, z: u.z, heading: u.heading, sees: u.sees, kind: u.kind });
      for (const o of officers) if (!o.down && o.d < 90) marks.push({ x: o.x, z: o.z, heading: o.heading, sees: o.sees, kind: o.kind });
      if (heli.active) marks.push({ x: heli.x, z: heli.z, heading: heli.heading, sees: heli.sees, kind: 'helicopter' });
    }
    for (const s of [systems.ui, systems.map]) s?.setPolice?.(marks);
    dip();
  }

  /** By night the head lamps of a pack close to him add up and burn the road out to white: of those with a siren only the nearest keeps his on. */
  function dip() {
    const dark = (ctx.env?.night ?? 0) > 0.3; let first = null;
    if (dark) for (const u of units) if (u.siren && u.vehicle.alive && u.d < (first?.d ?? POLICE.lamps)) first = u;
    for (const u of units) {
      const { lights } = u.vehicle.input;
      if (!lights || typeof lights !== 'object') continue;
      const off = dark && u.siren && u !== first && u.d < POLICE.lamps;
      if (off) { lights.head = false; u.dipped = true; } else if (u.dipped) { u.dipped = false; delete lights.head; }
    }
  }
  let fed = 0; const marks = [];

  /** What he sees of it: the order and the time to choose, that he is taken to be running away, that a weapon in his hand is why they fire, the bar before an arrest. One object, for ever. */
  const notice = { kind: 'order', value: 0, hint: '', metres: 0 };
  let urged = 0;                                         // s of this alert that he was told to put it away
  function tellHim(dt) {
    if (!heat.notice) return;
    notice.kind = '';
    if (!heat.level) urged = 0; const at = stop && stop.phase === 'order' && him.vehicle && !(stop.still > 0.6 && !(stop.edge > 0)) ? stop.kerb : null; pin(busy ? null : at);
    if (busy || (!heat.level && !stop)) { heat.notice(powers?.notice() ?? null); return; }
    if (meter > 0.01) { notice.kind = 'arrest'; notice.value = meter; notice.hint = him.vehicle ? 'drive' : player.state === 'down' ? 'down' : 'foot'; } else if (stop?.drop > 0) { notice.kind = 'armed'; notice.hint = 'put'; notice.value = stop.drop / STOP.drop; } else if (stop && stop.phase === 'order') {
      if (stop.run > 0.3) { notice.kind = 'flight'; notice.value = stop.run / HEAT.resisting.seconds; notice.hint = 'flight'; } else {
        const left = Math.max(0, POLICE.stop.choose + HEAT.resisting.seconds - stop.t); notice.kind = 'order'; notice.metres = 0; notice.value = clamp(left / (POLICE.stop.choose + HEAT.resisting.seconds), 0, 1); notice.hint = stop.edge > 0 ? 'edge' : stop.still > 0 ? 'wait' : him.vehicle ? 'pull' : 'stand';
        if (stop.edge > 0) notice.value = stop.edge / STOP.move; else if (notice.hint === 'pull' && at) { notice.hint = 'pullAt'; notice.metres = Math.max(10, Math.round(hyp(at.x - him.x, at.z - him.z) / 10) * 10); }
      }
    } else if (heat.level > 1 && heat.state === 'seen' && player.armed && player.state === 'foot' && him.speed < POLICE.grab.loose && urged < POLICE.urge) { urged += dt; notice.kind = notice.hint = 'armed'; notice.value = 0; }
    heat.notice(notice.kind ? notice : null);
  }

  /** Blue light on the lower edge of the picture: sirens near him that the camera does not show. */
  function shine() {
    const c = ctx.camera; if (!c?.getWorldDirection || !ctx.gfx) return;
    let strength = 0; let side = 0;
    if ((heat.level || stop) && !busy) {
      c.getWorldDirection(view); const h = Math.atan2(view.x, -view.z);
      for (const u of units) {
        if (!(u.siren || u.beacon) || !u.vehicle.alive || u.vehicle.state.wrecked) continue;
        const dx = u.x - c.position.x; const dz = u.z - c.position.z; const d = hyp(dx, dz); const off = wrap(Math.atan2(dx, -dz) - h);
        if (d > 45 || Math.abs(off) < 0.75) continue;
        const s = Math.sqrt(1 - d / 45) * clamp((Math.abs(off) - 0.75) / 0.6, 0, 1) * (0.95 - 0.2 * (ctx.env?.night ?? 0));      // by day it has the sun against it
        if (s > strength) { strength = s; side = Math.sin(off); }
      }
    }
    heat.glow(strength, side);
  }

  function commands() {
    const { debug } = ctx;
    debug.register('police.stats', () => police.stats());
    debug.register('police.spawn', (kind, x, z, heading) => { const u = police.spawnUnit(kind, Number.isFinite(x) ? { x, z, heading } : undefined); return u && { id: u.id, x: u.x, z: u.z }; });
    debug.register('police.officer', (kind = 'foot', x = him.x + 6, z = him.z, heading = 0) => { const o = officer(kind, { x, z, y: physics.groundAt(x, z), heading }); return Boolean(o); });
    debug.register('police.check', () => police.check()); debug.register('police.answer', (id) => police.answer(id));
    debug.register('police.arrest', () => { void arrest(); });
    debug.register('police.clear', () => { clean(); memory.clear(); });
    debug.register('police.block', (metres) => {
      way = predict(world, him.x, him.z, him.heading, 500, him.y);
      const spotted = blockSpot(world, way, { ...POLICE.block, ahead: [metres ?? 60, 420] }, (q) => vehicles.solidAt(q.x, q.z) && (q.side = opening(q)) !== 0);
      if (!spotted) return null;
      const b = place(spotted, RESPONSE[Math.max(3, heat.level)]);
      return { x: b.x, z: b.z, metres: spotted.metres, width: b.width, gap: b.gap, side: b.gapSide };
    });
    debug.register('police.show', async (on = !show) => {
      if (on && !show && ctx.gfx) { const { Overlay } = await import('./overlay.js'); show = new Overlay(root, physics); } else if (!on && show) { show.dispose(); show = null; }
      return on;
    });
  }

  return police;
}

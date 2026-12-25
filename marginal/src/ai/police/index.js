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
import { HEAT, KINDS, POLICE, POSTS, RESPONSE, tierRow } from '../../content/police.js';
import { Block } from './block.js';
import { Heli } from './heli.js';
import { hyp } from './helm.js';
import { Kit } from './kit.js';
import { Officer } from './officer.js';
import { Trail, arrestMeter, givePlaces, grabMeter } from './pursuit.js';
import { blockSpot, entries, exits, pointOn, predict } from './roads.js';
import { STRINGS } from './strings.js';
import { Unit } from './unit.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
  let order = null;                                      // level 1: `{ unit, t, run, talk, officer, still }`
  let stops = 0;                                         // small offences that ended in a word
  let hands = 0; let lineAt = -9; let missed = 0; let show = null; let look = 0;
  let way = [];                                          // where he will probably drive
  const him = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, heading: 0, vehicle: null, foot: true };
  const mind = { x: 0, y: 0, z: 0 };                     // where they believe he is
  let row = null; let rowOf = ''; let shed = 0;          // `shed`: by the pace keeper
  const tier = () => { const { quality } = ctx.config; if (!row || rowOf !== quality) { rowOf = quality; row = tierRow(quality, Boolean(ctx.config.phone), shed); } return row; };
  const rules = () => RESPONSE[heat?.level ?? 0];
  const night = () => 1 - (1 - POLICE.night) * (ctx.env?.night ?? 0);

  // ---- what stands and drives about -----------------------------------------------------------

  const boxes = []; const pool = []; const rails = []; const railPool = []; const cars = []; let boxAt = -1; let railAt = -99;
  const list = [];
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

  /** @param {{ x, y, z, heading }} who @param {{ sight, back }} def @param {number} up height of the eyes */
  function canSee(who, def, up, wide = 1.25) {
    const dx = him.x - who.x; const dz = him.z - who.z; const d = hyp(dx, dz);
    const ahead = Math.abs(wrap(Math.atan2(dx, -dz) - who.heading)) < wide;
    const range = (ahead ? def.sight : def.back) * night() * (heat.level && d > 12 ? familiar() : 1) * (him.foot && player.crouching ? POLICE.crouch : 1);
    if (d > range || player.state === 'down') return false;
    return free(who.x, who.y + up, who.z, him.x, him.y + (him.foot ? 1.4 : 1.1), him.z);
  }

  function lookOut() {
    let any = false;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if ((ticks + i) % POLICE.look === 0 && u.vehicle.alive) {
        u.d = hyp(him.x - u.x, him.z - u.z);
        const awake = u.vehicle.driver || u.mode === 'block';
        u.clear = u.d < 110 && free(u.x, u.y + 1.25, u.z, him.x, him.y + 1.1, him.z);
        u.open = u.clear && u.d < 42 && free(u.x, u.y + 0.55, u.z, him.x, him.y + 0.6, him.z);
        u.sees = Boolean(awake) && u.clear && u.mode !== 'lost' && canSee(u, u.def, 1.3);
      }
      any ||= u.sees && u.vehicle.alive;
    }
    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];
      if ((ticks + i * 2 + 3) % POLICE.look === 0) {
        o.d = hyp(him.x - o.x, him.z - o.z);
        o.clear = o.d < 60 && free(o.x, o.y + 1.5, o.z, him.x, him.y + (him.foot ? 1.2 : 0.9), him.z);
        o.sees = o.clear && !o.down && canSee(o, o.def, 1.6, 1.4);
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
    const unit = new Unit(sys, kind, vehicle, d);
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
    if (order?.unit === unit) order = null;
    for (const o of officers) if (o.unit === unit) o.unit = null;
    unit.drop();
    if (unit.vehicle.alive && unit.vehicle.owner !== 'player' && player.vehicle !== unit.vehicle) unit.vehicle.despawn();
    events.emit('police:gone', { unit });
  }

  /** Enter the scene somewhere out of sight. @returns {Unit|null} */
  function enter(kind, near, far) {
    const def = KINDS[kind]; const p = heat.level && !sees ? heat.last : him;
    const c = { x: p.x, z: p.z, heading: him.heading };
    for (const q of entries(world, c, near, far, random, { main: def.mainRoads, tries: 8 })) {
      const mine = hyp(q.x - him.x, q.z - him.z);
      if (mine < near * 0.8) continue;
      const ahead = Math.abs(wrap(Math.atan2(q.x - him.x, him.z - q.z) - him.heading));
      if (him.speed > 4 && ahead < POLICE.spawn.ahead && mine < 160) continue;                       // never before his bumper
      if (him.speed > 8 && ahead > 2 && random() < 0.65) continue;                                   // from behind he would never catch up
      if (!hidden(q.x, q.y, q.z) || vehicles.nearest(q.x, q.z, POLICE.spawn.clear) || (traffic.carsNear(q.x, q.z, POLICE.spawn.clear).length > 0)) continue;
      return make(kind, q, { speed: heat.level ? 13 : 6 });
    }
    return null;
  }

  function officer(kind, o) {
    if (officers.length >= tier().officers) return null;
    const one = new Officer(sys, kind, { ...o, seed: 1 + Math.floor(random() * 24) });
    one.d = hyp(him.x - one.x, him.z - one.z);
    officers.push(one);
    return one;
  }

  function dismiss(one, seconds = 1.2) { const i = officers.indexOf(one); if (i >= 0) officers.splice(i, 1); if (order?.officer === one) order.officer = null; one.leave(seconds); }

  /** Somebody gets out. */
  function getOut(unit) {
    if (unit.v > 1.6 || officers.length >= tier().officers) return null;
    let seat = -1;
    for (let i = 1; i < unit.vehicle.seats.length; i++) if (unit.vehicle.seats[i].occupant === 'dummy') { seat = i; break; }
    const solo = seat < 0 && unit.def.crew === 1 && unit.vehicle.driver && Math.abs(unit.v) < 0.4;       // the rider of a motorcycle gets off
    if (solo) seat = 0; else if (seat < 0 || unit.out.filter((o) => o.alive).length >= unit.def.out) return null;
    unit.door(seat, door);
    if (physics.raycast({ x: unit.x, y: unit.y + 1, z: unit.z }, { x: door.x - unit.x, y: 0, z: door.z - unit.z }, hyp(door.x - unit.x, door.z - unit.z) + 0.3, physics.GROUPS.STATIC, cast)) return null;
    const one = officer(unit.kind, { x: door.x, y: physics.groundAt(door.x, door.z, unit.y + 1.4), z: door.z, heading: door.heading, unit });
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

  const calling = () => units.filter((u) => u.fit && u.mode !== 'block' && u.mode !== 'free');

  /** Who is needed, who is not. Twice a second. */
  function director() {
    const { level } = heat; const r = rules(); const t = tier();
    const moving = calling();
    // ---- those that have become useless
    for (const u of [...units]) {
      if (u.mode === 'free') continue;
      const far = u.d > POLICE.lostAt || (u.d > POLICE.leave && hidden(u.x, u.y, u.z, t.appear * 1.1));
      const idle = !u.fit || u.mode === 'leave' || u.mode === 'lost';
      if ((u.mode === 'block' && !blocks.some((b) => b.units.includes(u)) && far) || (u.mode !== 'block' && ((idle && far) || u.d > POLICE.lostAt || !u.vehicle.alive || (u.mode === 'patrol' && u.d > t.appear * 1.35)))) remove(u);
    }
    for (const o of [...officers]) {
      if (o.post || o.unit?.fit) continue;
      const bored = level === 0 || (!o.sees && o.d > POLICE.officer.forget);
      if ((bored && o.d > 35 && hidden(o.x, o.y, o.z, 70)) || o.d > 130 || (o.down && o.lies === Infinity && o.age > 12 && o.d > 18)) dismiss(o);
    }
    if (busy || quiet.size) return;
    // ---- the town at peace: a patrol or two, and somebody on foot at a public place
    if (!level) {
      for (const u of moving) if (u.mode !== 'patrol' && u.mode !== 'leave') standDown(u);
      if (moving.filter((u) => u.mode === 'patrol').length < t.patrols && units.length < t.patrols + 2) { const u = enter('patrol', t.appear * 0.55, t.appear * 1.05); if (u) u.mode = 'patrol'; }
      posts();
      return;
    }
    posts();
    // ---- an alert: who is near comes first, then others are sent
    const cap = t.units[Math.min(level, 5)];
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
        if (u) { call(u); active++; wait = r.every * (0.8 + 0.4 * random()); } else wait = 0.5;
      }
    }
    // ---- left behind, or too many for the level
    for (const u of moving) if (u.mode === 'chase' && u.d > 250 && !u.sees && him.speed > 6 && moving.some((o) => o !== u && o.d < 90)) standDown(u);
    let over = active - cap;
    for (const u of [...moving].sort((a, b) => b.d - a.d)) if (over > 0 && u.mode !== 'patrol' && u.mode !== 'leave' && u.d > 60) { standDown(u); over--; }
    // ---- road blocks
    blockWait -= EVERY;
    if (r.block && blocks.reduce((n, b) => n + (b.exit ? 0 : 1), 0) < r.block && blockWait <= 0 && him.vehicle && him.speed > 8 && heat.state === 'seen') { if (setBlock(r)) blockWait = r.blockEvery; else blockWait = 0; }      // else look again in half a second: on Low only some twenty metres of a straight road are both solid and out of sight
    exitWait -= EVERY;
    if (r.close && him.vehicle && exitWait <= 0) closeExits(r, t.closed);
  }

  function call(u) { u.mode = 'chase'; u.siren = true; u.arrived = false; }

  function standDown(u) { u.mode = 'leave'; u.siren = false; u.to = null; u.goal = null; }

  function setBlock(r) {
    const spot = blockSpot(world, way, POLICE.block, (q) => vacant(q, 150));
    if (!spot) return false;
    place(spot, r);
    return true;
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
    const { level, state } = heat;
    if (state === 'seen' && him.vehicle && ticks % 20 === 0) {
      const near = units.filter((u) => u.fit && (u.mode === 'chase' || u.mode === 'search') && u.d < 60);
      if (near.length) {
        const fx = Math.sin(him.heading); const fz = -Math.cos(him.heading);
        const places = givePlaces(near.map((u) => ({ along: (u.x - him.x) * fx + (u.z - him.z) * fz, side: -(u.x - him.x) * fz + (u.z - him.z) * fx, role: u.def.role })), Boolean(rules().box) && him.speed < 24);
        near.forEach((u, i) => { u.place = places[i]; });
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      u.tick(h);
      if (!u.driver || u.mode === 'free') continue;                               // a road block, or somebody else gives the orders
      if (u.vehicle.driver === null && u.mode !== 'lost') { if (u.driver.order !== 'idle') u.stop(); continue; }           // the rider is on foot
      if (!u.fit) { if (u.siren && u.vehicle.state.wrecked) u.siren = false; continue; }
      if (u.mode === 'patrol' || u.mode === 'leave') { cruise(u); continue; }
      if (!level) { standDown(u); continue; }
      if (busy) { u.stop(); continue; }
      if (order && u === order.unit) { stopping(u, h); continue; }
      if (state === 'seen') { u.mode = 'chase'; u.goal = null; u.pursue(h, him, rules()); } else seek(u);
      u.siren = u.kind !== 'detective' || u.d < 70;
    }
  }

  /** About the town, by the rules; or away from here. */
  function cruise(u) {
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
  function seek(u) {
    const { zone, last } = heat;
    u.mode = 'search';
    const i = trail.near(u.x, u.z, POLICE.crumbs.reach);
    if (missed < POLICE.warm.follow && i >= 0 && u.vehicle.mode !== 'rails' && (trail.pts.length - i) * trail.step > 8 && trail.pts[i].wheels) {      // the way he took is still warm
      const e = trail.pts[trail.pts.length - 1];
      him2.x = e.x; him2.z = e.z; him2.y = e.y; him2.speed = 14; him2.vehicle = him.vehicle ?? NOBODY; him2.heading = him.heading;
      const { open } = u; u.open = false; u.pursue(1 / 60, him2, RESPONSE[0]); u.open = open;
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
  const him2 = { x: 0, y: 0, z: 0, speed: 0, heading: 0, vehicle: null }; const NOBODY = { spec: { dims: { length: 4 } } };

  // ---- level 1: a word -------------------------------------------------------------------------

  function orders(h) {
    const { level, state } = heat;
    if (level !== 1 || busy) { order = null; return; }
    if (!order) {
      if (state !== 'seen') return;
      let u = null; for (const q of units) if (q.fit && q.sees && q.d < (u?.d ?? 45) && q.mode !== 'leave') u = q;
      let o = null; if (!u) for (const q of officers) if (q.sees && !q.down && q.d < (o?.d ?? 25)) o = q;
      if (!u && !o) return;
      if (u) call(u);
      order = { unit: u ?? null, officer: o ?? null, by: (u ?? o).kind, t: 0, run: 0, still: 0, talk: 0 };
      say(order.by, him.vehicle ? 'order' : 'foot', 3.5, true);
      const { audio } = systems; const from = u ?? o; audio?.play?.('whistle', { x: from.x, y: from.y + 1.6, z: from.z }); audio?.play?.('shout', { x: from.x, y: from.y + 1.6, z: from.z, delay: 0.3 });
      events.emit('police:order', { by: order.by });
    }
    order.t += h;
    if (order.unit && !order.unit.fit) { order = null; return; }
    if (order.officer && (!order.officer.alive || order.officer.down)) order.officer = null;
    const who = order.unit ?? order.officer;
    if (!who) { order = null; return; }
    // ---- he does not listen
    const { resisting } = HEAT; const { stop } = POLICE;
    if (order.t > stop.choose && him.speed > (him.vehicle ? resisting.speed : 3) && state === 'seen') order.run += h; else order.run = Math.max(0, order.run - h * 0.5);
    if (order.run > resisting.seconds) { const { by } = order; order = null; heat.add('failToStop', { seen: true }); say(by, 'chase', 3, true); return; }
    // ---- he does
    const waiting = him.speed < stop.still && hyp(who.x - him.x, who.z - him.z) < stop.near;
    order.still = waiting ? order.still + h : Math.max(0, order.still - 2 * h);
    if (order.unit && order.still > 1.1 && !order.officer && Math.abs(order.unit.v) < 1.5) order.officer = getOut(order.unit);
    const o = order.officer; let there = false;
    if (o && !o.down) {
      const p = beside(o); there = hyp(p.x - o.x, p.z - o.z) < 1.1 && him.speed < stop.still;
      if (order.still > 0.3 || !him.vehicle) { if (there) { o.stand(Math.atan2(him.x - o.x, o.z - him.z)); o.watch(him); } else o.go(p.x, p.z, order.unit ? 2.6 : him.speed > 2 ? 4 : 2.6, 0.7); }
    }
    if (there || (order.still > 8)) {                                             // nobody can get to him: through the loudspeaker
      if (heat.arrestable) {                                                       // no matter of words: the bar, for as long as he lets them
        if (player.state !== 'down') meter = Math.min(1, meter + h / (him.vehicle ? POLICE.arrest.seconds : POLICE.grab.seconds));
        if (meter >= 1) { const { by } = order; order = null; void arrest(by); }
        return;
      }
      if (order.talk === 0) { order.free = stops < stop.spared; say(o?.kind ?? order.by, 'warn', stop.talk + 1, true); o?.play('talk', { layer: 'upper', fade: 0.3 }); }
      order.talk += h;
      if (order.talk > stop.talk) {
        o?.character?.stop?.({ layer: 'upper', fade: 0.3 }); o?.watch(null);
        stops++;
        if (!order.free) heat.charge(HEAT.fines[1], 'fine');
        heat.say(null, order.free ? 'heat.warned' : 'heat.fined', 4, { n: HEAT.fines[1] });
        order = null;
        heat.clear('warning');
      }
    } else meter = Math.max(0, meter - h * POLICE.grab.ease);
  }

  /** Behind him; when he stands, a little way off his bumper. */
  function stopping(u, h) {
    u.siren = true; u.place = 'behind'; u.mode = 'chase';
    if (him.speed < 1.5 && u.d < 13 && u.open) { u.stop(); return; }
    u.pursue(h, him, RESPONSE[1]);
  }

  const spot = {};
  /** Where to stand to talk to him, or to get at him: at his door, or in front of him. */
  function beside(o) {
    const v = him.vehicle;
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
      const { dims } = v.spec; const nose = -(dims.wheelbase / 2 + dims.overhangF) - 0.8; const tail = nose + dims.length + 1.6;
      const end = lz < (nose + tail) / 2 ? nose : tail; const past = end === nose ? lz < nose + 0.5 : lz > tail - 0.5;
      const px = past ? Math.sign(mx) * w : Math.sign(lx || mx) * w;
      spot.x = him.x + c * px - n * end; spot.z = him.z + n * px + c * end;
    }
    return spot;
  }

  // ---- on foot ---------------------------------------------------------------------------------

  function walkers(h) {
    const { level, state } = heat; const seen = state === 'seen'; const r = rules(); const { officer: O } = POLICE;
    // ---- out of the cars
    if (level > 1 && !busy && ticks % 12 === 0 && seen) {
      for (const u of units) if (u.fit && u.mode === 'chase' && Math.abs(u.v) < 1.5 && ((!him.vehicle && u.d < 24) || (him.vehicle && him.speed < 1.5 && u.d < 14))) getOut(u);
    }
    const calm = harmless();
    for (let i = officers.length - 1; i >= 0; i--) {                              // backwards: who leaves takes himself out of the list
      const o = officers[i];
      o.tick(h);
      if (!physics.isAlive(o.body)) { dismiss(o, 0); continue; }
      if (o.down || o === order?.officer) continue;
      if (busy) { if (o.state === 'go') o.stand(Math.atan2(him.x - o.x, o.z - him.z)); continue; }
      if (level === 0) { rest(o, h); continue; }
      if (level === 1) { if (o.post && o.d > 30) rest(o, h); else if (o.unit && !order) getIn(o); else if (o.sees && !him.vehicle && !order?.unit) o.go(him.x, him.z, 3.2, 4); else if (!o.unit) rest(o, h); continue; }
      const away = him.vehicle && (him.speed > 4 || o.d > O.back);
      if (away || (!seen && o.unit && missed > 5)) { if (o.unit) { getIn(o); continue; } }
      if (seen && o.d < 65) {
        const p = him.vehicle ? beside(o) : him;
        const close = hyp(p.x - o.x, p.z - o.z);
        const surrender = hands > 0 && !him.vehicle;
        if (r.arms && !calm && o.shot <= 0 && systems.combat?.fire && o.clear && o.d > POLICE.fire.from && o.d < POLICE.fire.to) shoot(o);
        if (o.aim > 0) continue;                                                  // between two shots he comes nearer
        const off = r.arms && !him.vehicle && player.armed?.clip !== undefined && o.clear && o.d < POLICE.fire.apart;      // he has a gun in his hand: nobody walks into it
        if (off || close < (him.vehicle ? 0.8 : 1.15)) o.stand(Math.atan2(him.x - o.x, o.z - him.z));
        else if (o.clear || him.vehicle) o.go(p.x, p.z, surrender && o.d < 9 ? 3 : him.vehicle ? 4.6 : O.run, him.vehicle ? 0.6 : 0.9);
        else follow(o);
        o.watch(o.d < 20 ? him : null);
      } else if (missed < 8 && o.d < 60) follow(o); else if (o.unit) getIn(o); else rest(o, h);
    }
  }

  /** Round the corner he went. */
  function follow(o) {
    const i = trail.near(o.x, o.z, 9);
    if (i < 0) { o.go(heat.last.x, heat.last.z, POLICE.officer.run, 1.5); return; }
    const p = trail.pts[Math.min(trail.pts.length - 1, i + 2)];
    o.go(p.x, p.z, POLICE.officer.run, 0.8);
  }

  function rest(o, h) {
    o.watch(null);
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
    if (heat.level === 1 && !order) meter = Math.max(0, meter - h * POLICE.grab.ease);
    const { grab, baton, arrest: A, surrender } = POLICE; const { level } = heat;
    let first = null; for (const o of officers) if (!o.down && o.d < (first?.d ?? 60)) first = o;
    if (him.vehicle) {
      hands = 0;
      if (level < 2) return;
      let atDoor = 0; for (const o of officers) if (!o.down && o.d < 40 && distanceToBody(o) < 1.7) atDoor++;
      let round = 0; for (const u of units) if (u.d < 30 && u.fit && u.mode !== 'block' && distanceBetween(u) < A.unit - 5) round++;
      held.speed = him.speed; held.units = round; held.officers = atDoor; held.seen = heat.state === 'seen';
      meter = arrestMeter(meter, held, A, h);
      if (atDoor && meter > 0.3 && !doorSaid) { doorSaid = true; say(first.kind, null, 2, true, 'police.door'); }
      if (meter === 0) doorSaid = false;
      if (meter >= 1) void arrest(first?.kind ?? 'patrol');
      return;
    }
    // ---- he stands still with empty hands: he gives up
    const still = him.speed < surrender.still && !player.armed && player.state === 'foot' && heat.state === 'seen';
    const was = hands;
    hands = still ? hands + h : 0;
    if (level > 1 && was < surrender.seconds && hands >= surrender.seconds) { player.character?.play('handsUp', { layer: 'upper', fade: 0.3 }); say(first?.kind ?? nearest()?.kind ?? 'patrol', 'up', 2.5, true); }
    if (was >= surrender.seconds && hands === 0) player.character?.stop?.({ layer: 'upper', fade: 0.2 });
    if (level < 2) return;
    up = player.state === 'down' ? 0 : up + h; let by = null; let near = 0;
    for (let i = 0; i < officers.length; i++) { const o = officers[i]; if (!o.down && o.reel <= 0 && Math.abs(o.y - him.y) < 1.4 && hyp(o.x - him.x, o.z - him.z) < (player.state === 'down' ? 2.2 : grab.reach)) { near++; by ??= o; } }
    reach.near = near; reach.speed = him.speed; reach.down = player.state === 'down' && player.health > 0; reach.rising = up < grab.rise;
    meter = grabMeter(meter, reach, grab, h);
    if (meter >= 1 && by && player.state === 'foot') { void arrest(by.kind); return; }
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
  async function arrest(by = 'patrol') {
    if (busy || !started || player.health <= 0) return;
    busy = true;
    const safe = shelter();
    const level = Math.max(1, heat.level); const fine = HEAT.fines[level];
    const release = player.lock('arrest');
    try {
      say(by, 'arrest', 3.5, true);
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
        heat.clear('arrest');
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
    trail.clear(); known = null; order = null; way = [];
  }

  // ---- words -----------------------------------------------------------------------------------

  /** @param {string} kind who @param {string|null} what of `say.<kind>` @param {boolean} [now] also right after another line */
  function say(kind, what, seconds = 3, now = false, key = `police.say.${kind}.${what}`) {
    if (!now && ctx.time.now - lineAt < 7) return;
    lineAt = ctx.time.now;
    heat.say('police.name.' + kind, key, seconds);
    ctx.events.emit('speech', { kind: 'police', speaker: 'police.name.' + kind, key, seconds });
  }

  function nearest() {
    let n = null;
    for (const u of units) if (u.fit && u.d < (n?.d ?? Infinity)) n = u;
    for (const o of officers) if (!o.down && o.d < (n?.d ?? Infinity)) n = o;
    return n;
  }

  // ---- the system ------------------------------------------------------------------------------

  const sys = {
    ctx, trail, meet,
    get physics() { return physics; },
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
    things(self, target) { gather(); list.length = 0; for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; if (!b.vehicle || (b.vehicle !== self && b.vehicle !== target)) list.push(b); } if (him.foot) { WALKER.x = him.x; WALKER.z = him.z; WALKER.vx = him.vx; WALKER.vz = him.vz; list.push(WALKER); } return list; },
  };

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
    /** They do not know any more what he drives. */
    forget() { known = null; known = NEVER; },
    /** Nobody new comes, those who are there leave, until everybody who asked for it has called his `release()`. */
    suspend(reason = 'mission') { const token = { reason }; quiet.add(token); for (const u of units) if (u.driver) standDown(u); return () => { quiet.delete(token); }; },

    stats() {
      return {
        units: units.map((u) => ({ id: u.id, kind: u.kind, mode: u.mode, how: u.how, place: u.place, x: u.x, z: u.z, v: u.v, d: hyp(him.x - u.x, him.z - u.z), sees: u.sees, rails: u.vehicle.mode === 'rails', wrecked: u.vehicle.state.wrecked })),
        officers: officers.map((o) => ({ kind: o.kind, state: o.state, x: o.x, z: o.z, d: hyp(him.x - o.x, him.z - o.z), sees: o.sees, post: Boolean(o.post) })),
        blocks: blocks.map((b) => ({ x: b.x, z: b.z, heading: b.heading, gap: b.gap, width: b.width, exit: b.exit, spikes: Boolean(b.strip), vehicles: b.units.length })), helicopter: Boolean(heli?.active), suspended: [...quiet].map((t) => t.reason), sees, meter, hands, stops, order: order && { t: order.t, run: order.run, still: order.still, talk: order.talk }, tickMs: ms, longest: slow,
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
      heli = new Heli(sys, kit, root);
      events.on('game:ready', () => { started = true; track(1 / 60); posts(true); });
      events.on('game:teleport', ({ x, z }) => {
        if (!started || hyp(x - him.x, z - him.z) < 60) return;
        if (!heat.level) { clean(); track(1 / 60); posts(true); } else trail.clear();
      });
      events.on('heat:change', ({ level, prev, reason }) => {
        if (level > prev) { wait = Math.min(wait, prev ? 1 : 2.5); if (level === 3) blockWait = 6; const n = nearest(); if (level > 1 && prev >= 1 && n && n.d < 90) say(n.kind, 'chase'); }
        if (!level) { for (const u of units) if (u.driver && u.mode !== 'patrol' && u.mode !== 'free') standDown(u); meter = 0; known = null; if (reason === 'down') { hands = 0; } }
      });
      events.on('heat:state', ({ state }) => { if (state === 'search') { const n = nearest(); if (n && n.d < 120) say(n.kind, 'lost'); missed = 0; } });
      events.on('player:enterVehicle', ({ vehicle }) => {
        const u = vehicle?.police;
        if (!u) return;
        for (let i = 1; i < vehicle.seats.length; i++) if (vehicle.seats[i].occupant === 'dummy') vehicle.setOccupant(i, null);
        for (const o of u.out) o.unit = null;
        const i = units.indexOf(u); if (i >= 0) units.splice(i, 1);
        kit?.keep(u);
        u.drop();
        vehicle.owner = 'player';
        if (order?.unit === u) order = null;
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
      events.on('combat:hit', ({ target, amount = 0, by }) => { if (target instanceof Officer && by !== target && !(by instanceof Officer)) { if (target.hurt(amount)) heat.add('officerDown', { x: target.x, z: target.z }); } });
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
      if (since > EVERY) { since = 0; if (heat.level > 1 && him.vehicle) way = predict(world, him.x, him.z, him.heading, 420, him.y); else way = []; director(); }
      orders(h);
      drivers(h);
      walkers(h);
      for (let i = blocks.length - 1; i >= 0; i--) if (!blocks[i].tick(h, him, heat.level)) blocks.splice(i, 1)[0].end();
      if (busy) halt();
      heli.tick(h, him, Boolean(rules().heli) && !busy && !quiet.size, heat, free);
      holding(h);
      if (heat.state === 'seen' && ctx.time.now - lineAt > 22) { const n = nearest(); if (n && n.d < 50) say(n.kind, him.vehicle ? 'chase' : 'foot'); }
      const took = performance.now() - t0; ms += (took - ms) * 0.05; slow = Math.max(slow * 0.999, took);
    },

    update(dt) {
      if (!started) return;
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

  /** Where he is and how he moves; the way behind him while they know it. */
  function track(h) {
    const v = player.vehicle; const p = player.position;
    him.vehicle = v; him.foot = !v;
    if (v?.body) { const u = v.body.linvel(vel); him.vx = u.x; him.vz = u.z; } else { const l = Math.max(h, 1e-3); const ax = (p.x - him.x) / l; const az = (p.z - him.z) / l; const jump = hyp(ax, az) > 40; him.vx = jump ? 0 : him.vx * 0.8 + ax * 0.2; him.vz = jump ? 0 : him.vz * 0.8 + az * 0.2; }
    him.x = p.x; him.y = p.y; him.z = p.z; him.speed = hyp(him.vx, him.vz); him.heading = player.heading;
    if (heat.level && (heat.state === 'seen' || missed < POLICE.warm.known)) trail.add(p.x, p.y, p.z, Boolean(v)); else if (!heat.level) trail.clear();
    mind.x = heat.last.x; mind.z = heat.last.z;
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
  const notice = { kind: 'order', value: 0, hint: '', off: false };
  let urged = 0;                                         // s of this alert that he was told to put it away
  function tellHim(dt) {
    if (!heat.notice) return;
    const { stop } = POLICE; notice.kind = '';
    if (!heat.level) urged = 0;
    if (busy || !heat.level) { heat.notice(null); return; }
    if (meter > 0.01) { notice.kind = 'arrest'; notice.value = meter; notice.hint = him.vehicle ? 'drive' : player.state === 'down' ? 'down' : 'foot'; } else if (order && order.talk === 0) {
      if (order.run > 0.3) { notice.kind = 'flight'; notice.value = order.run / HEAT.resisting.seconds; notice.hint = 'flight'; } else { notice.kind = 'order'; notice.value = clamp(1 - order.t / stop.choose, 0, 1); notice.hint = order.still > 0 ? 'wait' : him.vehicle ? 'pull' : 'stand'; }
    } else if (heat.level > 1 && heat.state === 'seen' && player.armed && player.state === 'foot' && him.speed < POLICE.grab.loose && urged < POLICE.urge) { urged += dt; notice.kind = notice.hint = 'armed'; notice.value = 0; }
    heat.notice(notice.kind ? notice : null);
  }

  /** Blue light on the lower edge of the picture: sirens near him that the camera does not show. */
  function shine() {
    const c = ctx.camera; if (!c?.getWorldDirection || !ctx.gfx) return;
    let strength = 0; let side = 0;
    if (heat.level && !busy) {
      c.getWorldDirection(view); const h = Math.atan2(view.x, -view.z);
      for (const u of units) {
        if (!u.siren || !u.vehicle.alive || u.vehicle.state.wrecked) continue;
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
    debug.register('police.arrest', () => { void arrest(); });
    debug.register('police.clear', () => clean());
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

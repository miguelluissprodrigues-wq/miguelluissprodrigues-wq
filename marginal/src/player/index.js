/**
 * player — Tico on foot, at the wheel, and the cameras (DESIGN 6, id `player`; API, numbers and limits: docs/systems/player.md).
 *
 * Public: `position`, `heading`, `speed`, `vehicle`, `character`, `state`, `health`, `armour`, `armed`, `prompt`, `interactables`,
 *   `respawn`, `lock`, `unlock`, `enter`, `leave`, `reset`, `hurt`, `heal`, `addArmour`, `knockDown`, `setArmed`, `view`, `aim`.
 * Events emitted: `player:spawn enterVehicle exitVehicle zone street state hurt down respawn heal knockdown attack prompt land alarm`,
 *   `crime` (`carTheft`, `carjack`), `vehicle:impact` (when a vehicle hits him).
 * Events consumed: `game:ready`, `game:teleport`, `vehicle:impact`, `vehicle:despawn`, `input:device`, `i18n:change`, `contact:start` of physics.
 * Owns the input base context, the camera and the subject. Setting: `drive.assist` (default true). Knob: `vehicles.light` (lamps.js); on Low the driver of a closed car
 * is drawn only while he fires out of its window.
 */
import { Quaternion } from 'three';
import { VEHICLE_NAMES } from '../content/names.js';
import { CABIN, Cabin } from './cabin.js';
import { CameraRig, FOOT_VIEWS, VEHICLE_VIEWS } from './cameras.js';
import { SteerAssist, driveInput, freeSpot, standHeight } from './drive.js';
import { Evicted } from './evicted.js';
import { Interactables } from './interact.js';
import { lampKnob } from './lamps.js';
import { Whereabouts } from './places.js';
import { STRINGS } from './strings.js';
import { angleTo, boxOf, clamp, headingOf, headingOfQuat, toLocal, toWorld, upOf } from './util.js';
import { GAIT, Walker } from './walker.js';

export { driveInput, freeSpot, roadSpot, standHeight } from './drive.js';

const KMH = 3.6;
/** Health and harm. Speeds in m/s. */
export const HARM = {
  carFrom: 2, carPer: 1.55, carPower: 1.5,  // health = per · (closing speed − from)^power: 30 km/h 25, 50 km/h 64, 70 km/h dead
  roll: 1.5, rollFrom: 7,                   // health per m/s beyond, for who jumps out of a moving vehicle
  tumble: 13, rolling: 0.9,                 // m/s: slower than this he rolls over once and is on his feet again, after so many s
  thrownFrom: 5,                            // change of speed that throws a rider off
  thrownPer: 3.2,
  lie: 0.7, quiet: 1,                       // s on the ground before he gets up; s in which the same car does not hit again
  wake: 4.5,                                // s until he wakes at the hospital, while nobody else sees to it
  calm: 8, mend: 1, mendTo: 50,             // after so many s without harm, health per s, up to here (GAME_DESIGN 5)
};
const EDGE = 4;                             // m inside the world border
const FAR_RESET = 80;                       // m; a road further off needs a teleport
const ALARM = 13;                           // s
const LOCKED = 0.28; const ALARMED = 0.45;  // of parked cars; of those that are forced
const OVERTURNED = 1.2;                     // s
const KEEP = 90;                            // m: a vehicle he has left is part of his save within this

const at = { x: 0, y: 0, z: 0 }; const vel = { x: 0, y: 0, z: 0 }; const loc = { x: 0, y: 0, z: 0 }; const foot = { x: 0, y: 0, z: 0 }; const tmp = { x: 0, y: 0, z: 0 };
const quat = new Quaternion(); const quat2 = { x: 0, y: 0, z: 0, w: 1 };
const PERSON = 0.58;                        // m between the middles of two people
const TOUCH = 0.44; const NEARING = 10;     // m, at which they touch; 1/s: m/s towards somebody for every metre that is left until then
const LOW_ROOF = 1.75;                      // m: over a vehicle no higher than this the camera looks
/** A number, or an error that names the method. */
function number(method, value, what = 'amount') { if (!Number.isFinite(value)) throw new TypeError(`player.${method}: ${what} is ${value}`); }
const NO_LOOK = Object.freeze({ dx: 0, dy: 0 });

export default function create(ctx) {
  const { world, events, input } = ctx;
  let physics = null; let vehicles = null; let who = null;
  let walker = null; let cabin = null; let rig = null; let evicted = null; let places = null;
  let cockpitOf = () => null;
  let started = false; let saved = null;
  let car = null;                            // the vehicle he drives, null on foot
  let mine = null;                           // the last one he drove: kept for him
  let state = 'foot';
  let health = 100; let armour = 0; let unhurt = 0; let armed = null;
  let down = null;                           // { t, cause, up } while he lies
  let hop = false;                           // a wish to get out that waits for the vehicle to stop
  let lamps;                                 // undefined: by themselves
  let overturned = 0; let sinking = 0; let returning = false; let respawning = false;
  let target = null; let offered = null; let promptKey = '';
  let lastSpeed = 0; let hitBy = null; let hitAge = 9;
  let speedLine = null; let promptLine = null; let placeLine = null; let page = null;
  let punching = 0; let device = '';
  const offs = [];
  const locks = new Set();
  const forced = new WeakSet();              // vehicles whose lock he has broken, or that are his
  const taken = new WeakSet();               // vehicles he has had already: to take one again is no new crime
  const alarms = new Map();                  // vehicle → s left
  const drive = {}; const assist = new SteerAssist();
  const command = { dx: 0, dz: 0, push: 0, sprint: false, crouch: false, jump: false, face: null, strafe: undefined, glide: null, pushX: 0, pushZ: 0 };
  const position = { x: 0, y: 0, z: 0 };
  const interactables = new Interactables();
  const subject = { mode: 'foot', x: 0, y: 0, z: 0, heading: 0, speed: 0, look: NO_LOOK, lookBack: false, aiming: false, armed: false, sprinting: false, crouching: false, lying: false, swimming: false, size: 1.75, recentre: 0, quaternion: quat, spec: null, turn: 0, slide: 0, seat: null };
  const casts = { balls: new Map(), sight: {}, thin: {} };

  const emit = (type, payload) => events.emit(type, payload);
  const locked = () => locks.size > 0;
  const seaAt = (x, z) => ctx.systems.ocean?.heightAt(x, z) ?? 0;
  const active = () => started && !locked() && (input.context === 'foot' || input.context === 'vehicle');

  // ---- state --------------------------------------------------------------------------------

  function setState(next) {
    if (next === state) return;
    const prev = state;
    state = next;
    emit('player:state', { state, prev });
  }

  /** What `state` is, from what goes on. */
  function judge() {
    if (down) setState('down');
    else if (cabin.busy || respawning) setState('busy');
    else if (car) setState('vehicle');
    else if (locked()) setState('busy');
    else if (walker.phase === 'swim') setState('swim');
    else if (walker.phase === 'climb') setState('busy');
    else setState('foot');
  }

  function where() {
    const v = cabin?.inside ? cabin.vehicle : car;
    if (v?.alive && v.body) {
      v.body.translation(position);
      const h = headingOfQuat(v.body.rotation(quat));
      if (Number.isFinite(h)) heading = h;
    } else if (walker) { position.x = walker.x; position.y = walker.y; position.z = walker.z; heading = walker.heading; }
    return position;
  }
  let heading = 0;

  // ---- appearing ------------------------------------------------------------------------------

  /** Stand somewhere. `y`: the height to stand at, as in `game:teleport`. */
  function stand(x, z, h, y) {
    const floor = standHeight(physics, world, x, z, y);
    walker.place(x, floor, z, h);
    physics.sync();
    if (who) {
      ctx.systems.characters.root.add(who.object3D);
      physics.addInterpolated(walker.body, who.object3D);
      who.stop({ fade: 0 });
      who.setLocomotion(0, 0);
    }
    down = null;
    input.setBase('foot');
    where();
  }

  function start() {
    const place = ctx.game.start;
    started = true;
    down = null; respawning = false; lastSpeed = 0;
    input.offer?.('map', Boolean(ctx.systems.map || ctx.systems.ui));             // no button that nothing answers
    if (saved?.vehicle) {
      const { type, color, plate, seed } = saved.vehicle;
      const y = standHeight(physics, world, place.x, place.z, place.y) + 0.02;
      const v = vehicles.spawn(type, { x: place.x, y, z: place.z, heading: place.heading, color, plate, seed });
      physics.sync();
      sit(v);
    } else {
      stand(place.x, place.z, place.heading, place.y);
      if (saved?.left) {
        const l = saved.left;
        if (Math.hypot(l.x - place.x, l.z - place.z) < KEEP && vehicles.solidAt(l.x, l.z) && !vehicles.nearest(l.x, l.z, 2.5)) {
          mine = vehicles.spawn(l.type, { x: l.x, y: standHeight(physics, world, l.x, l.z, l.y) + 0.02, z: l.z, heading: l.heading, color: l.color, plate: l.plate, seed: l.seed, parked: true });
          mine.owner = 'player'; forced.add(mine); taken.add(mine);
        }
      }
    }
    saved = null;
    if (ctx.camera) {
      ctx.game.setCameraOwner('player');
      rig.cut(place.heading);
    }
    places.reset();
    judge();
    emit('player:spawn', { x: position.x, y: position.y, z: position.z, heading });
  }

  /** Whole again without the hospital: somebody has put him elsewhere while he lay there. `respawn` sees to its own. */
  function revive() {
    down = null; health = 100; armour = 0; unhurt = 0;
    const p = where();
    emit('player:respawn', { x: p.x, y: p.y, z: p.z, health });
  }

  function onTeleport({ x, y, z, heading: h }) {
    if (!started) return;
    evicted.clear();
    if (cabin.busy) vacate();
    if (health === 0 && !respawning) revive();
    if (car) {
      car.setPose(x, standHeight(physics, world, x, z, y) + 0.02, z, h);
      lastSpeed = 0; overturned = sinking = 0;
      where();
    } else stand(x, z, h, y);
    rig?.cut(h);
    places.reset();
  }

  // ---- vehicles -------------------------------------------------------------------------------

  /** Behind the wheel at once. */
  function sit(vehicle) {
    cabin.sit(vehicle);
  }

  let leaning = false;
  const canSee = (v) => leaning || ctx.config.quality !== 'low' || v.spec.wheels < 4 || v.spec.class === 'classic';

  function claim(vehicle) {
    ctx.systems.traffic?.release(vehicle);
    if (mine && mine !== vehicle && mine.alive && mine.owner === 'player') mine.owner = null;
    mine = vehicle;
    vehicle.owner = 'player';
    forced.add(vehicle); taken.add(vehicle);
  }

  function onCabin(type, o) {
    const v = cabin.vehicle;
    if (type === 'force') who?.play('punch', { fade: 0.08, speed: 0.56 / CABIN.force });
    else if (type === 'forced') {
      forced.add(v);
      v.body.translation(at);
      const alarm = ctx.rng.value('player.alarm', v.id) < ALARMED;
      if (alarm) { alarms.set(v, ALARM); emit('player:alarm', { vehicle: v, x: at.x, z: at.z }); ctx.systems.audio?.play?.('alarm', { x: at.x, y: at.y, z: at.z, vehicle: v }); }
    } else if (type === 'held') {
      v.body.translation(at);
      if (o.occupied) emit('crime', { kind: 'carjack', x: at.x, z: at.z, severity: 2, witnessed: false, vehicle: v });
      else if (v !== mine && v.owner !== 'player' && !v.free && !taken.has(v)) emit('crime', { kind: 'carTheft', x: at.x, z: at.z, severity: 1, witnessed: false, vehicle: v });
      claim(v);
      v.driver = who ?? player;
      input.setPrompt('enterExit', false);
      input.setBase('vehicle');                                                  // a pedal pressed while he gets in counts when he sits
    } else if (type === 'leaving') {
      input.setBase('foot');
      input.setPrompt('enterExit', false);
    } else if (type === 'seated') {
      claim(v);
      car = v;
      v.driver = who ?? player;
      if (who) who.object3D.visible = canSee(v);
      lamps = undefined; hop = false; overturned = sinking = 0; assist.reset();
      v.body.linvel(vel); lastSpeed = Math.hypot(vel.x, vel.y, vel.z);
      input.setBase('vehicle');
      input.setPrompt('enterExit', true, { label: 'player.exit' });
      emit('player:enterVehicle', { vehicle: v });
    } else if (type === 'out') {
      release(o.vehicle);
      stepOut(o.x, o.y, o.z, o.heading);
      if (who && !o.clip) who.play('land', { fade: 0.1 });
    }
  }

  /** Give the wheel away; the vehicle stays his until he takes another. */
  function release(vehicle) {
    const drove = car === vehicle; leaning = false;
    if (drove) car = null;
    if (vehicle.alive) {
      vehicle.driver = null;
      vehicle.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: 1, horn: false, lights: undefined });
    }
    input.setVehicleSpeed?.(0);
    if (drove) emit('player:exitVehicle', { vehicle });
  }

  /** Out of whatever he sits in, is getting into or out of, or is on his way to: he stands beside it, and it has no driver. */
  function vacate() {
    remember();
    if (!cabin.inside && cabin.phase !== 'pull') { cabin.cancel(true); return; }
    const v = cabin.vehicle; const o = cabin.jump(true);
    release(v); stepOut(o.x, o.y, o.z, o.heading);
  }

  function stepOut(x, y, z, h) {
    walker.place(x, y, z, h);
    if (who) {
      who.object3D.visible = true;
      who.object3D.position.set(x, y, z); who.object3D.rotation.y = -h;
      physics.addInterpolated(walker.body, who.object3D);
      if (left.on) { left.x -= x; left.y -= y; left.z -= z; if (!(Math.hypot(left.x, left.y, left.z) < 2.4)) left.on = false; }
      who.setSteer(0);
    }
    input.setBase('foot');
    input.setPrompt('enterExit', false);
    lastSpeed = 0;
    where();
  }

  /** Where he is seen in his seat, just before he is put beside it: the picture goes on from there (`left`, m, dies away in `animate`). */
  function remember() {
    if (!who?.object3D.visible || !cabin.inside) { left.on = false; return; }
    const m = who.object3D.matrixWorld.elements; left.on = true; left.x = m[12]; left.y = m[13] - (cabin.phase === 'seated' ? 0.93 : 0); left.z = m[14];
  }
  const left = { on: false, x: 0, y: 0, z: 0 };

  /** Out of a moving vehicle: running with it, or rolling. */
  function bail(speed) {
    const v = cabin.vehicle; remember();
    const o = cabin.jump();
    if (!o) return false;
    release(v);
    if (speed >= CABIN.roll) v.setInput({ handbrake: 0, brake: 0.12 });         // nobody is on the pedals
    stepOut(o.x, o.y, o.z, o.heading);
    const sx = Math.cos(o.heading) * o.side; const sz = Math.sin(o.heading) * o.side;
    hitBy = v; hitAge = 0;
    if (speed < CABIN.roll) {
      if (who) who.play('land', { fade: 0.1, speed: 1.3 });
      walker.v = clamp(o.vx * Math.sin(o.heading) - o.vz * Math.cos(o.heading), 0, GAIT.sprint);
      return true;
    }
    knock({ x: o.vx * 0.85 + sx * 2.2, z: o.vz * 0.85 + sz * 2.2 }, { up: 0.9, damage: Math.max(0, speed - HARM.rollFrom) * HARM.roll, cause: 'jump', exact: true, rolls: speed < HARM.tumble });
    return true;
  }

  /** The rider goes over the handlebars; a sinking driver comes up. */
  function eject(kind) {
    const v = cabin.vehicle;
    const speed = lastSpeed; remember();
    const o = cabin.jump(true);
    release(v);
    v.setInput({ handbrake: kind === 'water' ? 1 : 0 });
    if (kind === 'water') {
      const level = seaAt(o.x, o.z);
      stepOut(o.x, Math.max(o.y, level - GAIT.float), o.z, o.heading);
      return;
    }
    stepOut(o.x, o.y, o.z, o.heading);
    hitBy = v; hitAge = 0;
    const f = clamp(speed * 0.55, 1.5, 16);
    knock({ x: Math.sin(o.heading) * f + Math.cos(o.heading) * o.side * 0.8, z: -Math.cos(o.heading) * f + Math.sin(o.heading) * o.side * 0.8 }, { up: clamp(speed * 0.16, 1, 4), damage: Math.max(0, speed - 5) * HARM.thrownPer, cause: 'crash', exact: true });
  }

  /** The button: in or out. @returns {boolean} whether something came of it */
  function enterExit() {
    if (car) {
      const speed = Math.abs(car.state.speed);
      if (speed < CABIN.standing) { if (!cabin.leave()) { hop = false; return false; } return true; }
      if (bail(speed)) return true;
      hop = true;                                                                // walled in on both sides: brake, then look again
      return false;
    }
    if (cabin.busy) { cabin.cancel(); return true; }
    if (down || walker.phase !== 'ground' || !target) return false;
    return begin(target);
  }

  function begin(vehicle) {
    if (!cabin.enter(vehicle)) return false;
    if (who) { who.stop({ layer: 'upper', fade: 0.1 }); }
    return true;
  }

  /** Back to the nearest road, upright, standing. */
  function reset({ heading: to, sunk = false } = {}) {
    if (!car || returning) return;
    const p = where();
    const clear = (x, z) => !vehicles.nearest(x, z, 7, (v) => v !== car);
    const spot = freeSpot(world, p.x, p.z, to ?? heading, sunk ? undefined : p.y, clear) || { ...ctx.game.start };
    overturned = sinking = 0; lastSpeed = 0;
    if (Math.hypot(spot.x - p.x, spot.z - p.z) <= FAR_RESET) {
      car.setPose(spot.x, standHeight(physics, world, spot.x, spot.z, spot.y) + 0.02, spot.z, spot.heading);
      rig?.cut(spot.heading);
      return;
    }
    returning = true;
    ctx.game.teleport(spot.x, spot.z, spot.heading, spot.y).catch((error) => ctx.debug.error('player', error, 'reset')).finally(() => { returning = false; });
  }

  function driving(h) {
    const v = car;
    v.body.translation(at); v.body.linvel(vel); v.body.rotation(quat);
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    const h0 = headingOfQuat(quat);
    // ---- what the player wants
    if (active()) {
      driveInput(input, v.state.speed, drive);
      if (input.device === 'kbm' && v.spec.wheels > 2 && ctx.config.get('drive.assist', true) !== false) {
        const f = vel.x * Math.sin(h0) - vel.z * Math.cos(h0); const s = vel.x * Math.cos(h0) + vel.z * Math.sin(h0);
        drive.steer = assist.tick(drive.steer, f > 3 ? Math.atan2(s, f) : 0, v.state.speed, drive.handbrake > 0, h);
      }
      drive.horn = input.down('horn');
    } else {
      drive.throttle = 0; drive.brake = locked() ? 1 : 0; drive.steer = 0; drive.handbrake = locked() ? 1 : 0; drive.horn = false;
      input.setVehicleSpeed?.(v.state.speed);
    }
    if (hop) { drive.throttle = 0; drive.brake = 1; if (Math.abs(v.state.speed) < CABIN.standing) { hop = false; cabin.leave(); } }
    drive.lights = lamps;
    if (alarms.has(v)) alarmTick(v, h, drive);
    if (v.owner !== 'traffic.driver') v.setInput(drive);                         // else a driver under orders has the wheel, with him in it
    // ---- what the world does
    if (v.spec.wheels === 2 && (v.state.fallen || lastSpeed - speed > HARM.thrownFrom)) { eject('thrown'); return; }
    lastSpeed = speed;
    sinking = v.state.inWater && (v.state.stalled || at.y < -1) ? sinking + h : 0;
    if (sinking > 1.1) { eject('water'); return; }
    overturned = v.spec.wheels > 2 && upOf(quat) < 0.35 && speed < 2.5 ? overturned + h : 0;
    const { xMin, xMax, zMin, zMax } = world.bounds;
    if (at.x < xMin + EDGE || at.x > xMax - EDGE || at.z < zMin + EDGE || at.z > zMax - EDGE) reset({ heading: headingOf((xMin + xMax) / 2 - at.x, (zMin + zMax) / 2 - at.z), sunk: true });
  }

  function alarmTick(v, h, out) {
    const left = alarms.get(v) - h;
    if (left <= 0 || !v.alive || (v === car && Math.abs(v.state.speed) > 9)) {
      alarms.delete(v);
      if (v.alive && v !== car) v.setInput({ horn: false, lights: undefined });
      return;
    }
    alarms.set(v, left);
    const on = left % 0.7 < 0.4;
    if (out) { out.horn = on || out.horn; out.lights = { ...(typeof lamps === 'boolean' ? { head: lamps } : {}), hazard: true }; } else v.setInput({ horn: on, lights: { hazard: true } });
  }

  /** Locked, and by whom? Only parked cars that nobody knows; the same car is always the same. */
  function isLocked(v) {
    if (!v.parked || v.driver || forced.has(v) || v.spec.wheels < 4 || v.free) return false;
    if (v.locked !== undefined) return Boolean(v.locked);
    return ctx.rng.value('player.lock', v.type, String(v.plate ?? v.id)) < LOCKED;
  }

  // ---- harm -----------------------------------------------------------------------------------

  /**
   * Take health away; armour takes two thirds of it first, not of falls.
   * @returns {number} health left
   */
  function hurt(amount, { cause = 'other', by = null } = {}) {
    number('hurt', amount);
    if (!(amount > 0) || (down && health === 0)) return health;
    unhurt = 0;
    let rest = amount;
    if (armour > 0 && cause !== 'fall') { const take = Math.min(armour, amount * 0.66); armour -= take; rest -= take; }
    health = Math.max(0, health - rest);
    if (rig) rig.shake(clamp(amount / 60, 0.15, 0.7));
    emit('player:hurt', { amount, cause, by, health, armour });
    if (health === 0) die(cause, by);
    return health;
  }

  function die(cause, by) {
    if (car) vacate();
    if (!down) knock({ x: Math.sin(heading) * -0.5, z: Math.cos(heading) * 0.5 }, { cause, exact: true });
    down ||= { t: 0, cause, rising: 0 };
    if (down.rolls) { down.rolls = false; const n = world.normalAt(walker.x, walker.z); who?.play('knockdown', { dir: { x: walker.vx, z: walker.vz }, ground: { x: n[0], y: n[1], z: n[2] }, fade: 0.2 }); }
    down.for = Infinity;
    emit('player:down', { cause, by, x: walker.x, y: walker.y, z: walker.z });
  }

  /**
   * Knock him down. `direction` {x, z}: the way he is pushed; `speed` m/s, or `exact`: `direction` is a velocity.
   */
  function knock(direction, { speed = 3.5, up = 1.2, damage = 0, cause = 'other', by = null, exact = false, rolls = false } = {}) {
    if (cabin.busy) vacate();
    if (car) return false;
    const l = Math.hypot(direction.x, direction.z) || 1;
    const k = exact ? 1 : speed / l;
    const vx = direction.x * k; const vz = direction.z * k;
    if (walker.phase === 'swim') { if (damage) hurt(damage, { cause, by }); return true; }
    walker.throw(vx, up, vz);
    const fresh = !down;
    down = { t: 0, for: HARM.lie + clamp(Math.hypot(vx, vz) * 0.05, 0, 0.8), cause, rising: 0 };
    if (rolls && fresh) { walker.heading = headingOf(vx, vz); down.rolls = true; if (who) { who.stop({ layer: 'upper', fade: 0.1 }); who.play('roll', { fade: 0.1 }); } } else if (who && fresh) {
      const n = world.normalAt(walker.x, walker.z);
      who.stop({ layer: 'upper', fade: 0.1 });
      who.play('knockdown', { dir: { x: vx, z: vz }, ground: { x: n[0], y: n[1], z: n[2] }, fade: 0.08, heading: walker.heading });
    }
    emit('player:knockdown', { cause, by, speed: Math.hypot(vx, vz) });
    if (damage > 0) hurt(damage, { cause, by });
    return true;
  }

  function lying(h) {
    down.t += h;
    if (health === 0) {
      if (down.t > HARM.wake && player.autoRespawn && !respawning && !ctx.systems.combat) wake();
      return;
    }
    if (walker.phase === 'swim') { down = null; walker.events.push({ type: 'splash', speed: 0 }); return; }
    if (down.rising > 0) {
      down.rising -= h;
      if (down.rising <= 0) { down = null; walker.stand(); who?.stop({ fade: 0.25 }); }
      return;
    }
    if (down.rolls) { if (down.t < HARM.rolling) return; if (walker.grounded) { const v = Math.min(Math.hypot(walker.vx, walker.vz), GAIT.run); down = null; walker.stand(); walker.v = v; who?.stop({ fade: 0.2 }); return; } }
    if (walker.rest > 0.15 && down.t > down.for) { down.rising = 1.25; walker.vx = walker.vz = 0; who?.play('getUp', { fade: 0.1, speed: 1.9 / 1.3 }); }
  }

  /** At the nearest hospital, whole again. */
  function wake() {
    let best = null; let least = Infinity;
    const p = where();
    for (const id of ['respawn.hospital', 'spawn.default']) {
      const a = world.anchor(id);
      if (!a) continue;
      const d = id.startsWith('respawn') ? 0 : Math.hypot(a.x - p.x, a.z - p.z) + 1;
      if (d < least) { least = d; best = id; }
    }
    player.respawn(best).catch((error) => ctx.debug.error('player', error, 'respawn'));
  }

  /** Vehicles against him: those that run into him, and those that only push. */
  function struck(h) {
    command.pushX = command.pushZ = 0;
    hitAge += h;
    const r = 0.32;
    for (const v of vehicles.list) {
      const { body } = v;
      if (!body || !physics.isAlive(body)) continue;
      body.translation(at);
      if (Math.abs(at.x - walker.x) > 9 || Math.abs(at.z - walker.z) > 9) continue;
      if (cabin.close && v === cabin.vehicle) continue;                          // he goes to its door: a leaning body is not to push him off
      toLocal(at, body.rotation(quat), walker.x, walker.y, walker.z, foot);
      toLocal(at, quat, walker.x, walker.y + 0.9, walker.z, loc);
      const box = boxOf(v.spec.dims);
      if (loc.y < -0.2 || loc.y - 0.9 > v.spec.dims.height - 0.25) continue;
      const w = box.w * (v.spec.wheels === 2 ? 0.6 : 0.97);
      // Upright beside one that leans on a slope: inside is only who is inside with his feet and with his middle.
      const inX = w + r - Math.max(Math.abs(loc.x), Math.abs(foot.x)); const inZ = Math.min(loc.z - box.nose, box.tail - loc.z, foot.z - box.nose, box.tail - foot.z) + r;
      if (inX <= -0.06 || inZ <= -0.06) continue;
      body.linvel(vel);
      const wx = Math.sin(walker.heading) * walker.v; const wz = -Math.cos(walker.heading) * walker.v;
      const vx = vel.x - (walker.phase === 'thrown' ? walker.vx : wx * 0.5); const vz = vel.z - (walker.phase === 'thrown' ? walker.vz : wz * 0.5);
      // Out of the vehicle, the shortest way.
      const byX = inX < inZ;
      toWorld(ZERO, quat, byX ? Math.sign(loc.x) || 1 : 0, 0, byX ? 0 : (loc.z - box.nose < box.tail - loc.z ? -1 : 1), tmp);
      const closing = Math.max(vx * tmp.x + vz * tmp.z, 0);
      const speed = Math.hypot(vel.x, vel.z);
      if (closing > HARM.carFrom && speed > HARM.carFrom && !(v === hitBy && hitAge < HARM.quiet)) { runDown(v, closing, vel, tmp); return; }
      if (inX > 0 && inZ > 0) {
        const deep = Math.min(byX ? inX : inZ, 0.12) + speed * h;
        command.pushX += tmp.x * deep; command.pushZ += tmp.z * deep;
      }
    }
  }

  /**
   * People: nobody walks through anybody. The nearer he comes, the less of his way towards them is left to him; round them it stays free, and
   * who is walked into is not pushed. When he stands he gives way to who comes. Not on his way to a door.
   */
  function meets(h) {
    command.meet = null; const { characters } = ctx.systems; if (!characters?.list || cabin.busy || walker.phase !== 'ground') return;
    let bx = 0; let bz = 0; let least = 1.2; let by = null;
    for (const c of characters.list) {
      const o = c.object3D; if (c === who || o.parent !== characters.root || !o.visible || c.alpha < 0.5 || c.anim?.origin !== 'ground' || c.anim.clip?.spec.lies) continue;
      const dx = walker.x - o.position.x; const dz = walker.z - o.position.z; if (dx > least || dx < -least || dz > least || dz < -least || Math.abs(o.position.y - walker.y) > 1.2) continue;
      const d = Math.hypot(dx, dz); if (d >= least) continue;
      least = d; bx = d > 0.01 ? dx / d : 1; bz = d > 0.01 ? dz / d : 0; by = c;
    }
    if (least >= 1.2) return;
    MEET.x = bx; MEET.z = bz; MEET.most = Math.max(0, least - TOUCH) * NEARING; MEET.back = Math.max(0, TOUCH - least); command.meet = MEET;
    // He stands and somebody comes: he makes room, no faster than one steps aside.
    if (!(command.push > 0.05) && walker.v < 0.3 && !down && least < PERSON - 0.08) {
      const step = Math.min((PERSON - 0.08 - least) * 9, 1.6) * h; let ax = bx; let az = bz;
      if (by.anim.wantSpeed > 0.2) {                                             // out of the way they go, not along it
        const f = headingOfQuat(by.object3D.quaternion); const rx = Math.cos(f); const rz = Math.sin(f); const side = bx * rx + bz * rz < 0 ? -1.4 : 1.4;
        ax += rx * side; az += rz * side; const l = Math.hypot(ax, az); ax /= l; az /= l;
      }
      command.pushX += ax * step; command.pushZ += az * step;
    }
  }
  const MEET = { x: 0, z: 0, most: 0, back: 0 };

  function runDown(vehicle, closing, v, n, tag = null) {
    hitBy = vehicle; hitAge = 0;
    const damage = HARM.carPer * (closing - HARM.carFrom) ** HARM.carPower;
    const at2 = { x: walker.x - n.x * 0.3, y: walker.y + 0.7, z: walker.z - n.z * 0.3 };
    if (vehicle?.spec) emit('vehicle:impact', { vehicle, other: { kind: 'character', entity: player }, impulse: 75 * closing, point: at2, normal: { x: n.x, y: 0, z: n.z } });
    // Up on the bonnet and forward with it: most of the speed of the car, and a little to the side.
    knock({ x: v.x * 0.75 + n.x * closing * 0.2, z: v.z * 0.75 + n.z * closing * 0.2 }, { up: clamp(1 + closing * 0.22, 1, 6), damage, cause: 'vehicle', by: vehicle ?? tag, exact: true });
  }

  /** Things that move and are no vehicles of ours: the train. */
  function onContact({ a, b }) {
    if (!started || car || !walker.body) return;
    const other = a.entity === player ? b : b.entity === player ? a : null;
    if (!other?.entity?.train || walker.phase === 'thrown') return;
    const t = (ctx.systems.traffic?.trains?.() ?? []).find((o) => o.id === other.entity.id);
    const speed = t?.speed ?? 0;
    if (Math.abs(speed) < HARM.carFrom) return;
    const v = { x: Math.sin(t.heading) * speed, z: -Math.cos(t.heading) * speed };
    const side = Math.sign((walker.x - t.x) * Math.cos(t.heading) + (walker.z - t.z) * Math.sin(t.heading)) || 1;
    runDown(null, Math.abs(speed), v, { x: Math.cos(t.heading) * side, z: Math.sin(t.heading) * side }, other);
  }

  // ---- on foot --------------------------------------------------------------------------------

  function wishes() {
    const c = command;
    c.dx = c.dz = c.push = 0; c.sprint = c.crouch = c.jump = false; c.face = null; c.strafe = undefined;
    if (!active()) return;
    const x = input.axis('moveX'); const y = input.axis('moveY');
    const push = Math.hypot(x, y);
    if (push > 0.05) {
      const yaw = rig ? rig.yaw : 0;
      const s = Math.sin(yaw); const k = Math.cos(yaw);
      c.dx = (s * y + k * x) / push; c.dz = (-k * y + s * x) / push; c.push = Math.min(push, 1);
    }
    c.sprint = input.down('sprint') && !subject.aiming;
    c.crouch = input.down('crouch');
    c.jump = input.pressed('jump') && punching <= 0;
    if ((subject.aiming || rig?.footView === 'first') && rig) c.face = rig.yaw;
    if (punching > 0) c.push = Math.min(c.push, 0.3);
  }

  function walking(h) {
    if (down) { struck(h); if (down) lying(h); command.push = 0; command.glide = null; command.jump = command.crouch = false; command.face = null; command.strafe = undefined; walker.tick(h, command); heard(); return; }
    let c = null;
    if (cabin.busy) {
      if (active() && (cabin.phase === 'walk' || cabin.phase === 'squeeze') && cabin.t > 0.45 && Math.hypot(input.axis('moveX'), input.axis('moveY')) > 0.6 && steered) cabin.cancel();
      c = cabin.busy ? cabin.tick(h) : null;
      if (!walker.body) return;
    }
    if (!c) { wishes(); c = command; } else { command.pushX = command.pushZ = 0; }
    struck(h); meets(h);
    if (c !== command) { if (cabin.phase !== 'walk') { c.pushX = c.pushZ = 0; } else { c.pushX = command.pushX * 0.5; c.pushZ = command.pushZ * 0.5; } }
    if (!walker.body) return;
    const { xMin, xMax, zMin, zMax } = world.bounds;
    if (!vehicles.solidAt(walker.x, walker.z) && walker.phase !== 'swim') return;           // decks and walls are not there yet
    walker.tick(h, c);
    const p = walker.body.nextTranslation();
    if (p.x < xMin + EDGE || p.x > xMax - EDGE || p.z < zMin + EDGE || p.z > zMax - EDGE) {
      walker.body.setNextKinematicTranslation({ x: clamp(p.x, xMin + EDGE, xMax - EDGE), y: p.y, z: clamp(p.z, zMin + EDGE, zMax - EDGE) });
    }
    heard();
  }
  let steered = false;                       // has the stick been let go since the way to the door began?

  /** What the body reports: clips, harm, events. */
  function heard() {
    for (const e of walker.events.splice(0)) {
      if (e.type === 'jump') who?.play('jump', { fade: 0.06, speed: 2.6, time: 0.05 });
      else if (e.type === 'fall') who?.play('fall', { fade: 0.25 });
      else if (e.type === 'climb') who?.play('jump', { fade: 0.08, speed: 0.75, time: 0.1 });
      else if (e.type === 'climbed') who?.play('land', { fade: 0.12, speed: 1.6, time: 0.08 });
      else if (e.type === 'splash') { afloat = true; emit('player:land', { speed: e.speed, water: true }); } else if (e.type === 'stand') { afloat = false; who?.stop({ fade: 0.3 }); } else if (e.type === 'land') {
        emit('player:land', { speed: e.speed, water: false });
        if (down) { if (e.speed > GAIT.hurtLanding && health > 0) hurt((e.speed - GAIT.hurtLanding) * GAIT.hurtPer, { cause: 'fall' }); continue; }
        if (e.speed > GAIT.hurtLanding) {
          const damage = (e.speed - GAIT.hurtLanding) * GAIT.hurtPer;
          if (damage > 14) knock({ x: walker.vx || Math.sin(walker.heading), z: walker.vz || -Math.cos(walker.heading) }, { speed: Math.max(1, walker.v * 0.5), up: 0, damage, cause: 'fall' });
          else { hurt(damage, { cause: 'fall' }); who?.play('land', { fade: 0.06, speed: 0.9 }); }
        } else if (walker.v > 1.2 && e.speed < GAIT.hardLanding) who?.stop({ fade: 0.14 });
        else who?.play('land', { fade: 0.07, speed: walker.v > 1.2 ? 2.4 : 1.5 });
        if (e.speed > GAIT.hardLanding) rig?.shake(clamp((e.speed - 5) / 14, 0.1, 0.5));
      }
    }
  }
  let afloat = false; let stroke = '';

  const crouches = () => Boolean(walker?.low) && walker.phase === 'ground' && !car && !down && !cabin.busy;
  const CROUCH = [{ label: 'core.touch.crouch', on: false }, { label: 'core.touch.stand', icon: 'stand', on: true }];
  let stoops = -1;
  /** The button for it on touch: only where it does something, and named by what it does. */
  function stoop() {
    const now = started && !car && !down && !cabin.busy && !locked() && walker.phase === 'ground' ? (walker.low ? 1 : 0) : -1;
    if (now === stoops) return;
    stoops = now; input.setPrompt('crouch', now >= 0, CROUCH[now] ?? null);
  }

  function animate(dt) {
    if (!who || !walker.body || car || cabin.inside || cabin.phase === 'pull') return;
    const o = who.object3D;
    if (afloat && walker.phase === 'swim' && !down) {
      const clip = walker.speed > 0.35 ? 'swim' : 'tread';
      if (clip !== stroke) { stroke = clip; who.play(clip, { fade: 0.3 }); }
      // Both clips have their origin at the hip: near the surface when he swims, below it when he treads water.
      o.position.y += clip === 'swim' ? GAIT.float - 0.16 : GAIT.float - 0.52;
    } else {
      stroke = '';
      if (walker.phase === 'ground' && !down) who.setLocomotion(walker.speed, walker.turn, walker.way);
      who.setCrouch?.(crouches() ? 1 : 0);
      o.position.y += walker.liftBefore + (walker.lift - walker.liftBefore) * ctx.time.alpha;
    }
    const k = ctx.time.alpha; const { nudge } = who; const lx = walker.leadXBefore + (walker.leadX - walker.leadXBefore) * k; const lz = walker.leadZBefore + (walker.leadZ - walker.leadZBefore) * k;
    o.position.x += lx; o.position.z += lz; if (nudge) { nudge.x = lx; nudge.z = lz; }
    if (left.on) { o.position.x += left.x; o.position.y += left.y; o.position.z += left.z; const m = Math.exp(-13 * dt); left.x *= m; left.y *= m; left.z *= m; if (Math.abs(left.x) + Math.abs(left.y) + Math.abs(left.z) < 0.002) left.on = false; }
    if (armed && subject.aiming !== gun) { gun = subject.aiming; if (gun) who.play('aim', { layer: 'upper', fade: 0.15 }); else who.stop({ layer: 'upper', fade: 0.2 }); }
    if (!cabin.busy && subject.aiming && rig) { aimPoint(aimed); who.lookAt(aimed); } else who.lookAt(null);
  }
  let gun = false; const aimed = { x: 0, y: 0, z: 0 };
  /** Where the middle of the picture points: on foot the camera may stand a little aside. */
  const sightYaw = () => rig.yaw + (car ? 0 : rig.dodge);
  /** 30 m along the view. */
  function aimPoint(out) {
    const c = ctx.camera.position;
    const cp = Math.cos(rig.pitch); const yaw = sightYaw();
    out.x = c.x + Math.sin(yaw) * cp * 30; out.y = c.y + Math.sin(rig.pitch) * 30; out.z = c.z - Math.cos(yaw) * cp * 30;
    return out;
  }

  function attack() {
    if (punching > 0 || down || walker.phase !== 'ground' || cabin.busy) return;
    emit('player:attack', { armed, x: walker.x, y: walker.y, z: walker.z, heading: walker.heading });
    if (armed) return;                       // firing belongs to `combat`
    punching = 0.46;
    who?.play('punch', { fade: 0.06, speed: 1.15, layer: walker.v > 0.6 ? 'upper' : 'full' });
  }

  // ---- prompts --------------------------------------------------------------------------------

  /** Whose name stands where: the button on touch, a line of text until `ui` draws it, `player.prompt` for `ui`. */
  function offer() {
    const free = active() && !down && !cabin.busy;
    const p = where();
    target = null;
    let door = null; let use = null;
    if (free && !car && walker.phase === 'ground') {
      const f = cabin.find(p.x, p.y, p.z, heading);
      if (f) { target = f.vehicle; door = { action: 'enterExit', key: target.driver ? 'player.stealNamed' : 'player.enterNamed', label: target.driver ? 'player.steal' : 'player.enter', vars: { name: VEHICLE_NAMES[target.type] ?? '' }, icon: 'car' }; }
    }
    if (free && (!car || Math.abs(car.state.speed) < 3)) {
      const item = interactables.pick(p.x, p.y, p.z, heading, Boolean(car));
      if (item) use = { action: 'interact', key: item.prompt.key, label: item.prompt.key, vars: item.prompt.vars, icon: item.icon, item };
      else if (car && overturned > OVERTURNED) use = { action: 'interact', key: 'player.reset', label: 'player.reset', icon: 'road', reset: true };
    }
    const shown = use || door;
    const key = shown ? `${use ? use.key + JSON.stringify(use.vars ?? '') : ''}|${door ? door.key + target.id : ''}` : '';
    offered = use;
    if (key === promptKey) return;
    promptKey = key;
    if (!car) input.setPrompt('enterExit', Boolean(door), door && { icon: 'car', label: door.label });
    input.setPrompt('interact', Boolean(use), use && { ...(use.icon ? { icon: use.icon } : {}), label: use.label });
    player.prompt = shown ? { action: shown.action, key: shown.key, vars: shown.vars ?? null, also: use && door ? { action: door.action, key: door.key, vars: door.vars } : null } : null;
    emit('player:prompt', { prompt: player.prompt });
  }

  function useNow() {
    if (!offered) return;
    if (offered.reset) { reset(); return; }
    const { item } = offered;
    try { item.onUse(player); } catch (error) { ctx.debug.error('player', error, 'onUse'); }
  }

  /** Lines of text while there is no `ui`. */
  function readout() {
    if (!speedLine || ctx.systems.ui) { if (speedLine) for (const l of [speedLine, promptLine, placeLine]) l.set(''); return; }
    const p = player.prompt;
    const text = (o) => ctx.t('player.prompt', { key: input.glyph(o.action), text: ctx.t(o.key, o.vars ?? {}) });
    promptLine.set(p && input.device !== 'touch' ? [text(p), p.also && text(p.also)].filter(Boolean).join(' · ') : '');
    if (car) {
      const { gear } = car.state;
      const speed = Math.round(Math.abs(car.state.speed) * KMH);
      if (speed * 10 + gear !== shownSpeed) { shownSpeed = speed * 10 + gear; speedLine.set(ctx.t('player.speed', { speed, gear: gear < 0 ? 'R' : gear === 0 ? 'N' : gear })); }
    } else if (shownSpeed !== null) { shownSpeed = null; speedLine.set(''); }
    placeLine.set([places.street.value, places.zone.value].filter(Boolean).join(' · '));
  }
  let shownSpeed = null;

  // ---- the camera -----------------------------------------------------------------------------

  const ball = (r) => { const k = Math.round(r * 100); let b = casts.balls.get(k); if (!b) casts.balls.set(k, b = new physics.RAPIER.Ball(k / 100)); return b; };
  /** Which solids hide the player from the camera, or would take the camera in. */
  const opaque = (collider) => { const { source } = physics.tagOf(collider); return source !== 'prop' && source !== 'tree'; };
  /**
   * Standing vehicles on foot: he stands at the side of one whenever he gets out. Those higher than his head bring the camera closer; over
   * the others it looks, a little higher (`roofAt`), and no ball is cast at them, or their nearness alone would pull it into his neck.
   */
  let height = 0;
  const bulky = (collider) => { const v = physics.tagOf(collider).entity; return Boolean(v?.spec) && v.spec.dims.height > height && !(Math.abs(v.state?.speed ?? 0) > 1); };
  function free(origin, dir, distance, r) {
    const { TERRAIN, STATIC, VEHICLE } = physics.GROUPS;
    casts.sight.filter = opaque;
    const hit = r < 0.1 ? physics.raycast(origin, dir, distance, TERRAIN | STATIC, casts.sight) : physics.shapeCast(ball(r), origin, null, dir, distance, TERRAIN | STATIC, casts.sight);
    let d = hit ? hit.distance : distance;
    if (subject.mode === 'foot') {
      const aside = distance < 1;                                                // to the shoulder: there the head of the camera must not go in
      if (aside) { height = 1.42; casts.sight.filter = bulky; const v = physics.raycast(origin, dir, d, VEHICLE, casts.sight); if (v && v.distance > 0) d = Math.min(d, v.distance); }
    }
    return d;
  }
  /** m until a high standing vehicle is in the way. */
  function veil(origin, dir, distance) {
    if (subject.mode !== 'foot') return distance;
    height = LOW_ROOF; casts.sight.filter = bulky; const v = physics.raycast(origin, dir, distance, physics.GROUPS.VEHICLE, casts.sight);
    return v && v.distance > 0 ? Math.max(v.distance - 0.35, 0.05) : distance;
  }
  /** Top of a low standing vehicle at a point, with room for the camera; −Infinity where there is none. */
  function roofAt(x, z) {
    let top = -Infinity;
    if (subject.mode !== 'foot') return top;
    for (const v of vehicles.list) {
      if (!v.body || !physics.isAlive(v.body) || v.spec.dims.height > LOW_ROOF || v.spec.wheels === 2 || Math.abs(v.state.speed) > 1) continue;
      v.body.translation(at);
      if (Math.abs(at.x - x) > 4 || Math.abs(at.z - z) > 4) continue;
      toLocal(at, v.body.rotation(quat2), x, at.y, z, loc);
      const b = boxOf(v.spec.dims);
      if (Math.abs(loc.x) < b.w + 0.3 && loc.z > b.nose - 0.3 && loc.z < b.tail + 0.3) top = Math.max(top, at.y + v.spec.dims.height + 0.38);
    }
    return top;
  }
  const slim = (collider) => { const { source } = physics.tagOf(collider); return source === 'prop' || source === 'tree'; };
  function thin(origin, dir, distance) {
    casts.thin.filter = slim;
    return physics.shapeCast(ball(0.2), origin, null, dir, distance, physics.GROUPS.STATIC, casts.thin);
  }

  function film() {
    const s = subject;
    const look = active() ? input.look : NO_LOOK;
    const v = car || (cabin.phase === 'board' || cabin.phase === 'slide' || cabin.phase === 'move' ? cabin.vehicle : null);
    s.look = look; s.thumb = input.device === 'touch';
    if (v) {
      const o = v.object3D;
      s.mode = 'vehicle'; s.x = o.position.x; s.y = o.position.y; s.z = o.position.z; s.quaternion = o.quaternion; s.spec = v.spec; s.seat = v.seats[0];
      s.heading = headingOfQuat(o.quaternion); s.speed = v.state.speed;
      s.turn = (s.speed * Math.tan(v.state.steerAngle)) / v.spec.dims.wheelbase;
      s.slide = 0;
      if (s.speed > 4 && v.body) { v.body.linvel(vel); s.slide = angleTo(s.heading, headingOf(vel.x, vel.z)) || 0; }
      s.lookBack = active() && input.context === 'vehicle' && input.down('lookBack');
    } else {
      s.mode = 'foot';
      if (cabin.inside || cabin.phase === 'pull') { const o = cabin.vehicle.object3D; toWorld(o.position, o.quaternion, cabin.local.x, cabin.local.y, cabin.local.z, tmp); s.x = tmp.x; s.y = tmp.y; s.z = tmp.z; } else if (who && !cabin.inside) {
        const o = who.object3D; s.x = o.position.x; s.z = o.position.z;
        s.y = o.position.y - (stroke ? (stroke === 'swim' ? GAIT.float - 0.16 : GAIT.float - 0.52) : 0);
      } else { s.x = walker.x; s.y = walker.y; s.z = walker.z; }
      s.heading = who && !cabin.inside && cabin.phase !== 'pull' ? headingOfQuat(who.object3D.quaternion) : walker.heading; s.speed = walker.speed; s.lookBack = false;
      s.crouching = crouches(); s.armed = Boolean(armed); s.lying = Boolean(down); s.swimming = walker.phase === 'swim';
      s.led = cabin.phase === 'walk' && cabin.vehicle.spec.dims.height > LOW_ROOF;
      s.sprinting = walker.speed > 5; s.size = who?.height ?? 1.75;
      s.recentre = input.device === 'touch' ? 1 : input.device === 'gamepad' ? 0.7 : input.pointerLocked ? 0 : 0.8;
    }
    rig.update(ctx.time.realDt, s);
    if (who) who.object3D.visible = car ? canSee(car) && rig.showFigure : rig.showFigure;
  }

  // ---- the system -----------------------------------------------------------------------------

  const player = {
    id: 'player',
    /** Feet, or the origin of the vehicle; read-only, live, metres. */
    get position() { return where(); },
    /** Compass bearing in radians, of him or his vehicle. */
    get heading() { where(); return heading; },
    /** m/s over the ground; of the vehicle, signed. */
    get speed() { return car ? car.state.speed : walker ? walker.speed : 0; },
    /** The vehicle he drives, null on foot and on the way in or out. */
    get vehicle() { return car; },
    /** The last vehicle he drove, while it exists. */
    get lastVehicle() { return mine?.alive ? mine : null; },
    /** His Character (docs/systems/characters.md), null without that system. */
    get character() { return who; },
    /** His physics body on foot, null in a vehicle. */
    get body() { return walker?.body ?? null; },
    /** 'foot' | 'vehicle' | 'swim' | 'down' | 'busy'. */
    get state() { return state; },
    /** On foot: 'ground' | 'air' | 'swim' | 'climb' | 'thrown'. */
    get phase() { return walker?.phase ?? 'ground'; },
    get health() { return health; },
    get armour() { return armour; },
    /** What `setArmed` was given, or null. */
    get armed() { return armed; },
    get aiming() { return subject.aiming; },
    /** Bent low: on foot, on the ground and in control of himself; also while there is no room to stand up. */
    get crouching() { return crouches(); },
    /** What is on offer: `{ action, key, vars, also }` or null; `player:prompt` tells of changes. */
    prompt: null,
    interactables,
    /** False: whoever sets it sees to the player after `player:down` himself (missions, combat). */
    autoRespawn: true,

    /**
     * Put him somewhere else, on foot, whole again.
     * @param {string|{ x, z, y?, heading? }} place anchor id or point
     * @param {{ health?: number, armour?: number, keepHealth?: boolean }} [o]
     * @returns {Promise<void>} when he stands there and the place is loaded
     */
    async respawn(place, o = {}) {
      const a = typeof place === 'string' ? world.anchor(place) : place;
      if (!a) throw new RangeError('player.respawn: no anchor ' + place);
      respawning = true;
      judge();
      try {
        if (cabin.phase) vacate();
        await ctx.game.teleport(a.x, a.z, a.heading ?? 0, a.y);
        down = null;
        if (!o.keepHealth || health === 0) { health = clamp(o.health ?? 100, 1, 100); armour = clamp(o.armour ?? 0, 0, 100); }
      } finally {
        respawning = false;
      }
      judge();
      emit('player:respawn', { x: walker.x, y: walker.y, z: walker.z, health });
    },
    /** Take the controls away, for a scene. Counted by reason; a vehicle brakes, and he gives up the way to one whose door is still shut. @returns {() => void} the same as `unlock(reason)` */
    lock(reason) {
      if (!reason) throw new TypeError('player.lock: a reason');
      locks.add(reason); hop = false;
      cabin?.cancel();                                                           // whoever has not opened the door yet lets it be
      return () => player.unlock(reason);
    },
    unlock(reason) { locks.delete(reason); },
    get locked() { return locked(); },

    /** Walk to a vehicle and get in; `now`: sit in it at once. @returns {boolean} false when it cannot be reached */
    enter(vehicle, { now = false } = {}) {
      if (!vehicle?.alive) throw new TypeError('player.enter: a vehicle that exists');
      if (!now) return !car && !down && begin(vehicle);
      if (cabin.phase) vacate();
      down = null;
      if (health === 0) revive();
      sit(vehicle);
      rig?.cut(heading);
      judge();
      return true;
    },
    /** Get out: as the button does. @returns {boolean} */
    leave: () => (car ? enterExit() : false),
    /** The vehicle back on the nearest road, upright. */
    reset,
    hurt,
    /** @returns {number} health */
    heal(amount = 100) { number('heal', amount); if (health > 0 && amount > 0) { health = Math.min(100, health + amount); emit('player:heal', { amount, health, armour }); } return health; },
    /** @returns {number} armour */
    addArmour(amount = 100) { number('addArmour', amount); armour = clamp(armour + amount, 0, 100); emit('player:heal', { amount: 0, health, armour }); return armour; },
    /** `knockDown({ x, z }, { speed, up, damage, cause, by })`: he falls that way, lies, gets up. False in a vehicle. */
    knockDown(direction, o = {}) {
      if (!Number.isFinite(direction?.x) || !Number.isFinite(direction.z)) throw new TypeError('player.knockDown: a direction { x, z }');
      for (const key of ['speed', 'up', 'damage']) if (o[key] !== undefined) number('knockDown', o[key], key);
      return started && knock(direction, { ...o, exact: false });
    },
    /**
     * A weapon in hand, or null. Any object of the combat system: here it only means that he holds both hands at it while he
     * aims, and that `attack` is left to `player:attack`.
     */
    setArmed(weapon) { armed = weapon || null; if (!armed && gun) { gun = false; who?.stop({ layer: 'upper' }); } },
    /**
     * Where the player looks, for shots. @param {object} [out] to reuse, by whoever asks every frame
     * @returns {{ origin: { x, y, z }, dir: { x, y, z }, yaw: number, pitch: number }} `out`
     */
    aim(out = {}) {
      const { origin = out.origin = {}, dir = out.dir = {} } = out; const p = ctx.camera.position; const cp = Math.cos(rig.pitch); const yaw = sightYaw();
      origin.x = p.x; origin.y = p.y; origin.z = p.z; dir.x = Math.sin(yaw) * cp; dir.y = Math.sin(rig.pitch); dir.z = -Math.cos(yaw) * cp;
      out.yaw = yaw; out.pitch = rig.pitch; return out;
    },
    /** `combat` says that he holds a weapon out of the window: then he is drawn on Low, too. */
    leanOut(on) { leaning = Boolean(on); },
    /** Read or choose the cameras: `view({ foot: 'near' | 'wide' | 'first', vehicle: 'chase' | 'close' | 'bonnet' | 'cinema' })`. */
    view(o = {}) {
      if (o.foot !== undefined) { const i = FOOT_VIEWS.indexOf(o.foot); if (i < 0) throw new RangeError('player.view: ' + o.foot); rig.foot = i; }
      if (o.vehicle !== undefined) { const i = VEHICLE_VIEWS.indexOf(o.vehicle); if (i < 0) throw new RangeError('player.view: ' + o.vehicle); rig.vehicle = i; }
      return { foot: rig.footView, vehicle: rig.vehicleView };
    },
    /** A blow to the camera, 0…1 (explosions, impacts nearby). */
    shake(amount) { number('shake', amount); rig?.shake(amount); },

    async init() {
      ({ physics, vehicles } = ctx.systems);
      if (!physics || !vehicles) throw new Error('player needs physics and vehicles');
      ctx.i18n?.register('player', STRINGS);
      const { characters } = ctx.systems;
      if (characters) who = characters.create({ preset: 'tico', seed: 1 });
      if (ctx.gfx) {
        const visual = await import('../vehicles/visual/index.js');
        ({ cockpitOf } = visual);
        if (ctx.gfx.knobs) offs.push(lampKnob(ctx, visual.VEHICLE_KNOBS));
      }
      walker = new Walker({ physics, world, seaAt, height: who?.height ?? 1.75, entity: player });
      cabin = new Cabin({
        physics, world, walker, vehicles: () => vehicles, who: () => who, home: () => ctx.systems.characters.root, cockpitOf: (type) => cockpitOf(type), locked: isLocked,
        pull: (v, out) => evicted.add(v, out, ctx.rng.hash('player.driver', v.type, String(v.plate ?? v.id))), on: onCabin,
      });
      evicted = new Evicted({ ctx, physics, position: where, own: () => who });
      places = new Whereabouts(world, emit);
      rig = new CameraRig({
        camera: ctx.camera, world, free, veil, thin, roofAt, seaAt, fovFor: (d) => ctx.gfx?.fovFor?.(d) ?? d, tall: () => Boolean(ctx.gfx) && ctx.gfx.height > ctx.gfx.width,
      });
      if (saved?.views) { rig.foot = Math.max(0, FOOT_VIEWS.indexOf(saved.views.foot)); rig.vehicle = Math.max(0, VEHICLE_VIEWS.indexOf(saved.views.vehicle)); }
      input.setBase('foot');
      input.setPrompt('enterExit', false); input.setPrompt('interact', false);
      ctx.game?.setSubject(() => { if (!started) return { ...ctx.game.start }; const p = where(); return { x: p.x, y: p.y, z: p.z, heading }; });
      const { shell } = ctx.game ?? {};
      if (shell?.line) { speedLine = shell.line('player.speed'); placeLine = shell.line('player.place'); promptLine = shell.line('player.prompt'); }
      if (shell?.page) page = shell.page('player', { title: 'player.title', rows });
      events.on('game:ready', start);
      events.on('game:teleport', onTeleport);
      events.on('i18n:change', () => { promptKey = '?'; shownSpeed = null; });
      events.on('vehicle:impact', ({ vehicle, impulse, normal }) => {
        if (vehicle !== car || !car) return;
        const dv = impulse / vehicle.mass;
        if (normal && normal.y < -0.8 && dv < 4) return;
        rig?.shake(clamp(dv / 14, 0, 0.9));
      });
      events.on('vehicle:despawn', ({ vehicle }) => {                            // whoever takes it away, he stays
        alarms.delete(vehicle);
        if (vehicle !== cabin.vehicle) return;
        vacate();
      });
      offs.push(physics.events.on('contact:start', onContact));
      commands();
    },

    fixedUpdate(h) {
      if (!started) return;
      unhurt += h;
      walker.liftBefore = walker.lift;                                           // also in a tick in which he is not moved
      if (health > 0 && health < HARM.mendTo && unhurt > HARM.calm) health = Math.min(HARM.mendTo, health + HARM.mend * h);
      if (alarms.size) for (const v of [...alarms.keys()]) if (v !== car) alarmTick(v, h, null);
      if (car && !cabin.busy) { driving(h); if (car) cabin.t = 0; } else walking(h);
      judge();
    },

    update(dt) {
      if (!started) return;
      punching = Math.max(0, punching - dt);
      const on = active();
      subject.aiming = on && !car && !down && !cabin.busy && walker.phase === 'ground' && input.down('aim');
      if (input.device !== device) { device = input.device; promptKey = '?'; }
      offer(); stoop();
      if (on) {
        if (input.pressed('cameraNext')) rig.next(Boolean(car));
        if (input.pressed('enterExit')) { enterExit(); steered = false; }
        else if (input.pressed('interact')) useNow();
        if (car && input.pressed('headlights')) lamps = !(lamps ?? (ctx.env?.night ?? 0) > 0.5);
        if (!car && input.pressed('attack')) attack();
      }
      if (Math.hypot(input.axis('moveX'), input.axis('moveY')) < 0.3) steered = true;
      animate(dt);
      if (car && who) who.setSteer(car.state.steerAngle * (car.spec.wheels === 4 ? 4 : 1));
      cabin.show(ctx.time.alpha);
      evicted.update(dt);
      const p = where();
      places.update(dt, p.x, p.z);
    },

    lateUpdate() {
      if (!started || !ctx.camera || ctx.game?.cameraOwner !== 'player') { if (who && started && !car) who.object3D.visible = true; return; }
      film();
    },

    frame() { if (started) readout(); },

    /** Vehicle, health and cameras; place and heading are core's part, from the subject. */
    serialize() {
      if (!started) return saved ?? undefined;
      const p = where();
      const out = { v: 1, x: p.x, y: p.y, z: p.z, heading, health: health || 100, armour, views: { foot: rig.footView, vehicle: rig.vehicleView }, vehicle: null, left: null };
      const describe = (v) => ({ type: v.type, color: Number.isInteger(v.color) ? v.color : undefined, plate: v.plate, seed: v.seed });
      const v = car || (cabin.inside ? cabin.vehicle : null);
      if (v) out.vehicle = describe(v);
      else if (mine?.alive && !mine.state.wrecked && !mine.state.inWater) {
        mine.body.translation(at); const h = headingOfQuat(mine.body.rotation(quat));
        if (Number.isFinite(h) && Math.hypot(at.x - p.x, at.z - p.z) < KEEP) out.left = { ...describe(mine), x: at.x, y: at.y, z: at.z, heading: h };
      }
      return out;
    },
    deserialize(data) {
      if (data.v !== 1) throw new Error('player: unknown save version ' + data.v);
      const known = (o) => o && Object.hasOwn(VEHICLE_NAMES, o.type);
      const num = (v, d) => (Number.isFinite(v) ? v : d);
      health = clamp(num(data.health, 100), 1, 100);
      armour = clamp(num(data.armour, 0), 0, 100);
      if (rig && data.views) { rig.foot = Math.max(0, FOOT_VIEWS.indexOf(data.views.foot)); rig.vehicle = Math.max(0, VEHICLE_VIEWS.indexOf(data.views.vehicle)); }
      if (!started) saved = { ...data, vehicle: known(data.vehicle) ? data.vehicle : null, left: known(data.left) && Number.isFinite(data.left.x + data.left.z + data.left.heading) ? data.left : null };
    },

    dispose() {
      started = false;
      for (const off of offs.splice(0)) off();
      ctx.game?.setSubject(null);
      if (ctx.game?.cameraOwner === 'player') ctx.game.setCameraOwner('debugcam');
      page?.remove();
      for (const l of [speedLine, placeLine, promptLine]) l?.remove();
      input.setPrompt('enterExit', false); input.setPrompt('interact', false); input.setPrompt('crouch', false);
      input.setVehicleSpeed?.(0);
      input.offer?.('map', true);
      input.setBase('foot');
      evicted?.clear();
      if (who?.alive) who.dispose();
      walker?.remove();
      who = null; car = mine = null; alarms.clear();
    },
  };

  /** What has no button on the screen: a page of the pause menu, until `ui` has its own. */
  function rows() {
    const views = (list) => () => list.map((value) => ({ value, key: 'player.' + value }));
    return [
      { type: 'choice', key: 'player.cameraFoot', options: views(FOOT_VIEWS), get: () => rig.footView, set: (foot) => player.view({ foot }) },
      { type: 'choice', key: 'player.cameraVehicle', options: views(VEHICLE_VIEWS), get: () => rig.vehicleView, set: (vehicle) => player.view({ vehicle }) },
      { type: 'choice', key: 'player.lamps', options: views(['auto', 'on', 'off']), get: () => (lamps === undefined ? 'auto' : lamps ? 'on' : 'off'), set: (v) => { lamps = v === 'auto' ? undefined : v === 'on'; } },
      ...(car ? [{ type: 'action', key: 'player.reset', close: true, run: () => reset() }] : []),
    ];
  }

  function commands() {
    const { debug } = ctx;
    const short = (v) => (v ? { id: v.id, type: v.type } : null);
    debug.register('player.state', () => {
      const p = where();
      return {
        x: p.x, y: p.y, z: p.z, heading, state, phase: walker.phase, speed: player.speed, health, armour, vehicle: short(car), last: short(player.lastVehicle), target: short(target), cabin: cabin.phase,
        prompt: player.prompt, views: player.view(), yaw: rig.yaw, pitch: rig.pitch, grounded: walker.grounded, lift: walker.lift, street: places.street.value, zone: places.zone.value,
      };
    });
    debug.register('player.enter', (id, now = false) => player.enter(vehicles.list.find((v) => v.id === id), { now }));
    debug.register('player.leave', () => player.leave());
    debug.register('player.place', (x, z, h = heading, y = undefined) => { if (cabin.phase) vacate(); stand(x, z, h, y); rig.cut(h); });
    debug.register('player.look', (yaw, pitch = rig.pitch) => { rig.yaw = yaw; rig.pitch = pitch; rig.owed.dx = rig.owed.dy = 0; rig.orbit.yaw = car ? angleTo(rig.follow, yaw) : 0; });
    debug.register('player.view', (o) => player.view(o));
    debug.register('player.hurt', (amount) => hurt(amount, { cause: 'debug' }));
    debug.register('player.knock', (x, z, speed = 4) => player.knockDown({ x, z }, { speed }));
    debug.register('player.respawn', (id) => player.respawn(id));
    debug.register('player.reset', () => reset());
  }

  return player;
}
const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });

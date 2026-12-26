/**
 * Sound (DESIGN 6, id `audio`): one `AudioContext`, everything synthesised, no files.
 *
 * Public API: `context`, `now()`, `running`, `start()`, `play`, `loop`, `step`, `attachVehicle`, `setListenerInterior`, `duck`, `bus`, `nodes`, `room`,
 * `names`, `stats`. Full description, list of sounds and the toolkit for music: `docs/systems/audio.md`.
 * Events emitted: `audio:start { context }`, when there is a context to play in, and again when a new one had to be made.
 * Events consumed: `game:ready`, `game:teleport`, `quality:change`, `config:change`, `core:play`, `vehicle:impact`, `vehicle:wrecked`, `vehicle:despawn`,
 * `player:enterVehicle`, `player:exitVehicle`, `player:land`, `player:alarm`, `traffic:horn`, `time:hour`, `ui:notify`, `money:change`, `heat:change`.
 * Hooks: `frame` only. Knobs per tier: `TIERS`.
 */
import { Bank, SOUNDS, STOCK } from './bank/index.js';
import { ambienceMix, Beds, Moments, Place } from './ambience.js';
import { DOOR_OF, GROUND, OtherCars, OwnCar, engineRuns } from './cars.js';
import { engineFor } from './bank/engines.js';
import { HORN_OF, STARTER_OF } from './bank/road.js';
import { Graph } from './graph.js';
import { Meter, Panel, Trial, STRINGS as WORDS, chime, report } from './diagnose.js';
import { CHOICES, Route } from './route.js';
import { EVENTS, Unlock } from './unlock.js';
import { Steps } from './steps.js';
import { STRINGS } from './strings.js';
import { Town } from './town.js';
import { Listener, Voices } from './voices.js';
import { BEGINNING, SOON, makerOf } from './workshop.js';
import { tuningOf } from '../vehicles/tuning.js';

/**
 * voices: the most sources that sound at once, the sum of what the parts may use: own car `layers + 5`, `cars × (carLayers + 1)`, `beds`, and `shots`
 * strips for everything else. layers: engine loops of the player's vehicle; engineRate: their sample rate; walkers: people whose steps are heard; room: reverb.
 */
export const TIERS = {
  low: { voices: 24, shots: 8, layers: 3, engineRate: 24000, cars: 2, carLayers: 1, beds: 4, walkers: 2, room: false },
  medium: { voices: 34, shots: 10, layers: 4, engineRate: 32000, cars: 3, carLayers: 2, beds: 6, walkers: 3, room: true },
  high: { voices: 40, shots: 11, layers: 5, engineRate: 32000, cars: 4, carLayers: 2, beds: 7, walkers: 4, room: true },
  ultra: { voices: 40, shots: 11, layers: 5, engineRate: 32000, cars: 4, carLayers: 2, beds: 7, walkers: 4, room: true },
};

/** Settings and their defaults, 0…1. */
export const SETTINGS = { 'audio.master': 0.9, 'audio.effects': 0.9, 'audio.music': 0.75 };
/** Gain of a slider position: the ear counts in ratios. */
export const volume = (v) => Math.min(Math.max(v, 0), 1) ** 1.7;

/**
 * How a blow sounds. @param {number} dv change of speed, m/s @returns {{ name: string, gain: number }|null}
 */
export function impactSound(dv, kind, landing = false) {
  if (kind === 'character') return { name: 'impact.body', gain: Math.min(1.2, 0.5 + dv / 4) };
  if (landing) return dv < 1.2 ? null : { name: dv > 4 ? 'impact.light' : 'thump', gain: Math.min(1.3, 0.35 + dv / 6) };
  if (kind === 'prop' && dv < 2.5) return { name: 'impact.prop', gain: Math.min(1.1, 0.45 + dv / 3) };
  if (dv < 0.35) return null;
  if (dv < 2) return { name: 'impact.light', gain: 0.35 + 0.4 * dv };
  if (dv < 6.5) return { name: 'impact.metal', gain: 0.55 + dv / 11 };
  return { name: 'impact.heavy', gain: Math.min(1.3, 0.75 + dv / 25) };
}

// The context and the sounds outlive a change of tier across Low, which builds all systems again: a new context would have to
// wait for another tap.
// `machine` starts the context and `route` leads the sound out of the page: unlock.js, route.js.
const shared = { machine: null, route: null, trial: null, bank: null, get context() { return this.machine?.context || null; } };

const point = (o) => {
  const p = o.position; if (!p) return o;
  return Array.isArray(p) ? { ...o, x: p[0], y: p[1], z: p[2] } : { ...o, x: p.x, y: p.y, z: p.z };
};
const NONE = [];
/** Seconds that a car alarm sounds; the player system flashes the lamps as long. */
const ALARM = 13;
/** Seconds after which a vehicle whose driver was last seen at the wheel with the engine on counts as switched off. */
const WARM = 20;
/** The vehicle that stands beside the player when a game begins (`freedrive`): its engine is made while the game loads. */
const FIRST_CAR = 'hatch_a';
/** m from the player within which a vehicle's engine is made before he gets in. */
const NEAR = 16;
/** Game hours that pass in one frame at most when the clock runs by itself: 2 s. */
const JUMP = 1 / 60;
const INERT = Object.freeze({ name: '', alive: false, set() { return INERT; }, stop() {} });

export default function create(ctx) {
  const { events, config, world } = ctx; const random = Math.random;
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext; const able = Boolean(Context) && typeof AudioBuffer === 'function';
  let tier = TIERS[config.quality] || TIERS.medium;
  let graph = null; let voices = null; let own = null; let others = null; let beds = null; let moments = null; let steps = null; let town = null; let bank = null;
  const listener = new Listener(); const place = new Place(world, null); const mix = {}; const sky = { hour: 12, wind: 0, rain: 0, cloud: 0, fog: 0, wetness: 0, inside: 0 };
  const held = new Set();                             // loops asked for through the API: they survive a new context
  const alarms = new Map();                          // vehicle → { h, t: s left, lit: its lamps have flashed, dark: s without them }
  const ran = new WeakMap();                         // vehicle → `clock` when its engine was last seen running under somebody else
  const hits = new Map(); const later = []; const off = []; const unknown = new Set();
  const maker = makerOf(ctx);                         // where sounds are made: workshop.js
  let attached = null; let attachedAt = false; let interior = null; let inside = 0; let ducked = { amount: 0, until: 0 }; let blurred = false; let page = null;
  let looked = 0; let clock = 0; let checked = 0; let broken = null; let telling = 0; let cold = true; let hourBefore = NaN; let meter = null; let spent = 0; let frames = 0; let highest = 0; let place0 = false; let odd = false; let half = 0;
  const groups = world.classes ? world.classes.surface.map((s) => GROUND[s.name] || 'soft') : []; const groupOf = (id) => groups[id] || 'soft';
  const walker = { key: null, x: NaN, y: 0, z: 0, speed: 0, character: null };

  // ---- the context -------------------------------------------------------------------------------------------------

  const follow = () => config.get('audio.follow', false) === true; const choice = () => { const c = config.get('audio.route', 'auto'); return CHOICES.includes(c) ? c : 'auto'; };
  /** The Sound page was asked for the test sound: it is heard also while the sound is switched off, until the page closes. */
  let hearing = false; const on = () => hearing || config.get('audio.on', true) !== false;
  const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
  if (!shared.machine) {
    const route = shared.route = new Route({ navigator, make: () => document.createElement('audio'), title: 'Cascais City', fail: (where, e) => shared.machine.fail(where, e) });
    shared.machine = new Unlock({ Context: able ? Context : undefined, route, visible: () => document.visibilityState !== 'hidden', active: () => navigator.userActivation?.isActive });
  }
  const { machine, route } = shared; Object.assign(route, { choice, follow, on }); const trial = shared.trial ||= new Trial();
  const level = new Meter(); const panel = new Panel(() => report({ machine, route, trial, peak: level.peak, on: config.get('audio.on', true), master: Number(config.get('audio.master', SETTINGS['audio.master'])), framed }, ctx.t), () => ctx.t('audio.panel'));

  /** Inside a tap, click or key: make the context, or wake it. */
  function unlock(type) { blurred = false; machine.gesture(type); }

  /** There is a context: build what plays in it. A mixing desk that this browser cannot have must not cost more than itself: the test sound is still heard, and says so. */
  function begin(context) {
    if (graph || broken === context) return;
    for (const room of [tier.room, false]) { try { buildUp(room); return; } catch (e) { machine.fail('desk', e); try { tearDown(); } catch { /* half of it was there */ } graph = null; } }
    broken = context;
  }

  function buildUp(room = tier.room) {
    graph = new Graph(shared.context, { room }); route.take(graph.clip); volumes(0); runtime();
    events.emit('audio:start', { context: shared.context });
  }

  function runtime() {
    const base = { ctx, graph, bank, listener, tier, random, world };
    voices = new Voices({ ...base, limit: tier.shots }); others = new OtherCars({ ...base, voices, groupAt: (x, z) => groupOf(world.surfaceAt(x, z)) });
    beds = new Beds(base); moments = new Moments({ ...base, voices }); steps = new Steps({ ...base, voices, surfaceAt: surfaceName }); town = new Town({ ...base, voices });
    place.ocean = ctx.systems.ocean || null; for (const h of held) h.inner = null;
  }

  function stopRuntime() { own?.dispose(); own = null; town?.dispose(); others?.dispose(); beds?.dispose(); voices?.dispose(); voices = others = beds = moments = steps = town = null; for (const h of held) h.inner = null; }
  function tearDown() { stopRuntime(); if (meter) { graph.nodes.drop(meter); meter = null; } graph?.dispose(); graph = null; }

  function volumes(now = shared.context?.currentTime ?? 0) {
    if (!graph) return; const g = graph.glide; const v = (k) => volume(Number(config.get(k, SETTINGS[k])));
    const e = v('audio.effects'); g.master.to(blurred || !config.get('audio.on', true) ? 0 : v('audio.master'), now); g.effects.to(e, now); g.menus.to(e, now); g.music.to(v('audio.music'), now);
  }

  // ---- the world ---------------------------------------------------------------------------------------------------

  /** Class name of the ground under feet at height `y`: planks where one stands well above the shore. */
  function surfaceName(x, z, y) {
    const floor = world.heightAt(x, z);
    if (y !== undefined && y - floor > 0.6) return floor < 0.8 ? 'wood' : 'concrete';
    if (floor < 0) return 'sea';
    return world.classes.surface[world.surfaceAt(x, z)]?.name || 'asphalt';
  }

  const ownVehicle = () => {
    if (attachedAt) { if (attached?.alive) return attached; attached = null; attachedAt = false; }
    const v = ctx.systems.player ? ctx.systems.player.vehicle : ctx.systems.freedrive?.car; return v?.alive && v.object3D ? v : null;
  };

  /** Is the camera within the bodywork? */
  function cameraInside(v) {
    const { dims, wheels } = v.spec; if (wheels < 3) return 0; const p = v.object3D.position; const q = v.object3D.quaternion; const c = ctx.camera.position;
    const dx = c.x - p.x; const dy = c.y - p.y; const dz = c.z - p.z; if (dx * dx + dy * dy + dz * dz > 60) return 0;
    const w = q.w; const x = -q.x; const y = -q.y; const z = -q.z; const tx = 2 * (y * dz - z * dy); const ty = 2 * (z * dx - x * dz); const tz = 2 * (x * dy - y * dx);
    const lx = dx + w * tx + y * tz - z * ty; const ly = dy + w * ty + z * tx - x * tz; const lz = dz + w * tz + x * ty - y * tx;
    return Math.abs(lx) < dims.width / 2 && ly > 0 && ly < dims.height && Math.abs(lz) < dims.length / 2 ? 1 : 0;
  }

  function onImpact({ vehicle, other, impulse, point: at, normal }) {
    if (!voices || !vehicle) return; const kind = other?.kind || 'static'; const dv = impulse / (vehicle.mass || 1400);
    const now = shared.context.currentTime;
    if (kind === 'vehicle' && other.entity && now - (hits.get(other.entity) ?? -1) < 0.05) return;          // the same blow, told by the other one
    hits.set(vehicle, now); if (hits.size > 60) for (const [k, t] of hits) if (now - t > 1) hits.delete(k);
    const landing = kind === 'static' && normal && normal.y < -0.72; const s = impactSound(dv, kind, landing); const mine = own && vehicle === own.vehicle;
    if (mine && !landing && kind !== 'character' && Math.abs(vehicle.state.speed) > 2.5) own.scrape();
    if (!s) return; const p = at || vehicle.object3D.position;
    voices.play(s.name, { x: p.x, y: p.y, z: p.z, gain: s.gain, pitch: Math.min(1.35, Math.max(0.72, (1400 / (vehicle.mass || 1400)) ** 0.16)) * (0.94 + 0.12 * random()), wet: 0.18, priority: mine ? 8 : undefined });
    if (dv > 5 && kind !== 'character' && s.name === 'impact.metal' && random() < 0.6) voices.play('glassbreak', { x: p.x, y: p.y, z: p.z, gain: 0.5, delay: 0.03 });
  }

  const door = (vehicle, name, delay) => {
    const cls = vehicle?.spec?.class; const kind = cls && cls in DOOR_OF ? DOOR_OF[cls] : 'door.close'; if (!kind || !voices) return;
    const p = vehicle.object3D.position; voices.play(name === 'door.open' && kind !== 'stand' && kind !== 'airbrake' ? name : kind, { x: p.x, y: p.y + 1, z: p.z, delay });
  };

  /** Horn of a car that exists only on rails: `traffic:horn` tells of all, those that are real vehicles sound by themselves. */
  function farHorn({ x, z, type }) {
    if (!voices) return; for (const v of ctx.systems.vehicles?.list || []) { const p = v.object3D?.position; if (p && Math.hypot(p.x - x, p.z - z) < 5) return; }
    const h = voices.loop(HORN_OF[ctx.systems.vehicles?.specOf?.(type)?.class] || 'horn.car', { x, y: world.heightAt(x, z) + 1, z, wet: 0.2 }); later.push({ t: 0.35 + 0.4 * random(), fn: () => h.stop(0.03) });
  }

  /** The alarm of a car: from the car, as long as its lamps flash. @returns the handle */
  function sound(vehicle, seconds = ALARM) {
    const had = alarms.get(vehicle); if (had) return had.h; const p = vehicle.object3D.position;
    const h = system.loop('alarm', { x: p.x, y: p.y + 1, z: p.z, wet: 0.2 }); if (h.alive) alarms.set(vehicle, { h, t: seconds, lit: false, dark: 0 }); return h;
  }

  function soundAlarms(dt) {
    for (const [v, a] of alarms) {
      const lights = v.input?.lights; const lit = Boolean(lights && typeof lights === 'object' && lights.hazard); a.t -= dt; a.dark = lit ? 0 : a.dark + dt;
      // Whoever puts the lamps out for good ends the alarm: the thief who has got away with it. (They are dark for a moment when he sits down.)
      if (a.t <= 0 || !v.alive || !a.h.alive || !v.object3D || (a.lit && a.dark > 0.5)) { a.h.stop(0.05); alarms.delete(v); continue; }
      a.lit ||= lit; const p = v.object3D.position; a.h.set({ x: p.x, y: p.y + 1, z: p.z });
    }
  }

  /** Which engines run under other people: whoever takes such a vehicle from them needs no starter. */
  function lookAtEngines(list, own) {
    const p = ctx.systems.player; const who = p?.character;
    for (const v of list) if (v !== own && v.driver && v.driver !== p && v.driver !== who && v.alive && engineRuns(v)) ran.set(v, clock);
  }

  /** Strokes of the bells only when the clock came to the hour by itself, not when somebody set it or slept. */
  function onHour(hour) {
    const now = ctx.time.clock; const d = (((now - hourBefore) % 24) + 24) % 24; const struck = d < JUMP && Math.floor(hourBefore) !== Math.floor(now);
    if (struck) town?.hour(hour); else town?.hush();
  }

  function readSky() {
    const e = ctx.env; const w = e?.weather || {}; sky.hour = ctx.time.clock ?? 12; sky.wind = w.wind ? Math.hypot(w.wind.x, w.wind.y) : 0; sky.rain = w.rain || 0; sky.cloud = w.cloud || 0; sky.fog = w.fog || 0; sky.wetness = w.wetness || 0; sky.inside = inside;
  }

  function walkerNow(dt) {
    const p = ctx.systems.player; const c = p?.character; if (!c || p.vehicle || !c.object3D) { walker.x = NaN; return null; }
    const at = c.object3D.position; const d = Math.hypot(at.x - walker.x, at.z - walker.z); walker.speed = dt > 0 && d < 2 ? d / dt : 0;
    walker.key = c; walker.character = c; walker.x = at.x; walker.y = at.y; walker.z = at.z; return walker;
  }

  /** The engine of the player's vehicle is made before the first tap, so that it is there at the first turn of the key; on foot, that of the vehicle he may get into next. `FIRST_CAR` is asked for in `init`. */
  let warmed = null; let asked = 0;
  function warm(dt) {
    let v = ownVehicle(); if (!v) { if ((asked -= dt) > 0) return; asked = 0.5; const p = ctx.systems.player?.position; v = p ? ctx.systems.vehicles?.nearest?.(p.x, p.z, NEAR) : null; }
    if (!v || v.type === warmed) return; warmed = v.type; have(v.spec, v.tuning, SOON);
  }
  function have(spec, tuning, rank) {
    bank.engine(...engineFor(spec, tuning, tier), rank);
    bank.want(HORN_OF[spec.class] || 'horn.car', 0, rank); bank.want(STARTER_OF[spec.class] || 'starter', 0, rank);
  }

  function sources() { return (voices ? voices.limit - voices.free.length : 0) + (own?.sources || 0) + (others?.sources || 0) + (beds?.sources || 0); }

  /** The part that stands still while the game is paused. */
  function play(dt, now) {
    readSky(); listener.at(ctx.camera, dt);
    // The surroundings: a third of the work, five times a second; all at once in a new place.
    looked -= dt; if (looked <= 0 || place0) { looked = 0.2; place.look(listener.x, listener.z, place0); place0 = false; ambienceMix(place, sky, mix); beds.update(now, mix); }
    const v = ownVehicle(); const k = interior ?? (v ? cameraInside(v) : 0); inside += (k - inside) * (1 - Math.exp(-dt / 0.1)); graph.interior(inside, now);

    if (own && own.vehicle !== v && !own.leaving) own.leave(now);
    if (own?.leaving && now > own.leaving) { own.dispose(); own = null; }
    if (v && !own) { own = new OwnCar({ graph, bank, voices, tier, groupOf, random }, v, cold); cold = true; }
    if (own && !own.leaving) own.update(dt, now, sky);
    // The others every second frame: their values glide over 50 ms anyway.
    half += dt; if ((odd = !odd)) { const list = ctx.systems.vehicles?.list || NONE; lookAtEngines(list, v); others.update(half, now, list, v, sky.wetness > 0.45); half = 0; }
    if (alarms.size) soundAlarms(dt);
    steps.update(dt, walkerNow(dt), ctx.systems.peds?.list); town.update(dt); moments.update(dt, place, mix, sky);
    for (let i = later.length - 1; i >= 0; i--) if ((later[i].t -= dt) <= 0) later.splice(i, 1)[0].fn();
  }

  // ---- what others call --------------------------------------------------------------------------------------------

  const known = (name) => { if (SOUNDS[name]) return true; if (!unknown.has(name)) { unknown.add(name); if (ctx.flags.dev) console.warn('audio: unknown sound ' + name); } return false; };

  const system = {
    id: 'audio',
    /** True once the player has made a gesture that may start the sound. */
    get wanted() { return machine.wanted; },
    /** The one `AudioContext`; null until the first gesture. */
    get context() { return shared.context; },
    /** Seconds of the context; 0 without one. */
    now: () => shared.context?.currentTime || 0,
    /** Is anything heard at all? */
    get running() { return Boolean(graph) && shared.context.state === 'running'; },
    /** Counted node factory of the present context (`synth/nodes.js`), null before the start. */
    get nodes() { return graph?.nodes || null; },
    /** Input of the street reverb, or null (Low, or no context). */
    get room() { return graph?.room?.input || null; },
    names: Object.keys(SOUNDS),
    /** Start or wake the sound. Call inside a click, tap or key handler. */
    start: () => unlock('call'),

    /**
     * Play a sound once.
     * @param {string} name @param {{ position?: { x, y, z }|number[], x?: number, y?: number, z?: number, gain?: number, pitch?: number, delay?: number, wet?: number, bus?: string, priority?: number, seconds?: number, vehicle?: object }} [o]
     *   without a position it has no place; `gain` 1 and `pitch` 1 as made; `delay` s; `wet`: share sent to the reverb; `seconds`: how long an endless sound goes on (1); `vehicle`, for `alarm` only: from that vehicle, 13 s
     * @returns {{ stop(): void }|null} null when it is not heard
     */
    play(name, o = {}) {
      if (name === 'alarm' && o.vehicle?.object3D) return sound(o.vehicle, o.seconds);
      if (!known(name) || !voices || shared.context.state !== 'running') return null;
      if (SOUNDS[name].loop) { const h = system.loop(name, o); later.push({ t: o.seconds ?? 1, fn: () => h.stop() }); return h; }
      return voices.play(name, point(o));
    },

    /** An endless sound; the handle works at any time, also before there is a context. @returns {{ name, alive, set(o), stop(seconds?) }} */
    loop(name, o = {}) {
      if (!known(name) || !SOUNDS[name].loop || !able) return INERT;
      const h = { name, o: { ...point(o) }, inner: null, alive: true, set(n) { const p = point(n); Object.assign(h.o, p); h.inner?.set(p); return h; }, stop(seconds) { h.alive = false; h.inner?.stop(seconds); held.delete(h); } };
      held.add(h); return h;
    },

    /** One step at a place, for people whose steps the system cannot see. `surface`: a surface class or 'wood'. */
    step(o) { const p = point(o); steps?.step(p.x, p.y, p.z, o.speed, o); },

    /** Say which vehicle the player drives (`{ player: true }`), or `null` for none. Without a call `player.vehicle`, else `freedrive.car` counts. */
    attachVehicle(vehicle, { player = false } = {}) {
      if (vehicle === null) { attached = null; attachedAt = false; } else if (player) { attached = vehicle; attachedAt = true; } else if (attached === vehicle) { attached = null; attachedAt = false; }
    },

    /** 0 outside … 1 inside a closed vehicle; `null`: found out from the camera (default). */
    setListenerInterior(amount) { interior = amount === null || amount === undefined ? null : Math.min(Math.max(Number(amount) || 0, 0), 1); },

    /** Lower world and music by `amount` (0…1) for `seconds`; `Infinity` until the next call. */
    duck(amount, seconds = 1) { ducked = { amount: Math.min(Math.max(amount, 0), 1), until: clock + seconds }; },

    /** `GainNode` of a bus: 'player', 'vehicles', 'world', 'ambience', 'ui', 'music'; also 'master'. Null before the start. */
    bus(name) { if (!graph) return null; const b = name === 'master' ? graph.master : graph.buses[name]; if (!b) throw new RangeError('unknown bus: ' + name); return b; },

    stats() {
      return { state: machine.state, unlocked: machine.unlocked, stuck: machine.stuck, way: route.way, session: route.session, by: machine.by?.type || null, error: machine.error, sources: sources(), limit: tier.voices, highest, nodes: graph?.nodes.live || 0, made: graph?.nodes.made || 0, loops: held.size, started: voices?.started || 0, stolen: voices?.stolen || 0,
        missed: voices?.missed || 0, sounds: bank?.count || 0, engines: bank?.engines || [], pending: bank?.pending || 0, making: maker.shop?.pending ?? 0, making_ms: Math.round(maker.shop?.spent || 0), longest: maker.shop?.longest || 0, megabytes: Math.round((bank?.bytes || 0) / 1e5) / 10, ms: frames ? spent / frames : 0, unknown: [...unknown] };
    },

    init() {
      ctx.i18n.register('audio', { en: { ...STRINGS.en, ...WORDS.en }, pt: { ...STRINGS.pt, ...WORDS.pt } });
      bank = shared.bank; const { run } = maker;
      if (able) {
        if (bank) bank.use(run); else bank = shared.bank = new Bank(run);
        for (const [n, rank] of STOCK) bank.want(n, 0, rank);
        const spec = ctx.systems.vehicles?.specOf?.(FIRST_CAR); if (spec) have(spec, tuningOf(spec.id, spec.class), BEGINNING);
        machine.ready = begin; machine.lost = tearDown; const wake = (e) => unlock(e.type); for (const type of EVENTS) { window.addEventListener(type, wake, { capture: true, passive: true }); off.push(() => window.removeEventListener(type, wake, { capture: true })); }
        const listen = (target, type, fn, o) => { target.addEventListener(type, fn, o); off.push(() => target.removeEventListener(type, fn, o)); };
        listen(document, 'visibilitychange', () => machine.look());
        if (!ctx.flags.mobile) { listen(window, 'blur', () => { if (config.get('audio.muteUnfocused', true) && !ctx.flags.test) { blurred = true; volumes(); } }); listen(window, 'focus', () => { blurred = false; volumes(); }); }
        // Until `ui` exists the menus are core's: give their buttons a voice.
        const app = document.getElementById('app') || document;
        const say = (name) => { if (ctx.systems.ui || !ctx.debug) return; if (system.running) voices.play(name); else if (shared.context) shared.context.resume().then(() => voices?.play(name)).catch(() => {}); };
        listen(app, 'click', (e) => { const b = e.target?.closest?.('button'); if (b && !b.closest('#touch')) say(/back|bar|close/.test(b.className) ? 'ui.back' : 'ui.confirm'); });
        listen(app, 'focusin', (e) => { if (ctx.time.paused && e.target?.closest?.('button,[role=slider]')) say('ui.move'); });
        if (shared.context && shared.context.state !== 'closed') begin(shared.context);
      }
      page = ctx.game.shell?.page('audio', { title: 'audio.title', rows: () => {
        const slider = (key) => ({ type: 'range', key: 'audio.' + key, min: 0, max: 1, step: 0.05, big: 0.1, get: () => Number(config.get('audio.' + key, SETTINGS['audio.' + key])), set: (v) => config.set('audio.' + key, v), format: (v) => Math.round(v * 100) + ' %' });
        // First what a player needs who hears nothing.
        const rows = [{ type: 'action', key: 'audio.test', id: 'soundtest', run: testSound }, { type: 'action', key: 'audio.other', id: 'soundother', run: otherWay }, { type: 'toggle', key: 'audio.on', get: () => config.get('audio.on', true), set: (v) => config.set('audio.on', v) }, slider('master'), slider('effects'), slider('music')]; if (!ctx.flags.mobile) rows.push({ type: 'toggle', key: 'audio.unfocused', get: () => config.get('audio.muteUnfocused', true), set: (v) => config.set('audio.muteUnfocused', v) });
        if (route.matters) rows.push({ type: 'toggle', key: 'audio.follow', get: follow, set: (v) => { config.set('audio.follow', v); if (machine.context) route.again(); } });
        if (!able || machine.denied) rows.unshift({ type: 'action', key: 'audio.none', run() {} }); queueMicrotask(tell); return rows;
      } }) || null;

      events.on('config:change', ({ key }) => { if (key === 'audio.on') route.renew(); if (key?.startsWith('audio.') && graph) volumes(); });
      events.on('core:play', () => unlock('play'));
      events.on('quality:change', () => { const next = TIERS[config.quality] || TIERS.medium; if (next === tier) return; tier = next; if (graph) { stopRuntime(); if (tier.room && !graph.room) graph.addRoom(); runtime(); cold = false; } });
      events.on('game:ready', () => { place0 = true; }); events.on('game:teleport', () => { place0 = true; cold = false; });
      events.on('vehicle:impact', onImpact);
      events.on('vehicle:wrecked', ({ vehicle }) => { const p = vehicle.object3D?.position; if (p) voices?.play('impact.heavy', { x: p.x, y: p.y, z: p.z, gain: 0.8, wet: 0.25 }); });
      events.on('vehicle:despawn', ({ vehicle }) => { alarms.get(vehicle)?.h.stop(0.05); alarms.delete(vehicle); if (vehicle === attached) { attached = null; attachedAt = false; } });
      events.on('player:enterVehicle', ({ vehicle }) => { cold = !(vehicle?.state?.rpm > 0 && !vehicle.parked && clock - (ran.get(vehicle) ?? -Infinity) < WARM); door(vehicle, 'door.close', 0); });
      events.on('player:exitVehicle', ({ vehicle }) => { ran.delete(vehicle); door(vehicle, 'door.open', 0); if (DOOR_OF[vehicle?.spec?.class] !== 'stand') door(vehicle, 'door.close', 0.95); });
      events.on('traffic:horn', farHorn); events.on('time:hour', ({ hour }) => onHour(hour));
      events.on('player:land', ({ speed, water }) => { const p = ctx.systems.player?.position; if (p && steps && system.running) steps.land(p.x, p.y, p.z, speed || 0, water); }); events.on('player:alarm', ({ vehicle }) => { if (vehicle?.object3D) sound(vehicle); });
      events.on('ui:notify', () => system.play('ui.postcard')); events.on('money:change', () => system.play('ui.money')); events.on('heat:change', ({ level, prev }) => { if (level > (prev || 0)) system.play('ui.alert'); });

      const cmd = (name, fn) => ctx.debug.register('audio.' + name, fn);
      cmd('stats', () => system.stats()); cmd('names', () => system.names); cmd('play', (name, o) => Boolean(system.play(name, o))); cmd('place', () => ({ sea: place.sea, exposure: place.exposure, green: place.green, forest: place.forest, town: place.town, road: place.road, mix: { ...mix } }));
      cmd('own', () => (own ? { type: own.vehicle.type, engine: own.engineId, ready: Boolean(own.layers), start: own.start, rpm: own.rpm, load: own.load, weights: [...own.weights], tyres: { ...own.tyres }, roll: own.roll.name, slide: own.slide.name, sources: own.sources } : null));
      cmd('others', () => others?.slots.map((s) => ({ id: s.vehicle.id, type: s.vehicle.type, going: s.until === Infinity })) || []); /** How often each sound was started. */
      cmd('tally', () => Object.fromEntries(voices?.tally || [])); cmd('voices', () => voices?.voices.map((v) => ({ name: v.name, score: v.score, dying: v.dying })) || []);
      /** Level of the output over the last 46 ms: `{ peak, rms }`. */
      cmd('level', () => { if (!graph) return null; if (!meter) { meter = graph.nodes._count(shared.context.createAnalyser()); meter.fftSize = 2048; graph.clip.connect(meter); } const b = new Float32Array(2048); meter.getFloatTimeDomainData(b); let peak = 0; let sum = 0; for (const v of b) { peak = Math.max(peak, Math.abs(v)); sum += v * v; } return { peak, rms: Math.sqrt(sum / b.length) }; });
    },

    /** What goes wrong is told on the Sound page, too: core switches a system off after three times. */
    frame(rdt) { make(rdt); try { if ((checked += rdt) >= 0.2) { checked = 0; machine.check(); } work(rdt); } catch (e) { machine.fail('frame', e); throw e; } },

    dispose() {
      for (const f of off) f(); off.length = 0; page?.remove(); page = null; hush(); machine.ready = machine.lost = () => {};
      tearDown(); held.clear(); alarms.clear(); later.length = 0; hits.clear();
    },
  };

  /**
   * The Sound page is being opened: keep its lines true while it stands. By a timer, not by frames: a system that core has switched off, and a game whose
   * frames stand still, have to tell their state as well.
   */
  function tell() {
    clearInterval(telling); let n = 0; panel.remove(); panel.place();
    telling = setInterval(() => {
      if (!panel.el?.isConnected) { if (panel.el || ++n > 10) { hush(); return; } if (!panel.place()) return; }
      level.on(shared.context, route.input); trial.look(level.look(), route.way); if (n++ % 3 === 0) { machine.check(); panel.write(); }
    }, 100);
  }
  function hush() { clearInterval(telling); telling = 0; panel.remove(); level.off(); if (hearing) { hearing = false; route.renew(); } }

  /** The button of the Sound page: past volumes and mixing desk, so that it tells whether anything at all gets out. */
  function testSound() {
    if (!on()) { hearing = true; route.renew(); }
    unlock('click'); const c = machine.context;
    try { if (!c || !route.input) trial.begin(c, 0, route.way, true); else { level.on(c, route.input); trial.begin(c, chime(c, route.input, route.busy ? 0.4 : 0.12), route.way); } } catch (e) { trial.begin(c, 0, route.way, true); machine.fail('test', e); }
    panel.write();
  }

  /** The next way out that is not the present one, kept for the next time, and the test sound over it. Who hears nothing does not want silent mode respected: that ends first. */
  function otherWay() {
    const now = choice(); let next = now;
    if (follow()) { config.set('audio.follow', false); if (now === 'direct') next = 'auto'; } else next = now === 'auto' ? (route.way === 'beside' ? 'through' : 'beside') : CHOICES[(CHOICES.indexOf(now) + 1) % CHOICES.length];
    config.set('audio.route', next); unlock('click'); if (machine.context) route.again(); testSound();
  }

  /** Sounds and notes of the radio are made here, a little in every frame; while a menu stands over the game there is more time. */
  function make(rdt) {
    const { shop } = maker; if (!shop?.pending) return; const loading = ctx.game.isPausedFor?.('loading');
    shop.run(shop.share(rdt, !loading && (ctx.time.paused || (ctx.game.phase && ctx.game.phase !== 'play')), !loading && ctx.scheduler.pending === 0, loading));
  }

  function work(rdt) {
    hourBefore = ctx.time.clock; clock += rdt; if (able) warm(rdt); if (!graph) return; const c = shared.context; if (c.state !== 'running' || machine.stuck) return;
    const t0 = performance.now(); const now = c.currentTime;
    const paused = ctx.time.paused || (ctx.game.phase && ctx.game.phase !== 'play'); const { glide } = graph; glide.game.to(paused ? 0 : 1, now);
    const down = clock < ducked.until ? 1 - ducked.amount : 1; glide.duck.to(down, now, down < 1 ? 0.06 : 0.3); glide.musicDuck.to(down, now, down < 1 ? 0.06 : 0.3);
    for (const h of held) if (!h.inner) h.inner = voices.loop(h.name, h.o);
    if (!paused) play(ctx.time.dt || rdt, now);
    voices.update(); const n = sources(); if (n > highest) highest = n;
    spent += performance.now() - t0; frames++;
  }

  return system;
}

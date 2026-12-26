/**
 * The powers of C11 turned round, for whoever plays the badge (GAME_DESIGN C12, C18; docs/STORY.md 6): stop a driver or a walker, search, fine, arrest, let go; the magnetic lamp; colleagues who come when he calls and who notice what
 * he does; the booking at the station. No cards and no words of the people: those are of `social`. What an act is worth stands in DEEDS (src/content/police.js) and goes to `heat.badge`.
 */
import { BADGE, POLICE, RESPONSE } from '../../content/police.js';
import { hyp } from './helm.js';
import { PullOver } from './pullover.js';
import { blockSpot, predict } from './roads.js';
import { answerLamp, carries, mood } from './temper.js';

let count = 0;
/** Money and shares come from other systems: nonsense is an error there, not a hole in his wallet here. */
const within = (what, n, most = Number.MAX_VALUE) => { if (!Number.isFinite(n) || n < 0 || n > most) throw new RangeError(`police: ${what} ${n}`); return n; };

/** Somebody he deals with. `state`: 'coming' 'stopped' 'ran' 'held' 'free' 'gone'. */
class Person {
  constructor(o) { Object.assign(this, { id: ++count, kind: 'walker', vehicle: null, actor: null, pull: null, seed: 1, temper: 'easy', state: 'coming', cause: null, items: null, found: null, taken: [], seized: [], kept: 0, report: 'true', handed: false, own: false, t: 0, answer: null, wait: 0 }, o); }
  get x() { return this.actor?.vehicle?.body ? this.actor.vehicle.body.translation().x : this.actor ? this.actor.position.x : this.pull?.x ?? this.vehicle?.body?.translation().x ?? 0; }
  get z() { return this.actor?.vehicle?.body ? this.actor.vehicle.body.translation().z : this.actor ? this.actor.position.z : this.pull?.z ?? this.vehicle?.body?.translation().z ?? 0; }
  get alive() { return this.actor ? this.actor.alive : Boolean(this.vehicle?.alive); }
}

export class Powers {
  constructor(sys) { this.sys = sys; this.people = []; this.known = new WeakMap(); this.task = null; this.helpers = []; this.called = -Infinity; this.lampOn = null; this.burst = 0; this.greeted = new WeakMap(); this.said = -99; this.note = { kind: 'hold', value: 0, hint: 'hold', metres: 0 }; this.shadow = null; this.stops = new Map(); }

  get badge() { return this.sys.heat.badge; }
  /** He has the badge, and it is not taken from him. */
  get may() { const b = this.badge; return Boolean(b && !b.suspended); }

  /** The part of `ctx.systems.police` that this file is. */
  api() {
    const me = this;
    return {
      stopByPlayer: (target, o) => me.stop(target, o), search: (target, o) => me.search(target, o), arrestByPlayer: (target, o) => me.arrest(target, o), fine: (target, o) => me.fine(target, o), letGo: (target, o) => me.letGo(target, o), seize: (target, o) => me.seize(target, o),
      callColleagues: (o) => me.call(o), handOver: (target) => me.handOver(target), lamp: (on) => me.lamp(on), personOf: (target) => me.personOf(target), loadOf: (target) => me.loadOf(target), witness: () => me.witness(),
      /** Everybody he deals with now. */
      get held() { return me.people; },
    };
  }

  stats() { return this.badge && { ...this.badge.serialize(), eyes: this.badge.eyes, lamp: Boolean(this.lampOn), people: this.people.map((p) => ({ id: p.id, kind: p.kind, state: p.state, temper: p.temper, answer: p.answer?.how ?? null, x: p.x, z: p.z, found: p.found?.length ?? null })), helpers: this.helpers.length, task: this.task && { kind: this.task.kind, value: this.task.value } }; }

  /** Whoever is meant: a Person, a vehicle, a record of `traffic.carsNear`, a `Ped` or an `Actor` of `peds`. Default: the vehicle in front of him, or the nearest on foot. @returns {Person|null} */
  personOf(target) {
    const { sys } = this; if (target instanceof Person) return target; target ??= this.aim(); if (!target) return null;
    const vehicle = target.spec ? target : target.vehicle?.spec && target.speed !== undefined && target.length !== undefined ? target.vehicle : null;
    const key = vehicle ?? target.ped ?? target; let p = this.known.get(key); if (p && p.state !== 'gone' && p.alive) return p;
    if (vehicle) { if (vehicle === sys.him.vehicle || vehicle.police || !vehicle.driver) return null; const seed = vehicle.seed ?? vehicle.id * 7 + 3; p = new Person({ kind: 'driver', vehicle, seed, temper: mood(seed) }); } else {
      const ped = target.ped ?? target; if (!ped.preset || !Number.isFinite(ped.x)) throw new TypeError('police: no vehicle and no person'); p = new Person({ kind: 'walker', seed: ped.seed, temper: mood(ped.seed), actor: target.ped ? target : null }); p.ped = ped; p.own = !target.ped;
    }
    this.known.set(key, p); return p;
  }

  /** Who is before him: at the wheel the vehicle ahead, on foot the nearest person, or the vehicle at whose window he stands. */
  aim() {
    const { him, vehicles, peds } = this.sys; const fx = Math.sin(him.heading); const fz = -Math.cos(him.heading); let best = null; let score = Infinity; const most = him.vehicle ? BADGE.lamp : 5;
    for (const v of vehicles.list) {
      if (!v.driver || v === him.vehicle || v.police || !v.body) continue; const p = v.body.translation(); const dx = p.x - him.x; const dz = p.z - him.z; const d = hyp(dx, dz); const a = dx * fx + dz * fz; if (d > most || (him.vehicle && (a < 2 || Math.abs(dz * fx - dx * fz) > 7))) continue;
      if (d < score) { score = d; best = v; }
    }
    if (!him.vehicle && peds) { const p = peds.nearest(him.x, him.z, 12, (q) => !q.stays && !q.vehicle); if (p && hyp(p.x - him.x, p.z - him.z) < score + 2) best = p.actor ?? p; }
    return best;
  }

  /** What he has with him: live, the same for the same person in the same hours. What `social` puts there itself carries `planted: true`. @returns {{ id: string, worth: number, planted?: boolean }[]} */
  loadOf(target) {
    const p = this.personOf(target); if (!p) return []; if (p.items) return p.items; const { time, world } = this.sys.ctx; const wild = world.anchor?.('venue.nortada');
    const given = p.vehicle?.load?.items; if (given) return p.items = [...given];                     // our own list: that of the mission stays as it is
    return p.items = carries({ seed: p.seed, hours: ((time.day ?? 0) * 24) + (time.clock ?? 12), type: p.vehicle ? `${p.vehicle.type} ${p.vehicle.spec.class ?? ''}` : '', wild: Boolean(wild && hyp(wild.x - p.x, wild.z - p.z) < 2600), foot: p.kind === 'walker' });
  }

  // ---- stop -----------------------------------------------------------------------------------

  /**
   * With the lamp and one burst of the siren at a driver ahead, with his voice on foot. @param {object} [target] see `personOf` @param {{ cause?: string }} [o] `cause`: why, a key of CRIMES or a word of the mission; without one it is a check
   * @returns {Promise<{ ok: boolean, how: 'stopped'|'ran'|'gone'|'nobody'|'badge', person: Person|null }>} when he stands or runs; who runs and is stopped later is `'badge:caught'`
   */
  stop(target, { cause = null } = {}) {
    if (!this.may) return Promise.resolve({ ok: false, how: 'badge', person: null }); const { sys } = this; const p = this.personOf(target); if (!p) return Promise.resolve({ ok: false, how: 'nobody', person: null });
    if (p.state === 'stopped' || p.state === 'held') return Promise.resolve({ ok: true, how: 'stopped', person: p }); p.done?.({ ok: false, how: 'gone', person: p });
    p.cause ??= cause; const load = this.loadOf(p).reduce((m, i) => Math.max(m, i.worth), 0); const boxed = this.helpers.some((c) => hyp(c.unit.x - p.x, c.unit.z - p.z) < 25);
    p.answer = answerLamp({ temper: p.temper, load, boxed, standing: this.badge.standing }, sys.random); p.state = 'coming'; p.t = 0;
    if (p.kind === 'driver') {
      if (sys.him.vehicle && this.badge.lamp) { this.lamp(true); this.burst = 1.2; }
      if (!this.wheel(p)) return Promise.resolve({ ok: false, how: 'gone', person: p });
    } else { this.adopt(p); if (!p.actor) return Promise.resolve({ ok: false, how: 'gone', person: p }); if (p.answer.how !== 'runs') { p.actor.stop(); void p.actor.face({ x: sys.him.x, z: sys.him.z }); } sys.systems.audio?.play?.('shout', { x: sys.him.x, y: sys.him.y + 1.6, z: sys.him.z }); }
    if (!this.people.includes(p)) this.people.push(p); this.sys.told('badge:stop', { person: p });
    return new Promise((resolve) => { p.done = resolve; });
  }

  /** His vehicle comes under orders: from the traffic, or whoever sat there. */
  wheel(p) {
    const { vehicle } = p; const { traffic } = this.sys; if (p.pull && p.pull.driver.alive) { p.pull = new PullOver(this.sys, vehicle, p.pull.driver, p.answer); return true; } if (!vehicle.alive || vehicle.state.wrecked) return false;
    const figure = vehicle.driver; try { if (traffic.agentOf(vehicle)) traffic.release(vehicle); const driver = traffic.spawnScripted(vehicle, { driver: figure ?? 'dummy' }); p.pull = new PullOver(this.sys, vehicle, driver, p.answer); return true; } catch (error) { this.sys.ctx.debug.error('police', error, 'stopByPlayer'); return false; }
  }

  /** Somebody of the crowd becomes somebody who obeys: the same figure in the same place. */
  adopt(p) {
    if (p.actor?.alive) return; const { peds } = this.sys; const { ped } = p; if (!peds?.spawnScripted || !ped) return; const { x, z, y, h, preset, seed } = ped;
    if (ped.actor) { p.actor = ped.actor; p.own = false; return; }
    peds.clearArea(x, z, 0.3); p.actor = peds.spawnScripted(preset, { x, z, y, heading: h, seed }); p.own = true; this.known.set(p.actor.ped ?? p.actor, p); this.known.set(p.actor, p);
  }

  // ---- search ---------------------------------------------------------------------------------

  /**
   * Six seconds beside a person, a window or a boot. @param {object} target @param {{ seconds?: number, held?: () => boolean }} [o] `held`: is the button still down?
   * @returns {Promise<{ ok: boolean, found: object[] }>} `ok` false when he went away or let go
   */
  search(target, { seconds = BADGE.search, held = () => true } = {}) {
    const p = this.personOf(target); if (!this.may || !p || (p.state !== 'stopped' && p.state !== 'held')) return Promise.resolve({ ok: false, found: [] });
    return this.begin('search', p, seconds, held, p.kind === 'driver' && !p.actor ? 4.2 : BADGE.reach + 0.6).then((ok) => {
      if (!ok) return { ok: false, found: [] }; const found = [...this.loadOf(p)]; const again = p.found !== null; p.found = [...p.taken, ...found]; if (!found.length && !again && !p.cause) this.badge?.mark('nothing');
      this.sys.told('badge:search', { person: p, found }); return { ok: true, found };
    });
  }

  /**
   * What was found is taken along, each thing once: `share` 0…1 of its worth goes into the report, the rest is kept (`kept`); on the day somebody compares, that is an eye. The Person holds the sum of it all in `seized` and `kept`.
   * @returns {{ items: object[], kept: number }} empty when there is nothing (more) to take @throws {RangeError} for a share outside 0…1
   */
  seize(target, { share = 1 } = {}) {
    within('share', share, 1); const p = this.personOf(target); const fresh = p?.found?.filter((i) => !p.taken.includes(i)) ?? []; if (!fresh.length) return { items: [], kept: 0 };
    const items = fresh.map((i) => ({ ...i, worth: i.worth * share })); const kept = fresh.reduce((n, i) => n + i.worth * (1 - share), 0);
    p.taken.push(...fresh); p.seized.push(...items); p.kept += kept; for (const i of fresh) { const at = p.items.indexOf(i); if (at >= 0) p.items.splice(at, 1); } this.sys.told('badge:seize', { person: p, items, kept }); return { items, kept };
  }

  // ---- arrest ---------------------------------------------------------------------------------

  /**
   * The bar of three seconds, on somebody who stands before him or sits behind his window. They see it coming, and some run. Then he follows, gets into the back of the vehicle, and is booked on the pavement of the station.
   * @param {object} target @param {{ report?: 'true'|'false', seconds?: number }} [o] what goes into the report @returns {Promise<{ ok: boolean, how: 'held'|'ran'|'gone'|'badge', person: Person|null }>}
   */
  arrest(target, { report = 'true', seconds = BADGE.hold } = {}) {
    const { sys } = this; const p = this.personOf(target); if (!this.may || !p) return Promise.resolve({ ok: false, how: this.may ? 'gone' : 'badge', person: p }); if (p.state === 'held') return Promise.resolve({ ok: true, how: 'held', person: p });
    if (!this.people.includes(p)) this.people.push(p); if (p.kind === 'walker') this.adopt(p); else if (!p.actor && !this.evict(p)) return Promise.resolve({ ok: false, how: 'gone', person: p });
    if (!p.actor) return Promise.resolve({ ok: false, how: 'gone', person: p }); p.report = report; p.actor.stop(); void p.actor.character?.play?.('handsUp', { layer: 'upper', fade: 0.25 });
    const load = this.loadOf(p).reduce((m, i) => Math.max(m, i.worth), 0); const bolt = answerLamp({ temper: p.temper, load: Math.max(load, 0.15), boxed: this.helpers.some((c) => c.officer && hyp(c.officer.x - p.x, c.officer.z - p.z) < 9), standing: this.badge.standing }, sys.random).how === 'runs' ? seconds * (0.25 + 0.5 * sys.random()) : Infinity;
    return this.begin('hold', p, seconds, () => true, BADGE.reach, bolt).then((ok) => {
      if (!ok) { if (p.state === 'ran' || !p.alive) return { ok: false, how: p.alive ? 'ran' : 'gone', person: p }; p.actor.character?.stop?.({ layer: 'upper', fade: 0.2 }); this.run(p); return { ok: false, how: 'ran', person: p }; }
      p.state = 'held'; p.actor.character?.stop?.({ layer: 'upper', fade: 0.3 }); void p.actor.follow(sys.player, { distance: 1.7 }); sys.told('badge:arrest', { person: p, report }); return { ok: true, how: 'held', person: p };
    });
  }

  /** Out of the vehicle, on the side of the door. */
  evict(p) {
    const { sys } = this; const { vehicle } = p; const { peds } = sys; if (!peds?.spawnScripted || !vehicle?.alive) return false; const s = vehicle.seats[0]; const v = vehicle.body.translation(); const q = vehicle.body.rotation(); const h = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    const w = (vehicle.spec.dims.width / 2 + 0.6) * (s.door === 'R' ? 1 : -1); const x = v.x + Math.cos(h) * w - Math.sin(h) * s.z; const z = v.z + Math.sin(h) * w + Math.cos(h) * s.z;
    p.pull?.driver.release(); vehicle.setOccupant(0, null); vehicle.setInput({ throttle: 0, brake: 0, handbrake: 1, lights: { hazard: true } }); p.actor = peds.spawnScripted(['casual', 'casual', 'business', 'worker', 'tourist'][p.seed % 5], { x, z, y: v.y, heading: h, seed: p.seed }); p.own = true; p.pull = null; this.known.set(p.actor, p); if (p.actor.ped) this.known.set(p.actor.ped, p);
    sys.systems.audio?.play?.('door.close', { x, y: v.y + 1, z }); return true;
  }

  /** On foot he runs from him, by the nearest way that leads off. */
  run(p) { const { him, ctx, random } = this.sys; p.state = 'ran'; p.t = 0; const a = Math.atan2(p.x - him.x, him.z - p.z) + (random() - 0.5); const { bounds } = ctx.world; const c = (v, lo, hi) => Math.min(hi, Math.max(lo, v)); void p.actor.runTo({ x: c(p.x + Math.sin(a) * 90, bounds.xMin + 5, bounds.xMax - 5), z: c(p.z - Math.cos(a) * 90, bounds.zMin + 5, bounds.zMax - 5) }, { speed: 5.2 }); this.sys.told('badge:run', { person: p }); }

  // ---- what else ------------------------------------------------------------------------------

  /** From him to the State, or into the pocket. @param {{ pocket?: boolean, sum?: number }} [o] `sum` in the money of the year, default the smallest fine @returns {{ ok: boolean, sum: number, seen: boolean }} @throws {RangeError} for a sum that is no number or below 0 */
  fine(target, { pocket = false, sum = this.sys.fineAt(1) } = {}) {
    within('sum', sum); const p = this.personOf(target); if (!this.may || !p || p.state !== 'stopped') return { ok: false, sum: 0, seen: false }; const w = pocket ? this.witness() : null; this.badge.mark(pocket ? 'pocketed' : 'fined', { seen: Boolean(w) }); if (w) this.saw(w);
    if (pocket) this.sys.systems.economy?.add?.(sum, 'bribe'); this.end(p); this.sys.told('badge:fine', { person: p, sum, pocket, seen: Boolean(w) }); return { ok: true, sum, seen: Boolean(w) };
  }

  /** Off he goes. @param {{ price?: number }} [o] what he gave for it, 0: nothing against him, or a kindness @returns {{ ok: boolean, seen: boolean }} @throws {RangeError} for a price that is no number or below 0 */
  letGo(target, { price = 0 } = {}) {
    within('price', price); const p = this.personOf(target); if (!this.may || !p || (p.state !== 'stopped' && p.state !== 'held')) return { ok: false, seen: false }; const dirty = price > 0 || Boolean(p.found?.length); const w = dirty ? this.witness() : null;
    if (dirty) this.badge.mark('letGo', { seen: Boolean(w) }); else if (!p.cause) this.count(p); else this.badge.mark('stop'); if (w) this.saw(w); if (price > 0) this.sys.systems.economy?.add?.(price, 'bribe'); this.end(p); this.sys.told('badge:letGo', { person: p, price, seen: Boolean(w) }); return { ok: true, seen: Boolean(w) };
  }

  /** The same citizen stopped twice without cause is a complaint; the first time it is a clean stop. */
  count(p) { const n = (this.stops.get(p.seed) ?? 0) + 1; this.stops.set(p.seed, n); if (this.stops.size > 60) this.stops.delete(this.stops.keys().next().value); this.badge.mark(n > 1 ? 'nothing' : 'stop'); }

  end(p) { p.state = 'free'; p.t = 0; p.pull?.go(); if (p.actor?.alive) { p.actor.character?.stop?.({ layer: 'upper', fade: 0.3 }); if (p.own) p.actor.release(); else p.actor.stop(); } }

  /** Who of the force sees him now and would mind: an Officer or a Unit, else null. Bent ones look elsewhere. */
  witness() {
    const { sys } = this; const { him } = sys; for (const o of sys.officers) if (!o.down && o.temper !== 'bent' && hyp(o.x - him.x, o.z - him.z) < BADGE.see && sys.clearOf(o.x, o.z)) return o;
    for (const u of sys.units) if (u.fit && hyp(u.x - him.x, u.z - him.z) < BADGE.see && sys.clearOf(u.x, u.z)) return u; return null;
  }
  saw(w) { this.sys.shoutBadge(w, 'saw'); }

  /** The blue lamp on his own plain car, without a siren; without an argument the other way round. @returns {boolean} whether it is on */
  lamp(on = !this.lampOn) {
    const { sys } = this; const v = sys.him.vehicle; const { kit } = sys; if (on && (!v || !this.may || !this.badge.lamp)) return Boolean(this.lampOn);
    if (this.lampOn && (!on || this.lampOn !== v)) { kit?.beacon(this.lampOn, false); if (this.lampOn.alive) this.siren(this.lampOn, false); this.lampOn = null; this.burst = 0; }
    if (on && !this.lampOn) { this.lampOn = v; if (v.spec.service !== 'police') kit?.beacon(v, true, true); sys.told('badge:lamp', { on: true }); } else if (!on) sys.told('badge:lamp', { on: false });
    return Boolean(this.lampOn);
  }
  siren(v, on) { const { lights } = v.input; if (Boolean(lights?.siren) !== on) v.input.lights = { ...(typeof lights === 'object' ? lights : null), siren: on }; }

  /**
   * One patrol, or (`block`) a road block before somebody who runs, as far as his standing goes. @returns {{ ok: boolean, why: ''|'badge'|'standing'|'busy'|'nobody', unit: object|null }}
   */
  call({ block = false } = {}) {
    const { sys } = this; const { him } = sys; const no = (why) => ({ ok: false, why, unit: null }); if (!this.may) return no('badge'); if (this.badge.standing < (block ? BADGE.block : BADGE.help)) return no('standing'); const now = sys.ctx.time.now;
    if (block) { const p = this.people.find((q) => q.state === 'ran' && q.pull); if (!p) return no('nobody'); if (sys.blocks.some((b) => b.whose)) return no('busy'); const way = predict(sys.ctx.world, p.pull.x, p.pull.z, p.pull.heading, 500, p.pull.y); const spot = blockSpot(sys.ctx.world, way, POLICE.block, (q) => sys.vacant(q, 90)); if (!spot) return no('nobody'); const b = sys.place(spot, RESPONSE[3]); b.whose = p.pull; b.whose.vehicle = p.vehicle; return { ok: true, why: '', unit: null }; }
    // Who is on patrol near and has no long way round comes, else somebody is sent; of all who have a long way, the one with the shortest.
    if (this.helpers.length || now - this.called < 20) return no('busy'); const near = sys.units.filter((u) => u.mode === 'patrol' && u.fit && u.def.crew > 1 && u.d < 220).sort((q, w) => q.d - w.d);
    let best = null; let least = Infinity; const short = (q) => { const m = this.metres(q); if (m < least) { least = m; best = q; } return m < 2 * hyp(q.x - him.x, q.z - him.z) + 60; };
    let unit = near.find(short) ?? sys.enter('patrol', 70, 260, short); if (!unit && best) unit = near.includes(best) ? best : sys.make('patrol', best, { speed: 6 }); if (!unit) return no('nobody'); this.called = now; unit.mode = 'free'; unit.siren = true; this.helpers.push({ unit, officer: null, t: 0, near: false, person: null }); sys.shoutBadge(unit, 'come'); return { ok: true, why: '', unit };
  }

  /** m by the streets from there to him: who has called does not wait while they drive round the block. */
  metres(q) { const { him, ctx } = this.sys; return ctx.world.roads.route({ x: q.x, z: q.z, heading: q.heading }, { x: him.x, z: him.z })?.length ?? 1e6; }

  /** The one he holds goes with the patrol that stands here. @returns {boolean} */
  handOver(target) { const p = this.personOf(target); const c = this.helpers.find((h) => h.near && !h.person); if (!p || p.state !== 'held' || !c) return false; p.handed = true; c.person = p; c.t = 0; this.sys.shoutBadge(c.officer ?? c.unit, 'take'); void p.actor.enterVehicle(c.unit.vehicle, c.unit.vehicle.seats.length > 2 ? 2 : 1); return true; }

  /** On the pavement of the station, with everything that was found. */
  book(p) {
    const { sys } = this; const found = p.found ?? []; const planted = found.some((i) => i.planted); const grave = found.some((i) => i.id === 'firearm' || i.worth > 0.55) || p.cause === 'grave'; const deed = !found.length && !p.cause ? 'empty' : p.handed ? 'handed' : grave ? 'grave' : 'arrest';
    this.badge?.mark(deed); if (p.kept > 0 && this.badge?.eyes >= 2) { this.badge.mark('short'); sys.shoutBadge(null, 'short'); } else if (!p.handed) sys.shoutBadge(null, 'booked');       // from the second eye on whatever he brings is counted at the door
    p.state = 'gone'; if (p.actor?.alive) { if (p.actor.vehicle) p.actor.dispose(); else { void p.actor.walkTo('respawn.police', { speed: 1.3 }).then(() => p.actor.alive && p.actor.dispose()); } }
    sys.told('badge:booked', { person: p, deed, report: p.report, planted, kept: p.kept ?? 0, handed: p.handed });
  }

  // ---- every tick -----------------------------------------------------------------------------

  /** The bar of a search or an arrest: he has to stay beside it. */
  begin(kind, p, seconds, held, reach, bolt = Infinity) { this.task?.done(false); const task = { kind, person: p, seconds, held, reach, bolt, t: 0, value: 0, away: 0, done: null }; const promise = new Promise((resolve) => { task.done = (ok) => { if (this.task === task) this.task = null; resolve(ok); }; }); this.task = task; return promise; }

  notice() { const { task, note } = this; if (!task) return null; note.kind = note.hint = task.kind; note.value = task.value; return note; }

  tick(h) {
    const { sys } = this; if (this.burst > 0) { this.burst -= h; if (this.lampOn?.alive) this.siren(this.lampOn, this.burst > 0); }
    if (this.lampOn && (this.lampOn !== sys.him.vehicle || !this.badge?.lamp)) this.lamp(false);
    if (!this.badge && !this.people.length && !this.helpers.length) return; const { him } = sys;
    const { task } = this; if (task) {
      const p = task.person; const d = hyp(p.x - him.x, p.z - him.z); task.away = d > task.reach || !task.held() ? task.away + h : 0; if (!p.alive || p.actor?.down || task.away > 0.5 || sys.player.state === 'down') task.done(false); else if (!task.away) { task.t += h; task.value = Math.min(1, task.t / task.seconds); if (task.t > task.bolt) { this.run(p); task.done(false); } else if (task.t >= task.seconds) task.done(true); }
    }
    for (let i = this.people.length - 1; i >= 0; i--) if (!this.one(this.people[i], h)) this.people.splice(i, 1);
    for (let i = this.helpers.length - 1; i >= 0; i--) if (!this.help(this.helpers[i], h)) this.helpers.splice(i, 1);
    if (sys.ticks % 30 === 0) this.round();
  }

  /** @returns {boolean} false: he is nobody to us any more */
  one(p, h) {
    const { sys } = this; const { him } = sys; p.t += h; if (p.state === 'gone') return false; const tell = (how, ok) => { const { done } = p; p.done = null; done?.({ ok, how, person: p }); };
    if (!p.alive) { p.state = 'gone'; tell('gone', false); return false; } const d = hyp(p.x - him.x, p.z - him.z);
    if (p.pull) {
      const state = p.pull.state === 'free' ? 'free' : p.pull.tick(h); if (p.pull.state === 'free') p.pull.read();
      if (state === 'gone') { p.state = 'gone'; tell('gone', false); return false; }
      if (p.state === 'coming' && state === 'stands') { p.state = 'stopped'; tell('stopped', true); } else if (p.state === 'coming' && state === 'runs') { p.state = 'ran'; tell('ran', false); sys.told('badge:run', { person: p }); }
      if (p.state === 'ran' && p.pull.still > 3.5 && d < 14) { p.pull.state = 'stands'; p.pull.driver.stop(); p.state = 'stopped'; p.cause ??= 'failToStop'; sys.told('badge:caught', { person: p }); }
      if (d > (p.state === 'free' ? 160 : 330) && sys.hidden(p.x, him.y, p.z)) { tell('gone', false); p.state = 'gone'; p.pull.driver.release(); if (p.vehicle.alive) p.vehicle.despawn(); return false; }
    } else if (p.state === 'coming') { if (p.t > p.answer.after || (p.answer.how === 'waits' && p.t > 3)) { if (p.answer.how === 'runs') { this.run(p); tell('ran', false); } else { p.state = 'stopped'; tell('stopped', true); } } } else if (p.state === 'ran') {
      if (d < 2.2 && him.speed > 2.5 || p.actor.down) { p.state = 'stopped'; p.actor.stop(); p.cause ??= 'failToStop'; sys.told('badge:caught', { person: p }); } else if (d > 120) { if (p.own) p.actor.release(); p.state = 'gone'; return false; }
    } else if (p.state === 'free') { if (p.t > 4) return false; } else if (p.state === 'held') this.keep(p, d);
    if (p.state === 'stopped' && (d > 70 || (p.t > 240 && d > 25))) { this.end(p); }                                             // forgotten at the kerb
    return true;
  }

  /** He whom he has arrested: beside him, on the back seat, before the station. */
  keep(p, d) {
    const { sys } = this; const { him } = sys; const { actor } = p; const v = him.vehicle; if (p.handed) { const c = this.helpers.find((q) => q.person === p); if (!c || p.t > 0 && actor.vehicle === c.unit.vehicle) { if (c) c.t = 1e3; p.state = 'gone'; this.book(p); } return; }
    if (p.wait > 0) { p.wait -= 1 / 60; return; }
    if (v && !actor.vehicle && d < 12 && him.speed < 1) { let seat = -1; for (let i = v.seats.length - 1; i > 0; i--) if (!v.seats[i].occupant) { seat = i; break; } if (seat > 0 && !p.riding) { p.riding = true; void actor.enterVehicle(v, seat).then(() => { p.riding = false; if (actor.alive && !actor.vehicle && p.state === 'held') void actor.follow(sys.player, { distance: 1.7 }); }); p.wait = 1; } } else if (!v && actor.vehicle && !p.riding) { p.riding = true; void actor.exitVehicle().then(() => { p.riding = false; if (actor.alive && p.state === 'held') void actor.follow(sys.player, { distance: 1.7 }); }); p.wait = 1; } else if (d > 45 && !actor.vehicle && !v) { p.state = 'gone'; if (p.own) actor.release(); sys.told('badge:lost', { person: p }); return; }
    if (p.t % 0.25 > 0.02) return; const a = sys.ctx.world.anchor('respawn.police'); if (a && him.speed < 1 && hyp(a.x - p.x, a.z - p.z) < BADGE.desk) this.book(p);
  }

  /** A patrol he has called: to him, somebody gets out, they wait a while, or drive off with whom they were given. */
  help(c, h) {
    const { sys } = this; const { unit } = c; const { him } = sys; c.t += h; if (!unit.fit) return false; const d = unit.d = hyp(him.x - unit.x, him.z - unit.z); const over = c.t > (c.near ? BADGE.seconds : BADGE.come) || !this.badge || sys.heat.level > 0;
    if (over) { if (c.officer?.alive) { c.officer.free = false; } unit.mode = 'leave'; unit.siren = false; unit.beacon = false; unit.since = 9; return false; }
    if (sys.ticks % 2) { unit.hold(); return true; }
    if (!c.near) { if (d < 15 && him.speed < 6 || (d < 26 && Math.abs(unit.v) < 0.5 && him.speed < 1 && c.t > 4)) { unit.stop(); if (Math.abs(unit.v) < 1) { c.near = true; c.t = 0; unit.siren = false; unit.beacon = true; sys.shoutBadge(unit, 'here'); sys.told('badge:help', { unit }); } } else { unit.dt = 2 * h; unit.road(him.x, him.z, d > 60 ? 95 : 45, { y: him.y }); } return true; }
    unit.stop(); if (!c.officer && !c.person) { c.officer = sys.getOut(unit); if (c.officer) c.officer.free = true; }
    const o = c.officer; if (o?.alive && !o.down) { const p = this.people.find((q) => q.state === 'stopped' || q.state === 'held'); const g = p ?? him; const l = hyp(g.x - o.x, g.z - o.z); if (l > 3.4 && l < 40 && !him.vehicle) o.go(g.x, g.z, 2.6, 2.6); else if (o.state === 'stand') { o.face = Math.atan2(g.x - o.x, o.z - g.z); o.watch(him); } }
    return true;
  }

  /** Twice a second: a colleague he passes says good evening; from the third eye on a plain car stays behind him. */
  round() {
    const { sys } = this; const { him } = sys; if (!this.badge?.trusted) return; const now = sys.ctx.time.now;
    if (now - this.said > 45 && !him.vehicle) for (const o of sys.officers) if (!o.down && hyp(o.x - him.x, o.z - him.z) < 5 && !(now - (this.greeted.get(o) ?? -999) < 400)) { this.greeted.set(o, now); this.said = now; o.watch(him); sys.shoutBadge(o, 'hello'); break; }
    const want = this.badge.eyes >= 3 && him.vehicle && him.speed > 5; const s = this.shadow; if (s && (!s.fit || this.badge.eyes < 3)) { if (s.fit) { s.mode = 'leave'; s.since = 9; } this.shadow = null; } else if (!s && want) { const u = sys.enter('detective', 80, 240); if (u) { u.mode = 'free'; this.shadow = u; } } else if (s) { const d = s.d = hyp(him.x - s.x, him.z - s.z); if (d > 38) { void s.driver.driveTo({ x: him.x, z: him.z }, { speed: Math.min(90, 30 + d * 0.5), lawful: d < 90 }); } else if (s.driver.order !== 'idle') s.stop(); if (d > 420) { this.shadow = null; s.mode = 'leave'; } }
  }

  dispose() { this.task?.done(false); for (const p of this.people) { p.done?.({ ok: false, how: 'gone', person: p }); p.done = null; } this.people.length = 0; this.helpers.length = 0; if (this.lampOn) this.sys.kit?.beacon(this.lampOn, false); this.lampOn = null; }
}

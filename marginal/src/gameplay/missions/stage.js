/**
 * Between a mission and the game: everything that `run.js` and the verbs ask for, done with the systems that exist. Peers are null-checked: `player vehicles physics` are needed, all others may be missing.
 */
import { VEHICLES } from '../../content/vehicles.js';
import { CAST } from '../../content/missions/cast.js';
import { headingOfQuat } from '../../player/util.js';
import { Actor } from './actors.js';
import { Guide } from './guide.js';
import { Hints } from './hints.js';
import { behind, clearNear, known, par, resolve, room, standings } from './spots.js';
import { Shot } from './shot.js';

const q = { x: 0, y: 0, z: 0, w: 1 }; const P = { x: 0, y: 0, z: 0 };
const BLACK = 0.5;                       // s until the picture is covered

export class Stage {
  constructor(ctx, { marks, screen, town = () => {} }) {
    this.ctx = ctx; this.marks = marks; this.screen = screen; this.town = town; this.mission = null; this.guide = new Guide(ctx, marks); this.teach = new Hints(ctx.input, (text, vars) => this.card(ctx.t(text, vars)), () => this.card(''));
    this.cars = new Map();               // key → { vehicle, wish, driver }
    this.people = new Map(); this.leaving = []; this.uses = new Set(); this.piles = new Set(); this.guards = new Set();
    this.shot = new Shot(ctx); this.timers = []; this._me = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vehicle: null, busy: false, crouching: false }; this.drop = null; this.held = null; this.fled = []; this.lines = null;
  }

  get s() { return this.ctx.systems; }

  /** The card of a control lesson: a line of the shell, for that is what `ui` shows as a note and also takes down again. */
  card(text) { const { shell } = this.ctx.game; if (shell?.line) (this.lesson ??= shell.line('missions.lesson')).set(text); else if (text) this.s.ui?.notify({ text, kind: 'info', seconds: 6 }); }

  // ---- the player -------------------------------------------------------------------------------

  me() { const { player } = this.s; const m = this._me; const p = player.position; m.x = p.x; m.y = p.y; m.z = p.z; m.heading = player.heading; m.speed = player.speed; m.vehicle = player.vehicle; m.busy = player.state === 'busy' || player.state === 'down'; m.crouching = Boolean(player.crouching); return m; }

  /** Put him somewhere at once (only `skip` does). */
  async put(at, key) { const v = key && this.vehicle(key); if (v?.alive && this.s.player.vehicle !== v) this.s.player.enter(v, { now: true }); else if (!key && this.s.player.vehicle) this.unseat(); await this.ctx.game.teleport(at.x, at.z, at.heading ?? 0, at.y); }
  seat(key) { const v = this.vehicle(key); if (v?.alive) this.s.player.enter(v, { now: true }); }
  unseat() { this.s.player.leave(); }
  heat() { return this.s.heat?.level ?? 0; }

  // ---- places -----------------------------------------------------------------------------------

  spot(def) { return resolve(this.ctx.world, def); }
  /** Is everything loaded that decides where exactly a place is? */
  known(p) { return known(this.ctx.world, p.x, p.z); }
  par(o) { return par(this.ctx.world, o); }
  /** Is nothing solid between two people? */
  sight(a, b) { const { physics } = this.s; const d = { x: b.x - a.x, y: (b.y ?? 0) - (a.y ?? 0) - 0.2, z: b.z - a.z }; const l = Math.hypot(d.x, d.y, d.z); return l < 0.5 || !physics.raycast({ x: a.x, y: (a.y ?? 0) + 1.6, z: a.z }, d, l - 0.3, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN | physics.GROUPS.VEHICLE); }
  solid(p) { return this.s.vehicles.solidAt(p.x, p.z); }
  /** Does the camera look that way? */
  seen(p, far = 260) { const { camera } = this.ctx; if (!camera) return false; const dx = p.x - camera.position.x; const dz = p.z - camera.position.z; const d = Math.hypot(dx, dz); if (d > far) return false; if (d < 8) return true; const e = camera.matrixWorld?.elements; if (!e) return true; const l = Math.hypot(e[8], e[10]) || 1; return (-e[8] * dx - e[10] * dz) / (d * l) > 0.45; }

  // ---- vehicles ---------------------------------------------------------------------------------

  /** The Vehicle, or null while it is not there yet. */
  vehicle(key) { return this.cars.get(key)?.vehicle ?? null; }
  headingOf(v) { const h = headingOfQuat(v.body.rotation(q)); return Number.isFinite(h) ? h : 0; }
  /** @param {object} [out] to be filled, for whoever asks at every step */
  whereis(key, out = {}) { const c = this.cars.get(key); if (!c) return null; const v = c.vehicle; if (v?.alive && v.body) { v.body.translation(out); out.top = v.spec.dims.height; return out; } return c.last ?? c.middle; }
  /** Behind its tail, where one loads. */
  back(key) { const v = this.vehicle(key); if (!v?.alive) return this.whereis(key); const p = v.body.translation(); const h = this.headingOf(v); const { length, wheelbase, overhangF } = v.spec.dims; const d = length - wheelbase / 2 - overhangF + 0.75; return { x: p.x - Math.sin(h) * d, y: p.y, z: p.z + Math.cos(h) * d, top: 1.7 }; }

  /** A vehicle to stand at a place, as soon as there is ground. One of the same key from before goes. */
  park(key, def, at) { const middle = this.spot(at); this.cars.set(key, { def, at, middle, vehicle: null, since: 0 }); this.replace(key); this.trying(key); }

  replace(key) {
    const { vehicles, player } = this.s;
    for (const v of [...vehicles.list]) if (v.missionKey === key && !this.cars.get(key)?.driver) { if (v === player.vehicle) player.leave(); v.despawn(); }
  }

  trying(key) {
    const c = this.cars.get(key); const { vehicles, traffic, physics } = this.s;
    if (!c || c.vehicle || !this.solid(c.middle)) return false;
    const dims = VEHICLES[c.def.type].dims; let pose = null;
    if (c.at?.kerb) {
      const list = standings(this.ctx.world, c.middle.x, c.middle.z, dims, c.at.reach ?? 50); const me = this.me();
      for (const p of list) if (Math.hypot(p.x - me.x, p.z - me.z) > 3.5 && this.free(p, dims) && p.fits()) { pose = p; break; }
      pose ??= list[0];
    }
    // Nobody's vehicle keeps the place: two in one would throw each other about.
    for (const v of [...vehicles.list]) if (v !== this.s.player.vehicle && v.owner !== 'missions' && v.owner !== 'traffic' && !v.police && v.body) { const p = v.body.translation(); const w = pose ?? c.middle; if (Math.hypot(p.x - w.x, p.z - w.z) < 4) v.despawn(); }
    pose ??= { ...c.middle };
    const y = physics.groundAt(pose.x, pose.z, (pose.y ?? this.ctx.world.heightAt(pose.x, pose.z)) + 1.5);
    traffic?.clearArea(pose.x, pose.z, 5);
    const v = vehicles.spawn(c.def.type, { x: pose.x, y: y + 0.02, z: pose.z, heading: pose.heading, color: c.def.color, plate: c.def.plate, seed: c.def.seed ?? 5, parked: true });
    v.free = true; v.owner = 'missions'; v.missionKey = key; physics.sync(); c.vehicle = v; c.last = { ...pose };
    return true;
  }

  /** Is there room for it now, by the colliders? */
  free(p, dims) {
    const { physics } = this.s; if (!this.solid(p)) return false; const { GROUPS, RAPIER } = physics;
    const floor = physics.groundAt(p.x, p.z, (p.y ?? 0) + 1.5); if (Math.abs(floor - p.y) > 0.6) return false;
    return !physics.shapeCast(new RAPIER.Cuboid(dims.width / 2 + 0.15, Math.max(dims.height / 2 - 0.25, 0.3), dims.length / 2 + 0.3), { x: p.x, y: floor + dims.height / 2 + 0.3, z: p.z }, physics.headingQuat(p.heading), { x: 0, y: 1, z: 0 }, 0.02, GROUPS.STATIC | GROUPS.PROP | GROUPS.CHARACTER | GROUPS.VEHICLE);
  }

  /** Somebody at a wheel under orders. */
  driver(key, def, { at }) {
    const { traffic } = this.s; if (!traffic?.spawnScripted) { this.cars.set(key, { def, at, middle: this.me(), vehicle: null }); return; }
    const taken = [...this.cars.values()].filter((c) => c.driver).map((c) => c.last);
    const p = at.behind ? behind(this.ctx.world, this.me(), at.behind, { seen: (o) => this.seen(o, 90), taken }) : at.kerb ? standings(this.ctx.world, this.spot(at).x, this.spot(at).z, VEHICLES[def.type].dims)[0] : this.spot(at);
    if (!p) return;
    traffic.clearArea(p.x, p.z, 9);
    const driver = traffic.spawnScripted(def.type, { x: p.x, y: p.y, z: p.z, heading: p.heading, color: def.color, plate: def.plate, seed: def.seed ?? 7 });
    driver.vehicle.missionKey = key;
    this.cars.set(key, { def, at, middle: p, last: { ...p }, vehicle: driver.vehicle, driver, arrived: false });
  }

  drive(key, to, o) {
    const c = this.cars.get(key); if (!c?.driver) return; c.arrived = false; const n = c.leg = (c.leg ?? 0) + 1;
    const go = () => { if (c.leg !== n || !c.driver.alive) return; c.driver.driveTo({ x: to.x, z: to.z }, o).then((ok) => { if (c.leg !== n) return; if (ok) c.arrived = true; else this.after(2, go); }); };
    go();
  }
  arrived(key) { return Boolean(this.cars.get(key)?.arrived); }
  halt(key) { const c = this.cars.get(key); if (c?.driver) { c.leg = -1; c.driver.stop(); } }

  /** After him: the first drives into him, the others stay at his tail. `k`: how fast, 1 as they can. */
  chase(keys, target, k) {
    const inCar = Boolean(target.body);
    for (let i = 0; i < keys.length; i++) {
      const c = this.cars.get(keys[i]); if (!c?.driver?.alive) continue; const speed = Math.round(((c.def.speed ?? 76) * k) / 4) * 4;
      if (c.speed === speed && c.rank === i && c.inCar === inCar && c.driver.order !== 'idle') continue; c.speed = speed; c.rank = i; c.inCar = inCar;
      if (inCar && !i) c.driver.ram(target, { speed }); else c.driver.follow(inCar ? target : this.s.player.position, { gap: inCar ? 7 : 4, speed });
    }
  }

  /** They give up: off they go, and are gone when nobody looks. */
  dismiss(key) { const c = this.cars.get(key); if (!c?.driver) return; this.cars.delete(key); const { vehicle, driver } = c; if (driver.alive) driver.flee(this.s.player.position, { speed: 60 }); this.fled.push({ vehicle, driver, t: 0 }); }

  // ---- people -----------------------------------------------------------------------------------

  /** Somebody of the cast at a place, or in a vehicle: `{ at, walk? }` or `{ in, seat }`. `walk`: who is there already goes there, straight on: for a few metres. */
  bring(key, a) {
    let who = this.people.get(key);
    for (const l of [...this.leaving]) if (l.a.key === key) { l.a.dispose(); this.leaving.splice(this.leaving.indexOf(l), 1); }
    if (a.in) {
      const v = this.vehicle(a.in);
      if (!v) { this.after(0.2, () => { if (this.people.get(key) === who) this.bring(key, a); }); return; }
      if (!who) { who = new Actor(this.ctx, key, { ...this.whereis(a.in), heading: 0 }); this.people.set(key, who); }
      who.sit(v, a.seat ?? 1); return;
    }
    const at = this.spot(a.at);
    if (a.walk && who && !who.vehicle && Math.hypot(who.x - at.x, who.z - at.z) < 30) { who.settled = true; who.home = { ...at }; who.walk(null, { speed: 1.9 }); return; }
    if (!who || Math.hypot(who.x - at.x, who.z - at.z) >= 1) { who?.dispose(); who = new Actor(this.ctx, key, at); this.people.set(key, who); }
    who.def = a.at; who.settled = this.known(at);
  }
  /** What stands at his place only the tile knows, and that may come after him: then his place is looked for again. In the dark or out of sight he is there at once, else he walks the few steps. */
  settle(a) {
    if (!this.known(a.home)) return; a.settled = true; if (a.vehicle) return;
    const at = this.spot(a.def); if (Math.hypot(at.x - a.home.x, at.z - a.home.z) < 0.05) return;
    const homely = Math.hypot(a.x - a.home.x, a.z - a.home.z) < 0.6; const returning = a.goal?.face !== undefined && a.goal?.face !== null;
    if (a.goal && !returning) a.home = { ...at }; else if (homely && (this.held || !this.seen(a, 90))) a.place(at); else { a.home = { ...at }; a.walk(null); }
  }
  actor(key) { return this.people.get(key) ?? this.me(); }
  /** To a point, or home again. */
  send(key, to) { const a = this.people.get(key); if (!a) return; if (to) a.walk(to, { stop: 0.7, speed: 1.9 }); else if (Math.hypot(a.x - a.home.x, a.z - a.home.z) > 0.6 || a.goal) a.walk(null); }
  /** Off the scene: he gets out, walks a few steps, and is gone when nobody looks. */
  away(key) { const a = this.people.get(key); if (!a) return; this.people.delete(key); if (a.vehicle) a.rise(); const p = { x: a.x - Math.cos(a.heading) * -9, z: a.z + Math.sin(a.heading) * 9 }; a.home = { ...p, heading: a.heading }; a.walk(p); this.leaving.push({ a, t: 0 }); }

  /** @param {{ route: object[], range: number, angle: number, speed?: number }} g */
  guard(g) {
    const pts = g.route.map((s) => this.spot(s)); const a = new Actor(this.ctx, g.who ?? 'guard', pts[0]); a.guard = true; let i = 0; const cone = this.marks?.cone(g.range, g.angle);
    const on = () => { i = (i + 1) % pts.length; a.home = { ...pts[i] }; if (pts.length > 1) this.after(g.pause ?? 2.5, () => { if (a.alive) a.walk(pts[i], { speed: g.speed ?? 1.2, run: on }); }); }; on();
    const w = { get x() { return a.x; }, get y() { return a.y; }, get z() { return a.z; }, get heading() { return a.heading; }, range: g.range, angle: g.angle, a, cone, remove: () => { this.guards.delete(w); a.dispose(); cone?.remove(); } };
    this.guards.add(w); return w;
  }

  // ---- things -----------------------------------------------------------------------------------

  pile(at, count, item) { const p = this.marks?.pile(at, count, item) ?? { at, set() {}, remove() {} }; const remove = p.remove.bind(p); p.remove = () => { this.piles.delete(p); remove(); }; this.piles.add(p); return p; }
  /** Something to use on foot. `o.position` is asked every time. @returns {() => void} */
  use(o, prompt, run, when = () => true) {
    const position = { get x() { return o.position?.x ?? 1e9; }, get y() { return o.position?.y; }, get z() { return o.position?.z ?? 1e9; } };
    const item = this.s.player.interactables.add({ position, radius: 1.9, prompt, onUse: run, priority: 2, enabled: when }); const off = () => { if (this.uses.delete(off)) item.remove(); }; this.uses.add(off); return off;
  }
  carry(on) { const { character } = this.s.player; this.drop?.(); this.drop = null; if (!character) return; if (on) { this.drop = this.marks?.carried(character); character.play('aim', { layer: 'upper', fade: 0.2 }); } else character.stop({ layer: 'upper', fade: 0.2 }); }

  // ---- words and pictures -----------------------------------------------------------------------

  words(key) { return this.ctx.t(key); }
  say(who, key, seconds) {
    const { ui } = this.s;
    if (!who) { if (ui) { if (this.spoken) ui.subtitle(null, null); } else this.lines?.talk.set(''); this.spoken = false; return; }
    this.spoken = true; const name = CAST[who].name;
    if (ui) ui.subtitle(name, key, seconds); else this.lines?.talk.set(`${name}: ${this.ctx.t(key)}`);
    this.people.get(who)?.speak(Math.max(seconds - 0.5, 1)); this.shot.speaker(who);
  }

  /** The controls away while they speak. `talk.next` goes on. @returns {() => void} */
  scene(withWhom, talk) {
    const release = this.s.player.lock('missions.scene'); const pop = this.screen?.hold(); const him = this.people.get(withWhom);
    this.teach.rest(); this.screen?.cue(() => { this.sound('ui.move'); talk.next(); }); if (him) this.shot.open(this.s.player, him, withWhom);
    return () => { this.screen?.cue(null); pop?.(); release(); this.shot.close(); };
  }
  choose(question, options) { const release = this.s.player.lock('missions.choice'); return this.screen.choose(question, options).then((id) => { release(); return id; }); }

  hints(ids) { this.teach.set(ids); }
  sound(name, at) { this.s.audio?.play?.(name, at && Number.isFinite(at.x) ? { x: at.x, y: (at.y ?? 0) + 0.5, z: at.z } : undefined); }

  // ---- black, hour and weather --------------------------------------------------------------------

  /** Cover the picture, or show it again. Time goes on under it; the player has no controls. @returns {Promise<void>} when it is black, and the words have stood for `seconds` */
  cover(on, caption, seconds = 0) {
    this.screen?.cover(on, caption);
    if (!on) { this.held?.(); this.held = null; return Promise.resolve(); }
    this.held ??= this.s.player.lock('missions.black');
    return new Promise((resolve) => { this.after(BLACK + (caption ? Math.max(seconds, 1.4) : seconds), resolve); });
  }

  clock() { return this.ctx.time.clock; }
  world({ time, weather, ...rest }) { this.town(rest); const { environment } = this.s; if (!environment) return; if (time !== undefined) { const now = this.ctx.time.clock; environment.setTime(time < now - 0.05 ? time + 24 : time); } if (weather) environment.setWeather(weather, { instant: true, hold: 5 }); }

  /** Everything where a checkpoint or a cut says: hour, weather, vehicles, the player. Behind the black. What cannot be loaded is tried three times: a phone loses its connection for a moment. */
  async arrange(p) {
    for (let n = 1; ; n++) {
      try { await this._arrange(p); return; } catch (error) {
        if (n === 3) throw error;
        console.warn('missions: once more, ' + (error?.stack ?? error)); await new Promise((ok) => { this.after(n * 0.8, ok); });
      }
    }
  }

  async _arrange(p) {
    const { player, traffic, peds } = this.s; const { world, game } = this.ctx;
    this.world(p);
    // Who was walking off is gone in the dark: the same person may be about to stand here.
    for (const l of this.leaving.splice(0)) l.a.dispose();
    const where = p.at ? this.spot(p.at) : this.spot(p.vehicles[p.in]);
    if (player.vehicle) player.leave();
    await this.load(where);
    let at = p.at ? this.spot(p.at) : where; if (p.at && p.at !== 'spawn.default' && !p.in && room(world, at.x, at.z, 0.6) < 0.4) at = { ...at, ...clearNear(world, at.x, at.z, { r: 0.6 }) };
    const ready = p.at === 'spawn.default' && Math.hypot(player.position.x - at.x, player.position.z - at.z) < 2 && player.health > 0;
    if (!ready) await player.respawn(at, { keepHealth: true });
    traffic?.clearArea(at.x, at.z, 14); peds?.clearArea?.(at.x, at.z, 8);
    for (const [key, s] of Object.entries(p.vehicles ?? {})) this.park(key, this.mission.vehicles[key], s);
    if (p.in) { const v = this.vehicle(p.in); if (v) player.enter(v, { now: true }); }
    for (const a of this.people.values()) if (!a.settled) this.settle(a);
  }
  /** The tile of a place and those whose things may reach into it. */
  async load({ x, z }) { const { world } = this.ctx; const got = new Set(); for (const [i, j] of [[0, 0], [-10, -10], [10, -10], [-10, 10], [10, 10]]) { const { ix, iz } = world.tileAt(x + i, z + j); const id = `${ix},${iz}`; if (got.has(id) || (i && !world.hasTile(ix, iz))) continue; got.add(id); await world.loadTile(ix, iz); } }

  // ---- every tick -----------------------------------------------------------------------------------

  after(seconds, run) { this.timers.push({ left: seconds, run }); }

  tick(h) {
    const { timers, leaving, fled } = this;
    for (let i = 0; i < timers.length;) { const t = timers[i]; if ((t.left -= h) > 0) { i++; continue; } timers.splice(i, 1); t.run(); if (this.timers !== timers) break; }
    const me = this.me();
    for (const key of this.cars.keys()) { const c = this.cars.get(key); if (!c.vehicle && !c.driver && c.def && (c.since += h) > 0.5) { c.since = 0; this.trying(key); } else if (c.vehicle?.alive && c.vehicle.body) { const l = c.last; c.vehicle.body.translation(l); l.top = c.vehicle.spec.dims.height; if (!c.driver && !c.vehicle.owner) c.vehicle.owner = 'missions'; } }
    for (const a of this.people.values()) { if (!a.settled) this.settle(a); a.tick(h, me); }
    for (const w of this.guards) { w.a.tick(h, me); w.cone?.set(w.a.x, w.a.y, w.a.z, w.a.heading); }
    for (let i = leaving.length - 1; i >= 0; i--) { const l = leaving[i]; l.a.tick(h, me); l.t += h; const d = Math.hypot(l.a.x - me.x, l.a.z - me.z); if (!l.a.alive || d > 90 || (l.t > 6 && d > 12 && !this.seen(l.a))) { l.a.dispose(); leaving.splice(i, 1); } }
    for (let i = fled.length - 1; i >= 0; i--) { const f = fled[i]; f.t += h; const p = f.vehicle.alive && f.vehicle.body?.translation(P); const d = p ? Math.hypot(p.x - me.x, p.z - me.z) : Infinity; if (!p || d > 200 || (d > 45 && !this.seen(p))) { if (f.vehicle.alive) f.vehicle.despawn(); fled.splice(i, 1); } }
  }

  /** Every frame, after the tick. */
  update(dt) { for (const a of this.people.values()) a.pose(); for (const l of this.leaving) l.a.pose(); for (const w of this.guards) w.a.pose(); this.marks?.update(dt); }

  /** The mission is over or begins again: people walk off, vehicles belong to nobody, except the one he drives. */
  clear({ hard = false } = {}) {
    this.timers = []; this.guide.clear(); this.carry(false);
    for (const u of [...this.uses]) u(); for (const p of [...this.piles]) p.remove(); for (const g of [...this.guards]) g.remove();
    for (const [key, c] of [...this.cars]) { if (c.driver) this.dismiss(key); else if (c.vehicle?.alive && c.vehicle.owner === 'missions') c.vehicle.owner = null; } this.cars.clear();
    for (const [key, a] of [...this.people]) if (hard) { a.dispose(); this.people.delete(key); } else this.away(key);
    if (hard) { for (const l of this.leaving.splice(0)) l.a.dispose(); }
    this.held?.(); this.held = null; this.screen?.cover(false); this.shot.close();
  }

  dispose() { this.clear({ hard: true }); for (const f of this.fled) if (f.vehicle.alive) f.vehicle.despawn(); this.fled = []; this.lesson?.remove(); this.lesson = null; }
}

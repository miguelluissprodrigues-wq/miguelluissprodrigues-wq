/** What happenings and favours ask of the rest of the game: people, vehicles, words, money, the way on the map. Peers are null-checked; `player peds vehicles` are needed. Whatever leaves goes out of sight or walks off among the others. */
import { Guide } from '../missions/guide.js';
import { Marks } from '../missions/marks.js';
import { Shot } from '../missions/shot.js';
import { Card } from './card.js';
import { Eye } from './eye.js';
import { headingTo, hyp, offset } from './places.js';
import { Things } from './things.js';
import { placeKey } from './words.js';

const P = { x: 0, y: 0, z: 0 };
const NEAR = 38;                         // m within which one reads what somebody says

export class Town {
  constructor(ctx) {
    this.ctx = ctx; this.eye = new Eye(ctx); this.things = new Things(ctx); this.card = new Card(ctx); this.leaving = []; this.log = []; this._me = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vehicle: null, foot: true, busy: false }; this.hung = new Set(); this.dark = new WeakMap(); this.guiding = false;
  }
  get s() { return this.ctx.systems; }
  get marks() { return (this._marks ??= new Marks(this.ctx)); }
  get guide() { return (this._guide ??= new Guide(this.ctx, this.marks)); }

  me() { const { player } = this.s; const m = this._me; const p = player.position; m.x = p.x; m.y = p.y; m.z = p.z; m.heading = player.heading; m.speed = player.speed; m.vehicle = player.vehicle; m.foot = !player.vehicle; m.busy = player.state === 'busy' || player.state === 'down' || player.state === 'swim'; return m; }
  far(p) { const m = this.s.player.position; return hyp(p.x - m.x, p.z - m.z); }
  ground(x, z, y) { const { physics, vehicles } = this.s; const h = y ?? this.ctx.world.heightAt(x, z); return vehicles?.solidAt(x, z) ? physics.groundAt(x, z, h + 1.6) : h; }
  note(what, id, p, size) { this.log.push({ t: Math.round(this.ctx.time.now * 10) / 10, what, id, d: Math.round(this.far(p)), seen: this.eye.sees(p.x, p.y ?? this.ctx.world.heightAt(p.x, p.z), p.z, size) }); if (this.log.length > 400) this.log.splice(0, 100); }

  placeName(anchor) { return this.ctx.t(placeKey(anchor)); }

  // ---- people --------------------------------------------------------------------------------------

  /** @param {[string, number?, object?]} look @param {{ x, z, y?, heading }} at @param {string} name key of what he is called @returns {object} an Actor of `peds` */
  person(look, at, name, id = name) {
    const [preset, seed = 1, outfit = null] = look; const a = this.s.peds.spawnScripted(preset, { x: at.x, z: at.z, heading: at.heading ?? 0, seed: seed + 9000, outfit, name });
    this.note('in', id, { ...at, y: a.ped.y }, 0.6); if (hyp(at.x - (this.ctx.camera?.position.x ?? 0), at.z - (this.ctx.camera?.position.z ?? 0)) > 100) a.character?.fadeIn?.(0.8); return a;
  }
  /** He goes his way among the others. */
  letGo(a) { if (!a?.alive) return; if (a.vehicle) { const wait = { tick: () => { if (!a.vehicle) { a.release(); return true; } if (!a.vehicle.alive) { a.dispose(); return true; } return false; } }; this.leaving.push(wait); return; } a.character.stop?.({ layer: 'upper' }); a.release(); }
  /** Two talk at each other, or somebody waits with his hands. */
  gesture(a, clip = 'talk') { if (a?.alive && !a.down) void a.character.play(clip, { layer: 'upper', fade: 0.3 }); }
  still(a) { if (a?.alive) a.character.stop?.({ layer: 'upper', fade: 0.3 }); }

  /** A question on the card, with both of them in the picture. @param {object|null} who an Actor @returns {Promise<string>} as `Card.ask` */
  async ask(who, o) {
    if (who && this.ctx.camera && this.ctx.game.setCameraOwner) { this.shot ??= new Shot(this.ctx); const p = who.position; this.raised = false; this.shot.open(this.s.player, { get x() { return p.x; }, get y() { return p.y; }, get z() { return p.z; }, get heading() { return who.heading; } }, 'him'); this.shot.speaker('him'); }
    const { card } = this; this.ctx.events.emit('speech', { kind: 'happening', speaker: o.name, key: o.text, vars: o.vars, body: who?.character ? who : null, card: true, talk: { get done() { return card.asked !== o; } } });
    try { return await this.card.ask(o); } finally { this.shot?.close(); }
  }
  /** The camera of a talk, after everybody has moved. The heads stand higher in the picture than in a scene of the story: the card lies under them. */
  film(dt) { const { shot } = this; if (!shot) return; shot.film(dt); if (shot.pose && !this.raised) { this.raised = true; shot.drop -= 0.34; } }

  // ---- vehicles --------------------------------------------------------------------------------------

  /** Is anybody else's vehicle there? */
  taken(x, z, r) { const { traffic, vehicles } = this.s; return Boolean(vehicles.nearest(x, z, r) || traffic?.carsNear(x, z, r).length); }
  /** A vehicle that stands. */
  stand(def, at, id) {
    const { vehicles, physics } = this.s; const v = vehicles.spawn(def.type, { x: at.x, y: this.ground(at.x, at.z, at.y) + 0.02, z: at.z, heading: at.heading, color: def.color, plate: def.plate, seed: def.seed ?? 5, parked: !def.loose });
    v.owner = 'activities'; if (def.free) v.free = true; physics.sync?.(); this.note('in', id, at, 2.4); return v;
  }
  /** Somebody at a wheel under orders of `traffic`. `def`: of the content, or a vehicle that is there. */
  driver(def, at, id) { const own = Boolean(def.body); const d = this.s.traffic.spawnScripted(own ? def : def.type, { x: at.x, y: at.y, z: at.z, heading: at.heading, color: def.color, plate: def.plate, seed: def.seed ?? 7, ...(own || !def.speed ? {} : { speed: def.speed }) }); if (!own) this.note('in', id, at, 2.4); return d; }
  pose(v) { if (!v?.alive || !v.body) return null; const t = v.body.translation(P); const f = v.forward; return { x: t.x, y: t.y, z: t.z, heading: headingTo(f.x, f.z) }; }
  /** A point in the frame of a vehicle, on the ground; ahead < 0 behind. */
  beside(v, right, ahead) { const p = this.pose(v); return p && { ...offset(p, right, ahead), y: p.y }; }
  tail(v) { const { length, wheelbase, overhangF } = v.spec.dims; return length - wheelbase / 2 - overhangF; }
  lamps(v, on = true) { if (v?.alive) v.setInput({ lights: on ? { hazard: true } : undefined }); }

  /** Out of sight for three looks one after the other, from edge to edge and beyond. */
  unseen(v, p) { const n = this.eye.sees(p.x, p.y, p.z, 2.4) || this.eye.sees(p.x, p.y, p.z, 3.2) ? 0 : (this.dark.get(v) ?? 0) + 1; this.dark.set(v, n); return n > 2; }

  /** It drives off to somewhere far, and is gone when nobody looks. `d`: a Driver, or null for one that stands and stays until then. */
  off(v, d = null) {
    if (!v?.alive || v === this.s.player.vehicle || v.owner === 'player') return; let t = 0; let next = 0; const { player } = this.s;
    if (!d && v.owner === 'activities' && !v.driver) { this.leaving.push({ tick: () => { if (!v.alive || v.owner === 'player' || v === player.vehicle) return true; const p = this.pose(v); const m = this.far(p); if (m > 60 && this.unseen(v, p)) { this.note('out', v.type, p, 2.4); v.despawn(); return true; } return false; } }); return; }
    const driver = d ?? this.driver(v, { ...this.pose(v) }); this.leaving.push({ tick: (h) => {
      if (!v.alive || v === player.vehicle || v.owner === 'player') return true; t += h; next -= h; const p = this.pose(v);
      if (next <= 0 && driver.alive && driver.order === 'idle') { next = 4; const { world } = this.ctx; const m = player.position; let best = null; for (const id of ['meet.station', 'meet.alcabideche_square', 'meet.drop_square', 'meet.deliver_juso', 'meet.sao_pedro_station', 'meet.guincho_dunes', 'meet.monte_view']) { const a = world.anchor(id); if (!a) continue; const l = hyp(a.x - m.x, a.z - m.z) + (id.length * t) % 700; if (hyp(a.x - p.x, a.z - p.z) > 400 && (!best || l < best.l)) best = { x: a.x, z: a.z, l }; } if (best) void driver.driveTo({ x: best.x, z: best.z }, { speed: 50 }); }
      const l = this.far(p); if (l < 70 || !this.unseen(v, p)) return false; this.note('out', v.type, p, 2.4); if (driver.alive) driver.release?.(); v.owner = null; v.despawn(); return true;
    } });
  }
  /** A thing that lies about until nobody looks. */
  litter(thing) { if (thing?.alive) this.leaving.push({ thing, tick: () => { if (!thing.alive) return true; if (this.far(thing) > 25 && !this.eye.sees(thing.x, thing.y, thing.z, 1)) { this.note('out', thing.kind, thing, 0.8); thing.remove(); return true; } return false; } }); }
  /** `open`: he sees it come, for he puts it down or somebody lets it fall. */
  put(kind, at, open = false) { const y = at.y ?? this.ground(at.x, at.z); const t = this.things.put(kind, { ...at, y }); if (!open) this.note('in', kind, t, 0.8); return t; }

  // ---- the player -------------------------------------------------------------------------------------

  /** In his arms. @returns {() => void} */
  carry(kind) {
    const { character } = this.s.player; if (!character) return () => {}; const small = !['fruit', 'fish', 'crate', 'box', 'parcel'].includes(kind);
    const off = small ? this.things.hang(character, kind, 'handL', [0, -0.42, 0]) : this.things.hang(character, kind, 'chest', [0, -0.12, -0.44]); if (!small) character.play('aim', { layer: 'upper', fade: 0.2 });
    const drop = () => { if (this.hung.delete(drop)) { off(); if (!small) character.stop({ layer: 'upper', fade: 0.2 }); } }; this.hung.add(drop); return drop;
  }
  /** Something to use. `at` is read every time. @returns {{ remove() }} */
  use(at, prompt, run, { r = 2.1, when = null, vehicle = false, facing = false, priority = 2 } = {}) { const position = { get x() { return at.x ?? 1e9; }, get y() { return at.y; }, get z() { return at.z ?? 1e9; } }; return this.s.player.interactables.add({ position, radius: r, height: 3, prompt, onUse: run, vehicle, facing, priority, enabled: when }); }

  // ---- words, money, map --------------------------------------------------------------------------------

  sound(name, at, o = {}) { this.s.audio?.play?.(name, at ? { x: at.x, y: (at.y ?? 0) + 1.2, z: at.z, ...o } : o); }
  /** Somebody speaks; read only by who is near enough to hear it. @param {string} name key @param {string} text key */
  say(who, name, text, seconds) {
    if (who && this.far(who.position ?? who) > NEAR) return false; const long = this.ctx.t(text).length; const s = seconds ?? Math.max(2.4, long / 15); this.s.ui?.subtitle(name, text, s); this.ctx.events.emit('speech', { kind: 'happening', speaker: name, key: text, seconds: s, body: who?.character ? who : null }); if (who?.ped && who.alive && !who.down) who.ped.gesticulate?.('talk', s); return true;
  }
  tell(text, kind = 'info', vars) { this.s.ui?.notify({ text, kind, vars }); }
  pay(sum, reason) { if (sum > 0) this.s.economy?.add(sum, reason); }
  spend(sum, reason, force = false) { const { economy } = this.s; return economy ? economy.spend(sum, { reason, force }) : false; }
  has(sum) { return this.s.economy ? this.s.economy.can(sum) : false; }
  /** A crime that somebody saw, or that people about may report. */
  crime(kind, at, seen) { this.ctx.events.emit('crime', { kind, severity: 1, x: at.x, z: at.z, witnessed: Boolean(seen), by: this.s.player }); }
  heat() { return this.s.heat?.level ?? 0; }

  /** The present goal: ring or arrow, the way, the tape. Not while the story shows its own. */
  goal(g, h) { if (this.s.missions?.current) { if (this.guiding) this.ungoal(); return; } if (!g) { this.ungoal(); return; } this.guiding = true; this.guide.set(g, this.me(), h); }
  ungoal() { if (!this.guiding) return; this.guiding = false; this._guide.clear(); this.marks.update(0); if (this.s.missions?.current) return; this.s.ui?.setRoute?.(null); }
  /** The card of the objective, while no mission has it. */
  objective(card) { if (this.s.missions?.current) { this.told = false; return; } if (card) { this.s.ui?.setObjective(card); this.told = true; } else if (this.told) { this.s.ui?.setObjective(null); this.told = false; } }

  /** Seconds that the streets take from one place to another, or null. */
  way(a, b) { const w = this.ctx.world.roads.route({ x: a.x, z: a.z }, { x: b.x, z: b.z }); return w ? { seconds: w.cost, metres: w.length } : null; }

  tick(h) { const { leaving } = this; for (let i = leaving.length - 1; i >= 0; i--) { const q = leaving[i]; q.wait = (q.wait ?? 0) - h; if (q.wait > 0) continue; q.wait = 0.25; if (q.tick(0.25)) leaving.splice(i, 1); } }
  update(dt) { if (this.things.shown) this.things.update(dt); if (this.guiding) this.marks.update(dt); }
  dispose() { this.shot?.close(); this.ungoal(); this.objective(null); for (const d of [...this.hung]) d(); this.card.dispose(); this.things.dispose(); this._marks?.dispose(); this.leaving = []; }
}

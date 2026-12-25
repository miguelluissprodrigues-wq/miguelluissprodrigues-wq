/** The acquaintances: who stands where at this hour, the talk, their favours, what they remember, what knowing them gives. */
import { ACQUAINTANCES } from '../../content/acquaintances.js';
import { DAILY, PERKS } from './perks.js';
import { hyp, offset } from './places.js';
import { Favour } from './verbs.js';

const COME = 135; const GO = 185;        // m from the player at which somebody is there, and no longer
const FRIEND = 2;                        // favours after which knowing him pays
const REST = 1.5;                        // h of the game between two favours of one person

/** Is it his hour? `h` = `[from, to)`, over midnight when from > to. */
export const during = (h, clock) => !h || (h[0] < h[1] ? clock >= h[0] && clock < h[1] : clock >= h[0] || clock < h[1]);
export const blank = () => ({ met: false, heard: false, trust: 0, done: [], fails: 0, hurt: 0, failed: false, next: 0, day: -1 });
/** The next favour he has, or null. */
export const nextFavour = (who, k) => who.favours.find((f) => !k.done.includes(f.id)) ?? null;

/**
 * What a talk is about: who he is to him, what he remembers. Pure.
 * @returns {{ kind: 'angry'|'alert'|'busy'|'favour'|'choice'|'perk'|'old', text: string, favour?: object, perk?: string }}
 */
export function topic(who, k, { heat = 0, busy = false, now = 0, day = 0 }) {
  if (k.hurt) return { kind: 'angry', text: 'activities.angry' }; const friend = k.done.length >= FRIEND; const perk = friend && !(DAILY.has(who.gives) && k.day === day) ? who.gives : null;
  if (heat > 0) return perk === 'hide' || (perk === 'spray' && heat < 3) ? { kind: 'perk', perk, text: `activities.who.${who.id}.again` } : { kind: 'alert', text: 'activities.alert' };
  if (busy) return { kind: 'busy', text: 'activities.busy' };
  const favour = now >= k.next ? nextFavour(who, k) : null; const text = !k.met ? `activities.who.${who.id}.hello` : k.failed && favour ? 'activities.failed' : `activities.who.${who.id}.again`;
  if (favour && perk) return { kind: 'choice', text, favour, perk }; if (favour) return { kind: 'favour', text, favour }; if (perk) return { kind: 'perk', text, perk }; return { kind: 'old', text: k.met ? 'activities.old' : text };
}

export class Locals {
  /** @param {object} town @param {{ rng, list?, free: () => boolean, started: (favour) => void, over: (favour) => void, news, race }} o `free`: nothing else is under way */
  constructor(town, o) { this.town = town; this.o = o; this.list = o.list ?? ACQUAINTANCES; this.byId = new Map(this.list.map((a) => [a.id, a])); this.known = new Map(); this.here = new Map(); this.homes = new Map(); this.garage = new Map(); this.shown = new Set(); this.wait = 0; this.talking = null; this.n = 0; }
  of(id) { let k = this.known.get(id); if (!k) { k = blank(); this.known.set(id, k); } return k; }
  /** Game hours since the first midnight. */
  get now() { const { time } = this.town.ctx; return (time.day ?? 0) * 24 + time.clock; }

  /** Where he stands, or null while the map there is not loaded. */
  home(a) {
    const h = this.homes.get(a.id); if (h) return h; const { town } = this; const at = town.ctx.world.anchor(a.at.anchor); if (!at) return null; const w = offset(at, a.at.right, a.at.ahead); if (!town.places.known(w.x, w.z) || !town.places.known(w.x + 15, w.z + 15) || !town.places.known(w.x - 15, w.z - 15)) return null;
    let p = null; for (const reach of [6, 16, 28]) { p = town.places.near(w.x, w.z, { reach, r: 0.7 }); if (p && town.places.reached(p.x, p.z)) break; } if (!p) { this.homes.set(a.id, { none: true }); return this.homes.get(a.id); }
    // He looks at whoever comes along the path.
    const e = town.ctx.world.paths?.nearestEdge(p.x, p.z, { maxDist: 25 }); let heading = at.heading; if (e) { const q = town.ctx.world.paths.pointAlong(e.edge, e.s); const d = hyp(q[0] - p.x, q[1] - p.z); heading = d > 1 ? Math.atan2(q[0] - p.x, -(q[1] - p.z)) : q[2]; }
    const home = { x: p.x, z: p.z, y: town.ctx.world.heightAt(p.x, p.z), heading }; this.homes.set(a.id, home); return home;
  }
  anchor(a) { return this.town.ctx.world.anchor(a.at.anchor); }

  tick(h, tier) {
    for (const [, l] of this.here) this.look(l, h); if ((this.wait -= h) > 0) return; this.wait = 0.4; const { town } = this; const { ctx } = town; const near = [];
    for (const a of this.list) { const at = this.anchor(a); if (at && town.far(at) < COME + 25 && during(a.hours, ctx.time.clock)) near.push([town.far(at), a]); } near.sort((p, q) => p[0] - q[0]); const wanted = new Set(near.slice(0, tier.locals).map((q) => q[1].id));
    for (const [id, l] of [...this.here]) { const { actor } = l; if (!actor.alive || actor.ped.stays) { this.drop(id); continue; } if (l.held || this.talking === id) continue; const p = actor.position; const d = town.far(p); if ((d > GO || (!wanted.has(id) && d > 40)) && !town.eye.sees(p.x, p.y, p.z, 0.7)) { town.note('out', id, p, 0.6); actor.dispose(); this.drop(id, false); } }
    for (const id of wanted) {
      if (this.here.has(id)) continue; const a = this.byId.get(id); const home = this.home(a); if (!home || home.none || town.far(home) > COME || (this.away?.get(id) ?? 0) > ctx.time.now) continue; if (town.far(home) > 14 && !town.eye.sees(home.x, home.y, home.z, 0.7)) this.come(a, home);
    }
    this.markers();
  }
  come(a, home) {
    const { town } = this; const actor = town.person(a.look, home, `activities.who.${a.id}.name`, a.id); home.y = actor.position.y; const l = { a, actor, home, t: 0, held: false }; this.here.set(a.id, l); l.position = actor.position;
    l.item = town.use(actor.position, { key: 'activities.talk', vars: { name: a.name } }, () => { void this.talk(a.id); }, { r: 2.7, when: () => !this.talking && !l.held && !actor.down && !actor.vehicle });
  }
  drop(id, free = true) { const l = this.here.get(id); if (!l) return; l.item.remove(); this.here.delete(id); if (free && l.actor.alive) this.town.letGo(l.actor); }

  /** What he does while he stands there. */
  look(l, h) {
    const { actor, home } = l; l.t -= h; if (l.t > 0 || l.held || !actor.alive || actor.down || this.talking === l.a.id) return; l.t = 0.7 + (l.a.id.length % 4) * 0.2; const p = actor.position; const d = this.town.far(p); const m = this.town.me();
    if (hyp(p.x - home.x, p.z - home.z) > 1.2) { if (!l.goes) { l.goes = true; void actor.walkTo(home).then(() => { l.goes = false; if (actor.alive && !l.held) void actor.face(home.heading); }); } return; }
    if (d < 7) { actor.ped.glance?.(m.x, m.y + 1.6, m.z, 1.5); if (!l.waved && d < 6 && this.of(l.a.id).met && !this.of(l.a.id).hurt) { l.waved = true; this.town.gesture(actor, 'wave'); } } else if (d > 30) l.waved = false;
  }

  markers() { const { ui } = this.town.s; for (const id of this.shown) { const a = this.byId.get(id); const p = this.here.get(id)?.actor.position ?? this.anchor(a); if (p) ui?.setMarker('who.' + id, { kind: 'activity', x: p.x, z: p.z, tape: false }); } }
  show(id, on) { if (on) this.shown.add(id); else if (this.shown.delete(id)) this.town.s.ui?.setMarker('who.' + id, null); this.markers(); }

  /** A good end of a happening makes somebody known by name and place. */
  hear(id) { const k = this.of(id); const a = this.byId.get(id); if (!a || k.met || k.heard) return; k.heard = true; const { ctx } = this.town; this.town.tell('activities.heard', 'info', { name: a.name, role: ctx.t(`activities.who.${id}.role`), place: this.town.placeName(a.at.anchor) }); this.show(id, true); }

  meet(id) { const k = this.of(id); if (k.met) return; k.met = true; const { town } = this; town.ctx.events.emit('acquaintance:met', { id }); town.tell('activities.met', 'info', { name: this.byId.get(id).name }); }

  /** The talk with somebody who stands there. */
  async talk(id) {
    const l = this.here.get(id); if (!l || this.talking) return; const { town } = this; const { a, actor } = l; const k = this.of(id); this.talking = id; const name = `activities.who.${id}.name`; const role = `activities.who.${id}.role`; const ask = (o) => { town.gesture(actor, 'talk'); return town.ask(actor, { name, role, ...o }); };
    try {
      if (l.goes) actor.stop(); void actor.face(town.me()); const q = topic(a, k, { heat: town.heat(), busy: !this.o.free(), now: this.now, day: town.ctx.time.day ?? 0 }); const first = !k.met; const close = [{ id: 'bye', text: 'activities.bye' }];
      if (q.kind === 'angry') { const r = await ask({ text: q.text, answers: [{ id: 'sorry', text: 'activities.sorry' }, close[0]] }); if (r === 'sorry') { if (town.spend(20, 'gift')) { k.hurt = 0; town.say(actor, name, 'activities.forgiven'); } else town.say(actor, name, 'activities.poor'); } return; }
      if (q.kind === 'alert' || q.kind === 'busy') { if (q.kind === 'busy' && first) { await ask({ text: `activities.who.${id}.hello`, answers: close }); this.meet(id); } else await ask({ text: q.text, answers: close }); return; }
      if (first) this.meet(id); let { kind } = q;
      if (kind === 'choice') { const r = await ask({ text: q.text, answers: [{ id: 'perk', text: 'activities.' + this.perkText(id, q.perk) }, { id: 'favour', text: 'activities.need' }] }); if (r === 'gone') return; kind = r === 'perk' ? 'use' : 'favour'; q.text = null; }
      if (kind === 'perk') { const r = await ask({ text: q.text, answers: [{ id: 'perk', text: 'activities.' + this.perkText(id, q.perk) }, close[0]] }); if (r !== 'perk') return; kind = 'use'; }
      if (kind === 'use') { this.perk(id, q.perk, actor); return; }
      if (kind === 'favour') { const more = `activities.who.${id}.f.${q.favour.id}.ask`; const r = await ask({ text: q.text ?? more, ...(q.text ? { more } : {}), answers: [{ id: 'yes', text: 'activities.yes' }, { id: 'later', text: 'activities.later' }] }); if (r === 'yes' && this.o.free()) this.begin(id, q.favour.id); return; }
      await ask({ text: q.text, answers: close });
    } finally { this.talking = null; town.still(actor); l.t = 4; }
  }
  perkText(id, perk) { return 'perk.' + (perk === 'garage' && this.garage.has(id) ? 'back' : perk); }
  /** @returns {boolean} whether it was given */
  perk(id, perk, actor) { const { town } = this; const k = this.of(id); const [said, ok, vars] = PERKS[perk]({ town, actor, id, garage: this.garage, news: this.o.news, race: this.o.race }); if (ok) k.day = town.ctx.time.day ?? 0; town.tell('activities.got.' + said, ok ? 'info' : 'warning', vars); return ok; }

  /** @returns {Favour} */
  begin(id, favour) {
    const a = this.byId.get(id); const f = a?.favours.find((q) => q.id === favour); if (!f) throw new RangeError(`no favour ${id}.${favour}`); const { town } = this; const l = this.here.get(id) ?? null; if (f.do === 'drive' && !l) return null; const at = this.anchor(a); const home = l?.home ?? (() => { const h = this.home(a); return h && !h.none ? h : { x: at.x, y: at.y, z: at.z, heading: at.heading }; })();
    if (l && f.do === 'drive') l.held = true; const q = new Favour(town, a, f, { actor: l?.actor ?? null, home, rng: town.ctx.rng.stream('activities', id, favour, this.n++), over: (g) => this.finish(g) }); this.o.started(q); return q;
  }
  /** The end of a favour, and what he remembers of it. */
  finish(q) {
    const { town } = this; const { id } = q.who; const k = this.of(id); const l = this.here.get(id); const good = q.outcome === 'done'; k.next = this.now + (good ? REST : 0.3); k.failed = !good && q.outcome !== 'mission';
    if (l?.held) { l.held = false; if (good || q.f.do === 'drive') { this.away ??= new Map(); this.away.set(id, town.ctx.time.now + 240); town.gesture(l.actor, 'wave'); this.drop(id); } }
    if (good) {
      const before = k.done.length; k.done.push(q.f.id); k.trust++; town.pay(q.f.pay, 'favour'); const text = `activities.who.${id}.f.${q.f.id}.thanks`; town.s.ui?.subtitle(`activities.who.${id}.name`, text, Math.max(2.6, town.ctx.t(text).length / 15)); town.ctx.events.emit('speech', { kind: 'happening', speaker: `activities.who.${id}.name`, key: text, seconds: Math.max(2.6, town.ctx.t(text).length / 15), body: l?.actor ?? null }); town.sound('ui.confirm');
      if (before < FRIEND && k.done.length >= FRIEND) { town.tell('activities.grows', 'mission', { name: q.who.name }); town.tell('activities.gives.' + q.who.gives, 'info'); }
    } else { if (q.outcome === 'hurt') k.hurt++; else if (q.outcome !== 'mission') k.fails++; town.tell('activities.end.' + q.outcome, 'warning'); }
    town.ctx.events.emit('acquaintance:favour', { id, favour: q.f.id, outcome: q.outcome }); this.o.over(q);
  }
  /** Somebody was knocked down or hit: he will remember who it was. */
  hurt(ped, mine) { for (const [id, l] of this.here) if (l.actor.ped === ped) { if (mine) { const k = this.of(id); k.hurt = Math.min(k.hurt + 1, 3); k.met = true; this.town.card.close(); } return true; } return false; }

  serialize() { const known = {}; for (const [id, k] of this.known) if (k.met || k.heard || k.hurt) known[id] = { ...k, done: [...k.done], next: Math.round(k.next * 100) / 100 }; return { known, garage: Object.fromEntries(this.garage), shown: [...this.shown] }; }
  deserialize(d = {}) {
    for (const id of [...this.shown]) this.show(id, false); this.known.clear(); this.garage.clear(); this.away = null; const count = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
    for (const [id, k] of Object.entries(d.known ?? {})) { const a = this.byId.get(id); if (!a || typeof k !== 'object' || !k) continue; const done = (Array.isArray(k.done) ? k.done : []).filter((f, i, all) => a.favours.some((q) => q.id === f) && all.indexOf(f) === i); this.known.set(id, { met: Boolean(k.met), heard: Boolean(k.heard), trust: count(k.trust), done, fails: count(k.fails), hurt: count(k.hurt), failed: Boolean(k.failed), next: count(k.next), day: Number.isFinite(k.day) ? k.day : -1 }); }
    for (const [id, v] of Object.entries(d.garage ?? {})) if (this.byId.has(id) && v && typeof v.type === 'string') this.garage.set(id, { type: v.type, color: v.color, plate: v.plate, health: Number.isFinite(v.health) ? v.health : 1 }); for (const id of Array.isArray(d.shown) ? d.shown : []) if (this.byId.has(id)) this.shown.add(id);
  }
  clear() { for (const [, l] of [...this.here]) { l.item.remove(); if (l.actor.alive) l.actor.dispose(); } this.here.clear(); this.talking = null; }
  dispose() { this.clear(); for (const id of [...this.shown]) this.town.s.ui?.setMarker('who.' + id, null); }
}

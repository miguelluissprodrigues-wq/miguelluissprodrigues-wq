/** One happening under way: who and what takes part, its steps, its end. How it goes is in `kinds/`; the general ends (nobody came, he left, alert, a mission, hospital, somebody hurt) are here. */
import { KINDS } from './kinds/index.js';
import { hyp } from './places.js';

const FAREWELL = 1.5;                    // s until those who were in it walk off

export class Scene {
  /** @param {object} town @param {object} def of `src/content/happenings.js` @param {object} plan of `places.find` @param {{ rng: object, over: (scene) => void, forced?: boolean }} o `forced`: begun by a mission or a test */
  constructor(town, def, plan, { rng, over, forced = false }) {
    Object.assign(this, { town, def, plan, rng, over, forced, id: def.id, place: plan.place, t: 0, joined: false, outcome: null, people: {}, cars: {}, drivers: {}, things: [], uses: new Set(), timers: [], offs: [], card: null });
    for (const [role, at] of Object.entries(plan.cars)) { const c = def.cars[role]; if (c.drive) { const d = this.drivers[role] = town.driver(c, at, `${def.id}.${role}`); this.cars[role] = d.vehicle; } else this.cars[role] = town.stand(c, at, `${def.id}.${role}`); }
    for (const [role, at] of Object.entries(plan.people)) { const p = def.people[role]; const v = at.in && this.cars[at.in]; const spot = v ? { ...town.pose(v) } : at; const a = this.people[role] = town.person(p.look, spot, this.name(role), `${def.id}.${role}`); if (v) { a.sitIn(v, p.seat ?? 0); v.parked = false; } }
    try { this.play = KINDS[def.id](this, def); } catch (error) { this.play = {}; this.drop(); throw error; }
  }
  name(role) { const p = this.def.people[role]; return p?.name ? `activities.h.${this.id}.name.${role}` : this.def.voice && !p ? `activities.h.${this.id}.voice` : 'activities.someone'; }
  key(k) { return `activities.h.${this.id}.${k}`; }
  /** One of the people says a line of the content; without people the voice. */
  say(role, line, seconds) { return this.town.say(this.people[role] ?? this.town.pose(this.cars[role]) ?? null, this.name(role), this.key('say.' + line), seconds); }
  /** The objective. */
  aim(line, vars, more) { const same = this.card && this.card.text === this.key('do.' + line); this.card = { title: this.key('title'), text: this.key('do.' + line), ...(vars ? { vars: same && JSON.stringify(this.card.vars) === JSON.stringify(vars) ? this.card.vars : vars } : {}), ...more }; }
  use(at, key, run, o) { const item = this.town.use(at, this.key('use.' + key), run, o); const off = { remove: () => { if (this.uses.delete(off)) item.remove(); } }; this.uses.add(off); return off; }
  put(kind, at, open) { const t = this.town.put(kind, at, open); this.things.push(t); return t; }
  after(seconds, run) { this.timers.push({ left: seconds, run }); }
  join() { if (this.joined || this.outcome) return; this.joined = true; this.town.ctx.events.emit('activity:join', { id: this.id }); }
  /** The question of the content on the card. @returns {Promise<boolean|null>} null: broken off */
  async ask(role) { const answer = await this.town.ask(this.people[role] ?? null, { name: this.name(role), text: this.key('ask'), answers: [{ id: 'yes', text: this.key('yes') }, { id: 'no', text: this.key('no') }] }); return this.outcome || answer === 'gone' ? null : answer === 'yes'; }
  /** m from the player to the middle of it. */
  get middle() { return this.play?.middle?.() ?? this.place; }

  tick(h) {
    if (this.outcome) return; this.t += h; const { town, def } = this;
    for (let i = 0; i < this.timers.length;) { const q = this.timers[i]; if ((q.left -= h) > 0) { i++; continue; } this.timers.splice(i, 1); q.run(); if (this.outcome) return; }
    const me = town.me(); const m = this.middle; const d = hyp(m.x - me.x, m.z - me.z); this.d = d;
    if (d > (this.play.leave ?? def.leave)) { this.end('left'); return; }
    if (!this.joined && this.t > def.wait) { this.end(def.ends.off ? 'off' : def.ends.past ? 'past' : def.ends.away ? 'away' : 'dud'); return; }
    this.play.tick(h, me, d);
  }
  goal() { return this.outcome ? null : this.play.goal?.() ?? null; }

  /** Somebody of it was hurt or knocked down. `by`: the player or his vehicle, or somebody else. */
  hurt(ped, by) {
    if (this.outcome) return; const role = Object.keys(this.people).find((k) => this.people[k].ped === ped); if (!role) return; const { player } = this.town.s; const mine = by === player || (by && by === player.vehicle);
    if (this.play.hurt?.(role, mine)) return; if (mine) this.end('hurt'); else if (ped.stays) this.end('left');
  }
  impact(vehicle, dv, other) { if (!this.outcome) this.play.impact?.(vehicle, dv, other); }

  /** @param {string} outcome a name of `ends` in the content, or `left alert mission down hurt` @param {{ pay?: number, good?: boolean }} [o] */
  end(outcome, { pay = 0, good = false } = {}) {
    if (this.outcome) return; this.outcome = outcome; this.good = good; this.paid = pay; const { town } = this; town.card.close(); for (const u of [...this.uses]) u.remove(); this.timers = []; this.card = null;
    const text = this.def.ends[outcome] ? this.key('ends.' + outcome) : `activities.end.${outcome}`; if (pay) town.pay(pay, 'activity'); if (this.joined || (this.d < 60 && this.def.ends[outcome])) town.tell(text, good ? 'mission' : outcome === 'hurt' || outcome === 'alert' ? 'warning' : 'info');
    this.play.end?.(outcome); this.over(this);
  }
  /** After its end: who was in it goes away. */
  *leaving() {
    const { town } = this; let t = 0; while (t < (this.outcome === 'hurt' || this.outcome === 'alert' ? 0.1 : FAREWELL)) t += yield;
    for (const a of Object.values(this.people)) { if (a.kept) continue; town.still(a); town.letGo(a); if ((this.outcome === 'hurt' || this.outcome === 'alert') && !a.vehicle && a.alive && !a.down) a.ped.startFlee?.(town.me(), 6); }
    for (const [role, v] of Object.entries(this.cars)) { const d = this.drivers[role]; if (this.play.keeps?.(role)) continue; town.off(v, d ?? null); if (d?.alive) d.order === 'idle' || d.stop(); }
    for (const q of this.things) town.litter(q); for (const f of this.offs) f();
  }
  /** Everything away at once: the systems are built anew, or another save is opened. */
  drop() { this.outcome ??= 'gone'; for (const u of [...this.uses]) u.remove(); this.play.end?.('gone'); for (const a of Object.values(this.people)) a.dispose(); for (const v of Object.values(this.cars)) if (v.alive && v !== this.town.s.player?.vehicle) v.despawn(); for (const t of this.things) t.remove(); for (const f of this.offs) f(); }
}

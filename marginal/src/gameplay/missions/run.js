/**
 * One mission under way: its steps in order, what runs beside them, checkpoints, the end. Three-free: everything outside goes through `stage`.
 * The shape of a mission: docs/systems/missions.md.
 */
import { CLAUSES } from './clauses.js';
import { Talk } from './talk.js';
import { VERBS } from './verbs.js';

/** The steps in the order they are gone through up to `id` (not included), without the turns of a choice. */
export function pathTo(mission, id) {
  const byId = new Map(mission.steps.map((s, i) => [s.id, i]));
  if (!byId.has(id)) throw new RangeError(`${mission.id} has no step ${id}`);
  const seen = new Set();
  const walk = (i, path) => {
    if (mission.steps[i]?.id === id) return path;
    if (i >= mission.steps.length || seen.has(i)) return null;
    seen.add(i);
    for (const n of nextOf(mission, i)) { const found = walk(n, [...path, mission.steps[i]]); if (found) return found; }
    return null;
  };
  const path = walk(0, []);
  if (!path) throw new RangeError(`${mission.id}: no way to step ${id}`);
  return path;
}

/** Indices of the steps that may follow step `i`; past the last one: `steps.length`, the end. */
export function nextOf(mission, i) {
  const s = mission.steps[i];
  const at = (id) => { if (id === 'end') return mission.steps.length; const n = mission.steps.findIndex((q) => q.id === id); return n < 0 ? NaN : n; };
  const plain = s.next ? at(s.next) : i + 1;
  if (s.else) return [plain, at(s.else)];
  if (s.do !== 'choice') return [plain];
  return [...new Set(s.options.map((o) => (o.then ? at(o.then) : plain)))];
}

/** What is there when a step begins, from the content alone: people, things and what runs beside. */
export function stateAt(mission, id) {
  const actors = {}; const clauses = {}; const things = {};
  for (const s of pathTo(mission, id)) {
    Object.assign(actors, s.actors); Object.assign(things, s.things);
    for (const k of s.gone ?? []) { delete actors[k]; delete things[k]; }
    Object.assign(clauses, s.begin);
    for (const k of s.end ?? []) delete clauses[k];
  }
  return { actors, clauses, things };
}

/** The last step at or before `id` that has a checkpoint: where one starts again. */
export function checkpointFor(mission, id) {
  const path = [...pathTo(mission, id), mission.steps.find((s) => s.id === id)];
  for (let i = path.length - 1; i >= 0; i--) if (path[i].checkpoint) return path[i].id;
  return mission.steps[0].id;
}

export class Run {
  /** @param {object} mission @param {object} stage @param {{ emit?: (type: string, o: object) => void, answer?: (flag: string) => string|undefined }} [o] `answer`: what he chose in the missions before, `'<mission>.<flag>'` */
  constructor(mission, stage, { emit = () => {}, answer = () => undefined } = {}) {
    Object.assign(this, { mission, stage, emit });
    this.answer = (flag) => { const [id, name] = flag.split('.'); return (id === mission.id ? this.flags[name] : undefined) ?? answer(flag); };
    this.state = 'idle';                   // idle → wait (black, loading) → play → failed | passed | left
    this.index = -1; this.verb = null; this.step = null; this.reason = null;
    this.clauses = new Map();
    this.talk = null;
    this.seconds = 0; this.notes = {}; this.flags = {};
    this.kept = null;                      // the last checkpoint: `{ step, bag }`
    this.turn = 0;                         // grows with every start: what an earlier one has left behind does nothing
    this._vars = { key: '', vars: undefined };
  }

  get over() { return this.state === 'failed' || this.state === 'passed' || this.state === 'left'; }

  /**
   * Begin, or begin again at a checkpoint. Behind a covered picture when the step says where he stands.
   * @param {string} [id] a step; it starts at the checkpoint at or before it @param {object} [bag] what that checkpoint kept @param {{ exact?: boolean }} [o] `exact`: this very step (debugging)
   */
  async start(id = this.mission.steps[0].id, bag = null, { exact = false } = {}) {
    const at = exact ? id : checkpointFor(this.mission, id);
    const turn = ++this.turn;
    this.clean();
    this.state = 'wait'; this.reason = null;
    // From here on a save goes on where this start leads to, also while the place is still loading.
    this.kept = { step: checkpointFor(this.mission, id), bag };
    const { actors, clauses, things } = stateAt(this.mission, at);
    const step = this.mission.steps.find((s) => s.id === at);
    const put = step.checkpoint || (exact ? this.mission.steps.find((s) => s.id === checkpointFor(this.mission, id)).checkpoint : null);
    this.seconds = bag?.seconds ?? 0; this.notes = { ...bag?.notes }; this.flags = { ...bag?.flags };
    if (put) {
      await this.stage.cover(true, step.caption);
      if (turn !== this.turn) return;
      await this.stage.arrange({ ...this.dated(put), ...(bag?.clock !== undefined ? { time: bag.clock } : {}) });
      if (turn !== this.turn) return;
    }
    for (const [key, a] of Object.entries(actors)) this.stage.bring(key, a);
    for (const [key, at0] of Object.entries(things)) this.stage.thing(key, at0.at ?? at0);
    for (const [name, c] of Object.entries(clauses)) { this.begin(name, c); if (bag?.clauses?.[name]) this.clauses.get(name).restore(bag.clauses[name], at); }
    if (put) this.stage.cover(false);
    this.state = 'play';
    this.enter(this.mission.steps.indexOf(step), true);
  }

  /** The day of the saga on which a step stands: its own, or the mission's. */
  dated(put) { const date = put.date ?? this.mission.date; return date ? { ...put, date } : put; }

  begin(name, c) { this.clauses.set(name, CLAUSES[c.do].create(c, this)); }

  enter(i, fresh = false) {
    if (i >= this.mission.steps.length) { this.pass(); return; }
    const s = this.mission.steps[i]; const { stage } = this;
    this.index = i; this.step = s;
    if (!fresh && s.world) stage.world(s.world);
    if (s.vehicles) for (const [key, at] of Object.entries(s.vehicles)) if (!fresh || !s.checkpoint?.vehicles?.[key]) stage.park(key, this.mission.vehicles[key], at);
    for (const [key, d] of Object.entries(s.drivers ?? {})) stage.driver(key, this.mission.vehicles[key], d);
    for (const [key, a] of Object.entries(s.actors ?? {})) stage.bring(key, a);
    for (const key of s.gone ?? []) stage.away(key);
    for (const [key, t] of Object.entries(s.things ?? {})) stage.thing(key, t.at ?? t, t.after);
    Object.assign(this.flags, s.flags); if (s.stage) stage.show(s.stage);
    for (const name of s.end ?? []) { const c = this.clauses.get(name); if (c) { if (c.left !== undefined) this.notes[name] = c.left; this.clauses.delete(name); } }
    for (const [name, c] of Object.entries(s.begin ?? {})) this.begin(name, c);
    if (s.checkpoint) {
      this.kept = { step: s.id, bag: this.bag() };
      this.emit('mission:checkpoint', { id: this.mission.id, step: s.id });
    }
    this.verb = VERBS[s.do].create(s, this);
    if (s.say) this.say(s.say);
    stage.hints(s.hints ?? []);
    this.emit('mission:step', { id: this.mission.id, step: s.id });
  }

  /** What a checkpoint keeps, plain JSON. */
  bag() {
    const clauses = {};
    for (const [name, c] of this.clauses) clauses[name] = c.keep();
    return { clauses, seconds: Math.round(this.seconds), clock: this.stage.clock(), notes: { ...this.notes }, flags: { ...this.flags } };
  }

  /** Once a tick. */
  tick(h) {
    if (this.state !== 'play') return;
    this.seconds += h;
    this.talk?.tick(h);
    if (this.talk?.done) this.talk = null;
    for (const c of this.clauses.values()) { c.tick(h); if (this.over) return; }
    // The vehicle that the present step names: its loss ends the mission.
    const key = this.step?.vehicle; const v = key && this.stage.vehicle(key);
    if (v && (!v.alive || v.state.wrecked || v.state.stalled)) { this.fail('missions.fail.wrecked', this.names(key)); return; }
    const done = this.verb.tick(h);
    if (this.over) return;
    if (done) this.advance();
  }

  advance() {
    if (!this.verb || this.over) return;
    this.verb.end?.(); this.verb = null;
    const go = this._then; this._then = null;
    const s = this.step;
    const i = go ? (go === 'end' ? this.mission.steps.length : this.mission.steps.findIndex((q) => q.id === go)) : nextOf(this.mission, this.index)[0];
    // The last words are heard before the postcard comes.
    if (i >= this.mission.steps.length && s.say && this.talk && !this.talk.done) { this.verb = VERBS.wait.create({ seconds: Infinity }); this.verb.tick = () => !this.talk; this._then = 'end'; return; }
    this.enter(i);
  }

  /** Do the present step as if the player had. */
  skip() { if (this.state !== 'play') return; this.verb?.skip?.(); this.talk?.stop(); this.advance(); }

  impact(vehicle, dv, other) { if (this.state !== 'play') return; for (const c of [...this.clauses.values()]) c.impact?.(vehicle, dv, other); this.verb?.impact?.(vehicle, dv, other); }

  /** A verdict of a verb or a clause, or from outside (knocked out, arrested). */
  fail(reason, vars) {
    if (this.over || this.state !== 'play') return;
    reason = this.mission.fails?.[/^missions\.fail\.(\w+)$/.exec(reason)?.[1]] ?? reason;      // a mission may have words of its own for what can happen in all
    this.state = 'failed'; this.reason = reason; this.reasonVars = vars;
    this.verb?.end?.(); this.verb = null; this.hush();
    this.emit('mission:fail', { id: this.mission.id, step: this.step.id, reason });
  }

  pass() {
    for (const [name, c] of this.clauses) if (c.left !== undefined) this.notes[name] = c.left;
    this.state = 'passed'; this.verb = null; this.hush();
    this.emit('mission:done', { id: this.mission.id });
  }

  /** The player gives it up. */
  leave() { this.state = 'left'; this.turn++; this.clean(); }

  /** Nothing of ours goes on. */
  clean() { this.verb?.end?.(); this.verb = null; this.clauses.clear(); this.hush(); this.stage.hints([]); this.stage.clear(); }

  // ---- for verbs and clauses ------------------------------------------------------------------

  mouth() { return { words: (k) => this.stage.words(k), say: (who, key, seconds, voice) => { this.stage.say(who, key, seconds, voice); this.emit('speech', { kind: 'story', by: who, key, seconds, body: this.stage.people?.get(who) ?? null, talk: this.talk, ...this.stage.speaker?.(who, voice) }); }, hush: () => this.stage.say(null) }; }

  /** Lines beside the game; those under way are finished first. */
  say(lines) { if (this.talk && !this.talk.done) this.talk.add(lines); else this.talk = new Talk(this.mission.id, this.mouth(), lines, this.answer); }

  /** Is somebody saying something? */
  get talking() { return Boolean(this.talk && !this.talk.done); }

  hush() { this.talk?.stop(); this.talk = null; }

  /** A talk that takes the controls away; `done` when it is over. `at`: a vehicle at whose window it is held. */
  scene(lines, withWhom, at = null) {
    this.hush();
    const talk = new Talk(this.mission.id, this.mouth(), lines, this.answer);
    const release = this.stage.scene(withWhom, talk, at);
    const stop = talk.stop.bind(talk);
    talk.stop = () => { if (talk.done) return; stop(); release(); };
    this.talk = talk;
    return talk;
  }

  async cut(o) {
    const turn = this.turn;
    await this.stage.cover(true, o.caption, o.seconds ?? 1.6);
    if (turn !== this.turn || this.over) return;
    // If the place cannot be loaded he goes on where he is: anything is better than the dark for ever.
    try { await this.stage.arrange(this.dated(o.to)); } catch (error) { this.stage.ctx?.debug.error('missions', error, 'cut'); }
    if (turn !== this.turn || this.over) return;
    this.stage.cover(false);
  }

  note(name, value) { this.notes[name] = value; }
  choose(flag, id, then) { this.flags[flag] = id; this._then = then ?? null; }
  /** This step leads elsewhere than its order says. */
  turnTo(id) { this._then = id; }
  /** `{ name }` of a vehicle, for texts. */
  names(key) { const v = this.mission.vehicles?.[key]; return v ? { name: this.stage.words(v.name) } : undefined; }

  // ---- for the display ------------------------------------------------------------------------

  target() { return this.state === 'play' ? this.verb?.target?.() ?? null : null; }

  /** What the objective card shows: `{ title, text, vars?, timer?, meter? }`, null for nothing. */
  hud() {
    if (this.state !== 'play' || !this.verb || this.step.quiet) return null;
    const own = this.verb.hud?.() ?? {};
    const out = { title: `missions.${this.mission.id}.title`, text: own.text ?? `missions.${this.mission.id}.${this.step.id}` };
    const key = JSON.stringify(own.vars ?? null);
    if (key !== this._vars.key) this._vars = { key, vars: own.vars };
    if (this._vars.vars) out.vars = this._vars.vars;
    let { timer, meter } = own;
    for (const c of this.clauses.values()) { const q = c.hud(); timer ??= q.timer; meter ??= q.meter; }
    if (timer !== undefined) out.timer = timer;
    if (meter) out.meter = meter;
    return out;
  }

  /** What it paid: the pay and the conditions that were met. @returns {{ money: number, met: object[], seconds: number }} */
  result() {
    const met = (this.mission.bonus ?? []).filter((b) => (b.clause ? (this.notes[b.clause] ?? 0) >= b.least : this.seconds <= b.under));
    return { money: (this.mission.pay ?? 0) + met.reduce((n, b) => n + b.money, 0), met, seconds: Math.round(this.seconds) };
  }
}

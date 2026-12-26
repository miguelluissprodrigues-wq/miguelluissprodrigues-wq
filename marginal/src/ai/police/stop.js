/**
 * One stop, at the wheel or on foot, from the order to the patrol driving off (GAME_DESIGN C11): he is told to stop and where; somebody comes to his window or walks up to him; a question with at most three answers;
 * what comes of it. It holds no picture of its own: words go out through `sys.talk`, the card through `sys.card`, the bar through `sys.hold`. `tick` returns false when it is over. Three-free.
 */
import { HEAT, POLICE, STOP, TEMPERS } from '../../content/police.js';
import { hyp } from './helm.js';
import { chance, judge, temperOf, worst } from './temper.js';

export class Stop {
  /**
   * @param {object} sys what index.js shares @param {{ unit?: object, officer?: object, offence?: string|null, record?: object|null, gun?: boolean }} o
   *   `offence`: a key of CRIMES, null for a check; `record`: what the force remembers of him; `gun`: he walks about with a weapon in his hand
   */
  constructor(sys, { unit = null, officer = null, offence = null, record = null, gun = false }) {
    Object.assign(this, { sys, unit, officer, offence, record, gun });
    const who = unit ?? officer; this.by = who.kind; this.temper = unit ? temperOf(unit.kind, unit.crew[unit.def.crew > 1 ? 1 : 0]) : officer.temper;
    /** 'order' | 'ask' | 'look' | 'line' */
    this.phase = 'order';
    this.t = 0; this.run = 0; this.still = 0; this.talk = 0; this.near = false; this.wheel = Boolean(sys.him.vehicle);
    this.signal = 0; this.edge = 0; this.warned = false; this.drop = 0; this.dropped = false; this.outs = 0; this.outFor = 0; this.place = null; this.kerb = null; this.kerbT = 0; this.then = null; this.wait = 0; this.nudged = false; this.bodyT = 0;
  }

  /** The fine for him, by the level of a small offence. */
  get fine() { return this.sys.fineAt(1); }
  /** An offence stays with a word the first time (OF1), unless they have him in the book for something. */
  get spared() { return this.sys.stops < POLICE.stop.spared && !this.record && !this.shown; }

  /** @param {number} h s @returns {boolean} */
  tick(h) {
    const { sys } = this; const { him, heat, player } = sys; this.t += h;
    if (heat.level > 1) return this._over();
    if (heat.level === 1) this.offence ??= sys.offence ?? 'other'; else if (this.offence) return this._over();             // cleared by somebody else
    if (this.unit && (!this.unit.fit)) return this._over();
    if (this.officer && (!this.officer.alive || this.officer.down)) { this.officer = null; if (!this.unit) return this._over(); if (this.phase !== 'order') return this._over(); }
    if (player.state === 'down') { sys.card(null); return !(this.t > 60); }
    const who = this.unit ?? this.officer;
    if (this.phase === 'order') { if (!this._order(h, who)) return false; } else if (!this._watch(h)) return false;
    const o = this.officer;
    if (o && (this.still > 0.3 || !him.vehicle || this.phase !== 'order')) {
      const p = sys.beside(o); this.near = p.there && hyp(p.x - o.x, p.z - o.z) < 1.1 && him.speed < POLICE.stop.still;
      if (this.near) { o.stand(Math.atan2(him.x - o.x, o.z - him.z)); o.watch(him); } else if (this.phase !== 'line') o.go(p.x, p.z, this.unit ? 2.6 : him.speed > 2 ? 4 : 2.6, 0.7);
    } else this.near = false;
    if (this.phase === 'order') return this._arrived(h);
    if (this.phase === 'ask') return this._asking(h);
    if (this.phase === 'look') { this.wait -= h; if (this.wait <= 0) this._judge(this.answer); return true; }
    this.wait -= h; if (this.wait > 0) return true;
    const { then } = this; this.then = null; return then ? then() !== false : this._over();
  }

  // ---- until he stands ------------------------------------------------------------------------

  _order(h, who) {
    const { sys, unit } = this; const { him, heat } = sys; const { resisting } = HEAT; const { stop } = POLICE;
    // The signal of the patrol: one burst of the siren, the head lamps flash, the blue lamp stays on.
    if (unit) { if (unit.d < STOP.signal || this.signal) this.signal += h; unit.burst = this.signal > 0 && this.signal < STOP.burst; unit.flash = this.signal > 0 && this.signal < STOP.flash; }
    if (him.vehicle && him.speed > 3 && (this.kerbT -= h) <= 0) { this.kerbT = 0.7; const k = this.kerb; const passed = !k || (k.x - him.x) * Math.sin(him.heading) - (k.z - him.z) * Math.cos(him.heading) < 4; if (passed) this.kerb = sys.kerb(); }
    const seen = heat.level ? heat.state === 'seen' : who.sees || who.d < 40;
    if (this.t > stop.choose && him.speed > (him.vehicle ? resisting.speed : 3) && seen) this.run += h; else this.run = Math.max(0, this.run - h * 0.5);
    if (this.run > resisting.seconds) return this._flight();
    if (!heat.level && (who.d > 130 || this.t > 90)) return this._over();                       // a check that he never noticed
    // In a lane of a fast road he cannot stay: there is time to roll to the edge.
    if (him.vehicle && this.still > 0.6 && sys.inLane()) { if (!this.warned) { this.warned = true; this.edge = STOP.move; sys.talk(this._mouth(), 'notHere', this.temper, { by: this.by }); } this.edge -= h; if (this.edge <= 0) return this._flight(); this.still = 0.7; return true; }
    if (this.warned && !sys.inLane()) this.edge = 0;
    return true;
  }

  _mouth() { return this.officer ?? this.unit; }

  /** He stands: an officer gets out, and at the window he speaks. */
  _arrived(h) {
    const { sys, unit } = this; const { him, heat } = sys; const { stop } = POLICE; const who = unit ?? this.officer; if (!who) return false;
    const waiting = him.speed < stop.still && hyp(who.x - him.x, who.z - him.z) < stop.near;
    this.still = waiting ? this.still + h : Math.max(0, this.still - 2 * h);
    if (unit && this.still > 1.1 && !this.officer && Math.abs(unit.v) < 1.5 && (unit.parked || this.still > 5) && !(this.edge > 0)) { this.officer = sys.getOut(unit); if (this.officer) this.officer.temper = this.temper; }
    if (this.gun || this.drop > 0 || (!him.vehicle && this.t > 1.2 && !this.dropped && sys.inHand())) return this._gun(h);              // on foot they see it from where they are
    if (!this.near && !(this.still > 8 && !(this.edge > 0))) { sys.ease(h); return true; }
    if (heat.arrestable) return this._hold(h);
    if (sys.inHand() && !this.dropped) return this._gun(h);
    this.place ??= { x: 0, z: 0 }; this.place.x = him.x; this.place.z = him.z;
    this._hello();
    return true;
  }

  /** No matter of words: the bar, for as long as he lets them. */
  _hold(h) { const { sys } = this; sys.card(null); if (sys.hold(h)) { const { by } = this; sys.arrest(by, this._mouth()); return false; } return true; }

  /** A weapon in his hand: put it away in time, and it is another talk; keep it, and it is no talk any more. */
  _gun(h) {
    const { sys } = this; const { heat } = sys;
    if (sys.inHand()) {
      sys.card(null);
      if (!this.drop) { this.drop = STOP.drop; sys.talk(this._mouth(), 'drop', this.temper, { by: this.by }); }
      this.drop -= h; if (this.drop <= 0) { this._over(); heat.add('weapon', { seen: true }); return false; }
      return true;
    }
    if (this.drop) {
      this.drop = 0; this.dropped = true; this.gun = false; sys.talk(this._mouth(), 'thanks', this.temper, { by: this.by });
      if (this.temper === 'book' || this.temper === 'nervous') { if (this.offence) { this.offence = 'carried'; heat.add('carried', { seen: true }); return true; } }      // in his hand is not put away: it is an arrest, by the bar
      this.offence ??= heat.level ? 'threat' : null; this.shown = true;
    } else { this.gun = false; if (!this.offence && !this.record) return this._over(); }
    return true;
  }

  // ---- the talk -------------------------------------------------------------------------------

  _hello() {
    const { sys, record, offence } = this; const { heat } = sys; this.phase = 'line'; this.wait = STOP.line;
    const known = record && !offence; const giver = this.temper === 'bent' && sys.memory.givers.has(this._id());
    if (offence) sys.talk(this._mouth(), giver ? 'again' : 'why', this.temper, { by: this.by, reason: offence }); else sys.talk(this._mouth(), giver ? 'again' : known ? 'known' : 'hello', this.temper, { by: this.by });
    this.officer?.play('talk', { layer: 'upper', fade: 0.3 }); void heat;
    this.then = () => { this._ask(); return true; };
  }

  _id() { return this.officer ? `${this.officer.kind}.${this.officer.seed}` : this.unit ? `${this.unit.kind}.${this.unit.crew.at(-1)}` : ''; }

  _ask() {
    const { sys, offence } = this; const { him } = sys; this.phase = 'ask'; this.wait = TEMPERS[this.temper].patience; this.left = this.wait;
    const odds = chance({ temper: this.temper, offence, known: Boolean(this.record), out: this.outs > 0 }); const n = this.fine; const bribe = sys.bribe(this._id()); const stolen = Boolean(him.vehicle && sys.stolen(him.vehicle));
    // With a firearm under his coat a look into his pockets decides: the card says what it may cost, never less than it will.
    const pocket = !him.vehicle && sys.pockets(); const most = { sum: sys.sum(Math.round(n * worst({ offence, spared: this.spared, pocket, stolen }))) }; const words = odds > 0.5 ? 'likely' : odds > 0.25 ? 'maybe' : 'hardly';
    const answers = [
      { id: 'papers', text: 'heat.ask.papers', hint: pocket ? 'heat.ask.search' : stolen ? 'heat.ask.stolen' : offence ? (this.spared ? 'heat.ask.first' : 'heat.ask.fine') : 'heat.ask.clean', vars: most },
      { id: 'talk', text: 'heat.ask.talk', hint: `heat.ask.${words}${pocket ? 'Search' : ''}`, vars: most },
    ];
    if (sys.purse() >= bribe) answers.push({ id: 'money', text: 'heat.ask.money', hint: this.temper === 'bent' ? 'heat.ask.wink' : 'heat.ask.risk', vars: { sum: sys.sum(bribe) } });
    sys.card({ title: 'police.name.' + this.by, text: him.vehicle ? 'heat.ask.wheel' : 'heat.ask.foot', answers, done: (id) => { if (this.phase === 'ask') this._answer(id); } });
  }

  _asking(h) {
    const { sys } = this; this.wait -= h; sys.patience(this.wait / this.left);
    if (this.wait < this.left * 0.45 && !this.nudged) { this.nudged = true; sys.talk(this._mouth(), 'wait', this.temper, { by: this.by }); }
    if (this.wait <= 0) this._answer('papers');                                                        // who says nothing gets what the papers say
    return true;
  }

  /** @param {'papers'|'talk'|'money'} id */
  _answer(id) {
    const { sys } = this; sys.card(null); this.answer = id;
    if (id !== 'money' && !sys.him.vehicle && sys.pockets()) { this.phase = 'look'; this.wait = STOP.look; this.officer?.play('talk', { layer: 'upper', fade: 0.2 }); return; }      // on foot he looks at what he carries
    this._judge(id);
  }

  _judge(answer) {
    const { sys } = this; const { him, heat, memory } = sys; const id = this._id();
    const r = judge({ answer, temper: this.temper, offence: this.offence, known: Boolean(this.record), spared: this.spared, stolen: Boolean(him.vehicle && sys.stolen(him.vehicle)), pocket: !him.vehicle && sys.pockets(), giver: memory.givers.has(id), out: this.outs > 0 }, sys.random);
    this.result = r; this.phase = 'line'; this.wait = STOP.line; sys.talk(this._mouth(), r.line, this.temper, { by: this.by }); this.officer?.play('talk', { layer: 'upper', fade: 0.3 });
    const sum = Math.round(this.fine * (r.times ?? 1)); const bribe = Math.round(sys.bribe(id) * (r.times ?? 1));
    sys.told('police:stop', { answer, act: r.act, temper: this.temper, offence: this.offence, foot: !him.vehicle, sum: r.act === 'fine' ? sum : r.act === 'bribed' ? bribe : 0 });
    this.then = () => {
      if (r.act === 'raise') { this._over(); heat.add('bribe', { seen: true }); return false; }
      if (r.act === 'hold') { this.offence = 'stolen'; this.phase = 'order'; this.still = 2; heat.add('stolen', { seen: true }); return true; }
      if (r.act === 'fine') { heat.charge(sum, 'fine'); heat.say(null, 'heat.fined', 4, { n: sum, sum: sys.sum(sum) }); }
      if (r.act === 'bribed') { heat.charge(bribe, 'bribe'); memory.paid(id, bribe); heat.say(null, 'heat.bribed', 4, { sum: sys.sum(bribe) }); }
      if (r.act === 'warn' && this.offence) heat.say(null, 'heat.warned', 4);
      if (this.offence) sys.stops++;
      if (this.record) memory.drop(this.record);
      this._over(); if (heat.level) heat.clear('warning'); return false;
    };
  }

  // ---- while they talk ------------------------------------------------------------------------

  /** Driving off, walking off, getting out, a weapon, what lies on the back seat. @returns {boolean} false: it is over */
  _watch(h) {
    const { sys } = this; const { him, heat, player } = sys; const o = this.officer; const v = him.vehicle;
    if (heat.arrestable && this.phase !== 'line') { this.phase = 'order'; return true; }
    if (sys.inHand() && !this.dropped) { if (!this._gun(h)) return false; if (this.phase === 'ask') this.wait += h; this.phase = 'order'; this.still = 2; return true; }
    if (this.wheel && !v) {                                                                             // he has got out
      if (!this.outs) { this.outs = 1; this.outFor = this.temper === 'book' || this.temper === 'nervous' ? 6 : 0; sys.card(null); sys.talk(this._mouth(), 'out', this.temper, { by: this.by }); if (this.temper === 'nervous') o?.play('aim', { layer: 'upper', fade: 0.2 }); }
      if (this.outFor > 0) { this.outFor -= h; if (this.outFor <= 0) o?.character?.stop?.({ layer: 'upper', fade: 0.3 }); this.wait = Math.max(this.wait, 1); } else if (this.phase === 'ask' && !sys.asking) this._ask();
    } else if (this.outs && v && this.phase === 'ask' && !sys.asking) { this.outs = 0; this.outFor = 0; o?.character?.stop?.({ layer: 'upper', fade: 0.3 }); this._ask(); }
    const from = this.place; const d = from ? hyp(him.x - from.x, him.z - from.z) : 0;
    if (v ? d > STOP.creep && him.speed > 2 : (o ? hyp(him.x - o.x, him.z - o.z) : d) > STOP.away && him.speed > 1) return this._flight();
    if (v && this.near && sys.bodyIn(v)) { this.bodyT += h; if (this.bodyT > 1.2) { sys.talk(this._mouth(), 'body', this.temper, { by: this.by }); this._over(); heat.add('body', { seen: true }); return false; } }
    return true;
  }

  _flight() { const { sys, by } = this; this._over(); sys.heat.add('failToStop', { seen: true }); sys.say(by, 'chase', 3, true); return false; }

  /** Whoever is out gets in again and they drive off; what is on the display goes. */
  _over() {
    const { sys, unit, officer } = this; sys.card(null); this.phase = 'over';
    if (unit) { unit.burst = unit.flash = false; unit.parked = false; }
    officer?.character?.stop?.({ layer: 'upper', fade: 0.3 }); officer?.watch(null);
    return false;
  }
}

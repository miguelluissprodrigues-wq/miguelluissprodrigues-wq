/**
 * One pedestrian: where they walk, how they move and what they do. Runs without pictures (tests give a stand-in for
 * the characters system). `sim` is the shared state made by `index.js`.
 *
 * States: `walk` along the graph · `kerb` waiting to cross · `goto` straight to a point · `settle` sitting down or getting up ·
 * `stay` at a spot or standing · `dodge` · `cower` · `hands` · `call` on the phone to the police · `down` · `rise` ·
 * `ride` in a vehicle · `busy` a clip played by a script.
 */
import { steer } from './steer.js';
import { SEAT } from './spots.js';

const TAU = 2 * Math.PI;
/** Angle in (−π, π]. */
export const wrap = (a) => { a %= TAU; return a > Math.PI ? a - TAU : a <= -Math.PI ? a + TAU : a; };
export const headingTo = (dx, dz) => Math.atan2(dx, -dz);
const RADIUS = 0.22;                                // of the body against walls (m)
const DEEP = -0.75;                                 // people wade to here (m)
const PR = [0, 0, 0]; const PT = [0, 0, 0]; const STEER = { heading: 0, slow: 1 };
const WANT = { heading: 0, speed: 0, side: 0, half: Infinity, along: 0 };
const OTHERS = []; const CARS = [];

/** People who walk together share one way: a list of directed edges that grows at the end. */
export class Party {
  constructor(sim, plan, { likes = null, to = null, from = null, cross = 0.35, fixed = false } = {}) {
    this.sim = sim; this.plan = plan; this.base = 0; this.members = []; this.speed = 1.4;
    this.likes = likes; this.to = to; this.from = from; this.cross = cross;
    /** A fixed plan ends; others go on for ever. */
    this.fixed = fixed;
  }
  /** Directed edge number i of the way, −1 after the end of a fixed one. */
  at(i) {
    while (i - this.base >= this.plan.length) {
      if (this.fixed) return -1;
      this.plan.push(this.sim.net.choose(this.plan[this.plan.length - 1], () => this.sim.random(), this));
    }
    return this.plan[i - this.base];
  }
  trim() { let low = Infinity; for (const m of this.members) low = Math.min(low, m.i); while (this.base < low && this.plan.length > 1) { this.plan.shift(); this.base++; } }
  join(p) { p.group = this; this.members.push(p); }
  leave(p) { const i = this.members.indexOf(p); if (i >= 0) this.members.splice(i, 1); }
}

export class Ped {
  constructor(sim, { preset, seed, outfit = null, context = 'suburb', x, z, y = NaN, heading = 0 }) {
    this.sim = sim; this.id = ++sim.ids; this.preset = preset; this.seed = seed; this.context = context;
    this.character = sim.characters.create({ preset, seed, outfit });
    this.height = this.character.height || 1.7;
    this.x = this.px = x; this.z = this.pz = z; this.h = this.ph = heading; this.y = this.py = 0;
    this.lift = 0; this.deckY = y; this.speed = 0; this.turn = 0;
    this.alive = true; this.scripted = false; this.state = 'stay'; this.t = 0; this.age = 0;
    this.group = null; this.i = 0; this.d = 0; this.side = 0; this.lane = 0; this.row = 0; this.sum = 0; this.onto = false;
    this.pace = 1.4; this.aim = heading; this.slow = 1; this.think = this.id % 6;
    this.stuck = 0; this.lost = 0; this.thin = false; this.turnedBack = 0; this.waited = 0;
    this.spot = null; this.slot = 0; this.until = Infinity; this.visit = null; this.gone = false;
    this.target = null; this.after = null; this.limit = 0; this.running = false;
    this.fear = null; this.calm = 0; this.report = null; this.immune = 0; this.bumped = 0; this.look = null; this.lookFor = 0; this.gesture = 0;
    this.body = null; this.steered = false; this.fall = 0; this.unsteer = 0; this.out = { x: 0, y: 0, z: 0, grounded: false };
    this.slide = null; this.ease = null; this.vehicle = null; this.seat = -1; this.health = 1;
    /** Live world position; keep the object, read it when needed. */
    this.position = { x, y: 0, z };
    this.settleHeight();
  }

  get heading() { return this.h; }

  // ---------------------------------------------------------------- height
  settleHeight() { this.lift = Number.isNaN(this.deckY) ? this.sim.raiseAt(this.x, this.z) : 0; this.y = this.footing(); this.py = this.y; this.post(); }
  footing() { return Number.isNaN(this.deckY) ? this.sim.world.heightAt(this.x, this.z) + this.lift : this.deckY; }
  post() { const q = this.position; q.x = this.x; q.y = this.y; q.z = this.z; }

  // ---------------------------------------------------------------- the way
  /** Begin on directed edge number `i` of a party, `d` metres along, on `lane` metres to the right. */
  put(group, i, d, lane, row = 0) {
    group.join(this); this.i = i; this.d = d; this.lane = lane; this.row = row; this.sum = 0; this.pace = group.speed;
    const de = group.at(i); this.sim.net.point(de, d, this.laneOn(de), PT);
    this.x = this.px = PT[0]; this.z = this.pz = PT[1]; this.h = this.ph = this.aim = PT[2];
    this.deckY = this.sim.net.onDeck(de) ? this.sim.net.deckHeight(de, d) : NaN; this.state = 'walk'; this.settleHeight();
    this.onto = this.sim.net.isCrossing(de);
  }
  edge() { return this.group ? this.group.at(this.i) : -1; }
  laneOn(de) { const m = Math.max(0, this.sim.net.halfWidth(de) - 0.35); return this.lane > m ? m : this.lane < -m ? -m : this.lane; }

  /** Go on alone from here, on a way of their own. */
  alone(o = {}) {
    const de = this.edge(); this.group?.leave(this); const g = new Party(this.sim, [de >= 0 ? de : 0], o);
    g.speed = this.pace; g.join(this); this.i = 0; this.sum = 0; this.row = 0; return g;
  }
  /** Turn round on the edge. */
  reverse(o) {
    const g = this.alone(o); g.plan[0] ^= 1; this.d = this.sim.net.length(g.plan[0]) - this.d; this.side = -this.side; return g;
  }
  /** Enter the network at the nearest point; @returns the point, or null */
  link(o = {}) {
    const e = this.sim.world.paths.nearestEdge(this.x, this.z, { maxDist: 150, kindMask: this.sim.net.offStreet }, this.hit ||= {}); if (!e || !this.sim.net.usable(e.edge)) return null;
    const { net } = this.sim; const back = o.back ?? this.sim.random() < 0.5; const de = 2 * e.edge + (back ? 1 : 0);
    this.group?.leave(this); const g = new Party(this.sim, [de], o); g.speed = this.pace; g.join(this);
    this.i = 0; this.sum = 0; this.d = back ? net.length(de) - e.s : e.s; return { x: e.x, z: e.z };
  }

  // ---------------------------------------------------------------- one tick
  tick(h) {
    const { sim } = this;
    this.px = this.x; this.py = this.y; this.pz = this.z; this.ph = this.h; this.t += h; this.age += h;
    if (this.limp > 0) this.limp -= h; if (this.immune > 0) this.immune -= h; if (this.bumped > 0) this.bumped -= h; if (this.unsteer > 0) this.unsteer -= h;
    if (this.lookFor > 0) { this.lookFor -= h; if (this.lookFor <= 0) { this.look = null; this.character.lookAt?.(null); } }
    if (this.gesture > 0) { this.gesture -= h; if (this.gesture <= 0) this.character.stop?.({ layer: 'upper' }); }
    switch (this.state) {
      case 'walk': this.walk(h); break;
      case 'kerb': this.kerb(h); break;
      case 'goto': this.approach(h); break;
      case 'settle': this.easing(h); break;
      case 'stay': case 'busy': this.stay(h); break;
      case 'dodge': this.want(this.aim, 3.4, h, 14); if (this.t > this.limit) this.resume(); break;
      case 'cower': case 'hands': this.want(this.h, 0, h); if (this.t > this.limit) { this.character.stop?.(); this.startFlee(this.fear || { x: this.x, z: this.z }); } break;
      case 'call': this.want(this.h, 0, h); if (this.t > this.limit) { this.character.stop?.(); const r = this.report; this.report = null; if (r) sim.reported(this, r); this.resume(); } break;
      case 'down': case 'rise': this.lie(h); break;
      default: break;
    }
    if (this.body) this.moveBody(h);
    this.post();
  }

  /** Turn towards `heading` and move at `speed`; all walking goes through here. */
  want(heading, speed, h, turning = this.speed > 2 ? 6.5 : 4.5) {
    const { sim } = this;
    let e = wrap(heading - this.h); const most = turning * h; const step = e > most ? most : e < -most ? -most : e;
    this.h = wrap(this.h + step); this.turn = step / h; e = Math.abs(e);
    const go = speed * this.slow * (e > 1.3 ? 0.1 : e > 0.5 ? 0.55 : 1);
    const a = (go > this.speed ? (go > 2.2 ? 6 : 2.6) : 5) * h;
    this.speed += Math.max(-a, Math.min(a, go - this.speed)); if (this.speed < 0.02 && go < 0.02) this.speed = 0;
    if (this.speed === 0) { if (this.steered) this.settle(h); return; }
    const dx = Math.sin(this.h) * this.speed * h; const dz = -Math.cos(this.h) * this.speed * h;
    if (this.steered && this.body) { this.controlled(dx, dz, h); return; }
    const ox = this.x; const oz = this.z; this.x += dx; this.z += dz;
    if (Number.isNaN(this.deckY)) {
      sim.walls.resolve(this, RADIUS);
      const y = sim.world.heightAt(this.x, this.z);
      if (y < DEEP || !sim.inside(this.x, this.z)) { this.x = ox; this.z = oz; this.speed = 0; }
    }
    this.level(h);
  }
  /** Follow the ground; kerbs are taken as a step of a fraction of a second. */
  level(h) {
    if (Number.isNaN(this.deckY)) { const r = this.sim.raiseAt(this.x, this.z); const s = 0.9 * h; this.lift += Math.max(-s, Math.min(s, r - this.lift)); }
    // Never faster than a person climbs: the first step of a flight, a pier reached from the beach.
    const y = this.footing(); const most = this.slide ? 1 : (1.2 + 0.9 * this.speed) * h; const e = y - this.y; this.y = e > most ? this.y + most : e < -most ? this.y - most : y;
  }
  controlled(dx, dz, h) {
    const { physics } = this.sim; this.fall -= 9.81 * h; const o = this.out;
    physics.moveCharacter(this.body, { x: dx, y: this.fall * h, z: dz }, o);
    if (o.grounded) this.fall = 0;
    const made = Math.hypot(o.x, o.z); const asked = this.speed * h;
    if (made < asked * 0.5) this.speed = Math.max(0.15, Math.min(this.speed, made / h));
    this.x += o.x; this.z += o.z; this.lift = this.sim.raiseAt(this.x, this.z);
    const y = this.footing(); this.y += o.y;
    if (Math.abs(this.y - y) > 0.45) { this.steered = false; this.unsteer = 6; this.y = y; }
  }
  settle() { this.fall = 0; }
  moveBody() {
    if (this.steered && this.speed > 0) return;                       // moveCharacter has set the target
    const { physics } = this.sim; NEXT.x = this.x; NEXT.y = this.y + 0.02; NEXT.z = this.z;
    if (physics.isAlive(this.body)) this.body.setNextKinematicTranslation(NEXT);
  }

  /** Choose a heading round whatever is near; every few ticks. */
  consider(heading, speed, half, side, along) {
    const { sim } = this;
    if (sim.count % sim.thinkEvery !== this.think % sim.thinkEvery && this.t > 0.1) return;
    WANT.heading = heading; WANT.speed = speed; WANT.half = half; WANT.side = side; WANT.along = along;
    sim.near.query(this.x, this.z, speed > 2 ? 4.5 : 3.2, OTHERS, 12);
    if (sim.player && Math.hypot(sim.player.x - this.x, sim.player.z - this.z) < 3) OTHERS.push(sim.player);
    if (this.stuck > 4) OTHERS.length = 0;
    CARS.length = 0; for (const v of sim.vehicles) if (Math.abs(v.x - this.x) < v.half + 2.5 && Math.abs(v.z - this.z) < v.half + 2.5 && Math.abs(v.speed) < 3 && Math.abs(v.y - this.y) < 2) CARS.push(v);
    steer(this, WANT, OTHERS, CARS, Number.isNaN(this.deckY) ? sim.walls : null, STEER);
    this.aim = STEER.heading; this.slow = STEER.slow;
  }

  walk(h) {
    const { sim, group: g } = this; const { net } = sim; let de = g.at(this.i);
    if (de < 0) { this.arrived(); return; }
    net.project(de, this.x, this.z, this.d, 3, PR); this.d = PR[0]; this.side = PR[1]; const off = PR[2]; let L = net.length(de);
    if (off > 6) { if (++this.lost > 2) { this.leave(); if (this.lost > 3) { this.want(this.h, 0, h); return; } } const q = this.link({ likes: g.likes, from: g.from, to: g.to }); if (q) this.go(q.x, q.z, () => this.resumeWalk()); else this.leave(); return; }
    // The next edge, once this one is done or the next is nearer.
    let next = g.at(this.i + 1); let held = false;
    if (next === (de ^ 1)) {                          // a dead end: turn round before it
      if (L - this.d < 1 + (this.id % 5) * 0.25) { this.sum += this.d; this.i++; this.d = L - this.d; this.side = -this.side; de = next; next = g.at(this.i + 1); this.sum -= this.d; g.trim(); }
    } else if (next >= 0) {
      const rest = L - this.d; let over = rest < 0.45;
      if (!over && rest < 2) { net.project(next, this.x, this.z, 0, 2, PR); over = PR[0] > 0.25 && PR[2] < off; }
      if (net.isCrossing(next) && !net.isCrossing(de)) {
        const c = net.crossing(next);
        if (c >= 0 && this.permit !== next && rest < 2.6) {
          if (sim.mayCross(this, c, net.length(next))) this.permit = next; else { held = true; if (rest < 0.9) { this.state = 'kerb'; this.waited = 0; this.t = 0; return; } }
        }
        if (c >= 0 && this.permit !== next) { held = true; over = false; }
      }
      if (over) {
        this.sum += L; this.i++; this.d = Math.max(0, PR[2] < 2 && PR[0] < 2 ? PR[0] : 0); de = next; L = net.length(de); next = g.at(this.i + 1);
        this.deckY = net.onDeck(de) ? net.deckHeight(de, this.d) : NaN; if (Number.isNaN(this.deckY)) this.lift = Math.max(0, Math.min(0.14, this.y - sim.world.heightAt(this.x, this.z)));
        this.onto = net.isCrossing(de); if (!this.onto) this.permit = -1; g.trim(); if (!this.onto) sim.passing(this, de);
      }
    } else if (L - this.d < 0.4) { this.arrived(); return; }
    if (this.fixedEnd !== undefined && this.i - g.base === g.plan.length - 1 && this.d >= this.fixedEnd - 0.3) { this.arrived(); return; }
    if (net.onDeck(de)) this.deckY = net.deckHeight(de, this.d);
    // A planned visit on this edge?
    if (this.visit && this.visit.edge === de >> 1) { const s = de & 1 ? L - this.visit.s : this.visit.s; if (Math.abs(s - this.d) < 0.8) { sim.enterSpot(this); return; } }
    // Aim at a point some way ahead.
    let ahead = this.d + 1.2 + 0.5 * this.speed; let i = this.i; let on = de;
    while (ahead > net.length(on)) {
      const n = g.at(i + 1); if (n < 0 || (held && i === this.i)) { ahead = net.length(on); break; }
      ahead -= net.length(on); on = n; i++;
    }
    net.point(on, ahead, this.laneOn(on), PT);
    const heading = Math.hypot(PT[0] - this.x, PT[1] - this.z) > 0.15 ? headingTo(PT[0] - this.x, PT[1] - this.z) : this.h;
    net.point(de, this.d, 0, PT);
    let speed = this.fear ? this.flight : this.pace * this.keepTogether();
    if (held) speed = Math.min(speed, Math.max(0.35, (L - this.d - 0.6) * 1.2)); else if (this.onto && !this.fear) speed = Math.max(speed, 1.25);
    // Corners are cut a little; nobody has to stay on the line of a narrow path to the millimetre.
    this.consider(heading, speed, Math.max(L - this.d < 1.6 || this.d < 0.8 ? 1.5 : 0.6, net.halfWidth(de)), this.side, PT[2]);
    this.want(this.aim, speed, h);
    this.unstick(speed, h);
    if (this.fear) { this.calm -= h; if (this.calm <= 0) this.calmDown(); }
  }

  /** Factor on the pace that keeps a party side by side. */
  keepTogether() {
    const g = this.group; if (g.members.length < 2) return 1;
    const own = this.sum + this.d; const lead = g.members[0];
    if (lead === this) {
      let last = 0; for (const m of g.members) if (m !== this) last = Math.max(last, own - (m.sum + m.d) - m.row);
      return last > 8 ? 0.35 : last > 2.5 ? 0.7 : 1;
    }
    const gap = lead.sum + lead.d - this.row - own;
    return Math.max(0.55, Math.min(1.45, 1 + gap * 0.45));
  }

  unstick(speed, h) {
    const made = Math.hypot(this.x - this.px, this.z - this.pz) / h;
    if (speed > 0.3 && made < 0.3 * speed) this.stuck += h; else this.stuck = Math.max(0, this.stuck - 2 * h);
    this.thin = this.stuck > 1.2; if (this.thin) this.lane *= 1 - 1.5 * h;
    if (this.stuck > 3 && this.steered) { this.steered = false; this.unsteer = 6; }
    if (this.stuck > 7) {
      this.stuck = 0; this.turnedBack++; this.sim.stats.stuck++;
      if (this.group.fixed) return;
      if (this.onto || this.turnedBack > 3) { this.leave(); if (this.onto) return; }
      this.reverse({ likes: this.group.likes, from: this.group.from, to: null });
    }
  }

  kerb(h) {
    const { sim, group: g } = this; const { net } = sim; const next = g.at(this.i + 1);
    if (next < 0 || !net.isCrossing(next)) { this.state = 'walk'; return; }
    const c = net.crossing(next); this.waited += h; this.slow = 1;
    net.point(next, 0, 0, PT); this.want(PT[2], 0, h);
    sim.crossings.note(c, false);
    if (((sim.count + this.id) % 8) === 0 && sim.mayCross(this, c, net.length(next))) { this.permit = next; this.state = 'walk'; this.t = 0; return; }
    if (this.waited > 60 && !g.fixed) { this.state = 'walk'; this.reverse({ likes: g.likes, from: g.from, to: g.to, cross: 0.05 }); }
  }

  // ---------------------------------------------------------------- straight lines
  /** Walk straight to a point, then `after()`. @param {{ speed?: number, fail?: Function, y?: number }} [o] */
  go(x, z, after, { speed = this.pace, fail = null, near = 0.12 } = {}) {
    this.target = { x, z, speed, near }; this.after = after; this.fail = fail; this.state = 'goto'; this.t = 0; this.slow = 1;
    this.limit = 4 + 2.2 * Math.hypot(x - this.x, z - this.z) / Math.max(0.5, speed);
  }
  approach(h) {
    const q = this.target; const dx = q.x - this.x; const dz = q.z - this.z; const l = Math.hypot(dx, dz);
    if (l < q.near || this.t > this.limit) { const there = l < Math.max(0.6, q.near * 2); if (!there && !this.fail && !this.scripted) this.leave(); const f = there || !this.fail ? this.after : this.fail; this.after = null; this.fail = null; this.target = null; this.state = 'stay'; f?.(); return; }
    const wet = Number.isNaN(this.deckY) && this.sim.world.heightAt(this.x, this.z) < 0 ? 0.5 : 1;
    const speed = Math.min(q.speed, 0.3 + l * 1.6) * wet;
    if (l > 0.8) this.consider(headingTo(dx, dz), speed, Infinity, 0, 0); else { this.aim = headingTo(dx, dz); this.slow = 1; }
    this.want(this.aim, speed, h, l < 0.8 ? 9 : undefined);
    const made = Math.hypot(this.x - this.px, this.z - this.pz) / h; if (made < 0.2 * speed) this.stuck += h; else this.stuck = Math.max(0, this.stuck - h);
    this.thin = this.stuck > 1.2;
    if (this.fear) this.calm -= h;
  }

  // ---------------------------------------------------------------- staying somewhere
  /** Take the place `slot` of `spot`. `now`: be there already (spawning). */
  take(spot, slot, seconds, now = false) {
    spot.who[slot] = this; this.spot = spot; this.slot = slot; this.context = spot.context; this.gone = false;
    const s = spot.slots[slot]; const sit = spot.kind === 'bench' || spot.kind === 'table';
    if (now) {
      this.x = this.px = s.x; this.z = this.pz = s.z; this.h = this.ph = s.heading; this.deckY = s.y; this.settleHeight(); this.until = seconds; this.state = 'stay'; this.t = 0;
      if (sit) this.seatOn(0); else this.act(0);
      return;
    }
    this.go(s.front.x, s.front.z, () => {
      this.until = seconds; this.deckY = s.y;
      if (sit || spot.kind === 'towel') this.ease = { x: this.x, y: this.y, z: this.z, h: this.h, tx: s.x, ty: this.y + (sit ? SEAT : 0), tz: s.z, th: s.heading, s: 0, seconds: 0.7, turn: 0.45, then: () => { this.state = 'stay'; this.t = 0; }, begun: () => (sit ? this.seatOn(0.6, true) : this.act(0.6)) };
      if (sit || spot.kind === 'towel') { this.state = 'settle'; this.speed = 0; } else { this.aim = s.heading; this.state = 'stay'; this.t = 0; this.act(0.3); }
    }, { fail: () => { this.freeSpot(); this.resume(); } });
  }
  seatOn(fade, easing = false) {
    if (!easing) { this.y = this.py = this.footing() + SEAT; this.post(); }
    this.seated = true; this.character.play('sit', { fade, floor: SEAT, time: (this.id * 1.37) % 5 });
  }
  /** What one does at the spot. */
  act(fade) {
    const k = this.spot?.kind; const c = this.character; const time = (this.id * 0.77) % 3;
    if (k === 'towel') { this.lying = true; c.play('lieTowel', { fade, time }); this.y = this.footing(); } else if (k === 'phone') c.play('phone', { fade, time });
    else if (k === 'chat' && this.slot === 0) c.play('talk', { fade, time });
    else if (fade === 0) c.stop?.({ fade: 0 });
    if (k === 'fish') this.sim.giveRod(this);
    this.nextAct = this.t + 4 + this.sim.random() * 6;
  }
  /** Turn to the place's heading, then move over onto the seat while the clip fades in; also backwards. */
  easing(h) {
    const e = this.ease; e.s += h;
    if (e.s < e.turn) { this.want(e.th, 0, h, 7); e.h = this.h; return; }
    if (e.begun) { e.begun(); e.begun = null; }
    const u = Math.min(1, (e.s - e.turn) / e.seconds); const k = u * u * (3 - 2 * u);
    this.x = e.x + (e.tx - e.x) * k; this.y = e.y + (e.ty - e.y) * k; this.z = e.z + (e.tz - e.z) * k; this.h = wrap(e.h + wrap(e.th - e.h) * Math.min(1, u * 1.6)); this.speed = 0; this.turn = 0;
    if (u >= 1) { this.ease = null; e.then(); }
  }
  /** Up from a seat or a towel, then `then()`. */
  standUp(then, seconds = 0.7) {
    this.sim.takeRod(this);
    if (!this.seated && !this.lying) { this.character.stop?.({ fade: 0.25 }); then(); return; }
    const s = this.spot?.slots[this.slot]; const front = s ? s.front : { x: this.x, z: this.z };
    this.seated = false; this.lying = false; this.character.stop?.({ fade: seconds });
    const { sim } = this; const deck = !Number.isNaN(this.deckY); this.lift = deck ? 0 : sim.raiseAt(front.x, front.z);
    const y = deck ? this.deckY : sim.world.heightAt(front.x, front.z) + this.lift;
    this.ease = { x: this.x, y: this.y, z: this.z, h: this.h, tx: front.x, ty: y, tz: front.z, th: this.h, s: 0, seconds, turn: 0, then }; this.state = 'settle';
  }
  freeSpot() { if (this.dipping) { if (this.dipping.who[0] === this) this.dipping.who[0] = null; this.dipping = null; } if (this.spot) { if (this.spot.who[this.slot] === this) this.spot.who[this.slot] = null; this.sim.spotFreed(this.spot); this.spot = null; } }

  stay(h) {
    this.slow = 1;
    if (this.seated || this.lying) { this.speed = 0; this.turn = 0; } else this.want(this.aim, 0, h);
    const k = this.spot?.kind;
    if (k && this.t > this.nextAct && !this.seated && !this.lying) {
      this.nextAct = this.t + 4 + this.sim.random() * 7; const c = this.character;
      if (k === 'chat') { if (this.sim.random() < 0.55) c.play('talk', { fade: 0.4 }); else c.stop?.({ fade: 0.4 }); } else if (k === 'bus' || k === 'phone') { if (this.sim.random() < 0.5) c.play('phone', { fade: 0.4 }); else c.stop?.({ fade: 0.4 }); } else if (k === 'view') { this.glance(this.x + Math.sin(this.h + this.sim.random() * 1.6 - 0.8) * 60, this.y + 2, this.z - Math.cos(this.h + this.sim.random() * 1.6 - 0.8) * 60, 3); }
    }
    if (this.t > this.until) {
      this.until = Infinity;
      if (this.after) { const f = this.after; this.after = null; f(); } else if (this.scripted) return;
      else if (k === 'towel' && this.sim.random() < 0.6 && this.sim.dip(this)) return;
      else if (k && !this.gone && this.sim.staysOn()) this.until = this.t + 30 + 60 * this.sim.random();
      else this.leaveSpot();
    }
  }
  /** Off to the path and on. */
  leaveSpot(quick = false) {
    const spot = this.spot;
    this.standUp(() => {
      this.freeSpot(); const de = this.edge(); let q = null;
      if (spot && de >= 0 && de >> 1 === spot.edge) { this.sim.net.point(de, this.d, this.laneOn(de), PT); q = { x: PT[0], z: PT[1] }; } else q = this.link({ likes: this.group?.likes });
      if (!q) { this.leave(); return; }
      this.go(q.x, q.z, () => (this.fear ? this.startFlee(this.fear) : this.resumeWalk()), { speed: this.fear ? this.flight : this.pace, near: 0.4 });
    }, quick ? 0.35 : 0.7);
  }
  resumeWalk() { if (!this.group) { this.leave(); return; } this.state = 'walk'; this.t = 0; this.stuck = 0; this.slow = 1; const de = this.edge(); this.deckY = de >= 0 && this.sim.net.onDeck(de) ? this.sim.net.deckHeight(de, this.d) : NaN; }
  /** Back to what they did before something short. */
  resume() {
    if (this.scripted) { this.state = 'stay'; this.until = Infinity; this.sim.actorResumed(this); return; }
    if (this.fear) { this.startFlee(this.fear); return; }
    if (!this.group) { const q = this.link(); if (q) this.go(q.x, q.z, () => this.resumeWalk(), { near: 0.4 }); else this.leave(); return; }
    this.resumeWalk();
  }
  arrived() { if (this.onArrive) { const f = this.onArrive; this.onArrive = null; this.state = 'stay'; this.until = Infinity; f(); } else if (!this.scripted) { this.alone(); this.resumeWalk(); } else this.state = 'stay'; }
  /** To be taken away as soon as nobody looks. */
  leave() { this.gone = true; }

  // ---------------------------------------------------------------- reactions
  glance(x, y, z, seconds) { if (this.fear) return; this.look ||= { x, y, z }; this.look.x = x; this.look.y = y; this.look.z = z; this.lookFor = seconds; this.character.lookAt?.(this.look); }
  gesticulate(clip, seconds) { this.character.play(clip, { layer: 'upper', fade: 0.2 }); this.gesture = seconds; }
  busyBody() { return this.state === 'down' || this.state === 'rise' || this.state === 'ride' || !this.alive; }

  /** Run away from a point. */
  startFlee(from, seconds = 9 + 6 * this.sim.random()) {
    if (this.busyBody() || this.state === 'settle') return;
    const first = !this.fear; this.fear = { x: from.x, z: from.z }; if (first) { this.calm = seconds; this.flight = 3.9 + 1.5 * this.sim.random() - (this.preset.startsWith('old') ? 2 : 0); this.sim.fled(this); }
    this.report ||= null; this.visit = null;
    if (this.spot || this.seated || this.lying) { this.leaveSpot(true); return; }
    this.character.stop?.({ fade: 0.15 });
    const { net } = this.sim; let de = this.edge();
    if (de < 0) { const q = this.link({ from: this.fear }); if (q) this.go(q.x, q.z, () => this.startFlee(this.fear), { speed: this.flight, near: 0.6 }); else this.leave(); return; }
    net.project(de, this.x, this.z, this.d, 6, PR); this.d = PR[0];
    net.point(de, this.d, 0, PT); const away = Math.sin(PT[2]) * (this.x - from.x) - Math.cos(PT[2]) * (this.z - from.z);
    if (away < 0) this.reverse({ from: this.fear, cross: 0.5 }); else this.alone({ from: this.fear, cross: 0.5 });
    de = this.edge(); if (!net.isCrossing(de)) this.permit = -1;
    this.state = 'walk'; this.t = 0; this.slow = 1;
  }
  calmDown() { this.fear = null; if (this.group) this.group.from = null; if (this.report && !this.onto) this.call(); }
  /** Stand and phone the police. */
  call() {
    if (this.sim.nowhereToStand(this)) { this.calm = 1.5; this.fear = { x: this.report.x, z: this.report.z }; this.flight = Math.min(this.flight || 3, 3); return; }
    this.state = 'call'; this.t = 0; this.limit = 5.5; this.character.play('phone', { fade: 0.3 }); this.sim.shout(this, 'phone');
  }
  cower(from, seconds = 5) { if (this.busyBody() || this.seated || this.lying || this.onto) return false; this.fear = { x: from.x, z: from.z }; this.flight = 4; this.calm = 8; this.state = 'cower'; this.t = 0; this.limit = seconds; this.character.play('cower', { fade: 0.25 }); return true; }
  /** Hands up before somebody who aims; call it again while it lasts. */
  threatened(from) {
    if (this.busyBody()) return;
    if (this.state === 'hands') { this.t = 0; this.aimAt(from); return; }
    if (this.seated || this.lying || this.state === 'settle') { this.startFlee(from); return; }
    this.freeSpot(); this.sim.takeRod(this); this.fear = { x: from.x, z: from.z }; this.flight = 4.5; this.calm = 10; this.state = 'hands'; this.t = 0; this.limit = 2.5; this.character.play('handsUp', { fade: 0.2 }); this.aimAt(from); this.sim.shout(this, 'hands');
  }
  aimAt(from) { this.h = wrap(this.h + Math.max(-0.2, Math.min(0.2, wrap(headingTo(from.x - this.x, from.z - this.z) - this.h)))); }
  /** Jump out of the way, towards (dx, dz). */
  dodge(dx, dz) {
    if (this.busyBody() || this.seated || this.lying || this.state === 'settle' || this.state === 'dodge') return false;
    if (this.spot) { this.freeSpot(); this.sim.takeRod(this); this.character.stop?.({ fade: 0.1 }); }
    this.after = null; this.target = null; this.aim = headingTo(dx, dz); this.state = 'dodge'; this.t = 0; this.limit = 0.75; this.slow = 1; this.speed = Math.max(this.speed, 1.6); return true;
  }

  /** Fall. @param {{ dx, dz, speed?: number, by?: object, stay?: boolean }} o direction of the push and speed of what hit (m/s) */
  knock({ dx, dz, speed = 4, by = null, stay = speed > 11 }) {
    if (!this.alive || this.state === 'ride') return false;
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const wasDown = this.state === 'down';
    if (this.seated) { this.y -= SEAT; }
    this.seated = this.lying = false; this.freeSpot(); this.sim.takeRod(this); this.ease = null; this.after = null; this.fail = null; this.target = null; this.visit = null; this.steered = false;
    if (this.gesture > 0) { this.gesture = 0; this.character.stop?.({ layer: 'upper' }); }
    if (!this.scripted) { if (this.group) { this.sim.net.project(this.edge(), this.x, this.z, this.d, 6, PR); this.d = PR[0]; if (this.group.members.length > 1) this.alone(); } }
    const v = Math.min(11, 1 + speed * 0.62); this.slide = { x: dx * v, z: dz * v };
    this.state = 'down'; this.t = 0; this.speed = 0; this.turn = 0; this.stays = this.stays || stay; this.limit = this.stays ? 30 : 2.5 + 3 * this.sim.random(); this.report = null;
    if (!wasDown) { const n = this.sim.world.normalAt(this.x, this.z); this.character.play('knockdown', { dir: { x: dx, z: dz }, ground: { x: n[0], y: n[1], z: n[2] }, fade: 0.08 }); }
    this.health = this.stays ? 0 : Math.max(0.1, this.health - speed / 14);
    this.sim.knocked(this, by, speed); return true;
  }
  lie(h) {
    if (this.slide) {
      const s = this.slide; this.x += s.x * h; this.z += s.z * h; const k = Math.exp(-3.2 * h); s.x *= k; s.z *= k;
      this.sim.walls.resolve(this, 0.3); if (Math.hypot(s.x, s.z) < 0.15) this.slide = null; this.level(h);
    }
    if (this.state === 'down') {
      if (this.t < this.limit) return;
      if (this.stays) { if (!this.fading) { this.fading = true; this.character.fadeOut?.(2.5); this.gone = true; this.goneAt = this.age + 2.6; } return; }
      this.state = 'rise'; this.t = 0; this.limit = 2; this.character.play('getUp');
    } else if (this.t > this.limit) {
      this.character.stop?.(); this.limp = 60; this.pace = 0.75; this.fear = null;
      if (this.scripted) { this.resume(); return; }
      if (this.group) this.group.speed = 0.75;
      const q = this.link(); if (q) this.go(q.x, q.z, () => this.resumeWalk(), { near: 0.5 }); else this.leave();
    }
  }

  // ---------------------------------------------------------------- drawing
  /** Pose of the figure between the last two ticks. */
  draw(alpha) {
    if (this.state === 'ride') return;
    const o = this.character.object3D; o.position.set(this.px + (this.x - this.px) * alpha, this.py + (this.y - this.py) * alpha, this.pz + (this.z - this.pz) * alpha);
    o.rotation.y = -(this.ph + wrap(this.h - this.ph) * alpha);
    if (this.seated || this.lying || this.state === 'down' || this.state === 'rise' || this.state === 'settle' || this.state === 'busy') return;
    // Limping: the pace goes up and down with the steps.
    const v = this.limp > 0 && this.speed > 0.1 ? this.speed * (1 + 0.25 * Math.sin(this.age * 6)) : this.speed;
    this.character.setLocomotion(v, this.turn);
  }

  dispose() {
    if (!this.alive) return; this.alive = false; this.sim.takeRod(this);
    this.freeSpot(); this.group?.leave(this); this.group = null; this.dropBody(); this.character.dispose();
  }
  dropBody() { if (this.body) { this.sim.physics.removeBody(this.body); this.body = null; } this.steered = false; }
}
const NEXT = { x: 0, y: 0, z: 0 };

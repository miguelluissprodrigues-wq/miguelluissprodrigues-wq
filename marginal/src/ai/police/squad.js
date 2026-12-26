/**
 * Those on foot: who gets out, who runs after him and how they spread, how they search when he is gone, what they do when he shoots, how long they bother. The arithmetic is in `foot.js`, one person in `officer.js`.
 * Everything it knows comes through `sys` (index.js).
 */
import { FOOT, POLICE, TEMPERS } from '../../content/police.js';
import { Rounds, behind, beside, coverFrom, fanned } from './foot.js';
import { hyp } from './helm.js';

const SPOT = {}; const DIRS = 12;

export class Squad {
  constructor(sys) { this.sys = sys; this.rounds = new Rounds(); this.searching = false; this.said = {}; this.after = []; this.moves = 0; this.alone = 0; }

  /** One of them calls to the others; the same thing not again for so many seconds. */
  call(o, what, apart = 14) { const { sys } = this; const now = sys.ctx.time.now; if (now - (this.said[what] ?? -99) < apart) return; this.said[what] = now; sys.shout(o, what); }

  tick(h) {
    const { sys } = this; const { heat, him, officers, units, player, order, busy } = sys; const { level } = heat; const seen = heat.state === 'seen'; const r = sys.rules; const { officer: O } = POLICE; const missed = sys.missed;
    if (level > 1 && !busy && seen && sys.ticks % 12 === 0) for (const u of units) if (u.fit && u.mode === 'chase' && Math.abs(u.v) < 1.5 && ((!him.vehicle && u.d < 24) || (him.vehicle && him.speed < 1.5 && u.d < 14))) sys.getOut(u);
    const calm = sys.harmless(); const fight = r.arms && !calm && !him.vehicle && player.armed?.clip !== undefined;
    if (seen && this.searching) { this.searching = false; const o = this.nearest(); if (o && o.d < 40 && !him.vehicle) this.call(o, 'found'); }
    if (level > 1 && sys.ticks % 15 === 0) this.line(seen);
    for (let i = officers.length - 1; i >= 0; i--) {                              // backwards: who leaves takes himself out of the list
      const o = officers[i];
      o.tick(h);
      if (!sys.physics.isAlive(o.body)) { sys.dismiss(o, 0); continue; }
      if (o.down || o === order?.officer || o.free) continue;
      if (busy) { if (o.state === 'go') o.stand(Math.atan2(him.x - o.x, o.z - him.z)); continue; }
      if (level === 0) { o.lower(); sys.rest(o, h); continue; }
      if (level === 1) { if (o.post && o.d > 30) sys.rest(o, h); else if (o.unit && !order) sys.getIn(o); else if (o.sees && !him.vehicle && !order?.unit) o.go(him.x, him.z, 3.2, 4); else if (!o.unit) sys.rest(o, h); continue; }
      const away = him.vehicle && (him.speed > 4 || o.d > O.back);
      if (away && o.unit) { o.lower(); sys.getIn(o); continue; }
      if (o.enough) { if (seen && o.d < 9 && !him.vehicle) o.enough = false; else { sys.rest(o, h); continue; } }
      if (seen && o.d < 65) this.at(o, h, fight, calm, r); else this.seek(o, h, missed);
    }
  }

  nearest() { let n = null; for (const o of this.sys.officers) if (!o.down && o.d < (n?.d ?? Infinity)) n = o; return n; }

  /** Who runs after him, the nearest first: four times a second. */
  line(seen) {
    const { sys, after } = this; after.length = 0; if (!seen) return; for (const o of sys.officers) if (!o.down && !o.enough && o.d < 65) after.push(o);
    after.sort((a, b) => a.d - b.d); for (let i = 0; i < after.length; i++) after[i].rank = i;
    if (after.length > 1 && !sys.him.vehicle && sys.him.speed > 3 && after[0].d > 8) this.call(after[1], 'spread', 30);
  }

  /** They have him in sight. */
  at(o, h, fight, calm, r) {
    const { sys } = this; const { him, player, heat } = sys; const { officer: O, fire } = POLICE;
    if (fight) { this.fight(o, h); return; } o.goalOf = ''; o.lower();
    const p = him.vehicle ? sys.beside(o) : him; const close = hyp(p.x - o.x, p.z - o.z); const surrender = sys.hands > 0 && !him.vehicle;
    if (r.arms && !calm && o.shot <= 0 && sys.canFire && o.clear && o.d > fire.from && o.d < fire.to) sys.shoot(o);
    if (o.aim > 0) return;                                                    // between two shots he comes nearer
    const off = r.arms && !him.vehicle && player.armed?.clip !== undefined && o.clear && o.d < fire.apart;      // he has a gun in his hand: nobody walks into it
    if (off || close < (him.vehicle ? 0.8 : 1.15)) o.stand(Math.atan2(him.x - o.x, o.z - him.z));
    else if (o.clear || him.vehicle) {
      if (him.vehicle || surrender) o.go(p.x, p.z, surrender && o.d < 9 ? 3 : 4.6, him.vehicle ? 0.6 : 0.9); else { fanned(o, him, o.rank, SPOT); o.go(SPOT.x, SPOT.z, O.run, 0.9); }
    } else this.follow(o);
    o.watch(o.d < 20 ? him : null);
    if (heat.level <= 2 && !him.vehicle && o.speed > 3.5) { o.run += o.speed * h; if (o.run > TEMPERS[o.temper].far && o.d > 12) { o.enough = true; this.call(o, 'enough', 6); } }      // nobody runs for ever after a small thing
  }

  /**
   * He has a firearm in his hand and uses it: something to stand behind, one of them round his side at a time, nobody nearer than `FOOT.keep`, and a shout for more.
   */
  fight(o, h) {
    const { sys } = this; const { him } = sys; const { fire } = POLICE; o.plan -= h; o.watch(him);
    if (o.shot <= 0 && sys.canFire && o.clear && o.d > 3 && o.d < fire.to && (o.speed < 0.6 || !o.goalOf)) { o.lower(); sys.shoot(o); o.fired++; }
    if (o.aim > 0) return;
    if (o.d > fire.to * 0.95) { if (o.clear) { fanned(o, him, o.rank, SPOT); o.go(SPOT.x, SPOT.z, POLICE.officer.run, 1); } else this.follow(o); o.goalOf = ''; return; }
    if (o.plan <= 0) {
      o.plan = 1.6 + sys.random() * 0.8; const taken = []; let siding = 0; for (const q of sys.officers) if (q !== o && !q.down && q.goalOf) { taken.push(q.goal ?? q); if (q.goalOf === 'side') siding++; }
      const { length } = this.after; const turn = length > 1 && !siding && (o.rank > 0 || o.fired >= FOOT.shots * 2) && o.fired >= FOOT.shots;
      if (turn || (!o.clear && o.blind > 3 && !siding)) {                     // round his side while the others keep him busy
        const hand = o.hand || (o.hand = o.seed % 2 ? 1 : -1); beside(o, him, hand, SPOT);
        if (sys.way(o, SPOT.x, SPOT.z)) { o.fired = 0; o.goalOf = 'side'; o.lower(); o.go(SPOT.x, SPOT.z, POLICE.officer.run, 1); this.call(o, 'side', 12); this.moves++; return; } o.hand = -hand;
      }
      const c = o.goalOf === 'cover' && o.state === 'stand' && o.blind < 3 ? null : coverFrom(o, him, sys.boxes(), taken);
      if (c && sys.way(o, c.x, c.z)) { if (o.goalOf !== 'cover') this.call(o, 'cover', 20); o.goalOf = 'cover'; o.lower(); o.go(c.x, c.z, POLICE.officer.run, 0.5); return; }
    }
    o.blind = o.clear ? 0 : o.blind + h;
    if (o.state === 'go') return;
    if (o.d < FOOT.keep * 0.7 && o.goalOf !== 'cover') { const d = o.d || 1; const x = o.x + ((o.x - him.x) / d) * 5; const z = o.z + ((o.z - him.z) / d) * 5; if (sys.way(o, x, z)) { o.go(x, z, 3.5, 0.6); return; } }      // too near to him in the open
    o.stand(Math.atan2(him.x - o.x, o.z - him.z)); if (o.goalOf === 'cover') o.crouch(true);
  }

  /** Nobody sees him: round the corner he went, then in widening rounds, and behind whatever stands there. */
  seek(o, h, missed) {
    const { sys } = this; const { heat, him } = sys; o.goalOf = ''; o.lower(); const { last, zone } = heat; const from = hyp(last.x - o.x, last.z - o.z);
    if (him.vehicle && sys.known !== 'foot' && o.unit) { sys.getIn(o); return; }
    if (from > 70) { if (o.unit) sys.getIn(o); else sys.rest(o, h); return; }
    if (missed < 2.5 && !this.searching) { this.follow(o); return; }
    if (!this.searching) { this.searching = true; this.rounds.begin(last, this.hides(last)); if (this.rounds.hides.length) this.call(o, 'hide'); for (const q of sys.officers) q.look = null; }
    if (o.unit && zone && heat.bar < 0.35) { sys.getIn(o); return; }           // they give up on foot before they give up at all
    if (!o.look || (o.lookT += h) > FOOT.pace + 4 || o.state === 'stand') {
      if (o.look && o.state === 'stand' && (o.lookFor -= h) > 0) { o.stand(o.look.face + Math.sin(o.lookFor * 2.4) * 1.1); return; }       // he looks about him
      if (o.look?.hide && sys.random() < 0.4) this.call(o, 'clear', 9);
      const q = this.rounds.next(o, Math.min(zone?.r ?? 30, 46)); const free = sys.way(o, q.x, q.z); q.face = Math.atan2(q.x - o.x, o.z - q.z); o.look = q; o.lookT = 0; o.lookFor = 1.2; o.go(q.x, q.z, q.hide ? 4.2 : 3.2, free ? 0.8 : 1.6);
    }
  }

  /** Behind which things could he be? Vehicles round the place, and corners: where a wall ends as one looks round from there. */
  hides(last) {
    const { sys } = this; const out = []; for (const b of sys.boxes()) if (b.vehicle && b.hl > 1.2 && hyp(b.x - last.x, b.z - last.z) < FOOT.hide * 0.75 && out.length < 6) out.push(behind(b, last));
    let prev = null; let first = null;
    for (let i = 0; i <= DIRS; i++) {
      const a = ((i % DIRS) / DIRS) * 6.2832; const d = i === DIRS ? first : sys.wall(last.x, last.z, a, FOOT.hide); first ??= d;
      if (prev !== null && Math.abs(d - prev) > 5 && Math.min(d, prev) > 1.5 && Math.min(d, prev) < FOOT.hide * 0.8) { const near = Math.min(d, prev); const b = a - (d < prev ? 1 : 0) * (6.2832 / DIRS); const r = near + 2.2; out.push({ x: last.x + Math.sin(b) * r, z: last.z - Math.cos(b) * r }); }
      prev = d;
    }
    return out;
  }

  /** The way he went. */
  follow(o) {
    const { sys } = this; const { trail, heat } = sys; const i = trail.near(o.x, o.z, 9);
    if (i < 0) { o.go(heat.last.x, heat.last.z, POLICE.officer.run, 1.5); return; }
    const p = trail.pts[Math.min(trail.pts.length - 1, i + 2)]; o.go(p.x, p.z, POLICE.officer.run, 0.8);
  }
}

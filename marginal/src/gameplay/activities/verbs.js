/** The favours: `deliver drive follow find time bring`. `VERBS[do](favour) → { tick(h, me), goal(), hud(), end?(outcome) }`; a favour ends with `favour.end(outcome)`. */
import { hyp, offset } from './places.js';
import { Ride } from './ride.js';
import { LOOKS } from './things.js';

const FAR = 260;                         // m after which somebody who is followed has shown where he goes

export class Favour {
  /** @param {object} town @param {object} who of `content/acquaintances.js` @param {object} f one of his favours @param {{ actor: object|null, home: object, rng: object, over: (favour) => void }} o */
  constructor(town, who, f, { actor, home, rng, over }) {
    Object.assign(this, { town, who, f, actor, home, rng, over, id: `${who.id}.${f.id}`, t: 0, outcome: null, uses: [], left: null }); this.to = f.to ? town.ctx.world.anchor(f.to) : null;
    if (f.par && this.to) { const w = town.way(home, this.to); this.left = Math.round((w ? w.seconds : hyp(this.to.x - home.x, this.to.z - home.z) / 8) * f.par + 45); }
    this.play = VERBS[f.do](this);
  }
  /** Values for the words. */
  words(more = {}) { const { town, f, who } = this; const t = (k) => town.ctx.t(k); const w = { name: who.name, ...(f.item ? { item: t('activities.item.' + f.item) } : {}), ...(f.to || f.at ? { place: town.placeName(f.to ?? f.at) } : {}), ...more }; const key = JSON.stringify(w); if (key !== this._key) { this._key = key; this._words = w; } return this._words; }
  use(at, key, run, o) { const words = this.words(); const u = this.town.use(at, { key: 'activities.use.' + key, vars: { ...words } }, run, { priority: 3, ...o }); this.uses.push(u); return u; }
  tick(h) { if (this.outcome) return; this.t += h; if (this.left !== null) { this.left -= h; if (this.left <= 0) { this.end('late'); return; } } this.play.tick(h, this.town.me()); }
  goal() { return this.outcome ? null : this.play.goal(); }
  hud() { const q = this.play.hud(); return { title: `activities.who.${this.who.id}.name`, text: 'activities.do.' + q[0], vars: this.words(q[1] ?? {}), ...q[2], ...(this.left !== null ? { timer: Math.max(this.left, 0) } : {}) }; }
  impact(v, dv) { this.play.impact?.(v, dv); }
  hurt(ped, mine) { if (mine && ped === this.actor?.ped) this.end('hurt'); else this.play.hurt?.(ped, mine); }
  end(outcome) { if (this.outcome) return; this.outcome = outcome; for (const u of this.uses) u.remove(); this.play.end?.(outcome); this.over(this); }
}

export const VERBS = {
  /** Something in his hands goes to somebody at a place. */
  deliver(q) {
    const { town, f, to } = q; let drop = town.carry(LOOKS[f.item]); let taker = null; let look = 0; const at = { x: to.x, y: to.y, z: to.z }; let known = false;
    q.use(at, 'give', () => { drop?.(); drop = null; if (taker) { town.gesture(taker, 'wave'); } town.sound('thump', at); q.end('done'); }, { r: 3, when: () => town.me().foot });
    return {
      tick(h, me) { if ((look -= h) > 0) return; look = 0.5; const d = hyp(at.x - me.x, at.z - me.z); if (d > 120) return; if (!known) { const p = town.places.near(to.x, to.z, { reach: 12, r: 0.8 }); if (p) { known = true; at.x = p.x; at.z = p.z; at.y = town.ground(p.x, p.z, to.y); } } if (known && !taker && town.s.vehicles.solidAt(at.x, at.z) && !town.eye.sees(at.x, at.y, at.z, 0.7)) taker = town.person(['casual', 3 + q.rng.int(0, 20)], { ...offset({ ...at, heading: to.heading }, 0, 0), heading: to.heading }, 'activities.someone', 'taker'); },
      goal: () => ({ ...at, r: 2.5, ...(hyp(at.x - town.me().x, at.z - town.me().z) < 60 ? { foot: true } : {}) }), hud: () => [town.me().foot && hyp(at.x - town.me().x, at.z - town.me().z) < 30 ? 'hand' : 'deliver'], end() { drop?.(); if (taker) town.letGo(taker); },
    };
  },
  /** He comes along. */
  drive(q) {
    const { town, to, actor } = q; const ride = new Ride(town, [actor], { to, r: 24 }); actor.stop();
    return { ride, tick(h) { const now = ride.tick(h); if (now === 'there') q.end('done'); else if (now === 'lost') q.end(ride.v?.alive && !ride.v.state?.wrecked ? 'left' : 'wrecked'); else if (now === 'seat' && town.far(actor.position) > 200) q.end('left'); }, goal: () => ride.goal(), hud: () => [ride.in ? 'drive' : 'seat'], impact(v, dv) { if (v === ride.v) ride.impact(dv); }, end() { ride.end(); } };
  },
  /** Somebody walks to a place; the player stays behind him, neither near nor far. */
  follow(q) {
    const { town, f, to, rng } = q; let man = null; let state = 'look'; let look = 0; let near = 0; let far = 0; let walked = 0; let last = null; let on = false;
    const spawn = () => { const { paths } = town.ctx.world; const me = town.me(); const list = paths?.edgesNear(q.home.x, q.home.z, 75) ?? []; const p = [0, 0, 0]; for (let n = 0; n < 5 && list.length; n++) { const e = list[rng.int(0, list.length - 1)]; paths.pointAlong(e, paths.edges.length[e] / 2, p); const d = hyp(p[0] - me.x, p[1] - me.z); if (d < 16 || d > 85) continue; const at = town.places.near(p[0], p[1], { reach: 2 }); if (!at) continue; const y = town.ctx.world.heightAt(at.x, at.z); if (town.eye.sees(at.x, y, at.z, 0.7)) continue; man = town.person([f.who, 40 + rng.int(0, 9), { hat: { kind: 'cap', color: 0xC4683F } }], { ...at, heading: p[2] }, 'activities.someone', 'mark'); last = { x: at.x, z: at.z }; return; } };
    const walk = () => { if (on || !man?.alive || man.down) return; on = true; void man.walkTo({ x: to.x, z: to.z }, { speed: 1.75, near: 3 }).then((ok) => { on = false; if (ok) { walked = FAR; } }); };
    return {
      tick(h, me) {
        if (!man) { if ((look -= h) <= 0) { look = 0.4; spawn(); } if (q.t > 60) q.end('lost'); return; } if (!man.alive) { q.end('lost'); return; } const p = man.position; const d = hyp(p.x - me.x, p.z - me.z);
        if (state === 'look') { if (d < 45 || q.t > 25) { state = 'walk'; walk(); } return; } walk(); walked += Math.min(hyp(p.x - last.x, p.z - last.z), 1); last.x = p.x; last.z = p.z;
        near = d < 6.5 ? near + h : Math.max(0, near - h); far = d > 65 ? far + h : 0; if (near > 3.5) { man.stop(); void man.face(me); town.gesture(man, 'talk'); q.end('seen'); } else if (far > 14 || d > 130) q.end('lost'); else if (walked >= FAR) q.end('done');
      },
      goal: () => (man ? { x: man.position.x, y: man.position.y, z: man.position.z, r: 3, over: true, foot: true, straight: true } : null), hud: () => [near > 0.3 ? 'near' : far > 0 ? 'far' : 'follow'], hurt(ped, mine) { if (ped === man?.ped && mine) q.end('hurt'); }, end() { if (man) town.letGo(man); },
    };
  },
  /** Something lies about near a place; then back with it. */
  find(q) {
    const { town, f, rng, home } = q; const a = town.ctx.world.anchor(f.at); let thing = null; let drop = null; let look = 0; let ping = 0; let warm = 'cold';
    const lay = () => { for (let n = 0; n < 4; n++) { const u = rng.next() * 6.2832; const r = f.r * (0.45 + 0.55 * rng.next()); const p = town.places.near(a.x + Math.sin(u) * r, a.z + Math.cos(u) * r, { reach: 5, r: 0.7 }); if (!p) continue; const y = town.ground(p.x, p.z); if (town.eye.sees(p.x, y, p.z, 0.3) && town.far(p) < 60) continue; thing = town.put(LOOKS[f.item], { ...p, y, heading: u }); q.use(thing, 'pick', () => { thing.remove(); drop = town.carry(LOOKS[f.item]); town.sound('ui.confirm'); q.use(home, 'give', () => { drop?.(); drop = null; q.end('done'); }, { r: 3.2 }); }, { r: 1.9, when: () => thing?.alive && town.me().foot }); return; } };
    return {
      tick(h, me) {
        if (!thing) { if ((look -= h) <= 0 && hyp(a.x - me.x, a.z - me.z) < 110 && town.places.known(a.x, a.z)) { look = 0.5; lay(); } return; } if (!thing.alive) return; const d = hyp(thing.x - me.x, thing.z - me.z); warm = d < 7 ? 'hot' : d < 18 ? 'warm' : d < 36 ? 'cool' : 'cold';
        if ((ping -= h) <= 0) { ping = d < 7 ? 0.7 : 1.6; if (d < 18) town.sound('ui.ping', null, { gain: 0.25 + (18 - d) / 30, pitch: 1.4 - d / 45 }); }
      },
      goal: () => (drop ? { x: home.x, y: home.y, z: home.z, r: 2.5 } : hyp(a.x - town.me().x, a.z - town.me().z) > f.r + 25 ? { x: a.x, y: a.y, z: a.z, r: 12 } : null), hud: () => (drop ? ['bringBack'] : ['find', null, { meter: { label: 'activities.warm.' + warm, value: { cold: 0.1, cool: 0.4, warm: 0.7, hot: 1 }[warm] } }]), end() { drop?.(); if (thing?.alive) town.litter(thing); },
    };
  },
  /** There before the time is up, by any means. */
  time(q) { const { town, to } = q; return { tick(h, me) { if (hyp(to.x - me.x, to.z - me.z) < 14) q.end('done'); }, goal: () => ({ x: to.x, y: to.y, z: to.z, r: 12 }), hud: () => ['time'], end() { void town; } }; },
  /** A vehicle of a certain kind, in one piece, left where he stands. */
  bring(q) {
    const { town, f, home } = q; let v = null; const types = f.types.map((k) => town.ctx.t('activities.type.' + k)).join(' / '); let wait = 0;
    return {
      tick(h, me) {
        if (me.vehicle && f.types.includes(me.vehicle.type)) v = me.vehicle; if ((wait -= h) > 0 || !v) return; wait = 0.3; if (!v.alive || v.state.wrecked) { v = null; return; } const p = town.pose(v); if (me.foot && !me.busy && hyp(p.x - home.x, p.z - home.z) < 18 && Math.abs(v.state.speed) < 0.5 && v.state.health >= (f.least ?? 0.35)) { v.owner = 'activities'; v.locked = true; town.off(v); q.end('done'); }
      },
      goal: () => (v?.alive && town.me().vehicle === v ? { x: home.x, y: home.y, z: home.z, r: 12 } : null), hud: () => (v && town.me().vehicle === v && hyp(town.me().x - home.x, town.me().z - home.z) < 18 ? ['park'] : ['bring', { types }]),
    };
  },
};

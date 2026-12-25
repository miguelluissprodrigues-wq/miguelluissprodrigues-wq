/** People who come along: they walk to the doors when he stops beside them, sit, and get out where he stops. For happenings and favours. */
import { hyp } from './places.js';

const BESIDE = 11;                       // m from the first passenger within which he has to stand
const SEES = 55;                         // m from which they come to a vehicle that stands and waits for them
const WALK = 13;                         // s for the way to the door; whoever is not in by then sits at once
const APART = 22;                        // s he may be out of the vehicle with somebody waiting in it

export class Ride {
  /** @param {object} town @param {object[]} who Actors @param {{ to: { x, z, y? }, r?: number, only?: object }} o `only`: this vehicle and no other */
  constructor(town, who, { to, r = 14, only = null }) { Object.assign(this, { town, who, to, r, only, state: 'seat', v: null, t: 0, apart: 0, comfort: 1, speed: 0, heading: 0, rough: 0 }); this.tight = 0; }
  get in() { return this.state !== 'seat' && this.state !== 'board'; }

  /** Free seats beside the driver, enough for all, or null. */
  seats(v) { const free = []; v.seats.forEach((s, i) => { if (i && !s.occupant) free.push(i); }); return free.length >= this.who.length ? free : null; }

  tick(h) {
    const { town, who } = this; const me = town.me(); const { player } = town.s;
    if (this.state === 'seat') {
      this.tight = 0; const v = me.vehicle; const a = who[0].position; const far = hyp(a.x - me.x, a.z - me.z);
      if (!v || (this.only && v !== this.only) || Math.abs(me.speed) > 0.8 || player.state !== 'vehicle' || far > SEES) { if (this.called) { this.called = null; for (const p of who) if (p.alive) p.stop(); } return this.state; }
      const free = this.seats(v); if (!free) { this.tight = 1; return this.state; }
      if (far > BESIDE) { if (!this.called || hyp(this.called.x - me.x, this.called.z - me.z) > 5) { this.called = { x: me.x, z: me.z }; who.forEach((p, i) => { town.still(p); const at = town.beside(v, i % 2 ? 2.6 : -2.6, -1); if (at) void p.runTo(at, { speed: 3, near: 1.5 }); }); } return this.state; }
      this.called = null;
      this.v = v; this.state = 'board'; this.t = 0; who.forEach((p, i) => { town.still(p); const seat = this.at?.[i] ?? free[i]; p.seatNo = seat; void p.enterVehicle(v, seat); });
    } else if (this.state === 'board') {
      this.t += h; const { v } = this; if (!v.alive || me.vehicle !== v) { this.back(); return this.state; }
      if (Math.abs(me.speed) > 2.5) { this.back(); return this.state; }
      if (this.t > WALK) for (const p of who) if (!p.vehicle && p.alive && !p.down) p.sitIn(v, p.seatNo);
      if (who.every((p) => p.vehicle === v)) { this.state = 'ride'; this.speed = me.speed; this.heading = me.heading; }
    } else if (this.state === 'ride') {
      const { v } = this; if (!v.alive || v.state?.wrecked) { this.state = 'lost'; return this.state; }
      const away = me.vehicle !== v; this.apart = away ? this.apart + h : 0; if (away && (this.apart > APART || hyp(me.x - (v.body.translation().x), me.z - v.body.translation().z) > 70)) { this.state = 'lost'; return this.state; }
      if (!away) this.feel(h, me);
      if (!away && Math.abs(me.speed) < 0.7 && hyp(me.x - this.to.x, me.z - this.to.z) < this.r) { this.state = 'out'; void Promise.all(who.map((p) => (p.vehicle ? p.exitVehicle() : true))).then(() => { this.state = 'there'; }); }
    }
    return this.state;
  }
  /** They were on their way to the doors, and he drove off. */
  back() { for (const p of this.who) if (p.vehicle) void p.exitVehicle(); else if (p.alive) p.stop(); this.state = 'seat'; this.v = null; }

  /** Hard driving: how much the passengers are thrown about; `comfort` 1…0. */
  feel(h, me) {
    if (!(h > 0)) return; const along = Math.abs(me.speed - this.speed) / h; const turn = Math.abs(Math.atan2(Math.sin(me.heading - this.heading), Math.cos(me.heading - this.heading))) / h; this.speed = me.speed; this.heading = me.heading;
    const a = Math.min(Math.hypot(Math.min(along, 14), Math.min(turn, 3) * Math.abs(me.speed)), 16); this.smooth = (this.smooth ?? 0) + (a - (this.smooth ?? 0)) * Math.min(h * 6, 1); const over = this.smooth - 5; if (over > 0) { this.comfort = Math.max(0, this.comfort - over * 0.018 * h); this.rough += h; }
  }
  /** A blow: m/s by which it changed the speed. */
  impact(dv) { if (this.state === 'ride' && dv > 0.7) { this.comfort = Math.max(0, this.comfort - Math.min(0.05 * dv, 0.35)); this.rough += 1; } }

  goal() { if (this.state === 'ride') return { x: this.to.x, z: this.to.z, y: this.to.y, r: this.r }; if (this.state === 'seat') { const p = this.only && !this.town.me().vehicle ? this.town.pose(this.only) : this.who[0]?.position; return p && { x: p.x, y: p.y, z: p.z, r: 2.5, over: true, foot: !this.town.me().vehicle, top: 2 }; } return null; }
  /** All of them out, wherever they are. */
  end() { for (const p of this.who) if (p.vehicle?.alive) void p.exitVehicle(); }
}

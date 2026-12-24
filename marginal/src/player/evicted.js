/**
 * Drivers who were pulled out of their vehicles: out through the door, a stumble, a look at who did it, and away, running or
 * on foot. As soon as they go they become people of `peds` when that system exists; without it they find their own way here.
 */
import { angleTo, clamp, headingOf, share } from './util.js';

const OUT = 0.56;                       // s, clip of getting out
const PUSHED = 0.42;                    // s
const PUSH = 1.25;                      // m to the side
const GONE = 55;                        // m from the player: he may dissolve
const LONGEST = 40;                     // s
const AHEAD = 2.2;                      // m looked ahead for walls

export class Evicted {
  /** @param {object} o `{ ctx, physics, position() → { x, y, z } of the player, own() → his Character, never to be sent away }` */
  constructor(o) { Object.assign(this, o); this.list = []; }

  /**
   * @param {object} vehicle @param {object} out see `Cabin`: the place at the door
   * @param {number} seed the same person for the same vehicle
   */
  add(vehicle, out, seed) {
    const { ctx } = this;
    const { characters } = ctx.systems;
    if (!characters) return null;
    const { service, wheels } = vehicle.spec;
    const preset = wheels === 2 ? 'biker' : { police: 'police', ambulance: 'paramedic' }[service] || characters.pickPreset('street', ctx.rng.value('player.driver', seed));
    let who = vehicle.driver;
    if (!who?.object3D || !who.play || who.actor || who === this.own()) who = characters.create({ seed: seed % 40, preset });
    characters.root.add(who.object3D);
    const o = who.object3D;
    o.position.set(out.x, out.y, out.z);
    o.rotation.set(0, -out.heading, 0);
    const { seat, door } = out;
    const p = { who, preset, seed: seed % 40, x: out.x, y: out.y, z: out.z, h: out.heading, side: out.side, t: 0, phase: 'out', runs: ctx.rng.value('player.runs', seed) < 0.65, want: 0, look: 0, speed: 0 };
    if (wheels === 2) who.play('hit', { fade: 0.1 });
    else who.play('exitCar', { side: door.side > 0 ? 'R' : 'L', fade: 0, speed: 1.5 / OUT, seat: { x: seat.x - door.x, y: seat.y - out.ground, z: 0 } });
    this.list.push(p);
    return who;
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) if (!this._one(this.list[i], dt)) this.list.splice(i, 1);
  }

  _one(p, dt) {
    const { who } = p;
    if (!who.alive) return false;
    p.t += dt;
    const me = this.position();
    if (p.phase === 'out') {
      if (p.t < OUT) return true;
      p.phase = 'pushed'; p.t = 0;
      who.play('hit', { fade: 0.12 });
    }
    if (p.phase === 'pushed') {
      const k = Math.min(p.t / PUSHED, 1); const rate = (2 * (1 - k)) / PUSHED;
      // Away from the car, and forward: he stands behind the door.
      const sx = Math.cos(p.h) * p.side + Math.sin(p.h) * 0.45; const sz = Math.sin(p.h) * p.side - Math.cos(p.h) * 0.45;
      if (!this._wall(p, headingOf(sx, sz), 0.7)) { p.x += sx * PUSH * rate * dt * 0.9; p.z += sz * PUSH * rate * dt * 0.9; }
      this._put(p);
      if (p.t < PUSHED) return true;
      p.phase = 'stands'; p.t = 0;
      who.lookAt({ x: me.x, y: me.y + 1.5, z: me.z });
      if (!p.runs) who.play('handsUp', { layer: 'upper', fade: 0.2 });
    }
    if (p.phase === 'stands') {
      if (p.t < (p.runs ? 0.35 : 1.3)) return true;
      p.phase = 'goes'; p.t = 0;
      who.lookAt(null); who.stop({ layer: 'upper', fade: 0.3 });
      p.want = headingOf(p.x - me.x, p.z - me.z);
      if (this._toPeds(p)) return false;
    }
    p.look -= dt;
    if (p.look <= 0) {
      p.look = 0.25;
      if (this._wall(p, p.want, AHEAD)) {
        for (const a of [0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) if (!this._wall(p, p.want + a, AHEAD)) { p.want += a; break; }
      }
      const d = Math.hypot(me.x - p.x, me.z - p.z);
      if (!p.fading && (d > GONE || p.t > LONGEST)) { p.fading = true; who.fadeOut(1.2).then(() => { if (who.alive) who.dispose(); }); }
    }
    const before = p.h;
    p.h += clamp(angleTo(p.h, p.want) * share(6, dt), -6 * dt, 6 * dt);
    p.speed += ((p.runs && p.t < 14 ? 4.8 : 1.5) - p.speed) * share(5, dt);
    p.x += Math.sin(p.h) * p.speed * dt; p.z -= Math.cos(p.h) * p.speed * dt;
    this._put(p);
    who.setLocomotion(p.speed, dt > 0 ? angleTo(before, p.h) / dt : 0);
    return true;
  }

  _put(p) {
    const y = this.physics.groundAt(p.x, p.z, p.y + 0.9);
    p.y += (y - p.y) * 0.3;
    p.who.object3D.position.set(p.x, p.y, p.z);
    p.who.object3D.rotation.y = -p.h;
  }

  /** Something solid, water or a drop in that direction? */
  _wall(p, h, reach) {
    const { STATIC, VEHICLE } = this.physics.GROUPS;
    const dx = Math.sin(h); const dz = -Math.cos(h);
    if (this.physics.raycast({ x: p.x, y: p.y + 0.8, z: p.z }, { x: dx, y: 0, z: dz }, reach, STATIC | VEHICLE)) return true;
    return this.physics.groundAt(p.x + dx * reach, p.z + dz * reach, p.y + 1.2) < Math.max(p.y - 1.4, 0.1);
  }

  /** Hand him to the pedestrians: the same person at the same place. */
  _toPeds(p) {
    const { peds } = this.ctx.systems;
    if (!peds?.spawnScripted) return false;
    try {
      const actor = peds.spawnScripted(p.preset, { x: p.x, y: p.y, z: p.z, heading: p.h, seed: p.seed });
      p.who.dispose();
      const goal = { x: p.x + Math.sin(p.want) * 26, z: p.z - Math.cos(p.want) * 26 };
      const go = p.runs ? actor.runTo(goal, { speed: 4.6 }) : actor.walkTo(goal);
      go.then(() => { if (actor.alive) actor.release(); });
      return true;
    } catch (error) {
      this.ctx.debug.error('player', error, 'driver to peds');
      return false;
    }
  }

  /** All of them, at once (teleport, dispose). */
  clear() { for (const p of this.list.splice(0)) if (p.who.alive) p.who.dispose(); }
}

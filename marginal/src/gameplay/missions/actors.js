/**
 * People of the story while they are needed: they stand, look at the player, walk short ways in a straight line, sit in a vehicle, speak. Bodies are those of `characters`; no colliders.
 * `peds` is not asked: its people live by its own rules, these only by the mission.
 */
import { castOf } from '../../content/missions/cast.js';
import { headingOf } from '../../player/util.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const LOOK = 9;                          // m within which somebody turns his head to the player

export class Actor {
  /** @param {object} ctx @param {string} key of `CAST` or `CAST_SAGA` @param {{ x: number, z: number, heading: number }} at */
  constructor(ctx, key, at) {
    this.def = null; this.settled = true;   // see `Stage.settle`
    this.ctx = ctx; this.key = key; this.cast = castOf(key); this.trail = false; this.x = at.x; this.z = at.z; this.heading = at.heading; this.home = { ...at };
    this.y = at.y ?? ctx.world.heightAt(at.x, at.z); this.solid = false;
    this.goal = null; this.speed = 0; this.vehicle = null; this.talking = 0; this.alive = true; this.look = 0;
    const { preset, seed = 1, outfit } = this.cast;
    // Drawn like the player, not like the crowd: on Low only two people near by have a mesh of their own, and whoever he talks to must be one of them.
    this.person = ctx.systems.characters?.create({ preset, seed, hero: key !== 'guard', ...(outfit ? { outfit } : {}) }) ?? null; this.gaze = { x: 0, y: 0, z: 0 };
    this.pose();
  }

  /** Walk to a point; null: back home. @param {{ x: number, z: number }|null} to @param {{ speed?: number, stop?: number, run?: Function }} [o] `stop`: m before it, `run`: when he is there */
  walk(to, { speed = 1.5, stop = 0.4, run } = {}) { this.goal = { x: (to ?? this.home).x, z: (to ?? this.home).z, face: to ? null : this.home.heading, speed, stop, run }; }

  /** Stand somewhere at once: only while nobody looks. */
  place(at) { this.x = at.x; this.z = at.z; this.heading = at.heading ?? this.heading; this.y = at.y ?? this.ctx.world.heightAt(at.x, at.z); this.home = { ...at }; this.goal = null; this.solid = false; this.pose(); }

  /** Into a seat of a vehicle, at once. */
  sit(vehicle, seat = 1) {
    this.vehicle = vehicle; this.goal = null;
    const s = vehicle.seats[seat]; this.seat = s;
    if (!this.person) return;
    vehicle.object3D.add(this.person.object3D);
    this.person.object3D.position.set(s.x, s.y, s.z); this.person.object3D.rotation.set(0, 0, 0);
    this.person.play('sit', { fade: 0, floor: 0.33 });
    this.person.object3D.visible = this.ctx.config.quality !== 'low' || vehicle.spec.class === 'classic' || vehicle.spec.wheels < 4;
  }

  /** Out on his side of the vehicle. */
  rise() {
    const v = this.vehicle; if (!v) return;
    this.vehicle = null;
    const p = v.object3D.position; const h = headingOf(v.forward.x, v.forward.z); const side = this.seat.x < 0 ? -1 : 1; const w = side * (v.spec.dims.width / 2 + 0.7);
    this.x = p.x + Math.cos(h) * w; this.z = p.z + Math.sin(h) * w; this.y = p.y; this.heading = h; this.solid = false;
    if (!this.person) return;
    this.ctx.systems.characters.root.add(this.person.object3D); this.person.object3D.visible = true; this.person.stop({ fade: 0 }); this.pose();
  }

  /** Move the lips and the hands for so long. */
  speak(seconds) { this.talking = seconds; if (this.person && !this.vehicle && !this.goal) this.person.play('talk', { layer: 'upper' }); }

  get position() { return this; }

  tick(h, player) {
    if (this.talking > 0 && (this.talking -= h) <= 0) this.person?.stop({ layer: 'upper' });
    if (this.vehicle) {
      if (!this.vehicle.alive) { this.vehicle = null; this.person?.object3D.removeFromParent(); this.alive = false; return; }
      const p = this.vehicle.object3D.position; this.x = p.x; this.y = p.y; this.z = p.z; return;
    }
    const { physics, vehicles } = this.ctx.systems;
    let turn = 0; const before = this.heading; let want = this.home.heading;
    const near = player ? Math.hypot(player.x - this.x, player.z - this.z) : Infinity;
    // He comes along: always a few steps behind.
    if (this.trail && player && near > 3.4 && (!this.goal || Math.hypot(this.goal.x - player.x, this.goal.z - player.z) > 1.5)) this.walk(player, { stop: 2.4, speed: near > 14 ? 4 : near > 7 ? 2.8 : 1.7 });
    if (this.goal) {
      const dx = this.goal.x - this.x; const dz = this.goal.z - this.z; const d = Math.hypot(dx, dz);
      if (d <= this.goal.stop) { const { run, face } = this.goal; this.goal = null; this.speed = 0; if (face !== null) want = face; else this.home = { x: this.x, z: this.z, heading: this.heading }; run?.(); } else {
        want = headingOf(dx, dz); this.speed = Math.min(this.goal.speed, this.speed + h * 3);
        const k = Math.max(0, Math.cos(wrap(want - this.heading))); const l = Math.min(this.speed * h * k, d); this.x += (dx / d) * l; this.z += (dz / d) * l;
      }
    } else { this.speed = 0; if (near < 6 && !this.guard) want = headingOf(player.x - this.x, player.z - this.z); }
    const off = wrap(want - this.heading); this.heading += Math.min(Math.max(off, -3 * h), 3 * h); turn = (this.heading - before) / h;
    if (near < 160 && (this.speed > 0.05 || !this.solid || (this.look -= h) <= 0)) {
      this.look = 0.5;                   // who stands is looked at twice a second only
      if (vehicles?.solidAt(this.x, this.z)) { const y = physics.groundAt(this.x, this.z, this.y + 1.6); if (Number.isFinite(y)) this.y = this.solid ? this.y + Math.min(Math.max(y - this.y, -4 * h), 4 * h) : y; this.solid = true; } else this.solid = false;
    }
    if (this.person) {
      this.person.setLocomotion(this.speed, Math.abs(turn) > 0.3 ? turn : 0);
      // Always at something: one who looks at nothing would look where the camera looks, as the player does.
      const { gaze } = this; if (near < LOOK && !this.guard) { gaze.x = player.x; gaze.y = player.y + 1.6; gaze.z = player.z; } else { gaze.x = this.x + Math.sin(this.heading) * 6; gaze.y = this.y + 1.5; gaze.z = this.z - Math.cos(this.heading) * 6; } this.person.lookAt(gaze);
    }
  }

  pose() { if (!this.person || this.vehicle) return; const o = this.person.object3D; o.position.set(this.x, this.y, this.z); o.rotation.y = -this.heading; }

  dispose() { this.alive = false; if (this.person?.alive) this.person.dispose(); }
}

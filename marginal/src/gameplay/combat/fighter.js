/**
 * An armed person who is not of the police: a guard, one of Caixão's men. He stands or walks his round, notices, keeps the distance that suits his weapon,
 * sidesteps, goes behind a wall or a car when he is hit or has to load, and gives up when he is hurt badly or left alone. Shots go through `combat.fire`.
 */
import { ENEMY, PEOPLE, WEAPONS, WOUND } from '../../content/weapons.js';
import { bearing, clamp, wrap } from './rules.js';

const at = { x: 0, y: 0, z: 0 }; const A = { x: 0, y: 0, z: 0 }; const D = { x: 0, y: 0, z: 0 }; const STEP = { x: 0, y: 0, z: 0 };
const FEEL = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3];
let serial = 0;

export class Fighter {
  /**
   * @param {object} sys `{ ctx, physics, combat, random, target(), allies(fighter) }`
   * @param {{ x, z, y?, heading?, preset?, outfit?, seed?, weapon?, ammo?, health?, skill?, hostile?, post?: { x, z }[], name? }} o
   */
  constructor(sys, { x, z, y, heading = 0, preset = 'guard', outfit, seed = ++serial, weapon = 'pistol', ammo, health = ENEMY.health, skill = ENEMY.skill, hostile = true, post = null, name = null }) {
    Object.assign(this, { sys, id: ++serial, x, z, heading, health, full: health, skill, hostile, post, name, weapon });
    const { ctx, physics } = sys;
    this.y = Number.isFinite(y) ? y : physics.groundAt(x, z);
    /** 'guard' 'notice' 'fight' 'cover' 'seek' 'yield' 'leave' 'down' 'gone' */
    this.state = 'guard'; this.t = 0; this.alive = true; this.provoked = false;
    this.speed = 0; this.vx = 0; this.vz = 0; this.fall = 0; this.out = { x: 0, y: 0, z: 0, grounded: true };
    this.side = seed % 2 ? 1 : -1; this.turnAt = 1; this.sees = false; this.unseen = 0; this.last = { x, z }; this.leg = 0; this.spot = null; this.burst = 0; this.rest = 0.5; this.beat = serial % 6; this.bias = 0; this.lies = 0; this.coverIn = 0; this.lame = false; this.knee = 0; this.maimed = false; this.low = this.hid = false;
    this.who = ctx.systems.characters?.create({ preset, seed, ...(outfit ? { outfit } : {}) }) ?? null;
    this.height = this.who?.height ?? 1.78;
    this.body = physics.createCharacterBody(this.height, { x, y: this.y + 0.03, z, heading, entity: this });
    if (this.who) physics.addInterpolated(this.body, this.who.object3D);
    this.position = { x, y: this.y, z }; this.ray = { exclude: this.body, out: {} }; this.eye = { x: 0, y: 0, z: 0 };
    if (weapon !== 'fists') sys.combat.give(this, weapon, ammo ?? (WEAPONS[weapon].clip ?? 0) * 6);
  }

  get character() { return this.who; }

  get down() { return this.state === 'down'; }

  /** Does he want to hurt the player now? */
  get threat() { return this.alive && this.hostile && ['notice', 'fight', 'cover', 'seek'].includes(this.state); }

  _to(state) { this.state = state; this.t = 0; }

  /** Somebody has given him cause. */
  provoke(from = null) {
    if (!this.alive || this.down || this.state === 'yield' || this.state === 'leave') return;
    this.hostile = true; if (from) { this.last.x = from.x; this.last.z = from.z; }
    if (this.state === 'guard') { this._to('notice'); this.unseen = 0; }
  }

  /** For good. */
  get dead() { return this.state === 'down' && this.lies === Infinity; }

  /** @returns {boolean} whether he fell */
  hurt(amount, dir = null, speed = 2.5, by = null, drops = false) {
    if (!this.alive || this.dead) return false;
    if (this.down) {                                                              // he lies there already: only the end of him is news
      this.health -= amount; if (this.health > 0) return false;
      this.lies = Infinity; this.t = 0; if (this.rising > 0) { this.rising = 0; this._drop(false); } return true;
    }
    this.health -= amount; this.provoke(by?.position ?? null);
    if (this.health > 0 && speed < 3.6) {
      this.who?.play('hit', { fade: 0.06, layer: this.speed > 1 || this.state !== 'guard' ? 'upper' : 'full' }); this.rest = Math.max(this.rest, 0.45); this.burst = 0;
      if (this.state === 'fight') this.coverIn = 0;
      return false;
    }
    this._to('down'); this.lies = this.health <= 0 ? Infinity : ENEMY.lie; this.rising = 0;
    this.vx = (dir?.x ?? 0) * speed; this.vz = (dir?.z ?? 0) * speed;
    this._drop(drops);
    return true;
  }

  /** The picture of the fall. */
  _drop(drops) {
    const n = this.sys.ctx.world.normalAt(this.x, this.z);
    this.who?.stop({ layer: 'upper', fade: 0.1 }); this.who?.lookAt(null);
    this.who?.play(drops && this.sys.ctx.systems.characters?.clips?.includes('collapse') ? 'collapse' : 'knockdown', { dir: { x: this.vx || Math.sin(this.heading), z: this.vz || -Math.cos(this.heading) }, ground: { x: n[0], y: n[1], z: n[2] }, fade: 0.08 });
  }

  /** Free line from his eyes to a point? */
  _free(x, y, z) {
    const { physics } = this.sys; const { STATIC, TERRAIN, VEHICLE } = physics.GROUPS; A.x = this.x; A.y = this.y + 1.5; A.z = this.z; D.x = x - A.x; D.y = y - A.y; D.z = z - A.z;
    const l = Math.hypot(D.x, D.y, D.z); if (l < 0.6) return true;
    const own = this.sys.target().vehicle; const hit = physics.raycast(A, D, l - 0.35, STATIC | TERRAIN | VEHICLE, this.ray);
    return !hit || (own && hit.tag.entity === own);
  }

  _look(him) {
    this.dist = Math.hypot(him.x - this.x, him.z - this.z);
    const seen = this.dist < ENEMY.sight * (this.state === 'guard' ? 1 : 1.6) && (this.state !== 'guard' || Math.abs(wrap(bearing(him.x - this.x, him.z - this.z) - this.heading)) < ENEMY.cone || this.dist < 4) && !him.gone && this._free(him.x, him.y + 1.2, him.z);
    this.sees = seen; if (seen) { this.last.x = him.x; this.last.z = him.z; }
  }

  /** A place near him that something solid hides from the target; null: none. */
  _cover(him) {
    const { physics } = this.sys; const { STATIC, VEHICLE, TERRAIN } = physics.GROUPS; let best = null; let least = Infinity;
    const [near, far] = ENEMY.cover;
    for (let i = 0; i < 16; i++) {
      const a = i * 2.399 + this.id; const r = near + ((far - near) * ((i * 7) % 16)) / 16; const x = this.x + Math.sin(a) * r; const z = this.z - Math.cos(a) * r;
      const to = Math.hypot(him.x - x, him.z - z); if (to < 4.5) continue;
      const y = physics.groundAt(x, z, this.y + 1.2); if (Math.abs(y - this.y) > 0.9) continue;
      A.x = him.x; A.y = him.y + 1.35; A.z = him.z; D.x = x - A.x; D.y = y + 1 - A.y; D.z = z - A.z;
      const l = Math.hypot(D.x, D.y, D.z); const hit = physics.raycast(A, D, l - 0.3, STATIC | VEHICLE | TERRAIN); if (!hit) continue;
      const gap = l - hit.distance; if (gap > 3.5) continue;                        // behind it, not anywhere beyond it
      A.x = this.x; A.y = this.y + 0.7; A.z = this.z; D.x = x - this.x; D.y = 0; D.z = z - this.z; if (physics.raycast(A, D, r, STATIC | VEHICLE, this.ray)) continue;
      const cost = r + gap * 0.8 + Math.abs(to - ENEMY.keep[this._arm()]) * 0.15; if (cost < least) { least = cost; best = { x, z }; }
    }
    return best;
  }

  _arm() { return this.sys.combat.armed(this)?.id ?? 'fists'; }

  /** Velocity towards a point, round what is in the way. */
  _go(x, z, pace, near = 0.4) {
    const dx = x - this.x; const dz = z - this.z; const l = Math.hypot(dx, dz); if (l < near) return true;
    const to = bearing(dx, dz) + this.bias; const v = Math.min(pace, l * 2.5); this.wx = Math.sin(to) * v; this.wz = -Math.cos(to) * v;
    if ((this.beat + 3) % 6 === 0) {
      const { physics } = this.sys; const { STATIC, VEHICLE } = physics.GROUPS; const reach = Math.min(l, 1.6); const h = bearing(dx, dz); let free = 0; let most = -1;
      A.x = this.x; A.y = this.y + 0.6; A.z = this.z; D.y = 0;
      for (const a of FEEL) { D.x = Math.sin(h + a); D.z = -Math.cos(h + a); const hit = physics.raycast(A, D, reach, STATIC | VEHICLE, this.ray); const k = (hit ? hit.distance / reach : 1) - Math.abs(a) * 0.1; if (k > most) { most = k; free = a; } if (!hit) break; }
      this.bias = free;
    }
    return false;
  }

  tick(h) {
    const { sys } = this; const { physics } = sys; if (!this.alive || !physics.isAlive(this.body)) return;
    const p = this.body.translation(at); this.x = this.position.x = p.x; this.y = this.position.y = p.y; this.z = this.position.z = p.z;
    this.t += h; this.beat++; this.rest = Math.max(0, this.rest - h);
    const him = sys.target(); this.wx = this.wz = 0; let face = null;
    if (this.state === 'down') { this._lying(h); face = null; } else {
      if (this.beat % 6 === 0) this._look(him);
      this.unseen = this.sees ? 0 : this.unseen + h; this.coverIn -= h;
      face = this._mind(h, him);
    }
    const low = this.state === 'cover' && this.hid; if (low !== this.low) { this.low = low; this.who?.setCrouch?.(low ? 1 : 0); }     // behind what hides him he bends down
    this._move(h, face);
  }

  /** What to do. @returns {number|null} heading to face; null: where he goes */
  _mind(h, him) {
    const { combat } = this.sys; const to = bearing(him.x - this.x, him.z - this.z); const arm = combat.armed(this);
    switch (this.state) {
      case 'guard': {
        if (this.hostile && this.sees) { this._to('notice'); return to; }
        if (this.post?.length > 1) { const q = this.post[this.leg % this.post.length]; if (this._go(q.x, q.z, ENEMY.walk, 0.6)) { this.leg++; this.t = 0; } }
        return this.post?.length > 1 ? null : this.heading;
      }
      case 'notice':
        if (this.t > ENEMY.notice) { this._to('fight'); this.sys.said?.(this, 'guard'); this.rest = 0.25; this.turnAt = 0.8; }
        return this.sees ? to : bearing(this.last.x - this.x, this.last.z - this.z);
      case 'fight': {
        if (him.gone) { this._calm(); return null; }
        const left = this.sys.allies(this);
        if (this.health < this.full * ENEMY.giveUp || (left.were > 2 && left.now === 0 && this.health < this.full * 0.7)) { this._yield(); return to; }
        if (!this.sees && this.unseen > 1.4) { this._to('seek'); return null; }
        const gun = arm && arm.def.kind === 'gun';
        if (gun && arm.empty) combat.disarm(this, { id: arm.id });
        if (gun && arm.dry) combat.reload(this);
        if (this.coverIn <= 0 && gun && (arm.dry || this.health < this.full) && this.sees) {
          this.coverIn = 5; const c = this._cover(him); if (c) { this.spot = c; this._to('cover'); this.hideFor = ENEMY.hide[0] + this.sys.random() * (ENEMY.hide[1] - ENEMY.hide[0]); return null; }
        }
        const id = this._arm(); const keep = ENEMY.keep[id]; const d = this.dist ?? 20; const s = Math.sin(to); const k = -Math.cos(to);
        const melee = keep < 2; const slack = melee ? 0.15 : 2.5; let ahead = d > keep + slack ? 1 : d < keep - slack && !melee ? -0.7 : 0;
        if (this.t > this.turnAt) { this.turnAt = this.t + 1.1 + this.sys.random() * 1.6; this.side = -this.side; }
        const pace = ahead > 0 && d > keep + 5 ? ENEMY.run : ENEMY.strafe * (melee && ahead ? 2.4 : 1);
        const calm = this.aiming > 0 && !melee ? 0.35 : 1; const across = melee ? 0.25 : ahead ? 0.55 : 1;
        if (melee && ahead) { this._go(him.x, him.z, ENEMY.run, keep); } else { this.wx = (s * ahead - k * -0 + Math.cos(to) * this.side * across) * pace * calm; this.wz = (k * ahead + Math.sin(to) * this.side * across) * pace * calm; this._edges(); }
        this._attack(h, him, id, d, to);
        return ahead > 0 && d > keep + 5 ? null : to;
      }
      case 'cover': {
        const there = this._go(this.spot.x, this.spot.z, ENEMY.run, 0.5);
        this.hid = Boolean(there); if (there || this.t > 3.5) { combat.reload(this); this.hideFor -= h; if (this.hideFor <= 0 && !(arm?.loading > 0)) { this._to('fight'); this.coverIn = 4 + this.sys.random() * 3; } return to; }
        return null;
      }
      case 'seek': {
        if (this.sees) { this._to('fight'); return to; }
        if (this.unseen > ENEMY.forget || him.gone) { this._calm(); return null; }
        combat.reload(this); this._go(this.last.x, this.last.z, 2.6, 1.2); return null;
      }
      case 'yield': if (this.t > 9) { this.who?.stop({ layer: 'upper', fade: 0.4 }); this._to('leave'); } return to;
      case 'leave': this._go(this.x + (this.x - him.x) * 2, this.z + (this.z - him.z) * 2, 1.7); if (this.t > 14) this.leave(1.5); return null;
      default: return null;
    }
  }

  /** Never sideways over an edge or into a wall. */
  _edges() {
    if (this.beat % 4) { if (this.stop) this.wx = this.wz = 0; return; }
    const v = Math.hypot(this.wx, this.wz); this.stop = false; if (v < 0.2) return;
    const { physics } = this.sys; const x = this.wx / v; const z = this.wz / v; A.x = this.x; A.y = this.y + 0.6; A.z = this.z; D.x = x; D.y = 0; D.z = z;
    if (Math.abs(physics.groundAt(this.x + x * 0.8, this.z + z * 0.8, this.y + 1) - this.y) > 0.6 || physics.raycast(A, D, 0.8, physics.GROUPS.STATIC | physics.GROUPS.VEHICLE, this.ray)) { this.side = -this.side; this.turnAt = this.t + 1.2; this.stop = true; this.wx = this.wz = 0; }
  }

  /** A leg gives way: he is on his knee for a moment, and limps from then on. */
  buckle(limb) {
    this.lame = true; this.knee = 1.6; this.burst = 0; this.rest = Math.max(this.rest, 1.2);
    if (this.sys.ctx.systems.characters?.clips?.includes('buckle')) { this.who?.stop({ layer: 'upper', fade: 0.1 }); this.who?.play('buckle', { fade: 0.08, side: limb?.endsWith('R') ? 'R' : 'L' }); }
  }

  /** An arm hangs: he aims badly; the right one lets go of what it held. */
  maim(right) { this.maimed = true; if (right) this.sys.combat.drop(this); }

  _attack(h, him, id, d, to) {
    const { combat, random } = this.sys; const def = WEAPONS[id]; const [shots, rest] = ENEMY.burst[id];
    this.aiming = this.sees && d < def.reach * 0.8 ? (this.aiming ?? 0) + h : 0;
    if (this.rest > 0 || !this.sees || Math.abs(wrap(to - this.heading)) > 0.3) return;
    if (def.kind === 'melee') { if (d < def.reach + 0.2 && combat.strike(this, him.entity)) this.rest = rest * (0.8 + 0.5 * random()); return; }
    if (this.aiming < 0.35 || d > def.far * 1.1) return;
    if (this.burst <= 0) this.burst = Math.max(1, Math.round(shots * (0.7 + 0.6 * random())));
    if (combat.fire(this, him.entity, { skill: this.skill * (this.maimed ? WOUND.arm.skill : 1) })) { if (--this.burst <= 0) this.rest = rest * (0.8 + 0.7 * random()); else this.rest = def.auto ? 0 : def.held ?? def.every; }
  }

  _calm() { this._to('guard'); this.sees = false; this.unseen = 0; this.aiming = 0; this.leg = 0; }

  _yield() {
    this._to('yield'); this.hostile = false; this.aiming = 0; this.sys.combat.drop(this); this.sys.said?.(this, 'yield');
    this.who?.play('handsUp', { layer: 'upper', fade: 0.25 });
  }

  _lying(h) {
    const k = Math.exp(-3.5 * h); this.vx *= k; this.vz *= k; this.wx = this.vx; this.wz = this.vz;
    if (this.rising > 0) { if ((this.rising -= h) <= 0) { this.who?.stop({ fade: 0.25 }); this._to(this.hostile ? 'fight' : 'guard'); } } else if (this.t > this.lies) { this.rising = 1.9; this.who?.play('getUp', { fade: 0.1 }); } else if (this.lies === Infinity && (this.t > PEOPLE.gone || (this.t > 6 && this.sys.away(this)))) this.leave(1.6);
  }

  _move(h, face) {
    const { physics } = this.sys; const lying = this.state === 'down';
    if (this.dead && this.t > 3) { this.speed = 0; return; }                       // he lies, and costs nothing
    if (!lying) {
      if (this.knee > 0) { this.knee -= h; this.wx = this.wz = 0; } else if (this.lame) { this.wx *= WOUND.leg.limp; this.wz *= WOUND.leg.limp; }
      const pull = 11 * h; const dx = this.wx - this.vx; const dz = this.wz - this.vz; const l = Math.hypot(dx, dz) || 1; const k = Math.min(1, pull / l); this.vx += dx * k; this.vz += dz * k;
      this.speed = Math.hypot(this.vx, this.vz);
      const want = face ?? (this.speed > 0.3 ? bearing(this.vx, this.vz) : this.heading); const turn = clamp(wrap(want - this.heading), -7 * h, 7 * h); this.heading = wrap(this.heading + turn);
      this.who?.setLocomotion(this.speed, Math.abs(turn) < 0.002 ? 0 : (turn / h) * 0.4);
    } else this.speed = 0;
    this.fall -= 9.81 * h; STEP.x = this.vx * h; STEP.y = this.fall * h; STEP.z = this.vz * h;
    physics.moveCharacter(this.body, STEP, this.out); if (this.out.grounded) this.fall = 0;
    this.body.setNextKinematicRotation(physics.headingQuat(this.heading));
  }

  /** Dissolve and go. */
  leave(seconds = 1.2) {
    if (!this.alive) return;
    this.alive = false; this.state = 'gone'; const { who } = this; this.sys.combat.disarm(this, { all: true }); this.sys.physics.removeBody(this.body);
    if (!who) return;
    if (seconds > 0) who.fadeOut(seconds).then(() => { if (who.alive) who.dispose(); }); else who.dispose();
  }
}

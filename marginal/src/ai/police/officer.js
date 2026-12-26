/**
 * One officer on foot: a capsule on the character controller, a person of `characters` where there is one, and what he is
 * told to do. He goes straight where the way is free, along the way the fugitive took where it is not, and round corners by feeling
 * for them.
 */
import { KINDS, POLICE } from '../../content/police.js';
import { hyp } from './helm.js';
import { temperOf } from './temper.js';

const FEEL = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.1, -2.1];   // rad beside the wanted way
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const at = { x: 0, y: 0, z: 0 };

export class Officer {
  /**
   * @param {object} sys `{ ctx, physics }` @param {string} kind of `KINDS`
   * @param {{ x, y, z, heading, seed?: number, unit?: object }} o
   */
  constructor(sys, kind, { x, y, z, heading, seed = 1, unit = null }) {
    const { ctx, physics } = sys;
    Object.assign(this, { sys, kind, unit, heading, speed: 0, x, y, z });
    this.def = KINDS[kind];
    /** Who he is: the same seed is the same person, with the same temper (`book easy nervous bent`). */
    this.seed = seed; this.temper = temperOf(kind, seed);
    /** For `squad.js`: his place among those who run after him, m run, had enough, what he looks at in a search, what he does in a fight. `free`: a scene of others gives him orders. */
    this.rank = 0; this.run = 0; this.enough = false; this.look = null; this.lookT = 0; this.lookFor = 0; this.plan = 0; this.goalOf = ''; this.hand = 0; this.fired = 0; this.blind = 0; this.low = false; this.free = false; this.owed = 0;
    this.health = this.def.health;
    this.alive = true;
    /** 'stand' | 'go' | 'down' | 'gone' */
    this.state = 'stand';
    this.goal = null; this.pace = 0; this.near = 0.4; this.face = null;
    this.fall = 0; this.out = { x: 0, y: 0, z: 0, grounded: false };
    this.bias = 0; this.feel = 0; this.stuck = 0; this.age = 0; this.idle = 0;
    this.sees = false; this.clear = false; this.swing = 0; this.reel = 0; this.ran = 0; this.shot = 1.5; this.aim = 0; this.hits = 0; this.rested = 0; this.pause = 0; this.jam = { x: 0, z: 0, n: 0 };
    this.d = Infinity; this.seat = -1; this.post = null; this.armed = false; this.rising = 0; this.lies = 0; this.slide = { x: 0, z: 0 };
    this.who = person(ctx, this.def, seed);
    const height = this.who?.height ?? POLICE.officer.height;
    this.body = physics.createCharacterBody(height, { x, y: y + 0.03, z, heading, entity: this });
    if (this.who) physics.addInterpolated(this.body, this.who.object3D);
    /** The same as `position` of other systems: live, feet. */
    this.position = { x, y, z };
    this.ray = { filter: null, exclude: this.body, out: {} };
    this.lookedAt = { x: 0, y: 0, z: 0 };
  }

  get character() { return this.who; }

  get down() { return this.state === 'down'; }

  /** Go somewhere. `face`: heading to turn to on arrival. */
  go(x, z, pace, near = 0.4) {
    if (this.state === 'down') return;
    (this.goal ??= {}).x = x; this.goal.z = z; this.pace = pace; this.near = near; this.state = 'go'; this.face = null;
  }

  stand(face = null) { if (this.state === 'down') return; this.state = 'stand'; this.face = face; }

  /** Look at somebody. */
  watch(p) { if (!this.who) return; if (!p) { this.who.lookAt(null); return; } const l = this.lookedAt; l.x = p.x; l.y = p.y + 1.55; l.z = p.z; this.who.lookAt(this.lookedAt); }

  play(clip, o) { this.who?.play(clip, o); }

  /** Down behind something. */
  crouch(on) { if (this.low === on) return; this.low = on; this.who?.setCrouch?.(on ? 1 : 0); }
  /** Up again, and what he did in a fight is over when he does something else. */
  lower() { if (this.low) this.crouch(false); }

  /** Pushed away: he staggers back and holds nobody meanwhile. @param {{ x, z }} dir unit @param {number} seconds */
  stagger(dir, seconds) { if (this.state === 'down') return; this.reel = seconds; this.slide.x = dir.x * 3.2; this.slide.z = dir.z * 3.2; this.who?.play('hit', { fade: 0.06 }); }

  /** Struck or shot. @returns {boolean} whether he fell */
  hurt(amount, dir = null, speed = 2.5) {
    if (this.state === 'down') return false;
    this.health -= amount;
    if (this.health > 0 && speed < 3) { this.who?.play('hit', { fade: 0.08, layer: this.speed > 1 ? 'upper' : 'full' }); return false; }
    this.state = 'down'; this.age = 0; this.rising = 0;
    this.slide = { x: (dir?.x ?? 0) * speed, z: (dir?.z ?? 0) * speed };
    this.lies = this.health <= 0 ? Infinity : 3.2;
    const n = this.sys.ctx.world.normalAt(this.x, this.z);
    this.who?.stop({ layer: 'upper', fade: 0.1 });
    this.who?.play('knockdown', { dir: { x: this.slide.x || Math.sin(this.heading), z: this.slide.z || -Math.cos(this.heading) }, ground: { x: n[0], y: n[1], z: n[2] }, fade: 0.08 });
    return true;
  }

  /** @param {number} h s */
  tick(h) {
    const { physics } = this.sys;
    if (!physics.isAlive(this.body)) return;
    // Farther off he takes two steps at once: thirty a second, and nobody sees it.
    if (this.d > 26 && this.state === 'go' && !this.owed) { this.owed = h; return; } h += this.owed; this.owed = 0;
    // Who stands on firm ground stays there: it is felt for three times a second. The controller costs a phone more than all the rest of him.
    const idle = this.reel <= 0 && this.out.grounded && this.speed < 0.02 && (this.state === 'go' ? this.pause > 0 : this.state === 'stand' && (this.face === null || Math.abs(wrap(this.face - this.heading)) < 0.01));
    this.pause = Math.max(0, this.pause - h);
    if (idle && ++this.rested % 20) {
      this.age += h; this.swing = Math.max(0, this.swing - h); this.shot = Math.max(0, this.shot - h); this.aim = Math.max(0, this.aim - h);
      if (this.speed !== 0) { this.speed = 0; this.who?.setLocomotion(0, 0); }
      this.stuck = 0; return;
    }
    const p = this.body.translation(at);
    this.x = this.position.x = p.x; this.y = this.position.y = p.y; this.z = this.position.z = p.z;
    this.age += h; this.swing = Math.max(0, this.swing - h); this.shot = Math.max(0, this.shot - h); this.aim = Math.max(0, this.aim - h);
    let dx = 0; let dz = 0; let turn = 0;
    if (this.state === 'down') {
      const k = Math.exp(-3.5 * h); this.slide.x *= k; this.slide.z *= k; dx = this.slide.x * h; dz = this.slide.z * h;
      this.speed = 0;
      if (this.rising > 0) { if ((this.rising -= h) <= 0) { this.state = 'stand'; this.who?.stop({ fade: 0.25 }); } } else if (this.age > this.lies) { this.rising = 1.9; this.who?.play('getUp', { fade: 0.1 }); }
    } else if (this.reel > 0) {
      this.reel -= h; const k = Math.exp(-4 * h); this.slide.x *= k; this.slide.z *= k; dx = this.slide.x * h; dz = this.slide.z * h; this.speed = 0; this.who?.setLocomotion(0, 0);
    } else {
      let want = 0; let to = this.face ?? this.heading;
      if (this.state === 'go') {
        const gx = this.goal.x - this.x; const gz = this.goal.z - this.z; const l = hyp(gx, gz);
        if (l < this.near) { this.state = 'stand'; this.face = null; } else {
          to = Math.atan2(gx, -gz);
          this._feel(h, to, l);
          to += this.bias;
          want = this.pause > 0 ? 0 : l < 1.6 ? Math.min(this.pace, Math.max(1, l * 2.2)) : this.pace;
        }
      }
      // Nobody runs like that for long.
      const { officer: O } = POLICE; this.ran = this.speed > O.spent ? Math.min(O.wind + O.tires, this.ran + h) : Math.max(0, this.ran - (this.speed < 1 ? 2 : 0.4) * h);
      if (want > O.spent && this.ran > O.wind) want = Math.max(O.spent, want - (O.run - O.spent) * ((this.ran - O.wind) / O.tires));
      const off = wrap(to - this.heading);
      turn = clamp(off * 9, -8, 8);
      this.heading = wrap(this.heading + clamp(off, -8 * h, 8 * h) * Math.min(1, Math.abs(turn) / 2 + 0.3));
      if (Math.abs(off) > 1.2) want *= 0.35;
      this.speed += clamp(want - this.speed, -14 * h, 9 * h);
      dx = Math.sin(this.heading) * this.speed * h; dz = -Math.cos(this.heading) * this.speed * h;
      this.who?.setLocomotion(this.speed, Math.abs(turn) < 0.1 ? 0 : turn * 0.4);
    }
    this.fall -= 9.81 * h;
    DELTA.x = dx; DELTA.y = this.fall * h; DELTA.z = dz;
    physics.moveCharacter(this.body, DELTA, this.out);
    if (this.out.grounded) this.fall = 0;
    this.body.setNextKinematicRotation(physics.headingQuat(this.heading));
    // Against something that no ray has met.
    const went = hyp(this.out.x, this.out.z);
    this.stuck = this.state === 'go' && this.speed > 1 && went < this.speed * h * 0.3 ? this.stuck + h : Math.max(0, this.stuck - 2 * h);
    if (this.stuck > 0.35) {
      this.stuck = 0; this.bias = (this.bias > 0 ? 1 : -1) * 1.5; this.feel = 0.7;
      // Wedged between vehicles, say: after three tries at one place he waits a moment.
      const { jam } = this; if (hyp(this.x - jam.x, this.z - jam.z) > 0.6) { jam.x = this.x; jam.z = this.z; jam.n = 0; }
      if (++jam.n >= 3) { jam.n = 0; this.pause = 1.2; }
    }
  }

  /** Five times a second: is the way free, and if not, on which side? */
  _feel(h, to, l) {
    this.feel -= h;
    if (this.feel > 0) return;
    this.feel = 0.2;
    const { physics } = this.sys; const { STATIC, VEHICLE } = physics.GROUPS;
    const o = FROM; o.x = this.x; o.y = this.y + 0.55; o.z = this.z;
    const reach = Math.min(l, 1.2 + this.speed * 0.45);
    let best = 0; let most = -1;
    for (const a of FEEL) {
      const b = Math.sign(this.bias) === -Math.sign(a) && this.bias ? 0.75 : 1;           // stay on the side chosen before
      D.x = Math.sin(to + a); D.y = 0; D.z = -Math.cos(to + a);
      const hit = physics.raycast(o, D, reach, STATIC | VEHICLE, this.ray);
      const free = (hit ? hit.distance / reach : 1) * b - Math.abs(a) * 0.12;
      if (free > most) { most = free; best = a; }
      if (!hit && b === 1) break;
    }
    this.bias = best;
  }

  /** Dissolve and go. */
  leave(seconds = 1.2) {
    if (!this.alive) return;
    this.alive = false;
    const { who } = this;
    this.sys.physics.removeBody(this.body);
    if (!who) return;
    if (seconds > 0) who.fadeOut(seconds).then(() => { if (who.alive) who.dispose(); }); else who.dispose();
  }
}
const FROM = { x: 0, y: 0, z: 0 }; const D = { x: 0, y: 0, z: 0 }; const DELTA = { x: 0, y: 0, z: 0 };

/** Somebody in the clothes of the kind: a preset of the people system when it has one, else our own list. */
function person(ctx, def, seed) {
  const { characters } = ctx.systems;
  if (!characters) return null;
  try {
    if (characters.presets?.includes(def.preset)) return characters.create({ preset: def.preset, seed });
    return characters.create({ preset: 'police', seed, outfit: def.outfit });
  } catch (error) {
    ctx.debug.error('police', error, 'outfit ' + def.preset);
    return characters.create({ preset: 'police', seed });
  }
}

/**
 * The player's body on foot: a kinematic capsule moved with physics' character controller (DESIGN 6.3 R11), at 60 Hz.
 * Walks, runs, sprints, jumps, falls, wades, swims, climbs ledges, is thrown. Knows nothing of input, animation or vehicles:
 * `tick(h, command)` moves it, `phase`, `speed`, `turn` and `lift` say what to show, `events` what happened. No renderer needed.
 *
 * He goes where he faces: the heading turns to the wanted direction as fast as a body can and the speed gives way in sharp turns, so the
 * feet never slide sideways. Only `strafe` commands (aiming, the last steps to a door) move him without turning.
 */
import { angleTo, clamp, headingOf, share, toward } from './util.js';

/** Every number of the movement; measured results are in docs/systems/player.md. m, s, rad. */
export const GAIT = {
  walk: 1.5, run: 3.8, sprint: 6.4, crouch: 1.1, aim: 1.9,
  accel: 11, brake: 12, air: 3.5,           // m/s², at most
  ease: 11, jerk: 130,                      // 1/s: how gently he comes to his speed; m/s³: how fast the push grows
  sidle: 13,                                // m/s²: aside and back, while he aims
  turnSlow: 9.5, turnFast: 5,               // rad/s, standing and at a sprint
  turnAim: 14, turnEase: 13, turnAccel: 85, // rad/s while he faces what he aims at; 1/s; rad/s²
  gravity: 14,                              // stronger than on Earth: a jump of a person is over in half a second
  jump: 4.3,                                // m/s upwards: 0.66 m
  windUp: 0.085,                            // s from the button to leaving the ground: the legs bend first
  buffer: 0.13, coyote: 0.1,                // s: a jump asked for shortly before landing, or just after an edge
  fallShown: 0.13,                          // s in the air until it is called falling
  terminal: 45,
  hardLanding: 7.6,                         // m/s: a landing that is shown
  hurtLanding: 9.6, hurtPer: 10,            // m/s from which it hurts (a drop of 3.3 m), health per m/s beyond
  swim: 1.5, swimFast: 2.5, swimAccel: 3.5,
  float: 1.22,                              // m of him below the surface when he swims
  swimFrom: 1.08, swimTo: 0.92,             // m of water at which he starts and stops
  basin: 0.6, wade: 1.4,                    // pools and ponds: their floor below the rim (docs/systems/ocean.md), speed in them
  ledge: 1.35, ledgeWater: 2.4,             // m: what he climbs on foot, and from the water (above his feet when he swims)
  skid: 7,                                  // m/s² that stop a body that slides along the ground
};
const OFFSET = 0.02;                        // the controller rides this far above the ground
const SEAM = 0.05;                          // m that a move is lifted to get over a seam of the ground
const STAIR = 0.36;                         // m down that is still a step, not a fall
const STEEP = 0.68;                         // upward part of the normal of ground that still holds him: 47°
const STEP = 0.004;                         // m in one tick beside the slope of the ground: a step
const LOW = 0.78;                           // share of his height that is left of him when he crouches (`crouch` and `sneak` of characters)
const LEAD = 7;                             // 1/s: how fast what a kerb has cost him is taken back
const SHORT = 7;                            // ticks that something may hold him up until it is a wall
const FADE = 30;                            // 1/s: how fast a step fades into the picture, twice in a row

const P = { x: 0, y: 0, z: 0 };
const D = { x: 0, y: 0, z: 0 };
const N = [0, 1, 0];
const TRY = { x: 0, y: 0, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };
const A = { x: 0, y: 0, z: 0 };

export class Walker {
  /**
   * @param {object} o
   * @param {object} o.physics the physics system @param {object} o.world ctx.world
   * @param {(x: number, z: number) => number} [o.seaAt] height of the sea surface; default 0
   * @param {number} [o.height] 1.75 m @param {any} [o.entity] for the tag of the body
   */
  constructor({ physics, world, seaAt = () => 0, height = 1.75, entity = null }) {
    Object.assign(this, { physics, world, seaAt, height, entity });
    this.body = null;
    this.x = 0; this.y = 0; this.z = 0;
    this.heading = 0;
    /** What he does: 'ground' | 'air' | 'swim' | 'climb' | 'thrown'. */
    this.phase = 'ground';
    /** m/s over the ground as it really was, smoothed over a few ticks; rad/s, + to the right. */
    this.speed = 0; this.turn = 0;
    /**
     * m to add to the drawn height: smooths steps, sinks into pools. It belongs to the newest tick as the pose of the body does, and
     * `liftBefore` to the one before: whoever draws between two ticks takes the same share of both, or steps show as jerks.
     */
    this.lift = 0; this.liftBefore = 0;
    /** The same over the ground: a kerb holds the body up for a few ticks, which would show as a stumble. m, small, dies away. */
    this.leadX = 0; this.leadZ = 0; this.leadXBefore = 0; this.leadZBefore = 0; this.short = 0;
    this.grounded = true;
    /** Deep enough to slow him: 0…1. */
    this.wet = 0;
    /** Filled by `tick`, emptied by the owner: `{ type: 'jump' | 'land' | 'fall' | 'splash' | 'climb' | 'climbed' | 'stand', speed? }`. */
    this.events = [];
    this.v = 0;                              // m/s along the heading
    this.push = 0; this.slip = 0; this.spin = 0; this.aside = false;   // m/s² with which it changes; m/s to the right that are left from walking aside; rad/s
    /** rad from where he faces to where he goes, + to the right; 0 but while he walks aside or back. */
    this.way = 0;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.wish = 0; this.windUp = -1; this.airTime = 0; this.jumped = false; this.step = 0; this.fading = 0; this.sunk = 0; this.idle = 0;
    this.climb = null; this.rest = 0; this.reach = 0; this.gap = 0; this.keeps = 1;   // keeps: share of a move that the slope leaves
    this.ride = this.above = OFFSET;         // m that his body really is above the ground under its middle
    this.out = { x: 0, y: 0, z: 0, grounded: false };
    this.R = physics.RAPIER;
    this.ball = new this.R.Ball(0.22);
    // Standing and bent low: `whole` for "can he walk there", `shape` for "is there room": a little smaller than he is.
    const size = (tall) => ({ height: tall, half: Math.max(tall / 2 - 0.3, 0.01), whole: new this.R.Capsule(Math.max(tall / 2 - 0.45, 0.02), 0.3), shape: new this.R.Capsule(Math.max(tall / 2 - 0.45, 0.02), 0.27) });
    this.upright = size(height); this.bent = size(height * LOW);
    /** How high his body is now: `upright` or `bent`. */
    this.size = this.upright;
  }

  /** Put him somewhere, standing, with a body of his own. `y`: his feet. */
  place(x, y, z, heading = this.heading) {
    const { physics } = this;
    if (physics.isAlive(this.body)) physics.setPose(this.body, { x, y: y + OFFSET, z, heading });
    else { this.body = physics.createCharacterBody(this.height, { x, y: y + OFFSET, z, heading, entity: this.entity }); this.size = this.upright; }
    this._be(this.upright);
    this.x = x; this.y = y; this.z = z; this.heading = heading;
    this.phase = 'ground'; this.grounded = true; this.climb = null;
    this.v = this.vx = this.vz = this.vy = this.speed = this.turn = this.push = this.slip = this.spin = this.way = this.leadX = this.leadZ = this.leadXBefore = this.leadZBefore = this.short = this.step = this.fading = this.sunk = this.lift = this.liftBefore = 0; this.keeps = 1; this.ride = this.above = OFFSET;
    this.windUp = -1; this.wish = 0; this.airTime = 0; this.jumped = false; this.idle = 0; this.wet = 0;
    this.events.length = 0;
    return this.body;
  }

  /** Take the body out of the world (in a vehicle he has none). */
  remove() {
    if (this.physics.isAlive(this.body)) this.physics.removeBody(this.body);
    this.body = null;
  }

  /** Bent low, with a body that goes under things: because it is asked of him, or because there is no room to stand up. */
  get low() { return this.size === this.bent; }

  /** Take the height of `size`, the feet where they are. */
  _be(size) {
    if (size === this.size) return;
    this.size = size;
    const c = this.body.collider(0);
    c.setHalfHeight(size.half); A.x = 0; A.y = size.half + 0.3; A.z = 0; c.setTranslationWrtParent(A);
  }

  /** Bends down when asked, on the ground; stands up again as soon as it is not asked and there is room over him. */
  _bend(low) {
    if (low && this.phase === 'ground') this._be(this.bent);
    else if (this.low && this.phase !== 'climb' && this.room(this.x, this.y, this.z, undefined, this.upright)) this._be(this.upright);
  }

  /** Is there room for him, as high as he is now or of another `size`, with his feet at this point? `exclude`: a body that does not count. */
  room(x, y, z, exclude, size = this.size) {
    const { physics } = this;
    const { STATIC, TERRAIN, VEHICLE, PROP } = physics.GROUPS;
    A.x = x; A.y = y + size.height / 2 + 0.14; A.z = z;                         // feet 0.3 m up: a kerb or slope does not count
    return !physics.shapeCast(size.shape, A, null, UP, 0.02, STATIC | TERRAIN | VEHICLE | PROP, exclude ? { exclude } : undefined);
  }

  /** Is the straight way between two places on the ground free for him to walk? Vehicles, walls and posts count, loose things do not. */
  clear(a, b, exclude) {
    const { physics } = this;
    const { STATIC, VEHICLE } = physics.GROUPS;
    const dx = b.x - a.x; const dy = b.y - a.y; const dz = b.z - a.z; const l = Math.hypot(dx, dy, dz);
    if (l < 0.02) return true;
    A.x = a.x; A.y = a.y + this.size.height / 2 + 0.14; A.z = a.z;
    return !physics.shapeCast(this.size.whole, A, null, { x: dx / l, y: dy / l, z: dz / l }, l, STATIC | VEHICLE, exclude ? { exclude } : undefined);
  }

  /** Throw him: velocity in m/s. He slides to a stop; `events` gets `rest` once he lies still. */
  throw(vx, vy, vz) {
    this.phase = 'thrown'; this.climb = null; this.windUp = -1;
    this.vx = vx; this.vy = vy; this.vz = vz; this.v = 0; this.rest = 0; this.grounded = false; this.airTime = 0;
  }

  /** From lying to standing. */
  stand() { if (this.phase === 'thrown') { this.phase = 'ground'; this.grounded = true; this.vx = this.vz = this.vy = this.v = 0; } }

  /**
   * One fixed step.
   * @param {number} h s
   * @param {{ dx: number, dz: number, push: number, sprint?: boolean, crouch?: boolean, jump?: boolean, face?: number|null,
   *   strafe?: number, pushX?: number, pushZ?: number, glide?: { x, y, z }|null }} c `dx`, `dz`: wanted direction, unit; `push` 0…1 of the stick; `face`: heading to hold;
   *   `strafe`: m/s straight in that direction without turning first; `pushX`, `pushZ`: m by which something solid moves him in this tick;
   *   `meet`: a person in his way, `{ x, z, most, back }`: unit vector away from them, m/s that he may still go towards them, m that he is too near;
   *   `glide`: where his feet are after this tick, whatever stands there (sideways between two parked cars)
   */
  tick(h, c) {
    this.liftBefore = this.lift; this.leadXBefore = this.leadX; this.leadZBefore = this.leadZ;
    this.body.translation(P);
    this.x = P.x; this.y = P.y - OFFSET; this.z = P.z;
    const before = this.heading; this.faced = false;
    this._bend(Boolean(c.crouch));
    this.wish = c.jump && !this.low ? GAIT.buffer : this.wish - h;       // no jump from under a beam: he has to come up first
    if (c.glide) this._glide(h, c);
    else if (this.phase === 'climb') this._climb(h);
    else {
      this._water();
      if (this.phase === 'swim') this._swim(h, c);
      else if (this.phase === 'thrown') this._slide(h, c);
      else this._walk(h, c);
    }
    if (!this.faced && this.spin) {                                               // a turn that nobody asks for any more runs out
      this.spin = this.phase === 'ground' ? toward(this.spin, 0, GAIT.turnAccel * h) : 0; this.heading = angleTo(0, this.heading + this.spin * h);
    }
    this.turn += (angleTo(before, this.heading) / h - this.turn) * 0.35;
    // Steps fade out of the picture; a pool takes him in.
    const k = share(FADE, h);
    this.fading -= this.fading * k;
    this.step += (this.fading - this.step) * k;
    this.sunk += ((this._pool ? -GAIT.basin : 0) - this.sunk) * share(9, h);
    this.ride += (this.above - this.ride) * 0.12;
    this.lift = this.step + this.sunk - this.ride;
    const m = Math.exp(-LEAD * h); this.leadX *= m; this.leadZ *= m;
    this.body.setNextKinematicRotation(this.physics.headingQuat(this.heading));
  }

  _glide(h, c) {
    const { out } = this; const { glide: g } = c;
    out.x = g.x - P.x; out.y = g.y + OFFSET - P.y; out.z = g.z - P.z;
    this.phase = 'ground'; this.grounded = true; this.jumped = false; this.airTime = 0; this.idle = 0; this.wish = 0; this.windUp = -1;
    this.v = this.vx = this.vz = this.vy = 0; this.push = this.slip = 0; this.aside = false;
    if (Number.isFinite(c.face)) this._face(c.face, h, true);
    A.x = g.x; A.y = g.y + OFFSET; A.z = g.z;
    this.body.setNextKinematicTranslation(A);
    this._stepped();
    this._settle(Math.hypot(out.x, out.z) / h, h);
  }

  /** How deep the water is, and whether that is swimming or wading. */
  _water() {
    const { world } = this;
    this._pool = false;
    this.wet = 0;
    const land = world.heightAt(this.x, this.z);
    if (land < 0) {
      const level = this.seaAt(this.x, this.z);
      this.level = level;
      const below = level - this.y;                                             // of his feet
      if (this.phase === 'swim') return;
      if (below > GAIT.swimFrom) {
        // A deck under his feet that the waves wash over is no sea to swim in.
        const ground = this.physics.groundAt(this.x, this.z, this.y + 0.6);
        if (level - ground > GAIT.swimFrom) {
          if (this.phase === 'thrown') return;
          this.events.push({ type: 'splash', speed: Math.max(0, -this.vy) });
          this.phase = 'swim'; this.vx = Math.sin(this.heading) * this.v; this.vz = -Math.cos(this.heading) * this.v; this.windUp = -1;
          return;
        }
      }
      this.wet = clamp((below - 0.15) / (GAIT.swimFrom - 0.15), 0, 1);
      return;
    }
    const id = world.surfaceAt(this.x, this.z);
    const { pool, water } = world.ids.surface;
    if ((id === pool || id === water) && this.grounded && Math.abs(this.y - land) < 0.4) { this._pool = true; this.wet = 0.6; }
  }

  /** The speed that the command asks for. */
  _wanted(c) {
    if (!(c.push > 0.05)) return 0;
    let v;
    if (this.low) v = GAIT.crouch * Math.min(1, c.push * 1.4);
    else if (c.push < 0.55) v = GAIT.walk * Math.max(0.5, c.push / 0.55);
    else v = GAIT.walk + (GAIT.run - GAIT.walk) * Math.min(1, (c.push - 0.55) / 0.35);
    if (c.sprint && !this.low && c.push > 0.5) v = GAIT.sprint;
    if (this._pool) v = Math.min(v, GAIT.wade);
    else if (this.wet > 0) v *= 1 - 0.68 * this.wet;
    return v;
  }

  /** Turn towards a heading: quicker and quicker, then slower before he is there. `aims`: he follows a view, not a stick. @returns {number} rad that were missing */
  _face(want, h, aims = false) {
    const d = angleTo(this.heading, want); const G = GAIT; const accel = G.turnAccel * (aims ? 2.4 : 1);
    const most = aims ? G.turnAim : G.turnSlow + (G.turnFast - G.turnSlow) * clamp(Math.abs(this.v) / G.sprint, 0, 1);
    const goal = Math.sign(d) * Math.min(most, Math.abs(d) * G.turnEase, Math.sqrt(1.5 * accel * Math.abs(d)));
    this.spin = toward(this.spin, goal, accel * h); this.faced = true;
    if (Math.abs(d) < 0.004 && Math.abs(this.spin) < 0.4) { this.heading = angleTo(0, want); this.spin = 0; } else this.heading = angleTo(0, this.heading + this.spin * h);
    return d;
  }

  /** Come to a speed: the push grows and fades, it is never there at once. */
  _pace(want, h) {
    const d = want - this.v;
    this.push = toward(this.push, clamp(d * GAIT.ease, -GAIT.brake, GAIT.accel), GAIT.jerk * h);
    const dv = this.push * h;
    if (Math.abs(d) < 0.02 || (dv > 0 === d > 0 && Math.abs(dv) > Math.abs(d))) { this.v = want; this.push = 0; } else this.v += dv;
  }

  _walk(h, c) {
    const wasGround = this.phase === 'ground';
    const moves = c.push > 0.05;
    let want = this._wanted(c);
    if (c.strafe !== undefined || Number.isFinite(c.face)) {                     // sideways and backwards too
      if (Number.isFinite(c.face)) this._face(c.face, h, true);
      want = c.strafe !== undefined ? c.strafe : Math.min(want, GAIT.aim) * (moves ? 1 - 0.3 * Math.max(0, -Math.cos(angleTo(this.heading, headingOf(c.dx, c.dz)))) : 1);   // back he feels his way
      const k = (!wasGround ? GAIT.air : c.strafe !== undefined ? 21 : GAIT.sidle) * h;
      this.vx = toward(this.vx, moves ? c.dx * want : 0, k); this.vz = toward(this.vz, moves ? c.dz * want : 0, k);
      this.v = Math.hypot(this.vx, this.vz); this.aside = true; this.push = 0;
    } else if (wasGround) {
      let d = 0; const fx = Math.sin(this.heading); const fz = -Math.cos(this.heading);
      if (this.aside) { this.aside = false; this.v = this.vx * fx + this.vz * fz; this.slip = this.vz * fx - this.vx * fz; }
      if (moves) d = this._face(headingOf(c.dx, c.dz), h);
      // Round first, then go: at a right angle he keeps a third of the speed, backwards he stops.
      const give = clamp(0.35 + 0.65 * Math.cos(d) + (Math.abs(d) < 0.6 ? 0.15 : 0), 0, 1);
      if (want > 0) want *= give;
      this._pace(want, h); this.slip = toward(this.slip, 0, GAIT.sidle * h);
      const s = Math.sin(this.heading); const k = Math.cos(this.heading);
      this.vx = s * this.v + k * this.slip; this.vz = s * this.slip - k * this.v;
    } else {
      if (moves) {
        this.vx = toward(this.vx, c.dx * Math.max(want, 1.5), GAIT.air * h); this.vz = toward(this.vz, c.dz * Math.max(want, 1.5), GAIT.air * h);
        const d = angleTo(this.heading, headingOf(c.dx, c.dz));
        this.heading += d * share(3, h); this.faced = true; this.spin = 0;
      }
      this.v = Math.hypot(this.vx, this.vz); this.push = 0;
    }

    // ---- up and down
    if (this.wish > 0 && this.windUp < 0 && !this._pool && this.wet < 0.7 && (this.grounded || (this.airTime < GAIT.coyote && !this.jumped))) {
      this.wish = 0;
      if (this._ledge(GAIT.ledge)) return;
      this.windUp = GAIT.windUp;
      this.events.push({ type: 'jump' });
    }
    if (this.windUp >= 0) {
      this.windUp -= h;
      if (this.windUp < 0) { this.vy = GAIT.jump; this.jumped = true; this.grounded = false; }
    }
    const up = this.vy > 0;
    const shoved = c.pushX || c.pushZ;
    if (this.grounded && !up && Math.abs(this.v) < 0.02 && Math.abs(this.slip) < 0.02 && !shoved) {
      // Nobody creeps down a slope on which he stands. Now and then: is the ground still there?
      this.idle += 1;
      if (this.idle % 10 !== 1) { this._settle(0, h); this.body.setNextKinematicTranslation(P); return; }
      const g = this.physics.groundAt(this.x, this.z, this.y + 0.3);
      const above = P.y - g; if (above > 0 && above < 0.05) this.above = above;
      if (Math.abs(g - this.y) < 0.12 && this.idle > 1) { this._settle(0, h); this.body.setNextKinematicTranslation(P); return; }
    } else this.idle = 0;
    if (!this.grounded) this.vy = Math.max(this.vy - GAIT.gravity * h, -GAIT.terminal);
    else if (!up) this.vy = 0;
    if (c.meet) {                                                                 // somebody stands in his way: towards them he goes no further, and back from too near
      const { x, z, most, back } = c.meet; const into = -(this.vx * x + this.vz * z); const less = Math.max(0, into - most) + back * 2;
      this.vx += x * less; this.vz += z * less; this.held = less > 0;
    } else this.held = false;
    D.x = this.vx * h + (c.pushX || 0); D.z = this.vz * h + (c.pushZ || 0);
    D.y = this.grounded && !up ? -Math.max(0.02, this.v * h * 0.6, Math.min(this.gap, 0.075)) : this.vy * h;
    this.gap = 0;
    const { out } = this;
    this._move(D, this.grounded && !up);
    if (up && out.y < D.y * 0.4) this.vy = 0;                                    // his head

    // ---- what became of it
    const went = Math.hypot(out.x, out.z);
    if (this.grounded && !up) this._stepped();
    const real = went / h; const { keeps } = this;                               // uphill the ground itself takes a share: neither a kerb nor a wall
    const wanted = Math.hypot(D.x, D.z) * keeps; this.short = this.grounded && !up && !shoved && !this.held && went < wanted * 0.95 ? this.short + 1 : 0;
    if (this.short > 0 && this.short <= SHORT && went > wanted * 0.2) {
      this.leadX += D.x * keeps - out.x; this.leadZ += D.z * keeps - out.z; const l = Math.hypot(this.leadX, this.leadZ); if (l > 0.12) { this.leadX *= 0.12 / l; this.leadZ *= 0.12 / l; }
    }
    if (!shoved && real < this.v * keeps - 0.4 && (this.short === 0 || this.short > SHORT - 2)) {                                        // a wall: he does not run against it
      this.v += (Math.max(real / keeps, 0.5 * GAIT.walk * (moves ? 1 : 0)) - this.v) * 0.2; this.push = Math.min(this.push, 0);
      if (!this.grounded) { this.vx = out.x / h; this.vz = out.z / h; }
    }
    this._settle(shoved ? this.v : real, h);
    if (this.grounded && !out.grounded && !up) {                                 // the edge of a step, or of a roof?
      A.x = P.x + out.x; A.z = P.z + out.z;
      const y = P.y + out.y - OFFSET;
      const gap = y - this.physics.groundAt(A.x, A.z, y + 0.25);
      if (gap > -0.25 && gap < STAIR && (y - gap > this.world.heightAt(A.x, A.z) + 0.05 || this.world.normalAt(A.x, A.z, N)[1] > STEEP)) { this.gap = Math.max(gap, 0); out.grounded = true; }
    }
    if (real > 0.25) { const way = this.aside || this.slip ? angleTo(this.heading, headingOf(out.x, out.z)) : 0; this.way = Math.abs(way) < 0.12 ? 0 : way; }
    if (out.grounded && !up) {
      if (!this.grounded) {
        const speed = -this.vy;
        if (this.phase === 'air' || speed > 3) this.events.push({ type: 'land', speed });
        this.v = Math.max(0, this.vx * Math.sin(this.heading) - this.vz * Math.cos(this.heading)); this.slip = 0;
      }
      this.grounded = true; this.jumped = false; this.airTime = 0; this.vy = 0; this.phase = 'ground';
    } else {
      this.grounded = false;
      this.airTime += h;
      if (this.phase === 'ground' && (this.jumped || this.airTime > GAIT.fallShown)) {
        this.phase = 'air';
        if (!this.jumped) this.events.push({ type: 'fall' });
      }
    }
  }

  /**
   * One move of the controller. On the seams between the triangles of the ground it sometimes stops dead for a tick, or for good:
   * then the same way is tried a few centimetres higher, and taken when nothing is in it.
   */
  _move(d, ground) {
    const { out, physics } = this;
    physics.moveCharacter(this.body, d, out);
    const want = Math.hypot(d.x, d.z);
    if (!ground || want < 0.008 || Math.hypot(out.x, out.z) > want * 0.7 * this.keeps) return;
    const { x, y, z } = out;
    TRY.x = d.x; TRY.y = SEAM; TRY.z = d.z;
    physics.moveCharacter(this.body, TRY, out);
    if (Math.hypot(out.x, out.z) < Math.hypot(x, z) + want * 0.3) {               // no: something is there
      out.x = x; out.y = y; out.z = z;
      this.body.translation(A);
      A.x += x; A.y += y; A.z += z;
      this.body.setNextKinematicTranslation(A);
      out.grounded = true;
      return;
    }
    out.grounded = true;
    this.body.translation(A);
    // The lift itself is not wanted, but the rise of the ground is: on a steep street he would sink a little with every such move until nothing held him.
    const floor = physics.groundAt(A.x + out.x, A.z + out.z, A.y + SEAM + 0.3) + OFFSET - A.y;
    out.y = clamp(floor, 0.002, Math.max(SEAM, out.y));
    A.x += out.x; A.y += out.y; A.z += out.z;
    this.body.setNextKinematicTranslation(A);
  }

  /** What a move went up or down beside the slope he stands on is a step: taken out of the picture here, it fades in from there. */
  _stepped() {
    const { out, physics } = this; this.keeps = 1;
    A.x = P.x + out.x; A.y = P.y + out.y + 0.3; A.z = P.z + out.z;
    const ground = physics.raycast(A, DOWN, 0.3 + STAIR, physics.GROUPS.mask.ground);
    if (!ground || ground.normal.y < STEEP) return;
    const { normal: n } = ground;
    // What the slope leaves of the way he was to go: the part of the move that lies in the ground.
    const w = Math.hypot(D.x, D.z); const into = D.x * n.x + D.y * n.y + D.z * n.z;
    if (w > 0.001) this.keeps = clamp(((D.x - into * n.x) * D.x + (D.z - into * n.z) * D.z) / (w * w), 0.4, 1);
    const off = out.y + (n.x * out.x + n.z * out.z) / n.y;
    if (Math.abs(off) < STEP) { this.above = clamp(ground.distance - 0.3, 0, 0.05); return; }
    this.step = clamp(this.step - off, -0.5, 0.5); this.fading = clamp(this.fading - off, -0.5, 0.5);
  }

  _settle(real, h) { this.speed += (real - this.speed) * share(22, h); if (this.speed < 0.02) this.speed = 0; }

  _swim(h, c) {
    const ground = this.physics.groundAt(this.x, this.z, this.y + 1.3);
    if (this.world.heightAt(this.x, this.z) >= 0 || this.level - ground < GAIT.swimTo) {
      this.phase = 'ground'; this.grounded = this.y - ground < 0.3; this.v = Math.hypot(this.vx, this.vz); this.vy = 0;
      this.events.push({ type: 'stand' });
      this._walk(h, c);
      return;
    }
    const moves = c.push > 0.05;
    if (this.wish > 0 && moves) { this.wish = 0; if (this._ledge(GAIT.ledgeWater)) return; }
    if (moves) this._face(headingOf(c.dx, c.dz), h * 0.35);
    const want = moves ? (c.sprint ? GAIT.swimFast : GAIT.swim) * Math.min(1, c.push * 1.2) : 0;
    this.v = toward(this.v, want, GAIT.swimAccel * h);
    this.vx = Math.sin(this.heading) * this.v; this.vz = -Math.cos(this.heading) * this.v;
    // Down with the plunge, up like a cork that is damped.
    const error = this.level - GAIT.float - this.y;
    this.vy += (clamp(error * 3, -1.2, 2.2) - this.vy) * share(3.2, h);
    D.x = this.vx * h + (c.pushX || 0); D.y = this.vy * h; D.z = this.vz * h + (c.pushZ || 0);
    this.physics.moveCharacter(this.body, D, this.out);
    this.grounded = false;
    this._settle(Math.hypot(this.out.x, this.out.z) / h, h);
    // Against a quay or a boat: out of the water without having to know a button.
    this.reach = moves ? this.reach + h : 0;
    if (this.reach > 0.4) { this.reach = 0; this._ledge(GAIT.ledgeWater); }
  }

  _slide(h, c) {
    if (this.world.heightAt(this.x, this.z) < 0 && this.level - this.y > GAIT.swimFrom) {
      this.events.push({ type: 'splash', speed: Math.max(0, -this.vy) });
      this.phase = 'swim'; this.v = 0;
      return;
    }
    this.vy = Math.max(this.vy - GAIT.gravity * h, -GAIT.terminal);
    const v = Math.hypot(this.vx, this.vz);
    if (this.grounded && v > 0) { const k = Math.max(0, v - GAIT.skid * h) / v; this.vx *= k; this.vz *= k; }
    D.x = this.vx * h + (c.pushX || 0); D.y = this.vy * h; D.z = this.vz * h + (c.pushZ || 0);
    this.physics.moveCharacter(this.body, D, this.out);
    const real = Math.hypot(this.out.x, this.out.z) / h;
    if (real < v * 0.5) { this.vx = this.out.x / h; this.vz = this.out.z / h; }  // against a wall
    if (this.out.grounded && this.vy <= 0) {
      if (!this.grounded && this.vy < -3) this.events.push({ type: 'land', speed: -this.vy });
      this.vy = 0; this.grounded = true;
    } else if (this.vy < 0) this.grounded = false;
    this._settle(real, h);
    this.rest = this.grounded && real < 0.3 ? this.rest + h : 0;
  }

  /** Something to climb in front of him, at most `most` metres above his feet? Begins the climb. */
  _ledge(most) {
    const { physics } = this;
    const { STATIC, TERRAIN } = physics.GROUPS;
    const fx = Math.sin(this.heading); const fz = -Math.cos(this.heading);
    A.x = this.x; A.z = this.z;
    let far = Infinity;
    for (const y of [0.45, 0.8, 1.2, 1.7, 2.15]) {
      if (y > most) break;
      A.y = this.y + y;
      const hit = physics.shapeCast(this.ball, A, null, { x: fx, y: 0, z: fz }, 0.75, STATIC | TERRAIN);
      if (hit && hit.tag.source !== 'prop' && hit.tag.source !== 'tree' && Math.abs(hit.normal.y) < 0.5) far = Math.min(far, hit.distance);
    }
    if (far === Infinity) return false;
    for (const deep of [0.62, 0.45]) {
      const x = this.x + fx * (far + deep); const z = this.z + fz * (far + deep);
      A.x = x; A.z = z; A.y = this.y + most + 0.15;
      const top = physics.raycast(A, DOWN, most - 0.2, STATIC | TERRAIN);
      if (!top || top.distance < 0.02 || top.normal.y < 0.7) continue;
      const y = A.y - top.distance;
      if (y - this.y < 0.36 || !this.room(x, y, z) || !this.room(this.x, y, this.z)) continue;
      const rise = y - this.y;
      this.climb = { t: 0, d: 0.3 + 0.22 * rise, x0: this.x, y0: this.y, z0: this.z, x, y, z };
      this.phase = 'climb'; this.windUp = -1; this.v = 0; this.vy = 0; this.speed = 0;
      this.events.push({ type: 'climb', rise });
      return true;
    }
    return false;
  }

  _climb(h) {
    const c = this.climb;
    c.t = Math.min(c.t + h, c.d);
    const k = c.t / c.d;
    const up = clamp(k / 0.65, 0, 1); const on = clamp((k - 0.45) / 0.55, 0, 1);
    D.x = c.x0 + (c.x - c.x0) * on * on * (3 - 2 * on);
    D.z = c.z0 + (c.z - c.z0) * on * on * (3 - 2 * on);
    D.y = c.y0 + (c.y - c.y0) * (1 - (1 - up) * (1 - up)) + OFFSET;
    this.body.setNextKinematicTranslation(D);
    if (k < 1) return;
    this.climb = null; this.phase = 'ground'; this.grounded = true; this.jumped = false; this.airTime = 0; this.idle = 0;
    this.events.push({ type: 'climbed' });
  }
}

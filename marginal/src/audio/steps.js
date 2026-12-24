/**
 * Steps of people: of the player, and of the walkers nearest to the listener. The moment of a step comes from the animation (a foot
 * strikes at the phases 0 and 0.5 of a gait); a walker without one makes a step every so many metres.
 */
const STEP = { asphalt: 'hard', concrete: 'hard', parking: 'hard', track: 'hard', pitch: 'hard', pavement: 'stone', plaza: 'stone', cobble: 'stone', rock: 'stone', sand: 'sand', dune: 'sand',
  gravel: 'gravel', ballast: 'gravel', dirt: 'gravel', bare: 'gravel', sea: 'water', water: 'water', pool: 'water' };
/** Sound of a step on a surface class (name); everything that grows is `grass`. */
export const stepSound = (surface) => 'step.' + (STEP[surface] || 'grass');
/** Loudness and pitch of a step at a speed in m/s: a stroll is soft, a sprint is hard. */
export const stepForce = (speed) => 0.3 + 0.7 * Math.min(1, Math.max(0, (speed - 0.6) / 5));

/** Has a foot come down between two phases of a gait? */
export const struck = (before, after) => (before < 0.5 && after >= 0.5) || after < before - 0.4;

const REACH = 16;                                     // m

/** Seconds between two strokes of the swimming clips. */
const STROKE = { swim: 0.75, tread: 0.9 };

export class Steps {
  /** @param {{ voices: object, listener: object, surfaceAt: (x: number, z: number, y?: number) => string, tier: object, random: () => number }} o */
  constructor(o) { Object.assign(this, o); this.known = new Map(); this.wait = 0; this.near = []; this.landed = -1; this.clock = 0; }

  /** One step, for anybody. `surface`: a class name, or 'wood'. */
  step(x, y, z, speed = 1.4, { surface, gain = 1 } = {}) {
    const name = surface === 'wood' ? 'step.wood' : stepSound(surface || this.surfaceAt(x, z, y)); const f = stepForce(speed);
    this.voices.play(name, { x, y, z, gain: gain * f, pitch: 0.94 + 0.12 * f }); if (speed > 2.6 && this.random() < 0.4) this.voices.play('cloth', { x, y: y + 1, z, gain: 0.6 * gain * f });
  }

  /** The player comes down, told by `player:land`: at `speed` m/s, on the ground or into the water. */
  land(x, y, z, speed, water) {
    this.landed = this.clock;
    if (water) { this.voices.play('splash', { x, y, z, gain: Math.min(1.1, 0.3 + speed / 9), pitch: 1.25 - 0.03 * Math.min(speed, 10) }); return; }
    const f = Math.min(1.4, 0.35 + speed / 7); this.voices.play('land', { x, y, z, gain: f, pitch: 1.08 - 0.02 * Math.min(speed, 9) });
    this.voices.play(stepSound(this.surfaceAt(x, z, y)), { x, y, z, gain: 0.7 * f });
  }

  /** `who`: `{ x, y, z, speed, character }`; `gain` 1 for the player. */
  _walk(who, x, y, z, speed, character, gain, dt) {
    let k = this.known.get(who); if (!k) this.known.set(who, k = { phase: 0, way: 0, clip: null, seen: 0, stroke: 0 }); k.seen = this.turn;
    const anim = character?.anim; const clip = anim?.clip?.name || null;
    // A landing told by an event has sounded already, with its clip or without; the clip alone tells of stepping down from a car or a wall.
    if (clip !== k.clip) { if (clip === 'land') { if (gain < 1 || this.clock - this.landed > 0.3) this.voices.play('land', { x, y, z, gain }); } else if (clip === 'jump') this.voices.play('cloth', { x, y: y + 1, z, gain }); k.clip = clip; k.stroke = 0.2; }
    if (STROKE[clip]) { if ((k.stroke -= dt) <= 0) { k.stroke += STROKE[clip]; this.voices.play('stroke', { x, y, z, gain: gain * (clip === 'swim' ? 0.6 + 0.2 * Math.min(speed, 2.5) : 0.45) }); } return; }
    if (speed < 0.25 || (clip && !WALKING.has(clip))) { if (anim) k.phase = anim.phase; return; }
    let hit;
    if (anim && !anim.frozen) { hit = struck(k.phase, anim.phase); k.phase = anim.phase; } else { k.way += speed * dt; const stride = 0.55 + 0.17 * speed; hit = k.way > stride; if (hit) k.way %= stride; }
    if (hit) this.step(x, y, z, speed, { gain });
  }

  update(dt, player, people) {
    this.turn = (this.turn || 0) + 1; this.clock += dt;
    if (player) this._walk(player.key, player.x, player.y, player.z, player.speed, player.character, 1, dt);
    this.wait -= dt;
    if (this.wait <= 0 && people) {
      this.wait = 0.25; const l = this.listener; const near = this.near; near.length = 0;
      for (const p of people) { if (player && p === player.key) continue; const d = l.distance(p.x, p.y, p.z); if (d < REACH && p.speed > 0.2) near.push([d, p]); }
      near.sort((a, b) => a[0] - b[0]); near.length = Math.min(near.length, this.tier.walkers);
    }
    for (const [, p] of this.near) if (p.character?.alive !== false) this._walk(p, p.x, p.y, p.z, p.speed, p.character, 0.7, dt);
    if (this.turn % 240 === 0) for (const [k, v] of this.known) if (this.turn - v.seen > 200) this.known.delete(k);
  }
}
const WALKING = new Set(['idle', 'walk', 'run', 'sprint', 'flee', 'turn']);

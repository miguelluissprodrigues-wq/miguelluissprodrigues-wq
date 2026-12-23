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

export class Steps {
  /** @param {{ voices: object, listener: object, surfaceAt: (x: number, z: number, y?: number) => string, tier: object, random: () => number }} o */
  constructor(o) { Object.assign(this, o); this.known = new Map(); this.wait = 0; this.near = []; }

  /** One step, for anybody. `surface`: a class name, or 'wood'. */
  step(x, y, z, speed = 1.4, { surface, gain = 1 } = {}) {
    const name = surface === 'wood' ? 'step.wood' : stepSound(surface || this.surfaceAt(x, z, y)); const f = stepForce(speed);
    this.voices.play(name, { x, y, z, gain: gain * f, pitch: 0.94 + 0.12 * f }); if (speed > 2.6 && this.random() < 0.4) this.voices.play('cloth', { x, y: y + 1, z, gain: 0.6 * gain * f });
  }

  /** `who`: `{ x, y, z, speed, character }`; `gain` 1 for the player. */
  _walk(who, x, y, z, speed, character, gain, dt) {
    let k = this.known.get(who); if (!k) this.known.set(who, k = { phase: 0, way: 0, clip: null, seen: 0 }); k.seen = this.turn;
    const anim = character?.anim; const clip = anim?.clip?.name || null;
    if (clip !== k.clip) { if (clip === 'land') this.voices.play('land', { x, y, z, gain }); else if (clip === 'jump') this.voices.play('cloth', { x, y: y + 1, z, gain }); k.clip = clip; }
    if (speed < 0.25 || (clip && !WALKING.has(clip))) { if (anim) k.phase = anim.phase; return; }
    let hit;
    if (anim && !anim.frozen) { hit = struck(k.phase, anim.phase); k.phase = anim.phase; } else { k.way += speed * dt; const stride = 0.55 + 0.17 * speed; hit = k.way > stride; if (hit) k.way %= stride; }
    if (hit) this.step(x, y, z, speed, { gain });
  }

  update(dt, player, people) {
    this.turn = (this.turn || 0) + 1;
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

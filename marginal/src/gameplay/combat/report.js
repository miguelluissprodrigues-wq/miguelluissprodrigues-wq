/**
 * What a firearm sounds like, in three layers through the documented API of `audio` (`play`): the mechanism, near the weapon only; the blast, which comes as late as the way is long and is
 * duller the farther it was (`audio` does that by distance); and the answer of the place: between houses the walls throw it back within a tenth of a second, in the open it rolls away once,
 * late and low. And the small sounds of loading, in step with the hands (`action.js`), and of cases on the ground.
 * It asks the bank for sounds of its own first (`OWN`) and makes do with others until it has them.
 */
import { TOLD } from './action.js';
import { needs } from './sounds.js';

const SILENT = { gain: 0 }; const SOUND = 343; const NEAR = 20; const LOOK = 42;
/** Mechanism: pitch, level, s after the shot. */
const WORKS = { pistol: [1.25, 0.5, 0.035], revolver: [0.8, 0.35, 0.004], smg: [1.05, 0.55, 0.028], shotgun: [0.7, 0.3, 0.004], rifle: [0.9, 0.6, 0.03] };
/** Of what `told` says: name in the bank, stand-in, its pitch, its level. `long` weapons sound lower. */
const HANDS = [[TOLD.magOut, 'gun.out', 'empty', 0.66, 0.7], [TOLD.magIn, 'gun.in', 'empty', 0.5, 1.1], [TOLD.pull, 'gun.back', 'empty', 0.8, 0.8], [TOLD.rack, 'gun.forth', 'empty', 0.95, 1.1], [TOLD.open, 'gun.drum', 'empty', 0.9, 0.6], [TOLD.empty, 'gun.cases', 'clatter', 1.35, 0.5], [TOLD.round, 'gun.round', 'empty', 0.72, 0.8], [TOLD.close, 'gun.close', 'empty', 0.6, 1], [TOLD.back, 'gun.pump', 'empty', 0.46, 1.2], [TOLD.forth, 'gun.pumped', 'empty', 0.54, 1.3]];

export class Report {
  /** @param {{ ctx: object, physics: object, sound: (name: string, p: object, o?: object) => any, has: (name: string) => boolean, here?: () => object }} `sound` answers whether anything is heard sys */
  constructor(sys) {
    this.sys = sys; this.walls = Array.from({ length: 4 }, () => ({ d: Infinity, x: 0, y: 0, z: 0 })); this.x = this.z = Infinity; this.at = -9; this.last = -9; this.clock = 0; this.street = 0;
    this.o = { gain: 1, pitch: 1, delay: 0, wet: 0, priority: undefined }; this.opts = { out: {}, exclude: null, filter: null }; this.from = { x: 0, y: 0, z: 0 }; this.way = { x: 0, y: 0, z: 0 }; this.known = new Map(); this.drawn = new Set(); this.wanted = []; this.pause = 0;
  }

  /** Time goes by; what the weapon in his hand needs is made meanwhile, one sound after the other. */
  tick(dt) { this.clock += dt; if (this.wanted.length && (this.pause -= dt) <= 0) { this.pause = 0.25; this.sys.sound(this.wanted.shift(), this.sys.here(), SILENT); } }

  /** Somebody has drawn this one: a sound that is asked for, however softly, is made by the bank. */
  draw(id) { if (this.drawn.has(id)) return; this.drawn.add(id); for (const n of needs(id)) if (this.has(n) && !this.wanted.includes(n)) this.wanted.push(n); }

  has(name) { let k = this.known.get(name); if (k === undefined) this.known.set(name, k = Boolean(this.sys.has(name))); return k; }

  /** @returns {boolean} whether it is heard: not when the bank is still making it */
  say(name, p, gain, pitch, delay = 0, wet = 0, priority = undefined) { const { o } = this; o.gain = gain; o.pitch = pitch; o.delay = delay; o.wet = wet; o.priority = priority; return Boolean(this.sys.sound(name, p, o)); }

  /** What stands round a place: four looks, at most every 0.8 s and only when somebody fires there. `street` 0 in the open … 1 between houses. */
  look(p) {
    if (this.clock - this.at < 0.8 && Math.hypot(p.x - this.x, p.z - this.z) < 5) return; this.at = this.clock; this.x = p.x; this.z = p.z; const { physics } = this.sys; let sum = 0; this.from.x = p.x; this.from.y = p.y + 0.8; this.from.z = p.z;
    for (let i = 0; i < 4; i++) { const w = this.walls[i]; this.way.x = Math.sin(i * 1.5708 + 0.4); this.way.z = -Math.cos(i * 1.5708 + 0.4); const hit = physics.raycast(this.from, this.way, LOOK, physics.GROUPS.STATIC, this.opts); w.d = hit ? hit.distance : Infinity; if (hit) { w.x = p.x + this.way.x * w.d; w.y = p.y + 2; w.z = p.z + this.way.z * w.d; sum += 1 - (0.6 * w.d) / LOOK; } }
    this.street = Math.min(1, sum / 2.2);
  }

  /** One shot. `id`, `name` of its blast, `p` the muzzle, `inside`: fired out of a vehicle */
  shot(id, name, p, ear) {
    const d = ear ? Math.hypot(ear.x - p.x, ear.y - p.y, ear.z - p.z) : 0; const late = d > 12 ? d / SOUND : 0; this.look(p); const { street } = this;
    const own0 = 'gun.blast.' + id; const true0 = this.has(own0) && this.say(own0, p, 1, 1, late, 0.04 + 0.12 * street); if (!true0) this.say(name, p, 1, 1, late, 0.1 + 0.3 * street);
    if (d < NEAR) { const [pitch, gain, after] = WORKS[id] ?? WORKS.pistol; const own = 'gun.works.' + id; if (this.has(own)) this.say(own, p, 1, 1, after, 0, 6); else this.say('empty', p, gain, pitch, after, 0, 2); }
    // The answer: of a burst not every shot has its own, they run into one another.
    if (this.clock - this.last < (street > 0.3 ? 0.16 : 0.45) || d > 260) return; this.last = this.clock;
    const own = this.has('gun.street') ? (street > 0.3 ? 'gun.street' : 'gun.open') : name; const mine = own === name;
    if (street > 0.3) { let n = 0; for (const w of this.walls) if (w.d < LOOK && n < (mine ? 2 : 1)) { n++; this.say(own, w, (0.3 * street) / (1 + w.d / 30), mine ? 0.72 - 0.06 * n : 1, late + 0.02 + (1.6 * w.d) / SOUND, 0.7, 2.5); } } else this.say(own, p, mine ? 0.1 : 0.5, mine ? 0.42 : 1, late + 0.28, 0.5, 2);
  }

  /** What the hands have just done: bits of `Action.told`. */
  hands(told, p, long) { for (const [bit, own, other, pitch, gain] of HANDS) if (told & bit) { if (this.has(own)) this.say(own, p, 1, long ? 0.9 : 1); else this.say(other, p, gain, pitch * (long ? 0.86 : 1.05), 0, 0.05); } }

  /** The trigger falls on nothing. */
  dry(p) { if (!(this.has('gun.dry') && this.say('gun.dry', p, 1, 1))) this.say('empty', p, 1, 1); }

  /** An empty case strikes the ground: brass rings on stone, a shell of card and brass knocks, grass and sand take it without a sound. */
  ring(c, hard, fast) { if (!hard) return; const loud = Math.min(1, 0.25 * fast) * (c.hits > 1 ? 0.5 : 1); const own = c.size === 'shell' ? 'gun.shell' : 'gun.brass'; if (this.has(own)) this.say(own, c, loud, 1.1 - 0.12 * (c.l / 0.03)); else this.say('empty', c, 0.35 * loud, c.size === 'shell' ? 1.1 : 2.7 - 14 * c.l, 0, 0.05); }
}

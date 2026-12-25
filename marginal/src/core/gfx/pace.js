/**
 * Holding the frame rate on a phone (docs/PHONE.md §1): `Pacer` turns frame times into a rung of a ladder of steps, `PlayLog` keeps
 * the frame times for the device report, `Pace` ties both to the game, to the knobs (`knobs.js`) and to the book of hitches.
 *
 * The ladder: render scale down to 0.9, the knobs one level at a time in their fixed order, the scale down to the floor of the tier,
 * the tier. *Smooth* does that as soon as 60 frames a second are not held; *Sharp* keeps the scale until the knobs are used up, and
 * lets frames grow to 25 ms first.
 *
 * - Judged are windows of two seconds, by the mean of their frames without the hitches (`hitches.js`): a hitch is loading or compiling
 *   and sheds nothing. That holds while hitches are rare; when more than one frame in twenty is long, the game is slow and the plain
 *   mean counts. Whatever is left out, a window that misses the goal with everything in it gives nothing back and raises nothing.
 * - Down: two long windows, then one step a window; far too long, a window a second. In the first three seconds of play it works out
 *   from the estimated savings how far to go and jumps. Frames of a quarter of a second in a row: straight to the tier below.
 * - Up: the last step taken is given back after calm windows, more of them after every step that did not hold. A step that did not
 *   hold twice stays down for the session. A tier that was lost is tried once more after two minutes with room and nothing shed, if a
 *   second with its number of pixels holds the goal; lost twice, it is left alone.
 * - Never a pause in play. A change between Medium, High and Ultra is light (`Config.applyQuality`). One across Low builds everything anew: it is
 *   only wished for (`Pacer.wish`), stored for the next start, and offered in the pause menu. The game goes on with the steps of its tier. At once
 *   it is made only for a game that crawls on when all else is used up (`Crawl`, `Pacer.crawls`): under twelve frames a second for ten seconds.
 * - When our own script fills the frame the picture is not what costs: only knobs that save draw calls go, then the tier, once.
 * - A steady 33 ms may be the system's cap (low power mode) and not a slow GPU. The scale goes to 0.65 for a second to find out: frames
 *   that get faster show the GPU. Else it is a cap, and 33 ms are the target until frames get faster.
 */
import { TIERS } from '../tiers.js';
import { phoneScaleFloor } from '../config.js';
import { Hitches, hitchOver } from './hitches.js';

const WINDOW = 2;                                  // s
const SHORT = 1;                                   // s: in the quick start and when frames are far too long
const STEP = 0.05;
const FLOOR = 0.65;
const FIRST_SCALE = 0.9;                           // Smooth goes so far before it touches a knob
const LOADING = 0.25;                              // s: longer frames are loading, unless they come in a row
/** So many frames over LOADING in one window, for so many seconds and longer than all others together, are the pace of the game. */
const SWAMP = { frames: 4, seconds: 2 };
/** Hitches are left out of the mean while they are at most this part of the frames of a window, or so few. */
const RARE = { part: 0.05, frames: 2 };
const STALL = 1;                                   // s: longer frames are counted, not averaged
/** ms: over `slow` a goal is missed, under `fast` it is held with room. `tier`: over this at the lowest rung the tier goes down. */
export const GOALS = {
  smooth: { slow: 18, fast: 17.1, tier: { low: Infinity, medium: 28, high: 18, ultra: 18 } },
  sharp: { slow: 25, fast: 20, tier: { low: Infinity, medium: 34, high: 28, ultra: 25 } },
};
/**
 * Of the frames in a window under a 30 Hz cap: at least so many last 33 ms, at most so many are shorter, and at most so many last
 * one beat and a half, which only a display that still runs at 60 Hz can show; the others are hitches.
 */
const CAP = { beat: 0.75, quick: 0.05, half: 0.08 };
const NOT_CAPPED = 45;                             // windows, at least, until a steady 33 ms is looked into again
const CALM = 4;                                    // calm windows before a step is given back
const PATIENCE = 64;                               // … at most
const HELD = 4;                                    // windows in which a step given back is taken again at the first long one
const TRIED = 40;                                  // s in which it counts as one that did not hold
const RAISE = 8;                                   // calm windows with nothing shed before the next tier up
const QUICK = 3;                                   // s of the quick start
/**
 * A High that must shrink to less than this part of itself is stripped bare: the tier below, whole, looks better. Not on the word of a
 * single second, nor on that of the first moment, when the world is still being uploaded: so many windows in a row must say it.
 */
const BARE = 0.55;
const SURE = { quick: 3, play: 4 };
/**
 * Our own script, with `rest` ms for the browser, explains more than `part` of the time by which frames are too long, counted in whole
 * beats of the display: 18 ms of script make a frame of 33. Only knobs that save so many draw `calls` can help then, up to `steps` a
 * window when frames are far too long. When they are used up and frames stay over `tier` ms for so many `windows`, the tier below: it has
 * fewer cars and people and shorter rings. When that saved less than a tenth of the script, not once more.
 */
const SCRIPT = { rest: 1, part: 0.6, calls: 4, steps: 3, tier: { smooth: 28, sharp: 34 }, windows: 4, relief: 0.9 };
const BEAT = 1000 / 60;                            // ms
/** A lost tier: after so many seconds with room and nothing shed a look whether it holds now, unless it was lost so often. */
const RETRY = { calm: 120, losses: 2 };
const FAR = 1.35;                                  // times too long: windows get short
/** Share of the time of a frame that goes with the pixels drawn, and time of a tier with nothing shed, High 1. Estimates. */
const PER_PIXEL = 0.8;
const TIER_TIME = { low: 0.15, medium: 0.45, high: 1, ultra: 1.25 };
/**
 * A game that crawls: under `rate` frames a second in every second of `seconds` in a row. Not counted: the first seconds of play and those after a
 * teleport (uploads, shaders, the first tiles: `start`), and a moment after a pause, and after whatever was done against it (`settle`).
 */
export const CRAWL = { rate: 12, seconds: 10, start: 15, settle: 3 };
/** A tier that was wished away is kept after all when it runs so many seconds in a row under this part of the frame time at which it is given up. */
const KEPT = { seconds: 30, part: 0.9 };
/** Megapixels of a tier on a phone (docs/PHONE.md §1). */
export const TIER_PIXELS = { low: 0.9, medium: 1.5, high: 2.3, ultra: 2.8 };

const round = (v) => Math.round(v * 20) / 20;
const timeAt = (scale) => 1 - PER_PIXEL + PER_PIXEL * scale * scale;

/** Does a change between the two build every system anew? */
const crosses = (a, b) => (a === 'low') !== (b === 'low');

/** Tells a game that nobody can play any more: then in the end even a loading pause is worth it. */
export class Crawl {
  constructor() {
    this._wait = 0;
    this.reset();
  }

  /** Start counting anew, in `wait` seconds at the earliest; a longer wait under way goes on. */
  reset(wait = 0) {
    this._wait = Math.max(this._wait, wait);
    this._time = this._frames = this._long = 0;
  }

  /** @param {number} rdt s of the last frame @returns {boolean} it has crawled for long enough */
  frame(rdt) {
    if (this._wait > 0) {
      this._wait -= Math.min(rdt, 1);              // a single freeze does not use it up
      return false;
    }
    this._time += rdt;
    this._frames++;
    if (this._time < 1) return false;
    // A single freeze, however long, is one second of these.
    this._long = this._frames < CRAWL.rate * this._time ? this._long + Math.min(this._time, 1.5) : 0;
    this._time = this._frames = 0;
    return this._long >= CRAWL.seconds;
  }
}

/**
 * The steps of a tier, first to go first.
 * @param {{ tier: string, goal: 'smooth'|'sharp', auto: boolean, knobs: { id: string, knob: string, level: number, share: number }[] }} o
 * @returns {{ id: string, scale?: number, knob?: string, level?: number, left: number }[]} `left`: what is left of the time of a frame, estimated
 */
export function ladder({ tier, goal, auto, knobs }) {
  const scales = [];
  // The player's own tier is kept: there the scale has more room.
  for (let s = 1 - STEP; s >= (auto ? phoneScaleFloor(tier) : FLOOR) - 1e-6; s -= STEP) {
    const scale = round(s);
    scales.push({ id: 'scale:' + scale.toFixed(2), scale, left: timeAt(scale) / timeAt(round(scale + STEP)) });
  }
  // Ultra is more pixels and little else: the keeper leaves it before it takes anything from the picture for it.
  if (auto && tier === 'ultra') return scales;
  const early = goal === 'sharp' ? 0 : scales.filter(({ scale }) => scale >= FIRST_SCALE - 1e-6).length;
  return [...scales.slice(0, early), ...knobs.map((k) => ({ ...k, left: 1 - k.share })), ...scales.slice(early)];
}

export class Pacer {
  /** @param {{ knobs?: (tier: string) => object[], goal?: 'smooth'|'sharp' }} [o] `knobs`: `Knobs.steps` */
  constructor({ knobs = () => [], goal = 'smooth' } = {}) {
    this._knobs = knobs;
    this.goal = goal;
    /** The system caps the page at 30 frames a second. */
    this.capped = false;
    /** Tier beyond the Low boundary that would suit this device better, null: none. Never changed to in play; see `Pace`. */
    this.wish = null;
    this._before = null;                           // ceiling before the wish for a lower tier
    this._keeps = 0;                               // when the present tier began to run well enough to be kept, 0: it does not
    /** Highest tier it may choose. */
    this.ceiling = TIERS.length - 1;
    /** Ids of the steps taken, in their order. */
    this.taken = [];
    /** What it did and why: `{ t, why, ms, down: string[], up: string[], tier? }`; `why`: slow quick calm failed cap script look. */
    this.log = [];
    /** Windows since the last change. */
    this.since = 0;
    /** Steps that were in effect when four windows had passed without a change: the rung that held. Null until then. */
    this.proven = null;
    /** Goes up with every change of `scale` or `levels`. */
    this.revision = 0;
    this._t = 0;
    this._changed = 0;                             // when a step or the tier last changed
    /** Tier → how often it was lost. */
    this.losses = new Map();
    this._frames = new Float32Array(1024);
    this._sorted = new Float32Array(1024);
    this._fails = new Map();                       // step → how often it did not hold when given back
    this._patience = CALM;
    this._climbed = null;
    this._given = new Map();                       // step → when it was given back
    this._probing = 0;                             // mean before the look for a cap, 0: not looking
    this._notCap = 0;                              // windows; and until a window was faster
    this._idle = { n: 0, near: 0 };
    this._quick = 0;
    this._confirm = false;                         // a quick start that wants the tier below waits for more windows
    this._look = 0;                                // scale of the look at a lost tier, 0: not looking
    this._room = 0;                                // when the present time with room and nothing shed began, 0: it has not
    this._relief = 0;                              // ms of script a frame when a tier was given up for it
    this._w = { ms: 0, least: 0, real: 0, odd: false, quick: false, steady: false };
    this._lowering = null;
    this.rest();
  }

  /** Render scale to draw at. */
  get scale() {
    if (this._probing) return FLOOR;
    if (this._look) return this._look;
    let scale = 1;
    for (const id of this.taken) if (id.startsWith('scale:')) scale = Math.min(scale, Number(id.slice(6)));
    return scale;
  }

  /** Levels of the knobs given up. @returns {Map<string, number>} */
  get levels() {
    const out = new Map();
    for (const id of this.taken) {
      if (id.startsWith('scale:')) continue;
      const i = id.lastIndexOf(':');
      const knob = id.slice(0, i);
      out.set(knob, Math.max(out.get(knob) || 0, Number(id.slice(i + 1))));
    }
    return out;
  }

  /** Steps that did not hold twice and stay down. */
  get left() {
    return [...this._fails].filter(([, n]) => n >= 2).map(([id]) => id);
  }

  steps(tier, auto) {
    return ladder({ tier, goal: this.goal, auto, knobs: this._knobs(tier) });
  }

  /** Forget what was measured and look away for a moment: after a pause, a teleport, a change of tier. */
  rest(seconds = 2) {
    this._skip = seconds;
    this._clear();
    this._good = this._slow = this._atFloor = this._odd = this._room = this._keeps = 0;
  }

  /** A new window. */
  _clear() {
    this._sum = this._n = 0;                       // frames up to LOADING
    this._long = this._longTime = 0;               // the longer ones
    this._script = this._need = 0;                 // ms, of all: script, and the beats of the display that it takes
  }

  /** The first seconds of play, or of a tier the player chose: measure and jump. */
  start() {
    this._quick = QUICK;
    this._confirm = false;
    this.rest(0.4);
  }

  /** Another tier is in effect. Steps that it has too stay taken when the pacer went down to it. */
  retier() {
    this.wish = this._before = null;
    const keep = this._lowering;
    this._lowering = null;
    this.proven = null;
    this._probing = this._look = 0;
    this._confirm = false;
    this._climbed = null;
    this._notCap = 0;
    this._patience = CALM;
    this.taken = keep || [];
    this.since = 0;
    this._changed = this._t;
    this.revision++;
    this.rest(this._quick > 0 ? 0.5 : 3);
  }

  /** Another goal, or a knob set by hand: steps that are gone are no longer taken. */
  prune(tier, auto) {
    const steps = this.steps(tier, auto).map((s) => s.id);
    const scale = this.goal === 'sharp' ? this.taken.filter((id) => !id.startsWith('scale:')) : this.taken;
    this.taken = steps.filter((id) => scale.includes(id));
    this.revision++;
    this.rest();
  }

  /** The rung that held the last time. */
  restore(taken) {
    this.taken = [...taken];
    this.revision++;
  }

  _note(why, ms, change) {
    this.log.push({ t: this._t, why, ms, down: [], up: [], ...change });
    if (!change || !change.later) this._changed = this._t;
    if (this.log.length > 60) {                    // the jump at the start and the changes of tier are kept longest
      const i = this.log.findIndex((e) => !e.tier && e.why !== 'quick');
      this.log.splice(Math.max(i, 0), 1);
    }
    this.since = 0;
    this.revision++;
  }

  /** A frame while nothing is drawn, on the title: the display's own beat. A cap is known then without a look. */
  idle(rdt) {
    const i = this._idle;
    i.n++;
    if (rdt > 0.0305 && rdt < 0.0365) i.near++;
    if (i.n < 60) return;
    this.capped = i.near >= 54;
    i.n = i.near = 0;
  }

  /**
   * @param {number} rdt real seconds of the last frame
   * @param {{ tier: string, auto: boolean, saving?: boolean, script?: number }} o `auto`: the tier may change; `saving`: the game itself draws
   *   30 frames a second; `script`: ms of our own code in a frame
   * @returns {string|null} a tier to change to; the rest is in `scale` and `levels`
   */
  frame(rdt, { tier, auto, saving = false, script = 0 }) {
    if (!(rdt > 0)) return null;
    this._t += rdt;
    const counted = Math.min(rdt, LOADING);
    if (this._skip > 0) {
      this._skip -= counted;
      return null;
    }
    if (this._quick > 0) this._quick -= counted;
    this._script += script;
    this._need += Math.ceil((script + SCRIPT.rest) / BEAT) * BEAT;
    if (rdt > LOADING) {
      if (rdt < STALL) this._long++;               // a frame of a second is a freeze, no pace
      this._longTime += rdt;
      return this._long >= SWAMP.frames && this._longTime >= SWAMP.seconds && this._longTime > this._sum ? this._swamped(tier, auto && !saving) : null;
    }
    if (this._n < this._frames.length) this._frames[this._n++] = rdt * 1000;
    this._sum += rdt;
    const quick = this._quick > 0 || this._confirm || this._probing > 0 || this._look > 0;
    if (this._sum < (quick || this._far ? SHORT : WINDOW)) return null;
    const w = this._read();
    this._bind(saving || this.capped ? 2 * BEAT : BEAT);
    this._clear();
    return this._judge(w, tier, auto, saving, quick);
  }

  /**
   * The game crawls (`Crawl`). What costs no pause goes first, all of it: the tier down to Medium, then every step that is left.
   * @param {boolean} [steps] false: nobody would give steps back here (a computer), so none is taken
   * @returns {string|null} a tier to change to; Low is the last resort, null: steps were taken, or their effect is not known yet
   */
  crawls(tier, ms, steps = true) {
    if (tier === 'low') return null;
    if (tier !== 'medium') return this._lower(tier, 'medium', ms, 0);
    if (steps) {
      const down = this.steps(tier, true).map((s) => s.id).filter((id) => !this.taken.includes(id));
      if (down.length) {
        this.taken.push(...down);
        this._note('slow', ms, { down });
        this.rest(0.5);
        return null;
      }
      if (this._t - this._changed < CRAWL.settle + CRAWL.seconds) return null;
    }
    if (this.wish !== 'low') this.losses.set(tier, (this.losses.get(tier) || 0) + 1);
    this._note('slow', ms, { tier: 'low' });
    return 'low';
  }

  /** Is it our script that makes the frames of this window longer than `goal` ms? */
  _bind(goal) {
    const n = this._n + this._long;
    const over = (this._sum + this._longTime) * 1000 - n * goal;
    this._bound = over > 0 && this._need - n * goal > over * SCRIPT.part;
    this._ours = this._script / n;
  }

  /** Frames of a quarter of a second in a row: no step of this tier can help. */
  _swamped(tier, auto) {
    const ms = ((this._sum + this._longTime) * 1000) / (this._n + this._long);
    this._bind(BEAT);
    this._clear();
    this.since++;
    this._good = this._room = this._look = this._probing = this._keeps = 0;
    this._climbed = null;
    this.capped = false;
    this._notCap = NOT_CAPPED;
    this.revision++;
    if (++this._slow < 2) return null;
    const ratio = GOALS[this.goal].fast / ms;
    const next = this._below(tier);
    const lower = auto && next ? this._lower(tier, next, ms, ratio) : null;
    if (lower) return lower;
    const down = this.steps(tier, auto).map((s) => s.id).filter((id) => !this.taken.includes(id));
    if (down.length) {
      this.taken.push(...down);
      this._note(this._bound ? 'script' : 'slow', ms, { down });
    }
    return null;
  }

  /**
   * What a window says: `ms` mean without the hitches, if they are rare; `least` that of its calmer half, for loading that fills a part
   * of it; `real` mean with everything; `steady`: the beat of a 30 Hz display; `odd`: a beat it cannot show.
   */
  _read() {
    const all = this._frames.subarray(0, this._n);
    const middle = this._n >> 1;
    const sorted = this._sorted.subarray(0, this._n);
    sorted.set(all);
    let over = hitchOver(sorted.sort()[middle]);
    let hitches = 0;
    for (const ms of all) if (ms > over) hitches++;
    if (hitches > Math.max(RARE.frames, this._n * RARE.part)) over = Infinity;
    const mean = (from, to) => {
      let sum = 0;
      let n = 0;
      for (let i = from; i < to; i++) if (all[i] <= over) { sum += all[i]; n++; }
      return n ? sum / n : 0;
    };
    let near = 0;
    let quick = 0;
    let half = 0;
    for (const ms of all) {
      if (ms > 30.5 && ms < 36.5) near++;
      else if (ms <= 30.5) quick++;
      else if (ms > 45 && ms < 55) half++;
    }
    const w = this._w;
    w.ms = mean(0, this._n);
    w.least = Math.min(mean(0, middle), mean(middle, this._n));
    w.real = ((this._sum + this._longTime) * 1000) / (this._n + this._long);
    w.odd = half > Math.max(1, this._n * CAP.half);
    w.quick = quick > Math.max(1, this._n * CAP.quick);
    w.steady = near >= this._n * CAP.beat && !w.quick && !w.odd;
    return w;
  }

  _judge(w, tier, auto, saving, quick) {
    if (this._look) return this._looked(w, tier, auto);
    if (++this.since === HELD && !this.capped && !saving && !this._probing) this.proven = [...this.taken];
    if (this._notCap > 1 || w.ms < 28) this._notCap = Math.max(this._notCap - 1, 0);
    if (this._probing) return this._probed(w, tier, auto);
    if (this.capped && !saving) {
      if (w.ms < 28) {
        this.capped = false;
        this.rest();
        return null;
      }
      this._odd = w.odd ? this._odd + 1 : 0;       // windows in a row that no 30 Hz display shows: a GPU just short of 30
      if (this._odd >= 3) {
        this.capped = false;
        this._notCap = NOT_CAPPED;
      }
    }
    const goal = GOALS[this.goal];
    const halved = saving || this.capped;          // a frame lasts twice as long on purpose
    const ms = halved ? w.ms / 2 : w.ms;
    this._far = !halved && ms > goal.slow * FAR;
    this._keep(tier, ms <= Math.max(goal.slow, goal.tier[tier] * KEPT.part), quick);
    if (ms <= goal.slow || (halved ? w.least / 2 : w.least) <= goal.slow) return this._calm(ms < goal.fast && (halved ? w.real / 2 : w.real) <= goal.slow, ms, tier, auto, !halved);
    if (!halved && !this._bound && w.steady && !this._notCap && (quick || this._slow >= 1)) {
      this._probing = w.ms;
      this._skip = 0.3;                            // frames under way
      this.revision++;
      return null;
    }
    this._good = this._room = 0;
    if (++this._slow < 2 && !quick && !(this._climbed && this.since <= HELD)) return null;
    return this._down(ms, tier, auto && !saving, quick && !halved ? goal.fast * 0.97 / ms : 0);
  }

  /** The lower tier was wished for in a heavy place: when this one runs well again, with whatever steps it has taken, it was not lost. */
  _keep(tier, well, quick) {
    if (!well || quick) { this._keeps = 0; return; }
    this._keeps ||= this._t;
    if (!this.wish || this._above(tier, this.wish) || this._t - this._keeps < KEPT.seconds) return;
    this.wish = null;
    this.losses.set(tier, Math.max(0, (this.losses.get(tier) || 0) - 1));
    this.ceiling = Math.max(this.ceiling, this._before ?? 0);
    this._before = null;
  }

  /** The second at the lowest scale is over. */
  _probed({ ms, quick }, tier, auto) {
    const before = this._probing;
    this._probing = 0;
    this._skip = 0.3;
    this.revision++;
    if (!quick && ms > 28) {
      this.capped = true;
      this._note('cap', ms);
      return null;
    }
    this._notCap = NOT_CAPPED;
    // Behind a display of 60 Hz 33 ms can be anything over 16.7: the second look says how much at most.
    const most = Math.min(before, Math.max(ms, 1000 / 60) * timeAt(this._scaleTaken()) / timeAt(FLOOR));
    const guess = ms < GOALS.smooth.fast ? (most + 1000 / 60) / 2 : most;
    this._slow = this._quick > 0 ? 1 : SURE.play;
    return guess > GOALS[this.goal].slow ? this._down(guess, tier, auto, this._quick > 0 ? GOALS[this.goal].fast * 0.97 / guess : 0) : null;
  }

  _scaleTaken() {
    return Math.min(1, ...this.taken.filter((id) => id.startsWith('scale:')).map((id) => Number(id.slice(6))));
  }

  /** @param {number} ratio what the time of a frame must shrink to at once, 0: one step */
  _down(ms, tier, auto, ratio) {
    this._good = 0;
    if (this.wish && this._above(tier, this.wish)) this.wish = null;       // no room for the tier above after all
    const back = this.since <= HELD + 1 ? this._climbed : null;
    this._climbed = null;
    if (back && !this.taken.includes(back)) {      // the step given back did not hold
      this._failed(back);
      this.taken.push(back);
      this._note('failed', ms, { down: [back] });
      this._slow = 0;
      return null;
    }
    if (this._bound) return this._relieve(ms, tier, auto);
    const steps = this.steps(tier, auto);
    const next = this._below(tier);
    const goal = GOALS[this.goal];
    const over = auto && next && ms > goal.tier[tier];
    const now = steps.reduce((k, step) => (this.taken.includes(step.id) ? k * step.left : k), 1);
    const bare = over && (now * goal.fast) / ms < BARE;
    this._confirm = bare && ratio > 0;
    if (bare && this._slow >= (ratio ? SURE.quick : SURE.play)) return this._lower(tier, next, ms, ratio, now);
    // Not sure yet that High must go. At the start it sheds as far as High is worth it, later only the size until the next window.
    const enough = bare && ratio ? Math.max(ratio, BARE / now) : ratio;
    const down = [];
    let left = 1;
    for (const step of bare && !ratio ? steps.filter(({ scale }) => scale >= FIRST_SCALE - 1e-6) : steps) {
      if (this.taken.includes(step.id)) continue;
      if (ratio && left <= enough) break;
      down.push(step.id);
      left *= step.left;
      if (!ratio) break;
    }
    if (over && (ratio ? left > ratio && !bare : !down.length && ++this._atFloor >= 2)) {
      return this._lower(tier, next, ms, ratio, now);
    }
    if (down.length) {
      this._take(down);
      this._note(ratio ? 'quick' : 'slow', ms, { down });
      if (ratio) this._skip = 0.3;
    }
    return null;
  }

  /** The frame is full of our own script: what saves draw calls goes, then the tier. */
  _relieve(ms, tier, auto) {
    this._confirm = false;
    const down = this.steps(tier, auto).filter((s) => s.calls >= SCRIPT.calls && !this.taken.includes(s.id)).slice(0, this._far ? SCRIPT.steps : 1).map((s) => s.id);
    if (down.length) {
      this._take(down);
      this._note('script', ms, { down });
      return null;
    }
    const next = this._below(tier);
    if (!auto || !next || ms <= SCRIPT.tier[this.goal] || ++this._atFloor < SCRIPT.windows) return null;
    if (this._relief && this._ours > this._relief * SCRIPT.relief) return null;
    this._relief = this._ours;
    return this._lower(tier, next, ms, 0, 1, 'script');
  }

  _take(ids) {
    for (const id of ids) if (this._t - (this._given.get(id) ?? -Infinity) < TRIED) this._failed(id);
    this.taken.push(...ids);
  }

  _failed(id) {
    this._given.delete(id);
    this._fails.set(id, (this._fails.get(id) || 0) + 1);
    this._patience = Math.min(this._patience * 2, PATIENCE);
  }

  /** The tier below, null when there is none or when it is wished for already: then this one makes do with its steps. */
  _below(tier) {
    const next = TIERS[TIERS.indexOf(tier) - 1] || null;
    return next && next === this.wish ? null : next;
  }

  _above(tier, other) {
    return TIERS.indexOf(other) > TIERS.indexOf(tier);
  }

  /** A tier that only a loading pause could bring is not changed to while he plays. @returns {null} */
  _later(next, ms, why) {
    if (this.wish !== next) {
      this.wish = next;
      this._note(why, ms, { later: next });
    }
    return null;
  }

  /** @param {number} ratio as in `_down` @param {number} [now] what the steps taken have left of a frame */
  _lower(tier, next, ms, ratio, now = 1, why = 'slow') {
    this.losses.set(tier, (this.losses.get(tier) || 0) + 1);
    if (crosses(tier, next)) {
      this._before = this.ceiling;
      this.ceiling = Math.min(this.ceiling, TIERS.indexOf(tier));
      this._slow = this._atFloor = 0;
      this._confirm = false;
      return this._later(next, ms, why);
    }
    this.ceiling = Math.min(this.ceiling, TIERS.indexOf(next));
    const steps = this.steps(next, true);
    const keep = [];
    if (ratio) {                                   // from the start: only as far as it must
      let left = TIER_TIME[next] / TIER_TIME[tier] / now;
      for (const step of steps) {
        if (left <= ratio) break;
        keep.push(step.id);
        left *= step.left;
      }
    } else for (const step of steps) if (step.knob && this.taken.includes(step.id)) keep.push(step.id);      // full size again, the rest stays down
    this._lowering = keep;
    this._slow = this._atFloor = 0;
    this._note(why, ms, { tier: next });
    return next;
  }

  /** The second with the pixels of a lost tier is over. */
  _looked({ ms, real }, tier, auto) {
    this._look = 0;
    this._skip = 0.3;
    this._good = this._room = 0;
    this.revision++;
    const next = TIERS[TIERS.indexOf(tier) + 1];
    const goal = GOALS[this.goal];
    if (!auto || !next) return null;
    if (!(ms < goal.fast && real <= goal.slow)) {
      this.losses.set(next, RETRY.losses);         // for this session: the next one may look again
      this._note('look', ms);
      return null;
    }
    this.ceiling = TIERS.indexOf(next);
    if (crosses(tier, next)) return this._later(next, ms, 'calm');
    this._note('calm', ms, { tier: next });
    this._quick = QUICK;                           // measured as at the start
    return next;
  }

  _calm(fast, ms, tier, auto, raise) {
    this._slow = this._atFloor = 0;
    this._confirm = false;
    if (this._climbed && this.since >= HELD) {      // it holds
      this._climbed = null;
      this._patience = Math.max(CALM, this._patience / 2);
    }
    if (!fast) {
      this._good = this._room = 0;
      return null;
    }
    this._good++;
    this._room ||= this._t;
    if (this.taken.length) {
      if (this._good < this._patience) return null;
      const group = (id) => id.slice(0, id.lastIndexOf(':'));
      const down = new Set(this.left.map(group));  // nor what lies above a step that stays down
      const order = this.steps(tier, auto).map((s) => s.id);
      const up = this.taken.filter((id) => !down.has(group(id))).sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
      if (!up) return null;
      this._good = this._room = 0;
      this.taken = this.taken.filter((id) => id !== up);
      this._note('calm', ms, { up: [up] });
      this._climbed = up;
      this._given.set(up, this._t);
      return null;
    }
    const next = TIERS.indexOf(tier) + 1;
    if (!auto || !raise || this._good < RAISE || next >= TIERS.length) return null;
    if (next > this.ceiling) {
      const lost = this.losses.get(TIERS[next]) || 0;
      if (lost && lost < RETRY.losses && next === this.ceiling + 1 && this._t - this._room >= RETRY.calm) {
        this._look = Math.sqrt(TIER_PIXELS[TIERS[next]] / TIER_PIXELS[tier]);
        this._skip = 0.3;                          // frames under way, and the new size
        this.revision++;
      }
      return null;
    }
    if (crosses(tier, TIERS[next])) return this._later(TIERS[next], ms, 'calm');
    this._good = 0;
    this._note('calm', ms, { tier: TIERS[next] });
    return TIERS[next];
  }
}

/** Frame times of whole minutes of play. Frames of a second and more are counted by themselves: one of them would hide all others. */
export class PlayLog {
  /** @param {number[]} [minutes] which ones to keep, from 0 */
  constructor(minutes = [0, 9]) {
    this.seconds = 0;
    /** Frames of a second and more since play began: how many, and the longest in s. */
    this.stalls = { n: 0, longest: 0 };
    this._last = new Float32Array(3600);            // ms of the last frames, in turns
    this._sorted = new Float32Array(3600);
    this._n = 0;
    this._kept = new Map(minutes.map((m) => [m, { times: new Float32Array(8000), n: 0, stalls: { n: 0, longest: 0 } }]));
  }

  frame(rdt) {
    const m = this._kept.get(Math.floor(this.seconds / 60));
    if (rdt >= STALL) {
      for (const s of m ? [this.stalls, m.stalls] : [this.stalls]) {
        s.n++;
        s.longest = Math.max(s.longest, rdt);
      }
    } else if (m && m.n < m.times.length) m.times[m.n++] = rdt * 1000;
    if (rdt < STALL) this._last[this._n++ % this._last.length] = rdt * 1000;
    this.seconds += rdt;
  }

  /** The last 3,600 frames, a minute at 60 a second. @returns {{ frames: number, median: number, low: number }|null} ms: the median, and the mean of the slowest hundredth */
  recent() {
    const n = Math.min(this._n, this._last.length);
    if (n < 30) return null;
    const sorted = this._sorted.subarray(0, n);
    sorted.set(this._last.subarray(0, n));
    sorted.sort();
    const from = Math.min(n - 1, Math.floor(n * 0.99));
    let sum = 0;
    for (let i = from; i < n; i++) sum += sorted[i];
    return { frames: n, median: sorted[n >> 1], low: sum / (n - from) };
  }

  /**
   * @returns {{ frames: number, seconds: number, ms: number, low: number, stalls: { n: number, longest: number } }|null} `ms` mean, `low` mean
   *   of the slowest hundredth, both without the `stalls`: frames of a second and more, the longest in s
   */
  minute(i) {
    const m = this._kept.get(i);
    if (!m || m.n < 2) return null;
    const sorted = m.times.slice(0, m.n).sort();
    const mean = (from) => {
      let sum = 0;
      for (let k = from; k < sorted.length; k++) sum += sorted[k];
      return sum / (sorted.length - from);
    };
    return { frames: m.n, seconds: (mean(0) * m.n) / 1000, ms: mean(0), low: mean(Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))), stalls: { ...m.stalls } };
  }
}

/** Where the rung that held is kept between sessions, and for how long. */
const STORE = 'pace';
const VERSION = 2;
const MEMORY = 3 * 24 * 3600 * 1000;               // ms

/**
 * What tells one build of the code from another: `data-build` of the page if it has one, else what the one code file of the published
 * page gives away: the lines where its core stands, which move with whatever is bundled above them, and its size where the browser tells
 * it (a sandboxed frame does not). Nothing when the game is served from its sources. Always to be called from the same place.
 */
export function buildOf(stack = new Error().stack) {
  const named = globalThis.document?.documentElement?.dataset?.build;
  if (named) return named;
  const lines = [...String(stack).matchAll(/\bapp\.js[^:\s]*:(\d+)/g)].map((m) => m[1]);
  if (!lines.length) return '';
  const file = globalThis.performance?.getEntriesByType?.('resource').find((e) => /\bapp\.js(\?|$)/.test(e.name));
  return [file?.decodedBodySize || 0, ...lines.slice(0, 6)].join('.');
}

/**
 * The rung that held in the last session here, with this build and not too long ago, or null: `{ tier, goal, taken, lost, losses, data }`.
 * `lost`: a tier that is left alone; `losses`: `{ tier, n, t, all }`, how often a tier was lost and when for the last time, and `all` of them by tier; `data`: build of the
 * map. When the time of the lost tier is over everything is measured afresh.
 */
export function heldRung(storage, build = '') {
  const s = storage?.get(STORE);
  const fresh = (t) => Date.now() - t < MEMORY;
  if (!s || s.v !== VERSION || s.build !== build || !TIERS.includes(s.tier) || !Array.isArray(s.taken) || !fresh(s.t)) return null;
  if (!s.losses) return s;
  if (fresh(s.losses.t)) return s;
  return s.lost ? null : { ...s, losses: null };
}

/** Words of the page of the pause menu. */
const OFFERS = {
  en: { lower: 'Lower quality now', higher: 'Higher quality now', change: 'Change now', note: 'Everything is loaded again, which takes some seconds. Otherwise it changes when you next start the game.', working: 'Changing the quality…' },
  pt: { lower: 'Baixar a qualidade já', higher: 'Subir a qualidade já', change: 'Mudar já', note: 'Carrega tudo de novo, o que demora alguns segundos. Senão, muda quando voltares a abrir o jogo.', working: 'A mudar a qualidade…' },
};

export class Pace {
  /** @param {object} ctx @param {import('./knobs.js').Knobs|null} [knobs] */
  constructor(ctx, knobs = null) {
    this.ctx = ctx;
    this.knobs = knobs;
    const goal = () => (ctx.config.get('gfx.goal') === 'sharp' ? 'sharp' : 'smooth');
    this.pacer = new Pacer({ knobs: (tier) => (knobs ? knobs.steps(tier) : []), goal: goal() });
    this.log = new PlayLog();
    this.hitches = new Hitches();
    if (ctx.scheduler) this.hitches.watch(ctx.scheduler);
    /** ms of script a frame, smoothed. */
    this.script = 0;
    this.crawl = new Crawl();
    this._changing = false;
    this._wish = null;                             // of the pacer, as stored and offered
    this._revision = -1;                           // of the pacer, and of the knobs, as shown
    this._version = -1;
    this._told = '';
    this._second = 0;
    /** For `pacer.frame`, the same object every time. */
    this._frame = { tier: '', auto: false, saving: false, script: 0 };
    this._build = ctx.build ?? buildOf();
    let stored = heldRung(ctx.storage, this._build);
    this._lost = stored && TIERS.includes(stored.lost) ? stored.lost : null;       // tier that could not be held here
    this._losses = (stored && stored.losses) || null;
    if (this._losses) for (const [tier, n] of Object.entries(this._losses.all || { [this._losses.tier]: this._losses.n })) this.pacer.losses.set(tier, n);
    this.pacer.ceiling = this._highest();
    if (stored) ctx.config.held = stored.tier;
    const { events } = ctx;
    const forget = () => {
      this._lost = this._losses = null;
      this.pacer.losses.clear();
      this.pacer.ceiling = this._highest();
      this.pacer.wish = this._wish = null;
      ctx.game?.offerQuality?.(null);
    };
    events.on('quality:change', () => {
      this.pacer.retier();
      this._wish = null;
      this.pacer.ceiling = Math.min(this.pacer.ceiling, this._highest());       // a lost context may have been the reason
      this._show(true);
      this._passes();
    });
    events.on('core:play', () => {
      const { config } = ctx;
      if (stored && stored.data !== this._data()) {                             // another map: what it costs is not known
        stored = null;
        forget();
      }
      if (stored && !config.fixedPixelRatio && config.phone && stored.tier === config.quality && stored.goal === this.pacer.goal && !this.pacer.taken.length) {
        this.pacer.restore(stored.taken);
        this.pacer.prune(config.quality, config.autoTier);
        this._show();
      }
      this.pacer.start();
      this.crawl.reset(CRAWL.start);
    });
    events.on('game:teleport', () => this.crawl.reset(CRAWL.start));
    ctx.i18n?.register('pace', OFFERS);
    events.on('game:ready', () => { this._show(true); this._entries(); });
    events.on('game:resume', () => { this.pacer.rest(); this.crawl.reset(CRAWL.settle); });
    // On a phone the pacer has made it, elsewhere the rule of `main.js`.
    events.on('quality:offer', ({ tier }) => { if (tier && !this._wish) this._offered(tier); this._entries(); });
    events.on('config:change', ({ key }) => {
      if (key === 'core.autoTier') {               // the player gives the choice back
        forget();
      } else if (key === 'core.quality') {
        if (!this._changing) forget();
        if (!this._changing) this.pacer.start();
      } else if (key === 'gfx.goal') {
        this.pacer.goal = goal();
        this.pacer.prune(ctx.config.quality, ctx.config.autoTier);
        this._show();
      } else if (key.startsWith('gfx.knob.')) {
        this.pacer.prune(ctx.config.quality, ctx.config.autoTier);
        this._show();
      }
    });
  }

  /**
   * A light change makes programs anew for these passes, 20 to 70 ms each on a slow phone and more than one in the first frame that draws them. So
   * they rest until all systems have been told, and come back one a frame.
   */
  _passes() {
    const { knobs } = this;
    const { game, config } = this.ctx;
    if (!knobs || !game?.addTurn) return;
    for (const def of knobs.list()) {
      if (def.id !== 'post.smaa' && def.id !== 'post.ao') continue;
      if (knobs.level(def.id) === 0 && game.addTurn(() => def.apply(knobs.level(def.id), config.quality))) def.apply(1, config.quality);
    }
  }

  /** Build of the map. */
  _data() {
    return this.ctx.world?.manifest?.build ?? '';
  }

  /** The rung for the next start: the one that held here, or a tier that is waiting for it, whole. */
  _store() {
    const { storage, config, game } = this.ctx;
    const { goal, proven, taken } = this.pacer;
    this.pacer.proven = null;
    const s = { v: VERSION, tier: game?.offer || config.quality, goal, taken: game?.offer ? [] : proven || [...taken], lost: config.autoTier ? this._lost : null, losses: config.autoTier ? this._losses : null, build: this._build, data: this._data() };
    const text = JSON.stringify(s);
    if (text === this._told) return;
    this._told = text;
    storage?.set(STORE, { ...s, t: Date.now() });
  }

  /** The pause menu, while a tier is offered: a page of `ui`, or of core's own menu, that says what it takes, with one row. */
  _entries() {
    const { game, systems } = this.ctx;
    this._page?.remove();
    this._page = null;
    if (!game.offer) return;
    const run = () => {
      this.ctx.events.emit('ui:notify', { text: this.ctx.i18n.t('pace.working'), kind: 'info', seconds: 20 });
      game.takeOffer().catch((error) => this.ctx.debug.error('core', error, 'pace'));
    };
    const page = { title: game.offer === 'low' ? 'pace.lower' : 'pace.higher', rows: () => [{ type: 'action', key: 'pace.change', note: 'pace.note', id: 'change', close: true, run }] };
    if (systems?.ui?.addPage) this._page = systems.ui.addPage('quality-now', page);
    else if (game.shell?.page && !game.shell.released) this._page = game.shell.page('quality-now', page);
  }

  /** `next` is or will be in effect instead of the present tier: which tiers were lost, and when. */
  _book(next) {
    const { config } = this.ctx;
    const { losses } = this.pacer;
    const entry = (tier, t) => ({ tier, n: losses.get(tier) || 1, t, all: Object.fromEntries(losses) });
    if (TIERS.indexOf(next) < TIERS.indexOf(config.quality)) {
      this._lost = config.quality;
      this._losses = entry(this._lost, Date.now());
    } else if (this._lost && TIERS.indexOf(next) >= TIERS.indexOf(this._lost)) {                                // tried once more
      this._lost = TIERS.slice(TIERS.indexOf(next) + 1).find((t) => losses.get(t)) || null;               // one above may be lost, too
      if (this._lost) this._losses = entry(this._lost, this._losses.t);
    }
  }

  /** The pacer wishes for a tier that would need a pause, or no longer does. */
  _wished(tier) {
    const { game, config } = this.ctx;
    this._wish = tier;
    if (tier) this._book(tier);
    else if (this._lost === config.quality) {        // it was not lost after all; one above it may be
      const { losses } = this.pacer;
      this._lost = TIERS.slice(TIERS.indexOf(config.quality) + 1).find((t) => losses.get(t)) || null;
      this._losses = this._lost && { ...this._losses, tier: this._lost, n: losses.get(this._lost), all: Object.fromEntries(losses) };
    }
    game.offerQuality(tier);
    this._store();
  }

  /** Not on a phone: the tier waits for the next start. One that was lost there twice is not offered again. */
  _offered(tier) {
    const { game, config } = this.ctx;
    if (config.fixedPixelRatio) return;
    const { losses } = this.pacer;
    if (TIERS.indexOf(tier) < TIERS.indexOf(config.quality)) losses.set(config.quality, (losses.get(config.quality) || 0) + 1);
    else if ((losses.get(tier) || 0) >= RETRY.losses) { game.offerQuality(null); return; }
    this._book(tier);
    this._store();
  }

  /** Another tier, now. @param {boolean} [pause] even if every system must be made anew */
  _change(next, pause = false) {
    const { game } = this.ctx;
    this._changing = true;
    game.setQuality(next, { auto: true, now: pause }).catch((error) => this.ctx.debug.error('core', error, 'pace')).finally(() => {
      this._changing = false;
      this.pacer.rest();
      this.crawl.reset(CRAWL.settle);
      this._show();
    });
  }

  /** Index of the highest tier that the crash guard, and the test drawings once they were made, allow. */
  _highest() {
    const { config } = this.ctx;
    const top = TIERS[TIERS.length - 1];
    const allowed = TIERS.indexOf(this.ctx.gfx?.probe ? config.allowed(top) : config.guard ? config.guard.cap(top) : top);
    return this._lost ? Math.min(allowed, TIERS.indexOf(this._lost) - 1) : allowed;
  }

  /** Put the rung into effect. @param {boolean} [again] every knob anew */
  _show(again = false) {
    const { config, game } = this.ctx;
    const { pacer, knobs } = this;
    if (!again && pacer.revision === this._revision && (!knobs || knobs.version === this._version)) return;
    this._revision = pacer.revision;
    this._version = knobs ? knobs.version : -1;
    if (config.phone && !config.fixedPixelRatio && pacer.scale !== config.renderScale) {
      config.renderScale = pacer.scale;
      if (game) game.resizeNext = true;            // before the next frame: sizing empties the canvas
    }
    if (!knobs) return;
    knobs.shed(pacer.levels);
    if (again) knobs.apply({ again: true });
  }

  /**
   * Once a drawn frame. @param {number} raw real seconds @param {boolean} saving the battery saver is on
   * @returns {boolean} true when the frame rate is held here, which is so on phones
   */
  frame(raw, saving) {
    const { config, game, time } = this.ctx;
    const { pacer, knobs } = this;
    if (game.phase === 'title' && game.covered && config.phone) pacer.idle(raw);
    if (game.phase !== 'play' || time.paused) return config.phone;
    this.log.frame(raw);
    const { gfx } = this.ctx;
    let script = 0;
    if (gfx?.work) {
      const work = gfx.work();
      this.script = this.script ? this.script * 0.98 + work.script * 0.02 : work.script;
      script = work.script;
      this.hitches.frame(raw, this.log.seconds, work);
    }
    gfx?.counter?.frame(raw);
    if (knobs && (this._second += raw) > 1) {      // what a system has written meanwhile
      this._second = 0;
      knobs.apply({ held: true });
    }
    if (config.autoTier && !config.fixedPixelRatio && !this._changing && config.quality !== 'low' && this.crawl.frame(raw)) {
      this.crawl.reset(CRAWL.settle);
      const next = pacer.crawls(config.quality, raw * 1000, config.phone);
      if (next) {
        this._book(next);
        this._change(next, next === 'low');
      } else this._show();
      return config.phone;
    }
    if (!config.phone) return false;
    if (config.fixedPixelRatio || this._changing) return true;
    const f = this._frame;
    f.tier = config.quality;
    f.auto = config.autoTier;
    f.saving = saving;
    f.script = script;
    const next = pacer.frame(raw, f);
    if (next && config.allowed(next) === config.quality) {
      pacer.ceiling = TIERS.indexOf(config.quality);           // the device or the crash guard does not allow it: do not ask again
      pacer.losses.delete(next);
    } else if (next) {
      this._book(next);
      this._change(next);
    } else {
      if (pacer.wish && config.allowed(pacer.wish) === config.quality) {
        pacer.ceiling = TIERS.indexOf(config.quality);
        pacer.losses.delete(pacer.wish);
        pacer.wish = null;
      }
      if (pacer.wish !== this._wish) this._wished(pacer.wish);
      this._show();
      if (pacer.proven) this._store();
    }
    return true;
  }
}

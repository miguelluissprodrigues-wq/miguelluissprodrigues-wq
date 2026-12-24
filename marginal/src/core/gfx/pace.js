/**
 * Holding the frame rate on a phone (docs/PHONE.md §1): `Pacer` turns frame times into a rung of a ladder of steps, `PlayLog` keeps
 * the frame times for the device report, `Pace` ties both to the game, to the knobs (`knobs.js`) and to the book of hitches.
 *
 * The ladder: render scale down to 0.9, the knobs one level at a time in their fixed order, the scale down to the floor of the tier,
 * the tier. *Smooth* does that as soon as 60 frames a second are not held; *Sharp* keeps the scale until the knobs are used up, and
 * lets frames grow to 25 ms first.
 *
 * - Judged are windows of two seconds, by the mean of their frames without the hitches (`hitches.js`): a hitch is loading or compiling
 *   and sheds nothing.
 * - Down: two long windows, then one step a window; far too long, a window a second. In the first three seconds of play it works out
 *   from the estimated savings how far to go and jumps.
 * - Up: the last step taken is given back after calm windows, more of them after every step that did not hold. A step that did not
 *   hold twice stays down for the session.
 * - When our own script fills the frame the picture is not what costs: only knobs that save draw calls go.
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
const LOADING = 0.25;                              // s: longer frames are not even looked at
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
 * single second: so many windows in a row must say it.
 */
const BARE = 0.55;
const SURE = { quick: 2, play: 4 };
/** Our own script takes more than this part of a frame: the GPU waits for it. Only knobs that save so many draw calls can help then. */
const SCRIPT = { part: 0.8, calls: 4 };
const FAR = 1.35;                                  // times too long: windows get short
/** Share of the time of a frame that goes with the pixels drawn, and time of a tier with nothing shed, High 1. Estimates. */
const PER_PIXEL = 0.8;
const TIER_TIME = { low: 0.15, medium: 0.45, high: 1, ultra: 1.25 };

const round = (v) => Math.round(v * 20) / 20;
const timeAt = (scale) => 1 - PER_PIXEL + PER_PIXEL * scale * scale;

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
    /** Highest tier it may choose. */
    this.ceiling = TIERS.length - 1;
    /** Ids of the steps taken, in their order. */
    this.taken = [];
    /** What it did and why: `{ t, why, ms, down: string[], up: string[], tier? }`; `why`: slow quick calm failed cap script. */
    this.log = [];
    /** Windows since the last change. */
    this.since = 0;
    /** Steps that were in effect when four windows had passed without a change: the rung that held. Null until then. */
    this.proven = null;
    /** Goes up with every change of `scale` or `levels`. */
    this.revision = 0;
    this._t = 0;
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
    this._lowering = null;
    this.rest();
  }

  /** Render scale to draw at. */
  get scale() {
    if (this._probing) return FLOOR;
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
    this._sum = this._n = this._script = 0;
    this._good = this._slow = this._atFloor = this._odd = 0;
  }

  /** The first seconds of play, or of a tier the player chose: measure and jump. */
  start() {
    this._quick = QUICK;
    this.rest(0.4);
  }

  /** Another tier is in effect. Steps that it has too stay taken when the pacer went down to it. */
  retier() {
    const keep = this._lowering;
    this._lowering = null;
    this.proven = null;
    this._probing = 0;
    this._climbed = null;
    this._notCap = 0;
    this._patience = CALM;
    this.taken = keep || [];
    this.since = 0;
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
    if (this.log.length > 60) this.log.shift();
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
    if (rdt > LOADING) return null;
    if (this._skip > 0) {
      this._skip -= rdt;
      return null;
    }
    if (this._n < this._frames.length) this._frames[this._n++] = rdt * 1000;
    this._sum += rdt;
    this._script += script;
    if (this._quick > 0) this._quick -= rdt;
    const quick = this._quick > 0 || this._probing > 0;
    if (this._sum < (quick || this._far ? SHORT : WINDOW)) return null;
    const w = this._read();
    this._bound = this._script / this._n > w.ms * SCRIPT.part;
    this._sum = this._n = this._script = 0;
    return this._judge(w, tier, auto, saving, quick);
  }

  /** What a window says: `ms` mean without the hitches; `least` that of its calmer half, for loading that fills a part of it; `steady`: the beat of a 30 Hz display; `odd`: a beat it cannot show. */
  _read() {
    const all = this._frames.subarray(0, this._n);
    const middle = this._n >> 1;
    const sorted = this._sorted.subarray(0, this._n);
    sorted.set(all);
    const over = hitchOver(sorted.sort()[middle]);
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
    const odd = half > Math.max(1, this._n * CAP.half);
    return { ms: mean(0, this._n), least: Math.min(mean(0, middle), mean(middle, this._n)), odd, quick: quick > Math.max(1, this._n * CAP.quick), steady: near >= this._n * CAP.beat && quick <= Math.max(1, this._n * CAP.quick) && !odd };
  }

  _judge(w, tier, auto, saving, quick) {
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
    if (ms <= goal.slow || (halved ? w.least / 2 : w.least) <= goal.slow) return this._calm(ms < goal.fast, ms, tier, auto, !halved);
    if (!halved && !this._bound && w.steady && !this._notCap && (quick || this._slow >= 1)) {
      this._probing = w.ms;
      this._skip = 0.3;                            // frames under way
      this.revision++;
      return null;
    }
    this._good = 0;
    if (++this._slow < 2 && !quick && !(this._climbed && this.since <= HELD)) return null;
    return this._down(ms, tier, auto && !saving, quick && !halved ? goal.fast * 0.97 / ms : 0);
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
    this._slow = SURE.play;
    return guess > GOALS[this.goal].slow ? this._down(guess, tier, auto, this._quick > 0 ? GOALS[this.goal].fast * 0.97 / guess : 0) : null;
  }

  _scaleTaken() {
    return Math.min(1, ...this.taken.filter((id) => id.startsWith('scale:')).map((id) => Number(id.slice(6))));
  }

  /** @param {number} ratio what the time of a frame must shrink to at once, 0: one step */
  _down(ms, tier, auto, ratio) {
    this._good = 0;
    const back = this.since <= HELD + 1 ? this._climbed : null;
    this._climbed = null;
    if (back && !this.taken.includes(back)) {      // the step given back did not hold
      this._failed(back);
      this.taken.push(back);
      this._note('failed', ms, { down: [back] });
      this._slow = 0;
      return null;
    }
    if (this._bound) ratio = 0;
    const steps = this.steps(tier, auto).filter((s) => !this._bound || s.calls >= SCRIPT.calls);
    const next = this._below(tier);
    const over = auto && !this._bound && next && ms > GOALS[this.goal].tier[tier];
    const now = steps.reduce((k, step) => (this.taken.includes(step.id) ? k * step.left : k), 1);
    const bare = over && (now * GOALS[this.goal].fast) / ms < BARE;
    if (bare && this._slow >= (ratio ? SURE.quick : SURE.play)) return this._lower(tier, next, ms, ratio);
    const down = [];
    let left = 1;
    // Not sure yet that High must go: only the size until the next window.
    for (const step of bare ? steps.filter(({ scale }) => scale >= FIRST_SCALE - 1e-6) : steps) {
      if (this.taken.includes(step.id)) continue;
      down.push(step.id);
      left *= step.left;
      if (left <= ratio || !ratio) break;
    }
    if (over && (ratio ? left > ratio && !bare : !down.length && ++this._atFloor >= 2)) {
      return this._lower(tier, next, ms, ratio);
    }
    if (down.length) {
      for (const id of down) if (this._t - (this._given.get(id) ?? -Infinity) < TRIED) this._failed(id);
      this.taken.push(...down);
      this._note(this._bound ? 'script' : ratio ? 'quick' : 'slow', ms, { down });
      if (ratio) this._skip = 0.3;
    }
    return null;
  }

  _failed(id) {
    this._given.delete(id);
    this._fails.set(id, (this._fails.get(id) || 0) + 1);
    this._patience = Math.min(this._patience * 2, PATIENCE);
  }

  _below(tier) {
    return TIERS[TIERS.indexOf(tier) - 1] || null;
  }

  _lower(tier, next, ms, ratio) {
    this.ceiling = Math.min(this.ceiling, TIERS.indexOf(next));
    const steps = this.steps(next, true);
    const keep = [];
    if (ratio) {                                   // from the start: only as far as it must
      let left = TIER_TIME[next] / TIER_TIME[tier];
      for (const step of steps) {
        if (left <= ratio) break;
        keep.push(step.id);
        left *= step.left;
      }
    } else for (const step of steps) if (step.knob && this.taken.includes(step.id)) keep.push(step.id);      // full size again, the rest stays down
    this._lowering = keep;
    this._slow = this._atFloor = 0;
    this._note('slow', ms, { tier: next });
    return next;
  }

  _calm(fast, ms, tier, auto, raise) {
    this._slow = this._atFloor = 0;
    if (this._climbed && this.since >= HELD) {      // it holds
      this._climbed = null;
      this._patience = Math.max(CALM, this._patience / 2);
    }
    if (!fast) {
      this._good = 0;
      return null;
    }
    this._good++;
    if (this.taken.length) {
      if (this._good < this._patience) return null;
      const group = (id) => id.slice(0, id.lastIndexOf(':'));
      const down = new Set(this.left.map(group));  // nor what lies above a step that stays down
      const order = this.steps(tier, auto).map((s) => s.id);
      const up = this.taken.filter((id) => !down.has(group(id))).sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
      if (!up) return null;
      this._good = 0;
      this.taken = this.taken.filter((id) => id !== up);
      this._note('calm', ms, { up: [up] });
      this._climbed = up;
      this._given.set(up, this._t);
      return null;
    }
    const next = TIERS.indexOf(tier) + 1;
    if (!auto || !raise || this._good < RAISE || next > this.ceiling) return null;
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
const VERSION = 1;
const MEMORY = 3 * 24 * 3600 * 1000;               // ms

/** The rung that held in the last session here, or null: `{ tier, goal, taken, lost }`, `lost` a tier that could not be held. */
export function heldRung(storage) {
  const s = storage?.get(STORE);
  if (!s || s.v !== VERSION || !TIERS.includes(s.tier) || !Array.isArray(s.taken) || !(Date.now() - s.t < MEMORY)) return null;
  return s;
}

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
    this._changing = false;
    this._revision = -1;                           // of the pacer, and of the knobs, as shown
    this._version = -1;
    this._told = '';
    this._second = 0;
    const stored = heldRung(ctx.storage);
    this._lost = stored && TIERS.includes(stored.lost) ? stored.lost : null;       // tier that could not be held here
    this.pacer.ceiling = this._highest();
    if (stored) ctx.config.held = stored.tier;
    const { events } = ctx;
    events.on('quality:change', () => {
      this.pacer.retier();
      this.pacer.ceiling = Math.min(this.pacer.ceiling, this._highest());       // a lost context may have been the reason
      this._show(true);
    });
    events.on('core:play', () => {
      const { config } = ctx;
      if (stored && !config.fixedPixelRatio && config.phone && stored.tier === config.quality && stored.goal === this.pacer.goal && !this.pacer.taken.length) {
        this.pacer.restore(stored.taken);
        this.pacer.prune(config.quality, config.autoTier);
        this._show();
      }
      this.pacer.start();
    });
    events.on('game:ready', () => this._show(true));
    events.on('game:resume', () => this.pacer.rest());
    events.on('config:change', ({ key }) => {
      if (key === 'core.autoTier') {               // the player gives the choice back
        this.pacer.ceiling = this._highest();
        this._lost = null;
      } else if (key === 'core.quality') {
        this._lost = null;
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

  _store() {
    const { storage, config } = this.ctx;
    const { goal, proven } = this.pacer;
    this.pacer.proven = null;
    const s = { v: VERSION, tier: config.quality, goal, taken: proven, lost: config.autoTier ? this._lost : null };
    const text = JSON.stringify(s);
    if (text === this._told) return;
    this._told = text;
    storage?.set(STORE, { ...s, t: Date.now() });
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
    if (!config.phone) return false;
    if (config.fixedPixelRatio || this._changing) return true;
    const next = pacer.frame(raw, { tier: config.quality, auto: config.autoTier, saving, script });
    if (next && config.allowed(next) === config.quality) {
      pacer.ceiling = TIERS.indexOf(config.quality);           // the device or the crash guard does not allow it: do not ask again
    } else if (next) {
      if (TIERS.indexOf(next) < TIERS.indexOf(config.quality)) this._lost = config.quality;
      this._changing = true;
      game.setQuality(next, { auto: true }).catch((error) => this.ctx.debug.error('core', error, 'pace')).finally(() => {
        this._changing = false;
        pacer.rest();
        this._show();
      });
    } else {
      this._show();
      if (pacer.proven) this._store();
    }
    return true;
  }
}

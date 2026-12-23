/**
 * Holding the frame rate on a phone (docs/PHONE.md §1): `Pacer` turns frame times into a render scale and a tier, `PlayLog`
 * keeps the frame times of the first and the tenth minute for the device report, `Pace` ties both to the game.
 *
 * Rules, in windows of two seconds:
 *  - a change needs sustained frame times: two slow windows in a row before the first step down, then one step of 0.05 a window;
 *  - below the scale that keeps 1.3 megapixels, 2 on ultra (`phoneScaleFloor`), the tier goes down instead, once, and core does not go
 *    back up to that tier in this session: a phone gets warm and stays so;
 *  - a steady 33 ms may be the system's cap (low power mode) and not a slow GPU. The scale goes down to 0.65 to find out. When
 *    33 ms stay, it is a cap: the scale goes back up, the tier stays, and 33 ms are the new target until frames get faster.
 *    When the frames get faster, it was the GPU. "Steady" is a matter of most frames, not of the mean: a hitch of loading in
 *    between does not end the search, two windows in a row without the beat of 33 ms do.
 */
import { TIERS } from '../tiers.js';
import { phoneScaleFloor } from '../config.js';

const WINDOW = 2;                                  // s
const STEP = 0.05;
const FLOOR = 0.65;
const SLOW = 19.5;                                 // ms: over this 60 frames a second are not held
const FAST = 17.6;                                 // ms: under this they are, with room
const HITCH = 0.25;                                // s: longer frames are loading, not drawing
const STALL = 1;                                   // s: longer frames are counted, not averaged
/**
 * Of the frames in a window under a 30 Hz cap: at least so many last 33 ms, at most so many are shorter, and at most so many last
 * one beat and a half, which only a display that still runs at 60 Hz can show; the others are hitches.
 */
const CAP = { beat: 0.75, quick: 0.05, half: 0.08 };
const RAISE = 8;                                   // calm windows at full scale before the next tier up
/** At the lowest scale: over this many ms the tier goes down. To Low only when the game can hardly be played. */
const TOO_SLOW = { low: Infinity, medium: 28, high: 21, ultra: SLOW };

const round = (v) => Math.round(v * 20) / 20;

export class Pacer {
  constructor() {
    this.scale = 1;
    /** The system caps the page at 30 frames a second. */
    this.capped = false;
    /** Highest tier it may choose. */
    this.ceiling = TIERS.length - 1;
    this._patience = 2;
    this._sinceUp = Infinity;
    this.rest();
  }

  /** Forget what was measured and look away for a moment: after a pause, a teleport, a change of tier. */
  rest(seconds = 2) {
    this._skip = seconds;
    this._time = this._frames = this._near = this._quick = this._half = 0;
    this._good = this._slow = this._atFloor = 0;
    this._steady = true;                           // the slow run may be a cap of the system
    this._doubt = 0;                               // windows in a row that say the contrary
    this._odd = 0;
    this._before = this.scale;                     // the scale it began with
  }

  /** Another tier is in effect. */
  retier() {
    this.scale = 1;
    this._patience = 2;
    this._sinceUp = Infinity;
    this.rest(4);
  }

  /**
   * @param {number} rdt real seconds of the last frame
   * @param {{ tier: string, auto: boolean, saving?: boolean }} o `auto`: the tier may change; `saving`: the game itself draws
   *   30 frames a second
   * @returns {string|null} a tier to change to; the scale is in `scale`
   */
  frame(rdt, { tier, auto, saving = false }) {
    if (!(rdt > 0) || rdt > HITCH) return null;
    if (this._skip > 0) {
      this._skip -= rdt;
      return null;
    }
    this._time += rdt;
    this._frames++;
    if (rdt > 0.0305 && rdt < 0.0365) this._near++;
    else if (rdt <= 0.0305) this._quick++;
    else if (rdt > 0.045 && rdt < 0.055) this._half++;
    if (this._time < WINDOW) return null;
    const ms = (this._time / this._frames) * 1000;
    const odd = this._half > Math.max(1, this._frames * CAP.half);
    const steady = this._near >= this._frames * CAP.beat && this._quick <= Math.max(1, this._frames * CAP.quick) && !odd;
    this._time = this._frames = this._near = this._quick = this._half = 0;
    this._sinceUp++;
    if (saving) {
      this._scaleOnly(ms / 2);
      return null;
    }
    if (this.capped) return this._underCap(ms, odd, tier, auto);
    return this._judge(ms, steady, tier, auto);
  }

  _down(floor) {
    if (this._sinceUp <= 2) this._patience = Math.min(this._patience * 2, 32);     // the step up was too much
    this.scale = Math.max(floor, round(this.scale - STEP));
  }

  _scaleOnly(ms) {
    if (ms > SLOW) {
      this._good = 0;
      if (++this._slow >= 2) this._down(FLOOR);
    } else this._calm(ms);
  }

  /** @returns {boolean} the scale is full and has been for `RAISE` calm windows */
  _calm(ms) {
    this._slow = this._atFloor = 0;
    if (ms >= FAST) {
      this._good = 0;
      return false;
    }
    this._good++;
    if (this.scale >= 1) return this._good >= RAISE;
    if (this._good >= this._patience) {
      this._good = 0;
      this._sinceUp = 0;
      this.scale = Math.min(1, round(this.scale + STEP));
    }
    return false;
  }

  _judge(ms, steady, tier, auto) {
    // The player's own tier is kept: there the scale has more room.
    const floor = auto ? phoneScaleFloor(tier) : FLOOR;
    if (ms <= SLOW) {
      // The search for a cap went below the floor of the tier, and the frames got faster: it was the GPU.
      if (this.scale < floor - 1e-6 && auto && this._slow) return this._lower(tier);
      const raise = this._calm(ms);
      const next = TIERS.indexOf(tier) + 1;
      if (!raise || !auto || next > this.ceiling) return null;
      this._good = 0;
      return TIERS[next];
    }
    this._good = 0;
    if (this._slow === 0) {
      this._steady = true;
      this._doubt = 0;
      this._before = this.scale;
    }
    // Two windows in a row change the mind, either way.
    this._doubt = steady === this._steady ? 0 : this._doubt + 1;
    if (this._doubt >= 2) {
      this._steady = steady;
      this._doubt = this._atFloor = 0;
    }
    if (++this._slow < 2) return null;
    const lowest = this._steady ? FLOOR : floor;
    if (this.scale > lowest + 1e-6) {
      this._down(lowest);
      return null;
    }
    if (this._doubt || ++this._atFloor < 2) return null;
    if (this._steady) {
      this.capped = true;
      this._slow = this._atFloor = this._odd = 0;
      return null;
    }
    return auto && ms > TOO_SLOW[tier] ? this._lower(tier) : null;
  }

  _underCap(ms, odd, tier, auto) {
    if (ms < 28) {
      this.capped = false;
      this._slow = this._atFloor = this._good = 0;
      return null;
    }
    this._odd = odd ? this._odd + 1 : 0;           // windows in a row that no 30 Hz display shows: a GPU just short of 30
    if (ms > 37 || this._odd >= 3) {
      if (++this._slow < 2) return null;
      this._before = 0;                            // not back up: it cannot even hold 30
      const floor = auto ? phoneScaleFloor(tier) : FLOOR;
      if (this.scale > floor + 1e-6) this._down(floor);
      else if (++this._atFloor >= 2 && auto && tier !== 'low') return this._lower(tier);
      return null;
    }
    this._slow = this._atFloor = 0;
    if (this.scale < this._before - 1e-6) this.scale = round(this.scale + STEP);
    return null;
  }

  _lower(tier) {
    const i = TIERS.indexOf(tier);
    if (i === 0) return null;
    this.ceiling = Math.min(this.ceiling, i - 1);
    this._slow = this._atFloor = 0;
    return TIERS[i - 1];
  }
}

/** Frame times of whole minutes of play. Frames of a second and more are counted by themselves: one of them would hide all others. */
export class PlayLog {
  /** @param {number[]} [minutes] which ones to keep, from 0 */
  constructor(minutes = [0, 9]) {
    this.seconds = 0;
    /** Frames of a second and more since play began: how many, and the longest in s. */
    this.stalls = { n: 0, longest: 0 };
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
    this.seconds += rdt;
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

export class Pace {
  constructor(ctx) {
    this.ctx = ctx;
    this.pacer = new Pacer();
    this.pacer.ceiling = this._highest();
    this.log = new PlayLog();
    this._changing = false;
    const { events } = ctx;
    events.on('quality:change', () => {
      this.pacer.retier();
      this.pacer.ceiling = Math.min(this.pacer.ceiling, this._highest());       // a lost context may have been the reason
    });
    events.on('game:resume', () => this.pacer.rest());
    events.on('config:change', ({ key }) => {      // the player gives the choice back
      if (key === 'core.autoTier') this.pacer.ceiling = this._highest();
    });
  }

  /** Index of the highest tier that the crash guard, and the test drawings once they were made, allow. */
  _highest() {
    const { config } = this.ctx;
    const top = TIERS[TIERS.length - 1];
    return TIERS.indexOf(this.ctx.gfx?.probe ? config.allowed(top) : config.guard ? config.guard.cap(top) : top);
  }

  /**
   * Once a drawn frame. @param {number} raw real seconds @param {boolean} saving the battery saver is on
   * @returns {boolean} true when the frame rate is held here, which is so on phones
   */
  frame(raw, saving) {
    const { config, game, time } = this.ctx;
    if (game.phase !== 'play' || time.paused) return config.phone;
    this.log.frame(raw);
    if (!config.phone) return false;
    if (config.fixedPixelRatio || this._changing) return true;
    const { pacer } = this;
    const next = pacer.frame(raw, { tier: config.quality, auto: config.autoTier, saving });
    if (next && config.allowed(next) === config.quality) {
      pacer.ceiling = TIERS.indexOf(config.quality);           // the device or the crash guard does not allow it: do not ask again
    } else if (next) {
      this._changing = true;
      game.setQuality(next, { auto: true }).catch((error) => this.ctx.debug.error('core', error, 'pace')).finally(() => {
        this._changing = false;
        pacer.rest();
      });
    } else if (pacer.scale !== config.renderScale) {
      config.renderScale = pacer.scale;
      game.resizeNext = true;                      // before the next frame: sizing empties the canvas
    }
    return true;
  }
}

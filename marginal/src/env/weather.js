/**
 * Weather: five kinds, smooth transitions, the summer climate of the coast, wetness and wind.
 * Three-free, deterministic: the plan of a day depends only on the seed and the day number.
 */
import { addHours } from './clock.js';

export const KINDS = ['clear', 'cloudy', 'overcast', 'fog', 'rain'];

/**
 * What each kind looks like when it has settled.
 * `cloud, fog, rain`: as in `ctx.env.weather`. `cumulus, cirrus, lid, bank`: cloud layers 0…1.
 * `sun`: share of direct light; `sky`: brightness of the sky; `grey`: loss of colour;
 * `logFog`: ln of the fog density per metre; `haze`: height of the pale band at the horizon
 * (sine of elevation); `windX, windZ`: added air velocity, m/s; `north`: share of the north wind.
 */
export const LOOKS = {
  clear: { cloud: 0.08, fog: 0, rain: 0, cumulus: 0, cirrus: 0.4, lid: 0, bank: 0, sun: 1, sky: 1, grey: 0, logFog: Math.log(0.0001), haze: 0.03, windX: 0, windZ: 0, north: 1 },
  cloudy: { cloud: 0.5, fog: 0, rain: 0, cumulus: 0.5, cirrus: 0.5, lid: 0, bank: 0, sun: 0.9, sky: 1.04, grey: 0.12, logFog: Math.log(0.00012), haze: 0.04, windX: 0.8, windZ: 0.5, north: 1 },
  overcast: { cloud: 0.95, fog: 0, rain: 0, cumulus: 0.3, cirrus: 0, lid: 1, bank: 0, sun: 0.07, sky: 0.92, grey: 0.85, logFog: Math.log(0.00022), haze: 0.06, windX: 2.5, windZ: -1.5, north: 0.3 },
  fog: { cloud: 0.4, fog: 1, rain: 0, cumulus: 0, cirrus: 0.2, lid: 0.25, bank: 1, sun: 0.22, sky: 0.95, grey: 0.75, logFog: Math.log(0.0042), haze: 0.16, windX: 1.3, windZ: -0.4, north: 0.1 },
  rain: { cloud: 1, fog: 0.12, rain: 0.8, cumulus: 0.3, cirrus: 0, lid: 1, bank: 0, sun: 0.02, sky: 0.62, grey: 0.92, logFog: Math.log(0.0007), haze: 0.12, windX: 4.5, windZ: -4, north: 0 },
};
const FIELDS = Object.keys(LOOKS.clear);

/** Game hours a change takes (1 h = 2 real minutes). */
const TURN = { clear: 0.7, cloudy: 0.7, overcast: 0.8, fog: 0.9, rain: 0.6 };
/** Game hours a weather set by hand stays before the day's plan takes over again. */
export const DEFAULT_HOLD = 3;
const WET_IN = 0.35;                                  // hours, time constant in full rain
const DRY_IN = 0.9;                                   // hours, at noon in the sun
export const VERSION = 1;

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
const smooth = (v) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/**
 * The weather of a day as `[{ from, kind }]`, hours ascending, first entry at 0.
 * Mostly clear, some mornings with sea fog, the odd overcast day and shower.
 * @param {{ stream: Function }} rng `ctx.rng` @param {number} day
 */
export function dayPlan(rng, day) {
  const clear = { from: 0, kind: 'clear' };
  if (day <= 1) return [clear];                       // the story starts on a clear evening
  const r = rng.stream('environment', 'day', day);
  const type = r.weighted([66, 14, 10, 6, 4]);
  if (type === 1) return [clear, { from: r.range(3.5, 5), kind: 'fog' }, { from: r.range(8.8, 11), kind: 'clear' }];
  if (type === 2) return [clear, { from: r.range(7, 10), kind: 'cloudy' }, { from: r.range(18, 21.5), kind: 'clear' }];
  if (type === 3) return [clear, { from: r.range(4, 7), kind: 'overcast' }, { from: r.range(15, 19), kind: 'cloudy' }, { from: r.range(20.5, 23), kind: 'clear' }];
  if (type === 4) {
    const start = r.range(9, 17);
    const end = start + r.range(1.2, 2.6);
    return [clear, { from: start - r.range(2, 4), kind: 'overcast' }, { from: start, kind: 'rain' }, { from: end, kind: 'cloudy' }, { from: end + r.range(2, 3.5), kind: 'clear' }];
  }
  return r.chance(0.25) ? [clear, { from: r.range(12, 14), kind: 'cloudy' }, { from: r.range(17, 19), kind: 'clear' }] : [clear];
}

/** Kind that a plan has at an hour. */
export function planned(plan, clock) {
  let { kind } = plan[0];
  for (const p of plan) if (clock >= p.from) kind = p.kind;
  return kind;
}

/** Speed of the north wind by the hour, m/s: calm at dawn, fresh in the late afternoon. */
export function northWind(clock) {
  const rise = smooth((clock - 10) / 6.5);
  const fall = clock < 10 ? smooth((clock + 24 - 19) / 10) : smooth((clock - 19) / 10);
  return 1.6 + 6.6 * (clock < 10 ? 1 - fall : rise * (1 - fall));
}

export class Weather {
  /** @param {object} rng `ctx.rng` */
  constructor(rng) {
    this.rng = rng;
    this.kind = 'clear';
    /** The current value of every field of `LOOKS`. */
    this.now = { ...LOOKS.clear };
    this.wetness = 0;
    /** Hours left of a weather set by hand; 0: the plan rules. */
    this.hold = 0;
    this._from = { ...LOOKS.clear };
    this._p = 1;                                      // progress of the change, 0…1
    this._time = { clock: 0, day: 1 };
    this._plan = null;
    this._planDay = 0;
  }

  /**
   * Change the weather.
   * @param {string} kind @param {{ instant?: boolean, hold?: number }} [o] hold in game hours
   * @returns {boolean} whether the kind is another one now
   */
  set(kind, { instant = false, hold = DEFAULT_HOLD } = {}) {
    if (!KINDS.includes(kind)) throw new RangeError('unknown weather: ' + kind);
    if (!(hold >= 0)) throw new RangeError('hold must be 0 or more hours');
    this.hold = hold;
    return this._turn(kind, instant);
  }

  _turn(kind, instant = false) {
    const changed = kind !== this.kind;
    if (changed) {
      Object.assign(this._from, this.now);
      this._p = 0;
      this.kind = kind;
    }
    if (instant) {
      this._p = 1;
      this._blend();
      this.wetness = this.now.rain > 0 ? 1 : 0;
    }
    return changed;
  }

  /**
   * Let time pass. Long spans are cut into steps, so a skipped night has its weather too.
   * @param {number} hours @param {{ clock: number, day: number }} time at the start of the span
   * @param {(kind: string, prev: string) => void} [changed]
   */
  advance(hours, time, changed = () => {}) {
    const t = this._time;
    t.clock = time.clock;
    t.day = time.day;
    for (let left = hours; left > 1e-12;) {
      const h = Math.min(left, 0.05);
      left -= h;
      addHours(t, h);
      if (this.hold > 0) this.hold = Math.max(0, this.hold - h);
      if (this.hold === 0) {
        if (this._planDay !== t.day || !this._plan) {
          this._plan = dayPlan(this.rng, t.day);
          this._planDay = t.day;
        }
        const kind = planned(this._plan, t.clock);
        const prev = this.kind;
        if (kind !== prev && this._turn(kind)) changed(kind, prev);
      }
      if (this._p < 1) {
        this._p = Math.min(1, this._p + h / TURN[this.kind]);
        this._blend();
      }
      this._soak(h, t.clock);
    }
  }

  _blend() {
    const to = LOOKS[this.kind];
    const s = smooth(this._p);
    for (const f of FIELDS) this.now[f] = this._from[f] + (to[f] - this._from[f]) * s;
    // Rain waits for its clouds, and stops before they go.
    const wet = to.rain > this._from.rain ? smooth((this._p - 0.45) / 0.55) : smooth(this._p / 0.5);
    this.now.rain = this._from.rain + (to.rain - this._from.rain) * wet;
  }

  _soak(h, clock) {
    const { rain, sun, fog } = this.now;
    if (rain > 0.02) {
      this.wetness += (Math.min(1, rain * 1.4) - this.wetness) * (1 - Math.exp(-h / WET_IN * rain));
      return;
    }
    const day = clamp01(1 - Math.abs(clock - 13.6) / 8);
    this.wetness *= Math.exp(-h / DRY_IN * (0.3 + 0.7 * day * sun) * (1 - 0.7 * fog));
    if (this.wetness < 0.004) this.wetness = 0;
  }

  /**
   * Air velocity in world x and z, m/s. @param {number} clock hours
   * @param {number} t seconds, for the gusts @param {{ x: number, y: number }} out Vector2
   */
  wind(clock, t, out) {
    const { now } = this;
    const gust = 0.5 * Math.sin(t * 0.37) + 0.3 * Math.sin(t * 0.83 + 1.3) + 0.2 * Math.sin(t * 1.71 + 4.1);
    const speed = northWind(clock) * now.north * (1 + 0.16 * gust);
    const veer = 0.1 * Math.sin(t * 0.11);
    const k = 1 + 0.14 * gust;
    // The nortada: out of the north, a little west of it.
    out.x = speed * Math.sin(0.2 + veer) + now.windX * k;
    out.y = speed * Math.cos(0.2 + veer) + now.windZ * k;
    return out;
  }

  /** JSON-safe state. */
  serialize() {
    return {
      kind: this.kind, p: this._p, from: { ...this._from }, wetness: this.wetness,
      hold: Number.isFinite(this.hold) ? this.hold : -1,
    };
  }

  /** Restore `serialize()`; throws on nonsense and then changes nothing. */
  deserialize(d) {
    const numbers = d && [d.p, d.wetness, d.hold, ...FIELDS.map((f) => d.from && d.from[f])];
    if (!numbers || !KINDS.includes(d.kind) || !numbers.every(Number.isFinite)) throw new Error('bad weather state');
    this.kind = d.kind;
    for (const f of FIELDS) this._from[f] = d.from[f];
    this._p = clamp01(d.p);
    this.wetness = clamp01(d.wetness);
    this.hold = d.hold < 0 ? Infinity : d.hold;
    this._blend();
  }
}

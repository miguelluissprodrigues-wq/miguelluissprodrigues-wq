/**
 * Picture parameters that other systems drive (`post.set`), with smooth transitions. No GPU work.
 *
 * Every caller has a layer of its own, so that the pause menu, the sea and the knock-out can act at
 * the same time and each can let go without knowing of the others. The layers are combined every
 * frame: factors multiply, colours are laid over one another, `blur` and `vignette` take the largest.
 */
import { Color } from 'three';

/** Scalar parameters: neutral value, range, how layers combine. */
export const SCALARS = Object.freeze({
  saturation: { neutral: 1, min: 0, max: 2, combine: (a, b) => a * b },
  contrast: { neutral: 1, min: 0.5, max: 1.5, combine: (a, b) => a * b },
  exposure: { neutral: 1, min: 0, max: 4, combine: (a, b) => a * b },
  warmth: { neutral: 0, min: -1, max: 1, combine: (a, b) => Math.min(1, Math.max(-1, a + b)) },
  vignette: { neutral: 0, min: 0, max: 1, combine: Math.max },
  blur: { neutral: 0, min: 0, max: 1, combine: Math.max },
});
/** Colour parameters: the colour when none is given. */
export const COLOURS = Object.freeze({ tint: 0xffffff, fade: 0x000000 });

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const ease = (t) => t * t * (3 - 2 * t);

function number(name, v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`post: ${name} must be a finite number`);
  return v;
}

const scratch = new Color();

/** Any notation `Color.set` takes, as a new Color. What it cannot read it leaves alone, hence the NaN. */
function colour(name, v) {
  scratch.setRGB(NaN, NaN, NaN);
  if (typeof v !== 'number' || (v >= 0 && v <= 0xffffff)) scratch.set(v);
  if (!Number.isFinite(scratch.r + scratch.g + scratch.b)) throw new TypeError(`post: ${name}: "${v}" is not a colour`);
  return scratch.clone();
}

/** `tint` or `fade` as a caller may write it → { color: Color|null, amount }. */
function overlay(name, v) {
  if (v === null) return { color: null, amount: 0 };
  if (typeof v === 'number') return { color: null, amount: clamp(number(name, v), 0, 1) };
  if (typeof v === 'string' || v?.isColor) return { color: colour(name, v), amount: 1 };
  if (typeof v !== 'object') throw new TypeError(`post: ${name} must be a colour, an amount, { color, amount } or null`);
  for (const key in v) {
    if (key !== 'color' && key !== 'amount') throw new TypeError(`post: ${name} has no "${key}", only color and amount`);
  }
  return {
    color: v.color === undefined ? null : colour(name + '.color', v.color),
    amount: v.amount === undefined ? 1 : clamp(number(name + '.amount', v.amount), 0, 1),
  };
}

/** One value on its way from `from` to `to`. */
class Track {
  constructor(value) {
    this.value = value;
    this.from = value;
    this.to = value;
    this.t = 0;
    this.duration = 0;
  }

  aim(to, duration) {
    // The same target again must not restart the transition, for callers may repeat themselves every
    // frame; but one that wants to be there sooner than the rest of the way takes is heard.
    if (to === this.to && (this.still || duration >= this.duration - this.t)) return;
    this.from = this.value;
    this.to = to;
    this.t = 0;
    this.duration = duration;
    if (duration <= 0) this.value = to;
  }

  step(dt) {
    if (this.value === this.to) return;
    this.t += dt;
    this.value = this.t >= this.duration ? this.to : this.from + (this.to - this.from) * ease(this.t / this.duration);
  }

  get still() {
    return this.value === this.to;
  }
}

/** The parameters of one caller. */
class Layer {
  constructor(name) {
    this.name = name;
    this.scalars = {};
    for (const key in SCALARS) this.scalars[key] = new Track(SCALARS[key].neutral);
    this.colours = {};
    for (const key in COLOURS) {
      this.colours[key] = { amount: new Track(0), r: new Track(0), g: new Track(0), b: new Track(0) };
    }
    this.tracks = [...Object.values(this.scalars), ...Object.values(this.colours).flatMap((c) => Object.values(c))];
    this.leaving = false;
  }

  /** @returns {boolean} whether every value has arrived */
  step(dt) {
    let still = true;
    for (let i = 0; i < this.tracks.length; i++) {
      this.tracks[i].step(dt);
      still = still && this.tracks[i].still;
    }
    return still;
  }
}

/** All layers and their combination. */
export class PictureParams {
  constructor() {
    /** In the order of their first `set`: later ones lie on top. */
    this._layers = [];
    /** Combined values of now; colours in linear light. Refreshed by `step`. */
    this.now = { tint: { color: new Color(), amount: 0 }, fade: { color: new Color(), amount: 0 } };
    for (const name in SCALARS) this.now[name] = SCALARS[name].neutral;
  }

  /**
   * Move parameters of one layer to new values; the ones not named stay as they are.
   * `tint` and `fade` take `{ color, amount }` (amount 1 when missing), a colour, a number (amount), or null (off).
   * @param {object} values
   * @param {{ layer?: string, duration?: number }} [o] duration in real seconds
   */
  set(values, { layer = 'default', duration = 0.3 } = {}) {
    if (number('duration', duration) < 0) throw new RangeError('post: duration must not be negative');
    // Everything is checked before anything changes.
    const plan = [];
    for (const [name, v] of Object.entries(values)) {
      if (Object.hasOwn(SCALARS, name)) {
        const { min, max } = SCALARS[name];
        plan.push([name, clamp(number(name, v), min, max)]);
      } else if (Object.hasOwn(COLOURS, name)) {
        const { color, amount } = overlay(name, v);
        plan.push([name, amount, color]);
      } else {
        throw new TypeError(`post: unknown parameter "${name}" (${[...Object.keys(SCALARS), ...Object.keys(COLOURS)].join(', ')})`);
      }
    }
    let l = this._find(layer);
    if (!l) this._layers.push(l = new Layer(layer));
    l.leaving = false;
    for (const [name, v, color] of plan) {
      if (name in SCALARS) {
        l.scalars[name].aim(v, duration);
        continue;
      }
      const c = l.colours[name];
      // From nothing there is no colour to blend from: start in the new one.
      const hidden = c.amount.value === 0;
      const target = color || (hidden && c.amount.to === 0 ? scratch.set(COLOURS[name]) : null);
      if (target) for (const k of ['r', 'g', 'b']) c[k].aim(target[k], hidden ? 0 : duration);
      c.amount.aim(v, duration);
    }
    this._combine();
  }

  /** Return a layer to neutral and drop it. An unknown layer is ignored. */
  reset({ layer = 'default', duration = 0.3 } = {}) {
    const l = this._find(layer);
    if (!l) return;
    for (const name in l.scalars) l.scalars[name].aim(SCALARS[name].neutral, duration);
    for (const name in l.colours) l.colours[name].amount.aim(0, duration);
    l.leaving = true;
    this.step(0);
  }

  /** Advance the transitions by real seconds and refresh `now`. Runs every frame and allocates nothing. */
  step(dt) {
    const layers = this._layers;
    if (layers.length === 0) return;                 // `now` was left neutral by the last one to go
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].step(dt) && layers[i].leaving) layers.splice(i--, 1);
    }
    this._combine();
  }

  /** Names of the layers in force. */
  get layers() {
    return this._layers.map((l) => l.name);
  }

  _find(name) {
    return this._layers.find((l) => l.name === name);
  }

  _combine() {
    const { now, _layers: layers } = this;
    for (const name in SCALARS) {
      let v = SCALARS[name].neutral;
      for (let i = 0; i < layers.length; i++) v = SCALARS[name].combine(v, layers[i].scalars[name].value);
      now[name] = v;
    }
    for (const name in COLOURS) {
      const out = now[name];
      out.amount = 0;
      for (let i = 0; i < layers.length; i++) {
        const c = layers[i].colours[name];
        const a = c.amount.value;
        if (a <= 0) continue;
        const total = a + out.amount * (1 - a);
        const k = a / total;
        out.color.r += (c.r.value - out.color.r) * k;
        out.color.g += (c.g.value - out.color.g) * k;
        out.color.b += (c.b.value - out.color.b) * k;
        out.amount = total;
      }
    }
  }
}

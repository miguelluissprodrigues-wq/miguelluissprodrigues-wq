/**
 * `ctx.input` (DESIGN 4.5): systems read actions, never keys.
 *
 * Providers (keyboard and mouse, gamepad, touch) feed physical inputs by name through
 * `press`/`release`/`tap`, and analog values in their `poll`. This class owns contexts,
 * the mapping to actions, blocking after a context change and the per-phase edge latch.
 * DOM-free, unit-tested in Node.
 *
 * Emits `input:context { context, prev }`, `input:device { device }`,
 * `input:lock { locked, expected }`, `input:key { code }` (inside the browser's key event).
 */
import { AXES, BASE_CONTEXTS, BUTTONS, KEYS, OVERLAY_CONTEXTS, PAD, invert } from './bindings.js';

/** Rad/s of the arrow keys. */
const ARROW_LOOK_RATE = 2.2;

const KNOWN = new Set([...BUTTONS, ...AXES]);

/**
 * What a physical input does in one context, ready for the per-frame loop: `sign` is 0 for a
 * button, ±1 for one half of the axis `name`.
 */
const parse = (action) => (/[+-]$/.test(action)
  ? { name: action.slice(0, -1), sign: action.endsWith('+') ? 1 : -1 } : { name: action, sign: 0 });

/** `Set.clear()` allocates a new table even for an empty set. */
const empty = (set) => { if (set.size) set.clear(); };

/** Touch buttons carry their action in their name and work in every context. */
const TOUCH = new Map(BUTTONS.map((b) => ['Touch:' + b, [parse(b)]]));

export class Input {
  /**
   * @param {object} o
   * @param {object} o.events ctx.events
   * @param {string} [o.device] initial device
   */
  constructor({ events, device = 'kbm' }) {
    this._events = events;
    this._device = device;
    this._base = 'foot';
    this._stack = [];
    this._providers = [];
    this._held = new Set();                 // physical inputs that are down
    this._taps = new Set();                 // went down since the last poll
    this._blocked = new Set();              // held across a context change: read as up
    this._repeat = new Set();               // physical inputs that repeat their press this frame
    this._down = new Map(BUTTONS.map((b) => [b, false]));
    this._pressed = new Set();
    this._released = new Set();
    this._fixedPressed = new Set();
    this._fixedReleased = new Set();
    this._inFixed = false;
    this._axes = Object.fromEntries(AXES.map((a) => [a, 0]));
    this._look = { dx: 0, dy: 0 };
    this._prompts = new Map();             // action → look of its button, or null
    this._tick = 0;                         // number of the current poll
    this._now = new Map(this._down);        // action → last poll in which it was down
    this._again = new Map(this._down);      // action → last poll in which it was pressed anew
    this._lookX = 0;
    this._lookY = 0;
    this._maps = {};
    for (const c of [...BASE_CONTEXTS, ...OVERLAY_CONTEXTS]) {
      const all = {};
      for (const table of [KEYS[c], PAD[c]]) {
        for (const [action, codes] of Object.entries(table)) all[action] = [...(all[action] || []), ...codes];
      }
      this._maps[c] = new Map([...invert(all)].map(([code, actions]) => [code, actions.map(parse)]));
    }
    /** Set by the keyboard-and-mouse provider. */
    this.pointer = null;
    /** Set by core: key labels for `glyph`. */
    this.glyphs = null;
    /** Speed of the driven vehicle in m/s, told by whoever drives it (`setVehicleSpeed`); 0 on foot. */
    this.vehicleSpeed = 0;
    /** `performance.now()` of the last touch, for the pointer provider. */
    this.lastTouch = -Infinity;
    this._off = new Set();                  // actions without a touch button
    /** Counts the changes made by `offer`. */
    this.offerVersion = 0;
  }

  // --- for systems -------------------------------------------------------------------

  /** Level of an axis: `moveX`, `moveY`, `steer` in −1…1, `throttle`, `brake` in 0…1. */
  axis(name) {
    const v = this._axes[name];
    if (v === undefined) throw new RangeError('unknown axis: ' + name);
    return v;
  }

  /** True while the action is held. */
  down(name) {
    const v = this._down.get(name);
    if (v === undefined) throw new RangeError('unknown action: ' + name);
    return v;
  }

  /** True in the frame the action went down; in the fixed phase, during the next fixed step only. */
  pressed(name) {
    this._checkButton(name);
    return (this._inFixed ? this._fixedPressed : this._pressed).has(name);
  }

  /** True in the frame the action went up; phases as for `pressed`. */
  released(name) {
    this._checkButton(name);
    return (this._inFixed ? this._fixedReleased : this._released).has(name);
  }

  /** Requested camera rotation of this frame in radians; `dy` positive = up. */
  get look() {
    return this._look;
  }

  /** Top of the context stack. */
  get context() {
    return this._stack.length ? this._stack[this._stack.length - 1].name : this._base;
  }

  /** The base context under any overlay: 'foot' | 'vehicle'. */
  get base() {
    return this._base;
  }

  /** Device used last: 'kbm' | 'gamepad' | 'touch'. */
  get device() {
    return this._device;
  }

  /** Set the base context. Called by `player` (or `freedrive`) only. */
  setBase(base) {
    if (!BASE_CONTEXTS.includes(base)) throw new RangeError('unknown base context: ' + base);
    const prev = this.context;
    this._base = base;
    if (base === 'foot') this.vehicleSpeed = 0;
    this._changed(prev);
  }

  /** Push an overlay context. @returns {() => void} pop; may be called more than once, in any order */
  push(context) {
    if (!OVERLAY_CONTEXTS.includes(context)) throw new RangeError('unknown context: ' + context);
    const prev = this.context;
    const entry = { name: context };
    this._stack.push(entry);
    this._changed(prev);
    return () => {
      const i = this._stack.indexOf(entry);
      if (i < 0) return;
      const before = this.context;
      this._stack.splice(i, 1);
      this._changed(before);
    };
  }

  /** True while the pointer is locked to the canvas. */
  get pointerLocked() {
    return !!this.pointer && this.pointer.locked;
  }

  /** Ask for pointer lock; call it inside a click handler. Never throws. @returns {Promise<boolean>} */
  requestLock() {
    return this.pointer ? this.pointer.requestLock() : Promise.resolve(false);
  }

  /** Give the pointer back on purpose: does not count as an unexpected unlock. */
  releaseLock() {
    if (this.pointer) this.pointer.releaseLock();
  }

  /** Forget everything that is held. Physical inputs read as up until pressed again. */
  releaseAll() {
    this._held.clear();
    this._taps.clear();
    this._blocked.clear();
    this._repeat.clear();
    this._pressed.clear();
    this._fixedPressed.clear();
    for (const p of this._providers) if (p.releaseAll) p.releaseAll();
  }

  /** Label of the key or button bound to an action on the device in use, for prompts. */
  glyph(action) {
    this._check(action);
    return this.glyphs ? this.glyphs(action, this._device, this.context) : action;
  }

  /**
   * Announce that a prompt for `interact` or `enterExit` is on screen, or that `crouch` would do something now: touch
   * shows the button only then.
   * @param {{ icon?: string, label?: string, on?: boolean }} [look] of that button while the prompt lasts: `icon` 'road', 'car' or
   *   'stand', `label` an i18n key, `on` whether it is shown as switched on
   */
  setPrompt(action, active, look = null) {
    if (active) this._prompts.set(action, look);
    else this._prompts.delete(action);
  }

  /** What the prompt for the action asked its button to look like, or null. */
  promptLook(action) {
    return this._prompts.get(action) || null;
  }

  /** Take the touch button of an action away while nothing answers it (`offer('map', false)`), or give it back. */
  offer(action, on = true) {
    this._checkButton(action);
    if (on === !this._off.has(action)) return;
    if (on) this._off.delete(action);
    else this._off.add(action);
    this.offerVersion++;
  }

  /** False while `offer` has taken the button away. */
  offered(action) {
    return !this._off.has(action);
  }

  /** Whoever drives a vehicle says how fast it goes, m/s: steering by touch buttons is calmer at speed. */
  setVehicleSpeed(speed) {
    this.vehicleSpeed = Number.isFinite(speed) ? speed : 0;
  }

  /** True while a prompt for the action is on screen. */
  prompted(action) {
    return this._prompts.has(action);
  }

  // --- for providers -----------------------------------------------------------------

  /** Add a provider `{ poll(input, rdt)?, releaseAll()?, dispose()? }`. */
  addProvider(provider) {
    this._providers.push(provider);
  }

  /** A physical input went down. */
  press(code) {
    if (this._held.has(code)) return;
    this._held.add(code);
    this._taps.add(code);
  }

  /** A physical input went up. */
  release(code) {
    this._held.delete(code);
    this._blocked.delete(code);
  }

  /** Something without duration: a wheel notch, a touch tap. */
  tap(code) {
    this._taps.add(code);
  }

  /** Count a held input as pressed again this frame (menu repeat). Call from `poll`. */
  repeat(code) {
    this._repeat.add(code);
  }

  /** Add to an axis for this frame. Call from `poll`; sums are clamped. */
  addAxis(name, value) {
    this._axes[name] += value;
  }

  /** Add view rotation in radians for this frame. Call from `poll`. */
  addLook(dx, dy) {
    this._look.dx += dx;
    this._look.dy += dy;
  }

  /** Record the device in use; emits `input:device` on a change. */
  setDevice(device) {
    if (device === this._device) return;
    this._device = device;
    this._events.emit('input:device', { device });
  }

  /** True when the code is bound in the current context. */
  isBound(code) {
    return this._maps[this.context].has(code);
  }

  /** True when the code does this action in the current context. */
  does(code, action) {
    const list = this._maps[this.context].get(code);
    return !!list && list.some((a) => a.name === action);
  }

  /**
   * The code has been dealt with inside its `input:key`: it gives no edge in the next frame
   * and reads as up until pressed again.
   */
  consume(code) {
    this._taps.delete(code);
    if (this._held.has(code)) this._blocked.add(code);
  }

  /** True when a held input is ignored because the context changed under it. */
  isBlocked(code) {
    return this._blocked.has(code);
  }

  // --- for the frame loop ------------------------------------------------------------

  /** Step 1 of the frame: sample everything and compute edges. Runs every frame: allocates next to nothing. */
  poll(rdt) {
    for (let i = 0; i < AXES.length; i++) this._axes[AXES[i]] = 0;
    this._look.dx = 0;
    this._look.dy = 0;
    empty(this._pressed);
    empty(this._released);
    empty(this._repeat);
    for (const p of this._providers) if (p.poll) p.poll(this, rdt);

    const map = this._maps[this.context];
    const tick = ++this._tick;
    this._lookX = 0;
    this._lookY = 0;
    for (const code of this._held) if (!this._blocked.has(code)) this._use(map, code);
    for (const code of this._taps) if (!this._held.has(code) && !this._blocked.has(code)) this._use(map, code);
    empty(this._taps);

    this._look.dx += Math.sign(this._lookX) * ARROW_LOOK_RATE * rdt;
    this._look.dy += Math.sign(this._lookY) * ARROW_LOOK_RATE * rdt;
    for (let i = 0; i < AXES.length; i++) {
      const a = AXES[i];
      const min = a === 'throttle' || a === 'brake' ? 0 : -1;
      this._axes[a] = Math.min(Math.max(this._axes[a], min), 1);
    }
    const length = Math.sqrt(this._axes.moveX ** 2 + this._axes.moveY ** 2);
    if (length > 1) {
      this._axes.moveX /= length;
      this._axes.moveY /= length;
    }
    for (let i = 0; i < BUTTONS.length; i++) {
      const b = BUTTONS[i];
      const was = this._down.get(b);
      const is = this._now.get(b) === tick;
      if (is && (!was || this._again.get(b) === tick)) {
        this._pressed.add(b);
        this._fixedPressed.add(b);
      }
      if (!is && was) {
        this._released.add(b);
        this._fixedReleased.add(b);
      }
      this._down.set(b, is);
    }
  }

  /** The hooks that follow run in the fixed phase. */
  beginFixed() {
    this._inFixed = true;
  }

  /** End of one fixed step: its edges are spent. */
  endFixed() {
    this._inFixed = false;
    empty(this._fixedPressed);
    empty(this._fixedReleased);
  }

  dispose() {
    for (const p of this._providers) if (p.dispose) p.dispose();
    this._providers = [];
  }

  /** Count one physical input into this frame. */
  _use(map, code) {
    const actions = map.get(code) || TOUCH.get(code);
    if (!actions) return;
    for (const { name, sign } of actions) {
      if (sign === 0) {
        this._now.set(name, this._tick);
        if (this._repeat.has(code) || this._taps.has(code)) this._again.set(name, this._tick);
      } else if (name === 'lookX') {
        this._lookX += sign;
      } else if (name === 'lookY') {
        this._lookY += sign;
      } else if (!code.startsWith('Pad')) {   // triggers: the gamepad provider has added them
        this._axes[name] += sign;
      }
    }
  }

  _changed(prev) {
    const context = this.context;
    if (context === prev) return;
    for (const code of this._held) this._blocked.add(code);
    this._taps.clear();
    this._pressed.clear();
    this._released.clear();
    this._fixedPressed.clear();
    this._fixedReleased.clear();
    for (const b of BUTTONS) this._down.set(b, false);
    for (const a of AXES) this._axes[a] = 0;
    this._events.emit('input:context', { context, prev });
  }

  _checkButton(name) {
    if (!this._down.has(name)) throw new RangeError((KNOWN.has(name) ? 'an axis has no edges: ' : 'unknown action: ') + name);
  }

  _check(name) {
    if (!KNOWN.has(name)) throw new RangeError('unknown action: ' + name);
  }
}

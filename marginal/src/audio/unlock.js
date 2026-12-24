/**
 * Getting the sound to start, and to start again: one small machine round the `AudioContext`.
 *
 * `gesture(type)` is called in the same call stack as every event that may start sound (`EVENTS`). It makes or resumes the context, starts a buffer of
 * one sample and starts the way out (`route.js`). Nothing is believed that the context says of itself: `unlocked` is true only once its clock was seen
 * to move, `stuck` when it says `running` and the clock stands. Nothing here throws; what went wrong stands in `error`.
 * What WebKit does and why this is so: "iPhone" in `docs/systems/audio.md`.
 */

/** Events that a browser may take for the wish to hear something. WebKit does not count `pointerdown` and `touchstart`. */
export const EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];
/** So long a context that was asked to run may take, and a clock may stand, ms. */
export const PATIENCE = 1500;
/** Looks at a clock that must agree that it stands: one look after a long pause of the page proves nothing. */
const LOOKS = 5;
/** Contexts that may fail to be made before it is left alone. */
const MOST = 25;
/** ms between two looks after a gesture, and how many: the frames of the game may stand still. */
const PEEK = 60;
const PEEKS = 40;

export const textOf = (e) => (e ? (e.name && e.message ? `${e.name}: ${e.message}` : String(e.message || e.name || e)) : '');

/** Things a context may lack that the mixing desk cannot do without. */
export function shim(context) {
  if (typeof context.createStereoPanner !== 'function') {
    // Everything in the middle, but heard.
    context.createStereoPanner = () => { const n = context.createGain(); const spare = context.createGain(); spare.gain.value = 0; n.pan = spare.gain; return n; };
  }
  return context;
}

export class Unlock {
  /**
   * @param {object} o
   * @param {typeof AudioContext|undefined} o.Context
   * @param {() => object} [o.options] of a new context
   * @param {object} o.route see `route.js`: `prepare()`, `attach(context)`, `start(type)`, `settled`, `detach()`
   * @param {(context: AudioContext) => void} [o.ready] in every gesture that found something to do, once there is a context: build what plays in it
   * @param {(context: AudioContext) => void} [o.lost] a context is given up, a new one follows
   * @param {() => boolean} [o.visible] @param {() => number} [o.now] ms @param {(fn: () => void, ms: number) => any} [o.later]
   * @param {() => boolean|undefined} [o.active] does the browser say that this event counts?
   */
  constructor({ Context, options = () => ({}), route, ready = () => {}, lost = () => {}, visible = () => true, now = () => performance.now(), later = (fn, ms) => setTimeout(fn, ms), active = () => undefined }) {
    Object.assign(this, { Context, options, route, ready, lost, visible, now, later, active });
    this.context = null;
    /** Somebody made a gesture: the sound shall run whenever the page is seen. */
    this.wanted = false;
    /** The clock of the present context was seen to move. */
    this.unlocked = false;
    this.stuck = false;
    /** The last try to make a context threw. */
    this.denied = false;
    /** Gestures so far, and the first event that counted: `{ type, n }`. */
    this.gestures = 0; this.by = null;
    this.contexts = 0; this.tries = 0;
    /** The last thing that went wrong, as text, and how many did. */
    this.error = ''; this.errors = 0;
    this._refused = 0; this._asked = null; this._seen = null; this._peeks = 0; this._peeking = false; this._last = null;
    this._onState = () => this._state();
  }

  /** Remember what went wrong. */
  fail(where, e) { this.errors++; this.error = `${where}: ${textOf(e)}`.slice(0, 200); }

  /** `'none'` no WebAudio, `'refused'` cannot be made, `'waiting'` for a gesture, else the state of the context. */
  get state() { return this.context ? this.context.state : !this.Context ? 'none' : this.denied ? 'refused' : 'waiting'; }

  /** Everything runs, and is known to. */
  get well() { return this.context?.state === 'running' && this.unlocked && !this.stuck && this.route.settled; }

  /** An event that may start sound. Call it in the handler, with nothing awaited before. */
  gesture(type) {
    if (!this.Context || !this.visible()) return;
    this.wanted = true; this.gestures++;
    try {
      this.check();
      if (this.well) return;
      this.route.prepare();
      this._context(type);
      if (!this.context) return;
      this.route.start(type);
      this.ready(this.context);
      this._peek();
    } catch (e) { this.fail('start', e); }
  }

  _context(type) {
    let c = this.context; const t = this.now();
    if (c?.state === 'closed') { this._forget(); c = null; }
    // It was asked before, had its time, and does not run: something stronger each time.
    let act = 'resume';
    if (c && (this.stuck || (this._asked !== null && c.state !== 'running' && t - this._asked > PATIENCE))) {
      act = (this.stuck ? ['kick', 'renew'] : ['resume', 'kick', 'renew'])[this.tries++ % (this.stuck ? 2 : 3)];
      this._asked = t; this.stuck = false; this._seen = null;
      if (act === 'renew') { this._forget(); try { c.close?.()?.catch?.(() => {}); } catch { /* it is gone either way */ } c = null; }
    }
    const fresh = !c; if (fresh && !(c = this._open())) return;
    // Some browsers let a new one run at once: it gets its first sample all the same.
    if (c.state === 'running' && act !== 'kick' && !fresh) return;
    this._asked ??= t;
    // The first event in which the browser says that the player acts. Where it never says so: the last before it ran.
    if (!this.unlocked && !this.by?.sure) this.by = { type, n: this.gestures, sure: this.active() === true };
    this._prime(c);
    if (act === 'kick') { this._call(c, 'suspend'); this._call(c, 'resume', true); } else this._call(c, 'resume');
  }

  _open() {
    if (this._refused >= MOST) return null;
    let c = null; let error = null;
    for (const given of [[this.options()], []]) { try { c = new this.Context(...given); break; } catch (e) { error = e; } }
    if (!c) { this.denied = true; this._refused++; this.fail('context', error); return null; }
    this.denied = false; this._refused = 0; this.context = shim(c); this.contexts++; this.unlocked = false; this.stuck = false; this._seen = null; this._asked = null;
    try { c.addEventListener?.('statechange', this._onState); } catch { /* then only gestures wake it */ }
    this.route.attach(c); return c;
  }

  /** One silent sample, started in the gesture: the oldest way to wake the sound of a phone, still asked for by some web views. */
  _prime(c) {
    try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, c.sampleRate || 44100); s.connect(c.destination); s.onended = () => { try { s.disconnect(); } catch { /* gone */ } }; s.start(0); } catch (e) { this.fail('first sample', e); }
  }

  /** `suspend` or `resume`; old ones return nothing, some never answer. */
  _call(c, what, quiet = false) {
    try { c[what]?.()?.then?.(() => {}, (e) => { if (!quiet && c === this.context && c.state !== 'running') this.fail(what, e); }); } catch (e) { this.fail(what, e); }
  }

  _forget() {
    const c = this.context; if (!c) return;
    try { c.removeEventListener?.('statechange', this._onState); } catch { /* it had none */ }
    try { this.lost(c); } catch (e) { this.fail('end', e); }
    this.route.detach(); this.context = null; this.unlocked = false; this.stuck = false; this._seen = null; this._asked = null;
  }

  /** A call or an alarm ended, or the system took the sound away for a moment. Core stops it itself only when the page is hidden. */
  _state() {
    const c = this.context; if (!c || !this.wanted || !this.visible()) return;
    if (c.state === 'interrupted' || c.state === 'suspended') { this._last = c.state; this._seen = null; this._asked ??= this.now(); this._call(c, 'resume', true); this._peek(); }
  }

  /** Look at the clocks. As often as one likes; from a frame, from a timer, before a gesture. */
  check() {
    const c = this.context; if (!c) return; const t = this.now();
    if (c.state !== 'running') this._seen = null;
    else {
      const at = c.currentTime; const s = this._seen;
      if (!s || at !== s.at) {
        if (s && at > s.at) { this.unlocked = true; this.stuck = false; this.tries = 0; this._asked = null; }
        this._seen = { at, t, n: 0 };
      } else if (++s.n >= LOOKS && t - s.t > PATIENCE) this.stuck = true;
    }
    this.route.check(t);
  }

  /** The page was hidden, or is seen again: what was seen of the clock counts no more. */
  look() { this._seen = null; this.stuck = false; if (this.visible()) this.route.show(); else this.route.hide(); }

  /** After a gesture look by oneself for a while: before Play, and in a paused game, there may be no frames. */
  _peek() {
    this._peeks = PEEKS; if (this._peeking) return; this._peeking = true;
    const look = () => { this._peeking = false; if (!this.context || --this._peeks <= 0) return; this.check(); if (this.well && !this.route.busy) return; this._peeking = true; this.later(look, PEEK); };
    this.later(look, PEEK);
  }
}

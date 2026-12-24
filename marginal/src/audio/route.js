/**
 * The way out: how the sound leaves the page, so that the silent mode of an iPhone (older ones: the ring/silent switch) does not silence the game.
 *
 * WebAudio alone belongs to the "ambient" session of iOS, which the switch mutes. Ways round it, in this order:
 *
 *   session  `navigator.audioSession.type = 'playback'`, straight to the destination. WebKit ignores the setter WITHOUT AN ERROR in a frame that has no
 *            `microphone` policy, and then reads back `auto`: so it is read back, and believed only then.
 *   beside   straight to the destination, and beside it a silent `<audio>` that plays in a loop: while a page has an audible element, WebKit gives the
 *            whole page the playback session. No latency; when it stops only the switch is back in force. Its file is made here: `data:`, else `blob:`.
 *   through  the sound itself goes through an `<audio>` fed by `createMediaStreamDestination()`. Loads nothing, so no content policy can refuse it; costs latency.
 *   direct   straight to the destination; the switch rules.
 *
 * A way that is refused, fails, or whose clock stands gives way to the next. A refusal lasts until the player asks again; one that only stood still is forgiven
 * after an interruption, when the page is seen again, and after a while. While the sound is switched off no element plays and the session is `ambient`:
 * the music of other apps goes on. Nothing here throws.
 */
import { textOf } from './unlock.js';

/** What the player can choose on the Sound page, in the order in which "try another way" goes through them. */
export const CHOICES = ['auto', 'beside', 'through', 'direct'];
/** The kinds of element, best first. */
const ELEMENTS = ['data', 'blob', 'stream'];
/** So long an element may take to start, and its clock may stand, ms. */
export const STALL = 3000;
/** A kind that stood still is tried again after so long, ms, when nothing else plays; each time four times as long. */
export const AGAIN = 30000;
const LOOKS = 5;
/** Events that may refuse an element for want of a gesture before the next kind is tried. */
const REFUSALS = 6;
const RATE = 8000;
const SECONDS = 4;

/** Is this an iPhone, iPod or iPad, whatever it calls itself? Only there does a switch silence WebAudio. */
export function hasSwitch(nav) {
  try { return /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1) || (Boolean(nav.audioSession) && nav.maxTouchPoints > 1); } catch { return false; }
}

/** A mono WAVE file of 16-bit silence. @returns {Uint8Array} */
export function silence(seconds = SECONDS, rate = RATE) {
  const n = seconds * rate * 2; const bytes = new Uint8Array(44 + n); const v = new DataView(bytes.buffer); const word = (at, s) => { for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i); };
  word(0, 'RIFF'); v.setUint32(4, 36 + n, true); word(8, 'WAVE'); word(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, n, true); return bytes;
}

function dataUrl(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096)); return 'data:audio/wav;base64,' + btoa(s); }

export class Route {
  /**
   * @param {object} o
   * @param {Navigator} o.navigator @param {() => HTMLAudioElement} o.make a new element
   * @param {() => string} [o.choice] one of CHOICES @param {() => boolean} [o.follow] shall the switch silence the game?
   * @param {() => boolean} [o.on] is the sound switched on?
   * @param {(where: string, e: any) => void} [o.fail] @param {() => number} [o.now] ms
   * @param {string} [o.title] what the lock screen may call it
   */
  constructor({ navigator, make, choice = () => 'auto', follow = () => false, on = () => true, fail = () => {}, now = () => performance.now(), title = '' }) {
    Object.assign(this, { nav: navigator, make, choice, follow, on, now, title, _tell: fail });
    this.matters = hasSwitch(navigator); this.context = null;
    /** Everything the game plays comes in here; `out` behind it is what is led one way or another. */
    this.input = null; this.out = null;
    /** `'none'` before the start, `'session'`, `'beside'`, `'through'`, `'direct'`. */
    this.way = 'none';
    /** What became of the session type: `'none'` there is no such thing, `'refused'` set and read back as something else, else the type. */
    this.session = 'none';
    /** kind of element → why not */
    this.failed = {};
    /** kind of element → `{ n, at }`: how often its clock stood, and when last */
    this.stalls = {}; this._held = false;
    this.kind = null; this.el = null; this.playing = false; this.waiting = false; this._refusals = 0; this._seen = null; this._since = 0; this._node = null; this._away = false; this._url = null;
  }

  // ---- the session ---------------------------------------------------------------------------

  /** Ask for the session, in the gesture and before the context is made. @returns {boolean} is it had? */
  prepare() {
    const s = this._session(); if (!s) { this.session = 'none'; return false; }
    const want = this.follow() || !this.on() ? 'ambient' : 'playback'; let got;
    try { if (s.type !== want) s.type = want; got = s.type; } catch (e) { this._tell('session', e); }
    this.session = got === want ? got : 'refused'; return this.session === 'playback';
  }

  _session() { try { return this.nav.audioSession || null; } catch { return null; } }

  // ---- the context ---------------------------------------------------------------------------

  attach(context) {
    this.detach(); this.context = context;
    try { this.input = context.createGain(); this.out = context.createGain(); this.input.connect(this.out); this.out.connect(context.destination); } catch (e) { this.input = this.out = null; this._tell('way out', e); }
  }

  /** Lead a node here instead of to the destination it was connected to. */
  take(node) {
    if (!this.input || !node) return;
    try { node.disconnect(); node.connect(this.input); } catch (e) { this._tell('way out', e); try { node.connect(this.context.destination); } catch { /* it still was */ } }
  }

  detach() { this._drop(); try { this.input?.disconnect(); this.out?.disconnect(); } catch { /* gone with its context */ } this.input = this.out = null; this.context = null; this.way = 'none'; }

  _lead(to) { const { out } = this; if (!out) return; try { out.disconnect(); out.connect(to); } catch (e) { this._tell('way out', e); } }

  /** Straight out, and into the element as well, until that is known to play: better heard twice for a moment than not at all. */
  _both() { this._lead(this.context.destination); try { this.out?.connect(this._node); } catch (e) { this._tell('way out', e); } this.way = 'direct'; }

  // ---- the start ---------------------------------------------------------------------------

  /** Kinds of element that may be used now, best first. */
  _kinds() {
    const c = this.choice(); if (!this.on() || this.follow() || c === 'direct' || !this.matters && c === 'auto') return [];
    if (c === 'auto' && this.session === 'playback') return [];
    return (c === 'through' ? ['stream', 'data', 'blob'] : ELEMENTS).filter((k) => !this.failed[k] || this._due(k));
  }

  /** Did this kind only stand still, long enough ago to try it once more? Not while another one plays. */
  _due(kind) { const s = this.stalls[kind]; return Boolean(s && this.failed[kind] && !this.playing && this.now() - s.at > AGAIN * 4 ** (s.n - 1)); }

  /** What stood still may be tried again; what was refused may not. */
  _forgive() { for (const kind of Object.keys(this.stalls)) delete this.failed[kind]; }

  /** Is there nothing left to do in a gesture? */
  get settled() {
    if (this.way === 'none') return false; const [kind] = this._kinds(); if (!kind) return !this.el;
    return kind === this.kind && !this.waiting && (this.playing || this.now() - this._since < STALL);
  }

  /** An element was asked to play, and is not known to yet. */
  get busy() { return Boolean(this.el) && !this.playing && !this.waiting; }

  /** In a gesture, with a context: start the best way that is left. */
  start() {
    if (!this.context) return; const [kind] = this._kinds();
    if (!kind) { this._drop(); this._straight(); return; }
    if (this.kind !== kind) { this._drop(); this._straight(); delete this.failed[kind]; if (!this._create(kind)) { this.start(); return; } }
    if (!this.playing || this.waiting) this._play();
  }

  _straight() { this.way = this.on() && !this.follow() && this.session === 'playback' ? 'session' : 'direct'; }

  _create(kind) {
    let el = null;
    try {
      el = this.make();
      el.loop = true; el.preload = 'auto'; el.controls = false; try { el.disableRemotePlayback = true; } catch { /* only so that no other loudspeaker is offered */ }
      el.setAttribute?.('playsinline', ''); el.setAttribute?.('x-webkit-airplay', 'deny');
      if (kind === 'stream') {
        if (typeof this.context.createMediaStreamDestination !== 'function') throw new Error('no media stream destination');
        if (!('srcObject' in el)) throw new Error('no srcObject');
        this._node = this.context.createMediaStreamDestination(); this._both(); el.loop = false; el.srcObject = this._node.stream;
      } else if (kind === 'data') el.src = dataUrl(silence());
      else { this._url = URL.createObjectURL(new Blob([silence()], { type: 'audio/wav' })); el.src = this._url; }
    } catch (e) { this.el = null; this._fail(kind, e, true); return false; }
    this.el = el; this.kind = kind; this.playing = false; this.waiting = false; this._refusals = 0; this._seen = null;
    el.addEventListener?.('error', () => { if (this.el === el) this._fail(kind, el.error ? { name: 'media error ' + el.error.code, message: el.error.message || 'not played' } : 'not played'); });
    // Headphones pulled out, a call, the button on the lock screen: the next gesture starts it again. The event
    // comes late: after a short absence of the page the element already plays again, and then it means nothing.
    el.addEventListener?.('pause', () => { if (this.el === el && !this._away && el.paused !== false) { this.playing = false; this.waiting = true; if (this._node) this._both(); } });
    return true;
  }

  _play() {
    const { el, kind } = this; if (!el) return; this._since = this.now(); this._seen = null; this.waiting = false;
    const refused = (e) => {
      if (this.el !== el || this.playing) return;
      // Not this event: the next one may do. Stopped by a new load or a pause: the same.
      if ((e?.name === 'NotAllowedError' && ++this._refusals < REFUSALS) || e?.name === 'AbortError') { this.waiting = true; return; }
      this._fail(kind, e);
    };
    try { el.play()?.then?.(() => {}, refused); } catch (e) { refused(e); }
  }

  /** Out with a kind, and on to the next: at once, for the browser may still count the gesture; else in the next one. */
  _fail(kind, e, quiet = false) {
    this.failed[kind] = textOf(e) || 'failed'; delete this.stalls[kind]; this._tell('player ' + kind, e); if (quiet) { this._drop(); return; }
    this._drop(); this._straight(); if (!this._away) this.start();
  }

  _drop() {
    const { el } = this; this.el = null; this.kind = null; this.playing = false; this.waiting = false;
    if (el) { try { el.pause(); if (this._node) el.srcObject = null; else { el.removeAttribute?.('src'); el.load?.(); } } catch { /* it plays nothing any more */ } }
    if (this._node) { this._lead(this.context.destination); this._node = null; }
    if (this._url) { try { URL.revokeObjectURL(this._url); } catch { /* it goes with the page */ } this._url = null; }
  }

  // ---- while it plays ---------------------------------------------------------------------------

  /** Look at the clock of the element. */
  check(t = this.now()) {
    // Whatever stands still while the context does (a call, an alarm) is not to blame for it, and what stood still before gets another chance.
    if (this.context && this.context.state !== 'running') { this._held = true; this._seen = null; this._since = t; return; }
    if (this._held) { this._held = false; this._forgive(); }
    const { el } = this; if (!el || this._away || this.waiting) return;
    let at = 0; try { at = el.currentTime; } catch { /* as good as standing */ }
    const s = this._seen;
    if (!s || at !== s.at) { if (s) this._runs(); this._seen = { at, t, n: 0 }; return; }
    if (++s.n >= LOOKS && t - s.t > STALL) this._stalled(this.kind, t, new Error('its clock stands at ' + at.toFixed(1) + ' s'));
  }

  _stalled(kind, t, e) { const n = (this.stalls[kind]?.n || 0) + 1; this._fail(kind, e); this.stalls[kind] = { n, at: t }; }

  /** The clock of the element was seen to move: now the way counts. */
  _runs() {
    if (this.playing) return; this.playing = true; this._refusals = 0;
    if (this.kind === 'stream') { this._lead(this._node); this.way = 'through'; } else this.way = 'beside';
    try { const { mediaSession } = this.nav; if (mediaSession && this.title && typeof MediaMetadata === 'function') mediaSession.metadata = new MediaMetadata({ title: this.title }); } catch { /* it keeps the name of the page */ }
  }

  hide() { this._away = true; try { this.el?.pause(); } catch { /* it stands already */ } }

  /** Seen again: try at once, and leave the rest to the next gesture. */
  show() { if (!this._away) return; this._away = false; this._seen = null; this._forgive(); if (this.el) { this.playing = false; this._play(); } }

  /** The player chose anew, or asks to try all of it again. Call it in a gesture. */
  again() { this.failed = {}; this.stalls = {}; this._drop(); this.way = 'none'; this.prepare(); this.start(); }

  /** The sound was switched on or off: ask for the other session, start the element or let it go. */
  renew() { if (!this.context) return; this.prepare(); this.start(); }
}

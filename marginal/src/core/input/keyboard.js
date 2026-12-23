/**
 * Keyboard and mouse provider, and the pointer-lock rules of DESIGN 4.5.
 */
import { PREVENTED } from './bindings.js';

/** Radians per CSS pixel of mouse movement, before the sensitivity setting. */
export const MOUSE_LOOK = 0.0022;
const GAMEPLAY = new Set(['foot', 'vehicle']);
const FORM = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const inForm = (target) => !!target && (FORM.has(target.tagName) || target.isContentEditable === true);

export class KeyboardMouse {
  /**
   * @param {object} o
   * @param {import('./index.js').Input} o.input
   * @param {HTMLElement} o.canvas lock target
   * @param {EventTarget} [o.target] receives the listeners (window)
   * @param {Document} [o.doc]
   * @param {object} o.events ctx.events
   * @param {() => { sensitivity: number, invertY: boolean }} o.settings
   */
  constructor({ input, canvas, target = window, doc = document, events, settings }) {
    Object.assign(this, { input, canvas, doc, events, settings });
    this.locked = false;
    /** True once the browser has refused a lock: drag mode. */
    this.refused = false;
    this._expectUnlock = false;
    this._pending = null;
    this._dx = 0;
    this._dy = 0;
    this._dragging = false;
    this._off = [];
    const on = (el, type, fn, opts) => {
      el.addEventListener(type, fn, opts);
      this._off.push(() => el.removeEventListener(type, fn, opts));
    };
    on(target, 'keydown', (e) => this.keydown(e));
    on(target, 'keyup', (e) => this.keyup(e));
    on(canvas, 'mousedown', (e) => this.mousedown(e));
    on(target, 'mouseup', (e) => this.mouseup(e));
    on(target, 'mousemove', (e) => this.mousemove(e));
    on(canvas, 'wheel', (e) => this.wheel(e), { passive: false });
    on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(doc, 'pointerlockchange', () => this._lockChanged());
    on(doc, 'pointerlockerror', () => this._lockFailed());
  }

  keydown(e) {
    if (inForm(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (GAMEPLAY.has(this.input.context) && (this.input.isBound(e.code) || PREVENTED.has(e.code))) e.preventDefault();
    if (e.repeat) return;
    // While locked, Escape belongs to the browser: it unlocks, and that opens the menu.
    if (e.code === 'Escape' && this.locked) return;
    this.input.setDevice('kbm');
    this.input.press(e.code);
    this.events.emit('input:key', { code: e.code });
  }

  keyup(e) {
    this.input.release(e.code);
  }

  mousedown(e) {
    // Browsers send mouse events after a tap: those are not a mouse.
    if (e.pointerType === 'touch' || performance.now() - this.input.lastTouch < 1000) return;
    this.input.setDevice('kbm');
    if (GAMEPLAY.has(this.input.context) && !this.locked) {
      if (e.button === 2) this._dragging = true;
      if (e.button === 0) {
        const wasRefused = this.refused;
        this.requestLock();
        if (!wasRefused) return;               // this click only takes the pointer
      }
    }
    this.input.press('Mouse' + e.button);
  }

  mouseup(e) {
    if (e.button === 2) this._dragging = false;
    this.input.release('Mouse' + e.button);
  }

  mousemove(e) {
    if (!this.locked && !this._dragging) return;
    this._dx += e.movementX || 0;
    this._dy += e.movementY || 0;
  }

  wheel(e) {
    e.preventDefault();
    if (e.deltaY) this.input.tap(e.deltaY > 0 ? 'WheelDown' : 'WheelUp');
  }

  poll(input) {
    if (this._dx || this._dy) {
      const { sensitivity, invertY } = this.settings();
      const k = MOUSE_LOOK * sensitivity;
      input.addLook(this._dx * k, -this._dy * k * (invertY ? -1 : 1));
      input.setDevice('kbm');
    }
    this._dx = 0;
    this._dy = 0;
  }

  /** See `ctx.input.requestLock()`. */
  requestLock() {
    if (this.locked) return Promise.resolve(true);
    if (this._pending) return this._pending.promise;
    const pending = {};
    pending.promise = new Promise((resolve) => { pending.resolve = resolve; });
    this._pending = pending;
    const refused = () => this._lockFailed();
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(refused);
    } catch {
      refused();
    }
    // Some hosts neither grant nor refuse.
    setTimeout(() => { if (this._pending === pending) refused(); }, 1000);
    return pending.promise;
  }

  releaseLock() {
    if (!this.locked) return;
    this._expectUnlock = true;
    this.doc.exitPointerLock();
  }

  releaseAll() {
    this._dragging = false;
    this._dx = 0;
    this._dy = 0;
  }

  dispose() {
    for (const off of this._off) off();
  }

  _lockChanged() {
    const locked = this.doc.pointerLockElement === this.canvas;
    if (locked === this.locked) return;
    this.locked = locked;
    if (locked) {
      this.refused = false;
      this._dragging = false;
      this._settle(true);
    } else {
      this.input.releaseAll();
    }
    const expected = locked || this._expectUnlock;
    this._expectUnlock = false;
    this.events.emit('input:lock', { locked, expected });
  }

  _lockFailed() {
    if (this.locked) return;
    this.refused = true;
    this._settle(false);
  }

  _settle(result) {
    if (!this._pending) return;
    this._pending.resolve(result);
    this._pending = null;
  }
}

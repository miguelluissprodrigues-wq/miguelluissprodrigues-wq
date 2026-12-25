/**
 * Touch provider (docs/PHONE.md §2–3): `#touch` inside `ctx.uiRoot`. In the wide layout the controls lie over the lower
 * corners of the view, in the tall one in the deck below it (`layout.js` says where). Shown only while the device is 'touch'
 * and the context is foot or vehicle.
 *
 * Driving: scheme `buttons` (two steer buttons, eased by `steering.js`) or `stick` (a slider). A thumb slides from one steer
 * button or pedal to the next without lifting, and one that lands beside them takes the nearest. On foot: a floating stick on
 * the side away from the buttons. Any other drag looks round.
 *
 * Settings: `touch.scheme`, `touch.steer`, `touch.size`, `touch.left`, `core.sensitivity`, `core.invertY`.
 */
import { SIZES, STICK_RADIUS, controlRects } from './layout.js';
import { easePedal, easeSteer, followSlider, steerCurve } from './steering.js';

export { STICK_RADIUS };
const STICK_REACH = 0.45;                       // share of the width in which a thumb brings the stick, from its side
const LOOK = 0.005;                             // rad per CSS px
const SPRINT_AT = 0.92;
const IDLE_AFTER = 3;                           // s untouched until the controls fade (wide layout)
const NEAR = 26;                                // px beside a driving control that still count (wide layout)
const HINT_TIME = 4;                            // s

const ICONS = {
  steerL: '<path d="M15.5 4v16L5 12z"/>',
  steerR: '<path d="M8.5 4v16L19 12z"/>',
  throttle: '<path d="M12 4l7 9h-4v7H9v-7H5z"/>',
  brake: '<path d="M12 20l-7-9h4V4h6v7h4z"/>',
  handbrake: '<path d="M12 3a9 9 0 100 18 9 9 0 000-18zm0 2.4a6.6 6.6 0 110 13.2 6.6 6.6 0 010-13.2zM9.4 7.5v9h2.2v-3h1.2c2.2 0 3.5-1.1 3.5-3s-1.3-3-3.5-3zm2.2 1.9h1c.9 0 1.4.4 1.4 1.1s-.5 1.1-1.4 1.1h-1z"/>',
  horn: '<path d="M3 10v4h3l8 5V5L6 10zm13-2v8c2-1 3-2.4 3-4s-1-3-3-4z"/>',
  cameraNext: '<path d="M9 5L7.5 7H4a1 1 0 00-1 1v10a1 1 0 001 1h16a1 1 0 001-1V8a1 1 0 00-1-1h-3.5L15 5zm3 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z"/>',
  enterExit: '<path d="M4 3h10v4h-2V5H6v14h6v-2h2v4H4zm12 5l4 4-4 4v-3H9v-2h7z"/>',
  interact: '<path d="M10 3h4v10h-4zm0 13h4v4h-4z"/>',
  jump: '<path d="M12 3l6 7h-4v5h-4v-5H6zM5 18h14v2.5H5z"/>',
  crouch: '<path d="M8 5.7a2.3 2.3 0 110 4.6 2.3 2.3 0 010-4.6zM5.6 11.1h4.6l.6 3.4h4.4V21h-2.4v-4.1H8.9L6.4 21H3.6l2.6-4.6zM18.8 12.6l-3.4-4.6h2.2V2.6H20V8h2.2z"/>',
  stand: '<path d="M10 2.2a2.3 2.3 0 110 4.6 2.3 2.3 0 010-4.6zM7.6 7.6h4.8l1.4 6-1.9.5-.4-1.6V21H9.4v-5h-.8v5H6.5v-8.5l-.4 1.6-1.9-.5zM18 5l3.4 4.6h-2.2V19h-2.4V9.6h-2.2z"/>',
  attack: '<path d="M4 9h11a4 4 0 014 4v2a4 4 0 01-4 4H9a5 5 0 01-5-5z"/>',
  pause: '<path d="M6 4h4v16H6zm8 0h4v16h-4z"/>',
  map: '<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zm6 0v12l6 2V7z"/>',
  // For `setPrompt(…, { icon })`.
  road: '<path d="M8.6 3h2.6v4h1.6V3h2.6L20 21h-6.4v-4.5h-3.2V21H4zm2.4 6.5v4h2v-4z"/>',
  car: '<path d="M5.6 6.2A2 2 0 017.5 5h9a2 2 0 011.9 1.2L20 10.4a2 2 0 011 1.7V18h-3v-2H6v2H3v-5.9a2 2 0 011-1.7zM7.4 7.4L6.2 10h11.6l-1.2-2.6zM6.6 11.8a1.3 1.3 0 100 2.6 1.3 1.3 0 000-2.6zm10.8 0a1.3 1.3 0 100 2.6 1.3 1.3 0 000-2.6z"/>',
};

/** id, contexts, `prompt`: contexts in which it is shown only while prompted; `slide`: group a thumb may slide within; `keeps`: one tap switches it on, the next one off. */
const BUTTONS = [
  { id: 'throttle', in: ['vehicle'], slide: 'pedals' },
  { id: 'brake', in: ['vehicle'], slide: 'pedals' },
  { id: 'handbrake', in: ['vehicle'], slide: 'pedals', exact: true },
  { id: 'steerL', in: ['vehicle'], slide: 'steer' },
  { id: 'steerR', in: ['vehicle'], slide: 'steer' },
  { id: 'horn', in: ['vehicle'] },
  { id: 'jump', in: ['foot'] },
  { id: 'attack', in: ['foot'] },
  { id: 'crouch', in: ['foot'], prompt: ['foot'], keeps: true },
  { id: 'cameraNext', in: ['vehicle'] },
  { id: 'interact', in: ['foot', 'vehicle'], prompt: ['foot', 'vehicle'] },
  { id: 'enterExit', in: ['foot', 'vehicle'], prompt: ['foot'] },
  { id: 'pause', in: ['foot', 'vehicle'] },
  { id: 'map', in: ['foot', 'vehicle'] },
];

const CSS = `
#touch{position:absolute;left:0;right:0;top:0;bottom:calc(-1*var(--deck-h,0px));touch-action:none;pointer-events:auto;display:none}
#touch .area{position:absolute;left:0;right:0;bottom:0;top:0}
#app[data-layout=tall][data-touch] #touch .area{top:auto;height:var(--deck-h)}
#touch button,#touch .slider{position:absolute;box-sizing:border-box;border:2px solid rgba(255,255,255,.7);border-radius:16px;
  background:rgba(27,27,29,.42);padding:0;margin:0;touch-action:none;display:flex;align-items:center;justify-content:center;
  -webkit-appearance:none;appearance:none;outline:none;transition:transform .07s ease-out,background-color .07s,opacity .4s}
#touch button[hidden],#touch .slider[hidden]{display:none}
#touch button.on{background:#F3EBD2;border-color:#F3EBD2;transform:scale(1.07)}
#touch button.on svg,#touch button.set svg{fill:#1F4E8C}
#touch button.set,#app[data-layout=tall] #touch button.set{background:#F3EBD2;border-color:#F3EBD2}
#touch svg{width:min(52%,44px);height:min(52%,44px);fill:#fff;pointer-events:none}
#touch [data-touch=throttle]{background:rgba(43,166,160,.55)}
#touch [data-touch=brake]{background:rgba(196,104,63,.55)}
#app[data-layout=tall] #touch button{border-color:rgba(243,235,210,.55);background:#1F4E8C}
#app[data-layout=tall] #touch [data-touch=throttle]{background:#1E7F7B}
#app[data-layout=tall] #touch [data-touch=brake]{background:#A8542F}
#app[data-layout=tall] #touch button.on{background:#F3EBD2;border-color:#fff}
#touch.idle button,#touch.idle .slider{opacity:.55}
#app[data-layout=tall] #touch.idle button,#app[data-layout=tall] #touch.idle .slider{opacity:1}
#touch .slider .line{position:absolute;left:14%;right:14%;top:50%;height:4px;margin-top:-2px;border-radius:2px;background:rgba(255,255,255,.4)}
#touch .slider .line::after{content:"";position:absolute;left:50%;top:-7px;width:2px;height:18px;margin-left:-1px;background:rgba(255,255,255,.6)}
#touch .slider .grip{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px;border-radius:50%;background:rgba(255,255,255,.85)}
#touch .slider.on .grip{background:#F3EBD2;box-shadow:0 0 0 6px rgba(243,235,210,.35)}
#touch .stick{position:absolute;box-sizing:border-box;width:${2 * STICK_RADIUS}px;height:${2 * STICK_RADIUS}px;margin:-${STICK_RADIUS}px;
  border:2px solid rgba(255,255,255,.6);border-radius:50%;background:rgba(27,27,29,.25);pointer-events:none;display:none}
#touch .stick.rest{opacity:.45}
#touch .knob{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px;border-radius:50%;background:rgba(255,255,255,.8)}
#touch .hint{position:absolute;left:0;right:0;bottom:var(--deck-h);min-height:44px;box-sizing:border-box;padding:6px 16px;display:none;
  align-items:center;justify-content:center;text-align:center;pointer-events:none;background:#F3EBD2;color:#1B1B1D;font:600 17px/1.25 var(--sign)}
`;

const deflection = { x: 0, y: 0 };

/** Stick deflection of a drag: a vector of length 0…1. Writes `out.x`, `out.y`. */
export function stickVector(dx, dy, radius = STICK_RADIUS, out = { x: 0, y: 0 }) {
  const r = Math.hypot(dx, dy);
  const k = r > radius ? 1 / r : 1 / radius;
  out.x = dx * k;
  out.y = dy * k;
  return out;
}

/** Distance from a point to a rectangle, 0 inside. */
const gap = (r, x, y) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));

const el = (tag, className, parent) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (parent) parent.append(e);
  return e;
};

export class Touch {
  /**
   * @param {object} o
   * @param {import('./index.js').Input} o.input
   * @param {HTMLElement} o.root ctx.uiRoot
   * @param {(key: string) => string} o.t for button labels
   * @param {object} o.events ctx.events; consumes `i18n:change`, `config:change`
   * @param {() => { sensitivity: number, invertY: boolean }} o.settings
   * @param {object} o.config ctx.config, for the `touch.*` settings
   * @param {import('./layout.js').ViewLayout} o.view
   */
  constructor({ input, root, t, events, settings, config, view }) {
    Object.assign(this, { input, settings, t, config, view });
    this._pointers = new Map();                 // pointerId → { kind, id, code, x0, y0, x, y }
    this._dx = 0;
    this._dy = 0;
    this._visible = false;
    this._steer = 0;                            // wheel position of the buttons or the slider, −1…1
    this._pedals = { throttle: 0, brake: 0 };   // as far as they are down, 0…1
    this._idle = 0;                             // s without a finger
    this._hint = 0;                             // s left
    this._rects = {};
    this._seen = '';                            // state the rectangles were made for
    this._changed = 0;                          // counts changes of settings
    this._scheme = 'buttons';
    this._left = false;                         // setting `touch.left`
    this._low = false;                          // he has been told to crouch, until the next tap: the right thumb is needed for looking and firing

    this.el = el('div');
    this.el.id = 'touch';
    el('style', '', this.el).textContent = CSS;
    const area = el('div', 'area', this.el);
    this._area = area;
    this._stick = el('div', 'stick', area);
    this._knob = el('div', 'knob', this._stick);
    this._slider = el('div', 'slider', area);
    this._slider.dataset.touch = 'slider';
    this._slider.hidden = true;
    el('div', 'line', this._slider);
    this._grip = el('div', 'grip', this._slider);
    this._buttons = BUTTONS.map((def) => {
      const b = el('button', '', area);
      b.type = 'button';
      b.tabIndex = -1;
      b.dataset.touch = def.id;
      return { def, el: b, icon: '' };
    });
    this._byId = new Map(this._buttons.map((b) => [b.def.id, b]));
    this._hintBox = el('div', 'hint', this.el);
    root.append(this.el);
    this._label();
    const off = [
      events.on('i18n:change', () => this._label()),
      events.on('config:change', ({ key }) => { if (key.startsWith('touch.')) this._changed++; }),
    ];
    this._offEvents = () => off.forEach((f) => f());

    this.el.addEventListener('pointerdown', (e) => this._start(e));
    this.el.addEventListener('pointermove', (e) => this._move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.el.addEventListener(type, (e) => this._end(e));
    }
    this._first = (e) => {
      if (e.pointerType !== 'touch') return;
      this.input.lastTouch = performance.now();  // the mouse events that browsers send after a tap are not a mouse
      this.input.setDevice('touch');
    };
    window.addEventListener('pointerdown', this._first, true);
    window.addEventListener('pointerup', this._first, true);
  }

  poll(input, rdt) {
    const context = input.context;
    const visible = input.device === 'touch' && (context === 'foot' || context === 'vehicle');
    if (visible !== this._visible) {
      this._visible = visible;
      this.el.style.display = visible ? 'block' : 'none';
      if (!visible) this.releaseAll();
    }
    if (this._low) this._stayLow(input, visible);
    if (!visible) return;
    this._arrange(context);
    for (const b of this._buttons) {
      const { def } = b;
      const shown = !!this._rects[def.id] && (!def.prompt || !def.prompt.includes(context) || input.prompted(def.id));
      if (b.el.hidden === shown) b.el.hidden = !shown;
      if (def.prompt) this._dress(b);
    }

    let steer = 0;
    let slide = null;
    let gas = false;
    let brake = false;
    for (const p of this._pointers.values()) {
      if (p.kind === 'button') {
        if (input.isBlocked(p.code)) continue;
        if (p.id === 'steerL') steer--;
        else if (p.id === 'steerR') steer++;
        else if (p.id === 'throttle') gas = true;
        else if (p.id === 'brake') brake = true;
      } else if (p.kind === 'slider') {
        const r = this._rects.slider;
        if (r) slide = Math.min(Math.max((p.x - this._x0 - r.x - r.w / 2) / (r.w / 2 - 26), -1), 1);
      } else if (p.kind === 'stick') {
        const v = stickVector(p.x - p.x0, p.y - p.y0, STICK_RADIUS, deflection);
        input.addAxis('moveX', v.x);
        input.addAxis('moveY', -v.y);
        if (Math.hypot(v.x, v.y) > SPRINT_AT) input.press('Touch:sprint');
        else input.release('Touch:sprint');
      }
    }
    if (context === 'vehicle') {
      this._drive(input, rdt || 0, steer, slide);
      this._pedal(input, rdt || 0, 'throttle', gas);
      this._pedal(input, rdt || 0, 'brake', brake);
    } else {
      this._still();
    }

    if (this._dx || this._dy) {
      const { sensitivity, invertY } = this.settings();
      input.addLook(this._dx * LOOK * sensitivity, -this._dy * LOOK * sensitivity * (invertY ? -1 : 1));
      this._dx = 0;
      this._dy = 0;
    }
    this._idle = this._pointers.size ? 0 : this._idle + (rdt || 0);
    this.el.classList.toggle('idle', this._idle > IDLE_AFTER);
    if (this._hint > 0) {
      this._hint -= rdt || 0;
      if (this._hint <= 0 || !this._tall) this._hintBox.style.display = 'none';
    }
  }

  /** Crouching outlasts the finger and a look at the map or the menu, but not another device, nor a place where it means nothing. */
  _stayLow(input, visible) {
    if (input.device !== 'touch' || (visible && !input.prompted('crouch'))) { this._crouch(false); return; }
    if (!visible) return;
    if (input.isBlocked('Touch:crouch')) input.release('Touch:crouch');
    input.press('Touch:crouch');
  }

  _crouch(on) {
    this._low = on;
    if (on) this.input.press('Touch:crouch'); else this.input.release('Touch:crouch');
  }

  releaseAll() {
    for (const [id, p] of [...this._pointers]) this._drop(id, p);
    this._dx = 0;
    this._dy = 0;
    this._still();
  }

  dispose() {
    window.removeEventListener('pointerdown', this._first, true);
    window.removeEventListener('pointerup', this._first, true);
    this._offEvents();
    this.el.remove();
  }

  // --- driving -----------------------------------------------------------------------

  _still() {
    this._steer = this._pedals.throttle = this._pedals.brake = 0;
  }

  _pedal(input, dt, id, down) {
    const at = easePedal(id, this._pedals[id], down, dt, input.vehicleSpeed);
    this._pedals[id] = at;
    if (at > 0) input.addAxis(id, at);
  }

  _drive(input, dt, buttons, slide) {
    const speed = input.vehicleSpeed;
    const feel = this.config.get('touch.steer', 1);
    if (this._scheme === 'stick') {
      this._steer = followSlider(this._steer, slide ?? 0, dt);
      const r = this._rects.slider;
      if (r) this._grip.style.transform = `translateX(${(slide ?? 0) * (r.w / 2 - 26)}px)`;
    } else {
      this._steer = easeSteer(this._steer, buttons, dt, speed, feel);
    }
    if (this._steer !== 0) input.addAxis('steer', steerCurve(this._steer, speed, feel));
  }

  // --- where things are --------------------------------------------------------------

  _arrange(context) {
    const { view, input, config } = this;
    const seen = `${view.version},${context},${input.offerVersion},${this._changed}`;
    if (seen === this._seen) return;
    this._seen = seen;
    const tall = view.deck > 0;
    this._scheme = config.get('touch.scheme') === 'stick' ? 'stick' : 'buttons';
    this._left = config.get('touch.left', false) === true;
    const old = this._rects;
    const rects = controlRects({
      w: view.w, h: tall ? view.deck : view.h, inset: view.inset, tall, context, scheme: this._scheme,
      size: SIZES[config.get('touch.size', 1)] || 1, left: this._left,
      off: BUTTONS.filter((b) => !input.offered(b.id)).map((b) => b.id),
    });
    this._rects = rects;
    this._tall = tall;
    this._inset = view.inset;
    for (const { def, el: b } of this._buttons) if (rects[def.id]) place(b, rects[def.id]);
    this._slider.hidden = !rects.slider;
    if (rects.slider) place(this._slider, rects.slider);
    if (!tall) this._anchorTop(rects, view);
    this._rest();
    if (tall) this._offerHint();
    // A thumb on something that has moved or gone holds nothing any more.
    for (const [id, p] of [...this._pointers]) {
      if (p.kind !== 'look' && old !== rects) this._drop(id, p);
    }
  }

  /** The top row follows the CSS variables with which `ui` moves pause and map (DESIGN 4.5). */
  _anchorTop(rects, view) {
    const edge = view.inset.right;
    const row = ['interact', 'enterExit', 'cameraNext'].filter((id) => rects[id]);
    const right = (id) => view.w - rects[id].x - rects[id].w - edge;
    const set = (id, value) => {
      const b = this._byId.get(id).el;
      b.style.left = 'auto';
      b.style.right = `calc(${value} + ${edge}px)`;
    };
    if (rects.map) set('map', 'var(--touch-map-right,24px)');
    const pause = `var(--touch-pause-right,${right('pause')}px)`;
    set('pause', pause);
    for (const id of row) set(id, `${pause} + ${right(id) - right('pause')}px`);
  }

  /** In the deck the stick shows where it waits. */
  _rest() {
    const r = this._rects.stick;
    const show = !!r;
    this._stick.classList.toggle('rest', show);
    this._stick.style.display = show ? 'block' : 'none';
    this._knob.style.transform = '';
    if (!show) return;
    this._stick.style.left = r.x + STICK_RADIUS + 'px';
    this._stick.style.top = r.y + STICK_RADIUS + 'px';
  }

  /** The control a finger means: the one under it, or a driving control close by. In the deck every spot means one. */
  _hit(x, y) {
    let best = null;
    let least = this._tall ? Infinity : NEAR;
    for (const { def, el: b } of this._buttons) {
      const r = this._rects[def.id];
      if (!r || b.hidden) continue;
      const d = gap(r, x, y);
      if (d === 0) return def.id;
      if (def.slide && !def.exact && d < least) {
        least = d;
        best = def.id;
      }
    }
    const r = this._rects.slider;
    if (r && gap(r, x, y) < least) best = 'slider';
    return this._tall && y < 64 ? null : best;                // between two buttons of the row
  }

  /** The control of a group a sliding thumb is on: the nearest one. */
  _slideTo(group, x, y) {
    let best = null;
    let least = Infinity;
    for (const { def } of this._buttons) {
      if (def.slide !== group || !this._rects[def.id]) continue;
      const d = gap(this._rects[def.id], x, y);
      if (d < least && (d === 0 || !def.exact)) {
        least = d;
        best = def.id;
      }
    }
    return best;
  }

  // --- labels ------------------------------------------------------------------------

  _label() {
    for (const b of this._buttons) {
      b.icon = b.label = '';
      this._dress(b);
    }
    this._hintBox.textContent = this.t('core.hint.landscape');
  }

  /** Icon and name; a prompt may bring its own. */
  _dress(b) {
    const look = this.input.promptLook(b.def.id);
    // The name may change while the picture stays: the same car to get into and to take from its driver.
    const label = (look && look.label) || 'core.touch.' + b.def.id;
    if (b.label !== label) {
      b.label = label;
      b.el.setAttribute('aria-label', this.t(label));
    }
    const on = Boolean(look && look.on);
    if (b.def.keeps && b.on !== on) {
      b.on = on;
      b.el.classList.toggle('set', on);
      b.el.setAttribute('aria-pressed', String(on));
    }
    const icon = (look && ICONS[look.icon] && look.icon) || b.def.id;
    if (b.icon === icon) return;
    b.icon = icon;
    b.el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
  }

  /** Once, the first time the controls lie in the deck: from the start, or because the phone was turned. */
  _offerHint() {
    if (this.config.get('hint.landscape')) return;
    this.config.set('hint.landscape', true);
    this._hint = HINT_TIME;
    this._hintBox.style.display = 'flex';
  }

  // --- fingers -----------------------------------------------------------------------

  _start(e) {
    if (e.cancelable) e.preventDefault();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch { /* the pointer is already gone */ }
    const box = this._area.getBoundingClientRect();
    this._x0 = box.left;
    this._y0 = box.top;
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const p = { kind: 'look', id: null, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    const button = e.target.closest && e.target.closest('button');
    const id = button ? button.dataset.touch : y >= 0 ? this._hit(x, y) : null;
    const others = [...this._pointers.values()];
    if (id === 'slider') {
      if (!others.some((o) => o.kind === 'slider')) {
        p.kind = 'slider';
        this._slider.classList.add('on');
      }
    } else if (id) {
      p.kind = 'button';
      this._press(p, id);
    } else if (this.input.context === 'foot' && y >= 0 && (this._left ? box.width - x : x) < box.width * STICK_REACH && !others.some((o) => o.kind === 'stick')) {
      p.kind = 'stick';
      this._stick.classList.remove('rest');
      this._stick.style.display = 'block';
      this._stick.style.left = x + 'px';
      this._stick.style.top = y + 'px';
      this._knob.style.transform = '';
    }
    this._pointers.set(e.pointerId, p);
  }

  _press(p, id) {
    p.id = id;
    p.code = 'Touch:' + id;
    p.el = this._byId.get(id).el;
    p.group = this._byId.get(id).def.slide;
    p.el.classList.add('on');
    if (this._byId.get(id).def.keeps) { this._crouch(!this._low); return; }
    if (id === 'jump' && this._low) this._crouch(false);          // up with him
    this.input.press(p.code);
  }

  _lift(p) {
    for (const o of this._pointers.values()) if (o !== p && o.kind === 'button' && o.id === p.id) return;
    p.el.classList.remove('on');
    if (!this._byId.get(p.id).def.keeps) this.input.release(p.code);
  }

  _move(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    if (p.kind === 'look') {
      this._dx += e.clientX - p.x;
      this._dy += e.clientY - p.y;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (p.kind === 'stick') {
      const v = stickVector(p.x - p.x0, p.y - p.y0);
      this._knob.style.transform = `translate(${v.x * STICK_RADIUS}px,${v.y * STICK_RADIUS}px)`;
    } else if (p.kind === 'button' && p.group) {
      const id = this._slideTo(p.group, p.x - this._x0, p.y - this._y0);
      if (id && id !== p.id) {
        this._lift(p);
        this._press(p, id);
      }
    }
  }

  _end(e) {
    const p = this._pointers.get(e.pointerId);
    if (p) this._drop(e.pointerId, p);
  }

  _drop(id, p) {
    this._pointers.delete(id);
    if (p.kind === 'button') {
      this._lift(p);
    } else if (p.kind === 'slider') {
      this._slider.classList.remove('on');
      this._grip.style.transform = '';
    } else if (p.kind === 'stick') {
      this._rest();
      this.input.release('Touch:sprint');
    }
  }
}

function place(e, r) {
  e.style.cssText = `left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${r.w.toFixed(1)}px;height:${r.h.toFixed(1)}px`;
}

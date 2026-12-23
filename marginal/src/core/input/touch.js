/**
 * Touch provider (DESIGN 4.5): a floating stick, look drags and on-screen buttons in
 * `#touch` inside `ctx.uiRoot`. Shown only while the device is 'touch' and the context is
 * foot or vehicle.
 */
export const STICK_RADIUS = 56;                 // CSS px
const LOOK = 0.005;                             // rad per CSS px
const SPRINT_AT = 0.92;

const ICONS = {
  throttle: '<path d="M12 4l7 9h-4v7H9v-7H5z"/>',
  brake: '<path d="M12 20l-7-9h4V4h6v7h4z"/>',
  handbrake: '<path d="M12 3a9 9 0 100 18 9 9 0 000-18zm0 2.4a6.6 6.6 0 110 13.2 6.6 6.6 0 010-13.2zM9.4 7.5v9h2.2v-3h1.2c2.2 0 3.5-1.1 3.5-3s-1.3-3-3.5-3zm2.2 1.9h1c.9 0 1.4.4 1.4 1.1s-.5 1.1-1.4 1.1h-1z"/>',
  horn: '<path d="M3 10v4h3l8 5V5L6 10zm13-2v8c2-1 3-2.4 3-4s-1-3-3-4z"/>',
  cameraNext: '<path d="M9 5L7.5 7H4a1 1 0 00-1 1v10a1 1 0 001 1h16a1 1 0 001-1V8a1 1 0 00-1-1h-3.5L15 5zm3 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z"/>',
  enterExit: '<path d="M4 3h10v4h-2V5H6v14h6v-2h2v4H4zm12 5l4 4-4 4v-3H9v-2h7z"/>',
  interact: '<path d="M10 3h4v10h-4zm0 13h4v4h-4z"/>',
  jump: '<path d="M12 3l6 7h-4v5h-4v-5H6zM5 18h14v2.5H5z"/>',
  attack: '<path d="M4 9h11a4 4 0 014 4v2a4 4 0 01-4 4H9a5 5 0 01-5-5z"/>',
  pause: '<path d="M6 4h4v16H6zm8 0h4v16h-4z"/>',
  map: '<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zm6 0v12l6 2V7z"/>',
};

/** id, contexts, position (CSS), size in px; `prompt`: on foot only while prompted. */
const BUTTONS = [
  { id: 'throttle', in: ['vehicle'], at: 'right:28px;bottom:36px', size: 92 },
  { id: 'brake', in: ['vehicle'], at: 'right:136px;bottom:28px', size: 76 },
  { id: 'handbrake', in: ['vehicle'], at: 'right:36px;bottom:148px', size: 60 },
  { id: 'horn', in: ['vehicle'], at: 'right:124px;bottom:136px', size: 56 },
  { id: 'jump', in: ['foot'], at: 'right:36px;bottom:36px', size: 76 },
  { id: 'attack', in: ['foot'], at: 'right:128px;bottom:28px', size: 68 },
  { id: 'cameraNext', in: ['vehicle'], at: 'right:196px;bottom:120px', size: 56 },
  { id: 'interact', in: ['foot', 'vehicle'], at: 'right:112px;bottom:204px', size: 60, prompt: ['foot', 'vehicle'] },
  { id: 'enterExit', in: ['foot', 'vehicle'], at: 'right:36px;bottom:220px', size: 60, prompt: ['foot'] },
  { id: 'pause', in: ['foot', 'vehicle'], at: 'right:var(--touch-pause-right, 88px);top:24px', size: 56 },
  { id: 'map', in: ['foot', 'vehicle'], at: 'right:var(--touch-map-right, 24px);top:24px', size: 56 },
];

const CSS = `
#touch{position:absolute;inset:0;touch-action:none;pointer-events:auto;display:none;
  padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
#touch .area{position:relative;width:100%;height:100%}
#touch button{position:absolute;border:2px solid rgba(255,255,255,.75);border-radius:16px;background:rgba(27,27,29,.45);
  padding:0;touch-action:none;display:flex;align-items:center;justify-content:center}
#touch button.on{background:#1F4E8C}
#touch button[hidden]{display:none}
#touch svg{width:52%;height:52%;fill:#fff;pointer-events:none}
#touch .stick{position:absolute;width:${2 * STICK_RADIUS}px;height:${2 * STICK_RADIUS}px;margin:-${STICK_RADIUS}px;
  border:2px solid rgba(255,255,255,.6);border-radius:50%;background:rgba(27,27,29,.25);pointer-events:none;display:none}
#touch .knob{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px;border-radius:50%;background:rgba(255,255,255,.8)}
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

export class Touch {
  /**
   * @param {object} o
   * @param {import('./index.js').Input} o.input
   * @param {HTMLElement} o.root ctx.uiRoot
   * @param {(key: string) => string} o.t for button labels
   * @param {object} o.events ctx.events; consumes `i18n:change`
   * @param {() => { sensitivity: number, invertY: boolean }} o.settings
   */
  constructor({ input, root, t, events, settings }) {
    Object.assign(this, { input, settings, t });
    this._pointers = new Map();                 // pointerId → { kind, id, x0, y0, x, y }
    this._dx = 0;
    this._dy = 0;
    this._visible = false;

    const style = document.createElement('style');
    style.textContent = CSS;
    this.el = document.createElement('div');
    this.el.id = 'touch';
    const area = document.createElement('div');
    area.className = 'area';
    this.el.append(style, area);
    this._stick = document.createElement('div');
    this._stick.className = 'stick';
    this._knob = document.createElement('div');
    this._knob.className = 'knob';
    this._stick.append(this._knob);
    area.append(this._stick);
    this._buttons = BUTTONS.map((def) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.dataset.touch = def.id;
      b.style.cssText = `${def.at};width:${def.size}px;height:${def.size}px`;
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[def.id]}</svg>`;
      area.append(b);
      return { def, el: b };
    });
    root.append(this.el);
    this._label();
    this._offLabels = events.on('i18n:change', () => this._label());

    this.el.addEventListener('pointerdown', (e) => this._start(e));
    this.el.addEventListener('pointermove', (e) => this._move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.el.addEventListener(type, (e) => this._end(e));
    }
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    this._first = (e) => {
      if (e.pointerType === 'touch') this.input.setDevice('touch');
    };
    window.addEventListener('pointerdown', this._first, true);
  }

  poll(input) {
    const context = input.context;
    const visible = input.device === 'touch' && (context === 'foot' || context === 'vehicle');
    if (visible !== this._visible) {
      this._visible = visible;
      this.el.style.display = visible ? 'block' : 'none';
      if (!visible) this.releaseAll();
    }
    if (!visible) return;
    for (const { def, el } of this._buttons) {
      const shown = def.in.includes(context)
        && (!def.prompt || !def.prompt.includes(context) || input.prompted(def.id));
      if (el.hidden === shown) el.hidden = !shown;
    }
    for (const p of this._pointers.values()) {
      if (p.kind === 'button') {
        if ((p.id === 'throttle' || p.id === 'brake') && context === 'vehicle' && !input.isBlocked(p.code)) {
          input.addAxis(p.id, 1);
        }
      } else if (p.kind === 'stick') {
        const v = stickVector(p.x - p.x0, p.y - p.y0, STICK_RADIUS, deflection);
        if (context === 'vehicle') {
          input.addAxis('steer', v.x);
        } else {
          input.addAxis('moveX', v.x);
          input.addAxis('moveY', -v.y);
          if (Math.hypot(v.x, v.y) > SPRINT_AT) input.press('Touch:sprint');
          else input.release('Touch:sprint');
        }
      }
    }
    if (this._dx || this._dy) {
      const { sensitivity, invertY } = this.settings();
      input.addLook(this._dx * LOOK * sensitivity, -this._dy * LOOK * sensitivity * (invertY ? -1 : 1));
      this._dx = 0;
      this._dy = 0;
    }
  }

  releaseAll() {
    for (const [id, p] of [...this._pointers]) this._drop(id, p);
    this._dx = 0;
    this._dy = 0;
  }

  dispose() {
    window.removeEventListener('pointerdown', this._first, true);
    this._offLabels();
    this.el.remove();
  }

  _label() {
    for (const { def, el } of this._buttons) el.setAttribute('aria-label', this.t('core.touch.' + def.id));
  }

  _start(e) {
    e.preventDefault();
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch { /* the pointer is already gone */ }
    const p = { kind: 'look', id: null, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    const button = e.target.closest && e.target.closest('button');
    const box = this.el.getBoundingClientRect();
    if (button) {
      p.kind = 'button';
      p.id = button.dataset.touch;
      p.code = 'Touch:' + p.id;
      p.el = button;
      button.classList.add('on');
      this.input.press(p.code);
    } else if (e.clientX - box.left < box.width * 0.45 && ![...this._pointers.values()].some((o) => o.kind === 'stick')) {
      p.kind = 'stick';
      this._stick.style.display = 'block';
      this._stick.style.left = e.clientX - box.left + 'px';
      this._stick.style.top = e.clientY - box.top + 'px';
      this._knob.style.transform = '';
    }
    this._pointers.set(e.pointerId, p);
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
    }
  }

  _end(e) {
    const p = this._pointers.get(e.pointerId);
    if (p) this._drop(e.pointerId, p);
  }

  _drop(id, p) {
    this._pointers.delete(id);
    if (p.kind === 'button') {
      p.el.classList.remove('on');
      this.input.release(p.code);
    } else if (p.kind === 'stick') {
      this._stick.style.display = 'none';
      this.input.release('Touch:sprint');
    }
  }
}

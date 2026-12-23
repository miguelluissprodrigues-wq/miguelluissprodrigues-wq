/**
 * Gamepad provider (DESIGN 4.5): standard mapping only, polled once per frame.
 */
const DEAD_ZONE = 0.18;
const STICK_LOOK = 2.8;                         // rad/s at full deflection
const REPEAT_FIRST = 0.35;
const REPEAT_NEXT = 0.12;
const MENU_CODES = ['Pad12', 'Pad13', 'Pad14', 'Pad15', 'PadUp', 'PadDown', 'PadLeft', 'PadRight'];
const CODES = Array.from({ length: 16 }, (_, i) => 'Pad' + i);
const MENU_CONTEXTS = new Set(['menu', 'map', 'phone', 'dialog']);

/** Radial dead zone, rescaled to 0…1. Writes `out.x`, `out.y`. */
export function radialDeadZone(x, y, out = { x: 0, y: 0 }) {
  const r = Math.hypot(x, y);
  const k = r <= DEAD_ZONE ? 0 : Math.min((r - DEAD_ZONE) / (1 - DEAD_ZONE), 1) / r;
  out.x = x * k;
  out.y = y * k;
  return out;
}

/** Trigger value after its dead zone, 0…1. */
export function trigger(value) {
  return Math.min(Math.max((value - 0.06) / 0.94, 0), 1);
}

/**
 * Pressed above 0.5 (DESIGN 4.5). Browsers set `pressed` on analog triggers from a light
 * pull already, so it only counts where there is no value.
 */
function isDown(button) {
  return !!button && (typeof button.value === 'number' ? button.value > 0.5 : button.pressed === true);
}

export class Gamepads {
  /**
   * @param {object} o
   * @param {() => (Gamepad|null)[]} [o.read]
   * @param {EventTarget} [o.target] receives `gamepadconnected`
   * @param {() => { sensitivity: number, invertY: boolean }} o.settings
   */
  constructor({ read = () => navigator.getGamepads(), target = window, settings }) {
    this.read = read;
    this.settings = settings;
    this._seen = false;
    this._down = new Set();
    this._timers = new Map();
    this._left = { x: 0, y: 0 };
    this._right = { x: 0, y: 0 };
    const connected = () => { this._seen = true; };
    target.addEventListener('gamepadconnected', connected);
    this._off = () => target.removeEventListener('gamepadconnected', connected);
  }

  poll(input, rdt) {
    const pad = this._seen ? this._pad() : null;
    if (!pad) {
      this._dropAll(input);
      return;
    }
    const { buttons, axes } = pad;
    const l = radialDeadZone(axes[0] || 0, axes[1] || 0, this._left);
    const r = radialDeadZone(axes[2] || 0, axes[3] || 0, this._right);
    let active = l.x !== 0 || l.y !== 0 || r.x !== 0 || r.y !== 0;
    for (let i = 0; i < 16; i++) {
      const down = isDown(buttons[i]);
      if (down) active = true;
      this._set(input, CODES[i], down);
    }
    if (active) input.setDevice('gamepad');

    const context = input.context;
    const menu = MENU_CONTEXTS.has(context);
    this._set(input, 'PadUp', menu && l.y < -0.5);
    this._set(input, 'PadDown', menu && l.y > 0.5);
    this._set(input, 'PadLeft', menu && l.x < -0.5);
    this._set(input, 'PadRight', menu && l.x > 0.5);
    if (menu) this._repeats(input, rdt);
    else if (this._timers.size) this._timers.clear();

    if (context === 'foot' || context === 'photo') {
      input.addAxis('moveX', l.x);
      input.addAxis('moveY', -l.y);
    } else if (context === 'vehicle') {
      input.addAxis('steer', l.x);
      const gas = buttons[7] ? trigger(buttons[7].value) : 0;
      const brake = buttons[6] ? trigger(buttons[6].value) : 0;
      if (!input.isBlocked('Pad7')) input.addAxis('throttle', gas);
      if (!input.isBlocked('Pad6')) input.addAxis('brake', brake);
      if (gas || brake) input.setDevice('gamepad');
    }
    if (r.x || r.y) {
      const { sensitivity, invertY } = this.settings();
      const k = STICK_LOOK * sensitivity * rdt;
      input.addLook(r.x * k, -r.y * k * (invertY ? -1 : 1));
    }
  }

  releaseAll() {
    this._timers.clear();
  }

  dispose() {
    this._off();
  }

  _pad() {
    try {
      for (const p of this.read()) if (p && p.connected !== false && p.mapping === 'standard') return p;
    } catch { /* blocked by the host */ }
    return null;
  }

  _set(input, code, down) {
    if (down === this._down.has(code)) return;
    if (down) {
      this._down.add(code);
      input.press(code);
    } else {
      this._down.delete(code);
      input.release(code);
    }
  }

  _repeats(input, rdt) {
    for (const code of MENU_CODES) {
      if (!this._down.has(code) || input.isBlocked(code)) {
        this._timers.delete(code);
        continue;
      }
      if (!this._timers.has(code)) {
        this._timers.set(code, REPEAT_FIRST);
        continue;
      }
      const left = this._timers.get(code) - rdt;
      if (left <= 0) input.repeat(code);
      this._timers.set(code, left <= 0 ? left + REPEAT_NEXT : left);
    }
  }

  _dropAll(input) {
    if (!this._down.size) return;
    for (const code of this._down) input.release(code);
    this._down.clear();
  }
}

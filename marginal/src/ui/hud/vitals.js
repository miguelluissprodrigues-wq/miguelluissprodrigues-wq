/** Health, armour, and what is in the hand (GAME_DESIGN 7.6). */
import { el, styler, texter, toggler } from '../dom.js';
import { ICONS, armIcon } from '../icons.js';

const LOW = 25;
/** s at full health with nothing wrong until the bars fade. */
const CALM = 5;
/** s the strip of weapons stays after the last change. */
const STRIP = 1.5;

export class Vitals {
  constructor(parent) {
    this.el = el('div', 'vitals', parent);
    const bar = (name, icon) => {
      const row = el('div', 'bar ' + name, this.el);
      row.dataset.hud = name;
      row.setAttribute('role', 'meter');
      row.setAttribute('aria-valuemin', '0');
      row.setAttribute('aria-valuemax', '100');
      row.innerHTML = ICONS[icon];
      const track = el('span', 'track', row);
      const ghost = el('i', 'lost', track);
      const fill = el('i', 'fill', track);
      return { row, fill: styler(fill, 'transform'), ghost: styler(ghost, 'transform'), value: -1 };
    };
    this._armour = bar('armour', 'shield');
    this._health = bar('health', 'heart');
    this._none = toggler(this._armour.row, 'hidden', true);
    this._low = toggler(this._health.row, 'low');
    this._calm = toggler(this.el, 'calm');
    this._quiet = 0;
  }

  /** @param {number} dt s @param {number} health @param {number} armour 0…100 @param {boolean} threat keeps them bright */
  frame(dt, health, armour, threat) {
    this._set(this._health, health);
    this._set(this._armour, armour);
    this._none(armour <= 0);
    this._low(health < LOW);
    this._quiet = health >= 100 && !threat ? this._quiet + dt : 0;
    this._calm(this._quiet > CALM);
  }

  _set(bar, value) {
    const v = Math.min(Math.max(value, 0), 100);
    if (Math.abs(v - bar.value) < 0.05) return;
    if (v !== bar.value) this._quiet = 0;
    bar.value = v;
    const s = `scaleX(${(v / 100).toFixed(4)})`;
    bar.fill(s);
    bar.ghost(s);                                       // its transition is slower
    bar.row.setAttribute('aria-valuenow', String(Math.round(v)));
  }
}

/** Is there something to show for it: fists are never shown alone. */
export const isArmed = (w) => Boolean(w && w.id && w.id !== 'fists');

/** `12 · 48`; '' for what has no rounds. */
export function rounds(w) {
  if (!w || !Number.isFinite(w.clip)) return '';
  return Number.isFinite(w.reserve) ? `${w.clip} · ${w.reserve}` : String(w.clip);
}

export class Arms {
  constructor(parent) {
    this.el = el('div', 'arms', parent);
    this.el.dataset.hud = 'weapon';
    this._chip = el('div', 'chip', this.el);
    this._icon = el('span', 'arm', this._chip);
    this._text = texter(el('b', '', this._chip));
    this._strip = el('div', 'strip', this.el);
    this._shownIcon = '';
    this._list = '';
    this._left = 0;
    this._chipOff = toggler(this._chip, 'hidden', true);
    this._stripOff = toggler(this._strip, 'hidden', true);
    this._empty = toggler(this._chip, 'empty');
  }

  /** The owned weapons in their order, for a moment. @param {object[]} owned @param {string} now id in hand */
  choose(owned, now) {
    if (owned.length < 2) return;
    this._left = STRIP;
    const key = owned.map((w) => w.id).join() + '|' + now;
    if (key === this._list) return;
    this._list = key;
    this._strip.textContent = '';
    for (const w of owned) {
      const e = el('span', w.id === now ? 'arm now' : 'arm', this._strip);
      e.innerHTML = armIcon(w.id);
    }
  }

  frame(dt, weapon) {
    this._left = Math.max(0, this._left - dt);
    const strip = this._left > 0;
    const armed = isArmed(weapon);
    this._stripOff(!strip);
    this._chipOff(strip || !armed);
    if (!armed) return;
    if (this._shownIcon !== weapon.id) {
      this._shownIcon = weapon.id;
      this._icon.innerHTML = armIcon(weapon.id);
    }
    this._text(rounds(weapon));
    this._empty(weapon.clip === 0);
  }
}

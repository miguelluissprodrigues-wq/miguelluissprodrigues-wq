/** The heading tape and the heat row (GAME_DESIGN 7.4). The strip is laid out once; a frame moves it. */
import { el, replay, styler, texter, toggler } from '../dom.js';
import { POINTS, bearing, distance, wrap } from '../format.js';
import { ICONS } from '../icons.js';

const DEG = 180 / Math.PI;
/** em per degree: 340 px for 120°. */
const STEP = 34 / 120;
const HALF = 60;
/** Degrees by which the strip goes on beyond a full turn at each end. */
const MORE = 65;

/** x of a bearing on the tape in em from its middle, and whether it lies beyond an end. Pure. @param {number} off radians from the heading */
export function onTape(off) {
  const d = wrap(off) * DEG;
  const x = Math.min(Math.max(d, -HALF + 3), HALF - 3) * STEP;
  return { x, side: d > HALF - 3 ? 1 : d < -HALF + 3 ? -1 : 0 };
}

export class Tape {
  constructor(parent, i18n) {
    this.i18n = i18n;
    this.el = el('div', 'tape', parent);
    this.el.dataset.hud = 'tape';
    const box = el('div', 'window', this.el);
    this._strip = el('div', 'strip', box);
    const w = (360 + 2 * MORE) * 2;                       // two units a degree
    let fine = ''; let major = '';
    for (let a = -MORE; a <= 360 + MORE; a += 5) {
      const x = (a + MORE) * 2;
      if (a % 15 === 0) major += `M${x} 0V8`; else fine += `M${x} 0V4`;
    }
    this._strip.innerHTML = `<svg viewBox="0 0 ${w} 28" preserveAspectRatio="none" aria-hidden="true"><path d="${fine}${major}"/></svg>`;
    this._letters = [];
    for (let a = -90; a <= 450; a += 45) {
      if (a < -MORE || a > 360 + MORE) continue;
      const s = el('span', '', this._strip);
      s.style.left = `${((a + MORE) * STEP).toFixed(3)}em`;
      const b = el('b', '', s);
      const i = (((a / 45) % 8) + 8) % 8;
      if (i === 0) b.className = 'north';
      this._letters.push({ i, b });
    }
    this._marks = el('div', 'marks', this.el);
    this._pool = [];
    el('i', 'lubber', this.el);
    this._far = el('div', 'far', this.el);
    this._farText = texter(this._far);
    this._move = styler(this._strip, 'transform');
    this.relabel();
  }

  relabel() {
    for (const { i, b } of this._letters) b.textContent = POINTS[this.i18n.lang][i];
  }

  /**
   * @param {number} heading of the camera, radians
   * @param {{ kind: string, x: number, z: number, distance?: number }[]} markers those that belong on the tape, the active one first
   * @param {{ x: number, z: number }} me
   */
  frame(heading, markers, me) {
    const deg = ((heading * DEG) % 360 + 360) % 360;
    this._move(`translateX(${(-(deg + MORE) * STEP).toFixed(2)}em)`);
    for (let i = 0; i < Math.max(markers.length, this._pool.length); i++) {
      const m = markers[i];
      let p = this._pool[i];
      if (!p) {
        const e = el('span', '', this._marks);
        p = { icon: '', shape: el('b', '', e), move: styler(e, 'transform'), hide: toggler(e, 'hidden', true), side: styler(e, '--side'), out: toggler(e, 'out') };
        this._pool.push(p);
      }
      p.hide(!m);
      if (!m) continue;
      const icon = ICONS[m.kind] ? m.kind : 'activity';
      if (p.icon !== icon) {
        p.icon = icon;
        p.shape.innerHTML = ICONS[icon];
      }
      const { x, side } = onTape(bearing(me.x, me.z, m.x, m.z) - heading);
      p.move(`translateX(${x.toFixed(2)}em)`);
      p.out(side);
      p.side(String(side));
    }
    const active = markers[0];
    this._farText(active ? distance(this.i18n, active.distance ?? Math.hypot(active.x - me.x, active.z - me.z)) : '');
  }
}

export class HeatRow {
  constructor(parent) {
    this.el = el('div', 'heat', parent);
    this.el.dataset.hud = 'heat';
    this._row = el('div', 'pips', this.el);
    this._pips = Array.from({ length: 5 }, () => {
      const e = el('span', 'pip', this._row);
      e.innerHTML = ICONS.siren;
      return e;
    });
    const bar = el('div', 'search', this.el);
    this._bar = styler(el('i', '', bar), 'transform');
    this._on = toggler(this.el, 'on');
    this._seen = toggler(this.el, 'seen');
    this._search = toggler(this.el, 'searching');
    this.level = 0;
  }

  /** @param {{ level: number, seen: boolean, progress: number }} heat `progress`: what is left of the search, 1…0 */
  set({ level, seen, progress }) {
    if (level !== this.level) {
      this._pips.forEach((p, i) => {
        if (level > 0) p.hidden = i >= level;            // at 0 the row fades out as it stands
        if (i >= this.level && i < level) replay(p, 'pop');
      });
      this.level = level;
    }
    this._on(level > 0);
    this._seen(level > 0 && seen);
    this._search(level > 0 && !seen);
    this._bar(`scaleX(${Math.min(Math.max(progress, 0), 1).toFixed(3)})`);
  }
}

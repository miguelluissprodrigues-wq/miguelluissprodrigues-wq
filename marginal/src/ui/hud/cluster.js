/** The vehicle cluster (GAME_DESIGN 7.7): speed, gear, a half circle for the engine, a wrench when it is hurt. */
import { el, styler, texter, toggler } from '../dom.js';
import { ICONS } from '../icons.js';

/** Length of the half circle of radius 72, design px. */
const ARC = Math.PI * 72;
const RED = 0.12;
const D = 'M8 97a72 72 0 01144 0';

export const gearName = (gear) => (gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear));

export class Cluster {
  constructor(parent) {
    this.el = el('div', 'cluster', parent);
    this.el.dataset.hud = 'cluster';
    const dash = (from, to) => `stroke-dasharray="0 ${(from * ARC).toFixed(1)} ${((to - from) * ARC).toFixed(1)} 999"`;
    this.el.innerHTML = `<svg class="dial" viewBox="0 0 160 100" aria-hidden="true"><path class="back" d="${D}z"/><path class="rail" d="${D}" ${dash(0, 1)}/>`
      + `<path class="rail red" d="${D}" ${dash(1 - RED, 1)}/><path class="revs" d="${D}"/><path class="revs red" d="${D}"/></svg>`;
    const [white, red] = this.el.querySelectorAll('.revs');
    this._white = styler(white, 'stroke-dasharray');
    this._red = styler(red, 'stroke-dasharray');
    this._gear = texter(el('b', 'gear', this.el));
    const w = el('span', 'wrench', this.el);
    w.innerHTML = ICONS.wrench;
    this._hurt = toggler(w, 'on');
    this._bad = toggler(w, 'bad');
    this._speed = texter(el('b', 'speed', this.el));
    el('span', 'unit', this.el).textContent = 'km/h';
    this._shown = -1;
  }

  /** @param {{ state: object, spec: object }} v a Vehicle */
  frame(v) {
    const { state, spec } = v;
    this._speed(String(Math.round(Math.abs(state.speed) * 3.6)));
    this._gear(gearName(state.gear));
    const revs = Math.round(Math.min(Math.max(state.rpm / (spec?.redline || 6000), 0), 1) * 200) / 200;
    if (revs !== this._shown) {
      this._shown = revs;
      this._white(`${(Math.min(revs, 1 - RED) * ARC).toFixed(1)} 999`);
      this._red(`0 ${((1 - RED) * ARC).toFixed(1)} ${(Math.max(revs - 1 + RED, 0) * ARC).toFixed(1)} 999`);
    }
    const health = state.health ?? 1;
    this._hurt(health < 0.6);
    this._bad(health < 0.25);
  }
}

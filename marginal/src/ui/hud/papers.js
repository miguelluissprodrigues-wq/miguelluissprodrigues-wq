/** Paper that ends a scene: the postcard of a mission (GAME_DESIGN 7.10) and the slips of an arrest and a hospital (7.11). */
import { CARDS, layersOf, stamp } from '../brand/index.js';
import { button, el } from '../dom.js';
import { gain, money } from '../format.js';
import { say } from './words.js';

const STAY = 6;

/** A flat view of the bay for missions that name no picture. */
const BAY = '<rect width="280" height="192" fill="#D9A441"/><circle cx="196" cy="92" r="34" fill="#F3EBD2"/><path d="M0 108h280v84H0z" fill="#1F4E8C"/><path d="M0 120q20-6 40 0t40 0 40 0 40 0 40 0 40 0 40 0v72H0z" fill="#163B6C"/>'
  + '<path d="M0 74q34-16 66 2 30 16 64 34H0z" fill="#C4683F"/><path d="M0 92q40-6 70 6 22 8 44 12H0z" fill="#9C4A2B"/><path d="M50 40h14l3 40H47z" fill="#F3EBD2"/><path d="M49.300 52h15.400l.8 9H48.500zM47.800 70h18.400l.7 9H47.100z" fill="#1F4E8C"/><path d="M51 30h12v10H51zM49 30l8-8 8 8z" fill="#1B1B1D"/>'
  + '<path d="M120 192q-6-30 26-40t60-20q24-9 74-10v12q-44 2-66 12-26 12-46 20-16 8-14 26z" fill="#343A46"/>';

const picture = (id) => {
  const card = CARDS.find((c) => c.id === id);
  if (!card) return `<svg viewBox="0 0 280 192" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${BAY}</svg>`;
  const l = layersOf(id);
  return `<svg viewBox="${card.focus - 420} 180 787 540" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${l.far}${l.middle}${l.figure}${l.light}</svg>`;
};

const WAVES = '<svg class="waves" viewBox="0 0 90 40" aria-hidden="true"><path d="M0 6q9-6 18 0t18 0 18 0 18 0 18 0M0 15q9-6 18 0t18 0 18 0 18 0 18 0M0 24q9-6 18 0t18 0 18 0 18 0 18 0M0 33q9-6 18 0t18 0 18 0 18 0 18 0" fill="none" stroke="#1B1B1D" stroke-width="1.6" opacity=".55"/></svg>';

/** Day of the game as a postmark writes it: the story begins on 22 June. */
export function postmark(day = 1, era = null) {
  // Before today the calendar of `era` says which day it is.
  const d = era?.written() ? new Date(Date.UTC(era.year, era.month - 1, era.day)) : new Date(Date.UTC(2001, 5, 21 + Math.floor(day)));
  return `${d.getUTCDate()}·${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][d.getUTCMonth()]}`;
}

export class Papers {
  /**
   * @param {HTMLElement} parent @param {object} ctx
   * @param {{ glyph: (action: string) => string, sound: (name: string) => void }} o
   */
  constructor(parent, ctx, { glyph, sound }) {
    Object.assign(this, { parent, ctx, glyph, sound });
    /** What is open: at most one of the two. */
    this.postal = null;
    this.slip = null;
    /** What waits for its turn, slips before postcards: `{ slip, failed, o, resolve }`. */
    this.queue = [];
    this._cream = el('div', 'cream', parent);
    this._lift = 0;
  }

  /** Something here waits for an answer: `confirm` and `back` are its. */
  get asking() {
    return Boolean(this.slip || this.postal?.failed);
  }

  get open() {
    return Boolean(this.slip || this.postal);
  }

  /** The postcard of a mission. See docs/systems/ui.md. @returns {Promise<'done'|'retry'|'leave'>} */
  post(o) {
    if (this.postal && !this.postal.failed && !this.queue.length) this.close('done');
    return new Promise((resolve) => { this._offer({ slip: false, failed: Boolean(o.failed), o, resolve }); });
  }

  /**
   * An arrest (`'arrest'`) or the hospital (`'hospital'`): greys the picture, slows time, shows the slip, waits, fades to cream. One at a time; it goes before every postcard.
   * @returns {Promise<() => void>} resolved when the screen is covered; call the result once the player stands elsewhere (it lifts by itself after 8 s)
   */
  paper(o) {
    if (this.postal?.failed) {                            // its answer comes after the slip
      const { e, item } = this.postal;
      e.remove();
      this.postal = null;
      this.queue.unshift(item);
    } else this.close('done');
    return new Promise((resolve) => { this._offer({ slip: true, o, resolve }); });
  }

  _offer(item) {
    const at = item.slip ? this.queue.findIndex((q) => !q.slip) : -1;
    this.queue.splice(at < 0 ? this.queue.length : at, 0, item);
    this._next();
  }

  /** Open what is first in the queue, once nothing is open and the picture is not covered. */
  _next() {
    if (!this.open && this._lift <= 0 && this.queue.length) {
      const item = this.queue.shift();
      if (item.slip) this._showSlip(item); else this._showPostal(item);
    }
    this._context();
  }

  _showPostal(item) {
    const { o } = item;
    const { i18n, time } = this.ctx;
    const t = i18n.t;
    const e = el('section', 'postal', this.parent);
    e.dataset.hud = 'postal';
    e.classList.toggle('failed', Boolean(o.failed));
    const left = el('div', 'front', e);
    left.innerHTML = picture(o.picture);
    el('h2', '', left).textContent = say(i18n, o.title, o.vars);
    const right = el('div', 'address', e);
    el('div', 'mark', right).innerHTML = WAVES;
    const seal = el('div', 'seal', right);
    el('b', '', seal).textContent = o.place || '';
    el('span', '', seal).textContent = postmark(o.day ?? time.day, o.day === undefined ? this.ctx.era : null);
    el('div', 'selo', right).innerHTML = stamp(CARDS.some((c) => c.id === o.picture) ? o.picture : 'quintela');
    el('strong', 'ink', right).textContent = t(o.failed ? 'ui.postal.returned' : 'ui.postal.done');
    const list = el('ul', '', right);
    const lines = o.failed ? [say(i18n, o.reason, o.vars)] : [...(o.money ? [gain(i18n, o.money)] : []), ...(o.lines || []).map((l) => say(i18n, l, o.vars))];
    for (const l of lines.slice(0, 3)) el('li', '', list).textContent = l;
    this.postal = { e, item, left: STAY, failed: item.failed };
    if (item.failed) {
      const row = el('div', 'choices', right);
      this._choice(row, 'confirm', 'ui.postal.retry', () => this.close('retry'));
      this._choice(row, 'back', 'ui.postal.leave', () => this.close('leave'));
    } else e.addEventListener('click', () => this.close('done'));
  }

  _choice(parent, action, key, run) {
    const b = button('ask', parent, run);
    const g = this.glyph(action);
    if (g) el('kbd', '', b).textContent = g;
    el('span', '', b).textContent = this.ctx.t(key);
    return b;
  }

  _showSlip(item) {
    const { o } = item;
    const { i18n, time, canvas } = this.ctx;
    const t = i18n.t;
    const kind = o.kind === 'hospital' ? 'hospital' : 'arrest';
    const e = el('section', 'slip', this.parent);
    e.dataset.hud = 'slip';
    const head = el('header', '', e);
    el('h2', '', head).textContent = t(`ui.slip.${kind}.title`);
    el('span', '', head).textContent = 'N.º ' + String(o.number ?? 1 + Math.floor(Math.random() * 9998)).padStart(4, '0');
    const dl = el('dl', '', e);
    const row = (key, value) => {
      if (value === undefined || value === null || value === '') return;
      el('dt', '', dl).textContent = t('ui.slip.' + key);
      el('dd', '', dl).textContent = value;
    };
    row('place', o.place);
    if (kind === 'arrest') {
      row('offence', o.heat ? t('ui.slip.alert', { level: o.heat }) : undefined);
      row('fine', o.fine === undefined ? undefined : money(i18n, o.fine));
      row('weapons', o.weapons === undefined ? undefined : t(o.weapons ? 'ui.slip.yes' : 'ui.slip.no'));
    } else row('bill', o.bill === undefined ? undefined : money(i18n, o.bill));
    const foot = el('footer', '', e);
    canvas.style.transition = 'filter .8s';
    canvas.style.filter = 'grayscale(1)';
    const before = time.scale;
    time.scale = 0.25;
    this.slip = { e, item, before, wait: 0.5, leaving: 0 };
    this._choice(foot, 'confirm', 'ui.slip.go', () => this.sign());
  }

  /** The slip is signed: cream for 400 ms. */
  sign() {
    const s = this.slip;
    if (!s || s.leaving || s.wait > 0) return;
    s.leaving = 0.4;
    this.sound('ui.confirm');
    this._cream.classList.add('on');
  }

  /** The open paper answers to the actions of the menu. @param {(action: string) => boolean} acts @returns {boolean} used */
  drive(acts) {
    if (this.slip) {
      if (!acts('confirm')) return false;
      this.sign();
      return true;
    }
    if (!this.postal?.failed) return false;
    if (acts('confirm')) { this.sound('ui.confirm'); this.close('retry'); return true; }
    if (acts('back')) { this.sound('ui.back'); this.close('leave'); return true; }
    return false;
  }

  close(answer) {
    const p = this.postal;
    if (!p) return;
    this.postal = null;
    p.e.classList.add('out');
    setTimeout(() => p.e.remove(), 320);
    this._context();
    p.item.resolve(answer);
  }

  _context() {
    const { input } = this.ctx;
    const asks = this.asking || this.queue.some((q) => q.slip || q.failed);
    if (asks && !this._pop) {
      this._pop = input.push('dialog');
      input.releaseLock();
    } else if (!asks && this._pop) {
      this._pop();
      this._pop = null;
      if (input.device === 'kbm' && this.ctx.game.phase === 'play' && !this.ctx.time.paused) input.requestLock();
    }
  }

  _plain() {
    const { canvas, time } = this.ctx;
    canvas.style.filter = '';
    canvas.style.transition = '';
    if (this.slip) time.scale = this.slip.before;
  }

  /** @param {number} dt s; 0 while nobody can see the display */
  frame(dt) {
    if (this.postal && !this.postal.failed && (this.postal.left -= dt) <= 0) this.close('done');
    const s = this.slip;
    if (s) {
      s.wait -= dt;
      if (s.leaving && (s.leaving -= dt) <= 0) {
        this._plain();
        s.e.remove();
        this.slip = null;
        this._lift = 8;
        this._context();
        s.item.resolve(() => { this._lift = Math.min(this._lift, 0.01); });
      }
    }
    if (this._lift > 0 && (this._lift -= dt) <= 0) this._cream.classList.remove('on');
    if (this.queue.length) this._next();
  }

  /** Everything away at once; whoever waits gets his answer: `leave` for a failure, `done`, or a `lift` that does nothing. */
  clear() {
    if (this.slip) this._plain();
    const all = [this.slip?.item, this.postal?.item, ...this.queue].filter(Boolean);
    this.slip?.e.remove();
    this.postal?.e.remove();
    this.slip = this.postal = null;
    this.queue = [];
    this._lift = 0;
    this._cream.classList.remove('on');
    this._context();
    for (const { slip, failed, resolve } of all) resolve(slip ? () => {} : failed ? 'leave' : 'done');
  }

  dispose() {
    this._pop?.();
    this._pop = null;
    const { _context } = this;
    this._context = () => {};                             // the page goes: no pointer lock for it
    this.clear();
    this._context = _context;
    this._cream.remove();
  }
}

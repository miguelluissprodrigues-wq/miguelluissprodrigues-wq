/** What is written over the game: the objective (7.3), notes (7.9), subtitles and prompt (7.8), the station (7.7). */
import { button, el, replay, styler, texter, toggler } from '../dom.js';
import { gain, timer } from '../format.js';
import { ICONS } from '../icons.js';

/** A text given to the display: an i18n key, with `vars`, or plain words. */
export const say = (i18n, text, vars) => (text === undefined || text === null ? '' : i18n.has(text) ? i18n.t(text, vars) : String(text));

export class Objective {
  constructor(parent, i18n) {
    this.i18n = i18n;
    this.el = el('section', 'objective', parent);
    this.el.dataset.hud = 'objective';
    this._title = texter(el('h2', '', this.el));
    const lines = el('div', 'lines', this.el);
    this._old = el('s', '', lines);
    this._line = el('p', '', lines);
    this._row = el('div', 'extra', this.el);
    this._time = el('b', 'time', this._row);
    this._timeText = texter(this._time);
    this._late = toggler(this._time, 'late');
    const meter = el('span', 'meter', this._row);
    this._meter = meter;
    this._label = texter(el('small', '', meter));
    this._fill = styler(el('i', '', el('span', 'track', meter)), 'transform');
    this._on = toggler(this.el, 'on');
    this._strike = 0;
    this.now = null;
    this._text = '';
  }

  /** @param {{ title: string, text: string, vars?: object, timer?: number, meter?: { label: string, value: number } } | null} o */
  set(o) {
    const text = o ? say(this.i18n, o.text, o.vars) : '';
    if (o && this.now && this._text && text !== this._text) {
      this._old.textContent = this._text;                  // struck through for 600 ms, then the new one
      this._strike = 0.6;
      this.el.classList.add('changing');
      replay(this.el, 'flash');
    }
    this.now = o ? { ...o } : null;
    this._on(o);
    if (!o) return;
    this._text = text;
    this._title(say(this.i18n, o.title, o.vars));
    this._line.textContent = text;
    this._extra();
  }

  _extra() {
    const { timer: t, meter } = this.now;
    this._row.hidden = t === undefined && !meter;
    this._time.hidden = t === undefined;
    this._meter.hidden = !meter;
    if (meter) this._label(say(this.i18n, meter.label));
  }

  frame(dt) {
    if (this._strike > 0 && (this._strike -= dt) <= 0) this.el.classList.remove('changing');
    if (!this.now) return;
    if (this.now.timer !== undefined) {
      this._timeText(timer(this.now.timer));
      this._late(this.now.timer < 10);
    }
    if (this.now.meter) this._fill(`scaleX(${Math.min(Math.max(this.now.meter.value, 0), 1).toFixed(3)})`);
  }

  relabel() {
    if (!this.now) return;
    this._text = '';
    this.set(this.now);
  }
}

const KINDS = ['info', 'mission', 'money', 'warning'];
const MOST = 3;
const STAY = 5;
const OUT = 0.25;

/** Small motifs of the stamps: waves, a pennant, a coin, a buoy. */
const STAMP = {
  info: '<path d="M4 13q3-3 5 0t5 0 5 0 5 0M4 19q3-3 5 0t5 0 5 0 5 0M4 25q3-3 5 0t5 0 5 0 5 0" fill="none" stroke="#F3EBD2" stroke-width="2"/>',
  mission: '<path d="M8 6h2v22H8zM10 7l12 5-12 5z" fill="#F3EBD2"/>',
  money: '<circle cx="14" cy="17" r="8" fill="none" stroke="#F3EBD2" stroke-width="2.4"/><path d="M18 13.4a4.6 4.6 0 100 7.2M9.6 15.8h6M9.6 18.6h6" fill="none" stroke="#F3EBD2" stroke-width="1.7"/>',
  escudo: '<circle cx="14" cy="17" r="8" fill="none" stroke="#F3EBD2" stroke-width="2.4"/><path d="M16.800 14.600q-.8-1.200-2.800-1.200c-3.400 0-3.400 3.300 0 3.600s3.400 3.600 0 3.600q-2 0-2.800-1.200M14 11.600v10.800" fill="none" stroke="#F3EBD2" stroke-width="1.600"/>',
  warning: '<path d="M12.4 7h3.2l-.5 12.6h-2.2zM12.3 22.4h3.4v3.4h-3.4z" fill="#F3EBD2"/>',
};
const COLOUR = { info: '#1F4E8C', mission: '#C4683F', money: '#2BA6A0', warning: '#1B1B1D' };
/** A perforated stamp of 28 × 34 in the colour of the kind. */
const miniStamp = (kind, currency) => {
  let holes = '';
  for (let x = 2; x <= 26; x += 4) holes += `M${x} 0h0M${x} 34h0`;
  for (let y = 3; y <= 31; y += 4) holes += `M0 ${y}h0M28 ${y}h0`;
  return `<svg viewBox="0 0 28 34" aria-hidden="true"><path d="M0 0h28v34H0z" fill="${COLOUR[kind]}"/>${STAMP[kind === 'money' && currency === 'PTE' ? 'escudo' : kind]}<path d="${holes}" stroke="#F3EBD2" stroke-width="2.2" stroke-linecap="round"/></svg>`;
};

export class Notes {
  /** @param {HTMLElement} parent @param {object} i18n */
  constructor(parent, i18n) {
    this.i18n = i18n;
    this.el = el('div', 'notes', parent);
    this.el.dataset.hud = 'notes';
    this.el.setAttribute('aria-live', 'polite');
    /** Where they may stand, px in `#hud`: `{ top?, bottom, card, gap }` of `arrange`; without `top` they follow what is above them. Null: three fit. */
    this.room = null;
    this.queue = [];
    this.shown = [];                                     // newest first
  }

  /** @param {{ text: string, vars?: object, kind?: string, amount?: number, seconds?: number }} note */
  add(note) {
    if (!note || typeof note !== 'object' || (!note.text && !Number.isFinite(note.amount))) throw new TypeError('ui.notify needs { text }');
    this.queue.push(note);
    if (this.queue.length > 12) this.queue.shift();
  }

  /** Take back what was added with this `from`: it no longer holds. */
  drop(from) {
    this.queue = this.queue.filter((n) => n.from !== from);
    for (const n of this.shown) if (n.note.from === from) n.left = Math.min(n.left, OUT);
  }

  /** How many fit now. */
  _most() {
    if (!this.room) return MOST;
    const { bottom, card, gap, top = this.el.offsetTop + this.el.offsetParent?.offsetTop } = this.room;
    return Math.min(MOST, Math.max(0, Math.floor((bottom - top + gap) / (card + gap))));
  }

  frame(dt) {
    if (!this.queue.length && !this.shown.length) return;
    for (const n of [...this.shown]) {
      n.left -= dt;
      if (n.left <= OUT) n.el.classList.add('out');
      if (n.left <= 0) {
        n.el.remove();
        this.shown.splice(this.shown.indexOf(n), 1);
      }
    }
    // Less room than before: the oldest wait again for what is left of their time.
    const most = this._most();
    while (this.shown.length > most) {
      const { el: card, note, left } = this.shown.pop();
      card.remove();
      if (left > 1) this.queue.unshift({ ...note, seconds: left });
    }
    if (this.queue.length && this.shown.length < most) this._show(this.queue.shift());
  }

  _show(note) {
    const kind = KINDS.includes(note.kind) ? note.kind : 'info';
    const card = el('div', 'note');
    card.dataset.kind = kind;
    const words = el('p', '', card);
    this._write(words, note);
    el('span', 'stamp', card).innerHTML = miniStamp(kind, this.i18n.currency);
    this.el.prepend(card);
    this.shown.unshift({ el: card, words, note, left: note.seconds || STAY });
  }

  _write(words, { text, vars, amount }) {
    words.textContent = '';
    if (Number.isFinite(amount)) el('b', amount < 0 ? 'loss' : '', words).textContent = gain(this.i18n, amount) + ' ';
    words.append(say(this.i18n, text, vars));
  }

  relabel() {
    for (const { words, note } of this.shown) this._write(words, note);
  }

  clear() {
    this.queue = [];
    for (const n of this.shown) n.el.remove();
    this.shown = [];
  }
}

/**
 * Cut a line into pages. Prefers the end of a sentence in the second half of a page, and leaves no single word for the last one.
 * @param {string} text @param {(part: string) => boolean} fits @returns {string[]} at least one
 */
export function paginate(text, fits) {
  const words = text.split(' ').filter(Boolean);
  const pages = [];
  let i = 0;
  while (i < words.length) {
    const part = (n) => words.slice(i, i + n).join(' ');
    const rest = words.length - i;
    let n = rest;
    if (!fits(part(rest))) {
      let hi = rest;
      n = 1;                                             // a word that does not fit alone stands alone
      while (hi - n > 1) { const mid = (n + hi) >> 1; if (fits(part(mid))) n = mid; else hi = mid; }
      let end = n;
      while (end > n / 2 && !/.{4}[.!?…;][»”"')]*$/.test(words[i + end - 1])) end--;
      if (end > n / 2) n = end; else if (rest - n === 1 && n > 4) n -= 2;
    }
    pages.push(part(n));
    i += n;
  }
  return pages.length ? pages : [''];
}

export class Talk {
  /** @param {HTMLElement} parent @param {object} i18n @param {(action: string) => void} act a tap on the prompt */
  constructor(parent, i18n, act) {
    this.i18n = i18n;
    this._prompt = el('div', 'prompt', parent);
    this._prompt.dataset.hud = 'prompt';
    this._items = [0, 1].map(() => {
      const b = button('ask', this._prompt, () => b.dataset.action && act(b.dataset.action));
      b.tabIndex = -1;
      return { b, glyph: texter(el('kbd', '', b)), text: texter(el('span', '', b)), hide: toggler(b, 'hidden', true) };
    });
    this._promptOn = toggler(this._prompt, 'on');
    const slot = el('div', 'slot', parent);
    this._plate = el('p', 'subtitle', slot);
    this._plate.dataset.hud = 'subtitles';
    this._plate.setAttribute('aria-live', 'polite');
    const lines = el('span', 'two', this._plate);
    this._who = el('b', '', lines);
    this._line = texter(el('span', '', lines));
    this._on = toggler(this._plate, 'on');
    // An unseen plate of the same width, to measure what fits in two lines.
    this._gauge = el('p', 'subtitle gauge', slot);
    this._gauge.setAttribute('aria-hidden', 'true');
    this._gaugeLines = el('span', 'two', this._gauge);
    this._gaugeWho = el('b', '', this._gaugeLines);
    this._gaugeLine = el('span', '', this._gaugeLines);
    /** Pages of the line, and up to which part of its time each stands. */
    this._pages = [];
    this._spent = 0;
    this._total = 0;
    this._measured = false;
    this.now = null;
  }

  /** @param {string|null} speaker @param {string} text key or words; more than two lines: page after page within its time @param {number} seconds */
  say(speaker, text, seconds, vars) {
    this.now = { speaker, text, vars };
    this._spent = 0;
    this._total = seconds;
    this._on(true);
    this.relabel();
  }

  hush() {
    this.now = null;
    this._on(false);
  }

  /** New words or another width: write, measure and cut again; the time goes on. */
  relabel() {
    if (!this.now) return;
    const who = say(this.i18n, this.now.speaker);
    for (const b of [this._who, this._gaugeWho]) { b.hidden = !who; b.textContent = who; }
    const text = say(this.i18n, this.now.text, this.now.vars);
    this._measured = this._gauge.clientWidth > 0;
    const most = 2 * parseFloat(getComputedStyle(this._gauge).lineHeight) + 2;
    const parts = this._measured ? paginate(text, (part) => { this._gaugeLine.textContent = part; return this._gaugeLines.offsetHeight <= most; }) : [text];
    this._gaugeLine.textContent = '';
    const all = parts.reduce((n, p) => n + p.length, 0) || 1;
    let end = 0;
    this._pages = parts.map((p) => ({ text: p, until: (end += p.length) / all }));
    this._turn();
  }

  /** The page that belongs to the time. */
  _turn() {
    const at = this._spent / this._total;
    this._line((this._pages.find((p) => at < p.until) || this._pages[this._pages.length - 1]).text);
  }

  /** @param {{ action: string, glyph: string, text: string }[]} asks what can be done, nearest first */
  ask(asks) {
    this._promptOn(asks.length);
    this._items.forEach((item, i) => {
      const a = asks[i];
      if (!a) {
        if (i || !asks.length) item.b.dataset.action = '';
        if (i) item.hide(true);
        return;                                          // the first keeps its words while it fades
      }
      item.hide(false);
      item.b.dataset.action = a.action;
      item.glyph(a.glyph);
      item.b.classList.toggle('bare', !a.glyph);
      item.text(a.text);
    });
  }

  frame(dt) {
    if (!this.now) return;
    this._spent += dt;
    if (this._spent >= this._total) this.hush();
    else if (!this._measured) this.relabel();
    else if (this._pages.length > 1) this._turn();
  }
}

export class Station {
  /** @param {HTMLElement} parent @param {object} i18n @param {(by: number) => void} turn the dial */
  constructor(parent, i18n, turn) {
    this.i18n = i18n;
    this.el = el('div', 'station', parent);
    this.el.dataset.hud = 'station';
    const arrow = (cls, icon, by) => {
      const b = button('turn ' + cls, this.el, () => turn(by));
      b.tabIndex = -1;
      b.innerHTML = ICONS[icon];
      return b;
    };
    this._prev = arrow('prev', 'left', -1);
    const plate = el('div', 'plate', this.el);
    plate.innerHTML = ICONS.note;
    const words = el('div', 'words', plate);
    this._name = texter(el('b', '', words));
    this._track = el('span', '', words);
    this._next = arrow('next', 'right', 1);
    this._on = toggler(this.el, 'on');
    this.left = 0;
    this.now = { station: null, artist: '', title: '' };
    this.relabel();
  }

  /** @param {{ station: string|null, artist?: string, title?: string }} o station null: the radio is off */
  set(o) {
    this.now = { artist: '', title: '', ...o };
    this.relabel();
  }

  open(seconds) {
    this.left = Math.max(this.left, seconds);
  }

  relabel() {
    const { station, artist, title } = this.now;
    this._name(station || this.i18n.t('ui.radio.off'));
    this._track.textContent = station && title ? (artist ? `${artist} — ${title}` : title) : '';
    this._track.hidden = !this._track.textContent;
    this._prev.setAttribute('aria-label', this.i18n.t('ui.radio.prev'));
    this._next.setAttribute('aria-label', this.i18n.t('ui.radio.next'));
  }

  /** @param {boolean} seated in a vehicle and in play */
  frame(dt, seated) {
    this.left = seated ? Math.max(0, this.left - dt) : 0;
    this._on(this.left > 0);
  }
}

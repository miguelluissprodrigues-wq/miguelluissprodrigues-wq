/**
 * What a page of the menu is made of: `Entries`, the big list in road-sign lettering, and `Rows`, settings with their controls. Both answer to
 * tap, mouse, keyboard and gamepad through `drive(acts)`; the chosen one is always marked.
 *
 * A row is `{ type, key | text, … }`, the same shape as core's `shell.page` takes: `action choice list toggle range`; and here also
 * `link` (`page`: a function that gives the page, or its id), `text` (words), `figure` (`make(parent)` draws it) and `keys` (one line of the controls page).
 */
import { button, el } from '../dom.js';
import { directionOf, step } from './focus.js';

const swallow = (e) => { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); };
const quiet = (e) => { e.addEventListener('keydown', swallow); e.addEventListener('keyup', swallow); };
const words = (o, t) => (o.key ? t(o.key, o.vars) : o.text ?? '');

export class Entries {
  /**
   * @param {HTMLElement} parent @param {{ t: Function, sound: (name: string) => void }} host
   * @param {{ id: string, key: string, run: () => void }[]} entries
   * @param {{ layout?: () => { columns: number, flow: string }, className?: string, index?: number }} [o]
   */
  constructor(parent, host, entries, { layout = () => ({ columns: 1 }), className = 'core-menu', index = 0 } = {}) {
    Object.assign(this, { host, layout });
    this.el = el('ul', className, parent);
    quiet(this.el);
    this.items = entries.map((entry, i) => {
      const b = button('', el('li', '', this.el), () => { this.select(i, true); this.run(); });
      b.dataset.id = entry.id;
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.select(i); });
      b.addEventListener('focus', () => this.select(i));
      return { ...entry, b };
    });
    this.index = 0;
    this.relabel();
    this.select(index, true);
  }

  relabel() {
    for (const i of this.items) i.b.textContent = this.host.t(i.key);
  }

  select(i, silent = false) {
    const at = Math.min(Math.max(i, 0), this.items.length - 1);
    if (at !== this.index && !silent) this.host.sound('ui.move');
    this.index = at;
    this.items.forEach((item, k) => {
      item.b.classList.toggle('sel', k === at);
      if (k === at) item.b.setAttribute('aria-current', 'true'); else item.b.removeAttribute('aria-current');
    });
    if (!silent) this.items[at]?.b.scrollIntoView?.({ block: 'nearest' });
  }

  run() {
    const item = this.items[this.index];
    if (!item) return;
    this.host.sound(item.id === 'back' ? 'ui.back' : 'ui.confirm');
    item.run();
  }

  drive(acts) {
    const dir = directionOf(acts);
    if (dir) {
      const next = step(this.items.length, this.index, dir, this.layout());
      if (next !== this.index) this.select(next);
    }
    if (acts('confirm')) this.run();
  }
}

const CHOOSABLE = new Set(['action', 'link', 'list', 'pick', 'choice', 'toggle', 'range']);

export class Rows {
  /**
   * @param {HTMLElement} parent
   * @param {object} host `{ t, sound, open(page), page(id), leave(), back() }`: `leave` closes the menu
   * @param {object[]} rows @param {{ index?: number, page: object, scroller: HTMLElement }} o
   */
  constructor(parent, host, rows, { index = 0, page, scroller }) {
    Object.assign(this, { host, page, scroller });
    this.t = host.t;
    this.el = el('div', 'rows', parent);
    quiet(this.el);
    /** Those that can be chosen. */
    this.items = [];
    this.all = rows.map((row) => {
      const box = el('div', 'row ' + row.type, this.el);
      box.dataset.id = row.id || (row.key || '').split('.').pop();
      const r = { row, box, ...this[row.type](row, box) };
      if (CHOOSABLE.has(row.type)) {
        const at = this.items.push(r) - 1;
        box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.select(at, { scroll: false }); });
        box.addEventListener('focusin', () => this.select(at, { scroll: false }));
      }
      return r;
    });
    this.index = -1;
    this.refresh();
    const chosen = this.items.findIndex(({ row: r }) => r.type === 'pick' && r.of.get() === r.option.value);
    this.select(index || Math.max(chosen, 0), { silent: true, scroll: chosen > 0 || index > 0 });
  }

  relabel() { this.refresh(); }

  refresh() {
    for (const r of this.all) r.refresh?.();
  }

  select(i, { silent = false, scroll = true } = {}) {
    if (!this.items.length) return;
    const at = Math.min(Math.max(i, 0), this.items.length - 1);
    if (at !== this.index && !silent) this.host.sound('ui.move');
    this.index = at;
    this.items.forEach((r, k) => r.box.classList.toggle('sel', k === at));
    if (scroll) this.items[at].box.scrollIntoView?.({ block: 'nearest' });
  }

  drive(acts) {
    const dir = directionOf(acts);
    const r = this.items[this.index];
    if (dir === 'up' || dir === 'down') {
      const by = dir === 'down' ? 1 : -1;
      // Words above or below that are out of view scroll first.
      const { scroller: s } = this;
      const edge = by > 0 ? this.index >= this.items.length - 1 && s.scrollTop + s.clientHeight < s.scrollHeight - 2 : this.index <= 0 && s.scrollTop > 2;
      if (this.items.length < 2 || edge) s.scrollBy({ top: by * 90 });
      else this.select(step(this.items.length, this.index, dir));
    } else if (dir && r?.adjust) {
      r.adjust(dir === 'right' ? 1 : -1);
      this.host.sound('ui.move');
    }
    if (!acts('confirm')) return;
    if (!r) { this.host.back(); return; }
    this.host.sound('ui.confirm');
    (r.run || (() => r.adjust?.(1, true)))();
  }

  // --- kinds of rows ---------------------------------------------------------------------

  _label(row, box) {
    const label = el('span', 'label', box);
    return () => {
      label.textContent = words(row, this.t);
      if (row.note) el('small', '', label).textContent = this.t(row.note);
    };
  }

  /** A button that sounds and runs. */
  _button(className, box, run) {
    return button(className, box, () => { this.host.sound('ui.confirm'); run(); });
  }

  action(row, box) {
    const run = () => {
      if (row.close) this.host.leave();
      row.run();
    };
    const b = this._button('go act', box, run);
    return { run, refresh: () => { b.textContent = words(row, this.t); if (row.note) el('small', '', b).textContent = this.t(row.note); } };
  }

  link(row, box) {
    const run = () => { const page = typeof row.page === 'string' ? this.host.page(row.page) : row.page(); if (page) this.host.open(page); };
    const b = this._button('go', box, run);
    return { run, refresh: () => { b.textContent = words(row, this.t); if (row.value) el('b', '', b).textContent = row.value(); } };
  }

  /** Opens a page of its own with every option. */
  list(row, box) {
    const run = () => this.host.open({
      id: box.dataset.id, title: row.key,
      rows: () => row.options().map((option) => ({ type: 'pick', id: String(option.value), option, of: row })),
    });
    const b = this._button('go', box, run);
    return {
      run,
      refresh: () => {
        b.textContent = words(row, this.t);
        const now = row.options().find((o) => o.value === row.get());
        el('b', '', b).textContent = now ? words(now, this.t) : '';
      },
    };
  }

  pick({ option, of }, box) {
    const run = () => {
      of.set(option.value);
      if (of.close) this.host.leave();
      else this.refresh();
    };
    const b = this._button('go pick', box, run);
    return {
      run,
      refresh: () => {
        b.textContent = words(option, this.t);
        b.setAttribute('aria-pressed', String(of.get() === option.value));
      },
    };
  }

  choice(row, box) {
    const label = this._label(row, box);
    const seg = el('div', 'seg', box);
    const options = row.options();
    if (options.length > 3) seg.classList.add('many');
    const choose = (value) => {
      row.set(value);
      this.refresh();
    };
    const buttons = options.map((o) => {
      const b = this._button('', seg, () => choose(o.value));
      b.dataset.value = String(o.value);
      return b;
    });
    const now = () => options.findIndex((o) => o.value === row.get());
    return {
      adjust: (dir, round) => {
        const i = now() + dir;
        if (options[i]) choose(options[i].value);
        else if (round && options.length) choose(options[0].value);
      },
      refresh: () => {
        label();
        const at = now();
        buttons.forEach((b, i) => {
          b.textContent = words(options[i], this.t);
          b.setAttribute('aria-pressed', String(i === at));
        });
      },
    };
  }

  toggle(row, box) {
    return this.choice({ ...row, options: () => [{ value: false, key: 'core.menu.off' }, { value: true, key: 'core.menu.on' }] }, box);
  }

  range(row, box) {
    const label = this._label(row, box);
    const value = el('span', 'value', box);
    const track = el('div', 'track', box);
    el('i', '', track);
    track.tabIndex = 0;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-valuemin', String(row.min));
    track.setAttribute('aria-valuemax', String(row.max));
    const refresh = () => {
      const v = row.get();
      label();
      value.textContent = row.format(v);
      track.style.setProperty('--at', String((v - row.min) / (row.max - row.min)));
      track.setAttribute('aria-valuenow', String(v));
      track.setAttribute('aria-valuetext', value.textContent);
      track.setAttribute('aria-label', words(row, this.t));
    };
    const set = (v) => {
      const next = Math.min(Math.max(Math.round((v - row.min) / row.step) * row.step + row.min, row.min), row.max);
      if (Math.abs(next - row.get()) > 1e-9) row.set(next);
      refresh();
    };
    const point = (e) => {
      const r = track.getBoundingClientRect();
      set(row.min + ((e.clientX - r.left - 12) / (r.width - 24)) * (row.max - row.min));
    };
    // A finger that goes up or down scrolls the page: the browser cancels the pointer, and the value goes back to what it was.
    let before = null;
    track.addEventListener('pointerdown', (e) => {
      before = row.get();
      try { track.setPointerCapture(e.pointerId); } catch { /* gone already */ }
      point(e);
    });
    track.addEventListener('pointermove', (e) => { if (before !== null) point(e); });
    track.addEventListener('pointerup', () => { before = null; });
    track.addEventListener('pointercancel', () => {
      if (before !== null) {
        row.set(before);
        refresh();
      }
      before = null;
    });
    return { adjust: (dir) => set(row.get() + dir * (row.big || row.step)), refresh };
  }

  text(row, box) {
    const e = el(row.head ? 'h3' : 'p', row.small ? 'small' : '', box);
    return { refresh: () => { e.textContent = words(row, this.t); } };
  }

  figure(row, box) {
    return { refresh: row.make(box) || null };
  }

  /** What an action is called and what does it: `glyphs() → string[]`. */
  keys(row, box) {
    const label = this._label(row, box);
    const list = el('span', 'glyphs', box);
    return {
      refresh: () => {
        label();
        list.textContent = '';
        for (const g of row.glyphs()) el('kbd', '', list).textContent = g;
      },
    };
  }
}

/**
 * Core-owned screens until the `ui` system exists (DESIGN 4.10): the title card with its
 * Play button, loading progress, a minimal pause overlay, the "click to resume" card and
 * the error cards. Lives in `#shell` inside `ctx.uiRoot`; the poster itself (`#card`) is
 * inline in `index.html`.
 *
 * `ctx.game.shell.release()` hands the screens to `ui`. Until then a system may add a
 * line of text with `ctx.game.shell.line(id)` and a page of settings to the pause menu with
 * `ctx.game.shell.page(id, …)`.
 *
 * `#shell` covers the whole app box, the control deck of a phone included; its `em` comes from the
 * view (docs/PHONE.md §2). No text under 11 px; on touch no target under 48 px.
 */
import { TIERS } from './config.js';
import { lockup } from '../ui/brand/lockup.js';
import { TitleScreen } from '../ui/brand/title.js';

const CREDIT = 'Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. '
  + 'Elevation: Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).';

/** Stored while the page loads again for a new game. */
const FRESH = 'core.newGame';

const CSS = `
#shell,.core-error{position:absolute;inset:0;z-index:10;pointer-events:none;color:#fff;font:400 10px/1.3 var(--body);
  font-size:clamp(4px,min(100cqw/128,100cqh/72),20px)}
#shell{bottom:calc(-1*var(--deck-h,0px))}
#app[data-layout=tall] #shell,#app[data-layout=tall] .core-error{font-size:clamp(4.5px,100cqw/72,20px)}
#shell button,#card-menu button,.core-error button{-webkit-appearance:none;appearance:none;border-radius:0}
.core-menu{list-style:none;margin:0;padding:0}
.core-menu button{display:block;position:relative;min-height:1.572em;margin:0;padding:0 .3em 0 0;border:0;background:none;
  color:inherit;font:600 2.8em/1.572 var(--sign);font-size:max(2.8em,19px);letter-spacing:.03em;text-transform:uppercase;text-align:left;white-space:nowrap;cursor:pointer;outline:none}
.core-menu button::before{content:"";position:absolute;left:-.9em;top:50%;margin-top:-.3em;border:.3em solid transparent;border-left:.48em solid currentColor;opacity:0}
.core-menu button.sel{text-decoration:underline;text-decoration-color:#C4683F;text-decoration-thickness:.1em;text-underline-offset:.18em}
.core-menu button.sel::before{opacity:1}
#card .core-menu{color:#F3EBD2;margin-left:max(2.4em,14px)}
#card .core-menu button{text-shadow:0 .06em .12em rgba(10,23,48,.9)}
#card .core-menu button.sel{color:#F7B84B;text-decoration-color:#F26B4E}
#card-menu .core-menu li:first-child button{font-size:max(4.6em,28px);font-weight:700}
#card.paged :is(.low,.plate,.stamp,h1),#app[data-over-title] #card :is(.low,.plate,.stamp,h1){visibility:hidden}
#card .sheet{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;gap:max(1.6em,8px);box-sizing:border-box;background:rgba(10,23,48,.9);
  padding:calc(2em + var(--safe-top)) calc(4em + var(--safe-right)) calc(2em + var(--safe-bottom)) calc(6.4em + var(--safe-left))}
#card .sheet .text{min-height:0;overflow:hidden auto;touch-action:pan-y;max-width:max(70em,340px);font-size:max(1em,6.5px)}
#card .sheet .text *{touch-action:pan-y}
#card .sheet .mark svg{display:block;height:15em;margin-bottom:1.6em}
#card .sheet h2{margin:0 0 .3em;font:700 4.4em/1.3 var(--sign);font-size:max(4.4em,26px);text-transform:uppercase;color:#F7B84B}
#card .sheet p{margin:0 0 .7em;font-size:max(1.9em,14px);line-height:1.4}
#card .sheet p.map{font-size:max(1.3em,11px);opacity:.85}
#card .sheet .entries{flex:none}
/* Its entries stand where those of the title do not: a second click in the same place must not erase a save. */
#card .sheet[data-page=newGame]{justify-content:flex-start;padding-top:calc(5em + var(--safe-top))}
#app[data-touch] .core-menu button{min-height:48px;min-width:48px}
#shell .veil{position:absolute;inset:0;background:rgba(27,27,29,.35);pointer-events:auto;display:none;touch-action:none}
#shell .panel{position:absolute;left:0;top:0;bottom:0;box-sizing:border-box;width:max-content;min-width:min(100%,calc(max(46em,284px) + var(--safe-left,0px)));max-width:100%;display:flex;flex-direction:column;
  padding:calc(4em + var(--safe-top,0px)) 0 calc(2em + var(--safe-bottom,0px)) calc(6.4em + var(--safe-left,0px));background:rgba(27,27,29,.76)}
#shell .core-menu button{white-space:normal}
#shell .panel.wide{width:min(calc(78em + var(--safe-left,0px)),100%)}
#shell .name{flex:none;margin:1em 0 3em -.6em}
#shell .name svg{display:block;height:max(14em,72px)}
#shell .bar{flex:none;display:flex;align-items:center;margin:0 0 1em -1.2em;padding:0;border:0;background:none;color:#fff;min-height:48px;
  font:700 3.4em/1.1 var(--sign);font-size:max(3.4em,22px);letter-spacing:.04em;cursor:pointer;text-align:left;outline:none}
#shell .bar::before{content:"";width:.5em;height:.5em;margin:0 .5em 0 .4em;border:solid #C4683F;border-width:0 0 .16em .16em;transform:rotate(45deg)}
#shell .scroll{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;overflow:hidden auto;overscroll-behavior:contain;touch-action:pan-y;padding:0 2.4em 0 2.6em;margin-left:-2.6em;
  scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.4) transparent}
#shell .scroll *{touch-action:pan-y}
#shell .scroll>*{flex:none}
#shell .credit{width:0;min-width:100%;margin:auto 0 0;padding-top:1.4em;font-size:max(1.1em,11px);line-height:1.3;opacity:.85}
#shell .row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 12px;min-height:48px;padding:4px 0;
  border-bottom:1px solid rgba(255,255,255,.14);font-size:max(1.8em,15px)}
#shell .row.sel>.label,#shell .row.sel>.go{text-decoration:underline;text-decoration-color:#C4683F;text-decoration-thickness:2px;text-underline-offset:4px}
#shell .row .label{flex:0 1 auto}
#shell .row .label small{display:block;font-size:max(.75em,11px);opacity:.75}
#shell .row .value{font:600 1.1em/1 var(--sign);margin-left:auto}
#shell .row button{font:600 1.1em/1.1 var(--sign);color:#fff;border:0;background:none;cursor:pointer;outline:none;min-height:40px;padding:0 .8em}
#app[data-touch] #shell .row button{min-height:48px;min-width:48px}
#shell .row .go{display:flex;align-items:center;justify-content:space-between;gap:1em;width:100%;padding:0;text-align:left;font:400 1em/1.2 var(--body)}
#shell .row .go b{font:600 1.1em/1 var(--sign);margin-left:auto}
#shell .row .go::after{content:"";flex:none;width:.45em;height:.45em;border:solid #8FB3E8;border-width:.14em .14em 0 0;transform:rotate(45deg);margin-right:4px}
#shell .row .go.act::after,#shell .row .go.pick::after{display:none}
#shell .row .go.pick[aria-pressed=true]{font-weight:700;color:#F0DDB0}
#shell .row .go.pick{justify-content:flex-start}
#shell .row .go.pick[aria-pressed=true]::before{content:"";flex:none;width:.6em;height:.6em;border-radius:50%;background:#C4683F}
#shell .seg{display:flex;flex:1 1 auto;justify-content:flex-end;gap:2px;max-width:100%;flex-wrap:wrap}
#shell .seg button{flex:0 1 auto;background:rgba(255,255,255,.12);padding:0 .72em}
#shell .seg.many{flex:1 0 100%;flex-wrap:nowrap;margin-bottom:6px}
#shell .seg.many button{flex:1 1 auto;padding:0 .2em}
#shell .seg button[aria-pressed=true]{background:#F3EBD2;color:#1F4E8C}
#shell .track{position:relative;flex:1 0 100%;height:48px;cursor:pointer;outline:none;touch-action:pan-y}
#shell .track::before{content:"";position:absolute;left:12px;right:12px;top:22px;height:4px;border-radius:2px;background:rgba(255,255,255,.3)}
#shell .track i{position:absolute;left:calc(12px + var(--at,0)*(100% - 24px));top:12px;width:24px;height:24px;margin-left:-12px;border-radius:50%;background:#F3EBD2;
  box-shadow:0 0 0 3px #1F4E8C;pointer-events:none}
#shell .resume{position:absolute;inset:0;display:none;align-items:center;justify-content:center;border:0;margin:0;width:100%;
  background:rgba(27,27,29,.5);color:#fff;font:600 3.6em/1.2 var(--sign);font-size:max(3.6em,20px);pointer-events:auto;cursor:pointer;outline:none}
#shell .resume span{padding:.5em 1.2em;background:#1F4E8C;border:.08em solid #fff}
#shell .resume[disabled]{cursor:default}
#shell .busy{position:absolute;left:50%;bottom:calc(3em + var(--safe-bottom,0px));transform:translateX(-50%);display:none;padding:.5em 1.1em;background:#1F4E8C;
  font:600 2.2em/1.3 var(--sign);font-size:max(2.2em,15px);white-space:nowrap}
#shell .lines{position:absolute;font:600 2.2em/1.3 var(--sign);font-size:max(2.2em,13px);left:calc(max(1.09em,12px) + var(--safe-left,0px));top:calc(max(1.09em,10px) + var(--safe-top,0px));
  max-width:calc(100% - 24px);text-shadow:0 1px 3px rgba(0,0,0,.8)}
#shell .lines div:first-child{font-size:1.35em;font-weight:700}
#app[data-layout=wide][data-touch] #shell .lines{max-width:max(30%,calc(100% - 370px - var(--safe-left,0px) - var(--safe-right,0px)))}
.core-error{z-index:20;background:#163B6C;pointer-events:auto;display:flex;align-items:center;justify-content:center}
.core-error div{max-width:min(52em,86%);max-height:92%;overflow:auto;box-sizing:border-box;padding:3.2em;background:#F3EBD2;color:#1B1B1D}
.core-error h2{margin:0 0 .4em;font:700 3.4em/1.1 var(--sign);font-size:max(3.4em,22px);color:#1F4E8C}
.core-error p{margin:0 0 1.2em;font-size:max(1.8em,14px);line-height:1.4}
.core-error button{border:0;min-height:48px;padding:.35em 1em;background:#1F4E8C;color:#fff;font:600 2.4em/1.3 var(--sign);font-size:max(2.4em,17px);cursor:pointer}
@container (orientation:portrait){
  #card-menu .core-menu{display:flex;flex-wrap:wrap}
  #card-menu .core-menu li{flex:0 0 50%}
  #card-menu .core-menu li:first-child{flex-basis:100%}
}
@container (max-height:460px){
  #card-menu .core-menu,#card .entries .core-menu{display:flex;flex-wrap:wrap;align-items:center;gap:0 max(2.4em,14px)}
  #card-menu .core-menu li:first-child button{font-size:max(4.4em,24px)}
  #card .sheet .mark{display:none}
  #shell .panel{padding-top:calc(6px + var(--safe-top,0px));padding-bottom:calc(6px + var(--safe-bottom,0px))}
  #shell .name{display:none}
  #shell .bar{margin-bottom:0}
}
#app[data-over-title] #ui{z-index:6}
#app[data-layout=tall] #shell .panel{width:100%}
#app[data-layout=tall] #shell .panel.wide{width:100%}
`;

const el = (tag, className, parent) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (parent) parent.append(e);
  return e;
};

/** A vertical list of entries driven by the menu actions, pointer or Tab. */
class Menu {
  constructor(parent, t) {
    this.t = t;
    this.el = el('ul', 'core-menu', parent);
    this.items = [];
    this.index = 0;
    // The menu actions already react to these keys; the browser must not click as well.
    const swallow = (e) => { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); };
    this.el.addEventListener('keydown', swallow);
    this.el.addEventListener('keyup', swallow);
  }

  /** @param {{ key: string, vars?: object, run: () => void }[]} entries */
  set(entries) {
    this.el.textContent = '';
    this.items = entries.map((entry, i) => {
      const button = el('button', '', el('li', '', this.el));
      button.type = 'button';
      button.dataset.id = entry.id || entry.key.split('.').pop();
      button.addEventListener('click', () => entry.run());
      button.addEventListener('pointerenter', () => this.select(i));
      button.addEventListener('focus', () => this.select(i));
      return { ...entry, button };
    });
    this.select(0);
    this.relabel();
  }

  relabel() {
    for (const item of this.items) item.button.textContent = this.t(item.key);
  }

  select(i) {
    const n = this.items.length;
    if (!n) return;
    this.index = (i + n) % n;
    this.items.forEach((item, k) => item.button.classList.toggle('sel', k === this.index));
  }

  /** React to the menu actions; `acts(action)` tells whether one was given. */
  drive(acts) {
    if (acts('menuDown') || acts('menuRight')) this.select(this.index + 1);
    if (acts('menuUp') || acts('menuLeft')) this.select(this.index - 1);
    if (acts('confirm') && this.items.length) this.items[this.index].run();
  }
}

/**
 * One page of the pause menu: rows with a name and a control, for touch, mouse, keys and gamepad (up and down choose a row,
 * left and right change it, confirm runs it). Rows: see `Shell.page`.
 */
class Page {
  /** @param {HTMLElement} parent @param {object} shell @param {object[]} rows */
  constructor(parent, shell, rows) {
    this.shell = shell;
    this.t = shell.ctx.t;
    this.el = el('div', 'page', parent);
    this.index = 0;
    const swallow = (e) => { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); };
    this.el.addEventListener('keydown', swallow);
    this.el.addEventListener('keyup', swallow);
    this.rows = rows.map((row, i) => {
      const box = el('div', 'row', this.el);
      box.dataset.id = row.id || row.key.split('.').pop();
      box.addEventListener('pointerenter', () => this.select(i));
      box.addEventListener('focusin', () => this.select(i));
      return { row, box, ...this[row.type](row, box) };
    });
    this.refresh();
    // A list opens at what is chosen.
    const chosen = this.rows.findIndex(({ row: r }) => r.type === 'pick' && r.row.get() === r.option.value);
    this.select(Math.max(chosen, 0), false);
  }

  refresh() {
    for (const r of this.rows) r.refresh();
  }

  select(i, scroll = true) {
    const n = this.rows.length;
    if (!n) return;
    this.index = (i + n) % n;
    this.rows.forEach((r, k) => r.box.classList.toggle('sel', k === this.index));
    if (scroll) this.rows[this.index].box.scrollIntoView?.({ block: 'nearest' });
  }

  drive(acts) {
    if (acts('menuDown')) this.select(this.index + 1);
    if (acts('menuUp')) this.select(this.index - 1);
    const r = this.rows[this.index];
    if (!r) return;
    if (acts('menuRight')) r.adjust?.(1);
    if (acts('menuLeft')) r.adjust?.(-1);
    if (acts('confirm')) (r.run || (() => r.adjust?.(1, true)))();
  }

  _label(row, box) {
    const label = el('span', 'label', box);
    return () => {
      label.textContent = this.t(row.key);
      if (row.note) el('small', '', label).textContent = this.t(row.note);
    };
  }

  _button(className, parent, run) {
    const b = el('button', className, parent);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  }

  action(row, box) {
    const run = () => {
      if (row.close) this.shell.closePause();
      row.run();
    };
    const b = this._button('go act', box, run);
    return { run, refresh: () => { b.textContent = this.t(row.key); } };
  }

  /** Opens a page of its own with every option. */
  list(row, box) {
    const run = () => this.shell._open({
      id: box.dataset.id, title: row.key, parent: this.shell._page,
      rows: () => row.options().map((o) => ({ type: 'pick', id: String(o.value), key: '', option: o, row })),
    });
    const b = this._button('go', box, run);
    return {
      run,
      refresh: () => {
        b.textContent = this.t(row.key);
        const o = row.options().find((x) => x.value === row.get());
        el('b', '', b).textContent = o ? textOf(o, this.t) : '';
      },
    };
  }

  /** Opens another registered page, below this one. */
  link(row, box) {
    const run = () => {
      const page = this.shell._pages.get(row.page);
      if (page) this.shell._open({ ...page, parent: this.shell._page });
    };
    const b = this._button('go', box, run);
    return { run, refresh: () => { b.textContent = this.t(row.key); } };
  }

  pick({ option, row }, box) {
    const run = () => {
      row.set(option.value);
      if (row.close) this.shell.closePause();
      else this.refresh();
    };
    const b = this._button('go pick', box, run);
    return {
      run,
      refresh: () => {
        b.textContent = textOf(option, this.t);
        b.setAttribute('aria-pressed', String(row.get() === option.value));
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
          b.textContent = textOf(options[i], this.t);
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
    const set = (v) => {
      const next = Math.min(Math.max(Math.round((v - row.min) / row.step) * row.step + row.min, row.min), row.max);
      if (Math.abs(next - row.get()) > 1e-9) row.set(next);
      refresh();
    };
    const refresh = () => {
      const v = row.get();
      label();
      value.textContent = row.format(v);
      track.style.setProperty('--at', String((v - row.min) / (row.max - row.min)));
      track.setAttribute('aria-valuenow', String(v));
      track.setAttribute('aria-valuetext', value.textContent);
      track.setAttribute('aria-label', this.t(row.key));
    };
    const point = (e) => {
      const r = track.getBoundingClientRect();
      set(row.min + ((e.clientX - r.left - 12) / (r.width - 24)) * (row.max - row.min));
    };
    // A finger that goes up or down scrolls the page (`touch-action: pan-y`): the browser then cancels the pointer, and
    // the value goes back to what it was.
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
}

const textOf = (o, t) => (o.key ? t(o.key) : o.text);

export class Shell {
  /** @param {object} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    this.released = false;
    this._off = [];
    this._popMenu = null;
    this._releasePause = null;
    this._popResume = null;
    this._pages = new Map();             // id → { id, title, rows }
    this._page = null;                   // the open one
    this._view = null;                   // its Page
    this._stale = false;                 // the system of the open page is being built again
    this._restoring = false;
    this._continue = false;
    /** The debug overlay `{ show(on), visible }`; set by core. */
    this.overlay = null;
    this._style = el('style', '', document.head);
    this._style.textContent = CSS;
    this.root = el('div');
    this.root.id = 'shell';
    ctx.uiRoot.append(this.root);

    this._lines = el('div', 'lines', this.root);
    this._lines.hidden = true;
    this._veil = el('div', 'veil', this.root);
    this._panel = el('div', 'panel', this._veil);
    this._name = el('div', 'name', this._panel);
    this._name.innerHTML = lockup({ id: 'lockup-pause' });
    this._bar = el('button', 'bar', this._panel);
    this._bar.type = 'button';
    this._bar.dataset.id = 'back';
    this._bar.addEventListener('click', () => this._back());
    const t = ctx.t;
    this._scroll = el('div', 'scroll', this._panel);
    this._pauseMenu = new Menu(this._scroll, t);
    this._credit = el('p', 'credit', this._scroll);
    this._credit.textContent = CREDIT;
    this._corePages();
    this._show(null);
    this._resume = el('button', 'resume', this.root);
    this._resume.type = 'button';
    this._resumeText = el('span', '', this._resume);
    this._resume.addEventListener('click', () => this._resumeInterrupted());

    this._busy = el('div', 'busy', this.root);

    // First-paint card of index.html; absent in the harness.
    this.card = document.getElementById('card');
    this._titleMenu = null;
    this._sheetMenu = null;              // of the credits or of "new game", over the title
    this._titleContext = null;           // releases the menu context of the title while the settings are open over it
    /** Pictures, plate and tips of the title: `next()`, `show(id)`, `start()`, `stop()`; see docs/systems/brand.md. */
    this.title = this.card && new TitleScreen(this.card, { t, auto: !ctx.flags.test });
    // Not with the others: it outlives `release()`, and goes when the game is revealed.
    if (this.title) ctx.events.on('core:play', () => this.title.stop());
    if (this.title) ctx.events.on('i18n:change', () => this.title.running && this.title.relabel());
    this._relabel();

    const { events } = ctx;
    this._off.push(
      events.on('game:progress', (p) => this._progress(p)),
      events.on('i18n:change', () => this._relabel()),
      events.on('core:interrupted', () => this._showResume()),
      events.on('input:lock', ({ locked, expected }) => {
        if (!locked && !expected && this._inGame()) this.openPause();
      }),
      events.on('input:device', () => this._relabel()),
      events.on('input:key', ({ code }) => this._key(code)),
      events.on('game:ready', () => this._rebuilt()),
      events.on('config:change', () => this._view?.refresh()),
      events.on('quality:change', () => this._view?.refresh()),
    );
  }

  /**
   * A line of text over the game, top left: a readout until `ui` exists.
   * @param {string} id system id
   * @returns {{ set(text: string): void, remove(): void }}
   */
  line(id) {
    const e = el('div', '', this._lines);
    e.dataset.line = id;
    let shown = '';
    return {
      set(text) {
        if (text === shown) return;
        shown = text;
        e.textContent = text;
      },
      remove() {
        e.remove();
      },
    };
  }

  /**
   * A page of the pause menu until `ui` exists; its entry stands in the menu while the page does.
   * @param {string} id system id
   * @param {{ title: string, rows: () => object[], under?: string }} page `under`: id of the page that links to it; it has no entry
   *   of its own then. `title`: i18n key. `rows` is asked each time the page opens,
   *   and again on `game:ready` when that comes while it is open; never inside this call. A row is
   *   `{ type, key, … }`, `key` its i18n key, `note` a second one below it, `id` for tests (default: the end of the key):
   *   - `action`: `run()`; `close: true` leaves the menu first
   *   - `choice` (a few) and `list` (many, on a page of their own): `options() → [{ value, key | text }]`, `get()`, `set(value)`;
   *     `close: true` on a list leaves the menu after a choice
   *   - `toggle`: `get()`, `set(boolean)`
   *   - `link`: `page`, the id of another page, which then stands below this one
   *   - `range`: `min`, `max`, `step`, `big?` (step of the keys), `get()`, `set(number)`, `format(number) → string`
   * @returns {{ refresh(): void, remove(): void }} `refresh` when a value changed by itself
   */
  page(id, { title, rows, under = null }) {
    const page = { id, title, rows, under };
    this._pages.set(id, page);
    // Its system is built again (a change of tier, a lost context) while the page is open: the old one stands, out of reach,
    // until all systems are up (`_rebuilt`).
    if (this._page && (this._page.id === id || this._page.parent?.id === id)) {
      this._stale = true;
      this._view.el.style.pointerEvents = 'none';
    } else if (!this._page) this._show(null);
    return {
      refresh: () => { if (this._page === page) this._view.refresh(); },
      remove: () => {
        if (this._pages.get(id) !== page) return;
        this._pages.delete(id);
        if (!this._page) this._show(null);
      },
    };
  }

  /**
   * Rows of core's own settings, for pages that want them: `quality`, `language`, `saver`, `counter`, and on a phone `goal`
   * (Smooth or Sharp; null elsewhere).
   * @returns {Record<string, object>}
   */
  rows() {
    const { ctx } = this;
    const { config, game, i18n } = ctx;
    const pressed = (key, value) => ({ get: () => config.get(key, value), set: (v) => config.set(key, v) });
    return {
      quality: {
        type: 'choice', key: 'core.menu.quality',
        options: () => ['auto', ...TIERS].map((value) => ({ value, key: 'core.menu.' + value })),
        get: () => (TIERS.includes(config.get('core.quality')) ? config.get('core.quality') : config.autoTier ? 'auto' : config.quality),
        set: (tier) => {
          if (tier === 'auto') {
            game.autoQuality();
            return;
          }
          const release = this.busy('core.menu.working');
          game.setQuality(tier).catch((error) => ctx.debug.error('core', error, 'quality')).finally(() => {
            release();
            this._view?.refresh();
          });
        },
      },
      language: {
        type: 'choice', key: 'core.menu.language', options: () => [{ value: 'en', text: 'English' }, { value: 'pt', text: 'Português' }],
        get: () => i18n.lang, set: (lang) => this._setLanguage(lang),
      },
      goal: config.phone ? {
        type: 'choice', key: 'core.menu.goal', note: 'core.menu.goalNote', options: () => ['smooth', 'sharp'].map((value) => ({ value, key: 'core.menu.' + value })),
        get: () => (config.get('gfx.goal') === 'sharp' ? 'sharp' : 'smooth'), set: (v) => config.set('gfx.goal', v),
      } : null,
      counter: { type: 'toggle', key: 'core.menu.counter', ...pressed('gfx.counter', false) },
      saver: { type: 'toggle', key: 'core.menu.saver', note: 'core.menu.saverNote', ...pressed('frame.cap30', false) },
    };
  }

  /** Show that something is being worked on. @param {string} key i18n key @returns {() => void} release */
  busy(key) {
    const token = {};
    this._busyFor = token;
    this._busy.textContent = this.ctx.t(key);
    this._busy.style.display = 'block';
    return () => { if (this._busyFor === token) this._busy.style.display = 'none'; };
  }

  /**
   * Core: the graphics context is lost. The next `core:interrupted` shows a card that cannot be tapped.
   * @returns {() => void} the picture is back: now it can
   */
  restoring() {
    this._restoring = true;
    this._continue = true;
    this._relabel();
    return () => {
      this._restoring = false;
      this._relabel();
    };
  }

  /** Hand title, loading, pause and resume screens to the `ui` system. The error cards stay. */
  release() {
    if (this.released) return;
    this.closePause({ relock: false });
    this.released = true;
    for (const off of this._off) off();
    this._off = [];
    if (this._popMenu) this._popMenu();
    if (this._popResume) this._popResume();
    this._popMenu = null;
    this._popResume = null;
    if (this._titleMenu) {
      this._titleMenu.el.remove();
      this.title.closePage();
    }
    // The poster keeps showing progress until `ctx.game.hideCard()`.
    this._off.push(this.ctx.events.on('game:progress', (p) => this._progress(p)));
    this.root.remove();
  }

  // --- for core ----------------------------------------------------------------------

  /** Loading is over: offer Play. */
  showTitle({ saved }) {
    if (this.released || !this.card) return;
    const { ctx } = this;
    this._popMenu = ctx.input.push('menu');
    const started = !saved && !!ctx.storage.get(FRESH);        // the page was loaded again for a new game
    ctx.storage.remove(FRESH);
    const host = document.getElementById('card-menu');
    this._titleMenu = new Menu(host, ctx.t);
    this._titleMenu.set([
      { key: saved ? 'core.shell.continue' : 'core.shell.play', run: () => this._play() },
      ...(saved ? [{ key: 'core.title.newGame', run: () => this._sheet('newGame') }] : []),
      { key: 'core.title.settings', run: () => this._titleSettings() },
      { key: 'core.title.credits', run: () => this._sheet('credits') },
      { key: 'core.shell.language', run: () => this._toggleLanguage() },
    ]);
    // The progress strip has done its work; its place takes the note about saving, if any.
    this.card.classList.add('ready');
    document.getElementById('card-percent').textContent = '';
    this._status = !ctx.storage.available ? 'core.shell.session' : started ? 'core.title.newReady' : null;
    const status = document.getElementById('card-status');
    status.textContent = '';
    status.style.whiteSpace = 'normal';
    this._relabel();
  }

  /** A page of the title over it, with a menu of its own. */
  _sheet(kind) {
    const back = { id: 'back', key: 'core.title.back', run: () => this._closeSheet() };
    this._sheetMenu = new Menu(this.title.openPage(kind), this.ctx.t);
    this._sheetMenu.set(kind === 'newGame' ? [back, { id: 'newYes', key: 'core.title.newYes', run: () => this._newGame() }] : [back]);
  }

  _closeSheet() {
    this._sheetMenu = null;
    this.title.closePage();
  }

  /** Every system starts from nothing only at boot: forget the save and load the page again. */
  _newGame() {
    this.ctx.storage.remove('save.auto');
    this.ctx.storage.set(FRESH, true);
    window.location.reload();
  }

  /** Core's pages of the pause menu, over the title. */
  _titleSettings() {
    if (this._releasePause) return;
    this._titleContext = this._popMenu;
    this._popMenu = this.ctx.input.push('menu');
    this._releasePause = () => {};
    this._show(null);
    document.getElementById('app').dataset.overTitle = '';
    this._veil.style.display = 'block';
  }

  /**
   * Runs every frame, also while paused. Keys for an open screen never get here: see `_key`.
   */
  frame() {
    if (this.released) return;
    const { input } = this.ctx;
    if (!this._inGame()) this._drive((action) => input.pressed(action));
    else if (input.pressed('pause')) this.openPause();
    // Readouts belong to the game: not over the title or under a menu.
    this._lines.hidden = !this._inGame();
  }

  /**
   * The open screen reacts inside the browser's key event, because Play and Resume ask for
   * the pointer and for sound, which some browsers only allow there (DESIGN 1.5).
   */
  _key(code) {
    const { input } = this.ctx;
    let used = false;
    this._drive((action) => {
      const yes = input.does(code, action);
      used ||= yes;
      return yes;
    });
    if (used) input.consume(code);
  }

  /** Give the open screen its actions. */
  _drive(acts) {
    if (this._popResume) {
      if (this._restoring) return;
      if (acts('confirm') || acts('back') || acts('pause')) this._resumeInterrupted();
    } else if (this._releasePause) {
      if (acts('pause')) this.closePause();
      else if (acts('back')) this._back();
      else if (!this._stale) (this._view || this._pauseMenu).drive(acts);
    } else if (this._sheetMenu) {
      if (acts('back')) this._closeSheet();
      else this._sheetMenu.drive(acts);
    } else if (this._titleMenu) {
      this._titleMenu.drive(acts);
    }
  }

  /** Open the pause overlay. */
  openPause() {
    if (this.released || this._releasePause || this._popResume || this.ctx.game.phase !== 'play') return;
    this._releasePause = this.ctx.game.pause('menu');
    this._popMenu = this.ctx.input.push('menu');
    this._show(null);
    this._veil.style.display = 'block';
    this.ctx.input.releaseLock();
  }

  /** Close it and take the pointer back. */
  closePause({ relock = true } = {}) {
    if (!this._releasePause) return;
    this._veil.style.display = 'none';
    this._popMenu();
    this._popMenu = null;
    this._releasePause();
    this._releasePause = null;
    if (this._titleContext) {
      this._popMenu = this._titleContext;
      this._titleContext = null;
      delete document.getElementById('app').dataset.overTitle;
      return;
    }
    this.ctx.game.focusCanvas();
    if (relock && this.ctx.input.device === 'kbm') this.ctx.input.requestLock();
  }

  // --- pages ---------------------------------------------------------------------------

  /** All systems are there, perhaps new ones: the open page asks for its rows again and stays where it was. */
  _rebuilt() {
    if (!this._page) return;
    const own = this._page.parent && !this._stale ? this._page : this._pages.get((this._page.parent || this._page).id) || null;
    const { scrollTop } = this._scroll;
    const id = this._view.rows[this._view.index]?.box.dataset.id;
    this._show(own);
    if (!own) return;
    const at = this._view.rows.findIndex((r) => r.box.dataset.id === id);
    if (at >= 0) this._view.select(at, false);
    this._scroll.scrollTop = scrollTop;
  }

  /** The menu itself (null) or one of its pages. */
  _show(page) {
    this._page = page;
    this._stale = false;
    this._view?.el.remove();
    this._view = null;
    this._panel.classList.toggle('wide', !!page);
    this._name.style.display = page ? 'none' : '';
    this._credit.style.display = page ? 'none' : '';
    this._bar.style.display = page ? '' : 'none';
    this._pauseMenu.el.style.display = page ? 'none' : '';
    this._scroll.scrollTop = 0;
    if (page) {
      this._bar.textContent = this.ctx.t(page.title);
      this._bar.setAttribute('aria-label', this.ctx.t('core.menu.back'));
      this._view = new Page(this._scroll, this, page.rows());
      if (this._view.index) this._view.select(this._view.index);
      return;
    }
    const own = ['core.controls', 'core.picture'];
    const title = !!this._titleContext;                // over the title: only what is not about a running game
    const pages = [...this._pages.values()].filter((p) => !p.under && (!title || own.includes(p.id))).sort((a, b) => own.indexOf(a.id) - own.indexOf(b.id));
    this._pauseMenu.set([
      title ? { id: 'back', key: 'core.title.back', run: () => this.closePause() } : { key: 'core.shell.resume', run: () => this.closePause() },
      { key: 'core.shell.language', run: () => this._toggleLanguage() },
      ...pages.map((p) => ({ id: p.id, key: p.title, run: () => this._open(p) })),
      ...(this.ctx.game.showDeviceReport && !title ? [{ key: 'core.menu.report', run: () => this.ctx.game.showDeviceReport() }] : []),
    ]);
  }

  _open(page) {
    this._show(page);
  }

  /** One level up: from a list to its page, from a page to the menu, from the menu to the game. */
  _back() {
    const report = this.root.querySelector('.device-report button');
    if (report) {
      report.click();
      return;
    }
    if (!this._page) {
      this.closePause();
      return;
    }
    const { id, parent = null } = this._page;
    this._show(parent && (this._pages.get(parent.id) || null));
    if (parent && this._view) this._view.select(this._view.rows.findIndex((r) => r.box.dataset.id === id));
    else this._pauseMenu.select(this._pauseMenu.items.findIndex((i) => i.id === id));
  }

  /** Controls and picture. */
  _corePages() {
    const { config, input, flags } = this.ctx;
    const row = (type, key, name, setting, fallback, more = {}) => ({
      type, key: 'core.menu.' + name, get: () => config.get(setting, fallback), set: (v) => config.set(setting, v), ...more,
    });
    const factor = { min: 0.5, max: 2, step: 0.05, big: 0.1, format: (v) => `${Math.round(v * 100)} %` };
    this.page('core.controls', {
      title: 'core.menu.controls',
      rows: () => [
        ...(flags.touch || input.device === 'touch' ? [
          row('choice', 'scheme', 'scheme', 'touch.scheme', 'buttons', {
            options: () => [{ value: 'buttons', key: 'core.menu.schemeButtons' }, { value: 'stick', key: 'core.menu.schemeStick' }],
          }),
          row('range', 'steer', 'steer', 'touch.steer', 1, factor),
          row('choice', 'size', 'size', 'touch.size', 1, {
            options: () => ['small', 'normal', 'large'].map((name, value) => ({ value, key: 'core.menu.' + name })),
          }),
          row('toggle', 'left', 'left', 'touch.left', false),
        ] : []),
        row('range', 'look', 'look', 'core.sensitivity', 1, factor),
        row('toggle', 'invert', 'invert', 'core.invertY', false),
      ],
    });
    this.page('core.picture', {
      title: 'core.menu.picture',
      rows: () => {
        const { quality, goal, counter, saver } = this.rows();
        const readout = {
          type: 'toggle', key: 'core.menu.readout', get: () => !!this.overlay && this.overlay.visible, set: (on) => this.overlay?.show(on),
        };
        return [...(goal ? [goal] : []), quality, counter, { type: 'link', key: 'core.menu.advanced', page: 'advanced' }, saver, readout];
      },
    });
    // Every knob of the picture (`gfx.knobs`): automatic, or a level that stays. Its id has no `core.` before it so that `ui`, which
    // draws core's own pages itself, shows this one.
    this.page('advanced', { title: 'core.menu.advanced', under: 'core.picture', rows: () => this._knobRows() });
  }

  _knobRows() {
    const { gfx } = this.ctx;
    const { goal, counter } = this.rows();
    const { knobs } = gfx;
    const list = knobs.list();
    return [
      ...(this.released ? [goal, counter].filter(Boolean) : []),                     // not on the picture page of `ui`
      ...(list.some((d) => knobs.hand(d.id) !== null) ? [{ type: 'action', key: 'core.menu.allAuto', run: () => {
        for (const d of list) knobs.setHand(d.id, null);
        this._view?.refresh();
      } }] : []),
      ...list.map((d) => ({
        type: 'choice', id: d.id, key: d.label,
        options: () => [{ value: 'auto', key: 'core.menu.auto' }, ...knobs.choices(d.id).map((value) => ({ value, key: d.levels[value] }))],
        get: () => knobs.hand(d.id) ?? 'auto',
        set: (v) => knobs.setHand(d.id, v === 'auto' ? null : v),
      })),
    ];
  }

  _inGame() {
    const { game, input } = this.ctx;
    return game.phase === 'play' && (input.context === 'foot' || input.context === 'vehicle');
  }

  _play() {
    if (!this._titleMenu) return;
    this._popMenu();
    this._popMenu = null;
    this._titleMenu.el.style.pointerEvents = 'none';
    this._titleMenu = null;
    this.ctx.game.play();
    this.ctx.game.hideCard();
  }

  _showResume() {
    if (this._popResume) return;
    this._popResume = this.ctx.input.push('dialog');
    this._resume.style.display = 'flex';
  }

  _resumeInterrupted() {
    if (!this._popResume || this._restoring) return;
    this._continue = false;
    this._resume.style.display = 'none';
    this._popResume();
    this._popResume = null;
    const { game, input } = this.ctx;
    game.resumeInterrupted();
    if (this._inGame() && input.device === 'kbm') input.requestLock();
  }

  _toggleLanguage() {
    this._setLanguage(this.ctx.i18n.lang === 'pt' ? 'en' : 'pt');
  }

  _setLanguage(lang) {
    this.ctx.i18n.setLanguage(lang);
    this.ctx.config.set('core.language', lang);
  }

  _progress({ value, label }) {
    if (!this.card) return;
    const percent = Math.round(value * 100);
    document.getElementById('card-bar').setAttribute('width', String(560 * value));
    document.getElementById('card-progress').setAttribute('aria-valuenow', String(percent));
    document.getElementById('card-percent').textContent = `${percent} %`;
    if (label) {
      this._status = label;
      document.getElementById('card-status').textContent = this.ctx.t(label);
    }
  }

  _relabel() {
    const { t, i18n, input } = this.ctx;
    document.documentElement.lang = i18n.lang === 'pt' ? 'pt-PT' : 'en';
    this._pauseMenu.relabel();
    if (this._titleMenu) this._titleMenu.relabel();
    if (this._sheetMenu) this._sheetMenu.relabel();
    if (this._page) {
      this._bar.textContent = t(this._page.title);
      this._view.refresh();
    }
    const verb = input.device === 'touch' ? 'tap' : 'click';
    this._resumeText.textContent = t('core.shell.' + (this._restoring ? 'restoring' : verb + (this._continue ? 'Continue' : 'Resume')));
    this._resume.disabled = this._restoring;
    if (this._status) document.getElementById('card-status').textContent = t(this._status);
  }
}

/**
 * Full-screen error card with a Reload button. Works before and without the rest of core.
 * @param {HTMLElement} root
 * @param {(key: string) => string} t
 * @param {string} title key @param {string} text key
 */
export function showErrorCard(root, t, title, text) {
  if (root.querySelector('.core-error')) return;
  if (!document.getElementById('shell')) el('style', '', document.head).textContent = CSS;
  const card = el('section', 'core-error', root);
  card.setAttribute('role', 'alert');
  const box = el('div', '', card);
  el('h2', '', box).textContent = t(title);
  el('p', '', box).textContent = t(text);
  const button = el('button', '', box);
  button.type = 'button';
  button.textContent = t('core.shell.reload');
  button.addEventListener('click', () => window.location.reload());
}

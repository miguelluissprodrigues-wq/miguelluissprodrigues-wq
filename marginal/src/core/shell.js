/**
 * Core-owned screens until the `ui` system exists (DESIGN 4.10): the title card with its
 * Play button, loading progress, a minimal pause overlay, the "click to resume" card and
 * the error cards. Lives in `#shell` inside `ctx.uiRoot`; the poster itself (`#card`) is
 * inline in `index.html`.
 *
 * `ctx.game.shell.release()` hands the screens to `ui`. Until then a system may add a
 * line of text with `ctx.game.shell.line(id)`.
 */
const CREDIT = 'Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. '
  + 'Elevation: Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).';

const CSS = `
#shell,.core-error{position:absolute;inset:0;z-index:10;pointer-events:none;color:#fff;font:400 10px/1.3 var(--body);
  font-size:clamp(4px,min(100vw/128,100vh/72),20px)}
.core-menu{list-style:none;margin:0;padding:0}
.core-menu button{display:block;position:relative;min-height:1.572em;margin:0;padding:0 .3em 0 0;border:0;background:none;
  color:inherit;font:600 2.8em/1.572 var(--sign);letter-spacing:.03em;text-transform:uppercase;text-align:left;cursor:pointer;outline:none}
.core-menu button::before{content:"";position:absolute;left:-.9em;top:50%;margin-top:-.3em;border:.3em solid transparent;border-left:.48em solid currentColor;opacity:0}
.core-menu button.sel{text-decoration:underline;text-decoration-color:#C4683F;text-decoration-thickness:.1em;text-underline-offset:.18em}
.core-menu button.sel::before{opacity:1}
#card-menu .core-menu{color:#1F4E8C}
#card-menu .core-menu li:first-child button{font-size:4.4em;font-weight:700}
#shell .veil{position:absolute;inset:0;background:rgba(27,27,29,.35);pointer-events:auto;display:none}
#shell .panel{position:absolute;inset:0;width:46em;background:rgba(27,27,29,.72)}
#shell .name{position:absolute;font:700 5.2em/1 var(--sign);left:1.231em;top:1.5em;letter-spacing:.09em}
#shell .name small{display:block;font-size:.46em;font-weight:600;letter-spacing:.02em;color:#8FB3E8}
#shell .veil .core-menu{position:absolute;left:6.4em;top:20em}
#shell .credit{position:absolute;left:5.818em;bottom:2em;right:2em;margin:0;font-size:max(1.1em,8px)}
#shell .resume{position:absolute;inset:0;display:none;align-items:center;justify-content:center;border:0;margin:0;width:100%;
  background:rgba(27,27,29,.5);color:#fff;font:600 3.6em/1.2 var(--sign);pointer-events:auto;cursor:pointer;outline:none}
#shell .resume span{padding:.5em 1.2em;background:#1F4E8C;border:.08em solid #fff}
#shell .lines{position:absolute;font:600 2.2em/1.3 var(--sign);left:1.09em;top:1.09em;
  text-shadow:0 1px 3px rgba(0,0,0,.8)}
.core-error{z-index:20;background:#163B6C;pointer-events:auto;display:flex;align-items:center;justify-content:center}
.core-error div{max-width:52em;padding:3.2em;background:#F3EBD2;color:#1B1B1D}
.core-error h2{margin:0 0 .4em;font:700 3.4em/1.1 var(--sign);color:#1F4E8C}
.core-error p{margin:0 0 1.2em;font-size:1.8em;line-height:1.4}
.core-error button{border:0;padding:.35em 1em;background:#1F4E8C;color:#fff;font:600 2.4em/1.3 var(--sign);cursor:pointer}
@media (max-height:460px){#card-menu .core-menu button,#shell .core-menu button{min-height:44px}
  #card-menu .core-menu{display:flex;align-items:center;gap:5em}}
@media (orientation:portrait){#shell{font-size:clamp(4px,min(100vw/72,100vh/128),20px)}}
@media (max-width:700px) and (orientation:portrait){#shell .panel{width:100%}}
`;

const el = (tag, className, parent) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (parent) parent.append(e);
  return e;
};

/** A vertical list of buttons driven by the menu actions, pointer or Tab. */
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
      button.dataset.id = entry.key.split('.').pop();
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
    if (acts('menuDown')) this.select(this.index + 1);
    if (acts('menuUp')) this.select(this.index - 1);
    if (acts('confirm') && this.items.length) this.items[this.index].run();
  }
}

export class Shell {
  /** @param {object} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    this.released = false;
    this._off = [];
    this._popMenu = null;
    this._releasePause = null;
    this._popResume = null;
    this._style = el('style', '', document.head);
    this._style.textContent = CSS;
    this.root = el('div');
    this.root.id = 'shell';
    ctx.uiRoot.append(this.root);

    this._lines = el('div', 'lines', this.root);
    this._lines.hidden = true;
    this._veil = el('div', 'veil', this.root);
    const panel = el('div', 'panel', this._veil);
    const name = el('div', 'name', panel);
    name.append('MARGINAL', el('small'));
    name.lastChild.textContent = 'Costa do Sol';
    const t = ctx.t;
    this._pauseMenu = new Menu(panel, t);
    this._pauseMenu.set([
      { key: 'core.shell.resume', run: () => this.closePause() },
      { key: 'core.shell.language', run: () => this._toggleLanguage() },
    ]);
    const credit = el('p', 'credit', panel);
    credit.textContent = CREDIT;
    this._resume = el('button', 'resume', this.root);
    this._resume.type = 'button';
    this._resumeText = el('span', '', this._resume);
    this._resume.addEventListener('click', () => this._resumeInterrupted());

    // First-paint card of index.html; absent in the harness.
    this.card = document.getElementById('card');
    this._titleMenu = null;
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
    if (this._titleMenu) this._titleMenu.el.remove();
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
    const host = document.getElementById('card-menu');
    this._titleMenu = new Menu(host, ctx.t);
    this._titleMenu.set([
      { key: saved ? 'core.shell.continue' : 'core.shell.play', run: () => this._play() },
      { key: 'core.shell.language', run: () => this._toggleLanguage() },
    ]);
    // The progress strip has done its work; its place takes the note about saving, if any.
    document.getElementById('card-progress').style.visibility = 'hidden';
    document.getElementById('card-percent').textContent = '';
    this._status = ctx.storage.available ? null : 'core.shell.session';
    const status = document.getElementById('card-status');
    status.textContent = '';
    status.style.whiteSpace = 'normal';
    this._relabel();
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
      if (acts('confirm') || acts('back') || acts('pause')) this._resumeInterrupted();
    } else if (this._releasePause) {
      if (acts('back') || acts('pause')) this.closePause();
      else this._pauseMenu.drive(acts);
    } else if (this._titleMenu) {
      this._titleMenu.drive(acts);
    }
  }

  /** Open the pause overlay. */
  openPause() {
    if (this.released || this._releasePause || this._popResume || this.ctx.game.phase !== 'play') return;
    this._releasePause = this.ctx.game.pause('menu');
    this._popMenu = this.ctx.input.push('menu');
    this._pauseMenu.select(0);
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
    this.ctx.game.focusCanvas();
    if (relock && this.ctx.input.device === 'kbm') this.ctx.input.requestLock();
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
    if (!this._popResume) return;
    this._resume.style.display = 'none';
    this._popResume();
    this._popResume = null;
    const { game, input } = this.ctx;
    game.resumeInterrupted();
    if (this._inGame() && input.device === 'kbm') input.requestLock();
  }

  _toggleLanguage() {
    const { i18n, config } = this.ctx;
    i18n.setLanguage(i18n.lang === 'pt' ? 'en' : 'pt');
    config.set('core.language', i18n.lang);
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
    this._resumeText.textContent = t(input.device === 'touch' ? 'core.shell.tapResume' : 'core.shell.clickResume');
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

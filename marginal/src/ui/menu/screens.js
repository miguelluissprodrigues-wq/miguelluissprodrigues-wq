/**
 * The screens over the game: title menu, pause menu with its pages, "click to resume", and the line that says that something is being worked on.
 *
 * One object for the life of the page, not of the system: a change of quality across Low and a lost graphics context build every system again
 * while the menu stands open. The new `ui` takes it over with `attach`. It holds its input contexts and its pause itself.
 *
 * Play and Resume ask for the pointer and for sound, which browsers allow inside an event of theirs only: clicks are, keys arrive through `input:key`.
 */
import { lockup } from '../brand/index.js';
import { arrow, MARKERS } from '../chart/markers.js';
import { ChartView } from '../chart/view.js';
import { button, el, texter } from '../dom.js';
import { ICONS } from '../icons.js';
import { CREDIT, createPages } from './pages.js';
import { Entries, Rows } from './views.js';

const FRESH = 'core.newGame';                      // as core's shell: stored while the page loads again for a new game
/** Pages of `shell.page` that are about playing, not about settings. */
const IN_MENU = new Set(['freedrive', 'player']);
const ORBIT = { radius: 12, height: 6, speed: (4 * Math.PI) / 180 };
/** Below this height of the view the menu stands in two columns. */
const LOW_VIEW = 460;

export class Screens {
  /** @param {object} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    this.t = (key, vars) => this.ctx.t(key, vars);
    /** Pages and entries that other systems add: `ui.addPage`, `ui.addEntry`. */
    this.added = new Map();
    this.root = el('div', '', ctx.uiRoot);
    this.root.id = 'menu';
    this.pages = createPages(this);
    this._veil = el('div', 'veil', this.root);
    this._panel = el('div', 'panel', this._veil);
    this._name = el('div', 'name', this._panel);
    this._name.innerHTML = lockup({ id: 'lockup-ui' });
    this._bar = button('bar', this._panel, () => { this.sound('ui.back'); this.back(); });
    this._bar.dataset.id = 'back';
    this._scroll = el('div', 'scroll', this._panel);
    this._credit = el('p', 'credit', this._panel);
    this._credit.textContent = CREDIT;
    this._resume = button('resume', this.root, () => this.resumeInterrupted());
    this._resumeText = texter(el('span', '', this._resume));
    this._busy = el('div', 'busy', this.root);
    this._busyFor = null;
    this.stack = [];                                // open pages, the menu itself not counted
    this.view = null;
    this._main = 0;                                 // entry of the menu that was chosen last
    this._release = null;                           // the pause while the menu is open
    this._pop = null;
    this._popTitle = null;
    this._popResume = null;
    this._title = null;                             // Entries of the title
    this._sheet = null;                             // Entries of a page of the title
    /** The settings stand over the title. */
    this.title = false;
    this.stale = false;
    this._orbit = null;
    this._status = null;
  }

  // --- life ------------------------------------------------------------------------------

  /** A new instance of the system, with its own view of the events. */
  attach(ctx) {
    this.ctx = ctx;
    const { events } = ctx;
    events.on('input:key', ({ code }) => this._key(code));
    events.on('input:lock', ({ locked, expected }) => { if (!locked && !expected && this.inGame()) this.openPause(); });
    events.on('core:interrupted', () => this.interrupted());
    events.on('core:play', () => { this._title = null; });
    events.on('input:device', () => this.relabel());
    events.on('i18n:change', () => this.relabel());
    for (const type of ['config:change', 'quality:change', 'radio:station', 'radio:track']) events.on(type, () => this.refresh());
    events.on('game:ready', () => {
      this._rebuilt();
      // Core says "title" right after this event, in the same turn.
      queueMicrotask(() => { if (this.ctx.game.phase === 'title') this.showTitle(); });
    });
    this.relabel();
  }

  /** The system goes, perhaps to be built again. @returns {boolean} true: nothing is open, throw it away */
  detach() {
    this.stale = true;
    if (this.view) this.view.el.style.pointerEvents = 'none';
    return !this._release && !this._popResume && !this._title;
  }

  dispose() {
    this._endOrbit();
    this.root.remove();
  }

  /** All systems are up, new ones perhaps: the open page asks for its rows again. */
  _rebuilt() {
    this.stale = false;
    if (!this._release) return;
    const foreign = this.foreign();
    const at = this.stack.findIndex((p) => p.foreign);
    if (at >= 0) {                                   // pages of a system are its own: the new one's instead
      const now = foreign.get(this.stack[at].id);
      this.stack.length = at;
      if (now) this.stack.push(now);
    }
    this.rebuild();
  }

  // --- what others see ----------------------------------------------------------------------

  sound(name) { this.ctx.systems.audio?.play?.(name); }

  /** Play, on foot or at the wheel, no screen over it. */
  inGame() {
    const { game, input } = this.ctx;
    return game.phase === 'play' && (input.context === 'foot' || input.context === 'vehicle');
  }

  get open() { return Boolean(this._release); }

  /**
   * Pages that systems registered with core's `shell.page`, and with `ui.addPage`: id → `{ id, title, rows, foreign, place }`. `place`: `'menu'`, `'settings'`,
   * or null for the one that has a page of ours instead (`radio`).
   */
  foreign() {
    const { shell } = this.ctx.game;
    const out = new Map();
    for (const [id, p] of (shell.pages ? shell.pages() : shell._pages) || []) if (!id.startsWith('core.')) out.set(id, { id, title: p.title, rows: p.rows, foreign: true, place: id === 'radio' || p.under ? null : IN_MENU.has(id) ? 'menu' : 'settings' });
    for (const [id, p] of this.added) if (p.rows) out.set(id, { place: 'menu', ...p, foreign: true });
    return out;
  }

  // --- the title ----------------------------------------------------------------------------

  /** Loading is over, or the player came back: offer Play. */
  showTitle() {
    const { ctx } = this;
    const { game, storage, input } = ctx;
    const card = document.getElementById('card');
    if (this._title || !card) return;
    this._popTitle ||= input.push('menu');
    const saved = Boolean(game.loadSave()) || (this._away && !game.roaming) || Boolean(window.claude?.hot?.data?.systems);
    const { save, freedrive, missions } = ctx.systems;
    // The small world of the tests has no places for the story.
    const story = Boolean(missions?.log?.().some((m) => m.state !== 'later')) && !(game.roaming && !this._away);       // `?roam=1`: free roam from the start
    const started = !saved && Boolean(storage.get(FRESH));
    storage.remove(FRESH);
    const narrow = () => {
      const { w, h } = input.view;
      return h < LOW_VIEW ? { columns: 5, flow: 'row' } : w < h ? { columns: 2, flow: 'row' } : { columns: 1 };
    };
    this._title = new Entries(document.getElementById('card-menu'), this, [
      { id: saved ? 'continue' : 'play', key: saved ? 'core.shell.continue' : story ? 'core.title.newGame' : 'core.shell.play', run: () => this._begins(saved) },
      ...(saved ? [{ id: 'newGame', key: 'core.title.newGame', run: () => this._openSheet('newGame') }] : []),
      ...(save?.slots[1] ? [{ id: 'load', key: 'save.load', run: () => { void this._story(() => save.load('1')); } }] : []),
      ...(story && freedrive?.roam ? [{ id: 'roam', key: 'freedrive.title', run: () => this._roam() }] : []),
      { id: 'settings', key: 'core.title.settings', run: () => this._titleSettings() },
      { id: 'credits', key: 'core.title.credits', run: () => this._openSheet('credits') },
      { id: 'language', key: 'core.shell.language', run: () => this.language(ctx.i18n.lang === 'pt' ? 'en' : 'pt') },
    ], { layout: narrow });
    card.classList.add('ready');
    document.getElementById('card-percent').textContent = '';
    this._status = !storage.available ? 'core.shell.session' : started ? 'core.title.newReady' : null;
    const status = document.getElementById('card-status');
    status.style.whiteSpace = 'normal';
    status.textContent = this._status ? this.t(this._status) : '';
  }

  /** The first entry. After free roam the story is not in the game any more: from its save, or from the beginning. */
  _begins(saved) {
    const { save } = this.ctx.systems;
    if (!this.ctx.game.roaming || !this._away || !save) { this.play(); return; }
    void this._story(() => (saved ? save.load('auto') : save.newGame()));
  }

  /** Out of free roam: `open` puts the story into the game and plays it. */
  async _story(open) {
    const { game } = this.ctx; const { roaming } = game;
    if (this._opens) return;
    this._opens = true;
    game.roaming = false;
    try { if (!await open()) game.roaming = roaming; } finally { this._opens = false; }
  }

  /** The town as a sandbox; when he comes from it, on where he was. */
  async _roam() {
    const { game, systems } = this.ctx;
    if (!(game.roaming && this._away)) {
      if (this._opens) return;
      this._opens = true;
      const release = this.busy('core.menu.working');
      try { if (!await systems.freedrive.roam()) return; } finally { this._opens = false; release(); }
    }
    this.play();
  }

  play() {
    if (!this._title) return;
    const { game } = this.ctx;
    this._title.el.style.pointerEvents = 'none';
    this._title = null;
    this._popTitle?.();
    this._popTitle = null;
    game.play();
    game.hideCard();
    this._away?.();                                 // back from "quit to title": the game goes on
    this._away = null;
  }

  _openSheet(kind) {
    const { title } = this.ctx.game.shell;
    const back = { id: 'back', key: 'core.title.back', run: () => this._closeSheet() };
    this._sheet = new Entries(title.openPage(kind), this, kind === 'newGame' ? [back, { id: 'newYes', key: 'core.title.newYes', run: () => this._newGame() }] : [back], { layout: () => ({ columns: this.ctx.input.view.h < LOW_VIEW ? 2 : 1, flow: 'row' }) });
  }

  _closeSheet() {
    this._sheet = null;
    this.ctx.game.shell.title.closePage();
  }

  /** Every system starts from nothing only at boot: forget the save and load the page again. */
  _newGame() {
    const { save } = this.ctx.systems;
    if (save) { this._closeSheet(); void this._story(() => save.newGame()); return; }
    this.ctx.storage.remove('save.auto');
    this.ctx.storage.set(FRESH, true);
    window.location.reload();
  }

  _titleSettings() {
    if (this._release) return;
    this.title = true;
    this._release = () => {};
    document.getElementById('app').dataset.overTitle = '';
    this._begin();
    this.show(this.pages.settings());
  }

  // --- the pause menu ------------------------------------------------------------------------

  /** @param {string} [page] a page of `pages`, or of a system, to open at once */
  openPause(page) {
    const { game, input } = this.ctx;
    if (this._release || this._popResume || game.phase !== 'play') return;
    this._release = game.pause('menu');
    this._begin();
    input.releaseLock();
    this.show(null);
    const direct = page && (this.pages[page]?.() || this.foreign().get(page));
    if (direct) { this.show(direct); this._direct = true; }
  }

  _begin() {
    this._pop = this.ctx.input.push('menu');
    this.stack = [];
    this._main = 0;
    this._direct = false;
    this._veil.classList.add('on');
  }

  /** Close the menu and take the pointer back. */
  leave() {
    if (!this._release) return;
    const { game, input } = this.ctx;
    document.querySelector('.device-report button')?.click();
    this._veil.classList.remove('on');
    this._clear();
    this.stack = [];
    this._endOrbit();
    this._pop();
    this._pop = null;
    this._release();
    this._release = null;
    if (this.title) {
      this.title = false;
      delete document.getElementById('app').dataset.overTitle;
      return;
    }
    game.focusCanvas();
    if (input.device === 'kbm' && input.context === input.base) input.requestLock();       // not over a paper that asks
  }

  /** Back to the title: the game is saved and rests behind the poster. */
  quit() {
    const { game } = this.ctx;
    if (!this._release || this.title) return;
    if (!this.ctx.systems.save) game.autosave();
    this.ctx.events.emit('ui:quit', {});
    this._away = this._release;
    this._release = () => {};
    this.title = true;                              // no pointer lock on the way out
    this.leave();
    game.phase = 'title';
    game.showCard();
    game.shell.title?.start();
    this.showTitle();
  }

  get page() { return this.stack[this.stack.length - 1] || null; }

  /** One level deeper. */
  show(page) {
    if (this.stack.length && this.view) this.stack[this.stack.length - 1].index = this.view.index;
    else if (this.view) this._main = this.view.index;
    if (page) this.stack.push(page);
    this._draw();
  }

  /** As the rows know it. */
  openPage(page) { this.show(page); }

  /** One level up; from the menu to the game. */
  back() {
    const report = document.querySelector('.device-report button');
    if (report) { report.click(); return; }
    if (!this.stack.length || (this.stack.length === 1 && (this.title || this._direct))) { this.leave(); return; }
    this.stack.pop();
    this._draw();
  }

  /** The rows of the open page may be others now. */
  rebuild() {
    if (!this._release) return;
    const { scrollTop } = this._scroll;
    if (this.page && this.view) this.page.index = this.view.index;
    else if (this.view) this._main = this.view.index;
    this._draw();
    this._scroll.scrollTop = scrollTop;
  }

  refresh() { if (this._release && !this.stale && this.view instanceof Rows) this.view.refresh(); }

  _clear() {
    this.view?.el.remove();
    this.view = null;
    this._chart = null;
  }

  _draw() {
    this._clear();
    const { page } = this;
    this._panel.classList.toggle('wide', Boolean(page));
    this._panel.classList.toggle('full', Boolean(page?.wide));
    this._name.hidden = Boolean(page);
    this._credit.hidden = Boolean(page);
    this._bar.hidden = !page;
    this._scroll.scrollTop = 0;
    if (page) {
      this._bar.textContent = this.t(page.title);
      this._bar.setAttribute('aria-label', this.t('core.menu.back') + ': ' + this.t(page.title));
      const host = { t: this.t, sound: (n) => this.sound(n), open: (p) => this.show(p), leave: () => this.leave(), back: () => this.back(), page: (id) => this.foreign().get(id) || this.pages[id]?.() };
      this.view = new Rows(this._scroll, host, page.rows(), { index: page.index || 0, page, scroller: this._scroll });
      return;
    }
    this.view = new Entries(this._scroll, this, this.entries(), { layout: () => ({ columns: this.ctx.input.view.h - this.ctx.input.view.deck < LOW_VIEW ? 2 : 1 }), index: this._main, className: 'core-menu entries' });
    this.view.el.style.setProperty('--lines', String(Math.ceil(this.view.items.length / 2)));
  }

  /** The entries of the pause menu, in their order. */
  entries() {
    const { systems, game } = this.ctx;
    const go = (name, key = 'ui.menu.' + name) => ({ id: name, key, run: () => this.show(this.pages[name]()) });
    const list = [
      { id: 'resume', key: 'core.shell.resume', run: () => this.leave() },
      systems.map?.open ? { id: 'map', key: 'ui.menu.map', run: () => { this.leave(); systems.map.open(); } } : go('map'),
      ...[...this.added.values()].filter((e) => e.run && (!e.when || e.when())).map((e) => ({ id: e.id, key: e.title, run: () => { if (e.close !== false) this.leave(); e.run(); } })),
      ...(systems.radio ? [go('music')] : []),
      ...[...this.foreign().values()].filter((p) => p.place === 'menu').map((p) => ({ id: p.id, key: p.title, run: () => this.show(p) })),
      go('settings'),
      { ...go('handling', 'core.menu.controls'), id: 'controls' },
      go('credits'),
    ];
    // The harness has no title to go back to.
    if (game.shell.card) list.push(go('quit'));
    return list;
  }

  // --- interruptions -----------------------------------------------------------------------

  interrupted() {
    if (this._popResume) return;
    this._popResume = this.ctx.input.push('dialog');
    this._resume.classList.add('on');
    this._relabelResume();
  }

  resumeInterrupted() {
    const { game, input } = this.ctx;
    if (!this._popResume || this._restoring()) return;
    this._resume.classList.remove('on');
    this._popResume();
    this._popResume = null;
    game.shell._continue = false;
    game.resumeInterrupted();
    if (this.inGame() && input.device === 'kbm' && input.context === input.base) input.requestLock();
  }

  /** Core rebuilds the picture after a lost context: nothing to tap yet. */
  _restoring() { return Boolean(this.ctx.game.shell._restoring) || this.stale; }

  _relabelResume() {
    if (!this._popResume) return;
    const { shell } = this.ctx.game;
    const waits = this._restoring();
    this._resumeText(this.t('core.shell.' + (waits ? 'restoring' : (this.ctx.input.device === 'touch' ? 'tap' : 'click') + (shell._continue ? 'Continue' : 'Resume'))));
    this._resume.disabled = waits;
  }

  // --- settings -------------------------------------------------------------------------------

  /** Say that something is being worked on. @returns {() => void} release */
  busy(key) {
    const token = {};
    this._busyFor = token;
    this._busy.textContent = this.t(key);
    this._busy.classList.add('on');
    return () => { if (this._busyFor === token) this._busy.classList.remove('on'); };
  }

  quality(tier) {
    const { game, debug } = this.ctx;
    if (tier === 'auto') { game.autoQuality(); return; }
    const release = this.busy('core.menu.working');
    game.setQuality(tier).catch((error) => debug.error('ui', error, 'quality')).finally(() => { release(); this.refresh(); });
  }

  language(lang) {
    this.ctx.i18n.setLanguage(lang);
    this.ctx.config.set('core.language', lang);
  }

  relabel() {
    const { i18n } = this.ctx;
    document.documentElement.lang = i18n.lang === 'pt' ? 'pt-PT' : 'en';
    this._title?.relabel();
    this._sheet?.relabel();
    if (this._title && this._status) document.getElementById('card-status').textContent = this.t(this._status);
    if (!this.stale) this.view?.relabel();
    if (this.page) this._bar.textContent = this.t(this.page.title);
    this._relabelResume();
  }

  // --- input ------------------------------------------------------------------------------------

  _key(code) {
    const { input } = this.ctx;
    let used = false;
    this.drive((action) => {
      const yes = input.does(code, action);
      used ||= yes;
      return yes;
    });
    if (used) input.consume(code);
  }

  /** Give the open screen its actions. */
  drive(acts) {
    if (this.ctx.systems.save?.asking) return;       // its question stands over the title
    if (this._popResume) {
      if (acts('confirm') || acts('back') || acts('pause')) this.resumeInterrupted();
    } else if (this._release) {
      if (acts('pause')) this.leave();
      else if (acts('back') || (this._direct && this.stack.length === 1 && this.page.id === 'map' && acts('map'))) { this.sound('ui.back'); this.back(); }
      else if (!this.stale) this.view?.drive(acts);
    } else if (this._sheet) {
      if (acts('back')) { this.sound('ui.back'); this._closeSheet(); } else this._sheet.drive(acts);
    } else if (this._title) this._title.drive(acts);
  }

  /** Every frame, paused or not. */
  frame(rdt) {
    const { input, systems } = this.ctx;
    if (this.inGame()) {
      if (input.pressed('pause')) this.openPause();
      else if (input.pressed('map') && !systems.map) this.openPause('map');
    } else if (input.context === 'menu' || input.context === 'dialog') this.drive((action) => input.pressed(action));
    if (this._popResume) this._relabelResume();
    if (this._release && !this.title) this._turn(rdt);
  }

  // --- the view behind the menu ------------------------------------------------------------------

  /** The camera goes slowly round the player. */
  _turn(rdt) {
    const { game, camera, systems, gfx, world, canvas, config, flags } = this.ctx;
    if (game.isPausedFor('loading') || !systems.player || (game.cameraOwner !== 'player' && !this._orbit)) return;
    const s = game.subject();
    const y = s.y ?? world.heightAt(s.x, s.z);
    if (!this._orbit) {
      const p = camera.position;
      this._orbit = { owner: game.cameraOwner, position: p.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov, a: Math.atan2(p.x - s.x, s.z - p.z), d: ORBIT.radius };
      game.setCameraOwner('ui');
      if (config.quality !== 'low' && !flags.mobile) canvas.style.filter = 'blur(6px)';
    }
    const o = this._orbit;
    o.a += ORBIT.speed * rdt;
    const [dx, dy, dz] = [Math.sin(o.a) * ORBIT.radius, ORBIT.height - 1.4, -Math.cos(o.a) * ORBIT.radius];
    const far = Math.hypot(dx, dy, dz);
    const hit = systems.physics?.raycast({ x: s.x, y: y + 1.4, z: s.z }, { x: dx / far, y: dy / far, z: dz / far }, far, systems.physics.GROUPS ? systems.physics.GROUPS.TERRAIN | systems.physics.GROUPS.STATIC : undefined, { exclude: systems.player.vehicle?.body ?? systems.player.body ?? undefined });
    const want = hit ? Math.max(hit.distance - 0.5, 2.2) / far : 1;
    o.k = o.k === undefined ? want : want < o.k ? want : Math.min(want, o.k + rdt * 0.4);
    camera.position.set(s.x + dx * o.k, Math.max(y + 1.4 + dy * o.k, world.heightAt(s.x + dx * o.k, s.z + dz * o.k) + 0.6), s.z + dz * o.k);
    // The menu covers the left: the player stands right of the middle.
    const aside = gfx.width > gfx.height ? 0.3 * ORBIT.radius * o.k : 0;
    camera.lookAt(s.x + Math.cos(o.a) * aside, y + 1.1, s.z + Math.sin(o.a) * aside);
    camera.fov = gfx.fovFor ? gfx.fovFor(46) : 46;
  }

  _endOrbit() {
    const o = this._orbit;
    if (!o) return;
    this._orbit = null;
    const { game, camera, canvas } = this.ctx;
    canvas.style.filter = '';
    camera.position.copy(o.position);
    camera.quaternion.copy(o.quaternion);
    camera.fov = o.fov;
    if (game.cameraOwner === 'ui') game.setCameraOwner(o.owner);
  }

  // --- figures --------------------------------------------------------------------------------------

  /** What the radio plays, on the page of the stations. */
  nowPlaying(box) {
    box.innerHTML = ICONS.note;
    const words = el('div', '', box);
    const name = texter(el('b', '', words));
    const track = texter(el('span', '', words));
    return () => {
      const { radio } = this.ctx.systems;
      if (!radio) return;
      const c = radio.current?.();
      const station = radio.stations().find((s) => s.id === radio.station);
      name(station ? station.name : this.t('ui.radio.off'));
      track(c ? `${c.artist} — ${c.title}` : this.t(station ? 'ui.radio.pick' : 'ui.radio.none'));
    };
  }

  /** The surroundings as a chart, until the system `map` has the full one. */
  chartPage(box) {
    const { chart } = this;
    const { ctx } = this;
    const at = ctx.game.subject();
    const canvas = el('canvas', '', box);
    const foot = el('p', '', box);
    const picture = document.createElement('canvas');
    const token = {};
    this._chart = token;
    const scale = 5;                                   // metres per design px
    const paint = async () => {
      const w = Math.max(canvas.clientWidth, 40); const h = Math.max(canvas.clientHeight, 40);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = picture.width = Math.round(w * ratio);
      canvas.height = picture.height = Math.round(h * ratio);
      const px = ctx.input.view.layout === 'tall' ? w / 720 : (w / 1280) * 1.1;       // CSS px of a design px
      const halfX = ((w / px) * scale) / 2; const halfZ = ((h / px) * scale) / 2;
      const draw = () => {
        const g = canvas.getContext('2d');
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(picture, 0, 0);
        const v = new ChartView(Infinity).set(at.x, at.z, scale);
        const k = ratio * px * 1.35;
        const put = (x, z) => { const [mx, my] = v.toMap(x, z); g.setTransform(k, 0, 0, k, canvas.width / 2 + mx * px * ratio, canvas.height / 2 + my * px * ratio); };
        for (const m of chart.markers()) { put(m.x, m.z); (MARKERS[m.kind] || MARKERS.activity)(g); }
        put(at.x, at.z);
        arrow(g, at.heading || 0);
      };
      await chart.painter.load().catch(() => null);
      await ctx.scheduler.add(() => chart.painter.paint(picture.getContext('2d', { alpha: false }), { x: at.x, z: at.z, halfX, halfZ, scale, tiles: ctx.stream.active.values() }), { priority: 2, label: 'ui.page' }).catch(() => {});
      if (this._chart === token) { draw(); box.dataset.ready = ''; }
    };
    paint();
    return () => { foot.textContent = [ctx.world.zoneAt(at.x, at.z), ctx.world.streetAt(at.x, at.z)].filter(Boolean).join(' · '); };
  }
}

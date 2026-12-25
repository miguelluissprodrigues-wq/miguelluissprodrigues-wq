/**
 * The interface (DESIGN 6, id `ui`; GAME_DESIGN 7): heads-up display, tile map, title and pause menus, postcards and slips. DOM, SVG and 2D canvases in
 * `ctx.uiRoot`; no WebGL. Runs in `frame`, so also while paused.
 *
 * It reads what exists (`player`, `ctx.time`, `ctx.camera`, `economy.money`, `radio`) and takes the rest through setters: docs/systems/ui.md.
 * Events consumed: `player:prompt zone street enterVehicle exitVehicle spawn`, `heat:change`, `money:change`, `radio:station`, `radio:track`, `ui:notify`,
 * `game:ready pause resume teleport`, `tile:enter exit`, `gfx:resize`, `input:*`, `config:change`, `i18n:change`, `core:play`, `core:interrupted`. Emitted: `ui:quit`.
 */
import { MARKERS } from './chart/markers.js';
import { Painter } from './chart/painter.js';
import { TileMap } from './chart/tilemap.js';
import { SIDE } from './chart/view.js';
import { button, el, styler, texter, toggler } from './dom.js';
import { clock, money } from './format.js';
import { Cluster } from './hud/cluster.js';
import { Papers } from './hud/papers.js';
import { HeatRow, Tape } from './hud/tape.js';
import { Arms, Vitals, isArmed } from './hud/vitals.js';
import { Notes, Objective, Station, Talk, say } from './hud/words.js';
import { ICONS } from './icons.js';
import { arrange } from './layout.js';
import { Screens } from './menu/screens.js';
import { STRINGS } from './strings.js';
import { CSS } from './style.js';

/** The menus outlive a change of tier across Low and a lost context; see `menu/screens.js`. */
let kept = null;

/** What `arrange` sets: on `#ui` for the controls of core, else on the display. */
const VARS = ['--touch-map-right', '--touch-pause-right', '--tape-shift', '--chart-k', '--south-x', '--south-w', '--south-b', '--radio-left', '--radio-top', '--radio-w', '--notes-left', '--notes-top', '--notes-w'];

/** Markers that also stand on the heading tape. */
const ON_TAPE = ['mission', 'waypoint', 'home'];
const COUNT = 0.6;                                  // s in which money runs to its new sum

/** The frame of the tile map: cobalt with a white line and a quarter circle in each corner. */
const FRAME = (() => {
  const corner = (x, y, a) => `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M2 2h20a20 20 0 01-20 20z" fill="#1F4E8C"/><path d="M8 19.500A17.500 17.500 0 0019.500 8" fill="none" stroke="#fff" stroke-width="1.300"/><path d="M8 13.500A9.500 9.500 0 0013.500 8" fill="none" stroke="#8FB3E8" stroke-width="1.300"/><path d="M3 3h4.500v4.500H3z" fill="#fff"/></g>`;
  return `<svg class="frame" viewBox="0 0 216 216" aria-hidden="true"><path d="M7 7h202v202H7z" fill="none" stroke="#fff" stroke-width="1.400"/>${corner(0, 0, 0)}${corner(216, 0, 90)}${corner(216, 216, 180)}${corner(0, 216, 270)}</svg>`;
})();

/** Where the north mark stands on the frame, design px from its corner, for a map with bearing `up` on top. */
export function needleAt(up) {
  const [x, y] = [-Math.sin(up), -Math.cos(up)];
  const k = 104 / Math.max(Math.abs(x), Math.abs(y));
  return [108 + x * k, 108 + y * k];
}

export default function create(ctx) {
  const { events, i18n, input, config, time, uiRoot } = ctx;
  let hud; let style; let screens; let painter; let map; let paper;
  let tape; let heatRow; let objective; let vitals; let arms; let cluster; let talk; let notes; let station;
  let north; let west; let east; let corner; let south; let radioKey; let state; let watcher = null;
  let mode = ''; let laid = ''; let writers = {}; let dirty = true; let radioTold = null;
  /** The display was off in the last frame: what closed a menu does not answer a paper, too. */
  let unseen = true;
  let armed = false; const app = document.getElementById('app');     // fire and weapon at the wheel are on the screen: a class of `combat`
  let using = false;                                // the button for `interact` is on the screen
  let started = false; let steady = 0; let last = '';

  const markers = new Map();
  let onTape = []; let drawn = []; let stamp = 0;
  /** What others told: `null` = nobody did, so what exists is read. */
  const fed = { heat: { level: 0, seen: true, progress: 1 }, police: [], zone: null, weapon: undefined, owned: [], vitals: null, money: null, prompt: undefined, station: null };
  const purse = { shown: null, from: 0, to: 0, at: COUNT, flash: 0 };
  const names = { zone: null, street: null };

  const sound = (name) => ctx.systems.audio?.play?.(name);
  const playerOf = () => ctx.systems.player;
  const vehicleOf = () => { const p = playerOf(); const v = p ? p.vehicle : ctx.systems.freedrive?.car; return v?.alive ? v : null; };
  /** The device's word for an action; '' where a finger does it. */
  const glyph = (action, context) => (input.device === 'touch' ? '' : context && input.glyphs ? input.glyphs(action, input.device, context) : input.glyph(action));

  // --- building ---------------------------------------------------------------------------

  function build() {
    style = el('style', '', document.head);
    style.dataset.ui = '';
    style.textContent = CSS;
    hud = el('div', '', uiRoot);
    hud.id = 'hud';
    north = el('div', 'north-row dimmable', hud);
    tape = new Tape(north, i18n);
    heatRow = new HeatRow(north);
    west = el('div', 'west dimmable', hud);
    objective = new Objective(west, i18n);
    corner = el('div', 'corner dimmable', hud);
    state = el('div', 'state', corner);
    vitals = new Vitals(state);
    arms = new Arms(state);
    buildEast();
    cluster = new Cluster(hud);
    cluster.el.classList.add('dimmable');
    notes = new Notes(east, i18n);
    station = new Station(hud, i18n, (by) => { sound('ui.move'); const r = ctx.systems.radio; if (by > 0) r?.next(); else r?.prev(); station.open(5); });
    south = el('div', 'south', hud);
    talk = new Talk(south, i18n, (action) => input.tap('Touch:' + action));
    radioKey = button('radio-key', hud, () => { sound('ui.confirm'); station.open(5); });
    radioKey.tabIndex = -1;
    radioKey.innerHTML = ICONS.note;
    paper = new Papers(hud, ctx, { glyph: (a) => glyph(a, 'dialog'), sound });
    writers = {
      off: toggler(hud, 'off'), dim: toggler(hud, 'dim'), signing: toggler(hud, 'signing'), ride: toggler(cluster.el, 'on'), key: toggler(radioKey, 'on'), riding: toggler(south, 'riding'),
    };
    writers.off(true);                               // behind the title until somebody plays, before the first frame, too
  }

  function buildEast() {
    east = el('div', 'east dimmable', hud);
    const box = el('div', 'chart', east);
    box.dataset.hud = 'chart';
    box.setAttribute('role', 'img');
    map = new TileMap({ root: box, painter, run: (gen) => ctx.scheduler.add(gen, { priority: 1, label: 'ui.chart' }), tiles: () => ctx.stream.active.values() });
    box.insertAdjacentHTML('beforeend', FRAME);
    const needle = el('span', 'needle', box);
    needle.innerHTML = '<svg viewBox="0 0 12 11" aria-hidden="true"><path d="M6 .8l5.200 9.400H.8z" fill="#fff" stroke="#1F4E8C" stroke-width="1.200"/></svg>';
    // On a touch screen the map button lies beside it; a tap on the map itself does the same.
    box.addEventListener('click', () => { if (input.device === 'touch') input.tap('Touch:map'); });
    const plate = (cls, id) => {
      const p = el('div', cls, east);
      p.dataset.hud = id;
      return { p, span: el('span', '', p), text: '', timer: 0 };
    };
    const zone = plate('plate-zone', 'zone'); const street = plate('plate-street', 'street');
    const row = el('div', 'purse', east);
    row.dataset.hud = 'purse';
    const hour = el('b', 'clock', row); const date = el('i', 'date', row); const sum = el('b', 'money', row);
    const small = el('i', 'date', box);              // on a phone the row has no room for it: it stands at the foot of the map
    east.parts = { box, needle: styler(needle, 'transform'), zone, street, none: toggler(street.p, 'none'), clock: texter(hour), dates: [texter(date), texter(small)], dated: toggler(east, 'dated'), money: texter(sum), long: toggler(row, 'long'), sum };
  }

  /** A long name of a district: two lines upright; on its side, where there is no room below, the letters stand closer. */
  function fit({ p, span }) {
    span.classList.remove('tight'); span.style.transform = '';
    if (mode === 'tall' || span.scrollWidth <= span.clientWidth + 1) return;
    span.classList.add('tight');
    const pad = parseFloat(getComputedStyle(p).paddingLeft) || 0;
    span.style.transform = `scaleX(${Math.max(0.68, Math.min(1, (p.clientWidth - 2 * pad) / span.scrollWidth)).toFixed(3)})`;
  }

  /** A plate cross-fades to its new words. */
  function write(plate, text) {
    if (plate.text === text) return;
    const first = !plate.text;
    plate.text = text;
    if (first || !text) { if (text) { plate.span.textContent = text; if (plate === east.parts.zone) fit(plate); } return; }
    plate.p.classList.add('swap');
    plate.timer = 0.2;
  }

  // --- layout -----------------------------------------------------------------------------

  /** Put the blocks where the view, the device and the seat want them. */
  function lay() {
    dirty = false;
    const { view } = input;
    const w = uiRoot.clientWidth; const h = uiRoot.clientHeight;
    if (!w || !h) { dirty = true; return; }
    const touch = input.device === 'touch';
    const context = input.base;
    const off = ['map', 'interact', 'enterExit'].filter((a) => (input.offered && !input.offered(a)) || (a === 'interact' && !using));       // core shows it only while prompted
    const inset = view ? { ...view.inset, bottom: view.deck > 0 ? 0 : view.inset.bottom } : { top: 0, right: 0, bottom: 0, left: 0 };
    const o = {
      w, h, inset, touch, context, scheme: config.get('touch.scheme') === 'stick' ? 'stick' : 'buttons', size: [0.86, 1, 1.16][config.get('touch.size', 1)] || 1,
      left: config.get('touch.left', false) === true, off, deck: view?.deck ?? 0, bottom: view?.inset.bottom ?? 0, armed,
    };
    const key = JSON.stringify(o) + (window.devicePixelRatio || 1);
    if (key === laid) return;
    laid = key;
    const a = arrange(o);
    if (a.mode !== mode) {
      mode = a.mode;
      hud.dataset.mode = mode;
      const phone = mode !== 'desk';
      (phone ? west : corner).append(state);
      (mode === 'tall' ? west : north).append(heatRow.el);
      if (mode === 'wide') hud.insertBefore(notes.el, south); else (phone ? west : east).append(notes.el);
    }
    uiRoot.dataset.ride = context;
    for (const name of VARS) {
      const target = name.startsWith('--touch') ? uiRoot : hud;
      if (a.vars[name]) target.style.setProperty(name, a.vars[name]); else target.style.removeProperty(name);
    }
    if (a.cluster) {
      hud.style.setProperty('--cluster-right', a.cluster.right.toFixed(1) + 'px');
      hud.style.setProperty('--cluster-bottom', a.cluster.bottom.toFixed(1) + 'px');
      hud.style.setProperty('--cluster-k', a.cluster.k.toFixed(3));
    }
    notes.room = a.notes;
    talk.relabel();                                 // another width: other pages
    map.resize(a.em * a.chart);
    if (east.parts.zone.text) fit(east.parts.zone);
  }

  // --- markers -----------------------------------------------------------------------------

  function sortMarkers() {
    stamp++;
    drawn = [...markers.values()].sort((a, b) => ON_TAPE.indexOf(b.kind) - ON_TAPE.indexOf(a.kind));
    const rank = (m) => (m.active ? -1 : ON_TAPE.indexOf(m.kind));
    onTape = drawn.filter((m) => ON_TAPE.includes(m.kind) && m.tape !== false).sort((a, b) => rank(a) - rank(b));
  }

  const system = {
    id: 'ui',

    // --- what others tell -------------------------------------------------------------------

    /** The objective card. `{ title, text, vars?, timer?, meter?: { label, value } }` or null. Calling it often is cheap when only `timer` and `meter.value` change. */
    setObjective(o) {
      const now = objective.now;
      if (o && now && o.title === now.title && o.text === now.text && o.vars === now.vars && (o.timer === undefined) === (now.timer === undefined) && o.meter?.label === now.meter?.label) {
        now.timer = o.timer;
        if (o.meter) now.meter.value = o.meter.value;
        return;
      }
      objective.set(o ? { ...o, meter: o.meter && { ...o.meter } } : null);
    },
    /** `{ level 0…5, seen, progress 1…0 }`, each optional; `seen: false`: they search. */
    setHeat(o) {
      Object.assign(fed.heat, o);
      fed.heat.level = Math.min(Math.max(Math.round(fed.heat.level) || 0, 0), 5);
      heatRow.set(fed.heat);
    },
    /** Units on the map: `[{ x, z, heading?, sees? }]`. */
    setPolice(units) { if (units?.length || fed.police.length) stamp++; fed.police = [...(units || [])]; },
    /** `{ x, z, r }` in metres, or null. Shown while they search. */
    setSearchZone(zone) { if (zone || fed.zone) stamp++; fed.zone = zone || null; },
    /** What is in the hand: `{ id, clip?, reserve? }`, null for nothing; undefined: read `player.armed`. The object is read every frame. */
    setWeapon(weapon) { fed.weapon = weapon; },
    /** The owned weapons in their order, `[{ id }]`: shown for 1.5 s when `now` is given. */
    setWeapons(owned, now) { fed.owned = owned || []; if (now) arms.choose(fed.owned, now); },
    /** For whoever keeps health himself: `{ health, armour }`, or null to read the player. */
    setVitals(v) { fed.vitals = v; },
    /** A sum in euros, or null to read `economy.money`. */
    setMoney(sum) { fed.money = sum; },
    /** `{ station, artist?, title? }`; station null: off. Shown for `seconds` in a vehicle. */
    setStation(o, seconds = 3) { fed.station = o; station.set(o || { station: null }); if (seconds) station.open(seconds); },
    /** A prompt of its own instead of the player's: `{ action, key, vars? }`, null for none, undefined: the player's again. */
    setPrompt(p) { fed.prompt = p; ask(); },
    /** A line somebody speaks. @param {string|null} speaker name or key @param {string} text key or words */
    subtitle(speaker, text, seconds = 4, vars) { if (text) talk.say(speaker, text, seconds, vars); else talk.hush(); },
    /** A small postcard; the same as the event `ui:notify`. `{ text, vars?, kind: 'info'|'mission'|'money'|'warning', amount?, seconds? }` */
    notify(note) { notes.add(typeof note === 'string' ? { text: note } : note); },
    /** The postcard of a mission. @returns {Promise<'done'|'retry'|'leave'>} */
    postcard(o) { return paper.post({ ...o, place: o.place ?? names.zone ?? '' }); },
    /** The slip of an arrest or the hospital. @returns {Promise<() => void>} */
    slip(o) { return paper.paper({ ...o, place: o.place ?? names.zone ?? '' }); },
    /** Put, move or (null) remove a marker of the map and the tape: `{ kind, x, z, active?, tape?, distance? }`, kinds `MARKERS`. */
    setMarker(id, m) {
      if (m && !(Number.isFinite(m.x) && Number.isFinite(m.z))) throw new TypeError('ui.setMarker needs x and z');
      if (m && !MARKERS[m.kind]) throw new RangeError('no such marker: ' + m.kind);
      if (m) markers.set(id, { ...m }); else markers.delete(id);
      sortMarkers();
    },
    markers: () => drawn,
    /** The way on the map: x, z pairs in metres, as `roads.routeLine` gives them; null for none. */
    setRoute(line) { map.setRoute(line); },

    // --- menus ---------------------------------------------------------------------------------

    /** A page of settings in the pause menu: `{ title, rows }` as core's `shell.page`; `place`: `'menu'` or `'settings'`. @returns {{ refresh(): void, remove(): void }} */
    addPage(id, { title, rows, place = 'menu' }) {
      const page = { id, title, rows, place };
      screens.added.set(id, page);
      return { refresh: () => screens.refresh(), remove: () => { if (screens.added.get(id) === page) screens.added.delete(id); } };
    },
    /** An entry of the pause menu: `{ title, run, when?, close? }`; the menu closes first unless `close: false`. */
    addEntry(id, { title, run, when, close }) {
      const entry = { id, title, run, when, close };
      screens.added.set(id, entry);
      return { remove: () => { if (screens.added.get(id) === entry) screens.added.delete(id); } };
    },
    openPause(page) { screens.openPause(page); },
    closePause() { screens.leave(); },
    get menuOpen() { return screens.open; },
    /** The painter of charts, for the full map. */
    get painter() { return painter; },
    /** Hide the display (photo mode, scenes); the papers and subtitles go, too. @returns {() => void} show it again */
    hide() { const token = {}; hidden.add(token); return () => hidden.delete(token); },
    stats: () => ({ mode, sheets: map.paintings, canvasMB: Math.round(((map.canvas.width ** 2 + 2 * (map.sheet?.canvas.width || 0) ** 2) * 4) / 1e4) / 100, nodes: hud.getElementsByTagName('*').length }),

    // --- hooks -----------------------------------------------------------------------------------

    async init() {
      i18n.register('ui', STRINGS);
      painter = new Painter(ctx.world);
      build();
      const { shell } = ctx.game;
      shell.release();
      screens = kept || new Screens(ctx);
      kept?.style?.remove();
      kept = null;
      uiRoot.append(screens.root);                  // over the display
      screens.attach(ctx);
      screens.chart = { painter, markers: () => drawn };
      listen(shell);
      commands();
    },

    frame(rdt) {
      const { game } = ctx;
      screens.frame(rdt);
      const inPlay = game.phase === 'play';
      const off = !inPlay || screens.open || hidden.size > 0;
      if (paper.asking && !off && !unseen) paper.drive((action) => input.pressed(action));
      writers.off(off);
      unseen = off;
      if (!inPlay) { if (game.phase === 'title') primed(rdt); return; }
      if (using !== input.prompted('interact')) { using = !using; dirty = true; }
      if (armed !== Boolean(app?.classList.contains('armed-ride'))) { armed = !armed; dirty = true; }       // the buttons of `combat`
      if (dirty) lay();
      if (!started) start();
      const p = playerOf();
      const me = p?.position ?? game.subject();
      const v = vehicleOf();
      const dt = time.paused ? 0 : rdt;
      const heading = lookingAt();

      vitalsFrame(dt, p);
      const weapon = fed.weapon === undefined ? p?.armed : fed.weapon;
      arms.frame(dt, v && !isArmed(fed.weapon) ? null : weapon);
      objective.frame(dt);
      notes.frame(off ? 0 : dt);                    // what nobody can see waits
      talk.frame(dt);
      paper.frame(off ? 0 : rdt);
      writers.dim(paper.open);
      writers.signing(Boolean(paper.slip));
      if (mode !== 'tall') tape.frame(heading, onTape, me);

      const facing = p ? p.heading : game.subject().heading || 0;
      const up = config.get('ui.mapUp', 'north') === 'heading' ? Math.round(heading * 200) / 200 : 0;
      map.frame(rdt, {
        x: me.x, z: me.z, heading: facing, up, driving: Boolean(v), speed: v ? v.state.speed : 0, markers: drawn, units: fed.police,
        zone: fed.heat.level > 0 && !fed.heat.seen ? fed.zone : null, stamp,
      });
      const [nx, ny] = up ? needleAt(up) : [108, 4];
      east.parts.needle(`translate(${(nx / 10).toFixed(2)}em,${(ny / 10).toFixed(2)}em)`);
      plates(rdt);
      purseFrame(dt);

      writers.ride(v);
      if (v) cluster.frame(v);
      writers.riding(v);
      const { radio } = ctx.systems;
      const seated = Boolean(v) && !time.paused;
      station.frame(rdt, seated && !paper.open && (Boolean(radio) || Boolean(fed.station)));
      writers.key(seated && !paper.open && radio && input.device === 'touch' && input.context === 'vehicle' && station.left <= 0);
      if (radio && radioTold !== radio) { radioTold = radio; radio.showPlate?.(false); hear(); }
    },

    dispose() {
      watcher?.disconnect();
      paper?.dispose();
      map?.dispose();
      hud?.remove();
      style?.remove();
      for (const v of ['--touch-map-right', '--touch-pause-right']) uiRoot.style.removeProperty(v);
      delete uiRoot.dataset.ride;
      radioTold?.showPlate?.(true);
      if (!screens) return;
      screens.added.clear();
      if (screens.detach()) screens.dispose();
      else {
        kept = screens;
        document.head.append(style);                // the open menu keeps its looks until the new one comes
        kept.style = style;
      }
    },
  };
  const hidden = new Set();

  // --- reading what exists --------------------------------------------------------------------------

  function start() {
    started = true;
    painter.load().then(() => map.touch(), () => {});
    const p = playerOf();
    if (p?.position) { names.zone ??= ctx.world.zoneAt(p.position.x, p.position.z); names.street ??= ctx.world.streetAt(p.position.x, p.position.z); }
  }

  let priming = false;
  /** Behind the title: the tile map is painted before anybody looks at it, not in the first seconds of play. */
  function primed(rdt) {
    if (map.sheet) return;
    if (dirty) lay();
    if (!priming) { priming = true; painter.load().then(() => map.touch(), () => {}); }
    const s = ctx.game.subject();
    map.frame(rdt, { x: s.x, z: s.z, heading: s.heading || 0, up: 0, driving: false, speed: 0, markers: drawn, units: fed.police, zone: null, stamp });
  }

  /** Bearing of the camera. */
  function lookingAt() {
    const { elements: e } = ctx.camera.matrixWorld;
    return Math.atan2(-e[8], e[10]);
  }

  function vitalsFrame(dt, p) {
    const v = fed.vitals || p;
    const health = v?.health ?? 100; const armour = v?.armour ?? 0;
    const now = `${Math.round(health * 10)},${Math.round(armour * 10)}`;
    steady = now === last ? steady + dt : 0;
    last = now;
    if (steady > 6.5 && health >= 100 && !fed.heat.level) return;
    vitals.frame(dt, health, armour, fed.heat.level > 0);
  }

  let lookIn = 0;
  function plates(dt) {
    for (const plate of [east.parts.zone, east.parts.street]) {
      if (plate.timer > 0 && (plate.timer -= dt) <= 0) { plate.span.textContent = plate.text; plate.p.classList.remove('swap'); if (plate === east.parts.zone) fit(plate); }
    }
    if (!playerOf() && (lookIn -= dt) <= 0) {       // without `player` nobody tells
      lookIn = 0.5;
      const s = ctx.game.subject();
      names.zone = ctx.world.zoneAt(s.x, s.z);
      names.street = ctx.world.streetAt(s.x, s.z);
    }
    write(east.parts.zone, names.zone || 'Costa do Sol');
    east.parts.none(!names.street);
    if (names.street) write(east.parts.street, names.street);
    east.parts.clock(clock(time.clock));
    const date = ctx.era?.written() ?? ''; for (const write of east.parts.dates) write(date); east.parts.dated(Boolean(date));       // today: no date
  }

  function purseFrame(dt) {
    const sum = fed.money ?? ctx.systems.economy?.money ?? 0;
    if (purse.coin !== i18n.currency) { purse.coin = i18n.currency; purse.shown = null; }        // changed at the bank, not earned or lost
    if (purse.shown === null) { purse.shown = purse.from = purse.to = sum; purse.at = COUNT; purse.lang = ''; }
    if (sum !== purse.to) {
      purse.from = purse.shown;
      purse.to = sum;
      purse.at = 0;
      purse.flash = 1.2;
      east.parts.sum.classList.toggle('up', sum > purse.from);
      east.parts.sum.classList.toggle('down', sum < purse.from);
    }
    if (purse.at < COUNT) {
      purse.at = Math.min(COUNT, purse.at + dt);
      const k = purse.at / COUNT;
      purse.shown = k >= 1 ? purse.to : purse.from + (purse.to - purse.from) * (1 - (1 - k) ** 2);
      purse.lang = '';
    }
    if (purse.flash > 0 && (purse.flash -= dt) <= 0) east.parts.sum.classList.remove('up', 'down');
    if (purse.lang !== i18n.lang) { purse.lang = i18n.lang; const words = money(i18n, purse.shown); east.parts.money(words); east.parts.long(Math.abs(purse.shown) >= 1e5); }
  }

  /** The prompt of the player, or one that somebody set. */
  function ask() {
    const p = fed.prompt === undefined ? playerOf()?.prompt : fed.prompt;
    const one = (o) => ({ action: o.action, glyph: glyph(o.action, input.base), text: say(i18n, o.key, o.vars || {}) });
    talk.ask(p ? [one(p), ...(p.also ? [one(p.also)] : [])] : []);
  }

  /** Station and piece from the radio. */
  function hear() {
    const { radio } = ctx.systems;
    if (!radio) return;
    const s = radio.stations().find((x) => x.id === radio.station);
    const c = radio.current?.();
    station.set({ station: s ? s.name : null, artist: c?.artist, title: c?.title });
  }

  function relabel() {
    for (const part of [tape, objective, notes, talk, station]) part.relabel();
    ask();
    purse.lang = '';
    east.parts.box.setAttribute('aria-label', i18n.t('ui.hud.map'));
    vitals._health.row.setAttribute('aria-label', i18n.t('ui.hud.health'));
    vitals._armour.row.setAttribute('aria-label', i18n.t('ui.hud.armour'));
    radioKey.setAttribute('aria-label', i18n.t('ui.radio.open'));
  }

  function listen(shell) {
    const touch = () => map.touch();
    events.on('tile:enter', touch);
    events.on('tile:exit', touch);
    for (const type of ['gfx:resize', 'input:device', 'input:context', 'config:change', 'game:ready', 'player:enterVehicle', 'player:exitVehicle']) events.on(type, () => { dirty = true; });
    events.on('input:device', ask);
    events.on('input:context', ask);
    events.on('player:prompt', ask);
    events.on('i18n:change', relabel);
    events.on('player:zone', ({ name }) => { names.zone = name; });
    events.on('player:street', ({ name }) => { names.street = name; });
    events.on('game:teleport', () => { map.jump(); talk.hush(); });
    events.on('core:play', () => notes.clear());          // from the title: what waited there is of another game
    events.on('heat:change', ({ level }) => system.setHeat({ level, ...(level === 0 ? { seen: true, progress: 1 } : {}) }));
    events.on('ui:notify', (n) => notes.add(n));
    events.on('radio:station', ({ name }) => { station.set({ station: name }); station.open(3); });
    events.on('radio:track', ({ name, artist, title }) => { station.set({ station: name, artist, title }); station.open(5); });
    events.on('input:key', ({ code }) => {
      if (screens.open || unseen) return;
      if (paper.asking) { if (paper.drive((a) => input.does(code, a))) input.consume(code); } else if (paper.postal && (code === 'Enter' || code === 'NumpadEnter')) paper.close('done');
    });
    // A view of another size: core tells the renderer; the box of the display follows it at once.
    watcher = new MutationObserver((list) => {
      // Lines that systems wrote for core's shell, which is gone: news becomes a note. The readouts of `player` are ours.
      for (const m of list) {
        const line = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest?.('[data-line]');
        if (line && !line.dataset.line.startsWith('player.') && line.textContent && line.textContent !== line.told) { line.told = line.textContent; notes.drop(line); notes.add({ text: line.textContent, seconds: 7, from: line }); }
        if (line && !line.textContent && line.told) { line.told = ''; notes.drop(line); }
      }
    });
    if (shell._lines) watcher.observe(shell._lines, { childList: true, subtree: true, characterData: true });
    relabel();
  }

  // --- debug commands: every element can be seen today -------------------------------------------------

  function commands() {
    const cmd = (name, fn) => ctx.debug.register('ui.' + name, fn);
    const ahead = (metres, turn = 0) => { const s = ctx.game.subject(); const a = (s.heading || 0) + turn; return { x: s.x + Math.sin(a) * metres, z: s.z - Math.cos(a) * metres }; };
    const demo = {
      objective(on = true, second = false) { system.setObjective(on ? { title: 'ui.demo.title', text: second ? 'ui.demo.next' : 'ui.demo.text', timer: second ? 8 : 161, meter: { label: 'ui.demo.cargo', value: second ? 0.35 : 0.8 } } : null); },
      heat(level = 3, seen = true, progress = 0.6) { system.setHeat({ level, seen, progress }); },
      police(on = true) {
        system.setPolice(on ? [{ ...ahead(60, 0.5), heading: 3.4, sees: fed.heat.seen }, { ...ahead(95, -1.1), heading: 1.2, sees: false }, { ...ahead(400, 2.4), heading: 0 }] : []);
        system.setSearchZone(on ? { ...ahead(30, 1), r: 90 } : null);
      },
      weapon(id = 'pistol', clip = 12, reserve = 48) { system.setWeapon(id ? { id, ...(clip === null ? {} : { clip, reserve }) } : id); },
      strip(now = 'pistol') { system.setWeapons(['fists', 'bat', 'pistol', 'shotgun'].map((id) => ({ id })), now); },
      vitals(health = 60, armour = 80) { system.setVitals(health === null ? null : { health, armour }); },
      money(sum) { system.setMoney(sum ?? 1250); },
      station(name = 'Onda Atlântica', artist = 'Os Limos', title = 'Maré de Terça') { system.setStation({ station: name, artist, title }, 5); },
      say(seconds = 6) { system.subtitle('ui.demo.speaker', 'ui.demo.line', seconds); },
      ask(on = true) { system.setPrompt(on ? { action: 'enterExit', key: 'ui.demo.enter' } : on === null ? undefined : null); },
      notify(kind = 'info') { system.notify({ text: { info: 'ui.demo.unlocked', mission: 'ui.demo.unlocked', money: 'ui.demo.paid', warning: 'ui.demo.warning' }[kind], kind, ...(kind === 'money' ? { amount: 400 } : {}) }); },
      postal(failed = false, picture = 'tico') { system.postcard({ title: 'ui.demo.title', picture, failed, reason: 'ui.demo.reason', money: 400, lines: ['ui.demo.unlock'] }).then((a) => { answers.push(a); }); },
      slip(kind = 'arrest') { system.slip({ kind, heat: 3, fine: 150, weapons: true, bill: 200, number: 417 }).then((lift) => { answers.push(kind); lift(); }); },
      markers(on = true) {
        system.setMarker('demo.mission', on ? { kind: 'mission', ...ahead(120, 0.35) } : null);
        system.setMarker('demo.waypoint', on ? { kind: 'waypoint', ...ahead(1400, -0.6) } : null);
        system.setMarker('demo.home', on ? { kind: 'home', ...ahead(90, -1.9) } : null);
        system.setMarker('demo.activity', on ? { kind: 'activity', ...ahead(70, 2.5) } : null);
      },
      route(anchor) {
        const s = ctx.game.subject(); const a = anchor ? ctx.world.anchor(anchor) : ahead(700, 0.4);
        const r = a && ctx.world.roads.route({ x: s.x, z: s.z }, { x: a.x, z: a.z });
        system.setRoute(r ? ctx.world.roads.routeLine(r) : null);
        return Boolean(r);
      },
      open(page) { system.openPause(page); },
      stats: () => system.stats(),
      answers: () => answers,
      state: () => ({ mode, open: screens.open, page: screens.page?.id ?? null, title: Boolean(screens._title), entry: screens.view?.items[screens.view.index]?.id ?? screens.view?.items[screens.view.index]?.box?.dataset.id ?? null, heat: { ...fed.heat }, notes: notes.shown.length, chart: Boolean(painter.chart), sheets: map.paintings, side: SIDE }),
      off() {
        for (const name of ['objective', 'police', 'markers']) demo[name](false);
        demo.heat(0); system.setWeapon(undefined); system.setVitals(null); system.setMoney(null); demo.ask(null); system.setRoute(null); talk.hush(); notes.clear(); paper.clear();
      },
      all() { demo.objective(); demo.heat(); demo.police(); demo.weapon(); demo.vitals(); demo.money(); demo.station(); demo.say(30); demo.ask(); demo.markers(); demo.route(); for (const k of ['money', 'info']) demo.notify(k); },
    };
    const answers = [];
    for (const [name, fn] of Object.entries(demo)) cmd(name, fn);
  }

  return system;
}

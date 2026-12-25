/** The pages of the menu that belong to the interface: what stands on each, as data. Pages of other systems are taken over as they are. */
import { TIERS } from '../../core/config.js';
import { KEYS, PAD } from '../../core/input/bindings.js';
import { createGlyphs } from '../../core/input/glyphs.js';
import { lockup } from '../brand/index.js';

export const CREDIT = 'Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. '
  + 'Elevation: Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).';

/** What the controls page lists, in this order. */
export const LISTED = {
  foot: ['moveY', 'look', 'sprint', 'jump', 'crouch', 'interact', 'enterExit', 'attack', 'aim', 'reload', 'weaponNext', 'weaponPrev', 'cameraNext', 'map', 'pause'],
  vehicle: ['throttle', 'brake', 'steer', 'handbrake', 'enterExit', 'interact', 'horn', 'headlights', 'lookBack', 'cameraNext', 'radioNext', 'radioPrev', 'fireOut', 'armOut', 'map', 'pause'],
  menu: ['menuUp', 'confirm', 'back'],
};
const DEVICES = ['kbm', 'gamepad', 'touch'];
/** Where an action is on a touch screen when it has no button of its own: a string of `ui.touch.*`. Null: not on touch. */
const TOUCH = {
  moveY: 'stick', look: 'drag', sprint: 'brim', crouch: null, aim: 'aim', reload: 'reload', weaponNext: 'weapon', weaponPrev: null, headlights: 'playing', lookBack: null, steer: 'steer',
  radioNext: 'note', radioPrev: 'note', menuUp: 'tap', confirm: 'tap', back: 'arrow',
};
const FOOT_ONLY = { cameraNext: 'playing' };
/** From the wheel, by `combat` itself: `bindings.js` has no such actions there. Left out of the page without that system. */
const FROM_WHEEL = {
  fireOut: { kbm: (t) => t('core.key.Mouse0'), gamepad: () => 'B', touch: (t) => t('ui.touch.fire') },
  armOut: { kbm: () => 'X', gamepad: () => '\u2192', touch: (t) => t('ui.touch.weapon') },
};

/**
 * The labels of the keys, buttons or places that do an action.
 * @param {(key: string) => string} t @param {string} action @param {'kbm'|'gamepad'|'touch'} device @param {'foot'|'vehicle'|'menu'} context
 * @returns {string[]} empty: it cannot be done with this device
 */
export function glyphsOf(t, action, device, context) {
  if (FROM_WHEEL[action]) return [FROM_WHEEL[action][device](t)];
  const of = createGlyphs(t);
  if (device === 'touch') {
    const where = context === 'foot' && action in FOOT_ONLY ? FOOT_ONLY[action] : TOUCH[action];
    if (where === null) return [];
    return [where ? t('ui.touch.' + where) : of(action, 'touch', context)];
  }
  if (action === 'look') return device === 'kbm' ? [t('ui.key.mouse')] : [t('ui.key.rightStick')];
  if (device === 'gamepad') {
    if (action === 'moveY' || action === 'steer') return [t('ui.key.leftStick')];
    if (action === 'menuUp') return [t('ui.key.leftStick'), '↑ ↓ ← →'];
  }
  if (action === 'moveY') return ['W', 'A', 'S', 'D'];
  if (action === 'steer') return ['A', 'D'];
  if (action === 'menuUp') return ['↑', '↓', '←', '→'];
  const table = (device === 'gamepad' ? PAD : KEYS)[context];
  return table[action] || table[action + '+'] ? [of(action, device, context)] : [];
}

const factor = { min: 0.5, max: 2, step: 0.05, big: 0.1 };
const percent = (v) => `${Math.round(v * 100)}\u00a0%`;

/** @param {object} host the `Screens` @returns {Record<string, () => object>} pages by name: `{ id, title, rows() }` */
export function createPages(host) {
  const ctx = () => host.ctx;
  const setting = (key, fallback) => ({ get: () => ctx().config.get(key, fallback), set: (v) => ctx().config.set(key, v) });
  const adopted = (id) => host.foreign().get(id);

  const pages = {
    settings: () => ({
      id: 'settings', title: 'ui.menu.settings',
      rows: () => {
        const { systems, i18n, config } = ctx();
        const sound = adopted('audio');
        const more = [...host.foreign().values()].filter((p) => p.place === 'settings' && p.id !== 'audio');
        return [
          { type: 'link', id: 'picture', key: 'core.menu.picture', page: pages.picture, value: () => ctx().t('core.menu.' + config.quality) },
          ...(sound ? [{ type: 'link', id: 'sound', key: sound.title, page: () => sound }] : []),
          { type: 'link', id: 'controls', key: 'core.menu.controls', page: pages.handling },
          { type: 'choice', key: 'core.menu.language', id: 'language', options: () => [{ value: 'en', text: 'English' }, { value: 'pt', text: 'Português' }], get: () => i18n.lang, set: (l) => host.language(l) },
          { type: 'choice', key: 'ui.set.map', id: 'map', options: () => [{ value: 'north', key: 'ui.set.north' }, { value: 'heading', key: 'ui.set.heading' }], ...setting('ui.mapUp', 'north') },
          ...(systems.traffic ? [{ type: 'range', key: 'ui.set.traffic', id: 'traffic', min: 0, max: 2, step: 0.1, big: 0.25, format: percent, ...setting('traffic.density', 1) }] : []),
          ...(host.title ? [] : more.map((p) => ({ type: 'link', id: p.id, key: p.title, page: () => p }))),
          ...(host.title ? [] : [{ type: 'action', key: 'core.menu.report', id: 'report', run: () => ctx().game.showDeviceReport?.() }]),
        ];
      },
    }),

    picture: () => ({
      id: 'picture', title: 'core.menu.picture',
      rows: () => {
        const { config, game, flags } = ctx();
        const { overlay } = game.shell;
        const { goal, counter } = game.shell.rows?.() || {};              // of core, where they exist
        const advanced = !host.title && adopted('advanced');
        const can = document.fullscreenEnabled && !flags.touch && !flags.mobile;
        return [
          ...(goal ? [{ id: 'goal', ...goal }] : []),
          {
            type: 'choice', key: 'core.menu.quality', id: 'quality', options: () => ['auto', ...TIERS].map((value) => ({ value, key: 'core.menu.' + value })),
            get: () => (TIERS.includes(config.get('core.quality')) ? config.get('core.quality') : config.autoTier ? 'auto' : config.quality),
            set: (tier) => host.quality(tier),
          },
          ...(counter ? [{ id: 'counter', ...counter }] : []),
          ...(advanced ? [{ type: 'link', key: advanced.title, id: 'advanced', page: () => advanced }] : []),
          { type: 'toggle', key: 'core.menu.saver', id: 'saver', note: 'core.menu.saverNote', ...setting('frame.cap30', false) },
          ...(can ? [{ type: 'toggle', key: 'ui.set.fullscreen', id: 'fullscreen', get: () => Boolean(document.fullscreenElement), set: () => game.toggleFullscreen().then(() => host.refresh()) }] : []),
          ...(overlay ? [{ type: 'toggle', key: 'core.menu.readout', id: 'readout', get: () => overlay.visible, set: (on) => overlay.show(on) }] : []),
        ];
      },
    }),

    /** How it steers and looks. */
    handling: () => ({
      id: 'handling', title: 'core.menu.controls',
      rows: () => {
        const { flags, input } = ctx();
        const named = (names, prefix) => () => names.map((name, value) => ({ value, key: prefix + name }));
        return [
          ...(flags.touch || input.device === 'touch' ? [
            { type: 'choice', key: 'core.menu.scheme', id: 'scheme', options: () => [{ value: 'buttons', key: 'core.menu.schemeButtons' }, { value: 'stick', key: 'core.menu.schemeStick' }], ...setting('touch.scheme', 'buttons') },
            { type: 'range', key: 'core.menu.steer', id: 'steer', ...factor, format: percent, ...setting('touch.steer', 1) },
            { type: 'choice', key: 'core.menu.size', id: 'size', options: named(['small', 'normal', 'large'], 'core.menu.'), ...setting('touch.size', 1) },
            { type: 'toggle', key: 'core.menu.left', id: 'left', ...setting('touch.left', false) },
          ] : []),
          // The help is for keys, which are all or nothing: `player` leaves sticks and thumbs alone, so there the row would do nothing.
          ...(input.device === 'kbm' || !flags.touch ? [{ type: 'toggle', key: 'ui.set.assist', id: 'assist', note: 'ui.set.assistNote', ...setting('drive.assist', true) }] : []),
          { type: 'range', key: 'core.menu.look', id: 'look', ...factor, format: percent, ...setting('core.sensitivity', 1) },
          { type: 'toggle', key: 'core.menu.invert', id: 'invert', ...setting('core.invertY', false) },
          { type: 'link', key: 'ui.menu.keys', id: 'keys', page: pages.keys },
        ];
      },
    }),

    /** Which key does what, made from the bindings. */
    keys: () => {
      const now = { device: ctx().input.device };
      return {
        id: 'keys', title: 'ui.menu.keys',
        rows: () => [
          { type: 'choice', key: 'ui.keys.device', id: 'device', options: () => DEVICES.map((value) => ({ value, key: 'ui.keys.' + value })), get: () => now.device, set: (v) => { now.device = v; host.rebuild(); } },
          ...Object.keys(LISTED).flatMap((context) => [
            { type: 'text', head: true, key: 'ui.keys.' + context, id: 'head-' + context },
            ...LISTED[context].filter((action) => !FROM_WHEEL[action] || ctx().systems.combat).map((action) => ({ action, glyphs: glyphsOf(ctx().t, action, now.device, context) })).filter((r) => r.glyphs.length)
              .map(({ action }) => ({ type: 'keys', id: `${context}-${action}`, key: 'ui.action.' + action, glyphs: () => glyphsOf(ctx().t, action, now.device, context) })),
          ]),
        ],
      };
    },

    /** Stations to listen to while the game rests. */
    music: () => ({
      id: 'music', title: 'ui.menu.music',
      rows: () => {
        const { radio, audio } = ctx().systems;
        const dial = { get: () => radio.station, set: (id) => { radio.tune(id); radio.audition(id !== 'off'); } };
        return [
          { type: 'figure', id: 'playing', make: (box) => host.nowPlaying(box) },
          ...radio.stations().map(({ id, name }) => ({ type: 'pick', id, option: { value: id, text: name }, of: dial })),
          { type: 'pick', id: 'off', option: { value: 'off', key: 'ui.radio.off' }, of: dial },
          ...(audio ? [{ type: 'range', key: 'ui.set.music', id: 'volume', min: 0, max: 1, step: 0.05, big: 0.1, format: percent, ...setting('audio.music', 0.75) }] : []),
        ];
      },
    }),

    map: () => ({
      id: 'map', title: 'ui.menu.map', wide: true,
      rows: () => [{ type: 'figure', id: 'chart', make: (box) => host.chartPage(box) }],
    }),

    credits: () => ({
      id: 'credits', title: 'ui.menu.credits',
      rows: () => [
        { type: 'figure', id: 'mark', make: (box) => { box.innerHTML = lockup({ id: 'lockup-credits-ui' }); } },
        ...['game', 'invented', 'code'].map((k) => ({ type: 'text', key: 'core.title.about.' + k, id: k })),
        { type: 'text', small: true, text: CREDIT, id: 'map-data' },
      ],
    }),

    quit: () => ({
      id: 'quit', title: 'ui.menu.quit',
      rows: () => [
        { type: 'text', key: ctx().storage.available ? 'ui.quit.saved' : 'ui.quit.lost', id: 'ask' },
        { type: 'action', key: 'core.title.back', id: 'stay', run: () => host.back() },
        { type: 'action', key: 'ui.quit.yes', id: 'yes', run: () => host.quit() },
      ],
    }),
  };
  return pages;
}

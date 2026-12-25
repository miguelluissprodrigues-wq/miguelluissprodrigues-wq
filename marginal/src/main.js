/**
 * Boot (DESIGN 4.10): builds `ctx`, loads libraries, data and systems in parallel, brings
 * up the start surroundings and hands over to the title or, in the harness, to play.
 *
 * Local query parameters (never on a published page): `world` = data | fixture, `quality`,
 * `seed`, `lang`, `ground`, `test=1`; harness only: `sys`, `at`, `time`, `weather`.
 */
import { EventBus } from './core/events.js';
import { createRng } from './core/hash.js';
import { createStorage } from './core/storage.js';
import { I18n, browserLanguage } from './core/i18n.js';
import { CORE_STRINGS } from './core/strings.js';
import { createAssets } from './core/assets.js';
import {
  Config, RING_HYSTERESIS, RenderScaler, STREAM_BUDGET, TIERS, autoTier, initialTier,
} from './core/config.js';
import { createTime } from './core/time.js';
import { createDebug } from './core/debug.js';
import { JobScheduler } from './core/scheduler.js';
import { FrameCap, FrameLoop } from './core/loop.js';
import { SystemHost } from './core/systems.js';
import { Game } from './core/game.js';
import { Shell, showErrorCard } from './core/shell.js';
import { checkGesture, checkWasm, createHostCheck, missingCard } from './core/hostcheck.js';
import { Input } from './core/input/index.js';
import { KeyboardMouse } from './core/input/keyboard.js';
import { Gamepads } from './core/input/gamepad.js';
import { Touch } from './core/input/touch.js';
import { ViewLayout } from './core/input/layout.js';
import { createGlyphs } from './core/input/glyphs.js';
import { createEnv } from './core/gfx/env.js';
import { Gfx } from './core/gfx/index.js';
import { loadWorld } from './world/data/index.js';
import { TileStream } from './world/stream.js';
import { DebugCam } from './dev/debugcam.js';
import { createDebugGround } from './dev/debugground.js';
import { createOverlay } from './dev/overlay.js';
import { createGameApi } from './dev/gameapi.js';
import { REGISTRY } from './systems.registry.js';
import { MANIFEST } from './systems.manifest.js';

const FIXTURE = 'tests/fixtures/world/';
const DEFAULT_SEED = 20260;

/**
 * Boot the page.
 * @param {{ mode: 'game'|'harness' }} o
 * @returns {Promise<object>} ctx, after `game:ready`
 */
export async function boot({ mode }) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const params = new URLSearchParams(local ? location.search : '');
  const harness = mode === 'harness';
  const app = document.getElementById('app');
  const ctx = createContext({ params, local, harness });
  const { game, debug, i18n } = ctx;
  try {
    await start(ctx, { params, local, harness, app });
  } catch (error) {
    debug.error('core', error, 'boot');
    const gl = error && error.code === 'no-webgl';
    showErrorCard(app, i18n.t, 'core.shell.errorTitle', (error && error.card) || (gl ? 'core.shell.noWebgl' : 'core.shell.startFailed'));
    game.phase = 'failed';
  }
  return ctx;
}

/** Everything that needs neither WebGL nor the network. */
function createContext({ params, local, harness }) {
  const debug = createDebug();
  debug.host = createHostCheck();
  const events = new EventBus((error, type, owner) => debug.error(owner || 'core', error, 'event ' + type));
  const storage = createStorage();
  const test = params.get('test') === '1';
  const config = new Config({ storage, events, persist: !harness });
  const touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
  const flags = {
    test, dev: local, touch,
    mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (touch && Math.min(screen.width, screen.height) < 820),
  };
  const lang = params.get('lang') || config.get('core.language') || browserLanguage(navigator.languages);
  const i18n = new I18n({ lang, onChange: () => events.emit('i18n:change', {}) });
  i18n.register('core', CORE_STRINGS);
  const ctx = {
    game: null, canvas: document.getElementById('game'), uiRoot: document.getElementById('ui'),
    renderer: null, scene: null, camera: null, events, input: null,
    scheduler: new JobScheduler({ manual: test, onError: (error, label) => debug.error(label.split('.')[0], error, 'job ' + label) }),
    config, time: createTime(), world: null, stream: null,
    assets: createAssets(window.__MARGINAL_ROOT__), storage, systems: {}, env: createEnv(), gfx: null,
    rng: createRng(readSeed(params.get('seed'))), debug, i18n, t: i18n.t, flags,
  };
  ctx.input = createInput(ctx);
  const host = new SystemHost(ctx, REGISTRY, (path) => import(new URL(path, import.meta.url).href));
  ctx.game = new Game(ctx, host);
  debug.checkGesture = (lock) => checkGesture(debug.host, storage, lock);
  ctx.game.shell = new Shell(ctx);
  // Private to boot; not part of the ctx contract.
  Object.defineProperty(ctx, '_host', { value: host });
  return ctx;
}

/** The `seed` parameter; 0 is a seed like any other. */
function readSeed(text) {
  return text && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : DEFAULT_SEED;
}

function createInput(ctx) {
  const { events, canvas, uiRoot, config, flags, t } = ctx;
  const input = new Input({ events, device: flags.touch ? 'touch' : 'kbm' });
  const settings = () => ({
    sensitivity: config.get('core.sensitivity', 1), invertY: config.get('core.invertY', false),
  });
  input.pointer = new KeyboardMouse({ input, canvas, events, settings });
  input.glyphs = createGlyphs(t);
  input.addProvider(input.pointer);
  input.addProvider(new Gamepads({ settings }));
  input.view = new ViewLayout({ app: document.getElementById('app'), input, events });
  input.addProvider(new Touch({ input, root: uiRoot, t, events, settings, config, view: input.view }));
  return input;
}

async function start(ctx, { params, local, harness, app }) {
  const { game, config, events, debug, time, scheduler, flags } = ctx;
  const host = ctx._host;
  const releaseLoading = game.pause('loading');
  game.covered = !harness;

  const gfx = createGfx(ctx);
  ctx.gfx = gfx;
  ctx.renderer = gfx.renderer;
  ctx.scene = gfx.scene;
  ctx.camera = gfx.camera;
  debug.host.clipControl = gfx.reversedDepth;
  chooseTier(ctx, params.get('quality'));
  gfx.applyTier({ rebuild: true });
  gfx.resize(ctx.canvas.clientWidth, ctx.canvas.clientHeight);
  events.on('quality:change', ({ quality, prev }) => {
    if ((quality === 'low') === (prev === 'low')) gfx.applyTier();
  });

  const loop = new FrameLoop({
    time, input: ctx.input, scheduler, systems: host, gfx: drawer(ctx),
    stream: { update: () => ctx.stream && ctx.stream.update() },
    budget: () => (game.isPausedFor('loading') ? STREAM_BUDGET.loading : STREAM_BUDGET.play),
    loading: () => !harness && game.isPausedFor('loading') && game.phase !== 'title',
    afterLateUpdate: () => game.afterLateUpdate(),
  });
  const { api, resolveReady } = createGameApi(ctx, loop, host);
  window.__game = api;

  // --- libraries, data and systems in parallel
  const ids = harness ? (params.get('sys') || '').split(',').map((s) => s.trim()).filter(Boolean) : MANIFEST;
  const share = { libraries: 0, data: 0, systems: 0 };
  const report = (part, value, label) => {
    share[part] = value;
    game.progress(0.15 * share.libraries + 0.2 * share.data + 0.15 * share.systems, 'core.load.' + label);
  };
  report('libraries', 0, 'libraries');
  await Promise.all([
    checkWasm(debug.host).then(() => { if (!debug.host.wasm) throw missingCard(ctx.i18n, ['WebAssembly']); }),
    loadRapier(ctx, !harness || ids.includes('physics')).then(() => report('libraries', 1, 'data')),
    loadData(ctx, params.get('world'), local, (v) => report('data', v, 'data')),
    host.load(ids, (v) => report('systems', v * 0.5, 'systems')),
  ]);
  gfx.attachWorld(ctx.world);

  // --- where to start
  game.roaming = !harness && params.get('roam') === '1';
  const save = harness ? null : startSave(await hostData(), game);
  game.start = (harness && parsePlace(ctx, params.get('at'))) || (save && game.savedStart(save)) || defaultStart(ctx);
  const stream = new TileStream({
    world: ctx.world, events, scheduler, slack: RING_HYSTERESIS, manual: flags.test,
    knobs: () => config.knobs, camera: () => ctx.camera.position, physics: () => ctx.systems.physics,
    loading: () => game.isPausedFor('loading'), nextFrame: () => loop.nextFrame(),
    onError: (error, where) => debug.error('core', error, where),
  });
  ctx.stream = stream;
  stream.setFocus(game.start.x, game.start.z);
  debug.cam = new DebugCam(ctx);
  debug.cam.place(game.start.x, game.start.z, game.start.heading);

  // --- systems, strictly one after another; without any, a plain ground to look at
  if ((params.get('ground') || (ids.length ? '0' : '1')) === '1') {
    host.addInternal('core.ground', createDebugGround(ctx), { recreate: true });
  }
  await host.init((v) => report('systems', 0.5 + v * 0.5, 'systems'));
  host.addInternal('core.debugcam', debug.cam);
  host.addInternal('core.shell', game.shell);
  const overlay = createOverlay(ctx, api);
  host.addInternal('core.overlay', overlay);
  game.shell.overlay = overlay;
  if (save) game.applySave(save);
  if (harness) {
    if (params.has('time')) api.setTime(Number(params.get('time')));
    if (params.has('weather')) api.setWeather(params.get('weather'));
  }

  // --- the surroundings of the start point
  frameBehaviour(ctx, app, harness);
  stream.setFrozen(false);
  if (!flags.test) runLoop(ctx, loop);
  await stream.settlePlayable((v) => game.progress(0.5 + 0.4 * v, 'core.load.world'));
  if (flags.test) await stream.settle();
  else if (ctx.systems.physics) ctx.systems.physics.sync?.();

  game.progress(0.92, 'core.load.graphics');
  await gfx.compile();
  for (let i = 0; i < 2; i++) {                    // hidden: uploads and shadow programs
    gfx.beginFrame();
    gfx.syncCamera();
    gfx.refresh();
    gfx.render();
    game.progress(0.96 + 0.02 * i, 'core.load.graphics');
    if (!flags.test) await loop.nextFrame();
  }
  game.progress(1, 'core.load.ready');
  events.emit('game:ready', {});
  game.loaded(!harness, releaseLoading);
  if (!harness) {
    game.shell.showTitle({ saved: !!save });
    if (!flags.test) {
      events.once('core:play', () => loadRest(ctx));
      loop.warm(40, () => game.covered && !gfx.lost, () => gfx.render()).catch((error) => debug.error('core', error, 'warm'));
    }
  }
  resolveReady(ctx);
}

/** The loop's view of gfx: nothing is drawn under an opaque screen. */
function drawer(ctx) {
  return {
    beginFrame: () => ctx.gfx.beginFrame(),
    syncCamera: () => ctx.gfx.syncCamera(),
    refresh: () => ctx.gfx.refresh(),
    render: () => { if (!ctx.game.covered) ctx.gfx.render(); },
  };
}

function createGfx(ctx) {
  try {
    return new Gfx(ctx);
  } catch (error) {
    error.code = 'no-webgl';
    throw error;
  }
}

function chooseTier(ctx, asked) {
  const { config, flags, gfx } = ctx;
  const chosen = config.get('core.quality');
  const gl = gfx.renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const explicit = TIERS.includes(asked);
  config.fixedPixelRatio = flags.test || explicit;
  config.autoTier = !flags.test && !explicit && !TIERS.includes(chosen);
  config.applyQuality(explicit ? asked : TIERS.includes(chosen) ? chosen : initialTier({
    ...flags, gpu, cores: navigator.hardwareConcurrency || 0, pixelRatio: window.devicePixelRatio || 1,
  }));
}

/** Rapier is only needed by `physics`, but the game always loads it: it is most of the download. */
async function loadRapier(ctx, wanted) {
  if (!wanted) return;
  const { host } = ctx.debug;
  try {
    const { default: RAPIER } = await import('@dimforge/rapier3d-compat');
    await RAPIER.init();
    host.rapier = true;
  } catch (error) {
    host.rapier = false;
    ctx.debug.error('core', error, 'rapier');
  }
}

async function loadData(ctx, asked, local, onProgress) {
  const { assets, debug } = ctx;
  assets.dataRoot = 'data/';
  if (local && asked === 'fixture') assets.dataRoot = FIXTURE;
  else if (local && asked !== 'data' && !(await hasData(assets))) assets.dataRoot = FIXTURE;
  let done = 0;                                    // manifest, heights, roads, places; tiles come later
  const count = (load) => async (path) => {
    const result = await load(path);
    if (done < 4) onProgress(++done / 4);
    return result;
  };
  const { json, bytes } = assets;
  debug.host.json = false;
  debug.host.png = false;
  ctx.world = await loadWorld({
    baseUrl: assets.dataRoot,
    fetchJson: count(async (path) => {
      const value = await json(path);
      debug.host.json = true;
      return value;
    }),
    fetchBytes: count(bytes),
  });
  debug.host.png = true;
}

/** Local only. `tools/serve.mjs` answers 204 when there is no data yet, to keep the console clean. */
async function hasData(assets) {
  try {
    return (await fetch(assets.url('data/manifest.json'))).status === 200;
  } catch {
    return false;
  }
}

/** State handed over by the hosting page when it reloads us, if it has that hook. */
function hostData() {
  const hot = window.claude && window.claude.hot;
  if (!hot) return Promise.resolve(null);
  if (!hot.ready) return Promise.resolve(hot.data || null);
  return new Promise((resolve) => {
    hot.ready((data) => resolve(data || null));
    setTimeout(() => resolve(hot.data || null), 1500);     // a host that never answers
  });
}

function startSave(data, game) {
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => (game.roaming ? game.loadSave() : game.buildSave()));
  return data && data.v && data.systems ? data : game.loadSave();
}

function defaultStart({ world }) {
  const a = world.anchor('spawn.default');
  if (a) return { x: a.x, z: a.z, heading: a.heading, y: a.y };
  const { xMin, xMax, zMin, zMax } = world.bounds;
  return { x: (xMin + xMax) / 2, z: (zMin + zMax) / 2, heading: 0 };
}

/** Harness `at`: `x,z`, `x,z,heading` (radians), an anchor id or a landmark id. */
function parsePlace({ world, debug }, at) {
  if (!at) return null;
  const n = at.split(',').map(Number);
  if (n.length >= 2 && n.every(Number.isFinite)) return { x: n[0], z: n[1], heading: n[2] || 0 };
  const anchor = world.anchor(at);
  if (anchor) return { x: anchor.x, z: anchor.z, heading: anchor.heading, y: anchor.y };
  const { landmarks } = world.places;
  const i = landmarks.index ? landmarks.index.get(at) : landmarks.id.indexOf(at);
  if (i >= 0) return { x: landmarks.xz[2 * i], z: landmarks.xz[2 * i + 1], heading: 0 };
  debug.error('core', new Error('at: no such place: ' + at), 'harness');
  return null;
}

/** Size, focus, visibility, context loss, wake lock, automatic quality (DESIGN 4.12, docs/PHONE.md §4). */
function frameBehaviour(ctx, app, harness) {
  const { gfx, game, input, canvas, flags, config } = ctx;
  // The canvas box, not the app box: in the tall touch layout the deck takes a part of it.
  new ResizeObserver(() => {
    if (canvas.clientWidth === gfx.width && canvas.clientHeight === gfx.height) return;
    gfx.resize(canvas.clientWidth, canvas.clientHeight);
    // Sizing empties the canvas, and this comes after the frame was drawn: draw again, or it flashes.
    if (flags.test || game.covered || gfx.lost) return;
    gfx.beginFrame();
    gfx.syncCamera();
    gfx.refresh();
    gfx.render();
  }).observe(canvas);
  const watchResolution = () => {
    matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
      gfx.resize(gfx.width, gfx.height);
      watchResolution();
    }, { once: true });
  };
  watchResolution();
  app.addEventListener('pointerdown', (e) => {
    if (!(e.target.closest && e.target.closest('input,select,textarea,button,[contenteditable]'))) game.focusCanvas();
  });

  const leave = (reason) => {
    input.releaseAll();
    if (flags.test) return;
    if (reason === 'hidden' || input.context === 'foot' || input.context === 'vehicle') game.interrupt(reason);
  };
  const save = () => {
    if (!harness && !ctx.systems.save) game.autosave();
  };
  window.addEventListener('blur', () => leave('blur'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    leave('hidden');
    if (flags.test) return;
    ctx.systems.audio?.context?.suspend?.();
    save();
  });
  window.addEventListener('pagehide', () => {
    if (flags.test) return;
    leave('hidden');
    save();
  });
  watchContext(ctx, app, save);
  holdWakeLock(ctx);

  // --- automatic quality
  const scaler = new RenderScaler();
  const window5 = { time: 0, frames: 0, tries: 0, last: null };
  ctx.events.on('config:change', ({ key }) => {
    if (key === 'core.autoTier') Object.assign(window5, { time: 0, frames: 0, tries: 0, last: null });
  });
  ctx.events.on('quality:change', () => {
    if (config.phone) return;                      // `gfx.pace` has set it already
    scaler.scale = 1;
    config.renderScale = 1;
  });
  game.adapt = (raw) => {
    if (gfx.pace.frame(raw, frameCap(ctx) === 30)) return;       // a phone: docs/PHONE.md §1
    if (config.fixedPixelRatio || game.phase !== 'play' || ctx.time.paused || raw > 0.5) return;
    // With the battery saver a frame lasts twice as long on purpose: judged as if it did not, and the tier stays.
    const saving = frameCap(ctx) === 30;
    const scale = scaler.frame(saving ? raw / 2 : raw);
    if (scale !== config.renderScale) {
      config.renderScale = scale;
      game.resizeNext = true;                      // before the next frame: sizing empties the canvas
    }
    if (!config.autoTier || saving) return;
    window5.time += raw;
    window5.frames++;
    if (window5.time < 5) return;
    const next = autoTier(config.quality, (window5.time / window5.frames) * 1000, config.renderScale);
    const undo = next === window5.last;             // the step up did not hold
    window5.last = config.quality;
    window5.time = 0;
    window5.frames = 0;
    if (next === config.quality || undo || ++window5.tries >= 3) config.autoTier = false;
    if (next !== config.quality) game.setQuality(next, { auto: true });
  };
}

/** Most frames a second that are drawn, 0 for no cap (docs/PHONE.md §4). */
function frameCap({ config, input }) {
  if (config.get('frame.cap30', false) === true) return 30;
  return input.device === 'touch' && config.quality === 'low' ? 60 : 0;
}

function runLoop(ctx, loop) {
  const { gfx, game } = ctx;
  const cap = new FrameCap();
  let last = performance.now();
  const tick = (now) => {
    requestAnimationFrame(tick);
    if (gfx.lost || !cap.due(now, frameCap(ctx))) return;
    const raw = Math.max(0, now - last) / 1000;
    last = now;
    try {
      game.takeTurn();
      if (game.resizeNext) {
        game.resizeNext = false;
        gfx.resize(gfx.width, gfx.height);
      }
      loop.frame(raw);
    } catch (error) {
      ctx.debug.error('core', error, 'frame');
    }
    game.adapt(raw);
  };
  requestAnimationFrame(tick);
}

/** Seconds of a visible page that a lost context may stay away before the reload card shows. */
const CONTEXT_PATIENCE = 3;

/**
 * A lost graphics context (docs/PHONE.md §4): pause and save; when the browser gives it back every system is built again
 * and the player taps to go on. Phones take it away from pages in the background. `__game.restoring` is the promise of
 * the rebuild under way, for tests.
 */
function watchContext(ctx, app, save) {
  const { gfx, game, canvas, debug } = ctx;
  let timer = 0;
  let done = null;                                 // ends the `restoring` card
  const giveUp = () => showErrorCard(app, ctx.t, 'core.shell.contextTitle', 'core.shell.contextLost');
  const wait = () => {
    clearTimeout(timer);
    // A hidden page does not get its context back: the clock runs while somebody looks.
    if (gfx.lost && document.visibilityState !== 'hidden') timer = setTimeout(giveUp, CONTEXT_PATIENCE * 1000);
  };
  document.addEventListener('visibilitychange', wait);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    gfx.lost = true;
    if (game.phase === 'loading') {                // half-built systems cannot be built again
      giveUp();
      return;
    }
    save();
    done ||= game.shell.restoring();
    game.interrupt('hidden');
    wait();
  });

  canvas.addEventListener('webglcontextrestored', () => {
    if (game.phase === 'loading') return;
    clearTimeout(timer);
    app.querySelector('.core-error')?.remove();
    gfx.contextRestored();
    gfx.lost = false;
    window.__game.restoring = game.reinit().then(() => {
      if (gfx.lost) return;                        // lost again meanwhile: the next return ends the card
      done?.();
      done = null;
    }, (error) => {
      debug.error('core', error, 'context');
      giveUp();
    });
  });
}

/** Keep the screen on while playing. Refusal is silent. */
function holdWakeLock(ctx) {
  // Inside a frame without the permission Chromium logs an error for every request.
  if (!navigator.wakeLock || document.featurePolicy?.allowsFeature?.('screen-wake-lock') === false) return;
  const { events, time, game } = ctx;
  let lock = null;
  let asking = false;
  const update = async () => {
    const want = game.phase === 'play' && !time.paused && document.visibilityState !== 'hidden';
    if (!want) {
      const old = lock;
      lock = null;
      old?.release().catch(() => {});
      return;
    }
    if (lock || asking) return;
    asking = true;
    try {
      const got = await navigator.wakeLock.request('screen');
      got.addEventListener('release', () => { if (lock === got) lock = null; });
      lock = got;
    } catch { /* refused: the screen may go dark */ }
    asking = false;
    if (lock && (time.paused || document.visibilityState === 'hidden')) update();
  };
  events.on('core:play', update);
  events.on('game:resume', update);
  events.on('game:pause', ({ reason }) => { if (reason !== 'loading') update(); });
}

/** After play starts (4.10 step 6): files that the world caches for whoever needs them. */
async function loadRest(ctx) {
  const { world, stream, debug } = ctx;
  try {
    await stream.settle();
    await world.loadPaths();
    await world.loadChart();
    const { chunksX, chunksZ, tileSize, chunkTiles } = world.manifest;
    const size = tileSize * chunkTiles;
    const chunks = [];
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        const dx = world.bounds.xMin + (cx + 0.5) * size - stream.focus.x;
        const dz = world.bounds.zMin + (cz + 0.5) * size - stream.focus.z;
        if (world.hasFarChunk(cx, cz)) chunks.push({ cx, cz, d: Math.hypot(dx, dz) });
      }
    }
    chunks.sort((a, b) => a.d - b.d);
    for (const { cx, cz } of chunks) await world.loadFarChunk(cx, cz);
    await world.loadBackdrop();
  } catch (error) {
    debug.error('core', error, 'background load');
  }
}

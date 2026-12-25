/**
 * `ctx.config`: quality tiers with the core-owned numbers of DESIGN Appendix A, player
 * settings, and the pure logic of auto-tiering, pixel ratio and dynamic render scale.
 */
import { TierGuard } from './tierguard.js';
import { TIERS } from './tiers.js';

export { TIERS };

/**
 * Core-owned knobs per tier. Distances in metres. Appendix A.1, A.2, A.3, A.4. The LOD0 terrain
 * step is no knob: it is the 5 m grid (`world.gridStep`) on every tier.
 */
export const TIER_KNOBS = {
  low: {
    lod0Radius: 150, lod1Radius: 500, terrainStep1: 25, terrainStepFar: 125,
    maxPixelRatio: 1.5, maxPixels: 0.9e6, samples: 0, sceneTarget: false,
    shadowMapSize: 0, shadowDistance: 0, spotLights: 0, pointLights: 0,
  },
  medium: {
    lod0Radius: 300, lod1Radius: 900, terrainStep1: 10, terrainStepFar: 50,
    maxPixelRatio: 1.25, maxPixels: 1.5e6, samples: 0, sceneTarget: true,
    shadowMapSize: 1024, shadowDistance: 160, spotLights: 2, pointLights: 2,
  },
  high: {
    lod0Radius: 350, lod1Radius: 1100, terrainStep1: 10, terrainStepFar: 25,
    maxPixelRatio: 1.5, maxPixels: 2.3e6, samples: 0, sceneTarget: true,
    shadowMapSize: 1024, shadowDistance: 260, spotLights: 4, pointLights: 4,
  },
  ultra: {
    lod0Radius: 500, lod1Radius: 1500, terrainStep1: 10, terrainStepFar: 25,
    maxPixelRatio: 2, maxPixels: 4.2e6, samples: 4, sceneTarget: true,
    shadowMapSize: 1536, shadowDistance: 320, spotLights: 4, pointLights: 4,
  },
};

/**
 * Phones (docs/PHONE.md §1): the pixel budget of the tier decides alone. The caps of A.3 on the ratio are meant for the
 * large, coarse screens of computers; on a phone they leave most of the budget unused and the picture soft. `ultra` gives its
 * multisampling up for pixels, and keeps the streaming rings and the reach of the shadows of `high`: with its own, memory leaves
 * `PHONE_BUDGETS` and the shadow pass its triangles.
 */
const PHONE_KNOBS = {
  low: { ...TIER_KNOBS.low, maxPixelRatio: 3 },
  medium: { ...TIER_KNOBS.medium, maxPixelRatio: 3 },
  high: { ...TIER_KNOBS.high, maxPixelRatio: 3 },
  ultra: {
    ...TIER_KNOBS.ultra, maxPixelRatio: 3, maxPixels: 2.8e6, samples: 0,
    lod0Radius: TIER_KNOBS.high.lod0Radius, lod1Radius: TIER_KNOBS.high.lod1Radius, shadowDistance: TIER_KNOBS.high.shadowDistance,
  },
};

/**
 * What a tier may hold on a phone, MB (docs/PHONE.md §1): `gpu` is `stats().gpuMB`, `all` adds JavaScript heap, array buffers and
 * WebAssembly memory. Read by the device report and `tests/e2e/phoneperf.budget.mjs`.
 */
export const PHONE_BUDGETS = {
  low: { gpu: 160, all: 550 }, medium: { gpu: 400, all: 850 }, high: { gpu: 600, all: 1000 }, ultra: { gpu: 680, all: 1100 },
};

/** Fewest pixels a phone draws on the upper tiers; with fewer the next tier down, on all its pixels, looks better. */
const PHONE_MIN_PIXELS = { high: 1.3e6, ultra: 2e6 };

/** Lowest render scale of a tier on a phone: 0.65, or what keeps `PHONE_MIN_PIXELS`. */
export function phoneScaleFloor(tier) {
  if (!PHONE_MIN_PIXELS[tier]) return 0.65;
  return Math.max(0.65, Math.ceil(Math.sqrt(PHONE_MIN_PIXELS[tier] / PHONE_KNOBS[tier].maxPixels) * 20 - 1e-9) / 20);
}

/** Systems that build the world for a tier. In a light change (see `Config.applyQuality`) they keep what stands, and are not told. */
export const BUILDERS = new Set(['terrain', 'buildings', 'streets', 'flora', 'landmarks', 'ocean', 'debugworld']);

/**
 * Numbers of tier `now` in a world that was built for `built`: what is compiled into programs or sizes buffers stays, rings reach no farther
 * than either of the two, and tiles that are there stay as long as there is room for them (`keep0`, `keep1`).
 */
export function lightKnobs(now, built) {
  const out = { ...now, keep0: built.lod0Radius, keep1: built.lod1Radius };
  for (const key of ['spotLights', 'pointLights', 'terrainStep1', 'terrainStepFar']) out[key] = built[key];
  for (const key of ['lod0Radius', 'lod1Radius', 'shadowDistance']) out[key] = Math.min(now[key], built[key]);
  return out;
}

/** Hysteresis of both streaming rings, metres (A.1). */
export const RING_HYSTERESIS = 40;
/** Scheduler budget in ms per frame (A.8), the least of it in play: see `jobBudget`. */
export const STREAM_BUDGET = { play: 4, loading: 12 };
/** Share of a frame's time that goes to jobs in play, and the most of it, ms, by how near the nearest work is: its rank in the scheduler, about metres. */
const JOB_SHARE = [
  { within: 150, part: 0.25, most: 16 },            // he is about to see that it is missing
  { within: 350, part: 0.16, most: 10 },
  { within: Infinity, part: 0.1, most: 8 },
];

/**
 * Scheduler budget in play, ms. A fixed number of ms a frame gives a phone the less time to build the map the slower it draws, and at 15
 * frames a second the map never came. So it is a share of time, and larger when what is missing is near.
 * @param {number} least ms @param {number} frame usual seconds between two frames @param {number} nearest rank of the nearest work, Infinity: none
 */
export function jobBudget(least, frame, nearest = Infinity) {
  const { part, most } = JOB_SHARE.find((s) => nearest <= s.within);
  return Math.min(Math.max(frame * 1000 * part, least), Math.max(most, least));
}

const SETTINGS_KEY = 'marginal.settings';
/** Setting: `core.quality` is not what the player chose but what the crash guard made of it. */
const FELL = 'core.qualityFell';

export class Config {
  /**
   * @param {object} o
   * @param {object} o.storage ctx.storage
   * @param {object} o.events ctx.events
   * @param {boolean} [o.persist] false in tests: settings are neither read nor written
   */
  constructor({ storage, events, persist = true }) {
    this._storage = storage;
    this._events = events;
    this._persist = persist;
    const saved = persist ? storage.get(SETTINGS_KEY) : null;
    this._settings = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    this._quality = 'medium';
    this._built = 'medium';
    this._light = null;                            // { now, built, knobs } of a light change
    this._began = false;
    /** Why the tier is what it is, for the device report: 'fixed' | 'player' | 'start' | 'held' | 'raised' | 'lowered' | 'device' | 'crash'. */
    this.reason = 'start';
    /** True while core may change the tier by itself. */
    this.autoTier = false;
    /** Dynamic render scale: 0.6…1, on a phone 0.65…1. */
    this.renderScale = 1;
    /** Pixel ratio 1 and render scale 1 (tests and explicit quality). */
    this.fixedPixelRatio = false;
    /** True on a phone or tablet: the pixel ratio follows docs/PHONE.md §1. Set by `Gfx`, never in tests. */
    this.phone = false;
    /** `(tier) => tier`: what the graphics device can do; set by `Gfx`. */
    this.admit = null;
    /** Tier that held in the last session on this phone (`gfx/pace.js`), null when there is none. */
    this.held = null;
    /** Crash guard (docs/PHONE.md §1), null where nothing is stored. */
    this.guard = persist ? new TierGuard({ storage, events }) : null;
    if (this.guard && this.guard.fallen) this._fall();
  }

  /** The tier the player chose has crashed: the setting goes down with it, or the menu would show what is not so. */
  _fall() {
    const prev = this._settings['core.quality'];
    if (!TIERS.includes(prev)) return;
    const value = this.guard.cap(prev);
    if (value === prev) return;
    this._settings['core.quality'] = value;
    this._settings[FELL] = true;
    this._storage.set(SETTINGS_KEY, this._settings);
    this._events.emit('config:change', { key: 'core.quality', value, prev });
  }

  /** Core: the graphics context was lost in view of the player. */
  contextLost() {
    if (this.guard && this.guard.contextLost()) this._fall();
  }

  /** Current tier: 'low' | 'medium' | 'high' | 'ultra'. */
  get quality() {
    return this._quality;
  }

  /** Tier the world was built for: another one than `quality` after a change in the middle of play. */
  get built() {
    return this._built;
  }

  /** Core-owned knobs of the current tier (see TIER_KNOBS), after a change in play those of `lightKnobs`. */
  get knobs() {
    const table = this.phone ? PHONE_KNOBS : TIER_KNOBS;
    const now = table[this._quality];
    const built = table[this._built];
    if (now === built) return now;
    if (this._light?.now !== now || this._light.built !== built) this._light = { now, built, knobs: lightKnobs(now, built) };
    return this._light.knobs;
  }

  /** @returns {any} player setting, or `fallback` */
  get(key, fallback) {
    return key in this._settings ? this._settings[key] : fallback;
  }

  /** Store a player setting; emits `config:change { key, value, prev }`, not when the value is the same. */
  set(key, value) {
    if (key === 'core.quality') {                  // the player's word, also when it is the same one again
      if (this.guard && value !== undefined) this.guard.forgive();
      this.set(FELL, undefined);
    }
    const prev = this._settings[key];
    if (prev === value) return;
    if (value === undefined) delete this._settings[key];
    else this._settings[key] = value;
    if (this._persist) this._storage.set(SETTINGS_KEY, this._settings);
    this._events.emit('config:change', { key, value, prev });
  }

  /**
   * The tier that would be in effect if this one were asked for: the device may not be able to draw it (`admit`), or it has just
   * crashed (`guard`). @param {string} tier @param {(to: string, why: string) => void} [lowered] told of each step down
   * @returns {string}
   */
  allowed(tier, lowered = () => {}) {
    const lower = (to, why) => {
      if (to !== tier) lowered(to, why);
      tier = to;
    };
    if (this.admit) lower(this.admit(tier), 'device');
    if (this.guard && !this.fixedPixelRatio) lower(this.guard.cap(tier), 'crash');
    return tier;
  }

  /**
   * Set the tier value and emit `quality:change`. Systems and menus use
   * `ctx.game.setQuality(tier)`, which also handles the Low boundary. The tier in effect can be lower than the one asked
   * for: see `allowed`.
   * @param {{ light?: boolean }} [o] light: between Medium, High and Ultra in the middle of play. The world stays as it was built (`built`),
   *   and the systems that build it are not told: pixels, passes, shadows, cars, people and sounds change at once, the rest with the next start
   * @param {(() => void)[]} [o.turns] with `light`: a list to fill instead of telling the others now, one function for each to be called in turn
   */
  applyQuality(tier, { light = false, turns = null } = {}) {
    if (!TIERS.includes(tier)) throw new RangeError('unknown quality tier: ' + tier);
    const prev = this._quality;
    const held = !this._began && this.autoTier && this.held && this.held !== tier;
    if (held) tier = this.held;
    const step = TIERS.indexOf(tier) - TIERS.indexOf(prev);
    let reason = this.fixedPixelRatio ? 'fixed' : this.get('core.quality') === tier ? (this.get(FELL) ? 'crash' : 'player') : held ? 'held' : !this._began ? 'start'
      : step > 0 ? 'raised' : step < 0 ? 'lowered' : this.reason;
    tier = this.allowed(tier, (to, why) => { reason = why; });
    if (this.guard && !this.fixedPixelRatio) this.guard.arm(tier, (tier === 'low') !== (prev === 'low'));
    this._began = true;
    this.reason = reason;
    const same = prev === tier && (light || this._built === tier);
    this._quality = tier;
    if (!light) this._built = tier;
    if (same) return;
    const change = { quality: tier, prev };
    if (!light) {
      this._events.emit('quality:change', change);
      return;
    }
    const all = this._events.turns('quality:change', change, (owner) => !BUILDERS.has(owner));
    if (turns) turns.push(...all);
    else for (const tell of all) tell();
  }

  /** Core: every system is about to be made anew, for the present tier. */
  rebuilt() {
    this._built = this._quality;
  }
}

/** Shorter side of the screen, CSS px, of the iPhones with three device pixels per CSS pixel that are older than 2020. */
const OLD_IPHONES = [375, 414];

/**
 * Is this phone strong enough to start on `high` (docs/PHONE.md §1)? Six logical cores and a pixel ratio of 3. WebKit on
 * iOS never tells the number of cores: it answers 2 on every device, against fingerprinting (WebKit bug 132588,
 * `NavigatorBase.cpp`). There the size of the screen tells the generation: from 2020 on (4 GB of memory and more)
 * all but the smallest models are at least 390 px wide, and none is 414.
 * @param {{ cores: number, ratio: number, ua: string, width: number }} o `width`: shorter side of the screen, CSS px
 */
export function strongPhone({ cores, ratio, ua, width }) {
  if (ratio < 3) return false;
  if (/iPhone/.test(ua)) return cores >= 6 || (width >= 390 && !OLD_IPHONES.includes(width));
  return cores >= 6;
}

const screenWidth = () => (globalThis.screen ? Math.min(screen.width, screen.height) : 0);
const userAgent = () => (globalThis.navigator && navigator.userAgent) || '';

/**
 * Initial tier (DESIGN 4.7, docs/PHONE.md §1). `gpu` is the unmasked renderer string, `cores` the logical processors,
 * `pixelRatio` that of the screen (0 when unknown); `ua` and `width` are those of this browser unless given.
 */
export function initialTier({ touch, mobile, gpu, cores = 0, pixelRatio: ratio = 0, ua = userAgent(), width = screenWidth() }) {
  if (/SwiftShader|llvmpipe|Software/i.test(gpu || '')) return 'low';
  if (touch || mobile) return strongPhone({ cores, ratio, ua, width }) ? 'high' : 'low';
  return 'medium';
}

/** Device pixels per CSS pixel to render at (DESIGN 4.12). `w`, `h` in CSS px. */
export function pixelRatio({ device, maxPixelRatio, maxPixels, w, h, renderScale = 1 }) {
  return Math.min(device, maxPixelRatio, Math.sqrt(maxPixels / Math.max(w * h, 1))) * renderScale;
}

/**
 * Auto-tier decision after a window of play.
 * @param {string} tier current
 * @param {number} meanMs mean frame time of the window
 * @param {number} renderScale at the end of the window
 * @returns {string} the tier to use
 */
export function autoTier(tier, meanMs, renderScale) {
  const i = TIERS.indexOf(tier);
  if (meanMs > 28 && i > 0) return TIERS[i - 1];
  // Ultra is only ever the player's choice.
  if (meanMs < 17.6 && renderScale >= 1 && i < 2) return TIERS[i + 1];
  return tier;
}

/** Chooses the dynamic render scale: 0.6…1.0 in steps of 0.1, one change per 2 s at most. For phones see `gfx/pace.js`. */
export class RenderScaler {
  constructor() {
    this.scale = 1;
    this._time = 0;
    this._frames = 0;
    this._good = 0;
    this._patience = 2;              // calm windows needed before the next step up
    this._sinceUp = Infinity;
  }

  /** @param {number} rdt real seconds of the last frame @returns {number} the scale to use */
  frame(rdt) {
    this._time += rdt;
    this._frames++;
    if (this._time < 2) return this.scale;
    const ms = (this._time / this._frames) * 1000;
    this._time = 0;
    this._frames = 0;
    this._sinceUp++;
    if (ms > 19.5) {
      if (this._sinceUp <= 2) this._patience = Math.min(this._patience * 2, 32);   // the step up was too much
      this._good = 0;
      this.scale = Math.max(0.6, Math.round((this.scale - 0.1) * 10) / 10);
    } else if (ms < 17.6 && this.scale < 1 && ++this._good >= this._patience) {
      this._good = 0;
      this._sinceUp = 0;
      this.scale = Math.min(1, Math.round((this.scale + 0.1) * 10) / 10);
    }
    return this.scale;
  }
}

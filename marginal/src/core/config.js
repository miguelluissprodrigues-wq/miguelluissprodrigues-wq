/**
 * `ctx.config`: quality tiers with the core-owned numbers of DESIGN Appendix A, player
 * settings, and the pure logic of auto-tiering, pixel ratio and dynamic render scale.
 */
export const TIERS = ['low', 'medium', 'high', 'ultra'];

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
    shadowMapSize: 1024, shadowDistance: 200, spotLights: 2, pointLights: 2,
  },
  high: {
    lod0Radius: 350, lod1Radius: 1100, terrainStep1: 10, terrainStepFar: 25,
    maxPixelRatio: 1.5, maxPixels: 2.3e6, samples: 0, sceneTarget: true,
    shadowMapSize: 2048, shadowDistance: 300, spotLights: 4, pointLights: 4,
  },
  ultra: {
    lod0Radius: 500, lod1Radius: 1500, terrainStep1: 10, terrainStepFar: 25,
    maxPixelRatio: 2, maxPixels: 4.2e6, samples: 4, sceneTarget: true,
    shadowMapSize: 2048, shadowDistance: 400, spotLights: 4, pointLights: 4,
  },
};

/** Hysteresis of both streaming rings, metres (A.1). */
export const RING_HYSTERESIS = 40;
/** Scheduler budget in ms per frame (A.8). */
export const STREAM_BUDGET = { play: 4, loading: 12 };

const SETTINGS_KEY = 'marginal.settings';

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
    /** True while core may change the tier by itself. */
    this.autoTier = false;
    /** Dynamic render scale, 0.6…1. */
    this.renderScale = 1;
    /** Pixel ratio 1 and render scale 1 (tests and explicit quality). */
    this.fixedPixelRatio = false;
  }

  /** Current tier: 'low' | 'medium' | 'high' | 'ultra'. */
  get quality() {
    return this._quality;
  }

  /** Core-owned knobs of the current tier (see TIER_KNOBS). */
  get knobs() {
    return TIER_KNOBS[this._quality];
  }

  /** @returns {any} player setting, or `fallback` */
  get(key, fallback) {
    return key in this._settings ? this._settings[key] : fallback;
  }

  /** Store a player setting; emits `config:change { key, value, prev }`. */
  set(key, value) {
    const prev = this._settings[key];
    if (prev === value) return;
    if (value === undefined) delete this._settings[key];
    else this._settings[key] = value;
    if (this._persist) this._storage.set(SETTINGS_KEY, this._settings);
    this._events.emit('config:change', { key, value, prev });
  }

  /**
   * Set the tier value and emit `quality:change`. Systems and menus use
   * `ctx.game.setQuality(tier)`, which also handles the Low boundary.
   */
  applyQuality(tier) {
    if (!TIERS.includes(tier)) throw new RangeError('unknown quality tier: ' + tier);
    const prev = this._quality;
    if (prev === tier) return;
    this._quality = tier;
    this._events.emit('quality:change', { quality: tier, prev });
  }
}

/** Initial tier (DESIGN 4.7). `gpu` is the unmasked renderer string. */
export function initialTier({ touch, mobile, gpu }) {
  return touch || mobile || /SwiftShader|llvmpipe|Software/i.test(gpu || '') ? 'low' : 'medium';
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

/** Chooses the dynamic render scale: 0.6…1.0 in steps of 0.1, one change per 2 s at most. */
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

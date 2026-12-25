/**
 * `ctx.game`: pause, teleport, camera owner, progress, quality changes, persistence and
 * the browser-frame behaviour of DESIGN 4.12.
 */
import { TIERS } from './config.js';

const PAUSE_REASONS = ['menu', 'map', 'photo', 'blur', 'hidden', 'loading'];
const SAVE_KEY = 'marginal.save.auto';
const SAVE_VERSION = 1;
const MAX_SAVE_BYTES = 64 * 1024;

export class Game {
  constructor(ctx, systems) {
    this.ctx = ctx;
    this._systems = systems;
    this._held = new Set();
    /** 'loading' → 'title' → 'play' (the harness goes straight to 'play'). */
    this.phase = 'loading';
    /** Name of the one module allowed to write `ctx.camera`. */
    this.cameraOwner = 'debugcam';
    /** Where the game starts: `{ x, z, heading, y? }`; set before any system's `init`. */
    this.start = { x: 0, z: 0, heading: 0 };
    /** Free roam: the town as a sandbox, without story, and nothing of it is kept. Set by the title and by `?roam=1`. */
    this.roaming = false;
    /** Core's screens; see `shell.js`. */
    this.shell = null;
    /** True while an opaque screen covers the canvas: the scene is not drawn. */
    this.covered = false;
    this._unpin = false;
    this._teleports = 0;
    this._interrupts = new Map();
    this._subject = null;
    this._booted = false;
    this._changing = null;
    this._cardTimer = 0;
    /** Tier that would run better but needs every system built anew: for the next start, or when the player asks (`takeOffer`). */
    this.offer = null;
    this._turns = [];                              // of a light change under way, see `takeTurn`
    this._turned = null;
    this._turning = false;
  }

  // --- pause -------------------------------------------------------------------------

  /**
   * Hold a pause reason: 'menu' | 'map' | 'photo' | 'blur' | 'hidden' | 'loading'.
   * @returns {() => void} release; may be called more than once
   */
  pause(reason) {
    if (!PAUSE_REASONS.includes(reason)) throw new RangeError('unknown pause reason: ' + reason);
    const token = { reason };
    this._held.add(token);
    const { time, events } = this.ctx;
    if (!time.paused) {
      time.paused = true;
      events.emit('game:pause', { reason });
    }
    return () => {
      if (!this._held.delete(token) || this._held.size) return;
      time.paused = false;
      events.emit('game:resume', {});
    };
  }

  /** True while the given reason is held. */
  isPausedFor(reason) {
    for (const token of this._held) if (token.reason === reason) return true;
    return false;
  }

  // --- camera, position ----------------------------------------------------------------

  /** Name the module that writes `ctx.camera` from now on. */
  setCameraOwner(id) {
    this.cameraOwner = id;
  }

  /**
   * Tell core where the player is: `() => ({ x, z, heading, y? })`. Set by `freedrive`, later by
   * `player`; used for the saved start position, `y` to come back to a deck. Null returns to
   * the camera.
   */
  setSubject(fn) {
    this._subject = fn;
  }

  /** Current `{ x, z, heading, y? }` of the subject. */
  subject() {
    if (this._subject) return this._subject();
    const { pose } = this.ctx.debug.cam;
    return { x: pose.x, z: pose.z, heading: pose.yaw };
  }

  /**
   * Move everything to a place (S9): pauses, loads the surroundings, emits `game:teleport`,
   * resumes.
   * @param {number} x @param {number} z metres @param {number} [heading] radians
   * @param {number} [y] height of the deck to stand on, as an anchor gives it; default the ground
   * @returns {Promise<void>}
   */
  async teleport(x, z, heading = 0, y = this.ctx.world.heightAt(x, z)) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y)) throw new TypeError('teleport needs numbers');
    const { stream, systems, events } = this.ctx;
    const turn = ++this._teleports;
    const release = this.pause('loading');
    try {
      stream.setFocus(x, z);
      await (stream.manual ? stream.settle() : stream.settlePlayable());       // the rest comes while he plays
      const physics = systems.physics;
      if (physics && physics.ensureAround) await stream.drain(physics.ensureAround(x, z, 80));
      if (turn !== this._teleports) return;            // a later teleport has taken over
      events.emit('game:teleport', { x, y, z, heading });
      this._unpin = true;
    } finally {
      release();
    }
  }

  /** Core: the camera owner has written its new position; the focus may follow it again. */
  afterLateUpdate() {
    if (!this._unpin) return;
    this._unpin = false;
    this.ctx.stream.setFocus(null);
  }

  // --- progress, title, play -------------------------------------------------------------

  /** Loading progress 0…1 and the i18n key of the status line; emits `game:progress`. */
  progress(value, label) {
    this.ctx.events.emit('game:progress', { value: Math.min(Math.max(value, 0), 1), label });
  }

  /** Core: `game:ready` is out. In the game the title comes next, in the harness play. */
  loaded(title, releaseLoading) {
    this._booted = true;
    this._releaseLoading = releaseLoading;
    this._unpin = true;
    if (title) {
      this.phase = 'title';
      return;
    }
    this.phase = 'play';
    releaseLoading();
  }

  /**
   * Leave the title. Call inside a click, tap or key handler: it takes focus, asks for
   * pointer lock and runs the gesture part of the host check. Emits `core:play`.
   */
  play() {
    if (this.phase !== 'title') return;
    this.phase = 'play';
    this.focusCanvas();
    const { input } = this.ctx;
    const lock = input.device === 'kbm' ? input.requestLock() : null;
    this.ctx.debug.checkGesture(lock);
    this._releaseLoading();
    this.ctx.events.emit('core:play', {});
  }

  /** Wipe the first-paint poster away and start drawing the scene. */
  hideCard() {
    this.covered = false;
    const card = document.getElementById('card');
    if (!card) return;
    card.classList.add('gone');
    card.style.pointerEvents = 'none';
    clearTimeout(this._cardTimer);
    this._cardTimer = setTimeout(() => { card.style.display = 'none'; }, 450);
  }

  /** Bring the poster back (quit to title). */
  showCard() {
    const card = document.getElementById('card');
    if (!card) return;
    clearTimeout(this._cardTimer);                 // back to the title within the wipe: it would hide the poster again
    card.style.display = '';
    card.style.pointerEvents = '';
    card.classList.remove('gone');
    this.covered = true;
  }

  focusCanvas() {
    this.ctx.canvas.focus({ preventScroll: true });
  }

  /** Toggle fullscreen of `#app`; call inside a click handler. @returns {Promise<boolean>} in fullscreen now */
  async toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return false;
      }
      await document.getElementById('app').requestFullscreen();
      this.ctx.debug.host.fullscreen = true;
      return true;
    } catch {
      this.ctx.debug.host.fullscreen = false;
      return false;
    }
  }

  // --- interruptions (4.12) ----------------------------------------------------------------

  /** Core: the window lost focus or the page was hidden. Emits `core:interrupted { reason }`. */
  interrupt(reason) {
    if (this.phase !== 'play' || this._interrupts.has(reason)) return;
    const first = this._interrupts.size === 0;
    this._interrupts.set(reason, this.pause(reason));
    this.ctx.input.releaseLock();                 // the resume card needs a visible pointer
    if (first) this.ctx.events.emit('core:interrupted', { reason });
  }

  /** The player clicked "resume": release the 'blur' and 'hidden' pauses. */
  resumeInterrupted() {
    const held = [...this._interrupts.values()];
    this._interrupts.clear();
    for (const release of held) release();
    this.focusCanvas();
    this.ctx.systems.audio?.context?.resume?.();
  }

  // --- quality ---------------------------------------------------------------------------

  /**
   * Give the choice of the tier back to core: it goes on from the present one by the measured frame time.
   */
  autoQuality() {
    const { config } = this.ctx;
    config.set('core.quality', undefined);
    config.autoTier = !config.fixedPixelRatio;
    this.ctx.events.emit('config:change', { key: 'core.autoTier', value: true, prev: false });
  }

  /**
   * Change the quality tier. A change across the Low boundary re-initialises every system. The tier in effect afterwards can be
   * lower (`config.allowed`); when that is the present one, nothing is built again.
   *
   * Core's own choice never stops the game while it is played: between Medium, High and Ultra the change is light (`Config.applyQuality`), one
   * across the Low boundary is only offered (`offerQuality`), unless `now`. The light change takes a dozen frames, one system in each.
   * @param {'low'|'medium'|'high'|'ultra'} tier
   * @param {{ auto?: boolean, now?: boolean }} [o] auto: core's own choice; otherwise the player's, which is
   *   remembered and ends auto-tiering. now: at once, with the loading pause if it takes one
   * @returns {Promise<void>} rejects, and changes nothing, when there is no such tier
   */
  setQuality(tier, { auto = false, now = false } = {}) {
    if (!TIERS.includes(tier)) return Promise.reject(new RangeError('unknown quality tier: ' + tier));
    const { config } = this.ctx;
    if (!auto) {
      config.autoTier = false;
      config.set('core.quality', tier);
    }
    const change = async () => {
      const to = config.allowed(tier);
      if (to === config.quality && (auto || config.built === to)) {
        if (!auto) config.applyQuality(tier);      // no change, but now for another reason
        return;
      }
      const crosses = (to === 'low') !== (config.quality === 'low');
      const playing = auto && this._booted && this.phase === 'play';
      if (crosses && playing && !now) {
        this.offerQuality(to);
        return;
      }
      if (crosses && this._booted) await this.reinit(() => config.applyQuality(tier));
      else if (playing) await this._light(tier);
      else config.applyQuality(tier);
      this.offerQuality(null);
    };
    // One at a time: a reinit takes many frames.
    this._changing = (this._changing || Promise.resolve()).catch(() => {}).then(change);
    this._changing.catch(() => {});
    return this._changing;
  }

  /** The light change: every system is told in a frame of its own, or all of them together would make a pause of a quarter of a second. */
  _light(tier) {
    const { config, stream } = this.ctx;
    const turns = [];
    config.applyQuality(tier, { light: true, turns });
    this._endTurns();
    this._turns = turns;
    if (!stream || stream.manual) while (this._turns.length) this.takeTurn();      // nobody draws frames by the clock
    return this._turns.length ? new Promise((resolve) => { this._turned = resolve; }) : null;
  }

  /** During a light change: something more to do in a frame of its own, after all others. @returns {boolean} false: none is under way */
  addTurn(fn) {
    if (!this._turning) return false;
    this._turns.push(fn);
    return true;
  }

  /** Core: a frame is about to be drawn. Before it, because a new size of the canvas empties it. */
  takeTurn() {
    if (!this._turns.length) return;
    this._turning = true;
    this._turns.shift()();
    this._turning = false;
    if (!this._turns.length) this._endTurns();
  }

  _endTurns() {
    this._turns = [];
    this._turned?.();
    this._turned = null;
  }

  /**
   * A tier that would run better but needs a loading pause: the pace keeper stores it for the next start, the pause menu offers it.
   * Emits `quality:offer { tier }`. @param {string|null} tier null: no longer
   */
  offerQuality(tier) {
    if (tier === this.offer) return;
    this.offer = tier;
    this.ctx.events.emit('quality:offer', { tier });
  }

  /** The player takes the offer: the tier is changed now, core goes on choosing afterwards. @returns {Promise<void>} */
  takeOffer() {
    return this.offer ? this.setQuality(this.offer, { auto: true, now: true }) : Promise.resolve();
  }

  /**
   * Dispose and initialise every system again, keeping the saved state.
   * @param {() => void} [change] applied while no system exists; when it throws, the systems
   *   come back all the same and the promise rejects
   */
  async reinit(change = () => {}) {
    const { stream, gfx, debug } = this.ctx;
    const release = this.pause('loading');
    this._endTurns();                              // whoever was still to be told goes now
    try {
      const save = this.buildSave();
      const at = this.subject();
      this.start = { ...at };
      stream.setFocus(at.x, at.z);
      stream.reset();
      this.ctx.scheduler.clear();
      this._systems.dispose();
      let failed = null;
      try {
        change();
      } catch (error) {
        failed = { error };
      }
      this.ctx.config.rebuilt?.();
      gfx.applyTier({ rebuild: true });
      await this._systems.init();
      stream.setFrozen(false);
      this.applySave(save);
      await stream.settle();
      this._unpin = true;
      this.ctx.events.emit('game:ready', {});      // the new instances spawn on it, as at boot
      if (failed) throw failed.error;
    } catch (error) {
      debug.error('core', error, 'reinit');
      throw error;
    } finally {
      release();
    }
  }

  // --- persistence (4.11) ------------------------------------------------------------------

  /** @returns {{ v: number, t: number, systems: object }} the state of every system */
  buildSave() {
    const { systems, debug } = this.ctx;
    const { x, z, heading, y } = this.subject();
    const out = { core: { v: 1, x, z, heading } };
    if (Number.isFinite(y)) out.core.y = y;
    for (const [id, system] of Object.entries(systems)) {
      if (!system.serialize) continue;
      try {
        const part = system.serialize();
        if (part !== undefined && part !== null) out[id] = part;
      } catch (error) {
        debug.error(id, error, 'serialize');
      }
    }
    return { v: SAVE_VERSION, t: Date.now(), systems: out };
  }

  /**
   * Give every system its part, in manifest order. Parts that are unknown, malformed or
   * refused by their system are skipped with one `ui:notify`.
   */
  applySave(save) {
    if (!isSave(save)) return;
    const { systems, events, t } = this.ctx;
    let skipped = Object.keys(save.systems).filter((id) => id !== 'core' && !systems[id]);
    for (const [id, system] of Object.entries(systems)) {
      const part = save.systems[id];
      if (part === undefined || !system.deserialize) continue;
      try {
        if (!part || !Number.isInteger(part.v)) throw new Error('no version');
        system.deserialize(part);
      } catch (error) {
        console.warn(`save: part ${id} ignored:`, error);
        skipped = [...skipped, id];
      }
    }
    if (skipped.length) events.emit('ui:notify', { text: t('core.save.partial'), kind: 'warning' });
  }

  /** The start position stored in a save, or null. */
  savedStart(save) {
    const c = isSave(save) && save.systems.core;
    if (!c || ![c.x, c.z, c.heading].every(Number.isFinite)) return null;
    const { xMin, xMax, zMin, zMax } = this.ctx.world.bounds;
    if (!(c.x >= xMin && c.x <= xMax && c.z >= zMin && c.z <= zMax)) return null;
    const start = { x: c.x, z: c.z, heading: c.heading };
    if (Number.isFinite(c.y)) start.y = c.y;
    return start;
  }

  /** The autosave, or null when there is none that can be used. */
  loadSave() {
    const save = this.ctx.storage.get(SAVE_KEY);
    return isSave(save) ? save : null;
  }

  /** Write the autosave. @returns {boolean} false when it was refused or is too large */
  autosave() {
    if (this.phase !== 'play' || this.roaming) return false;
    const save = this.buildSave();
    if (JSON.stringify(save).length > MAX_SAVE_BYTES) {
      this.ctx.debug.error('core', new Error('save larger than 64 KB'), 'autosave');
      return false;
    }
    return this.ctx.storage.set(SAVE_KEY, save);
  }
}

function isSave(save) {
  return !!save && save.v === SAVE_VERSION && !!save.systems && typeof save.systems === 'object';
}

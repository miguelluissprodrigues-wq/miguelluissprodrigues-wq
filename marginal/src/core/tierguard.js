/**
 * The crash guard (docs/PHONE.md §1): a tier is on probation from the moment it is applied until ten seconds of play
 * have passed on it. When the page dies in that time (the system ends pages that take too much memory, without a word),
 * the note in the storage survives, the next session starts one tier lower, and core does not go back to the tier that
 * failed by itself for a week. The player's own choice in the menu lifts that.
 *
 * A page that is left or hidden has not crashed: the note goes with `pagehide` and `visibilitychange`.
 */
import { TIERS } from './tiers.js';

const NOTE = 'marginal.tierguard';                 // tier on probation
const FAILED = 'marginal.tierfailed';              // { tier, t }
export const PROBATION = 10;                       // seconds of play
const MEMORY = 7 * 24 * 3600 * 1000;               // ms a failure is remembered

export class TierGuard {
  /**
   * @param {object} o
   * @param {object} o.storage ctx.storage
   * @param {object} o.events ctx.events
   * @param {() => number} [o.now] ms, for tests
   * @param {(fn: () => void, ms: number) => any} [o.later] setTimeout, for tests
   * @param {object|null} [o.page] window, for tests
   */
  constructor({ storage, events, now = Date.now, later = (f, ms) => setTimeout(f, ms), page = globalThis.window }) {
    this._storage = storage;
    this._now = now;
    this._later = later;
    this._turn = 0;
    this._tier = null;                             // on probation
    this._ready = false;
    this._played = false;
    /** Tier that failed in the last session or a moment ago, null when all went well. For the notice. */
    this.fallen = null;
    const note = storage.get(NOTE);
    if (TIERS.includes(note)) this._fail(note);
    events.on('game:ready', () => { this._ready = true; this._count(); });
    events.on('core:play', () => { this._played = true; this._count(); });
    if (page && page.addEventListener) {
      const hidden = () => page.document.visibilityState === 'hidden';
      page.addEventListener('pagehide', () => storage.remove(NOTE));
      page.document.addEventListener('visibilitychange', () => {
        if (hidden()) storage.remove(NOTE);
        else if (this._tier) storage.set(NOTE, this._tier);
      });
    }
  }

  _fail(tier) {
    this.fallen = tier;
    this._storage.remove(NOTE);
    this._storage.set(FAILED, { tier, t: this._now() });
  }

  /** Highest tier core may choose by itself. */
  get ceiling() {
    const failed = this._storage.get(FAILED);
    if (!failed || !TIERS.includes(failed.tier) || !(this._now() - failed.t < MEMORY)) return TIERS[TIERS.length - 1];
    return TIERS[Math.max(0, TIERS.indexOf(failed.tier) - 1)];
  }

  /** `tier`, or the ceiling when that is lower. */
  cap(tier) {
    return TIERS[Math.min(TIERS.indexOf(tier), TIERS.indexOf(this.ceiling))];
  }

  /** The player has chosen a tier: what failed before may be tried again. */
  forgive() {
    this._storage.remove(FAILED);
  }

  /** `tier` is in effect from now on. `rebuilds`: the systems are made anew, `game:ready` will follow. */
  arm(tier, rebuilds) {
    this._tier = tier;
    this._storage.set(NOTE, tier);
    if (rebuilds) this._ready = false;
    this._count();
  }

  _count() {
    const turn = ++this._turn;
    if (!this._tier || !this._ready || !this._played) return;
    this._later(() => {
      if (turn !== this._turn) return;
      this._tier = null;
      this._storage.remove(NOTE);
    }, PROBATION * 1000);
  }

  /** The graphics context was lost in view of the player. @returns {boolean} true when a tier on probation failed by it */
  contextLost() {
    if (!this._tier) return false;
    this._fail(this._tier);
    this._tier = null;
    this._turn++;
    return true;
  }
}

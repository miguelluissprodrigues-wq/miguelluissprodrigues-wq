/**
 * The workshop: makes sounds and the notes of the radio in slices, a little in every frame, whatever else the game has to build.
 *
 * On a slow phone the queue of `ctx.scheduler` is never empty while the player moves, and work that nobody waits for stands behind the map for ever:
 * so sound has a queue and a share of the time of its own. The share follows the clock, not the frames, so that slow frames do not starve it.
 * Three-free, WebAudio-free: runs in Node.
 */

/** Ranks, first come first served within one. NOW: it should sound this moment; SOON: the first minute, the vehicle he sits in; LATER: the station that is set; IDLE: rare sounds. */
export const NOW = 0;
/** The first minute: behind what is asked for this moment, before all else, and with a larger share while the loading screen shows. */
export const BEGINNING = 0.5;
export const SOON = 1;
export const LATER = 2;
export const IDLE = 3;

/** Share of the time by rank of the first job, while he plays; never under `LEAST` ms a frame, never over `MOST`. */
const SHARE = [0.1, 0.07, 0.04, 0.025];
const LEAST = [1, 0.8, 0.5, 0.25];
const MOST = 5;
/** While nothing moves (the title, a menu): ms a frame. */
const STILL = 9;
/** While the loading screen shows, for what is wanted in the first minute (`BEGINNING`): ms a frame. */
const LOADING = 6;

/** What one long slice may cost the frames after it, at most, ms. */
const DEBT = 12;

const now = () => performance.now();

export class Workshop {
  /** @param {{ onError?: (error: Error, label: string) => void, clock?: () => number }} [o] `clock`: ms */
  constructor({ onError = () => {}, clock = now } = {}) { this._onError = onError; this._clock = clock; this._queue = []; this._credit = 0; this.spent = 0; this.longest = 0; }

  /** Jobs queued or half done. */
  get pending() { return this._queue.length; }

  /**
   * Queue a job.
   * @param {() => Generator} fn yields at least every ms of work @param {number} [rank] @param {string} [label]
   * @returns {Promise<any>} what the generator returns; undefined when it was cleared away; rejects when it threw
   */
  add(fn, rank = LATER, label = 'audio') {
    const job = { fn, gen: null, rank, label }; const promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
    promise.catch(() => {}); this._insert(job); promise.job = job; return promise;
  }

  _insert(job) { let i = this._queue.length; while (i > 0 && this._queue[i - 1].rank > job.rank) i--; this._queue.splice(i, 0, job); }

  /** Somebody is waiting for it now: the job moves up, and is not made twice. @param {Promise} promise of `add` */
  hurry(promise, rank) {
    const job = promise?.job; if (!job || job.rank <= rank) return; const i = this._queue.indexOf(job); if (i < 0) return;
    this._queue.splice(i, 1); job.rank = rank; this._insert(job);
  }

  /** ms that a frame of `dt` seconds has for sound. @param {boolean} still nothing moves: there is time @param {boolean} spare nobody else has work @param {boolean} loading the loading screen shows */
  share(dt, still = false, spare = false, loading = false) {
    if (!this._queue.length) return 0; if (still) return STILL; if (loading && this._queue[0].rank < SOON) return LOADING; const rank = Math.floor(this._queue[0].rank);
    return Math.min(Math.max(dt * 1000 * SHARE[rank] * (spare ? 3 : 1), LEAST[rank]), MOST);
  }

  /**
   * Work for so many ms. A slice cannot be cut short, and on a slow phone it is longer than the share of a frame: what it took too much is taken off the
   * next frames, so that the share holds on the average.
   */
  run(ms) {
    if (!this._queue.length || !(ms > 0)) return;
    this._credit = Math.min(this._credit + ms, Math.max(ms, this._credit)); let t = this._clock();
    while (this._credit > 0 && this._queue.length) { this._slice(this._queue[0]); const now = this._clock(); const d = now - t; t = now; this._credit -= d; this.spent += d; if (d > this.longest) this.longest = d; }
    if (this._credit < -DEBT) this._credit = -DEBT;
  }

  _slice(job) {
    try { job.gen ||= job.fn(); const r = job.gen.next(); if (!r.done) return; this._drop(job); job.resolve(r.value); } catch (e) { this._drop(job); this._onError(e, job.label); job.reject(e); }
  }

  /** The job itself may have queued one that goes before it. */
  _drop(job) { const i = this._queue.indexOf(job); if (i >= 0) this._queue.splice(i, 1); }

  /** Leave everything undone; the promises give undefined. */
  clear() { for (const job of this._queue.splice(0)) { try { job.gen?.return(); } catch { /* it is over */ } job.resolve(undefined); } }
}

const shops = new WeakMap();

/**
 * How `audio` and `radio` have their jobs run in a game: by one workshop, which `audio` drives in its `frame` hook. A scheduler that only runs when it
 * is told to (`flush()`, in tests) gets the jobs itself.
 * @param {object} ctx @returns {{ shop: Workshop|null, run(fn: () => Generator, rank: number, label: string): Promise<any>, hurry(p: Promise, rank: number): void }}
 */
export function makerOf(ctx) {
  let m = shops.get(ctx.scheduler); if (m) return m; const { scheduler } = ctx;
  if (scheduler.manual) m = { shop: null, run: (fn, rank, label) => scheduler.add(fn, { priority: Math.min(3, rank + 2), label }), hurry() {} };
  else { const shop = new Workshop({ onError: (e, label) => ctx.debug?.error?.(label.split('.')[0], e, 'job ' + label) }); m = { shop, run: (fn, rank, label) => shop.add(fn, rank, label), hurry: (p, rank) => shop.hurry(p, rank) }; }
  shops.set(scheduler, m); return m;
}

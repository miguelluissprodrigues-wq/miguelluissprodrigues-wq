/**
 * JobScheduler: `ctx.scheduler` (DESIGN 4.6). Runs generator jobs in slices of a few
 * milliseconds per frame, lowest `priority` first, first come first served within one.
 */

const now = () => performance.now();
const MAX_FLUSH_STEPS = 5e7;
const isDead = (job) => !!job.tile && job.tile.alive === false;

export class JobScheduler {
  /**
   * @param {object} [o]
   * @param {(error: Error, label: string) => void} [o.onError]
   * @param {boolean} [o.manual] true: `run()` does nothing, only `flush()` works (tests)
   */
  constructor({ onError = () => {}, manual = false } = {}) {
    this.onError = onError;
    this.manual = manual;
    this._queue = [];                // sorted by priority, then by arrival
    this._current = null;
  }

  /**
   * Queue a job.
   * @param {() => Generator} fn generator function; yield at least every 2 ms of work
   * @param {object} [o]
   * @param {number} [o.priority] 0 colliders, 1 LOD0 visuals, 2 LOD1 visuals, 3 background (default)
   * @param {string} [o.label] starts with the system id
   * @param {{ alive: boolean }} [o.tile] makes it a tile job, cancelled when the tile dies
   * @param {number} [o.q] quadrant the job builds, 0..3; with `tile`: cancelled when that
   *   quadrant changes LOD, so give it only to work on the quadrant's own LOD
   * @returns {Promise<any>} the generator's return value; undefined when cancelled; rejects
   *   when it threw (the error is also recorded, so the promise may be ignored)
   */
  add(fn, { priority = 3, label = 'job', tile = null, q = null } = {}) {
    if (typeof fn !== 'function') throw new TypeError('scheduler.add needs a generator function');
    const job = { fn, gen: null, priority, label, tile, q };
    const promise = new Promise((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
    });
    promise.catch(() => {});
    let i = this._queue.length;
    while (i > 0 && this._queue[i - 1].priority > priority) i--;
    this._queue.splice(i, 0, job);
    return promise;
  }

  /** Jobs queued or half done. */
  get pending() {
    return this._queue.length;
  }

  /** Tile jobs queued or half done; `filter(tile, q)` narrows the count. */
  tileJobs(filter = null) {
    let n = 0;
    for (const job of this._queue) {
      if (job.tile && job.tile.alive !== false && (!filter || filter(job.tile, job.q))) n++;
    }
    return n;
  }

  /** Cancel the jobs whose tile is no longer alive. The stream calls this after `tile:exit`. */
  sweep() {
    if (!this._queue.some(isDead)) return;
    for (const job of this._queue.filter(isDead)) if (job !== this._current) this._cancel(job);
  }

  /** The jobs queued or half done for one quadrant, for `cancel`. */
  quadJobs(tile, q) {
    return this._queue.filter((job) => job.tile === tile && job.q === q);
  }

  /** Cancel jobs that `quadJobs` returned: `finally` blocks run now, their promises give undefined. */
  cancel(jobs) {
    for (const job of jobs) if (job !== this._current && this._queue.includes(job)) this._cancel(job);
  }

  /** Cancel every job. */
  clear() {
    for (const job of this._queue.slice()) this._cancel(job);
  }

  /**
   * Run jobs until `budgetMs` is used up (at least one slice when anything is queued).
   * Core calls it once per frame.
   */
  run(budgetMs) {
    if (this.manual || this._current) return;
    this.sweep();
    const end = now() + budgetMs;
    while (this._queue.length) {
      this._slice(this._queue[0]);
      if (now() >= end) break;
    }
  }

  /** Run everything to completion now. Tests and loop-less runs only: it blocks. */
  flush() {
    if (this._current) throw new Error('scheduler.flush() called from inside job ' + this._current.label);
    this.sweep();
    let steps = 0;
    while (this._queue.length) {
      const job = this._queue[0];
      this._slice(job);
      if (++steps > MAX_FLUSH_STEPS) throw new Error('scheduler.flush(): job never ends: ' + job.label);
    }
  }

  /**
   * Await a promise that may itself wait for jobs, where no frame loop runs them: slices of
   * `budgetMs`, or everything queued at once without one.
   * @returns {Promise<any>} settles like `promise`
   */
  async drain(promise, budgetMs) {
    let done = false;
    const watched = promise.finally(() => { done = true; });
    watched.catch(() => {});
    await Promise.resolve();
    while (!done) {
      if (budgetMs === undefined) this.flush();
      else this.run(budgetMs);
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
    return watched;
  }

  _slice(job) {
    if (isDead(job)) {
      this._cancel(job);
      return;
    }
    this._current = job;
    try {
      if (!job.gen) {
        const r = job.fn();
        if (!r || typeof r.next !== 'function') {          // a plain function: already done
          this._finish(job);
          job.resolve(r);
          return;
        }
        job.gen = r;
      }
      const step = job.gen.next();
      if (step.done) {
        this._finish(job);
        job.resolve(step.value);
      }
    } catch (error) {
      this._finish(job);
      this.onError(error, job.label);
      job.reject(error);
    } finally {
      this._current = null;
    }
  }

  _cancel(job) {
    this._finish(job);
    if (job.gen) {
      try {
        // A `finally` block may yield; run it to the end.
        for (let r = job.gen.return(), n = 0; !r.done && n < 10000; n++) r = job.gen.next();
      } catch (error) {
        this.onError(error, job.label);
      }
    }
    job.resolve(undefined);
  }

  _finish(job) {
    const i = this._queue.indexOf(job);
    if (i >= 0) this._queue.splice(i, 1);
  }
}

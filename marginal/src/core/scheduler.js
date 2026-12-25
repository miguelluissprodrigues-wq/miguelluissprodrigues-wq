/**
 * JobScheduler: `ctx.scheduler` (DESIGN 4.6). Runs generator jobs in slices of a few
 * milliseconds per frame.
 *
 * Two queues in one list. The **world**: tile jobs and jobs of priority 0 and 1. They go by rank, that is by the distance of their
 * tile or quadrant from the player, less what lies ahead of him (`focus`), so that work queued long ago far away does not keep
 * what he is driving into waiting. What he has driven past comes after everything that lies ahead. A tile's LOD1 comes just before its first quadrant, which is not shown without it (S5). Without
 * a focus the priority decides, then who came first. The **background**: everything else (sounds, radio, far field, models), by priority,
 * a level better for every `AGE` seconds of waiting, and among equals the system that has had the least time. It gets a fixed share
 * of the time while the world waits, or on a slow phone it would never run at all.
 */

const now = () => performance.now();
const MAX_FLUSH_STEPS = 5e7;
const isDead = (job) => !!job.tile && job.tile.alive === false;
/** What a quadrant can do without for a while, such as its decals: it waits behind the work for all others by design. */
const decoration = (job) => job.q !== null && job.q !== undefined && job.priority > 1;
/** Metres. `base` by priority: whole tiles (half their distance counts) and those that belong to no tile; `begun`: bonus of a job half done;
 * `passed`: what lies behind him while he moves and is farther than `beside`. */
const RANK = { grid: -60, tile: -10, late: 150, begun: 40, passed: 300, beside: 120, world: [-1000, 60] };
const AHEAD = 0.35;                    // so much nearer counts what lies straight ahead at speed, farther what lies behind
const FAST = 20;                       // m/s: "at speed"
const NEAR = 350;                      // rank up to which the world waits urgently
const SHARE = { near: 0.2, far: 0.5 }; // of the time, for the background, while the world waits
const DEBT = 12;                       // ms that one long slice of the background may cost it later, at most
const AGE = 20;                        // s

/** Distance from a point to the rectangle of a tile, or of one of its quadrants. The way to it is left in `TO`, and that to its middle. */
const TO = { x: 0, z: 0, midX: 0, midZ: 0 };
function reach(x, z, tile, q) {
  let { x0, z0, x1, z1 } = tile;
  if (q !== null && q !== undefined) {
    const hx = (x1 - x0) / 2; const hz = (z1 - z0) / 2;
    if (q & 1) x0 += hx; else x1 -= hx;
    if (q >> 1) z0 += hz; else z1 -= hz;
  }
  TO.x = x < x0 ? x0 - x : x > x1 ? x1 - x : 0;
  TO.z = z < z0 ? z0 - z : z > z1 ? z1 - z : 0;
  TO.midX = (x0 + x1) / 2 - x;
  TO.midZ = (z0 + z1) / 2 - z;
  return Math.sqrt(TO.x * TO.x + TO.z * TO.z);
}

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
    this._next = null;               // the job that goes on, while nothing has changed
    this._credit = 0;                // ms the background may run although the world waits
    this._used = new Map();          // system → ms its background jobs have had
    this._begun = new WeakMap();     // tile → a bit for each quadrant and one for the whole tile: a job of it has run
    this._at = null;                 // { x, z, vx, vz }: see `focus`
  }

  /**
   * Where the player is and how fast he moves, m and m/s: ranks every tile job anew. The stream calls it as he moves.
   */
  focus(x, z, vx = 0, vz = 0) {
    const at = this._at ||= { x: 0, z: 0, vx: 0, vz: 0 };
    at.x = x; at.z = z; at.vx = vx; at.vz = vz;
    for (const job of this._queue) job.rank = this._rank(job);
    this._next = null;
  }

  _rank(job) {
    const { tile, q, priority } = job;
    if (!tile) return this._at ? RANK.world[priority] ?? priority * 1000 : priority * 1000;
    if (!this._at || !Number.isFinite(tile.x0)) return priority * 1000;
    const { x, z, vx, vz } = this._at;
    let d = job.distance = reach(x, z, tile, q);
    const v = Math.sqrt(vx * vx + vz * vz);
    const passed = job.passed = v > 1 && d > RANK.beside && TO.midX * vx + TO.midZ * vz < 0;
    const after = job.after + (passed ? RANK.passed : 0);
    if (d > 1 && v > 1) d *= 1 - (AHEAD * Math.min(1, v / FAST) * (TO.x * vx + TO.z * vz)) / (d * v);
    if (q !== null && q !== undefined) return d + (priority > 1 ? RANK.late : priority < 1 ? RANK.grid : 0) + after;
    return d / 2 + (priority < 1 ? RANK.grid : RANK.tile) + after;
  }

  /**
   * Queue a job.
   * @param {() => Generator} fn generator function; yield at least every 2 ms of work
   * @param {object} [o]
   * @param {number} [o.priority] 0 colliders, 1 LOD0 visuals, 2 LOD1 visuals, 3 background (default), 4 what is only nice to have:
   *   when nothing for the world waits. Of a quadrant's jobs those with 2 come late: decals, second versions
   * @param {number} [o.after] metres by which a tile job counts as farther away than it is: work that can wait
   * @param {string} [o.label] starts with the system id
   * @param {{ alive: boolean }} [o.tile] makes it a tile job, cancelled when the tile dies
   * @param {number} [o.q] quadrant the job builds, 0..3; with `tile`: cancelled when that
   *   quadrant changes LOD, so give it only to work on the quadrant's own LOD
   * @returns {Promise<any>} the generator's return value; undefined when cancelled; rejects
   *   when it threw (the error is also recorded, so the promise may be ignored)
   */
  add(fn, { priority = 3, label = 'job', tile = null, q = null, after = 0 } = {}) {
    if (typeof fn !== 'function') throw new TypeError('scheduler.add needs a generator function');
    const job = { fn, gen: null, priority, label, tile, q, after, rank: 0, distance: Infinity, passed: false, at: now(), world: !!tile || priority < 2 };
    job.rank = this._rank(job);
    this._next = null;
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

  /**
   * Seconds that the oldest job for something within `radius` metres of the focus, has waited; 0 when there is none. Not counted: what he has passed,
   * and the jobs of a quadrant with priority 2, which wait for all others by design.
   */
  waiting(radius) {
    let first = Infinity;
    for (const job of this._queue) if (job.tile && !job.passed && !decoration(job) && job.distance <= radius && job.at < first) first = job.at;
    return first === Infinity ? 0 : (now() - first) / 1000;
  }

  /** Has any job of a quadrant run, or without `q` any job of the tile or of a quadrant of it? */
  begun(tile, q = null) {
    const bits = this._begun.get(tile) || 0;
    return q === null || q === undefined ? bits !== 0 : (bits & (1 << q)) !== 0;
  }

  /** The tile jobs queued or half done, as `{ tile, q, distance }` (m, as of the last `focus`). Read only. */
  tileWork() {
    return this._queue.filter((job) => job.tile);
  }

  /** Lowest rank of the work for the world that waits, about metres; Infinity: there is none, or only the background. */
  get nearest() {
    let least = Infinity;
    for (const job of this._queue) if (job.world && job.rank < least) least = job.rank;
    return least;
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
    let t = now();
    const end = t + budgetMs;
    this._credit += budgetMs * (this.nearest < NEAR ? SHARE.near : SHARE.far);
    this._next = null;
    while (this._queue.length) {
      const job = this._next ||= this._choose(this._credit > 0);
      this._slice(job);
      const t1 = now();
      if (!job.world) {
        this._credit -= t1 - t;
        const system = job.label.split('.')[0];
        this._used.set(system, (this._used.get(system) || 0) + t1 - t);
        if (this._credit <= 0) this._next = null;
      }
      t = t1;
      if (t >= end) break;
    }
    this._credit = Math.min(Math.max(this._credit, -DEBT), budgetMs);
  }

  /** The job whose turn it is. @param {boolean} due the background may go before the world */
  _choose(due) {
    let world = null;
    let first = Infinity;
    let idle = null;
    let level = Infinity;
    let had = Infinity;
    const t = now();
    for (const job of this._queue) {
      if (job.world) {
        const rank = job.rank - (job.gen && this._at ? RANK.begun : 0);
        if (rank < first) { first = rank; world = job; }
      } else if (due || !world) {
        if (job.priority > 3 && world) continue;                // what is only nice to have waits for the world
        const l = Math.max(job.priority - Math.floor((t - job.at) / 1000 / AGE), job.priority > 3 ? 4 : 0);
        const used = job.gen ? -1 : this._used.get(job.label.split('.')[0]) || 0;       // what is begun is finished first
        if (l < level || (l === level && used < had)) { level = l; had = used; idle = job; }
      }
    }
    return (due && idle && (idle.priority < 4 || !world)) ? idle : world || idle;
  }

  /** Run everything to completion now. Tests and loop-less runs only: it blocks. */
  flush() {
    if (this._current) throw new Error('scheduler.flush() called from inside job ' + this._current.label);
    this.sweep();
    this._next = null;
    let steps = 0;
    while (this._queue.length) {
      const job = this._next ||= this._choose(false);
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
        if (job.tile) this._begun.set(job.tile, (this._begun.get(job.tile) || 0) | (1 << (job.q ?? 4)));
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
    this._next = null;
    const i = this._queue.indexOf(job);
    if (i >= 0) this._queue.splice(i, 1);
  }
}

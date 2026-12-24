/**
 * Who gets what a dent needs to know of a model (`settle.js`), and for how long it is kept: up to 0.2 s of work and 2.4 MB for one model, so it is
 * made for a vehicle that has been hit, and ahead of the first dent only for the one that is driven, in frames that have nothing else to build.
 * A vehicle that is hit before has a table for its dents alone first, a tenth to a third of the work, so that its plate and lamps are in
 * their place within a few frames. Three-free.
 */
import { settlingSteps } from './settle.js';

/** For so many models it is kept: those dented or driven last. */
export const KEPT = 3;
/** ms of a quiet frame for work ahead. */
const QUIET = 1;

export class Settled {
  /** @param {{ add: Function, pending: number, manual: boolean }} scheduler */
  constructor(scheduler) { this.scheduler = scheduler; this.models = []; this.asked = new Set(); this.early = null; this.closed = false; }

  /** There is a dent: have `m.settling` made, once. What was done ahead counts. @param {object} m a model */
  ask(m) {
    if (m.settling || this.asked.has(m)) return;
    this.asked.add(m);
    const self = this; const steps = this.early?.m === m ? this.early.steps : settlingSteps(m);
    if (this.early?.m === m) this.early = null;
    this.scheduler.add(function* () {
      try { self._done(m, yield* steps); } finally { self.asked.delete(m); }
    }, { priority: 3, label: 'vehicles.dents' });
  }

  /**
   * A table for the dents of one vehicle alone, until `m.settling` is there. One job at a time; dents that come after it has begun have the next.
   * @param {{ local: object|null, covers: number, asked: boolean }} own takes the table as `local`, and the number of its last dent as `covers`
   * @param {object} m the model @param {() => { zones: object[], last: number }} dents asked for when the work begins
   * @param {boolean} urgent the player looks at it
   */
  patch(own, m, dents, urgent) {
    if (own.asked || m.settling) return;
    own.asked = true;
    const self = this;
    this.scheduler.add(function* () {
      try {
        const { zones, last } = dents();
        if (m.settling || self.closed || !zones.length) return;
        const table = yield* settlingSteps(m, zones);
        own.local = table; own.covers = last;
      } finally { own.asked = false; }
    }, { priority: urgent ? 1 : 3, label: 'vehicles.dents' });
  }

  /**
   * There is no dent yet, but this one is driven: call it every frame. It works for a moment when no job waits, and never stands in the queue itself.
   */
  ahead(m) {
    if (m.settling || this.asked.has(m) || this.scheduler.pending > 0 || this.scheduler.manual) return;
    if (this.early?.m !== m) this.early = { m, steps: settlingSteps(m) };
    const end = performance.now() + QUIET;
    do {
      const r = this.early.steps.next();
      if (r.done) { this.early = null; this._done(m, r.value); return; }
    } while (performance.now() < end);
  }

  _done(m, settling) {
    if (this.closed) return;
    m.settling = settling;
    this.used(m);
  }

  /** `m.settling` serves now: that of the model that has not for longest goes. A dent that comes later has it made again. */
  used(m) {
    const { models } = this; const i = models.indexOf(m);
    if (i >= 0) models.splice(i, 1);
    models.push(m);
    while (models.length > KEPT) models.shift().settling = null;
  }

  dispose() { this.closed = true; this.early = null; this.models.length = 0; }
}

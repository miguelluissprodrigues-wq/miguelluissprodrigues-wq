/**
 * The alert as a state machine: level 0…5, seen or searched for, the bar, the zone, the mayhem that carries it further. Three-free,
 * no clock and no world of its own: `tick` moves it on.
 */
import { CRIMES, HEAT } from '../../content/police.js';

export class HeatState {
  /** @param {{ onChange?: (level: number, prev: number, reason: string) => void, tune?: object }} [o] */
  constructor({ onChange = () => {}, tune = HEAT } = {}) {
    this.tune = tune;
    this.onChange = onChange;
    this.level = 0;
    /** 'clear' | 'seen' | 'search' */
    this.state = 'clear';
    /** 1 → 0 while they search. */
    this.bar = 0;
    /** Where they look: `{ x, z, r }`, null unless `search`. */
    this.zone = null;
    this.last = { x: 0, z: 0 };
    this.mayhem = 0;
    this.floor = 0;
    this.locked = null;
    this.hidden = false;
    this.unseen = Infinity;
    /** Something was done for which a stop at level 1 is no matter of words. */
    this.arrestable = false;
  }

  _to(level, reason) {
    const prev = this.level;
    const next = this.locked ?? Math.max(this.floor, Math.min(5, level));
    if (next === 0) { this.state = 'clear'; this.bar = 0; this.zone = null; this.mayhem = 0; this.arrestable = false; }
    if (next === prev) return prev;
    this.level = next;
    if (next > 0 && prev === 0) { this.state = 'search'; this.bar = 1; this.unseen = Infinity; }
    if (next > prev) { this.mayhem = Math.max(this.mayhem, this.tune.mayhem[next]); this.bar = 1; }
    this._zone();
    this.onChange(next, prev, reason);
    return next;
  }

  /**
   * A crime somebody in authority knows of.
   * @param {string} kind of `CRIMES` @param {{ x: number, z: number, seen?: boolean }} at `seen`: by the police themselves
   * @returns {number} the level now
   */
  crime(kind, { x, z, seen = false }) {
    const c = CRIMES[kind];
    if (!c) throw new RangeError('heat: no crime ' + kind);
    if (c.arrest || c.level >= 2) this.arrestable = true;
    this.mayhem += c.points;
    let level = Math.max(this.level, c.level);
    while (level < c.cap && this.mayhem >= this.tune.mayhem[level + 1]) level++;
    this.last.x = x; this.last.z = z;
    this._to(level, kind);
    if (seen) this._see();
    else if (this.state === 'search') { this.bar = 1; this._zone(); }
    return this.level;
  }

  _see() { if (!this.level) return; this.state = 'seen'; this.unseen = 0; this.bar = 1; this.zone = null; }

  _zone() {
    if (this.state !== 'search') { this.zone = null; return; }
    const r = this.tune.zone[this.level] * (this.tune.shrink + (1 - this.tune.shrink) * this.bar);
    if (this.zone) { this.zone.x = this.last.x; this.zone.z = this.last.z; this.zone.r = r; } else this.zone = { x: this.last.x, z: this.last.z, r };
  }

  /** Do any of them have him in sight, and where? Once a tick. */
  sight(seen, x, z) {
    if (!this.level) return;
    if (seen) { this.last.x = x; this.last.z = z; this._see(); }
  }

  /** @param {number} h s @param {number} x @param {number} z where the player really is */
  tick(h, x, z) {
    const { tune } = this;
    this.mayhem = Math.max(tune.mayhem[this.level], this.mayhem - tune.cool * h);
    if (!this.level) return;
    if (this.state === 'seen') {
      this.unseen += h;
      if (this.unseen > tune.lost) { this.state = 'search'; this.bar = 1; this._zone(); }
      return;
    }
    if (this.locked !== null) { this._zone(); return; }
    const out = this.zone && Math.hypot(x - this.zone.x, z - this.zone.z) > this.zone.r;
    this.bar -= (h / tune.search[this.level]) * (this.hidden ? tune.hidden : out ? tune.outside : tune.inside);
    if (this.bar > 0) { this._zone(); return; }
    if (this.floor > 0) { this.bar = 1; this._to(this.floor, 'escaped'); this._zone(); return; }
    this._to(0, 'escaped');
  }

  /** Over at once. An arrest and a knock-out end what missions hold, too. @returns {number} the level now */
  clear(reason = 'cleared') {
    if (reason === 'arrest' || reason === 'down') { this.floor = 0; this.locked = null; }
    this.mayhem = 0;
    return this._to(0, reason);
  }

  /** Not below this while a mission says so; 0 ends it (what there is runs out by the search). */
  setFloor(level) { this.floor = whole(level); if (this.level < this.floor) this._to(this.floor, 'floor'); }

  /** Exactly this, whatever happens; null ends it. */
  lock(level) { this.locked = level === null ? null : whole(level); if (this.locked !== null) this._to(this.locked, 'lock'); }

  /** New paint. @returns {boolean} whether it helped: not in sight, and not above level 2 */
  respray() {
    if (!this.level || this.state === 'seen' || this.level > this.tune.respray || this.locked !== null || this.floor) return false;
    this.clear('respray');
    return true;
  }
}

function whole(level) {
  if (!Number.isInteger(level) || level < 0 || level > 5) throw new RangeError('heat: level ' + level);
  return level;
}

/** Calls to the police that are under way. */
export class Reports {
  /** @param {(report: object) => void} done the call has come through */
  constructor(done) { this.done = done; this.list = []; }

  /** @param {{ kind: string, x: number, z: number }} crime */
  add({ kind, x, z }) {
    const c = CRIMES[kind];
    if (this.list.some((r) => r.kind === kind && Math.hypot(r.x - x, r.z - z) < 30)) return false;
    this.list.push({ kind, x, z, left: c.delay ?? 6, gone: c.gone ?? 80 });
    return true;
  }

  tick(h, x, z) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      r.left -= h;
      if (r.left > 0) continue;
      this.list.splice(i, 1);
      if (Math.hypot(r.x - x, r.z - z) <= r.gone) this.done(r);
    }
  }

  clear() { this.list.length = 0; }
}

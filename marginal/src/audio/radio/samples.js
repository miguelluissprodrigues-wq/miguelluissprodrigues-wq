/** The rendered notes of all instruments: made in the background when a piece needs them, let go when others need the room. */
import { INSTRUMENTS, hall, hertz } from './instruments.js';
import { toBuffer } from '../bank/index.js';

/** Most bytes of rendered buffers, the hall included. */
export const ROOM = 11.5e6;

export class Samples {
  /** @param {(fn: () => Generator, label: string, idle?: boolean) => Promise<any>} run how jobs are run @param {{ wrap?: Function, room?: number }} [o] `wrap(channels, rate) → AudioBuffer` */
  constructor(run, { wrap = toBuffer, room = ROOM } = {}) { this._run = run; this._wrap = wrap; this._room = room; this._have = new Map(); this._wanted = new Map(); this._keep = new Set(); this._use = 0; this.bytes = 0; this.highest = 0; this.impulse = null; this._rate = 0; this._idle = false; this.failed = 0; }

  /** Run jobs elsewhere from now on; those under way are forgotten, but what they still bring is kept. */
  use(run) { this._run = run; this._wanted.clear(); this._rate = this.impulse ? this._rate : 0; }

  /** @returns {{ buffer: AudioBuffer, start?: number, end?: number }|null} */
  get(id, pitch) { const s = this._have.get(`${id}:${pitch}`); if (!s) return null; s.used = ++this._use; return s; }
  /** Are they all there? @param {Iterable<string>} keys `'instrument:pitch'` */
  ready(keys) { for (const k of keys) if (!this._have.has(k)) return false; return true; }
  get pending() { return this._wanted.size; }
  get count() { return this._have.size; }

  /** What must stay: the notes of the pieces that play and come next. The rest goes, longest unused first, when room is needed. */
  keep(...sets) { this._keep = new Set(['static:60', ...sets.flatMap((s) => [...s])]); }

  /** Have them made. @param {Iterable<string>} keys @param {boolean} [idle] when nothing else is to be done: whoever asks again without it is served first */
  want(keys, idle = false) {
    for (const key of keys) {
      const w = this._wanted.get(key); if (this._have.has(key) || (w && (idle || !w.idle))) continue;
      if (w && this._run.hurry) { w.idle = false; this._run.hurry(w.promise); continue; } const [id, pitch] = key.split(':'); const inst = INSTRUMENTS[id]; const self = this; const mine = { idle, promise: null }; const done = () => { if (self._wanted.get(key) === mine) self._wanted.delete(key); }; this._wanted.set(key, mine);
      mine.promise = this._run(function* () { if (self._have.has(key)) return; const r = yield* inst.make(inst.sr, hertz(Number(pitch)), Number(pitch) * 7 + id.length); yield; self._put(key, { buffer: self._wrap(r.channels, inst.sr), start: r.start, end: r.end, bytes: r.channels.length * r.channels[0].length * 4, used: ++self._use }); }, 'radio.' + id, idle); mine.promise.then(done, () => { this.failed++; done(); });
    }
  }

  _put(key, s) {
    if (this._have.has(key)) return;
    if (this.bytes + s.bytes > this._room) for (const [k, o] of [...this._have].sort((a, b) => a[1].used - b[1].used)) { if (this.bytes + s.bytes <= this._room) break; if (this._keep.has(k)) continue; this._have.delete(k); this.bytes -= o.bytes; }
    this._have.set(key, s); this.bytes += s.bytes; this.highest = Math.max(this.highest, this.bytes);
  }

  /** Have the hall made for this sample rate; `impulse` is the buffer when it is done. */
  wantHall(rate, idle = false) {
    if (this._rate === rate && (idle || this.impulse || !this._idle)) return;
    if (this._rate === rate && this._run.hurry && this._hall) { this._idle = false; this._run.hurry(this._hall); return; } this._rate = rate; this._idle = idle; if (this.impulse) this.bytes -= this.impulse.bytes; this.impulse = null; const self = this;
    this._hall = this._run(function* () { if (self._rate !== rate || self.impulse) return; const c = yield* hall(rate); yield; if (self._rate !== rate || self.impulse) return; const bytes = 8 * c[0].length; self.impulse = { buffer: self._wrap(c, rate), bytes, rate }; self.bytes += bytes; self.highest = Math.max(self.highest, self.bytes); }, 'radio.hall', idle); this._hall.catch(() => { this._rate = 0; });
  }
}

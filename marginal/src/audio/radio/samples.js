/** The rendered notes of all instruments: made in the background when a piece needs them, let go when others need the room. */
import { INSTRUMENTS, hall, hertz } from './instruments.js';
import { toBuffer } from '../bank/index.js';

/** Most bytes of rendered buffers, the hall included. */
export const ROOM = 11.5e6;

export class Samples {
  /** @param {(fn: () => Generator, label: string) => Promise<any>} run how jobs are run @param {{ wrap?: Function, room?: number }} [o] `wrap(channels, rate) → AudioBuffer` */
  constructor(run, { wrap = toBuffer, room = ROOM } = {}) { this._run = run; this._wrap = wrap; this._room = room; this._have = new Map(); this._wanted = new Set(); this._keep = new Set(); this._use = 0; this.bytes = 0; this.highest = 0; this.impulse = null; this._rate = 0; this.failed = 0; }

  /** Run jobs elsewhere from now on; those under way are forgotten. */
  use(run) { this._run = run; this._wanted.clear(); this._rate = this.impulse ? this._rate : 0; }

  /** @returns {{ buffer: AudioBuffer, start?: number, end?: number }|null} */
  get(id, pitch) { const s = this._have.get(`${id}:${pitch}`); if (!s) return null; s.used = ++this._use; return s; }
  /** Are they all there? @param {Iterable<string>} keys `'instrument:pitch'` */
  ready(keys) { for (const k of keys) if (!this._have.has(k)) return false; return true; }
  get pending() { return this._wanted.size; }
  get count() { return this._have.size; }

  /** What must stay: the notes of the pieces that play and come next. The rest goes, longest unused first, when room is needed. */
  keep(...sets) { this._keep = new Set(['static:60', ...sets.flatMap((s) => [...s])]); }

  want(keys) {
    for (const key of keys) {
      if (this._have.has(key) || this._wanted.has(key)) continue; this._wanted.add(key); const [id, pitch] = key.split(':'); const inst = INSTRUMENTS[id]; const self = this; const done = () => self._wanted.delete(key);
      this._run(function* () { const r = yield* inst.make(inst.sr, hertz(Number(pitch)), Number(pitch) * 7 + id.length); yield; self._put(key, { buffer: self._wrap(r.channels, inst.sr), start: r.start, end: r.end, bytes: r.channels.length * r.channels[0].length * 4, used: ++self._use }); }, 'radio.' + id).then(done, () => { this.failed++; done(); });
    }
  }

  _put(key, s) {
    if (this._have.has(key)) return;
    if (this.bytes + s.bytes > this._room) for (const [k, o] of [...this._have].sort((a, b) => a[1].used - b[1].used)) { if (this.bytes + s.bytes <= this._room) break; if (this._keep.has(k)) continue; this._have.delete(k); this.bytes -= o.bytes; }
    this._have.set(key, s); this.bytes += s.bytes; this.highest = Math.max(this.highest, this.bytes);
  }

  /** Have the hall made for this sample rate; `impulse` is the buffer when it is done. */
  wantHall(rate) {
    if (this._rate === rate) return; this._rate = rate; if (this.impulse) this.bytes -= this.impulse.bytes; this.impulse = null; const self = this;
    this._run(function* () { const c = yield* hall(rate); yield; if (self._rate !== rate) return; const bytes = 8 * c[0].length; self.impulse = { buffer: self._wrap(c, rate), bytes }; self.bytes += bytes; self.highest = Math.max(self.highest, self.bytes); }, 'radio.hall').catch(() => { this._rate = 0; });
  }
}

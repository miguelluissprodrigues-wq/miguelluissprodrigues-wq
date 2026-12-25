/**
 * The player's own store on the hosting page, where there is one: a copy of each slot that follows him to other devices. Everything here may be missing, late or refused, and
 * the game never waits for it.
 *
 * Rules (notes of the host): nothing is written before a read has answered from the server; each write is preceded by a read; one call at a time; a call that takes more than
 * ten seconds counts as unanswered. Time comes through `tick`, so tests need no clock.
 */
import { SLOTS, check, pack, unpack, usable } from './format.js';
import { decide } from './rules.js';

export const LIMIT = 10;                 // s a call may take
export const DEBOUNCE = 3;               // s without another save before one is copied
export const APART = 20;                 // s between two writes
const RETRY = [5, 15, 60, 300];          // s after a call that failed; then it is given up for this session
const ORDER = ['auto', '1'];              // the question about the autosave comes first

export class Cloud {
  /**
   * @param {{ storage: object, since: number|null, on: { state?: () => void, ask?: (save: object, slot: string) => void, take?: (slot: string, save: object) => void } }} o
   *   `since`: stamp of the save this session began from. `ask`: a save of another device that he must choose for or against with `answer`: a newer autosave, or a slot of his own
   *   that differs from the one here. `take`: his own slot comes from there, because there is none here
   */
  constructor({ storage, since, on }) {
    Object.assign(this, { storage, since, on });
    /** 'off' no such host · 'waiting' for the host · 'reading' · 'on' · 'asking' · 'newer' a later version of the game has saved there · 'refused' given up. A question about his own slot is no state: see `offerOf` */
    this.state = 'off';
    this.slots = {}; this.calls = 0; this.turn = 0;
    /** Slots whose save here was spoilt, or of a later version: what is written here since then does not come from the copy there, so that copy is not known. */
    this.lost = new Set();
    this._call = null;
  }

  /** The save of another device for a slot, while he has not chosen. @returns {object|null} */
  offerOf(slot) { return this.slots[slot]?.offer ?? null; }
  get offer() { return this.offerOf('auto'); }

  /** Is what is written into this slot kept there? @returns {boolean} */
  keeps(slot) { const s = this.slots[slot]; return Boolean(s?.read && !s.held && !s.tries); }

  /** Before anything is written over a save that cannot be used: remember that it was one. Also without a host, which may be there the next time. */
  _look() {
    const known = this.storage.get('save.copies') ?? {};
    this.lost = new Set(Array.isArray(known.lost) ? known.lost : []);
    const n = this.lost.size;
    for (const [slot, { key }] of Object.entries(SLOTS)) if (this.storage.has(key) && !usable(this.storage.get(key))) this.lost.add(slot);
    if (this.lost.size !== n) this.storage.set('save.copies', { ...known, lost: [...this.lost] });
  }

  _to(state) { if (state === this.state) return; this.state = state; this.on.state?.(); }

  /** @param {(name: string) => Promise<object|null>} use `window.claude.use` */
  start(use) {
    const turn = ++this.turn;
    this.slots = {}; this._call = null; this._look();
    if (typeof use !== 'function') { this._to('off'); return; }
    this._to('waiting');
    // No limit here: the host may take a minute to say no.
    this.opening = (async () => {
      const [db, user] = await Promise.all([use('db'), use('user')]);
      const id = db && user ? await user.id() : null;
      if (turn !== this.turn) return;
      if (!id) { this._to('off'); return; }
      const known = this.storage.get('save.copies');
      const bases = known && known.id === id ? known : {};
      this.id = id;
      for (const [slot, { doc, key }] of Object.entries(SLOTS)) {
        this.slots[slot] = {
          slot, doc: db.doc(`data/users/${id}/${doc}`), base: Number.isFinite(bases[slot]) && !this.lost.has(slot) ? bases[slot] : null, want: usable(this.storage.get(key)), offer: null, wait: 0, tries: 0, read: false, last: Infinity, held: false,
        };
      }
      this._to('reading');
      this.tick(0);
    })().catch(() => { if (turn === this.turn) this._to('off'); });
  }

  /** A slot was written here: copy it when it is quiet. */
  queue(slot, save) {
    const s = this.slots[slot]; if (!s || !usable(save)) return;
    s.want = save;
    s.wait = Math.max(s.tries ? s.wait : DEBOUNCE, APART - s.last);
  }

  /** The page goes away: what waits goes now, as far as the browser lets it. */
  flush() { for (const s of Object.values(this.slots)) if (s.read && s.want && !s.tries) s.wait = 0; this.tick(0); }

  /** Every frame, real seconds. */
  tick(dt) {
    if (this.state === 'off' || this.state === 'waiting') return;
    if (this._call && (this._call.left -= dt) <= 0 && !this._call.late) { this._call.late = true; this._call.expire?.(); }
    for (let i = 0; i < ORDER.length; i++) {
      const s = this.slots[ORDER[i]];
      s.last += dt; s.wait -= dt;
      if (!this._call && !s.held && s.wait <= 0 && (!s.read || s.want)) void this._serve(s);
    }
  }

  /** One slot: read, and write if there is something and nobody objects. */
  async _serve(s) {
    const { turn } = this;
    try {
      const snap = await this._timed(s.doc.get(), true);
      if (turn !== this.turn) return;
      if (snap.metadata?.fromCache) throw new Error('not from the server');
      const there = snap.exists ? unpack(snap.data()) : { t: null, save: null, newer: false };
      s.read = true;
      if (there.newer) { s.held = true; this._to('newer'); return; }
      const cloud = there.save ? there.t : null;             // what cannot be read is no save
      const what = decide({ cloud, local: s.want?.t ?? null, base: s.base, since: s.slot === 'auto' && !this.lost.has('auto') ? this.since : null });
      if (what === 'ask' && (s.slot === 'auto' || check(this.storage.get(SLOTS[s.slot].key)) !== 'bad')) {
        s.held = true; s.offer = there.save; s.tries = 0;
        if (s.slot === 'auto') this._to('asking'); else this._read();
        this.on.ask?.(there.save, s.slot);
        return;
      }
      if (what === 'ask') {                                  // his own slot, and nothing here to lose
        s.want = null; this._base(s, cloud); this.on.take?.(s.slot, there.save);
      } else if (what === 'none' || what === 'same') {
        s.want = null; if (what === 'same') this._base(s, cloud);
      } else {
        const save = s.want;
        await this._timed(s.doc.set(pack(save)), false);
        if (turn !== this.turn) return;
        s.last = 0; this._base(s, save.t);
        if (s.want === save) s.want = null;
      }
      s.tries = 0; this._read();
    } catch {
      if (turn !== this.turn) return;
      s.wait = RETRY[s.tries++] ?? Infinity;
      if (s.wait === Infinity) { s.held = true; this._to('refused'); }
    }
  }

  _read() { if (this.state === 'reading' && Object.values(this.slots).every((o) => o.read)) this._to('on'); }

  /**
   * One call at a time. A read that takes too long is given up and its answer ignored; a write may still arrive, so nothing else is sent until it has ended.
   */
  _timed(promise, read) {
    this.calls++;
    const call = this._call = { left: LIMIT, late: false, expire: null };
    const end = () => { if (this._call === call) this._call = null; };
    return new Promise((resolve, reject) => {
      if (read) call.expire = () => { end(); reject(new Error('no answer')); };
      promise.then((v) => { end(); resolve(v); }, (e) => { end(); reject(e); });
    });
  }

  _base(s, t) {
    s.base = t; this.lost.delete(s.slot);
    const bases = Object.fromEntries(Object.values(this.slots).filter((o) => o.base !== null).map((o) => [o.slot, o.base]));
    this.storage.set('save.copies', { id: this.id, ...bases, ...(this.lost.size ? { lost: [...this.lost] } : {}) });
  }

  /** The player has chosen between his save here and `offerOf(slot)`. @param {'cloud'|'local'} which @param {'auto'|'1'} [slot] @returns {object|null} the save to go on with */
  answer(which, slot = 'auto') {
    const save = this.offerOf(slot); const s = this.slots[slot]; if (!save) return null;
    s.offer = null; s.held = false;
    this._base(s, save.t);
    if (which === 'cloud') s.want = null; else { s.want = usable(this.storage.get(SLOTS[slot].key)); s.wait = 0; }
    if (slot !== 'auto') return which === 'cloud' ? save : null;
    this.since = Math.max(this.since ?? 0, save.t);
    this._to(Object.values(this.slots).every((o) => o.read) ? 'on' : 'reading');
    return which === 'cloud' ? save : null;
  }
}

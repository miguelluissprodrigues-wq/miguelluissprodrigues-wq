/**
 * The player's own store on the hosting page, where there is one: a copy of each slot that follows him to other devices. Everything here may be missing, late or refused, and
 * the game never waits for it.
 *
 * Rules (notes of the host): nothing is written before a read has answered from the server; each write is preceded by a read; one call at a time; a call that takes more than
 * ten seconds counts as unanswered. Time comes through `tick`, so tests need no clock.
 */
import { SLOTS, pack, unpack } from './format.js';
import { decide } from './rules.js';

export const LIMIT = 10;                 // s a call may take
export const DEBOUNCE = 3;               // s without another save before one is copied
export const APART = 20;                 // s between two writes
const RETRY = [5, 15, 60, 300];          // s after a call that failed; then it is given up for this session
const ORDER = ['auto', '1'];              // the question about the autosave comes first

export class Cloud {
  /**
   * @param {{ storage: object, since: number|null, on: { state?: () => void, ask?: (save: object) => void, take?: (slot: string, save: object) => void } }} o
   *   `since`: stamp of the save this session began from. `ask`: a newer save of another device for the slot `auto`; answer with `answer`. `take`: a newer one for the manual slot
   */
  constructor({ storage, since, on }) {
    Object.assign(this, { storage, since, on });
    /** 'off' no such host · 'waiting' for the host · 'reading' · 'on' · 'asking' · 'newer' a later version of the game has saved there · 'refused' given up */
    this.state = 'off';
    this.slots = {}; this.offer = null; this.calls = 0; this.turn = 0;
    this._call = null;
  }

  _to(state) { if (state === this.state) return; this.state = state; this.on.state?.(); }

  /** @param {(name: string) => Promise<object|null>} use `window.claude.use` */
  start(use) {
    const turn = ++this.turn;
    this.slots = {}; this.offer = null; this._call = null;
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
        const local = this.storage.get(key);
        this.slots[slot] = {
          slot, doc: db.doc(`data/users/${id}/${doc}`), base: Number.isFinite(bases[slot]) ? bases[slot] : null, want: local ?? null, wait: 0, tries: 0, read: false, last: Infinity, held: false,
        };
      }
      this._to('reading');
      this.tick(0);
    })().catch(() => { if (turn === this.turn) this._to('off'); });
  }

  /** A slot was written here: copy it when it is quiet. */
  queue(slot, save) {
    const s = this.slots[slot]; if (!s) return;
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
      const what = decide({ cloud, local: s.want?.t ?? null, base: s.base, since: s.slot === 'auto' ? this.since : null });
      if (what === 'ask' && s.slot === 'auto') {
        s.held = true; this.offer = there.save; this._to('asking'); this.on.ask?.(there.save);
        return;
      }
      if (what === 'ask' && !(s.want?.t > cloud)) {          // the manual slot: the newest wins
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
      s.tries = 0;
      if (this.state === 'reading' && Object.values(this.slots).every((o) => o.read)) this._to('on');
    } catch {
      if (turn !== this.turn) return;
      s.wait = RETRY[s.tries++] ?? Infinity;
      if (s.wait === Infinity) { s.held = true; this._to('refused'); }
    }
  }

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
    s.base = t;
    const bases = Object.fromEntries(Object.values(this.slots).filter((o) => o.base !== null).map((o) => [o.slot, o.base]));
    this.storage.set('save.copies', { id: this.id, ...bases });
  }

  /** The player has chosen between his save here and `offer`. @param {'cloud'|'local'} which @returns {object|null} the save to go on with */
  answer(which) {
    const save = this.offer; const s = this.slots.auto; if (!save || !s) return null;
    this.offer = null; s.held = false;
    this._base(s, save.t);
    this.since = Math.max(this.since ?? 0, save.t);
    if (which === 'cloud') s.want = null; else { s.want = this.storage.get(SLOTS.auto.key) ?? null; s.wait = 0; }
    this._to(Object.values(this.slots).every((o) => o.read) ? 'on' : 'reading');
    return which === 'cloud' ? save : null;
  }
}

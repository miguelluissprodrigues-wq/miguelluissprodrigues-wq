/**
 * What is on the air: one deck on one station, its pieces one after another with the station's ident between them. Composing and rendering are jobs; notes
 * are placed ahead on the clock of the context. `pump()` may be called at any rate.
 */
import { CATALOGUE, composing } from './compose.js';
import { Deck, needs } from './deck.js';
import { ident } from './desks.js';
import { Hall } from './hall.js';

/** Notes are placed this far ahead at least, s; further when the calls come slowly, up to `FAR`. */
export const AHEAD = 0.25;
export const FAR = 0.8;
/** The hall is made for this sample rate before there is a context to ask, Hz; made again when that was wrong. */
const USUAL = 48000;
/** Placing notes may take this many ms of a frame; what must sound at once is placed all the same. */
const PLACING = 1.5;
/** A piece with less than this left is not joined again, s. */
const TAIL = 14;

export class Transmitter {
  /**
   * @param {object} o
   * @param {(fn: () => Generator, label: string, idle?: boolean) => Promise<any>} o.run jobs @param {import('./samples.js').Samples} o.samples
   * @param {() => object} o.tier the row of `TIERS` @param {() => number} o.random @param {(piece: object) => void} o.onTrack a piece begins, or is joined
   */
  constructor({ run, samples, tier, random, onTrack }) {
    Object.assign(this, { run, samples, tier, random, onTrack }); this.nodes = null; this.dest = null; this.hall = null; this.air = null; this.leaving = []; this.clock = 0; this.sheets = new Map(); this.ahead = AHEAD; this.slowest = 0; this.last = -1; this.tally = { skipped: 0, stolen: 0, refused: 0, missing: 0, played: 0, highest: 0 };
    /** Station → `{ n, began, length }`: the piece it is at, and when that began on `clock`. Goes on while nobody listens. */
    this.dial = {};
  }

  /** The nodes of a context and where to play. What an earlier context had is dead. */
  connect(nodes, dest) { this.off(0, true); this.nodes = nodes; this.dest = dest; this.last = -1; }

  slot(station) { return (this.dial[station] ||= { n: Math.floor(this.random() * CATALOGUE), began: null, length: 0 }); }

  /** Compose a piece, or find it: the last few stay. @returns {Promise<object>} */
  sheet(station, n, idle = false) {
    const key = station + n; let p = this.sheets.get(key); if (p?.idle && !idle && this.run.hurry) { p.idle = false; this.run.hurry(p.job); }
    if (!p || (p.idle && !idle)) { p = this.run(() => composing(station, n), 'radio.piece', idle); p.job = p; p.idle = idle; this.sheets.set(key, p); const lost = () => { if (this.sheets.get(key) === p) this.sheets.delete(key); }; p.then((piece) => { if (piece) p.idle = false; else lost(); }, lost); if (this.sheets.size > 3) this.sheets.delete(this.sheets.keys().next().value); }
    return p;
  }

  /** Compose and render what a station needs before anybody listens, while there is nothing else to do. */
  warm(station) {
    if (this.air) return; const n = this.slot(station).n;
    this.sheet(station, n, true).then((piece) => { if (!piece || this.air || this.slot(station).n !== n) return; const all = this.needs(piece); this.samples.keep(all); this.samples.want(all, true); if (this.tier().hall) this.samples.wantHall(this.nodes?.context.sampleRate || USUAL, true); }, () => {});
  }

  /** What a piece and the ident after it are played on. */
  needs(piece) { const all = needs(piece); for (const k of needs(ident(piece.station))) all.add(k); return all; }

  /** Go to a station; what plays now is faded out. */
  on(station) {
    if (this.air?.station === station) return; this.off(); const s = this.slot(station);
    // The station has gone on: the same piece if it still runs, else another one.
    if (s.began !== null && this.clock - s.began > s.length - TAIL) { s.n = (s.n + 1) % CATALOGUE; s.began = null; }
    const air = this.air = { station, deck: null, piece: null, next: null, keys: null, coming: false, told: null }; this.prepare(air, s.n, (piece) => { air.piece = piece; });
  }

  prepare(air, n, take) {
    const again = () => { if (air === this.air) air.coming = false; }; air.coming = true;
    // While one plays, the next is made without haste: there are minutes.
    const idle = Boolean(air.deck); this.sheet(air.station, n, idle).then((piece) => { again(); if (!piece || air !== this.air) return; take(piece); const all = this.needs(piece); air.keys = all; this.samples.keep(all, air.now || []); this.samples.want(all, idle); }, () => { again(); air.failed = (air.failed || 0) + 1; });
  }

  /** Leave the air. @param {number} [fade] s @param {boolean} [dead] the context is gone */
  off(fade = 0.18, dead = false) {
    const { air } = this; this.air = null; if (dead) { for (const d of [...this.leaving.map((l) => l.deck), air?.deck]) this.close(d); this.leaving.length = 0; this.hall?.dispose(); this.hall = null; return; }
    if (!air?.deck) return; const now = this.nodes.context.currentTime; this.note(air, now); air.deck.hush(now, fade); this.leaving.push({ deck: air.deck, until: now + fade + 0.1 });
  }

  close(deck) { if (!deck) return; const { tally: t } = this; t.skipped += deck.skipped; t.stolen += deck.seats.stolen; t.refused += deck.seats.refused; t.missing += deck.missing; t.played += deck.played; t.highest = Math.max(t.highest, deck.seats.highest); deck.dispose(); }

  /** Write down where the station is. */
  note(air, now) {
    const item = air.deck.at(now); if (!item || item.piece.ident) return; const s = this.slot(air.station); s.n = item.piece.number; s.began = this.clock - (now - item.origin); s.length = item.piece.length;
  }

  /** @param {number} dt s since the last call, 0 while the station stands still */
  pump(dt = 0) {
    this.clock += dt; const { nodes, samples } = this; if (!nodes) return; const now = nodes.context.currentTime;
    // How slowly do the calls come? The clock of the context tells, and stands when the context does.
    const gap = this.last < 0 ? 0 : now - this.last; this.last = now; this.slowest = Math.max(gap, this.slowest * (gap > 0 ? 0.985 : 1)); this.ahead = Math.min(FAR, Math.max(AHEAD, 1.8 * this.slowest));
    for (let i = this.leaving.length - 1; i >= 0; i--) if (now > this.leaving[i].until) this.close(this.leaving.splice(i, 1)[0].deck);
    let hall = this.room();
    const { air } = this; if (!air || nodes.context.state === 'suspended') return; const s = this.slot(air.station);
    if (!air.piece) { if (!air.coming && (air.failed || 0) < 3) this.prepare(air, s.n, (piece) => { air.piece = piece; }); return; }
    if (!air.deck) {
      const tier = this.tier(); if (tier.hall) { samples.wantHall(nodes.context.sampleRate); hall ||= this.room(); } if (!samples.ready(air.keys)) { if (!samples.pending) samples.want(air.keys); return; } if ((tier.hall && !hall) || this.leaving.length) return;
      air.deck = new Deck({ nodes, dest: this.dest, station: air.station, sample: (id, p) => samples.get(id, p), tier, hall: tier.hall ? this.hall : null });
      // A few seconds into it, at a bar.
      const { piece } = air; const into = s.began === null ? 3 + 7 * this.random() : Math.max(0, this.clock - s.began); const from = Math.min(Math.floor(into / piece.bar), piece.bars - 4) * piece.bar; const origin = now + 0.1 - from;
      air.deck.play(piece, origin, from); air.deck.fade(1, now + 0.05, 0.1); air.now = air.keys; s.n = piece.number; s.began = this.clock - from; s.length = piece.length;
    }
    const { deck } = air;
    if (!air.next && !air.coming && (air.failed || 0) < 3) this.prepare(air, (air.piece.number + 1) % CATALOGUE, (piece) => { air.next = piece; });
    if (deck.end - now < 2.5 && air.next && samples.ready(air.keys)) {
      // The clock may have run past the end while the page stood still: then from now on.
      const at = Math.max(deck.end, now + 0.1); const call = ident(air.station); deck.play(call, at); deck.play(air.next, at + call.length - 0.3); air.piece = air.next; air.now = air.keys; air.next = null;
    }
    deck.schedule(now, now + this.ahead, PLACING);
    const item = deck.at(now); if (item && !item.piece.ident && item.piece !== air.told) { air.told = item.piece; this.note(air, now); this.onTrack(item.piece); }
  }

  /**
   * The one hall for all stations, made as soon as its echo is there, a piece with every call, mostly long before a note. A convolver refuses an
   * echo of another sample rate than that of the context, which is known only now: then the echo is made again. @returns {boolean} is it finished?
   */
  room() {
    const { impulse } = this.samples || {}; if (!impulse || !this.tier().hall) return false;
    if (this.hall?.buffer !== impulse.buffer) {
      const { sampleRate } = this.nodes.context; if (impulse.rate !== undefined && impulse.rate !== sampleRate) { this.samples.wantHall(sampleRate); return false; }
      this.hall?.dispose(); this.hall = new Hall(this.nodes, impulse.buffer);
    }
    // Where calls come slowly, two pieces: nobody shall wait for the rest of the hall.
    this.hall.grow(); if (this.slowest > 0.08) this.hall.grow(); return this.hall.ready;
  }

  /** What is on: `{ piece, at }`, or null between two pieces and while nothing plays. */
  playing() { const { air } = this; if (!air?.deck) return null; const now = this.nodes.context.currentTime; const item = air.deck.at(now); return item && !item.piece.ident ? { piece: item.piece, at: Math.min(Math.max(now - item.origin, 0), item.piece.length) } : null; }

  stats() {
    const deck = this.air?.deck; const { tally: t } = this; const now = this.nodes?.context.currentTime || 0;
    return { voices: deck ? deck.seats.sounding(now) : 0, highest: Math.max(t.highest, deck?.seats.highest || 0), played: t.played + (deck?.played || 0), skipped: t.skipped + (deck?.skipped || 0), stolen: t.stolen + (deck?.seats.stolen || 0), refused: t.refused + (deck?.seats.refused || 0), missing: t.missing + (deck?.missing || 0), nodes: this.nodes?.live || 0, ahead: this.ahead };
  }
}

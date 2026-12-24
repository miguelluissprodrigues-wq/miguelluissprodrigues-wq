/**
 * A deck: plays pieces of one station into a node. Notes are placed on the clock of the context a little ahead of time; the caller says how far
 * (`schedule(now, until)`), as often as it likes and never on time. Knows nothing of the game: runs in an `OfflineAudioContext` and on a stand-in.
 */
import { DESKS } from './desks.js';
import { INSTRUMENTS, hertz, sampleFor } from './instruments.js';
import { createDelay } from '../synth/space.js';
import { Hall } from './hall.js';

/** Notes that sound sooner than this are placed even when the time for it is up, s. */
const SOON = 0.12;
/** What a note later than this has missed, s: struck notes are dropped, held ones come in for what is left of them. */
const LATE = 0.03;
/** A stolen voice is silent after this, s. */
const YIELD = 0.03;

/** Straight up to 0.5, then bent, never above 0.68: struck notes stand out, the desk of the game wants peaks below 0.7. */
const LIMIT = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; const m = Math.abs(x); return m < 0.5 ? x : Math.sign(x) * (0.5 + 0.18 * Math.tanh((m - 0.5) / 0.18)); });

/** Who sounds when. Notes come in the order of their beginnings, so the count is exact at every beginning and can only fall between them. */
export class Seats {
  constructor(limit) { this.limit = limit; this.list = []; this.highest = 0; this.stolen = 0; this.refused = 0; }

  /** Take a seat from `at` on. @param {{ end: number, k: number, stop(at: number): void }} v @returns {boolean} false: all seats are taken by more important notes */
  ask(at, k) {
    let n = 0; for (const s of this.list) if (s.end > at) this.list[n++] = s; this.list.length = n;
    if (n < this.limit) return true;
    let w = -1; for (let i = 0; i < n; i++) { const s = this.list[i]; if (s.k > k || at - s.at < YIELD) continue; if (w < 0 || s.k < this.list[w].k || (s.k === this.list[w].k && s.end < this.list[w].end)) w = i; }
    if (w < 0) { this.refused++; return false; }
    this.list.splice(w, 1)[0].stop(at); this.stolen++; return true;
  }

  sit(v) { this.list.push(v); if (this.list.length > this.highest) this.highest = this.list.length; }
  /** Voices sounding at a moment. */
  sounding(now) { let n = 0; for (const s of this.list) if (s.at <= now && s.end > now) n++; return n; }
}

/** Instruments and pitches that a piece needs: `Set` of `'instrument:pitch'`. */
export function needs(piece) {
  const out = new Set(); const { parts } = DESKS[piece.station]; const done = new Set();
  for (const e of piece.events) { const key = e.part + e.n; if (done.has(key)) continue; done.add(key); const { i } = parts[e.part]; out.add(`${i}:${sampleFor(i, e.n)}`); }
  return out;
}

export class Deck {
  /**
   * @param {object} o
   * @param {import('../synth/nodes.js').Nodes} o.nodes @param {AudioNode} o.dest @param {string} o.station
   * @param {(id: string, pitch: number) => { buffer: AudioBuffer, start?: number, end?: number }|null} o.sample
   * @param {{ voices: number, doubles: boolean, hall: boolean }} o.tier @param {Hall|AudioBuffer|null} [o.hall] a hall that outlives the deck, or an impulse response
   */
  constructor({ nodes, dest, station, sample, tier, hall = null }) {
    this.nodes = nodes; this.station = station; this.sample = sample; this.tier = tier; const desk = this.desk = DESKS[station]; const n = nodes; this.seats = new Seats(tier.voices); this.items = []; this.skipped = 0; this.played = 0; this.missing = 0; this.gone = false; this.live = new Set(); this.kicks = 0;
    this.sum = n.gain(1); this.low = n.filter('lowshelf', 160, 0.7, desk.tone[0]); this.high = n.filter('highshelf', 4000, 0.7, desk.tone[1]); this.glue = n.compressor({ threshold: -20, knee: 14, ratio: 2.2, attack: 0.012, release: 0.22 }); this.trim = n.gain(desk.trim); this.limit = n.shaper(LIMIT); this.fader = n.gain(0);
    this.sum.connect(this.low); this.low.connect(this.high); this.high.connect(this.glue); this.glue.connect(this.trim); this.trim.connect(this.limit); this.limit.connect(this.fader); this.fader.connect(dest); this.fixed = [this.sum, this.low, this.high, this.glue, this.trim, this.limit, this.fader];
    const [, feedback, damp, gain] = desk.echo; this.echo = gain ? createDelay(n, this.sum, { time: 0.4, feedback, damp, gain }) : null;
    // Without a convolver two short echoes stand for the hall.
    this.own = hall && !(hall instanceof Hall) ? new Hall(n, hall) : null; this.hall = hall ? [(this.own || hall).enter(this.sum, desk.hall * 1.6)] : [[0.061, 0.5], [0.097, 0.44]].map(([time, fb]) => createDelay(n, this.sum, { time, feedback: fb, damp: 2600, gain: desk.hall * 0.55 }));
    this.pump = n.gain(1); this.pump.connect(this.sum); this.strips = new Map();
  }

  strip(part) {
    let s = this.strips.get(part); if (s) return s; const o = this.desk.parts[part]; const n = this.nodes; const into = n.gain(1); const parts = [into]; let last = into; if (o.p) { const p = n.panner(o.p); last.connect(p); last = p; parts.push(p); }
    last.connect(o.pump ? this.pump : this.sum); if (o.h) for (const h of this.hall) { const g = n.gain(o.h); last.connect(g); g.connect(h.input); parts.push(g); } if (o.e && this.echo) { const g = n.gain(o.e); last.connect(g); g.connect(this.echo.input); parts.push(g); }
    s = { into, parts, o }; this.strips.set(part, s); return s;
  }

  /** Play a piece whose first beat is (or was) at `origin`; notes before `from` seconds of it are left out. */
  play(piece, origin, from = 0) {
    let i = 0; const { events } = piece; while (i < events.length && events[i].at < from - 0.02) i++;
    this.items.push({ piece, origin, i, begun: false });
  }

  /** When the last piece that was put on is over, on the clock. */
  get end() { const l = this.items.at(-1); return l ? l.origin + l.piece.length : 0; }
  /** The piece at a moment: the last one that has begun. */
  at(now) { let r = this.items[0] || null; for (const i of this.items) if (i.origin <= now + 0.02) r = i; return r; }

  /**
   * Place all notes that begin before `until`. What should have begun before `now` is not made up for in a heap.
   * @param {number} [most] ms that it may take; the rest is placed with the next call
   */
  schedule(now, until, most = Infinity) {
    const t0 = most < Infinity ? performance.now() : 0;
    while (this.items.length > 1 && this.items[0].i >= this.items[0].piece.events.length && this.items[1].origin <= now) this.items.shift();
    for (const item of this.items) {
      const { piece, origin } = item; const { events } = piece; if (origin > until) break;
      if (!item.begun) { item.begun = true; this.echo?.delayTime.setValueAtTime(Math.min(1.9, this.desk.echo[0] * 60 / piece.bpm), Math.max(origin, now)); }
      while (item.i < events.length) {
        const e = events[item.i]; let at = origin + e.at; if (at >= until) break; if (most < Infinity && at > now + SOON && performance.now() - t0 > most) return; item.i++; let left = e.dur;
        if (at < now) { const held = INSTRUMENTS[this.desk.parts[e.part].i].kind === 'loop'; if (now - at > LATE) { left -= now - at; if (!held || left < 0.4) { this.skipped++; continue; } } at = now; }
        this.note(e, at, left, now);
      }
    }
  }

  note(e, at, dur, now) {
    if (e.double && !this.tier.doubles) return; const s = this.strip(e.part); const { o } = s; const inst = INSTRUMENTS[o.i]; const m = sampleFor(o.i, e.n); const b = this.sample(o.i, m); if (!b) { this.missing++; return; }
    if (!this.seats.ask(at, e.double ? Math.min(o.k, 2) : o.k)) return;
    const n = this.nodes; const rate = e.n === null || e.n === m ? 1 : hertz(e.n) / hertz(m); const gain = o.g * e.v ** 1.3; const loop = inst.kind === 'loop'; const whole = b.buffer.duration / rate; const amp = n.gain(0); const g = amp.gain; const source = n.source(b.buffer, { rate, loop }); const mine = [amp]; let end;
    if (loop) {
      source.loopStart = b.start; source.loopEnd = b.end; const a = Math.min(o.a, dur * 0.8); const r = o.r; const off = at + Math.max(dur, a + 0.01); g.setValueAtTime(0, at); g.linearRampToValueAtTime(gain, at + a); if (o.s < 1 && off > at + a + 0.02) g.setTargetAtTime(gain * o.s, at + a, o.d / 2); g.setTargetAtTime(0, off, r / 4); end = off + r * 1.35;
    } else {
      // Struck: it dies by itself, unless the hand comes down first.
      const r = o.r || 0.2; const off = at + dur + (o.ring ?? 9); g.setValueAtTime(gain, at); if (off + r < at + whole) { g.setTargetAtTime(0, off, r / 4); end = off + r * 1.35; } else end = at + whole;
    }
    let into = amp; if (o.cut) { const c = o.cut[0] * (o.cut[1] / o.cut[0]) ** (e.c ?? 0.5); const f = n.filter('lowpass', c, o.q || 0.7); if (o.bite) { f.frequency.setValueAtTime(Math.min(c * o.bite[0], 11000), at); f.frequency.setTargetAtTime(c, at, o.bite[1]); } f.connect(amp); into = f; mine.push(f); }
    source.connect(into); amp.connect(s.into); const drop = () => { this.live.delete(drop); n.drop(source, ...mine); }; this.live.add(drop); source.onended = drop; source.start(at); source.stop(end + 0.005);
    if (e.part === 'kick' && this.desk.parts.pad?.pump) {
      const p = this.pump.gain;
      // Not every browser forgets past events: every so often they go, just before a kick, when the pump is open anyway.
      if (++this.kicks % 64 === 0 && now > 1 && at - now < 1.5) { p.cancelScheduledValues(0); p.setValueAtTime(1, at); }
      p.setTargetAtTime(0.42, at, 0.01); p.setTargetAtTime(1, at + 0.07, 0.09);
    }
    // Only targets after the attack: another target can take over at any moment without a jump, in every browser.
    this.seats.sit({ at, end, k: e.double ? Math.min(o.k, 2) : o.k, stop(t) { this.end = t; const from = Math.max(t - YIELD, at); g.cancelScheduledValues(from); g.setTargetAtTime(0, from, YIELD / 5); source.stop(t); } }); this.played++;
  }

  /** Fade up or down. @param {number} level 0…1 */
  fade(level, now, tau) { const g = this.fader.gain; g.cancelScheduledValues(now); g.setTargetAtTime(level, now, tau); }

  /** End all notes within `fade` seconds; the deck may be used again. */
  hush(now, fade = 0.15) { this.fade(0, now, fade / 5); for (const s of this.seats.list) if (s.end > now + fade) s.stop(Math.max(now + fade, s.at + 0.002)); this.items.length = 0; this.seats.list = this.seats.list.filter((s) => s.end > now); }

  dispose() { if (this.gone) return; this.gone = true; for (const drop of [...this.live]) drop(); this.seats.list.length = 0; this.items.length = 0; for (const s of this.strips.values()) this.nodes.drop(...s.parts); this.echo?.dispose(); for (const h of this.hall) h.dispose(); this.own?.dispose(); this.nodes.drop(...this.fixed, this.pump); }
}

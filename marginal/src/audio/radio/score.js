/**
 * A piece on paper. `Score` draws tempo, key and form of a piece from (station, number), `plan()` its sections with their harmony; the station's
 * style writes the parts into it section by section; `done()` gives the finished piece with times in seconds.
 * Beats are quarters, steps are sixteenths, bars count from 0 within a section.
 */
import { hash32, hashString, mulberry32 } from '../../core/hash.js';
import { MODES, chordOf, chordScale, expand, nearest, voicing } from './theory.js';
import { makeTune, vary } from './melody.js';
import { nameOf } from './names.js';

/** Limits of the length of a piece, seconds (GAME_DESIGN C7: two to three and a half minutes). */
export const SHORTEST = 122;
export const LONGEST = 206;

const digit = (c) => (c >= '0' && c <= '9' ? Number(c) / 9 : 0);

export class Score {
  constructor(style, number) {
    this.style = style; this.number = number; this.seed = hash32(hashString('radio.' + style.id), number); this.events = []; this._voices = new Map(); this._tunes = new Map();
    const r = this.stream('plan'); const pick = (l) => l[Math.floor(r() * l.length)];
    /** One of the station's kinds of piece: overrides of the style's own fields. */
    const kind = style.kinds ? style.kinds[number % style.kinds.length] : {}; const o = this.o = { ...style, ...kind };
    this.kind = kind.id || ''; this.beats = o.beats || 4; this.bpm = Math.round(o.bpm[0] + (o.bpm[1] - o.bpm[0]) * r()); this.mode = pick(o.modes); this.tonic = pick(o.keys);
    const bars = (f) => f.split(' ').reduce((s, w) => s + Number(w.slice(1)), 0); const seconds = (f) => bars(f) * this.beats * 60 / this.bpm;
    const fits = o.forms.filter((f) => seconds(f) >= SHORTEST - 2 && seconds(f) <= LONGEST - 6); if (!fits.length) throw new RangeError(`${style.id} ${number}: no form fits ${this.bpm} a minute`);
    this.form = pick(fits); this.bars = bars(this.form);
    this.lift = o.lift && r() < o.lift ? 2 : 0; this.sections = [];
  }

  /** The sections: key, chords, parts. In slices. */
  * plan() {
    const { o, lift } = this; const words = this.form.split(' '); const passes = {}; const rows = {}; let bar0 = 0; const lastB = words.map((w) => w[0]).lastIndexOf('B');
    for (const [index, w] of words.entries()) {
      if (index) yield; const k = w[0]; const count = Number(w.slice(1)); const key = this.keyOf(k); const grammar = o.grammars?.[key.mode] || o.grammar;
      const rule = grammar['$' + k] ? '$' + k : '$A'; let row = rows[k]; if (!row) row = rows[k] = expand(grammar, rule, this.stream('harmony.' + rule), this.beats);
      const s = { index, kind: k, bars: count, bar0, beat0: bar0 * this.beats, pass: passes[k] = (passes[k] ?? -1) + 1, ...key, shift: lift && index >= lastB ? lift : 0, energy: 0.7, chords: [], last: index === words.length - 1 };
      const total = count * this.beats; let at = 0;
      // The end takes the tail of its row: the row closes on the tonic.
      let i = 0; if (k === 'E') { let sum = row.reduce((a, c) => a + c.beats, 0); while (sum > total && i < row.length) sum -= row[i++].beats; }
      while (at < total) { const c = row[i++ % row.length]; const beats = Math.min(c.beats, total - at); s.chords.push({ ...chordOf(c.symbol, s.tonic), at, beats }); at += beats; }
      bar0 += count; this.sections.push(s);
    }
    const layers = o.layers; for (const s of this.sections) {
      let p = s.pass; while (p > 0 && !layers[s.kind + p]) p--; const row = layers[s.kind + p] ?? layers[s.kind] ?? ''; s.parts = new Map(row.split(' ').filter(Boolean).map((w) => { const [part, from] = w.split('@'); return [part, Number(from || 0)]; }));
      s.energy = { I: 0.55, A: 0.7, B: 0.92, C: 0.62, E: 0.6 }[s.kind] + 0.04 * Math.min(s.pass, 2);
    }
  }

  /** A stream of random numbers of its own for each purpose, so that a change of one part leaves the others. */
  stream(name) { return mulberry32(hash32(this.seed, hashString(name))); }
  pick(name, list) { return list[Math.floor(this.stream('pick.' + name)() * list.length)]; }

  /** Key of a kind of section. */
  keyOf(k) { const o = this.o.middle; return k === 'C' && o ? { tonic: (this.tonic + (o[this.mode]?.move ?? 0) + 12) % 12, mode: o[this.mode]?.mode || this.mode } : { tonic: this.tonic, mode: this.mode }; }

  /** Does the part play in this bar of the section? */
  has(s, part, bar = 1e9) { const from = s.parts.get(part); return from !== undefined && bar >= from; }
  /** Last bar of the piece: the closing chord stands alone. */
  closing(s, bar) { return s.last && bar === s.bars - 1; }
  /** Last bar of a section that leads into another. */
  turning(s, bar) { return !s.last && bar === s.bars - 1; }

  chordAt(s, beat) { let c = s.chords[0]; for (const k of s.chords) { if (k.at > beat + 1e-6) break; c = k; } return c; }

  /**
   * Write a note. @param {number} b beat within the section @param {number} d beats @param {number|null} n MIDI, null for drums @param {number} v 0…1
   * @param {object} [x] `approach`: a chromatic step into the next note; `c`: brightness 0…1; `double`: a doubling, first to go when voices are short
   */
  add(part, s, b, d, n, v, x) {
    if (b < -1e-6 || b >= s.bars * this.beats - 1e-6) return; const e = { b: s.beat0 + Math.max(b, 0), d, part, n: n === null ? null : n + s.shift, v: Math.min(1, v * (0.72 + 0.32 * s.energy)), s: s.index }; if (x) Object.assign(e, x); this.events.push(e);
  }

  /** A bar of drums from a row of digits, one a sixteenth: 0 or `.` nothing, 9 loud. */
  drum(part, s, bar, row, gain = 1, d = 0.25) {
    if (!this.has(s, part, bar)) return; for (let i = 0; i < row.length; i++) { const v = digit(row[i]); if (v) this.add(part, s, bar * this.beats + i / 4, d, null, v * gain); }
  }

  /** Chords of a section as voicings that move as little as they can, also from section to section. @returns {{ at, beats, chord, v: number[] }[]} */
  voiced(s, name, n, lo, hi) { let before = this._voices.get(name) || null; const out = s.chords.map((chord) => { before = voicing(chord, n, lo, hi, before); return { at: chord.at, beats: chord.beats, chord, v: before }; }); this._voices.set(name, before); return out; }

  /** Pitch of a class at or above `lo`. */
  low(pc, lo) { return lo + ((((pc - lo) % 12) + 12) % 12); }

  /** A chromatic or scale step into `to`, from the side of `from`. @returns {[number, object|undefined]} pitch, and the mark when it is not of the scale */
  into(s, beat, from, to) { const n = to + (from <= to ? -1 : 1); return [n, chordScale(s.mode, s.tonic, this.chordAt(s, beat))[((n % 12) + 12) % 12] ? undefined : { approach: true }]; }

  /** Pitches of the scale of the chord at a beat: the nearest to `p`. */
  inScale(s, beat, p, lo, hi, lean) { const has = chordScale(s.mode, s.tonic, this.chordAt(s, beat)); return nearest(p, (c) => has[c], lo, hi, lean); }

  /**
   * The tune of a kind of section over eight bars (or four), the same whenever the section returns; later times are told a little differently.
   * @param {object} o `name`, `lo`, `hi`, `cells`, `plan`, `leap`, `bars`: as `makeTune` @returns {Generator<void, { b, d, n, strong, last }[]>} in slices; beats within the section
   */
  * tune(s, o) {
    const name = `${o.name || 'tune'}.${s.kind}`; const bars = Math.min(o.bars || 8, s.bars); const key = name + bars; let t = this._tunes.get(key);
    const args = { ...o, mode: s.mode, tonic: s.tonic, beats: this.beats, bars, chordAt: (b) => this.chordAt(s, b) };
    if (!t) this._tunes.set(key, t = yield* makeTune({ ...args, rng: this.stream(name) }));
    const out = []; const span = bars * this.beats;
    for (let k = 0; k * bars < s.bars; k++) { const told = s.pass + k ? vary(t, this.stream(`${name}.${s.index}.${k}`), args, 0.18 + 0.1 * s.pass) : t; for (const n of told) out.push({ ...n, b: n.b + k * span }); yield; }
    // A note that the next chord does not know ends with its own chord.
    for (const n of out) { const c = s.chords.find((q) => q.at > n.b + 1e-6 && q.at < n.b + n.d - 1e-6); if (c && !chordScale(s.mode, s.tonic, c)[n.n % 12]) n.d = c.at - n.b; }
    return out.filter((n) => n.b < s.bars * this.beats);
  }

  /** The tune in this part. @param {(n, i) => object} [x] marks of a note */
  sing(part, s, tune, v, { from = 0, move = 0, hold = 0.95, x } = {}) {
    for (const [i, n] of tune.entries()) { const bar = Math.floor(n.b / this.beats); if (bar < from || !this.has(s, part, bar) || this.closing(s, bar)) continue; this.add(part, s, n.b, n.d * hold, n.n + move, v * (n.strong ? 1 : 0.82), { ...x?.(n, i), sung: true, strong: n.strong }); }
  }

  /** The closing chord. @param {[string, number, number, number][]} list part, voices, lowest, highest */
  close(s, list, v = 0.8, beats = this.beats) {
    const at = (s.bars - 1) * this.beats; const c = this.chordAt(s, at);
    for (const [part, n, lo, hi, x] of list) { if (!n) { this.add(part, s, at, beats, null, v); continue; } const notes = n === 1 ? [this.low(c.bass, lo)] : voicing(c, n, lo, hi, this._voices.get(part) || null); notes.forEach((p, i) => this.add(part, s, at + (x?.roll || 0) * i, beats, p, v, x?.mark)); }
  }

  /** In slices. @returns {Generator<void, object>} the piece; see docs/systems/radio.md */
  * done() {
    const { style, o, bpm } = this; const beat = 60 / bpm; const r = this.stream('hand'); const loose = o.loose ?? 0.004; const swing = o.swing ?? 0; const total = this.bars * this.beats; const slow = o.slow ?? 0; const from = total - 2 * this.beats;
    // Seconds of a beat; the last two bars may slow down.
    const time = (b) => { if (!slow || b <= from) return b * beat; const u = Math.min((b - from) / (total - from), 1.5); return (from + (b - from) * (1 + slow * u / 2)) * beat; };
    const drums = new Set(o.drums || []); const events = []; let k = 0;
    for (const e of this.events) {
      const step = Math.round(e.b * 4 * 1e3) / 1e3; const late = swing && Math.abs(step % 2 - 1) < 1e-3 ? swing * beat / 4 : 0; const hand = (r() + r() - 1) * (drums.has(e.part) ? 0.4 : 1) * loose;
      e.at = Math.max(0, time(e.b) + late + hand); e.dur = Math.max(0.03, time(e.b + e.d) - time(e.b)); events.push(e); if (++k % 250 === 0) yield;
    }
    // Sorted a section at a time: a few thousand notes in one go would be felt in a frame.
    yield; const heaps = this.sections.map(() => []); for (const e of events) heaps[e.s].push(e); events.length = 0;
    for (const h of heaps) { h.sort((a, b) => a.at - b.at); yield; for (const e of h) { if (++k % 500 === 0) yield; let i = events.length; while (i && events[i - 1].at > e.at) i--; if (i === events.length) events.push(e); else events.splice(i, 0, e); } yield; }
    const { artist, title } = nameOf(style.id, this.number);
    return {
      station: style.id, number: this.number, kind: this.kind, artist, title, bpm, beats: this.beats, tonic: this.tonic, mode: this.mode, form: this.form, bars: this.bars, sections: this.sections, events,
      /** Seconds from the first beat to the end of the last bar, and with the time it takes to die away. */
      body: time(total), length: time(total) + (o.tail ?? 1.6), bar: this.beats * beat,
    };
  }
}

export { MODES };

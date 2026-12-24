/**
 * Melodies from motifs. A motif is two bars of rhythm (cells of the idiom) with a contour in steps of the scale. A tune of
 * eight bars states it, answers it, moves it, sets something against it and comes to rest; strong beats and long notes
 * are tones of the chord, the rest moves through the chord's scale.
 */
import { MODES, chordScale, nearest } from './theory.js';

/** Onsets and lengths of a rhythm cell: `x` begins a note, `-` holds it, `.` is a rest; one character a sixteenth. */
export function readCell(cell) {
  const out = []; for (let i = 0; i < cell.length; i++) { if (cell[i] !== 'x') continue; let d = 1; while (cell[i + d] === '-') d++; out.push({ at: i, dur: d }); }
  return out;
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

/** One contour: mostly steps, a leap now and then that turns back. */
function contour(n, rng, leap) {
  const out = [0]; let last = 0; let v = 0;
  for (let i = 1; i < n; i++) {
    let d; const u = rng();
    if (Math.abs(last) >= 3) d = -Math.sign(last) * (u < 0.7 ? 1 : 2);
    else if (u < 0.14) d = 0; else if (u < 0.14 + 0.56) d = rng() < (v > 2 ? 0.25 : v < -2 ? 0.8 : last ? (last > 0 ? 0.62 : 0.4) : 0.55) ? 1 : -1;
    else if (u < 1 - leap) d = rng() < 0.55 ? 2 : -2; else d = (rng() < 0.65 ? 1 : -1) * (rng() < 0.6 ? 3 : 4);
    if (v + d > 6 || v + d < -4) d = -d; v += d; last = d; out.push(v);
  }
  return out;
}

/** How singable: several pitches, one summit that is not the first note, no pitch hammered, an end that is near the start. */
function worth(c) {
  const top = Math.max(...c); const low = Math.min(...c); let s = 0; const different = new Set(c).size;
  s += 1.4 * Math.min(different, 5); s -= 1.2 * (c.filter((v) => v === top).length - 1); if (c[0] === top) s -= 1.5; s -= 0.5 * Math.max(0, top - low - 6); s -= 0.35 * Math.abs(c.at(-1) - c[0]);
  for (let i = 2; i < c.length; i++) if (c[i] === c[i - 1] && c[i] === c[i - 2]) s -= 2;
  let turns = 0; for (let i = 2; i < c.length; i++) if ((c[i] - c[i - 1]) * (c[i - 1] - c[i - 2]) < 0) turns++; s -= 0.6 * Math.max(0, turns - c.length / 2); return s;
}

/**
 * @param {() => number} rng @param {string[]} cells of one bar each @param {{ leap?: number, bars?: number }} [o] `leap`: share of large leaps
 * @returns {{ at: number, dur: number, step: number }[]} sixteenths over the bars, steps of the scale
 */
export function makeMotif(rng, cells, { leap = 0.12, bars = 2 } = {}) {
  let best = null; let most = -Infinity;
  for (let k = 0; k < 10; k++) {
    const notes = []; for (let b = 0; b < bars; b++) for (const n of readCell(pick(cells, rng))) notes.push({ at: b * cells[0].length + n.at, dur: n.dur, step: 0 });
    if (notes.length < 3) continue; const c = contour(notes.length, rng, leap); const w = worth(c) - Math.abs(notes.length - 5.5 * bars / 2) * 0.35;
    if (w > most) { most = w; best = notes.map((n, i) => ({ ...n, step: c[i] })); }
  }
  return best || [{ at: 0, dur: 4, step: 0 }, { at: 8, dur: 4, step: 1 }];
}

/** Plans of a tune in units of two bars. Letter: motif; digit: moved up by so many steps, with `-` down; `!`: comes to rest; `?`: stops on an open tone. */
export const PLANS = [['a', 'a1?', 'b', 'a!'], ['a', 'a-1?', 'a1', 'b!'], ['a', 'b?', 'a', 'b!'], ['a', 'a2', 'b?', 'a!'], ['a', 'b?', 'a1', 'c!']];

/**
 * @param {object} o
 * @param {() => number} o.rng
 * @param {(beat: number) => object} o.chordAt chord at a beat of the tune @param {string} o.mode @param {number} o.tonic
 * @param {number} o.lo @param {number} o.hi range, MIDI @param {string[]} o.cells @param {number} o.bars a multiple of 2 @param {number} o.beats beats a bar
 * @param {string[]} [o.plan] @param {number} [o.leap] @param {number} [o.strong] sixteenths between strong places (8; 12 in three-four) @param {string[]} [o.motifs] rows ready made
 * @returns {Generator<void, { b: number, d: number, n: number, strong: boolean }[]>} in slices; beats, beats, MIDI
 */
export function* makeTune(o) {
  const { rng, chordAt, mode, tonic, lo, hi, cells, bars, beats } = o; const plan = o.plan || pick(PLANS, rng); const bar = beats * 4; const strongEvery = o.strong || (beats === 3 ? 12 : 8);
  const motifs = {}; const motif = (k) => (motifs[k] ||= makeMotif(rng, cells, { leap: o.leap }));
  const scale = MODES[mode]; const pitch = (deg) => { const k = Math.floor(deg / scale.length); return tonic + 12 * k + scale[deg - k * scale.length]; };
  // The home of the tune: the step of the scale nearest to a third below the middle of the range.
  const home = lo + (hi - lo) * 0.42; let base = 0; while (pitch(base + 1) <= home) base++;
  const lift = [0, 1, 2, 0]; const out = []; let before = null; let same = 0;
  for (let u = 0; u < bars / 2; u++) {
    const word = plan[u % plan.length]; const m = motif(word[0]); yield; const move = parseInt(word.slice(1), 10) || 0; const rest = word.endsWith('!'); const open = word.endsWith('?');
    const notes = m.filter((n) => !(rest || open) || n.at < bar); const here = [];
    if (rest || open) notes.push({ at: bar, dur: Math.round(bar * (rest ? 0.75 : 0.5)), step: rest ? 0 : 2, last: true });
    for (const n of notes) {
      const at = u * 2 * bar + n.at; const chord = chordAt(at / 4); const has = chordScale(mode, tonic, chord); const long = n.dur >= 4; const strong = n.at % strongEvery === 0; const lean = before === null ? 1 : Math.sign(pitch(base + n.step) - before) || 1;
      const wish = pitch(base + n.step + move + (rest ? 0 : lift[u % 4]));
      // Tones of the chord that a tune may rest on: the triad, and sevenths and more only where the chord names them and the rest is not final.
      const steady = (c) => (n.last && rest ? c === chord.tones[0] || c === chord.tones[1] || c === chord.tones[2] : chord.tones.includes(c));
      const passes = strong || long || n.last ? steady : (c) => has[c];
      let p = nearest(Math.min(Math.max(wish, lo), hi), passes, lo, hi, lean);
      if (p === before) { if (++same >= 2 && !n.last) { p = nearest(p + lean, passes, lo, hi, lean); if (p === before) p = nearest(p - lean, passes, lo, hi, -lean); same = 0; } } else same = 0;
      // No leap beyond an octave.
      if (before !== null && Math.abs(p - before) > 12) p = nearest(before + 7 * Math.sign(p - before), passes, lo, hi, -Math.sign(p - before));
      here.push({ b: at / 4, d: n.dur / 4, n: p, strong: strong || long || !!n.last, last: !!n.last }); before = p;
    }
    out.push(...here); yield;
  }
  return out;
}

/**
 * The same tune told again: here and there a long note gets a neighbour, a weak note goes missing. Strong notes stay.
 * @returns a new list; notes added carry `strong: false`
 */
export function vary(tune, rng, o, amount = 0.3) {
  const { chordAt, mode, tonic, lo, hi } = o; const out = [];
  for (const [i, n] of tune.entries()) {
    const next = tune[i + 1];
    if (!n.strong && !n.last && rng() < amount * 0.25) continue;
    if (n.d >= 1 && !n.last && next && rng() < amount) {
      const has = chordScale(mode, tonic, chordAt(n.b + n.d / 2)); const towards = Math.sign(next.n - n.n) || (rng() < 0.5 ? 1 : -1); const p = nearest(n.n + towards, (c) => has[c], lo, hi, towards);
      const d = n.d >= 2 ? 0.5 : n.d / 2; const at = n.b + n.d - d; const beat4 = Math.abs(at / (o.beats === 3 ? 3 : 2) % 1) < 1e-6;
      if (!beat4) { out.push({ ...n, d: n.d - d }, { b: at, d, n: p, strong: false, last: false }); continue; }
    }
    out.push({ ...n });
  }
  return out;
}

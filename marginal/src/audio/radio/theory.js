/**
 * Harmony for the composer: modes, chord symbols, chord scales, voicings, and the grammars that chord progressions are
 * written from. Pure functions on numbers: pitches are MIDI note numbers, pitch classes 0…11 with C = 0.
 */

export const MODES = {
  ionian: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11],
};

const DEGREE = { i: 0, ii: 2, iii: 4, iv: 5, v: 7, vi: 9, vii: 11 };
/** Suffix → intervals above the root; `*` stands for the third that the case of the numeral gives (4 for V, 3 for v). */
const QUALITY = {
  '': ['*', 7], 7: ['*', 7, 10], maj7: ['*', 7, 11], 6: ['*', 7, 9], 9: ['*', 7, 10, 14], maj9: ['*', 7, 11, 14], add9: ['*', 7, 14], sus4: [5, 7], sus2: [2, 7], '7sus4': [5, 7, 10],
  dim: [3, 6], dim7: [3, 6, 9], m7b5: [3, 6, 10], '7b9': [4, 7, 10, 13], 13: [4, 7, 10, 14, 21], '69': ['*', 7, 9, 14], 5: [7],
};

const cache = new Map();

/**
 * Chord of a symbol: an optional `b` or `#`, a Roman numeral counted from the major scale (small: minor third), a suffix of `QUALITY`, and `/3`, `/5` or `/7` for
 * the tone in the bass. `V7`, `bVImaj7`, `iim7b5`, `I/3`.
 * @param {string} symbol @param {number} tonic pitch class
 * @returns {{ symbol: string, root: number, bass: number, intervals: number[], tones: number[] }} `tones`: pitch classes, root first
 */
export function chordOf(symbol, tonic) {
  const key = symbol + '|' + tonic; const had = cache.get(key); if (had) return had;
  const m = /^([b#]?)(vii|vi|iv|v|iii|ii|i)([^/]*)(?:\/([357]))?$/i.exec(symbol);
  if (!m || !(m[3] in QUALITY)) throw new RangeError('unknown chord: ' + symbol);
  const small = m[2] === m[2].toLowerCase(); const root = (tonic + DEGREE[m[2].toLowerCase()] + (m[1] === 'b' ? 11 : m[1] === '#' ? 1 : 0)) % 12;
  const intervals = [0, ...QUALITY[m[3]].map((v) => (v === '*' ? (small ? 3 : 4) : v))]; const tones = intervals.map((v) => (root + v) % 12);
  const at = m[4] ? { 3: 1, 5: intervals.findIndex((v) => v === 7 || v === 6), 7: intervals.findIndex((v) => v === 10 || v === 11) }[m[4]] : 0;
  const c = { symbol, root, bass: tones[Math.max(at, 0)], intervals, tones }; cache.set(key, c); return c;
}

/**
 * The seven or so pitch classes a melody may use over a chord: the mode, where tones of the chord that are not in it take the place of their neighbours.
 * @returns {boolean[]} by pitch class
 */
export function chordScale(mode, tonic, chord) {
  const has = Array(12).fill(false); for (const s of MODES[mode]) has[(tonic + s) % 12] = true;
  for (const t of chord.tones) {
    if (has[t]) continue;
    for (const n of [(t + 1) % 12, (t + 11) % 12]) if (!chord.tones.includes(n)) has[n] = false;
    has[t] = true;
  }
  return has;
}

/** Nearest pitch to `p` whose class passes, within `lo…hi`; on a tie the one towards `lean`. */
export function nearest(p, passes, lo = 0, hi = 127, lean = 1) {
  for (let d = 0; d <= 24; d++) for (const s of d ? [lean, -lean] : [1]) { const q = p + s * d; if (q >= lo && q <= hi && passes(((q % 12) + 12) % 12)) return q; }
  return Math.min(Math.max(p, lo), hi);
}

/**
 * Chord as `n` pitches between `lo` and `hi`, close or with the second voice from above dropped, as near as possible to `before`.
 * With fewer voices than tones the fifth goes first, then the root (the bass has it).
 * @param {number[]|null} before @returns {number[]} ascending
 */
export function voicing(chord, n, lo, hi, before = null) {
  const set = [...new Set(chord.tones)]; const fifth = chord.tones[chord.intervals.indexOf(7)];
  if (set.length > n && fifth !== undefined) set.splice(set.indexOf(fifth), 1);
  while (set.length > n) set.shift();
  const mid = (lo + hi) / 2; let best = null; let least = Infinity;
  const look = (v) => {
    if (v[0] < lo || v.at(-1) > hi) return;
    let cost = 0; const mean = v.reduce((a, b) => a + b, 0) / v.length;
    if (before) for (let i = 0; i < v.length; i++) cost += Math.abs(v[i] - before[Math.min(i, before.length - 1)]); else cost = 3 * Math.abs(mean - mid);
    cost += 0.25 * Math.abs(mean - mid); if (v[1] - v[0] < 3 && v[0] < 58) cost += 6; if (v.length > 2 && v.at(-1) - v.at(-2) === 1) cost += 5;
    if (cost < least) { least = cost; best = v; }
  };
  for (let p = lo; p < lo + 12; p++) {
    if (!set.includes(p % 12)) continue;
    const v = [p]; for (let q = p + 1; v.length < n && q <= hi; q++) if (set.includes(q % 12)) v.push(q);
    if (v.length < n) continue; look(v);
    if (n >= 4) { const w = v.slice(); w[n - 2] -= 12; look(w.sort((a, b) => a - b)); }
    look(v.map((q) => q + 12));
  }
  return best || set.slice(0, n).map((t) => nearest(Math.round(mid), (c) => c === t, 0, 127)).sort((a, b) => a - b);
}

/**
 * Progressions come from a grammar: `{ $NAME: ['alternative', …] }`; an alternative is a row of symbols, `$NAME` to be replaced, `chord` for one bar or
 * `chord:beats`. @param {() => number} rng @returns {{ symbol: string, beats: number }[]}
 */
export function expand(grammar, start, rng, bar = 4, depth = 0) {
  if (depth > 6) throw new RangeError('grammar without an end: ' + start);
  const rows = grammar[start]; if (!rows) throw new RangeError('no rule: ' + start);
  const out = []; for (const s of rows[Math.floor(rng() * rows.length)].split(' ')) {
    if (s[0] === '$') out.push(...expand(grammar, s, rng, bar, depth + 1)); else { const [symbol, beats] = s.split(':'); out.push({ symbol, beats: beats ? Number(beats) : bar }); }
  }
  return out;
}

/** Every progression a rule can give, for the tests. */
export function language(grammar, start, bar = 4) {
  let out = []; for (const row of grammar[start]) {
    let heads = [[]]; for (const s of row.split(' ')) {
      const [symbol, beats] = s.split(':'); const tails = s[0] === '$' ? language(grammar, s, bar) : [[{ symbol, beats: beats ? Number(beats) : bar }]]; heads = heads.flatMap((h) => tails.map((t) => [...h, ...t]));
    }
    out = out.concat(heads);
  }
  return out;
}

/** Fado Elétrico — figures of a plucked twelve-string in minor keys, a nylon guitar under them, and a beat of today. */
const KICK = ['9.....6...8.....', '9..6......8..5..', '9.....7.8.......'];
const SNARE = ['....8.......8...', '....8..3....8.3.', '....8.......8..4'];
const SHAKE = ['6243624362436243', '5.3.5.3.5.3.5.33', '..6...6...6...6.'];
// Figures through the tones of the chord, sixteen to a bar, `-` holds.
const FIGURE = [[0, 2, 4, 3, 5, 4, 2, 3, 1, 3, 5, 4, 3, 2, 1, 2], [5, 4, 3, 4, 2, 3, 1, 2, 0, 1, 2, 3, 4, 3, 5, 4], [0, 1, 2, 4, 3, 2, 4, 5, 4, 2, 3, 1, 2, 0, 1, 2], [3, 5, 4, 2, 3, 1, 2, 0, 2, 4, 3, 5, 4, 2, 3, 1]];

export default {
  id: 'fadoeletrico', name: 'Fado Elétrico', bpm: [76, 94], keys: [9, 2, 4, 11, 7, 0], modes: ['harmonic', 'harmonic', 'aeolian'], loose: 0.007, swing: 0.06, tail: 2.6, slow: 0.35,
  forms: ['I4 A8 B8 A8 C8 A8 B8 E4', 'I4 A16 B8 C8 A8 B8 E4', 'I4 A8 A8 B8 C8 B8 A8 E4', 'I4 A8 B8 A8 C8 B8 E4', 'I8 A16 B8 A8 C8 A8 B8 E4'],
  // The middle turns to the major of the same tonic.
  middle: { harmonic: { move: 0, mode: 'ionian' }, aeolian: { move: 0, mode: 'ionian' } },
  grammars: {
    harmonic: { $A: ['i i V7 V7 V7 V7 i i', 'i iv V7 i bVI iv V7 i', 'i V7/5 i iv iv i V7 i'], $B: ['iv iv i i V7 V7 i i', 'iv bVII7 bIII bVI iim7b5 V7 i i', 'bVI bVI iv iv i i V7 V7'], $I: ['i iv V7 i', 'i i V7 V7'], $E: ['iv i V7 i', 'iim7b5 V7 i i'] },
    aeolian: { $A: ['i bVII bVI V7 i bVII bVI V7', 'i i iv iv bVI V7 i i', 'i bVI iv V7 i bVI V7 i'], $B: ['bIII bVII iv i bVI iv V7 V7', 'iv iv bIII bIII bVI bVI V7 V7'], $I: ['i bVII bVI V7', 'i iv V7 i'], $E: ['bVI V7 i i', 'iv V7 bVI i'] },
    ionian: { $C: ['I I V7 V7 V7 V7 I I', 'I I/3 IV iv I V7 I I', 'IV iv I VI7 II7 V7 I V7'] },
  },
  cells: ['x---x-x-x---x---', 'x-------x-x-x-x-', 'x-----x-x-------', 'x-x-x---x-----x-', 'x---x---x-x-x---', 'x-----x-x-x-x---'],
  drums: ['kick', 'snare', 'shaker', 'hat', 'clap'],
  layers: {
    I: 'guitarra viola@2', A: 'guitarra viola sub@4 kick@4 shaker@4', A1: 'guitarra viola sub kick snare shaker figure', B: 'guitarra viola sub kick snare shaker strings', B1: 'guitarra viola sub kick snare shaker strings figure clap', C: 'guitarra viola sub@4 strings shaker@4', E: 'guitarra viola sub strings',
  },
  *write(P) {
    const kick = P.pick('kick', KICK); const snare = P.pick('snare', SNARE); const shake = P.pick('shake', SHAKE); const figure = [P.pick('figure.a', FIGURE), P.pick('figure.b', FIGURE)]; const r = P.stream('hands');
    const ladder = (c, from) => { const out = []; for (let p = from; out.length < 6; p++) if (c.tones.slice(0, 4).includes(p % 12)) out.push(p); return out; };
    for (const s of P.sections) {
      const chords = P.voiced(s, 'viola', 3, 52, 67); const strings = P.voiced(s, 'strings', 3, 57, 76);
      for (let bar = 0; bar < s.bars; bar++) {
        if (bar && bar % 2 === 0) yield;
        if (P.closing(s, bar)) break; const at = bar * 4; const turn = P.turning(s, bar);
        P.drum('kick', s, bar, turn ? '9.....6.........' : kick, 0.9); P.drum('snare', s, bar, turn && s.parts.has('snare') ? '....8.....5.7.86' : snare, 0.72); P.drum('shaker', s, bar, shake, 0.5);
        if (P.has(s, 'clap', bar) && bar % 2) P.drum('clap', s, bar, '............6...', 0.5);
        // The guitar in the seat behind: bass on one and three, the chord between.
        if (P.has(s, 'viola', bar)) for (const half of [0, 2]) {
          const c = P.chordAt(s, at + half); const v = chords[s.chords.indexOf(c)].v; const root = P.low(half ? (c.tones[2] ?? c.root) : c.bass, 40);
          P.add('viola', s, at + half, 1.6, root, 0.82); for (const [b, g] of [[1, 0.62], [1.5, 0.42]]) v.forEach((n, i) => P.add('viola', s, at + half + b + i * 0.018, b === 1 ? 0.45 : 0.4, n, g, i === 1 ? { double: true } : undefined));
        }
        if (P.has(s, 'sub', bar)) { const c = P.chordAt(s, at); const root = P.low(c.bass, 31); P.add('sub', s, at, 1.35, root, 0.9); P.add('sub', s, at + 2.5, 0.9, P.low(c.tones[2] ?? c.root, 31), 0.72); const next = P.chordAt(s, at + 4); if (next !== c && next.root !== c.root && bar < s.bars - 1) { const [n, x] = P.into(s, at + 3.5, root, P.low(next.bass, 31)); P.add('sub', s, at + 3.5, 0.45, n, 0.62, x); } }
        // Rolling figures: the whole introduction, and in the gaps of the tune later.
        if (s.kind === 'I' || P.has(s, 'figure', bar)) {
          const tones = ladder(P.chordAt(s, at), s.kind === 'I' ? 62 : 59); const row = figure[bar % 2]; const low = s.kind !== 'I';
          for (let i = 0; i < 16; i++) if (!low || i >= 8 && bar % 2) P.add('guitarra', s, at + i / 4, low ? 0.3 : 0.5, tones[row[i]], (i % 4 === 0 ? 0.8 : 0.55) * (low ? 0.7 : 1), low ? { double: true } : undefined);
        }
      }
      yield;
      if (P.has(s, 'strings')) for (const c of strings) if (!P.closing(s, c.at / 4)) c.v.forEach((n, i) => P.add('strings', s, c.at, c.beats * 1.02, n, 0.62, i === 1 ? { double: true } : undefined));
      if ('ABC'.includes(s.kind)) {
        const t = yield* P.tune(s, { lo: s.kind === 'B' ? 67 : 64, hi: s.kind === 'B' ? 86 : 81, cells: this.cells, leap: 0.12 });
        for (const n of t) {
          // Ornaments of the plucked style: a neighbour struck just before a long note, or the long note repeated.
          const u = r(); const sung = { sung: true, strong: n.strong }; if (n.d >= 1.5 && u < 0.45) { P.add('guitarra', s, n.b, 0.12, P.inScale(s, n.b, n.n + 1, 60, 90, 1), 0.6); P.add('guitarra', s, n.b + 0.125, n.d - 0.125, n.n, 0.88, sung); }
          else if (n.d >= 1.5 && u < 0.75) { for (let b = 0; b < n.d - 0.1; b += 0.25) P.add('guitarra', s, n.b + b, 0.3, n.n, b ? 0.48 + 0.1 * (b / n.d) : 0.88, b ? undefined : sung); } else P.add('guitarra', s, n.b, n.d, n.n, n.strong ? 0.88 : 0.7, sung);
        }
      } else if (s.last) for (const [i, c] of s.chords.entries()) { if (P.closing(s, c.at / 4)) continue; const l = ladder(c, 62); [4, 3, 2, 1].forEach((k, j) => P.add('guitarra', s, c.at + j * 0.5, 0.7, l[k], 0.75 - 0.08 * i)); }
      if (s.last) P.close(s, [['guitarra', 4, 62, 82, { roll: 0.09 }], ['viola', 3, 48, 64, { roll: 0.05 }], ['sub', 1, 31, 43], ['strings', 3, 57, 76]], 0.75);
      yield;
    }
  },
};

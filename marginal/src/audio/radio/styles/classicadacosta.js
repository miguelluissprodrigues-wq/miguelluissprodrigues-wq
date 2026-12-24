/** Clássica da Costa — piano and small strings, unhurried. */
export default {
  id: 'classicadacosta', name: 'Clássica da Costa', bpm: [66, 84], keys: [2, 7, 0, 5, 9, 4], modes: ['ionian', 'aeolian', 'ionian', 'lydian'], loose: 0.011, tail: 3.6, slow: 0.7,
  kinds: [{ id: 'canção', beats: 4, bpm: [64, 78] }, { id: 'valsa', beats: 3, bpm: [88, 108], cells: ['x-------x---', 'x---x---x---', 'x-----x-x---', 'x-----------', 'x---x-x-x-x-', '..x-x-x-x---'], forms: ['I4 A16 B16 A16 C16 A8 E4', 'I4 A16 B8 A16 C16 A16 E4', 'I8 A16 B16 C16 A16 E8', 'I4 A8 B8 A8 C16 B8 A16 E4', 'I4 A16 B16 A8 C16 B8 A16 E4'] }],
  forms: ['I2 A8 B8 A8 C8 A8 E4', 'I4 A8 A8 B8 C8 A8 E4', 'I2 A8 B8 C8 A8 E4', 'I4 A8 B8 A8 C8 B8 A8 E4'],
  // The middle in the relative key.
  middle: { ionian: { move: 9, mode: 'aeolian' }, lydian: { move: 9, mode: 'dorian' }, aeolian: { move: 3, mode: 'ionian' } },
  grammars: {
    ionian: { $A: ['I V/3 vi iii/5 IV I/3 ii V', 'I I/3 IV Vsus4 vi iii IV Vsus4', 'Iadd9 vi7 ii7 V/3 I IV ii Vsus4'], $B: ['IV V/3 iii vi ii V I I/3', 'vi iii/5 IV I ii vi/5 IVmaj7 V'], $C: ['I V/3 bVII6 IV iv I/5 Vsus4 V', 'Imaj7 IVmaj7 I/3 ii7 IV vi Vsus4 V'], $I: ['I IV/5 I Vsus4', 'Iadd9 Iadd9 IVmaj7 Vsus4'], $E: ['IV iv I/5 V7 I I', 'ii Vsus4 IVadd9 I'] },
    aeolian: { $A: ['i v/3 bVI bIII/5 iv i/3 iim7b5 V7', 'i iv7 bVIImaj7 bIIImaj7 bVImaj7 iv V7sus4 V7', 'i bIII/5 bVI iv i/5 iv V7sus4 V7'], $B: ['bVI bIII iv i bVI iv V7sus4 V7', 'bIII bVII/3 iv bVI iv i/5 iim7b5 V7'], $C: ['i i/3 iv bVII bIII bVImaj7 iv V', 'iv7 bVII bIIImaj7 bVImaj7 iim7b5 V7 i V7'], $I: ['i iv/5 i Vsus4', 'iadd9 iadd9 bVImaj7 Vsus4'], $E: ['iv i/5 V7 i', 'bVImaj7 iv6 iadd9 i'] },
    lydian: { $A: ['Imaj7 II/3 Imaj7 vii7 vi7 II Imaj7 II', 'Iadd9 II iii7 vi7 Iadd9 II Vmaj7 Iadd9'], $B: ['vi7 II/3 V vii7 iii7 vi7 Vmaj7 II', 'iii7 iii7 Imaj7 II vii7 iii7 II II'], $I: ['Imaj7 II Imaj7 II'], $E: ['II iii7 II Imaj7', 'vi7 II Vmaj7 Imaj7'] },
    dorian: { $C: ['i7 IV i7 bVIImaj7 bIIImaj7 IV v7 v7', 'i7 v7 bIIImaj7 IV i7 v7 IV IV'] },
  },
  cells: ['x-------x---x---', 'x---x---x-------', 'x-----x-x---x---', 'x---x-x-x-------', 'x-------x-x-x-x-', '..x-x-x-x-------', 'x-----------x---'],
  layers: { I: 'left', A: 'left right', A1: 'left right viola cello', A2: 'left inner violin viola cello', B: 'left right cello viola', B1: 'left right violin viola cello', C: 'left@4 violin viola cello inner@4', E: 'left right viola cello violin' },
  *write(P) {
    const wide = P.pick('left', [0, 1, 2]); const n4 = P.beats === 4;
    // Broken chords under the tune: root, fifth, tenth and back, in eighths; or a bass with two chords after it.
    const rows = n4 ? [[0, 2, 3, 2, 4, 2, 3, 2], [0, 2, 3, 4, 3, 2, 3, 2], [0, 1, 2, 3, 4, 3, 2, 1]] : [[0, 2, 3, 4, 3, 2], [0, -1, 9, -1, 9, -1], [0, 2, 4, 3, 4, 2]];
    for (const s of P.sections) {
      const inner = P.voiced(s, 'viola', 2, 55, 70); const ring = (part, list, v, x) => { for (const c of list) if (!P.closing(s, c.at / P.beats)) P.add(part, s, c.at, c.beats * 1.01, x(c), v); };
      for (const [k, c] of s.chords.entries()) {
        if (k && k % 4 === 0) yield;
        if (!P.has(s, 'left', c.at / P.beats) || P.closing(s, c.at / P.beats)) continue;
        const root = P.low(c.bass, 38); const up = [root]; for (let p = root + 6; up.length < 5; p++) if (c.tones.slice(0, 4).includes(p % 12) && (up.length > 1 || p % 12 !== c.bass)) up.push(p);
        const row = rows[(wide + (s.kind === 'B' ? 1 : 0)) % 3]; const over = Math.min(c.beats, P.beats);
        for (let i = 0; i < over * 2; i++) { const k = row[i % row.length]; if (k < 0) continue; if (k === 9) { [2, 3].forEach((q) => P.add('left', s, c.at + i / 2, 0.8, up[q], 0.42)); continue; } P.add('left', s, c.at + i / 2, i ? 1.1 : Math.min(over, 2.5), up[k], (i ? 0.46 : 0.68)); }
      }
      if (P.has(s, 'cello')) ring('cello', s.chords, 0.62, (c) => P.low(c.bass, 38)); if (P.has(s, 'viola')) { ring('viola', inner, 0.5, (c) => c.v[0]); ring('viola2', inner, 0.46, (c) => c.v[1]); }
      yield;
      const o = { lo: 65, hi: s.kind === 'B' ? 86 : 82, cells: P.o.cells, leap: 0.14 };
      if (s.kind === 'A' || s.kind === 'B') {
        const t = yield* P.tune(s, o); P.sing('right', s, t, 0.82, { hold: 1.15 }); if (P.has(s, 'violin')) P.sing('violin', s, t, 0.72, { hold: 1.02 });
        // Sixths or thirds under the tune's long notes.
        if (s.kind === 'B' || P.has(s, 'inner')) for (const n of t) if (n.strong && n.d >= 1) { const c = P.chordAt(s, n.b); let p = n.n - 3; while (!c.tones.includes(p % 12)) p--; if (P.has(s, 'inner') || P.has(s, 'right')) P.add('right', s, n.b, n.d, p, 0.5, { double: true }); }
      } else if (s.kind === 'C') { const t = yield* P.tune(s, { ...o, name: 'middle', lo: 62, hi: 79 }); P.sing('violin', s, t, 0.8, { hold: 1.02 }); if (P.has(s, 'inner')) for (const n of t) if (n.last) { const c = P.chordAt(s, n.b + 1); [0, 1, 2].forEach((k) => P.add('right', s, n.b + 1 + k / 2, 0.9, P.low(c.tones[k], 74 + 3 * k), 0.46)); } }
      else if (s.last) P.sing('right', s, yield* P.tune({ ...s, pass: 0 }, { ...o, bars: 4 }), 0.66, { hold: 1.15 });
      if (s.last) P.close(s, [['left', 3, 43, 62, { roll: 0.12 }], ['right', 3, 67, 84, { roll: 0.16 }], ['cello', 1, 38, 50], ['viola', 1, 55, 67], ['violin', 1, 74, 86]], 0.55);
      yield;
    }
  },
};

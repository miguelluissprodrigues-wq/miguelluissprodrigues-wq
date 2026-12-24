/** Linha Noite — house and techno for empty roads: four to the floor, a rolling bass, chords with a long echo, one riff that stays. */
const ROLL = ['.rrr.rrr.rrr.rrr', '..r...r...r...rr', '.r.r.rr..r.r.rr.', '..rr..r...rr..o.', 'r..r..r.r..r..o.'];
const STAB = ['..x..x....x..x..', 'x..x..x.........', '...x.......x..x.', '..x.......x.....'];
const HAT = ['..8...8...8...8.', '3.8.3.8.3.8.3.8.', '3383338333833383'];
const PERC = ['...6..4....6.4..', '..5..5..5....5.4', '.....6.4.....6..'];

export default {
  id: 'linhanoite', name: 'Linha Noite', bpm: [121, 132], keys: [9, 5, 7, 0, 2, 4], modes: ['aeolian', 'phrygian', 'dorian'], loose: 0.0015, tail: 2.4,
  kinds: [{ id: 'house', bpm: [120, 125], swing: 0.12, modes: ['dorian', 'aeolian'] }, { id: 'techno', bpm: [127, 133], swing: 0.03, modes: ['phrygian', 'aeolian'], keys: [9, 5, 7, 4] }],
  forms: ['I16 A16 B8 A16 C8 A16 E8', 'I8 A16 B8 A16 C16 A16 E8', 'I16 A16 B8 A16 C16 A16 E8', 'I8 A16 B16 A16 C8 A16 E8'],
  grammars: {
    dorian: { $A: ['i9 i9 IV9 IV9', 'i9 i9 i9 bVIImaj7', 'i7 v7 i7 IV7'], $B: ['bIIImaj7 bIIImaj7 IV9 IV9', 'bVIImaj7 bVIImaj7 i9 i9'], $E: ['i9 i9 i9 i9'] },
    aeolian: { $A: ['i7 i7 iv7 iv7', 'i9 i9 v7 v7', 'i7 i7 i7 bVImaj7'], $B: ['bVImaj7 bVImaj7 v7 v7', 'iv9 iv9 bVImaj7 bVII6'], $E: ['i7 i7 i7 i7'] },
    phrygian: { $A: ['i i i bII', 'i i bII i', 'i i bvii6 i'], $B: ['bII bII i i', 'bVImaj7 bII bVImaj7 i'], $E: ['i i i i'] },
  },
  cells: ['x..x..x.........', 'x.x...x...x.....', '..x..x....x..x..', 'x.....x.x.......', '....x..x..x.....'],
  drums: ['kick', 'clap', 'hat', 'open', 'perc', 'shaker', 'riser', 'crash'],
  layers: {
    I: 'kick hat@4 perc@4 bass@8 shaker@8', A: 'kick clap hat bass stab@8 perc shaker@8 crash hook@8', A1: 'kick clap hat open bass stab hook perc shaker crash', A2: 'kick clap hat open bass stab hook perc shaker crash acid pad',
    B: 'pad hook riser stab', C: 'kick@4 acid pad perc hat@4 riser', E: 'kick hat bass perc',
  },
  *write(P) {
    const roll = P.pick('roll', ROLL); const stab = P.pick('stab', STAB); const hat = P.pick('hat', HAT); const perc = P.pick('perc', PERC); const r = P.stream('acid');
    // Sixteen steps of a line that repeats all night: tones of the chord by index, some an octave up, some silent.
    const acid = Array.from({ length: 16 }, (_, i) => (i % 4 && r() < 0.32 ? null : { k: [0, 0, 0, 1, 2, 3][Math.floor(r() * 6)], up: r() < 0.22, loud: r() < 0.3 }));
    for (const s of P.sections) {
      const pads = P.voiced(s, 'pad', 4, 53, 74); const stabs = P.voiced(s, 'stab', 3, 58, 76); const of = (list, b) => list[s.chords.indexOf(P.chordAt(s, b))].v; const open = (bar) => { const u = bar / Math.max(s.bars, 1); return s.kind === 'E' ? 0.6 - 0.5 * u : s.kind === 'A' ? 0.4 + 0.12 * s.pass + 0.25 * u : 0.15 + 0.75 * u; };
      for (let bar = 0; bar < s.bars; bar++) {
        if (bar && bar % 2 === 0) yield;
        if (P.closing(s, bar)) break; const at = bar * 4; const turn = P.turning(s, bar); const eighth = bar % 8 === 7;
        P.drum('kick', s, bar, turn && s.kind !== 'I' ? '9...9...9.......' : '9...9...9...9...', 1); P.drum('clap', s, bar, eighth ? '....8.......8..5' : '....8.......8...', 0.8); P.drum('hat', s, bar, hat, 0.65); P.drum('open', s, bar, '..7...7...7...7.', 0.55, 0.4);
        P.drum('perc', s, bar, eighth ? '...6..4.6.6.4.44' : perc, 0.6); P.drum('shaker', s, bar, '4263426342634263', 0.45); if (bar === 0) P.drum('crash', s, bar, '6...............', 0.7);
        // The noise that climbs into the next part.
        if (P.has(s, 'riser') && bar === s.bars - 4 && s.bars >= 8) P.add('riser', s, at, 16, null, 0.7);
        if (s.kind === 'B' && bar >= s.bars - 2) for (let i = 0; i < 16; i += turn ? 1 : 2) P.add('snare', s, at + i / 4, 0.2, null, 0.3 + 0.4 * (i / 16) * (turn ? 1 : 0.6));
        if (P.has(s, 'bass', bar)) { const c = P.chordAt(s, at); const root = P.low(c.root, 33); for (let i = 0; i < 16; i++) if (roll[i] !== '.') P.add('bass', s, at + i / 4, 0.21, roll[i] === 'o' ? root + 12 : root, i % 4 === 2 ? 0.92 : 0.74, { c: open(bar) }); }
        if (P.has(s, 'stab', bar) && !(s.kind === 'B' && bar % 2)) for (let i = 0; i < 16; i++) if (stab[i] === 'x') of(stabs, at + i / 4).forEach((n, j) => P.add('stab', s, at + i / 4, 0.3, n, 0.62, { c: open(bar), double: j === 1 }));
        if (P.has(s, 'acid', bar)) { const c = P.chordAt(s, at); acid.forEach((e, i) => { if (e) P.add('acid', s, at + i / 4, e.loud ? 0.3 : 0.18, P.low(c.tones[e.k % c.tones.length], 45) + (e.up ? 12 : 0), e.loud ? 0.9 : 0.6, { c: open(bar) }); }); }
      }
      yield;
      if (P.has(s, 'pad')) for (const [i, c] of pads.entries()) { const same = i && c.chord.symbol === pads[i - 1].chord.symbol; if (same || P.closing(s, c.at / 4)) continue; let beats = c.beats; for (let k = i + 1; pads[k]?.chord.symbol === c.chord.symbol && beats < 8; k++) beats += pads[k].beats; c.v.forEach((n, j) => P.add('pad', s, c.at, beats, n, 0.72, { c: open(c.at / 4), double: j === 1 })); }
      // The riff: one bar, again and again; where the chord changes it bends to it.
      if (P.has(s, 'hook')) { const t = yield* P.tune({ ...s, kind: 'A', pass: 0, bars: 2 }, { name: 'hook', lo: 67, hi: 82, cells: this.cells, bars: 2, plan: ['a'], leap: 0.2 }); for (let bar = 0; bar < s.bars; bar += 2) for (const n of t) { const b = bar * 4 + n.b; if (P.has(s, 'hook', bar) && b < s.bars * 4) P.add('hook', s, b, Math.min(n.d, 0.5), P.inScale(s, b, n.n, 60, 90, 1), n.strong ? 0.8 : 0.62, { c: open(bar), soft: true }); } }
      if (s.last) P.close(s, [['kick', 0], ['bass', 1, 33, 45], ['stab', 3, 58, 76]], 0.7);
      yield;
    }
  },
};

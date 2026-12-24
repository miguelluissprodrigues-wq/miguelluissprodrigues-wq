/** Baía Lounge — bossa and soft jazz: nylon guitar, brushed kit, vibraphone. One bar here holds the two of a bossa, so chords often change at its half. */
const COMP = ['x..x..x...x..x..', 'x..x...x..x..x..', '..x..x.x..x....x', 'x..x...x..x....x'];
const CROSS = ['8..7..8...7..7..', '7..7...7..7..7..'];
const SOLO = ['x-x-xx-x--x-x---', 'xxx-x--x--x-..x-', '..x-x-xx--x-x---', 'x--x-x-x-x------', 'x-----..xxx-x-x-'];
const BRUSH = ['5353535353535353', '5.3.5.3.5.3.5.3.', '6.346.346.346.34'];

/** A tune note that lasts this long is heard against the chord under it, beats; and this much of it must lie on the chord. */
const HELD = 0.4; const OVER = 0.15;
/**
 * A chord that keeps clear of the tune: a voice a semitone or a minor ninth from a held note of the tune goes to the nearest other tone of the chord, or is
 * left out, as an accompanist does. @param {{ b, end, n }[]} line held notes of the tune @returns {(number|null)[]} by voice
 */
function clear(line, v, chord, b, end, lo, hi) {
  const near = line.filter((t) => Math.min(t.end, end) - Math.max(t.b, b) > OVER); const rubs = (n) => near.some((t) => Math.abs(t.n - n) === 1 || Math.abs(t.n - n) === 13); if (!v.some(rubs)) return v;
  const out = v.map((n) => (rubs(n) ? null : n)); v.forEach((n, i) => { if (out[i] !== null) return; for (let d = 1; d <= 9 && out[i] === null; d++) for (const p of [n - d, n + d]) if (p >= lo && p <= hi && chord.tones.includes(p % 12) && !rubs(p) && !out.some((q) => q !== null && Math.abs(q - p) < 2)) { out[i] = p; break; } }); return out;
}
const held = (tune, hold) => tune.map((n) => ({ b: n.b, end: n.b + n.d * hold, n: n.n })).filter((n) => n.end - n.b >= HELD);

export default {
  id: 'baialounge', name: 'Baía Lounge', bpm: [62, 74], keys: [5, 10, 3, 0, 7, 2], modes: ['ionian', 'ionian', 'dorian'], loose: 0.009, tail: 2.8, slow: 0.3,
  forms: ['I4 A8 B8 A8 C8 A8 E4', 'I4 A8 A8 B8 C8 A8 E4', 'I2 A8 B8 A8 C8 B8 E4', 'I4 A8 B8 C8 A8 E4'],
  grammars: {
    ionian: {
      $T: ['Imaj7:2 VI7:2 ii7:2 V7:2', 'Imaj9 ii9:2 V13:2', 'Imaj7:2 vi7:2 ii9:2 V7b9:2', 'iii7:2 VI7:2 ii9:2 V13:2'], $U: ['iv7:2 bVII7:2 Imaj7', 'ii7:2 V13:2 Imaj9:2 I69:2'],
      $A: ['$T $T $T $U', '$T $U $T $U'], $B: ['IVmaj7 iv7:2 bVII7:2 iii7:2 VI7:2 ii7:2 V13:2', 'IVmaj9 bVII7 Imaj7 VI7b9 ii9 II7 ii7 V7sus4:2 V7b9:2'],
      $C: ['ii9 V13 Imaj9 VI7b9 ii9 V13 Imaj9 I69'], $I: ['Imaj9 iv7:2 bVII7:2 Imaj9 ii9:2 V13:2'], $E: ['ii9:2 V13:2 iii7:2 VI7b9:2 ii9:2 V13:2 Imaj9'],
    },
    dorian: {
      $T: ['i9 iv7:2 bVII13:2', 'i9:2 i7:2 IV13', 'i9 bVImaj7:2 V7b9:2'], $U: ['iim7b5:2 V7b9:2 i9'], $A: ['$T $U $T $U', '$T $T $T $U'],
      $B: ['iv9:2 bVII13:2 bIIImaj7 bVImaj7 iim7b5:2 V7b9:2'], $C: ['i9 i9 IV13 IV13 bVImaj7 V7b9 i9 i9'], $I: ['i9 IV13 i9 iim7b5:2 V7b9:2'], $E: ['iv9:2 bVII13:2 bVImaj7:2 V7b9:2 i9 i9'],
    },
  },
  cells: ['x--x--x-----x---', 'x-----x--x--x---', '..x-x--x--x-----', 'x--x----x--x--x-', 'x---..x-x--x----', '..x--x-x-------.'],
  drums: ['kick', 'cross', 'brush', 'shaker', 'crash'],
  layers: { I: 'nylon bass@2 brush@2', A: 'nylon bass kick cross brush vibes', B: 'nylon bass kick cross brush vibes strings shaker', C: 'nylon bass kick cross brush piano shaker', A2: 'nylon bass kick cross brush vibes answer strings', E: 'nylon bass kick brush vibes piano' },
  *write(P) {
    const comp = [P.pick('comp.a', COMP), P.pick('comp.b', COMP)]; const cross = P.pick('cross', CROSS); const brush = P.pick('brush', BRUSH); const r = P.stream('hands');
    for (const s of P.sections) {
      const chords = P.voiced(s, 'nylon', 4, 52, 72); const strings = P.voiced(s, 'strings', 3, 60, 77); const of = (list, b) => list[s.chords.indexOf(P.chordAt(s, b))].v;
      // The tune first: the chords make room for it.
      const t = 'AB'.includes(s.kind) ? yield* P.tune(s, { lo: 62, hi: 81, cells: this.cells, leap: 0.16 }) : s.kind === 'C' ? yield* P.tune(s, { name: 'solo', lo: 65, hi: 88, cells: SOLO, leap: 0.2 }) : s.last ? yield* P.tune({ ...s, pass: 0 }, { lo: 62, hi: 79, cells: this.cells, bars: 4 }) : [];
      const hold = s.kind === 'C' ? 1.1 : 1.3; const line = held(t, hold);
      for (let bar = 0; bar < s.bars; bar++) {
        yield;
        if (P.closing(s, bar)) break; const at = bar * 4;
        P.drum('kick', s, bar, '6..46..46..46..4', 0.5); P.drum('cross', s, bar, cross, 0.55); P.drum('brush', s, bar, P.turning(s, bar) ? '6.346.3466556677' : brush, 0.55, 0.4); P.drum('shaker', s, bar, '3.4.3.4.3.4.3.4.', 0.4); if (bar === 0 && s.kind === 'B') P.drum('crash', s, bar, '4...............', 0.5);
        if (P.has(s, 'nylon', bar)) {
          const row = comp[bar % 2]; const hits = []; for (let i = 0; i < 16; i++) if (row[i] === 'x') hits.push(i);
          // A chord struck a sixteenth before the half or the bar already belongs to what follows.
          hits.forEach((i, k) => {
            const b = at + i / 4; const early = (i === 7 || i === 15) && b + 0.25 < s.bars * 4; const d = Math.min(((hits[k + 1] ?? 16) - i) / 4, 1) * 0.9;
            const on = early ? b + 0.25 : b; clear(line, of(chords, on), P.chordAt(s, on), b, b + d, 52, 72).forEach((n, j) => n !== null && P.add('nylon', s, b + j * 0.012, d, n, (k ? 0.6 : 0.75) - 0.03 * j, j === 1 || early ? { double: j === 1, early } : undefined));
          });
        }
        if (P.has(s, 'bass', bar)) for (const half of [0, 2]) {
          const c = P.chordAt(s, at + half); const root = P.low(c.bass, 33); const fifth = c.tones[c.intervals.findIndex((v) => v === 7 || v === 6)] ?? c.root; const low = P.low(fifth, 31);
          P.add('bass', s, at + half, 1.4, root, 0.85); const b = at + half + 1.5; const next = b + 0.5 < s.bars * 4 ? P.chordAt(s, b + 0.5) : c; const goal = P.low(next.bass, 33);
          if (next !== c && next.root !== c.root && r() < 0.45) { const [n, x] = P.into(s, b, root, goal); P.add('bass', s, b, 0.45, n, 0.68, x); } else P.add('bass', s, b, 0.45, low, 0.66);
        }
      }
      yield;
      if (P.has(s, 'strings')) for (const c of strings) if (!P.closing(s, c.at / 4)) clear(line, c.v, c.chord, c.at, c.at + c.beats, 60, 77).forEach((n, i) => n !== null && P.add('strings', s, c.at, c.beats, n, 0.45, i !== 2 ? { double: true } : undefined));
      if (s.kind === 'A' || s.kind === 'B') {
        P.sing('vibes', s, t, 0.8, { hold });
        // The piano answers where the tune takes breath.
        if (P.has(s, 'answer')) for (const n of t) if (n.last) { const b = n.b + 1; const c = P.chordAt(s, b); const up = [0, 1, 2].map((k) => P.low(c.tones[k % c.tones.length], 72 + 3 * k)); up.forEach((p, k) => P.add('piano', s, b + k * 0.25, 0.5, p, 0.5)); P.add('piano', s, b + 0.75, 1, P.inScale(s, b + 0.75, up[2] - 2, 70, 90, -1), 0.5); }
      } else if (s.kind === 'C') {
        // A solo over the changes: the piano, in shorter notes, with an echo in the left hand.
        P.sing('piano', s, t, 0.82, { hold });
        for (const c of P.voiced(s, 'left', 3, 52, 67)) for (const n of clear(line, c.v, c.chord, c.at + 0.75, c.at + 1.35, 52, 67).slice(1).reverse()) if (n !== null) P.add('piano', s, c.at + 0.75, 0.6, n, 0.42, { double: true });
      } else if (s.last) P.sing('vibes', s, t, 0.7, { hold });
      if (s.last) P.close(s, [['nylon', 4, 52, 72, { roll: 0.06 }], ['bass', 1, 33, 45], ['vibes', 3, 64, 84, { roll: 0.12 }], ['piano', 2, 76, 91, { roll: 0.25 }]], 0.65);
      yield;
    }
  },
};

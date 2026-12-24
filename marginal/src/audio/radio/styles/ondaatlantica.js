/** Onda Atlântica — dance grooves of the Portuguese-speaking coasts: syncopated bass, hand drums, a reed lead in thirds. */
const SLOW = { kick: ['9.....7.9.....7.', '9..5..8.9..5..8.'], snare: ['...7..8....7..8.', '...7..8....7.68.'], bass: ['r..r..5.r..r..o.', 'r.....r.5..5..r.', 'r..5..o.r..5..r.'], hands: ['6..4.36.6..4.363', '..64..64..64..66'] };
const FAST = { kick: ['9...9...9...9...', '9..59...9..59...'], snare: ['....7..7....7...', '..7...7...7...7.'], bass: ['r..r..r.5..5..o.', '..r..r5...r..r5.', 'r.5.o.5.r.5.o.r.'], hands: ['6.446.446.446.44', '64.664.664.66464'] };
const CHOP = ['..x..x.x..x..x..', '..x...x...x...x.', 'x..x..x.x..x..x.'];

export default {
  id: 'ondaatlantica', name: 'Onda Atlântica', keys: [0, 7, 2, 9, 5, 10], modes: ['ionian', 'aeolian', 'mixolydian'], bpm: [94, 124], loose: 0.006, tail: 1.8,
  kinds: [{ id: 'lenta', bpm: [90, 100], swing: 0.08 }, { id: 'corrida', bpm: [112, 124], swing: 0.05 }],
  forms: ['I8 A8 B8 A8 B8 C8 B8 E4', 'I8 A16 B8 A8 B8 C8 B16 E4', 'I4 A8 B8 A8 C8 A8 B8 E4', 'I8 A16 B16 A8 C8 B16 E8', 'I8 A16 B16 C8 A16 B16 E8'],
  grammars: {
    ionian: { $A: ['I IV I V7', 'IV V7 I I', 'I vi ii V7'], $B: ['IV I V7 I', 'IV V7 iii vi IV V7 I I', 'ii V7 I vi ii V7 I I'], $C: ['vi vi ii ii V7 V7 I I', 'IV IV iii iii ii ii V7 V7'], $E: ['IV V7 I I'] },
    aeolian: { $A: ['i iv i v', 'i iv bVII i', 'iv bVII i i'], $B: ['bVI bVII v i', 'iv bVII bIII bVI iv v i i'], $C: ['bIII bIII bVII bVII iv iv i i'], $E: ['iv bVII i i'] },
    mixolydian: { $A: ['I bVII IV I', 'I I bVII IV', 'I bVII I bVII'], $B: ['IV I bVII I', 'bVII IV I I bVII IV I I'], $C: ['v v IV IV v v bVII bVII'], $E: ['bVII IV I I'] },
  },
  cells: ['x-x-x-x---x-x---', 'x--x--x---x-x-x-', '..x-x-x-x--x--x-', 'x---x-x-x-x-x---', 'x--x--x-x-------', 'x-xxx-x---x-x---', '..x-x--x--x-x---'],
  drums: ['kick', 'snare', 'conga', 'slap', 'shaker', 'scraper', 'clap', 'crash'],
  layers: {
    I: 'scraper conga guitar@2 bass@4 kick@4', A: 'kick snare scraper conga slap bass guitar reed', A1: 'kick snare scraper shaker conga slap bass guitar reed organ', B: 'kick snare scraper shaker conga slap clap bass guitar reed third organ crash', C: 'conga slap shaker bass guitar organ kick@4 lead', E: 'kick snare scraper conga bass guitar reed third',
  },
  *write(P) {
    const g = P.kind === 'lenta' ? SLOW : FAST; const kick = P.pick('kick', g.kick); const snare = P.pick('snare', g.snare); const bass = [P.pick('bass.a', g.bass), P.pick('bass.b', g.bass)]; const hands = P.pick('hands', g.hands); const chop = P.pick('chop', CHOP); const r = P.stream('hands');
    for (const s of P.sections) {
      const guitar = P.voiced(s, 'guitar', 3, 62, 79); const organ = P.voiced(s, 'organ', 3, 57, 74); const of = (list, b) => list[s.chords.indexOf(P.chordAt(s, b))].v;
      for (let bar = 0; bar < s.bars; bar++) {
        if (bar && bar % 2 === 0) yield;
        if (P.closing(s, bar)) break; const at = bar * 4; const turn = P.turning(s, bar);
        P.drum('kick', s, bar, turn ? '9.....7.9.......' : kick, 0.95); P.drum('snare', s, bar, turn ? '...7..8.6.7.8.88' : snare, 0.72); P.drum('scraper', s, bar, '8355835583558355', 0.5); P.drum('shaker', s, bar, '..5...5...5...5.', 0.5);
        if (P.has(s, 'clap', bar)) P.drum('clap', s, bar, '....6.......6...', 0.55); if (bar === 0) P.drum('crash', s, bar, '6...............', 0.6);
        // Two drums under two hands: the low one where the row is loud.
        if (P.has(s, 'conga', bar)) { const row = turn ? '6466.466.4664666' : hands; for (let i = 0; i < 16; i++) { const v = Number(row[i]) || 0; if (v) P.add(v === 6 && i % 8 === 6 && P.has(s, 'slap', bar) ? 'slap' : 'conga', s, at + i / 4, 0.3, v >= 6 ? 55 : 62, 0.35 + v / 14 + 0.1 * r()); } }
        if (P.has(s, 'bass', bar)) {
          const row = bass[bar % 2]; const next = bar < s.bars - 1 ? P.chordAt(s, at + 4) : null; const on = []; for (let i = 0; i < 16; i++) if (row[i] !== '.') on.push(i);
          on.forEach((i, k) => { const c = P.chordAt(s, at + i / 4); const root = P.low(c.bass, 33); const n = row[i] === 'o' ? root + 12 : row[i] === '5' ? P.low(c.tones[2], 31) : root; const d = Math.min(((on[k + 1] ?? 16) - i) / 4, 1) * 0.8;
            if (k === on.length - 1 && next && next.root !== c.root && i >= 13 && r() < 0.6) { const [m, x] = P.into(s, at + i / 4, root, P.low(next.bass, 33)); P.add('bass', s, at + i / 4, d, m, 0.75, x); } else P.add('bass', s, at + i / 4, d, n, k ? 0.8 : 0.95); });
        }
        if (P.has(s, 'guitar', bar)) for (let i = 0; i < 16; i++) if (chop[i] === 'x') { const v = of(guitar, at + i / 4); if (s.kind === 'I' || s.kind === 'C') P.add('guitar', s, at + i / 4, 0.4, v[(i * 5 + bar) % 3], 0.75); else v.forEach((n, j) => P.add('guitar', s, at + i / 4 + j * 0.01, 0.22, n, 0.5, j === 1 ? { double: true } : undefined)); }
        if (P.has(s, 'organ', bar)) for (const i of [2, 6, 10, 14]) of(organ, at + i / 4).forEach((n, j) => P.add('organ', s, at + i / 4, 0.3, n, 0.42, j ? { double: true } : undefined));
      }
      yield;
      if (s.kind === 'A' || s.kind === 'B' || s.last) {
        const o = { lo: 64, hi: s.kind === 'B' ? 83 : 79, cells: this.cells, leap: 0.12 }; const t = s.last ? yield* P.tune({ ...s, pass: 0 }, { ...o, bars: 4 }) : yield* P.tune(s, o); P.sing('reed', s, t, 0.85, { hold: 0.92 });
        // The second voice a third below, in the scale of the chord.
        if (P.has(s, 'third')) for (const n of t) { if (P.closing(s, Math.floor(n.b / 4))) continue; const c = P.chordAt(s, n.b); let p = P.inScale(s, n.b, n.n - 3, 52, 80, -1); if (n.strong) { p = n.n - 1; while (!c.tones.includes(p % 12)) p--; } P.add('third', s, n.b, n.d * 0.9, p, 0.6, { double: true }); }
      } else if (s.kind === 'C') P.sing('lead', s, yield* P.tune(s, { name: 'middle', lo: 60, hi: 79, cells: ['x-------x---x---', 'x-----x-x-------', '..x-x---x---x---'], leap: 0.1 }), 0.8);
      if (s.last) P.close(s, [['kick', 0], ['bass', 1, 33, 45], ['reed', 1, 72, 84], ['organ', 3, 57, 74], ['guitar', 3, 62, 79, { roll: 0.04 }], ['conga', 0]], 0.8, 1.6);
      yield;
    }
  },
};

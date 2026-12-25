/** Contramaré FM (the id `marginal98` is older than the name) — synth-pop for the hour before sunset: arpeggios, gated drums, warm pads. */
const BASS = ['r.r.r.r.r.r.o.r.', '..r...r...r.r.o.', 'r..rr.r.r..ro.r.', 'r.r.o.r.r.r.o.5.'];
const KICK = ['9...9...9...9...', '9.....8.9.......', '9.......9.7.....', '9.....7...8.....'];
const HAT = ['7.4.7.4.7.4.7.4.', '7354735473547354', '..7...7...7...7.'];
const FILL = ['9.8.7.8.9.8.99', '........9.98.7.9', '....9.9.8.8.7799', '........9988776'];
const ARP = [[0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 1, 3, 2, 4, 3, 5], [0, 3, 1, 4, 2, 5, 1, 4], [4, 2, 3, 1, 2, 0, 3, 1]];

export default {
  id: 'marginal98', name: 'Contramaré FM', bpm: [97, 117], keys: [9, 11, 2, 4, 6, 7], modes: ['aeolian', 'aeolian', 'ionian', 'dorian'], lift: 0.3, loose: 0.003, tail: 2.2,
  forms: ['I8 A16 B8 A8 B8 C8 B8 E4', 'I8 A8 B8 A8 B8 C8 B16 E4', 'I4 A16 B8 A16 B8 C8 B16 E4', 'I8 A16 B16 A8 C8 B16 E8'],
  grammars: {
    aeolian: { $A: ['i bVI bIII bVII', 'i i bVI bVII', 'i bVII bVI bVIIsus4', 'i bIII bVII iv'], $B: ['bVI bVII i bIII bVI bVII i i', 'bVI bIII bVII i bVI bIII bVII bVII', 'iv bVI bIII bVII iv bVI bVII bVII'], $C: ['bVImaj7 bVImaj7 iv7 iv7 bVImaj7 bVImaj7 bVII bVII', 'iv7 iv7 i i bVI bVI bVII bVIIsus4'], $E: ['bVI bVII bVI i', 'iv bVI bVII i'] },
    dorian: { $A: ['i7 IV i7 bVII', 'i i IV bVII', 'i7 bVII IV IV'], $B: ['bIII bVII i IV bIII bVII IV IV', 'bVII IV i i bVII IV bIII bIII'], $C: ['bIIImaj7 bIIImaj7 bVII bVII bIIImaj7 bIIImaj7 IV IV'], $E: ['bIII bVII IV i'] },
    ionian: { $A: ['Iadd9 vi7 IVadd9 IVadd9', 'Iadd9 iii7 IVadd9 IVadd9', 'Iadd9 Iadd9 vi7 IV'], $B: ['IV V vi iii IV V Iadd9 Iadd9', 'vi IV I/3 V vi IV Vsus4 V'], $C: ['ii7 ii7 vi vi ii7 ii7 IV Vsus4', 'vi vi iii iii IV IV V V'], $E: ['IV Vsus4 IV Iadd9'] },
  },
  cells: ['x---x---x-x-x---', 'x-----x-x---x---', '..x-x-x-x-----x-', 'x---x-x-..x-x---', 'x-------x-x-x-x-', 'x-x-x-----x-x---', 'x-----x-----x-x-'],
  drums: ['kick', 'snare', 'hat', 'open', 'clap', 'tom', 'crash'],
  layers: {
    I: 'pad arp hat@4 kick@4', A: 'pad bass kick snare hat lead@0', A1: 'pad bass kick snare hat arp lead', B: 'pad bass kick snare hat open arp lead bell clap crash', B2: 'pad bass kick snare hat open arp lead bell clap crash stab',
    C: 'pad arp bass@4 keys tom@4', E: 'pad arp bass kick lead',
  },
  *write(P) {
    const bass = P.pick('bass', BASS); const kick = [P.pick('kick.a', KICK), P.pick('kick.b', KICK.slice(0, 2))]; const hat = [P.pick('hat.a', HAT), P.pick('hat.b', HAT.slice(0, 2))]; const arp = P.pick('arp', ARP); const r = P.stream('fills');
    const hook = { lo: 64, hi: 84, cells: this.cells, leap: 0.14 }; const verse = { ...hook, lo: 60, hi: 78, leap: 0.08 };
    for (const s of P.sections) {
      const chorus = s.kind === 'B'; const pads = P.voiced(s, 'pad', 4, 52, 72);
      for (const c of pads) { if (!P.closing(s, c.at / 4)) c.v.forEach((n) => P.has(s, 'pad') && P.add('pad', s, c.at, c.beats * 0.99, n, chorus ? 0.72 : 0.8, { c: chorus ? 0.75 : s.kind === 'C' ? 0.35 : 0.5 })); }
      for (let bar = 0; bar < s.bars; bar++) {
        if (bar && bar % 2 === 0) yield;
        if (P.closing(s, bar)) break; const fill = P.turning(s, bar) && s.kind !== 'C'; const at = bar * 4;
        P.drum('kick', s, bar, chorus ? kick[1] : kick[0], 0.95); if (!fill) P.drum('snare', s, bar, '....9.......9...', 0.92); else P.drum('snare', s, bar, '....9...........', 0.92);
        P.drum('hat', s, bar, chorus ? hat[1] : hat[0], 0.6 + 0.2 * s.energy); if (chorus) { P.drum('open', s, bar, '..............5.', 0.7, 0.45); P.drum('clap', s, bar, '....7.......7...', 0.6); }
        if (bar === 0) P.drum('crash', s, bar, '7...............', 0.8);
        if (fill) { const row = FILL[Math.floor(r() * FILL.length)]; for (let i = 0; i < row.length; i++) if (row[i] !== '.') P.add('tom', s, at + i / 4, 0.25, 57 - 2 * Math.floor(i / 2.5), Number(row[i]) / 10); }
        else if (s.kind === 'C') P.drum('tom', s, bar, '9......7......7.', 0.5);
        // Bass: root, octave, fifth of the chord; the last eighth leans into the next root.
        if (P.has(s, 'bass', bar)) for (let i = 0; i < 16; i++) {
          const w = s.kind === 'C' ? 'r.......r.......'[i] : bass[i]; if (w === '.') continue; const b = at + i / 4; const c = P.chordAt(s, b); const root = P.low(c.bass, 33); let len = 0.42; if (s.kind === 'C') len = 1.9;
          P.add('bass', s, b, len, w === 'o' ? root + 12 : w === '5' ? P.low(c.tones[2], root) : root, i % 4 === 0 ? 0.95 : 0.8, { c: chorus ? 0.8 : 0.5 });
        }
        if (P.has(s, 'arp', bar)) {
          const tones = []; const c = P.chordAt(s, at); for (let p = 60; tones.length < 6; p++) if (c.tones.includes(p % 12)) tones.push(p);
          for (let i = 0; i < 16; i++) { if (chorus && i % 4 === 3) continue; P.add('arp', s, at + i / 4, 0.22, tones[arp[i % 8]], (i % 4 === 0 ? 0.85 : i % 2 ? 0.5 : 0.65), { c: 0.35 + 0.5 * Math.min(1, (bar + i / 16) / s.bars) }); }
        }
        if (P.has(s, 'stab', bar)) for (const i of [3, 6]) for (const n of P.chordAt(s, at + i / 4).tones.slice(0, 3)) P.add('stab', s, at + i / 4, 0.3, P.low(n, 64), 0.5, { double: true });
      }
      yield;
      if (s.kind === 'A' || chorus) {
        const t = yield* P.tune(s, chorus ? hook : verse); P.sing('lead', s, t, chorus ? 0.88 : 0.75); if (P.has(s, 'bell')) P.sing('bell', s, t.filter((n) => n.strong), 0.6, { move: 12, x: () => ({ double: true }) });
      } else if (s.kind === 'C') {
        // The middle thinks for a moment: a slow line on the electric piano, the chord falling away under it.
        P.sing('keys', s, yield* P.tune(s, { name: 'middle', lo: 67, hi: 84, cells: ['x-------x---x---', 'x-----x-x-------', '..x-x-x-x-------'], leap: 0.1 }), 0.8, { hold: 1.2 }); for (const c of P.voiced(s, 'keys', 3, 55, 72)) [0.5, 1.5, 2.5].forEach((b, i) => P.add('keys', s, c.at + b, 0.8, c.v[2 - i], 0.45, { double: i === 1 }));
      }
      if (s.last) P.close(s, [['pad', 4, 52, 72], ['bass', 1, 33, 45], ['arp', 3, 60, 79, { roll: 0.25 }], ['crash', 0, 0, 0]], 0.75);
      yield;
    }
  },
};

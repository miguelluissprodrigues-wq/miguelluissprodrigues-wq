/** The composer of the radio: same seed, same piece; notes in their mode; forms that add up; six idioms that do not share their harmony; names. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOGUE, STATION_IDS, STYLES, compose, composing } from '../../src/audio/radio/compose.js';
import { HOUSES, TITLES } from '../../src/audio/radio/names.js';
import { DESKS, ident } from '../../src/audio/radio/desks.js';
import { INSTRUMENTS } from '../../src/audio/radio/instruments.js';
import { Score } from '../../src/audio/radio/score.js';
import { chordOf, chordScale, language, voicing } from '../../src/audio/radio/theory.js';

const ALL = STATION_IDS.flatMap((id) => Array.from({ length: CATALOGUE }, (_, n) => compose(id, n)));
const DRUM = (p, part) => INSTRUMENTS[DESKS[p.station].parts[part].i].fixed;
const chordAt = (s, beat) => s.chords.filter((c) => c.at <= beat + 1e-6).at(-1);

test('six stations, at least ten pieces each', () => { assert.equal(STATION_IDS.length, 6); assert.ok(CATALOGUE >= 10); assert.throws(() => compose('nowhere', 0), RangeError); });

test('same seed, same piece; other seed, other piece', () => {
  for (const id of STATION_IDS) { const p = compose(id, 3); assert.deepEqual(p, ALL.find((q) => q.station === id && q.number === 3)); const tunes = new Set(ALL.filter((q) => q.station === id).map((q) => q.events.filter((e) => e.sung || e.part === 'hook').slice(0, 24).map((e) => e.n - q.tonic).join())); assert.ok(tunes.size === CATALOGUE, id + ': tunes ' + tunes.size); const all = new Set(ALL.filter((q) => q.station === id).map((q) => q.events.filter((e) => e.n !== null).slice(0, 200).map((e) => e.n).join())); assert.equal(all.size, CATALOGUE); }
});

test('two to three and a half minutes, bars that add up, a form with an introduction, returns, a middle and an end', () => {
  for (const p of ALL) {
    const at = `${p.station} ${p.number}`; assert.ok(p.length >= 120 && p.length <= 210, `${at}: ${p.length} s`); let bar = 0; for (const s of p.sections) { assert.equal(s.bar0, bar, at); bar += s.bars; let beat = 0; for (const c of s.chords) { assert.ok(Math.abs(c.at - beat) < 1e-9, at); beat += c.beats; } assert.ok(Math.abs(beat - s.bars * p.beats) < 1e-9, at); }
    assert.equal(bar, p.bars); const kinds = p.sections.map((s) => s.kind); assert.equal(kinds[0], 'I'); assert.equal(kinds.at(-1), 'E'); assert.ok(kinds.filter((k) => k === 'A').length >= 2, at + ': the first part returns'); assert.ok(kinds.includes('C') && kinds.indexOf('C') > kinds.indexOf('A') && kinds.lastIndexOf('A') > 0, at);
    const total = p.bars * p.beats; for (const e of p.events) assert.ok(e.b >= 0 && e.b < total && e.d > 0 && e.at >= 0 && e.at <= p.body + 0.05 && e.v > 0 && e.v <= 1, `${at}: ${JSON.stringify(e)}`);
    for (let i = 1; i < p.events.length; i++) assert.ok(p.events[i].at >= p.events[i - 1].at, at + ': in order');
    // Notes on the last chord, and nothing that begins after it.
    assert.ok(p.events.some((e) => e.s === p.sections.length - 1 && e.b >= total - p.beats), at + ': closes'); const last = p.sections.at(-1).chords.at(-1); assert.equal(last.root, p.tonic, at + ': ends at home');
  }
});

test('every note is of the mode or the chord, or a chromatic step that says so and is resolved', () => {
  let steps = 0; let notes = 0;
  for (const p of ALL) {
    const line = {}; for (const e of p.events) if (e.n !== null && !DRUM(p, e.part)) (line[e.part] ||= []).push(e); for (const l of Object.values(line)) l.sort((a, b) => a.b - b.b);
    for (const [part, l] of Object.entries(line)) for (const [i, e] of l.entries()) {
      const s = p.sections[e.s]; const c = chordAt(s, e.b - s.beat0 + (e.early ? 0.25 : 0) + 0.001); const pc = (((e.n - s.shift) % 12) + 12) % 12; notes++;
      if (e.approach) { steps++; const next = l.slice(i + 1).find((q) => q.b > e.b + 0.01); assert.ok(next && Math.abs(next.n - e.n) <= 2 || next && Math.abs((next.n - e.n) % 12) <= 1, `${p.station} ${p.number} ${part}: the step at ${e.b} goes nowhere`); continue; }
      assert.ok(chordScale(s.mode, s.tonic, c)[pc] || c.tones.includes(pc), `${p.station} ${p.number} ${part}: ${e.n} at ${e.b} over ${c.symbol} in ${s.tonic} ${s.mode}`);
    }
  }
  assert.ok(steps > 50 && steps < notes * 0.01, `${steps} of ${notes}`);
});

test('tunes: consonant on strong beats, within the range of the instrument, no leap beyond an octave, a motif that comes again', () => {
  for (const p of ALL) {
    const at = `${p.station} ${p.number}`; const sung = p.events.filter((e) => e.sung && !e.double); if (p.station !== 'linhanoite') assert.ok(sung.length > 60, at + ': ' + sung.length);
    for (const e of sung) { const s = p.sections[e.s]; if (e.strong) assert.ok(chordAt(s, e.b - s.beat0 + 0.001).tones.includes((((e.n - s.shift) % 12) + 12) % 12), `${at}: ${e.part} ${e.n} at ${e.b}`); assert.ok(e.n >= 60 && e.n <= 90, `${at}: ${e.part} ${e.n}`); }
    const main = sung.filter((e) => e.part === 'lead' || e.part === 'guitarra' || e.part === 'vibes' || e.part === 'reed' || e.part === 'right').sort((a, b) => a.b - b.b); for (let i = 1; i < main.length; i++) if (main[i].s === main[i - 1].s) assert.ok(Math.abs(main[i].n - main[i - 1].n) <= 13, `${at}: leap from ${main[i - 1].n} to ${main[i].n} at ${main[i].b}`);
    // The first section of a kind and its return share most strong notes.
    const a = p.sections.filter((s) => s.kind === 'A'); if (p.station !== 'linhanoite') { const key = (s) => new Set(main.filter((e) => e.s === s.index && e.strong && e.b - s.beat0 < 8 * p.beats).map((e) => `${Math.floor((e.b - s.beat0) * 4) / 4}:${e.n - s.shift}`)); const [x, y] = [key(a[0]), key(a[1])]; let same = 0; for (const k of x) if (y.has(k)) same++; assert.ok(x.size > 3 && same / x.size > 0.7, `${at}: ${same} of ${x.size} come back`); }
  }
});

test('basses stay in the bass and chords in the middle; the arrangement breathes', () => {
  for (const p of ALL) {
    for (const e of p.events) { if (e.n === null || DRUM(p, e.part)) continue; if (['bass', 'sub'].includes(e.part)) assert.ok(e.n >= 30 && e.n <= 59, `${p.station} ${p.number}: ${e.n}`); else assert.ok(e.n >= 36 && e.n <= 102, `${p.station} ${p.number} ${e.part}: ${e.n}`); }
    const thick = p.sections.map((s) => new Set(p.events.filter((e) => e.s === s.index).map((e) => e.part)).size); assert.ok(Math.max(...thick) >= thick[0] + 2, `${p.station} ${p.number}: ${thick}`);
  }
});

test('drums: a fill at the end of a section, more than one pattern', () => {
  for (const p of ALL) { if (p.station === 'classicadacosta') { assert.ok(!p.events.some((e) => e.n === null)); continue; } const bars = new Set(); for (const e of p.events) if (e.n === null) { const b = Math.floor(e.b / 4 + 1e-6); (bars[b] ||= []).push(e.part + (e.b % 4)); } const forms = new Set(Object.values(bars).map((l) => l.sort().join())); assert.ok(forms.size >= 4, `${p.station} ${p.number}: ${forms.size}`); }
});

test('no two stations share a grammar, nor a progression it can give', () => {
  // Progressions of the sections as roots and thirds, whatever is stacked on them; a vamp of one chord is no progression.
  const plain = (row) => row.map((c) => { const q = chordOf(c.symbol, 0); return `${q.root}${q.intervals.includes(3) ? 'm' : ''}:${c.beats}`; }).join(' ');
  const speak = (id) => { const g = STYLES[id].grammars; const out = new Set(); for (const mode of Object.values(g)) for (const start of ['$A', '$B', '$C']) if (mode[start]) for (const row of language(mode, start)) { assert.ok([16, 32].includes(row.reduce((s, c) => s + c.beats, 0)), `${id} ${start}: ${row.map((c) => c.symbol)}`); for (const c of row) chordOf(c.symbol, 0); out.add(plain(row)); } return out; };
  const all = STATION_IDS.map((id) => [id, speak(id)]); const both = []; for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) { assert.notDeepEqual(STYLES[all[i][0]].grammars, STYLES[all[k][0]].grammars); for (const row of all[i][1]) if (all[k][1].has(row)) both.push(`${all[i][0]} and ${all[k][0]}: ${row}`); } assert.deepEqual(both, []);
});

test('chords: symbols, scales, voicings', () => {
  assert.deepEqual(chordOf('V7', 0).tones, [7, 11, 2, 5]); assert.deepEqual(chordOf('bVImaj7', 9).tones, [5, 9, 0, 4]); assert.equal(chordOf('I/3', 2).bass, 6); assert.throws(() => chordOf('H7', 0), RangeError);
  const has = chordScale('aeolian', 9, chordOf('V7', 9)); assert.ok(has[8] && !has[7], 'the leading tone takes the place of the seventh');
  let before = null; for (const c of ['i7', 'iv7', 'bVII7', 'bIIImaj7']) { const v = voicing(chordOf(c, 9), 4, 52, 72, before); assert.equal(v.length, 4); assert.ok(v[0] >= 52 && v[3] <= 72); if (before) assert.ok(v.reduce((s, n, i) => s + Math.abs(n - before[i]), 0) <= 14, c); before = v; }
});

test('names: none twice in a station, both languages, nothing like a real act, brand, song or station', () => {
  const words = Object.values(HOUSES).flat().concat(Object.values(TITLES).flat()); assert.equal(new Set(words).size, words.length);
  // Words that stand in the names of known Portuguese and other acts, stations, labels and songs.
  const real = /\b(marginal|amália|mariza|camané|carminho|madredeus|ornatos|delfins|xutos|heróis|legião|trovante|resistência|buraka|capitão fausto|linda martini|dead combo|ala dos|gnr|uhf|rfm|antena|comercial|renascença|cidade fm|smooth|orbital|mega hits|jobim|gilberto|garota|ipanema|cesária|tubarões|bonga|lisboa antiga|estranha forma|uma casa portuguesa|barco negro|kraftwerk|depeche|new order|daft|kites?|pale|m83|chromatics|kavinsky|nightcall|blue in green|satin|emi|sony|universal|valentim|vice|wave ?103|flash)\b/i;
  for (const w of words) assert.ok(!real.test(w), w); for (const id of STATION_IDS) { const n = ALL.filter((p) => p.station === id); assert.equal(new Set(n.map((p) => p.title)).size, CATALOGUE); assert.ok(new Set(n.map((p) => p.artist)).size >= 5); assert.ok(!real.test(STYLES[id].name), STYLES[id].name); assert.ok(!/\d/.test(STYLES[id].name), 'no frequency in a name'); }
});

test('idents: a few seconds, one of its own for each station', () => { const seen = new Set(); for (const id of STATION_IDS) { const i = ident(id); assert.ok(i.length > 2 && i.length < 5, `${id} ${i.length}`); seen.add(i.events.map((e) => e.n).join()); for (const e of i.events) assert.ok(DESKS[id].parts[e.part], e.part); } assert.equal(seen.size, 6); });

test('every part has a strip on its desk', () => { for (const p of ALL) for (const e of p.events) assert.ok(DESKS[p.station].parts[e.part], `${p.station}: ${e.part}`); });

test('composing goes in slices', () => { let slices = 0; for (const id of STATION_IDS) { const g = composing(id, 1); while (!g.next().done) slices++; } assert.ok(slices > 6 * 14, String(slices)); });

test('what one slice writes is little, and none takes 2 ms', () => {
  for (const id of STATION_IDS) for (const number of [0, 1]) {
    const score = new Score(STYLES[id], number); let before = 0; let k = 0; for (const g of [score.plan(), STYLES[id].write(score)]) { let r; do { r = g.next(); k++; const n = score.events.length - before; assert.ok(n <= 160, `${id} ${number}: ${n} notes in slice ${k}`); before = score.events.length; } while (!r.done); }
    // The clock, too: the best of five runs, as others use this machine.
    let best = null; for (let i = 0; i < 5; i++) { const g = composing(id, number); const l = []; let r; do { const t = performance.now(); r = g.next(); l.push(performance.now() - t); } while (!r.done); best = best ? best.map((v, j) => Math.min(v, l[j])) : l; } assert.ok(Math.max(...best) < 2, `${id} ${number}: ${Math.max(...best).toFixed(2)} ms`);
  }
});

test('held notes of the tune do not rub against the chords under them', () => {
  for (const id of STATION_IDS) {
    let all = 0; let rubs = 0; for (const p of ALL) {
      if (p.station !== id) continue; const chords = p.events.filter((e) => !e.sung && e.n !== null && !e.approach && !DRUM(p, e.part));
      for (const e of p.events) if (e.sung && e.dur >= 0.35 && !e.double) { all++; const s = p.sections[e.s]; const c = chordAt(s, e.b - s.beat0 + 0.001); if (chords.some((a) => a.s === e.s && a.part !== e.part && [1, 13].includes(Math.abs(a.n - e.n)) && Math.min(a.at + a.dur, e.at + e.dur) - Math.max(a.at, e.at) > 0.2 && chordAt(s, a.b - s.beat0 + (a.early ? 0.25 : 0) + 0.001) === c)) rubs++; }
    }
    // The other idioms lean on such notes now and then; the soft jazz of Baía Lounge must not.
    assert.ok(rubs <= all * (id === 'baialounge' ? 0.01 : 0.07), `${id}: ${rubs} of ${all}`);
  }
});

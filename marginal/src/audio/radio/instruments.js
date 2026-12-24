/**
 * The instruments: every note is rendered once into a buffer, a few pitches for each instrument, and played at the speed that
 * gives the pitch wanted. Pure arithmetic in generators that yield every millisecond or so: for `ctx.scheduler`, and for Node.
 *
 * `kind: 'shot'`: struck or plucked, dies away by itself. `kind: 'loop'`: held; the buffer is a beginning and a loop of whole periods.
 */
import { TAU, add, biquad, envelope, fade, filter, noise, resonate, saturate, strike, worked } from '../synth/dsp.js';
import { mulberry32 } from '../../core/hash.js';

export const hertz = (n) => 440 * 2 ** ((n - 69) / 12);

/** Smooths the corner of a saw or pulse, so that nothing folds back from above half the sample rate. */
const blep = (t, dt) => { if (t < dt) { const x = t / dt; return x + x - x * x - 1; } if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; } return 0; };

/**
 * Held tone: `head` seconds and then a loop of about `loop` seconds in which every voice makes a whole number of turns, vibrato included.
 * @param {{ cents?: number, gain?: number, wave?: 'saw'|'pulse'|'sine'|'triangle', width?: number, times?: number }[]} voices
 * @returns {Generator<void, { data: Float32Array, start: number, end: number }>} `start`, `end`: loop, seconds
 */
function* held(sr, hz, voices, { head = 0.25, loop = 1, vibrato = 0, rate = 5.4, seed = 1 }) {
  const turns = Math.max(8, Math.round(hz * loop)); const n = Math.round(turns * sr / hz); const h = Math.round(head * sr); const data = new Float32Array(h + n); const random = mulberry32(seed); const waves = Math.max(1, Math.round(rate * n / sr));
  for (const v of voices) {
    const times = v.times || 1; let off = Math.round(turns * times * ((v.cents || 0) / 1200) * Math.LN2); const k = (turns * times + off) / n;
    const swing = random() * TAU; const depth = vibrato / 1200 * Math.LN2; const g = v.gain ?? 1; let ph = random(); const w = v.width ?? 0.5; const slow = TAU * waves / n;
    for (let i = 0; i < data.length; i++) {
      // The vibrato grows over the beginning; within the loop it is a whole number of waves.
      const dt = depth ? k * (1 + depth * Math.min(1, i / h) * Math.sin(slow * (i - h) + swing)) : k; let y;
      if (v.wave === 'sine') y = Math.sin(TAU * ph); else if (v.wave === 'triangle') y = 1 - 4 * Math.abs(ph - 0.5);
      else if (v.wave === 'pulse') { let q = ph + 1 - w; if (q >= 1) q -= 1; y = (2 * ph - 1 - blep(ph, dt)) - (2 * q - 1 - blep(q, dt)); } else y = 2 * ph - 1 - blep(ph, dt);
      data[i] += g * y; ph += dt; if (ph >= 1) ph -= 1; if ((i & 4095) === 4095) yield worked(16384);
    }
  }
  return { data, start: h / sr, end: (h + n) / sr };
}

/** The last millimetre: what the filter's memory leaves at the seam is spread over 6 ms. */
function seam(t, sr) { const a = Math.round(t.start * sr); const b = Math.round(t.end * sr); const m = Math.min(Math.round(0.006 * sr), a); for (let i = 1; i <= m; i++) { const k = 1 - i / (m + 1); t.data[b - i] += (t.data[a - i] - t.data[b - i]) * k; } return t; }

/** Plucked string: a burst of noise runs round a delay line of one period and loses its brightness. */
function* string(sr, hz, { seconds, ring = 2, soft = 0.4, treble = 0.3, at = 0.17, seed = 1 }) {
  // `treble`: seconds that 5 kHz lives. The higher the note, the more often it passes the filter.
  const dull = Math.min(0.45, 15.6 / (hz * treble) * (sr / 32000) ** 2);
  const n = Math.round(seconds * sr); const out = new Float32Array(n); const period = sr / hz; const w = TAU * hz / sr;
  // The averaging filter and the all-pass take part of the period; the rest is whole samples.
  const lag = Math.atan2(dull * Math.sin(w), 1 - dull + dull * Math.cos(w)) / w; let whole = Math.floor(period - lag - 0.12); const rest = period - lag - whole; const c = Math.sin((1 - rest) * w / 2) / Math.sin((1 + rest) * w / 2);
  const line = new Float32Array(whole); const random = mulberry32(seed); let y = 0; for (let i = 0; i < whole; i++) { y += (random() * 2 - 1 - y) * (1 - soft); line[i] = y; }
  // Plucked at a part of its length: the overtones with a node there are missing.
  const comb = line.slice(); const d = Math.max(1, Math.round(at * whole)); let mean = 0; for (let i = 0; i < whole; i++) { line[i] = comb[i] - 0.85 * comb[(i + whole - d) % whole]; mean += line[i]; } mean /= whole; for (let i = 0; i < whole; i++) line[i] -= mean;
  const g = 10 ** (-3 * period / (sr * ring)); const loss = g / Math.sqrt((1 - dull) ** 2 + dull ** 2 + 2 * dull * (1 - dull) * Math.cos(w)); const hold = Math.min(loss, 0.99995);
  let last = 0; let px = 0; let py = 0; let p = 0;
  for (let i = 0; i < n; i++) { const x = line[p]; out[i] = x; const f = hold * ((1 - dull) * x + dull * last); last = x; const a = c * f + px - c * py; px = f; py = a; line[p] = a; if (++p >= whole) p = 0; if ((i & 8191) === 8191) yield worked(32768); }
  return out;
}

const shape = (a, d) => (t) => (t < a ? t / a : Math.exp(-(t - a) / d));
const flat = (sr, seconds) => new Float32Array(Math.round(seconds * sr));
/** Bring to an RMS of the loudest quarter of a second; what stands out above 0.6 is bent, never above 0.95. */
function* even(data, sr, rms) {
  let most = 0; const w = Math.min(data.length, Math.round(sr / 4)); for (let i = 0; i + w <= data.length; i += w) { let e = 0; for (let k = i; k < i + w; k++) e += data[k] * data[k]; most = Math.max(most, e / w); yield worked(w); }
  const g = rms / Math.sqrt(most || 1); for (let i = 0; i < data.length; i++) { const v = data[i] * g; const m = Math.abs(v); data[i] = m < 0.6 ? v : Math.sign(v) * (0.6 + 0.35 * Math.tanh((m - 0.6) / 0.35)); if ((i & 16383) === 16383) yield worked(32768); } yield worked(2 * (data.length & 16383)); return data;
}
const loop = (make, rms = 0.2) => function* (sr, hz, seed) { const t = yield* make(sr, hz, seed); seam(t, sr); yield* even(t.data, sr, rms); return { channels: [t.data], start: t.start, end: t.end }; };
const shot = (make, rms = 0.2, tail = 0.05) => function* (sr, hz, seed) { const b = yield* make(sr, hz, seed); yield* even(b, sr, rms); fade(b, sr, 0.0004, tail); return { channels: [b] }; };

function* cymbal(sr, seconds, decay, low, seed, ring) {
  const b = flat(sr, seconds); yield* noise(b, seed); const r = mulberry32(seed); if (ring) for (let k = 0; k < 6; k++) { const f = 3100 + 1370 * k * (1 + 0.21 * r()); for (let i = 0; i < b.length; i++) { b[i] += ring * Math.sign(Math.sin(TAU * f * i / sr)); if ((i & 8191) === 8191) yield worked(32768); } yield worked(4 * (b.length & 8191)); }
  yield* filter(b, sr, 'highpass', low); yield* filter(b, sr, 'highpass', low * 0.8); yield* envelope(b, sr, shape(0.001, decay)); return b;
}
function* thud(sr, { from, to, drop, decay, seconds, click = 0.2, drive = 1.6 }) {
  const b = flat(sr, seconds); let ph = 0; for (let i = 0; i < b.length; i++) { const t = i / sr; ph += (to + (from - to) * Math.exp(-t / drop)) / sr; b[i] = Math.sin(TAU * ph) * Math.exp(-t / decay); if ((i & 4095) === 4095) yield worked(16384); }
  yield* saturate(b, drive); if (click) { const c = flat(sr, 0.02); yield* noise(c, 7); yield* filter(c, sr, 'lowpass', 5200); yield* envelope(c, sr, shape(0.0003, 0.003)); add(b, c, click); } return b;
}
function* skin(sr, hz, { bend = 1.25, decay = 0.16, slap = 0.2, seconds = 0.5, seed = 5 }) {
  const b = flat(sr, seconds); let ph = 0; let q = 0; for (let i = 0; i < b.length; i++) { const t = i / sr; const f = hz * (1 + (bend - 1) * Math.exp(-t / 0.02)); ph += f / sr; q += 1.59 * f / sr; b[i] = Math.sin(TAU * ph) * Math.exp(-t / decay) + 0.4 * Math.sin(TAU * q) * Math.exp(-t / (decay * 0.45)); if ((i & 4095) === 4095) yield worked(32768); } yield worked(8 * (b.length & 4095));
  const s = flat(sr, 0.09); yield* noise(s, seed); yield* filter(s, sr, 'bandpass', 1900, 0.9); yield* envelope(s, sr, shape(0.0005, 0.014)); add(b, s, slap * 3); return b;
}
function* burst(sr, seconds, bands, env, seed) { const b = flat(sr, seconds); yield* noise(b, seed); const out = yield* resonate(b, sr, bands); yield* envelope(out, sr, env); return out; }

const HI = 32000; const LO = 24000;
const span = (lo, hi, step) => { const out = []; for (let n = lo; n <= hi; n += step) out.push(n); return out; };
const drum = (make, rms, seconds) => ({ kind: 'shot', sr: HI, notes: [60], fixed: true, make: shot((sr, _, seed) => make(sr, seed), rms, seconds) });

/**
 * id → `{ kind, sr, notes, make(sr, hz, seed), fixed? }`. `notes`: MIDI pitches that are rendered; a note in between takes the nearest. `fixed`: a drum, played as it is, or
 * bent from note 60. All of an instrument come out equally loud.
 */
export const INSTRUMENTS = {
  // ---- held ----
  pad: { kind: 'loop', sr: LO, notes: span(50, 75, 5), *make(sr, hz, seed) {
    const channels = []; let t; for (const c of [0, 1]) { t = yield* held(sr, hz, [{ cents: -9 - c }, { cents: 7 + 3 * c }, { cents: c ? -3 : 4, gain: 0.8 }, { times: 0.5, wave: 'triangle', gain: 0.5 }], { loop: 1.4, seed: seed + c }); yield* filter(t.data, sr, 'lowpass', Math.min(4200, 900 + 5 * hz), 0.6); seam(t, sr); yield* even(t.data, sr, 0.17); channels.push(t.data); }
    const n = Math.min(channels[0].length, channels[1].length); return { channels: channels.map((c) => c.subarray(0, n)), start: t.start, end: t.end };
  } },
  saw: { kind: 'loop', sr: HI, notes: span(57, 87, 5), make: loop(function* (sr, hz, seed) { const t = yield* held(sr, hz, [{ cents: -6 }, { cents: 6 }], { loop: 0.8, seed }); yield* filter(t.data, sr, 'lowpass', 9000); return t; }) },
  lead: { kind: 'loop', sr: HI, notes: span(60, 90, 5), make: loop(function* (sr, hz, seed) { const t = yield* held(sr, hz, [{ cents: -5 }, { cents: 5, gain: 0.8 }, { wave: 'pulse', width: 0.32, gain: 0.7 }], { head: 0.3, loop: 1.1, vibrato: 11, seed }); yield* filter(t.data, sr, 'lowpass', Math.min(6500, 2400 + 4 * hz), 0.8); return t; }) },
  soft: { kind: 'loop', sr: HI, notes: span(60, 85, 5), make: loop(function* (sr, hz, seed) { const t = yield* held(sr, hz, [{ wave: 'triangle' }, { wave: 'pulse', width: 0.42, gain: 0.22, cents: 4 }], { head: 0.35, loop: 1.1, vibrato: 14, rate: 4.8, seed }); yield* filter(t.data, sr, 'lowpass', 3600); return t; }) },
  bow: { kind: 'loop', sr: HI, notes: span(38, 88, 5), make: loop(function* (sr, hz, seed) {
    const t = yield* held(sr, hz, [{ cents: -7 }, { cents: 5, gain: 0.9 }, { cents: 12, gain: 0.5 }], { head: 0.3, loop: 1.2, vibrato: 13, rate: 5.6, seed });
    // The wooden body, and the hair of the bow in the beginning.
    yield* filter(t.data, sr, 'peak', 480, 1.2, { db: 4 }); yield* filter(t.data, sr, 'peak', 1150, 1.6, { db: 3 }); yield* filter(t.data, sr, 'peak', 2700, 1.4, { db: 3 }); yield* filter(t.data, sr, 'lowpass', 4300, 0.6); yield* filter(t.data, sr, 'highpass', Math.min(180, hz * 0.8), 0.7);
    const h = flat(sr, 0.2); yield* noise(h, seed); yield* filter(h, sr, 'bandpass', 2600, 0.8); yield* envelope(h, sr, shape(0.03, 0.06)); add(t.data, h, 0.5); return t;
  }) },
  reed: { kind: 'loop', sr: HI, notes: span(52, 87, 5), make: loop(function* (sr, hz, seed) {
    // Two rows of reeds tuned a little apart, which beat, and a quiet one an octave above.
    const t = yield* held(sr, hz, [{ wave: 'pulse', width: 0.22 }, { wave: 'pulse', width: 0.27, cents: 13, gain: 0.85 }, { wave: 'pulse', width: 0.3, times: 2, gain: 0.25, cents: 3 }], { head: 0.16, loop: 1, seed });
    yield* filter(t.data, sr, 'peak', 950, 1.1, { db: 5 }); yield* filter(t.data, sr, 'peak', 2300, 1.5, { db: 4 }); yield* filter(t.data, sr, 'lowpass', 5600, 0.6); yield* filter(t.data, sr, 'highpass', 220, 0.6);
    const h = flat(sr, 0.05); yield* noise(h, seed); yield* filter(h, sr, 'bandpass', 3100, 1); yield* envelope(h, sr, shape(0.004, 0.012)); add(t.data, h, 0.6); return t;
  }) },
  organ: { kind: 'loop', sr: LO, notes: span(55, 80, 5), make: loop((sr, hz, seed) => held(sr, hz, [{ wave: 'sine' }, { wave: 'sine', times: 2, gain: 0.6 }, { wave: 'sine', times: 3, gain: 0.35 }, { wave: 'sine', times: 4, gain: 0.18, cents: 3 }], { head: 0.05, loop: 0.8, seed })) },
  sbass: { kind: 'loop', sr: LO, notes: span(31, 56, 5), make: loop((sr, hz, seed) => held(sr, hz, [{}, { cents: 6, gain: 0.7 }, { wave: 'pulse', times: 1, gain: 0.6 }], { head: 0.05, loop: 0.9, seed }), 0.24) },
  sub: { kind: 'loop', sr: LO, notes: span(31, 51, 5), make: loop(function* (sr, hz, seed) { const t = yield* held(sr, hz, [{ wave: 'sine' }, { wave: 'triangle', times: 2, gain: 0.35 }, { wave: 'triangle', times: 3, gain: 0.16 }], { head: 0.05, loop: 0.8, seed }); yield* saturate(t.data, 1.3); return t; }, 0.26) },
  acid: { kind: 'loop', sr: LO, notes: span(45, 70, 5), make: loop((sr, hz, seed) => held(sr, hz, [{}], { head: 0.05, loop: 0.6, seed })) },

  /** A bass that a small speaker can say, too: its third to sixth overtone stand by themselves above the filter's reach. */
  club: { kind: 'loop', sr: LO, notes: span(31, 56, 5), make: loop((sr, hz, seed) => held(sr, hz, [{}, { cents: 6, gain: 0.6 }, { wave: 'pulse', gain: 0.6 }, { wave: 'sine', times: 4, gain: 0.5 }, { wave: 'sine', times: 6, gain: 0.42 }, { wave: 'sine', times: 8, gain: 0.3 }], { head: 0.05, loop: 0.9, seed }), 0.24) },

  // ---- plucked and struck ----
  twelve: { kind: 'shot', sr: HI, notes: span(55, 90, 5), make: shot(function* (sr, hz, seed) {
    // A pair of wires for each note, a few cents apart, the lower ones with an octave: that is the shimmer.
    const o = { seconds: 1.9, ring: Math.min(2.6, 900 / hz + 0.9), soft: 0.3, treble: 0.55, at: 0.13 }; const a = yield* string(sr, hz * 1.0012, { ...o, seed }); const b = yield* string(sr, hz * (hz < 260 ? 2 : 1) * 0.9988, { ...o, seed: seed + 1 }); add(a, b, hz < 260 ? 0.55 : 0.9);
    const out = yield* resonate(a, sr, [[290, 1.4, 0.5], [620, 1.6, 0.4], [3400, 1.2, 0.5]], 0.75); yield* filter(out, sr, 'highpass', 130); return out;
  }, 0.17) },
  nylon: { kind: 'shot', sr: HI, notes: span(38, 83, 5), make: shot(function* (sr, hz, seed) {
    const a = yield* string(sr, hz, { seconds: hz < 200 ? 1.7 : 1.3, ring: Math.min(2.2, 420 / hz + 0.7), soft: 0.66, treble: 0.16, at: 0.24, seed }); const out = yield* resonate(a, sr, [[105, 1.2, 0.5], [215, 1.8, 0.6], [410, 2, 0.35]], 0.8); yield* filter(out, sr, 'lowpass', 5200); return out;
  }, 0.17) },
  fbass: { kind: 'shot', sr: LO, notes: span(31, 56, 5), make: shot(function* (sr, hz, seed) {
    const a = yield* string(sr, hz, { seconds: 1.6, ring: 1.9, soft: 0.8, treble: 0.1, at: 0.3, seed }); yield* filter(a, sr, 'lowpass', 1500); const s = flat(sr, 1.6); yield* strike(s, sr, [[hz, 0.5, 1.8], [2 * hz, 0.22, 1.2], [3 * hz, 0.08, 0.7]]); yield* even(a, sr, 0.2); yield* even(s, sr, 0.2); add(a, s, 1.1); yield* saturate(a, 1.8); return a;
  }, 0.24) },
  piano: { kind: 'shot', sr: HI, notes: span(38, 93, 5), make: shot(function* (sr, hz, seed) {
    const long = Math.min(3.2, 1.2 + 260 / hz); const out = flat(sr, Math.min(2.9, long)); const r = mulberry32(seed); const parts = []; const stiff = 0.00035 * (hz / 262) ** 1.2;
    for (let k = 1; k <= 18 && k * hz < 9000; k++) {
      const f = k * hz * Math.sqrt(1 + stiff * k * k); const a = Math.abs(Math.sin(Math.PI * k * 0.125)) + 0.12; const g = a * Math.exp(-0.2 * (k - 1) * (0.6 + hz / 900)) / k ** 0.35; const t = long * 2.2 / (1 + 0.28 * k);
      // Two or three wires that part from one another: a quick loss first, then a long quiet one.
      parts.push([f * (1 + 0.0002 * r()), g * 0.7, t * 0.42], [f * (1 - 0.0003 * r()), g * 0.34, t * 1.25]);
    }
    yield* strike(out, sr, parts); const h = flat(sr, 0.06); yield* noise(h, seed); yield* filter(h, sr, 'lowpass', 900 + hz); yield* envelope(h, sr, shape(0.0006, 0.008)); add(out, h, 0.6); fade(out, sr, 0.0015, 0.3); return out;
  }, 0.17, 0.3) },
  epiano: { kind: 'shot', sr: HI, notes: span(55, 85, 5), make: shot(function* (sr, hz) {
    const b = flat(sr, 1.9); for (let i = 0; i < b.length; i++) { const t = i / sr; const p = TAU * hz * t; b[i] = (Math.sin(p + 1.1 * Math.exp(-t / 0.35) * Math.sin(p)) + 0.18 * Math.exp(-t / 0.05) * Math.sin(p * 9.01)) * Math.exp(-t / 0.75); if ((i & 2047) === 2047) yield worked(20000); } return b;
  }, 0.17, 0.2) },
  vibes: { kind: 'shot', sr: HI, notes: span(62, 87, 5), make: shot(function* (sr, hz, seed) {
    const b = flat(sr, 2.3); yield* strike(b, sr, [[hz, 1, 3.4], [hz * 3.98, 0.22, 0.9], [hz * 9.7, 0.08, 0.25]]); const h = flat(sr, 0.02); yield* noise(h, seed); yield* filter(h, sr, 'lowpass', 2400); yield* envelope(h, sr, shape(0.0005, 0.004)); add(b, h, 0.25);
    yield* envelope(b, sr, (t) => 1 - 0.28 * Math.min(1, t * 3) * (0.5 - 0.5 * Math.cos(TAU * 5.1 * t))); return b;
  }, 0.18, 0.3) },
  bell: { kind: 'shot', sr: HI, notes: span(74, 98, 6), make: shot(function* (sr, hz) { const b = flat(sr, 1.4); yield* strike(b, sr, [[hz, 1, 1.6], [hz * 2.76, 0.35, 0.7], [hz * 5.4, 0.16, 0.3]]); return b; }, 0.15, 0.2) },

  // ---- drums ----
  kick: drum((sr) => thud(sr, { from: 190, to: 52, drop: 0.028, decay: 0.16, seconds: 0.5, click: 0.35 }), 0.3), boom: drum((sr) => thud(sr, { from: 240, to: 47, drop: 0.035, decay: 0.2, seconds: 0.55, click: 0.5, drive: 2.4 }), 0.32), softkick: drum((sr) => thud(sr, { from: 110, to: 58, drop: 0.03, decay: 0.13, seconds: 0.4, click: 0.1, drive: 1 }), 0.26),
  // The kick of the clubs: `boom` with a knock above it that a telephone still gives.
  knock: drum(function* (sr) { const b = yield* thud(sr, { from: 240, to: 47, drop: 0.035, decay: 0.2, seconds: 0.55, click: 0.7, drive: 2.4 }); const k = yield* thud(sr, { from: 900, to: 330, drop: 0.012, decay: 0.045, seconds: 0.25, click: 0, drive: 1.6 }); add(b, k, 0.42); return b; }, 0.32),
  // The gate: a long bright room that is cut off at once.
  gated: drum(function* (sr, seed) { const b = yield* thud(sr, { from: 330, to: 185, drop: 0.02, decay: 0.09, seconds: 0.5, click: 0 }); const n = flat(sr, 0.5); yield* noise(n, seed); yield* filter(n, sr, 'highpass', 700); yield* filter(n, sr, 'lowpass', 7500); yield* envelope(n, sr, (t) => (t < 0.21 ? 0.35 + 0.65 * Math.exp(-t / 0.05) : 0.35 * Math.exp(-(t - 0.21) / 0.012))); add(b, n, 0.8); return b; }, 0.24),
  snare: drum(function* (sr, seed) { const b = yield* thud(sr, { from: 290, to: 190, drop: 0.015, decay: 0.07, seconds: 0.32, click: 0 }); const n = flat(sr, 0.32); yield* noise(n, seed); yield* filter(n, sr, 'highpass', 1100); yield* envelope(n, sr, shape(0.0005, 0.06)); add(b, n, 0.6); return b; }, 0.19),
  rim: drum((sr, seed) => burst(sr, 0.12, [[1650, 9, 1.6], [2500, 7, 0.9], [540, 5, 1]], shape(0.0003, 0.014), seed), 0.1), clap: drum(function* (sr, seed) { const b = flat(sr, 0.3); yield* noise(b, seed); yield* filter(b, sr, 'bandpass', 1350, 0.9); yield* envelope(b, sr, (t) => { const k = t < 0.03 ? Math.exp(-(t % 0.0102) / 0.004) : Math.exp(-(t - 0.03) / 0.055); return k; }); return b; }, 0.16),
  hat: drum((sr, seed) => cymbal(sr, 0.12, 0.018, 7000, seed, 0.16), 0.07), open: drum((sr, seed) => cymbal(sr, 0.5, 0.12, 6400, seed, 0.16), 0.1), crash: drum((sr, seed) => cymbal(sr, 1.6, 0.45, 3600, seed, 0.1), 0.11, 0.3), shaker: drum(function* (sr, seed) { const b = flat(sr, 0.14); yield* noise(b, seed); yield* filter(b, sr, 'bandpass', 6300, 1.1); yield* envelope(b, sr, (t) => (t < 0.022 ? t / 0.022 : Math.exp(-(t - 0.022) / 0.022))); return b; }, 0.07),
  brush: drum(function* (sr, seed) { const b = flat(sr, 0.34); yield* noise(b, seed); yield* filter(b, sr, 'bandpass', 3400, 0.5); yield* envelope(b, sr, (t) => (t < 0.035 ? 0.3 + 0.7 * t / 0.035 : Math.exp(-(t - 0.035) / 0.075))); return b; }, 0.09),
  scraper: drum(function* (sr, seed) { const b = flat(sr, 0.12); yield* noise(b, seed); const out = yield* resonate(b, sr, [[4200, 5, 1], [6900, 6, 0.8]]); yield* envelope(out, sr, (t) => (0.4 + 0.6 * Math.abs(Math.sin(Math.PI * 62 * t))) * (t < 0.01 ? t / 0.01 : Math.exp(-(t - 0.01) / 0.035))); return out; }, 0.08),
  tom: { kind: 'shot', sr: HI, notes: [48, 55], fixed: true, make: shot(function* (sr, hz, seed) { const b = yield* skin(sr, hz, { bend: 1.5, decay: 0.17, slap: 0.25, seconds: 0.6, seed }); return b; }, 0.24) },
  hand: { kind: 'shot', sr: HI, notes: [55, 62], fixed: true, make: shot((sr, hz, seed) => skin(sr, hz * 1.08, { bend: 1.12, decay: 0.12, slap: 0.16, seconds: 0.42, seed }), 0.19) }, slap: drum(function* (sr, seed) { const b = yield* skin(sr, 330, { bend: 1.05, decay: 0.03, slap: 0.9, seconds: 0.2, seed }); return b; }, 0.14),
  riser: { kind: 'shot', sr: LO, notes: [60], fixed: true, make: shot(function* (sr, _, seed) {
    const s = 7.6; const b = flat(sr, s); yield* noise(b, seed); let y1 = 0; let y2 = 0; let x1 = 0; let x2 = 0; let c = null;
    for (let i = 0; i < b.length; i++) { const u = i / b.length; if ((i & 255) === 0) c = biquad('bandpass', 400 * 14 ** u, 1.4, sr); const x = b[i]; const y = c[0] * x + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; b[i] = y * u * u; if ((i & 8191) === 8191) yield worked(32768); } return b;
  }, 0.14, 0.02) },
  /** Between two stations. */
  static: drum(function* (sr, seed) { const b = flat(sr, 0.5); yield* noise(b, seed); yield* filter(b, sr, 'bandpass', 1900, 0.6); const r = mulberry32(seed); const crack = Float32Array.from({ length: 40 }, () => 0.35 + 0.65 * r()); yield* envelope(b, sr, (t) => crack[Math.min(39, Math.floor(t * 80))] * Math.min(1, t / 0.04) * Math.min(1, (0.5 - t) / 0.12)); return b; }, 0.09),
};

/** Impulse response of the hall, in slices: noise that dies and darkens. @returns {Generator<void, Float32Array[]>} two channels of unit energy */
export function* hall(sampleRate, seconds = 1.7) {
  const out = []; const n = Math.round(seconds * sampleRate); const quiet = Math.round(0.018 * sampleRate);
  for (const c of [0, 1]) {
    const bright = new Float32Array(n); yield* noise(bright, 41 + c); const dark = bright.slice(); yield* filter(bright, sampleRate, 'lowpass', 6200); yield* filter(dark, sampleRate, 'lowpass', 1700); const b = bright; let e = 0;
    for (let i = 0; i < n; i++) { const t = (i - quiet) / (n - quiet); b[i] = t < 0 ? 0 : (bright[i] * (1 - t) ** 3 + 1.9 * dark[i] * t) * Math.exp(-6.2 * t) * (1 - t) * Math.min(1, t * 60); if ((i & 4095) === 4095) yield worked(16384); }
    yield* filter(b, sampleRate, 'highpass', 190); for (let i = 0; i < n; i++) e += b[i] * b[i]; yield; const g = 1 / Math.sqrt(e || 1); for (let i = 0; i < n; i++) b[i] *= g; out.push(b); yield;
  }
  return out;
}

/** Nearest rendered pitch of an instrument. */
export function sampleFor(inst, n) { const { notes } = INSTRUMENTS[inst]; let best = notes[0]; if (n !== null) for (const m of notes) if (Math.abs(m - n) < Math.abs(best - n)) best = m; return best; }

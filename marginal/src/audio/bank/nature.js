/** Sea, wind, rain, thunder, birds and insects. Table format: `./index.js`. */
import { TAU, add, envelope, fade, filter, level, loopify, noise, peakTo, resonate, samples, saturate, smooth, sweep, tone, uniform } from '../synth/dsp.js';
import { band, drift, grains } from './road.js';

const mono = (seconds, sr) => new Float32Array(samples(seconds, sr));
const bed = (make, o) => ({ sr: 22050, loop: true, bus: 'ambience', gain: 1, ref: 6, max: 120, priority: 1, make, ...o });
const shot = (o) => ({ sr: 24000, bus: 'ambience', gain: 1, ref: 10, max: 300, priority: 1, ...o });

/** Two channels made alike from different seeds. */
const wide = (make, rms) => function* (sr, seed) { const out = [yield* make(sr, seed), yield* make(sr, seed + 1009)]; yield* level(out, rms); return out; };

/** The open sea on the shore: many waves at once, some nearer. */
function* surf(sr, seed) {
  const seconds = 9; const b = yield* band(seconds, sr, seed, { low: 45, high: 900, soft: 0.3, step: 1.5, peak: [170, 0.7, 4] });
  const hiss = yield* band(seconds, sr, seed + 3, { low: 800, high: 5200, color: 'white' }); yield* envelope(hiss, sr, drift(seed + 4, 1.8, 0.05, 1, seconds)); add(b, hiss, 0.42); return b;
}
/** Small waves in the bay: water that comes, turns and runs back through the shingle. */
function* lap(sr, seed) {
  const seconds = 8; const b = mono(seconds, sr); const r = uniform(seed);
  for (let i = 0; i < 4; i++) { const len = 1.6 + 0.6 * r(); const w = mono(len, sr); yield* noise(w, seed + 11 * i, 1); yield* sweep(w, sr, (t) => 420 + 1500 * Math.sin(Math.PI * Math.min(1, t / len)) ** 2, 0.8); yield* envelope(w, sr, (t) => smooth(0, 0.5, t) * (1 - smooth(0.55, len, t))); add(b, w, 0.6 + 0.4 * r(), (i + 0.3 * r()) * 2 * sr, true); }
  add(b, yield* grains(seconds, sr, seed + 5, { rate: 30, len: 0.02, f: [500, 1700] }), 0.25); add(b, yield* band(seconds, sr, seed + 6, { low: 100, high: 700 }), 0.1); return b;
}
/** One wave that breaks on the beach and runs out. */
const breaker = function* (sr, seed) {
  const r = uniform(seed); const len = 5.2; const b = mono(len, sr); yield* noise(b, seed, 1); const peak = 1.1 + 0.3 * r();
  yield* sweep(b, sr, (t) => 260 + 2300 * smooth(0.3, peak, t) * Math.exp(-Math.max(0, t - peak) * 0.55), 0.6, 'lowpass');
  yield* envelope(b, sr, (t) => (0.18 * smooth(0, 0.8, t) + smooth(peak - 0.45, peak, t)) * Math.exp(-Math.max(0, t - peak) * 0.95) * (1 - smooth(4, len, t)));
  yield* tone(b, sr, { f: (t) => 58 + 25 * Math.exp(-Math.abs(t - peak) * 4), a: (t) => 0.5 * Math.exp(-(((t - peak) / 0.22) ** 2)) });
  add(b, yield* grainsLate(len, sr, seed, peak), 0.25); peakTo([b], 0.8); fade(b, sr, 0.02, 0.1); return [b];
};
function* grainsLate(len, sr, seed, at) { const g = yield* grains(len, sr, seed + 7, { rate: 500, len: 0.004, f: [1800, 5200], wrap: false }); yield* envelope(g, sr, (t) => smooth(at, at + 0.7, t) * Math.exp(-Math.max(0, t - at - 0.7) * 1.1)); return g; }

function* wind(sr, seed) {
  const seconds = 8; const x = 0.4; const b = mono(seconds + x, sr); yield* noise(b, seed, 1, 'pink'); const at = drift(seed + 1, 0.9, 180, 560, seconds);
  yield* sweep(b, sr, at, 1.6); yield* envelope(b, sr, drift(seed + 2, 1.1, 0.35, 1, seconds)); return loopify(b, sr, seconds, x);
}
function* needles(sr, seed) { const seconds = 7; const b = yield* band(seconds, sr, seed, { low: 700, high: 4200, soft: 0.5, step: 1.2, peak: [1700, 0.8, 6] }); return b; }
function* rain(sr, seed) { const b = yield* band(4, sr, seed, { low: 900, high: 7500, color: 'white', soft: 0.08 }); yield* level([b], 0.1); add(b, yield* grains(4, sr, seed + 1, { rate: 380, len: 0.004, f: [1400, 6000], power: 3 }), 0.6); return b; }

/** A few hundred insects: pulses of a hard, high rattle that swell and fall together. */
function* cicadas(sr, seed) {
  const seconds = 5; const b = mono(seconds, sr);
  for (let k = 0; k < 4; k++) {
    const r = uniform(seed + k * 31); const f = 4300 + 1500 * r(); const n = mono(seconds, sr); yield* noise(n, seed + k, 1); yield* filter(n, sr, 'bandpass', f, 9, { wrap: true }); yield* filter(n, sr, 'bandpass', f, 6, { wrap: true });
    const beat = Math.round((62 + 38 * r()) * seconds) / seconds; const swell = drift(seed + 40 + k, 0.8, 0.25, 1, seconds);
    for (let i = 0; i < n.length; i++) { const p = (i / sr * beat) % 1; n[i] *= Math.exp(-p * 3.6); if (i % 8192 === 8191) yield; }
    yield* envelope(n, sr, swell); add(b, n, 1);
  }
  return b;
}
/** Night: single crickets, each with its own pitch and its own rhythm. */
function* crickets(sr, seed) {
  const seconds = 6; const b = mono(seconds, sr);
  for (let k = 0; k < 7; k++) {
    const r = uniform(seed + k * 17); const f = 3900 + 900 * r(); const every = seconds / Math.round(seconds / (0.55 + 0.5 * r())); const pulses = 3 + Math.floor(r() * 2); const g = 0.15 + 0.85 * r() ** 2; const off = r() * every;
    const chirp = mono(pulses * 0.031, sr); for (let p = 0; p < pulses; p++) yield* tone(chirp, sr, { f: f * (1 - 0.01 * p), a: (t) => Math.sin(Math.PI * Math.min(1, t / 0.021)) ** 2, from: p * 0.031, seconds: 0.021, partials: [[1, 1], [2, 0.08]] });
    for (let t = off; t < seconds + off - 1e-6; t += every) add(b, chirp, g, t * sr, true);
    yield;
  }
  return b;
}

/** A gull: falling, nasal calls, the later ones shorter. */
const gull = function* (sr, seed) {
  const r = uniform(seed); const n = 1 + Math.floor(r() * 5); const base = 760 + 260 * r(); const b = mono(0.35 * n + 0.75, sr); let t = 0.01;
  for (let i = 0; i < n; i++) {
    const len = (i === 0 ? 0.6 : 0.3) * (0.85 + 0.3 * r()); const f = base * (1 + 0.06 * r()); const part = mono(len, sr);
    yield* tone(part, sr, { f: (s) => { const p = s / len; return f * (0.78 + 0.62 * Math.sin(Math.PI * Math.min(1, p * 1.7)) * (p < 0.59 ? 1 : 0.9) - 0.12 * p) * (1 + 0.02 * Math.sin(TAU * 47 * s)); }, a: (s) => smooth(0, 0.04, s) * (1 - smooth(len * 0.55, len, s)), partials: [[1, 0.55], [2, 1], [3, 0.8], [4, 0.45], [5, 0.25]] });
    add(b, part, 1 - 0.1 * i, t * sr); t += len * 0.8 + 0.05;
  }
  const o = yield* resonate(b, sr, [[1750, 2.2, 1.2], [2900, 3, 0.7]], 0.4); yield* saturate(o, 1.2); peakTo([o], 0.6); fade(o, sr, 0.002, 0.05); return [o];
};

const thunder = function* (sr, seed) {
  const len = 7; const b = mono(len, sr); yield* noise(b, seed, 1, 'pink'); yield* filter(b, sr, 'lowpass', 260, 0.6); yield* filter(b, sr, 'highpass', 38); const roll = drift(seed + 1, 0.21, 0.1, 1);
  yield* envelope(b, sr, (t) => smooth(0, 0.25, t) * roll(t) * (0.35 + 0.65 * Math.exp(-t * 0.8)) * (1 - smooth(4, len, t))); add(b, yield* band(len - 0.5, sr, seed + 2, { low: 150, high: 900, soft: 0.8, step: 0.3 }), 0.1);
  yield* envelope(b, sr, (t) => 1 - smooth(5, len, t)); peakTo([b], 0.85); fade(b, sr, 0.03, 0.2); return [b];
};

export const NATURE = {
  surf: bed(wide(surf, 0.16)), lap: bed(wide(lap, 0.12)), wind: bed(wide(wind, 0.14)), pines: bed(wide(needles, 0.13)), rain: bed(wide(rain, 0.14)), cicadas: bed(wide(cicadas, 0.09)), crickets: bed(wide(crickets, 0.07)),
  wave: shot({ variants: 3, make: breaker, gain: 0.8, ref: 22, max: 420, priority: 2 }), gull: shot({ variants: 5, make: gull, gain: 0.34, ref: 22, max: 320, jitter: 0.07 }),
  thunder: shot({ variants: 2, make: thunder, gain: 0.75, ref: 500, max: 9000, priority: 4 }),
};

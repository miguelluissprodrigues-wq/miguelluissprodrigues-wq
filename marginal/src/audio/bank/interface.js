/**
 * Sounds of the menus and notices. One family: a plucked, slightly glassy string in the notes of D major with the sixth,
 * and paper for what arrives on paper. Table format: `./index.js`.
 */
import { add, envelope, fade, filter, noise, peakTo, resonate, samples, smooth, sweep, tone } from '../synth/dsp.js';

const mono = (seconds, sr) => new Float32Array(samples(seconds, sr));
const N = { D4: 293.66, Fs4: 369.99, A4: 440, B4: 493.88, D5: 587.33, E5: 659.26, Fs5: 739.99, A5: 880, B5: 987.77, D6: 1174.66, Fs6: 1479.98 };

/** A plucked note: partials that die the sooner the higher they are, and a touch of the finger. */
export function* pluck(b, sr, f, { at = 0, gain = 1, ring = 0.5 }) {
  for (const [m, g, k] of [[1, 1, 1], [2.003, 0.45, 0.62], [3.01, 0.2, 0.4], [4.03, 0.12, 0.25], [6.1, 0.05, 0.14]]) yield* tone(b, sr, { f: f * m, a: (t) => gain * g * Math.min(1, t / 0.002) * Math.exp(-t * 5 / (ring * k)), from: at, seconds: 2 * ring * k });     // 87 dB down: over
  return b;
}
const notes = (seconds, list, o = {}) => function* (sr, seed) {
  const b = mono(seconds, sr); for (const [n, at, gain, ring] of list) yield* pluck(b, sr, typeof n === 'number' ? n : N[n], { at, gain, ring });
  if (o.paper) { const p = mono(seconds, sr); yield* noise(p, seed, 1); yield* sweep(p, sr, (t) => 1500 + 9000 * t, 1.1); yield* envelope(p, sr, (t) => o.paper * smooth(0, 0.05, t) * (1 - smooth(0.12, 0.24, t)) * (0.6 + 0.4 * Math.sin(390 * t))); add(b, p); }
  yield* envelope(b, sr, (t) => 1 - smooth(seconds * 0.7, seconds, t)); peakTo([b], o.peak || 0.5); fade(b, sr, 0.0008, 0.03); return [b];
};
const ui = (make, gain = 0.5) => ({ sr: 32000, bus: 'ui', gain, flat: true, priority: 9, make });

export const INTERFACE = {
  'ui.move': ui(notes(0.12, [['A5', 0, 0.8, 0.09]], { peak: 0.3 }), 0.32),
  'ui.confirm': ui(notes(0.4, [['D5', 0, 0.8, 0.22], ['A5', 0.06, 0.9, 0.35]]), 0.42),
  'ui.back': ui(notes(0.36, [['A5', 0, 0.7, 0.18], ['D5', 0.06, 0.9, 0.3]]), 0.42),
  'ui.error': ui(notes(0.34, [[466.16, 0, 0.9, 0.2], [440, 0.09, 0.9, 0.26]]), 0.42),
  'ui.postcard': ui(notes(0.75, [['Fs5', 0.13, 0.7, 0.4], ['B5', 0.2, 0.8, 0.6]], { paper: 0.9 }), 0.5),
  'ui.ping': ui(notes(0.7, [['D6', 0, 0.8, 0.55], ['Fs6', 0.09, 0.5, 0.55]]), 0.4),
  'ui.save': ui(notes(0.8, [['D5', 0, 0.7, 0.4], ['Fs5', 0.08, 0.7, 0.4], ['B5', 0.16, 0.8, 0.6]]), 0.4),
  'ui.money': ui(function* (sr, seed) { const b = mono(0.42, sr); for (const [t, f] of [[0, 2350], [0.055, 3120], [0.1, 2790]]) for (const [m, g] of [[1, 1], [1.53, 0.5], [2.27, 0.3]]) yield* tone(b, sr, { f: f * m, a: (s) => g * Math.exp(-s * 21), from: t }); const n = mono(0.42, sr); yield* noise(n, seed, 0.2); yield* envelope(n, sr, (t) => Math.exp(-t * 240)); add(b, n); peakTo([b], 0.4); fade(b, sr); return [b]; }, 0.36),
  'ui.alert': ui(notes(0.7, [['D5', 0, 1, 0.2], ['E5', 0.13, 1, 0.2], ['D5', 0.26, 1, 0.4]]), 0.45),
  // A phrase of our own for a mission passed: up the chord with the sixth, and a wide last chord.
  'ui.passed': ui(notes(2.9, [['D4', 0, 0.8, 0.7], ['A4', 0.13, 0.8, 0.7], ['B4', 0.26, 0.85, 0.7], ['Fs5', 0.39, 0.9, 0.9], ['E5', 0.62, 0.8, 0.6], ['D4', 0.88, 0.9, 1.9], ['A4', 0.9, 0.8, 1.9], ['D5', 0.92, 0.9, 1.9], ['Fs5', 0.94, 0.8, 1.9], ['A5', 0.96, 0.8, 1.9]], { peak: 0.65 }), 0.6),
  'ui.failed': ui(notes(2.2, [['B4', 0, 0.8, 0.7], ['A4', 0.22, 0.8, 0.7], [349.23, 0.44, 0.9, 0.8], [146.83, 0.72, 1, 1.5], [220, 0.74, 0.7, 1.5], ['D4', 0.76, 0.6, 1.5]], { peak: 0.6 }), 0.55),
  'ui.arrested': ui(function* (sr, seed) { const b = mono(0.9, sr); const n = mono(0.9, sr); yield* noise(n, seed, 1); for (const t of [0.02, 0.36]) { const d = mono(0.3, sr); yield* tone(d, sr, { f: (s) => 82 + 70 * Math.exp(-s * 50), a: (s) => 0.8 * Math.exp(-s * 20), partials: [[1, 1], [4.2, 0.5]] }); add(b, d, 1, t * sr); } yield* envelope(n, sr, (t) => Math.exp(-Math.abs(t - 0.02) * 80) + Math.exp(-Math.abs(t - 0.36) * 80)); const o = yield* resonate(n, sr, [[420, 2, 1], [1300, 2, 0.6]], 0.3); add(b, o); yield* filter(b, sr, 'lowpass', 4000); peakTo([b], 0.7); fade(b, sr); return [b]; }, 0.6),
};

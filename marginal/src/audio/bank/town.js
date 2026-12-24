/** Sounds of people and of the town: steps, clothes, blows, arms, bells, trains, crossings, cafés. Table format: `./index.js`. */
import { TAU, add, envelope, fade, filter, level, loopify, noise, peakTo, resonate, samples, saturate, smooth, strike, sweep, tone, uniform } from '../synth/dsp.js';
import { band, drift, grains } from './road.js';

const mono = (seconds, sr) => new Float32Array(samples(seconds, sr));
const shot = (o) => ({ sr: 32000, bus: 'world', gain: 1, ref: 4, max: 60, priority: 1, ...o });
const loop = (o) => ({ sr: 24000, loop: true, bus: 'world', gain: 1, ref: 6, max: 120, priority: 1, ...o });

/** A step: heel, then sole. `knock` partials of the heel, `rub` band of the sole, `crumbs` grains, `vary`: how far the takes lie apart, share. */
const step = ({ knock = [], rub = [1800, 0.8], rubbing = 0.4, gap = 0.055, crumbs = 0, f = [1500, 5000], seconds = 0.26, low = 9000, vary = 0 }) => function* (sr, seed) {
  const b = mono(seconds, sr); const r = uniform(seed); const v = 0.9 + 0.2 * r(); const off = () => (vary ? 1 + vary * (2 * r() - 1) : 1);
  // Another board, another place on the sole: each take has its own partials, its own time between heel and sole, its own rub.
  if (vary) { knock = knock.map(([hz, g, t]) => [hz * off(), g * off(), t * off()]); gap *= off(); rub = [rub[0] * off(), rub[1]]; rubbing *= off(); }
  yield* strike(b, sr, knock.map(([hz, g, t]) => [hz * v, g, t]), 0.002);
  yield* strike(b, sr, knock.map(([hz, g, t]) => [hz * v * 1.18, g * 0.5, t * 0.8]), gap);
  const n = mono(seconds, sr); yield* noise(n, seed + 1, 1); yield* filter(n, sr, 'bandpass', rub[0] * v, rub[1]);
  yield* envelope(n, sr, (t) => rubbing * (Math.exp(-t * 70) + (t > gap * 0.6 ? 0.8 * Math.exp(-Math.abs(t - gap - 0.025) * 48) : 0))); add(b, n);
  if (crumbs) { const c = yield* grains(seconds, sr, seed + 2, { rate: crumbs, len: 0.004, f, wrap: false }); yield* envelope(c, sr, (t) => smooth(0, 0.02, t) * (1 - smooth(0.09, seconds * 0.9, t))); add(b, c, 0.8); }
  yield* filter(b, sr, 'lowpass', low); peakTo([b], 0.7); fade(b, sr, 0.0005, 0.04); return [b];
};
const foot = (make, gain) => shot({ make, gain, variants: 4, ref: 3, max: 24, jitter: 0.09 });

/** Report of a firearm: crack, body, tail in the street. All our own proportions; no model of any real arm. */
const report = ({ low, crack, tail, seconds, body = 1 }) => function* (sr, seed) {
  const b = mono(seconds, sr); const a = mono(seconds, sr); yield* noise(a, seed, 1); yield* envelope(a, sr, (t) => Math.exp(-t * crack)); add(b, a, 1.4);
  const m = mono(seconds, sr); yield* noise(m, seed + 1, 1); yield* filter(m, sr, 'lowpass', 1500); yield* envelope(m, sr, (t) => Math.exp(-t * 28)); add(b, m, 2.6 * body);
  yield* tone(b, sr, { f: (t) => low * (1 + 2.2 * Math.exp(-t * 50)), a: (t) => body * Math.exp(-t * 24) });
  const e = mono(seconds, sr); yield* noise(e, seed + 2, 1, 'pink'); yield* sweep(e, sr, (t) => 1500 * Math.exp(-t * 2.5) + 250, 0.8); yield* envelope(e, sr, (t) => 0.55 * smooth(0.015, 0.05, t) * Math.exp(-t * tail)); add(b, e);
  yield* saturate(b, 2.2); yield* envelope(b, sr, (t) => 1 - smooth(seconds * 0.7, seconds, t)); peakTo([b], 0.95); fade(b, sr, 0.0003, 0.05); return [b];
};
const clicks = (list) => function* (sr, seed) {
  const last = list[list.length - 1][0] + 0.2; const b = mono(last, sr); const n = mono(last, sr); yield* noise(n, seed, 0.6);
  for (const [t, f, g] of list) yield* strike(b, sr, [[f, g, 0.03], [f * 2.3, g * 0.5, 0.016], [f * 0.42, g * 0.7, 0.04]], t);
  yield* envelope(n, sr, (t) => { let v = 0; for (const [at, , g] of list) if (t >= at) v += g * Math.exp(-(t - at) * 420); return v; }); add(b, n); peakTo([b], 0.6); fade(b, sr); return [b];
};

/** A cry of a vowel or two, without words. `f`: pitch, `v`: formants at the start and the end. */
const cry = (f0, from, to, seconds) => function* (sr, seed) {
  const r = uniform(seed); const k = 0.94 + 0.12 * r(); const b = mono(seconds, sr);
  yield* tone(b, sr, { f: (t) => f0 * k * (0.86 + 0.34 * Math.sin(Math.PI * Math.min(1, (t / seconds) * 1.15))) * (1 + 0.012 * Math.sin(TAU * 6 * t)), partials: Array.from({ length: 16 }, (_, i) => [i + 1, 1 / (i + 1) ** 0.7]) });
  yield* noise(b, seed, 0.25); const out = mono(seconds, sr);
  for (let i = 0; i < 3; i++) { const p = b.slice(); yield* sweep(p, sr, (t) => from[i] + (to[i] - from[i]) * smooth(0.25, 0.8, t / seconds), 7 - i); add(out, p, [1, 0.75, 0.35][i]); }
  yield* envelope(out, sr, (t) => smooth(0, 0.035, t) * (1 - smooth(seconds * 0.62, seconds, t))); peakTo([out], 0.75); fade(out, sr); return [out];
};

/**
 * Talk at many tables, without a word in it: voices made of a pitch and three moving formants, in syllables, then heard from
 * across the square.
 */
function* murmur(sr, seed) {
  const seconds = 8; const out = [mono(seconds, sr), mono(seconds, sr)];
  for (let v = 0; v < 8; v++) {
    const r = uniform(seed + 97 * v); const f0 = r() < 0.5 ? 105 + 40 * r() : 180 + 55 * r(); const line = mono(seconds, sr);
    // Phrases of syllables, 4 to 6 a second, with rests.
    const syl = []; let t = r() * 1.5;
    while (t < seconds - 0.4) { const n = 3 + Math.floor(r() * 9); for (let i = 0; i < n && t < seconds - 0.3; i++) { const d = 0.13 + 0.1 * r(); syl.push([t, d, 0.4 + 0.6 * r(), 0.9 + 0.25 * r() - 0.02 * i]); t += d; } t += 0.35 + 1.6 * r(); }
    let i = 0; const cur = (at) => { while (i + 1 < syl.length && syl[i + 1][0] <= at) i++; const s = syl[i]; return s && at >= s[0] && at < s[0] + s[1] ? s : null; };
    yield* tone(line, sr, { f: (at) => f0 * (cur(at)?.[3] ?? 1), a: (at) => { const s = cur(at); return s ? s[2] * Math.sin(Math.PI * (at - s[0]) / s[1]) : 0; }, partials: [[1, 1], [2, 0.8], [3, 0.65], [4, 0.5], [6, 0.45], [9, 0.3]] });
    const o = mono(seconds, sr); const vowel = drift(seed + v, 0.17, 0, 1);
    const p1 = line.slice(); yield* sweep(p1, sr, (at) => 330 + 420 * vowel(at), 4); add(o, p1); yield;
    const p2 = line; yield* sweep(p2, sr, (at) => 950 + 1100 * vowel(at + 3), 5); add(o, p2, 0.8); yield;
    const pan = 0.15 + 0.7 * r(); const g = 0.35 + 0.65 * r(); add(out[0], o, g * (1 - pan)); yield; add(out[1], o, g * pan);
    yield;
  }
  for (const [i, b] of out.entries()) { yield* filter(b, sr, 'lowpass', 2300, 0.7); const air = yield* band(seconds, sr, seed + 50 + i, { low: 180, high: 1100, soft: 0.2 }); add(b, air, 0.06); fade(b, sr, 0.05, 0.05); yield; }
  yield* level(out, 0.13); return out;
}

function* train(sr, seed) {
  const seconds = 4; const b = yield* band(seconds, sr, seed, { low: 60, high: 1300, soft: 0.1, peak: [240, 0.8, 7] }); const r = uniform(seed);
  // Pairs of axles over the joints, at 12 m/s.
  for (let i = 0; i < 4; i++) for (const d of [0, 0.19, 0.62, 0.81]) { const k = mono(0.12, sr); yield* strike(k, sr, [[120, 1, 0.07], [410, 0.6, 0.05], [1250, 0.3, 0.04]]); add(b, k, 0.35 + 0.2 * r(), (i + d) * sr, true); }
  yield* tone(b, sr, { f: 480, a: 0.05, partials: [[1, 1], [2, 0.5], [3, 0.3]] }); yield* level([b], 0.18); return [b];
}

/** Bell metal: hum, prime, minor third, fifth, octave and above. */
const church = function* (sr) { const b = mono(4.6, sr); const f = 392; yield* strike(b, sr, [[f * 0.5, 0.55, 5.5], [f, 0.7, 3.6], [f * 1.19, 0.65, 2.9], [f * 1.5, 0.3, 2.2], [f * 2, 0.9, 2.1], [f * 2.51, 0.35, 1.3], [f * 3.01, 0.4, 0.9], [f * 4.1, 0.25, 0.5], [f * 5.4, 0.16, 0.25]]); yield* envelope(b, sr, (t) => 1 - smooth(3.6, 4.6, t)); peakTo([b], 0.8); fade(b, sr, 0.0006, 0.02); return [b]; };
const crossingBell = function* (sr) { const seconds = 7.5; const b = mono(seconds, sr); for (let i = 0; i < 19; i++) yield* strike(b, sr, [[1130, 0.6, 0.5], [2260, 0.3, 0.3], [2880, 0.4, 0.22], [4300, 0.15, 0.1]], i * 0.38, i % 2 ? 0.8 : 1); yield* envelope(b, sr, (t) => 1 - smooth(6, 7.5, t)); peakTo([b], 0.7); fade(b, sr); return [b]; };

const clatter = function* (sr, seed) {
  const b = mono(0.9, sr); const r = uniform(seed); let t = 0.01;
  for (let i = 0; i < 3 + Math.floor(r() * 5); i++) { const f = 1900 + 2600 * r(); yield* strike(b, sr, [[f, 0.7, 0.14], [f * 1.62, 0.5, 0.1], [f * 2.41, 0.3, 0.06], [f * 0.41, 0.25, 0.05]], t, 0.35 + 0.65 * r()); t += 0.03 + 0.16 * r() ** 2; }
  yield* envelope(b, sr, (s) => 1 - smooth(0.6, 0.9, s)); peakTo([b], 0.6); fade(b, sr); return [b];
};
const bleeps = (n, f, on) => function* (sr) { const b = mono(1, sr); for (let i = 0; i < n; i++) yield* tone(b, sr, { f, a: (t) => smooth(0, 0.004, t) * (1 - smooth(on - 0.008, on, t)), partials: [[1, 1], [2, 0.15], [3, 0.2]], from: i / n, seconds: on }); peakTo([b], 0.4); return [b]; };

const SOLE = [[185, 0.8, 0.035], [420, 0.7, 0.02], [980, 0.35, 0.012]];
export const TOWN = {
  'step.hard': foot(step({ knock: SOLE, rub: [2100, 0.7], rubbing: 0.5 }), 0.58),
  'step.stone': foot(step({ knock: [[230, 0.8, 0.03], [690, 0.75, 0.022], [1650, 0.5, 0.014], [2700, 0.2, 0.008]], rub: [3000, 0.8], rubbing: 0.4, crumbs: 45 }), 0.62),
  'step.sand': foot(step({ knock: [[95, 0.5, 0.04]], rub: [950, 0.6], rubbing: 1.4, gap: 0.08, crumbs: 500, f: [900, 3000], seconds: 0.34, low: 3000 }), 0.46),
  'step.grass': foot(step({ knock: [[110, 0.7, 0.04]], rub: [2600, 0.5], rubbing: 0.9, gap: 0.07, crumbs: 160, f: [1800, 5200], seconds: 0.3 }), 0.42),
  'step.gravel': foot(step({ knock: [[140, 0.6, 0.03]], rub: [1900, 0.6], rubbing: 0.7, gap: 0.07, crumbs: 900, f: [900, 4200], seconds: 0.34 }), 0.52),
  'step.wood': foot(step({ knock: [[98, 1, 0.1], [205, 0.9, 0.08], [365, 0.6, 0.05], [820, 0.3, 0.02]], rub: [1300, 0.8], rubbing: 0.55, vary: 0.35 }), 0.7),
  'step.water': foot(function* (sr, seed) { const b = mono(0.5, sr); yield* noise(b, seed, 1); yield* sweep(b, sr, (t) => 900 + 1900 * Math.exp(-t * 14), 1.1); yield* envelope(b, sr, (t) => smooth(0, 0.02, t) * Math.exp(-t * 11)); add(b, yield* grains(0.5, sr, seed + 1, { rate: 120, len: 0.014, f: [600, 2200], wrap: false }), 0.35); yield* envelope(b, sr, (t) => 1 - smooth(0.3, 0.5, t)); peakTo([b], 0.7); fade(b, sr); return [b]; }, 0.4),
  /** An arm that goes through the water beside the head. */
  stroke: shot({ variants: 4, ref: 3, max: 30, jitter: 0.09, gain: 0.45, make: function* (sr, seed) { const r = uniform(seed); const at = 0.1 + 0.1 * r(); const low = 500 + 300 * r(); const b = mono(0.7, sr); yield* noise(b, seed, 1); yield* sweep(b, sr, (t) => low + 1100 * smooth(0, at, t) * Math.exp(-t * 4), 1); yield* envelope(b, sr, (t) => smooth(0, at, t) * Math.exp(-Math.max(0, t - at) * 6)); add(b, yield* grains(0.7, sr, seed + 1, { rate: 90, len: 0.016, f: [450, 1700], wrap: false }), 0.3); yield* envelope(b, sr, (t) => smooth(0, 0.05, t) * (1 - smooth(0.4, 0.7, t))); peakTo([b], 0.6); fade(b, sr); return [b]; } }),
  cloth: shot({ variants: 3, make: function* (sr, s) { const b = mono(0.3, sr); yield* noise(b, s, 1, 'pink'); yield* filter(b, sr, 'bandpass', 2400, 0.6); yield* envelope(b, sr, (t) => Math.sin(Math.PI * Math.min(1, t / 0.28)) ** 2 * (0.7 + 0.3 * Math.sin(TAU * 19 * t))); peakTo([b], 0.4); fade(b, sr); return [b]; }, gain: 0.22, max: 12 }),
  land: shot({ variants: 2, make: step({ knock: [[72, 1.6, 0.09], [150, 1, 0.06], [400, 0.5, 0.03]], rub: [1500, 0.6], rubbing: 0.8, gap: 0.03, seconds: 0.32 }), gain: 0.5, max: 30 }),
  punch: shot({ variants: 2, make: function* (sr, s) { const b = mono(0.22, sr); yield* tone(b, sr, { f: (t) => 95 + 130 * Math.exp(-t * 55), a: (t) => 0.7 * Math.exp(-t * 32), partials: [[1, 1], [3.3, 0.6]] }); const n = mono(0.22, sr); yield* noise(n, s, 1); yield* filter(n, sr, 'bandpass', 1100, 0.7); yield* envelope(n, sr, (t) => Math.exp(-t * 70)); add(b, n, 2.6); peakTo([b], 0.8); fade(b, sr, 0.0005, 0.03); return [b]; }, gain: 0.6, max: 40, priority: 3 }),
  swing: shot({ make: function* (sr, s) { const b = mono(0.26, sr); yield* noise(b, s, 1); yield* sweep(b, sr, (t) => 500 + 2200 * Math.sin(Math.PI * Math.min(1, t / 0.24)), 1.6); yield* envelope(b, sr, (t) => Math.sin(Math.PI * Math.min(1, t / 0.25)) ** 2); peakTo([b], 0.5); fade(b, sr); return [b]; }, gain: 0.3, max: 15 }),

  'shot.pistol': shot({ variants: 2, make: report({ low: 118, crack: 95, tail: 8, seconds: 0.9 }), gain: 1, ref: 14, max: 500, priority: 6 }),
  'shot.revolver': shot({ variants: 2, make: report({ low: 92, crack: 70, tail: 6.5, seconds: 1.1, body: 1.25 }), gain: 1.05, ref: 15, max: 550, priority: 6 }),
  'shot.smg': shot({ variants: 3, make: report({ low: 135, crack: 130, tail: 12, seconds: 0.5, body: 0.8 }), gain: 0.8, ref: 13, max: 450, priority: 6 }),
  'shot.shotgun': shot({ variants: 2, make: report({ low: 66, crack: 42, tail: 4.6, seconds: 1.4, body: 1.6 }), gain: 1.2, ref: 17, max: 600, priority: 6 }),
  'shot.rifle': shot({ variants: 2, make: report({ low: 84, crack: 110, tail: 3.8, seconds: 1.6, body: 1.2 }), gain: 1.15, ref: 18, max: 700, priority: 6 }),
  reload: shot({ make: clicks([[0.01, 900, 0.7], [0.32, 640, 1], [0.38, 1500, 0.6], [0.72, 780, 0.9], [0.8, 1250, 0.8]]), gain: 0.4, max: 20, priority: 3 }),
  empty: shot({ make: clicks([[0.005, 1700, 0.8], [0.04, 1100, 0.4]]), gain: 0.4, max: 15, priority: 3 }),
  ricochet: shot({ variants: 2, make: function* (sr, s) { const b = mono(0.5, sr); const r = uniform(s); const f = 2600 + 900 * r(); yield* tone(b, sr, { f: (t) => f * Math.exp(-t * 2.2) * (1 + 0.02 * Math.sin(TAU * 55 * t)), a: (t) => smooth(0, 0.004, t) * Math.exp(-t * 10), partials: [[1, 1], [1.51, 0.4]] }); yield* noise(b, s, 0.12); yield* envelope(b, sr, (t) => Math.exp(-t * 4)); peakTo([b], 0.6); fade(b, sr); return [b]; }, gain: 0.45, max: 70, priority: 3 }),
  shout: shot({ variants: 3, make: cry(205, [560, 1750, 2600], [720, 1150, 2500], 0.42), gain: 0.55, ref: 5, max: 70, priority: 3 }),
  hurt: shot({ variants: 2, make: cry(150, [640, 1100, 2400], [420, 950, 2300], 0.3), gain: 0.5, ref: 4, max: 45, priority: 3 }),
  whistle: shot({ make: function* (sr, s) { const b = mono(0.75, sr); yield* tone(b, sr, { f: (t) => 2350 + 110 * Math.sin(TAU * 38 * t), a: (t) => smooth(0, 0.02, t) * (1 - smooth(0.6, 0.72, t)), partials: [[1, 1], [2, 0.2]] }); yield* noise(b, s, 0.06); yield* envelope(b, sr, (t) => 1 - smooth(0.68, 0.75, t)); peakTo([b], 0.6); fade(b, sr); return [b]; }, gain: 0.5, ref: 8, max: 140, priority: 4 }),

  bell: shot({ sr: 24000, make: crossingBell, gain: 0.6, ref: 10, max: 200, priority: 3 }),
  'bell.church': shot({ sr: 24000, make: church, gain: 0.85, ref: 45, max: 1100, priority: 3 }),
  clatter: shot({ variants: 4, make: clatter, gain: 0.3, ref: 5, max: 60 }),
  'crossing.go': loop({ make: bleeps(8, 1040, 0.05), gain: 0.4, ref: 3, max: 32 }), 'crossing.wait': loop({ make: bleeps(1, 780, 0.035), gain: 0.35, ref: 2.5, max: 18 }),
  train: loop({ make: train, gain: 1.1, ref: 16, max: 420, priority: 3 }),
  'train.brake': shot({ sr: 24000, make: function* (sr, s) { const b = mono(3.4, sr); yield* tone(b, sr, { f: (t) => 1720 - 90 * t + 14 * Math.sin(TAU * 7 * t), a: drift(s, 0.13, 0.3, 1), partials: [[1, 1], [1.47, 0.5], [2.1, 0.3]] }); yield* noise(b, s, 0.5, 'pink'); yield* envelope(b, sr, (t) => smooth(0, 0.7, t) * (1 - smooth(2.4, 3.4, t))); peakTo([b], 0.5); fade(b, sr); return [b]; }, gain: 0.35, ref: 14, max: 250, priority: 2 }),
  murmur: loop({ sr: 16000, make: murmur, bus: 'ambience' }),
  hum: loop({ sr: 22050, bus: 'ambience', make: function* (sr, s) { const out = []; for (const i of [0, 1]) { const b = yield* band(6, sr, s + 13 * i, { low: 55, high: 520, soft: 0.28, step: 1.1, peak: [150, 0.8, 5] }); add(b, yield* band(6, sr, s + 13 * i + 5, { low: 500, high: 1500, soft: 0.5, step: 0.8 }), 0.35); out.push(b); yield; } yield* level(out, 0.14); return out; } }),
};

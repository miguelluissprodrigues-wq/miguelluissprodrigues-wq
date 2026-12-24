/** Sounds of vehicles besides the engine: tyres, wind, horns, doors, warning tones, sirens, blows. Table format: `./index.js`. */
import { TAU, add, bipolar, envelope, fade, filter, level, loopify, noise, peakTo, resonate, samples, saturate, smooth, strike, sweep, tone, uniform, worked, SINE } from '../synth/dsp.js';

const mono = (seconds, sr) => new Float32Array(samples(seconds, sr));

/** Slow random line through points `step` seconds apart, between lo and hi. It closes after `seconds` when given. */
export function drift(seed, step, lo, hi, seconds = 0) {
  const r = uniform(seed); const n = seconds ? Math.max(2, Math.round(seconds / step)) : 64; const v = Array.from({ length: n }, () => lo + (hi - lo) * r());
  const s = seconds ? seconds / n : step;
  return (t) => { const x = t / s; const i = Math.floor(x); const k = x - i; const e = k * k * (3 - 2 * k); return v[i % n] * (1 - e) + v[(i + 1) % n] * e; };
}

/** Noise in a band, made into a loop. `soft`: slow changes of level, share. */
export function* band(seconds, sr, seed, { low = 0, high = 0, q = 0.7, color = 'pink', soft = 0, step = 0.5, peak = null }) {
  const x = 0.3; const b = mono(seconds + x, sr);
  yield* noise(b, seed, 1, color);
  if (low) yield* filter(b, sr, 'highpass', low, q);
  if (high) { yield* filter(b, sr, 'lowpass', high, q); yield* filter(b, sr, 'lowpass', high * 1.3, q); }
  if (peak) yield* filter(b, sr, 'peak', peak[0], peak[1], { db: peak[2] });
  const out = loopify(b, sr, seconds, x);
  if (soft) yield* envelope(out, sr, drift(seed + 3, step, 1 - soft, 1 + soft, seconds));
  return out;
}

/** Many small grains: gravel, spray, crackle. `rate` a second; each a burst of noise of `len` s in a band. */
export function* grains(seconds, sr, seed, { rate, len = 0.004, f = [1200, 5000], wrap = true, power = 2.5 }) {
  const b = mono(seconds, sr); const r = uniform(seed); const s = bipolar(seed + 1); const n = Math.round(rate * seconds);
  for (let i = 0; i < n; i++) {
    const g = r() ** power; const m = samples(len * (0.5 + r()), sr); const w = TAU * (f[0] + (f[1] - f[0]) * r()) / sr; const part = new Float32Array(m);
    let lp = 0;
    for (let k = 0; k < m; k++) { lp += 0.5 * (s() - lp); part[k] = (0.6 * Math.sin(w * k) + lp) * Math.exp((-5 * k) / m) * Math.min(1, k / 6); }
    add(b, part, g, r() * seconds * sr, wrap);
    if (i % 40 === 39) yield;
  }
  return b;
}

function* cobbles(sr, seed) {
  // Rows of setts at the speed of 10 m/s: ninety knocks a second, none like the other.
  const seconds = 3; const b = mono(seconds, sr); const r = uniform(seed); const n = 270;
  for (let k = 0; k < 6; k++) {
    const knock = mono(0.05, sr);
    yield* strike(knock, sr, [[84 + 20 * r(), 0.6, 0.05], [205 + 90 * r(), 0.8, 0.035], [480 + 240 * r(), 1.3, 0.022], [1100 + 500 * r(), 0.7, 0.014]]);
    for (let i = k; i < n; i += 6) add(b, knock, 0.35 + 0.9 * r() ** 2, ((i + 0.55 * r()) / n) * b.length, true);
    yield;
  }
  add(b, yield* band(seconds, sr, seed + 9, { low: 120, high: 1500 }), 0.12);
  yield* level([b], 0.2); return [b];
}

/** A tyre that slides on asphalt: sticking and slipping some 800 times a second, two tones that beat, and hiss. */
function* squeal(sr, seed) {
  const seconds = 2.4; const x = 0.3; const b = mono(seconds + x, sr); const partials = [[1, 1], [2, 0.62], [3, 0.34], [4, 0.16], [5, 0.1]];
  const shake = bipolar(seed); let s1 = 0; let s2 = 0;
  yield* tone(b, sr, { f: (t) => { s1 = 0.9 * s1 + 0.1 * shake(); return 815 * (1 + 0.012 * Math.sin(TAU * 5.1 * t) + 0.055 * s1); }, a: drift(seed + 1, 0.11, 0.45, 1), partials });
  yield* tone(b, sr, { f: (t) => { s2 = 0.9 * s2 + 0.1 * shake(); return 1078 * (1 + 0.015 * Math.sin(TAU * 3.7 * t) + 0.06 * s2); }, a: drift(seed + 2, 0.13, 0.2, 0.75), partials });
  const hiss = mono(seconds + x, sr); yield* noise(hiss, seed + 3, 1); yield* filter(hiss, sr, 'bandpass', 1500, 0.8);
  add(b, hiss, 1.5); yield* saturate(b, 1.2);
  const out = loopify(b, sr, seconds, x); yield* level([out], 0.18); return [out];
}

function* scrape(sr, seed) {
  const seconds = 2; const x = 0.2; const b = mono(seconds + x, sr); yield* noise(b, seed, 1);
  yield* envelope(b, sr, drift(seed + 1, 0.021, 0.05, 1));
  const o = yield* resonate(b, sr, [[640, 5, 0.6], [1430, 9, 1], [2380, 11, 0.9], [3650, 12, 0.7], [5200, 9, 0.4]], 0.12);
  const out = loopify(o, sr, seconds, x); yield* level([out], 0.17); return [out];
}

/** Horns: two reeds of whole hertz, so that one second is a perfect loop. */
const horn = (f, { thin = 0, rasp = 1 } = {}) => function* (sr) {
  const b = mono(1, sr); const partials = Array.from({ length: 14 }, (_, i) => [i + 1, (1 / (i + 1)) ** (0.75 + thin * 0.1) * (i === 0 && thin ? 0.4 : 1)]);
  for (const hz of f) yield* tone(b, sr, { f: hz, a: 0.35, partials });
  yield* saturate(b, 1.2 + rasp); yield* filter(b, sr, 'peak', 2300, 0.9, { wrap: true, db: 9 }); yield* filter(b, sr, 'highpass', 220 + 250 * thin, 0.7, { wrap: true });
  yield* filter(b, sr, 'lowpass', 6200, 0.7, { wrap: true }); yield* level([b], 0.2); return [b];
};

const click = (f, g = 1) => function* (sr, seed) {
  const b = mono(0.05, sr); yield* strike(b, sr, [[f, 1, 0.016], [f * 1.83, 0.6, 0.009], [310, 0.5, 0.02]]);
  const n = mono(0.05, sr); yield* noise(n, seed, 0.5); yield* envelope(n, sr, (t) => Math.exp(-t * 900)); add(b, n); peakTo([b], 0.7 * g); fade(b, sr, 0.0003, 0.01); return [b];
};

const doorOpen = function* (sr, seed) {
  const b = mono(0.55, sr);
  yield* strike(b, sr, [[1750, 0.6, 0.03], [920, 0.7, 0.04], [260, 0.8, 0.06]], 0.005);
  yield* strike(b, sr, [[1350, 0.4, 0.03], [610, 0.5, 0.05]], 0.07);
  const h = mono(0.55, sr); yield* noise(h, seed, 0.5, 'pink'); yield* sweep(h, sr, (t) => 380 + 260 * t, 3); yield* envelope(h, sr, (t) => 0.5 * smooth(0.09, 0.2, t) * (1 - smooth(0.32, 0.5, t))); add(b, h);
  peakTo([b], 0.75); fade(b, sr, 0.0005, 0.05); return [b];
};
const doorClose = (deep) => function* (sr, seed) {
  const b = mono(0.5, sr);
  yield* strike(b, sr, [[74 / deep, 0.8, 0.14], [138 / deep, 0.9, 0.13], [262 / deep, 1, 0.11], [455, 1.2, 0.1], [780, 0.6, 0.06]], 0.002);
  yield* strike(b, sr, [[1500, 0.35, 0.025], [2300, 0.2, 0.02], [860, 0.35, 0.03]], 0.012);
  const n = mono(0.5, sr); yield* noise(n, seed, 0.9); yield* filter(n, sr, 'lowpass', 1100); yield* envelope(n, sr, (t) => Math.exp(-t * 55)); add(b, n);
  const r = mono(0.5, sr); yield* noise(r, seed + 1, 0.5); yield* filter(r, sr, 'bandpass', 2600, 1.5); yield* envelope(r, sr, (t) => 0.4 * Math.exp(-Math.abs(t - 0.05) * 70)); add(b, r);
  peakTo([b], 0.85); fade(b, sr, 0.0005, 0.06); return [b];
};

/** The starter turns the engine over, compression by compression; the last one catches. */
const starter = (pitch, seconds, beats) => function* (sr, seed) {
  const b = mono(seconds, sr); const turn = (t) => 0.72 + 0.28 * Math.cos(TAU * beats * t);
  yield* tone(b, sr, { f: (t) => pitch * (0.8 + 0.2 * smooth(0, 0.12, t)) * (0.93 + 0.07 * turn(t)), a: (t) => 0.5 * turn(t), partials: [[1, 1], [2, 0.7], [3, 0.55], [5, 0.3], [7, 0.2]] });
  const n = mono(seconds, sr); yield* noise(n, seed, 1.2, 'pink'); yield* filter(n, sr, 'bandpass', 1500, 0.8); yield* envelope(n, sr, (t) => turn(t + 0.4 / beats)); add(b, n);
  const th = mono(seconds, sr); for (let i = 0; i < seconds * beats; i++) yield* strike(th, sr, [[95, 1, 0.07], [190, 0.6, 0.05]], i / beats); add(b, th, 0.7);
  yield* envelope(b, sr, (t) => smooth(0, 0.012, t) * (1 - smooth(seconds - 0.12, seconds, t))); yield* level([b], 0.16); return [b];
};

/** Bodywork that gives way: a low blow, a crowd of crackles in resonating sheet metal, sometimes glass. */
const crunch = ({ seconds, low, bits, glass = 0, tail }) => function* (sr, seed) {
  const b = mono(seconds, sr); const r = uniform(seed); const s = bipolar(seed + 1); const dry = mono(seconds, sr);
  for (let i = 0; i < bits; i++) {
    const at = (r() ** 1.8) * tail; const m = samples(0.004 + 0.022 * r(), sr); const g = (1 - at / (tail * 1.15)) * (0.3 + r());
    const part = new Float32Array(m); let lp = 0; const k = 0.25 + 0.6 * r();
    for (let j = 0; j < m; j++) { lp += k * (s() - lp); part[j] = lp * Math.exp((-4 * j) / m); }
    add(dry, part, g, at * sr);
  }
  yield;
  const m = yield* resonate(dry, sr, [[290 + 60 * r(), 5, 1.6], [610 + 120 * r(), 7, 1.8], [1180 + 300 * r(), 8, 1.7], [2150 + 500 * r(), 9, 1.3], [3900 + 600 * r(), 8, 0.7]], 0.55);
  // A telephone does not give back the blow below 150 Hz: the sheet metal has to tell of it, too.
  peakTo([m], 1.7); add(b, m, 1);
  yield* tone(b, sr, { f: (t) => low * (1 + 1.4 * Math.exp(-t * 45)), a: (t) => 0.75 * Math.exp(-t * 17), partials: [[1, 1], [2.3, 0.5], [4.1, 0.35]] });
  if (glass) {
    for (let i = 0; i < glass; i++) yield* strike(b, sr, [[2900 + 5200 * r(), 0.12 * (0.4 + r()), 0.05 + 0.18 * r()]], 0.03 + 0.42 * r() ** 1.5);
    const g = mono(seconds, sr); yield* noise(g, seed + 7, 0.7); yield* filter(g, sr, 'highpass', 3600); yield* envelope(g, sr, (t) => smooth(0.01, 0.03, t) * Math.exp(-t * 13)); add(b, g);
  }
  yield* saturate(b, 1.6); peakTo([b], 0.92); fade(b, sr, 0.0005, 0.08); return [b];
};

/** Two sirens of our own. `glide`: a slow rise and a quick fall, four times in ten seconds. */
function* sirenGlide(sr) {
  const seconds = 5; const b = mono(seconds, sr); const w = 2.5;
  const shape = (t) => { const p = (t % w) / w; return p < 0.62 ? smooth(0, 0.62, p) : 1 - smooth(0.62, 1, p); };
  yield* phased(b, sr, (t) => 560 + 690 * shape(t), [[1, 1], [2, 0.5], [3, 0.55], [4, 0.2], [5, 0.22]]);
  yield* saturate(b, 2); yield* filter(b, sr, 'peak', 1700, 0.8, { wrap: true, db: 6 }); yield* level([b], 0.2); return [b];
}
/** `steps`: three tones, low, high, middle, with a breath between them. */
function* sirenSteps(sr) {
  const seconds = 3; const b = mono(seconds, sr); const f = [466, 700, 587, 466, 700, 587];
  for (let i = 0; i < 6; i++) yield* tone(b, sr, { f: f[i], a: (t) => smooth(0, 0.02, t) * (1 - smooth(0.43, 0.47, t)), partials: [[1, 1], [2, 0.6], [3, 0.6], [4, 0.25], [5, 0.3]], from: i * 0.5, seconds: 0.48 });
  yield* saturate(b, 2); yield* filter(b, sr, 'peak', 1600, 0.8, { wrap: true, db: 6 }); yield* level([b], 0.2); return [b];
}
/** Tone whose phase comes out whole at the end of the array: a loop. */
export function* phased(b, sr, f, partials, gain = 0.5) {
  let turns = 0; for (let i = 0; i < b.length; i++) { turns += f(i / sr) / sr; if (i % 4096 === 4095) yield worked(4096); }
  yield;
  const k = Math.round(turns) / turns; let ph = 0;
  for (let i = 0; i < b.length; i++) { ph += (f(i / sr) * k) / sr; let v = 0; for (const [m, g] of partials) v += g * Math.sin(TAU * m * ph); b[i] += gain * v; if (i % 4096 === 4095) yield worked(4096 * partials.length * SINE); }
  return b;
}

const loop = (o) => ({ sr: 24000, loop: true, bus: 'world', gain: 1, ref: 6, max: 120, priority: 1, ...o });
const shot = (o) => ({ sr: 32000, bus: 'world', gain: 1, ref: 6, max: 90, priority: 1, ...o });
const hornOf = (f, o, gain = 1) => loop({ sr: 32000, make: horn(f, o), gain: 0.95 * gain, ref: 10, max: 260, priority: 3 });

export const ROAD = {
  'roll.asphalt': loop({ make: function* (sr, s) { const b = yield* band(3, sr, s, { low: 130, high: 2100, soft: 0.12, step: 0.3, peak: [820, 0.8, 7] }); yield* level([b], 0.16); return [b]; } }),
  'roll.wet': loop({ make: function* (sr, s) { const b = yield* band(3, sr, s, { low: 900, high: 7000, color: 'white', soft: 0.15, step: 0.2 }); add(b, yield* band(3, sr, s + 1, { low: 130, high: 1500 }), 0.8); yield* level([b], 0.16); return [b]; } }),
  'roll.cobble': loop({ make: cobbles }),
  'roll.gravel': loop({ make: function* (sr, s) { const b = yield* grains(3, sr, s, { rate: 420, len: 0.005, f: [700, 3600] }); add(b, yield* band(3, sr, s + 2, { low: 70, high: 420 }), 0.5); yield* level([b], 0.17); return [b]; } }),
  'roll.soft': loop({ make: function* (sr, s) { const b = yield* band(3, sr, s, { low: 90, high: 900, soft: 0.35, step: 0.16, peak: [420, 0.9, 5] }); add(b, yield* grains(3, sr, s + 2, { rate: 160, len: 0.006, f: [900, 2600] }), 0.12); yield* level([b], 0.16); return [b]; } }),
  'wind.car': loop({ make: function* (sr, s) { const b = yield* band(4, sr, s, { low: 160, high: 2400, soft: 0.22, step: 0.35, peak: [520, 0.7, 5] }); yield* level([b], 0.15); return [b]; } }),
  'skid.hard': loop({ sr: 32000, make: squeal, max: 160, ref: 8, priority: 2 }),
  'skid.wet': loop({ make: function* (sr, s) { const b = yield* band(2, sr, s, { low: 700, high: 5200, color: 'white', soft: 0.2, step: 0.08, peak: [1500, 1, 8] }); yield* level([b], 0.15); return [b]; }, max: 120 }),
  'skid.loose': loop({ make: function* (sr, s) { const b = yield* grains(2.4, sr, s, { rate: 900, len: 0.008, f: [500, 3000], power: 1.6 }); add(b, yield* band(2.4, sr, s + 1, { low: 180, high: 2600, soft: 0.3, step: 0.09 }), 0.9); yield* level([b], 0.18); return [b]; }, max: 120 }),
  scrape: loop({ sr: 32000, make: scrape, max: 140, ref: 8, priority: 2 }),
  whine: loop({ make: function* (sr) { const b = mono(1, sr); yield* tone(b, sr, { f: 600, partials: [[1, 1], [2, 0.55], [3, 0.2]] }); yield* tone(b, sr, { f: 607, a: 0.35, partials: [[1, 1], [2, 0.5]] }); yield* level([b], 0.14); return [b]; } }),
  roof: loop({ make: function* (sr, s) { const b = yield* grains(3, sr, s, { rate: 330, len: 0.006, f: [380, 1500], power: 3 }); add(b, yield* band(3, sr, s + 4, { low: 300, high: 3400 }), 0.35); yield* level([b], 0.16); return [b]; } }),
  gurgle: loop({ make: gurgle, max: 60 }),
  rotor: loop({ make: rotor, gain: 1.1, ref: 45, max: 900, priority: 3 }),

  'horn.city': hornOf([440], { thin: 0.6 }, 0.9), 'horn.car': hornOf([400, 504], {}), 'horn.sport': hornOf([466, 588], { rasp: 1.6 }), 'horn.old': hornOf([330, 415], { rasp: 1.8 }),
  'horn.van': hornOf([340, 428], {}, 1.05), 'horn.bus': hornOf([185, 233, 294], { rasp: 1.5 }, 1.25), 'horn.small': hornOf([520], { thin: 1.4 }, 0.8), 'horn.moto': hornOf([415, 494], { thin: 0.8 }, 0.9),

  'siren.glide': loop({ sr: 24000, make: sirenGlide, gain: 0.8, ref: 16, max: 700, priority: 4 }),
  'siren.steps': loop({ sr: 24000, make: sirenSteps, gain: 0.8, ref: 16, max: 700, priority: 4 }),
  alarm: loop({ sr: 24000, make: function* (sr) { const b = mono(2, sr); for (let i = 0; i < 8; i++) yield* tone(b, sr, { f: i < 5 ? 980 : (t) => 760 + 1500 * t, a: (t) => smooth(0, 0.008, t) * (1 - smooth(0.15, 0.17, t)), partials: [[1, 1], [2, 0.3], [3, 0.4], [5, 0.15]], from: i * 0.25, seconds: 0.18 }); yield* level([b], 0.15); return [b]; }, gain: 0.7, ref: 10, max: 280, priority: 3 }),

  tick: shot({ make: click(2150, 1), gain: 0.32, bus: 'player' }), tock: shot({ make: click(1650, 0.85), gain: 0.32, bus: 'player' }),
  'door.open': shot({ make: doorOpen, gain: 0.5, max: 45, priority: 2 }), 'door.close': shot({ make: doorClose(1), gain: 0.85, max: 60, priority: 2 }),
  'door.van': shot({ make: doorClose(1.25), gain: 1, max: 70, priority: 2 }),
  'door.locked': shot({ make: function* (sr) { const b = mono(0.3, sr); for (const t of [0, 0.11]) yield* strike(b, sr, [[1150, 0.8, 0.03], [480, 1, 0.04], [2400, 0.3, 0.015]], t); peakTo([b], 0.6); fade(b, sr); return [b]; }, gain: 0.6, max: 30, priority: 2 }),
  stand: shot({ make: function* (sr) { const b = mono(0.4, sr); yield* strike(b, sr, [[1850, 0.7, 0.12], [2900, 0.4, 0.09], [640, 0.7, 0.05]], 0.01); yield* strike(b, sr, [[1500, 0.4, 0.08], [410, 0.6, 0.05]], 0.13); peakTo([b], 0.6); fade(b, sr); return [b]; }, gain: 0.5, max: 30, priority: 2 }),
  glassbreak: shot({ make: crunch({ seconds: 0.9, low: 180, bits: 10, glass: 44, tail: 0.06 }), gain: 0.75, max: 90, priority: 3 }),
  starter: shot({ make: starter(205, 0.62, 9.5), gain: 0.55, max: 50, priority: 3 }), 'starter.small': shot({ make: starter(330, 0.45, 13), gain: 0.4, max: 40, priority: 3 }), 'starter.big': shot({ make: starter(140, 0.85, 7), gain: 0.7, max: 60, priority: 3 }),
  gear: shot({ make: function* (sr, s) { const b = mono(0.14, sr); yield* strike(b, sr, [[170, 1, 0.05], [390, 0.6, 0.03], [900, 0.18, 0.012]], 0.002); const n = mono(0.14, sr); yield* noise(n, s, 0.4, 'pink'); yield* envelope(n, sr, (t) => Math.exp(-t * 60)); add(b, n); peakTo([b], 0.6); fade(b, sr, 0.004); return [b]; }, gain: 0.3, bus: 'player' }),
  pop: shot({ variants: 3, make: function* (sr, s) { const b = mono(0.16, sr); yield* noise(b, s, 1); yield* envelope(b, sr, (t) => Math.exp(-t * 130)); const o = yield* resonate(b, sr, [[130, 2, 2.6], [360, 2, 1.7], [900, 2, 0.8]], 0.25); yield* saturate(o, 2); peakTo([o], 0.85); fade(o, sr, 0.0004, 0.04); return [o]; }, gain: 0.42, max: 140 }),
  cough: shot({ variants: 2, make: function* (sr, s) { const b = mono(0.4, sr); const r = uniform(s); for (let i = 0; i < 4; i++) yield* strike(b, sr, [[70 + 20 * r(), 0.6, 0.09], [160 + 50 * r(), 0.9, 0.06], [420, 1.1, 0.045], [860, 0.6, 0.03]], i * 0.085 + 0.02 * r(), 0.5 + 0.6 * r()); const n = mono(0.4, sr); yield* noise(n, s, 0.6, 'pink'); yield* envelope(n, sr, (t) => Math.exp(-t * 9) * (0.4 + 0.6 * Math.cos(TAU * 11 * t) ** 2)); add(b, n); peakTo([b], 0.75); fade(b, sr); return [b]; }, gain: 0.6 }),
  puff: shot({ make: function* (sr, s) { const b = mono(0.32, sr); yield* noise(b, s, 1); yield* sweep(b, sr, (t) => 3600 - 6500 * t, 1.4); yield* envelope(b, sr, (t) => smooth(0, 0.012, t) * Math.exp(-t * 11)); peakTo([b], 0.6); fade(b, sr); return [b]; }, gain: 0.22, max: 40 }),
  airbrake: shot({ make: function* (sr, s) { const b = mono(0.7, sr); yield* noise(b, s, 1); yield* filter(b, sr, 'highpass', 1500); yield* envelope(b, sr, (t) => smooth(0, 0.01, t) * (0.75 * Math.exp(-t * 14) + 0.35 * Math.exp(-t * 5))); peakTo([b], 0.7); fade(b, sr, 0.001, 0.05); return [b]; }, gain: 0.4, max: 70 }),
  squeak: shot({ variants: 2, make: function* (sr, s) { const b = mono(0.55, sr); const r = uniform(s); const f = 2050 + 500 * r(); yield* tone(b, sr, { f: (t) => f * (1 - 0.07 * t + 0.012 * Math.sin(TAU * 31 * t)), a: (t) => smooth(0, 0.12, t) * (1 - smooth(0.33, 0.54, t)) * (0.7 + 0.3 * Math.sin(TAU * 43 * t)), partials: [[1, 1], [2, 0.3], [3, 0.12]] }); peakTo([b], 0.5); fade(b, sr); return [b]; }, gain: 0.16, max: 45 }),

  'impact.light': shot({ variants: 3, make: crunch({ seconds: 0.35, low: 118, bits: 9, tail: 0.07 }), gain: 0.55, max: 110, priority: 2 }),
  'impact.metal': shot({ variants: 3, make: crunch({ seconds: 0.75, low: 78, bits: 34, tail: 0.24 }), gain: 0.9, ref: 9, max: 200, priority: 4 }),
  'impact.heavy': shot({ variants: 2, make: crunch({ seconds: 1.35, low: 54, bits: 78, glass: 26, tail: 0.5 }), gain: 1.15, ref: 12, max: 320, priority: 5 }),
  'impact.body': shot({ variants: 2, make: function* (sr, s) { const b = mono(0.4, sr); yield* tone(b, sr, { f: (t) => 66 + 80 * Math.exp(-t * 40), a: (t) => 0.7 * Math.exp(-t * 16), partials: [[1, 1], [3.1, 0.6]] }); yield* noise(b, s, 1.3, 'pink'); yield* filter(b, sr, 'lowpass', 1500); yield* filter(b, sr, 'highpass', 55); yield* envelope(b, sr, (t) => Math.exp(-t * 13)); peakTo([b], 0.85); fade(b, sr, 0.0005, 0.05); return [b]; }, gain: 0.8, max: 70, priority: 3 }),
  'impact.prop': shot({ variants: 3, make: function* (sr, s) { const b = mono(0.8, sr); const r = uniform(s); let t = 0; let g = 1; for (let i = 0; i < 6; i++) { yield* strike(b, sr, [[310 + 80 * r(), 0.9, 0.12], [740 + 200 * r(), 0.7, 0.14], [1630 + 400 * r(), 0.45, 0.1], [2900 + 700 * r(), 0.25, 0.07]], t, g); t += 0.05 + 0.13 * r(); g *= 0.62; } peakTo([b], 0.8); fade(b, sr, 0.0005, 0.08); return [b]; }, gain: 0.6, max: 100, priority: 2 }),
  thump: shot({ variants: 3, make: function* (sr, s) { const b = mono(0.22, sr); const r = uniform(s); yield* tone(b, sr, { f: (t) => 62 + 70 * Math.exp(-t * 60), a: (t) => 0.5 * Math.exp(-t * 34) }); yield* strike(b, sr, [[215 + 60 * r(), 0.9, 0.1], [440 + 160 * r(), 1.1, 0.09], [1150, 0.4, 0.04]], 0.002); peakTo([b], 0.8); fade(b, sr, 0.003, 0.04); return [b]; }, gain: 0.95, max: 45 }),
  splash: shot({ variants: 2, make: function* (sr, s) { const b = mono(1.5, sr); yield* noise(b, s, 1); yield* sweep(b, sr, (t) => 2600 * Math.exp(-t * 1.5) + 350, 0.8); yield* envelope(b, sr, (t) => smooth(0, 0.03, t) * Math.exp(-t * 3)); add(b, yield* grains(1.5, sr, s + 2, { rate: 150, len: 0.012, f: [500, 2400], wrap: false }), 0.3); yield* envelope(b, sr, (t) => 1 - smooth(1, 1.5, t)); peakTo([b], 0.85); fade(b, sr); return [b]; }, gain: 0.8, max: 130, priority: 3 }),
};

function* gurgle(sr, seed) {
  const b = mono(3, sr); const r = uniform(seed);
  for (let i = 0; i < 46; i++) { const f = 170 + 420 * r(); const len = 0.05 + 0.09 * r(); const part = mono(len, sr); yield* tone(part, sr, { f: (t) => f * (1 + 6 * t), a: (t) => Math.sin(Math.PI * Math.min(1, t / len)) * Math.exp(-t * 14) }); add(b, part, 0.3 + r(), r() * b.length, true); }
  add(b, yield* band(3, sr, seed + 5, { low: 60, high: 520 }), 0.35); yield* level([b], 0.15); return [b];
}

function* rotor(sr, seed) {
  const b = mono(1, sr); const n = mono(1, sr); yield* noise(n, seed, 1, 'pink');
  for (let i = 0; i < 12; i++) yield* strike(b, sr, [[62, 1.2, 0.09], [118, 0.9, 0.07], [260, 0.4, 0.04]], i / 12, i % 4 ? 0.85 : 1);
  yield* filter(n, sr, 'bandpass', 700, 0.6, { wrap: true }); yield* envelope(n, sr, (t) => 0.25 + 0.75 * Math.exp(-((t * 12) % 1) * 5)); add(b, n, 1.6); yield* tone(b, sr, { f: 380, a: 0.05, partials: [[1, 1], [2, 0.6], [3, 0.4]] });
  yield* level([b], 0.18); return [b];
}

/** Class of a vehicle → its horn, its starter, its door. */
export const HORN_OF = { city: 'horn.city', hatch: 'horn.car', sedan: 'horn.car', estate: 'horn.car', suv: 'horn.car', coupe: 'horn.sport', super: 'horn.sport', classic: 'horn.old', pickup: 'horn.van', van: 'horn.van', minibus: 'horn.van', bus: 'horn.bus', tuktuk: 'horn.small', scooter: 'horn.small', moto: 'horn.moto' };
export const STARTER_OF = { scooter: 'starter.small', moto: 'starter.small', tuktuk: 'starter.small', bus: 'starter.big', van: 'starter.big', minibus: 'starter.big', pickup: 'starter.big' };
export const DOOR_OF = { scooter: 'stand', moto: 'stand', tuktuk: null, van: 'door.van', minibus: 'door.van', bus: 'airbrake', pickup: 'door.van', suv: 'door.van' };

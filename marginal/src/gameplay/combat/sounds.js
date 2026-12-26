/**
 * The sounds of the firearms, as rows of the sound bank (the format of `src/audio/bank/index.js`): the blast and the mechanism of each kind, what a street and what open land make of a shot,
 * and every small sound of loading and of cases. All by arithmetic, our own proportions, no recording and no model of any real arm.
 * They live here, beside combat, and are put into the bank's table by `lend`; they belong into `src/audio/bank/` and can move there as they are (docs/systems/combat.md, "Needs from others").
 */
import { SOUNDS } from '../../audio/bank/index.js';
import { add, envelope, fade, filter, noise, peakTo, samples, saturate, smooth, strike, sweep, tone, uniform } from '../../audio/synth/dsp.js';

const mono = (seconds, sr) => new Float32Array(samples(seconds, sr));
const row = (o) => ({ sr: 32000, bus: 'world', gain: 1, ref: 4, max: 60, priority: 3, ...o });

/**
 * The blast alone, dry: the front of the wave, its body that falls from bright to dull, the push of the air. The place answers in a sound of its own.
 * `snap` 1/s how fast the front is over; `body` 1/s and `bright` Hz of the body; `low` Hz, `push` of the thump, `fall` 1/s of it; `heft`: level of the body; `whip`: a round faster than sound cracks just before
 */
const blast = ({ snap, body, bright, low, push, fall, seconds, whip = 0, drive = 2.6, heft = 1 }) => function* (sr, seed) {
  const r = uniform(seed); const v = 0.95 + 0.1 * r(); const b = mono(seconds, sr); const t0 = whip ? 0.0035 : 0;
  const a = mono(seconds, sr); yield* noise(a, seed, 1); yield* envelope(a, sr, (t) => (t < t0 ? 0 : Math.exp(-(t - t0) * snap))); add(b, a, 1.7);
  const m = mono(seconds, sr); yield* noise(m, seed + 1, 1); yield* sweep(m, sr, (t) => Math.min(sr / 6.5, 260 + bright * v * Math.exp(-t * 26)), 0.55); yield* envelope(m, sr, (t) => smooth(t0, t0 + 0.0012, t) * Math.exp(-t * body)); add(b, m, 2.4 * heft);
  yield* tone(b, sr, { f: (t) => low * v * (1 + 2.4 * Math.exp(-t * 46)), a: (t) => push * smooth(0, 0.002, t) * Math.exp(-t * fall), partials: [[1, 1], [2.1, 0.35]] });
  if (whip) { const w = mono(0.012, sr); yield* noise(w, seed + 3, 1); yield* filter(w, sr, 'highpass', 3200); yield* envelope(w, sr, (t) => Math.exp(-t * 900)); add(b, w, whip); }
  yield* saturate(b, drive); const air = mono(seconds, sr); yield* noise(air, seed + 5, 1, 'pink'); yield* filter(air, sr, 'lowpass', 1400); yield* envelope(air, sr, (t) => smooth(0.01, 0.05, t) * Math.exp(-t * body * 0.42)); add(b, air, 0.16);      // the gas that still blows out
  yield* filter(b, sr, 'highpass', 38); yield* envelope(b, sr, (t) => 1 - smooth(seconds * 0.6, seconds, t)); peakTo([b], 0.94); fade(b, sr, 0.0002, 0.03); return [b];
};

/** Steel on steel: blows `[s, Hz, level, ring s]`, each with a knock of the frame and a tick; `slide` `[from, to, level, Hz]`: something that rubs along. */
const works = (list, slide = null, seconds = 0) => function* (sr, seed) {
  const r = uniform(seed); const last = seconds || list[list.length - 1][0] + 0.16; const b = mono(last, sr); const n = mono(last, sr); yield* noise(n, seed, 1); yield* filter(n, sr, 'highpass', 1500);
  for (const [t, f0, g, ring] of list) { const f = f0 * (0.95 + 0.1 * r()); yield* strike(b, sr, [[f, 0.55 * g, ring], [f * 1.73, 0.4 * g, ring * 0.7], [f * 2.61, 0.3 * g, ring * 0.5], [f * 4.17, 0.16 * g, ring * 0.3], [f * 0.23, 0.6 * g, 0.03]], t); }
  yield* envelope(n, sr, (t) => { let v = 0; for (const [at, , g] of list) if (t >= at) v += g * Math.exp(-(t - at) * 480); return v; }); add(b, n, 0.9);
  if (slide) { const [from, to, g, f] = slide; const s = mono(last, sr); yield* noise(s, seed + 2, 1); yield* sweep(s, sr, (t) => f * (0.8 + 0.5 * smooth(from, to, t)), 1.1); yield* envelope(s, sr, (t) => g * smooth(from, from + 0.012, t) * (1 - smooth(to - 0.012, to, t)) * (0.75 + 0.25 * Math.sin(t * 900))); add(b, s); }
  yield* saturate(b, 1.6); peakTo([b], 0.8); fade(b, sr, 0.0003, 0.02); return [b];
};

/** Brass that lands: a high, clean ring, struck two or three times as it hops. */
const brass = function* (sr, seed) {
  const r = uniform(seed); const b = mono(0.42, sr); const f = 3900 + 1500 * r(); let t = 0; let g = 1;
  for (let i = 0; i < 3; i++) { yield* strike(b, sr, [[f, 0.7 * g, 0.16], [f * 1.48, 0.45 * g, 0.12], [f * 2.09, 0.25 * g, 0.07], [f * 0.31, 0.12 * g, 0.03]], t); t += 0.05 + 0.05 * r(); g *= 0.42; }
  yield* envelope(b, sr, (s) => 1 - smooth(0.3, 0.42, s)); peakTo([b], 0.6); fade(b, sr, 0.0003, 0.02); return [b];
};

/** Between houses: walls near and far, each a dull copy of the blast, then what goes round the corners. */
const street = function* (sr, seed) {
  const seconds = 1.25; const r = uniform(seed); const b = mono(seconds, sr);
  for (let i = 0; i < 9; i++) { const t = 0.004 + 0.022 * i + 0.016 * r(); const g = Math.exp(-i * 0.22) * (0.7 + 0.5 * r()); const e = mono(0.09, sr); yield* noise(e, seed + 11 * i, 1); yield* filter(e, sr, 'lowpass', 2900 * Math.exp(-i * 0.13)); yield* envelope(e, sr, (s) => smooth(0, 0.002, s) * Math.exp(-s * 62)); add(b, e, g, Math.round(t * sr)); }
  const n = mono(seconds, sr); yield* noise(n, seed + 1, 1, 'pink'); yield* sweep(n, sr, (t) => 260 + 1500 * Math.exp(-t * 4.2), 0.5); yield* envelope(n, sr, (t) => smooth(0.02, 0.09, t) * Math.exp(-t * 4.6)); add(b, n, 1.5);
  yield* tone(b, sr, { f: 92, a: (t) => 0.22 * smooth(0, 0.02, t) * Math.exp(-t * 9) }); yield* saturate(b, 1.3); yield* envelope(b, sr, (t) => 1 - smooth(0.85, seconds, t)); peakTo([b], 0.8); fade(b, sr, 0.001, 0.05); return [b];
};
/** In the open: nothing at first, then it rolls, away over water and hills, in two or three swells. */
const open = function* (sr, seed) {
  const seconds = 2.8; const r = uniform(seed); const b = mono(seconds, sr); yield* noise(b, seed, 1, 'pink'); yield* sweep(b, sr, (t) => 170 + 620 * Math.exp(-t * 1.5), 0.5); const at = [0.18, 0.6 + 0.2 * r(), 1.2 + 0.3 * r()]; const g = [1, 0.55 + 0.2 * r(), 0.32];
  yield* envelope(b, sr, (t) => { let v = 0; for (let i = 0; i < 3; i++) v += g[i] * smooth(at[i] - 0.16, at[i], t) * Math.exp(-Math.max(0, t - at[i]) * 3.1); return v * (1 - smooth(2, seconds, t)); }); peakTo([b], 0.75); fade(b, sr, 0.01, 0.1); return [b];
};

export const GUNS = {
  'gun.blast.pistol': row({ variants: 3, make: blast({ snap: 210, body: 34, bright: 4300, low: 124, push: 0.6, fall: 30, seconds: 0.42 }), gain: 1, ref: 14, max: 500, priority: 7 }),
  'gun.blast.revolver': row({ variants: 2, make: blast({ snap: 130, body: 24, bright: 3300, low: 96, push: 0.75, fall: 24, seconds: 0.6, drive: 3.1, heft: 1.7 }), gain: 1.08, ref: 16, max: 550, priority: 7 }),
  'gun.blast.smg': row({ variants: 4, make: blast({ snap: 260, body: 48, bright: 3900, low: 138, push: 0.65, fall: 40, seconds: 0.28 }), gain: 0.8, ref: 13, max: 450, priority: 7 }),
  'gun.blast.shotgun': row({ variants: 2, make: blast({ snap: 80, body: 16, bright: 2300, low: 74, push: 0.8, fall: 15, seconds: 0.85, drive: 3.4, heft: 2.4 }), gain: 1.18, ref: 17, max: 600, priority: 7 }),
  'gun.blast.rifle': row({ variants: 3, make: blast({ snap: 170, body: 27, bright: 4700, low: 104, push: 0.6, fall: 26, seconds: 0.55, whip: 1.6, drive: 3 }), gain: 1.12, ref: 18, max: 700, priority: 7 }),
  'gun.works.pistol': row({ make: works([[0.0, 1750, 0.8, 0.05], [0.052, 1280, 1, 0.06]], [0.004, 0.05, 0.25, 3200]), gain: 0.4, max: 22 }),
  'gun.works.revolver': row({ make: works([[0.0, 1100, 1, 0.06], [0.07, 2300, 0.35, 0.04]]), gain: 0.32, max: 22 }),
  'gun.works.smg': row({ variants: 2, make: works([[0.0, 860, 1, 0.045], [0.034, 1240, 0.7, 0.04]], [0.003, 0.03, 0.3, 2300]), gain: 0.42, max: 22 }),
  'gun.works.shotgun': row({ make: works([[0.0, 760, 1, 0.07]]), gain: 0.3, max: 22 }),
  'gun.works.rifle': row({ variants: 2, make: works([[0.0, 1480, 0.8, 0.07], [0.048, 980, 1, 0.09]], [0.004, 0.045, 0.3, 2700]), gain: 0.45, max: 24 }),
  'gun.street': row({ sr: 24000, variants: 3, make: street, gain: 0.55, ref: 16, max: 380, priority: 4 }), 'gun.open': row({ sr: 16000, variants: 2, make: open, gain: 0.5, ref: 22, max: 800, priority: 4 }),
  'gun.out': row({ make: works([[0.0, 1900, 0.7, 0.03], [0.09, 700, 0.4, 0.04]], [0.012, 0.13, 0.5, 1900], 0.24), gain: 0.42, max: 18 }), 'gun.in': row({ make: works([[0.03, 620, 0.5, 0.04], [0.075, 940, 1, 0.05], [0.083, 2100, 0.4, 0.03]], [0.0, 0.07, 0.4, 1600]), gain: 0.55, max: 20 }),
  'gun.back': row({ make: works([[0.1, 1450, 0.8, 0.05]], [0.0, 0.1, 0.7, 2500]), gain: 0.42, max: 18 }), 'gun.forth': row({ make: works([[0.034, 1150, 1, 0.08], [0.041, 2600, 0.4, 0.05]], [0.0, 0.034, 0.7, 3100]), gain: 0.55, max: 22 }),
  'gun.drum': row({ make: works([[0.0, 2100, 0.7, 0.05], [0.06, 1250, 0.6, 0.06], [0.1, 1250, 0.3, 0.05]]), gain: 0.4, max: 18 }), 'gun.cases': row({ make: function* (sr, seed) { const b = mono(0.7, sr); const r = uniform(seed); let t = 0.02; for (let i = 0; i < 9; i++) { const f = 3300 + 2300 * r(); yield* strike(b, sr, [[f, 0.6, 0.13], [f * 1.5, 0.35, 0.09], [f * 0.3, 0.12, 0.03]], t, 0.4 + 0.6 * r()); t += 0.015 + 0.09 * r() * r(); } yield* envelope(b, sr, (s) => 1 - smooth(0.5, 0.7, s)); peakTo([b], 0.6); fade(b, sr); return [b]; }, gain: 0.32, max: 18 }),
  'gun.round': row({ variants: 2, make: works([[0.0, 1500, 0.5, 0.025], [0.05, 860, 0.9, 0.035]], [0.004, 0.05, 0.4, 1500]), gain: 0.42, max: 16 }), 'gun.close': row({ make: works([[0.0, 980, 1, 0.06], [0.012, 2400, 0.6, 0.05]]), gain: 0.5, max: 20 }),
  'gun.pump': row({ make: works([[0.095, 640, 1, 0.07], [0.104, 1500, 0.4, 0.05]], [0.0, 0.095, 0.9, 1300]), gain: 0.62, max: 34 }), 'gun.pumped': row({ make: works([[0.1, 780, 1, 0.08], [0.112, 1850, 0.5, 0.05]], [0.0, 0.1, 0.9, 1700]), gain: 0.68, max: 34 }),
  'gun.dry': row({ make: works([[0.0, 2300, 1, 0.025], [0.004, 760, 0.5, 0.03]]), gain: 0.42, max: 16 }), 'gun.brass': row({ variants: 4, make: brass, gain: 0.2, ref: 2.5, max: 18, priority: 2 }), 'gun.shell': row({ variants: 2, make: works([[0.0, 520, 1, 0.03], [0.07, 640, 0.4, 0.025], [0.12, 610, 0.2, 0.02]]), gain: 0.26, ref: 2.5, max: 16, priority: 2 }),
  'gun.splinter': row({ variants: 2, make: function* (sr, seed) { const r = uniform(seed); const b = mono(0.2, sr); yield* strike(b, sr, [[310 * (0.9 + 0.2 * r()), 0.9, 0.05], [720, 0.7, 0.03], [1700, 0.4, 0.02]]); const n = mono(0.2, sr); yield* noise(n, seed, 1); yield* filter(n, sr, 'bandpass', 2600, 0.7); yield* envelope(n, sr, (t) => Math.exp(-t * 90) + 0.4 * Math.exp(-Math.abs(t - 0.03) * 200)); add(b, n, 1.6); peakTo([b], 0.75); fade(b, sr, 0.0003, 0.02); return [b]; }, gain: 0.42, max: 60 }),
  'gun.plaster': row({ variants: 2, make: function* (sr, seed) { const b = mono(0.34, sr); yield* tone(b, sr, { f: (t) => 170 + 160 * Math.exp(-t * 70), a: (t) => 0.7 * Math.exp(-t * 48) }); const n = mono(0.34, sr); yield* noise(n, seed, 1); yield* sweep(n, sr, (t) => 900 + 3000 * Math.exp(-t * 30), 0.6); yield* envelope(n, sr, (t) => Math.exp(-t * 60) + 0.12 * smooth(0.03, 0.08, t) * Math.exp(-t * 13)); add(b, n, 2); peakTo([b], 0.75); fade(b, sr, 0.0003, 0.03); return [b]; }, gain: 0.42, max: 70 }),
};

/** Into the table of the bank, unless it has them already. */
export function lend() { for (const [name, o] of Object.entries(GUNS)) SOUNDS[name] ??= o; }
/** What a weapon needs, the first first: asked for when somebody draws it, so that its first shot is heard. */
export const needs = (id) => ['gun.blast.' + id, 'gun.works.' + id, 'gun.street', 'gun.open', 'gun.dry', 'gun.brass', ...(id === 'shotgun' ? ['gun.pump', 'gun.pumped', 'gun.shell', 'gun.round'] : id === 'revolver' ? ['gun.drum', 'gun.cases', 'gun.round', 'gun.close'] : ['gun.out', 'gun.in', 'gun.forth', 'gun.back']), 'gun.plaster', 'gun.splinter'];

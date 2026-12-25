/**
 * Arithmetic on sample arrays, for sounds that are made ahead of play (DESIGN 1.4: no recordings, no worklet). Pure
 * JavaScript: runs in Node and in the browser alike. Everything that walks over a whole array is a generator that
 * yields every `BLOCK` samples (well under 1 ms), so a sound can be made in slices with `ctx.scheduler`; `finish(gen)`
 * runs one through at once. Arrays are changed in place and returned.
 *
 * Sample rates in Hz, times in seconds, frequencies in Hz, levels as factors (1 = full scale).
 */
import { mulberry32 } from '../../core/hash.js';

export const BLOCK = 2048;
/** Cost of a sine beside a multiplication or two. */
export const SINE = 4;
/**
 * What the functions of this file have computed so far, in samples touched. Not a clock: the tests read it between two slices of a job to see that
 * none does too much at once, on any machine. Own loops over whole arrays tell it, too: `yield worked(n)`.
 */
export const work = { done: 0 };
export const worked = (n) => { work.done += n; };
export const TAU = 2 * Math.PI;
/** One turn of a sine, read between two entries: 140 dB below it is the error. */
const WAVE = 8192;
const TABLE = Float64Array.from({ length: WAVE + 2 }, (_, i) => Math.sin((TAU * i) / WAVE));

/** Run a generator to its end. @returns its return value */
export function finish(gen) {
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
}

/** Uniform numbers in −1…1 from a seed. */
export function bipolar(seed) {
  const next = mulberry32(seed >>> 0);
  return () => next() * 2 - 1;
}

export const uniform = (seed) => mulberry32(seed >>> 0);
export const samples = (seconds, sr) => Math.max(1, Math.round(seconds * sr));
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const decibels = (v) => 20 * Math.log10(Math.max(v, 1e-9));

/*
 * What walks over a block is a plain function that keeps its state in an array: numbers that live across a `yield` are made into objects at every one of them.
 */
function brown(buf, i, end, next, gain, s) { let d = s[0]; for (; i < end; i++) { d = 0.996 * d + 0.09 * (next() * 2 - 1); buf[i] += gain * d; } s[0] = d; }
function white(buf, i, end, next, gain) { for (; i < end; i++) buf[i] += gain * (next() * 2 - 1); }
function pink(buf, i, end, next, gain, s) {
  let a = s[0]; let b = s[1]; let c = s[2];
  for (; i < end; i++) {
    const w = next() * 2 - 1;
    a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913;
    buf[i] += gain * 0.28 * (a + b + c + w * 0.1848);
  }
  s[0] = a; s[1] = b; s[2] = c;
}

/** Add noise. `color`: 'white', 'pink' (−3 dB an octave), 'brown' (−6 dB). */
export function* noise(buf, seed, gain = 1, color = 'white') {
  const next = mulberry32(seed >>> 0); const state = new Float64Array(3); const block = color === 'white' ? white : color === 'pink' ? pink : brown;
  for (let i = 0; i < buf.length; i += BLOCK) { block(buf, i, Math.min(i + BLOCK, buf.length), next, gain, state); yield worked(BLOCK); }
  return buf;
}

/** Coefficients `[b0, b1, b2, a1, a2]` of a second-order filter. `db` is for the types `peak`, `low`, `high`. */
export function biquad(type, f, q, sr, db = 0) {
  const w = TAU * clamp(f, 5, sr * 0.49) / sr;
  const cos = Math.cos(w); const al = Math.sin(w) / (2 * q); const A = 10 ** (db / 40);
  let b0; let b1; let b2; let a0 = 1 + al; let a1 = -2 * cos; let a2 = 1 - al;
  if (type === 'lowpass') { b1 = 1 - cos; b0 = b2 = b1 / 2; }
  else if (type === 'highpass') { b1 = -(1 + cos); b0 = b2 = -b1 / 2; }
  else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  else throw new RangeError('unknown filter: ' + type);
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** One block of a filter; `s`: x1, x2, y1, y2. `keep` false: only the state is wanted. */
function pass(buf, i, end, c, s, keep) {
  const b0 = c[0]; const b1 = c[1]; const b2 = c[2]; const a1 = c[3]; const a2 = c[4]; let x1 = s[0]; let x2 = s[1]; let y1 = s[2]; let y2 = s[3];
  for (; i < end; i++) {
    const x = buf[i]; const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    if (keep) buf[i] = y;
  }
  s[0] = x1; s[1] = x2; s[2] = y1; s[3] = y2;
}

/**
 * Filter in place. `wrap`: the array is a loop, and the filter starts in the state it ends in, so the seam stays silent.
 * @param {'lowpass'|'highpass'|'bandpass'|'peak'} type
 */
export function* filter(buf, sr, type, f, q = 0.707, { wrap = false, db = 0 } = {}) {
  const c = Float64Array.from(biquad(type, f, q, sr, db)); const state = new Float64Array(4); const n = buf.length;
  if (wrap) { pass(buf, Math.max(0, n - Math.ceil(sr * 0.2)), n, c, state, false); worked(Math.min(n, Math.ceil(sr * 0.2))); }
  for (let i = 0; i < n; i += BLOCK) { pass(buf, i, Math.min(i + BLOCK, n), c, state, true); yield worked(BLOCK); }
  return buf;
}

function sweepBlock(buf, i, end, sr, at, damp, mode, s) {
  let low = s[0]; let band = s[1]; let f = s[2];
  for (; i < end; i++) {
    if ((i & 31) === 0) f = 2 * Math.sin(Math.PI * clamp(at(i / sr), 10, sr / 6.5) / sr);
    low += f * band;
    const high = buf[i] - low - damp * band;
    band += f * high;
    buf[i] = mode === 0 ? band * damp : mode === 1 ? low : high;
  }
  s[0] = low; s[1] = band; s[2] = f;
}

/** Band-pass whose centre moves: `at(t)` gives Hz. A state-variable filter, stable for f below sr / 6. */
export function* sweep(buf, sr, at, q = 2, kind = 'bandpass') {
  const state = Float64Array.of(0, 0, 0.1); const mode = kind === 'lowpass' ? 1 : kind === 'highpass' ? 2 : 0;
  for (let i = 0; i < buf.length; i += BLOCK) { const end = Math.min(i + BLOCK, buf.length); sweepBlock(buf, i, end, sr, at, 1 / q, mode, state); if (end < buf.length) yield worked(2 * BLOCK); }
  worked(2 * (buf.length % BLOCK)); return buf;
}

/**
 * Several resonances in parallel: `dry` × input + Σ gain × band-pass. `bands`: `[[Hz, Q, gain], …]`.
 * @returns {Generator<void, Float32Array>} a new array
 */
export function* resonate(buf, sr, bands, dry = 0, wrap = false) {
  const out = new Float32Array(buf.length);
  if (dry) for (let i = 0; i < buf.length; i++) out[i] = buf[i] * dry;
  yield worked(buf.length);
  for (const [f, q, g] of bands) {
    if (f > sr * 0.45) continue;
    const part = yield* filter(buf.slice(), sr, 'bandpass', f, q, { wrap });
    for (let i = 0; i < part.length; i++) out[i] += g * part[i];
    yield worked(part.length);
  }
  return out;
}

/** Multiply by `fn(t)`, looked at every 16 samples and drawn straight between. */
export function* envelope(buf, sr, fn) {
  let a = fn(0);
  for (let i = 0; i < buf.length; i += 16) {
    const b = fn((i + 16) / sr);
    for (let k = 0; k < 16 && i + k < buf.length; k++) buf[i + k] *= a + (b - a) * (k / 16);
    a = b;
    if (i % BLOCK === 0) yield worked(2 * BLOCK);
  }
  return buf;
}

/** Add `part × gain` from sample `at` on; `wrap` goes on at the start. */
export function add(buf, part, gain = 1, at = 0, wrap = false) {
  const n = buf.length; let j = Math.round(at);
  if (wrap) j = ((j % n) + n) % n;
  for (let i = 0; i < part.length; i++, j++) {
    if (j >= n) { if (!wrap) break; j = 0; }
    if (j >= 0) buf[j] += gain * part[i];
  }
  worked(part.length);
  return buf;
}

/**
 * Add a tone. `f` and `a` are numbers or functions of time; `partials`: `[[multiple, gain], …]`, default the pure sine.
 */
export function* tone(buf, sr, { f, a = 1, partials = [[1, 1]], from = 0, seconds = Infinity }) {
  const i0 = Math.max(0, Math.round(from * sr)); const i1 = Math.min(buf.length, i0 + (seconds === Infinity ? buf.length : Math.round(seconds * sr)));
  const freq = typeof f === 'function' ? f : null; const amp = typeof a === 'function' ? a : null;
  let ph = 0; let hz = freq ? 0 : f; let lev = amp ? 0 : a; let next = lev;
  // Sixteen samples at a time. The sine comes from a table: `Math.sin` here was half of what all sounds together cost.
  const mult = Float64Array.from(partials, (p) => p[0]); const gain = Float64Array.from(partials, (p) => p[1]); const count = mult.length; const some = count > 3 ? 255 : 1023;
  for (let k = 0; k < i1 - i0; k += 16) {
    if (freq) hz = freq(k / sr);
    if (amp) { lev = k ? next : amp(0); next = amp((k + 16) / sr); }
    const m = Math.min(16, i1 - i0 - k); const d = hz / sr; const slope = (next - lev) / 16;
    if (lev === 0 && next === 0) ph += d * m;                 // a rest
    else for (let j = 0; j < m; j++) {
      ph += d; let v = 0;
      for (let p = 0; p < count; p++) if (mult[p] * hz < sr * 0.45) { let x = ph * mult[p]; x = (x - Math.floor(x)) * WAVE; const w = x | 0; v += gain[p] * (TABLE[w] + (TABLE[w + 1] - TABLE[w]) * (x - w)); }
      buf[i0 + k + j] += v * (lev + slope * j);
    }
    if (ph > 1e6) ph -= 1e6;
    if ((k & some) === some - 15) yield worked((some + 1) * SINE * count);
  }
  worked((Math.max(0, i1 - i0) & some) * SINE * partials.length); return buf;
}

/** Damped sine from its recursion; `s`: the last two values. */
function ring(buf, i, end, c, rr, s) {
  let y1 = s[0]; let y2 = s[1];
  for (; i < end; i++) { const y = c * y1 - rr * y2; y2 = y1; y1 = y; buf[i] += y; }
  s[0] = y1; s[1] = y2;
}

/** Struck body: decaying partials `[[Hz, gain, seconds to −60 dB], …]` from time `at`. */
export function* strike(buf, sr, partials, at = 0, gain = 1) {
  const i0 = Math.round(at * sr); const state = new Float64Array(2);
  for (const [f, g, t60] of partials) {
    if (f > sr * 0.45) continue;
    const w = TAU * f / sr; const r = Math.exp(-6.908 / (t60 * sr)); const n = Math.min(buf.length, i0 + Math.ceil(t60 * sr * 1.1));
    state[0] = 0; state[1] = -g * gain * Math.sin(w) / r;
    for (let i = i0; i < n; i += BLOCK) { const end = Math.min(i + BLOCK, n); ring(buf, i, end, 2 * r * Math.cos(w), r * r, state); yield worked(end - i); }
  }
  return buf;
}

function bend(buf, i, end, drive) { for (; i < end; i++) buf[i] = Math.tanh(buf[i] * drive) / drive; }

/** Bend with tanh: `drive` 1 is gentle, 4 is strong; the level for small signals stays. */
export function* saturate(buf, drive = 1) {
  const step = BLOCK / SINE;
  for (let i = 0; i < buf.length; i += step) { bend(buf, i, Math.min(i + step, buf.length), drive); yield worked(BLOCK); }
  return buf;
}

/** Straight fades at both ends, so that nothing starts or stops with a click. */
export function fade(buf, sr, into = 0.002, out = 0.01) {
  const a = Math.min(samples(into, sr), buf.length); const b = Math.min(samples(out, sr), buf.length);
  for (let i = 0; i < a; i++) buf[i] *= i / a;
  for (let i = 0; i < b; i++) buf[buf.length - 1 - i] *= i / b;
  return buf;
}

/**
 * Cut to `seconds` and make it a loop: what lies beyond is blended into the beginning with equal power. The array given
 * must be longer than that by the blend, `x` seconds.
 */
export function loopify(buf, sr, seconds, x = 0.25) {
  const n = samples(seconds, sr); const m = Math.min(samples(x, sr), buf.length - n);
  const out = buf.slice(0, n);
  for (let i = 0; i < m; i++) { const k = i / m; out[i] = buf[i] * Math.sin(k * Math.PI / 2) + buf[n + i] * Math.cos(k * Math.PI / 2); }
  worked(n + 2 * SINE * m);
  return out;
}

export function peakOf(...arrays) { let p = 0; for (const b of arrays) for (let i = 0; i < b.length; i++) { const v = b[i] < 0 ? -b[i] : b[i]; if (v > p) p = v; } return p; }
export function rmsOf(...arrays) { let s = 0; let n = 0; for (const b of arrays) { for (let i = 0; i < b.length; i++) s += b[i] * b[i]; n += b.length; } return Math.sqrt(s / Math.max(n, 1)); }

/**
 * Bring arrays (channels together) to an RMS level, then bend what stands out above 0.7 so that no sample passes `peak`.
 */
export function* level(arrays, rms, peak = 0.95) {
  yield;
  const now = rmsOf(...arrays); yield worked(arrays.length * arrays[0].length);
  const k = now > 0 ? rms / now : 0; const knee = 0.7 * peak; const room = peak - knee;
  for (const b of arrays) {
    for (let i = 0; i < b.length;) {
      const end = Math.min(i + BLOCK, b.length);
      for (; i < end; i++) {
        const v = b[i] * k; const m = v < 0 ? -v : v;
        b[i] = m <= knee ? v : Math.sign(v) * (knee + room * Math.tanh((m - knee) / room));
      }
      yield worked(2 * BLOCK);
    }
  }
  return arrays;
}

/** Scale so that the highest sample is `peak`. */
export function peakTo(arrays, peak = 0.9) {
  const p = peakOf(...arrays); if (p > 0) for (const b of arrays) for (let i = 0; i < b.length; i++) b[i] *= peak / p;
  worked(2 * arrays.length * arrays[0].length); return arrays;
}

// ---- looking at a sound -------------------------------------------------------------------------------------------

/** In-place FFT of a power-of-two length. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TAU / len; const wr = Math.cos(ang); const wi = Math.sin(ang); const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1; let ci = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * cr - im[k + half] * ci; const xi = re[k + half] * ci + im[k + half] * cr;
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi; re[k] += xr; im[k] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/** Mean power spectrum with Hann windows. @returns {{ power: Float64Array, hz: number }} `hz` per bin */
export function spectrum(buf, sr, size = 8192) {
  while (size > buf.length && size > 256) size >>= 1;
  const power = new Float64Array(size / 2); let count = 0;
  for (let at = 0; at + size <= buf.length || count === 0; at += size / 2) {
    const re = new Float64Array(size); const im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = (buf[at + i] || 0) * (0.5 - 0.5 * Math.cos(TAU * i / size));
    fft(re, im);
    for (let i = 0; i < power.length; i++) power[i] += re[i] * re[i] + im[i] * im[i];
    count++;
  }
  for (let i = 0; i < power.length; i++) power[i] /= count;
  return { power, hz: sr / size };
}

/** Limits of the bands that the tables speak of, Hz. */
export const BANDS = [[20, 80], [80, 160], [160, 315], [315, 630], [630, 1250], [1250, 2500], [2500, 5000], [5000, 12000]];

/**
 * Describe a sound: `peak`, `rms`, share of the power per entry of `BANDS`, the strongest band, the strongest frequency,
 * the centre of gravity of the spectrum, `phone`: the share that a small loudspeaker gives back (300 Hz to 8 kHz).
 */
export function describe(buf, sr) {
  let bad = 0; for (let i = 0; i < buf.length; i++) if (!Number.isFinite(buf[i])) bad++;
  const { power, hz } = spectrum(buf, sr);
  let sum = 0; let top = 1; let centre = 0; let phone = 0; const bands = BANDS.map(() => 0);
  for (let i = 1; i < power.length; i++) {
    const f = i * hz; const p = power[i]; sum += p; centre += p * f;
    if (p > power[top]) top = i;
    if (f >= 300 && f < 8000) phone += p;
    const b = BANDS.findIndex(([lo, hi]) => f >= lo && f < hi); if (b >= 0) bands[b] += p;
  }
  const share = bands.map((v) => v / (sum || 1));
  return { bad, peak: peakOf(buf), rms: rmsOf(buf), bands: share, band: BANDS[share.indexOf(Math.max(...share))], top: top * hz, centre: centre / (sum || 1), phone: phone / (sum || 1) };
}

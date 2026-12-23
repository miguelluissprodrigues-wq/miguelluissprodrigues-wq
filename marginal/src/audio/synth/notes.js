/**
 * Notes for music and stings, live or into a buffer. Every voice starts and stops with an envelope and takes itself apart
 * when it has ended. `nodes` is a `Nodes` of the context the voice plays in; times are those of that context.
 */
import { Nodes } from './nodes.js';

/** Hertz of a MIDI note number (69 = 440 Hz). */
export const midi = (n) => 440 * 2 ** ((n - 69) / 12);

/**
 * Gain curve: attack to 1, decay to `sustain`, hold until `duration`, release. @returns {number} the time when it is silent
 */
export function envelopeOn(param, at, duration, { attack = 0.005, decay = 0.1, sustain = 0.7, release = 0.1, gain = 1 }) {
  const a = Math.max(attack, 0.001); const r = Math.max(release, 0.005); const held = Math.max(duration, a);
  param.setValueAtTime(0, at); param.linearRampToValueAtTime(gain, at + a);
  // Where the decay is when the note is let go: written as ramps, so that every browser agrees.
  const k = decay > 0 ? Math.min(1, (held - a) / decay) : 1; const level = gain * (1 + (sustain - 1) * k);
  if (held > a) param.linearRampToValueAtTime(level, at + a + (decay > 0 ? Math.min(decay, held - a) : 0.0005));
  param.setValueAtTime(held > a ? level : gain, at + held); param.linearRampToValueAtTime(0, at + held + r);
  return at + held + r;
}

function chain(nodes, dest, o, at, end) {
  const amp = nodes.gain(0); let last = amp; const parts = [amp]; let tone = null;
  if (o.cutoff) {
    tone = nodes.filter(o.filter || 'lowpass', o.cutoff, o.q ?? 0.7); parts.push(tone);
    if (o.sweep) { tone.frequency.setValueAtTime(o.sweep, at); tone.frequency.setTargetAtTime(o.cutoff, at, o.sweepTime ?? 0.08); }
    tone.connect(amp);
  }
  if (o.pan) { const p = nodes.panner(o.pan); last.connect(p); last = p; parts.push(p); }
  last.connect(dest);
  if (o.send && o.sendTo) { const s = nodes.gain(o.send); last.connect(s); s.connect(o.sendTo); parts.push(s); }
  return { into: tone || amp, amp, parts, end };
}

const finishWith = (nodes, sources, parts) => {
  let left = sources.length;
  for (const s of sources) s.onended = () => { if (--left === 0) nodes.drop(...sources, ...parts); };
};

/**
 * Oscillator voice.
 * @param {Nodes} nodes @param {AudioNode} dest
 * @param {{ at: number, duration: number, freq: number, wave?: string|PeriodicWave, gain?: number, attack?: number, decay?: number, sustain?: number, release?: number,
 *   detune?: number[], glide?: { from: number, time: number }, vibrato?: { rate: number, cents: number, delay?: number }, cutoff?: number, q?: number, filter?: string,
 *   sweep?: number, sweepTime?: number, pan?: number, send?: number, sendTo?: AudioNode }} o `detune`: cents, one oscillator for each; `sweep`: the
 *   cutoff starts there and falls to `cutoff`
 * @returns {{ end: number, stop(at: number): void }}
 */
export function playTone(nodes, dest, o) {
  const cents = o.detune || [0]; const c = chain(nodes, dest, o, o.at, 0);
  const end = envelopeOn(c.amp.gain, o.at, o.duration, { ...o, gain: (o.gain ?? 0.2) / Math.sqrt(cents.length) });
  let lfo = null; let depth = null;
  if (o.vibrato) { lfo = nodes.oscillator('sine', o.vibrato.rate); depth = nodes.gain(0); depth.gain.setValueAtTime(0, o.at); depth.gain.linearRampToValueAtTime(o.vibrato.cents, o.at + (o.vibrato.delay ?? 0.2) + 0.1); lfo.connect(depth); c.parts.push(depth); }
  const sources = cents.map((d) => {
    const s = nodes.oscillator(o.wave || 'triangle', o.freq); s.detune.value = d;
    if (o.glide) { s.frequency.setValueAtTime(o.glide.from, o.at); s.frequency.exponentialRampToValueAtTime(o.freq, o.at + o.glide.time); }
    if (depth) depth.connect(s.detune);
    s.connect(c.into); return s;
  });
  if (lfo) sources.push(lfo);
  return go(nodes, sources, c, o.at, end);
}

/** Noise voice: `o` as for `playTone` without the pitch, with `buffer` (a loop of noise, see `noiseBuffer`) and `rate`. */
export function playNoise(nodes, dest, o) {
  const c = chain(nodes, dest, o, o.at, 0); const end = envelopeOn(c.amp.gain, o.at, o.duration, { sustain: 1, decay: 0, ...o, gain: o.gain ?? 0.2 });
  const s = nodes.source(o.buffer, { loop: true, rate: o.rate ?? 1 }); s.connect(c.into); return go(nodes, [s], c, o.at, end);
}

/** A buffer, pitched and enveloped: a rendered note. `o`: `buffer`, `at`, `rate`, `gain`, `duration` (default: all of it), `release`, and the filter, pan and send of `playTone`. */
export function playBuffer(nodes, dest, o) {
  const rate = o.rate ?? 1; const c = chain(nodes, dest, o, o.at, 0); const whole = o.buffer.duration / rate; const release = o.release ?? 0.03;
  const end = envelopeOn(c.amp.gain, o.at, Math.min(o.duration ?? Infinity, Math.max(whole - release, 0.002)), { attack: 0.001, decay: 0, sustain: 1, release, gain: o.gain ?? 1 });
  const s = nodes.source(o.buffer, { rate }); s.connect(c.into); return go(nodes, [s], c, o.at, end);
}

function go(nodes, sources, c, at, end) {
  finishWith(nodes, sources, c.parts);
  for (const s of sources) { s.start(at); s.stop(end + 0.02); }
  let last = end;
  return {
    get end() { return last; },
    stop(when) {
      if (when >= last) return;
      last = when + 0.06; const g = c.amp.gain;
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(when); else g.cancelScheduledValues(when);
      g.setTargetAtTime(0, when, 0.01); for (const s of sources) s.stop(last);
    },
  };
}

/** Render with the browser's own nodes ahead of play: `build(nodes, destination)` schedules voices from time 0. */
export async function renderOffline(seconds, sampleRate, channels, build) {
  const context = new OfflineAudioContext(channels, Math.max(1, Math.ceil(seconds * sampleRate)), sampleRate);
  await build(new Nodes(context), context.destination);
  return context.startRendering();
}

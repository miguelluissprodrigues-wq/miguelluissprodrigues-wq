/** Rooms and echoes: a generated impulse response, a reverb send, a delay send. */
import { noise, filter, finish } from './dsp.js';
import { mulberry32 } from '../../core/hash.js';

/**
 * Impulse response as channels: a few early reflections, then noise that falls 60 dB in `seconds` and gets darker as it goes.
 * @param {{ seconds?: number, sampleRate?: number, damp?: number, early?: number, predelay?: number, channels?: number, seed?: number }} [o] `damp`: Hz,
 *   upper limit of the late part; `early`: strength of the first reflections; `predelay`: s
 * @returns {Float32Array[]} of unit energy per channel, for a convolver with `normalize = false`
 */
export function impulseResponse({ seconds = 1, sampleRate = 44100, damp = 3800, early = 0.6, predelay = 0.012, channels = 2, seed = 5 } = {}) {
  const n = Math.ceil(seconds * sampleRate); const p = Math.floor(predelay * sampleRate); const out = [];
  for (let c = 0; c < channels; c++) {
    const dark = finish(noise(new Float32Array(n), seed + 101 * c, 1)); const bright = Float32Array.from(dark);
    finish(filter(dark, sampleRate, 'lowpass', damp * 0.45)); finish(filter(bright, sampleRate, 'lowpass', damp)); finish(filter(bright, sampleRate, 'highpass', 140));
    const h = new Float32Array(n); const r = mulberry32(seed * 31 + c);
    for (let i = p; i < n; i++) { const t = (i - p) / (n - p); h[i] = (bright[i] * (1 - t) ** 2 + 1.6 * dark[i] * t) * Math.exp(-6.908 * t) * (1 - t); }
    let energy = 0; for (const v of h) energy += v * v;
    for (let k = 0; k < 7; k++) { const i = p + Math.floor((0.004 + 0.05 * r()) * sampleRate); if (i < n) h[i] += (r() < 0.5 ? -1 : 1) * early * Math.sqrt(energy) * (0.25 + 0.5 * r()); }
    energy = 0; for (const v of h) energy += v * v;
    const g = 1 / Math.sqrt(energy || 1); for (let i = 0; i < n; i++) h[i] *= g;
    out.push(h);
  }
  return out;
}

/** Reverb send: connect to `input`. @param {import('./nodes.js').Nodes} nodes @param {AudioNode} dest @param {AudioBuffer} buffer */
export function createReverb(nodes, dest, buffer, gain = 0.5) {
  const input = nodes.gain(1); const room = nodes.convolver(buffer); const output = nodes.gain(gain);
  input.connect(room); room.connect(output); output.connect(dest);
  return { input, output, dispose() { nodes.drop(input, room, output); } };
}

/** Delay send with a darkening feedback. @param {{ time: number, feedback?: number, damp?: number, gain?: number }} o seconds, 0…0.9, Hz */
export function createDelay(nodes, dest, { time, feedback = 0.35, damp = 3000, gain = 0.4 }) {
  const input = nodes.gain(1); const line = nodes.delay(Math.max(2, time)); line.delayTime.value = time;
  const back = nodes.gain(Math.min(feedback, 0.9)); const tone = nodes.filter('lowpass', damp); const output = nodes.gain(gain);
  input.connect(line); line.connect(tone); tone.connect(back); back.connect(line); tone.connect(output); output.connect(dest);
  return { input, output, delayTime: line.delayTime, feedback: back.gain, dispose() { nodes.drop(input, line, back, tone, output); } };
}

/** Channels of noise as a loop, for `playNoise`. */
export function noiseChannels(seconds, sampleRate, { color = 'white', seed = 3, channels = 1 } = {}) {
  return Array.from({ length: channels }, (_, c) => finish(noise(new Float32Array(Math.ceil(seconds * sampleRate)), seed + c, 0.6, color)));
}

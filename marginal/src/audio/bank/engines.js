/**
 * Engine sounds. Each is computed from the way the engine fires: one pressure pulse per cylinder in every working cycle,
 * through the resonances of its exhaust, with the breath of the intake and the rattle of the combustion on top. A
 * loop holds a whole number of cycles at one engine speed; loops for several speeds (`layerSpeeds`) lie side by side, and
 * the player (`../cars.js`) runs them all at the same crank angle and blends the two nearest. Two channels: 0 under load, 1 on
 * a closed throttle.
 *
 * `ENGINES[id]`:
 *   cyl, fire   cylinders; firing moments in fractions of a cycle (default: evenly spaced)
 *   strokes     4: a cycle is two turns, 2: one
 *   bank        strength of each cylinder's pulse as heard behind the car; unequal ones give a burble
 *   rough       random change from pulse to pulse, at idle; falls to a third at the redline
 *   pulse       length of a pulse, s
 *   pipe        resonances of the exhaust `[Hz, Q, gain]`; dry: share of the pulse that passes unchanged
 *   bright, shut  upper limit of the sound under load and on a closed throttle, Hz
 *   drive       how hard the pulses are bent: edge, rasp
 *   breath, air   gas noise with the pulses; intake noise under load and its resonance `[Hz, Q]`
 *   clatter, hard  rattle of the combustion and its resonances, strong for a diesel
 *   whirr       belt or gear noise tied to the engine speed: `[orders of the crank, gain]`
 *   loud        level beside the others
 */
import { add, filter, level, resonate, saturate, bipolar, uniform } from '../synth/dsp.js';

const even = (n) => Array.from({ length: n }, (_, i) => i / n);

export const ENGINES = {
  /** Three cylinders, 1.0 litre: thin, with a lilt. */
  triple: {
    cyl: 3, bank: [1, 0.72, 0.86], rough: 0.1, pulse: 0.0021, pipe: [[165, 2.6, 1], [430, 2.6, 0.95], [910, 2.2, 0.55], [1900, 2, 0.2]], dry: 0.25,
    bright: 3600, shut: 1500, drive: 1.6, breath: 0.1, air: [520, 1.4, 0.35], clatter: 0.05, loud: 0.8,
  },
  /** Four cylinders, petrol: the ordinary car. */
  four: {
    cyl: 4, bank: [1, 0.86, 0.94, 0.84], rough: 0.08, pulse: 0.0023, pipe: [[118, 2.4, 1], [300, 2.4, 0.9], [690, 2, 0.6], [1500, 1.8, 0.22]], dry: 0.22,
    bright: 3400, shut: 1300, drive: 1.6, breath: 0.09, air: [430, 1.3, 0.32], clatter: 0.04, loud: 0.82,
  },
  /** Four cylinders, common-rail diesel in a car. */
  diesel: {
    cyl: 4, bank: [1, 0.88, 0.95, 0.9], rough: 0.13, pulse: 0.003, pipe: [[88, 2.2, 1.1], [215, 2.1, 0.8], [520, 1.8, 0.45]], dry: 0.18,
    bright: 2600, shut: 1500, drive: 1.5, breath: 0.08, air: [330, 1.3, 0.25], clatter: 0.34, hard: [[1450, 5, 1], [2300, 6, 0.8], [3400, 6, 0.4]], loud: 0.8,
  },
  /** The same in a van: louder, looser, with the bonnet close by. */
  vanDiesel: {
    cyl: 4, bank: [1, 0.8, 0.96, 0.78], rough: 0.2, pulse: 0.0036, pipe: [[72, 2.2, 1.2], [178, 2, 0.95], [410, 1.8, 0.55]], dry: 0.18,
    bright: 2600, shut: 1700, drive: 1.9, breath: 0.1, air: [290, 1.3, 0.3], clatter: 0.62, hard: [[1150, 5, 1], [1900, 6, 0.9], [3000, 6, 0.55]], loud: 0.95,
  },
  /** Six large cylinders, a bus: slow, deep, with a fan. */
  busDiesel: {
    cyl: 6, bank: [1, 0.9, 0.97, 0.88, 1, 0.9], rough: 0.14, pulse: 0.006, pipe: [[58, 2, 0.8], [128, 2, 0.8], [265, 1.9, 1], [560, 1.6, 0.95], [940, 2, 0.4]], dry: 0.15,
    bright: 2300, shut: 1400, drive: 1.9, breath: 0.16, air: [240, 1.2, 0.35], clatter: 0.42, hard: [[820, 4, 1], [1500, 5, 0.8], [2300, 5, 0.4]], whirr: [11, 0.05], loud: 1.05,
  },
  /** Eight cylinders in a vee, a cross-plane crank: uneven pulses on each side, the burble of a big coupé. */
  vee8: {
    cyl: 8, bank: [1, 0.42, 0.9, 0.98, 0.4, 0.95, 0.38, 0.62], rough: 0.09, pulse: 0.0031, pipe: [[82, 2.3, 1.25], [172, 2, 1.1], [390, 1.8, 0.8], [980, 1.6, 0.42], [2100, 1.6, 0.16]], dry: 0.3,
    bright: 4800, shut: 1700, drive: 2.6, breath: 0.1, air: [360, 1.4, 0.4], clatter: 0.03, loud: 1.05,
  },
  /** Ten cylinders, even firing, high revs: a hard, singing tone. */
  ten: {
    cyl: 10, bank: [1, 0.93, 1, 0.93, 1, 0.93, 1, 0.93, 1, 0.93], rough: 0.05, pulse: 0.0011, pipe: [[235, 1.8, 0.7], [640, 1.7, 1], [1420, 1.6, 0.95], [2750, 1.6, 0.5]], dry: 0.4,
    bright: 8500, shut: 2600, drive: 2.8, breath: 0.12, air: [820, 1.5, 0.5], clatter: 0.02, loud: 1.1,
  },
  /** Four cylinders with carburettors and a short exhaust, fifty years old. */
  carburettor: {
    cyl: 4, bank: [1, 0.66, 0.9, 0.6], rough: 0.19, pulse: 0.0026, pipe: [[138, 3, 1.1], [365, 2.8, 1.05], [840, 2.2, 0.75], [1750, 2, 0.3]], dry: 0.3,
    bright: 4200, shut: 1700, drive: 2.5, breath: 0.12, air: [270, 1.8, 0.7], clatter: 0.09, hard: [[2600, 7, 1], [3700, 7, 0.6]], loud: 0.98,
  },
  /** One small cylinder: a three-wheeler. Each stroke is heard by itself. */
  thumper: {
    cyl: 1, bank: [1], rough: 0.16, pulse: 0.0024, pipe: [[190, 4, 1.1], [510, 4, 1], [1180, 3, 0.55]], dry: 0.3,
    bright: 3300, shut: 1900, drive: 2.2, breath: 0.15, air: [420, 1.6, 0.35], clatter: 0.2, hard: [[2100, 6, 1], [3300, 6, 0.6]], loud: 0.8,
  },
  /** One very small cylinder with a belt drive: a scooter. */
  scooter: {
    cyl: 1, bank: [1], rough: 0.1, pulse: 0.0013, pipe: [[270, 3.4, 0.8], [760, 3.6, 1.1], [1650, 3, 0.8], [3000, 2.5, 0.3]], dry: 0.2,
    bright: 5200, shut: 2600, drive: 2, breath: 0.16, air: [900, 1.5, 0.3], clatter: 0.05, whirr: [17, 0.1], loud: 0.72,
  },
  /** Two cylinders a quarter turn apart: a motorcycle that growls. */
  twin: {
    cyl: 2, fire: [0, 0.375], bank: [1, 0.92], rough: 0.1, pulse: 0.0019, pipe: [[105, 2.4, 1.05], [255, 2.1, 1.05], [620, 2, 0.85], [1550, 1.7, 0.5], [3100, 1.6, 0.2]], dry: 0.34,
    bright: 6500, shut: 2300, drive: 2.8, breath: 0.12, air: [480, 1.6, 0.55], clatter: 0.06, loud: 1,
  },
};

/** Class of a vehicle (DESIGN 6.1) → engine. */
export const ENGINE_OF = {
  city: 'triple', hatch: 'four', sedan: 'diesel', estate: 'diesel', suv: 'diesel', coupe: 'vee8', super: 'ten', classic: 'carburettor',
  pickup: 'vanDiesel', van: 'vanDiesel', minibus: 'vanDiesel', bus: 'busDiesel', tuktuk: 'thumper', scooter: 'scooter', moto: 'twin',
};

/** Firing moments of an engine in fractions of its cycle. */
export const firing = (e) => e.fire || even(e.cyl);

/** Pulses a second at an engine speed: the frequency of the strongest regular partial of an even-firing engine. */
export const firingRate = (e, rpm) => (rpm / 120) * e.cyl;

/**
 * Engine speeds of the loops: from idle to just below the redline in equal ratios.
 * @returns {number[]} rpm
 */
export function layerSpeeds(idle, redline, count) {
  const top = redline * 0.9; const ratio = (top / idle) ** (1 / Math.max(count - 1, 1));
  return Array.from({ length: count }, (_, i) => idle * ratio ** i);
}

/** What `Bank.engine` is asked for the vehicle somebody drives. @param {object} spec @param {{ idle?: number }} [tuning] @param {{ layers: number, engineRate: number }} tier */
export const engineFor = (spec, tuning, tier) => [ENGINE_OF[spec.class] || 'four', { redline: spec.redline, speeds: layerSpeeds(tuning?.idle || 850, spec.redline, tier.layers), sr: tier.engineRate }];

/** Weights of the loops at a speed: the two nearest, straight on a scale of ratios. They sum to 1. */
export function layerWeights(speeds, rpm, out = []) {
  const n = speeds.length;
  const x = n < 2 ? 0 : Math.min(Math.max(Math.log(Math.max(rpm, 1) / speeds[0]) / Math.log(speeds[1] / speeds[0]), 0), n - 1);
  for (let i = 0; i < n; i++) out[i] = Math.max(0, 1 - Math.abs(x - i));
  out.length = n;
  return out;
}

/**
 * One loop.
 * @param {object} e entry of ENGINES @param {number} rpm wanted speed
 * @param {{ sr?: number, seconds?: number, seed?: number, redline?: number }} o
 * @returns {Generator<void, { channels: Float32Array[], rpm: number, sampleRate: number, cycles: number }>} `rpm`: the
 *   exact speed of the loop, which has a whole number of samples and of cycles
 */
export function* renderEngine(e, rpm, { sr = 32000, seconds = 1, seed = 1, redline = 6500 } = {}) {
  const cycle = 120 / rpm; const cycles = Math.max(2, Math.round(seconds / cycle));
  const n = Math.round(cycles * cycle * sr); const exact = (120 * cycles * sr) / n;
  const spin = Math.min(rpm / redline, 1);
  const rand = bipolar(seed * 7919 + Math.round(rpm)); const moments = firing(e);
  const rough = e.rough * (1 - 0.67 * spin);
  const load = new Float32Array(n); const shut = new Float32Array(n); const gas = new Float32Array(n); const hit = new Float32Array(n);
  // At high speed there is less time between the pulses: they get shorter, too.
  const len = (0.55 * e.pulse) / (1 + 0.55 * spin);
  const kernels = pulses(len, sr); const step = kernels.length;
  const rattle = e.clatter ? burst(sr, seed) : null;
  let made = 0;
  for (let c = 0; c < cycles; c++) {
    // Slow wander on top of the random change, a whole number of times round the loop.
    const wander = 1 + rough * 0.6 * Math.sin((2 * Math.PI * 3 * c) / cycles);
    for (let k = 0; k < moments.length; k++) {
      const late = rand() * rough * 0.012;
      const at = ((c + moments[k] + late) / cycles) * n; const whole = Math.floor(at);
      const kernel = kernels[Math.floor((at - whole) * step)];
      const g = e.bank[k % e.bank.length] * (1 + rough * rand()) * wander;
      add(load, kernel, g, whole, true);
      add(shut, kernel, (0.75 * e.bank[k % e.bank.length] + 0.25) * (1 + 1.7 * rough * rand()), whole, true);
      if (rattle) add(hit, rattle, (0.7 + 0.5 * Math.abs(rand())) * (1 + rough * rand()), whole + sr * 0.0004, true);
      if (++made % 24 === 0) yield;
    }
  }
  // Gas noise swells with the pressure.
  const next = uniform(seed + 31); let follow = 0; const slow = Math.exp(-1 / (0.0016 * sr));
  for (let i = Math.max(0, n - 600); i < n; i++) follow = Math.max(Math.abs(load[i]), follow * slow);
  for (let i = 0; i < n; i++) { follow = Math.max(Math.abs(load[i]), follow * slow); gas[i] = (next() * 2 - 1) * follow; if ((i & 2047) === 2047) yield; }
  const air = Float32Array.from(gas);
  yield* filter(gas, sr, 'bandpass', 2100, 0.6, { wrap: true });
  yield* filter(air, sr, 'bandpass', e.air[0], e.air[1], { wrap: true });
  const breath = e.breath * (0.6 + 1.1 * spin);
  // What a listener some metres off hears is leaner than the pipe itself, and a telephone gives back nothing below 300 Hz: the
  // upper resonances carry the character there.
  const pipe = e.pipe.map(([f, q, g]) => [f, q, g * (f / 200) ** 0.45]);
  const on = yield* resonate(load, sr, pipe, e.dry, true);
  const off = yield* resonate(shut, sr, pipe, e.dry * 0.5, true);
  yield* level([on], 0.3, 4); yield* level([off], 0.3, 4); yield* level([gas], 0.3, 4); yield* level([air], 0.3, 4);
  let clack = null;
  if (e.clatter) { clack = yield* resonate(hit, sr, e.hard || [[2400, 6, 1], [3600, 6, 0.5]], 0.05, true); yield* level([clack], 0.3, 4); }
  const quiet = e.clatter * (1 - 0.45 * spin);
  for (let i = 0; i < n; i++) {
    on[i] += gas[i] * breath * 1.6 + air[i] * e.air[2] + (clack ? clack[i] * quiet : 0);
    off[i] += gas[i] * breath * 1.2 + (clack ? clack[i] * quiet * 0.8 : 0);
    if ((i & 2047) === 2047) yield;
  }
  if (e.whirr) {
    // `orders` per turn of the crank: an exact number of waves in the loop.
    const w = (2 * Math.PI * Math.round(e.whirr[0] * cycles * 2)) / n; const g = 0.3 * e.whirr[1] * (0.5 + spin);
    for (let i = 0; i < n; i++) { const v = g * (Math.sin(w * i) + 0.4 * Math.sin(2 * w * i + 1)); on[i] += v; off[i] += v * 1.2; if ((i & 2047) === 2047) yield; }
  }
  yield* saturate(on, e.drive * 1.6); yield* saturate(off, 1.2);
  yield* filter(on, sr, 'peak', 780, 0.6, { wrap: true, db: 6 }); yield* filter(off, sr, 'peak', 620, 0.6, { wrap: true, db: 4 });
  yield* filter(on, sr, 'lowpass', Math.min(e.bright, sr * 0.44), 0.7, { wrap: true });
  yield* filter(off, sr, 'lowpass', Math.min(e.shut * (0.75 + 0.6 * spin), sr * 0.44), 0.7, { wrap: true });
  yield* filter(on, sr, 'highpass', 36, 0.7, { wrap: true }); yield* filter(off, sr, 'highpass', 36, 0.7, { wrap: true });
  yield* level([on], 0.2, 0.92); yield* level([off], 0.12, 0.92);
  return { channels: [on, off], rpm: exact, sampleRate: sr, cycles };
}

/** The pressure pulse at eight positions between two samples: a sharp rise, a fall below zero, a slow return. */
function pulses(len, sr) {
  const a = len * 0.28; const b = len * 0.95; const n = Math.ceil(len * 7 * sr);
  const p = (t) => (t <= 0 ? 0 : (t / a) * Math.exp(1 - t / a) - 0.3 * (t / b) * Math.exp(1 - t / b));
  return Array.from({ length: 8 }, (_, k) => Float32Array.from({ length: n }, (_, i) => p((i + 1 - (k + 0.5) / 8) / sr)));
}

/** A hard knock: 3 ms of falling noise. */
function burst(sr, seed) {
  const r = bipolar(seed + 5); const n = Math.ceil(0.003 * sr);
  return Float32Array.from({ length: n }, (_, i) => r() * Math.exp((-5 * i) / n));
}

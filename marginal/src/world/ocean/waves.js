/**
 * The wave model of the sea, once in JavaScript and once in GLSL (three-free, unit-tested against
 * each other). Everything is a pure function of position, water depth, the shore map and a small
 * set of numbers that `WaveState.update` writes once per frame.
 *
 * A wave height is the sum of: swell (4 fixed directions), wind chop (at most 8 of a fixed fan of
 * directions, weighted by the wind, so that a turning wind changes amplitudes and never phases),
 * surf (crests that follow the depth contours towards the shore) and swash (the level that runs up
 * and down a beach). Every part is a sum of cosines: zero mean and bounded.
 */

export const SWELL_WAVES = 4;
export const MAX_WAVES = 12;
export const SURF_PERIOD = 9;                       // s
const SET_PERIOD = 67;                              // s, how often high surf waves come
const G = 9.81;
const TAU = 2 * Math.PI;

/** Swell off Cascais: length m, compass bearing it comes from in degrees, amplitude m. */
const SWELL = [
  { length: 146, from: 291, a: 0.36 },
  { length: 97, from: 306, a: 0.26 },
  { length: 68, from: 274, a: 0.19 },
  { length: 41, from: 320, a: 0.11 },
];
/** Two wavelengths for each 30° of the compass. */
const CHOP = [];
for (let i = 0; i < 12; i++) {
  CHOP.push({ length: [8.3, 9.7, 7.6, 10.6][i % 4], to: i * 30 + 4, long: false });
  CHOP.push({ length: [19, 23, 17, 26][i % 4], to: i * 30 - 5, long: true });
}

/** The shared formulas. Written in the part of GLSL that is also JavaScript but for the types. */
export const waveGlsl = /* glsl */`
float seaSmooth(float a, float b, float x) {
  float t = min(max((x - a) / (b - a), 0.0), 1.0);
  return t * t * (3.0 - 2.0 * t);
}
float seaSwellAtt(float d, float e) {
  return e * seaSmooth(0.3, 7.0, d);
}
float seaChopAtt(float d, float o) {
  return (0.12 + 0.88 * o) * seaSmooth(0.0, 2.0, d);
}
float seaFade(float k, float r) {
  return 1.0 - seaSmooth(0.6, 1.0, r * k);
}
float seaCycle(float x, float z, float d) {
  float w = 0.13 * sin(0.0131 * x + 0.0217 * z + 0.7) + 0.09 * sin(0.0119 * z - 0.0273 * x + 2.1) + 0.05 * sin(0.047 * x + 0.061 * z + 4.2);
  return uSurf.x + 1.774 * sqrt(max(d, 0.0) + 0.12) + w;
}
float seaSet(float x, float z) {
  return 0.72 + 0.28 * sin(uSurf.z + 0.0061 * x - 0.0083 * z);
}
float seaSurfAmp(float d, float e) {
  return min(0.3 * max(d, 0.0), uSurf.y * e) * (1.0 - seaSmooth(3.0, 6.0, d));
}
float seaSwashAmp(float d, float e, float s) {
  return (0.03 + uSurf.w * e) * (0.25 + 0.75 * s) * (1.0 - seaSmooth(0.25, 1.4, d)) * seaSmooth(-1.2, -0.6, d);
}
float seaShoreHeight(float x, float z, float d, float e, float s) {
  float p = 6.2831853 * seaCycle(x, z, d);
  float g = seaSet(x, z);
  float surf = seaSurfAmp(d, e) * g * (cos(p) + 0.42 * cos(2.0 * p - 0.5) + 0.12 * cos(3.0 * p - 1.0));
  float swash = seaSwashAmp(d, e, s) * g * (cos(p - 1.1) + 0.3 * cos(2.0 * p - 2.6));
  return surf + swash;
}
float seaHeight(float x, float z, float d, float e, float s, float o, float r) {
  float swell = 0.0;
  float chop = 0.0;
  for (int i = 0; i < 12; i++) {
    float kx = uWaves[i].x;
    float kz = uWaves[i].y;
    float p = kx * x + kz * z - uWaves[i].w;
    float y = uWaves[i].z * (cos(p) + 0.18 * cos(2.0 * p)) * seaFade(sqrt(kx * kx + kz * kz), r);
    if (i < 4) { swell += y; } else { chop += y; }
  }
  return swell * seaSwellAtt(d, e) + chop * seaChopAtt(d, o) + seaShoreHeight(x, z, d, e, s) * seaFade(0.3, r);
}
`;

/** `seaSmooth` of the shader. */
export function smooth(a, b, x) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/** `seaFade` of the shader. */
const fade = (k, r) => 1 - smooth(0.6, 1, r * k);

/** Total mean square slope of a sea under wind u (m/s), after Cox and Munk. */
export const slopeVariance = (u) => 0.003 + 0.00512 * Math.min(u, 20);

/** Share of the sea covered by whitecaps under wind u, after Monahan. */
export const whitecapCover = (u) => Math.min(3.84e-6 * Math.min(u, 22) ** 3.41, 0.12);

export class WaveState {
  constructor() {
    /** Per wave kx, kz (rad/m), amplitude (m), phase of time (rad). Uniform `uWaves`. */
    this.waves = new Float32Array(MAX_WAVES * 4);
    /** Cycle of time of the surf, surf amplitude (m), phase of the sets (rad), run-up height (m). Uniform `uSurf`. */
    this.surf = new Float32Array(4);
    /** Tuning: multiplies every amplitude. */
    this.scale = 1;
    this.windX = 0;
    this.windZ = 0;
    this._k = SWELL.map((w) => wave(w.length, w.from + 180));
    this._fan = CHOP.map((w) => ({ ...wave(w.length, w.to), long: w.long }));
  }

  get windSpeed() {
    return Math.hypot(this.windX, this.windZ);
  }

  /**
   * Set the numbers of one instant. Allocation-free.
   * @param {number} t simulation seconds
   * @param {number} windX velocity of the air towards +x, m/s
   * @param {number} windZ towards +z
   */
  update(t, windX, windZ) {
    this.windX = windX;
    this.windZ = windZ;
    const u = Math.hypot(windX, windZ);
    const { waves, surf, scale } = this;
    const sea = scale * (0.8 + 0.035 * Math.min(u, 20));
    for (let i = 0; i < SWELL_WAVES; i++) put(waves, i, this._k[i], SWELL[i].a * sea, t);
    const short = scale * Math.min(0.0028 * u * Math.sqrt(u), 0.13);
    const long = scale * 0.3 * smooth(5, 17, u);
    let n = SWELL_WAVES;
    if (u > 0.05) {
      for (const w of this._fan) {
        const along = (w.x * windX + w.z * windZ) / u;
        // Zero from 60° off the wind: of the twelve directions at most four take part.
        const f = Math.max(along - 0.5, 0) * 2;
        if (f < 1e-6 || n >= MAX_WAVES) continue;
        put(waves, n++, w, (w.long ? long : short) * Math.min(1, 1.7 * f), t);
      }
    }
    for (let i = n * 4; i < waves.length; i++) waves[i] = 0;
    surf[0] = (t / SURF_PERIOD) % 1;
    surf[1] = scale * (0.66 + 0.02 * Math.min(u, 20));
    surf[2] = (t * TAU / SET_PERIOD) % TAU;
    surf[3] = scale * 0.17;
  }

  /** Upper bound of |height| anywhere, metres. */
  get bound() {
    let b = 0;
    for (let i = 0; i < MAX_WAVES; i++) b += this.waves[4 * i + 2] * 1.18;
    return b + this.surf[1] * 1.54 + (0.03 + this.surf[3]) * 1.3;
  }

  /**
   * `seaHeight` of the shader.
   * @param {number} x @param {number} z world metres
   * @param {number} d still-water depth, m, negative on land
   * @param {number} e exposure to the swell 0…1
   * @param {number} s sandiness of the shore 0…1
   * @param {number} o openness to the wind 0…1
   * @param {number} r loss of short waves with the distance, as in the shader; 0 = all waves whole
   * @returns {number} metres above y = 0
   */
  height(x, z, d, e, s, o, r = 0) {
    if (d <= -1.2) return 0;
    const w = this.waves;
    let swell = 0;
    let chop = 0;
    if (d > 0) {
      for (let i = 0; i < MAX_WAVES * 4; i += 4) {
        const a = w[i + 2];
        if (a === 0) continue;
        const p = w[i] * x + w[i + 1] * z - w[i + 3];
        let y = a * (Math.cos(p) + 0.18 * Math.cos(2 * p));
        if (r > 0) y *= fade(Math.sqrt(w[i] * w[i] + w[i + 1] * w[i + 1]), r);
        if (i < SWELL_WAVES * 4) swell += y; else chop += y;
      }
      swell *= e * smooth(0.3, 7, d);
      chop *= (0.12 + 0.88 * o) * smooth(0, 2, d);
    }
    if (d >= 6) return swell + chop;
    const { surf } = this;
    const wobble = 0.13 * Math.sin(0.0131 * x + 0.0217 * z + 0.7) + 0.09 * Math.sin(0.0119 * z - 0.0273 * x + 2.1) + 0.05 * Math.sin(0.047 * x + 0.061 * z + 4.2);
    const p = 6.2831853 * (surf[0] + 1.774 * Math.sqrt(Math.max(d, 0) + 0.12) + wobble);
    const g = 0.72 + 0.28 * Math.sin(surf[2] + 0.0061 * x - 0.0083 * z);
    const surfAmp = Math.min(0.3 * Math.max(d, 0), surf[1] * e) * (1 - smooth(3, 6, d));
    const swashAmp = (0.03 + surf[3] * e) * (0.25 + 0.75 * s) * (1 - smooth(0.25, 1.4, d)) * smooth(-1.2, -0.6, d);
    const shore = surfAmp * g * (Math.cos(p) + 0.42 * Math.cos(2 * p - 0.5) + 0.12 * Math.cos(3 * p - 1))
      + swashAmp * g * (Math.cos(p - 1.1) + 0.3 * Math.cos(2 * p - 2.6));
    return swell + chop + (r > 0 ? shore * fade(0.3, r) : shore);
  }
}

/** Unit direction, wave number and deep-water angular frequency of a wave running to a bearing. */
function wave(length, bearing) {
  const h = bearing * Math.PI / 180;
  const k = TAU / length;
  return { x: Math.sin(h), z: -Math.cos(h), k, omega: Math.sqrt(G * k) };
}

function put(out, i, w, a, t) {
  out[4 * i] = w.x * w.k;
  out[4 * i + 1] = w.z * w.k;
  out[4 * i + 2] = a;
  out[4 * i + 3] = (w.omega * t) % TAU;
}

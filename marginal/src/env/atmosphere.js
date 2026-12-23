/**
 * Clear-sky colours from a small physical model: single scattering by air and haze, ozone, and an
 * isotropic estimate of multiple scattering, marched once at boot into two 3D tables
 * (azimuth from the sun × elevation × sun elevation). Three-free.
 *
 * Every sun slice is normalised: the cosine-weighted mean luminance of the air table is 1. How
 * bright the sky is at an hour is decided in `light.js`; the tables give colour and shape.
 */
const RAD = Math.PI / 180;
const GROUND = 6360;                                 // km
const TOP = 6460;
const AIR = [5.802e-3, 13.558e-3, 33.1e-3];          // scattering per km at sea level
const OZONE = [0.65e-3, 1.881e-3, 0.085e-3];
const HAZE = 5.5e-3;                                 // maritime haze, scattering
const HAZE_EXT = 6.1e-3;
const AIR_H = 8;
const HAZE_H = 1.2;
const ALBEDO = 0.12;

export const NX = 10;                                // azimuth 0…180° from the sun
export const NY = 24;                                // elevation, denser at the horizon: 90° · v²
export const NZ = 42;                                // sun elevation, −20°…90°, denser at 0
const LOW = -Math.sqrt(20 / 90);

/** Luminance of linear RGB. */
export const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Table coordinate 0…1 of a sun elevation in degrees. */
export function sunCoord(deg) {
  const s = Math.sign(deg) * Math.sqrt(Math.min(Math.abs(deg), 90) / 90);
  return Math.min(Math.max((s - LOW) / (1 - LOW), 0), 1);
}
const sunOf = (w) => {
  const s = LOW + w * (1 - LOW);
  return Math.sign(s) * s * s * 90;
};

const horizonMu = (h) => -Math.sqrt(Math.max(1 - (GROUND / (GROUND + h)) ** 2, 0));
const ozoneAt = (h) => Math.max(0, 1 - Math.abs(h - 25) / 15);

// --- transmittance towards the sun -----------------------------------------------------------

const TH = 24;
const TM = 64;

function* transmittanceTable() {
  const t = new Float32Array(TH * TM * 3);
  for (let i = 0; i < TH; i++) {
    const h0 = 100 * (i / (TH - 1)) ** 2;
    const r0 = GROUND + h0;
    const low = horizonMu(h0);
    for (let j = 0; j < TM; j++) {
      const mu = low + (1 - low) * (j / (TM - 1)) ** 2;
      const length = -r0 * mu + Math.sqrt(Math.max(r0 * r0 * (mu * mu - 1) + TOP * TOP, 0));
      let air = 0;
      let haze = 0;
      let ozone = 0;
      const n = 32;
      for (let k = 0; k < n; k++) {
        const a = (k / n) ** 2 * length;
        const b = ((k + 1) / n) ** 2 * length;
        const s = (a + b) / 2;
        const h = Math.max(Math.sqrt(r0 * r0 + s * s + 2 * r0 * s * mu) - GROUND, 0);
        air += Math.exp(-h / AIR_H) * (b - a);
        haze += Math.exp(-h / HAZE_H) * (b - a);
        ozone += ozoneAt(h) * (b - a);
      }
      for (let c = 0; c < 3; c++) t[(i * TM + j) * 3 + c] = Math.exp(-AIR[c] * air - HAZE_EXT * haze - OZONE[c] * ozone);
    }
    yield;
  }
  return t;
}

/** Light of the sun arriving at height h (km) from direction cosine mu; 0 behind the earth. */
function sunlight(t, h, mu, out) {
  const low = horizonMu(h);
  const edge = Math.min(Math.max((mu - low) / 0.01 + 0.5, 0), 1);
  if (edge <= 0) {
    out[0] = 0; out[1] = 0; out[2] = 0;
    return;
  }
  const y = Math.min(Math.sqrt(Math.min(h / 100, 1)) * (TH - 1), TH - 1.001);
  const x = Math.min(Math.sqrt(Math.max((mu - low) / (1 - low), 0)) * (TM - 1), TM - 1.001);
  const i = y | 0;
  const j = x | 0;
  const fy = y - i;
  const fx = x - j;
  const p = (i * TM + j) * 3;
  const q = p + TM * 3;
  for (let c = 0; c < 3; c++) {
    out[c] = edge * ((t[p + c] * (1 - fx) + t[p + 3 + c] * fx) * (1 - fy) + (t[q + c] * (1 - fx) + t[q + 3 + c] * fx) * fy);
  }
}

// --- multiple scattering ---------------------------------------------------------------------

const MH = 10;
const MM = 24;
const light = [0, 0, 0];

function* multipleTable(t) {
  const out = new Float32Array(MH * MM * 3);
  const dirs = [];
  for (let a = 0; a < 6; a++) {
    for (let b = 0; b < 6; b++) {
      const mu = -1 + (2 * (b + 0.5)) / 6;
      dirs.push([Math.sqrt(1 - mu * mu) * Math.cos((a + 0.5) * Math.PI / 6), mu]);
    }
  }
  for (let i = 0; i < MH; i++) {
    const r0 = GROUND + 0.01 + 60 * (i / (MH - 1)) ** 2;
    for (let j = 0; j < MM; j++) {
      const muS = -0.4 + (1.4 * j) / (MM - 1);
      const sinS = Math.sqrt(Math.max(1 - muS * muS, 0));
      const l = [0, 0, 0];
      const f = [0, 0, 0];
      for (const [dx, dy] of dirs) {
        const down = dy < 0 ? r0 * r0 * (dy * dy - 1) + GROUND * GROUND : -1;
        const ground = down > 0;
        const length = ground ? -r0 * dy - Math.sqrt(down) : -r0 * dy + Math.sqrt(r0 * r0 * (dy * dy - 1) + TOP * TOP);
        const tr = [1, 1, 1];
        const n = 12;
        for (let k = 0; k < n; k++) {
          const a = (k / n) ** 2 * length;
          const ds = ((k + 1) / n) ** 2 * length - a;
          const s = a + ds / 2;
          const y = r0 + dy * s;
          const r = Math.hypot(dx * s, y);
          const h = Math.max(r - GROUND, 0);
          const air = Math.exp(-h / AIR_H);
          const haze = Math.exp(-h / HAZE_H);
          sunlight(t, h, (y * muS + dx * s * sinS) / r, light);
          for (let c = 0; c < 3; c++) {
            const sca = AIR[c] * air + HAZE * haze;
            const step = Math.exp(-(AIR[c] * air + HAZE_EXT * haze + OZONE[c] * ozoneAt(h)) * ds);
            l[c] += tr[c] * sca * ds * light[c] / (4 * Math.PI);
            f[c] += tr[c] * sca * ds;
            tr[c] *= step;
          }
        }
        if (ground) {
          const s = length;
          const mu = ((r0 + dy * s) * muS + dx * s * sinS) / GROUND;
          sunlight(t, 0, mu, light);
          for (let c = 0; c < 3; c++) l[c] += tr[c] * light[c] * Math.max(mu, 0) * ALBEDO / Math.PI;
        }
      }
      for (let c = 0; c < 3; c++) {
        out[(i * MM + j) * 3 + c] = l[c] / dirs.length / (1 - Math.min(f[c] / dirs.length, 0.9));
      }
      if (j % 4 === 3) yield;
    }
  }
  return out;
}

function multiple(t, h, mu, out) {
  const y = Math.min(Math.sqrt(Math.min(h / 60, 1)) * (MH - 1), MH - 1.001);
  const x = Math.min(Math.max((mu + 0.4) / 1.4, 0) * (MM - 1), MM - 1.001);
  const i = y | 0;
  const j = x | 0;
  const fy = y - i;
  const fx = x - j;
  const p = (i * MM + j) * 3;
  const q = p + MM * 3;
  for (let c = 0; c < 3; c++) {
    out[c] = (t[p + c] * (1 - fx) + t[p + 3 + c] * fx) * (1 - fy) + (t[q + c] * (1 - fx) + t[q + 3 + c] * fx) * fy;
  }
}

// --- the sky ---------------------------------------------------------------------------------

/**
 * Build the tables. A generator: yields often, for `ctx.scheduler`.
 * @returns {Generator<void, Atmosphere>}
 */
export function* buildAtmosphere() {
  const trans = yield* transmittanceTable();
  const multi = yield* multipleTable(trans);
  const air = new Float32Array(NX * NY * NZ * 4);
  const haze = new Float32Array(NX * NY * NZ * 4);
  const ms = [0, 0, 0];
  const r0 = GROUND + 0.05;
  const steps = 18;
  for (let z = 0; z < NZ; z++) {
    const es = sunOf(z / (NZ - 1)) * RAD;
    const muS = Math.sin(es);
    const cosS = Math.cos(es);
    let sum = 0;
    let weight = 0;
    for (let y = 0; y < NY; y++) {
      const e = 90 * (y / (NY - 1)) ** 2 * RAD;
      const mu = Math.sin(e);
      const flat = Math.cos(e);
      const length = -r0 * mu + Math.sqrt(r0 * r0 * (mu * mu - 1) + TOP * TOP);
      for (let x = 0; x < NX; x++) {
        const ca = Math.cos((x / (NX - 1)) * Math.PI);
        const cosT = mu * muS + flat * cosS * ca;
        const phase = 3 / (16 * Math.PI) * (1 + cosT * cosT);
        const o = ((z * NY + y) * NX + x) * 4;
        let t0 = 1;
        let t1 = 1;
        let t2 = 1;
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) ** 2 * length;
          const ds = ((k + 1) / steps) ** 2 * length - a;
          const s = a + ds / 2;
          const py = r0 + mu * s;
          const r = Math.hypot(flat * s, py);
          const h = Math.max(r - GROUND, 0);
          const dAir = Math.exp(-h / AIR_H);
          const dHaze = Math.exp(-h / HAZE_H);
          const dOzone = ozoneAt(h);
          const sunMu = (py * muS + flat * s * cosS * ca) / r;
          sunlight(trans, h, sunMu, light);
          multiple(multi, h, sunMu, ms);
          for (let c = 0; c < 3; c++) {
            const ext = AIR[c] * dAir + HAZE_EXT * dHaze + OZONE[c] * dOzone;
            const through = Math.exp(-ext * ds);
            const part = (c === 0 ? t0 : c === 1 ? t1 : t2) * (1 - through) / Math.max(ext, 1e-9);
            air[o + c] += part * (AIR[c] * dAir * (light[c] * phase + ms[c]) + HAZE * dHaze * ms[c]);
            haze[o + c] += part * HAZE * dHaze * light[c];
            if (c === 0) t0 *= through;
            else if (c === 1) t1 *= through;
            else t2 *= through;
          }
        }
        const w = mu * flat * (y / (NY - 1)) * (x === 0 || x === NX - 1 ? 0.5 : 1);
        sum += w * luminance(air[o], air[o + 1], air[o + 2]);
        weight += w;
      }
      yield;
    }
    const scale = weight / Math.max(sum, 1e-12);
    const from = z * NY * NX * 4;
    for (let i = from; i < from + NY * NX * 4; i++) {
      air[i] = i % 4 === 3 ? 1 : air[i] * scale;
      haze[i] = i % 4 === 3 ? 1 : haze[i] * scale;
    }
  }
  return new Atmosphere(air, haze, trans);
}

/** The finished tables, with lookups for the CPU. */
export class Atmosphere {
  constructor(air, haze, trans) {
    /** RGBA float tables, x fastest: NX × NY × NZ. */
    this.air = air;
    this.haze = haze;
    this._trans = trans;
  }

  /**
   * Colour of a table at a view direction, the same as the shader reads.
   * @param {Float32Array} table `air` or `haze`
   * @param {number} azimuth from the sun, 0…π @param {number} elev radians, clamped to the horizon
   * @param {number} sun coordinate from `sunCoord` @param {number[]} out rgb, added to with `weight`
   */
  add(table, azimuth, elev, sun, weight, out) {
    const x = Math.min((azimuth / Math.PI) * (NX - 1), NX - 1.001);
    const y = Math.min(Math.sqrt(Math.max(elev, 0) / (90 * RAD)) * (NY - 1), NY - 1.001);
    const z = Math.min(sun * (NZ - 1), NZ - 1.001);
    const i = x | 0;
    const j = y | 0;
    const k = z | 0;
    for (let n = 0; n < 8; n++) {
      const a = n & 1;
      const b = (n >> 1) & 1;
      const c = n >> 2;
      const w = weight * (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j) * (c ? z - k : 1 - z + k);
      const o = (((k + c) * NY + j + b) * NX + i + a) * 4;
      out[0] += w * table[o];
      out[1] += w * table[o + 1];
      out[2] += w * table[o + 2];
    }
    return out;
  }

  /** Share of sunlight that reaches a height. @param {number} deg sun elevation @param {number} h km */
  sunlight(deg, h, out) {
    const height = Math.max(h, 0);
    // A sun on the horizon still shines: keep half a disc above it.
    sunlight(this._trans, height, Math.max(Math.sin(deg * RAD), horizonMu(height) + 0.004), out);
    return out;
  }
}

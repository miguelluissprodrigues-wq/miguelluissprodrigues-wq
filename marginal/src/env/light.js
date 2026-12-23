/**
 * Light of the hour: every colour and intensity of `ctx.env`, from the sun and moon directions, the
 * weather and the sky tables. Physics gives the colours, the curves below the levels, so that noon
 * is bright without bleaching and night stays playable. Three-free apart from the objects it fills.
 */
import { azimuth, elevation } from './astro.js';
import { luminance, sunCoord } from './atmosphere.js';

const DEG = 180 / Math.PI;
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
export const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

/** Curve through `[x, y]` knots, linear between them. */
export function curve(knots, x) {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const to = knots[i];
    if (x <= to[0]) {
      const from = knots[i - 1];
      return from[1] + (to[1] - from[1]) * (x - from[0]) / (to[0] - from[0]);
    }
  }
  return knots[knots.length - 1][1];
}

// --- by the elevation of the sun, degrees ------------------------------------------------------

/** ln of the mean radiance of a clear sky, scene-linear. */
const SKY = [
  [-18, 0.0001], [-14, 0.0005], [-11, 0.0022], [-8, 0.0095], [-6, 0.021], [-4, 0.042], [-2, 0.072],
  [0, 0.1], [3, 0.125], [8, 0.16], [16, 0.2], [30, 0.24], [50, 0.27], [76, 0.28],
].map(([e, v]) => [e, Math.log(v)]);
const SUN = [[-0.9, 0], [0, 0.16], [1, 0.5], [2.5, 1.05], [5, 1.75], [9, 2.4], [15, 3.12], [28, 3.78], [45, 4.12], [76, 4.25]];
const EXPOSURE = [[-14, 2], [-10, 1.85], [-6, 1.5], [-3, 1.2], [0, 1.02], [5, 0.9], [15, 0.85], [30, 0.82], [76, 0.785]];

/** Colour of the night sky itself (airglow, stars, the glow of the towns). */
const NIGHT = [0.0042, 0.0072, 0.0165];
const MOON = [0.6, 0.74, 1];
/** Strongest moonlight: a full moon, high. */
const MOON_LIGHT = 0.42;
/**
 * Least light on level ground at full night, radiance of a white surface. A full moon and its sky give
 * about 0.09; most night hours have no moon, and what it does not give the ambient light makes up.
 */
const NIGHT_FLOOR = 0.07;
/** What the ground throws back, reflectance: the mean of dry soil, paving and pale walls. */
const EARTH = [0.225, 0.205, 0.17];
/**
 * What `scene.environment` gives of the light on matt surfaces, on every tier but Low: by day per unit of `state.level`; the rest comes from
 * the hemisphere light. At night the captured sky is far darker than the light wanted on the ground.
 */
const CAPTURED = { day: 0.608, night: 0.16 };
/**
 * Light of the sky on the ground, over what the drawn sky would give: walls and ground throw it back. At noon the sun then
 * lights level ground about five times as strongly as the shade; a low sun lights walls, not the ground, and the shade gets more
 * from them. Under a closed sky there is no sun to be stronger than.
 */
const SKY_LIGHT = [[0, 1.65], [8, 1.4], [28, 1.12], [50, 1]];
const LID_LIGHT = 1.55;
/** The same for what the clouds receive. */
const CLOUD_LIGHT = 1.6;
/** Grey that clouds and surroundings mix into the light of the sky by day; less at night, which stays blue. */
const BOUNCE = 0.62;

const WARM = [[0, 0], [6, 4.2], [14, 6.4], [28, 8.5], [45, 24], [62, 55], [76, 76]];

/**
 * The elevation whose colours the sky takes. The haze of a summer afternoon makes the light warm
 * long before sunset: between noon and evening low suns count as lower still.
 * @param {number} deg true elevation @param {boolean|number} evening 0 morning … 1 afternoon
 */
export function colourElevation(deg, evening) {
  if (deg <= 0) return deg;
  const warm = curve(WARM, deg);
  return mix(deg, warm, 0.45 + 0.55 * evening);
}

/** 0 by day, 1 at full night. @param {number} deg elevation of the sun */
export const nightOf = (deg) => 1 - smoothstep(-9, -1, deg);
/** 1 around sunrise and sunset, 0 by day and in full night. */
export const duskOf = (deg) => smoothstep(-10, -3, deg) * (1 - smoothstep(3, 14, deg));

/** What the dome shader needs besides `ctx.env`. */
export function createSkyState() {
  return {
    sunCoord: 0, level: 0, stars: 0, moonDisc: 0, disc: 0,
    /** `haze`: the fog colour without the part that follows the camera, for the environment capture. */
    nightSky: [0, 0, 0], sunHigh: [0, 0, 0], cloudLight: [0, 0, 0], cloudShade: [0, 0, 0], lid: [0, 0, 0],
    ground: [0, 0, 0], haze: [0, 0, 0], hazeSun: [0, 0, 0], sunDeg: 0, view: 0,
  };
}

// --- fog and air by height -----------------------------------------------------------------------

/** Height in which the air thins to 1/e, metres: clear air, and sea fog, which lies on the water. */
const THIN = { air: 380, fog: 72 };
/** Loss of red, green and blue relative to `fogDensity`, in clear air; fog takes all alike. */
const LOSS = [1.2, 1.6, 2.3];
const FOG_LOSS = 1.2;

/**
 * What the sky looks like from the height of the camera: sea fog is a layer, and above it the sun shines from a blue sky.
 * `pale` keeps what the fog itself looks like.
 * @param {object} now `Weather.now` @param {object} clear `LOOKS.clear` @param {number} y height of the camera
 * @param {object} out filled and returned
 */
export function lookFrom(now, clear, y, out) {
  const above = now.fog > 0.5 ? smoothstep(85, 215, y) * smoothstep(0.5, 1, now.fog) : 0;
  Object.assign(out, now);
  out.pale = Math.max(now.lid, now.bank);
  out.above = above;
  if (above > 0) for (const f of ['sun', 'sky', 'grey', 'lid', 'bank', 'cirrus', 'haze']) out[f] = mix(now[f], clear[f], above);
  return out;
}

/** Fill the shared values of the air (`src/core/gfx/haze.js`) from the weather and the sky state. */
export function airOf(now, state, sunDir, out) {
  const density = Math.exp(now.logFog);
  const grey = clamp01(Math.max(now.fog, now.grey));
  out[0] = state.hazeSun[0];
  out[1] = state.hazeSun[1];
  out[2] = state.hazeSun[2];
  out[4] = sunDir.x;
  out[5] = sunDir.y;
  out[6] = sunDir.z;
  out[7] = 1 / mix(THIN.air, THIN.fog, now.fog);
  for (let i = 0; i < 3; i++) out[8 + i] = density * mix(mix(LOSS[i], LOSS[1], grey), FOG_LOSS, now.fog);
  out[11] = Math.min(density, 0.00012) ** 2;
  return out;
}

const horizon = [0, 0, 0];
const ahead = [0, 0, 0];
const overhead = [0, 0, 0];
const beam = [0, 0, 0];
const c = [0, 0, 0];

function level(rgb, sky, night, share) {
  for (let i = 0; i < 3; i++) rgb[i] = rgb[i] * sky + night[i] * share;
}

function greyed(rgb, amount) {
  const l = luminance(rgb[0], rgb[1], rgb[2]);
  for (let i = 0; i < 3; i++) rgb[i] = mix(rgb[i], l, amount);
  return l;
}

/** Bring a horizon colour to the brightness of fog: `mean` of the zenith, `flat` in bad weather. */
function hazeLevel(rgb, mean, flat, pale) {
  const l = luminance(rgb[0], rgb[1], rgb[2]);
  // The horizon is up to three times brighter than the zenith: compress that, or far hills glow.
  const k = mix(Math.min(l, mix(mean * 1.35, l, 0.4)), flat, pale) / Math.max(l, 1e-6);
  for (let i = 0; i < 3; i++) rgb[i] *= k;
}

/** Phase function of haze away from the sun, for the fog colour. The part towards the sun is `hazeSun`, by the pixel. */
const HAZE_PHASE = 0.075;
/** The same at the sun itself, softened: the full strength would turn the coast below a low sun into a white wall. */
const HAZE_SUN = 0.42;

/**
 * Fill `ctx.env` (except clock and weather) and the sky state.
 * @param {object} env `ctx.env`, with `sunDir` and `moonDir` already set
 * @param {object} state from `createSkyState`
 * @param {object} o `atmosphere`; `look`: `Weather.now`; `evening` 0…1; `phase`: lit part of the
 *   moon; `low`: Low tier; `viewAzimuth`: compass azimuth the camera looks along
 */
export function lightHour(env, state, { atmosphere, look, evening, phase, low, viewAzimuth }) {
  const deg = elevation(env.sunDir) * DEG;
  const colour = colourElevation(deg, evening);
  const coord = sunCoord(colour);
  const night = nightOf(deg);
  const sky = Math.exp(curve(SKY, deg)) * look.sky;
  const moonDeg = elevation(env.moonDir) * DEG;
  const moonUp = smoothstep(1, 14, moonDeg) * phase * night;
  state.sunDeg = deg;
  state.sunCoord = coord;
  state.level = sky;
  env.night = night;
  env.dusk = duskOf(deg);

  // --- the night's own light: brighter with the moon up, never black without it
  const ns = state.nightSky;
  const glow = night * (1 + 0.65 * moonUp) * mix(1, 0.8, look.lid);
  for (let i = 0; i < 3; i++) ns[i] = NIGHT[i] * glow;

  // --- sun and moon
  atmosphere.sunlight(colour, 0.05, beam);
  const peak = Math.max(beam[0], beam[1], beam[2], 1e-6);
  for (let i = 0; i < 3; i++) beam[i] = mix(beam[i] / peak, 1, 0.1);
  env.sunColor.setRGB(beam[0], beam[1], beam[2]);
  env.sunIntensity = curve(SUN, deg) * look.sun;
  env.moonColor.setRGB(MOON[0], MOON[1], MOON[2]);
  const moonShare = smoothstep(-4, -9, deg);
  env.moonIntensity = MOON_LIGHT * phase * smoothstep(2, 16, moonDeg) * moonShare * mix(1, look.sun, 0.85);

  // --- average colours of the sky
  horizon[0] = horizon[1] = horizon[2] = 0;
  overhead[0] = overhead[1] = overhead[2] = 0;
  const { air, haze } = atmosphere;
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * Math.PI / 4;
    atmosphere.add(air, a, 0.07, coord, 0.25, horizon);
    atmosphere.add(haze, a, 0.07, coord, 0.25 * HAZE_PHASE, horizon);
    atmosphere.add(air, a, 0.75, coord, 0.25, overhead);
  }
  const off = Math.abs(((viewAzimuth - azimuth(env.sunDir)) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
  ahead[0] = ahead[1] = ahead[2] = 0;
  atmosphere.add(air, off, 0.07, coord, 1, ahead);
  atmosphere.add(haze, off, 0.07, coord, HAZE_PHASE, ahead);
  state.view = off;
  const glowing = state.hazeSun;
  glowing[0] = glowing[1] = glowing[2] = 0;
  atmosphere.add(haze, 0, 0.07, coord, HAZE_SUN * sky * look.sun, glowing);

  level(horizon, sky, ns, 1.6);
  level(ahead, sky, ns, 1.6);
  level(overhead, sky, ns, 0.8);
  const grey = look.grey * (1 - 0.6 * night);        // bad weather is grey by day, blue by night
  greyed(horizon, grey);
  greyed(ahead, grey);
  greyed(overhead, grey);

  // --- fog: the horizon, half of it the one in front of the camera; paler and flatter in bad weather
  const pale = look.pale ?? Math.max(look.lid, look.bank);
  const mean = luminance(overhead[0], overhead[1], overhead[2]);
  const flat = sky * mix(1.35, 1.9, look.bank) + luminance(ns[0], ns[1], ns[2]) * 1.6;
  for (let i = 0; i < 3; i++) c[i] = mix(horizon[i], ahead[i], 0.55 * (1 - pale));
  hazeLevel(c, mean, flat * (1 + 0.75 * (look.above || 0)), pale);       // the top of a layer of fog lies in the sun
  env.fogColor.setRGB(c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) state.haze[i] = horizon[i];
  hazeLevel(state.haze, mean, flat, pale);
  env.fogDensity = Math.exp(look.logFog);

  // --- light of the whole sky on the ground
  const s = env.skyColor;
  // By late dusk nearly all light sits in a band on the horizon: it counts only up to 2.5 zeniths.
  const band = Math.min(1, (2.5 * mean) / Math.max(luminance(horizon[0], horizon[1], horizon[2]), 1e-6));
  for (let i = 0; i < 3; i++) c[i] = mix(overhead[i], horizon[i], 0.45 * band);
  const lum = greyed(c, mix(BOUNCE, 0.4, night));
  s.setRGB(c[0], c[1], c[2]);
  const nightLight = luminance(ns[0], ns[1], ns[2]) * 4.6;
  const moonlight = env.moonIntensity * Math.max(env.moonDir.y, 0) * luminance(MOON[0], MOON[1], MOON[2]) / Math.PI;
  const dim = mix(1, 1.32, look.lid) * mix(1, 1.12, look.rain) * mix(1, 1.12, look.bank);     // answered by exposure
  const missing = Math.max(0, NIGHT_FLOOR * night / dim - nightLight - moonlight);
  const dayLight = sky * mix(curve(SKY_LIGHT, deg), LID_LIGHT, pale) * (1 + 0.35 * env.dusk);
  const target = dayLight + nightLight + missing;
  const captured = low ? 0 : CAPTURED.day * sky * (1 + 0.35 * env.dusk) + CAPTURED.night * nightLight;
  env.ambientIntensity = Math.PI * (target - captured) / Math.max(lum, 1e-6);

  const direct = env.sunIntensity * Math.max(env.sunDir.y, 0.05) / Math.PI;
  const share = target / Math.max(lum, 1e-6);
  const g = state.ground;
  // Part of the ground below lies in the shade itself, and what it throws up has met more than one surface: paler than the beam.
  const paler = luminance(beam[0], beam[1], beam[2]);
  for (let i = 0; i < 3; i++) g[i] = EARTH[i] * (0.75 * direct * mix(beam[i], paler, 0.5) + c[i] * share);
  env.ambientColor.setRGB(g[0] / share, g[1] / share, g[2] / share);

  env.exposure = curve(EXPOSURE, deg) * dim;

  // --- the one light of the frame
  const byDay = env.sunIntensity > 0;
  env.key.color.copy(byDay ? env.sunColor : env.moonColor);
  env.key.intensity = byDay ? env.sunIntensity : env.moonIntensity;

  // --- clouds: lit from above by a sun that stands higher for them than for the ground
  atmosphere.sunlight(colour + 1.6, 1.4, state.sunHigh);
  const cloudDay = sky * CLOUD_LIGHT * (1 + 0.35 * env.dusk);
  const seen = (cloudDay + nightLight) / Math.max(lum, 1e-6);       // the floor of the night is for the ground alone
  const high = curve(SUN, deg + 2.2) / Math.PI;
  const moonlit = MOON_LIGHT * moonUp / Math.PI;
  const top = Math.max(state.sunHigh[0], state.sunHigh[1], state.sunHigh[2], 1e-6);
  for (let i = 0; i < 3; i++) {
    const sun = mix(state.sunHigh[i] / top, 1, 0.12);
    state.sunHigh[i] = sun;
    state.cloudLight[i] = 0.8 * (high * sun + moonlit * MOON[i]);
    state.cloudShade[i] = mix(c[i] * seen, 0.5 * (horizon[i] + overhead[i]), 0.5) * 0.8;
  }
  const lidLight = (cloudDay + 0.45 * nightLight) * 1.05;
  const tint = luminance(c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) {
    state.lid[i] = lidLight * mix(c[i] / Math.max(tint, 1e-6), 1, 0.72 * (1 - 0.6 * night)) * (i === 2 ? 1.04 : 1);
  }

  state.stars = smoothstep(-5, -13, deg) * (1 - 0.45 * moonUp) * (1 - look.lid) * (1 - look.bank * 0.9);
  state.disc = smoothstep(-1.4, -0.4, deg) * mix(0.3, 1, smoothstep(1, 22, deg)) * mix(1, 0.05, look.bank);
  state.moonDisc = mix(0.12, 0.62, night) * (1 - 0.6 * look.bank);
}

/**
 * environment: game clock, sun and moon, sky, clouds, weather, light values, environment capture and
 * shadow settings (DESIGN 6, 4.4). Writes `ctx.env`, `ctx.time.clock` and `ctx.time.day`; creates no
 * lights. Documentation: docs/systems/environment.md.
 *
 * Public API: `setTime(h)`, `skip(hours)`, `rate`, `setWeather(kind, opts)`, `releaseWeather()`,
 *   `kinds`, `sunElevation`, `describe()`; debug commands `environment.*`.
 * Events emitted: `time:hour { hour }`, `weather:change { kind, prev }`.
 * Events consumed: `quality:change`.
 * Tier knobs: `KNOBS` below; its `shadow` rows are written out in shadows.js, beside their arithmetic.
 */
import { Group, Vector2, Vector3 } from 'three';
import { azimuth, elevation, moonDirection, moonPhase, starMatrix, sunDirection } from './astro.js';
import { buildAtmosphere, luminance } from './atmosphere.js';
import { HOURS_PER_SECOND, addHours, hoursPassed } from './clock.js';
import { Dome } from './dome.js';
import { createSkyState, lightHour, smoothstep } from './light.js';
import { buildCloudNoise } from './noise.js';
import { SHADOWS, shadowFor, shadowStep } from './shadows.js';
import { KINDS, VERSION, Weather } from './weather.js';

/**
 * cloudSteps: slices through the cumulus layer; dither: grain against bands on an 8-bit canvas;
 * captureEvery: least number of frames between two environment captures; shadow: map size, distance and
 * softness of the key light's shadow, null for none.
 */
const KNOBS = {
  low: { cloudSteps: 7, dither: 0.006, captureEvery: 60, shadow: SHADOWS.low },
  medium: { cloudSteps: 10, dither: 0.004, captureEvery: 30, shadow: SHADOWS.medium },
  high: { cloudSteps: 14, dither: 0.004, captureEvery: 20, shadow: SHADOWS.high },
  ultra: { cloudSteps: 20, dither: 0.004, captureEvery: 20, shadow: SHADOWS.ultra },
};
const START = { clock: 18.5, day: 1 };                // a new game: a clear evening
/** Captures: the sun has moved this far (radians), or the sky's light changed by this share. */
const CAPTURE_ANGLE = Math.PI / 180;
const CAPTURE_LIGHT = 0.05;
/** The key light never shines from below this sine of elevation: shadows would reach for ever. */
const KEY_MIN_UP = 0.045;

/** @param {object} ctx the engine context (DESIGN 4.1) */
export default function create(ctx) {
  const { env, time } = ctx;
  const root = new Group();
  root.name = 'environment';
  const weather = new Weather(ctx.rng);
  const state = createSkyState();
  const drift = new Vector2();
  const highDrift = new Vector2();
  const keyDir = new Vector3(0, 1, 0);
  const forward = new Vector3();
  const celestial = new Array(9).fill(0);
  /** Input of `lightHour`, filled again in every frame. */
  const hour = { atmosphere: null, look: weather.now, evening: 0, phase: 0, low: false, viewAzimuth: 0 };
  const shadow = { radius: 0, bias: 0, normalBias: 0 };
  const captured = { dir: new Vector3(), light: 0, frame: -1e9, count: 0 };
  let dome = null;
  let knobs = KNOBS[ctx.config.quality];
  let previousBackground = null;
  let rate = 1;
  let gustTime = 0;
  let frames = 0;
  let force = true;

  // --- values --------------------------------------------------------------------------------

  /** Bring `ctx.env` up to date with the clock, the weather and the camera. */
  function refresh() {
    const { clock, day } = time;
    env.clock = clock;
    sunDirection(clock, env.sunDir);
    moonDirection(day, clock, env.moonDir);
    const { now } = weather;
    const w = env.weather;
    w.kind = weather.kind;
    w.rain = now.rain;
    w.fog = now.fog;
    w.cloud = now.cloud;
    w.wetness = weather.wetness;
    weather.wind(clock, gustTime, w.wind);
    ctx.camera.getWorldDirection(forward);
    hour.evening = smoothstep(11, 16.5, clock);
    hour.phase = moonPhase(day, clock);
    hour.low = ctx.config.quality === 'low';
    hour.viewAzimuth = azimuth(forward);
    lightHour(env, state, hour);
    aimKey();
    dome.set(state, now, drift, highDrift);
    const m = starMatrix(clock, celestial);
    dome.starUniforms.uSky.value.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
  }

  /**
   * Direction of the key light. It moves in small steps: a light that turns in every frame makes the
   * edges of all shadows crawl, because the shadow map is snapped to a grid that turns with it.
   */
  function aimKey() {
    const dir = env.sunIntensity > 0 ? env.sunDir : env.moonDir;
    forward.copy(dir);
    if (forward.y < KEY_MIN_UP) {
      const flat = Math.sqrt(forward.x * forward.x + forward.z * forward.z) || 1;
      const k = Math.sqrt(1 - KEY_MIN_UP * KEY_MIN_UP) / flat;
      forward.set(forward.x * k, KEY_MIN_UP, forward.z * k);
    }
    if (keyDir.distanceTo(forward) > shadowStep(forward.y)) {
      keyDir.copy(forward);
      applyShadow();
    }
    env.key.dir.copy(keyDir);
  }

  function applyShadow() {
    const { shadow: target } = ctx.gfx.lights.sun;
    if (!knobs.shadow) return;
    shadowFor(knobs.shadow, keyDir.y, shadow);
    target.radius = shadow.radius;
    target.bias = shadow.bias;
    target.normalBias = shadow.normalBias;
  }

  function applyTier() {
    const { quality } = ctx.config;
    knobs = KNOBS[quality];
    const { sun } = ctx.gfx.lights;
    if (knobs.shadow) {
      const { mapSize, distance } = knobs.shadow;
      sun.shadow.mapSize.set(mapSize, mapSize);
      sun.shadow.camera.far = distance;
      sun.shadow.camera.updateProjectionMatrix();
    } else {
      sun.castShadow = false;
    }
    applyShadow();
    dome.setSteps(knobs.cloudSteps);
    dome.uniforms.uDither.value = knobs.dither;
    force = true;
  }

  // --- time and weather ----------------------------------------------------------------------

  function changed(kind, prev) {
    ctx.events.emit('weather:change', { kind, prev });
  }

  function pass(hours) {
    const from = time.clock;
    weather.advance(hours, time, changed);
    addHours(time, hours);
    if (Math.floor(from) !== Math.floor(from + hours)) {
      for (const hour of hoursPassed(from, hours)) ctx.events.emit('time:hour', { hour });
    }
  }

  function setTime(h) {
    if (!Number.isFinite(h)) throw new TypeError('setTime needs a number of hours');
    time.clock = 0;
    addHours(time, h);
    ctx.events.emit('time:hour', { hour: Math.floor(time.clock) });
    force = true;
    refresh();
  }

  function setWeather(kind, { instant = ctx.flags.test || ctx.game.phase === 'loading', hold } = {}) {
    const prev = weather.kind;
    if (weather.set(kind, { instant, hold })) changed(kind, prev);
    if (instant) force = true;
    refresh();
  }

  // --- environment capture ---------------------------------------------------------------------

  /** Render the sky into `uEnvMap` when it has changed enough. */
  function capture() {
    if (!force && frames - captured.frame < knobs.captureEvery) return;
    const light = luminance(env.skyColor.r, env.skyColor.g, env.skyColor.b);
    const angle = captured.dir.distanceTo(env.sunDir);
    const level = Math.max(captured.light, light, 1e-6);
    // By night the sun moves on unseen: only the light of the sky counts.
    const moved = angle > (env.night < 1 ? CAPTURE_ANGLE : 12 * CAPTURE_ANGLE);
    if (!force && !moved && Math.abs(light - captured.light) < CAPTURE_LIGHT * level) return;
    const stepped = !force;                          // after a jump of clock or weather all at once
    force = false;
    captured.dir.copy(env.sunDir);
    captured.light = light;
    captured.frame = frames;
    captured.count++;
    // Core copies the shared uniforms after `preRender`; the capture needs them now.
    const u = ctx.gfx.uniforms;
    u.uSunDir.value.copy(env.sunDir);
    u.uMoonDir.value.copy(env.moonDir);
    u.uSunColor.value.copy(env.sunColor);
    ctx.gfx.captureEnvironment(dome.capture, { stepped });
  }

  // --- the system ------------------------------------------------------------------------------

  return {
    id: 'environment',

    async init() {
      const job = (fn, label) => ctx.scheduler.add(fn, { priority: 1, label });
      const [tables, noise] = await Promise.all([
        job(buildAtmosphere, 'environment.sky'), job(() => buildCloudNoise(), 'environment.clouds'),
      ]);
      hour.atmosphere = tables;
      dome = new Dome(ctx.gfx, tables, noise, { steps: knobs.cloudSteps });
      root.add(dome.stars, dome.sky);
      ctx.scene.add(root);
      previousBackground = ctx.scene.background;
      ctx.scene.background = null;
      Object.assign(time, START);
      applyTier();
      refresh();
      applyShadow();
      capture();                                     // compiles its programs behind the loading screen
      ctx.events.on('quality:change', applyTier);

      const { debug } = ctx;
      debug.register('environment.time', (h) => {
        if (h !== undefined) setTime(h);
        return { clock: time.clock, day: time.day };
      });
      debug.register('environment.rate', (k) => {
        if (k !== undefined) this.rate = k;
        return rate;
      });
      debug.register('environment.skip', (hours) => this.skip(hours));
      debug.register('environment.weather', (kind, options) => {
        if (kind === 'auto') weather.hold = 0;
        else if (kind !== undefined) setWeather(kind, options);
        return { ...env.weather, wind: { x: env.weather.wind.x, z: env.weather.wind.y }, hold: weather.hold };
      });
      debug.register('environment.state', () => this.describe());
    },

    /** Let the clock and the weather run: once per frame, not while paused. */
    update(dt) {
      if (dt <= 0) return;
      gustTime = (gustTime + dt) % 36000;
      pass(dt * HOURS_PER_SECOND * rate);
      weather.wind(time.clock, gustTime, env.weather.wind);
      // Clouds move with the wind aloft, which is stronger, and never quite still.
      const { wind } = env.weather;
      const k = dt * Math.min(rate, 60);
      drift.x = drift.x - (wind.x * 1.5 + 1) * k;
      drift.y = drift.y - wind.y * 1.5 * k;
      highDrift.x = highDrift.x - 14 * k;
      highDrift.y = highDrift.y - 3 * k;
      refresh();
    },

    /** The camera is final: the haze colour follows its direction. Runs while paused, too. */
    preRender() {
      frames++;
      refresh();
      const { gfx, camera } = ctx;
      const height = Math.max(1, gfx.height * gfx.pixelRatio);
      const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
      dome.uniforms.uPixel.value = pixel;
      dome.starUniforms.uSize.value = Math.max(1, height / 900);
      capture();
    },

    /**
     * Set the clock at once, without letting the hours pass. Emits `time:hour`.
     * @param {number} h hours; 24 and more, or below 0, change the day too
     */
    setTime,

    /**
     * Let game hours pass at once (sleeping, waiting): the weather goes on, `time:hour` is emitted
     * for every full hour.
     * @param {number} hours 0…240
     */
    skip(hours) {
      if (!(hours >= 0 && hours <= 240)) throw new RangeError('skip needs 0 to 240 hours');
      pass(hours);
      force = true;
      refresh();
    },

    /** Speed of the clock: 1 is one game hour in 2 real minutes; 0 stops it. For time-lapses. */
    get rate() {
      return rate;
    },
    set rate(k) {
      if (!(k >= 0 && k <= 36000)) throw new RangeError('rate must be 0 to 36000');
      rate = k;
    },

    /**
     * Change the weather. Emits `weather:change` when the kind is another one.
     * @param {'clear'|'cloudy'|'overcast'|'fog'|'rain'} kind
     * @param {{ instant?: boolean, hold?: number }} [options] `instant`: skip the change (default
     *   true in tests and while loading, else false); `hold`: game hours until the day's own weather
     *   comes back (default 3; Infinity: until `releaseWeather`)
     */
    setWeather,

    /** End the hold of `setWeather`: the day's own weather returns, gradually. */
    releaseWeather() {
      weather.hold = 0;
    },

    /** The kinds of weather. */
    kinds: KINDS,

    /** True elevation of the sun, degrees. */
    get sunElevation() {
      return state.sunDeg;
    },

    /** Every value of the hour as plain numbers, for tests and the documentation. */
    describe() {
      const deg = (r) => (r * 180) / Math.PI;
      const rgb = (c) => [c.r, c.g, c.b];
      return {
        clock: time.clock, day: time.day, kind: weather.kind,
        sun: { azimuth: deg(azimuth(env.sunDir)), elevation: deg(elevation(env.sunDir)), color: rgb(env.sunColor), intensity: env.sunIntensity },
        moon: { azimuth: deg(azimuth(env.moonDir)), elevation: deg(elevation(env.moonDir)), phase: moonPhase(time.day, time.clock), intensity: env.moonIntensity },
        key: { up: env.key.dir.y, intensity: env.key.intensity, color: rgb(env.key.color) },
        skyColor: rgb(env.skyColor), ambientColor: rgb(env.ambientColor), ambientIntensity: env.ambientIntensity,
        fogColor: rgb(env.fogColor), fogDensity: env.fogDensity, night: env.night, dusk: env.dusk, exposure: env.exposure,
        weather: { ...env.weather, wind: [env.weather.wind.x, env.weather.wind.y] },
        captures: captured.count, shadow: { ...shadow },
      };
    },

    serialize() {
      return { v: VERSION, clock: time.clock, day: time.day, weather: weather.serialize() };
    },

    deserialize(data) {
      if (data.v !== VERSION) throw new Error('environment: unknown version ' + data.v);
      if (!(data.clock >= 0 && data.clock < 24) || !Number.isInteger(data.day) || data.day < 1) throw new Error('environment: bad clock');
      const prev = weather.kind;
      weather.deserialize(data.weather);
      time.clock = data.clock;
      time.day = data.day;
      force = true;
      refresh();
      if (weather.kind !== prev) changed(weather.kind, prev);
    },

    dispose() {
      ctx.scene.remove(root);
      if (previousBackground) ctx.scene.background = previousBackground;
      if (dome) dome.dispose();
      dome = null;
    },
  };
}

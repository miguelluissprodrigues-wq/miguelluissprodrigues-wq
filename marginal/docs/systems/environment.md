# environment — clock, sun and moon, sky, clouds, weather, light values

`src/env/index.js`; helpers `astro.js` (sun, moon, stars), `clock.js`, `atmosphere.js` (sky tables),
`light.js` (every value of `ctx.env` by hour and weather), `weather.js`, `noise.js` (cloud picture), `stars.js`,
`dome.js` (shaders), `shadows.js`. Runs alone or with anything: `?sys=environment`, usually
`?sys=physics,debugworld,environment&time=18.5&weather=cloudy`.

It writes `ctx.env`, `ctx.time.clock` and `ctx.time.day`, sets `scene.background = null`, configures
`gfx.lights.sun.shadow`, and creates no lights.

## Public API (`ctx.systems.environment`)

| member | what |
|---|---|
| `setTime(h)` | sets the clock at once; hours outside 0…24 change the day. No weather passes. Emits `time:hour` once. Works while paused. Throws `TypeError` unless finite |
| `skip(hours)` | lets 0…240 game hours pass at once (sleep, wait): the weather runs on, `time:hour` for every full hour |
| `rate` (get, set) | speed of the clock, default 1 = one game hour in 2 real minutes; 0 stops it, 3600 is 30 h a second. Not saved |
| `setWeather(kind, { instant, hold })` | `kind`: `clear cloudy overcast fog rain`, others throw. `instant`: skip the change; **default true with `test=1` and while loading, false in play**. `hold`: game hours until the day's own weather returns, default 3, `Infinity` allowed |
| `releaseWeather()` | ends the hold |
| `kinds` | the five kinds |
| `sunElevation` | degrees |
| `describe()` | all values of the hour as plain numbers (tests, the tables below) |

`__game.setTime` and `__game.setWeather` call these. Both update `ctx.env` before they return.

**Events emitted:** `time:hour { hour }` (0…23), `weather:change { kind, prev }` when a change *begins*, or
a save with another kind is restored.
**Consumed:** `quality:change`. **Hooks:** `update` (clock, weather, clouds; not while paused), `preRender` (values
that follow the camera, capture). It is early in the order, so `ctx.env` is current in every other
system's `update`.

**Debug commands:** `environment.time([h])`, `environment.rate([k])`, `environment.skip(hours)`,
`environment.weather([kind | 'auto'], [options])`, `environment.state()`.

**Save part** `{ v: 1, clock, day, weather: { kind, p, from, wetness, hold } }` (under 1 KB); a change that was
under way continues. Restoring a save whose weather is another kind emits `weather:change` once, after `ctx.env` is up to date;
systems later in the order may not have their own part of the save yet. A new game starts on day 1 at 18:30 in clear weather.

## `ctx.env` through the day

Clear weather, High, day 1 to the morning of day 2, camera looking north. Colours are linear RGB. At and after
22:00 `key` is the moon.

| clock | sun azimuth / elevation ° | `sunColor` | `sunIntensity` | moon az / el ° | `moonIntensity` | `key.intensity` | `skyColor` | `ambientColor` | `ambientIntensity` | `fogColor` | `night` | `dusk` | `exposure` | `wind` x, z m/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 00:00 | 335 / -23.6 | 1.00 0.19 0.10 | 0.00 | 176 / 26 | 0.41 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.49 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 | 1.0, 4.9 |
| 01:00 | 350 / -27.2 | 1.00 0.19 0.10 | 0.00 | 191 / 25 | 0.41 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.49 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 | 0.8, 3.9 |
| 02:00 | 5 / -27.7 | 1.00 0.19 0.10 | 0.00 | 204 / 22 | 0.41 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.49 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 | 0.6, 3.0 |
| 03:00 | 20 / -25.1 | 1.00 0.19 0.10 | 0.00 | 217 / 16 | 0.41 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.49 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 | 0.5, 2.3 |
| 04:00 | 34 / -19.7 | 1.00 0.19 0.10 | 0.00 | 228 / 8 | 0.18 | 0.18 | 0.009 0.012 0.021 | 0.002 0.002 0.003 | 15.30 | 0.008 0.013 0.029 | 1.00 | 0.00 | 2.00 | 0.4, 1.8 |
| 05:00 | 46 / -12.2 | 1.00 0.19 0.10 | 0.00 | 237 / -0 | 0.00 | 0.00 | 0.013 0.012 0.017 | 0.003 0.002 0.002 | 16.42 | 0.033 0.018 0.023 | 1.00 | 0.00 | 1.93 | 0.3, 1.6 |
| 05:30 | 51 / -7.7 | 1.00 0.19 0.10 | 0.00 | 241 / -6 | 0.00 | 0.00 | 0.028 0.022 0.034 | 0.007 0.004 0.005 | 9.38 | 0.11 0.050 0.053 | 0.93 | 0.24 | 1.65 | 0.3, 1.6 |
| 06:00 | 56 / -2.8 | 1.00 0.19 0.10 | 0.00 | 245 / -11 | 0.00 | 0.00 | 0.11 0.087 0.094 | 0.025 0.017 0.014 | 2.95 | 0.22 0.10 0.078 | 0.13 | 1.00 | 1.19 | 0.3, 1.6 |
| 06:30 | 61 / 2.3 | 1.00 0.33 0.12 | 0.97 | 249 / -16 | 0.00 | 0.97 | 0.19 0.18 0.18 | 0.049 0.038 0.027 | 2.68 | 0.32 0.24 0.14 | 0.00 | 1.00 | 0.97 | 0.3, 1.6 |
| 07:00 | 66 / 7.3 | 1.00 0.56 0.25 | 2.13 | 253 / -21 | 0.00 | 2.13 | 0.23 0.25 0.26 | 0.073 0.057 0.040 | 2.43 | 0.32 0.35 0.29 | 0.00 | 0.65 | 0.88 | 0.3, 1.6 |
| 08:00 | 74 / 18.3 | 1.00 0.74 0.47 | 3.01 | 261 / -32 | 0.00 | 3.01 | 0.30 0.33 0.37 | 0.14 0.11 0.074 | 1.98 | 0.35 0.47 0.53 | 0.00 | 0.00 | 0.81 | 0.3, 1.6 |
| 09:00 | 83 / 29.7 | 1.00 0.82 0.61 | 3.38 | 269 / -44 | 0.00 | 3.38 | 0.34 0.38 0.45 | 0.21 0.16 0.11 | 1.97 | 0.37 0.54 0.68 | 0.00 | 0.00 | 0.78 | 0.3, 1.6 |
| 10:00 | 92 / 41.4 | 1.00 0.88 0.71 | 3.55 | 279 / -55 | 0.00 | 3.55 | 0.37 0.41 0.49 | 0.27 0.21 0.15 | 1.96 | 0.37 0.58 0.78 | 0.00 | 0.00 | 0.77 | 0.3, 1.6 |
| 11:00 | 102 / 53.0 | 1.00 0.91 0.78 | 3.63 | 294 / -66 | 0.00 | 3.63 | 0.39 0.44 0.52 | 0.31 0.25 0.18 | 1.96 | 0.38 0.60 0.84 | 0.00 | 0.00 | 0.76 | 0.4, 2.0 |
| 12:00 | 119 / 63.9 | 1.00 0.92 0.81 | 3.66 | 10 / -75 | 0.00 | 3.66 | 0.39 0.44 0.54 | 0.35 0.28 0.20 | 1.95 | 0.37 0.60 0.86 | 0.00 | 0.00 | 0.75 | 0.6, 3.1 |
| 13:00 | 148 / 72.6 | 1.00 0.93 0.82 | 3.69 | 50 / -69 | 0.00 | 3.69 | 0.40 0.45 0.54 | 0.36 0.30 0.21 | 1.95 | 0.37 0.60 0.87 | 0.00 | 0.00 | 0.74 | 0.9, 4.5 |
| 14:00 | 197 / 74.1 | 1.00 0.93 0.83 | 3.69 | 71 / -59 | 0.00 | 3.69 | 0.40 0.45 0.55 | 0.37 0.30 0.21 | 1.95 | 0.37 0.60 0.88 | 0.00 | 0.00 | 0.74 | 1.2, 6.0 |
| 15:00 | 234 / 67.1 | 1.00 0.92 0.81 | 3.67 | 83 / -49 | 0.00 | 3.67 | 0.40 0.45 0.54 | 0.35 0.29 0.20 | 1.95 | 0.38 0.60 0.87 | 0.00 | 0.00 | 0.75 | 1.5, 7.3 |
| 16:00 | 253 / 56.5 | 1.00 0.90 0.77 | 3.64 | 93 / -37 | 0.00 | 3.64 | 0.39 0.44 0.53 | 0.32 0.26 0.18 | 1.96 | 0.38 0.60 0.85 | 0.00 | 0.00 | 0.76 | 1.7, 8.1 |
| 17:00 | 265 / 45.1 | 1.00 0.84 0.64 | 3.60 | 101 / -26 | 0.00 | 3.60 | 0.38 0.42 0.49 | 0.28 0.22 0.15 | 1.97 | 0.40 0.59 0.76 | 0.00 | 0.00 | 0.77 | 1.7, 8.2 |
| 18:00 | 275 / 33.4 | 1.00 0.74 0.47 | 3.43 | 109 / -15 | 0.00 | 3.43 | 0.35 0.39 0.44 | 0.23 0.17 0.10 | 1.98 | 0.41 0.55 0.62 | 0.00 | 0.00 | 0.78 | 1.7, 8.2 |
| 18:30 | 279 / 27.6 | 1.00 0.64 0.33 | 3.34 | 113 / -10 | 0.00 | 3.34 | 0.34 0.37 0.40 | 0.20 0.14 0.082 | 1.98 | 0.42 0.51 0.50 | 0.00 | 0.00 | 0.79 | 1.7, 8.2 |
| 19:00 | 283 / 21.8 | 1.00 0.62 0.30 | 3.14 | 118 / -5 | 0.00 | 3.14 | 0.32 0.34 0.37 | 0.16 0.11 0.070 | 1.98 | 0.41 0.48 0.44 | 0.00 | 0.00 | 0.80 | 1.7, 8.2 |
| 20:00 | 292 / 10.7 | 1.00 0.54 0.23 | 2.54 | 127 / 5 | 0.00 | 2.54 | 0.26 0.27 0.29 | 0.096 0.070 0.046 | 2.13 | 0.36 0.38 0.31 | 0.00 | 0.21 | 0.85 | 1.7, 8.1 |
| 20:30 | 296 / 5.4 | 1.00 0.45 0.17 | 1.82 | 132 / 9 | 0.00 | 1.82 | 0.22 0.22 0.23 | 0.062 0.048 0.034 | 2.59 | 0.33 0.30 0.21 | 0.00 | 0.87 | 0.90 | 1.6, 7.9 |
| 21:00 | 301 / 0.6 | 1.00 0.22 0.10 | 0.36 | 137 / 13 | 0.00 | 0.36 | 0.18 0.16 0.16 | 0.043 0.032 0.023 | 2.69 | 0.33 0.19 0.11 | 0.00 | 1.00 | 1.01 | 1.6, 7.6 |
| 21:30 | 305 / -4.8 | 1.00 0.19 0.10 | 0.00 | 143 / 16 | 0.03 | 0.03 | 0.067 0.052 0.064 | 0.016 0.010 0.009 | 3.84 | 0.18 0.078 0.073 | 0.46 | 0.84 | 1.38 | 1.5, 7.2 |
| 22:00 | 310 / -9.4 | 1.00 0.19 0.10 | 0.00 | 149 / 19 | 0.41 | 0.41 | 0.026 0.021 0.030 | 0.006 0.004 0.004 | 6.98 | 0.11 0.053 0.050 | 1.00 | 0.02 | 1.80 | 1.4, 6.8 |
| 22:30 | 316 / -13.7 | 1.00 0.19 0.10 | 0.00 | 155 / 22 | 0.41 | 0.41 | 0.019 0.017 0.025 | 0.005 0.003 0.004 | 8.04 | 0.031 0.019 0.031 | 1.00 | 0.00 | 1.99 | 1.3, 6.4 |
| 23:00 | 322 / -17.5 | 1.00 0.19 0.10 | 0.00 | 162 / 24 | 0.41 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.47 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 | 1.2, 5.9 |
| 01:00, day 18 (new moon) | 350 / -27.2 | 1.00 0.19 0.10 | 0.00 | 354 / -24 | 0.00 | 0.00 | 0.006 0.008 0.015 | 0.002 0.002 0.002 | 24.25 | 0.005 0.009 0.021 | 1.00 | 0.00 | 2.00 | 0.8, 4.0 |

`moonColor` is always 0.60 0.74 1.00; `fogDensity` 0.00010 in clear weather. On Low `ambientIntensity` is higher,
because there is no `scene.environment`: 1.61 times the table by day, 12.49 at 01:00 and 26.27 at new moon; everything else is
the same.

Weathers settled at 13:00:

| kind | `cloud` | `fog` | `rain` | `wetness` | `wind` | `key.intensity` | `skyColor` | `ambientIntensity` | `fogColor` | `fogDensity` | `exposure` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| clear | 0.08 | 0 | 0 | 0.00 | 0.95 4.57 | 3.69 | 0.40 0.45 0.54 | 1.95 | 0.37 0.60 0.87 | 0.00010 | 0.74 |
| cloudy | 0.5 | 0 | 0 | 0.00 | 1.78 5.08 | 3.32 | 0.42 0.47 0.55 | 1.95 | 0.41 0.62 0.87 | 0.00012 | 0.74 |
| overcast | 0.95 | 0 | 0 | 0.00 | 2.86 -0.172 | 0.26 | 0.40 0.41 0.42 | 1.95 | 0.33 0.35 0.37 | 0.00022 | 0.98 |
| fog | 0.4 | 1 | 0 | 0.00 | 1.43 0.046 | 0.81 | 0.41 0.42 0.45 | 1.95 | 0.46 0.51 0.57 | 0.00420 | 0.90 |
| rain | 1 | 0.12 | 0.8 | 1.00 | 4.64 -4.120 | 0.07 | 0.27 0.28 0.28 | 1.95 | 0.23 0.23 0.24 | 0.00070 | 1.07 |

How to read them:

- **`night`** depends only on the sun (0 above −1°, 1 below −9°): about 21:09 to 21:57 and back from 5:21 to
  6:09. Weather does not change it. **`dusk`** is 1 around sunrise *and* sunset.
- **`key`** goes through zero twice a day. Between about 21:09 and 21:24 there is no directional light, and none after moonset. The night floor (below) stands in. Its
  direction is never lower than 2.6° above the horizon and **moves in steps of 0.024° to 0.2°**: a light that
  turns every frame makes all shadow edges crawl. `sunDir` and `moonDir` move smoothly; use those for the
  sky and for glitter.
- **`fogColor` follows the camera**: 55 % of it is the horizon straight ahead (warm towards the sunset,
  mauve away from it). Read it from `ctx.gfx.uniforms` at draw time and do not cache it.
- **`skyColor`** is the light of the sky, partly greyed, for the hemisphere light. It is darker than core's default
  (0.45 against 0.52 luminance at noon), `ambientIntensity` is higher.
- **Nights without a moon** (58 % of the full-night hours of a month) keep a floor of light: what moon and sky do not give
  level ground, `ambientIntensity` makes up (`NIGHT_FLOOR` in `light.js`), divided by the extra exposure of bad weather. Asphalt as drawn is
  about 65 % as bright as under the full moon, in rain (wet) 33 %. `skyColor` is then very dark and
  `ambientIntensity` large (24): only their product means something.
- Emissive things are seen through `exposure`, which rises from 0.74 to 2 at night.

## Time, sun, moon

Latitude 38.7° N, declination of 23 June on every day. Solar noon 13:39, 74.7°. Sunrise 6:12 at 59°, sunset
21:05 at 301° (upper edge, with refraction). The moon has its real 29.5-day course with tilted orbit; it is nearly
full on day 1, new around day 18. 1 game day = 48 real minutes.

**18:30 is not golden hour astronomically**: the sun stands 28° high. GAME_DESIGN and the brief want warm light
then, so the *colours* of the afternoon are those of a lower sun (28° looks like 8.5°; `colourElevation`), while its position is
true. Mornings get 45 % of that.

## Weather

`dayPlan(rng, day)` gives each day its weather from seed and day number: 66 % clear (a quarter with an afternoon
of cumulus), 14 % with sea fog from about 4:00 to 10:00, 10 % cloudy, 6 % overcast, 4 % with a shower of 1–2.5 h. Day 1 is
always clear. A change takes 0.6–0.9 game hours (72–108 real seconds). Rain starts when its clouds are half
there and stops before they go. Wetness reaches 0.9 about 1.5 h after a change to rain begins; it dries to 0.1 in 2.5–4 h by day and 6–7 h at
night. The north wind blows 1.6 m/s at dawn and 8 m/s from 16:00 to 20:00, plus gusts; rain comes from the south-west.

## Sky

- Two draw calls at most: a full-screen triangle on the far plane, and the stars (only when visible). Both are in the transparent
  list with `renderOrder` −100 and −101: after everything solid, before water (20). Never use a render order below −99 for
  something transparent.
- Colour comes from two 3D tables (10 × 24 × 42, half float) computed at boot: scattering by air and maritime haze, ozone,
  estimated multiple scattering. Brightness comes from the curve `SKY` in `light.js`.
- Cumulus is a layer of 950–1380 m marched in slices; cirrus, the overcast lid and the fog bank are flat layers.
  All read one 256² noise picture at a mip level chosen by pixel size and slice distance.
- The cumulus march reads the noise at `cloudSteps` slices, runs it straight between them and works out the density at 4 finer steps:
  no terraces, and **no dither**. Any pattern fixed to the screen crawls over the clouds when the camera turns. Only the ± ½ step
  of noise against 8-bit bands (`dither`) is fixed to the screen.
- About 60 of the stars are real (Plough, Scorpius, Summer Triangle, Pole Star).
- **Capture:** `gfx.captureEnvironment` when the sun has moved 1°, the light of the sky changed by 5 %, or time, weather
  or tier were set; at most once per `captureEvery` frames. The captured sky has clouds and glow, no discs (the key
  light makes the highlight) and lit ground below the horizon. Its haze is the mean of the horizon, not `fogColor`, so it does not
  depend on where the camera looks.

## Tier knobs

| | low | medium | high | ultra |
|---|---|---|---|---|
| `cloudSteps` (more at low angles, up to × 2.6) | 7 | 10 | 14 | 20 |
| `captureEvery` (frames) | 60 | 30 | 20 | 20 |
| `dither` | 0.006 | 0.004 | 0.004 | 0.004 |
| `shadow` (rows in `shadows.js`): map, distance (A.4) | none | 1024, 200 m | 2048, 300 m | 2048, 400 m |
| shadow radius, high … low sun (texels) | – | 1.4…2.2 | 1.6…3 | 1.6…3 |

`normalBias` is (radius + ½) · texel · cos(elevation), at most 0.3 m; the depth bias is 5 cm. Both are set again whenever
the key light moves. `scene.environment` is updated on medium and above, never on Low.

## Cost

Measured in the harness (software rendering): 1 draw call by day, 2 at night; 1 triangle; `ms` 0.02–0.05 between captures.
A frame with a capture takes about 1.5 ms of CPU on Low and 4 ms on High, once in some seconds. Boot work
(tables and noise) is about 0.25 s on the test machine, in scheduler slices. The GPU cost of the cloud march has not been measured
on real hardware.

## Known limits

- **Not met:** the brief wants the capture spread over frames. Core's hook renders the six faces and the prefilter in one call, about 4 ms of
  CPU on High, above the 1 ms limit in that frame. It needs a stepped capture in core (one face per frame, then the prefilter).
- Two evaluations of the light run per frame (`update`, `preRender`), about 3 µs each. They create no objects; the JavaScript engine still
  boxes some numbers (about 250 bytes each).
- `stats().ms.environment` is a running mean: for some frames after `setTime` or `setWeather` it shows the capture.
- Clouds cast no shadows on the ground and do not dim the sun as they pass; `cloudy` dims it by a constant 10 %.
- One uniform fog density for all heights: from a hill one does not look down on a sea of fog.
- The violet of late dusk is stronger than in most real evenings; it is intended.
- `setTime` keeps the weather; it does not look up what the plan says until the hold ends (the next frames).

## Tests

`tests/unit/environment.{astro,weather,light}.test.mjs`; `node tests/e2e/run.mjs environment`: `day` (24 h time-lapse, events,
save, tiers, cost), `shadow` (acne and gaps at five hours), `steady` (no shimmer: a walk, and turns of ¼, 1, 2, 3 and 5 pixels
with the pictures laid over each other), `night` (brightness of asphalt with and without a moon), `look` (26 pictures in
`tests/out/environment/`; the bay of Cascais only when `data/` exists).

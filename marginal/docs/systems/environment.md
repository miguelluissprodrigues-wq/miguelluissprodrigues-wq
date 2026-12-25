# environment — clock, sun and moon, sky, clouds, weather, light values

`src/env/index.js`; helpers `astro.js` (sun, moon, stars), `clock.js`, `atmosphere.js` (sky tables),
`light.js` (every value of `ctx.env` by hour and weather), `weather.js`, `noise.js` (cloud picture), `clouds.js` (painted
cumulus), `stars.js`, `dome.js` (shaders), `shadows.js`. The light and shadow code of core belongs to it, too:
`src/core/gfx/lights.js`, `shadows.js` (cascades), `lightchunks.js` (changes to three's lit shaders), `haze.js` (air),
`envcube.js` (captured sky). Runs alone or with anything: `?sys=environment`, usually
`?sys=physics,debugworld,environment&time=18.5&weather=cloudy`.

It writes `ctx.env`, `ctx.time.clock` and `ctx.time.day`, sets `scene.background = null`, configures
the cascades of the key light (`gfx.setShadow`), and creates no lights. It fills three shared values of core: `hazeUniform`,
`cloudUniforms`, `cloudPicture`.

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

Clear weather, medium and above, camera looking north, 1 to 7 o'clock on day 2, the rest on day 1. Colours are linear RGB. At
and after 22:00 `key` is the moon.

| clock | sun azimuth / elevation ° | `sunColor` | `sunIntensity` | `moonIntensity` | `skyColor` | `ambientColor` | `ambientIntensity` | `fogColor` | `night` | `dusk` | `exposure` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 01:00 | 350 / -27.2 | 1.00 0.19 0.10 | 0.00 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.49 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 |
| 04:00 | 34 / -19.7 | 1.00 0.19 0.10 | 0.00 | 0.18 | 0.009 0.012 0.021 | 0.002 0.002 0.003 | 15.31 | 0.008 0.013 0.029 | 1.00 | 0.00 | 2.00 |
| 05:30 | 51 / -7.7 | 1.00 0.19 0.10 | 0.00 | 0.00 | 0.028 0.022 0.034 | 0.006 0.004 0.006 | 9.45 | 0.11 0.050 0.053 | 0.93 | 0.24 | 1.65 |
| 06:00 | 56 / -2.8 | 1.00 0.19 0.10 | 0.00 | 0.00 | 0.11 0.085 0.095 | 0.025 0.017 0.016 | 3.09 | 0.22 0.10 0.078 | 0.13 | 1.00 | 1.19 |
| 06:30 | 61 / 2.3 | 1.00 0.33 0.12 | 0.97 | 0.00 | 0.19 0.18 0.18 | 0.045 0.038 0.032 | 2.62 | 0.32 0.24 0.14 | 0.00 | 1.00 | 0.97 |
| 07:00 | 66 / 7.3 | 1.00 0.56 0.25 | 2.13 | 0.00 | 0.23 0.25 0.27 | 0.062 0.058 0.050 | 1.99 | 0.32 0.35 0.29 | 0.00 | 0.65 | 0.89 |
| 08:00 | 74 / 18.3 | 1.00 0.74 0.47 | 3.29 | 0.00 | 0.28 0.33 0.40 | 0.13 0.12 0.10 | 1.29 | 0.35 0.47 0.53 | 0.00 | 0.00 | 0.84 |
| 10:00 | 92 / 41.4 | 1.00 0.88 0.71 | 4.05 | 0.00 | 0.34 0.41 0.53 | 0.28 0.26 0.22 | 0.87 | 0.38 0.58 0.78 | 0.00 | 0.00 | 0.81 |
| 13:00 | 148 / 72.6 | 1.00 0.93 0.82 | 4.24 | 0.00 | 0.37 0.45 0.59 | 0.42 0.39 0.33 | 0.77 | 0.38 0.60 0.87 | 0.00 | 0.00 | 0.79 |
| 16:00 | 253 / 56.5 | 1.00 0.90 0.77 | 4.17 | 0.00 | 0.37 0.44 0.57 | 0.37 0.34 0.29 | 0.77 | 0.39 0.61 0.85 | 0.00 | 0.00 | 0.80 |
| 17:00 | 265 / 45.1 | 1.00 0.84 0.64 | 4.12 | 0.00 | 0.35 0.42 0.53 | 0.30 0.27 0.23 | 0.83 | 0.40 0.59 0.76 | 0.00 | 0.00 | 0.81 |
| 18:30 | 279 / 27.6 | 1.00 0.64 0.33 | 3.76 | 0.00 | 0.33 0.37 0.42 | 0.19 0.16 0.12 | 1.03 | 0.43 0.51 0.50 | 0.00 | 0.00 | 0.82 |
| 19:00 | 283 / 21.8 | 1.00 0.62 0.30 | 3.47 | 0.00 | 0.31 0.34 0.39 | 0.15 0.12 0.099 | 1.19 | 0.41 0.48 0.44 | 0.00 | 0.00 | 0.84 |
| 20:00 | 292 / 10.7 | 1.00 0.54 0.23 | 2.61 | 0.00 | 0.26 0.27 0.30 | 0.080 0.071 0.059 | 1.62 | 0.36 0.38 0.31 | 0.00 | 0.21 | 0.87 |
| 20:30 | 296 / 5.4 | 1.00 0.45 0.17 | 1.82 | 0.00 | 0.22 0.22 0.23 | 0.054 0.049 0.042 | 2.28 | 0.33 0.30 0.21 | 0.00 | 0.87 | 0.90 |
| 21:00 | 301 / 0.6 | 1.00 0.22 0.10 | 0.36 | 0.00 | 0.18 0.16 0.16 | 0.042 0.033 0.027 | 2.78 | 0.33 0.19 0.11 | 0.00 | 1.00 | 1.01 |
| 21:30 | 305 / -4.8 | 1.00 0.19 0.10 | 0.00 | 0.03 | 0.069 0.051 0.065 | 0.015 0.010 0.011 | 3.96 | 0.18 0.078 0.073 | 0.46 | 0.84 | 1.38 |
| 22:00 | 310 / -9.4 | 1.00 0.19 0.10 | 0.00 | 0.41 | 0.026 0.021 0.030 | 0.006 0.004 0.005 | 7.01 | 0.11 0.053 0.050 | 1.00 | 0.02 | 1.80 |
| 23:00 | 322 / -17.5 | 1.00 0.19 0.10 | 0.00 | 0.41 | 0.010 0.014 0.024 | 0.002 0.003 0.004 | 10.47 | 0.009 0.015 0.035 | 1.00 | 0.00 | 2.00 |
| 01:00, day 18 (new moon) | 350 / -27.2 | 1.00 0.19 0.10 | 0.00 | 0.00 | 0.006 0.008 0.015 | 0.001 0.002 0.003 | 24.25 | 0.005 0.009 0.021 | 1.00 | 0.00 | 2.00 |

`moonColor` is always 0.60 0.74 1.00; `fogDensity` 0.00010 in clear weather. On Low `ambientIntensity` is higher (about twice by
day), because there is no `scene.environment`; everything else is the same.

Weathers settled at 13:00:

| kind | `cloud` | `fog` | `rain` | `key.intensity` | `skyColor` | `ambientIntensity` | `fogColor` | `fogDensity` | `exposure` |
|---|---|---|---|---|---|---|---|---|---|
| clear | 0.08 | 0 | 0 | 4.24 | 0.37 0.45 0.59 | 0.77 | 0.38 0.60 0.87 | 0.00010 | 0.79 |
| cloudy | 0.5 | 0 | 0 | 4.24 | 0.43 0.50 0.65 | 0.77 | 0.45 0.67 0.94 | 0.00012 | 0.79 |
| overcast | 0.95 | 0 | 0 | 0.30 | 0.40 0.41 0.43 | 1.85 | 0.33 0.35 0.37 | 0.00022 | 1.04 |
| fog | 0.4 | 1 | 0 | 0.93 | 0.41 0.42 0.46 | 1.85 | 0.46 0.51 0.57 | 0.00420 | 0.95 |
| rain | 1 | 0.12 | 0.8 | 0.08 | 0.27 0.28 0.28 | 1.85 | 0.23 0.23 0.24 | 0.00070 | 1.14 |

**Sun against shade.** A white level surface at 13:00 gets 5.7 times as much light in the sun as in the shade (3.5
before December's calibration). The light of the sky on the ground (`SKY_LIGHT`) is 1.0 of the drawn sky at noon and 1.65 at sunset;
under a closed lid 1.55. Shade in narrow streets is still as bright as on a roof: that is for the sky-occlusion pass.

How to read them:

- **`night`** depends only on the sun (0 above −1°, 1 below −9°): about 21:09 to 21:57 and back from 5:21 to
  6:09. Weather does not change it. **`dusk`** is 1 around sunrise *and* sunset.
- **`key`** goes through zero twice a day. Between about 21:09 and 21:24 there is no directional light, and none after moonset. The night floor (below) stands in. Its
  direction is never lower than 2.6° above the horizon and **moves in steps of 0.024° to 0.2°**: a light that
  turns every frame makes all shadow edges crawl. `sunDir` and `moonDir` move smoothly; use those for the
  sky and for glitter.
- **`fogColor` follows the camera**: 55 % of it is the horizon straight ahead (warm towards the sunset,
  mauve away from it). Read it from `ctx.gfx.uniforms` at draw time and do not cache it.
- **`fogColor` holds no light of the sun**: haze that glows towards the sun is added by the pixel (`gfxHazeSun`, below).
- **`skyColor`** is the light of the sky, partly greyed, for the hemisphere light. Its share of all light of the sky is what
  `scene.environment` does not give: 0.39 at noon. Only `ambientIntensity` knows; do not use `skyColor` alone.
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
- **Cumulus** is painted on every tier into a panorama of the upper half sky (`clouds.js`): solid noise 48³ cuts lumps and crumbs
  out of heaps whose ground plan is the cover picture, base 950 m, up to 780 m deep, four steps towards the sun for every sample. A texel holds
  the share of sunlight, of skylight, the opacity and the height of what is seen (the first two and the last times the opacity), not colours, so the light of the hour applies at once. It is painted
  again in 64 or 128 vertical strips, one a frame, when wind and camera have moved it 60 m, the sun has turned 1.1° or the cover has changed; in one frame only after a jump of clock or weather, or of the camera by 500 m.
  The first clouds of a day show when their first picture is complete, one to two seconds after the change begins. Between
  paintings the dome slides it with wind and camera, each cloud at its own height (on Low all at one). No cloud, no work.
  The ground plan is bent by the solid noise at every height and read without its finest lumps: straight up from it they stood as grooves in the flanks.
- **Crumbs of the clouds**: a texel of the panorama is about three pixels of the phone held level, four of the phone held upright. The dome reads the solid noise again at the place in the air
  that a pixel shows (`CRUMBS`: repeats every 260 m, smallest lumps 16 m) and lets it cut the edge and give the sunlit flanks relief; it fades where a pixel covers 3 to 14 m.
  How much it sharpens depends on how many pixels a texel has: nothing up to 1.95 (High in a picture 720 high), all of it from 3.35 (the phone held upright); a phone held level (2.7) gets about half.
  Only on High and Ultra. No noise is fixed to the screen on any tier.
- Cirrus, the overcast lid and the fog bank are flat layers read from the cover picture, at a mip level chosen by pixel size.
- About 60 of the stars are real (Plough, Scorpius, Summer Triangle, Pole Star).
- **Capture:** `gfx.captureEnvironment` when the sun has moved 2°, the light of the sky changed by 5 %, the camera has moved 400 m, clouds in the sky have
  drifted 400 m, or time, weather or tier were set; at most once per `captureEvery` frames. It is spread over 22 frames (six faces, then the levels of roughness, levels 1 and 3 face by face), but done at once after a jump of the clock or the
  weather. A change between Medium, High and Ultra captures nothing. The filter takes 48 samples a texel, not three's 256, and reads coarser levels for it. The captured sky has clouds and glow, no discs (the key
  light makes the highlight), a skyline in 32 directions from the height of the land plus 4 to 9 m of trees and roofs, and lit ground below. Its haze is the mean of the horizon, not `fogColor`, so it does not
  depend on where the camera looks.
- Above Low the cube has 256 px a face, and `uEnvMap` **is** `scene.environment`: level 0 sharp, levels 1 to 5 prefiltered for rising roughness
  (`level = 5 · r · (2 − r)`), level 5 the diffuse mean. On Low it is a plain cube of 64 px with box-filtered levels.

## Air (`src/core/gfx/haze.js`)

`through = exp(−loss · d · thin − k² d²)` for each of red, green and blue; `thin` is the mean density along the ray in air that thins with height
(1/e in 380 m, sea fog in 72 m). Sea-level loss in clear weather 0.00012, 0.00016, 0.00023 a metre; fog takes 0.005 of every colour. The light of the haze is `fogColor` plus a lobe
towards the sun. From above about 200 m one looks down on sea fog from under a blue sky (`lookFrom`): sun, sky and exposure of `ctx.env`
follow the height of the camera then, `env.weather.fog` does not.

- three's own materials with `fog: true` have it by themselves. A `ShaderMaterial` that contains `gfx.glsl.fogPars` gets the values without naming them.
- `gfx.glsl.fog`: as before, a statement on `vec3 color` and `vec3 worldPos`. For light that only fades (lamps, sprites): `color *= gfxAir(worldPos - uCamPos, uCamPos.y)` with `fogPars` or `gfx.glsl.haze`.
- In JavaScript: `airAlong(hazeUniform.value, dx, dy, dz, eyeY)` → `[r, g, b]`.
- `gfxThin(rise, eyeY)` is the density part of `gfxAir`; three's materials have it worked out at the vertices (`vFogView.w`) and pay `gfxThrough(distance, thin)` in the pixel.
- `uFogDensity` stays what it was, for old formulas; `exp(−(uFogDensity · d)²)` is **not** what the ground does any more.

## Lit materials (`src/core/gfx/lightchunks.js`)

Patches of three's `ShaderChunk`, applied before the first program; a changed three makes them throw at boot.

- **Mirror image at full strength.** `scene.environmentIntensity` is 1; matt surfaces take `IBL_DIFFUSE` = 0.4 of the captured sky. Two-sided materials without clearcoat (leaves, grass, awnings) mirror 0.4.
- **Matt surfaces** (roughness over `MATT` = 0.8) take their mirror image from the light of the sky they have read already: one read less.
- **Lights that do not reach a pixel are skipped**: lamps of the pool that are out after one comparison, the sun in full shadow, and the sun with its shadow map where the surface looks away from it.
  Two-sided materials and flora's are lit from behind and always read; a one-sided material whose own `RE_Direct` lights its back would need the same exception (`lightchunks.js`).
- **Cloud shade** on the sun's light, on everything lit that is drawn with shadows (medium and above), read at the *vertices* from `cloudPicture`: no fragment texture unit. For own shaders:
  `CLOUD_SHADE_GLSL` with `cloudUniforms` gives `float gfxCloudShade(vec3 worldPos)`.
- **Hook for sky occlusion and bounce**: assign `ShaderChunk.gfx_surround_pars_fragment` (uniforms, functions) and `ShaderChunk.gfx_surround_fragment` (statements that set `gfxSkyOpen`, `gfxMirrorOpen`, `gfxBounce`)
  in `patchLightChunks`, i.e. fill the two strings of `SURROUND`; give uniforms to all materials with `shareUniform(name, { value })` from `haze.js` (arrays as `Float32Array`, textures as one lasting object). It runs at the end of
  `lights_fragment_maps`, before the light meets the material; vehicles replace their mirror image after it. World position there: `( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix`. A lamp field adds its light to `gfxBounce`.

## Shadows (`src/core/gfx/shadows.js`)

- Cascades side by side in one 16-bit depth map; `gfx.setShadow({ mapSize, splits, every })`. The shader takes the finest cascade that *holds the point* and blends over its border.
- The near cascade is drawn in every frame, the others in turns with their matrix held; all are drawn when the light steps, and one at once when the view leaves it. A thing that moves 18 to 65 m away has its shadow one frame late.
- In a pause nothing moves: while the view stands, too, no cascade is drawn, but for one drawing in thirty for what is still being built. In play the near cascade cannot be left out: the player, whose idle figure breathes, always throws a shadow into it, and the batches of cars and
  people are written anew in every frame, so that "no caster moved" is never true.
- The size of a cascade follows the view in steps, because the cameras open with speed: too small, it grows 7 % beyond what is needed, and it shrinks (to 3 % above) only when
  16 % too large. A swing of the field of view by ±8° twice in ten seconds gives 12 sizes of texel and no cascade off its turn. So a texel is up to 16 % larger than the table below while driving.
- The start-up probe (`probe.js`, `compare`) draws and compares the same formats: 16-bit depth beside one byte of colour.
- Filter: a 3 × 3 tent from four comparisons, no noise; `soft` cascades have it, the others a single comparison with the hardware's own filtering. On Medium the filter has two comparisons on a diagonal, 0.8 texel apart (`gfxFairShadow`): an edge near the camera is as wide, with a little more of the texels' grid in it. In the band before a border two cascades are read, with the filter only when both have it, else once each: so the border costs Medium nothing. Offset along the normal in texels of
  the cascade, depth bias 5 cm. A pixel reads one cascade, two in the last tenth before a border, never three.
- A device with textures under 3072 px gets smaller cascades.

## Tier knobs

| | low | medium | high | ultra |
|---|---|---|---|---|
| `detail`: finer layers of the sky | 0 | 1 | 2 | 2 |
| `clouds`: size, strides, frames to paint | 1024 × 256, 20, 64 | 1024 × 256, 28, 64 | 2048 × 512, 36, 128 | 2048 × 512, 48, 128 |
| `cloudShade` | – | 0.72 | 0.72 | 0.72 |
| captured sky | 64 px | 256 px | 256 px | 256 px |
| `captureEvery` (frames) | 60 | 60 | 60 | 60 |
| `dither` | 0.006 | 0.004 | 0.004 | 0.004 |
| `shadow`: cascade size, ends (m) | none | 1024: 35, 160 | 1024: 18, 65, 260 | 1536: 22, 80, 320 |
| … drawn every … frames | – | 1, 2 | 1, 2, 4 | 1, 2, 2 |
| … `soft`: read with the filter | – | the first, two comparisons | all, four | all, four |
| … texel, phone's wide view (cm) | – | 10, 48 | 5.2, 20, 79 | 4.2, 16, 64 |

`shadowMapSize` and `shadowDistance` in `src/core/config.js` name the same size and the last end: casters are gathered by them.

### What a pixel pays

Texture reads, each shadow comparison counted; before = the build of 24 December.

| share of the light in every lit material | before, medium to ultra | ultra, high | medium | low |
|---|---|---|---|---|
| shadow map, one cascade | 9 | 4 | 2 to 35 m, then 1 | 0 |
| shadow map, in the band before a border | 18, up to 27 | 8 | 2 | 0 |
| surface looks away from the sun | 9 to 27 | 0 | 0 | 0 |
| three's lobe table | 1 | 1 | 0: a formula | 0 |
| light of the sky | 1 | 1 | 1 | 0 |
| mirror image (with a clearcoat one more) | 1 | 1, matt 0 | 1, matt 0 | 0 |
| **matt, outside the band** | 12 | 6 | 3, then 2 | 0 |
| **with a mirror image, outside the band** | 12 | 7 | 4, then 3 | 0 |
| **worst: with a mirror image, in the band** | 30 | 11 | 4 (5 with a clearcoat) | 0 |
| vertex shader: cloud shade | 1 | 1 | 1 | 0 |

What people and vehicles pay in all, their own pictures included (`characters.md`, `vehiclevisual.md`), and what part of High that is. The first 18 m, where they fill the screen, lie outside the band.

| | High, outside / in the band | Medium, outside / in | share, outside / in |
|---|---|---|---|
| people, matt cloth and skin | 8 / 12 | 4 / 4 | 50 % / 33 % |
| people, with a mirror image | 9 / 13 | 5 / 5 | 56 % / 38 % |
| vehicles, solid paint, glass, chrome | 5 / 9 | 3 / 3 | 60 % / 33 % |
| vehicles, metallic paint | 6 / 10 | 3 / 3 | 50 % / 30 % |
| vehicles, number plate and lettering | 6 / 10 | 4 / 4 | 67 % / 40 % |

So the 60 % asked for is met everywhere but on plates and lettering, a few hundred pixels. Until the evening of 25 December Medium read four comparisons in the first cascade, too, and met it in the band only (people 78 %, solid paint 100 % outside).

| the sky | before, medium to ultra | before, low | ultra, high | medium | low |
|---|---|---|---|---|---|
| air and haze tables | 2 | 2 | 2 | 2 | 2 |
| moon's disc | 1 | 1 | 1 | 1 | 1 |
| cirrus | 2 | 2 | 2 | 1 | 1 |
| cumulus | 7 | up to 55 | 4 | 2 | 1 |
| overcast lid | 2 | 2 | 2 | 1 | 1 |
| fog bank | 2 | 2 | 2 | 1 | 1 |
| **worst** (no weather has them all) | 16 | 64 | 13 | 8 | 7 |

Drawing the sky covers a pixel once, after all solid things, and the stars a few thousand pixels more. Nothing here discards or is tested by alpha.

Work that is not paid by the screen's pixels:

| | before | now |
|---|---|---|
| texels of the shadow atlas on High / Medium | 7.1 M / 4.7 M | 3.1 M / 2.1 M |
| largest step of a capture of the sky | 25 M reads, every 8 s | 1.2 M reads, every 16 s |
| painting clouds on High, a frame | 7.7 M reads, at worst 9.8 M | 1.5 M, at worst 2.0 M |
| first clouds of a day, or a change of tier under clouds | all strips in one frame | one strip a frame |

### What can be shed, and what it buys

| knob | cheaper setting | saves |
|---|---|---|
| `shadow.soft` | 3 → 1 | 3 reads beyond the first cascade (6 in the band); free to change in play (a uniform) |
| `shadow.splits` | 3 → 2 cascades | 1.0 M texels of map, the third cascade's calls (up to a dozen) and triangles every fourth frame |
| `shadow.mapSize` | 1024 → 768 | 44 % of the texels; makes the atlas anew |
| `detail` | 2 → 1 → 0 | 5, then 1 reads in the sky; a uniform |
| `clouds` | the row of Medium | 4 MB → at worst 0.9 M instead of 2.0 M reads a frame while clouds are painted, 6 MB |
| `captureEvery` | 60 → 240 | captures while driving or at sunset; about 9 M reads each |
| `cloudShade` | 0 | nothing in the pixel; 1 read a vertex |

## Cost

Measured in the integrated picture (`environment.light.mjs`, 1280 × 720). GPU times are not measured: there is only software rendering here.

| tracked memory, MB | low | medium | high | ultra |
|---|---|---|---|---|
| shadow map (16-bit depth and one byte of colour) | – | 6.0 | 9.0 | 20.3 |
| captured sky (two prefiltered cubes and the painted one) | 0.25 | 12.0 | 12.0 | 12.0 |
| cumulus panorama and solid noise | 2.1 | 2.1 | 8.1 | 8.1 |
| cloud picture | 0.33 | 0.33 | 0.33 | 0.33 |
| all | 2.7 | 20.4 | 29.4 | 40.7 |
| on 24 December | 0.6 | 27.9 | 40.7 | 56.4 |
| on 23 December, before the light pass | 0.5 | 10.5 | 40.5 | 40.5 |

The ultra column is worked out from the sizes; the other three are read from the running game. The shadow map of 23 December was tracked at 5 bytes a texel.

- Draw calls: one for the sky, one more for the stars, one for a strip of clouds while they are painted, one or a few in a frame of a capture. No full-screen pass beside the sky.
- Shadow pass on High at the four places: 13 to 41 calls, 86,000 to 300,000 triangles in a frame in which the near cascade and a far one are due.
- Texture units: shadow map and captured sky take one each of a lit material. The most in one program is 9 (`terrain.lod0`) of 16, the shadow map and the sky among them.
- Counts at the same places and hours before and after this round of saving, 1280 × 720, main + shadow + post: High, station 18:30, 70 + 32 + 22 calls, 1.26 M + 0.14 M triangles; Medium 64 + 14 + 22,
  0.71 M + 0.09 M; Low 42, 0.17 M (the 22 of post are 5 on Medium and 7 on High since 25 December, `post.md`). They did not change: what was saved is reads, texels of the map and memory (High −11 MB, Medium −7.5 MB, Low +2.1 MB for its painted clouds).
- What was given up: a little softness of the filter's own (5 × 5 to 3 × 3 texels, which are larger now, so that edges are as soft on the ground as before but their finest detail is coarser); shadows beyond 35 m on Medium
  have harder edges; crumbs of the clouds on Medium; clouds follow the wind and a change of weather one to two seconds later.

## Known limits

- While the cover of the clouds changes (over a minute), their edges move on in steps of one to two seconds, a picture at a time.
  Each new picture is a small step while driving, too: 0.4 of 255 on average over the sky against 0.1 between ordinary frames, up to 78 in single pixels of the edges.
- The cascades share one texture, so a phone's GPU, which draws in tiles, has to load and store the held ones, too, whenever one is drawn. A layer for each would spare that; three's sun light cannot draw into layers.
- Medium pays 4 reads for light on what mirrors where High pays 7 (57 %; 11 in the band), 3 against 6 on matt ground (50 %), 2 against 6 beyond 35 m; in the sky 8 against 13. The formula for the mirror image (`gfxDfg` in `lightchunks.js`, `uGfxPlain`) is a pair of polynomials fitted to three's table: on what is no metal the mirror image is off by 0.006 of what it shows on average, 0.023 at most; a change between Medium and High takes effect at once, without a new program. With its smaller picture a frame of Medium comes to about half of one of High.
- Two evaluations of the light run per frame (`update`, `preRender`), about 3 µs each. They create no objects; the JavaScript engine still
  boxes some numbers (about 250 bytes each).
- `stats().ms.environment` is a running mean: for some frames after `setTime` or `setWeather` it shows the capture.
- The sea is drawn by its own shader and has no cloud shade until it calls `gfxCloudShade` (under a broken sky it lies sunlit beside a shaded town); Low has none at all.
- Lamps and light pools of `streets`, the lights of `landmarks` and the occlusion pass still fade with `uFogDensity`, not with `gfxAir`.
- Rails of balconies throw no shadow: `buildings.near.bars` does not cast. On Low there are no shadows, and people, unlike cars and trees, have no contact shadow either.
- Cloud shade is worked out at vertices: on the far terrain its edge is as coarse as the mesh. The drawn clouds are eaten into by solid noise, their shade is not.
- `ctx.env.sunIntensity` does not know whether a cloud stands before the sun.
- The top of the sea fog is a density, not a surface: no waves, no edge.
- The opacity and light of the clouds have the panorama's 0.18° a texel; what is finer is noise laid over it, not modelled. Thin wisps under a tenth opaque are cut away on the phone. When the camera turns at the phone's resolution, single pixels of the edges (about 1 in 100,000) change by up to 37 of 255 more than the turn explains; at 1280 × 720 it is 8.
- The skyline of the capture is one ring for the whole neighbourhood; streets are not in it.
- The violet of late dusk is stronger than in most real evenings; it is intended.
- `setTime` keeps the weather; it does not look up what the plan says until the hold ends (the next frames).

## Tests

`tests/unit/environment.{astro,weather,light,shadow}.test.mjs`; `node tests/e2e/run.mjs environment`: `day` (24 h time-lapse, events,
save, tiers, cost), `shadow` (acne and gaps at five hours), `steady` (no shimmer: a walk, and turns of ¼, 1, 2, 3 and 5 pixels
with the pictures laid over each other), `night` (brightness of asphalt with and without a moon), `look` (26 pictures in
`tests/out/environment/`; the bay of Cascais only when `data/` exists), `light` (sun against shade, passing clouds, pictures of four places at four hours, draw calls, memory, texture units; `[tier]` runs one tier).

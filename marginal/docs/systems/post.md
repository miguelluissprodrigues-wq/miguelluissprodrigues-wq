# post — from the rendered scene to the canvas

`src/gfx/post.js` with `ao.js`, `bloom.js`, `grade.js`, `smaa.js`, `output.js`, `params.js`, `tiers.js` beside it.
Medium and above only. **On Low the system creates nothing and draws nothing**; `set` is accepted and has no effect.

## Pass order

Core renders the scene into `ctx.gfx.sceneRT` and calls the function installed with `ctx.gfx.setRenderPipeline`.

| # | pass | class | draw calls | size |
|---|---|---|---|---|
| 1 | copy of the scene | `TexturePass` (stock) | 1 | full |
| 2 | ambient occlusion | `AmbientOcclusionPass extends GTAOPass` | 3: occlusion, denoise, apply | half, half, full |
| 3 | glow | `GlowPass extends UnrealBloomPass` | 13 | `bloomSize()` and five halvings |
| 4 | grading | `GradePass extends ShaderPass` | 1; 3 while `blur` > 0 | full; blur at a quarter |
| 5 | antialiasing | `AntialiasPass extends SMAAPass` | 3 | full |
| 6 | tone mapping, sRGB, fade, dither | `FinalPass extends OutputPass` | 1 | canvas |

22 calls, 24 with blur (budget 25). Passes 1 to 5 work in linear light; tone mapping happens once, in 6.

## API: `ctx.systems.post` (null-check it)

```js
const post = ctx.systems.post;
post?.set({ saturation: 0.4, exposure: 0.55, blur: 0.6 }, { layer: 'ui', duration: 0.25 });   // pause menu
post?.reset({ layer: 'ui' });
post?.set({ saturation: 0 }, { layer: 'combat', duration: 0.8 });                              // knocked out
post?.set({ fade: { color: '#f3ead6', amount: 1 } }, { layer: 'combat', duration: 0.4 });      // to cream
post?.set({ tint: { color: '#0d5a6b', amount: 0.8 }, exposure: 0.6, blur: 0.15 }, { layer: 'ocean' }); // under water
```

- **`set(values, { layer = 'default', duration = 0.3 })`** — move the named parameters of one layer to new
  values; the others stay. `duration` in **real seconds** (runs while paused, ignores slow motion); 0 = at once.
  Use your system id as `layer`. Repeating the same target every frame is fine and does not restart the
  transition; asking for it with a duration shorter than the time still left does, from the present value. For a
  value that changes every frame use `duration: 0`. An unknown name (also inside `{ color, amount }`), a value that
  is not a finite number or a colour that cannot be read throws a `TypeError` and changes nothing. Values outside the range are clamped.
- **`reset({ layer = 'default', duration = 0.3 })`** — the layer returns to neutral and disappears. Unknown: ignored.
- `values` — the combined parameters of now (read only). `active` — whether the chain draws.
- `toggle(name, on?) → boolean` — see debug commands.

| parameter | neutral | range | meaning | layers combine by |
|---|---|---|---|---|
| `saturation` | 1 | 0…2 | 0 = greyscale | product |
| `contrast` | 1 | 0.5…1.5 | around middle grey | product |
| `exposure` | 1 | 0…4 | brightness factor in linear light; dims a menu | product |
| `warmth` | 0 | −1…1 | towards orange or blue | sum |
| `vignette` | 0 | 0…1 | darkness of the corners | largest |
| `blur` | 0 | 0…1 | 1 = about 5 % of the picture height | largest |
| `tint` | off | `{ color, amount 0…1 }` (amount 1 when missing), a colour alone (= amount 1), a number alone (amount, colour kept), or null | pulls all hues to one, brightness unchanged | laid over in order |
| `fade` | off | same; default colour black | the finished picture turns into the colour, exactly that sRGB value at 1 | laid over in order |

Colours: a `THREE.Color`, a hex number, or a string `THREE.Color` can read (`'#0d5a6b'`, `'red'`, `'rgb(…)'`). The page's DOM (HUD) is not affected.
**Low has no fade, grey or blur**: whoever needs a fade there draws a DOM element (`if (!post?.active)`).
The layers are not kept over a re-initialisation (a tier change across Low): set them again on `game:ready`.

Events consumed: `gfx:resize`, `quality:change`. Emitted: none. Not serialised.

## For systems that make light

Glow depends on *exposed* brightness: scene value × `ctx.env.exposure`, largest channel.

- It starts at 2.4 by day and 1.1 at full `env.night`, softly from 70 % of that. Sunlit white walls reach about
  1.2, so daylight scenes have none. Nothing counts as more than 10.
- The sun is the exception: by day (`env.night` below 0.25) what is brighter than 4 *and lies on depth nobody wrote*,
  that is in the sky dome, counts up to 21 times as much. A sprite with `depthWrite: false` seen against the daytime
  sky falls under this too: keep it below 4.
- Lamps, signals, headlamps: linear emissive of 3 to 8 at night. Lit windows: 0.5 to 1 without glow, 1.5 with a
  little. Signals that should glow at noon: 5 or more.
- Occlusion fades out between exposed brightness 1 and 3, so light sources are not darkened.
- Anything that writes depth takes part in occlusion, glass and water included. Glows and sprites: `depthWrite: false`.

## What was changed in the stock passes, and why

three 0.187.0, read from the installed source. Stock `GTAOPass` does know `USE_REVERSED_DEPTH_BUFFER`, and core's
projection matrix is already the reversed one, so its positions are right; its other properties are not:

**GTAOPass** (own shaders; the class keeps the structure and `setGBuffer(depthTexture)`)
- At half resolution it read depth from a texel corner and placed it at the pixel centre, which shades flat
  ground at low angles. Every position here is that of the centre of the texel read. Distance comes from
  `1/distance`, which is linear in either kind of depth buffer; the one difference is behind the `#ifdef`.
- Occluders were cut off by a depth limit. Now their weight falls with true distance: no haloes round near objects.
- `polygonOffset (-2, -2)` decals shaded the road beside them. Occluders lower than that offset are ignored; kerbs
  therefore lose their occlusion beyond some 30 m.
- One slice sees up to π/2, only the mean is a visibility. Clamping happens after the denoiser, not before, or
  ground in front of walls stays too bright.
- Denoiser: the noise is a 5 × 5 pattern of all 25 pairs of direction and offset, and a 5 × 5 mean that follows the
  depth plane removes it. No noise texture, nothing random per frame. Enlarging is weighted by depth.
- Tree crowns: leaves point everywhere and change from pixel to pixel, so the occlusion inside a crown was another
  one in every frame of a moving camera. The rays now also count how often the depth turns round: once or twice over
  buildings, ground and kerbs, at almost every step in foliage. Where the share of turns passes 0.12 to 0.35 the
  occlusion gives way to an even shade (1 − 0.3 × share), which is steady. No extra texture reads. Panning by whole
  pixels over an olive at the spawn (high, 1280 × 720), 2.2 % of its pixels change by more than 12 levels
  from frame to frame, with occlusion and without; before, 22 %. The ground under the trunk keeps its shade.
- Occlusion ends with distance (`fade`) and with fog (`uFogDensity`); sky and far field are untouched.
- Two RG16F targets instead of RGBA16F; copy and blend merged into one call; two forgotten materials disposed.

**UnrealBloomPass** — own bright pass: exposure, soft threshold on the excess only, upper limit, 4 × 4 pixel average,
and a gain for the disc of the sun (`SUN` in `bloom.js`): it covers some 60 pixels, its reflection thousands, and no
one strength suits both. The wide glare in the sky round the sun is painted by `environment`; this adds the inner glow.
The glow image has a fixed number of lines, so the glow is equally wide at every resolution and render scale.

**SMAAPass** — stock SMAA expects a finished picture. Edges are now found in an estimate of the display value and
pixels are mixed with highlights compressed; the stock `pow(2.2)` is gone. Targets are RG8 and RGBA8. `init` waits
for the two lookup pictures, so no frame uses empty ones. Every patch, also the one of OutputPass, throws if three's
text ever changes (unit-tested). SMAA stays on with ultra's 4× MSAA: MSAA is resolved before tone mapping and does not touch shadow
edges or bright silhouettes; the gain is small but visible.

**All passes** — scene values past the range of half floats are clamped on entry and after grading; infinity would
come out of SMAA and tone mapping as black.

**OutputPass** — stock text plus the fade and ±½ step of noise against bands in the sky.

**EffectComposer** — `setPixelRatio(1)`: it would multiply the given pixel sizes by the ratio again.

## Look

`LOOK` in `grade.js`: saturation 1.06, contrast 1.05 around 0.18, highlights slightly warm, deep shade slightly
cool, strong blues leaned to cyan (ACES turns them violet). Middle grey is a fixed point: a lit grey card has the
same value with the system on and off (131/129/124 both, `post.check`).

## Tier knobs (`TIERS` in `src/gfx/tiers.js`)

| | medium | high | ultra |
|---|---|---|---|
| occlusion directions × steps (× 2 reads) | 2 × 4 | 3 × 6 | 4 × 8 |
| occlusion fades out over (m) | 90–220 | 120–300 | 150–400 |
| glow lines (never under a quarter of the picture) | 216 | 270 | 270 |
| SMAA threshold, search steps | 0.1, 8 | 0.075, 16 | 0.075, 16 |

Equal on all three: occlusion radius 1.8 m + 1.4 cm per metre of distance up to 4 m, power 1.5; glow strength 0.035
by day, 0.08 at night.

Memory (tracked as `post.composer`, `.ao`, `.bloom`, `.smaa`, `.blur`): at 1920 × 1080 about 32 + 4 + 4 + 12 = 51 MB,
2 MB more while a blur is or was shown since the last resize; core's scene target adds 24 MB.

## Debug commands

| command | effect |
|---|---|
| `post.toggle(name, on?)` | `ao`, `bloom`, `grade`, `smaa`, `dither`, or `all` (off = core's plain output). Unknown names throw; false on Low. With `grade` off the parameters other than `fade` have no effect |
| `post.show('ao')`, `post.show()` | the occlusion alone; back to the picture |
| `post.set(values, options)`, `post.reset(options)` | the API |
| `post.info()` | `{ active, layers, size, passes, …parameters }` |

Tests: `post.params.test.mjs`; `post.check.mjs` (measured on pixels: every pass, a pan across leaves, resize, tiers, the real sky
at three hours, both kinds of depth, the sandbox); `post.look.mjs` (pictures, `POST_LOOK=day|night|bird`, `POST_TIER=…`).

## Known limits

- Occlusion multiplies the whole colour, sunlight included; there is no separate ambient image.
- Foliage, railings and other things finer than the occlusion radius get an even shade, not occlusion of their own;
  so does what stands right behind or among them (branches, a trunk inside the crown).
- It sees only what is on the screen: ground beside a wall that runs away from the camera gets less than the wall.
- A faint regular ripple can remain at the foot of near walls seen at a flat angle.
- SMAA rounds the corners of small rectangular signs a little.
- `blur` reads the picture before antialiasing. Between 0 and 0.25 it is a mix of sharp and blurred.
- No frame time has been measured on a real GPU.

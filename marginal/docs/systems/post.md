# post — from the rendered scene to the canvas

`src/gfx/post.js` with `ao.js`, `bloom.js`, `smaa.js`, `resolve.js`, `grade.js`, `params.js`, `quad.js`, `tiers.js` beside it.
Medium and above only. **On Low the system creates nothing and draws nothing**; `set` is accepted and has no effect.

## The chain

Core renders the scene into `ctx.gfx.sceneRT` and calls the function installed with `ctx.gfx.setRenderPipeline`.

| # | draw | draws | size | tiers |
|---|---|---|---|---|
| 1 | ambient occlusion (`Occlusion`): rays, then the mean of 5 × 5 | 2 | half | M H U |
| 2 | glow (`Glow`): what is bright, then five of its mip levels added up | 2 | `bloomSize()`, 256 lines | M H U |
| 3 | edges (`EdgeFinder`): the first two passes of SMAA | 2 | full, 2 and 4 bytes a pixel | H U |
| – | blur (`Blur`), only while `blur` > 0 | 2 | a quarter | M H U |
| 4 | **resolve** (`Resolve`): edges mixed, sharpness, occlusion, glow, blur, grading, tone mapping, sRGB, fade, dither | 1 | canvas | M H U |

**5 draws on Medium, 7 on High and Ultra**, 2 more while a menu blurs; until 25 December it was 22 on all three. On Medium one draw covers the screen, on High three, where there
were seven. No picture of the scene is stored between the scene and the canvas: the two half-float buffers of three's `EffectComposer` are gone (16 bytes a pixel, 37 MB at 2.3 megapixels), and so is the composer.

- **Every program of every tier above Low is made behind the loading screen** (`build` in `post.js`: compiled all at once with `compileAsync`, then drawn once each). A switched part is a uniform (`parts`), a changed tier another
  material that exists already. So no pass rests during a change of tier, and no knob of `post.*` costs a frame.
- **Low has no chain and gets none.** A resolve there would need a target of its own with four samples to keep the canvas' smooth edges, 0.9 megapixels in and out of the phone's memory for a vignette: dearer than what it brings. Tone mapping is part of its materials.
- **Sharpness.** While the render scale is under 1 the browser enlarges the canvas to the screen, as it does with every canvas here, whose pixels are larger than the phone's. The resolve then sharpens beforehand (`sharpFor(renderScale)`: 0 at 1, all at 0.75): the brightness of a pixel is moved
  away from the mean of its four neighbours, never beyond the darkest and brightest of them, so there is no ringing. Five reads where it acts, no draw, no larger buffer. A pass of our own that enlarges would cost one more draw over all pixels of the full size, which is what the pace keeper wants to save.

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

**GTAOPass** (own shaders and an own class, `Occlusion`; what differs from the stock ones)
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
- Two RG16F targets instead of RGBA16F. Laying it over the picture is a function of the resolve (`occlusionAt`).

**UnrealBloomPass** is replaced by `Glow`. The bright pass: exposure, soft threshold on the excess only, upper limit, 4 × 4 pixel average,
and a gain for the disc of the sun (`SUN` in `bloom.js`): it covers some 60 pixels, its reflection thousands, and no
one strength suits both. The wide glare in the sky round the sun is painted by `environment`; this adds the inner glow.
Then, instead of ten blurs and a sum, one draw reads the mip levels 1, 2, 3, 5, 6 and 7 of that picture, each with a cubic B-spline (four linear reads), so that the squares of the levels do not show. Widths and shares are those of
the stock pass; the widest is narrower (the picture has no wider level). The glow image has a fixed number of lines, so the glow is equally wide at every resolution and render scale, and sides in steps of 64, so that the levels halve evenly.

**SMAAPass** — stock SMAA expects a finished picture. Edges are now found in an estimate of the display value and
pixels are mixed with highlights compressed; the stock `pow(2.2)` is gone. Targets are RG8 and RGBA8, and exist on High and Ultra only. `ready` waits
for the two lookup pictures, so no frame uses empty ones. The last of its three passes is part of the resolve. Every patch throws if three's
text ever changes (unit-tested). SMAA stays on with ultra's 4× MSAA: MSAA is resolved before tone mapping and does not touch shadow
edges or bright silhouettes; the gain is small but visible.

**Quick edges** (Medium): the resolve finds them itself, after the well-known FXAA: five reads for a pixel without an edge, four more and at most ten along the edge for one with. Long, nearly level steps are smoothed over 8 texels to either side, not 16 to 32 as by SMAA: distant roof lines keep a trace of steps.

**All passes** — scene values past the range of half floats are clamped on entry and after grading; infinity would
come out as black. Edges are found and mixed in the picture before occlusion and glow, which are smooth themselves.

## Look

`LOOK` in `grade.js`: saturation 1.06, contrast 1.05 around 0.18, highlights slightly warm, deep shade slightly
cool, strong blues leaned to cyan (ACES turns them violet). Middle grey is a fixed point: a lit grey card has the
same value with the system on and off (131/129/124 both, `post.check`).

## Tier knobs (`TIERS` in `src/gfx/tiers.js`)

| | medium | high | ultra |
|---|---|---|---|
| occlusion directions × steps (× 2 reads) | 2 × 4 | 3 × 6 | 4 × 8 |
| occlusion fades out over (m) | 90–220 | 120–300 | 150–400 |
| glow lines (about a quarter of the picture at least) | 256 | 256 | 256 |
| edges | quick | SMAA, 0.075, 16 | SMAA, 0.075, 16 |

Equal on all three: occlusion radius 1.8 m + 1.4 cm per metre of distance up to 4 m, power 1.5; glow strength 0.035
by day, 0.08 at night.

### What a pixel pays

Texture reads of a pixel of the canvas, the small pictures counted by their share of it; the picture 2233 × 1030.

| | before, H | now, H | before, M | now, M |
|---|---|---|---|---|
| copy, blend and tone mapping passes | 4 | 1 | 4 | 1 |
| occlusion: rays, a quarter of the pixels | 12 | 12 | 6.5 | 6.5 |
| … mean, a quarter of the pixels | 8 | 8 | 8 | 8 |
| … laid over | 6 | 5 | 6 | 5 |
| glow | 6 | 2 | 4 | 2 |
| edges, a pixel without one / with one | 12 / 30 | 11 / 29 | 12 / 22 | 4 / 18 |
| grading, dither | 1 | 0 | 1 | 0 |
| pixels written, half float / 8 bit | 5 / 3 | 0 / 3 | 5 / 3 | 0 / 1 |

Memory (tracked as `post.ao`, `.bloom`, `.smaa`, `.blur`): at 1920 × 1080 4 + 2.3 + 12 = 18 MB on High, 6.3 MB on Medium (51 before),
2 MB more while a blur is or was shown since the last resize; core's scene target adds 24 MB.

## Debug commands

| command | effect |
|---|---|
| `post.toggle(name, on?)` | `ao`, `bloom`, `grade`, `smaa`, `dither`, or `all` (off = core's plain output). Unknown names throw; false on Low. With `grade` off the parameters other than `fade` have no effect |
| `post.show('ao')`, `post.show()` | the occlusion alone; back to the picture |
| `post.set(values, options)`, `post.reset(options)` | the API |
| `post.info()` | `{ active, layers, size, passes, …parameters }`; `passes`: which parts are on |

Tests: `post.params.test.mjs`; `post.check.mjs` (measured on pixels: every pass, a pan across leaves, resize, tiers, the real sky
at three hours, both kinds of depth, the sandbox); `post.look.mjs` (pictures, `POST_LOOK=day|night|bird`, `POST_TIER=…`).

## Known limits

- Occlusion multiplies the whole colour, sunlight included; there is no separate ambient image.
- Foliage, railings and other things finer than the occlusion radius get an even shade, not occlusion of their own;
  so does what stands right behind or among them (branches, a trunk inside the crown).
- It sees only what is on the screen: ground beside a wall that runs away from the camera gets less than the wall.
- A faint regular ripple can remain at the foot of near walls seen at a flat angle.
- Smoothing rounds the corners of small rectangular signs a little.
- `blur` reads the scene as drawn, without occlusion and glow. Between 0 and 0.25 it is a mix of sharp and blurred.
- No frame time has been measured on a real GPU.

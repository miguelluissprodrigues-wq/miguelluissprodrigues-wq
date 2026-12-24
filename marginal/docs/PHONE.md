# Phones — contract addendum

The game must run on a phone. `docs/DESIGN.md` already targets iOS Safari and Android
Chrome on the Low tier with touch controls (§1.6, §4.5, §4.7, §4.12, Appendix A.7).
This document makes that target binding at every wave, and changes three things:
portrait is playable (no "rotate your phone" card), the heads-up display scales with
the view instead of the window, and a lost graphics context is restored without a
reload. Where this document differs from `DESIGN.md` or `GAME_DESIGN.md`, it wins.

## 1. Target

- iPhone and iPad (iOS 16.4 or later, Safari and in-app web views) and Android
  (Chrome 110 or later); phones from about 2020 on with 4 GB of memory.
- The game is opened as a hosted page: inside the Claude phone app, which may show it
  in portrait only, or in the phone's browser. Both orientations are first-class.
- **The reference phone is an iPhone 15 Pro Max** (A17 Pro, 8 GB,
  430 × 932 CSS px at device pixel ratio 3, 120 Hz, Dynamic Island, home indicator).
  On it the game must look like the High tier on a laptop — the full
  post-processing chain, shadows, environment reflections, the detailed vehicle and
  building materials — at 60 frames a second where it can and never under 30.
- **A phone is not forced to Low.** It starts on `high` when it reports six or more
  logical cores and a device pixel ratio of 3 or more, else on `low`. Auto-tiering
  (§4.7) then moves it down, or up to `ultra`, by measured frame time, and the
  player can choose any tier in the menu.
- **Pixels.** The first skeleton drew about a quarter of the panel's pixels on the
  reference phone, which by itself makes any picture look poor. On a phone the
  pixel-ratio cap of A.3 does not apply: the tier's pixel budget rules, so `high`
  draws about 2.3 megapixels (ratio about 2.4 in landscape) and `ultra` about 2.8.
  `ultra` on a phone uses no multisampling: it relies on the higher resolution and
  the anti-aliasing pass. It also keeps the streaming rings and the shadow distance
  of `high`, for the memory and the triangles.
- **Holding the frame rate.** Smooth first, then pretty. The target is a steady 60 frames a
  second after ten minutes of play (a phone's GPU loses a third or more of its speed once
  warm). When frames are steadily too long the picture is made cheaper by one fixed order: the
  render scale to 0.90 in steps of 0.05; then the knobs of the systems, one level at a time,
  most saving for least visible loss first; then the scale to the floor of the tier; then the
  tier. With automatic tiers the floor is 0.80 on `high` and 0.85 on `ultra`, so that the
  picture there never falls under about 1.3 megapixels; on `low`, `medium` and a tier the
  player chose by hand it is 0.65. With steady headroom the same steps come back one by one,
  slowly; one that did not hold twice stays down for the session. In the first three seconds
  of play the right rung is measured and jumped to; the rung that held is kept on the phone and
  used at the next start of the same build. A tier that was lost is tried once more after two
  minutes with room, and three days after the loss in any case. When the game's own script fills
  the frame the pixels stay: what costs calls goes, then the tier. The ladder with what each rung saves: `systems/core.md`, "Pace".
  Web views on iPhone draw at 60 Hz at most. A steady 33 ms is treated as a possible cap by the
  system (low power mode), not as a slow GPU: the scale drops to 0.65 for one second to find
  out, and a cap sheds nothing; neither do single hitches. Long frames that come steadily (more
  than one in twenty) are no hitches: the game is slow then, and nothing is raised.
- **The player's say.** On the Picture page: *Smooth* (60 frames first, the default on a phone)
  or *Sharp* (the pixels stay, knobs go only above 25 ms), the tier, a small frame-rate
  counter, and Advanced with every knob, automatic or fixed. What is set by hand stays.
- **Device report.** A page the player can open from the pause menu and send as one
  screenshot: callback rate, canvas size and render scale, the median frame rate and the
  worst 1 %, frame times over the first and the tenth minute (average, 1 % low), hitches a
  minute and what ran in them, tier and why it was chosen, the level of every knob and why
  each step was taken, draw
  calls, triangles, tracked GPU memory, maximum texture size and samples, the
  extensions the build cares about, reversed depth on or off, whether a WebGPU
  adapter is offered, the browser's version string. Nobody can run an iPhone where
  the game is built, so this page is how the phone is tuned.
- **Crash guard.** If a session on a tier that was just chosen or raised ends before
  `game:ready` or within 10 s after it (a crash or a kill by the system), the next
  boot starts one tier lower and says so in one line. A phone must never be left in
  a loop of black screens.
- **Budgets.** Triangles and draw calls are those of Appendix A.7: "Low tier (phone)"
  on `low` (400 k triangles, 150 draw calls for the whole frame), the High ones on
  `medium`, `high` and `ultra`. Memory on a phone:

  | tier | `gpuMB` | heap + array buffers + WASM memory + `gpuMB` |
  |---|---|---|
  | `low` | 160 MB | 550 MB |
  | `medium` | 400 MB | 850 MB |
  | `high` | 600 MB | 1,000 MB |
  | `ultra` | 680 MB | 1,100 MB |

  The reference phone has 8 GB; a device that cannot hold a tier is stepped down by the
  crash guard. At most 14 MB are transferred before first play, the libraries not
  counted. `tests/e2e/phoneperf.budget.mjs` prints how much of each limit is used.
- This repository's environment has no phone, no GPU and no WebKit. Behaviour and
  layout are tested on phone profiles in Chromium (touch, viewport, user agent);
  performance is judged by counts and memory; WebKit and Firefox are covered by the
  list in section 6, checked by reading. Results from real devices come from players
  and are recorded in `docs/SYSTEMS.md` under "Devices".

## 2. Layouts

Core sets two attributes on `#app` and keeps them current:

- `data-layout="wide"` when the app box is at least as wide as high, else `"tall"`;
- `data-touch` present while `ctx.input.device === 'touch'`.

| layout | view (canvas and `#ui`) | touch controls |
|---|---|---|
| wide | the whole app box | overlay in the lower corners, as §4.5 |
| tall, touch | the app box above the deck | in the deck, below the view |
| tall, no touch | the whole app box | none |

- **The deck** is a band along the bottom of the app box, `--deck-h` high:
  `clamp(248px, 38 % of the app height, 348px)` plus `env(safe-area-inset-bottom)`.
  It has a solid ground (`#163B6C`), never the 3D view behind it. Left: the stick.
  Right: the pedals of §3 in a vehicle (handbrake above the brake pedal); jump and
  attack on foot. Along its top edge, a row of small buttons: horn, camera, enter
  or exit, pause, map. A drag
  on the view is look, as before.
- **Sizes.** The renderer takes its size from the canvas box (a `ResizeObserver` on
  `#game`, not on `#app`); `gfx:resize { w, h, pixelRatio }` carries the view's size.
  `#app` is `100dvh` high. `#ui` is a size container (`container-type: size`), and
  the display's `em` comes from container units: wide
  `clamp(4px, min(100cqw / 128, 100cqh / 72), 20px)`, tall
  `clamp(4.5px, 100cqw / 72, 20px)`. Nothing inside `#ui` uses `vw` or `vh`.
- **Design space.** Wide: 1280 × 720 design pixels, as `GAME_DESIGN.md` §7. Tall: 720
  design pixels wide and as high as the view allows (about 850–950 on a phone).
  The tall arrangement: tile map top right with the street plate under it; objective
  card top left, at most 400 wide; health, armour and heat under the objective; the
  vehicle cluster bottom right of the view; prompts bottom centre of the view; the
  heading tape is hidden; notifications stack under the health bars.
- **Field of view.** `ctx.gfx.fovFor(verticalDegrees)` returns the vertical angle a
  camera should use now: the given angle while the view's aspect is 1.5 or more;
  below that, the angle that keeps the horizontal field of a 16:9 view, capped at
  80°. Every camera owner passes its angle through it and again on `gfx:resize`.
- **Text and targets.** No text under 11 CSS px. Touch targets at least 48 CSS px, 56
  for driving controls, with 8 px between them. The narrowest supported view is 360 CSS
  px upright: on less, six small buttons in one row come closer than 8 px.
- **Edges.** `viewport-fit=cover`; every edge-anchored control adds the matching
  `env(safe-area-inset-*)`.
- **Gestures.** No page zoom, scroll, selection, callout, double-tap zoom or
  pull-to-refresh anywhere in the app (`touch-action: none` on the canvas, the deck
  and every button; scrolling lists in menus use `touch-action: pan-y`).
- **No rotate card.** `GAME_DESIGN.md` §7.17's card is withdrawn. The first
  time a touch session is tall, from the start or because the phone was turned, a
  one-line hint says that landscape gives a wider view (English and European
  Portuguese), for four seconds, once (`hint.landscape`). It lies at the bottom of the
  view, above the deck, and never covers a control.

## 3. Every action by touch

Every player-facing action has an on-screen control or a menu entry. Nothing needs a
keyboard, a hover or a right click.

**Driving controls.** The first skeleton's controls were poor; these
replace the floating steer stick of §4.5 as the default.
- Scheme `buttons` (default): the left thumb has two steer buttons side by side, the
  right thumb an accelerate pedal (outermost, the largest control) and a brake pedal
  beside it (brake, then reverse once stopped). Steering from buttons is eased: it
  runs to full lock in about 0.25 s at walking speed and more slowly the faster the
  car goes, and centres on release. Sliding a thumb from one pedal or steer button
  to the other switches without lifting.
- Scheme `stick`: a fixed horizontal slider under the left thumb gives direct analog
  steering. Chosen in the menu.
- Handbrake sits above the brake pedal; horn, camera and enter or exit are smaller
  and out of the thumbs' resting arc; nothing overlaps at any supported size, and
  no control covers the car or the road ahead.
- On foot a floating stick under one thumb, jump and attack under the other; the
  left-handed setting mirrors both.
- Pressed controls show it at once (fill and scale). Controls fade to 55 % opacity
  while untouched for 3 s in the wide layout.
- The chase camera follows by itself: it swings behind the car, looks into the
  bend, pulls back with speed, and returns 2 s after a look-drag. Driving never
  needs the camera to be dragged.
- A "Controls" page in the menu, by touch: scheme, steering sensitivity, control
  size (three steps), left-handed swap, camera sensitivity, invert vertical look.
- A Bluetooth gamepad works on a phone as on a desktop (§4.5); while one is in use
  the touch controls hide.

In the free-drive build every action includes: change vehicle, time of day, weather,
reset to the road, camera, pause, language and quality (a "Free drive" page in the pause
menu is enough). Menus work with tap; lists scroll by drag; sliders have targets 48 px high.

## 4. Lifecycle

- Hidden or `pagehide`: pause and autosave (§4.12). Never auto-resume.
- `webglcontextlost`: `preventDefault`, pause. On `webglcontextrestored` core runs
  `ctx.game.reinit()` and shows "Tap to continue". If the context is not restored
  within 3 s, the reload card shows. An open page of the pause menu stays complete. A test loses and restores the context
  (`WEBGL_lose_context`) and checks that the world draws again.
- Sound starts with the Play tap: the audio system resumes its context inside that
  gesture and again inside the resume tap.
- A screen wake lock is requested while playing and released on pause; refusal is
  silent. Where the permissions policy of the frame forbids it, it is not asked for.
- Frame cap: on a touch device the Low tier draws at most 60 frames a second on
  faster displays. The setting "Battery saver" (`frame.cap30`) caps at 30.
- Vibration, device tilt and fullscreen are not used.

## 5. Density

Each system's Low row must fit its share of A.7 at the busiest places: the station
forecourt and the old town of Cascais, the Marginal at Estoril. Integration measures
the sum on the real map; a system over its share cuts its Low row. On Low, counts
scale before quality: fewer parked cars, pedestrians and props near the camera
rather than cruder ones.

## 6. Browser list (each system keeps to it)

- Language: nothing newer than Safari 16.4 has. No `Set` methods (`union`, …), no
  `Object.groupBy`, `Array.fromAsync`, `Promise.withResolvers`, import attributes or
  iterator helpers.
- WebGL2 only. Do not require `EXT_color_buffer_float`, `OES_texture_float_linear`,
  `EXT_float_blend` or anisotropy; on Low, no float or half-float render target at
  all. `MAX_TEXTURE_SIZE` may be 4096; at most 16 texture units in one shader,
  shadow and environment maps included; at most 256 layers in an array texture.
- `WEBGL_multi_draw` is missing in Firefox. A batched mesh then costs one draw call
  per visible item. The game must still run there; `stats()` reports whether the
  extension is present, and a test runs once with it hidden.
- No WebGL on an `OffscreenCanvas`. A 2D `OffscreenCanvas` needs a fallback to a
  `<canvas>` element. After upload, a staging canvas is released by setting its
  width and height to 0 (iOS limits the total canvas memory); no canvas over 4096 px
  a side; `ImageBitmap`s are closed.
- Data pictures must decode exactly. After decoding `height.png` the loader compares
  eight probe heights from `manifest.json` (if present) or a checksum row, and uses
  its second decode path on a mismatch; if both fail it shows the error card. Do not
  rely on `createImageBitmap` options.
- Not available everywhere: `requestIdleCallback`, `performance.memory`,
  `navigator.deviceMemory`, storage (already handled by `ctx.storage`).
- CSS: `dvh`, container queries and `:has` are fine; `backdrop-filter` needs its
  `-webkit-` twin.
- Pointer events: capture on `pointerdown`; `touch-action` sits on the element that
  receives the touch.

## 7. Tests

`tests/e2e/lib` offers phone profiles (an iPhone and an Android phone, portrait and
landscape: 390 × 844, 844 × 390, 412 × 915, 915 × 412; touch; mobile user agent) and
touch helpers (`tap`, `touchDrag`, two fingers at once). Every system with a screen
presence or an input tests on a phone profile in both orientations on Low, drives
its feature by touch, and keeps screenshots at 390 × 844 and 844 × 390 beside its
desktop ones (they count within the usual eight per run). Integration runs the full
phone pass after every wave.

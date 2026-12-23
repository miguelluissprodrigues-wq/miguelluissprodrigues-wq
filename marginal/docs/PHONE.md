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
- Tier Low, chosen automatically (§4.7). At least 30 frames a second on the reference
  class, held by the dynamic render scale (§4.12).
- Budgets: Appendix A.7 "Low tier (phone)" — 400 k triangles, 150 draw calls and
  160 MB of GPU memory for the whole frame — and in addition: JavaScript heap + WASM
  memory + `gpuMB` together at most 550 MB anywhere in the world; at most 14 MB
  transferred before first play, the libraries not counted.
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
  Right: ACCEL above BRAKE in a vehicle; jump and attack on foot. Along its top edge,
  a row of small buttons: handbrake, horn, camera, enter or exit, pause, map. A drag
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
  for driving controls, with 8 px between them.
- **Edges.** `viewport-fit=cover`; every edge-anchored control adds the matching
  `env(safe-area-inset-*)`.
- **Gestures.** No page zoom, scroll, selection, callout, double-tap zoom or
  pull-to-refresh anywhere in the app (`touch-action: none` on the canvas, the deck
  and every button; scrolling lists in menus use `touch-action: pan-y`).
- **No rotate card.** `GAME_DESIGN.md` §7.17's card is withdrawn. On the first tall
  touch session a one-line hint in the deck says that landscape gives a wider view
  (English and European Portuguese), for four seconds, once (`hint.landscape`).

## 3. Every action by touch

Every player-facing action has an on-screen control or a menu entry. Nothing needs a
keyboard, a hover or a right click. In the free-drive build this includes: change
vehicle, time of day, weather, reset to the road, camera, pause, language and
quality (a "Free drive" page in the pause menu is enough). Menus work with tap; lists
scroll by drag; sliders have targets 48 px high.

## 4. Lifecycle

- Hidden or `pagehide`: pause and autosave (§4.12). Never auto-resume.
- `webglcontextlost`: `preventDefault`, pause. On `webglcontextrestored` core runs
  `ctx.game.reinit()` and shows "Tap to continue". If the context is not restored
  within 3 s, the reload card shows. A test loses and restores the context
  (`WEBGL_lose_context`) and checks that the world draws again.
- Sound starts with the Play tap: the audio system resumes its context inside that
  gesture and again inside the resume tap.
- A screen wake lock is requested while playing and released on pause; refusal is
  silent.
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

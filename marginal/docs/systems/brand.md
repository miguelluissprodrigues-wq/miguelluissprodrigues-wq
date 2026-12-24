# brand — the name, the title and the loading screen

`src/ui/brand/`. Not a registry system: core's shell (`src/core/shell.js`) uses it, and `ui` will. Everything here is SVG text made by
functions without DOM (they run in Node), except `TitleScreen`. GAME_DESIGN C1 and C6.

```js
import { lockup, stamp, CARDS, cardMarkup, cardStyle, layersOf, INK, TitleScreen } from '../ui/brand/index.js';
```

## API

- **`lockup({ height = 0, tone = 'sunset', id }) → string`** — the name as an `<svg>` of our own shapes. `height` in CSS px; 0: no size, the box
  gives it. Under 64 the tag line goes and the CITY plate stands beside the name (for headers; legible at 28). `tone`: `'sunset'` (amber to coral, deep
  blue outline and drop) or `'cream'` (one light colour, for dark grounds). `id` is the id of its gradient: two on one page need two
  (the default counts). An unknown `tone`, or a `height` that is negative or not finite, throws a RangeError. Ratio about 2.1 : 1, small form about 4.7 : 1.
- `letters(text, { x, y, height, fill, gap, centre })` in `letters.js` — our drawn capitals (A–Y without K, Q, W, digits 0 1 2 3 5 8, `$ . -`), for
  lettering inside pictures. A missing letter throws.
- **`CARDS`** — `[{ id, build, focus }]`, the ten pictures in the order of the show: `tico graca rocha iris bia fortunata salvaterra nigel caixao quintela`.
  `layersOf(id) → { far, middle, figure, light }`, SVG content in 1280 × 720. `cardMarkup(id)` is the four `<svg>` of a `.postcard`,
  `cardStyle(id)` its style (`--fx`: where the figure stands, a fraction of the width).
- `stamp(id) → string` — the stamp of a picture, 96 × 116 units. Good for the postcards of missions and the phone too.
- `INK` — every colour a picture may use. A new one goes in here, or the unit test fails.
- **`TitleScreen(card, { t, auto })`** — `ctx.game.shell.title`, null in the harness. `shown` (id), `next()`, `show(id)`, `start()`, `stop()`, `relabel()`,
  `openPage('credits' | 'newGame') → element for the entries`, `closePage()`.

Drawing: `draw.js` (`Pen`: `p` path, `l` line, `c`, `e`, `g`, `clip`, `solid` = base, shadow and rim cut from one outline; `soft`, `limb`, `poly`, `box`),
`people.js` (faces, hands, sleeves; the light comes from the left), `scenery.js` (sky, sea, houses, palms, boats, cars).

## How the screen works

- `index.html` holds the first picture (Tico), the lockup, the stamp and **all CSS** of the screen, so they show before any script. The parts
  between `<!--brand:…-->` comments are written by the code: after a change to `tico.js`, `lockup.js`, `stamp.js` or what they use, run
  `BRAND_WRITE=1 node --test tests/unit/brand.inline.test.mjs`. The same test fails when the page is stale or over 90 kB (it is 56 kB).
- `TitleScreen` starts with the shell, before the libraries. Every 6 s it builds the next picture (a few ms, at that moment, no
  sooner) and slides it in: 600 ms, CSS animations of `transform` only, the four layers at different speeds. Nothing runs per frame; between two slides there is
  one still picture and no composited layer. With `prefers-reduced-motion` the pictures cross-fade.
- On `core:play` it stops; 600 ms later its nodes and the list of the menu (what stood in `#card-menu` at that moment) are removed.
- **To go back to the title: `ctx.game.showCard()`, then `ctx.game.shell.title.start()`.** This brings back pictures, plate and tips only. The caller
  draws a fresh menu in `#card-menu`, takes the `menu` input context and handles its entries. `#card.ready` stays set after Play; a caller that
  released the shell before the title was up sets it itself. Do not call `showCard()` within 450 ms of `hideCard()`: core's timer would hide the poster again.
- `flags.test`: the show does not move by itself; tests call `next()` or `show(id)`.
- The wipe is `ctx.game.hideCard()` (`#card.gone`, 400 ms to the left; a fade with reduced motion).
- Upright (`@container (orientation:portrait)`): the picture is 76 % as high as the screen and begins at 16 %, cropped round `--fx`; the plate stands under the lockup
  and over the head, the menu in two columns over the foot. The top is filled by what a picture draws **over its upper edge: backgrounds
  go up to y = −240** (`sky` does), and nothing that reaches the edge may end at it.
- Under 460 px of height the menu is one row and the plate stands under the stamp, right of the head: its greatest width follows from the largest `focus` (0.622 of the width).
- `#card.ready` (menu is there) hides the strip and darkens the side behind the menu; `#card.paged` and `#app[data-over-title]` hide everything but the picture.

## The title menu (in `shell.js`)

Continue or Play, New game (only with a save), Settings, Credits, language (last). Arrow keys in all four directions, Enter, tap, mouse, gamepad.
- **New game** asks first, then removes the save and loads the page again: systems start from nothing only at boot. The title then offers Play and says that
  the new game is ready (`core.title.newReady`; `ctx.storage` key `core.newGame`, read once).
- **Settings** opens core's pause menu over the title with "Controls" and "Picture" only.
- **Credits**: `core.title.about.*` and the map credit. The map credit also stays on the title and in the pause menu.

After `shell.release()` the pictures, plate and tips go on by themselves until `core:play`; `ui` draws the menu.

## Words

`strings.js`, registered by core as `core.title.*`: `name.<card>`, `line.<card>`, `tips.1…12`, `about.*`, menu entries. A tip speaks of something that is in the
build: when that goes, so does the tip (`TIPS` is their number). Íris's line names the road, not the game.

Events consumed: `core:play`, `i18n:change`. Emitted: none. Debug commands: none. Tiers: the same on all.

## Known limits

- Rapier starts and shader compilation block the page for a while; a change that falls due then comes late, never twice.
- The plate shows only the name until the code has loaded (its line depends on the language).
- Pictures assume a view no wider than about 2.3 : 1; wider ones lose the tops of heads.

Tests: `tests/unit/brand.cards.test.mjs`, `tests/unit/brand.inline.test.mjs`, `tests/e2e/brand.title.mjs` (one part: `… brand.title.mjs noscript | pictures | keys |
newgame | touch | sequence`). Pictures in `tests/out/brand/`.

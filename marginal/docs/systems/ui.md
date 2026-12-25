# ui — display, tile map, menus, papers

`src/ui/` except `brand/` (`systems/brand.md`), `map/` and `phone/`; system id `ui`. GAME_DESIGN 7, C1, C3; docs/PHONE.md §2, §3. DOM, SVG and 2D canvases in `ctx.uiRoot`, no
WebGL. Works in `frame`, so also while paused. Needs nothing; reads `player` (else `freedrive.car` and the subject), `radio`, `economy`, `ctx.time`, `ctx.camera` when they are there.
Metres, seconds, radians (compass bearings), euros.

| file | what |
|---|---|
| `index.js` | the system: setters, reading what exists, layout switch, debug commands |
| `layout.js` | the rectangles of GAME_DESIGN 7.2, `emOf`, `rectOf`, `arrange` (touch controls); pure |
| `style.js`, `strings.js`, `icons.js`, `format.js`, `dom.js` | all CSS; words; our drawings; money, distance, clock, bearings; element helpers |
| `hud/*.js` | `tape` (heading tape, heat row), `vitals` (bars, weapon), `cluster`, `words` (objective, notes, subtitles, prompt, station), `papers` (postcard, slips) |
| `chart/*.js` | `view` (projection), `painter` (draws the coast), `markers`, `tilemap` (the small map) |
| `menu/*.js` | `focus` (where the arrows lead), `views` (entries and rows), `pages` (what stands on each page), `screens` (title, pause, resume, input) |

Alone: `tests/harness/index.html?sys=physics,terrain,vehicles,characters,player,ui&at=spawn.default`, then `__game.cmd['ui.all']()`.

## API — `ctx.systems.ui`

A *text* is an i18n key (then it follows a change of language) or plain words; `vars` fill its placeholders.

| member | |
|---|---|
| `setObjective({ title, text, vars?, timer?, meter?: { label, value } } \| null)` | the card. `timer` seconds left, `value` 0…1. Call it every frame if you like: only another title, text, label or `vars` object rebuilds it. Another text strikes the old one through |
| `setHeat({ level, seen, progress })` | each optional. `seen: false`: they search, `progress` is what is left, 1…0. The level also comes from `heat:change`, and level 0 there resets the rest |
| `setPolice([{ x, z, heading?, sees? }])` | units on the map, a wedge while one `sees` |
| `setSearchZone({ x, z, r } \| null)` | drawn while the level is above 0 and `seen` is false |
| `setWeapon({ id, clip?, reserve? } \| null \| undefined)` | what is in the hand; read every frame, so change its fields freely. `undefined`: read `player.armed`, the same shape. No `clip`: no numbers. `fists`: no chip. In a vehicle the chip shows only what `setWeapon` gave |
| `setWeapons([{ id }], now?)` | the owned ones in order; with `now` the strip shows for 1.5 s. Drawn ids: `fists bat baton pistol revolver smg shotgun rifle`, others as a plain bar |
| `setVitals({ health, armour } \| null)` | 0…100; null: `player.health`, `player.armour` |
| `setMoney(sum \| null)` | null: `economy.money`, else 0. Any change counts and flashes by itself, no event needed |
| `setStation({ station, artist?, title? }, seconds = 3)` | not needed with `radio`; `station: null`: "Radio off". Only shown in a vehicle |
| `setPrompt({ action, key, vars? } \| null \| undefined)` | instead of `player.prompt`; undefined gives it back |
| `subtitle(speaker, text, seconds = 4, vars?)` | one line at a time; `text` null ends it. What is longer than two lines is cut into pages, shown one after the other within `seconds`, each for its share of the letters: give a second for every 15 letters. On the narrowest phone view a page holds about 40 letters beside the name of the speaker, on a desktop over 100; the pages are tested with lines of 125 |
| `notify({ text, vars?, kind, amount?, seconds? })` | as the event `ui:notify`. `kind`: `info mission money warning`; `amount` in euros is printed before the text, a loss in terracotta. Throws a `TypeError` without a text or an amount. The words follow the language. At most 3 at once, fewer where a phone has no room; the rest wait (12 at most), and nobody's time runs while the display is off |
| `postcard({ title, picture?, place?, day?, money?, lines?: text[], failed?, reason?, vars? })` → Promise | `'done'` after 6 s, Enter or a tap; with `failed` it takes the `dialog` context and answers `'retry'` or `'leave'`, whatever comes after it. The six seconds stand still while the menu or `hide()` covers it: do not wait for a card while you hold `hide()`. `picture`: a card id of `brand`, else a view of the bay. At most 3 lines, the money included |
| `slip({ kind: 'arrest' \| 'hospital', place?, heat?, fine?, weapons?, bill?, number? })` → Promise of `lift()` | greys the picture, `time.scale` 0.25, waits for `confirm`, fades to cream and gives scale and colour back. Resolves while the screen is covered: move the player, then call `lift()` (8 s later it lifts by itself) |
| | **Papers queue**: one is open at a time, slips before postcards; the next opens when the last one is answered and lifted. A slip takes the place of an open card: a success is over (`'done'`), a failure asks again after the slip. A new card ends an open success (`'done'`) and waits behind anything else. The station plate closes while one is open. When the system goes, a failure answers `'leave'` |
| `setMarker(id, { kind, x, z, active?, tape?, distance? } \| null)` | kinds `mission waypoint home activity`. All but `activity` stand on the tape too, unless `tape: false`. The distance under the tape is that of the `active` one, else mission, waypoint, home; `distance` (m) replaces the straight line, for a route. `markers()` lists them |
| `setRoute(line \| null)` | x, z pairs in metres, as `world.roads.routeLine` gives them |
| `addPage(id, { title, rows, place = 'menu' })` → `{ refresh, remove }`, `addEntry(id, { title, run, when?, close? })` → `{ remove }` | pause menu; rows as core's `shell.page`; `place: 'settings'` puts it there. An entry: the menu closes before `run` unless `close: false` |
| `openPause(page?)`, `closePause()`, `menuOpen` | `page`: `settings picture handling keys music map credits quit`, or the id of an added one |
| `hide()` → `show()` | the whole display away, for scenes and photographs |
| `painter` | the `Painter` below |
| `stats()` | `{ mode, sheets, canvasMB, nodes }` |

**Events.** Consumed: `player:prompt zone street enterVehicle exitVehicle`, `heat:change`, `radio:station`, `radio:track`, `ui:notify`, `game:ready teleport`, `tile:enter`, `tile:exit`, `gfx:resize`, `input:*`, `config:change`,
`quality:change`, `i18n:change`, `core:play`, `core:interrupted`. Emitted: `ui:quit {}` when the player leaves for the title, still in play; a system `save` saves on it (without one `game.autosave()` has been called just before).
**Sounds** played through `audio.play`: `ui.move ui.confirm ui.back`.
**Settings**: `ui.mapUp` (`'north'` | `'heading'`); all others belong to core, `traffic` and `audio`.

### Painter, for the full map

```js
const { painter } = ctx.systems.ui;                       // or new Painter(ctx.world) from src/ui/chart/painter.js
await painter.load();                                     // coast, beaches, depths; without it only streets and houses are drawn
await ctx.scheduler.add(() => painter.paint(canvas.getContext('2d', { alpha: false }), { x, z, halfX, halfZ, scale, tiles: ctx.stream.active.values(), minor: scale < 8 }), { priority: 2, label: 'map.sheet' });
```

North up over the whole canvas; `halfX`, `halfZ` metres from the centre to the edges, `scale` metres per design px (line widths follow it). A generator: it yields after about 1,400 vertices.
`INKS` are its colours, `MARKERS`, `arrow`, `police`, `searchZone`, `routePath` in `markers.js` draw round (0, 0) in design px, `ChartView` in `view.js` is the projection.

## The display

- **Layouts** (`#hud[data-mode]`). `desk`: the rectangles of 7.2, to 2 px (tested at 1280 × 720 and 1920 × 1080). `wide`, touch controls over the view: health and weapon under the objective at the left; notes in a column of their own between the objective and the small buttons, under tape and heat; pause and map
  left of the tile map, get in or out, camera, radio and use in a second row under them (`--touch-map-right`, `--touch-pause-right` and rules for `#touch [data-touch=…]` in `style.js`); the cluster above the pedals, or beside them where the plates leave no room;
  the station with its arrows beside the horn, or between the thumbs in a left-handed view; subtitles between the thumbs, or between a thumb and the cluster, or over the cluster where that is under 200 px. Where large controls reach the column of the tile map, the map gets smaller (by 20 px at most). `tall`: 7.17, the station at the lower left of the view. `arrange()` asks core's `controlRects`, so size, scheme and hand of the controls are followed. In both phone layouts it also says how far down notes may reach; when that shrinks, the oldest go back to the queue with the rest of their time.
- **Shown only with something to say**; without a weapon, heat, an objective or a prompt their places are empty. No `economy`: €0. No `player`: full health, zone and street looked up here.
- **Prompt on touch**: the words without a key, since core shows the button; a tap on the words does the same.
- **Radio**: takes the plate from `radio` (`showPlate(false)`): 5 s for a new piece, 3 s for a station. On touch a button with a note opens it with an arrow at each side.
- **Tile map.** The chart is painted by a scheduler job (priority 1) on a sheet of 432 design px round the player and laid down turned and scaled each frame. Painted again when the window comes near its edge, the scale has changed by a quarter, or tiles came or went
  (at most every 1.2 s). At most 2 device px per CSS px. Houses and parks (`lawn forest golf pitch`) come from loaded tiles only. Driveways and parking aisles are left out.
- **Lines of `shell.line`** that systems other than `player` write become notes.

## The menus

`shell.release()` in `init`. Title: the brand's pictures go on, `ui` draws Continue or Play, New game, Settings, Credits, language in `#card-menu`. Pause (`pause`, an unexpected unlock): Resume, Map, Music (stations to listen to), pages of other systems, Settings, Controls,
Credits, Quit to title. **Every page registered with `ctx.game.shell.page` keeps working**: `player` and `freedrive` are entries, `radio` is replaced by Music, all others stand in Settings; one with `under` has no entry and is reached by a `link` row (`page`: its id). The map page is a chart of the surroundings until a system `map` exists; then the entry calls `map.open()` and the key `map` is left to it.

- Settings: picture (core's rows for the aim and the counter where `shell.rows()` has them, quality, core's page "Advanced", battery saver, full screen where it exists, readout), sound, controls (touch scheme, steering, size, left hand; with keys "Steering help", setting `drive.assist`, which `player` reads; camera sensitivity, invert; list of keys), language, tile map, traffic, device report. At once and saved by `ctx.config`.
- The list of keys is made from `bindings.js` for keyboard, gamepad and touch; `attack aim weaponNext` at the wheel stand there only with `combat`, by the names they have there; `ui.words.test.mjs` fails when a bound action is missing from `LISTED`.
- Low views (under 460 px) put the entries in two columns. `focus.js` knows the ways; the test walks them all.
- `Screens` outlives the system: after a change of tier across Low or a lost context the open page, its pause and its input context go on with the new systems.
- Quit: saves, `game.phase = 'title'`, poster and pictures again; the systems rest under a `'menu'` pause. Continue goes on at once.
- Behind the menu the camera goes round the player (12 m, 6 m high, 4° a second), nearer when a wall is in the way; blurred 6 px on a computer, not on Low nor on phones.

## Debug commands

`ui.all()`, `ui.off()`; `ui.objective(on, second)`, `ui.heat(level, seen, progress)`, `ui.police(on)`, `ui.weapon(id, clip, reserve)`, `ui.strip(now)`, `ui.vitals(health | null, armour)`, `ui.money(sum)`, `ui.station(name, artist, title)`, `ui.say(seconds)`, `ui.ask(on | null)`,
`ui.notify(kind)`, `ui.postal(failed, picture)`, `ui.slip(kind)`, `ui.markers(on)`, `ui.route(anchor)`, `ui.open(page)`, `ui.answers()`, `ui.state()`, `ui.stats()`.

## Tiers and cost

No knobs; no draw calls, nothing in `gpuMB`. `stats().ms.ui` in the whole game (sixteen systems, real map, software-rendering Chromium, shared 4-core machine): 0.05 ms on Low, 0.04 on High; along 750 m of the Marginal at 30 m/s 0.03 ms
to 0.07 on average, 95 % under 0.1, one frame of 12 (budget 0.8). Not in it: the browser's own layout and drawing, and the jobs that paint the chart, three in those 25 s. 171 elements. Canvases 1.65 MB at 1280 × 720, 2.4 MB on the reference phone. No phone measured.

## Differences from GAME_DESIGN 7

- 7.12: Missions, Stats and Photo mode have no entry until something answers it (`addEntry`); Controls, Music and the pages of systems are new. Render scale and shadows follow the quality tier and have no rows. A dark column lies under the entries, so that they read over a bright view.
- 7.7: a dark half disc at 50 % behind the speed, for white houses at noon.
- 7.5: the mission pennant stands on a white disc on the tile map; bare, it cannot be told from the terracotta houses. Pips have a dark ground, for bright skies.
- 7.9: on a wide touch view notes stand at the right of the objective and drop in from above: under the tile map lie the plates and the pedals.
- 7.6: health and weapon of a wide touch view stand directly under the objective, and rise to its place when there is none.
- 7.17: on a wide touch view the cluster is placed by the pedals, not by 168 px, which would cover them.
- 7.2: the table lets the weapon chip (y 660) and the subtitles (to y 664) share 4 px of height; they do not meet in x unless a line is over 600 px long.

## Needs from others

- core: a public `shell.pages()` (read here from `shell._pages`), `shell._lines`, `_restoring`, `_continue`; CSS variables for the second row of small touch buttons; rectangles of moved buttons in `touch.js` (a tap in a gap can still hit where pause and map stood).
- `heat`, `police`, `combat`, `missions`, `nav`, `economy`: call the setters above. `map`: `open()`.

## Since the first full build (25 December)

- **The title** (`menu/screens.js`): *New game* (or *Continue*, *New game*, *Load your save*), *Free roam*, settings, credits, language. `_begins`, `_story`, `_roam`: which of story and free roam (`game.roaming`, `docs/systems/freedrive.md`) is in the game. While `save.asking` the menu takes no keys.
- The tile map is painted once behind the title. `core:play` takes away all notes: what waited there is of the game before.
- A long name of a district takes two lines upright; on its side and on a desktop its letters stand closer (down to 0.68), never cut before that.

## Known limits

- Fonts come from Google Fonts; without them the fallback is wider and long street names are cut with an ellipsis.
- The success postcard cannot be dismissed by gamepad: A is a gameplay button then. It goes after 6 s.
- Seven digits of money fit on the smallest phone (smaller numerals from 100 000 on); ten do not.
- On a wide view under 700 px, while the fourth small button (`interact`, shown only with its prompt) is there at the wheel, there is no room for notes: they wait until it goes.
- An open slip or postcard keeps its language after a switch.
- The list of keys shows the first key of an action only.
- Behind the menu a first-person view may show the driver's seat without him.

## Tests

`tests/unit/ui.{layout,words,map,menu}.test.mjs`; `tests/e2e/ui.hud.mjs` (rectangles, languages, papers and their queue, a drive), `ui.flow.mjs` (`index.html` by keyboard, by gamepad, a change of tier under the open menu), `ui.phone.mjs` (by touch; every size, hand and control size with notes, words and station at once; the menu in both languages). Pictures: `tests/out/ui/`.

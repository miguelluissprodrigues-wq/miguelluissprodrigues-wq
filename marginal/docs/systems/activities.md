# activities — happenings, and people to know

`src/gameplay/activities/`, content in `src/content/happenings.js` and `src/content/acquaintances.js`; system id `activities` (GAME_DESIGN C9). Needs `player peds vehicles physics`; uses `traffic heat police combat economy missions ui audio environment` when they are there. Without `traffic` the happenings with a driver are left out. Metres, seconds, radians (compass bearings), euros.

| file | what |
|---|---|
| `index.js` | the system: when, what is under way, events, page of the menu, saving, debug commands |
| `director.js` | the pace (`PACE`) and the choice; pure |
| `places.js` | `Ground` (public, clear, not in a house), rules for places, `find`; pure |
| `scene.js` | one happening under way, and the ends that all share |
| `kinds/{crowd,lifts,hands,wheels,sky}.js` | how each of the thirteen goes |
| `ride.js`, `flight.js` | people who come along in his vehicle; somebody who runs away |
| `locals.js`, `verbs.js`, `perks.js` | acquaintances and what they remember; the six verbs of favours; what knowing somebody gives |
| `town.js`, `eye.js`, `things.js`, `card.js`, `words.js`, `tiers.js` | everything asked of other systems; "would he see it?"; models, smoke, fireworks; the card of a talk; words; tiers |

## API — `ctx.systems.activities`

| member | |
|---|---|
| `active()` | `{ id, kind: 'happening' \| 'favour', joined, seconds, x, z }` or null |
| `start(id, { from?, to?, place? })` → Promise of boolean | a happening, or `<acquaintance>.<favour>` (without the talk). Ends what is under way (`left`). A happening looks for a place `from`…`to` m from him, out of sight; false: there is none now. `place { x, z, heading?, y? }`: there, seen or not (a rule in a lane also needs `edge`). Begun so it also stays during a mission or an alert. A `drive` favour needs its giver there. Unknown id: `RangeError` |
| `end(id?)` | ends what is under way with `left`, all or only that one |
| `people()` | `[{ id, name, role, met, heard, trust, done, of, hurt, gives, here }]`, `role` an i18n key |
| `perk(perk)` → boolean | does somebody whom he knows well give it? `perk('casino')` is what the Casino's door asks |
| `counts` | how often each happening began in this session |

**Events.** `activity:start { id, x, z }`, `activity:join { id }` (he took notice), `activity:end { id, outcome, joined, pay }`, `acquaintance:met { id }`, `acquaintance:favour { id, favour, outcome }`; `crime { kind: 'bagTheft' | 'carTheft', severity: 1, witnessed: true }`; money through `economy` with the reasons `activity favour food gift respray`.
Consumed: `game:ready game:teleport mission:start player:down police:arrest heat:change ped:knockdown combat:hit vehicle:impact tile:enter tile:exit i18n:change`.

## Happenings

**When.** First after 35 to 60 s of play, then 45 to 85 s after one he joined, 22 to 45 s after one he let be; never two at once, never the same twice running, the longer ago the likelier. None at an alert or during a favour; during a mission a third as often, and only `quiet` ones. The clock counts only when nothing is under way.
**Where.** By a rule on the map: beside a public path, in a lane, at an anchor, in a lane behind him or from which a way leads past him; farther off the faster he drives. Everybody and everything has a place on public ground clear of walls, trees and posts, reached from its path or street without a wall between, out of the camera's cone or behind something solid (two rays), a vehicle also where the ground is solid and no other within 5.5 m; asked again when it begins.
**Sign.** A shout, horn or whistle with a line that is read within 38 m, a pin on the map (`activity`), objective and way once he is near.
**Ends for all:** `left` (too far), `alert` (an alert before he joined, or level 2 after; not `chase`), `mission`, `down`, `hurt` (he hurt somebody: no pay, everybody runs). Then people mingle with the others, vehicles drive off, things stay until nobody looks.

| id | what he does | ends (pay €) |
|---|---|---|
| `snatch` | runs after a thief, grabs him or fells him, gives the bag back, or walks off with it | `done` 45, `kept` 60 and an alert, `away` |
| `bump` | drives one of two quarrelling drivers to the yard in time, or pays for the peace | `done` 60, `settled` −30, `late` 10, `off`, `lost` |
| `visitor` | the Guia lighthouse before 21:03 | `done` 80, `late` 15, `refused`, `off`, `lost` |
| `crates` | carries four crates out of the lane into a van; driving over them breaks them | `done` 55, `smashed`, `off` |
| `challenge` | at the wheel; stands still beside the coupé, takes the stake, is first at a place 650 to 1700 m away | `won` 100, `lost` −50, `refused`, `off` |
| `slip` | nine heaves at the stern of a boat, or tows it 9 m below 27 km/h | `done` 65, `broken`, `off` |
| `push` | walks against the tail of a car for 11 m; it rolls as long as he does | `done` 40, `hit`, `off`, `stolen` |
| `chase` | stops the runner (a blow or no way out, 2.4 s still), or picks up what he throws out | `done` 150, `loot` 90, `seen` 90 and an alert, `past` |
| `wedding` | drives the couple in their own car, gently (meter) | `done` 85 to 140, `poor` 30, `refused`, `off`, `stolen` |
| `busker` | finds the listener who cannot keep still; a tip of 5 buys a hint | `done` 50, `wrong`, `away`, `off` |
| `film` | past the camera at 50 km/h, then stops before the cones; three takes | `done` 130 (−25 a take), `ruined`, `failed`, `refused`, `off` |
| `market` | carries three crates to a stall; a peach for 3 heals 35 | `done` 30, `bought`, `off` |
| `fireworks` | 75 s over the water; lights the last battery | `done` 30, `watched`, `dud` |

A good end makes one acquaintance known by name and place (`met` in the content) and puts him on the map.

**A new one:** an entry in `HAPPENINGS` and a function in `KINDS`: `(scene, def) → { tick(h, me, d), goal?(), hurt?(role, mine) → handled, impact?(vehicle, dv, other), end?(outcome), middle?(), leave? }`. `scene`: `people` (Actors of `peds`), `cars`, `drivers` (of `traffic`), `say(role, line)`, `aim(line, vars, { timer, meter })`, `use(at, key, run, { r, when, vehicle })`, `put(thing, at)`, `ask(role)` → yes, no or null, `after(s, run)`, `join()`, `end(outcome, { pay, good })`, `offs` (run when it is cleared away). The unit test fails until it has words in both languages, two places on the map and an end of its own.

## Acquaintances

Twenty, each at a public anchor, at his hours, within 135 m of the player and the nearest first (`locals` of the tier). "Talk: name" opens a card with one or two answers (tap, mouse, arrows and Enter, pad; back is the last answer); the player stands meanwhile. First meeting: `hello`, afterwards `again`.
While they talk the camera of the story's talks (`Shot` of `missions`) holds both, a little higher, over the card.
**Favours** (48), one after the other, 1.5 hours of the game apart: `deliver` (in his hands, on foot or in a vehicle; handed over on foot), `drive` (he comes to a vehicle that stands within 55 m with the player in it), `follow` (7 to 65 m behind, 260 m or to the place), `find` (within the circle; warm and cold, a sound that quickens), `time`, `bring` (a vehicle of a kind, in one piece). `par` in the content: factor on the time of the streets, plus 45 s.
**What they remember:** met, favours done, whether the last one failed (offered again after 0.3 h), a blow (nothing more until €20 and an apology), the day of a gift. After two favours (`FRIEND`) what they give is open:

| gives | who | |
|---|---|---|
| `news` | Celeste, Joca, Mirita, Leonor | the next happening begins now |
| `patrols` | Fátima, Caldas | patrols on the map for three minutes |
| `spray` | Ruivo | another colour for €40; ends an alert up to level 2 (`heat.respray`) |
| `garage` | Valdemar, Quim | keeps one car, saved with colour, plate and health |
| `tow` | Tó Zé | his last car stands at the kerb near him |
| `hide` | Horácio, Tadeu | `heat.hide` for 45 s, also at an alert; once a day |
| `boat` | Adelino | to Tamariz beach |
| `casino` | Amparo | `perk('casino')` |
| `meal` | Odete, Zulmira, Dulce | 60 health |
| `patch`, `vest` | Inês, Baltazar | 100 health; 60 armour; once a day |
| `race` | Gina | the next happening is `challenge` |

The page "People you know" of the pause menu lists them, shows them on the map and gives up a favour.

**Save** `{ v: 1, director: { n, recent, wait }, known: { id: { met, heard, trust, done, fails, hurt, failed, next, day } }, garage: { id: { type, color, plate, health } }, shown: [id], now: id | null }`, under 3 KB with everybody known. A happening is not saved; a favour under way waits at who asked for it (`now`: he is on the map). Unknown ids are dropped.

## Tiers and cost

`tiers.js`: people and vehicles of a happening 4 and 2 (phone Low) to 6 and 3; acquaintances about 2 to 4; sparks 450 to 1400. Knob `activities.cast`: three people and a vehicle, then none. Roles marked `extra` stay away when there is no room. Things are one mesh each; smoke and fireworks one draw call each, none when idle.
`update` in Node on the real map with real traffic and people, busy machine (`activities.town.test.mjs`): idle 0.01 to 0.03 ms a frame on average, 95 % under 0.06; while something runs 0.01 to 0.08, 95 % under 0.12. The place is looked for by a job (`activities.place`), which rests after every candidate and ring: half of the worst slices of a search under 0.1 ms, the way of `chase` and `challenge` up to some 10 ms once.

## Debug commands

`activities.state()`, `list()`, `start(id, o?)`, `end(id?)`, `next(seconds?)` (the director's turn), `log()` (who came and went, how far, and whether it was in view), `meet(id)` (goes there), `answer(id)`, `homes()`, `places(id, n?)`, `scene()`, `favour()`, `locals()`.

## Needs from others

- `save`: in `fresh()` of `src/gameplay/save/place.js`: `activities: { v: 1, director: {}, known: {}, garage: {}, shown: [] },`.
- `core`: `'activities.cast:1'` after `peds.people:1` and `'activities.cast:2'` after `peds.people:2` in `ORDER` of `src/core/gfx/knobs.js`; without them the steps come last.
- `missions`: exports used here: `Marks`, `Guide`, `Shot` (`open speaker film close`, fields `pose drop`), `standings`.
- The Casino asks `activities.perk('casino')`; a phone, when there is one, may use `people()`.

## Known limits

- Ambient pedestrians do not gather round a happening.
- The boat on the trailer is not solid once it moves.
- `spray` changes the car on the spot (a vehicle takes its colour when it is made).
- The driver of the coupé is the driver of the traffic: she loses time behind others and does not cut corners.
- Somebody comes 125 to 135 m away, dissolving, or nearer only while hidden: after a jump into an open square he may be missing until the player has turned away once.

## Tests

`tests/unit/activities.{places,happenings,locals,town}.test.mjs` (`places` and `town` on the real map, `town` with the real people, vehicles, traffic and physics; the others with `activities.stand-in.mjs`, a town of stand-ins). `tests/e2e/activities.look.mjs` (a picture of each), `activities.play.mjs [desktop|phone|tall] [ids…]` (played by the player's own input; `activities.player.mjs` plays), `activities.walk.mjs` (ten minutes as they come in the browser, cost); the same in Node in two minutes: `ACT_WALK=1 [ACT_HOUR=21.6] node --test --test-name-pattern="ten minutes" tests/unit/activities.town.test.mjs`. Pictures: `tests/out/activities/`.

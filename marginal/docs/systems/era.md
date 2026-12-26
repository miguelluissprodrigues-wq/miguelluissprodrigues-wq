# era — which year it is

`src/gameplay/era.js`, `src/gameplay/era/`, tables in `src/content/eras.js`; system id `era`, **the first of the registry**: the world is dressed for the year before any other system reads it.
GAME_DESIGN C17 and C19, STORY 3, 5, 7.4. Needs nothing; uses `ctx.world`, `ctx.game.reinit`, `ctx.time.day`, `ctx.i18n`.

| file | what |
|---|---|
| `content/eras.js` | `PARTS` (years, cards), `NUMBERS`, `MONEY`, `MASKS`, `RATE` |
| `era.js` | the system, the state `ctx.era` |
| `era/calendar.js` | dates as days; pure |
| `era/dress.js`, `ways.js`, `shape.js` | the world without what was not built yet; three-free, runs in Node |
| `era/boards.js` | the hoardings of the earthwork, one draw call |
| `era/card.js`, `strings.js` | the card of a part; words |

## What to read: `ctx.era`

There from the `init` of `era` on, one object for the page, also across `game.reinit`. In a harness without `era` it is undefined: **always `ctx.era?.…` with today's value after `??`**. Read it when you need it, not once for ever: between parts III and IV, and within a part, nothing is built anew.

| member | |
|---|---|
| `year`, `month` 1…12, `day`, `weekday` 0 Sunday … 6 | the date; it goes on with `ctx.time.day` and stands still on the last day of a part (`to`). Nothing is built and no money changes between the first and the last day, so part II stands still on 5 August 1999: the day of the marina is the story's, `set('1999-08-06')` |
| `part` 1…5, `id` | `'1987' '1996' '2002' '2011' 'now'`: the key for a table of looks (`LOOKS[ctx.era?.id ?? 'now']`) |
| `is(part)` | number or id |
| `number(name, other?)` | a figure of `NUMBERS`; **today 1 for a factor, 0 for an addition**, so that today nothing changes. Unknown name: `other`, else `RangeError` |
| `money(kind)` | a row of `MONEY` in the money of the part, null where the present has no such figure. `fines` is by level 0…5; part V is `HEAT` of `content/police.js` (a test compares them) |
| `currency` | `'PTE'` to 31 December 2001, `'EUR'` after |
| `convert(sum, from = 'EUR')` | whole, at 200.482, for something carried across |
| `spoken(sum)` | `um conto`, `25 contos`, `500 paus` |
| `built(id)` | was it there: `'motorway' 'ring' 'shopping' 'marina' 'cabin'` |
| `written()` | `12 jun 1987` for the display; **empty today** |
| `set(date, { card }?)` → Promise of boolean | another date: `'1987-10-19'`, a part, its id or `{ year, month, day }`. Below |
| `open(part of a save)` | for `save` only |
| `changing` | the systems are being built for another year |
| `dress.boards` | `{ x, z, heading, wide, main }[]`: the fences where a link of the motorway leaves a street, facing that street. `main` is the motorway it leads to; `era` puts a hoarding before those of the A5 |

**Event** `era:change { year, month, day, part, id, before: { part, id } | null }`: the date was set (not at midnight). After a change of the world it comes when the new systems are there.
**Debug** `era.state()`, `era.set(date, o)`, `era.card(part)`. **On a developer's machine** `?year=1987` (a part's id or a date) starts any page in that year, the harness, too: `tests/harness/index.html?sys=era,terrain,streets&world=data&year=1987`.

### The figures (`NUMBERS`), parts I to V

| name | for | I | II | III | IV | V |
|---|---|---|---|---|---|---|
| `traffic.density` | `traffic`: factor on the driving vehicles | 0.6 | 0.8 | 0.95 | 0.9 | 1 |
| `traffic.parked` | `traffic/parking.js`: factor on the parked ones | 0.55 | 0.8 | 0.95 | 0.95 | 1 |
| `traffic.onPavement` | share of the kerb's cars half on the pavement, beyond today's | 0.35 | 0.3 | 0.15 | 0.05 | 0 |
| `peds.density` | **wired**: factor on the people and on the tier's cap | 0.8 | 0.9 | 0.95 | 0.9 | 1 |
| `peds.tourists` | factor on the share of visitors | 0.3 | 0.5 | 0.7 | 0.8 | 1 |
| `peds.novela` | factor from 21 to 22 h, on top | 0.4 | 0.6 | 0.85 | 1 | 1 |
| `lamps.share` | `streets/lamps.js`: share of the lamps that stand; choose by the lamp's `seed` | 0.6 | 0.85 | 1 | 1 | 1 |
| `lamps.power` | factor on their light | 0.7 | 0.9 | 1 | 1 | 1 |
| `lamps.sodium` | 0 the tint of today … 1 all orange: `tint + (1 - tint) * n` | 1 | 0.85 | 0.6 | 0.3 | 0 |
| `police.units` | added to the units of a level, at least one stays | −1 | 0 | 0 | 0 | 0 |
| `police.delay` | factor on the time until they come | 1.5 | 1.2 | 1 | 1 | 1 |
| `police.helicopter` | 0: there is none | 0 | 1 | 1 | 1 | 1 |
| `print.fade` | `post`: how far the picture is an old print | 1 | 0.45 | 0.15 | 0 | 0 |

Only the 0.6 of the traffic, the police of part I and the absence of its helicopter are the bible's. **All others are by ear.** A new figure: a row with five numbers, the last 1 or 0.

### Who reads what

| system | reads |
|---|---|
| `traffic` | **the read is owed by its owner**: `number('traffic.density')`, the last factor in `wanted()` of `ai/traffic/index.js`: `* scale * setting * (ctx.era?.number('traffic.density') ?? 1)`. `era.years.mjs numbers` measures it and puts the line in for itself while the file has not got it. Then `traffic.parked`, `traffic.onPavement`; kinds and plates by `id` |
| `heat`, `police` | `ctx.era?.money('fines')[level] ?? HEAT.fines[level]`, `money('hospital')`; `police.units`, `police.delay`, `police.helicopter`; dress by `id` |
| `characters`, `peds` | clothes and hair by `id`; `peds.tourists`, `peds.novela` |
| `streets` | the three `lamps.*` |
| `buildings` | shop fronts by `id`. What stands is settled in the data |
| `post`, `environment` | `print.fade` |
| `radio`, `audio`, `voice` | sets and filters by `id` |
| `missions` | `set` between missions; `money('pay')`: least and most of a street mission; a debt: `convert` |
| whoever shows a sum | `money(i18n, sum)` of `ui/format.js`: it takes the money of the year by itself. In words of your own: no `€` before 2002 |

## Another date

`await ctx.era.set(…)`. Where nothing was built in between (within a part mostly, and from 2002 to 2016) only the date changes. Otherwise it is `game.reinit`, as a change of tier across Low: every system is disposed and built, saved parts are kept, he stands where he stood, the promise
resolves with true, while the card still stands. **Call it between missions**: a mission under way ends with its systems. A second call before the first is over rejects. If he stood on the marina or the plot of the shopping centre, in either year, he is put down at the station (`spawn.default`).
When the part changes, or with `card: true`, an opaque card (number, name and line of STORY 3) covers the change and 3.2 s after it, the touch controls, too; that is the cut. **The game is held** (`game.pause('loading')`) from the call until the card begins to fade: whoever goes on after `await era.set(…)` or at `era:change` sees `time.paused`, and his clocks begin with the picture.

**Free roam** has the row *Year* with the five parts on its page. Free roam from the title begins today.

**Save**: `era { v: 1, day, at }`: the day (since 1970) and the day of the game it belongs to. At the start of a page the year is taken from the save before any system is made. When a save of another year is opened in the running game, `save/place.js` calls `open` first. A save without the part is one of today.

## Money

`economy` holds whole escudos or whole euros, those of the year; `economy.currency`. What is in the purse is changed by itself when the year crosses 1 January 2002, without `money:change`. A purse in escudos is saved with `currency: 'PTE'`, one in euros as it always was.
`add` and `spend` take sums **in the money of the year**: whoever still charges €150 in 1987 takes 150$00. Forms: `5 000$00` in both languages, `€1,250` and `1 250 €` as before.

`MONEY`: part I has the figures of STORY 5; petrol, roll and milk have a source (`CHECKED`), everything else there is by ear or invented. Parts II to IV have no sheet yet: **all by ear**, for the order of size only.

## What was not built yet

`MASKS`. The change is made once, in the world's own data (`world.dress`, called on every decoded tile; graph, height grid, paths, far houses, chart and `world.anchor` with it). `physics`, `terrain`, `ocean`, `streets`, `buildings`, `landmarks`, `flora`, `traffic`, `peds`, routes and the small map read that data, so what is
seen, what is solid and where people walk and drive cannot disagree, and no system asks for the year. The one exception is the light on the breakwater, which has no record: `landmarks/site.js` asks `world.gone`, the set of landmarks that are not there.

| id | until | gone | stands instead |
|---|---|---|---|
| `motorway` | May 1991 | the A5: 47 edges, its links, bridges, lamps, signs, lines; no driver, route or name finds it | the earthwork: bare earth in its cuttings and on its banks, gaps where its bridges were, streets over it whole, a 1.8 m mesh fence and a hoarding where a link leaves a street |
| `ring` | 1995, **by ear** | the road round Sintra | the same |
| `shopping` | May 1991 | the shopping centre, its car parks, the ways in them and the service road round it with its paving | a field, on today's levelled ground |
| `marina` | 6 August 1999 | quays, breakwater, pontoons, boats, shops, `venue.mare_store`, `venue.nigel_boat`, `venue.boat_shed`, `meet.fish_quay`, `meet.view_marina`, `activity.trial_oldtown` | the open bay: sea bed down to −6 m, rocks at the foot of the citadel |
| `cabin` | today | `venue.site_cabin` | the bare plot |

- **`world.anchor(id)` answers null** for a place that is not there. `era.state().hidden` lists them.
- Ids of edges, tiles and places never change; `roads.isPermitted` is false and `isConnected` is false for an edge that is gone. All streets but 600 m, service roads mostly, stay connected.
- The outlines are metres from a landmark of the data. Another mask: a row in `MASKS`; `tests/unit/era.world.test.mjs` walks every tile.
- With nothing masked the world is the one of the files, to the byte (tested).

## Cost

Per frame a comparison: a read of the year, of `number()` or `written()` allocates nothing (tested) and takes under 0.1 µs in Node; dates are worked out once a day; the card only while it stands. Dressing for 1987: 0.2 to 0.3 s in Node on the shared machine, once, behind the card or the loading screen; a tile under a millisecond more. Today: nothing is touched.

## Known limits

- The far ground beyond the loaded tiles is one painted picture of today: seen from high up, the motorway shows there as a grey band until its tiles come (some 700 m).
- The ground is today's levelled ground: the plot of the shopping centre is flat, the cuttings and banks of the motorway are finished.
- Streets, blocks of flats and roundabouts that the data cannot date stand in every year.
- The date is not on the display today, as GAME_DESIGN C17 would have it, because the present is to look as it did. On a phone it stands at the foot of the small map: the row of clock and purse has no room for it.
- `heat`, `police` and `activities` still charge and pay the numbers of today, read as escudos (150$00), and their own words say €, until they read `money`.
- The three built missions are of the present: in an earlier year those whose places are missing are not offered.
- A part of 1990 to 1995 or 2009 to 2010 does not exist; such a date belongs to the part before it.

## Tests

`tests/unit/era.state.test.mjs` (dates, money, figures, saving), `era.world.test.mjs` (every tile of the real map in 1987, and today again); `tests/e2e/era.years.mjs` (`ERA_ONLY=desktop|high|phone|numbers|saved`): the bay, the motorway and the shopping centre today, in 1987 and today again, card, date and purse; the year chosen by touch, the game held behind the card, cars and people in 1987 against today; a game of 1987 after a reload; `tests/e2e/era.today.mjs` (`ERA_TIER=low|high`): the six places of `phoneperf.budget` at noon and at night without `era` and with it, calls, triangles and pictures the same. Pictures: `tests/out/era/`.

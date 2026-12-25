# freedrive — free roam

`src/dev/freedrive.js` with `src/dev/struggle.js`, system id `freedrive`, needs `physics`, `vehicles` and `player`; asks `missions`, `traffic`, `environment`, `combat` when they are there. Two things: **the car that waits for the player**, in the story and
without it, and **free roam**, the town as a sandbox: chosen on the title, without story, and nothing of it is saved. Walking, driving, cameras and input belong to `player`, what is to be read to `ui`, people to `peds`. Metres, seconds, radians, m/s.

## Story and free roam

`ctx.game.roaming` (`src/core/game.js`) is true in free roam. The title (`src/ui/menu/screens.js`) has *New game* or *Continue*, *New game* (asks), *Load your save*, **Free roam**, settings, credits, language.

- **Free roam** lays out the town of a new game (`roam()`: `put` of `src/gameplay/save/place.js`), whatever was played before, and plays. While it lasts `missions` offers nothing, and nothing is saved (`game.autosave()` answers false, `save.cannot` is `'roam'`), so the save of the story stays as it is.
- **He begins with every firearm, loaded and put away** (`combat.arsenal`), and has them back after an arrest. Not with `?roam=1`, where the tests begin unarmed; the story begins unarmed, too.
- *Quit to title* and *Continue* (or *New game*) put the story back into the game, without loading the page; *Free roam* chosen again goes on where he was.
- `index.html?roam=1` begins so. The tests do when they run the game's own manifest (`tests/e2e/lib/browser.mjs`); `params: { roam: '0' }` is the game as the player has it.

In the harness: `tests/harness/index.html?sys=physics,debugworld,freedrive,vehicles,characters,player&at=spawn.default`.

## What the player sees

- **The car that waits.** In free roam on `player:spawn`; in the story when the game is played and no mission is under way, and 2.5 s after hospital, arrest, or the end of a mission (as soon as no paper is open): when he is on foot and no vehicle of his stands within 30 m: a red `hatch_a` within 15 m, unlocked (`vehicle.free`: no crime), its place told in a line for 5 s (`ui` shows it as a note, and takes the note away with the line). After a jump on foot, too. **None on the first arrival in the story**: there the first thing he is told is to walk. He asked for nothing, so nothing is said when there is no room for it.
- **The page "Free roam"** of the pause menu, in free roam only (in the story guns lie at the places of `PICKUPS` in `src/content/weapons.js`): *Go to* (15 anchors, `PLACES`), *Have a vehicle brought* (all 19 types), *Have a weapon* (each of `SLOTS` but the fists, into his hand with the rounds of a found one, and *All weapons, full*; only with `combat`), *Time of day* (quarter hours), *Weather* (at once, held for 12 game hours).
  Choosing a place, a vehicle or a weapon goes back to the game. Quality, battery saver, language and "Blood and gore" (page "Weapons") are under "Settings", cameras and head lamps on the player's page "Playing".
- **A jump** takes the vehicle he drives along, to the nearest public lane; on the race track to the anchor itself.
- **Where a vehicle is put** (`kerbSpot`): a free marked or kerb bay, or beside the kerb with the nose in the direction of the traffic, up to 30 m away (15 for the waiting car); his side of the street first, 9 m from junctions and 7 m
  from crossings, where 5.4 m of a two-way street or 3.1 m of a one-way street stay free if there is such a place. Else hard level ground beside him, else lawn or pavement, else the best kerb within 45 m on another level (more than 3 m above or below him, as on the rocks under the sea front of Parede; the line then ends
  "on the road above" or "below"), else nothing and a line that says so. Never where something stands, or where a driver is about to come through.
- **He stays on the ground.** A safety net until `src/player/walker.js` is mended: on ground steeper than about 20° the walker sank with every step and fell out of the world. In every fixed step, whoever is more than 5 cm under
  `world.heightAt` is put back onto it, before his next step (not while he swims or climbs). `freedrive.scene().lifts` counts it. It can go when that count stays 0 at Parede.

## API — `ctx.systems.freedrive`

| member | |
|---|---|
| `car` | `player.vehicle`; null on foot and for two frames during `drive` |
| `waiting` | the Vehicle that waits for him, or null. Its `owner` is `'freedrive'`, `free` is true; once he has sat in it, it is his (`player.lastVehicle`) |
| `bring(type = 'hatch_a', { quiet, asked = true, ground, near, color })` → Vehicle or null | as the page. The one that waited goes, unless he has driven it. `quiet`: no line; `asked: false`: no line when there is no room; `ground`: beside him, not in the street; `near`: m, how far off a place in the street may be. Unknown type: `RangeError` |
| `drive(type = 'hatch_a', { x, y, z, heading }?)` | at the wheel at once: in place of the vehicle he drives (there two frames later), on foot in the nearest free lane, or exactly at the pose |
| `roam()` → Promise of boolean | free roam from the title; false while one is being laid out |
| `goTo(anchorId)` → Promise | as the page; any anchor. Unknown: `RangeError` |

Exports: `PLACES`, `kerbSpots(world, x, z, dims, { y, reach = 45 }) → [{ x, y, z, heading, score }]` (map only, best first; without `y` on every level), `kerbSpot(ctx, x, z, y, heading, dims, { ground, near }) → { x, y, z, heading } | null`.
`driveInput`, `roadSpot`, `freeSpot`, `standHeight`, which were here, are exported by `src/player/index.js`; `framing` and the street sketch are gone.

**Debug commands.** `freedrive.state()` → position, heading, `id`, `type`, `upright` and the vehicle's `state`, **null on foot**; `freedrive.reset()` → the vehicle back on the nearest road, or, on foot, at the wheel of a hatchback in the nearest free lane:
the way for a test to begin in a car; `freedrive.vehicle(type)` = `drive`; `freedrive.bring(type)`; `freedrive.goTo(id)`; `freedrive.scene()` → `{ waiting, lifts }`; `freedrive.roam()`.

**Events** consumed: `player:spawn`, `core:play`, `player:respawn`, `mission:pass`, `mission:leave`, `player:enterVehicle`, `game:teleport`, `i18n:change`. Emitted: none. Strings: namespace `freedrive`, both languages.

**Save** `{ v: 2, gift: { type, color, plate, x, y, z, heading } | null }`: the car that waits, if it is within 90 m at the next start. Version 1, of the build in which free drive owned the car (`{ type, color, view }`), puts the player at the wheel of that vehicle at the saved place.

A waiting car more than 270 m away belongs to nobody, and `traffic` takes it away out of sight.

## Slow machines

At most three fixed steps a frame mean slow motion below twenty frames a second. `Struggle` (`src/dev/struggle.js`) says why, once a session: when the game has run below 15 frames a second for 5 s and the pace keeper has nothing left that it could take without a pause
(on a phone every step of its ladder; elsewhere at once), a note tells him to lower the quality in the pause menu, and `game.offerQuality` puts "Lower quality now" there. On Low it only says that the game runs slower than it should.

## Known limits

- On a beach or a cape the waiting car stands on the ground beside him, up to about 110 m from a road.
- A vehicle at the kerb of a narrow street stands in the way of the traffic, which goes round it where there is room.
- Buses in the old town: `bring` may find no place.

## Tests

`tests/unit/game.freedrive.test.mjs` (kerb places on both maps, waiting car, bringing, changing, saves; at each of the 15 places a car, a motorcycle and twelve ways on foot). `tests/e2e/game.play.mjs` (the first minutes, by keyboard and by thumb on four phone profiles; the opening on the reference phone on High; places on rocks and slopes; motorcycle, three-wheeler, van and bus; sound),
`game.fight.mjs` (each weapon of the page), `game.skeleton.mjs` (controls, touch, gamepad, pause, rescue), `game.freedrive.mjs` (lap, day, tiers, every vehicle, reload). Pictures: `tests/out/game/`.

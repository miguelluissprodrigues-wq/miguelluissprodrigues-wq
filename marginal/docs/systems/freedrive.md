# freedrive — free roam

`src/dev/freedrive.js`, system id `freedrive`, needs `physics`, `vehicles` and `player`; asks `traffic`, `environment`, `characters`, `peds`, `combat` when they are there. What the player
can have without a story yet: a car that waits for him, a vehicle of any type brought to him, a jump to a named place, the hour and the weather, a weapon, and a few
people round the place until `peds` is in the manifest. **Walking, driving, cameras and input belong to `player`, what is to be read to `ui`.** It goes when missions, garage and map offer
all of this. Metres, seconds, radians, m/s.

In the harness: `tests/harness/index.html?sys=physics,debugworld,freedrive,vehicles,characters,player&at=spawn.default`.

## What the player sees

- **The car that waits.** On `player:spawn`, when he is on foot and no vehicle of his stands within 30 m: a red `hatch_a` within 15 m, unlocked (`vehicle.free`: no crime), its place told in a line for 7 s (`ui` shows it as a note, and takes the note away with the line). After a jump on foot, too. He asked for nothing, so nothing is said when there is no room for it.
- **The page "Free roam"** of the pause menu: *Go to* (15 anchors, `PLACES`), *Have a vehicle brought* (all 19 types), *Have a weapon* (each of `SLOTS` but the fists, into his hand with the rounds of a found one; only with `combat`; a new game begins unarmed), *Time of day* (quarter hours), *Weather* (at once, held for 12 game hours).
  Choosing a place, a vehicle or a weapon goes back to the game. Quality, battery saver, language and "Blood and gore" (page "Weapons") are under "Settings", cameras and head lamps on the player's page "Playing".
- **A jump** takes the vehicle he drives along, to the nearest public lane; on the race track to the anchor itself.
- **Where a vehicle is put** (`kerbSpot`): a free marked or kerb bay, or beside the kerb with the nose in the direction of the traffic, up to 30 m away (15 for the waiting car); his side of the street first, 9 m from junctions and 7 m
  from crossings, where 5.4 m of a two-way street or 3.1 m of a one-way street stay free if there is such a place. Else hard level ground beside him, else lawn or pavement, else the best kerb within 45 m on another level (more than 3 m above or below him, as on the rocks under the sea front of Parede; the line then ends
  "on the road above" or "below"), else nothing and a line that says so. Never where something stands, or where a driver is about to come through.
- **He stays on the ground.** A safety net until `src/player/walker.js` is mended: on ground steeper than about 20° the walker sank with every step and fell out of the world. In every fixed step, whoever is more than 5 cm under
  `world.heightAt` is put back onto it, before his next step (not while he swims or climbs). `freedrive.scene().lifts` counts it. It can go when that count stays 0 at Parede.
- **People**, at most 5, 8, 10, 12 from Low to Ultra, 6 to 24 m from where he appears, again after a teleport of more than 150 m. They only stand. None with `peds`.

## API — `ctx.systems.freedrive`

| member | |
|---|---|
| `car` | `player.vehicle`; null on foot and for two frames during `drive` |
| `waiting` | the Vehicle that waits for him, or null. Its `owner` is `'freedrive'`, `free` is true; once he has sat in it, it is his (`player.lastVehicle`) |
| `bring(type = 'hatch_a', { quiet, asked = true, ground, near, color })` → Vehicle or null | as the page. The one that waited goes, unless he has driven it. `quiet`: no line; `asked: false`: no line when there is no room; `ground`: beside him, not in the street; `near`: m, how far off a place in the street may be. Unknown type: `RangeError` |
| `drive(type = 'hatch_a', { x, y, z, heading }?)` | at the wheel at once: in place of the vehicle he drives (there two frames later), on foot in the nearest free lane, or exactly at the pose |
| `goTo(anchorId)` → Promise | as the page; any anchor. Unknown: `RangeError` |

Exports: `PLACES`, `kerbSpots(world, x, z, dims, { y, reach = 45 }) → [{ x, y, z, heading, score }]` (map only, best first; without `y` on every level), `kerbSpot(ctx, x, z, y, heading, dims, { ground, near }) → { x, y, z, heading } | null`.
`driveInput`, `roadSpot`, `freeSpot`, `standHeight`, which were here, are exported by `src/player/index.js`; `framing` and the street sketch are gone.

**Debug commands.** `freedrive.state()` → position, heading, `id`, `type`, `upright` and the vehicle's `state`, **null on foot**; `freedrive.reset()` → the vehicle back on the nearest road, or, on foot, at the wheel of a hatchback in the nearest free lane:
the way for a test to begin in a car; `freedrive.vehicle(type)` = `drive`; `freedrive.bring(type)`; `freedrive.goTo(id)`; `freedrive.scene()` → `{ waiting, people, lifts }`.

**Events** consumed: `player:spawn`, `player:enterVehicle`, `game:teleport`, `i18n:change`. Emitted: none. Strings: namespace `freedrive`, both languages.

**Save** `{ v: 2, gift: { type, color, plate, x, y, z, heading } | null }`: the car that waits, if it is within 90 m at the next start. Version 1, of the build in which free drive owned the car (`{ type, color, view }`), puts the player at the wheel of that vehicle at the saved place.

A waiting car more than 270 m away belongs to nobody, and `traffic` takes it away out of sight.

## Known limits

- The people stand still, and vehicles drive through them.
- On a beach or a cape the waiting car stands on the ground beside him, up to about 110 m from a road.
- A vehicle at the kerb of a narrow street stands in the way of the traffic, which goes round it where there is room.
- Buses in the old town: `bring` may find no place.

## Tests

`tests/unit/game.freedrive.test.mjs` (kerb places on both maps, waiting car, bringing, changing, saves; at each of the 15 places a car, a motorcycle and twelve ways on foot). `tests/e2e/game.play.mjs` (the first minutes, by keyboard and by thumb on four phone profiles; the opening on the reference phone on High; places on rocks and slopes; motorcycle, three-wheeler, van and bus; sound),
`game.fight.mjs` (each weapon of the page), `game.skeleton.mjs` (controls, touch, gamepad, pause, rescue), `game.freedrive.mjs` (lap, day, tiers, every vehicle, reload). Pictures: `tests/out/game/`.

# streets — kerbs, markings, signs, lamps, signals, barriers, decks, rail

`src/world/streets/`, system id `streets`. Draws what stands on the ground along the streets or is painted on it, from the
tile sections `kerbs marks props barriers parking decks rail`, and the light of the lamps at night. No colliders (physics
builds them from the same records and the same builders in `src/world/data`), no strings, no settings, no saved state. All geometry and textures are made in code.
When it exists, `src/dev/streetsketch.js` draws nothing.

Open it: `tests/harness/index.html?sys=physics,environment,post,terrain,ocean,buildings,flora,streets&world=data&at=-30,350&quality=high`.

## API

| member | what |
|---|---|
| `lightsNear(x, z, r, out = [])` → light[] | everything of the streets that gives light within `r` metres (horizontal) among the streamed tiles, dark ones too; refills `out`; brings `on` up to date. See "Lights" |
| `lightsVersion` | number that grows whenever lights came or went with a tile. While it is the same and the place too, the list is the same; only `on` changes |
| `lampsNear(x, z, r, out = [])` → lamp[] | lamp heads within `r` metres (horizontal) among the streamed tiles; refills `out`. Lamp: `{ x, y, z` (head), `foot` (m, height it stands at), `deck` (boolean), `model` (`'lamp' \| 'lampDouble' \| 'lampOld'`), `seed` (0…1), `tint` (0 warm white … 1 sodium) `}`. Shared objects: do not change |
| `signalState(signal, group)` → string | what the lenses show, from `traffic` or the built-in cycle |
| `check()` → string[] | breaches of the hand-over (S5) and pieces nobody owns; `[]` when all is well |
| `count()` | `{ tiles, quads, lamps, props: { stored, drawn, models, calls, triangles, grown }, glow: { used, dropped }, far, paved, solid, panel, gutter, mark, wire, pool, stand, shadow, mid }`; the last ten as `Batch.count()` of buildings. `props.drawn` and `props.models` count what stands in view, near instances and far batch together (worked out when asked), `gutter` and `shadow` missing on Low |

### Lights

One record per lamp head, per lens of a signal head (three for vehicles, two for pedestrians) and per lit face of a bus shelter (both
sides of the poster, and the strip under the roof). The objects are shared and live as long as their tile: do not change them.

| field | unit | what |
|---|---|---|
| `kind`, `model` | | `lamp` (`lamp`, `lampDouble`, `lampOld`), `signal` (`signal`, `signalPed`), `sign` (`busShelter`) |
| `x, y, z`, `foot` | m, world | the source; height its post stands at |
| `dir`, `cone` | unit vector; radians | middle of the beam and half its opening; π: shines all round. Lamps point down, lenses and posters along their front |
| `color` | linear RGB, 0…1 | brightest channel of a lamp is 1; same colours as the lamps, pools and glow in the picture |
| `candela` | cd, along `dir`, at `on` = 1 | on the scale of the scene's point lights (`intensity`): 115 for a street lamp 7.8 m up, 15 and 6 for a lens, 32 for a poster, 35 for the strip |
| `reach` | m | where the light may be cut off |
| `on` | 0…1 | share given now: dusk moment of the lamp, `uNight` for signs, 1 or 0 for a lens (blinking included). Real lights do not lower it: a lamp that holds one of the pool is still listed |
| `seed`, `ref`, `bit` | | for `on`; `ref` = 4 · signal + group, `bit` = lens as in `lensBits` |

Road signs give no light (they reflect); shop windows and shop signs belong to `buildings`, headlamps to `vehicles`.

Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `quality:change`. Emits none. Hook: `preRender` (also while paused).

Pure, three-free exports others may use: `cycleState(kind, group, t)`, `lensBits(state, t)`, `CYCLE` (`signals.js`), `lampOn(seed, night)`
→ 0…1 (`lamps.js`), `mastsOf(world)` (`rail.js`), `columnsUnder(world, decks, i)` → arc lengths (`decks.js`),
`lampLight(lamp)`, `propLights(out, model, x, foot, z, heading, ref)` (`lights.js`), `gatesOf(strip, seed)` (`barriers.js`).

### Needs from others

- `ctx.systems.traffic?.signalState(signal, group)`: index in `roads.signals`, group 0 or 1 for vehicles, 2 for pedestrians. Asked for
  every signal head in view, every frame, so it must be cheap. Answers understood: `red`, `amber` (`yellow`), `green`, `redAmber`,
  `off`, and each with `Blink` or `Flash` at the end (dark in every other half second); `flash`, as `traffic` says of pedestrians, is `greenBlink`. Any other string: dark lenses. Not a string, or no
  `traffic`: the built-in cycle on `ctx.time.now`: junctions 26 s green, 18 s green, 3 s amber and 2 s all red after each, pedestrians with group 1;
  crossings 26 s green, 14 s walk. The last 4 s of a walk are `greenBlink`. Junction signals joined by an edge of at most 30 m share a clock.
- `ctx.systems.ocean?.drawnHeightAt(x, z)`: three points per boat within 400 m. Without it boats lie at the height in the data.
- `ctx.systems.terrain?.surfaceMaterial(null)` with `aSurface` for pavements, decks and ballast; without it a plain colour.
- Boats of venues (`venueBoat`) are left to `landmarks`.

### Debug commands

| command | effect |
|---|---|
| `streets.count`, `streets.check` | as above |
| `streets.show(name = true, on = true)` | the whole system (`true`, `false`), `'props'`, `'roads'`, or one batch: `paved solid panel gutter mark wire pool stand shadow mid`. A batch switched off stays off until it is switched on or the tier crosses Low |
| `streets.gain(pool, halo, walls, heads, lights)` | factors on pools of light, glow, light stored in walls, lamp heads, real lights; no arguments: all 1 |
| `streets.signal(signal, group = 0)` | state name |
| `streets.lamps(x, z, r = 40)` | copies of the lamps there |

## What is drawn

| part | how |
|---|---|
| pavements | ribbon of `buildKerbMesh`, lowered to 2.5 cm at marked crossings (`world/data/kerbdrop.js`, the same for the collider); top in the terrain's own material and in the paving class that lies under it, so that there is no seam; 15 cm granite stone along the edge, a metre each, with its arris worn round (2.5 cm, medium and up); two rows of setts, 25 cm wide, in the gutter where a road runs beside it (batch `gutter`, medium and up); tactile strip on platform edges (a kerb within 3.2 m of a track); the trough between the two ribbons of an island platform (up to 7 m) is paved at the height of the ribbons |
| markings | blended decals, offset −2, −2. Every line, bar and stroke carries its box (`Writer.frame`: ends, width, direction) and is drawn at least a pixel wide and long, fainter by the same share, with soft edges, so far lines stay lines; arrows and give-way triangles are plain polygons. Cuts between records and steps are no ends. Shapes in edge coordinates, cut along the triangles of the 5 m grid so that they lie on the ground exactly. Dash phase counts from s = 0 of the edge. Lines run through a corner of the road in a curve (`linePoint`: up to 9 m before and behind it, at most 0.35 m from the corner; corners under 3° and those at graph nodes stay), and where two one-way carriageways lie on each other their inner edge lines keep 16 cm each side of the middle between them, so they stay a double line and never cross. Zebras, stop and give-way lines keep straight across a bend of the edge (the outline of `buildMarkOutline` bends). On Low: uncut pieces of 4 m, 3.5 cm above the road |
| barriers | walls with coping; garden walls with gates on medium and up: about every 22 m of wall a gate for people and, where there is room, a 3 m one for a car, between pillars with a number tile, barred or closed sheet. All are shut, as the collider is one piece; rubble, hedges, guard rails on posts. A fence under 1.35 m is a railing, a higher one welded mesh; bars are computed as shares of a pixel, so they fade to a veil and do not shimmer |
| decks | `buildDeckMesh`; railings on footbridges; columns under spans over 26 m, never on a way (`world/data/deckcolumns.js`, solid); piers up to 3.2 m wide are planks on piles |
| rail | ballast, sleepers every 0.6 m, rails; masts every 50 m (`world/data/masts.js`, solid; where the track is on a bridge or a carriageway is in the way, up to 22 m before or behind, else none), contact wire, carrier and droppers on tracks of 200 m or more |
| furniture | near the camera one `InstancedMesh` per model, chosen by distance and frustum when the camera has moved; while it stands only signals and boats are looked at, and a buffer goes to the GPU only when something in it has changed. In the distance everything that neither moves nor changes is written once into the batch `stand` (`stands.js`), one draw call: its vertex shader leaves out what is nearer than the near model's reach or beyond its own, by the same measure as `PropMeshes`. Signals, boats and power poles keep an instanced far mesh. First capacities from `manifest.max.quadProps` × the quadrants within reach under 100° of view (`capacities` in `props.js`), a mesh that is full all the same doubles. Models look along −Z; feet within 0.2 m |
| wires | the poles of all streamed tiles are joined, across tile borders, at most two spans a pole: 10 to 75 m, and up to 160 m straight on where the wire clears ground and houses. One piece, worked out anew when a tile with poles comes or goes (job `streets.lines`); the cross-arms turn with it |

- **Main roads that are never missing** (`farroads.js`). All public roads but service roads and alleys (800 km) are kept as ribbons of asphalt, the main ones (260 km: motorway, slip roads, primary to tertiary, the circuit) with the line
  between the directions, lane lines and, on the motorway, edge lines (one job after the start, `streets.roads`, about 0.3 s of script; a piece per quadrant, stretches of a road share their cross-sections, 6 MB on the GPU, no copy in memory; on Low the lined ones only). A piece shows within the LOD1 radius until its quadrant has kerbs and
  markings of its own, and again when that has gone. So a player who is faster than the streaming drives on a road with lines, and roads in the distance have lines, which they had not. The ribbon
  is drawn at order `TERRAIN` − 1, right after the ground (`TERRAIN` − 2), writes no depth and wins over ground up to 3 m nearer (Low 7 m), because the ground of the far field is that coarse. The lines are a rule,
  not the records: up to half a metre beside the real ones, none within 14 m of a junction.
- **What costs nothing.** A batch none of whose pieces is in view is not drawn (`Batch.settle`; those that the paint of cars mirrors only when nothing is shown at all). The shadow batch is not in the picture's list
  (`onlyShadow`, `world/buildings/culling.js`). Panels are drawn in one pass, not two (`forceSinglePass`): three otherwise set up the program twice a frame.
- **LOD.** Quadrant LOD0: everything. Tile LOD1 (batch `mid`): walls and hedges from 0.9 m as one sheet, decks; lamps, power poles, masts and boats are
  instances in the whole ring. No fences, kerbs, marks or track beyond LOD0; power lines fade out by 420 m.
- **Lamps.** `lampOld` (lantern) on plazas, cobbles, gravel, in living streets, alleys and residential streets under 4.3 m, else `lamp`. One tint per
  street name. Each lamp has its own moment at dusk: `lampOn(seed, uNight)`, from 0.1 to 0.64 of `uNight`.
- **Light of a lamp**, by distance: a real point light for the nearest within 55 m of the camera (`pointLights` of the tier, at most 4; none on Low; 115 cd × power);
  a pool draped on the ground in LOD0, which gives way to the real light; a flat tilted pool to the end of the ring; light on walls, props
  and hedges stored per vertex or instance; a glow at every head in view; points for the streets beyond the ring (placed along the
  lit roads by rule, hidden by tile once its own lamps are in).
- Pools multiply the ground in linear light (`DST_COLOR, ONE`); on Low, whose canvas holds finished colours, they are screened.
- Render orders: `gutter` = `gfx.layers.DECAL` − 1, `mark` = `gfx.layers.DECAL`, flat pools 12, pools 13, `panel` 25, shelter glass 26, wires 27, far lamps 40, glow 41.
- Shadows: batch `shadow` of plain sheets and boxes, within the shadow distance + 100 m. Moored boats cast none.

## Tier knobs (`KNOBS` in `index.js`)

| knob | low | medium | high | ultra |
|---|---|---|---|---|
| shader level, relief | 1, no | 2, yes | 2, yes | 2, yes |
| copings, posts, gates, sleeper sides, cut marks (`rich`) | no | yes | yes | yes |
| kerb stones on the tops, round arris, gutter (`stone`) | no | yes | yes | yes |
| cells across a pool | 3 | 6 | 6 | 7 |
| reach of near, far prop meshes (knob `streets.reach`: × 0.7, × 0.45) | 0.45, 0.42 | 0.8, 0.85 | 1, 1 | 1.5, 1.4 |
| sign atlas, anisotropy | 256, 1 | 512, 4 | 512, 4 | 512, 8 |
| lamps with a slot (`glow`) | 2400 | 4500 | 5500 | 8000 |
| far lamps: worst road rank | 4 | 6 | 6 | 6 |

`room` holds the first sizes of the batches in vertices, 4 % above the largest need of the rings on a 125 m grid over the whole map
(High: 374 000 vertices `solid` at (2750, −500)). Holes between pieces can still make a batch compact or grow there.

## Measured

`tests/e2e/streets.data.mjs`, real map, difference to the frame with the system hidden. Six places: station, old town, signal junction, the
Marginal, the densest markings, the most lamps.

| screen | main calls | main triangles | shadow | own memory |
|---|---|---|---|---|
| High, 1280 × 720, noon | 14 to 25 | 52 to 85 k | 2 calls, 15 to 27 k | 26 MB |
| High, 23 h | 18 to 29 | 62 to 115 k | 2 calls, 16 to 28 k | |
| Low, phone 844 × 390, noon | 7 to 17 | 13 to 20 k | none | 8 MB |
| Low, 23 h | 11 to 21 | 15 to 23 k | none | |

`preRender` takes 0.05 to 2 ms on a busy machine with software GL, up to 9 ms in the first frame after a jump.

Uploads: one `InstancedInterleavedBuffer` a model for `aProp` and `aHue`, sent only when something in it has changed, and the matrices apart; the glow of the lamps is one buffer, too. Standing still in town the streets send nothing unless a light changes. The writers
are kept and lend their memory to the batches (`takeSteps(true)`).

Build jobs in Node over the whole map. Every step of the builders on its own, best of three runs: none over 1.5 ms. Whole slices in one run
beside a dozen other processes: 98 % under 2 ms, 99 % under 3 ms, the longest 14 ms; the long ones are not the same from run to run.

## Known limits

- Kerbs drop at marked crossings, not at driveways: the map has no record of those.
- Gates stand where the length of the wall allows, not in front of the doors of the houses; they do not open.
- An island whose ribbons lie in two tiles is not closed.
- The paving class of a pavement is chosen per kerb line at its middle: where a line runs over two classes a patch of the wrong pattern can show.
- 68 of the 346 power poles of the map have no other pole within 160 m to which a wire could go; they stand bare.
- Give-way triangles and arrows are not widened; they can flicker beyond some 150 m.
- On Low lamps do not light vehicles, people or houses (no real lights); the pool on the ground does not reach them.
- Far lamps follow roads, not the lamp records; they jump by a few metres when a tile comes in.
- Not run on a real GPU or phone.

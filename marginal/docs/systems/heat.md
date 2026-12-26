# heat — the alert

`src/gameplay/heat.js`, `src/gameplay/heat/`, numbers in `src/content/police.js`; system id `heat`. Which crimes somebody in authority knows of, the level 0…5, "seen" and
"search", the slips after an arrest or a knock-out. Needs nothing; uses `police player vehicles traffic peds characters economy combat ui map environment` when they are there. Metres, seconds, m/s.
The logic is three-free and runs in Node. Not saved: 0 after loading (DESIGN 4.11). No tier knobs.

| file | what |
|---|---|
| `heat.js` | the system: events, collisions, witnesses, money, slips |
| `heat/state.js` | `HeatState`, the machine; `Reports`, calls that are under way |
| `heat/badge.js` | `Badge`: suspicion and standing, pure |
| `heat/driving.js` | `DrivingWatch`: speeding, wrong side, red lamp, pavement; five looks a second |
| `heat/hud.js`, `strings.js` | alert row, one line, slip and fade as DOM, **only while no system `ui` has the setters**; the blue light always; texts in both languages |

## API — `ctx.systems.heat`

| member | |
|---|---|
| `level` 0…5, `state` `'clear' \| 'seen' \| 'search'`, `bar` 1…0, `zone` `{ x, z, r } \| null`, `last` `{ x, z }`, `mayhem` | read only |
| `arrestable` | a stop now ends in an arrest, not in a word (above level 1, or after a theft or a blow) |
| `add(kind, { x?, z?, seen? })` → level | a crime the police know of. Default: where the player is, reported and not seen. Unknown kind, or a place that is not finite: `RangeError` |
| `sight(seen, x, z)` | for `police`, every tick |
| `clear(reason)` | over at once, down to the floor of a mission. `'arrest'` and `'down'` end floor and lock, too |
| `setFloor(level)` | not below this until `setFloor(0)`; then what is left runs out by the search |
| `lock(level \| null)` | exactly this, whatever happens |
| `respray()` → boolean | new paint: over if nobody sees him and the level is 2 or less. The police do not know the car any more |
| `hide(on)` | in a safehouse: unseen up to level 2 it is over at once, above that the search ends three times as fast |
| `charge(amount, reason)` | `economy.spend(amount, { reason, force: true })`; without a wallet it adds to `owed` (€). Not finite or below 0: `RangeError` |
| `glow(strength, side)` | for `police`: blue light from sirens the camera does not show: at the lower edge of the picture, in the tall layout along both sides, clear of the station card and the hint strip |
| `notice({ kind, value, hint } \| null)` | for `police`, every frame: the panel under the alert row. `kind`: `order` (`value` 1…0, what is left to choose), `flight` (0…1 towards level 2), `armed` (they see a weapon in his hand; no bar), `arrest` (0…1); `hint`: a key of `heat.hint` |
| `ask({ title, text, answers: [{ id, text, hint?, vars? }], value?, done(id) } \| null)`, `asking` | for `police`: a question with at most three answers under the alert row, beside the panel of `notice`; the game goes on. By tap, keys 1 to 3 (read here, core has no action on them), pad. `value` 1…0 is read every frame. Texts are i18n keys |
| `badge`, `setBadge(o \| null, jump?)` | below |
| `say(speakerKey \| null, key, seconds, vars?)` | one line, `vars` for its places (the fine: `{ n, sum }`, `sum` as the year writes it): `ui.subtitle`, else under the alert row |
| `paper({ kind: 'arrest' \| 'hospital', zone, level, amount, weapons }, then)` → Promise | the slip of GAME_DESIGN 7.11, waits for `confirm` or a tap, does `then()` behind a covered picture. **One at a time**: a second waits until the first is over, so never await one inside `then`. Resolves at once, without `then`, when the game goes |

**For missions.** `heat.setFloor(2)` while papers are carried, `setFloor(0)` when delivered; `lock(4)` for the finale. `police.suspend()` keeps everybody away until each caller has released his own.

## Crimes (`CRIMES`)

Every kind has the `level` it raises to by itself, `points` for the mayhem, a `cap`. Mayhem falls by 0.35 a second and carries the alert on: 20 → level 2, 90 → 3, 200 → 4, 380 → 5, never beyond the cap of the crime that did it.

| level | kinds |
|---|---|
| 1 | `speeding wrongWay redLight pavement` (only where a patrol sees it), `parkedCar crash punch carTheft threat`, `policeHit` |
| 2 | `hitAndRun carjack assault failToStop officerPunch` |
| 3 | `policeRammed` (three blows in 45 s), `policeCarTheft officerDown policeWrecked gunfire explosion killing` |
| 4, 5 | by mayhem: some twelve shots, or three officers down |

- **Who knows.** The police see him: at once. Something done to them: at once. Otherwise somebody has to phone: `peds` does that itself (its `crime` comes again with `witnessed: true`); drivers within 48 m and, without `peds`,
  people within 35 m do it here after 3 to 8 s. The call comes to nothing when he is further away than 45 to 260 m by then, by kind (`gone`), whoever makes it: a `crime` with `witnessed: true` counts only within that distance, unless the police see him. Nobody about: nobody knows. The driver of a car he took or hit always phones.
- **`crime` events of others**: `kind` as in the table or in `ALIASES` (`shot`, `melee`, `personDown`, …); an unknown one goes by its `severity` 1…3. Ignored when `by`, `source` or `actor` is an officer, or `npc` is true:
  **who fires a shot for somebody else than the player says so.**
- **Collisions** (`vehicle:impact` of his vehicle): whose speed closed the gap decides whose fault it is. Hit an occupied car and be 45 m off within 25 s without having stood for 2.5 s: `hitAndRun`.
- One kind within 6 s and 30 m is one crime.

Out of a stop (`docs/systems/police.md`): level 1 `carried stolen wanted` (all three end in the bar), level 2 `bribe weapon`, level 3 `body`.

## The badge (docs/STORY.md 6)

`heat.setBadge({ eyes = 0, standing = 40 })` when the lead who carries it is played, `setBadge(null)` when not. While `heat.badge` is there and not suspended, nothing raises the alert (except a floor or a lock of a mission): what would have done so is a deed (`crime`), and `police` treats him as a colleague.

| `heat.badge` | |
|---|---|
| `eyes` 0…5, `quarters` 0…20, `standing` 0…100, `trusted`, `lamp` (three eyes at most), `suspended`, `reasons` | read only |
| `mark(deed, { seen = true, by? })` → eyes | a key of `DEEDS`; deeds with `saw` count only when somebody sees them. Above a standing of 60 an eye takes twice as much |
| `month()` | a month without taking: one eye less, not below two, nothing from four on |
| `back()` | after the suspension: three eyes |
| `serialize()`; `setBadge(data, jump)` | the saga save keeps it (`heat` itself saves nothing); `jump`: into another part, suspicion halved, a third of the standing |

Emitted: `badge:change { eyes, prev, standing, reason, by }`, `badge:suspended {}`. For 6 s after a rise the line under the row says why. **Not here:** the row of eyes (`ui`), the slip of the suspension and the days it takes, the month's sum (`economy`), rounds missing from a report.

## What he reads

Under the alert row, whoever draws that (`#heat-box`, both layouts): for 6 s after each rise **why** ("Alert 2: You did not stop", `heat.why.<kind>`), then while they see him from level 2 on that he has to get out of their sight (with a weapon in his hand: or put it away), and while they search **how many seconds** out of sight are left (at the pace inside the circle).

Where this box lies on the lesson "how to shoot" of `combat` (a phone held sideways), the lesson is out of sight as long as the box has something to say: `heat` sets `data-heat-over` on `#ui`; its own clock runs on.
Above it the panel of `notice`. The blow and the bump at a police car are no arrest at level 1 any more (`arrest: true` is left for `carTheft` and `threat`).

## Seen and search

Seen while any officer has sight of him; 1 s without: search. The zone is a circle round where they saw him last, 90 to 300 m by level, and shrinks to 35 % while the bar drains: 14, 20, 26, 42, 60 s, × 0.75 inside the zone, × 1.5 outside. Empty: 0 (or the floor). Seen again: the bar is full.

## Events

Emitted: `heat:change { level, prev, reason }` (reason: a kind, `escaped respray safehouse warning arrest down floor lock debug`), `heat:state { state }`, `heat:crime { kind, x, z, seen, level }` (every crime that counts), `heat:report { kind, x, z }` (a call has come through),
`crime { kind, x, z, severity: 2, witnessed: true }` for `policeRammed officerDown policeWrecked policeCarTheft`. Offences in traffic and small bumps are **not** sent as `crime`: `traffic` lets every driver within 45 m flee from any `crime`.

Consumed: `crime`, `vehicle:impact`, `vehicle:wrecked`, `player:down`, `game:ready`, `game:teleport`.

**Knocked out**, while there is no `combat` and nobody has set `player.autoRespawn` false: alert over, €200, the discharge slip, `respawn.hospital`. With `combat` that is its part: `heat.paper({ kind: 'hospital', … }, then)` is there for it. **While `police.arresting` is true a `player:down` is nobody's business** but that of the police: `heat` ignores it, `combat` has to, too; he wakes before the station.

## What it calls in others

`ui.setHeat({ level, seen, progress })`, `ui.setSearchZone(zone | null)` eight times a second and at a change of state, `ui.subtitle`, `ui.slip` (`docs/systems/ui.md`); the same two setters of `map` when it has them.

## Debug commands

`heat.state()`, `heat.set(level, seen?)`, `heat.add(kind, o?)`, `heat.lock(level | null)`, `heat.slip('arrest' | 'hospital')`.

## Known limits

- Limits of speed are those of the map; where it has none 50 km/h.
- A lamp counts as run when he passes its line on the way he faces and it was red for a quarter of a second before; turning off right before the line is not looked at.
- Blows with fists hit nobody but officers until `combat` exists.
- Without `ui` the line stands under the row in both layouts and can cover one line of a mission.

## Tests

`tests/unit/heat.state.test.mjs`, `tests/unit/police.mind.test.mjs` (the badge), `tests/unit/police.system.test.mjs` (both systems on real physics), `tests/e2e/heat.game.mjs` (each beat in the game; phones), `tests/e2e/heat.chance.mjs` (order, bar, breaking away, countdown, by keys and by thumb), `tests/e2e/heat.pursuit.mjs` (five minutes, costs). Pictures: `tests/out/heat/`.

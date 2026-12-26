# missions — the story, and the wallet

`src/gameplay/missions/`, content in `src/content/missions/` and `src/content/dialogue/`; system id `missions`. The wallet is `src/gameplay/economy/index.js`, id `economy` (last section).
Needs `player vehicles physics`; uses `characters ui economy traffic police heat environment audio nav peds landmarks` when they are there. Metres, seconds, radians (compass bearings), euros.

| file | what |
|---|---|
| `index.js` | the system: who has a job, one mission under way, its end, the log, saving, debug commands |
| `run.js` | `Run`: steps in order, clauses beside them, checkpoints; pure |
| `verbs.js`, `clauses.js` | what a step asks (`VERBS`), what runs beside steps (`CLAUSES`); pure |
| `talk.js`, `hints.js` | lines one after the other; the controls taught for the device in use; pure |
| `validate.js` | finds faults in content; pure |
| `stage.js` | everything a mission asks of the game: vehicles, people, black, hour |
| `spots.js` | places by rule on the map; pure |
| `actors.js`, `guide.js`, `marks.js`, `shot.js`, `screen.js` | people of the story; marker and way; ring, arrow, crates, cones; camera of a talk; black, choice, sheet |
| `archive.js` | the eight tiles |
| `things.js`, `names.js` | what a step puts down: tin, hat, coat, letter, chairs, tender |
| `../save/saga.js` | what the saga keeps for each lead: pure |
| content: `flags.js` | the six flags of part I, what they start and what they fix |
| content: `strings.saga.js`, `CAST_SAGA`, `DIALOGUE_SAGA` | words and people of part I |

## API — `ctx.systems.missions`

| member | |
|---|---|
| `start(id, { step?, bag?, exact? })` → Promise | begins, from the checkpoint at or before `step`; `exact`: that very step. Gives up what was under way. Unknown id or step: `RangeError` |
| `retry()`, `leave()` | from the last checkpoint; give up |
| `current` | `{ id, step, state }` or null; `state`: `wait` (black) `play` `failed` |
| `done`, `waiting`, `unlocked`, `tiles`, `flags` | ids done, ids that wait for him, what is open (`safehouse jobs nigel`), tiles read, choices as `{ '<mission>.<flag>': answer }` |
| `saga` | below, "The saga" |
| `log()` | for the phone, the missions of the story that is being told: `[{ id, number, chapter, title, told, state: 'done' \| 'now' \| 'open' \| 'later', seconds?, money? }]`, title and told as i18n keys |

**Events.** `mission:start { id, step }`, `mission:step { id, step }`, `mission:checkpoint { id, step }`, `mission:fail { id, step, reason }`, `mission:pass { id, seconds, money, bonus, unlocks }`, `mission:leave { id }`, `mission:tile { id, read, of }`.
Consumed: `game:ready core:play player:down player:respawn police:arrest vehicle:impact tile:enter i18n:change`.

**Flow.** A mission with `start.auto` begins by itself when the game is played within 70 m of its start and it is his turn; the others wait at `start.at` with a marker, their giver standing there (within 130 m), and the prompt "Talk: …", not while there is an alert.
A failure shows the postcard with the reason; Retry goes to the last checkpoint, Leave gives up. After the hospital or an arrest the paper of those comes first. The end pays, heals, unlocks, shows the postcard and saves. Played again it pays half.
While a mission with `police: false` runs `police.suspend` is held; with `police: 'calm'` only as long as there is no alert (no patrols that merely drive about; a crime brings them as ever). Heat floor and traffic density that a step asked for go back at the end.
**Free roam** (`ctx.game.roaming`): nothing begins, nobody has a job, the store stays shut; the tiles can be read.
**Safehouse:** after mission 1 "Rest and save" before the store on the quay (heals; `save.save()`, else `game.autosave()`); the marker `home`. Also saved at each checkpoint and at the end of a mission.
**Card of a success:** the money; the time, with the conditions met and, as "Missed: …", those that were not; what is open now.
**Log:** page `missions` of the pause menu (`ui.addPage`, else `shell.page`): under way, done (play again), waiting (show the way), tiles.

**Save** `{ v: 1, done: { id: { seconds, money } }, flags, tiles, hints, saga?, now?: { id, step, bag } }`; `bag` = clauses, seconds, clock, notes, flags of the checkpoint. A save, a lost graphics context or a change of tier across Low goes on at the last checkpoint. A place that cannot be loaded behind the black is tried three times; a cut then goes on where he is. A start or a return to a checkpoint keeps the checkpoint, reports to `debug` and asks with a card (`missions.fail.place`) whether to try again; Leave gives it up. A save written while a mission is still loading holds the checkpoint it loads. `deserialize` in a running game ends what is under way and withdraws offers and the store before it takes the new state. A save without this part begins the story if he stands near the station, else mission 1 waits there.

## Writing a mission

A plain object in `src/content/missions/`, listed in its `index.js`; words in `strings.js` (`<mission>.title`, `.told`, `.<step>`) and lines in `src/content/dialogue/<mission>.js`, both languages. Ids never change.

```js
export default {
  id: 'carga', number: 2, chapter: 1, picture: 'fortunata' /* card of brand */, after: ['regresso'], pay: 300, police: false | 'calm'?,
  start: { at: spot, who: 'ze' }, unlocks: ['jobs'],
  vehicles: { van: { type: 'van_a', color, plate, name: 'missions.car.van', speed? } },
  steps: [{ id: 'layby', do: 'handover', vehicle: 'van', with: 'xana', to: spot, …common }],
  bonus: [{ clause: 'fish', least: 0.8, money: 100, text }, { under: 300, money: 50, text }],
};
```

**Common to all steps:** `checkpoint: { at | in: vehicleKey, vehicles?: { key: spot }, time?, weather?, heat?, traffic? }` (where he stands when he begins here; the first step needs one; **every vehicle that later steps use must be in it**), `actors: { who: { at: spot, walk? } | { in: vehicle, seat } }` (`walk`: whoever is there already goes there, straight on, up to 30 m), `gone: [who]`,
`vehicles: { key: spot }` and `drivers: { key: { at: spot } }` (put there now), `begin: { name: clause }`, `end: [name]`, `say: lines` (beside the game), `hints: [id]`, `world: { time?, weather?, heat?, traffic? }`, `caption` (words in the black before a checkpoint), `next: stepId | 'end'`, `quiet` (no objective),
`flags: { name: answer }` (written when the step begins; a checkpoint keeps them), `things: { name: spot | { at, after: s } }` (lie there until the end or `gone`; also after a restart), `stage: { crime: { at, npc: true }, drive: { vehicle: [spots] } }` (what he only watches: shots that nobody reports, a driver who goes off).
`actors` also takes `{ out: vehicle }` (beside its driver's door; behind the player's when that one is more than 24 m away) and `{ trail: true }` (comes along on foot). `drivers: { key: { at, tail?: m, lamp?: s, dark? } }`: he comes along so far behind, his blue lamp burns after so many seconds, no head lamps. `gone` also takes a driver or a thing.

**Lines** are `'<who>.<id>'`, letters only, or `{ line, voice: 'phone' | 'radio' }` for somebody who is not there, or `{ line, by: '<mission>.<flag>', is: { answer: line } }`: another line after an answer, the built one for whoever never gave it.

**Of a mission of the saga**: `part` 1…5, `lead`, `date` (set at every checkpoint and cut through `ctx.era.set`, within the part; `checkpoint.date` for another one), `fails: { strayed wrecked caught struck down arrested: text }` (its own words; with `struck` a person on foot whom he hurts ends it), `radio: lines` (after the postcard), `closes: true` (the card of the end of a part), `clock` (how fast the hours go, 1 as ever: a dawn has to last a mission). `pay` and bonus are in the money of the year.

**Places (`spot`)**: an anchor id, or `{ anchor, right?, ahead?, face?, loose? }` in its frame (`loose`: the nearest clear ground), `{ lane, toward? }` in the nearest lane (`toward` an anchor: on the side from which that is soonest reached), `{ kerb, reach?, right?, ahead? }` where a vehicle can stand, `{ from, toward, on, aside? }` on the way the streets make between two anchors, `on` metres along it and `aside` to its right (a `lane` takes `right ahead face`, too), `{ sand, right?, ahead?, face? }` the wet edge of the nearest beach, `{ shore, right?, ahead? }` the nearest dry ground, looking at the water, `{ behind }` metres behind him on the streets. What is `loose` depends on what stands there, and only the tile knows that: people brought before it is loaded are placed again when it is (`Stage.settle`; at once in the dark or out of sight, else they walk the step). Things that `landmarks` puts down are not in the map: keep clear of them by hand.

| verb | needs | is |
|---|---|---|
| `go` | `to`; `by: 'foot' \| 'any'`, `vehicle`, `r`, `stop` | to a place, in a certain vehicle; stands there unless `stop: false`. More than 220 m from the vehicle: lost |
| `enter`, `leave`, `halt`, `wait` | `vehicle`; –; `vehicle`, `seconds`, `show`, `within`, `else`; `seconds`, `show` | `show`: an arrow over somebody to look at meanwhile. `within`, `else`: he has so many seconds to stand (the clock is on the card); who still drives then goes to step `else`, who stands has stopped in time |
| `talk` | `with`, `lines` | goes to him, then a scene: controls away, own camera, any tap or key goes on. With `comes: true, vehicle, side: 'left' \| 'right'` the other one walks to that front window and the player stays at the wheel; who finds no way within 9 s is there when the picture opens; who drives off sends him back |
| `load` | `vehicle`, `pile`, `count`; `unload` | carries things one by one |
| `handover` | `vehicle`, `with`, `to`; `seconds`, `lines` | stand still; he comes to the tail and takes it (waited for 8 s at most) |
| `pickup` | `at`; `item`, `prompt` | |
| `escape` | `from` or `heat: true`; `vehicle`, `far`, `seconds`, `easier`, `mild`, `until`, `signal` | all of them `far` away for `seconds`; boxed in for 4.5 s fails; after `easier` seconds they slow down. `mild`: they do not ram, the first sits on his bumper; `until`: after so many seconds they let him go; `signal`: the first gives two long flashes and a short one |
| `follow` | `target`, `route`; `near`, `far`, `speed`, `grace` | keeps his distance until the target has gone its way |
| `race`, `lap` | `gates`, `rivals`; `gates`, `under`; `laps`, `place`, `tries` | gates in order, before the others; a time from line to line |
| `stop` | `target`, `to`; `speed`, `least` | its health to `least` before it is there |
| `sneak` | `to`, `guards: [{ route, range, angle, speed? }]` | past cones; one second in full view fails, crouched they see half as far |
| `choice` | `ask`, `options: [{ id, text, then? }]`, `flag`, `look: 'stop'` | the answer goes to `flags`; `look: 'stop'`: on the slip of a stop, with name, plate and date |
| `cut` | `to` (as a checkpoint); `caption` | black, and it is later |

| clause | | |
|---|---|---|
| `timer` | `seconds` or `par: { from, to, factor, plus }`, `fail`; `stops`, `least` | `par`: the time the streets take × `factor`. A checkpoint gives back at least what the rest of the way takes (`stops`: the steps of `par.to`), else `least` (60 s) |
| `care` | `vehicle`, `kind: cargo \| comfort \| paint`, `label`, `fail`; `hurts`, `ease` | blows and hard driving; numbers in `CARE`. All blows of one crash within half a second count as the worst of them. After a restart at least 35 %. `ease`: a factor on every loss |
| `protect` | `vehicle`, `label`, `fail`; `least` | |

A new verb: an entry of `VERBS` with `args` (for the validator) and `create(o, run)` → `tick(h)` true when done, `target()`, `hud()`, `skip()`, `end()`, `impact()`. The unit test fails until it is tested.

**The validator** runs at boot on localhost (its findings are errors of the page) and in `missions.run.test.mjs`: unknown verbs, clauses, arguments, anchors, people, vehicles, hints, missing words in either language, steps nobody reaches, no end, vehicles missing after a restart. In a world without the real anchors these are not asked for.

## The saga

STORY 2, 4, 7. The present is `MISSIONS` (part 5, the street); the parts before it are `SAGA`. Only missions of the part that `era` says, of the lead that is played, and of a story that was begun are offered and logged. In free roam nothing is, but for a **trial**.

`ctx.systems.missions.saga`:

| member | |
|---|---|
| `begin(lead, part, { mission?, step?, anew? })` → Promise | tells that story: puts the purse of the one he leaves away, sets the year (the card of the part, the world built anew), gives him the purse he has there, starts `mission`, or the first that is not done when it begins by itself. `anew`: what he did in that part is forgotten. `begin('street', 5)`: back to today. In free roam it is a trial: his save is not touched, nothing is kept. No such story yet (all of the badge): `RangeError` |
| `lead`, `part`, `begun`, `trial`, `finished(lead?)` | |
| `debt`, `account` (contos), `marbles` (Zé owes Lápis), `standing`, `suspicion` | figures of the story being told |
| `flag(id)` → answer or default, `chose(id)`, `stance(of)` | `stance('patrols')`: `'remember'` or null; `'fortunata'`: `'owes' 'cold'`; `'oldtown'`: `'warm' 'cold'`; `'gouveia' 'vintem' 'quarter'` wait for the badge |
| `inheritance()` | `{ debt, account, standing, marbles }` of part I with the default for whatever was not played: for the parts after it |

`start(id)` of a mission of another year does the same by itself. **For the title** (cold open, choice of the lead): `begin('street', 1, { anew: true })` is all it needs.
**A way in today**: pause menu, page Free roam or Missions, rows "The saga" (free roam only): part I from the start, or one mission by itself. In a story of the past: the debt, the marbles, "Back to today".

**Saved** as `saga` in the part of `missions`, only once a story was begun or as a trial (else the save is, byte for byte, the one it was): `{ v: 1, lead, marbles, trial?, leads: { street: { part, finished, debt, purses }, badge: { part, finished, account, standing, suspicion, purses } } }`; `part` the last one reached, `purses` by part `{ money, currency }`. The alert is not saved. A version nobody can read: the present, with one error in the log.
**Flags** (`flags.js`): each answer moves at most one figure, says at most one word about somebody and changes at most one line of the present; each has a default. `validate` checks all of it, and that the missions write every answer. Played again with another answer the figures follow the new one.
A flag that was never answered gives the present its built lines; `nevoeiro.paga` has a line for both answers, so that whoever chose the default by playing hears of it, too.

### Part I, the street: what differs from the sheets of STORY 4

Where the measured road or the built verbs said otherwise the data was changed and the sheet's intent kept.

| | sheet | here | why |
|---|---|---|---|
| all | Rocha is `rocha` | cast key `lapis`; Zé `zeNovo`, Fortunata `fortunataNova`, Nigel `nigelNovo` | the plain keys are the people of the present, who look and sound older |
| all | the card shows a picture of the cast | the flat view of the bay | the pictures of `brand` show them old |
| all | the hours run as ever | `clock` 0.3, 0.35, 0.1 | an hour of the game is two minutes: the dawn of `nevoeiro` would be noon at the beach |
| all | cars of the time | van, saloon, off-roader, pickup of today in the colours of the sheet; the unmarked car in the livery of the detectives | nothing of 1987 is modelled yet |
| `vespera` | `MID` and `FRONT` by `meet.station` and `meet.sprint_start` | 560 m and 960 m along the way from the kiosk to the garage | the station lies off that way, and the nearest lane to `sprint_start` is one that leads elsewhere |
| | 1.9 km | 2.7 km | one-way streets round the hill |
| | the van at the kerb by the kiosk | in the lane, nose to the way out | there it stands the other way round, and the detour goes over the head of the bay |
| | the jeep at `meet.station` | 85 m behind him | 250 m away it would have lost him at once |
| | the unmarked car chases until it is lost | lets him go after 24 s | that is what the lines say; it would else be a race against a friend |
| | the lorry with the chairs in the lane | half on the pavement, the chairs beside it | the lane is the only one: the traffic of the whole seafront would stand behind it for ever |
| `latas` | `shots`: `halt`, 4 s | `wait`, 4 s, the arrow over the guard | she shouts "Go!": whoever obeys must not be kept |
| | Lápis lets him go after 8 s | slower after 8 s, gone after 14 s | the three lines take that long |
| | 2.6 km | 3.8 km | as measured |
| `nevoeiro` | `SAND` = `{ shore: 'venue.nortada' }` | `{ sand: 'venue.nortada' }` | `shore` is the anchor itself, 12 m above the water |
| | the Purser gets into the van and talks there | he talks at the passenger's window, then sits beside him | nobody in a closed vehicle is drawn on Low: it would be a talk with an empty van |
| | Rocha walks out of the fog at his line | he stands there in the fog | lines give no cues to people |
| | hat, coat and letter on a wall | on three low stones at the edge of the viewpoint | the data has no wall there |
| | the hat goes into the sea | it stays until the card | no clip |
| closing | the card «A transportar» | the postcard says what is owed: debt and marbles | the cards of the parts belong to the cold open |

**What each still wants** (by whoever owns it): the kiosk of 1987 with its black telephone, garlands and grills; a white-over-dark patrol car, a canvas-topped 4×4, a flat-bed lorry, a van lettered VALORES, two old dark saloons, black plates; Zé's own look and moustache for the player (`player` has one body, Tico's); a body for both passengers on Low; a suitcase to carry; clips for handing something over and tearing a paper; the two-tone horn; a filter for the telephone and the radio (`speech` carries `through: 'phone' | 'radio'`); `run` and `ran`: patrols that remember the van until the end of part I (`saga.stance('patrols')`).

## Debug commands

`missions.list()` (`*`: has a checkpoint), `missions.start(id, step?, exact?)`, `skip()`, `next()` (line), `fail(reason?)`, `retry()`, `leave()`, `pass(id)` (counts as done), `state()`, `volumes(id | null)` (rings at all its places), `validate()`, `offers()`, `saga()`, `begin(lead?, part?, o?)` (part I anew), `way()`, `tile(id)`, `spots()`, `heads()` (in a talk: where both heads are in the picture, −1…1, `clear`: metres by which the line of sight passes the other person, and `facing`; else null).

## Tiers and cost

No knobs: one ring or one arrow, at most five people of the story (made with `hero: true` of `characters`: each has a mesh of its own up to 40 m, on Low about 2.2 k triangles, beside the two near people Low has otherwise), one mesh for the eight tiles (one call), the crates of a pile (one call each, three in chapter 1). The logic runs once a picture; objective, marker and way ten times a second. A way is worked out by a job (`missions.way`, one candidate a slice) when the goal changes or he is 28 m off it, at most every 2.5 s.
Measured on Low, real map, software rendering on a busy machine, no throttling: `update` 0.02 to 0.04 ms a frame on average, 95 % within 0.1; single frames of up to 16 ms fell on different frames in each run and matched no work of the system. Not measured on a phone or at 4× throttling.

## The archive

Interactables at eight anchors (`missions.spots()`), `content/missions/archive.js`; pictures drawn in code. Checked on 25 December 2026, two independent sources each:

| tile | facts | sources |
|---|---|---|
| `notes1925` | 200 000 notes of 500 escudos, London, forged contract, twin numbers, December 1925 | [Wikipedia: Alves dos Reis](https://en.wikipedia.org/wiki/Alves_dos_Reis), [Infopédia](https://www.infopedia.pt/$alves-dos-reis), [Portugal Resident](https://www.portugalresident.com/alves-reis-and-the-banknote-crisis-of-1925/) |
| `telhado` | band in the north, banished to Angola, died there in 1875 (Infopédia: date unknown) | [Wikipedia](https://en.wikipedia.org/wiki/Jos%C3%A9_do_Telhado), [Diário de Notícias](https://www.dn.pt/lusa/ze-do-telhado-ainda-e-recordado-no-interior-de-angola-mais-de-100-anos-depois-8639008.html), [Estação Científica (UNIFAP)](https://periodicos.unifap.br/estacaocientifica/article/download/1744/1196/5344) |
| `aqueduct` | from Galicia, executed on 19 February 1841 (hanged by most sources, beheaded by the second: the manner is left out); the deaths at the aqueduct are disputed | [Wikipedia](https://en.wikipedia.org/wiki/Diogo_Alves), [Diário de Notícias](https://www.dn.pt/arquivo/diario-de-noticias/diogo-alves-o-serial-killer-galego-do-aqueduto-das-aguas-livres-9294521.html) |
| `alba1580` | landing near Cascais, Diogo de Meneses executed (beheaded or hanged: sources differ, left out, as is the day, 2 August) | [Câmara de Cascais](https://www.cascais.pt/sites/default/files/anexos/gerais/new/invasao_espanhola.pdf), [Infopédia](https://www.infopedia.pt/artigos/$d.-diogo-de-meneses), [CHAM, NOVA](https://eve.fcsh.unl.pt/index.php/en/people/dom-diogo-menezes-1580) |
| `english1589` | Drake and Norris, Peniche to Lisbon, back to the fleet at Cascais | [World History Encyclopedia](https://www.worldhistory.org/Drake-Norris_Expedition/), [Wikipedia: English Armada](https://en.wikipedia.org/wiki/English_Armada) |
| `king1908` | the royal family in the citadel from 1870, Carlos at sea, 1 February 1908, republic in 1910 | [Câmara de Cascais](https://www.cascais.pt/sites/default/files/anexos/gerais/new/rota_dcarlos_ingles_final_low.pdf), [Wikipedia: Lisbon Regicide](https://en.wikipedia.org/wiki/Lisbon_Regicide), [Infopédia](https://www.infopedia.pt/$regicidio) |
| `estoril` | neutral ground: refugees, exiled royalty, agents of both sides, waiting for ships | [Câmara de Cascais](https://www.cascais.pt/sites/default/files/anexos/gerais/new/cascais_porto_de_abrigo_numa_europa_em_guerra_0.pdf), [Diário de Notícias](https://www.dn.pt/arquivo/diario-de-noticias/refugiados-em-portugal-4955411.html), [History Hit](https://www.historyhit.com/locations/hotel-palacio-estoril/) |
| `wolfram` | sold to both sides at high prices, all exports stopped in June 1944 | [US National Archives](https://www.archives.gov/research/holocaust/finding-aid/civilian/rg-84-portugal.html), [Hansard, 7 June 1944](https://api.parliament.uk/historic-hansard/commons/1944/jun/07/portuguese-wolfram-export-prohibition) |

The ninth candidate, the "people's banker" of the 1980s, is left out: she cannot be told about without alluding to a real person who died after 1960.

## Wallet — `ctx.systems.economy`

`money` (whole euros, never below 0), `add(amount, reason)` → the new sum, `can(amount)`, `spend(amount, reason | { reason, force })` → whether all of it was paid (`force`: takes what there is; fines). Not finite or negative: `RangeError`. Event `money:change { money, delta, reason }`. Saved `{ v: 1, money }`. Commands `economy.money()`, `economy.add(n)`.

## The picture of a talk

`shot.js`: when he has come to a stand (0.7 s at most), of some 70 places round the two it takes the one from which both are seen (nothing solid between), neither of the two before the other (the line of sight passes him by 0.5 m), no head behind the parts of the display that show (asked of the page once a talk; if need be both stand lower in the picture), from low, for the parasols have no colliders, with the smallest field of view that holds both, preferring the other one's face; on an upright phone that is over Tico's shoulder. If they stand nearer than 1.1 m the other one stands back to 1.5 m at that cut. It turns to who speaks only as far as both stay in the picture, and holds the heads a little under the middle, below map and clock. Without a place of that kind the player's camera stays.

## Needs from others

- `voices.js`: the people of part I (`CAST_SAGA`), with pace and voice as STORY 3 has them. Then `CAST_SAGA` and `DIALOGUE_SAGA` can go into `CAST` and `DIALOGUE`. Until then they speak with voices drawn for strangers, the sex by chance for who is only heard.
- `voice`: `begin()` of a line that nobody can speak must clear `line.soon`, or going on by hand reports `Cannot read properties of null (reading 'speak')` a quarter of a second later. `missions.saga.mjs` puts that in for itself while the file has not got it.
- `player`: another body for another lead (`character` is made once, `preset: 'tico'`).
- `freedrive`: its page is given the rows "The saga" by wrapping its `rows`, as `voice` does with the page of the sound; a way to add rows would be better.
- `save.js`: the safehouse of part I (the kiosk): saving by hand asks for `venue.mare_store`, which is not there before 1999.

- `landmarks` in the manifest: the kiosk, the store and Nigel's boat are drawn by it; without it people stand in an empty square.
- `freedrive`: no waiting car on the first arrival (`missions.current`), or the first thing a new player is told is not to walk.
- `nav.guide('mission', { x, z, y, foot } | null)` → `{ distance }`: as soon as it exists the way is drawn by it, until then `guide.js` does.
- `ui.notify` has no way to take a note down: the cards of control lessons go through `shell.line('missions.lesson')`, which `ui` turns into notes and drops with the line.
- `characters`: a clip for carrying (`aim` is used).

## Known limits

- People of the story walk in straight lines and have no collider.
- `race lap sneak protect`, the alert part of `escape`, and `unload` are tested alone with a stand-in for the game; no mission uses them on the real streets. `follow stop pickup choice escape` are played there by `missions.streets.mjs`.
- The two stories of the saga share one `now`: whoever begins the other one gives up the mission under way.
- **Differs from GAME_DESIGN 3:** Nigel waits on the quay at the head of a marina pontoon, some 100 m from his boat, not on the pontoon. The planks carry people, but nobody gets on and off them safely: the ramp from the pontoon of his boat to the quay is up to 50° steep, so that Tico slides back, falls and lands in hospital (played in the story test); the next pontoon has a gap of about a metre before the bank, which only a jump crosses. Once the world has gangways there, change `BOAT` and `HERE` in `ingles.js`.
- A passenger in a closed vehicle is not drawn on Low.
- `traffic`'s scripted driver: two of them nose to nose on a narrow road mirror each other, and he backs up at up to 9 m/s without looking for walls. The test's pilot suffers from it, a player does not; for his sake mission 2 is `police: 'calm'`.

## Tests

`tests/unit/missions.{verbs,run}.test.mjs` (stand-in: `missions.stand-in.mjs`), `missions.spots.test.mjs`, `missions.shot.test.mjs` (the picture of a talk, who is man and woman), `missions.system.test.mjs`, `missions.saga.test.mjs` (the sheets, the rule of inheritance, what a lead holds); `tests/e2e/missions.story.mjs` (chapter 1 from beginning to end; `MISSIONS=…` some, `MISSIONS_CARS` density of the traffic, `MISSIONS_WITH=peds` more systems, `MISSIONS_LANG`; one unplanned failure a mission is printed as `MISHAP` and taken up again, a second is an error), `missions.talks.mjs` (every talk, upright and wide, walked up to from `WAYS` sides: both heads in the picture, neither behind the other nor behind the display), `missions.phone.mjs`. `missions.saga.mjs` (part I from beginning to end; both answers, both ways at the lamp, every way to fail, on the phone by thumb: see its head), `missions.streets.mjs`. `missions.pilot.mjs` plays. Pictures: `tests/out/missions/`.

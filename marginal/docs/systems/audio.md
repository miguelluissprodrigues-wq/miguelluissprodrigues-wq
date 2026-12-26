# audio — the sound engine and all synthesised sound

`src/audio/` except `radio/`, system id `audio`. One `AudioContext`; no file, no recording, no worklet, no worker: every sound is computed
from seeds into an `AudioBuffer` and played with native nodes. Runs alone or with anything; every peer is null-checked. Where sound is
missing or refused the system does nothing and the game plays on.

Units: metres, seconds, m/s, Hz; `gain` is a factor (1 = as made), `pitch` a factor of the playing speed. World axes as DESIGN 3.

| file | what |
|---|---|
| `index.js` | the system: context, settings, events, frame; `TIERS`, `SETTINGS`, `volume`, `impactSound` |
| `unlock.js` | the machine that starts the context and wakes it again; `EVENTS`, `Unlock` |
| `route.js` | how the sound leaves the page: `Route`, `CHOICES`, `silence` |
| `diagnose.js` | test sound, level meter and the lines of the Sound page: `chime`, `Meter`, `report`, `Panel` |
| `graph.js` | the mixing desk (buses, compressor, last stage) |
| `voices.js` | voices with a place: strips, stealing, distance, side, Doppler; `Listener` |
| `cars.js` | `OwnCar` (full model), `OtherCars` (cheap ones), horns and sirens |
| `ambience.js` | `Place` (what is around), `ambienceMix` (the table), `Beds`, `Moments` |
| `steps.js`, `town.js` | steps of people; church bells, train, signals for people on foot |
| `workshop.js` | where sounds and the notes of the radio are made: `Workshop`, `makerOf(ctx)`; see "Where sounds are made" |
| `bank/index.js` | `SOUNDS`, `render`, `Bank`; tables in `bank/{road,town,nature,interface,engines}.js` |
| `synth/*.js` | the toolkit, see "For the radio" |

## Where sounds are made

Sounds, engine loops and the notes, pieces and hall of the radio are made in slices by **one workshop with a queue of its own** (`workshop.js`), which `audio` drives in its
`frame` hook; not by `ctx.scheduler`. On a slow phone the scheduler's queue is never empty while the player moves, and sound stood behind the map: measured at
4× slower than the build machine, 27 of 120 sounds were there after three minutes, and the radio had not played a note.

- The workshop gets a **share of the time by the clock**, not so many ms a frame: 10 % while somebody waits for the sound (`NOW`), 7 % for the first minute's (`SOON`), 4 % for a
  station that is set but not heard (`LATER`), 2.5 % for rare ones (`IDLE`); three times that while the scheduler has nothing to do, never over 5 ms a frame. In a menu and behind the title 9 ms a
  frame. A slice that took longer than the share is taken off the next frames. When everything is made it costs nothing: nothing is made twice.
- What is asked for while it still waits moves up (`hurry`): a loop that should sound, the station he turns to.
- What nobody may miss in the first minute (`BEGIN` in `bank/index.js`: steps, door, starter, horn, rolling and skidding tyres, buttons; rank `BEGINNING`) goes before all else and has 6 ms of a frame while the
  loading screen shows. With them comes the engine of the car that stands there when a game begins (`FIRST_CAR`, with the loops of the tier: `engineFor`). On foot the engine of the nearest vehicle within 16 m is made too, so that it is there at the first turn of the key.
- The next list (`FIRST`) is what somebody hears who walks off and takes a car; dear sounds that only some places have (`murmur`, `lap`, `wave`) come after it, or when the
  place asks for them.
- `tone` reads its sine from a table, and plucked partials end 87 dB down instead of being computed on: `murmur` 265 → 128 ms, `ui.passed` 293 → 25, `ui.failed` 75 → 13, a horn 33 → 14 (Node, busy
  machine, best of four). The difference to the sounds of before is 90 dB below them.
- With a scheduler that only runs when told (`flush()`, in tests) the jobs go there, so tests decide when sounds are made.

## Start, phones, interruptions

- **The context is made in the first gesture** (`pointerup`, `touchend`, `click` or `keydown` anywhere), so in practice in the tap on Play or before it. Until then
  `audio.context` is null. `audio:start { context }` is sent when it exists. Sounds and context outlive a change of tier across Low; the
  sound goes on without another tap.
- Starting, waking, the ring/silent switch and interruptions are the work of `unlock.js` and `route.js`: section **iPhone**.
- Any sample rate: buffers have rates of their own and the browser converts.
- Paused, in the title and while loading, everything but `ui` and `music` fades to nothing (70 ms) and does no work.

## iPhone

The owner heard nothing on an iPhone 15 Pro Max, in the web view of an app that shows the game in a sandboxed frame of another origin. Nobody who wrote this could hear or see an
iPhone. **That phone has no ring/silent switch**: since the iPhone 15 Pro an Action button and *Silent Mode* take its place (Control Center; a crossed-out bell in the status bar). For the sound of a page both are the same thing, and
"silent mode" below means either. What follows is read from WebKit's source and from reports; **"tested" below means: in Chromium, or against stand-ins.**

### What WebKit does

1. **The likeliest cause.** WebAudio alone gives a page the *ambient* session, which the ring/silent switch mutes; an audible `<audio>` or `<video>` anywhere in the page gives it *playback*,
   which the switch does not touch (`MediaSessionManagerCocoa::updateSessionState` [1]; bug 237322 [2]). `navigator.audioSession.type = 'playback'` overrides that (Safari 16.4 by the
   compatibility data [3], iOS 17 by the comment that closed the bug [2]). **But in a frame that has no `microphone` permissions policy the setter returns without doing anything
   and without an error, and the getter says `auto`** (`DOMAudioSession::setType` [4], in the branches of iOS 16.4, 17, 18 and 26 and on the main branch; commit 841d41b [5]). By default that
   policy is given to the page's own origin only, so a frame of another origin has it only from `allow="microphone"` on the `<iframe>`, which this game cannot set. The build that the owner played
   set the type and never read it back.
2. **Gestures.** `resume()` and `play()` need the transient activation of the document of the frame (`shouldDocumentAllowWebAudioToAutoPlay` [6], `Document::processingUserGestureForMedia` [7]). A tap in the frame gives it; `touchend`,
   `pointerup`, `click` and `keydown` count, `touchstart` and `pointerdown` do not (reported, [8]). A context that may not run yet keeps the promise of `resume()` open for ever: nothing may wait for it.
3. **Interruptions.** A call, an alarm or a change of app gives the state `interrupted`, and a context in a web view may not wake by itself (bug 240646 [9], open when read).
4. **Media.** A `data:` or `blob:` file needs `media-src` in the host's content policy; `srcObject` loads nothing and is not subject to it. The simulated host allows both kinds of file (tested); the real policy was not seen.

[1] github.com/WebKit/WebKit `Source/WebCore/platform/audio/cocoa/MediaSessionManagerCocoa.mm`, branches `safari-7616`, `-7624` and `main`. [2] bugs.webkit.org 237322, through reports that quote it. [3] github.com/mdn/browser-compat-data `api/AudioSession.json`.
[4] `Source/WebCore/Modules/audiosession/DOMAudioSession.cpp`, branches `safari-7615`, `-7616`, `-7618`, `-7621`, `-7624`, `main`; the policy: `html/FeaturePolicy.cpp`. [5] github.com/WebKit/WebKit/commit/841d41b575bcfd5c59e96ca4d6417ee1a5ea6f7f, "Limit DOMAudioSession to third-party iframes having microphone access"; the same met
in practice: github.com/Hemocione/hemocione-app/pull/90. [6] `Modules/webaudio/AudioContext.cpp`. [7] `dom/Document.cpp`. [8] github.com/SirBastion2/Shattered/pull/14. [9] bugs.webkit.org 240646. The silent looping element as a way round, and its marks on the lock screen: github.com/swevans/unmute.

### What the game does

**`Unlock`** (`unlock.js`). In the call stack of every event above, while the page is visible: ask for the session, make the context (with options, then without), start a buffer of one sample, `resume()`, start the way out, build the mixing desk. `unlocked` is true
only when the context's **clock was seen to move**. When everything runs a gesture costs a comparison. A context that does not run 1.5 s after it was asked is asked again in the next gesture, in the one after switched off and on, then replaced; one that says `running`
while its clock stands is switched off and on, then replaced. `interrupted` or `suspended` in a visible page: `resume()` at once, and in the next gesture. Errors never leave it; the last one is on the Sound page. A mixing desk that cannot be built is tried without reverb, and
without any the test sound still plays.

**`Route`** (`route.js`), the first that works:

| way | when | what | cost |
|---|---|---|---|
| `session` | the type was set **and reads back** as `playback` | straight to the destination | music of other apps stops |
| `beside` | an iPhone or iPad without that | straight to the destination, and beside it a silent `<audio>` in a loop, made here (4 s, 64 KB; `data:`, if refused `blob:`) | as above; the lock screen may show a player; no latency |
| `through` | the files are refused or stand still | the sound itself through `createMediaStreamDestination()` into an `<audio>` | as above; some latency (not measured on a phone), clicks when the phone is overloaded |
| `direct` | all refused, not an iPhone, the player respects silent mode, or the sound is switched off | straight to the destination | silent mode mutes the game |

An element counts only when its clock was seen to move; one that stands for 3 s while the context runs is dropped for the next kind (while the context does not run, nothing is held against it). A kind that only stood still is tried again in the first gesture after an interruption or after the page was hidden, and, when no element plays,
after 30 s, then 2, 8, 32 minutes; one that was refused, only by *try another way*, by the silent mode setting, or in a new visit. Until the stream is known to play the sound goes straight out as well, and again as soon as it is paused. The element stands while the page is hidden. `beside` comes before
`through`, although `through` needs no file, because its failure costs only silent mode, not the sound; and it is the one with years of use.
**While Sound is off** no element plays and the session is `ambient`, so that the player's own music goes on; both come back when it is switched on, and for the test sound until the page closes.

### The Sound page (Pause, Settings, Sound; Pause, Sound while there is no `ui`)

It opens with the two buttons side by side and the lines under them; on a wide phone all of that fits on the first screen. **Test sound**: two notes, C5 and G5, in the tap, past all volumes and the mixing desk. **I hear nothing: try another way**: the next way out (`beside`, `through`, `direct`, `auto`), kept for the next visit, with the test sound over it; it switches *Respect silent mode* off first. **Respect silent mode** (iPhone and iPad; setting `audio.follow`).
Under the buttons, three times a second: **the last test** (`not tested yet`; `played, peak −9 dB, 12 s ago` and the way it took; `played, level not measured`; `NOT PLAYED, the engine stands`; `FAILED`), which stays until the next one, sound engine (state, sample rate, number of contexts if more than one), clock, silent mode (the session, and whether the player chose to respect it), way out (`chosen by you` only while the choice is in effect) and what failed, the event that started it (the first in which the browser says that the player acts), level of the last second behind all volumes, volume, last error, system and version.

**Which cause was it?** Let the owner leave the phone as it was, open the page, tap **Test sound**, take a screenshot at any time after the notes, and say (1) whether the two notes were heard and (2) whether the crossed-out bell showed in the status bar or Silent Mode was on in Control Center (on
models before the iPhone 15 Pro: where the switch stood). Read the line **Last test**; `Level, last second` is empty again two or three seconds after the notes, because a paused game is silent, and proves nothing by itself. A page that says `not tested yet` has to be taken again.

| cause | what the game does now | what the page shows |
|---|---|---|
| 1. Silent mode: the session could not be switched | `beside`, else `through` | `Silent mode: session refused, it stays "auto"` (or `not available`), `Last test: played, peak −9 dB, … · straight, silent player beside it`, clock moves. **Notes heard with silent mode on: it was this.** Not heard: tap *try another way* once (`through a media player`); heard then: the silent player did not move the session |
| 2. The context never runs | asks again in every gesture, off and on, then a new context | `Sound engine: suspended` or `interrupted`, `Clock: not running` or `STANDS STILL`, `Last test: NOT PLAYED, the engine stands`, `Started by: nothing yet`; `#2` and more after several taps |
| 3. It runs, and its output goes nowhere | the game cannot notice it. *Try another way* leads the sound through a media player, which has an output of its own | engine `running`, clock moves, `Last test: played, peak −9 dB`, no error, and **no notes with silent mode off and the volume up**. (`peak −∞ dB` would mean that the browser's engine runs and makes nothing: not one of the four, a fault inside WebAudio.) Heard after *try another way*: it was this |
| 4. Something throws in the start | caught at each step; the test sound needs only a context | `Last error: ` with the step: `context`, `desk`, `resume`, `way out`, `start`, `frame`, `test`, `player data` and so on; `Last test: FAILED` when not even the notes could be made. Test notes heard but no game: `desk` or `frame` |

A session line `session "playback": it does not matter` with notes heard means that the frame has the policy after all and the switch was not the cause, unless something else changed. `Volume: … sound is switched off` is the fifth, trivial cause.

### WebAudio calls checked against Safari

By reading, against Safari 16.4 and later (PHONE.md 1). No method on the start path is missing there. Not in Safari: `cancelAndHoldAtTime` (tested for in `synth/notes.js`, `cancelScheduledValues` instead); `audioSession` before 16.4. Handled although Safari has them, each with a unit test that takes it away: options of the constructor,
the prefix `webkit`, `createStereoPanner` (all in the middle), `createConvolver` (no reverb), `createMediaStreamDestination`, `getFloatTimeDomainData` (bytes), events of the context, `userActivation`, media elements. Without `createWaveShaper` or `createDynamicsCompressor` there is no mixing desk, only the test sound and the error. The buffer of the reverb has the
sample rate of the context, as WebKit demands (another rate throws); all other buffers have 16 to 32 kHz, which it takes. `AudioBuffer` as a constructor is needed (Safari 14.1).

### Not verified

Everything that only an iPhone can tell: that `beside` and `through` are heard in silent mode inside this app; that `data:` media pass the real host's policy; what the lock screen shows; how the context comes back after a call; latency of `through`. The surest cure is outside the game: `allow="microphone; autoplay"` on the host's frame makes `session` work (it gives the
policy, not the microphone).

## API — `ctx.systems.audio`

| member | |
|---|---|
| `play(name, { position?, x?, y?, z?, gain = 1, pitch = 1, delay = 0, wet = 0, bus?, priority?, seconds?, vehicle? })` → `{ stop() }` or null | once. `position` is `{ x, y, z }` or `[x, y, z]`; without one the sound has no place; without `y` it is at the height of the ears. Null when it is too far, not made yet, less important than what plays, or the sound is off. An endless name plays for `seconds` (1); `'alarm'` with `vehicle` sounds from that vehicle for `seconds` (13), once, however often it is asked for. An unknown name gives null, is listed in `stats().unknown` and warned of on localhost |
| `loop(name, { the same })` → handle | `handle.set({ position \| x, y, z, vx, vz, gain, pitch })`, `handle.stop(fade = 0.08)`, `handle.alive`. Works at any time, also before the start; out of earshot it costs nothing. `vx, vz`: velocity, for the pitch of what passes. **Stop it**, or it goes on for ever |
| `step({ position, speed = 1.4, surface?, gain? })` | one footstep; `surface` a surface class or `'wood'`, default: looked up |
| `attachVehicle(vehicle, { player: true })`, `attachVehicle(null)` | which vehicle has the full model. Not needed when `player.vehicle` (or `freedrive.car`) exists: read every frame. Other vehicles need no call: they are found in `vehicles.list`. An attached vehicle that despawns is forgotten |
| `setListenerInterior(amount \| null)` | 0 outside … 1 in a closed cabin: dulls the world, lets the rain drum. Default null: 1 while the camera is within the body of the player's vehicle |
| `duck(amount, seconds = 1)` | lowers the world and the music by `amount` 0…1 (dialogue: 0.55); `Infinity` until the next call |
| `bus(name)` | `GainNode` of `player vehicles world ambience ui music`, and `master`; null before the start; unknown: `RangeError` |
| `context`, `now()`, `running`, `start()` | the `AudioContext` or null; its clock; is anything heard; start or wake (inside a gesture) |
| `nodes`, `room` | counted node factory of this context; input of the street reverb (null on Low) |
| `names`, `stats()` | all names; `{ engines: the engines that are made, state: 'none' \| 'refused' \| 'waiting' \| the context's, unlocked, stuck, way, session, by, error, sources, limit, highest, nodes, made, loops, started, stolen, missed, sounds, pending, making, making_ms, longest, megabytes, ms, unknown }`; `making`: jobs in the workshop, those of the radio included, `making_ms` spent there so far, `longest` its longest slice, ms |

**Settings** (`ctx.config`, saved): `audio.master` 0.9, `audio.effects` 0.9, `audio.music` 0.75 (0…1; gain = v^1.7), `audio.on` true (the mute: false silences everything and leaves the volumes as they are), `audio.muteUnfocused` true (computers only: silent while the window has
no focus), `audio.follow` false (true: silent mode of an iPhone silences the game), `audio.route` `'auto'` (or `'beside'`, `'through'`, `'direct'`: the way out that the player chose). They are on the page "Sound" of core's pause menu (`shell.page('audio')`); `ui` takes the page over as it is.

**Events.** Emitted: `audio:start { context }`. Consumed, so **do not play these yourself**: `vehicle:impact` (blow by change of speed and kind, once per pair; `other.kind` `'character'` a thud;
downward normal a landing), `vehicle:wrecked`, `player:enterVehicle` (door shut, starter unless somebody else drove it within the last 20 s), `player:exitVehicle` (door open, shut 0.95 s later), `player:land { speed, water }` (landing with a step on that ground, or a splash), `player:alarm { vehicle }` (13 s, or until the vehicle despawns or its hazard lamps, once on, stay dark for 0.5 s; `play('alarm', { vehicle })` beside it is the same alarm), `traffic:horn`, `time:hour` (bells, only when the clock came to the hour by itself: not after `setTime` or `skip`),
`ui:notify` (postcard), `money:change`, `heat:change` upwards (alert), `quality:change`, `config:change`, `core:play`, `game:ready`, `game:teleport`, `vehicle:despawn`. Until a system `ui` exists the buttons of core's menus click.

**Debug commands:** `audio.stats()`, `.names()`, `.play(name, o)`, `.place()` (surroundings and mix), `.own()` (engine, blend, tyres), `.others()`, `.voices()`, `.tally()` (starts per sound), `.level()` → `{ peak, rms }` of the output.

## Needs from others

- `player`: `vehicle` (null on foot) and `character` (a Character in the scene, moved by its `object3D.position`): steps then come by themselves, from the phase of the gait (`character.anim.phase`; a foot strikes at 0 and
  0.5), `jump` from the clip, strokes from the clips `swim` and `tread`, landings from `player:land` (the clip `land` without that event sounds, too: down from a wall, out of a car). Else call `step`. Emit `player:enterVehicle` when the driver sits, `player:exitVehicle` when the door opens. `setListenerInterior(1)` in a cockpit view if the camera is not within the body.
- `peds.list`: `x y z speed character`, as it has it. `traffic`: `trains()`, `signalState(signal, 2)`, `traffic:horn`, as it has them.
- `police`, ambulances: `vehicle.input.lights.siren = true` is enough. The pattern goes by `spec.service`. `combat`: `play('shot.pistol', { position, wet: 0.3 })`.
- A vehicle counts as running when `state.rpm > 0`, not wrecked, not `parked`, and it has a `driver`, throttle or speed.

## What is heard

**The player's vehicle.** Engine loops for 3 to 5 speeds between idle and 90 % of the redline, all started at one moment and always turned by the same factor, so they share one crank angle and blend without a beat;
each loop has two channels, load and closed throttle. Throttle cut in gear changes, limiter, pops on the over-run (`coupe super classic moto`), misfires below 55 % health, starter, silence when wrecked or drowned. Tyres by `wheels[].surface`:
smooth, wet, setts, gravel, soft; slides by `slide` and load: squeal, wet hiss, scrub; thumps from the speed of `travel`; wind; horn; indicator relay; reverse whine; brake squeak, air brake of the bus; rain on the roof; scraping; splash and gurgle.

| class | engine | | class | engine |
|---|---|---|---|---|
| city | 3 cylinders | | van, minibus, pickup | 4, rough diesel |
| hatch | 4 | | bus | 6, large diesel with a fan |
| sedan, estate, suv | 4, car diesel | | tuktuk | 1, each stroke heard |
| coupe | 8 in a vee, uneven | | scooter | 1, small, belt whine |
| super | 10, even, high | | moto | 2, firing at 0 and 270° |
| classic | 4, carburettors | | | |

**Other vehicles**: the 2 to 4 most audible within 135 m: engine (1 or 2 loops), tyre noise, side, distance, Doppler. **Loops and shots** go through strips: level `ref / distance` beyond `ref`, nothing beyond `max`; the higher the distance the duller.
When strips run out, the lowest `level × priority` gives way with a 12 ms fade.

**Ambience**, five looks a second at the world data round the camera (sea within 700 m, plants within 85 m where both the cover raster and `surfaceAt` say so, cafés and squares within 130 m, nearest large road): `ambienceMix(place, sky)` is a pure table, tested.

| bed | where, when |
|---|---|
| `surf` | towards the open sea by `ocean.exposureAt`, more in wind, up to 800 m; in the bay never below 0.12 within 180 m, gone at 420 m; `lap` in the bay, strong up to 75 m, gone at 240 m; single `wave`s break on the nearest shore every 5 to 15 s |
| `hum` | large roads, by the hour (peaks 8:30, 18:20); `murmur` cafés and squares, most at 20:30, with `clatter` at the tables |
| `cicadas` | plants, 10 to 20 h, clear and dry, away from the sea; `crickets` plants, night; both down to 40 % between cafés and squares |
| `wind` | wind speed, open places and heights; `pines` woods; `rain`; `thunder` in showers; `gull`s by day within 420 m of the sea |

`bell.church`: at each full hour from 8 to 22 the two nearest of 44 churches within 1 km; a new hour ends the strokes of the last one. `train`, `train.brake`, `crossing.go` and `.wait` (nearest signal within 34 m) with `traffic`.

## Tier knobs (`TIERS` in `index.js`)

| | low | medium | high, ultra |
|---|---|---|---|
| `voices`: most sources at once, all parts together | 24 | 34 | 40 |
| own car: engine `layers`, their rate | 3, 24 kHz | 4, 32 kHz | 5, 32 kHz |
| other `cars` × (engine loops + tyres) | 2 × 2 | 3 × 3 | 4 × 3 |
| `beds`, strips for the rest (`shots`, 2 of them for fades) | 4, 8 | 6, 10 | 7, 11 |
| `walkers` whose steps are heard; reverb | 2, no | 3, yes | 4, yes |

## Sounds

`∞`: endless (`loop`); ×n takes; reach: `ref`–`max` in m; the numbers are those of the buffer itself: peak, RMS (of a single sound: its loudest tenth of a second), octave with the most power in Hz, share between 300 Hz and 8 kHz, which is what a telephone gives back.

| name | s | reach | peak | RMS | octave | phone |
|---|---|---|---|---|---|---|
| `roll.asphalt` | ∞ | 6–120 | 0.67 | 0.16 | 630–1250 | 83 % |
| `roll.wet` | ∞ | 6–120 | 0.64 | 0.16 | 2500–5000 | 91 % |
| `roll.cobble` | ∞ | 6–120 | 0.94 | 0.20 | 80–160 | 45 % |
| `roll.gravel` | ∞ | 6–120 | 0.95 | 0.17 | 160–315 | 42 % |
| `roll.soft` | ∞ | 6–120 | 0.69 | 0.16 | 315–630 | 55 % |
| `wind.car` | ∞ | 6–120 | 0.63 | 0.15 | 315–630 | 81 % |
| `skid.hard` | ∞ | 8–160 | 0.36 | 0.18 | 630–1250 | 99 % |
| `skid.wet` | ∞ | 6–120 | 0.58 | 0.15 | 1250–2500 | 100 % |
| `skid.loose` | ∞ | 6–120 | 0.90 | 0.18 | 1250–2500 | 85 % |
| `scrape` | ∞ | 8–140 | 0.83 | 0.17 | 1250–2500 | 90 % |
| `whine` | ∞ | 6–120 | 0.30 | 0.14 | 315–630 | 100 % |
| `roof` | ∞ | 6–120 | 0.95 | 0.16 | 630–1250 | 90 % |
| `gurgle` | ∞ | 6–60 | 0.67 | 0.15 | 315–630 | 82 % |
| `rotor` | ∞ | 45–900 | 0.94 | 0.18 | 20–80 | 22 % |
| `horn.city` | ∞ | 10–260 | 0.82 | 0.20 | 1250–2500 | 100 % |
| `horn.car` | ∞ | 10–260 | 0.70 | 0.20 | 1250–2500 | 100 % |
| `horn.sport` | ∞ | 10–260 | 0.62 | 0.20 | 1250–2500 | 100 % |
| `horn.old` | ∞ | 10–260 | 0.71 | 0.20 | 315–630 | 100 % |
| `horn.van` | ∞ | 10–260 | 0.75 | 0.20 | 1250–2500 | 100 % |
| `horn.bus` | ∞ | 10–260 | 0.76 | 0.20 | 1250–2500 | 80 % |
| `horn.small` | ∞ | 10–260 | 0.76 | 0.20 | 1250–2500 | 100 % |
| `horn.moto` | ∞ | 10–260 | 0.72 | 0.20 | 1250–2500 | 100 % |
| `siren.glide` | ∞ | 16–700 | 0.40 | 0.20 | 630–1250 | 100 % |
| `siren.steps` | ∞ | 16–700 | 0.40 | 0.20 | 315–630 | 100 % |
| `alarm` | ∞ | 10–280 | 0.30 | 0.15 | 630–1250 | 100 % |
| `tick` | 0.1 | 6–90 | 0.70 | 0.06 | 1250–2500 | 86 % |
| `tock` | 0.1 | 6–90 | 0.42 | 0.04 | 1250–2500 | 87 % |
| `door.open` | 0.6 | 6–45 | 0.75 | 0.09 | 315–630 | 94 % |
| `door.close` | 0.5 | 6–60 | 0.85 | 0.13 | 80–160 | 22 % |
| `door.van` | 0.5 | 6–70 | 0.85 | 0.14 | 20–80 | 23 % |
| `door.locked` | 0.3 | 6–30 | 0.60 | 0.06 | 315–630 | 93 % |
| `stand` | 0.4 | 6–30 | 0.60 | 0.08 | 315–630 | 94 % |
| `glassbreak` | 0.9 | 6–90 | 0.92 | 0.45 | 5000–12000 | 73 % |
| `starter` | 0.6 | 6–50 | 0.70 | 0.18 | 160–315 | 51 % |
| `starter.small` | 0.5 | 6–40 | 0.71 | 0.19 | 315–630 | 88 % |
| `starter.big` | 0.8 | 6–60 | 0.68 | 0.19 | 80–160 | 35 % |
| `gear` | 0.1 | 6–90 | 0.46 | 0.07 | 160–315 | 28 % |
| `pop` ×3 | 0.2 | 6–140 | 0.85 | 0.11 | 80–160 | 39 % |
| `cough` ×2 | 0.4 | 6–90 | 0.75 | 0.11 | 315–630 | 36 % |
| `puff` | 0.3 | 6–40 | 0.60 | 0.17 | 2500–5000 | 81 % |
| `airbrake` | 0.7 | 6–70 | 0.70 | 0.19 | 5000–12000 | 46 % |
| `squeak` ×2 | 0.6 | 6–45 | 0.50 | 0.24 | 1250–2500 | 100 % |
| `impact.light` ×3 | 0.3 | 6–110 | 0.92 | 0.43 | 80–160 | 23 % |
| `impact.metal` ×3 | 0.8 | 9–200 | 0.92 | 0.43 | 80–160 | 46 % |
| `impact.heavy` ×2 | 1.4 | 12–320 | 0.92 | 0.47 | 2500–5000 | 68 % |
| `impact.body` ×2 | 0.4 | 6–70 | 0.85 | 0.19 | 160–315 | 38 % |
| `impact.prop` ×3 | 0.8 | 6–100 | 0.80 | 0.13 | 315–630 | 95 % |
| `thump` ×3 | 0.2 | 6–45 | 0.73 | 0.11 | 20–80 | 20 % |
| `splash` ×2 | 1.5 | 6–130 | 0.85 | 0.26 | 5000–12000 | 74 % |
| `step.hard` ×4 | 0.3 | 3–24 | 0.70 | 0.08 | 2500–5000 | 79 % |
| `step.stone` ×4 | 0.3 | 3–24 | 0.70 | 0.07 | 2500–5000 | 80 % |
| `step.sand` ×4 | 0.3 | 3–24 | 0.70 | 0.12 | 1250–2500 | 92 % |
| `step.grass` ×4 | 0.3 | 3–24 | 0.70 | 0.11 | 2500–5000 | 91 % |
| `step.gravel` ×4 | 0.3 | 3–24 | 0.70 | 0.13 | 2500–5000 | 93 % |
| `step.wood` ×4 | 0.3 | 3–24 | 0.70 | 0.13 | 80–160 | 21 % |
| `step.water` ×4 | 0.5 | 3–24 | 0.70 | 0.17 | 1250–2500 | 90 % |
| `stroke` ×4 | 0.7 | 3–30 | 0.60 | 0.16 | 1250–2500 | 92 % |
| `cloth` ×3 | 0.3 | 4–12 | 0.40 | 0.10 | 1250–2500 | 97 % |
| `land` ×2 | 0.3 | 4–30 | 0.70 | 0.14 | 20–80 | 50 % |
| `punch` ×2 | 0.2 | 4–40 | 0.80 | 0.12 | 80–160 | 30 % |
| `swing` | 0.3 | 4–15 | 0.50 | 0.15 | 2500–5000 | 87 % |
| `shot.pistol` ×2 | 0.9 | 14–500 | 0.95 | 0.49 | 80–160 | 38 % |
| `shot.revolver` ×2 | 1.1 | 15–550 | 0.95 | 0.53 | 80–160 | 38 % |
| `shot.smg` ×3 | 0.5 | 13–450 | 0.95 | 0.45 | 80–160 | 34 % |
| `shot.shotgun` ×2 | 1.4 | 17–600 | 0.95 | 0.60 | 20–80 | 44 % |
| `shot.rifle` ×2 | 1.6 | 18–700 | 0.95 | 0.55 | 80–160 | 59 % |
| `reload` | 1.0 | 4–20 | 0.60 | 0.06 | 630–1250 | 77 % |
| `empty` | 0.2 | 4–15 | 0.60 | 0.06 | 630–1250 | 91 % |
| `ricochet` ×2 | 0.5 | 4–70 | 0.60 | 0.19 | 1250–2500 | 96 % |
| `shout` ×3 | 0.4 | 5–70 | 0.75 | 0.21 | 630–1250 | 95 % |
| `hurt` ×2 | 0.3 | 4–45 | 0.75 | 0.23 | 315–630 | 97 % |
| `whistle` | 0.8 | 8–140 | 0.60 | 0.38 | 1250–2500 | 100 % |
| `bell` | 7.5 | 10–200 | 0.70 | 0.18 | 630–1250 | 100 % |
| `bell.church` | 4.6 | 45–1100 | 0.80 | 0.25 | 315–630 | 71 % |
| `clatter` ×4 | 0.9 | 5–60 | 0.60 | 0.12 | 2500–5000 | 94 % |
| `crossing.go` | ∞ | 3–32 | 0.40 | 0.17 | 630–1250 | 100 % |
| `crossing.wait` | ∞ | 2.5–18 | 0.40 | 0.05 | 630–1250 | 100 % |
| `train` | ∞ | 16–420 | 0.65 | 0.18 | 160–315 | 33 % |
| `train.brake` | 3.4 | 14–250 | 0.50 | 0.18 | 1250–2500 | 90 % |
| `murmur` | ∞ | 6–120 | 0.74 | 0.13 | 315–630 | 91 % |
| `hum` | ∞ | 6–120 | 0.60 | 0.14 | 80–160 | 15 % |
| `surf` | ∞ | 6–120 | 0.76 | 0.16 | 160–315 | 26 % |
| `lap` | ∞ | 6–120 | 0.60 | 0.12 | 2500–5000 | 87 % |
| `wind` | ∞ | 6–120 | 0.80 | 0.15 | 315–630 | 60 % |
| `pines` | ∞ | 6–120 | 0.53 | 0.12 | 1250–2500 | 100 % |
| `rain` | ∞ | 6–120 | 0.82 | 0.14 | 2500–5000 | 96 % |
| `cicadas` | ∞ | 6–120 | 0.65 | 0.10 | 2500–5000 | 100 % |
| `crickets` | ∞ | 6–120 | 0.48 | 0.06 | 2500–5000 | 99 % |
| `wave` ×3 | 5.2 | 22–420 | 0.80 | 0.27 | 20–80 | 54 % |
| `gull` ×5 | 1.4 | 22–320 | 0.60 | 0.43 | 1250–2500 | 99 % |
| `thunder` ×2 | 7.0 | 500–9000 | 0.85 | 0.27 | 20–80 | 10 % |
| `ui.move` | 0.1 | – | 0.30 | 0.06 | 630–1250 | 100 % |
| `ui.confirm` | 0.4 | – | 0.50 | 0.16 | 630–1250 | 100 % |
| `ui.back` | 0.4 | – | 0.50 | 0.16 | 315–630 | 100 % |
| `ui.error` | 0.3 | – | 0.50 | 0.15 | 315–630 | 100 % |
| `ui.postcard` | 0.8 | – | 0.50 | 0.16 | 630–1250 | 98 % |
| `ui.ping` | 0.7 | – | 0.50 | 0.19 | 1250–2500 | 100 % |
| `ui.save` | 0.8 | – | 0.50 | 0.16 | 630–1250 | 100 % |
| `ui.money` | 0.4 | – | 0.40 | 0.12 | 2500–5000 | 100 % |
| `ui.alert` | 0.7 | – | 0.50 | 0.17 | 315–630 | 100 % |
| `ui.passed` | 2.9 | – | 0.65 | 0.22 | 630–1250 | 84 % |
| `ui.failed` | 2.2 | – | 0.60 | 0.19 | 160–315 | 37 % |
| `ui.arrested` | 0.9 | – | 0.70 | 0.16 | 80–160 | 22 % |

## For the radio (`src/audio/radio/`): the toolkit

```js
const { audio } = ctx.systems; let nodes; let bus;
const begin = () => { nodes = audio.nodes; bus = audio.bus('music'); };              // again after every audio:start
if (audio?.context) begin(); ctx.events.on('audio:start', begin);
const drum = await renderOffline(0.5, 32000, 1, (n, out) => playTone(n, out, { at: 0, duration: 0.1, freq: 50, glide: { from: 160, time: 0.06 }, release: 0.3, wave: 'sine', gain: 0.9 }));
playBuffer(nodes, bus, { buffer: drum, at: audio.now() + 0.1, gain: 0.8 });          // schedule 0.1 to 0.3 s ahead, from frame()
```

- The volume of the setting and the duck lie behind `bus('music')`; do not touch them. The bus is **not** silent in a pause: the radio decides. Music buses go to the common compressor: keep the sum near RMS 0.12, peaks under 0.6.
- `frame(rdt)` runs in pauses and in the title, and stops when the page is hidden: there the context stands, too, so `now()` stays with what was scheduled. After `audio:start` with another context all nodes of the old one are dead.
- Voices of the radio are on top of the limits above: at most 12 sources on Low, 24 else (own proposal; PHONE.md has no number). Render drums and chords into buffers.
- On a tier change across Low all systems are disposed and made again; keep the state of the station in `serialize`.

`synth/nodes.js`: `new Nodes(context)` — `gain(v)`, `filter(type, f, q, dB)`, `panner(v)`, `splitter(n)`, `delay(most)`, `convolver(buffer)` (an echo of another sample rate than the context's is brought to it: a convolver would refuse it), `compressor(o)`, `shaper(curve)`, `source(buffer, { loop, rate })`, `oscillator(type | PeriodicWave, f)`,
`drop(...nodes)` (stops and disconnects), counts `live`, `made`, `sources`. `new Glide(param, tau = 0.03, eps = 0.004)` — `to(value, now, tau?)` without clicks, nothing for a change below `eps`; `set(value)` at once.

`synth/notes.js` (each voice disconnects itself when it has ended; returns `{ end, stop(at) }`):

- `playTone(nodes, dest, { at, duration, freq, wave = 'triangle', gain = 0.2, attack = 0.005, decay = 0.1, sustain = 0.7, release = 0.1, detune: [cents, …], glide: { from, time }, vibrato: { rate, cents, delay }, cutoff, q, filter = 'lowpass', sweep, sweepTime, pan, send, sendTo })`
- `playNoise(nodes, dest, { buffer, at, duration, rate, … })`; `playBuffer(nodes, dest, { buffer, at, rate, gain, duration, release, … })`
- `renderOffline(seconds, sampleRate, channels, (nodes, destination) => …) → Promise<AudioBuffer>`; `midi(n) → Hz`; `envelopeOn(param, at, duration, o) → end`.

`synth/space.js`: `impulseResponse({ seconds, sampleRate, damp, early, predelay, channels, seed }) → Float32Array[]`, unit energy; `createReverb(nodes, dest, buffer, gain) → { input, output, dispose }`; `createDelay(nodes, dest, { time, feedback, damp, gain }) → { input, output, delayTime,
feedback, dispose }`; `noiseChannels(seconds, sampleRate, { color, seed, channels })`. `toBuffer(channels, sampleRate) → AudioBuffer` is in `bank/index.js`.

`synth/dsp.js`: arrays without a browser, as generators that yield every few thousand samples (`finish(gen)` runs one through; in a scheduler job `yield*` it): `noise`, `filter`, `sweep`, `resonate`, `envelope`, `tone`, `strike`, `saturate`, `level`; plain: `add`, `fade`, `loopify`,
`peakTo`, `describe(buf, sr) → { peak, rms, bands, band, top, centre, phone }`, `spectrum`. Instruments as pure `Float32Array`s work in Node tests.
`work.done` counts the samples touched; a loop of your own over a long array says `yield worked(n)` every few thousand samples. The unit test allows 450 000 between two yields.

**A new sound** is a row in one of the tables of `bank/`: `{ make: function* (sr, seed) → [channels], sr, bus, gain, ref, max, priority, variants?, loop?, jitter?, flat? }`. The unit tests check every row.

## Measured

`tests/e2e/audio.render.mjs`, Chromium, 48 kHz, through the whole desk (own car with tyres and wind at 0, 50 and 80 km/h; other sounds 1 m away), compressor and last stage included.

| sound | peak | RMS | octave | strongest | centre | phone |
|---|---|---|---|---|---|---|
| city_a idle | 0.15 | 0.030 | 315–630 | 170 | 392 | 72 % |
| city_a 4000 | 0.40 | 0.116 | 315–630 | 498 | 564 | 81 % |
| city_a redline | 0.52 | 0.157 | 315–630 | 480 | 616 | 85 % |
| hatch_a idle | 0.14 | 0.029 | 160–315 | 281 | 343 | 51 % |
| hatch_a 4000 | 0.41 | 0.122 | 315–630 | 398 | 494 | 67 % |
| hatch_a redline | 0.49 | 0.159 | 315–630 | 410 | 668 | 90 % |
| sedan_a idle | 0.13 | 0.030 | 160–315 | 199 | 267 | 26 % |
| sedan_a 4000 | 0.40 | 0.136 | 315–630 | 533 | 415 | 56 % |
| sedan_a redline | 0.46 | 0.158 | 315–630 | 627 | 520 | 83 % |
| coupe_a idle | 0.14 | 0.036 | 160–315 | 170 | 274 | 38 % |
| coupe_a 4000 | 0.45 | 0.158 | 160–315 | 533 | 519 | 56 % |
| coupe_a redline | 0.50 | 0.198 | 315–630 | 457 | 605 | 96 % |
| super_a idle | 0.16 | 0.035 | 315–630 | 568 | 694 | 91 % |
| super_a 4000 | 0.35 | 0.144 | 630–1250 | 668 | 936 | 99 % |
| super_a redline | 0.47 | 0.210 | 630–1250 | 691 | 1049 | 99 % |
| classic_a idle | 0.18 | 0.035 | 315–630 | 141 | 358 | 66 % |
| classic_a 4000 | 0.40 | 0.129 | 315–630 | 398 | 522 | 69 % |
| classic_a redline | 0.49 | 0.191 | 315–630 | 393 | 576 | 90 % |
| van_a idle | 0.18 | 0.037 | 160–315 | 170 | 312 | 32 % |
| van_a 4000 | 0.52 | 0.158 | 315–630 | 135 | 389 | 50 % |
| van_a redline | 0.59 | 0.172 | 315–630 | 152 | 460 | 57 % |
| bus_a idle | 0.19 | 0.040 | 160–315 | 117 | 233 | 19 % |
| bus_a 4000 | 0.57 | 0.188 | 80–160 | 129 | 413 | 35 % |
| bus_a redline | 0.57 | 0.191 | 80–160 | 129 | 427 | 37 % |
| tuk_a idle | 0.18 | 0.031 | 315–630 | 182 | 366 | 52 % |
| tuk_a 4000 | 0.46 | 0.128 | 315–630 | 199 | 526 | 70 % |
| tuk_a redline | 0.53 | 0.158 | 315–630 | 211 | 604 | 74 % |
| scooter_a idle | 0.16 | 0.030 | 630–1250 | 732 | 684 | 84 % |
| scooter_a 4000 | 0.40 | 0.091 | 630–1250 | 768 | 851 | 89 % |
| scooter_a redline | 0.53 | 0.141 | 630–1250 | 826 | 1016 | 94 % |
| moto_a idle | 0.21 | 0.036 | 160–315 | 258 | 401 | 49 % |
| moto_a 4000 | 0.44 | 0.114 | 315–630 | 270 | 631 | 73 % |
| moto_a redline | 0.54 | 0.183 | 630–1250 | 686 | 754 | 76 % |
| `horn.car` | 0.49 | 0.142 | 315–630 | 504 | 1487 | 100 % |
| `horn.bus` | 0.58 | 0.159 | 1250–2500 | 293 | 1309 | 80 % |
| `skid.hard` | 0.31 | 0.166 | 630–1250 | 814 | 1522 | 99 % |
| `skid.loose` | 0.58 | 0.148 | 1250–2500 | 316 | 1463 | 85 % |
| `scrape` | 0.55 | 0.163 | 1250–2500 | 1441 | 3639 | 93 % |
| `roll.cobble` | 0.60 | 0.162 | 80–160 | 88 | 416 | 45 % |
| `impact.metal` | 0.46 | 0.131 | 80–160 | 82 | 1287 | 43 % |
| `impact.heavy` | 0.59 | 0.176 | 2500–5000 | 59 | 3363 | 73 % |
| `thump` | 0.15 | 0.028 | 20–80 | 64 | 230 | 25 % |
| `siren.glide` | 0.28 | 0.152 | 630–1250 | 1248 | 1377 | 100 % |
| `step.stone` | 0.11 | 0.016 | 2500–5000 | 252 | 2062 | 70 % |
| `step.sand` | 0.19 | 0.039 | 1250–2500 | 967 | 1437 | 89 % |
| `surf` | 0.52 | 0.174 | 160–315 | 146 | 340 | 27 % |
| `gull` | 0.21 | 0.125 | 1250–2500 | 1770 | 2098 | 99 % |
| `cicadas` | 0.41 | 0.082 | 2500–5000 | 4688 | 5079 | 98 % |
| `crickets` | 0.30 | 0.093 | 2500–5000 | 3920 | 4318 | 99 % |
| `thunder` | 0.48 | 0.160 | 20–80 | 53 | 150 | 10 % |
| `bell.church` | 0.35 | 0.125 | 315–630 | 193 | 451 | 72 % |
| `murmur` | 0.64 | 0.205 | 315–630 | 404 | 500 | 91 % |
| `ui.passed` | 0.34 | 0.116 | 630–1250 | 293 | 679 | 81 % |
| `shot.pistol` | 0.34 | 0.163 | 80–160 | 123 | 713 | 35 % |

- Engines while the speed runs up and down twice with the pedal stamped: nothing above 0.0001 above 11 kHz in any millisecond, so no click from blending, load or speed. The closest pair of classes, city car and classic, differ in 18 % of their power by octave.
- `audio.drive.mjs`, 3 simulated minutes from the station of Cascais towards Estoril and back with traffic and people, rain at the end. **Low**: at most 22 of 24 sources, 77 to 98 nodes without a trend, 0.20 ms a frame; 414 sounds started, 23 stolen, 6 missed. **High**: at most 38 of 40, 143 to 162 nodes, 0.32 ms; 413, 13, 3. `dispose` leaves 0 nodes and 0 sources. The times are
  those of the hook `frame` in Chromium on the shared 4-core test machine; not measured on a phone. The threads of the browser that mix are not in it.
- `audio.town.mjs`, Low: on foot at `spawn.default` at 15 h the output has RMS 0.026 to 0.027 (0.015 before the beds were raised).
- Memory of the samples: about 8 MB for the first 26 sounds, 22 MB on Low after that drive, 28 MB on High; 30 MB if every sound with every take is made. It is not in `gpuMB`; it counts as array buffers of the page.
- **On a slow phone** (`tests/perf/sound.mjs`: real page, High, by the clock, processor slowed 4×, another half as slow because the machine was shared; 40 s on foot, then a drive through town with the radio on). Before the
  workshop: 29 sounds of 116 after 160 s, 89 sound jobs in the queue of the map, no note of the radio. With it: 45 after 40 s, 115 after 160 s, the station that is set ready before he sits down, another one heard 15 s after he turned to it,
  1,166 notes by the end, none missing or late; no sound job in the scheduler. While sounds are being made that costs 3 to 5 ms a frame there, afterwards nothing.
- Making the sounds: 2.5 to 3.2 s of computing for everything with every take in Node on the busy test machine, in the workshop, slices at most 1.7 ms (best of four warmed runs each, `murmur`); a cold first run on a busy machine takes longer; the first 26 sounds and the player's engine come before the rest. A sound that is not made yet is not played. In the package: about 165 KB of code, not compressed.


## Known limits

- **Nobody has listened to it.** All judgement is by spectra, levels and the pictures of `tests/out/audio/`. The wave files there are the quickest way to hear it. No iPhone, no WebKit was at hand.
- Weakest, in my judgement, and what I would do:
  1. *Skid squeal* is two tones with jitter; real tyres jump between modes. Three loops at different slips, blended like the engine.
  2. *Voices* (`shout`, `hurt`, `murmur`) are formants and will sound like machines up close; kept quiet and short. More speakers and consonant noise.
  3. *Engines* repeat after 0.9 s: at a steady idle the pattern may be noticed. Two loops of unequal length for the idle.
  4. *Gulls and cicadas* follow the shape of the calls, not measured ones.
  5. *Impacts* do not know the material: a wall and a hedge sound alike. `other` has only a kind.
- Traffic on rails (beyond LOD0) is silent but for its horns; the `hum` stands for it. No occlusion by houses, no echo in underpasses. Sounds beside each other in one car share one position.
- Tyre noise of other cars keeps the surface on which the car got its voice.
- In the title the world is silent: the music of the title belongs to the radio.

## Tests

`tests/unit/audio.{sounds,voices,unlock}.test.mjs` (the second brings its own stand-in for WebAudio); `tests/e2e/audio.render.mjs` (offline renders, `tests/out/audio/renders.json` and `.wav`), `audio.unlock.mjs` (start, ways out, Sound page, on a phone and as hosted), `audio.game.mjs` (phone: tap, pedal, horn, pause, settings, tier change, sound
refused), `audio.drive.mjs` (three simulated minutes at the pace of the sound; `--high` for High), `audio.town.mjs` (on foot with `player`, `traffic`, `peds`: level where the game begins, steps, landings, water, doors, starter, alarm, bells, siren, thunder).
**Pace.** Frames stepped faster than the audio clock pile sounds up in the strips; `stolen` and `missed` mean something only when `now()` keeps up with the frames.

`stats().missed` counts a loop that finds no strip once, not in every frame in which it asks again.

**Slices of the synth.** What walks over a whole array does 2,048 samples between two `yield`s, `saturate` 512, `tone` 256 when it has more than three partials; `strike` yields within a partial. The state of a filter
lives in an array of doubles and each block is a plain function: nothing is allocated per block.

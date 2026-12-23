# audio — the sound engine and all synthesised sound

`src/audio/` except `radio/`, system id `audio`. One `AudioContext`; no file, no recording, no worklet, no worker: every sound is computed
from seeds into an `AudioBuffer` and played with native nodes. Runs alone or with anything; every peer is null-checked. Where sound is
missing or refused the system does nothing and the game plays on.

Units: metres, seconds, m/s, Hz; `gain` is a factor (1 = as made), `pitch` a factor of the playing speed. World axes as DESIGN 3.

| file | what |
|---|---|
| `index.js` | the system: context, settings, events, frame; `TIERS`, `SETTINGS`, `volume`, `impactSound` |
| `graph.js` | the mixing desk (buses, compressor, last stage) |
| `voices.js` | voices with a place: strips, stealing, distance, side, Doppler; `Listener` |
| `cars.js` | `OwnCar` (full model), `OtherCars` (cheap ones), horns and sirens |
| `ambience.js` | `Place` (what is around), `ambienceMix` (the table), `Beds`, `Moments` |
| `steps.js`, `town.js` | steps of people; church bells, train, signals for people on foot |
| `bank/index.js` | `SOUNDS`, `render`, `Bank`; tables in `bank/{road,town,nature,interface,engines}.js` |
| `synth/*.js` | the toolkit, see "For the radio" |

## Start, phones, interruptions

- **The context is made in the first gesture** (`pointerup`, `touchend`, `click` or `keydown` anywhere), so in practice in the tap on Play or before it. Until then
  `audio.context` is null. `audio:start { context }` is sent when it exists. Sounds and context outlive a change of tier across Low; the
  sound goes on without another tap.
- **Ring/silent switch of an iPhone.** WebAudio belongs by default to the *ambient* session, which the switch mutes. The gesture sets
  `navigator.audioSession.type = 'playback'` where that exists (reported for Safari from 16.4, which is also the oldest iOS of PHONE.md §1). Side effect, given by the
  system: music of another app stops while the game plays. **Older versions**: the known way round is a silent looping `<audio>` element started in the tap, which moves
  the page to the playback session. It is *not* used: iOS before 16.4 is outside our list, the element needs a `data:` or `blob:` medium that a strict host
  refuses, and it puts the game on the lock screen as a player. There the switch mutes the game. Not verified on a phone.
- **Interruptions** (call, alarm, app switch). Core suspends the context when the page is hidden and resumes it in the tap on Resume; every later gesture wakes it, too. When the context
  leaves `running` in a visible page (`statechange`, `interrupted` on iOS) the system asks for `resume()` at once and again in the next gesture. A context that says `running` while its clock
  stands (seen on iOS after calls) is noticed after 1.5 s; the next tap suspends and resumes it, the one after that makes a new one, with `audio:start` again.
- Any sample rate: buffers have rates of their own and the browser converts.
- Paused, in the title and while loading, everything but `ui` and `music` fades to nothing (70 ms) and does no work.

## API — `ctx.systems.audio`

| member | |
|---|---|
| `play(name, { position?, x?, y?, z?, gain = 1, pitch = 1, delay = 0, wet = 0, bus?, priority? })` → `{ stop() }` or null | once. `position` is `{ x, y, z }` or `[x, y, z]`; without one the sound has no place; without `y` it is at the height of the ears. Null when it is too far, not made yet, less important than what plays, or the sound is off. An endless name plays for `seconds` (1). An unknown name gives null, is listed in `stats().unknown` and warned of on localhost |
| `loop(name, { the same })` → handle | `handle.set({ position \| x, y, z, vx, vz, gain, pitch })`, `handle.stop(fade = 0.08)`, `handle.alive`. Works at any time, also before the start; out of earshot it costs nothing. `vx, vz`: velocity, for the pitch of what passes. **Stop it**, or it goes on for ever |
| `step({ position, speed = 1.4, surface?, gain? })` | one footstep; `surface` a surface class or `'wood'`, default: looked up |
| `attachVehicle(vehicle, { player: true })`, `attachVehicle(null)` | which vehicle has the full model. Not needed when `player.vehicle` (or `freedrive.car`) exists: read every frame. Other vehicles need no call: they are found in `vehicles.list`. An attached vehicle that despawns is forgotten |
| `setListenerInterior(amount \| null)` | 0 outside … 1 in a closed cabin: dulls the world, lets the rain drum. Default null: 1 while the camera is within the body of the player's vehicle |
| `duck(amount, seconds = 1)` | lowers the world and the music by `amount` 0…1 (dialogue: 0.55); `Infinity` until the next call |
| `bus(name)` | `GainNode` of `player vehicles world ambience ui music`, and `master`; null before the start; unknown: `RangeError` |
| `context`, `now()`, `running`, `start()` | the `AudioContext` or null; its clock; is anything heard; start or wake (inside a gesture) |
| `nodes`, `room` | counted node factory of this context; input of the street reverb (null on Low) |
| `names`, `stats()` | all names; `{ state: 'none' \| 'refused' \| 'waiting' \| the context's, sources, limit, highest, nodes, made, loops, started, stolen, missed, sounds, pending, megabytes, ms, unknown }` |

**Settings** (`ctx.config`, saved): `audio.master` 0.9, `audio.effects` 0.9, `audio.music` 0.75 (0…1; gain = v^1.7), `audio.muteUnfocused` true (computers only: silent while the window has
no focus). They are on the page "Sound" of core's pause menu (`shell.page('audio')`); `ui` has to offer the same four keys.

**Events.** Emitted: `audio:start { context }`. Consumed, so **do not play these yourself**: `vehicle:impact` (blow by change of speed and kind, once per pair; `other.kind` `'character'` a thud;
downward normal a landing), `vehicle:wrecked`, `player:enterVehicle` (door shut, starter if the engine was off), `player:exitVehicle` (door open, shut 0.95 s later), `traffic:horn`, `time:hour` (bells),
`ui:notify` (postcard), `money:change`, `heat:change` upwards (alert), `quality:change`, `config:change`, `core:play`, `game:ready`, `game:teleport`, `vehicle:despawn`. Until a system `ui` exists the buttons of core's menus click.

**Debug commands:** `audio.stats()`, `.names()`, `.play(name, o)`, `.place()` (surroundings and mix), `.own()` (engine, blend, tyres), `.others()`, `.voices()`, `.level()` → `{ peak, rms }` of the output.

## Needs from others

- `player`: `vehicle` (null on foot) and `character` (a Character in the scene, moved by its `object3D.position`): steps then come by themselves, from the phase of the gait (`character.anim.phase`; a foot strikes at 0 and
  0.5), `land` and `jump` from the clip. Else call `step`. Emit `player:enterVehicle` when the driver sits, `player:exitVehicle` when the door opens. `setListenerInterior(1)` in a cockpit view if the camera is not within the body.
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

**Ambience**, five looks a second at the world data round the camera (sea within 700 m, plants, cafés and squares within 130 m, nearest large road): `ambienceMix(place, sky)` is a pure table, tested.

| bed | where, when |
|---|---|
| `surf` | towards the open sea by `ocean.exposureAt`, more in wind, up to 800 m; `lap` in the bay, up to 75 m; single `wave`s break on the nearest shore every 5 to 15 s |
| `hum` | large roads, by the hour (peaks 8:30, 18:20); `murmur` cafés and squares, most at 20:30, with `clatter` at the tables |
| `cicadas` | plants, 10 to 20 h, clear and dry, away from the sea; `crickets` plants, night |
| `wind` | wind speed, open places and heights; `pines` woods; `rain`; `thunder` in showers; `gull`s by day within 420 m of the sea |

`bell.church`: at each full hour from 8 to 22 the two nearest of 44 churches within 1 km. `train`, `train.brake`, `crossing.go` and `.wait` (nearest signal within 34 m) with `traffic`.

## Tier knobs (`TIERS` in `index.js`)

| | low | medium | high, ultra |
|---|---|---|---|
| `voices`: most sources at once, all parts together | 24 | 34 | 40 |
| own car: engine `layers`, their rate | 3, 24 kHz | 4, 32 kHz | 5, 32 kHz |
| other `cars` × (engine loops + tyres) | 2 × 2 | 3 × 3 | 4 × 3 |
| `beds`, strips for the rest (`shots`, 2 of them for fades) | 4, 8 | 6, 10 | 7, 11 |
| `walkers` whose steps are heard; reverb | 2, no | 3, yes | 4, yes |

## Sounds

@SOUNDS@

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

`synth/nodes.js`: `new Nodes(context)` — `gain(v)`, `filter(type, f, q, dB)`, `panner(v)`, `splitter(n)`, `delay(most)`, `convolver(buffer)`, `compressor(o)`, `shaper(curve)`, `source(buffer, { loop, rate })`, `oscillator(type | PeriodicWave, f)`,
`drop(...nodes)` (stops and disconnects), counts `live`, `made`, `sources`. `new Glide(param, tau = 0.03, eps = 0.004)` — `to(value, now, tau?)` without clicks, nothing for a change below `eps`; `set(value)` at once.

`synth/notes.js` (each voice disconnects itself when it has ended; returns `{ end, stop(at) }`):

- `playTone(nodes, dest, { at, duration, freq, wave = 'triangle', gain = 0.2, attack = 0.005, decay = 0.1, sustain = 0.7, release = 0.1, detune: [cents, …], glide: { from, time }, vibrato: { rate, cents, delay }, cutoff, q, filter = 'lowpass', sweep, sweepTime, pan, send, sendTo })`
- `playNoise(nodes, dest, { buffer, at, duration, rate, … })`; `playBuffer(nodes, dest, { buffer, at, rate, gain, duration, release, … })`
- `renderOffline(seconds, sampleRate, channels, (nodes, destination) => …) → Promise<AudioBuffer>`; `midi(n) → Hz`; `envelopeOn(param, at, duration, o) → end`.

`synth/space.js`: `impulseResponse({ seconds, sampleRate, damp, early, predelay, channels, seed }) → Float32Array[]`, unit energy; `createReverb(nodes, dest, buffer, gain) → { input, output, dispose }`; `createDelay(nodes, dest, { time, feedback, damp, gain }) → { input, output, delayTime,
feedback, dispose }`; `noiseChannels(seconds, sampleRate, { color, seed, channels })`. `toBuffer(channels, sampleRate) → AudioBuffer` is in `bank/index.js`.

`synth/dsp.js`: arrays without a browser, as generators that yield every few thousand samples (`finish(gen)` runs one through; in a scheduler job `yield*` it): `noise`, `filter`, `sweep`, `resonate`, `envelope`, `tone`, `strike`, `saturate`, `level`; plain: `add`, `fade`, `loopify`,
`peakTo`, `describe(buf, sr) → { peak, rms, bands, band, top, centre, phone }`, `spectrum`. Instruments as pure `Float32Array`s work in Node tests.

**A new sound** is a row in one of the tables of `bank/`: `{ make: function* (sr, seed) → [channels], sr, bus, gain, ref, max, priority, variants?, loop?, jitter?, flat? }`. The unit tests check every row.

@MEASURED@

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

`tests/unit/audio.{sounds,voices}.test.mjs` (the second brings its own stand-in for WebAudio); `tests/e2e/audio.render.mjs` (offline renders, `tests/out/audio/renders.json` and `.wav`), `audio.game.mjs` (phone: tap, pedal, horn, pause, settings, tier change, sound
refused), `audio.drive.mjs` (three simulated minutes; `--high` for High).

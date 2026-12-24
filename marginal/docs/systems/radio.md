# radio — six stations of music that the game writes and plays

`src/audio/radio/`, system id `radio`. GAME_DESIGN C7. Every piece is composed from a seed (station, number) and played on instruments rendered by code: no recording, no existing
melody, no voice, no real name. Runs on `audio` (bus `music`); without it, or when sound is refused, the radio is silent and everything else works. Times in seconds, pitches as MIDI numbers.

| file | what |
|---|---|
| `index.js` | the system: when it plays, keys, menu page, save; `TIERS`, `DIAL` |
| `hall.js` | the one hall that all decks play into |
| `transmitter.js` | what is on the air: the dial, the next piece, the ident between, how far ahead notes are placed |
| `deck.js` | a mixing desk with a list of notes: strips, hall, echo, voices, `Seats` (who gives way) |
| `desks.js` | table: instrument, level, place, sends and filter of each part; the idents |
| `instruments.js`, `samples.js` | instruments as pure generators; the rendered notes and their 11.5 MB |
| `compose.js`, `score.js`, `styles/*.js` | (station, number) → piece; the plan of a piece; what makes an idiom |
| `theory.js`, `melody.js`, `names.js` | chords, scales, voicings, grammars; motifs and tunes; artists and titles |
| `plate.js`, `strings.js` | station and track on screen, touch buttons; texts |

## API — `ctx.systems.radio`

| member | |
|---|---|
| `stations()` → `[{ id, name }]` | the six, in the order of the dial |
| `tune(id)` → id | a station or `'off'`; anything else: `RangeError`. Allowed at any time, also on foot |
| `next()`, `prev()` | one step on the dial `DIAL` = `off marginal98 fadoeletrico baialounge linhanoite ondaatlantica classicadacosta` |
| `station` | what is set, whether it is heard or not |
| `playing` | on the air, or about to be |
| `current()` → `{ station, artist, title, at, length }` or null | null while nothing plays and during an ident |
| `audition(on = true)` | play in a menu, too; ends by itself at `game:resume` |
| `showPlate(on)` | `false`: another system shows the station and has the buttons |
| `stats()` | `{ tier, station, voices, highest, played, skipped, stolen, refused, missing, nodes, ahead, samples, pending, megabytes, most, ms }` |

**Events.** Emitted: `radio:station { station, name }` (name null for off), `radio:track { station, name, artist, title, length }` when a piece begins or is joined. Consumed: `audio:start`, `game:resume`, `quality:change`, `i18n:change`.
**Input**: actions `radioNext` (R, right shoulder) and `radioPrev` (Q, left shoulder) in the context `vehicle`. **Save**: `{ v: 1, station, at: { [station]: number } }`.
**Debug**: `radio.stats()`, `radio.tune(id)`, `radio.current()`, `radio.audition(on)`, `radio.seek(seconds)`.

## Behaviour

- Heard while somebody sits in `player.vehicle` (without `player`: `freedrive.car`) that is not wrecked, in play and not paused. On foot, in a pause, in the title: silent. The first station of a new game is Hora Laranja.
- A station is joined 3 to 10 s into a piece, at a bar. It goes on while others play: whoever comes back finds the same piece further on, or another one when that is over. A pause stops this clock.
- Twelve pieces a station, always in the same order, begun at a random one: a piece returns after eleven others. Between two pieces an ident of about 3 s, a little melody of the station's own.
- A burst of static covers the change of station, about 0.3 s. The first time a station needs a moment while its notes are rendered (see Known limits); for the station that is set this happens while the game loads (`Transmitter.warm`, rank `LATER` of the workshop of `audio`, moved up to `NOW` when somebody listens first).
- **On screen** (until `ui` calls `showPlate(false)`): a plate with station, artist and title, 5 s for a new piece, 3 s for "Radio off". On touch a 48 px button with a note stands under the small buttons (wide) or at the lower right of the view (tall); it opens the plate with an arrow at each side.
- Page "Radio" of the pause menu: a list of stations; a tap tunes and plays at once. Volume is `audio.music` on the page "Sound".

## A piece

`compose(station, number)` or, in slices, `composing(…)` → `{ station, number, kind, artist, title, bpm, beats, tonic, mode, form, bars, sections, events, body, length, bar }`. An event: `{ at, dur, part, n, v, b, d, s }` (seconds, seconds,
part, pitch or null for drums, 0…1, beat, beats, section) with the marks `c` brightness, `double` a doubling, `approach` a chromatic step, `early` a chord struck a sixteenth before its time, `sung`, `strong` for the tune.
500 to 6,100 events, 2 to 60 ms of computing in slices on the test machine.

- **Form** `I A B A … C … B E`: introduction, two parts that return, a middle, an end on the tonic; 122 to 206 s. Parts come and go by the table `layers`.
- **Harmony** from the grammar of the station and mode, one row for each kind of section; three stations turn to another key in the middle or rise a tone in the last refrains.
- **Tune**: motifs of two bars out of rhythm cells of the idiom and a contour, the best of ten by a rule (several pitches, one summit, no hammering); stated, answered, moved, contrasted, brought to rest. Strong beats and long notes are tones of the chord. A return is told a little differently.
- **Drums** with fills at section ends (none in Clássica da Costa); **bass** with steps into the next root.

| station | tempo | modes | played by |
|---|---|---|---|
| Hora Laranja | 97–117 | minor, dorian, major | saw arpeggio with echo, gated snare, synth bass, two-sided pad that gives way to the kick, saw lead, bell, electric piano |
| Fado Elétrico | 76–94 | harmonic and natural minor, middle in major | twelve-string (pairs of wires) with grace notes and repeated notes, nylon guitar, sub bass, rim, shaker, strings |
| Baía Lounge | 62–74, two bossa bars in one | major, dorian; sevenths, ninths | nylon guitar, vibraphone, piano solo, plucked bass, brushes, cross-stick |
| Linha Noite | 120–125 house, 127–133 techno | dorian, minor, phrygian | kick on four with a knock above it, rolling bass with overtones of its own (both for small speakers), chord stabs with echo, a riff, a resonant sixteenth line, noise that climbs |
| Onda Atlântica | 90–100 or 112–124 | major, mixolydian, minor | syncopated bass, hand drums, scraper, nylon guitar, reeds in thirds |
| Clássica da Costa | 64–78 in four, 88–108 in three | major, minor, lydian | piano, violin, viola, cello |

**To add a piece**: raise `CATALOGUE` (13 titles a station exist). **To change the sound**: `desks.js`; then run `radio.render.mjs`, `--stems` for each part alone, `--all` for the loudness of all 72 pieces on both kinds of speaker, and set `trim` so that the six agree.

## Time, voices, memory

- Notes are placed `AHEAD` = 0.25 s ahead on the clock of the context, at each frame and, when none came for 90 ms, from a timer; when calls come slowly, 1.8 × the longest gap, up to 0.8 s. After a longer stop struck notes that were missed are left out, held ones come in for the rest of their time, and the beat stays where it was. A context that stands still is given nothing.
- One source a note: the timbre, vibrato and detuning are in the buffers. `Seats` counts at each beginning; when all are taken the least important note ends 30 ms earlier, or the new one is not played.
- Buffers are made when a piece needs them, in the workshop of `audio` (`docs/systems/audio.md`, "Where sounds are made"): at once for a station that is heard but not playing yet, without haste for the piece after the one that plays; the notes least recently used make room.
- One hall (`hall.js`) serves all stations and stays with the context; making one for each station held up a frame for 14 ms on the build machine. It is five convolvers one behind the other, made in five frames, which together are the one echo. For 0.9 s the hall of a new station fades in, so that the echo of the last one is not heard in it.
- Placing notes takes at most 1.5 ms of a frame; notes that begin within 0.12 s are placed all the same.

| `TIERS` | low | medium | high, ultra |
|---|---|---|---|
| `voices` | 16 | 22 | 28 |
| `doubles` (thirds, octaves, second voices of chords) | no | yes | yes |
| `hall` | two echoes | convolver, 1.7 s | convolver |

## Measured

40 s round the first refrain, Chromium, 44.1 kHz, `radio.render.mjs`; shares of the power by band; voices: most at once.

| station, piece, tier | LUFS | on a phone | peak | < 120 Hz | 120–500 | 500–3000 | > 3 kHz | tempo: written, found | voices |
|---|---|---|---|---|---|---|---|---|---|
| marginal98 0 high | -16.4 | -19.0 | 0.59 | 45 % | 33 % | 19 % | 3 % | 102, 102.0 | 18 |
| marginal98 1 high | -16.2 | -18.7 | 0.65 | 47 % | 26 % | 23 % | 4 % | 103, 103.0 | 20 |
| marginal98 0 low | -16.5 | -19.3 | 0.60 | 45 % | 33 % | 18 % | 3 % | 102, 102.0 | 16 |
| fadoeletrico 0 high | -16.6 | -18.0 | 0.66 | 49 % | 15 % | 30 % | 7 % | 89, 89.0 | 23 |
| fadoeletrico 1 high | -16.6 | -17.9 | 0.66 | 46 % | 15 % | 32 % | 7 % | 83, 83.0 | 22 |
| fadoeletrico 0 low | -17.1 | -18.8 | 0.66 | 53 % | 12 % | 29 % | 6 % | 89, 89.0 | 16 |
| baialounge 0 high | -16.5 | -17.4 | 0.66 | 21 % | 33 % | 43 % | 3 % | 69, 138.0 | 26 |
| baialounge 1 high | -16.6 | -17.5 | 0.65 | 22 % | 37 % | 39 % | 2 % | 65, 130.0 | 20 |
| baialounge 0 low | -17.1 | -18.1 | 0.64 | 24 % | 30 % | 44 % | 3 % | 69, 138.0 | 16 |
| linhanoite 0 high | -16.6 | -19.3 | 0.67 | 57 % | 29 % | 12 % | 2 % | 120, 120.0 | 12 |
| linhanoite 1 high | -15.3 | -18.9 | 0.65 | 66 % | 21 % | 11 % | 2 % | 131, 131.0 | 19 |
| linhanoite 0 low | -17.0 | -20.0 | 0.67 | 60 % | 27 % | 11 % | 2 % | 120, 120.0 | 11 |
| ondaatlantica 0 high | -16.9 | -19.1 | 0.61 | 39 % | 30 % | 28 % | 2 % | 97, 97.0 | 18 |
| ondaatlantica 1 high | -15.9 | -18.2 | 0.60 | 37 % | 34 % | 26 % | 2 % | 122, 122.0 | 21 |
| ondaatlantica 0 low | -17.0 | -19.4 | 0.61 | 41 % | 29 % | 28 % | 2 % | 97, 97.0 | 13 |
| classicadacosta 0 high | -17.7 | -18.1 | 0.66 | 7 % | 33 % | 58 % | 2 % | 75, 149.8 | 17 |
| classicadacosta 1 high | -16.1 | -16.5 | 0.63 | 5 % | 30 % | 63 % | 2 % | 107, 107.0 | 19 |
| classicadacosta 0 low | -18.9 | -19.5 | 0.61 | 7 % | 37 % | 54 % | 2 % | 75, 149.8 | 14 |

- "On a phone": the same figure over a steep high-pass at 250 Hz, a rough model of a phone's own speaker. `trim` is a compromise between the two: means of the two pieces on high are 0.9 dB apart in full (−16.0 to −16.9) and 1.8 dB on a phone (−17.3 to −19.1). 24 s from the refrain of all 72 pieces (`--all`), means: full −16.0 to −16.8; phone: Clássica da Costa −16.7, Baía Lounge −17.1, Fado Elétrico −17.7, Hora Laranja and Onda Atlântica −18.2, Linha Noite −18.9, so 2.3 dB apart there (3.5 before).
- Idents, LUFS: marginal98 -18.7, fadoeletrico -18.2, baialounge -18.3, linhanoite -17.3, ondaatlantica -18.9, classicadacosta -18.7.
- Held tune notes a semitone or a minor ninth from a chord note under them: Baía Lounge 0.2 % (16 % before its chords made room for the tune), the others up to 5 %.
- A multiple of 2 in the tempo is the eighth or, in Baía Lounge, the beat of the bossa; the search prefers a beat near 110 as listeners do.
- Script: 0.15 to 0.18 ms a frame on average in `radio.game.mjs` (shared 4-core machine; no phone measured), without the jobs that compose and render, which run in slices of the scheduler (the largest slice of an instrument touches 365,000 samples, the limit of `audio` is 450,000; composing: at most 1.9 ms a slice in a fresh process, best of seven runs, below 1 ms once warm. An instrument's very first slice, before the code is compiled, takes up to 5.7 ms on the loaded test machine, most of it in `strike` and `saturate` of `synth/dsp.js`, which do not yield within a partial or 8,192 samples). The browser's own mixing is not in it.
- Nodes: 61 to 65 in that test, below 200 over a simulated hour of two stations without a trend, 11 when it is off (the hall), 0 after `dispose`. Buffers: at most 7.9 MB for a piece, the next one and the ident; at most 11.5 MB going round the dial.
- Tuning of the struck, plucked and simple held instruments: within 4 cents. The detuned ones (pad, saw, lead, bow) are not checked by the test.

## Known limits

**Nobody has listened to it.** What follows is judged from notes, levels and spectra. First thing to do: play the six wave files of `tests/out/radio/`.

| station | what the analysis shows is right | most likely to sound mechanical or wrong | tune first |
|---|---|---|---|
| Hora Laranja | tempo exact, bass, chords and lead at similar levels, the pad gives way to the kick | the lead: every note has the same attack and vibrato, no slides; the gated snare may be harsh | `lead` attack and vibrato, `snare` level |
| Fado Elétrico | twelve-string in tune and in front, figures and grace notes, turn to major | repeated notes and grace notes are on a strict grid, a player would push and pull; a burst of noise as pluck is thin; one take for each pitch | rubato of the tune, softer pluck |
| Baía Lounge | syncopation of guitar and rim, sevenths and ninths led by small steps | brushes are single hisses, not a stir; the piano solo is runs of scale without phrasing; guitar chords all alike | `brush`, fewer notes in the solo |
| Linha Noite | kick in front, long build, riff that stays | the riff may bore or grate, being chosen by a rule; the resonant line on small speakers | riff cells, `acid` `q` and level |
| Onda Atlântica | densest rhythm, reeds in thirds inside the chord, bass off the beat | the reeds hold a note without the pressure of a bellows; patterns are of a general kind, not a named dance | `reed` envelope, swing |
| Clássica da Costa | broken chords, voices led by step, slows down at the end | **the weakest**: the piano is a sum of sines with one loudness of touch, the strings are filtered saws; both will be heard as synthetic | piano hammer and touch, bow attack |

- Struck instruments have one timbre at every loudness. Neighbouring pitches come from one buffer, up to 3 semitones away.
- On a phone's own speaker the lowest octave is gone (up to 66 % of Linha Noite's power lies below 120 Hz): basses are heard by their overtones only.
- A main thread that stands still for longer than 0.25 to 0.8 s leaves a hole in the music. Seen in the tests during screenshots (53 notes left out).
- **Wait for music**, with 4 ms of jobs a frame and nothing else in the queue (`radio.game.mjs`, loaded 4-core machine): 1.0 to 1.3 s (55 to 71 frames) for the first station after the tap that starts the sound, of which the radio's own jobs are 85 ms (the hall, made again when the context does not run at 48,000 Hz) and 400 ms are the sounds of `audio`, first in the queue; 0.4 to 1.3 s (23 to 64 frames, 185 to 335 ms of jobs) for a station nobody has listened to. The test allows 90 and 180 frames. In the game the jobs run in the workshop of `audio`, with a tenth of the time while somebody waits: on a processor slowed 4× and shared, 15 s for a station nobody has listened to while driving through town (never, before that; `tests/perf/sound.mjs`).

## Needs from others

- `audio`: `context`, `bus('music')`, event `audio:start`. Nodes are counted by an own `Nodes`, so they are not in `audio.stats()`.
- `ui`: show `radio:track` and `radio:station` (or `current()`), offer `next`, `prev` and the stations, then `showPlate(false)`.
- The actions are called `radioNext` and `radioPrev` in core, not `nextStation`, `prevStation`.
- **The name of the first station.** GAME_DESIGN C7 calls it after the coast road and a number; a real local station of the same town has nearly that name and frequency, and C7 itself forbids real names. The game says **Hora Laranja**, for its hour before sunset; the id `marginal98` stays, for saves. A web search found no station, act or programme of that name. The owner has not confirmed it, and C7 still has the old one.
- `STATION_NAMES` in `src/content/names.js` and the table in GAME_DESIGN 5 still list the four stations of the first design; the names of C7 are in `styles/*.js`.

## Tests

`tests/unit/radio.compose.test.mjs` (all 72 pieces), `radio.play.test.mjs` (stand-in for WebAudio: whole pieces, one hour of two stations, stops, the dial, instruments, memory); `tests/e2e/radio.render.mjs` (sound: `tests/out/radio/renders.json` and one wave file a station), `radio.game.mjs` (how long one waits for music at 4 ms of jobs a frame; `index.html` on the
reference phone and a computer).

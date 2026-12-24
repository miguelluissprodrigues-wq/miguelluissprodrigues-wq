# radio — six stations of music that the game writes and plays

`src/audio/radio/`, system id `radio`. GAME_DESIGN C7. Every piece is composed from a seed (station, number) and played on instruments rendered by code: no recording, no existing
melody, no voice, no real name. Runs on `audio` (bus `music`); without it, or when sound is refused, the radio is silent and everything else works. Times in seconds, pitches as MIDI numbers.

| file | what |
|---|---|
| `index.js` | the system: when it plays, keys, menu page, save; `TIERS`, `DIAL` |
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

- Heard while somebody sits in `player.vehicle` (without `player`: `freedrive.car`) that is not wrecked, in play and not paused. On foot, in a pause, in the title: silent. The first station of a new game is Marginal 98.
- A station is joined 3 to 10 s into a piece, at a bar. It goes on while others play: whoever comes back finds the same piece further on, or another one when that is over. A pause stops this clock.
- Twelve pieces a station, always in the same order, begun at a random one: a piece returns after eleven others. Between two pieces an ident of about 3 s, a little melody of the station's own.
- A burst of static covers the change of station, about 0.3 s. The first time a station needs a moment while its notes are rendered.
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
| Marginal 98 | 97–117 | minor, dorian, major | saw arpeggio with echo, gated snare, synth bass, two-sided pad that gives way to the kick, saw lead, bell, electric piano |
| Fado Elétrico | 76–94 | harmonic and natural minor, middle in major | twelve-string (pairs of wires) with grace notes and repeated notes, nylon guitar, sub bass, rim, shaker, strings |
| Baía Lounge | 62–74, two bossa bars in one | major, dorian; sevenths, ninths | nylon guitar, vibraphone, piano solo, plucked bass, brushes, cross-stick |
| Linha Noite | 120–125 house, 127–133 techno | dorian, minor, phrygian | kick on four, rolling bass, chord stabs with echo, a riff, a resonant sixteenth line, noise that climbs |
| Onda Atlântica | 90–100 or 112–124 | major, mixolydian, minor | syncopated bass, hand drums, scraper, nylon guitar, reeds in thirds |
| Clássica da Costa | 64–78 in four, 88–108 in three | major, minor, lydian | piano, violin, viola, cello |

**To add a piece**: raise `CATALOGUE` (13 titles a station exist). **To change the sound**: `desks.js`; then run `radio.render.mjs`, `--stems` for each part alone, and set `trim` so that the six agree.

## Time, voices, memory

- Notes are placed `AHEAD` = 0.25 s ahead on the clock of the context, at each frame and, when none came for 90 ms, from a timer; when calls come slowly, 1.8 × the longest gap, up to 0.8 s. After a longer stop struck notes that were missed are left out, held ones come in for the rest of their time, and the beat stays where it was. A context that stands still is given nothing.
- One source a note: the timbre, vibrato and detuning are in the buffers. `Seats` counts at each beginning; when all are taken the least important note ends 30 ms earlier, or the new one is not played.
- Buffers are made when a piece needs them, as jobs of priority 2; the notes least recently used make room.

| `TIERS` | low | medium | high, ultra |
|---|---|---|---|
| `voices` | 16 | 22 | 28 |
| `doubles` (thirds, octaves, second voices of chords) | no | yes | yes |
| `hall` | two echoes | convolver, 1.7 s | convolver |

@@MEASURED@@

## Needs from others

- `audio`: `context`, `bus('music')`, event `audio:start`. Nodes are counted by an own `Nodes`, so they are not in `audio.stats()`.
- `ui`: show `radio:track` and `radio:station` (or `current()`), offer `next`, `prev` and the stations, then `showPlate(false)`.
- The actions are called `radioNext` and `radioPrev` in core, not `nextStation`, `prevStation`.
- `STATION_NAMES` in `src/content/names.js` and the table in GAME_DESIGN 5 still list the four stations of the first design; the names of C7 are in `styles/*.js`.

## Tests

`tests/unit/radio.compose.test.mjs` (all 72 pieces), `radio.play.test.mjs` (stand-in for WebAudio: whole pieces, one hour of two stations, stops, the dial, instruments, memory); `tests/e2e/radio.render.mjs` (sound: `tests/out/radio/renders.json` and one wave file a station), `radio.game.mjs` (`index.html` on the
reference phone and a computer).

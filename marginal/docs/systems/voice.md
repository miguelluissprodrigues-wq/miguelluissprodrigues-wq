# voice — who is heard

`src/audio/voice/`, who sounds how in `src/content/voices.js`; system id `voice` (last in the registry). GAME_DESIGN C13. Needs nothing; uses `ui audio characters player police missions` when they are there.
Seconds, metres. Every voice is made up; no real person's voice is used or imitated.

| file | what |
|---|---|
| `index.js` | the system: consent, one line at a time, ranks, display, mouth, sound, settings |
| `hosted.js` | the speech of the hosting page |
| `browser.js`, `names.js` | the browser's own speech; which of its voices suits whom |
| `casting.js` | who has which voice; two people of one scene are kept apart |
| `text.js` | seconds, syllables, pages of a line. Pure |
| `mouth.js`, `card.js`, `strings.js` | the jaw; "Hear the voices?"; words |

## To make somebody speak

**A new line**, written and spoken by this system:

```js
const how = await ctx.systems.voice?.say({ speaker: 'my.name', text: 'my.line', rank: 'happening', body: character });   // 'end' 'next' 'cut' 'stopped' 'dropped'
```

`say(o)` → Promise of why it is over; without a `text` a `TypeError`. It writes the line on the display itself: do not call `ui.subtitle` as well.

| field | |
|---|---|
| `speaker`, `text`, `vars` | i18n keys or plain words. The name stands before the line, or `name` instead of it |
| `rank` | `'story'` `'police'` `'happening'` (default) `'street'`, or a number between them (4, 3, 2, 1) |
| `body` | the Character, or whoever has one as `character` or `person`: for the mouth and the sex of the voice. `'player'`: the player |
| `by` | a key of `REGULARS`: that voice |
| `seed`, `temper` | which stranger he is (default: the seed of the body); of an officer `book easy nervous bent` |
| `lang` | `'en'` or `'pt'`; default: the language of the game |
| `id` | comes back in the events; default `line.<n>` |
| `screen: false` | not written |

**A line that a system writes itself**, with a clock of its own: write it as before and emit once, right after it,

```js
ctx.events.emit('speech', { kind: 'happening', speaker, key, vars?, seconds, body?, by?, seed?, temper?, talk?, card? });
```

`kind` is the rank, `key` the text and the id. Without voices nothing else happens and the line stands as its system wanted it. With voices this system writes it again in step with what is heard.
`talk`: an object with `left` (seconds until the system goes on) and `done`: while the line is heard `left` is kept at 0.5 or more, afterwards it is 0.16 or 0; when `done` becomes true the line stops. A line of the same `talk` ends the one before it. With `lines`, `i`, `mission` as in
`missions/talk.js` the lines that follow are read in the same reading. `card: true`: it stands on a card and not among the subtitles.

Emitted today, one emit each: `gameplay/missions/run.js` (`mouth`), `ai/police/index.js` (`say`), `ai/peds/index.js` (`shout`), `ai/peds/scripted.js` (`say`), `gameplay/activities/town.js` (`say`, `ask`), `gameplay/activities/locals.js` (`finish`), `gameplay/activities/kinds/wheels.js` (the question of the race), `gameplay/combat/index.js` (`speak`).

## API — `ctx.systems.voice`

| member | |
|---|---|
| `say(o)`, `stop()` | above; silence at once, also for those who wait |
| `on` | true, false, or undefined: not asked yet |
| `engine` | what would speak now: `'hosted' 'browser' 'resting' 'none' 'muted'`. `'resting'`: every engine that there is was refused or failed and is left alone for a while; `'muted'`: `audio.on` is off or `audio.master` is 0 |
| `speaking` | `{ id, speaker, engine, begun, share }` or null; `engine` `'written'` when nobody can speak it; `share` 0…1 of the line |
| `mouth` | 0…1 |
| `stats()` | `{ lines, dropped, written, failed: { code: n }, waiting, asking, ducked, engine, pace }` |

**Events.** Emitted: `voice:line { id, speaker, text, lang, engine, voice: { who, host, rate, pitch, female } }`, `voice:end { id, speaker, reason }`, `config:change { key: 'voice.engine' }` (no setting: the note on the Sound page has changed, open pages look again). Consumed: `speech game:pause game:resume game:teleport ui:quit i18n:change config:change`.
**Setting** `voice.on`: undefined until he was asked. **Commands** `voice.stats() voice.now() voice.say(text, o) voice.stop() voice.mouth()`.

## What happens

- **Asked once.** The first line that an engine could speak in play shows the card; the game stands (`pause('menu')`, context `dialog`) until he answers by tap, mouse, key or pad, and that line is the first one he hears. While no engine has a voice nobody asks. Before a yes nothing is spoken, not even the empty words that open the browser's speech.
- **Sound page**: *Voices* and *Hear a line*, with the engine in use under it, or why nobody speaks. Asking for the line switches voices on. When no engine takes it, its words stand in the place of that note and on the display. The rows are added to the page of `audio` (see "Needs from others"); without it there is a page *Voices*.
- **One at a time.** A higher rank cuts a lower one off. An equal or a lower one waits, the highest first: police 4 s, happenings 5 s, story 8 s, then it is dropped; four wait at most. A call of the street is said at once or never. For 0.6 s after a line of a story nobody but its talk speaks: others wait, a call is lost.
  A talk that waits stands still (`left` is kept at 0.5).
  The same holds when nobody can speak and lines are only written. The one exception: two lines in a row that other systems wrote on the display by themselves (`speech`) and that no voice was tried for; there the later one stands, as it would without this system.
  Who must wait has written over the words that are heard: they are put back, and his own come when it is his turn.
- **Words** stand as long as the line is heard, in pages that turn where the voice is. Without an engine: as long as it takes to read (15 letters a second, 1.8 s at least).
- **Going on by hand** in a talk stops the line at once; the next one is asked for 0.25 s later, so who taps through asks for nothing.
- **Sound**: `audio.duck` takes 8 dB off the world, the engine and the radio from the first sound of a line to the last one of a talk. With the sound off (`audio.on`) or the volume at 0 (`audio.master`) there are no voices, and a line under way stops.
- **Mouths**: open with the vowels, shut on m, b, p and at stops. Where the voice is comes from the engine (milliseconds, or the letter), between that from the clock; how long a line takes is learned from the lines before it. Only within 30 m of the camera.
- **A pause**: the hosting page holds its reading; the browser's is stopped and the line is said again, unless more than 70 % was heard.
- **Voices**: `REGULARS` (cast, both leads), `LOCALS`, `OFFICERS` and `OFFICERS_WOMEN` by temper (drawn from the officer's seed until `police` tells one) and by the figure's `person.female`; an officer without a figure has a man's voice, `PASSERS`. Who spoke within 25 s is remembered: the next one is at least 0.06 in pace and, of the same sex, 0.08 in pitch away. Whoever is in `REGULARS` or `LOCALS` keeps his voice as it is written there, unless another of them is too near: strangers make room, also those who spoke before him.

## The engines

| | the hosting page | the browser | none |
|---|---|---|---|
| when | `window.claude.use('tts')` gives something; before the browser | it has a voice for the language | else |
| has | four voices, pace; reads a whole talk in one go; tells which line and how many ms | a pitch and a pace, voices of the system; some tell the letter | the words |
| has not | pitch, volume: it follows the slider only at 0 (silence), else it is as loud as the page makes it. Portuguese may sound the same in all four: only the pace tells people apart | on many phones only one voice a language; the volume follows `audio.master`; iPhones ignore some of it | |
| language | `en`, `pt-PT` | pt-PT, else any Portuguese; British, Irish, Australian, else any English | |

**What the planner must declare on the host:** `tts: {}` beside what is declared already. Until then `use('tts')` gives null and the browser speaks.

**Errors of the hosting page.** `not_granted`: not asked again in this visit. `busy`: left alone for 4 s. `rate_limited`: 20 s, twice as long each time (320 s at most). Others, and nine seconds without a sound: 8 s. The line goes to the browser each time, or is written; it is told as one line.
**Errors of the browser.** `not-allowed`: until the next touch. Others, and 3.5 s without a sound: the line is written; after the second in a row the browser rests for 30 s. A line whose end is never told ends after 2.5 times its time and 8 s.
On a phone the first words must be spoken inside a touch: every tap after a yes opens the browser's speech once (an empty utterance).

## Cost

Nobody speaks: a frame is five comparisons. While somebody speaks: one look into a table, a few numbers, no object made; the figure's skin goes through one function more. No knobs, no draw calls.

## Needs from others

- `characters`: `setMouth(open 0…1)` on a Character, over whatever the clip does with the jaw; used as soon as it exists. Until then `mouth.js` puts a function of its own before `anim._skin` of the one who speaks and takes it away again.
- `core`: a way to add rows to a page of another system. Until then the function `rows` of the page `audio` in `shell._pages` is wrapped, and put back in `dispose`.
- `police`: `temper` (and `body`, the officer) in its `speech`, when officers have a temper. Without a body the nearest officer of that kind moves his mouth.

## Known limits

- **Nobody has listened to it.** Both engines were stand-ins in all tests; how the four voices of the host sound, how long they take to begin, and whether an iPhone lets the page's sound go on beside its speech is not known. `buttery` and `rounded` are given to the deeper voices by their names only.
- A notice without a speaker (`heat.say(null, …)`) that comes while a line is heard takes its place on the display until the next page.
- The answer card of a happening is spoken; the answers are not.
- Who changes the language during a line ends it.
- The figure of whoever sits in a closed car is not drawn on Low: no mouth to see.

## Tests

`tests/unit/voice.lines.test.mjs` (text, casting, the browser's voices), `voice.jaw.test.mjs` (the real animator), `voice.system.test.mjs` (the system; stand-ins in `voice.stand-in.mjs`); `tests/e2e/voice.story.mjs` (`VOICE=desk,tall,wide,street`): the question, the first talk of the first mission line by line in both languages, the Sound page, a call of the street, an order. Pictures: `tests/out/voice/`.

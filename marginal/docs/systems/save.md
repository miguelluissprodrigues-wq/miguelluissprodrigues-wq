# save — when the game is kept, where, and how one goes on

`src/gameplay/save.js`, `src/gameplay/save/`; system id `save`. DESIGN 4.11. Needs nothing; uses `missions heat player vehicles freedrive environment ui audio` when they are there.
Core builds, checks and applies the save object (`ctx.game.buildSave`, `applySave`, `autosave`, `loadSave`); this system says when, keeps the player's own slot, copies both to his
store on the hosting page, and opens another save or a new game in the running game. Seconds, metres, bytes.

| file | what |
|---|---|
| `save.js` | the system |
| `save/rules.js` | `Clock` (when), `held`, `refused` (may it), `decide` (which of two saves); pure |
| `save/format.js` | what a save is, its line for the player, as a document of the host; pure |
| `save/cloud.js` | `Cloud`: the store of the host; time comes through `tick`; pure |
| `save/fake.js` | `createFakeHost`: stand-in for that store |
| `save/place.js` | `put`: a save or a new game into the running game; `fresh`: the parts of a new game |
| `save/saga.js` | what the saga keeps for each lead; held by `missions`; pure |
| `save/view.js`, `save/strings.js` | the sign, the dark, the question over the title; words |

## API — `ctx.systems.save`

| member | |
|---|---|
| `save({ replace = false })` → boolean | into the player's own slot and the autosave, with sound and note; what the phone and "Rest and save" should call. False when `cannot`, or when nothing stays beyond the session; true when the browser keeps nothing but his account is taking saves. `replace`: also over a save of a later version |
| `cannot` | `'locked'` (the store on the quay is not his yet) `'away'` (more than 25 m from `venue.mare_store`) `'mission'` `'heat'` `'busy'` `'roam'` (free roam) `'newer'` (his slot holds a save of a later version of the game), or null. Words: `save.why.<it>`. Without a system `missions` the store counts as his |
| `slots` | `{ auto, 1 }`, each null or `{ t, x, z, money, missions, played }` (`played` in minutes) |
| `load('1' \| 'auto')` → Promise of boolean | opens a slot in the running game; behind the title he then plays. Slot `1` behind the title while the autosave is newer: he is asked first in a sheet (false when he goes back); in play the page "Saved game" asks. Cannot be opened: the game goes back to what it was, one note, false. Unknown slot: `RangeError` |
| `reset()` → Promise of boolean | a new game without loading the page again. The autosave is removed, the player's own slot stays. Exception: when `ui.markers()` still has a `home` that `missions.unlocked` does not know, the page is loaded again as the title does it, and the promise never resolves |
| `newGame()` | `reset()`, then Play |
| `asking` | a question stands over the title, or a save is being opened: menus take no keys |
| `cloud` | `'off'` no such host or it said no · `'waiting'` for the host · `'reading'` · `'on'` · `'asking'` · `'newer'` a later version of the game has saved there · `'refused'` given up |
| `answer('cloud' \| 'local', slot = 'auto')` → Promise of boolean | which of two saves counts: `'auto'` while `cloud` is `'asking'`, `'1'` while `save.state().offers[1]`. The autosave is opened, his own slot only put in place |

**Events.** Emitted: `save:done { slot, kept }` after every write of a slot, whoever wrote it; `player:spawn` after a save was opened (as at boot; `freedrive` puts the waiting car back on it).
Consumed: `game:ready core:play mission:pass mission:leave mission:tile player:respawn ui:quit i18n:change input:key`, and of the page `visibilitychange pagehide webglcontextlost` (not in tests, as in core).

## When

- Every 60 s of play, at heat 0, outside missions, standing or driving, not at 0 health. When it is not the moment it is asked again once a second.
- Within a second after a mission was passed or left, a tile was read, or hospital and arrest are over; two seconds after Play. When the mission has saved itself (`game.autosave()`) it is not done twice.
- When the page is hidden or closed, the context is lost, or he goes to the title: at once, also under an alert.
- **Never by this system while a mission is under way**: `missions` saves at each checkpoint, and that is where it goes on. What happened since is lost, as when he fails.
- **Never in free roam** (`game.roaming`): not by the clock, not at the end of the page, not by hand; the page "Saved game" says so and offers nothing to open. `load`, `answer('cloud')`, `reset` and `newGame` set `game.roaming` to false: what they open is the story. When that fails it is as before.
- By hand in the pause menu, page "Saved game", only at the store on the quay.

The minute's save is one job of the scheduler (priority 3) and one call of `game.autosave()`; at the end of a page it is done at once. Nothing is built per frame.

## What: who keeps which part

`{ v: 1, t, systems }`, `t` the stamp in ms. Measured sizes are at the end.

| part | holds | in a new game |
|---|---|---|
| `core` | place, heading, height | `spawn.default` |
| `environment` | clock, day, weather with its change under way, wetness | as this session found it at its start |
| `player` | health, armour, views of the camera; the vehicle he sits in, or the one he left within reach | 100, 0, none; the views stay |
| `freedrive` | the car that waits for him | one is brought |
| `combat` | weapons, rounds, the one in hand, pickups taken | none |
| `missions` | missions done, choices, tiles, hints known, the last checkpoint; once a story of the past was begun, `saga`: for each lead the part reached, debt or account, standing, suspicion, the purses, and the marbles (`save/saga.js`, missions.md "The saga") | none; known hints stay known |
| `economy` | money | 0 |
| `radio` | station, place in each programme | stays: taste, not progress |
| `save` | seconds played | 0 |

Not saved: heat (0 after loading), traffic, people, police, physics. Settings are not part of a save (`marginal.settings`, `ctx.config`) and never go to the host. Every part has its `v`, and its own system migrates it (`freedrive` 1 → 2); a part that is spoilt or too
new is left out with one note. A whole autosave that cannot be read (`storage.has`, but `check` says `'bad'`) counts as none; one note at Play says so. One of a later version is spoken of in a sheet over the title before anything is written over it (by a note at Play when he starts past the sheet). His own slot of a later version is shown as such and only replaced by "Replace that save".
 More than 64 KB: not written, said once, next try after ten minutes.
**A new system that saves** adds its part of a new game to `fresh()` in `place.js`; `save.system.test.mjs` fails until it does.

## Where

1. **The browser**, through `ctx.storage`: `marginal.save.auto`, `marginal.save.1`; `marginal.save.copies` (`{ id, auto, 1, lost? }`: the stamps of the copies this device knows; `lost`: slots whose save here could not be used, until he has chosen or a copy is written).
2. **The player's own store on the hosting page**, where there is one: documents `data/users/<id>/auto` and `data/users/<id>/slot1`, each `{ v, t, json }`, `json` the save as text (a document takes no lists in lists).
3. **Memory**, when the browser keeps nothing: the title says so, one note in play says so, everything else works.

The game starts from 1 (or from `window.claude.hot`) and never waits for 2. Rules of 2:

- Nothing is written before a read has answered from the server. An error, no answer within 10 s, or an answer from the cache is none; asked again after 5, 15, 60, 300 s, then given up for the session.
- Before every write the document is read: another device may have written. One call at a time, 3 s after the last save, 20 s apart; at the end of the page at once, as far as the browser lets it. A write that is refused is tried again like a read; the page of the menu says so, no note does.
- The newest stamp wins without a question when it is the one here. When another device has written since the save this session began from, **the player is asked**: over the title in a sheet; in play by a note and at the top of "Saved game". Until he answers nothing is written there; the browser goes on being written.
- The player's own slot: when the one here and the one there differ and the one there is not the copy this device knows, whichever is newer, neither is touched: a note in play, both on the page "Saved game", `answer(which, '1')`. The autosave goes on being copied. When there is none here, or a spoilt one, the other comes by itself.
- A save that `check` does not accept is never copied. Where the one here is spoilt or of a later version, the known stamp of that slot is forgotten and the copy there is offered, also when the host answers only after a new game was saved here, or on another day.
- A document of a later version of the game is never written over.
- The id of the person counts: on a browser that two people use, the stamps of one are not believed for the other. The saves in the browser are shared, as they always were.

### What the orchestrator must declare on the host

Capabilities `db: {}` and `user: {}` (beside `ui: { claims: "all" }`, which has nothing to do with saving). **No `rules`**: `data/users/<id>/` is private by itself, from the owner of the page, too. No `scopes` for `user`: only `id()` is used, no name or address.
Declare first, then publish the code. Until then `use` answers null and the game keeps to the browser. People outside the owner's organisation can write nothing there unless they are Editors: for them `cloud` becomes `'refused'`.
The declaration replaces the whole earlier one: include what the page has already.

## Without a reload

`put(ctx, save | null)` under a `'loading'` pause and an opaque cover: a mission under way is left, heat goes to 0; every system gets its part through `game.applySave` (missing ones the part of a new game); `player.respawn` sets him down and loads the place;
his old vehicles and the waiting one end with the next tick; his vehicle is made and he sits in it, or stands near the one he left. In play a checkpoint is started by `missions.start` and the first mission of a new game is on offer (it begins by itself only on Play); behind the title `missions` does so on Play.
**A reload by the host** (`window.claude.hot`): core's snapshot is the same object of `buildSave()`, taken at any moment, also in a mission (it goes on at its checkpoint) or under an alert (gone).

## Debug commands

`save.state()`, `save.dump()` → `{ save, total, most, parts }` (bytes), `save.now()`, `save.leave()` (as if the page went away), `save.manual()`, `save.load(slot)`, `save.reset()`, `save.newGame()`, `save.answer(which, slot)`, `save.corrupt(part = 'player' | null, slot = 'auto')`, `save.wipe()`,
`save.fakeHost({ latency, data, cached, never, hold, refuse, absent, id })` (a stand-in for the host's store from now on, also in the console: `window.__saveHost`), `save.fakeDocs()`.

## Needs from others

- `src/ui/menu/screens.js` has the new game without a reload (`save.newGame()`), the entry "Load your save" (it only calls `save.load('1')`, which asks when the autosave is newer), and leaves the keys to the question over the title (`save.asking`). `tests/e2e/save.tools.mjs` puts these three into an older copy of that file, and does nothing when they are there.
- `src/systems.manifest.js`: `save` after `economy`, once `missions` and `economy` are in it. The order among them does not matter to `save`.
- `missions`: "Rest and save" calls `save.save()` when it is there; `deserialize` in a running game should begin with `withdraw(); home?.remove(); home = null; stage.teach.known.clear(); pointing = null;`. Until it removes `home`, a new game after the store was opened in this page loads the page again (`leftover` in `place.js`); with that line it stops by itself.
- `player`: `deserialize` in a running game could take `vehicle` and `left` itself; then `place.js` gets shorter.

## Known limits

- The checkpoint of a mission holds the vehicle he had there. After loading that one stands about beside the one the mission makes.
- A save of which only a part is spoilt opens without that part, and is copied to the account like any other from then on.
- Heat is not given back when a save could not be opened.
- Two tabs of one browser write the same autosave; the last one wins.
- The browser may end the page before a write to the host at its end has left. The copy there is then up to 20 s old, or from before the last minute; the one in the browser is not.

## Size and cost

Measured in the game with 14 systems, mission 1 done, at the wheel, one weapon: 985 bytes; with the whole manifest, on foot beside the waiting car: 1008 (environment 287, player 226, core 104, missions 84, radio 68, combat 58, economy 20, save 18). A save made up of 60 missions, 80 pickups, all weapons and a checkpoint stays under
16 KB of the 64 (unit test). Building it 0.02 ms, building, checking and writing it 0.06 ms (mean of 200, desktop Chromium on the shared machine; no phone measured).

## Tests

`tests/unit/save.{rules,cloud,system}.test.mjs`; `tests/e2e/save.game.mjs [reload|slot|newgame|full|leave|spoilt|denied|cloud|hot|phone]` in the real map with 14 systems; part `leave` by the clock (`test: false`) for the page hidden and closed; part `full` with everything in `src/systems.manifest.js` and `missions economy save`. Pictures: `tests/out/save/`.

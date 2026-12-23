# The Casino — contract addendum

The owner asked for the casino in Estoril, and for the ability to play in it. This
document adds it. Where it differs from `docs/DESIGN.md` §0 or `docs/GAME_DESIGN.md`
§9 (which let the casino appear only as a labelled landmark), this document wins.

## 1. What it is

- The Casino stands where the map has it: at the top of the Estoril gardens, its
  glazed front facing the sea. On the map and on the building it is called only
  **Casino**. It is an original venue: no real name, logo, lettering, livery,
  interior layout or staff uniform of any real casino or operator.
- It is a place of leisure. The player walks in from the gardens, plays, and walks
  out. It is never a crime target, an employer, a villain or a mission giver, no
  mission requires gambling, and no weapon can be drawn inside. A wanted player is
  not let in (the doors stay shut while the heat level is above zero).
- Money is the game's own (`docs/GAME_DESIGN.md`, "Money"). There is no real money,
  nothing to buy and nothing to link to. A plate at the cashier says so in both
  languages ("Jogo de fantasia — sem dinheiro real" / "Play money only").
- Every result is drawn before its animation starts and is saved at once, so that
  leaving or reloading cannot undo a loss.

## 2. Systems

Two systems join the registry (the integrator adds them to DESIGN §6 and to
`src/systems.registry.js`, after `activities`):

| id | path | what |
|---|---|---|
| `interiors` | `src/world/interiors/index.js` | rooms the player can enter; the Casino hall is the first |
| `casino` | `src/gameplay/casino/index.js` | the games, their tables and machines, the chips, the cashier |

### 2.1 `interiors`

- An interior is a closed room built by code and placed out of sight of the outside
  world, with its own colliders. `interiors.register({ id, door, build, light })`,
  `interiors.enter(id)`, `interiors.exit()`, `interiors.current` (id or null).
- Events `interior:enter { id }` and `interior:exit { id }`. `ctx.game.interior` is
  the current id or null. While it is set: systems that draw or simulate the outside
  world do no per-frame work and draw nothing (terrain, ocean, buildings, flora,
  streets, traffic, pedestrians, landmarks, weather effects); `environment` gives the
  room's light instead of the sky's (no sun, no rain, a fixed exposure, the room's
  own reflection capture); the game clock keeps running; streaming keeps the area
  around the door loaded so that leaving is instant.
- Entering and leaving are a short fade (0.4 s each way). The player comes out where
  they went in, facing away from the door. A vehicle is left outside.
- A door is found from the map at run time: the middle of the landmark's façade
  that faces the gardens, 2 m in front of it. No new map data is needed.

### 2.2 The hall

One gaming hall, about 36 × 24 m and 6 m high: patterned carpet, columns, a coffered
ceiling with warm downlights and chandeliers, brass and dark wood. Along one wall a
bank of 24 slot machines; on the floor two roulette tables, two blackjack tables and
one banca francesa table; a cashier's cage; a bar with stools; the doors to the
gardens. Dealers behind the tables and 20 to 40 patrons, fewer on Low: standing,
sitting, playing, talking. It must look like a place worth walking into at the top
quality tier on the reference phone, and hold 60 frames a second there.

### 2.3 `casino`: the games

The player walks to a free seat or machine; a prompt offers to play; the camera
moves to a seated view and the game's controls appear. Leaving the seat returns to
walking. All four are played against the house, by touch, keyboard and mouse, or
gamepad, in both languages and in both phone layouts.

- **Roulette**, European: one zero, 37 pockets in the standard wheel order. Bets:
  straight 35:1, split 17:1, street 11:1, corner 8:1, six line 5:1, dozen and
  column 2:1, red or black, odd or even, low or high 1:1. Table limits 5 € to 500 €
  a spot and 2,000 € a spin. The wheel and ball are animated to the drawn number.
- **Blackjack**: six decks, cut at three quarters of the shoe; the dealer stands on
  every 17; blackjack pays 3:2; double on any first two cards; one split (split aces
  take one card each); insurance when the dealer shows an ace; no surrender. Limits
  10 € to 1,000 €.
- **Slot machines**: four original machines, each with five reels of three rows and
  nine lines, 1 € to 25 € a line, a return of about 94 %, symbols of the coast
  (sardine, sun, lighthouse, tile, anchor, wave, bell, star). No theme taken from a
  film, a series, a game or a brand.
- **Banca francesa**, the Portuguese dice game: three dice are thrown until the sum
  is 14, 15 or 16 (*grande* wins), 5, 6 or 7 (*pequeno* wins) or all three show one
  (*ases* wins); any other throw is thrown again. Grande and pequeno pay 1:1, ases
  pays 61:1. Limits 5 € to 500 €.
- Chips of 5, 25, 100, 500 and 1,000 €. Bets come straight from the player's money
  and winnings go straight back (`economy`, with a stand-in until it exists); the
  chips on the table are how it is shown.
- Random numbers come from a generator seeded from `crypto.getRandomValues` at the
  start of each visit. Tests prove the rules, every payout, the shoe, the wheel
  order, and the long-run return of each game within a tolerance.
- The house keeps its edge: nothing in the game makes gambling a reliable way to
  earn. A session's losses are capped only by the player's money; winnings above
  25,000 € in one visit close the table for that visit ("the house thanks you").

## 3. Look and sound

Brass, green baize, lacquered wood, chips that stack and slide, cards that are dealt
and turned, a ball that rattles and drops, reels that spin and stop one by one,
dice that tumble. Hooks for `audio` at every one of these. The interface follows
`docs/GAME_DESIGN.md` §7 (road-sign lettering, the game's palette) and
`docs/PHONE.md` (targets, layouts, no text under 11 px).

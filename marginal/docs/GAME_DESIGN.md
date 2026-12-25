# Cascais City — Costa do Sol · Game design

Everything here is original to this game. Names of people, companies, vehicles, radio
stations and venues are invented; if a name here turns out to match something real,
change it. Real things in the game are limited to geography and public landmarks, under
the originality rules of `docs/DESIGN.md` section 0. This document is frozen before
build wave 2; the HUD and screen mock-ups of section 7 are binding for the UI. On phones
`docs/PHONE.md` wins where it differs.

Every player-facing string exists in English and in European Portuguese (pt-PT spelling
and vocabulary). Proper names are not translated.

## 1. Premise

Early summer. **Tiago "Tico" Maré**, 27, steps off the train at Cascais after four years
driving delivery trucks abroad. He grew up in the fishermen's quarter and was once the
fastest kart kid on the coast, until the money ran out. He is back because the family
trawler, the *Flor da Baía*, has been seized over a debt quietly bought up by
**Vasco Quintela**, a developer who is buying the bay one berth, one licence and one old
house at a time. Tico has one marketable talent: nobody on the Linha drives like him.
He starts taking driving jobs to buy the boat back and ends up taking Quintela's
operation apart.

Tone: sun, salt, dry humour, small-town loyalties. A crime caper (see the amendment of 23 December, C2).

## 2. Cast

| who | role |
|---|---|
| **Tico Maré** | the player. Quiet, stubborn, funny when cornered. |
| **Mestre Zé Maré** | his father, fisherman. Proud; disapproves of how Tico earns the money. Keeps the family's fishing-gear store on the quay. |
| **Tia Graça** | aunt; runs *A Nortada*, a kiosk-tasca ("quiosque") with a few terrace tables on a public square by the bay. Gives the first jobs. |
| **Bia Sardinha** | childhood friend, mechanic; works out of a shed in an industrial yard at Alcabideche. Repairs, resprays, upgrades, buys cars, sets time trials. |
| **Nigel "o Inglês" Ashdown** | faded British yacht broker living on a boat at a marina pontoon. Fixer who knows everybody's secrets. |
| **Íris Valadão** | runs the night races on the Marginal with her crew, *a Linha*. Rival, then ally. |
| **Vasco Quintela** | developer, antagonist. Charming in public, patient, ruthless. Lives in a modern walled compound in the Quinta da Marinha area. |
| **Hélder "Caixão" Caixeiro** | Quintela's driver and enforcer, former rally co-driver. Recurring chase opponent. |
| **Inspetora Teodora Rocha** | detective who wants Quintela and is happy to use Tico to get him. |
| **Dona Amélia** | elderly neighbour being squeezed out of her home; her thread is the heart of chapter 3. |

Quintela's company and every other organisation in the story are invented. No real
business, institution or residence is a target, an employer, a villain or a mission
giver.

## 3. Story missions

Four chapters, twelve missions. Each mission is authored as data (steps, triggers,
dialogue) for the mission runtime. Dialogue is short subtitled lines in English and
European Portuguese. Every mission marker and meeting point is a public space or one of
the invented venues of section 9, referenced by anchor id.

**Chapter 1 — Maré Baixa (Low Tide)**

1. **Regresso** — Arrive by train in the late afternoon, the light graded warm. Walk from the station forecourt to the
   square by the bay where *A Nortada* stands (on-foot tutorial: move, sprint, camera).
   Take Tia Graça's tired van to the fishing quay, load crates at the family store, and
   bring them back to the kiosk (driving tutorial: throttle, brake, handbrake, GPS).
   Unlocks the safehouse (the Maré store on the quay) and saving.
2. **Carga Fresca** — Deliver fish crates to three seafront drop points — a beach car
   park, a lay-by on the Marginal and a square — where the cooks wait with their
   trolleys, before the fish spoils: timer plus a cargo-care meter that drops with
   impacts and hard cornering.
3. **O Inglês** — Meet Nigel on the marina pontoon. Drive his "borrowed" classic
   convertible to a viewpoint at Monte Estoril without a scratch while he talks; then
   shake off two of Quintela's cars (first pursuit, no police).

**Chapter 2 — Linha**

4. **Noite na Marginal** — Qualify in Íris's night sprint along the Marginal, from a
   seafront car park in Cascais to a beach car park at São João do Estoril, against
   three drivers, with live traffic.
5. **Oficina** — Fetch a project car for Bia from a lay-by on the hill road above
   Malveira da Serra and bring it down the Guincho road intact to her yard; then set a
   lap under her target time at the Autódromo.
6. **Vista Mar** — Tail Caixão's SUV from the public gardens at Estoril to a viewpoint
   car park above the coast without being noticed (stay inside a distance band; too
   close or too far fails).
7. **Papelada** — At night, slip on foot into Quintela's site cabin, an invented cabin
   in a fenced yard on a vacant plot (guards with vision cones, no weapons needed),
   take the land-registry folder, and get away by car with heat 2.

**Chapter 3 — Costa do Sol**

8. **Maré Viva** — Take three of Quintela's company vans from public car parks around
   town and deliver each to Bia's yard before the clock runs out. Police attention
   grows with each.
9. **Estrada do Guincho** — Chase Quintela's courier out along the coast road and stop
   the car before it reaches the car park at the Guincho dunes (pursuit with a damage
   bar on the target).
10. **Casa da Dona Amélia** — From a public square in the old town, drive Dona Amélia
    and her whole life in a loaded van to the square at Alcabideche where her daughter
    waits, gently, while Caixão's cars try to run you off the road.

**Chapter 4 — Boca do Inferno**

11. **Leilão** — Cross the whole map in rush hour, from the Guincho dunes car park to
    the station forecourt at São Pedro do Estoril, to hand the bought-back debt papers
    to the court clerk before her train leaves; then, wearing Rocha's wire, accept
    Quintela's challenge: a two-car duel at the Autódromo.
12. **Boca do Inferno** — Quintela runs with the ledger. A multi-stage chase from his
    compound along the cliffs under heat 4, ending at the Boca do Inferno viewpoint.
    Final choice: hand the ledger to Rocha or to Nigel (two short endings). The
    *Flor da Baía* sails again either way.

Missions 1–3 use only the verbs drive-to, deliver and escape and are built first.

## 4. Side activities

- **Táxi** — pick up fares at taxi ranks and squares, drive them to the public place
  they ask for; pay depends on time and comfort.
- **Estafeta** — scooter courier runs between public drop points against the clock.
- **Volta de tuk-tuk** — drive tourists past landmark checkpoints smoothly (comfort
  meter); they tip for views and complain about kerbs.
- **Corridas de rua** — six street races that unlock after mission 4.
- **Contra-relógio** — time trials: Autódromo laps, the Guincho hill road, old-town
  sprint.
- **Saltos** — ten marked stunt jumps.
- **Azulejos** — sixty hand-painted tiles hidden around the map in public places; each
  one found fills a square of a mural on the safehouse wall.
- **Miradouros** — twelve viewpoints to discover; each becomes a postcard in the phone.
- **Encomendas da Bia** — a list of specific car models she wants delivered undamaged.
- **Street encounters** (random): return a snatched bag, give a stranded driver a push
  start, take a lost tourist to a landmark, an impromptu race invitation at a red light.

## 5. Systems

**Heat ("Alerta")** — levels 0 to 5, shown as up to five blue siren-lamp pips (7.4).
The system id is `heat`; it emits `heat:change { level, prev }`.

| level | cause (examples) | response |
|---|---|---|
| 1 | reckless driving near a patrol, hitting a parked car, a punch | nearest patrol follows and orders you to stop; give up or leave their sight |
| 2 | hit-and-run, stealing an occupied car, ignoring level 1 | two cars pursue, try to box you in |
| 3 | hitting an officer's car repeatedly, weapon fired | more cars, PIT attempts, roadblocks on your route |
| 4 | sustained mayhem | intervention vans, helicopter with searchlight |
| 5 | story finale, extreme play | everything, closed roads |

Heat has two states. **Seen**: at least one officer has sight of you; the pips blink.
**Search**: nobody has sight; the pips glow steady, a search zone shows on the tile map
and a search bar drains. Stay unseen until the bar is empty and heat returns to 0. A
respray at Bia's yard or at one of the two roadside spray tents clears heat up to level
2. Being stopped and surrounded at low speed for a few seconds, or pulled from the car,
means **arrested**: restart on the public pavement outside the police station minus a
fine and your weapons (7.11). Health zero means **knocked out**: restart outside the
Hospital minus a bill (7.11). Heat is not saved; it is 0 after loading.

**Health and harm** — 100 health, regenerates slowly up to 50. Food carts on squares
and promenades (pastel de nata, bifana, grilled sardines) restore it. Vest pickup adds
100 armour. Characters who are hit fall and fade; no blood.

**Weapons** — fists, wooden bat, pistol, shotgun. Invented names, generic shapes.
Switched with a simple inline strip (7.6). Bystanders are never mission targets.

**Vehicles** — any unlocked car can be taken; occupied cars mean pulling the driver out
(a crime if seen). Parked cars may be locked: a short break-in, sometimes an alarm.
Damage: bodywork deforms, lights break, handling degrades, the engine smokes then
fails; cars in deep water stall and sink. Fuel is not simulated.

**Money (€)** — earned from missions, activities, cars sold to Bia (one a day),
collectibles. Spent on repairs and resprays, upgrades (engine, tyres, brakes, colour),
outfits (from the wardrobe trunk at a safehouse), fines and hospital bills, and three
properties with garages, each an invented structure on vacant ground: the loft over the
Maré store, a hillside garage at Monte Estoril and a boat shed on the marina
hardstanding.

**Phone** — in-game menu (7.15): Mapa (full map, waypoints, legend), Missões, Contactos
(call Bia for your stored car, Nigel for jobs), Rádio, Câmara (photo mode), Definições,
Guardar (only at a safehouse; autosave after missions).

**Radio** — four generative stations composed in code, plus engine-only "off". The
names are obviously invented and there are no presenters, real songs or jingles; a
station is identified by a short synthesised chime and its name toast (7.7).

| id | name | music |
|---|---|---|
| `paredao` | Emissora do Paredão | sunny synth-pop |
| `cais7` | Cais 7 | slow plucked strings |
| `guincho` | Posto do Guincho | electronic |
| `boca` | Boca do Inferno FM | surf-rock drive |

**World rhythm** — one game day is 48 real minutes. Traffic peaks 08:00–09:30 and
17:30–19:30 and is sparse at night. Beaches fill 11:00–18:00 in clear weather;
promenade joggers at dawn; old town busy in the evening. Church bells on the hour.
A suburban train with a generic livery runs the Linha de Cascais. Summer weather:
mostly clear, sea fog at Guincho some mornings, the odd overcast day and shower, steady
north wind in the afternoon (the *nortada*).

## 6. Vehicles (all invented)

Vehicles have neutral ids and no maker names. The display names are uncommon Portuguese
coastal, wind and nautical words; they live only in `src/content/names.js`.

| id | display name | class |
|---|---|---|
| `city_a` | Calhau | city car |
| `hatch_a` | Poente | hatchback, the car you see everywhere |
| `sedan_a` | Enseada | saloon |
| `estate_a` | Enseada SW | estate |
| `suv_a` | Arriba | SUV |
| `coupe_a` | Suão | sports coupé |
| `super_a` | Lestada | supercar |
| `classic_a` | Sotavento '72 | classic convertible |
| `pickup_a` | Restinga | pickup |
| `van_a` | Mareta | panel van (also the ambulance body) |
| `minibus_a` | Mareta 12 | minibus |
| `tuk_a` | Rebojo | tuk-tuk |
| `bus_a` | Barlavento | city bus |
| `scooter_a` | Zunido | scooter |
| `moto_a` | Vazante R | motorcycle |

Service variants: `taxi_a` (Enseada), `police_a` (Poente), `police_b` (Arriba),
`ambulance_a` (Mareta), with generic liveries of our own.

No body combines the identifying features of one real model. Plates read `CS·0000`
(two letters, a middle dot, four digits), a format that cannot be a valid registration.

## 7. HUD and screens

Our own design, drawn from the place. Its signature elements are the **tile map**, the
**heading tape** with the **heat row**, **postcards** and **paper slips**. There are no
wheels of any kind, no star ratings, no corner radar and no full-screen result banners.

### 7.1 Metrics, palette, lettering

- **Design space:** 1280 × 720 CSS px. All positions and sizes below are in that space.
  The HUD root is scaled to the size of the view, not of the window, through container
  units: ten design px are one `em`, clamped so that no scale falls under 0.4 or rises
  above 2 (`docs/PHONE.md` §2); no text is smaller than 11 CSS px. Each block keeps
  its corner (top-left, top-centre, top-right, bottom-left, bottom-centre,
  bottom-right) and its margin × the scale. Safe margin 24 px, plus
  `env(safe-area-inset-*)`. A view higher than wide has a design space and an arrangement
  of its own (7.17).
- **Palette:**

  | name | value | use |
  |---|---|---|
  | cobalt | `#1F4E8C` | tile-map frame, zone plate, waypoint, route, menu accents |
  | cobalt light | `#8FB3E8` | small caps titles on dark |
  | lamp blue | `#3B82F6` | heat pips, armour, police markers |
  | terracotta | `#C4683F` | health, mission markers, buildings on maps, warnings |
  | turquoise | `#2BA6A0` | money, activities |
  | ochre | `#D9A441` | posters, beaches on maps |
  | cream | `#F3EBD2` | sea on maps, postcards, paper |
  | calçada black | `#1B1B1D` | panels (at 70–80 % opacity), text on paper |
  | white | `#FFFFFF` | roads on maps, text on dark |

- **Lettering:** road-sign lettering = "Barlow Condensed" 600/700, upper case for
  labels, also used for all numerals; body text = "Barlow" 400/500. Fallback stack
  `"Arial Narrow", "Roboto Condensed", system-ui, sans-serif`. Paper slips use
  `ui-monospace, "Courier New", monospace` for their values.
- **Numbers:** English `€1,250`, `1.2 km`; Portuguese `1 250 €`, `1,2 km`. Clock is
  24-hour `18:04` in both.
- **Motion:** transitions 150–300 ms ease-out. With `prefers-reduced-motion`, slides
  become fades and blinking becomes a slow 1 Hz brightness pulse.
- The HUD is DOM/CSS/SVG; the two maps are 2D canvases. Prompts show key or button
  glyphs from `ctx.input.glyph(action)` for the device in use.

### 7.2 HUD layout

One cell = 16 × 20 px. On foot the E block is absent; unarmed, D2 is absent.

```
┌────────────────────────────────────────────────────────────────────────────────┐
│                                                                                │
│  ┌─ A ──────────────┐       ┌─ B ────────────────┐              ┌─ C ───────┐  │
│  │ CARGA FRESCA     │       │NO · · N · · NE ◆ E │              │           │  │
│  │ Entrega as caixas│       └─────────▲──────────┘              │ tile map  │  │
│  │ 02:41  CARGA ▓▓▓░│             B2 ● ● ●   1,2 km             │ 200 × 200 │  │
│  └──────────────────┘                                           │           │  │
│                                                                 │     ▲     │  │
│                                                                 │           │  │
│                                                                 │           │  │
│                                                                 │           │  │
│                                                                 │           │  │
│                                                                 └───────────┘  │
│                                                                 [C2 CASCAIS ]  │
│                                                                 [C3 Av. Rei ]  │
│                                                                 C4 18:04 1250€ │
│                                                                                │
│                                                                 ┌─ G ───────┐  │
│                                                                 │ + 400 € ▧ │  │
│                                                                 └───────────┘  │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                                │
│                                                                E2 ♪ Cais 7     │
│                                  H  [F] Entrar                     ┌─ E ────┐  │
│                  ┌─ F ──────────────────────────────────────┐      │3 ╭───╮‡│  │
│                  │ TIA GRAÇA: Leva a carrinha ao cais.      │      │ ╱  87 ╲│  │
│                  └──────────────────────────────────────────┘      │  km/h  │  │
│  D ▣ ▬▬▬▬▬▬▬▬▬▬▬  D2 [pistol 12·48]                                └────────┘  │
│    ♥ ▬▬▬▬▬▬▬▬▬▬▬                                                               │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘
```

| id | element | corner | x | y | w | h | shown |
|---|---|---|---|---|---|---|---|
| A | objective card | top-left | 24 | 24 | 320 | 56 with a one-line objective, 76 with two lines; + 32 with the timer/meter row | during a mission or activity |
| B | heading tape | top-centre | 470 | 20 | 340 | 28 | always in play |
| B2 | heat row | top-centre | 589 | 56 | 102 | 14 (+ 6 for the search bar) | heat ≥ 1 |
| C | tile map (200 × 200 map in an 8 px frame) | top-right | 1040 | 24 | 216 | 216 | always in play |
| C2 | zone plate | top-right | 1040 | 244 | 216 | 22 | always |
| C3 | street plate | top-right | 1040 | 268 | 216 | 20 | when on or beside a named street |
| C4 | clock and money | top-right | 1040 | 292 | 216 | 22 | always |
| G | notification postcards | top-right | 1040 | 324, stacking down | 216 | 64 each, at most 3 | on `ui:notify` |
| D | armour bar, health bar | bottom-left | 24 | 664 and 682 | 202 | 14 each | always (armour only when > 0) |
| D2 | weapon chip / weapon strip | bottom-left | 242 | 660 | 96 (strip: up to 242) | 36 | armed / 1.5 s after switching |
| E | vehicle cluster | bottom-right | 1096 | 596 | 160 | 100 | in a vehicle |
| E2 | station toast | bottom-right | 1056 | 564 | 200 | 24 | 3 s after the radio changes |
| F | subtitles | bottom-centre | 280 | bottom edge at 664 | 720 | 28 or 56 | while a line is spoken |
| H | context prompt | bottom-centre | centred on 640 | 568 (or 12 px above F) | fits content | 28 | while a prompt is active |

During dialogue scenes and the result postcard the HUD other than F dims to 50 %.

### 7.3 Objective card (A)

```
┌──────────────────────────────────────────┐
▌ CARGA FRESCA                             │   11 px small caps, cobalt light
▌ Entrega as caixas no largo               │   16 px white, at most 2 lines
▌ 02:41                    CARGA ▓▓▓▓▓▓░░░ │   timer 22 px · meter 150 × 6 px
└──────────────────────────────────────────┘
```

- Panel: calçada black at 78 %, 4 px terracotta left border, padding 12 px.
- Line 1: mission or activity title. Line 2: the current objective.
- Optional third row: a timer (left, `mm:ss`; turns terracotta and pulses each second
  under 10 s) and/or one meter (right; a 10 px caps label and a 150 × 6 px bar).
- When the objective changes, the old line is struck through for 600 ms, the new one
  replaces it and the left border flashes white for 400 ms.
- Outside missions and activities the card is hidden.

### 7.4 Heading tape and heat row (B, B2)

```
        ┌──────────────────────────────────────────────────────────┐
        │ ╷  ·  ╷  ·  ╷  ·  ╷  ·  ╷  ·  ╷  ·  ╷  ·  ╷  ·  ╷  ·  ╷  │   340 × 28
        │ NO          N           NE     ◆     E        ⚑          │   120° visible
        └────────────────────────────▲─────────────────────────────┘
                              ◍   ◍   ◍                      1,2 km
                              ▔▔▔▔▔▔▔▔▔                (distance to the
                           heat row + search bar         active marker)
```

- **Tape:** a 340 × 28 px strip, calçada black at 70 %. It shows 120° of the compass
  around the camera heading, 2.83 px per degree. Ticks every 5° (4 px) and every 15°
  (8 px); letters every 45° in 13 px road-sign lettering — English N NE E SE S SW W NW,
  Portuguese N NE E SE S SO O NO — with N in terracotta. A fixed white lubber line and
  a small triangle under the strip mark the heading.
- **Markers** slide along the bottom edge of the tape at their bearing: waypoint (cobalt
  diamond ◆), mission (terracotta pennant ⚑), home (white house). A marker outside the
  visible 120° sticks to that end of the tape with a small arrow. The distance to the
  active marker (mission, else waypoint) is printed under the right end of the tape,
  12 px.
- **Heat row:** centred under the tape at y 56. One pip per heat level, so one to five
  pips; each pip is a 14 × 14 px siren lamp (a blue dome on a short base), 8 px apart,
  the row centred on x 640. The row is hidden at heat 0.
  - **Seen** (police have sight of you): the pips blink at 2 Hz, odd and even pips in
    alternate phases, lamp blue with an 8 px glow.
  - **Search** (nobody has sight): all pips glow steady at 80 % brightness, and a
    2 px search bar the width of the row, 4 px under it, drains from right to left
    over the search time.
  - A new pip pops in (scale 1.4 → 1 in 200 ms). When heat returns to 0 the row fades
    out over 0.6 s.

### 7.5 Tile map, plates, clock and money (C, C2, C3, C4)

```
╔═◜══════════▲═══════════◝═╗   216 × 216 outer; 8 px cobalt azulejo frame with a
║ ░░░░░░░ land ░░░░░ ▒▒▒   ║   white inner line and a quarter-circle motif in each
║ ░░ ▓▓ ░░ ═══════ road ══ ║   corner; the white ▲ on the frame points north
║ ░░ ▓▓ ░░ ║ ░░ ▓▓▓ ░░░░░  ║
║ ═════════╬══════ ◆ ════  ║   ▓ buildings (terracotta)   ═ roads (white)
║ ░░░░░ ➤  ║ ░░░░░░░░░░░   ║   ➤ player (cobalt arrow)    ◆ waypoint
║ ░░░░░░░░ ║ ░░░ ⚑ ░░░░░   ║   ⚑ mission                  ┄ GPS route (cobalt)
║ ~~~~~~~~~~~~~~~~~~~~~~~  ║   ~ coast line (cobalt)
║   sea (cream)  ‿‿‿ −5 ‿  ║   ‿ depth lines
╚═◟══════════════════════◞═╝
┌──────────────────────────┐
│ CASCAIS                  │   C2 zone plate: white on cobalt, 14 px caps
├──────────────────────────┤
│ Avenida Rei Humberto II  │   C3 street plate: black on white, 13 px
└──────────────────────────┘
  18:04              1 250 €     C4 clock (left) and money (right), 18 px numerals
```

- **Panel:** a 200 × 200 px map inside an 8 px frame styled as a cobalt azulejo tile.
  North-up by default; heading-up is a setting. In north-up the player arrow rotates;
  in heading-up the map rotates and the north triangle travels round the frame.
- **Scale:** on foot 1 px = 1.5 m (300 m across). In a vehicle 1 px = 2 m up to
  50 km/h, widening linearly to 1 px = 4 m at 110 km/h, smoothed over 1 s.
- **Colours** (nautical chart): sea cream with depth lines (1 px, cobalt at 40 %, at
  −2, −5 and −10 m); coast drawn as a 1.5 px cobalt line; land pale `#E2E6D6`; beaches
  ochre at 50 %; parks `#CBD8B4`; roads white with a 1 px `#B9B4A4` casing (main roads
  4 px, others 2 px); railway a black-and-white dashed line; buildings terracotta.
  No labels inside the tile map.
- **Markers:** player = 14 px cobalt arrow with a white outline, always at the centre;
  waypoint = cobalt diamond; mission = terracotta pennant; home = white house on a
  cobalt disc; activity = turquoise ring; GPS route = 3 px cobalt line with white
  casing under the markers. With heat: police units = 6 px lamp-blue dots, each with a
  pale 60° wedge while it has sight of you; in search state the search zone is a dashed
  cobalt circle with a light hatch. Markers outside the map stick to the inner edge of
  the frame.
- **Plates:** the zone plate shows `world.zoneAt`; the street plate shows the street
  name, like the tiled street plaques of the town; both cross-fade (200 ms) on change.
- **Clock and money:** 18 px road-sign numerals. Money counts up or down over 600 ms
  when it changes and flashes turquoise (gain) or terracotta (loss).

### 7.6 Health, armour and weapons (D, D2)

```
 ▣ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬      armour: 14 px shield icon + 180 × 6 px bar, lamp blue
 ♥ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬░░░░░      health: 14 px heart icon + 180 × 6 px bar, terracotta

 weapon chip (armed):          weapon strip (1.5 s after switching):
 ┌────────────────┐            ┌──────┐┌──────┐┌──────┐┌──────┐
 │ pistol 12 · 48 │            │ fist ││ bat  ││pistol││shotgn│   56 × 36 each
 └────────────────┘            └──────┘└──────┘└▔▔▔▔▔▔┘└──────┘   current: cobalt
      96 × 36                                                     underline
```

- Two slim horizontal bars, icons at x 24, bars at x 46. Track: black at 50 %. The
  armour bar exists only while armour > 0. Lost health shows as a white segment that
  drains in 400 ms. Under 25 health the bar pulses at 1 Hz. After 5 s at full health
  with no threat both bars fade to 40 % opacity.
- **Weapon chip:** only when a weapon other than fists is in hand: a white silhouette
  and `clip · reserve` ammo in 16 px numerals (no numbers for the bat).
- **Weapon strip:** pressing `weaponNext` (Q) or `weaponPrev` shows the owned weapons
  as an inline row of chips in the fixed order fists, bat, pistol, shotgun, starting at
  x 242, and moves the cobalt underline to the next one. The strip hides 1.5 s after
  the last press. There is no wheel and time does not slow.

### 7.7 Vehicle cluster and station toast (E, E2)

```
                 ┌──────────────────────┐
                 │ ♪ Cais 7             │   E2 station toast, 200 × 24, 3 s
                 └──────────────────────┘
        ┌───┐      ╭───────────────╮      ‡    wrench icon: 18 px, top-right
        │ 3 │    ╱                   ╲         gear: 20 px in a 26 × 26 square,
        └───┘   │        87           │        top-left (R, N, 1–6)
                │       km/h          │        speed: 56 px condensed numerals
                ╵                     ╵        rev arc: 180°, radius 72, 3 px
```

- The cluster is a 160 × 100 px block. The rev arc is a thin half circle (radius
  72 px, 3 px stroke) centred at the bottom middle of the block, filling clockwise from
  the left with rpm; the last 12 % before the redline is terracotta, the rest white.
- Speed: big condensed numerals (56 px) centred inside the arc, `km/h` in 11 px caps
  under them.
- Gear letter: top-left of the block.
- Wrench icon: top-right, shown when vehicle health is under 0.6, blinking under 0.25.
- **Station toast:** a small plate above the cluster with a note glyph and the station
  name (or "Rádio desligado" / "Radio off"), shown for 3 s whenever the station
  changes.

### 7.8 Subtitles and context prompt (F, H)

```
                           ┌───┐
                           │ F │ Entrar                      H: glyph plate + verb
                           └───┘
      ┌────────────────────────────────────────────────────┐
      │ TIA GRAÇA  Leva a carrinha ao cais e volta inteiro. │  F: at most 2 lines
      └────────────────────────────────────────────────────┘
```

- **Subtitles:** bottom-centre, at most 720 px wide and 2 lines, 18 px white on a
  calçada-black plate at 60 %; the speaker's name in 12 px terracotta caps before the
  line. The plate's bottom edge is at y 664.
- **Context prompt:** centred just above the subtitles (at y 568, or 12 px above the
  subtitle plate when it has two lines): a 28 px key or button glyph plate followed by
  the verb in 16 px, for example `[F] Entrar` / `[F] Enter`, `[E] Falar` / `[E] Talk`.
  Only one prompt shows at a time (the nearest target).

### 7.9 Notifications (G)

```
                                   ┌───────────────────────────┬─────┐
            slides in from the     │ Corridas de rua           │ ▧▧▧ │   216 × 64
            right edge  ◀───────   │ desbloqueadas             │ ▧▧▧ │   stamp 28 × 34
                                   └───────────────────────────┴─────┘
```

Small postcards that slide in from the right edge under the tile map (first at y 324,
the next 8 px below). Cream card, 1 px `#B9B4A4` border, 13 px black text (at most
2 lines), and a small perforated stamp on the right in the colour of the kind: info
cobalt, mission terracotta, money turquoise (with the amount), warning black. Slide in
250 ms, stay 5 s, slide out. At most 3 are visible; newer ones push older ones down;
the rest queue.

### 7.10 Mission result — the "postal"

```
          x 360                                                    x 920
   y 480  ┌──────────────────────────┬────────────────────────────────┐
          │                          │  ≋≋≋≋≋≋  ( CASCAIS )     ┌────┐ │
          │   flat poster picture    │  ≋≋≋≋≋≋  ( 14·VI   )     │ ≈≈ │ │
          │   of the mission place   │                          │selo│ │
          │                          │   C U M P R I D A        └────┘ │
          │   CARGA FRESCA           │  ──────────────────────────     │
          │                          │  + 400 €                        │
          │                          │  Desbloqueado: Corridas de rua  │
   y 672  └──────────────────────────┴────────────────────────────────┘
```

- A postcard, 560 × 192 px at x 360, y 480, in the lower third of the screen. It slides up in 300 ms,
  stays 6 s or until `confirm`, then slides away. The game is not paused and the rest
  of the HUD dims to 50 %. It is never a full-screen banner.
- Left half: a flat poster-style picture in the palette with the mission title in
  road-sign caps. Right half, the address side: a cobalt stamp ("selo", 44 × 54 px)
  top-right, wavy franking lines and a round postmark with the zone name and the game
  date, the ink word `CUMPRIDA` / `COMPLETED` rotated −8°, then the reward lines
  (money, unlocks).
- Failure uses the same card in grey with the ink word `DEVOLVIDO` / `RETURNED`, one
  line with the reason, and two choices: `Repetir` / `Retry` (`confirm`) and
  `Sair` / `Leave` (`back`).

### 7.11 Arrested and knocked out — paper slips

```
                    ┌──────────────────────────────────┐
                    │  AUTO DE NOTÍCIA        N.º 0417 │
                    │  ──────────────────────────────  │     300 × 180, off-white
                    │  Local      Monte Estoril        │     paper, rotated 2°,
                    │  Infração   Alerta 3             │     centred, y 420–600
                    │  Coima      150 €                │
                    │  Armas apreendidas   Sim         │
                    │                 [Enter] Continuar│
                    └──────────────────────────────────┘
```

- **Arrested:** the picture desaturates to greyscale over 0.8 s while time slows to
  0.25, and a small paper slip appears: `AUTO DE NOTÍCIA` / `OFFENCE NOTICE`, with a
  number, the zone, the heat level, the fine (`Coima` / `Fine`) and whether weapons
  were taken. `confirm` fades the screen to cream for 400 ms and restarts the player
  outside the police station.
- **Knocked out:** the same, with a hospital discharge slip: `ALTA HOSPITALAR` /
  `HOSPITAL DISCHARGE`, with the zone and the bill (`Conta` / `Bill`); the player
  restarts outside the Hospital.
- Nothing else is drawn over the scene: no banner, no large lettering.

### 7.12 Pause menu

```
┌────────────────────────────────────────────────────────────────────────────────┐
│                                                                                │
│    MARGINAL                                                                    │
│    Costa do Sol                    (the game view, softly blurred, the         │
│                                     camera slowly orbiting the player)         │
│  ▸ CONTINUAR                                                                   │
│    MAPA                                                                        │
│    MISSÕES                                                                     │
│    ESTATÍSTICAS                                                                │
│    DEFINIÇÕES                                                                  │
│    FOTOGRAFIA                                                                  │
│    CRÉDITOS                                                                    │
│    SAIR PARA O ECRÃ INICIAL                                                    │
│                                                                                │
│    Map data © OpenStreetMap contributors (ODbL), via Overture Maps …           │
└────────────────────────────────────────────────────────────────────────────────┘
```

- A left column in road-sign lettering: entries in 28 px caps, 44 px apart, starting at
  x 64, y 200; the title at x 64, y 96; the map data credit in 11 px at the bottom
  left. English: RESUME, MAP, MISSIONS, STATS, SETTINGS, PHOTO MODE, CREDITS, QUIT TO
  TITLE. The selected entry has a white sign-arrow chevron on its left and a terracotta
  underline.
- Behind it the game view keeps rendering while paused: the camera orbits the player
  (radius 12 m, height 6 m, 4° per second), the canvas is blurred 6 px and covered by
  a calçada-black veil at 35 %. On the Low tier there is no blur, only the veil.
- Settings: graphics tier, render scale, shadows, traffic density, sound volumes,
  language (English / Português), controls, invert Y, sensitivity, tile map north-up or
  heading-up. Credits include the map data credit.
- Every entry works with the menu actions and with click or tap.

### 7.13 Full map

```
┌────────────────────────────────────────────────────────────────────────────────┐
│╔══════════════════════════════╗                                   ┌──────────┐ │
│║ COSTA DO SOL                 ║        ░░░ land ░░░░░░░░░░░░░░    │ LEGENDA  │ │
│║ Carta da costa · Cascais ao  ║    ░░░░░░ Alcabideche ░░░░░░░░░   │ ⚑ missão │ │
│║ Estoril                      ║   ░░░░░░░░░░░░░░░ ═══════ ░░░░░   │ ◆ destino│ │
│╚══════════════════════════════╝  ░░ Guincho ░░░░░ ║ ░░ Estoril ░  │ ⌂ casa   │ │
│                                 ~~~~~~~ ░░░ Cascais ➤ ░░░░~~~~~   │ ○ ativ.  │ │
│        ‿‿‿‿ −10 ‿‿‿‿                 ~~~~~~~~~~~~~~~~~            │ ◍ polícia│ │
│                 ✛ cursor              ‿‿‿ −5 ‿‿‿                  └──────────┘ │
│     ✵ compass rose                                    ├────┤ 1 km              │
└─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┴─┘
```

- Full screen, styled as a nautical chart and old tourist map of the coast: the same
  colours as the tile map, plus a graduated chart border, a title cartouche (top-left),
  a compass rose of our own drawing (bottom-left), a scale bar, depth figures on the
  depth lines, place names (zones in spaced caps, beaches and capes in italics) and
  names along the main roads. Generic landmark labels only ("Casino", "Hospital",
  "Autódromo").
- Three zoom levels: 16, 6 and 2 m per px; it opens centred on the player at 6 m per
  px. The cursor (a cross) moves with look deltas, the stick, drag or touch; `confirm`
  sets or clears the waypoint under it; `back` or `map` closes the map.
- The legend panel (240 px, right) lists marker kinds and toggles each kind.
- The game is paused while the map is open; pointer lock is kept.

### 7.14 Loading and title

```
┌────────────────────────────────────────────────────────────────────────────────┐
│                         ░░░░░░░░░  sun disc  ░░░░░░░░░                         │
│                                                                                │
│        M A R G I N A L              flat colour planes: sky, headland,         │
│        Costa do Sol                 lighthouse, bay, a road curving along      │
│                                     the sea wall                               │
│  ▸ CONTINUAR                                                                   │
│    NOVO JOGO                                                                   │
│    DEFINIÇÕES                                                                  │
│    CRÉDITOS                                                                    │
│                                                                                │
│  ∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿░░░░░░░░░░░░░░   A carregar o mapa…  62 %        │
│  Dica: [C] olha para trás enquanto conduzes.                                   │
│  Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation …  │
└────────────────────────────────────────────────────────────────────────────────┘
```

- **Style:** a flat lithograph travel poster of our own: five or six flat inks from
  the palette, a low sun disc, the bay with a headland and lighthouse, no gradients
  finer than three steps, no photographic or comic-panel art. It is inline SVG in
  `index.html`, visible before any script runs.
- **Loading:** the title, a progress strip (a calçada wave pattern that fills from the
  left, 560 × 8 px at x 64, y 600) with a status line and percentage, a rotating tip
  (every 6 s), and the map data credit.
- **Title:** the same poster; when loading ends the menu appears in road-sign
  lettering at x 64, y 300: CONTINUAR / CONTINUE (only with a save), NOVO JOGO / NEW
  GAME, DEFINIÇÕES / SETTINGS, CRÉDITOS / CREDITS. The first click or tap also grants
  focus, audio and pointer lock (no key press reaches the game before it). When
  storage is unavailable a line says that progress lasts for this session only.
  Choosing an entry wipes the poster away to the left in 400 ms to reveal the game.

### 7.15 Phone

A handset panel, 300 × 450 px, that slides up at the right, below the tile map and
its plates (x 956, y 246; bottom edge at the safe margin, y 696). While it is open the
street plate, the clock and money line, the notification postcards, the station toast
and the vehicle cluster are hidden (the phone's own status bar shows the clock and the
money; speed stays readable on the heading tape's right end as small numerals). The
home screen is a 3-column grid of azulejo-tile icons: Mapa, Missões, Contactos, Rádio,
Câmara, Definições, Guardar. It is driven by the menu actions or tap; the game keeps
running while it is open (it does not pause), and pointer lock is kept. `phone` or
`back` closes it.

### 7.16 Photo mode

Entered from the pause menu (FOTOGRAFIA) or from the phone (Câmara); the game is
paused while it is open. Free camera, time-of-day and weather sliders, field of view,
hide HUD. The host offers no downloads, so a shot is kept as a postcard in the
phone's album for the session.

### 7.17 Touch and small screens

Both orientations are playable; no card asks the player to rotate the device.
`docs/PHONE.md` §2 fixes the layouts and overrides this section: in place of a card, one
line of text says once that landscape shows more.

- **Wide** (the view is at least as wide as high): the arrangement of 7.2. The touch
  controls of `docs/DESIGN.md` 4.5 occupy the lower corners; their pause and map buttons
  (56 × 56 px) sit to the left of the tile map, at x 912 and x 976, y 24. While the
  controls are visible, the health and armour bars move to the top-left under the
  objective card (x 24, y 120 and 138), and the vehicle cluster moves up by 168 px.
- **Tall**: the controls, pause and map included, lie in a deck below the view and cover
  nothing. The design space is 720 px wide and as high as the view allows. Tile map top
  right with the street plate under it; objective card top left; health, armour and heat
  under the objective, notifications below them; vehicle cluster bottom right and prompts
  bottom centre of the view. The heading tape is hidden.

That line shows the first time a touch session is tall, for four seconds, in both languages, at the
bottom of the view above the deck.

## 8. First ten minutes

Train doors open at Cascais at 18:30 in late June. The player walks from the station
forecourt into the warm light of late afternoon, finds the kiosk on the square, takes the van around the
bay to the quay with the sea on the left and traffic on the Marginal, and parks back at
the square as the street lamps come on. By then they have walked, driven, used the tile
map, heard the radio and seen the sun go down behind the citadel.

## 9. Places the story uses

Fictional venues are never assigned to a real building. Each is an invented structure
that the game adds on vacant public ground, at an anchor the data pipeline chooses near
the hint below (no real building within 15 m, near a road). Mission markers and meeting
points are public spaces. The casino, hospital, hotels, shopping centre and circuit
appear only as generically labelled landmarks and are never a target, an employer or a
villain; the circuit is used only as a venue for time trials and the duel.

**Invented venues** (`venue` anchors)

| anchor id | what the game adds | footprint (m) | where |
|---|---|---|---|
| `venue.nortada` | *A Nortada*: a kiosk with a counter, an awning and a few terrace tables | 4 × 6 kiosk, 8 × 6 terrace beside it | a public square by the bay, Cascais |
| `venue.mare_store` | the Maré family's fishing-gear store; the first safehouse (the loft is its upgrade) | 6 × 12 | the fishing quay, Cascais (the north quay of the marina) |
| `venue.bia_yard` | Bia's workshop: a shed and a fenced yard | 12 × 18 shed in a 30 × 30 yard | an industrial yard at Alcabideche |
| `venue.quintela` | Quintela's modern walled compound | 14 × 22 house in a 40 × 50 walled plot | empty land in the Quinta da Marinha area |
| `venue.nigel_boat` | Nigel's boat | 4 × 12 | moored at a marina pontoon |
| `venue.site_cabin` | Quintela's site cabin in a fenced yard (mission 7) | 3 × 8 cabin in a 20 × 20 yard | a vacant plot east of the old town |
| `venue.spray_west`, `venue.spray_east` | roadside spray tents (respray) | 6 × 9 each | vacant ground beside the Guincho road; vacant ground at São João do Estoril |
| `venue.garage_monte` | hillside garage (property) | 7 × 9 | vacant ground at Monte Estoril |
| `venue.boat_shed` | boat shed with a garage (property) | 8 × 14 | the marina hardstanding |

**Public meeting points** (`meet` anchors) and other anchors

| anchor id | type | where | used by |
|---|---|---|---|
| `spawn.default`, `meet.station` | forecourt | Cascais station | new game, mission 1 |
| `meet.fish_quay` | quay | the fishing quay, Cascais (the north quay of the marina) | mission 1 |
| `meet.drop_beach` | carpark | a beach car park, Estoril | mission 2 |
| `meet.drop_layby` | layby | a lay-by on the Marginal, Monte Estoril | mission 2 |
| `meet.drop_square` | square | a square at São João do Estoril | mission 2 |
| `meet.monte_view` | viewpoint | Monte Estoril | mission 3 |
| `meet.sprint_start` | carpark | Cascais seafront | mission 4 |
| `meet.sprint_finish` | carpark | a beach car park, São João do Estoril | mission 4 |
| `meet.malveira_layby` | layby | the hill road above Malveira da Serra | mission 5 |
| `activity.circuit_grid` | — | the start line of the Autódromo | missions 5 and 11, time trials |
| `meet.estoril_gardens` | garden | the public gardens, Estoril | mission 6 |
| `meet.coast_view` | viewpoint | a viewpoint car park above the coast road | mission 6 |
| `meet.vans_1`, `meet.vans_2`, `meet.vans_3` | carpark | public car parks in Cascais, Estoril and Birre | mission 8 |
| `meet.guincho_dunes` | carpark | the dunes car park, Guincho | missions 9 and 11 |
| `meet.oldtown_square` | square | a square in the old town, Cascais | mission 10 |
| `meet.alcabideche_square` | square | the square at Alcabideche | mission 10 |
| `meet.sao_pedro_station` | forecourt | São Pedro do Estoril station | mission 11 |
| `meet.boca` | viewpoint | Boca do Inferno | mission 12 |
| `respawn.police` | — | public pavement outside the police station | arrest |
| `respawn.hospital` | — | public pavement outside the Hospital | knock-out |

Side activities use further `meet` and `activity` anchors of the same public types.

## Amendments

**23 December 2026 — in line with the map as built, wave 2 and the phone addendum.**

- 3 (mission 1), 8: the game starts at 18:30, in late afternoon light, not at golden hour.
- 7.1: the display scales with the view through container units.
- 7.17: portrait is playable; the rotate card is withdrawn; tall arrangement of the display.
- 9: the fishing quay is the marina's north quay; the terrace of *A Nortada* lies beside the kiosk.

## Amendment of 23 December — the game is **Cascais City**

The game was renamed and widened. This section wins over everything above where they
differ; `docs/PHONE.md` still wins on phones.

### C1. Name
The game is called **Cascais City**, tag line *Costa do Sol*. Every string the player
sees says so: page title, title screen, loading, credits, save labels. Internal names
stay as they are (the `marginal` folder and package, storage keys, test names), so that
nothing saved is lost.

### C2. Tone
A crime caper with real stakes: sun, salt, dry humour, small-town loyalties, and a town
that answers back. The player can steal cars, fight, carry firearms and run from the
police. Violence is shown with blood and gore in the game's drawn style (C10); hurting bystanders is never rewarded and
always raises the alert.

### C3. The first full build
What a player can do from the title screen without leaving the game:
1. **On foot:** walk, run, sprint, jump, crouch, swim; the camera follows over the shoulder.
2. **Vehicles:** get into and out of any car, van, bus, motorcycle or scooter; take a
   parked one (some are locked: a short break-in, sometimes an alarm); pull a driver out.
3. **A living town:** traffic that obeys signals, pedestrians on the pavements, the
   landmarks of the coast, day, night and weather.
4. **Alert and police** (section 5): patrol cars, motorcycles, officers on foot, detectives
   in plain cars, an intervention unit at the top levels; arrest at low alert, gunfire from
   level 3, road blocks from 4; escape by breaking sight, or a respray.
5. **Fists and firearms:** an original set (pistol, revolver, sub-machine gun, pump
   shotgun, rifle): draw, aim, fire, reload. No real makes or models.
6. **Health, armour, money:** knocked out, the player wakes at the hospital door less a
   fee; arrested, at the police station less weapons and a fine. Money comes from jobs
   and missions and goes on repairs, resprays, weapons and the Casino.
7. **HUD** (section 7): clock and money, health and armour, the weapon in hand with its
   ammunition, the alert row, the tile map with the route.
8. **Sound and radio:** engines, tyres, impacts, sirens, the sea and the town; in a
   vehicle, radio stations that play original music (C6).
9. **Story missions 1 to 3**, the side jobs that need no further systems, and saving at
   the safehouse.

### C4. The notorious coast — the story's second layer
The plot of section 3 stands. Its people now carry the echo of notorious episodes of
Portuguese history. **Every character is invented.** No living person, and no real
person of any time, appears as a character, is named as a villain, or is shown doing
anything they did not do. Real history is told only as history (C5).

| in the game (invented) | role | the history it echoes |
|---|---|---|
| **Dr. Bernardo "o Notas" Montemor** | Quintela's private banker. From two rented rooms above the square he makes the land deals legal with documents that are genuine, issued on a forged authority. Soft-spoken, collects old banknotes. | The banknote affair of 1925: real notes printed for a forged contract, and a bank founded to spend them. |
| **Íris Valadão** and *a Linha* | The night racers also "tax" the big villas and quietly pay the fishermen's quarter's debts. | The nineteenth-century bandit of the north remembered as robbing the rich to give to the poor. |
| **Hélder "Caixão" Caixeiro** | Quintela's enforcer. His men wait for couriers where the road passes under the motorway viaduct. | The robber who waylaid travellers on Lisbon's aqueduct in the 1830s. |
| **Nigel "o Inglês" Ashdown** | Keeps his grandfather's wartime ledger of who paid whom on this coast, and half believes in the gold it mentions. | Wartime Estoril: neutral ground where agents of both sides and exiled royalty shared the same hotels and gaming rooms, and wolfram money passed through. |
| **Dona Fortunata "a Madrinha"** | Keeps the old town's savings in biscuit tins and lends at friendly interest. An ally with her own books. | The informal "people's bankers" of the 1980s. |

Missions 7 and 11 turn on Montemor's papers; mission 9's courier carries the tins;
the ledger of mission 12 is Ashdown's grandfather's as well as Quintela's. Montemor is
met in mission 3 (he owns the classic convertible) and Dona Fortunata in mission 2 (she
is one of the cooks' creditors, waiting at the square).

### C5. The archive — eight plaques
At eight public places stand small tiled plaques ("placas de azulejo") that the player
can read. Each tells one notorious episode in three sentences at most, as history: who,
when, what happened, in neutral words. Rules: only people who died before 1960 may be
named; nobody alive is named or alluded to; every fact is checked against two
independent sources before it ships, and anything that cannot be checked is left out;
no plaque stands on private ground. Reading all eight unlocks a postcard set.

### C6. Loading and title — replaces the style of 7.14
```
┌────────────────────────────────────────────────────────────────────────────────┐
│  full-bleed illustrated postcard (changes every 6 s)            ┌──────┐       │
│                                                                 │stamp │       │
│   C A S C A I S                                                 └──────┘       │
│   ▔▔▔▔▔▔▔▔▔▔▔▔▔  ┌──────┐                                                      │
│                  │ CITY │   Costa do Sol                                       │
│                  └──────┘                                                      │
│  ▸ CONTINUAR                                    ┌───────────────────────────┐  │
│    NOVO JOGO                                    │ ÍRIS VALADÃO              │  │
│    DEFINIÇÕES                                   │ "A Marginal é minha à     │  │
│    CRÉDITOS                                     │  noite."                  │  │
│                                                 └───────────────────────────┘  │
│  ∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿∿░░░░░░░░░░░   A carregar o mapa…  62 %                   │
│  Dica: …                    Map data © OpenStreetMap contributors (ODbL) …     │
└────────────────────────────────────────────────────────────────────────────────┘
```
- **Lockup.** CASCAIS in tall, heavy, slightly slanted condensed capitals with a sunset
  fill (amber to coral) and a deep-blue outline and drop; CITY in widely spaced capitals
  on a small tile-blue plate set at four degrees; *Costa do Sol* in small capitals. Our
  own drawing, as vector shapes, in every size from the pause menu to the title.
- **Postcards.** While the game loads, and behind the title menu, the screen shows a
  slow sequence of full-bleed illustrations drawn in code: one of our people at one of
  the coast's public places (Tico and the van on the fish quay at dawn; Tia Graça at the
  kiosk at noon; Bia under a car in the yard; Nigel on the pontoon at dusk; Íris and her
  car on the Marginal at night under coral and teal signs; Inspetora Rocha by a patrol
  car at the station; Caixão under the viaduct; Dona Fortunata at her window; Montemor
  with the convertible on the Estoril gardens; Quintela above the bay). Flat colour
  planes with a second tone of shadow and a rim of light, bold shapes, readable at phone
  size; the palette runs from dawn through noon to a neon night. Each has a caption
  plate (name, one line) and a postage stamp in a corner. Change: the next card slides
  in over 600 ms with a small drift between its layers.
- The first card and the lockup are inline in `index.html`, visible before any script
  runs. Progress strip, tip and credit line as in 7.14. On an upright phone the card is
  cropped to its figure and the plate moves under the lockup.
- It is our own picture language: no panels with gutters, no photographs, nothing
  taken from or modelled on another game's screens.

### C7. Sound and radio
`audio` as in section 5. `radio`: six invented stations, each with its own idiom, playing
**original instrumental pieces composed by the game's own sequencer** from seeded rules
(key, tempo, progression, arrangement) on the game's synthesiser: no recordings, no
existing songs or melodies, no real station, artist or label names, no voices. A piece
lasts two to three and a half minutes and has an intro, sections that return and an
ending; a station plays about ten pieces before any returns, with a short ident between
them. The HUD shows station, invented artist and title when one starts. The radio plays
in vehicles (and on the pause menu's music page); on foot the town is heard.

| station | idiom |
|---|---|
| **Contramaré FM** | sunset synth-pop: arpeggios, gated drums, warm pads |
| **Fado Elétrico** | twelve-string plucked figures in minor keys over a modern beat |
| **Baía Lounge** | bossa and soft jazz: nylon guitar, brushed kit, vibraphone |
| **Linha Noite** | house and techno for the night races |
| **Onda Atlântica** | Lusophone dance grooves: syncopated bass, hand percussion, accordion-like leads |
| **Clássica da Costa** | piano and small strings |

### C8. Physics
The world must answer the way a player expects. Vehicles: each class meets its figures
(acceleration, top speed, braking distance, lateral grip) and has weight transfer, a
handbrake slide that can be held, believable kerb and jump behaviour, roll-overs that
can be driven out of or recovered from, and no tunnelling at any speed on any tier.
Collisions exchange momentum by mass; bodywork dents and sheds parts. Street furniture
that a car would break (signs, bins, bollards, café furniture, fences, small trees) is
knocked loose and becomes a body; lamp posts and walls do not move. People struck by a
vehicle are thrown and fall with their weight. On foot nothing jitters on steps, kerbs
or slopes.

### C9. Random events and people to meet (added 24 December)
The town is not a backdrop. Two things make it answer the player between missions.

**Happenings.** Near the player, a few times in ten minutes and never the same twice
running, something begins that can be noticed from a distance (a shout, a horn, smoke,
blue light, a crowd), can be joined or ignored, and ends with a consequence: money, a
favour owed, a new acquaintance, or a higher alert. They use the people, vehicles and
police that already exist, at most six actors each, and they end cleanly when the player
leaves. The first set: a bag-snatcher running from a shop front; two drivers arguing
over a bump, one of whom needs a lift to the yard; a visitor who wants to be driven to
the lighthouse before sunset; crates fallen off a van on the Marginal; a challenge at a
red light from one of Íris's crew; a fisherman whose trailer is stuck on the slip; a
breakdown that needs a push; somebody else's police chase coming through; a wedding
party without a driver; a busker and, in his crowd, a pickpocket; a film crew that has
closed a street; market morning in the old town; fireworks over the bay.

**Acquaintances.** About twenty invented locals stand, work or sit at their own public
places, each with a look, a voice in two lines, and a thread of two or three small
favours that make use of what the player can do (drive, carry, follow, find, be on
time). Talking is one button and a card with at most two answers. Knowing someone pays:
a cheaper respray, a garage for the night, word of where the patrols are, a boat across
the bay, a table at the Casino. They remember what the player did to them.

Rules: everyone is invented; nothing rewards hurting bystanders; an active alert
changes or cancels a happening; everything is seeded and can be saved.

### C10. Guns, blood and gore (added 24 December — replaces the "without gore" of C2)
The owner asked for it in these words: "we need guns, blood, gore". Combat is shown as
what it is, in the game's own drawn style:
- **Guns** as C3.5 says: the invented set, with weight, recoil, muzzle flash, casings,
  tracers at night, holes and chips where rounds land, glass that breaks, tyres that burst.
- **Blood:** a burst where a round or a blow lands, in the direction of the hit; spatter
  on the ground, on walls and on vehicles behind the person; a wound that shows on the
  body where it was hit and darkens; a pool that spreads under someone who stays down;
  prints from shoes and tyres that went through it. A vehicle that hits a person carries
  the mark. The player's own hurt shows on his figure and at the edge of the screen.
- **Gore:** people react to where they are hit (a leg gives way, an arm hangs, a head
  shot drops them at once); at close range the shotgun and anything that explodes can
  take a limb; the dead lie where they fell for a while before the town tidies up.
- **Setting:** "Blood and gore": full (the default), reduced (bursts and falls, no
  pools, wounds or lost limbs) and off (dust and sparks only). Reduced is also what the
  pace keeper falls back to when a phone is short of time.
- **Unchanged:** every character is invented; hurting bystanders pays nothing and raises
  the alert at once; children are not in the game; nothing is cruel for its own sake in
  missions.

## Amendment of 25 December — what the first player asked for

The game was played on a phone for the first time on 25 December. These clauses come
from that session; where they differ from earlier text, they win.

### C11. Police you can talk to, and who think
**Being stopped.** A patrol that sees a small offence, or now and then checks a driver at
random, comes up behind with its blue light, one burst of the siren and a flash of the
headlamps, and the display says to pull over. Stopping within a few seconds makes it a
stop and not a chase: the patrol parks behind, an officer walks to the driver's window
and speaks. The player answers on a card with at most three choices: hand over the
papers (nothing against him: "drive safely"; an offence: a fine from the wallet), talk
(a chance that depends on the offence, the officer and what the force remembers), or
offer money (some officers take it, most do not, and a refused offer makes things
worse). Driving off turns the stop into a pursuit. On foot it is the same with "Stop!
Police!", a question, a look at what he carries, and a warning, a fine or an arrest.
**Officers are people.** Each has a kind (C3) and a seeded temper: by the book, easy-going,
nervous, or bent. It decides their lines, their patience and what they do with an offer.
**The force remembers** a plate, a vehicle's colour and a face for a while. A respray,
other clothes, another vehicle and lying low shorten it.
**Pursuit with a plan.** Units share what they see. One follows and the others go ahead
by the road graph to cut him off; blocks are set where his way is likely to lead; on foot
officers spread out, search where he was last seen, look into the obvious hiding places
and call to each other; in a fight they use cover, move to his side and call for help.
They never drive over bystanders to reach him, and they give up in proportion to what he
did. The rules of fairness stay: an order he hears, a bar he sees, a way out.

### C12. Two ways into the story
New game asks who he is.
- **Tiago "Tico" Maré**, as in section 3: the story from below.
- **The Inspector**: an invented inspector of the Polícia Judiciária on this coast, good
  at the work and for sale. He begins with a service pistol, an unmarked car with a blue
  light for the dashboard, a badge he can show, and the powers of C11 turned round: he
  can stop, question, search, fine and arrest, and he can look away for a price, or
  worse (C18). In place of the alert level
  he carries **suspicion**: what colleagues, witnesses and the honest Inspetora Teodora
  Rocha notice. Money and standing pull against each other, and his choices are kept.
The two stories are the same weeks in the same town and cross each other: a chase one
flees is the chase the other leads. Each lead has a first chapter of three missions
before either goes further. Each has its own saved story; free roam is shared.
The force is named as the place he works. No real officer, case or building interior
appears, vests and jackets say only "POLÍCIA", and no real emblem is drawn.

### C13. Voices
Dialogue in missions, at stops, in happenings and the short calls of the street is
spoken as well as written. The game asks once, at the first line, whether he wants to
hear voices; the answer is a setting. With voices on, lines are spoken through the
hosting page's speech where it is offered, else through the browser's own speech where
it has a voice for the language, else they are only written. Every regular of the cast
has a voice of their own (a voice, a pace, and where the browser allows a pitch), the
two leads above all. The words on screen follow the spoken line, mouths move while a
line is spoken, and the radio and the town step back under it. Lines are short. No real
person's voice is used or imitated.

### C14. Firearms that convince
Each firearm is a kind, not a copy of a make: right in its proportions, with the parts
that move (slide, bolt, cylinder, pump), a magazine that leaves and enters the weapon,
casings that fly, bounce and ring, a flash and smoke that fit the calibre, recoil that
moves the weapon, the arms and the view, a trace of the shot at dusk, and a mark that
fits what was hit (sparks on metal, dust on plaster, splinters, glass that breaks, a
spout on water). A shot is heard as mechanism, blast and the street's answer, and from
far away it arrives late. Spread grows with fire and settles with rest. Help with aiming
on a phone stays.

### C15. A picture that convinces
Within the budgets of `docs/PHONE.md`, "more realistic" means, in this order: light (a
sky and sun that agree with the hour, soft shadow where things meet the ground, a view
that adapts to dark and bright, reflections in wet roads, glass and paint); surfaces
with depth (windows set into walls, balconies, shutters, tiled fronts, worn plaster,
patched and cracked roads, the patterns of the pavements); plants with real outlines on
every tier a phone uses (leaves, fronds and needles, not dithered blobs); distance
(haze, the far town, boats on the bay); night (lit rooms, pools of lamp light, lamps of
vehicles). A phone that can do more is never left on the lowest tier: the game finds
its tier in the first minute and says where to change it.

### C16. The cast of four decades
The story meets the kinds of people the coast has known from the 1980s to now, as
**invented composites**: the "people's banker" paying impossible interest out of a flat,
the nightclub king of the Linha, the customs man who looks away; the construction boss
of the building years, the privatisation banker, the fixer of the great exhibition
year; the club president who is also a developer, the offshore lawyer, the pundit who
knows everyone; the heir of a family bank that falls, the residence-permit fixer, the
hacker who leaks it all; the influencer, the coin promoter, the short-let landlord
buying the old town. Each has a name, a face, a life and a voice of their own, mixed
from many so that none maps onto one real person: no name that echoes a real name, no
one person's telling biography or looks, and no real club, bank, party, programme or
brand. C4's rule stands for all of them.

### C17. Five decades
The owner's words: "Let's start with the 80s and story progresses until now."
**The story is a saga.** It begins on this coast in the 1980s and ends today, in five
parts: the late 1980s, the 1990s, the 2000s, the 2010s, now. Both leads of C12 run
through it: the one from the street and the one with the badge start young in the first
part, and time does to them what it does (a lead may age through the parts, or hand on
to the next generation; the story bible decides and says why). Each part meets its own
people of C16 and has its own ways of making money and of getting caught. What is
already built for the present (section 3 and the first chapter of C3) is the last part,
and may open the game as a short prologue before the first title card with a year.
**The town wears its decade.** The streets are today's, but everything that can be
dressed is dressed for the part being played: the kinds of vehicle on the road and
their plates, clothes and hair, shop fronts and hoardings with invented names of the
time, the police's vehicles and uniforms, the money (escudos with the prices of the
time until 2001, euros after), how people reach each other (a kiosk's telephone, a
pager, a brick of a mobile, a flip phone, a smartphone: the game's own phone changes
with it), what the six stations play, and the colour of the picture. Where the data can
tell that something was not built yet, it is left out; where it cannot, it stands.
The display shows the date with its year, and each part opens with a card of its own.
**Grounded.** The owner's words: "Base yourself on lore of Portugal and the underworld."
Each part rests on what really went on in that decade, as milieu, trade and method
(contraband by night and informal bankers in the 1980s, the wars of the night and the
building years in the 1990s, football and building land in the 2000s, a bank that falls
and houses that buy residence in the 2010s, short lets and coin schemes now), and on the
country's lore as texture (its bandits and swindlers of legend, the spies and exiled
kings of wartime Estoril, the Boca do Inferno, fado, the saints' nights of June, the
fishermen's sea). Real phenomena, places and customs may be named. Real people, crews,
cases, clubs, banks and firms never are (C4, C16).
**Order of work:** the first part (the 1980s) for both leads comes first, three missions
each, with its dressing; then the parts in order.

### C18. People answer
The owner's words: "The PJ cop we can play as should also be able to show his badge etc.
I want this game to foster interaction between people. We can pull people over and
decide to be straight or really [bent] plant drugs do everything."
**One button, anyone.** Near any person, and at any driver's window, one button opens a
small card of what can be done with this person now, by who the player is and what he
holds. As anyone: greet, ask (the way, the time, what happened here, who runs what),
pay, hire (a lift, a lookout, a pair of hands), calm, apologise, threaten. As the
inspector also: show the badge, ask for papers, question, search (the person, a bag, a
vehicle, its boot), seize, fine, arrest, let go; and the other way: take money, ask a
favour for looking away, tip somebody off, turn somebody into an informant, put
something from his own pocket into theirs and find it, and write the report true or
false. He can pull any driver over with the blue light (C11 turned round).
**People answer as who they are.** Temper, trade, what they know, what they remember
of him and who is watching decide whether they comply, argue, lie, pay, inform, run,
call for help, fight, or (from the 2010s) film it. What is seen is remembered and
travels: a name in each quarter and with each crowd (the fishermen, the night, the
builders, the force), which opens and closes doors, prices, help and ambushes.
**Straight or bent is his to choose, every time.** The game never forces either. Straight
work builds standing and cases that hold. Bent work pays and ties him to everyone who
knows. A planted find makes an arrest stick and can come back through the person, a
lawyer, or an honest colleague. Suspicion (C12) grows with witnesses, with papers that
do not add up, with complaints and with colleagues' tempers.
**Limits.** Nobody under age appears. Nothing sexual. No choice or reaction is keyed to
a person's colour, origin or faith. Cruelty for its own sake is never rewarded: it
costs standing, raises suspicion and is remembered.

### C19. The story bible
`docs/STORY.md` (written 25 December by a panel: three proposals, two judges, one bible,
an independent reader, a mend) is the later word on the story: **O Mar Não Passa
Recibo / The Sea Gives No Receipts**, a saga in five tides (I Preia-Mar, 12 June 1987
to 13 June 1989; II Nortada, 1996 to 1999; III Ressaca, 2002 to 2008; IV Nevoeiro,
2011 to 2016; V Baixa-Mar, now: the missions already built). Three people are played:
**José "Zé" Maré** from the street in parts I to IV, his son **Tico** in part V as
built, and **Custódio "Lápis" Rocha** with the badge in all five: Zé's friend from
childhood, Tico's godfather, and the father of Inspetora Teodora Rocha. Section 4 of
the bible holds the six missions of the 1980s as sheets (`vespera`, `latas`,
`nevoeiro` for the street; `farol`, `valores`, `auto` for the badge), three nights each
played from both sides; section 5 what the town wears in 1987; section 6 the rules of
the badge (suspicion as five eyes, standing, the powers of C11 and C18 and their
price); section 7.5 the few things the built game changes (three names that echoed
real ones, one line, nine ages, two voices); section 9 what each system still owes
the story. Where the bible and sections 2 to 4 of this document differ, the bible wins.
The planner accepted its lead structure (three people, one hand-on at the end).

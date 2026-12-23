# Stage `parking`

Where parked cars stand (DESIGN §5.4 `parking`), and the street frontages of houses. Depends on
`fetch`, `terrain_base`, `roads`, `streets`, `grade`, `buildings`, `surfaces` (the beds inside car parks); reads crossings and bus stops of
`graph_roads`, walking lines of `graph_paths` and anchors of `places` when they have output (else the
crossings of `roads`, the raw bus stops, the pavement middles). Runs first of the four furniture stages:
`parking` → `props` → `barriers` → `trees`; each keeps clear of what the earlier ones placed.

Records: `parking`, and `surf`: `concrete` under private slots, `parking` under rows of bays outside every
mapped car park. No slot stands on a deck, so none has a `y`.

| file | columns |
|---|---|
| `slots.parquet` | `kind`, `heading` (degrees, the nose), `geom` (rectangle of the kind's size) |
| `frontages.parquet` | `mass` (row of `buildings/masses.parquet`), `geom` = line 0.25 m behind the pavement (or carriageway) along the plot of a villa or detached house, garden on the right-hand side of its direction (`(dz, −dx)` is the way into the plot); `gap0`, `gap1` = stretch left open for the drive, NaN = none |
| `stats.json` | counts, density, taxi ranks, slopes |

## Kinds and rules

- **`kerb`**, 5.5 × 2.0 m, 6 m apart. On `residential`, `unclassified` and `livingStreet` only, where a
  raised pavement runs along and the fitted width leaves at least 3.5 m beside the slot (one-way 3.0 m).
  A 6 m two-way street therefore has cars on ONE side, chosen per street, and 3.95 m free. The nose
  points in the direction of travel of that side. Clear: 5 m of junction areas and crossings, 13 m of a bus
  stop on that side, 2.2 m of drives and gates. **For traffic:** the slot covers the outer 2 m of its
  carriageway half, so two cars cannot pass beside it at speed: treat such stretches as one shared lane.
  Tertiary streets have none for that reason. Runs are thinned in groups of four by district (old town and
  flats 95 %, suburb and village 70 %, villas 40 %, country 25 %).
- **`bay`**, 5.0 × 2.4 m, marked. In this order: mapped parking spaces; both sides of parking aisles (and of
  service roads inside a car park), also outside mapped car parks where three in a row are free; strips beside
  streets (`street_side`, `lane`), across them from 4.2 m depth, else along; car parks without aisles
  filled with rows and 5.5 m lanes. Holes in the carriageway count as medians only outside car parks: inside, they are
  the rows between the aisles. No bay on a mapped bed. One in five is parked nose out.
- **`taxi`**: the three or four slots in a row nearest to each `activity.taxi_…` anchor of `places` and to each railway station
  further than 250 m from one (within 260 m).
- **`private`**: behind the frontage of 80 % of the villas and 45 % of the detached houses that no mapped
  drive reaches, with a 3.2 m gap in the garden wall; and beside the end of mapped private drives.
- **`moto`**, 2.2 × 1.0 m, nose to the kerb: groups of four in place of 5 % of the kerb slots in the old town
  and among flats.

Off the street, no slot stands on ground steeper than 15 %.

## Checks

Fails on: a bay or private slot on a carriageway; a slot in a building or the sea; two overlapping slots; a
kerb slot that leaves less than the free width (0.35 m tolerance on bends).

## Limits

- Old-town streets are 4 m wide and one-way in the data: no room for kerb slots.
- `streets` puts a pavement over parts of the mapped street-side parking; those bays are lost.
- Bays outside mapped car parks stand on paved ground that this stage adds.

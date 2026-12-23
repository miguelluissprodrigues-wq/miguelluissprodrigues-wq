# Stage `surfaces`

Every ground surface that is not carriageway or raised pavement (DESIGN §5.4 `surf`). Depends on
`fetch`, `roads`, `terrain_base`, `streets`, `buildings`, `rail`, `grade`. Writes `surf` records, already
simplified (`exact`, vertices on the 0.1 m grid).

| file | content |
|---|---|
| `areas.parquet` | `cls`, `area`, `geom`: the polygons of the records, one row per polygon |
| `beds.parquet` | `cls`, `geom`: mapped beds inside car parks (below) |
| `classes.npy` | uint8 `(3800, 5000)`: class id of the topmost surface in every 2.5 m cell, streets and rail included, sampled at the cell centre; 255 = no polygon. Row 0 = north. In the sea only where beach, rock or quay runs on below the water |
| `land.npy` | bool, same cells: centre on land |
| `stats.json` | areas by class (as written, and visible), uncovered area, `wrong_class_area`, vertices |

## Precedence

Each source polygon has a class and a tier; the higher tier wins, inside a tier the smaller polygon.
Low to high: `TOWN` (unmapped ground in built-up places), `FILL` (residential land, plots round
houses, shore), `SITE` (industrial, school, …), `CONTEXT` (park, golf, farmland), `COVER` (woods,
scrub, grassland), `HOUSE` (5 m yard round houses), `APRON` (paving round blocks, town yards, pool
terraces), `SHORE` (beach, rock), `WAY`, `DETAIL` (pitches, car parks, plazas, mown grass),
`WATER`, `ISLAND` (medians, roundabout centres), `STREET` (unpaved streets; only cuts).

The format paints classes in a fixed order (layer, then id). So a polygon is cut by every better
source that would be painted before it, and left whole under one painted after it. Polygons of
different classes therefore overlap; what is seen is right. `wrong_class_area` measures it. Ways and
watercourses never cut anything.

The class tables stand at the top of the file.

## What is not mapped, and how it is decided

- **Residential land** not otherwise covered is `garden`, also 13 m round houses outside it. In old
  streets (built share ≥ 0.42, or the old-town district) it is `plaza` near the street and in open
  spaces wider than 10 m, `concrete` in narrow yards.
- `plaza` aprons of 1.5–6 m round blocks, hotels, churches and civic buildings, 1.6 m round pools.
  Industrial sites and schools: `concrete` within 18 / 9 m of a building, else `bare` / `ground`.
- **Verges** of main roads in built-up places: `plaza` where nothing is mapped.
- **Moles**: a pier mapped as an area is `concrete` where it is land.
- **Seafront**: unmapped land within 12 m of the sea is `rock`; in the town centre `plaza` behind it, to 80 m.
- **Dunes**: large mapped sand 120–900 m behind the coast (Guincho–Cresmina). Other sand is `sand`.
- **Ways**: widths by class (footway 2.0, path 1.4, track 2.8, cycleway 2.4 m; the promenade 6 m;
  a pedestrian street from house to house, 3–7 m). Material from the map, else `plaza` in town and
  `gravel` or `dirt` outside. Boardwalks are `concrete` (there is no timber class). Tunnels, decks,
  underpasses and crosswalks are left out. Dirt and gravel paths stop at a beach.
- **Watercourses**: rivers 3 m `rock`, streams and ditches 1.6 m `gravel`: dry beds, as most of the year. They
  are not `water`, because the game builds that class as a level basin and a stream bed falls. Culverts are left out.
- **Pools and ponds** (`water`, `pool`) lie on ground that `grade` has levelled. One whose rim still falls more than
  0.5 m (`MAX_TILT`) is left out; the log lists them.
- **Car parks**: the ground of a mapped car park is `parking` (or its mapped surface: gravel, dirt, grass). It goes before
  every other mapped area, but for beds: areas wholly inside it and smaller than a quarter of it.
- **Islands**: the part inside a mapped car park has its surface (the rows between aisles); the rest is lawn, or `plaza` / `concrete` where narrow; `meadow` outside towns.
- **Grass sports fields** are `lawn`, riding grounds `bare`, all other pitches `pitch`.
- **Aerodrome**: runway and taxiways `asphalt`, the rest `meadow`. They are not streets.
- What is still left takes the generalised land cover (`FALLBACK`, also used by `cover`).

Beach, rock, concrete and plaza run on 6 m below the waterline, so that the 5 m staircase of the
cover raster never shows at the shore. Test for the sea with the height, not with the surface.

Run time about 170 s.

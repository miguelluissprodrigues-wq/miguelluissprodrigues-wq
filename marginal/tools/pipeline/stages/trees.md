# Stage `trees`

Individually placed trees (DESIGN §5.4 `trees`). Last of the furniture stages: depends on `fetch`,
`terrain_base`, `roads`, `streets`, `grade`, `buildings`, `parking`, `props`, `barriers`; optionally
`graph_paths` and `places`. Forest and scrub are not here: the game scatters them from the cover raster, and this
stage plants nothing in mapped woods.

Records: `trees`. `sources.parquet` adds `source`: `mapped`, `row`, `island`, `street`, `park` … (land-use
class), `square`, `house`, `church`, `wall`. `stats.json`: counts, species, most per 250 m quadrant.

## What is planted

- **Mapped** trees and tree rows (species from the tags, else from the tables; moved by up to 2.4 m off a
  carriageway or wall).
- **Streets**: one species per street, 0.38 m from the kerb, only on pavements of the full 2 m, 6.5–14 m apart.
  Share of streets by district: flats 50 %, villas 35 %, suburb 25 %, village 15 %, old town 8 %; main
  streets 25 points more; Avenida Marginal 80 % (palms). Trunks are at most 0.25 m thick.
- **Medians and roundabouts**: a row along medians wider than 2.4 m (not on the motorway); roundabouts a centre tree
  and, from 6 m radius, a ring.
- **Parks, gardens, greens, schools, cemeteries, golf, orchards, farmyards**: a jittered grid, table `SCATTER`.
  The casino garden of Estoril has double rows of palms round open lawns.
- **Squares**: along the edge. **Churches**: cypresses. **Villas and houses**: 1–5 garden trees each.
  **Garden walls**: bougainvillea behind every fifth.

Species follow the landscape of the position: `sea` (within 150 m of the water: fan and date palms, tamarisk),
`west` (towards Guincho: umbrella and maritime pine), `town` (jacaranda, plane, palms), `suburb` (citrus, olive,
jacaranda), `hills` (oak, pine, eucalyptus). The tables stand at the top of the file.

## Clearances (from the trunk surface)

Kerb 0.1 m (street trees) or 0.9 m; building 0.6 m and 15–45 % of the crown; walking line 0.6 m from the
axis; lamps 1.8 m, other props 0.9 m; signs and signals 3.5 m and crossings 4.5 m from street trees; slots 0.35 m;
drives 2.4 m; rail 4.5 m; water, pitches, beaches, rock, runways: none.

Checks: no trunk on a carriageway, in a building, the sea, fresh water, a slot, a prop or on a walking line.

# Stage `terrain_base`

The height field before road grading: DESIGN §5.2 steps 1–3 and 5. Depends on `fetch`.

| file | content |
|---|---|
| `height.npy` | float32 `(1901, 2501)`, metres. Land > 0, sea < 0 at every node |
| `sea.npy` | bool, True where the node lies in the ocean polygon |
| `coast_dist.npy` | float32, metres to the coastline, positive on both sides. Exact up to 400 m (coast outside the rectangle included); farther out measured between nodes, within about 4 m |
| `shelf.npy` | float32, metres: the level a way along the water starts from (2.5 on breakwaters and in the marina, else 1.2 m at the coast rising to 2.0). `grade` uses it where the ground is lower; it means nothing far inland |
| `coastline.parquet` | `closed` (bool), `length`, `geometry`: the shore inside the rectangle as polylines, longest first; the rectangle's own border is not in it |
| `land.parquet` | `area`, `geometry`: land polygons clipped to the rectangle, largest first; row 0 is the mainland, the rest islets and detached moles |
| `stats.json` | counts for reports |

How the height is made (`d` = distance to the coastline in metres):

- **The sea** is the mapped ocean and every mapped piece of water (class `water`) that touches it: today one, the
  chasm of Boca do Inferno at (−936, 977), which the map draws as a separate area.
- Elevation z14 is sampled bilinearly at the nodes and smoothed on land with a Gaussian of
  sigma 12 m that leaves sea nodes out.
- **Zero lies on the coastline.** Land starts from the beach profile
  `p = max(0.02, min(0.06·d, 1.5 + 0.004·d))`; the elevation above it fades in over 10 m, linearly,
  and over 40 m, smoothly, on mapped beach and sand. DESIGN 5.2 writes a smoothstep for both: away
  from beaches the linear ramp keeps `h/d` constant, so that the zero between two nodes falls on the coast.
- Land inside breakwater polygons and the marina rises by 0.5 m per metre to at least 2.5 m.
  Water inside the marina is sea like any other.
- Sea: `−0.06·d` within 5 m of the coast, `−min(15, 0.3 + 0.04·(d − 5))` beyond. At the foot of a cliff
  or quay the first 7 m (the diagonal of a cell) are as steep as the land beside them, to 2.5 m of depth at most.
- The computation runs on a grid 400 m larger on every side, so the border has no edge effects.

`stats.json` holds the distance between the y = 0 line of the triangles and the mapped coastline,
sampled every 5 m of coast: mean 0.33 m, 95th percentile 1.33 m, largest 14 m (skerries and spikes
narrower than a grid cell).

Known limits: the elevation source is 0 over the seaward 150–250 m of Guincho beach, so the beach
climbs very gently there and rises where the source does. Cliffs are as steep as a 30 m source allows.

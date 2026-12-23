# Stage `terrain_base`

The height field before road grading: DESIGN §5.2 steps 1–3 and 5. Depends on `fetch`.

| file | content |
|---|---|
| `height.npy` | float32 `(1901, 2501)`, metres. Land > 0, sea < 0 at every node |
| `sea.npy` | bool, True where the node lies in the ocean polygon |
| `coast_dist.npy` | float32, metres to the coastline, positive on both sides. Exact up to 400 m (coast outside the rectangle included); farther out measured between nodes, within about 4 m |
| `coastline.parquet` | `closed` (bool), `length`, `geometry`: the shore inside the rectangle as polylines, longest first; the rectangle's own border is not in it |
| `land.parquet` | `area`, `geometry`: land polygons clipped to the rectangle, largest first; row 0 is the mainland, the rest islets and detached moles |
| `stats.json` | counts for reports |

How the height is made:

- Elevation z14 is sampled bilinearly at the nodes and smoothed on land with a Gaussian of
  sigma 12 m that leaves sea nodes out.
- Land: `max(elevation, min(2.0, 0.3 + 0.06·d))`; sea: `−min(15, 0.4 + 0.04·d)`.
- Land inside breakwater polygons and the marina is at least 2.5 m. Water inside the marina
  is sea like any other.
- The computation runs on a grid 400 m larger on every side, so the border has no edge
  effects.

Known limits: the elevation source is 0 over the seaward 150–250 m of Guincho beach, so
the beach is flat at 2.0 m there and rises where the source does. Cliffs are as steep as a
30 m source allows. The coast is a staircase of 5 m nodes; the exact line is
`coastline.parquet`.

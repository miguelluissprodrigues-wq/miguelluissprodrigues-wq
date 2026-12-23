# Stage `fetch`

Makes sure the inputs from the network are there. It always runs, takes under a second
when they are, and never downloads a file that exists.

- **Map extract** `.cache/raw/raw_<theme>_<type>.parquet`, 13 files, by
  `tools/pipeline/fetch_overture.py` (also usable alone). Release and bounding box are
  constants at the top of that file. Overture removes old releases from its bucket after
  some months; keep `.cache/raw` or change the release deliberately.
- **Elevation tiles** `.cache/dem/{z}_{x}_{y}.png`: 48 tiles at z14 (x 7759–7766,
  y 6275–6280: the world plus at least 300 m) and 12 at z10 (x 483–486, y 391–393: the
  80 × 80 km backdrop). Read them with `common.dem`.

Output: `index.json` — `overture` (release), `raw` and `dem` (SHA-256 of every input).
Stages that depend on `fetch` therefore run again when an input changes.

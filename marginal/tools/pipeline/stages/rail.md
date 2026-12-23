# Stage `rail`

The railway (DATA_FORMAT §7.11, §8.8). Depends on `fetch`, `roads`, `grade`, `buildings`.

- `rail_tracks`: the pieces of `grade/rail.parquet` joined. `main/Via Ascendente` runs from the
  eastern border to Cascais, `main/Via Descendente` the other way, 6.43 km each: use these two for
  trains. `siding/…`: 10 sidings.
- `rail_stations`: six stops, one record per main track, `s` abreast of the middle of the platforms.
- `surf`: `ballast` 2.4 m each side of a centreline (joined between tracks, not on decks),
  `concrete` platforms (mapped outline, kept 1.65 m off the centreline), and along each platform
  edge a `pavement` strip of up to 3 m with a `kerbs` line, so the edge stands 12 cm proud. Real
  platforms are about 0.9 m high; the format has no taller kerb.
- `barriers`: a 1.4 m fence behind a platform, open wherever a mapped way, a street or a building
  meets it. Platforms without a mapped way have none.

`stats.json`: lengths, stations, areas.

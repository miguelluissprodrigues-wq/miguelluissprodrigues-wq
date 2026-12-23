# Stage `cover`

`cover.npy`: uint8 surface class id per 5 m height node (DESIGN §5.3). Class `sea` exactly on
`terrain_base/sea.npy`.

It holds the **natural** ground only (classes of layer 0–2: ground, sand, rock, lawn, meadow, scrub,
forest, farmland, bare, garden, golf, dune), painted from `surfaces/areas.parquet`. Streets,
paving, pitches and water have their own polygons everywhere; writing them here would let them bleed
up to 3.5 m past their edge. Under a hard surface the raster holds what lies round it.

Nodes `surfaces` does not cover with natural ground: generalised land cover (smallest polygon), `rock` on slopes over 35°
within 150 m of the sea, else `ground`. `stats.json` has the shares.

The game scatters trees from this raster: test `world.surfaceAt` before planting, because a `forest`
node may lie under a street.

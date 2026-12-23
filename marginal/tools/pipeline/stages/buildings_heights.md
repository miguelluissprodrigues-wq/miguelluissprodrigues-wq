# Stage `buildings_heights`

Puts the footprints of `buildings` on the final terrain and hands over the complete `bld`
section. Reads `grade/height.npy` if that stage has output, else `terrain_base/height.npy`. Run
it again after grading; nothing in `buildings` depends on heights.

- `base`: lowest terrain under the footprint, on the triangulated surface (outline every 2 m, and
  the grid nodes inside).
- `height`: eave − `base`. A mass shares one eave level where its ground is nearly level. Where
  the ground of a footprint lies higher than the lowest of the mass, its eave rises in steps of
  1.5 m. An eave is never less than about one storey above the highest ground at the footprint, so on
  steep ground `height` exceeds what `floors` alone would give. `lift` is added. Annexes stand
  on their own ground.

`ground.parquet`, in the row order of `footprints.parquet`: `key`, `mass`, `low`, `high` (terrain
under the footprint), `eave` (m above the sea). Read by `far_buildings`.

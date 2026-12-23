# Stage `landmark_link`

Record `bld_link`: the masses of the footprints that `overrides/landmarks.json` lists under
`buildings`. Depends on `places` and `buildings`. The `buildings` system of the game does not draw
these masses, `landmarks` does. Fails when a footprint is unknown, two landmarks share a mass, or a
mass has more than 20 footprints (then it is a whole block: mark the building `own` in
`overrides/buildings.json`).

# Stage `overview`

`overview.webp`, 2500 × 1900 px, 5 m per pixel, cell-registered (DATA_FORMAT §5): the far ground.

Each pixel is the mean, in linear light, of four 2.5 m cells of `surfaces/classes.npy` in muted colours
(`COLOR`, quieter than `surface.color`), with smooth mottling, dark specks for trees, roofs from the
footprints (tile, flat, shed) with a short shade to the south-east, decks, and hill shading from the
north-west on `grade/height.npy`. The sea is `surface[sea].color`. The sun of the game is not in it
beyond that weak shading. Random numbers come from fixed seeds.

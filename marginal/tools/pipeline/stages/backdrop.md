# Stage `backdrop`

`height.npy` (float32, 1024 × 1024, metres at the cell centres of the 80 km square; −5 in the sea) and
`land.npy` (bool). Heights are means of 9 samples of the z10 elevation, land at least 1 m.

Sea: the mapped ocean polygon, which reaches 50 km west and north to the border but ends 36.6 km
east and 33 km north of the origin; outside it, and for the Tagus estuary, flat cells at sea level
that hang together with it or form an area of more than 400 cells.

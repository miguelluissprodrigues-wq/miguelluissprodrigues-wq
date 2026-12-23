# Stage `chart`

Records `chart_land` (land polygons of the map, from 25 m²), `chart_beach` (sand and dune surfaces that
come within 40 m of the sea, joined, from 100 m²) and `chart_depth` (contours at −2, −5 and −10 m of the
sea floor, which is a function of the distance to the shore; smoothed over 10 m, from 60 m length).
`assemble` simplifies to 2 m.

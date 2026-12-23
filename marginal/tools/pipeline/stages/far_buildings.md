# Stage `far_buildings`

Hands over the `far` section (DESIGN §5.5): one prism per mass of at least 20 m².

- Outline: notches narrower than 4 m are closed, courtyards filled, then vertices removed by least
  triangle (Visvalingam) down to 8 or fewer. The best of this, the plain simplification, the
  oriented rectangle and the convex hull is taken, by overlap with the mass after rounding to the
  1 m grid of the file.
- `base`: lowest ground of the mass. `height`: area-weighted mean eave of its footprints (annexes
  left out) plus half the roof rise, minus `base`. The rise follows the roof pitch and the span of
  the largest footprint, at most 8 m.
- Canopies are left out: a solid prism would block the road under a petrol station or toll roof.

`stats.json`: counts, masses at or above each tier's area, triangles of the prisms, the overlap
of outlines with masses (IoU), and the most masses of 250 m² or more within 3 km of any point.

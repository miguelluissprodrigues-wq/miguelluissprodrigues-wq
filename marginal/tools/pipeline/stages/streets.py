"""Carriageway and pavement surfaces, kerb lines, junction areas: DESIGN §5.4. Outputs: streets.md."""
import json

import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from common import classes, geom, raster, records, table, world
from common.stage import check

NAME = "streets"
DEPS = ["fetch", "roads", "terrain_base"]
OVERRIDES = ["roads.json"]

CORE = 1.4                       # m each side of the centreline that nothing is cut from
FILLET, FILLET_DISC = 3.0, 15.0  # closing radius; reach around nodes of degree >= 3
MIN_HOLE = 8.0                   # m2: smaller holes in the carriageway are closed
NARROW = 8.0                     # m: holes with 2*area/perimeter below this are medians or islands
NOSE = 0.5                       # m: radius of island noses
ISLAND_MIN = 1.5                 # m: least radius of a roundabout's centre island
TOLERANCE = 0.15                 # m: the simplification of DESIGN 5.4
CANOPY = {"roof", "shelter", "carport"}

PAVE_CLASSES = ("primary", "secondary", "tertiary", "unclassified", "residential", "livingStreet")
PAVE_REACH, PAVE_WINDOW = 25.0, 25.0     # m to the side; m along each way
PAVE_MASS = 30.0                 # m2
PAVE_MAX, PAVE_MIN, PAVE_GAP = 2.0, 0.8, 0.2
PAVE_STEPS = np.array([0.8, 1.1, 1.4, 1.7, 2.0])     # widths handed out, 0.3 m apart
RAIL_KEEP = 2.2                  # m from a track centreline that stays free of pavement
SAMPLE = 2.0                     # m along the kerb
UNDER = 0.25                     # m a lower layer reaches under the one painted over it


def run(ctx):
    e = table.load(ctx.dep("roads") / "edges.parquet")
    n = table.load(ctx.dep("roads") / "nodes.parquet")
    rings = table.load(ctx.dep("roads") / "roundabouts.parquet")
    half = e["width"] / 2
    circuit = e["cls"] == "circuit"
    raised = _raised(ctx, e)
    flat = ~raised & ~circuit                        # edges painted on the terrain, circuit apart
    blocks, mass = _footprints(ctx)

    with ctx.timer("carriageway union"):
        area, parts = _carriageway(ctx, e, n, half, flat, raised)
    with ctx.timer("junction fillets and islands"):
        area, islands = _fillet(e, n, rings, half, flat, raised, area, parts)
    with ctx.timer("buildings, simplification"):
        area = _minus_buildings(ctx, e, n, half, flat, area, blocks)
        area = shapely.simplify(area, TOLERANCE, preserve_topology=True)
        area = shapely.union_all([p for p in geom.polygons([shapely.make_valid(area)]) if p.area >= 3])
    with ctx.timer("surface classes"):
        surf = _surfaces(e, half, flat, circuit, area, parts)
    with ctx.timer("pavements"):
        kerbs, pavement, sides, isl = _pavements(ctx, e, n, rings, half, flat, area, islands, blocks, mass)
        low = shapely.union_all([g for c, g in surf.items() if c in ("parking", "dirt", "gravel")])
        pavement = shapely.difference(pavement, low)
    with ctx.timer("junction areas"):
        clear0, clear1, blocked, junctions = _junctions(e, n, half, flat, circuit, area)

    names, polys = [], []
    for cls, g in [*surf.items(), ("pavement", pavement)]:
        for p in geom.polygons([g]):
            if p.area >= 0.5:
                names.append(cls), polys.append(p)
    polys = np.array(polys, dtype=object)
    cls = np.array(names, dtype=object)
    records.write(ctx, "surf", {"geom": polys, "cls": cls, "exact": np.ones(len(cls), bool)})
    records.write(ctx, "kerbs", {"geom": kerbs["geom"], "width": kerbs["width"]})
    table.save(ctx.out / "areas.parquet", {"cls": cls, "area": shapely.area(polys), "geom": polys})
    table.save(ctx.out / "edges.parquet", {
        "half": half, "raised": raised, "surface": e["surface"], "clear0": clear0, "clear1": clear1})
    table.save(ctx.out / "blocked.parquet", blocked)
    table.save(ctx.out / "junctions.parquet", junctions)
    table.save(ctx.out / "sides.parquet", sides)
    table.save(ctx.out / "kerbs.parquet", kerbs)
    table.save(ctx.out / "islands.parquet", isl)

    with ctx.timer("rasters"):
        np.save(ctx.out / "carriageway.npy", _coverage([area, surf["track"]]))
        np.save(ctx.out / "pavement.npy", _coverage([pavement]))

    _check(ctx, e, rings, half, flat, area, surf, isl, blocks, pavement, kerbs, sides, names, polys)


def _dice(area, limit=256):
    """Cut a large polygonal geometry into small pieces, so that later tests stay local."""
    out, work = [], list(geom.polygons([area]))
    while work:
        g = np.array(work, dtype=object)
        small = shapely.get_num_coordinates(g) <= limit
        out += list(g[small])
        g = g[~small]
        if not len(g):
            break
        x0, z0, x1, z1 = shapely.bounds(g).T
        wide = (x1 - x0) >= (z1 - z0)
        xm, zm = np.where(wide, (x0 + x1) / 2, x1), np.where(wide, z1, (z0 + z1) / 2)
        a = shapely.intersection(g, shapely.box(x0, z0, xm, zm))
        b = shapely.intersection(g, shapely.box(np.where(wide, xm, x0), np.where(wide, z0, zm), x1, z1))
        work = list(geom.polygons([*a, *b]))
    return np.array(out, dtype=object)


def _measure_inside(shapes, pieces, measure):
    """Length or area of every shape inside a diced area."""
    out = np.zeros(len(shapes))
    a, b = shapely.STRtree(pieces).query(shapes, predicate="intersects")
    np.add.at(out, a, measure(shapely.intersection(shapes[a], pieces[b])))
    return out


# ------------------------------------------------------------------ inputs

def _raised(ctx, e):
    """Edges carried by a deck: those of the roads stage, and road over the sea (§5.8 case 4)."""
    sea = np.load(ctx.dep("terrain_base") / "sea.npy")
    plain = set(table.load(ctx.dep("roads") / "plain_bridges.parquet")["edge"].tolist())
    out = e["deck"] >= 0
    for i in sorted(plain):
        p = shapely.get_coordinates(shapely.segmentize(e["geom"][i], 1.0))
        out[i] |= bool(raster.nearest(sea, p[:, 0], p[:, 1]).any())
    return out


def _footprints(ctx):
    """(solid footprints of 6 m2 and more, area of the connected mass of each)."""
    t = geom.load_raw(ctx.raw("buildings_building"), ["class", "is_underground"])
    solid = np.array([c not in CANOPY and not u for c, u in zip(t["class"], t["is_underground"])])
    g = geom.polygons(shapely.make_valid(t["geometry"][solid]))
    g = g[shapely.area(g) >= 6]
    a, b = shapely.STRtree(g).query(g, predicate="dwithin", distance=0.05)
    _, label = connected_components(coo_matrix((np.ones(len(a)), (a, b)), shape=(len(g), len(g))))
    return g, np.bincount(label, weights=shapely.area(g))[label]


def _incident(e, n, use):
    """(node, edge, at_b) of the chosen edges' ends, sorted by node, and first row per node."""
    idx = np.flatnonzero(use)
    node = np.concatenate([e["ai"][idx], e["bi"][idx]])
    edge = np.concatenate([idx, idx])
    at_b = np.repeat([False, True], len(idx))
    o = np.lexsort((at_b, edge, node))
    first = np.searchsorted(node[o], np.arange(len(n["x"]) + 1))
    return node[o], edge[o], at_b[o], first


# ------------------------------------------------------------------ carriageway

def _carriageway(ctx, e, n, half, flat, raised):
    """Union of all carriageways on the terrain, holes included, and the single shapes."""
    body = shapely.buffer(e["geom"], half, cap_style="flat", join_style="round", quad_segs=4)
    _, edge, at_b, first = _incident(e, n, flat)
    xz = np.column_stack([n["x"], n["z"]])
    border = np.array(["worldEdge" in f for f in n["flags"]])
    discs, tapers = [], []
    for k in range(len(xz)):
        inc = edge[first[k]:first[k + 1]]
        if not len(inc):
            continue
        h = np.sort(half[inc])
        r = h[-2] if len(h) > 1 else h[-1] if border[k] else 0
        if r:
            discs.append(shapely.Point(xz[k]).buffer(r, quad_segs=6))
        if len(inc) > 1 and h[-1] - h[0] > 0.15:
            tapers += _tapers(e, half, inc, at_b[first[k]:first[k + 1]])
    pieces = [*body[flat], *discs, *tapers]
    return shapely.union_all(np.array(pieces, dtype=object)), body


def _outward(e, i, at_b, length):
    c = shapely.get_coordinates(e["geom"][i])
    return geom.substring(c[::-1] if at_b else c, 0.0, min(length, e["length"][i]))


def _tapers(e, half, inc, at_b):
    """Where a street goes on with another width, widen the narrow part towards the node."""
    out = []
    d = []
    for i, b in zip(inc, at_b):
        c = _outward(e, i, b, 6.0)
        v = c[-1] - c[0]
        d.append(v / max(np.hypot(*v), 1e-9))
    for p in range(len(inc)):
        for q in range(p + 1, len(inc)):
            i, j = inc[p], inc[q]
            same = len(inc) == 2 or (e["cls"][i] == e["cls"][j] and e["name"][i] == e["name"][j])
            if i == j or not same or d[p] @ d[q] > -0.87 or abs(half[i] - half[j]) <= 0.15:
                continue
            k = p if half[i] < half[j] else q
            lo, hi = sorted((half[i], half[j]))
            length = min(max(3.0, 8 * (hi - lo)), 12.0, 0.6 * e["length"][inc[k]])
            c = shapely.get_coordinates(shapely.segmentize(shapely.LineString(_outward(e, inc[k], at_b[k], length)), 2.0))
            s = geom.cumlen(c)
            t = np.gradient(c, axis=0)
            t /= np.maximum(np.hypot(*t.T), 1e-9)[:, None]
            w = np.maximum(hi + (lo - hi) * s / max(s[-1], 1e-9), 0.05)[:, None]
            nrm = np.column_stack([-t[:, 1], t[:, 0]])
            g = shapely.make_valid(shapely.Polygon(np.vstack([c + nrm * w, (c - nrm * w)[::-1]])))
            out += list(geom.polygons([g]))
    return out


def _holes(area):
    """Holes of a (multi)polygon as polygons."""
    out = [shapely.polygons(shapely.get_rings(p)[1:]) for p in geom.polygons([area])]
    return np.concatenate(out) if out else np.empty(0, object)


def _width_of(poly):
    """Mean width of a strip-like polygon."""
    return 2 * shapely.area(poly) / np.maximum(shapely.length(poly), 1e-9)


def _fillet(e, n, rings, half, flat, raised, area, body):
    """asphalt = U + (closing(U) within reach of junctions), islands and medians kept."""
    _, _, _, first = _incident(e, n, flat)
    at = np.diff(first) >= 3
    reach = shapely.union_all(shapely.buffer(shapely.points(n["x"][at], n["z"][at]), FILLET_DISC, quad_segs=6))
    closed = shapely.buffer(shapely.buffer(area, FILLET, quad_segs=6), -FILLET, quad_segs=6)
    # a median cut by a bridge deck is found in the union with the decks
    over = shapely.union_all([area, *body[raised]])
    keep = []
    for u in (area, over):
        h = _holes(u)
        h = h[(shapely.area(h) >= MIN_HOLE) & (_width_of(h) < NARROW)]
        keep += list(h)
    keep = np.array(keep, dtype=object)
    nose = shapely.buffer(shapely.buffer(keep, -NOSE, quad_segs=4), NOSE, quad_segs=4)
    keep = np.where(shapely.area(nose) >= 0.6 * shapely.area(keep), nose, keep)

    centre, inners = [], []
    through = np.flatnonzero(flat & (e["ring"] < 0))
    tree = shapely.STRtree(body[through])
    for k in range(len(rings["x"])):
        if rings["built"][k]:
            centre.append(None), inners.append(None)
            continue
        line = shapely.line_merge(shapely.union_all(e["geom"][rings["edges"][k]]))
        inner = shapely.buffer(shapely.union_all(shapely.polygonize([shapely.union_all(e["geom"][rings["edges"][k]])])),
                               -rings["width"][k] / 2)
        r = max(ISLAND_MIN, rings["radius"][k] - rings["width"][k])
        disc = shapely.intersection(shapely.Point(rings["x"][k], rings["z"][k]).buffer(r, quad_segs=8), inner)
        inside = tree.query(disc, predicate="intersects")       # streets across the middle of a large loop
        if len(inside):
            disc = shapely.difference(disc, shapely.union_all(body[through][inside]))
            disc = max(geom.polygons([disc]), key=lambda g: g.area, default=shapely.Polygon())
        if disc.is_empty or shapely.maximum_inscribed_circle(disc).length < ISLAND_MIN - 0.05:
            # small ring: the island is the disc of least radius, even if it narrows the lane
            p = shapely.Point(rings["x"][k], rings["z"][k])
            if not inner.is_empty and not shapely.contains(shapely.convex_hull(line), p):
                p = inner.representative_point()
            disc = shapely.union_all([disc, p.buffer(ISLAND_MIN, quad_segs=6)])
        centre.append(disc), inners.append(inner)
    area = shapely.union_all([area, shapely.intersection(closed, reach)])
    area = shapely.difference(area, shapely.union_all([*keep, *[c for c in centre if c is not None]]))
    filled = [shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area >= MIN_HOLE])
              for p in geom.polygons([area])]
    centres = shapely.union_all([c for c in centre if c is not None])
    return shapely.difference(shapely.union_all(filled), centres), (centre, inners)


def _minus_buildings(ctx, e, n, half, flat, area, blocks):
    """Footprints win over the carriageway, except in the core strip and under roofs."""
    rules = json.loads((ctx.overrides / "roads.json").read_text())["rules"]
    unfitted = {r["segment"] for r in rules if r.get("fit") is False and "segment" in r}
    whole = flat & (e["covered"] | np.isin(e["seg"], sorted(unfitted)))
    r = np.where(whole, half, np.minimum(half, CORE))[flat]
    strip = shapely.buffer(e["geom"][flat], r, cap_style="flat", quad_segs=4)
    degree = np.diff(_incident(e, n, flat)[3])
    knots = shapely.buffer(shapely.points(n["x"], n["z"])[degree >= 2], CORE, quad_segs=4)
    core = np.concatenate([strip, knots])
    near = blocks[np.unique(shapely.STRtree(blocks).query(_dice(area), predicate="intersects")[1])]
    b, c = shapely.STRtree(core).query(near, predicate="intersects")
    cut = near.copy()
    for i in np.unique(b):
        cut[i] = shapely.difference(near[i], shapely.union_all(core[c[b == i]]))
    ctx.log(f"{len(near)} footprints meet the carriageway, {len(np.unique(b))} of them its core strip")
    return shapely.difference(area, shapely.union_all(cut))


# ------------------------------------------------------------------ surface classes

def _surfaces(e, half, flat, circuit, area, body):
    """Split the carriageway by class; at a junction the better-ranked street runs through."""
    rank = np.array([classes.entry("roadClass", c)["rank"] for c in e["cls"]], dtype=float)
    rank += (e["surface"] != "asphalt") * 0.5
    idx = np.flatnonzero(flat)
    odd = idx[e["surface"][idx] != "asphalt"]
    a, b = shapely.STRtree(body[idx]).query(body[odd], predicate="intersects")
    by = {}
    for k, i in enumerate(odd):
        others = idx[b[a == k]]
        others = others[(rank[others] < rank[i]) & (e["surface"][others] != e["surface"][i])]
        g = shapely.buffer(e["geom"][i], half[i], quad_segs=4)       # round ends close the bends
        if len(others):
            g = shapely.difference(g, shapely.union_all(shapely.buffer(e["geom"][others], half[others], cap_style="flat", quad_segs=4)))
            # the wedges that open between flat ends in a bend belong to the better street
            thick = shapely.buffer(shapely.buffer(g, -0.4, join_style="mitre"), 0.45, join_style="mitre")
            g = shapely.intersection(g, thick)
        by.setdefault(e["surface"][i], []).append(g)
    parts = {c: shapely.intersection(shapely.union_all(np.array(by[c], dtype=object)), area) for c in sorted(by)}
    single = {c: np.array([g for g in by[c] if not g.is_empty], dtype=object) for c in by}
    # fillets and tapers belong to the odd class unless a paved street touches them too
    order = [c for c in ("cobble", "parking", "gravel", "dirt") if c in parts]
    tar = idx[e["surface"][idx] == "asphalt"]
    tar = tar[np.unique(shapely.STRtree(e["geom"][tar]).query(e["geom"][odd], predicate="dwithin", distance=40.0)[1])]
    tarmac = shapely.buffer(e["geom"][tar], half[tar], quad_segs=4)
    paved = shapely.union_all(tarmac)
    around = shapely.intersection(area, shapely.union_all(shapely.buffer(e["geom"][odd], half[odd] + 8, quad_segs=2)))
    rest = geom.polygons([shapely.difference(around, shapely.union_all([paved, *parts.values()]))])
    for c in order:
        near = _touching(rest, single[c])
        if c in ("cobble", "parking"):            # also touching tarmac: to the nearer one
            both = np.flatnonzero(near & _touching(rest, tarmac))
            p = shapely.point_on_surface(rest[both])
            to_odd = shapely.STRtree(single[c]).query_nearest(p, return_distance=True, all_matches=False)[1]
            to_tar = shapely.STRtree(tarmac).query_nearest(p, return_distance=True, all_matches=False)[1]
            near[both] = to_odd < to_tar - 0.05
        parts[c] = shapely.union_all([parts[c], *shapely.buffer(rest[near], 0.01)])
        rest = rest[~near]
    taken = None
    for c in order:                                  # no point in two classes
        g = shapely.intersection(parts[c], area)
        parts[c] = g if taken is None else shapely.difference(g, taken)
        taken = parts[c] if taken is None else shapely.union_all([taken, parts[c]])
    asphalt = shapely.difference(area, taken) if taken is not None else area
    asphalt = shapely.union_all([p for p in geom.polygons([asphalt]) if p.area > 0.5])
    out = {}
    for c in order:
        g = parts[c]
        if c != "cobble":                            # painted below asphalt: reach under it
            g = shapely.intersection(shapely.buffer(g, UNDER, quad_segs=2), area)
        out[c] = _tidy(g)
    if "cobble" in parts:                            # painted over asphalt: asphalt reaches under
        edge = shapely.intersection(shapely.buffer(parts["cobble"], 1e-3), shapely.buffer(asphalt, UNDER, quad_segs=2))
        asphalt = shapely.union_all([asphalt, shapely.intersection(edge, area)])
    out["asphalt"] = _tidy(asphalt)
    out["track"] = shapely.simplify(shapely.union_all(shapely.buffer(e["geom"][circuit], half[circuit], quad_segs=6)),
                                    0.1, preserve_topology=True)
    return out


def _touching(polys, shapes):
    out = np.zeros(len(polys), bool)
    out[shapely.STRtree(shapes).query(polys, predicate="dwithin", distance=0.05)[0]] = True
    return out


def _tidy(g):
    g = shapely.make_valid(g)
    return shapely.union_all([p for p in geom.polygons([g]) if p.area > 0.5])


# ------------------------------------------------------------------ pavements

def _pave_flags(e, flat, blocks, mass):
    """Per pavement-class edge: arc lengths and sides of buildings within reach.

    Returns (edge, side, s) sorted; side 0 = left of a->b, 1 = right (seen from above)."""
    use = np.flatnonzero(flat & np.isin(e["cls"], PAVE_CLASSES))
    big = shapely.segmentize(blocks[mass >= PAVE_MASS], 12.0)
    v = np.unique(np.round(shapely.get_coordinates(big), 2), axis=0)
    pts = shapely.points(v)
    p, k = shapely.STRtree(e["geom"][use]).query(pts, predicate="dwithin", distance=PAVE_REACH)
    line = e["geom"][use][k]
    s = shapely.line_locate_point(line, pts[p])
    side = _side(line, e["length"][use][k], s, v[p])
    o = np.lexsort((s, side, k))
    return use[k][o], side[o], s[o]


def _side(line, length, s, xz):
    """1 when a point lies right of the line's direction as seen from above, else 0."""
    a = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 0.5, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 0.5, length)))
    d, r = b - a, xz - (a + b) / 2
    return (d[:, 0] * r[:, 1] - d[:, 1] * r[:, 0] > 0).astype(np.int64)     # +z is south: right


def _flagged(flags, edge, side, s):
    """Whether (edge, side, s) has a building of the flag list within the window."""
    fe, fd, fs = flags
    key = (fe * 2 + fd) * 1e5 + fs
    q = (edge * 2 + side) * 1e5 + s
    k = np.searchsorted(key, q)
    lo = np.abs(key[np.clip(k - 1, 0, len(key) - 1)] - q)
    hi = np.abs(key[np.clip(k, 0, len(key) - 1)] - q)
    return np.minimum(lo, hi) <= PAVE_WINDOW


def _pavements(ctx, e, n, rings, half, flat, area, centre, blocks, mass):
    flags = _pave_flags(e, flat, blocks, mass)
    centre, inners = centre
    # boundary rings with the carriageway on the shapely-left, so the pavement side is the
    # left (dz, -dx) of DATA_FORMAT 2.5
    polys = shapely.orient_polygons(geom.polygons([area]), exterior_cw=False)
    loops, owner = shapely.get_rings(polys, return_index=True)
    hole = np.r_[False, owner[1:] == owner[:-1]]
    fine = shapely.segmentize(loops, SAMPLE)
    xz, ring = shapely.get_coordinates(fine, return_index=True)
    start = np.searchsorted(ring, np.arange(len(loops) + 1))
    # tangent and outward normal at the middle of every segment: samples are segments
    same = ring[1:] == ring[:-1]
    seg = np.flatnonzero(same)
    a, b = xz[seg], xz[seg + 1]
    mid, d = (a + b) / 2, b - a
    ln = np.maximum(np.hypot(*d.T), 1e-9)
    left = np.column_stack([d[:, 1], -d[:, 0]]) / ln[:, None]
    lid = ring[seg]

    idx = np.flatnonzero(flat)
    pts = shapely.points(mid)
    p, k = shapely.STRtree(e["geom"][idx]).query(pts, predicate="dwithin", distance=9.0)
    excess = shapely.distance(pts[p], e["geom"][idx][k]) - half[idx][k]
    o = np.lexsort((k, np.round(excess, 6), p))
    p, k = p[o], k[o]
    keep = np.r_[True, p[1:] != p[:-1]]
    near = np.full(len(mid), -1)
    near[p[keep]] = idx[k[keep]]
    ok = near >= 0
    s = np.zeros(len(mid))
    side = np.zeros(len(mid), np.int64)
    line = e["geom"][near[ok]]
    s[ok] = shapely.line_locate_point(line, pts[ok])
    side[ok] = _side(line, e["length"][near[ok]], s[ok], mid[ok])
    bearing = ok & np.isin(e["cls"][near], PAVE_CLASSES)
    urban = np.zeros(len(mid), bool)
    urban[bearing] = _flagged(flags, near[bearing], 0, s[bearing]) | _flagged(flags, near[bearing], 1, s[bearing])
    want = np.zeros(len(mid), bool)
    want[bearing] = _flagged(flags, near[bearing], side[bearing], s[bearing])
    # the line across the end of a street (dead end, bridge, portal) is no side of it
    end = ok & ((s < 0.05) | (s > e["length"][near] - 0.05))
    vec = shapely.get_coordinates(shapely.line_interpolate_point(e["geom"][near], np.clip(s + 0.5, 0, None))) - \
        shapely.get_coordinates(shapely.line_interpolate_point(e["geom"][near], np.clip(s - 0.5, 0, None)))
    along = np.abs((vec * d).sum(1)) / np.maximum(np.hypot(*vec.T) * ln, 1e-9)
    want &= ~(end & (along < 0.5))

    # islands: every narrow hole and every roundabout centre is one closed kerb or none
    narrow = hole & (_width_of(shapely.polygons(loops)) < NARROW)
    centre_of = np.full(len(loops), -1)
    tree = shapely.STRtree(shapely.polygons(loops[hole]))
    hole_ids = np.flatnonzero(hole)
    for r, c in enumerate(centre):
        if c is not None:
            hit = tree.query(c, predicate="intersects")
            if len(hit):
                best = max(hit, key=lambda h: (shapely.intersection(c, tree.geometries[h]).area, -h))
                centre_of[hole_ids[best]] = r
    island = narrow | (centre_of >= 0)
    want &= ~island[lid]

    width = np.zeros(len(mid))
    w = np.flatnonzero(want)
    some = np.flatnonzero(want | island[lid])
    width[some] = _clear_width(ctx, mid[some], left[some], loops, blocks)
    lines, widths, info = [], [], []
    for r in np.unique(lid[w]):
        q = np.flatnonzero(lid == r) if len(loops) < 50 else np.arange(np.searchsorted(lid, r), np.searchsorted(lid, r + 1))
        for i0, i1, wd in _runs(width[q], ln[q]):
            take = q[0] + np.arange(i0, i1) % len(q)
            c = np.vstack([a[take], b[take[-1]][None]])
            g = _original_vertices(c, loops[r])
            if len(g) >= 2:
                lines.append(shapely.LineString(g)), widths.append(wd), info.append(-1)

    # per street side: where a pavement runs, in arc length of the edge
    has = np.zeros(len(mid))
    for r in np.unique(lid[w]):
        q = np.arange(np.searchsorted(lid, r), np.searchsorted(lid, r + 1))
        for i0, i1, wd in _runs(width[q], ln[q]):
            has[q[0] + np.arange(i0, i1) % len(q)] = wd
    sides = _sides(e, near, side, s, ln, has)

    solid_tree = shapely.STRtree(blocks)
    isl = {"kind": [], "ring": [], "kerb": [], "area": [], "geom": []}
    for h in np.flatnonzero(island):
        poly, r = shapely.Polygon(loops[h]), centre_of[h]
        whole = r < 0 or poly.area < 1.3 * max(inners[r].area, 20)
        if not whole:                                 # a ring on bridges: its middle is open to the outside
            poly = max(geom.polygons([shapely.intersection(poly, inners[r])]), key=lambda g: g.area)
        q = np.arange(np.searchsorted(lid, h), np.searchsorted(lid, h + 1))
        inner = shapely.maximum_inscribed_circle(poly).length
        street = bearing[q].mean() > 0.6 and (centre_of[h] >= 0 or urban[q].mean() > 0.3)
        free = not len(solid_tree.query(poly, predicate="intersects"))
        wd = 0.0
        # a kerb all round needs an island about twice as wide as the ribbon on average
        most = min(1.4 if centre_of[h] < 0 else 1.1, 0.8 * inner, 0.55 * float(_width_of(poly)))
        if whole and street and free and most >= PAVE_MIN:
            wd = float(PAVE_STEPS[PAVE_STEPS <= most + 1e-9][-1])
            fits = width[q] >= wd - 0.01
            if fits.all():
                runs = [shapely.get_coordinates(loops[h])]
            else:                                     # not round the thin tips
                runs = []
                for i0, i1, _ in _runs(np.where(fits, wd, 0.0), ln[q]):
                    take = q[0] + np.arange(i0, i1) % len(q)
                    if ln[take].sum() < 10.0:         # the nose itself, seen lengthways
                        continue
                    runs.append(_original_vertices(np.vstack([a[take], b[take[-1]][None]]), loops[h]))
            for c in runs:
                lines.append(shapely.LineString(c)), widths.append(wd), info.append(len(isl["kind"]))
            wd = wd if runs else 0.0
        isl["kind"].append("roundabout" if centre_of[h] >= 0 else "median")
        isl["ring"].append(int(centre_of[h])), isl["kerb"].append(wd)
        isl["area"].append(poly.area), isl["geom"].append(poly)
    kerbs = {"geom": np.array(lines, dtype=object), "width": np.array(widths), "island": np.array(info, np.int64)}
    # everything within the width of a kerb line, less the carriageway but for a strip under its edge
    strip = shapely.buffer(kerbs["geom"], kerbs["width"], cap_style="flat", join_style="mitre", mitre_limit=2.0)
    c, k = shapely.get_coordinates(kerbs["geom"], return_index=True)
    a = np.flatnonzero(k[1:] == k[:-1])                 # each segment's own rectangle: whole at the ends too
    d = c[a + 1] - c[a]
    off = np.column_stack([d[:, 1], -d[:, 0]]) * (kerbs["width"][k[a]] / np.maximum(np.hypot(*d.T), 1e-9))[:, None]
    along = d / np.maximum(np.hypot(*d.T), 1e-9)[:, None] * 0.15
    first, last = np.r_[True, k[a][1:] != k[a][:-1]], np.r_[k[a][1:] != k[a][:-1], True]
    p0, p1 = c[a] - along * first[:, None], c[a + 1] + along * last[:, None]
    quads = shapely.polygons(np.stack([p0, p1, p1 + off, p0 + off], axis=1))
    pavement = shapely.difference(shapely.union_all([*strip, *quads]), shapely.buffer(area, -UNDER, quad_segs=2))
    solid = blocks[np.unique(solid_tree.query(_dice(pavement), predicate="intersects")[1])]
    pavement = shapely.simplify(shapely.difference(pavement, shapely.union_all(solid)), 0.05)
    return kerbs, _tidy(pavement), sides, {k: np.array(v, dtype=object if k in ("geom", "kind") else None) for k, v in isl.items()}


def _clear_width(ctx, mid, left, loops, blocks):
    """Room for a pavement at kerb samples: buildings, tracks, the sea, the next carriageway."""
    rail = table.load(ctx.dep("roads") / "rail.parquet")
    track = shapely.buffer(rail["geom"][~rail["abandoned"]], RAIL_KEEP, cap_style="flat")
    pts = shapely.points(mid)
    room = np.full(len(mid), PAVE_MAX)
    for obstacle, gap in ((blocks, PAVE_GAP), (track, 0.0)):
        (p, _), d = shapely.STRtree(obstacle).query_nearest(pts, max_distance=PAVE_MAX + gap + 0.05,
                                                            return_distance=True, all_matches=False)
        room[p] = np.minimum(room[p], d - gap)
    coast = np.load(ctx.dep("terrain_base") / "coast_dist.npy")
    sea = np.load(ctx.dep("terrain_base") / "sea.npy")
    shore = raster.height_at(np.where(sea, -coast, coast), mid[:, 0], mid[:, 1])
    room = np.minimum(room, np.maximum(shore, 0))
    # half of the gap to the next carriageway edge straight ahead
    ray = shapely.linestrings(np.stack([mid + 0.03 * left, mid + (2 * PAVE_MAX + 0.1) * left], axis=1))
    c, r = shapely.get_coordinates(loops, return_index=True)
    same = r[1:] == r[:-1]
    segs = shapely.linestrings(np.stack([c[:-1][same], c[1:][same]], axis=1))
    p, k = shapely.STRtree(segs).query(ray, predicate="intersects")
    np.minimum.at(room, p, shapely.distance(pts[p], shapely.intersection(ray[p], segs[k])) / 2 - 0.02)
    return room


def _runs(width, ln):
    """Stretches of constant width of a closed ring: (first, last + 1, width), indices modulo n."""
    n = len(width)
    reach = max(1, int(round(4.0 / SAMPLE)))
    w = width.copy()
    for k in range(1, min(reach, n - 1) + 1):         # nothing in the ribbon within 4 m either way
        w = np.minimum(w, np.minimum(np.where(np.roll(width, k) > 0, np.roll(width, k), 9), np.where(np.roll(width, -k) > 0, np.roll(width, -k), 9)))
    w[width <= 0] = 0
    level = np.searchsorted(PAVE_STEPS, w + 1e-9, side="right") - 1        # -1 = no pavement
    if (level == level[0]).all():
        return [(0, n, float(PAVE_STEPS[level[0]]))] if level[0] >= 0 else []
    first = int(np.flatnonzero(level != np.roll(level, 1))[0])
    level, ln = np.roll(level, -first), np.roll(ln, -first)
    while True:                                       # merge short stretches into the narrower neighbour
        cut = np.r_[0, np.flatnonzero(np.diff(level)) + 1, n]
        size = np.add.reduceat(ln, cut[:-1])
        small = [k for k in range(len(size)) if size[k] < 5.0 and level[cut[k]] >= 0]
        for k in sorted(small, key=lambda k: (size[k], k)):
            near = [level[cut[j]] for j in (k - 1, k + 1) if 0 <= j < len(size) and level[cut[j]] >= 0]
            low = [v for v in near if v < level[cut[k]]]
            if low:
                level[cut[k]:cut[k + 1]] = max(low)
                break
            if near and size[k] < 5.0:                # a short narrow place: its neighbours give way
                j = min((j for j in (k - 1, k + 1) if 0 <= j < len(size) and level[cut[j]] >= 0), key=lambda j: size[j])
                if size[j] < 5.0:
                    level[cut[j]:cut[j + 1]] = level[cut[k]]
                    break
        else:
            break
    out = []
    cut = np.r_[0, np.flatnonzero(np.diff(level)) + 1, n]
    for i, j in zip(cut[:-1], cut[1:]):
        if level[i] >= 0 and ln[i:j].sum() >= 1.5:
            out.append((first + int(i), first + int(j), float(PAVE_STEPS[level[i]])))
    return out


def _original_vertices(c, loop):
    """Drop the sampling vertices: collinear points inside straight pieces."""
    d = np.diff(c, axis=0)
    d = d / np.maximum(np.hypot(*d.T), 1e-12)[:, None]
    bend = np.abs(d[1:, 0] * d[:-1, 1] - d[1:, 1] * d[:-1, 0]) > 1e-6
    return c[np.r_[True, bend, True]]


def _sides(e, near, side, s, ln, width):
    """Pavement stretches per edge and side from the kerb samples (gaps under 6 m closed)."""
    k = np.flatnonzero((width > 0) & (near >= 0))
    k = k[np.lexsort((s[k], side[k], near[k]))]
    out = {"edge": [], "side": [], "s0": [], "s1": [], "width": []}
    if not len(k):
        return out
    new = np.r_[True, (np.diff(near[k]) != 0) | (np.diff(side[k]) != 0) | (np.diff(s[k]) > 6.0)]
    at = np.r_[np.flatnonzero(new), len(k)]
    for a, b in zip(at[:-1], at[1:]):
        q = k[a:b]
        s0, s1 = max(0.0, s[q[0]] - ln[q[0]] / 2), min(e["length"][near[q[0]]], s[q[-1]] + ln[q[-1]] / 2)
        if s1 - s0 < 1.0:
            continue
        out["edge"].append(int(near[q[0]])), out["side"].append("right" if side[q[0]] else "left")
        out["s0"].append(float(s0)), out["s1"].append(float(s1))
        out["width"].append(float(np.sort(width[q])[len(q) // 2]))
    return out


# ------------------------------------------------------------------ junctions

def _junctions(e, n, half, flat, circuit, area):
    """Where another street's carriageway, or a fillet, widens the cross-section of an edge."""
    use = np.flatnonzero(flat)
    _, edge, _, first = _incident(e, n, flat)
    degree = np.diff(first)
    body = shapely.buffer(e["geom"], half, cap_style="flat", quad_segs=4)
    # cross-sections every metre, a little narrower than the carriageway
    count = np.maximum(2, np.ceil(e["length"][use]).astype(int) + 1)
    ei = np.repeat(use, count)
    step = np.arange(count.sum()) - np.repeat(np.cumsum(count) - count, count)
    s = step * np.repeat(e["length"][use] / (count - 1), count)
    line = e["geom"][ei]
    a = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 0.3, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 0.3, e["length"][ei])))
    c = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    t = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
    nrm = np.column_stack([-t[:, 1], t[:, 0]])
    inner = shapely.linestrings(np.stack([c - nrm * 0.85 * half[ei][:, None], c + nrm * 0.85 * half[ei][:, None]], axis=1))
    wide = shapely.linestrings(np.stack([c - nrm * (half[ei] + 0.45)[:, None], c + nrm * (half[ei] + 0.45)[:, None]], axis=1))
    pieces = _dice(area)
    # pairs of edges that share a junction node
    hit = np.zeros(len(ei), bool)
    for at_b, node in ((False, e["ai"]), (True, e["bi"])):
        deg = degree[node[ei]]
        close = (s if not at_b else e["length"][ei] - s) < 60.0
        q = np.flatnonzero((deg >= 3) & close)
        reps = deg[q]
        src = np.repeat(q, reps)
        k = np.arange(reps.sum()) - np.repeat(np.cumsum(reps) - reps, reps) + np.repeat(first[node[ei[q]]], reps)
        other = edge[k]
        ok = other != ei[src]
        src, other = src[ok], other[ok]
        hit[src[shapely.intersects(inner[src], body[other])]] = True
        # fillets: the widened mouth next to the junction
        m = np.flatnonzero((deg >= 3) & ((s if not at_b else e["length"][ei] - s) < 14.0))
        side = _measure_inside(wide[m], pieces, shapely.length) > 2 * half[ei[m]] + 0.55
        hit[m[side]] = True
    clear0, clear1 = np.zeros(len(e["width"])), np.zeros(len(e["width"]))
    out = {"edge": [], "s0": [], "s1": []}
    at = np.r_[0, np.cumsum(count)]
    for k, i in enumerate(use):
        h, ss, L = hit[at[k]:at[k + 1]].copy(), s[at[k]:at[k + 1]], e["length"][i]
        if degree[e["ai"][i]] >= 3:
            h[0] = True
        if degree[e["bi"][i]] >= 3:
            h[-1] = True
        if not h.any():
            continue
        g = np.flatnonzero(np.diff(np.r_[False, h, False].astype(int)))
        spans = [[max(0.0, ss[p] - 1.0) if p else 0.0, min(L, ss[q - 1] + 1.0)] for p, q in zip(g[::2], g[1::2])]
        merged = [spans[0]]
        for lo, hi in spans[1:]:
            if lo - merged[-1][1] < 2.0:
                merged[-1][1] = hi
            else:
                merged.append([lo, hi])
        for lo, hi in merged:
            out["edge"].append(int(i)), out["s0"].append(float(lo)), out["s1"].append(float(hi))
        clear0[i] = merged[0][1] if merged[0][0] == 0 else 0.0
        clear1[i] = L - merged[-1][0] if merged[-1][1] >= L - 1e-6 else 0.0
    # polygon per junction node
    j = {"node": [], "degree": [], "geom": []}
    for v in np.flatnonzero(degree >= 3):
        inc = np.unique(edge[first[v]:first[v + 1]])
        arms = []
        for i in inc:
            xz = shapely.get_coordinates(e["geom"][i])
            for reach, at_b in ((clear0[i], False), (clear1[i], True)):
                if (e["bi"] if at_b else e["ai"])[i] == v and reach > 0.05:
                    arm = geom.substring(xz[::-1] if at_b else xz, 0.0, min(reach, e["length"][i]))
                    arms.append(shapely.LineString(arm).buffer(half[i] + 0.4, cap_style="flat", quad_segs=3))
        j["node"].append(int(v)), j["degree"].append(int(degree[v])), j["geom"].append(shapely.union_all(arms))
    j["geom"] = np.array(j["geom"], dtype=object)
    a, b = shapely.STRtree(pieces).query(j["geom"], predicate="intersects")
    cut = shapely.intersection(j["geom"][a], pieces[b])
    at = np.searchsorted(a, np.arange(len(j["geom"]) + 1))
    j["geom"] = np.array([shapely.union_all(cut[at[k]:at[k + 1]], grid_size=0.001) for k in range(len(at) - 1)], dtype=object)
    return clear0, clear1, out, j


# ------------------------------------------------------------------ rasters, checks

def _coverage(polys):
    """Share of the 5 m square around every node covered, 0..255 (25 samples per square)."""
    total = np.zeros(raster.NODES.shape, np.uint16)
    g = raster.NODES
    parts = [shapely.multipolygons(geom.polygons([p])) for p in polys]
    for dz in range(-2, 3):
        for dx in range(-2, 3):
            total += raster.rasterize(parts, raster.Grid(g.x0 + dx, g.z0 + dz, g.step, g.w, g.h))
    return (np.minimum(total, 25) * 255 // 25).astype(np.uint8)


def _check(ctx, e, rings, half, flat, area, surf, isl, blocks, pavement, kerbs, sides, names, polys):
    strip = shapely.buffer(e["geom"][flat], np.minimum(half[flat], CORE) - 0.2, cap_style="flat")
    lost = shapely.area(strip) - _measure_inside(strip, _dice(area), shapely.area)
    # forced centre islands of tiny rings may take a little of the core
    bad = np.flatnonzero((lost > 0.5) & (e["ring"][flat] < 0))
    check(len(bad) == 0, f"{len(bad)} edges lose their core strip: "
          + ", ".join(f"{e['key'][np.flatnonzero(flat)[i]]} ({lost[i]:.1f} m2)" for i in bad[:8]))
    got = set(np.asarray(isl["ring"])[np.asarray(isl["kind"]) == "roundabout"].tolist())
    missing = [k for k in range(len(rings["x"])) if not rings["built"][k] and k not in got]
    check(not missing, "roundabouts without a centre island: "
          + ", ".join(f"{k} at ({rings['x'][k]:.0f}, {rings['z'][k]:.0f})" for k in missing))
    check(shapely.is_valid(polys).all(), "invalid surface polygon")
    names = np.array(names)
    km = {c: round(float((np.array(sides["s1"]) - np.array(sides["s0"]))[
        e["cls"][np.array(sides["edge"], int)] == c].sum()) / 1000, 2) for c in PAVE_CLASSES}
    kind = np.asarray(isl["kind"])
    stats = {
        "area_m2": {c: round(float(shapely.area(polys[names == c]).sum())) for c in sorted(set(names.tolist()))},
        "polygons": {c: int((names == c).sum()) for c in sorted(set(names.tolist()))},
        "vertices": int(shapely.get_num_coordinates(polys).sum()),
        "kerbs": len(kerbs["width"]), "kerb_km": round(float(shapely.length(kerbs["geom"]).sum()) / 1000, 2),
        "kerb_vertices": int(shapely.get_num_coordinates(kerbs["geom"]).sum()),
        "kerb_widths": {str(w): int((np.abs(kerbs["width"] - w) < 0.01).sum()) for w in PAVE_STEPS},
        "pavement_side_km": km,
        "roundabout_islands": int((kind == "roundabout").sum()), "roundabouts_built": int(rings["built"].sum()),
        "medians": int((kind == "median").sum()), "median_m2": round(float(np.asarray(isl["area"], float)[kind == "median"].sum())),
        "islands_with_kerb": int((np.asarray(isl["kerb"]) > 0).sum()),
    }
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1) + "\n")
    ctx.log(json.dumps(stats))

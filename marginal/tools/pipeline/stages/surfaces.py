"""Every ground surface that is not carriageway or raised pavement. Outputs: surfaces.md."""
import json

import numpy as np
import shapely

from common import classes, geom, raster, records, table, world
from common.stage import check

NAME = "surfaces"
DEPS = ["fetch", "roads", "terrain_base", "streets", "buildings", "rail", "grade"]
OPTIONAL = []
OVERRIDES = []

GRID = 0.1                         # m: every vertex sits on the decimetre grid of the data
FINE = 2.5                         # m: cells of classes.npy

# Precedence tiers. Inside a tier the smaller source polygon wins.
TOWN, FILL, SITE, CONTEXT, COVER, HOUSE, APRON, SHORE, WAY, DETAIL, WATER, ISLAND, STREET = range(0, 130, 10)

# class of base/land_use -> (surface, tier). Classes left out say nothing about the ground.
LAND_USE = {
    "residential": ("garden", FILL),
    "commercial": ("lawn", SITE), "institutional": ("lawn", SITE), "hospital": ("lawn", SITE),
    "clinic": ("lawn", SITE), "doctors": ("lawn", SITE), "resort": ("lawn", SITE),
    "retail": ("concrete", SITE), "military": ("concrete", SITE), "religious": ("plaza", SITE),
    "industrial": ("bare", SITE), "farmyard": ("bare", SITE), "railway": ("bare", SITE),
    "school": ("ground", SITE), "college": ("lawn", SITE), "kindergarten": ("ground", SITE),
    "camp_site": ("forest", SITE), "stadium": ("lawn", SITE), "marina": ("concrete", SITE),
    "cemetery": ("gravel", SITE), "park": ("lawn", CONTEXT), "village_green": ("lawn", DETAIL),
    "dog_park": ("ground", DETAIL), "recreation_ground": ("lawn", DETAIL),
    "golf_course": ("golf", CONTEXT), "fairway": ("golf", DETAIL), "green": ("golf", DETAIL),
    "tee": ("golf", DETAIL), "bunker": ("sand", DETAIL), "lateral_water_hazard": ("water", WATER),
    "farmland": ("farmland", CONTEXT), "meadow": ("meadow", CONTEXT), "orchard": ("farmland", CONTEXT),
    "vineyard": ("farmland", CONTEXT), "allotments": ("farmland", DETAIL),
    "greenhouse_horticulture": ("concrete", DETAIL), "garden": ("lawn", DETAIL),
    "flowerbed": ("garden", DETAIL), "grass": ("lawn", DETAIL),
    "construction": ("bare", CONTEXT), "brownfield": ("bare", CONTEXT), "landfill": ("bare", CONTEXT),
    "quarry": ("bare", CONTEXT), "greenfield": ("meadow", CONTEXT),
    "pitch": ("pitch", DETAIL), "track": ("pitch", DETAIL), "playground": ("gravel", DETAIL),
    "pedestrian": ("plaza", DETAIL), "plaza": ("plaza", DETAIL),
}
LAND = {
    "wood": ("forest", COVER), "forest": ("forest", COVER), "grassland": ("meadow", COVER),
    "scrub": ("scrub", COVER), "heath": ("scrub", COVER), "shrubbery": ("scrub", DETAIL),
    "grass": ("lawn", DETAIL), "beach": ("sand", SHORE), "sand": ("sand", SHORE),
    "bare_rock": ("rock", SHORE), "rock": ("rock", SHORE), "scree": ("rock", SHORE),
    "shingle": ("gravel", SHORE), "cliff": ("rock", SHORE), "islet": ("rock", COVER),
}
WATER_AREAS = {
    "swimming_pool": ("pool", WATER), "reflecting_pool": ("water", WATER), "lake": ("water", WATER),
    "pond": ("water", WATER), "basin": ("water", WATER), "reservoir": ("water", WATER), "water": ("water", WATER),
}
INFRASTRUCTURE = {
    "parking": ("parking", DETAIL), "parking_space": ("parking", DETAIL), "bus_station": ("parking", DETAIL),
    "charging_station": ("parking", DETAIL), "helipad": ("concrete", DETAIL), "apron": ("concrete", DETAIL),
    "municipal_airport": ("meadow", SITE), "breakwater": ("rock", SHORE), "substation": ("gravel", DETAIL),
    "storage_tank": ("concrete", DETAIL), "silo": ("concrete", DETAIL), "reservoir_covered": ("concrete", DETAIL),
    "pier": ("concrete", SHORE),                     # its land: a mole; over water it is a deck
    "city_wall": ("plaza", SITE), "fountain": ("water", WATER), "viewpoint": ("gravel", DETAIL),
}
# generalised land cover, the last resort (stage `cover` uses the same table)
FALLBACK = {"barren": "bare", "crop": "farmland", "forest": "forest", "grass": "meadow", "shrub": "scrub",
            "urban": "ground", "wetland": "meadow"}
# raw `surface` of areas and ways -> surface class
PARKING_SURFACE = {"unpaved": "gravel", "gravel": "gravel", "ground": "dirt", "dirt": "dirt", "grass": "lawn"}
AREA_SURFACE = {"concrete": "concrete", "concrete_plates": "concrete", "asphalt": "concrete"}
WAY_SURFACE = {"gravel": "gravel", "unpaved": "gravel", "dirt": "dirt", "paving_stones": "plaza", "paved": "concrete",
               "metal": "concrete"}
# class of a way -> width m, surface in a built-up place, surface elsewhere
WAYS = {
    "footway": (2.0, "plaza", "gravel"), "sidewalk": (2.0, "plaza", "plaza"), "path": (1.4, "gravel", "dirt"),
    "steps": (2.2, "concrete", "concrete"), "pedestrian": (4.5, "plaza", "plaza"),
    "cycleway": (2.4, "concrete", "concrete"), "track": (2.8, "gravel", "dirt"),
    "bridleway": (2.0, "dirt", "dirt"), "unknown": (1.4, "gravel", "dirt"),
}
# The names below are streets of the map; they set widths the map leaves out.
WAY_WIDTH = {"Paredão": 6.0, "Ciclovia do Paredão": 6.0, "Passadiço das Dunas da Cresmina": 1.8}

URBAN = 0.16                       # built share of the ground (P3's `built`) from which grass is mown and ways paved
DENSE = 0.42                       # from here the ground between houses is paved
APRON_KINDS = {"apartments": 2.5, "commercial": 4.0, "hotel": 4.0, "civic": 3.0, "church": 5.0, "station": 5.0,
               "townhouse": 1.5, "grandstand": 6.0, "kiosk": 2.0}
SITE_YARDS = {"industrial": 18.0, "retail": 0.0, "school": 9.0, "kindergarten": 5.0, "commercial": 8.0, "farmyard": 0.0}
SHORE_ROCK = 12.0                  # m: unmapped ground this near the sea is rock
MAX_TILT = 0.5                     # m between the lowest and the highest point of the rim of a pool or pond
PLANTING = 0.25                    # share of a car park up to which a mapped green inside it is a bed between the rows
UNDER_WATER = 6.0                  # m by which sand and rock run on below the waterline


class Sources:
    """Polygons with class, tier and origin; order of precedence = (tier, smaller area)."""

    def __init__(self):
        self.geom, self.cls, self.tier, self.what, self.punch = [], [], [], [], []

    def add(self, geoms, cls, tier, what, punch=True):
        geoms = geom.polygons(np.atleast_1d(np.asarray(geoms, dtype=object)))
        n = len(geoms)
        cls = [cls] * n if isinstance(cls, str) else list(cls)
        self.geom.extend(geoms)
        self.cls.extend(cls)
        self.tier.extend([tier] * n)
        self.what.extend([what] * n)
        self.punch.extend([punch] * n)

    def arrays(self):
        g = np.array(self.geom, dtype=object)
        return g, np.array(self.cls, object), np.array(self.tier), np.array(self.what, object), np.array(self.punch, bool)


def tags(row):
    return dict(row) if row else {}


def valid(g):
    g = np.atleast_1d(np.asarray(g, dtype=object)).copy()
    bad = ~shapely.is_valid(g)
    g[bad] = shapely.make_valid(g[bad])
    return g


def merged(geoms, grow=0.0):
    """Union of geometries, optionally buffered first, as an array of polygons."""
    if not len(geoms):
        return np.empty(0, object)
    g = shapely.buffer(np.asarray(geoms, dtype=object), grow, quad_segs=2) if grow else geoms
    return geom.polygons([shapely.union_all(g)])


def class_order():
    """surface name -> position in the painter's order of the data format (layer, id)."""
    s = sorted(classes.table()["surface"], key=lambda e: (e["layer"], e["id"]))
    return {e["name"]: k for k, e in enumerate(s)}


def density(masses):
    """Raster of the built share of the ground, Gaussian sigma 40 m, on the 5 m nodes."""
    import scipy.ndimage as ndi
    solid = raster.rasterize(masses["geom"][masses["kind"] != "canopy"])
    return ndi.gaussian_filter(solid.astype(np.float32), 8.0)


def value_at(field, geoms):
    p = shapely.point_on_surface(geoms) if len(geoms) else geoms
    return raster.nearest(field, shapely.get_x(p), shapely.get_y(p))


# ---- sources

def mapped_areas(ctx, src, built, coast):
    """The polygons of the map, each class by the tables above."""
    lu = geom.load_raw(ctx.raw("base_land_use"), ["class", "surface", "level", "source_tags"])
    g, polygon = valid(lu["geometry"]), shapely.get_dimensions(lu["geometry"]) == 2
    dense = np.zeros(len(g))
    dense[polygon] = value_at(built, g[polygon])
    sites, height = {}, np.load(ctx.dep("grade") / "height.npy")
    for i in np.flatnonzero(polygon):
        c, surface, t = lu["class"][i], lu["surface"][i], tags(lu["source_tags"][i])
        if c not in LAND_USE or (lu["level"][i] or 0) < 0:
            continue
        cls, tier = LAND_USE[c]
        if c == "grass" and dense[i] < URBAN * 0.6:
            cls = "meadow"                                           # verges and fields, not mown
        elif c == "park" and g[i].area > 60000 and dense[i] < URBAN * 0.6:
            cls = "meadow"
        elif c in ("pedestrian", "plaza"):
            cls = AREA_SURFACE.get(surface, cls)
        elif c == "pitch":
            cls = {"recreation_sand": "sand"}.get(surface, cls)
            if surface == "recreation_grass" and t.get("surface") != "artificial_turf":
                cls = "lawn"
            if "equestrian" in (t.get("sport") or "") or "paintball" in (t.get("sport") or ""):
                cls = "bare"
        elif c == "track" and (t.get("sport") or "equestrian") == "equestrian":
            cls = "bare"
        elif c == "stadium" and surface != "recreation_grass":
            cls = "concrete"
        if cls == "water" and rim_spread(height, g[i]) > MAX_TILT:
            continue
        src.add(g[i], cls, tier, c)
        sites.setdefault(c, []).append(g[i])
    for i in np.flatnonzero(~polygon):
        if lu["class"][i] == "track":
            sport = tags(lu["source_tags"][i]).get("sport")
            src.add(shapely.buffer(g[i], 1.5 if sport == "cycling" else 3.0, cap_style="flat"),
                    "dirt" if sport == "cycling" and lu["surface"][i] == "recreation_sand" else "pitch", DETAIL, "track line")

    ld = geom.load_raw(ctx.raw("base_land"), ["class"])
    g, dim = valid(ld["geometry"]), shapely.get_dimensions(ld["geometry"])
    for i in np.flatnonzero(dim == 2):
        c = ld["class"][i]
        if c not in LAND:
            continue
        cls, tier = LAND[c]
        if c == "sand":
            # large bare sand behind the beach is the dune field between Guincho and Cresmina
            w = raster.rasterize([g[i]])
            d = float(np.median(coast[w])) if w.any() else 0.0
            if 120 < d < 900 and g[i].area > 1500:
                cls = "dune"
        src.add(g[i], cls, tier, c)
    cliffs = g[(ld["class"] == "cliff") & (dim == 1)]
    src.add(merged(cliffs, 3.0), "rock", SHORE, "cliff line")

    wa = geom.load_raw(ctx.raw("base_water"), ["class", "level", "source_tags"])
    g, dim = valid(wa["geometry"]), shapely.get_dimensions(wa["geometry"])
    pools = []
    tilted = []
    for i in np.flatnonzero(dim == 2):
        c = wa["class"][i]
        if c in WATER_AREAS:
            if rim_spread(height, g[i]) > MAX_TILT:          # still water does not lie on a slope
                tilted.append(np.round(shapely.get_coordinates(g[i].centroid)[0]).astype(int).tolist())
            else:
                src.add(g[i], *WATER_AREAS[c], c)
            if c == "swimming_pool":
                pools.append(g[i])
    ctx.log(f"{len(tilted)} pools and ponds left out, their rim falls more than {MAX_TILT} m: {tilted}")
    open_air = np.array([(wa["level"][i] or 0) >= 0 and not tags(wa["source_tags"][i]).get("tunnel") for i in range(len(g))], bool)
    for names, width, cls in ((("river", "canal"), 3.0, "rock"), (("stream", "ditch", "drain"), 1.6, "gravel")):
        k = (dim == 1) & open_air & np.isin(wa["class"].astype(str), names)
        lines = shapely.simplify(g[k], 0.5)
        src.add(merged(shapely.buffer(lines, width / 2, quad_segs=1, cap_style="flat", join_style="mitre", mitre_limit=2)),
                cls, WAY, "watercourse", punch=False)

    inf = geom.load_raw(ctx.raw("base_infrastructure"), ["class", "surface", "level", "source_tags"])
    g, dim = valid(inf["geometry"]), shapely.get_dimensions(inf["geometry"])
    for i in np.flatnonzero(dim == 2):
        c, t = inf["class"][i], tags(inf["source_tags"][i])
        if c not in INFRASTRUCTURE or t.get("parking") in ("multi-storey", "underground") or (inf["level"][i] or 0) < 0:
            continue
        cls, tier = INFRASTRUCTURE[c]
        if c == "parking":
            cls = PARKING_SURFACE.get(inf["surface"][i], cls)
        if c == "breakwater" and (t.get("surface") == "sett" or t.get("material") == "concrete"):
            cls = "concrete"
        src.add(g[i], cls, tier, c)
    for c, width in (("runway", 30.0), ("taxiway", 9.0)):
        k = (dim == 1) & (inf["class"] == c)
        src.add(merged(shapely.buffer(g[k], width / 2, cap_style="flat")), "asphalt", DETAIL, c)
    return sites, pools


def town_area(built, share):
    """Union of the built-up places: a smooth contour of the density raster."""
    import contourpy
    g = raster.NODES
    pts, off = contourpy.contour_generator(g.xs(), g.zs(), built, fill_type="OuterOffset").filled(share, 10.0)
    polys = [shapely.Polygon(p[o[0]:o[1]], [p[a:b] for a, b in zip(o[1:-1], o[2:])]) for p, o in zip(pts, off)]
    return shapely.union_all(valid(shapely.simplify(valid(np.array(polys, object)), 3.0)))


def rim_spread(height, polygon):
    """Metres between the lowest and the highest ground along the outline."""
    c = shapely.get_coordinates(shapely.segmentize(shapely.boundary(polygon), 1.0))
    return float(np.ptp(raster.height_at(height, c[:, 0], c[:, 1])))


def yards(src, masses, sites, pools, streets, raster_built, edges, coastline):
    """Ground nobody mapped, told from the buildings that stand on it."""
    kind, g = masses["kind"], masses["geom"]
    area, built = masses["area"].astype(float), masses["built"].astype(float)
    homes = np.isin(kind.astype(str), ("house", "villa", "terrace", "townhouse", "farm")) & (area >= 50)
    # a plot round every house, also outside mapped residential areas; a small one inside mapped woods
    src.add(merged(shapely.simplify(g[homes], 0.8), 13.0), "garden", FILL, "plot")
    near = merged(shapely.simplify(g[homes], 0.8), 5.0)
    src.add(near, "garden", HOUSE, "yard")
    solid = area >= 30
    for site, reach in SITE_YARDS.items():
        if site in sites and reach:
            within = shapely.union_all(sites[site])
            shapely.prepare(within)
            k = solid & shapely.intersects(within, g)
            src.add(shapely.intersection(merged(shapely.simplify(g[k], 0.8), reach), within), "concrete", SITE + 2, f"{site} yard")
    for name, reach in sorted(APRON_KINDS.items()):
        k = (kind == name) & (area >= 40)
        src.add(merged(shapely.simplify(g[k], 0.3), reach), "plaza", APRON, "apron")
    # old streets: no gardens between the houses. Paving near the street, plain yards behind it
    old = (built >= DENSE) & (area >= 30) | (masses["district"] == "old") & (area >= 30) & (built >= 0.28)
    core = shapely.union_all(shapely.buffer(shapely.simplify(g[old], 0.5), 9.0, quad_segs=2)).buffer(-5.0, quad_segs=2)
    src.add(core, "concrete", APRON + 1, "town yard")
    paved = streets["geom"][np.isin(streets["cls"].astype(str), ("asphalt", "cobble", "pavement"))]
    shapely.prepare(core)
    paved = paved[shapely.intersects(core, paved)]
    src.add(shapely.intersection(merged(shapely.simplify(shapely.intersection(paved, core.buffer(20)), 0.3), 4.0), core),
            "plaza", APRON + 2, "town street edge")
    # an open space wider than 10 m in there is a square, not a yard
    houses = shapely.union_all(shapely.buffer(g[shapely.intersects(g, core)], 0.05, cap_style="flat", join_style="mitre"))
    open_ground = shapely.difference(core, houses).buffer(-5.0, quad_segs=2).buffer(5.5, quad_segs=2)
    src.add(shapely.intersection(open_ground, core), "plaza", APRON + 2, "square")
    # unmapped ground in a built-up place: paved beside main roads, else garden
    town = town_area(raster_built, 0.05)
    src.add(town, "garden", TOWN, "town")
    main = edges["geom"][np.isin(edges["cls"].astype(str), ("primary", "secondary", "tertiary")) & (edges["level"] == 0)]
    shapely.prepare(town)
    main = main[shapely.intersects(town, main)]
    src.add(shapely.intersection(merged(shapely.simplify(main, 0.3), 11.0), town), "plaza", TOWN + 1, "verge")
    # the seafront of the town centre is paved, not gardens
    front = shapely.union_all(shapely.buffer(shapely.simplify(coastline, 0.5), 80.0, quad_segs=2))
    src.add(shapely.intersection(front, shapely.buffer(town_area(raster_built, 0.25), 40.0, quad_segs=2)), "plaza", FILL + 3, "seafront")
    # grass inside and around the racing circuit
    lap = edges["geom"][edges["cls"] == "circuit"]
    if len(lap):
        rings = shapely.get_parts(shapely.polygonize(lap))
        src.add(shapely.union_all(np.concatenate([rings, shapely.buffer(lap, 40.0, quad_segs=3)])), "meadow", TOWN + 2, "circuit")
    # terraces round the pools
    src.add(merged(shapely.simplify(np.array(pools, object), 0.2), 1.6), "plaza", APRON + 3, "pool terrace")


def shore(src, land, coastline):
    """Unmapped ground at the water's edge is rock."""
    strip = shapely.intersection(shapely.union_all(shapely.buffer(shapely.simplify(coastline, 0.5), SHORE_ROCK, quad_segs=2)), land)
    src.add(strip, "rock", FILL + 5, "shore")


def ways(ctx, src, built, masses, beach):
    """Footways, paths, steps, pedestrian streets, tracks and cycleways with their widths."""
    w = table.load(ctx.dep("roads") / "ways.parquet")
    keep = (w["deck"] < 0) & ~w["tunnel"].astype(bool) & ~w["underpass"].astype(bool) & (w["level"] == 0) & (w["sub"] != "crosswalk")
    keep &= shapely.length(w["geom"]) > 1.0
    idx = np.flatnonzero(keep)
    g = shapely.simplify(w["geom"][idx], 0.2)
    mid = shapely.line_interpolate_point(g, 0.5, normalized=True)
    dense = raster.nearest(built, shapely.get_x(mid), shapely.get_y(mid))
    # a pedestrian street reaches from house to house
    solid = shapely.STRtree(masses["geom"][(masses["area"] >= 20) & (masses["kind"] != "canopy")])
    near = solid.query_nearest(g, max_distance=6.0, return_distance=True, all_matches=False)
    clear = np.full(len(g), np.inf)
    clear[near[0][0]] = near[1]
    out = {}
    for k, i in enumerate(idx):
        c = "sidewalk" if w["sub"][i] == "sidewalk" else w["cls"][i]
        width, town, country = WAYS[c]
        width = WAY_WIDTH.get(w["name"][i], width)
        if c == "pedestrian" and np.isfinite(clear[k]):
            width = max(3.0, min(7.0, 2 * clear[k] + 1.5))
        cls = WAY_SURFACE.get(w["surface"][i]) or (town if dense[k] >= URBAN else country)
        if c == "cycleway" and cls == "plaza":
            cls = "concrete"
        if (w["name"][i] or "").startswith("Passadiço"):
            cls = "concrete"                                         # boardwalk
        elif w["name"][i] in WAY_WIDTH:
            cls = "concrete"
        out.setdefault(cls, []).append(shapely.buffer(g[k], width / 2, quad_segs=1, cap_style="square", join_style="round"))
    length = float(shapely.length(w["geom"][idx]).sum())
    for cls in sorted(out):
        a = merged(np.array(out[cls], object))
        if cls in ("dirt", "gravel"):
            a = shapely.difference(a, beach)                         # no trodden path across a beach
        src.add(a, cls, WAY, "way", punch=False)
    return length, len(idx)


def car_parks(ctx, src):
    """The ground of a mapped car park is parking surface: it goes before every other mapped area but the
    small ones inside it (beds, a kiosk's terrace), which `parking` keeps free of bays."""
    g, cls, tier, what, _ = src.arrays()
    lots = np.flatnonzero(what == "parking")
    for k in lots:
        src.tier[k] = DETAIL + 1
    rest = np.flatnonzero((tier == DETAIL) & ~np.isin(what.astype(str), ("parking", "parking_space", "bus_station", "charging_station")))
    a, b = shapely.STRtree(g[lots]).query(g[rest], predicate="intersects")
    share = shapely.area(shapely.intersection(g[rest[a]], g[lots[b]])) / shapely.area(g[rest[a]])
    small = shapely.area(g[rest[a]]) < PLANTING * shapely.area(g[lots[b]])
    beds = np.unique(rest[a[(share > 0.9) & small]])
    for k in beds:
        src.tier[k] = DETAIL + 2
    table.save(ctx.out / "beds.parquet", {"cls": cls[beds].tolist(), "geom": g[beds]})
    ctx.log(f"{len(lots)} car parks, {len(beds)} mapped beds inside them")


def islands(ctx, src, built):
    """Centres of roundabouts, medians and splitter islands."""
    t = table.load(ctx.dep("streets") / "islands.parquet")
    g, area = t["geom"], t["area"].astype(float)
    broad = 2 * area / shapely.length(g)
    dense = value_at(built, g)
    # the ground between the aisles of a mapped car park is its rows of bays, not a lawn
    lots, cls, _, what, _ = src.arrays()
    lots, lot_cls = lots[what == "parking"], cls[what == "parking"]
    a, b = shapely.STRtree(lots).query(g, predicate="intersects")
    inside = {}
    for i, j in sorted(zip(a.tolist(), b.tolist())):
        inside.setdefault(i, []).append(j)
    for k in range(len(g)):
        rest = g[k]
        if t["kind"][k] == "roundabout":
            cls = "lawn" if area[k] > 40 else "plaza"
        elif broad[k] < 1.6:
            cls = "concrete"
        else:
            cls = "meadow" if dense[k] < URBAN / 4 else "lawn" if broad[k] > 2.4 else "plaza"
            for j in inside.get(k, ()):
                src.add(shapely.intersection(rest, lots[j]), lot_cls[j], ISLAND, "rows of a car park")
                rest = shapely.difference(rest, lots[j])
        src.add(rest, cls, ISLAND, t["kind"][k])


# ---- resolving

def resolve(ctx, src):
    """One set of polygons per class such that painting them in the format's fixed order gives
    the class of the best source everywhere: a polygon is cut by every better source that
    would be painted before it."""
    g, cls, tier, what, punch = src.arrays()
    g = shapely.simplify(g, np.where(np.isin(cls.astype(str), ("pool", "plaza", "parking", "pitch", "concrete", "water")), 0.12, 0.3))
    g = shapely.set_precision(valid(g), GRID)
    ok = ~shapely.is_empty(g) & (shapely.area(g) > 0.5)
    g, cls, tier, what, punch = g[ok], cls[ok], tier[ok], what[ok], punch[ok]
    order = class_order()
    paint = np.array([order[c] for c in cls])
    rank = np.empty(len(g), int)
    rank[np.lexsort((shapely.area(g).round(3), -tier))] = np.arange(len(g))[::-1]          # higher = better
    # islands and water polygons that touch many: query all pairs at once
    tree = shapely.STRtree(g)
    a, b = tree.query(g, predicate="intersects")
    m = (rank[b] > rank[a]) & (paint[b] < paint[a]) & punch[b]
    a, b = a[m], b[m]
    s = np.argsort(a, kind="stable")
    a, b = a[s], b[s]
    out = g.copy()
    first, start = np.unique(a, return_index=True)
    stop = np.append(start[1:], len(a))
    for p, i, j in zip(first, start, stop):
        out[p] = shapely.difference(g[p], shapely.union_all(g[b[i:j]], grid_size=GRID), grid_size=GRID)
    ctx.log(f"{len(g)} source polygons, {len(first)} cut by better ones")
    result = {}
    for c in sorted(set(cls), key=order.get):
        parts = geom.polygons([shapely.union_all(out[cls == c], grid_size=GRID)])
        result[c] = tidy(parts, 3.0 if c not in ("pool", "water", "plaza") else 1.0)
    return result, (g, cls, rank, what, punch)


def leftovers(ctx, result, streets, track, land):
    """Ground that no source covers takes the class of the generalised land cover (smallest polygon)."""
    lc = geom.load_raw(ctx.raw("base_land_cover"), ["subtype"])
    box = world.rect(10)
    taken = shapely.union_all(np.concatenate([*result.values(), streets["geom"], track["geom"]]), grid_size=GRID)
    rest = geom.polygons([shapely.difference(shapely.intersection(land, box), taken, grid_size=GRID)])
    rest = shapely.multipolygons(geom.polygons([shapely.union_all(tidy(rest, 2.0))]))
    g = [shapely.multipolygons(geom.polygons([v])) for v in shapely.intersection(valid(lc["geometry"]), box)]
    for i in np.argsort(shapely.area(lc["geometry"]), kind="stable"):
        cls = FALLBACK.get(lc["subtype"][i])
        if cls is None or rest.is_empty or not shapely.intersects(g[i], rest):
            continue
        part = tidy(geom.polygons([shapely.intersection(rest, g[i], grid_size=GRID)]), 2.0)
        rest = shapely.multipolygons(geom.polygons([shapely.difference(rest, g[i], grid_size=GRID)]))
        result[cls] = np.concatenate([result.get(cls, np.empty(0, object)), part])
    result["ground"] = np.concatenate([result["ground"], tidy(geom.polygons([rest]), 2.0)])
    for cls in sorted(set(FALLBACK.values()) & set(result)):
        result[cls] = tidy(geom.polygons([shapely.union_all(result[cls], grid_size=GRID)]), 1.0)


def tidy(parts, least):
    """Without slivers and pinholes, and with vertices only where the outline bends."""
    area, length = shapely.area(parts), shapely.length(parts)
    parts = parts[(area >= least) & (2 * area / np.maximum(length, 1e-9) > 0.12)]
    out = []
    for p in parts:
        holes = [h for h in p.interiors if shapely.Polygon(h).area >= 1.0]
        out.append(shapely.Polygon(p.exterior, holes) if len(holes) < len(p.interiors) else p)
    if not out:
        return np.empty(0, object)
    s = shapely.simplify(np.array(out, dtype=object), 0.1)
    return geom.polygons(shapely.set_precision(valid(s), GRID))


def underwater(result, land):
    """Clip everything to the land; beaches, rocks and quays run on a little below the waterline, so
    that the staircase of the cover raster along the coast stays hidden."""
    shapely.prepare(land)
    wet = shapely.difference(land.buffer(UNDER_WATER, quad_segs=2), land)
    paved = shapely.union_all(np.concatenate([result[c] for c in ("concrete", "plaza") if c in result]), grid_size=GRID)
    out = {}
    for c, g in result.items():
        inside = shapely.contains_properly(land, g)
        rim = g[~inside]
        parts = [g[inside]]
        if len(rim):
            dry = geom.polygons(shapely.intersection(rim, land, grid_size=GRID))
            parts.append(dry)
            if c in ("sand", "rock", "concrete", "plaza"):
                seen = dry if c in ("concrete", "plaza") else shapely.difference(dry, paved, grid_size=GRID)   # no rock along quays
                seen = seen[shapely.area(seen) > 1]
                parts.append(geom.polygons(shapely.intersection(shapely.buffer(seen, UNDER_WATER, quad_segs=2), wet, grid_size=GRID)))
        out[c] = np.concatenate(parts)
    return {c: tidy(geom.polygons([shapely.union_all(g, grid_size=GRID)]), 1.0) for c, g in out.items() if len(g)}


def run(ctx):
    roads, tb = ctx.dep("roads"), ctx.dep("terrain_base")
    masses = table.load(ctx.dep("buildings") / "masses.parquet")
    streets = table.load(ctx.dep("streets") / "areas.parquet")
    coast = np.load(tb / "coast_dist.npy")
    land = shapely.union_all(shapely.make_valid(table.load(tb / "land.parquet")["geometry"]))
    line = table.load(tb / "coastline.parquet")["geometry"]
    built = density(masses)
    src = Sources()
    with ctx.timer("mapped areas"):
        sites, pools = mapped_areas(ctx, src, built, coast)
    with ctx.timer("yards and shore"):
        yards(src, masses, sites, pools, streets, built, table.load(roads / "edges.parquet"), line)
        shore(src, land, line)
    with ctx.timer("ways and islands"):
        beach = shapely.union_all([g for g, c, w in zip(src.geom, src.cls, src.what) if w == "beach"])
        way_length, way_count = ways(ctx, src, built, masses, beach)
        car_parks(ctx, src)
        islands(ctx, src, built)
    unpaved = streets["geom"][np.isin(streets["cls"].astype(str), ("dirt", "gravel"))]
    src.add(unpaved, "dirt", STREET, "street")                       # only cuts; written by `streets`
    track = records.read(ctx.dep("rail"), "surf")                    # no verge or square paves the ballast; ways cross it
    src.add(track["geom"][track["cls"] == "ballast"], "ballast", SHORE - 5, "rail")
    src.add(track["geom"][track["cls"] == "concrete"], "concrete", SHORE - 5, "platform")
    rect = world.rect(20)
    box = shapely.box(*shapely.bounds(rect))
    src.geom = [shapely.intersection(g, box) if not shapely.contains_properly(box, g) else g for g in src.geom]
    with ctx.timer("precedence"):
        result, sources = resolve(ctx, src)
    with ctx.timer("waterline"):
        result = underwater(result, land)
    result.pop("ballast", None)                                      # written by `rail`
    with ctx.timer("leftovers"):
        leftovers(ctx, result, streets, track, land)
    # the unpaved streets themselves belong to `streets`
    if "dirt" in result:
        own = shapely.difference(result["dirt"], shapely.union_all(unpaved), grid_size=GRID)
        result["dirt"] = tidy(geom.polygons(own), 1.0)

    names = [c for c, g in result.items() for _ in range(len(g))]
    polys = np.concatenate(list(result.values()))
    check(bool(shapely.is_valid(polys).all()), "invalid surface polygon")
    check("sea" not in names and "pavement" not in names, "class sea or pavement is not for this stage")
    table.save(ctx.out / "areas.parquet", {"cls": names, "area": shapely.area(polys), "geom": polys})
    records.write(ctx, "surf", {"geom": polys, "cls": names, "exact": np.ones(len(polys), bool)})
    with ctx.timer("class raster and statistics"):
        stats = measure(ctx, result, streets, land, sources)
    stats["ways"] = {"pieces": way_count, "km": round(way_length / 1000, 1)}
    stats["vertices"] = {c: int(shapely.get_num_coordinates(g).sum()) for c, g in result.items()}
    stats["sources"] = {str(w): int((sources[3] == w).sum()) for w in sorted(set(sources[3]))}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, sort_keys=True), encoding="utf-8")
    ctx.log(f"{len(polys)} polygons, {sum(stats['vertices'].values())} vertices; "
            f"{stats['uncovered_share'] * 100:.1f} % of the land has no polygon and shows the cover raster")


def measure(ctx, result, streets, land, sources):
    """classes.npy: surface class of every 2.5 m cell, 255 = no polygon; and the area figures."""
    w, h = int((world.X_MAX - world.X_MIN) / FINE), int((world.Z_MAX - world.Z_MIN) / FINE)
    grid = raster.Grid.cells(world.X_MIN, world.Z_MIN, FINE, w, h)
    order = class_order()
    layers = {c: list(g) for c, g in result.items()}
    for c, g in zip(streets["cls"], streets["geom"]):
        layers.setdefault(c, []).append(g)
    track = records.read(ctx.dep("rail"), "surf")
    for c, g in zip(track["cls"], track["geom"]):
        layers.setdefault(c, []).append(g)
    out = np.full(grid.shape, 255, np.uint8)
    for c in sorted(layers, key=order.get):
        raster.paint(out, layers[c], [classes.id("surface", c)] * len(layers[c]), grid)
    np.save(ctx.out / "classes.npy", out)
    dry = raster.rasterize([land], grid)
    np.save(ctx.out / "land.npy", dry)
    wanted = np.full(grid.shape, 255, np.uint8)                      # what the best source says
    g, cls, rank, what, punch = sources
    k = np.argsort(rank)
    k = k[punch[k]]
    raster.paint(wanted, g[k], [classes.id("surface", c) for c in cls[k]], grid)
    mine = np.full(grid.shape, 255, np.uint8)
    for c in sorted(result, key=order.get):
        raster.paint(mine, list(result[c]), [classes.id("surface", c)] * len(result[c]), grid)
    line = raster.rasterize(np.concatenate([g[~punch], g[(what == "street") | (what == "rail")]]), grid)
    wrong = dry & ~line & (wanted != 255) & (wanted != mine)
    natural = [g for c, g in result.items() if classes.entry("surface", c)["layer"] == 0]
    total = sum(float(shapely.area(g).sum()) for g in natural)
    united = shapely.area(shapely.union_all(np.concatenate(natural), grid_size=GRID))
    cell = FINE ** 2
    return {"area_by_class": {c: round(float(shapely.area(g).sum())) for c, g in result.items()},
            "visible_by_class": {classes.name("surface", k): round(float((out[dry] == k).sum() * cell)) for k in np.unique(out[dry]) if k != 255},
            "land_area": round(float(dry.sum() * cell)),
            "uncovered_area": round(float((out[dry] == 255).sum() * cell)),
            "uncovered_share": float((out[dry] == 255).mean()),
            "wrong_class_area": round(float(wrong.sum() * cell)),
            "hidden_overlap_layer0": round(float(total - united), 1)}

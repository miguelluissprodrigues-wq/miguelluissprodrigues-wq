"""The content of places.json: zones, landmarks, facilities, anchors, and the invented venues. Outputs: places.md."""
import collections
import json
import math
import re

import numpy as np
import scipy.ndimage as ndi
import scipy.sparse as sparse
import shapely
from scipy.sparse import csgraph

from common import classes, geom, raster, records, table, world
from common.raster import Grid
from common.stage import StageError, check

NAME = "places"
DEPS = ["fetch", "roads", "streets", "grade", "buildings", "graph_roads", "graph_paths", "surfaces", "terrain_base"]
OPTIONAL = []
OVERRIDES = ["landmarks.json", "anchors.json", "autodromo.json", "names.json"]

CLEAR = 2.35             # m of clear ground round spawn, respawn and meet anchors (2 m is asked for, 0.1 m rounding)
WALK = 130.0
FROM_BUILDINGS = 15.0    # DESIGN 5.7, venues
TO_ROAD = 30.0
APRON = 2.0
VACANT = ("ground", "meadow", "scrub", "dirt", "pavement", "plaza", "concrete", "parking", "bare")
STAND = VACANT + ("lawn", "sand", "rock", "gravel", "cobble", "dune")       # where somebody may stand or park
DRY_SIGHT = 60.0         # m: a quay is this close to the sea
FAST = ("motorway", "motorwayLink", "circuit")
PARISH = re.compile(r"^(Cascais e Estoril|Alcabideche|São Domingos de Rana|Carcavelos e Parede|Colares|Rio de Mouro|Sintra \()")
OLD_CORE = re.compile(r"^(Núcleo|Centro) Urbano Histórico d(e|a|o|as|os) ")

# what stands at each venue: kind, floors, eave height, roof, palette, style
VENUES = {
    "venue.nortada": ("kiosk", 1, 2.8, "pyramid", "azulejo", "plain"),
    "venue.mare_store": ("house", 2, 5.0, "gable", "white", "traditional"),
    "venue.bia_yard": ("industrial", 1, 5.5, "gable", "metal", "industrial"),
    "venue.quintela": ("villa", 2, 6.4, "flat", "white", "modern"),
    "venue.site_cabin": ("kiosk", 1, 2.7, "flat", "metal", "plain"),
    "venue.spray_west": ("canopy", 0, 3.2, "gable", "metal", "blank"),
    "venue.spray_east": ("canopy", 0, 3.2, "gable", "metal", "blank"),
    "venue.garage_monte": ("house", 1, 3.2, "parapet", "white", "plain"),
    "venue.boat_shed": ("industrial", 1, 5.2, "gable", "skyBlue", "industrial"),
}
FENCES = {"venue.bia_yard": ("fence", 2.0, 6.0), "venue.site_cabin": ("fence", 2.0, 5.0), "venue.quintela": ("wall", 2.6, 5.0)}  # type, height, gate


def run(ctx):
    town, stats = Town(ctx), {}
    zones(ctx, stats)
    landmarks(ctx, stats)
    with ctx.timer("anchors"):
        anchors(ctx, town, stats)
    with ctx.timer("facilities"):
        facilities(ctx, town, stats)
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    ctx.log(json.dumps({k: v for k, v in stats.items() if k != "anchors"}, ensure_ascii=False, sort_keys=True))


def compass(v):
    """Bearing in degrees of a direction (dx, dz)."""
    return math.degrees(math.atan2(v[0], -v[1])) % 360


def override(ctx, name):
    return json.loads((ctx.overrides / name).read_text(encoding="utf-8"))


def local(rec):
    return np.array([float(v) for v in world.to_local(rec["lon"], rec["lat"])])


# ---- zones

def zones(ctx, stats):
    kinds = {"county": "county", "locality": "locality", "macrohood": "district", "neighborhood": "neighbourhood", "microhood": "quarter"}
    d = geom.load_raw(ctx.raw("divisions_division"), ["subtype", "names"], margin=800, subtypes=kinds)
    a = geom.load_raw(ctx.raw("divisions_division_area"), ["subtype", "names", "division_id", "class"], subtypes=kinds)
    label = {i: g for i, g in zip(d["id"], d["geometry"])}
    rows, parishes, done = [], [], set()
    for i in np.argsort(a["id"].astype(str), kind="stable"):
        if a["class"][i] != "land":
            continue
        name, kind, g = a["names"][i]["primary"], kinds[a["subtype"][i]], a["geometry"][i]
        done.add(a["division_id"][i])
        if PARISH.match(name):                              # covers whole towns and countryside: only where nothing else has a name
            kind, name = "county", name.split(" (")[0]
            parishes.append(name)
        elif OLD_CORE.match(name):
            continue                                        # the old middle of a place that has the short name already
        p = label.get(a["division_id"][i])
        if p is None or not g.contains(p):
            p = shapely.intersection(g, world.rect(0)).representative_point()
        rows.append((OLD_CORE.sub("", name), kind, p.x, p.y, shapely.make_valid(g)))
    poly = {r[0]: r[4] for r in rows if r[1] != "county"}
    points = {}
    for i in np.argsort(d["id"].astype(str), kind="stable"):
        name, kind, p = d["names"][i]["primary"], kinds[d["subtype"][i]], d["geometry"][i]
        if d["id"][i] in done or kind == "county" or PARISH.match(name) and " e " in name or OLD_CORE.match(name) and \
                any(q["primary"] == OLD_CORE.sub("", name) for q in d["names"]):
            continue
        name = OLD_CORE.sub("", name)
        if name in poly and poly[name].distance(p) < 300:
            continue
        if any(n == name and math.hypot(x - p.x, z - p.y) < 700 for n, x, z in points):
            continue                                        # the same place twice
        points[name, p.x, p.y] = kind
    rows += [(n, k, x, z, None) for (n, x, z), k in points.items()]
    fix = json.loads((ctx.overrides / "names.json").read_text(encoding="utf-8"))["zones"]
    unused = sorted(set(fix) - {r[0] for r in rows})
    check(not unused, f"names.json: no zone is called {unused}")
    rows = [(fix.get(r[0], r[0]), *r[1:]) for r in rows if fix.get(r[0], r[0])]
    rows.sort(key=lambda r: (r[1], r[0], r[2], r[3]))
    records.write(ctx, "zones", {"name": [r[0] for r in rows], "kind": [r[1] for r in rows], "x": [r[2] for r in rows],
                                 "z": [r[3] for r in rows], "geom": np.array([r[4] for r in rows] + [None], object)[:-1]})
    stats["zones"] = {"polygons": sum(r[4] is not None for r in rows), "points": len(points), "parishes as fallback": sorted(parishes)}
    check(any(r[1] == "county" for r in rows), "no county polygon")


# ---- landmarks

def landmarks(ctx, stats):
    """The curated list; every entry is checked against the map feature it was taken from."""
    generic = {e["name"]: e["generic"] for e in classes.table()["landmarkKind"]}
    raw, rows, bad = {}, [], []
    fp = table.load(ctx.dep("buildings") / "footprints.parquet")
    prints = {k: i for i, k in enumerate(fp["key"])}
    for r in override(ctx, "landmarks.json")["landmarks"]:
        p, src = local(r), r["source"]
        if src["layer"] not in raw:
            t = geom.load_raw(ctx.raw(src["layer"]))
            raw[src["layer"]] = dict(zip(t["id"], t["geometry"]))
        g = raw[src["layer"]].get(src["id"])
        if g is None or g.distance(shapely.Point(p)) > max(60, r["radius"] / 2):
            bad.append(f"{r['id']}: its map feature {src['id']} is " + ("gone" if g is None else "elsewhere"))
        if bool(r["name"]) == generic[r["kind"]]:
            bad.append(f"{r['id']}: kind {r['kind']} " + ("carries no name" if r["name"] else "needs a name"))
        for b in r.get("buildings", []):
            if f"buildings:{b}" not in prints:
                bad.append(f"{r['id']}: footprint {b} is not in the building data")
        rows.append((r["id"], r["kind"], r["name"], p[0], p[1], float(r["radius"])))
    check(not bad, "landmarks.json: " + "; ".join(bad[:8]))
    records.write(ctx, "landmarks", dict(zip(("id", "kind", "name", "x", "z", "radius"), map(list, zip(*rows)))))
    stats["landmarks"] = dict(sorted(collections.Counter(r[1] for r in rows).items()), total=len(rows))


# ---- the ground

class Town:
    """Everything the search for vacant public ground looks at."""

    def __init__(self, ctx):
        self.layer = {e["name"]: (e["layer"], e["id"]) for e in classes.table()["surface"]}
        s, c = table.load(ctx.dep("surfaces") / "areas.parquet"), table.load(ctx.dep("streets") / "areas.parquet")
        self.cls = np.concatenate([s["cls"], c["cls"]])
        self.area = np.concatenate([s["geom"], c["geom"]])
        self.is_street = np.concatenate([np.zeros(len(s["cls"]), bool), np.ones(len(c["cls"]), bool)])
        self.area_tree = shapely.STRtree(self.area)
        fp = table.load(ctx.dep("buildings") / "footprints.parquet")
        self.prints, self.kind = fp["geom"], fp["kind"]
        self.walls = shapely.STRtree(self.prints)
        self.solid = fp["kind"] != "canopy"
        self.sea = np.load(ctx.dep("terrain_base") / "sea.npy")
        self.coast = np.load(ctx.dep("terrain_base") / "coast_dist.npy")
        self.height = np.load(ctx.dep("grade") / "height.npy")
        self.e = e = table.load(ctx.dep("roads") / "edges.parquet")
        self.half = table.load(ctx.dep("streets") / "edges.parquet")["half"]
        self.open = np.array([c != "circuit" and "private" not in f.split() for c, f in zip(e["cls"], e["flags"])])
        # only streets that lead there and back: the largest strongly connected part of the network
        two = self.open & (e["lanes_b"] > 0)
        a, b = np.concatenate([e["ai"][self.open], e["bi"][two]]), np.concatenate([e["bi"][self.open], e["ai"][two]])
        n = int(max(e["ai"].max(), e["bi"].max())) + 1
        _, part = csgraph.connected_components(sparse.coo_matrix((np.ones(len(a)), (a, b)), shape=(n, n)), directed=True, connection="strong")
        self.open &= (part[e["ai"]] == part[e["bi"]]) & (part[e["ai"]] == np.bincount(part).argmax())
        self.open &= np.array([c not in FAST for c in e["cls"]]) & (e["deck"] < 0)
        self.open_index = np.flatnonzero(self.open)
        self.roads = shapely.STRtree(e["geom"][self.open])
        self.all_roads = shapely.STRtree(shapely.buffer(e["geom"], self.half + 0.3, quad_segs=2, cap_style="flat"))
        self.streets = shapely.STRtree(e["geom"][np.array([c not in ("service", "driveway", "parkingAisle", "alley") for c in e["cls"]])])
        i = table.load(ctx.dep("streets") / "islands.parquet")
        self.islands = {k: shapely.STRtree(i["geom"][i["kind"] == k]) for k in ("roundabout", "median")}
        p = table.load(ctx.dep("graph_paths") / "edges.parquet")
        self.paths, self.path_kind = shapely.STRtree(p["geom"]), p["kind"]
        self.decks = table.load(ctx.dep("grade") / "decks.parquet")
        rail = table.load(ctx.dep("grade") / "rail.parquet")
        self.rail = shapely.STRtree(rail["geom"])
        self.infra = geom.load_raw(ctx.raw("base_infrastructure"), ["subtype", "class", "source_tags", "names"])
        t = geom.load_raw(ctx.raw("base_land"), ["class"], classes=["tree", "tree_row", "beach"])
        c, g = self.infra["class"], self.infra["geometry"]
        walls = np.isin(c, ["fence", "wall", "retaining_wall", "hedge", "guard_rail", "city_wall", "barrier"])
        self.barriers = shapely.STRtree(np.array([v.boundary if v.geom_type.endswith("Polygon") else v for v in g[walls]], object))
        posts = np.isin(c, ["street_lamp", "power_pole", "power_tower", "bench", "recycling", "waste_basket", "waste_disposal", "bollard",
                            "block", "fire_hydrant", "information", "artwork", "vending_machine", "drinking_water", "fountain", "toilets",
                            "bicycle_parking", "bicycle_rental", "charging_station", "bus_stop", "traffic_signals", "post_box", "lift_gate",
                            "gate", "stop", "give_way", "monument", "atm", "picnic_table"])
        self.posts = shapely.STRtree(np.concatenate([g[posts], t["geometry"][t["class"] != "beach"]]))
        self.beach = geom.polygons(shapely.make_valid(t["geometry"][t["class"] == "beach"]))
        use = geom.load_raw(ctx.raw("base_land_use"), ["class", "names"])
        self.use = {k: use["geometry"][np.isin(use["class"], v)] for k, v in
                    {"square": ["plaza", "pedestrian"], "garden": ["park", "village_green"], "school": ["school", "college", "university"]}.items()}
        named = np.array([c == "garden" and bool(n) for c, n in zip(use["class"], use["names"])])   # a garden with a name is public
        self.use["garden"] = np.concatenate([self.use["garden"], use["geometry"][named]])
        self.placed = []                                    # plots of the venues: nothing else may stand there

    def ground(self, x, z, r, step=1.0):
        """Surface class ids on a grid of `step` around (x, z), painted in the order of the game. −1 = no polygon."""
        n = int(r / step) * 2 + 1
        g = Grid(round(x - r), round(z - r), step, n, n)
        k = self.area_tree.query(shapely.box(g.x0, g.z0, g.x0 + 2 * r, g.z0 + 2 * r))
        k = sorted(k, key=lambda i: (*self.layer[self.cls[i]], i))
        out = np.full(g.shape, self.layer["ground"][1], np.int16)
        raster.paint(out, self.area[k], [self.layer[self.cls[i]][1] for i in k], g)
        xx, zz = np.meshgrid(g.xs(), g.zs())
        out[raster.nearest(self.sea, xx, zz)] = self.layer["sea"][1]
        return g, out

    def mask(self, ground, names):
        return np.isin(ground, [self.layer[n][1] for n in names])

    def way_out(self, p, reach=45.0):
        """Nearest open street that a car reaches in a straight line, as (edge, point), or None."""
        q = shapely.Point(p)
        for k in sorted(self.roads.query(q, predicate="dwithin", distance=reach), key=lambda k: (round(self.roads.geometries[k].distance(q), 3), k)):
            line = self.roads.geometries[k]
            t = np.asarray(line.interpolate(line.project(q)).coords[0])
            if self.unblocked(p, t):
                return int(self.open_index[k]), t
        return None

    def footway_out(self, p):
        """Viewpoints and beaches a car does not reach: a footway close by and a street within WALK metres."""
        q = shapely.Point(p)
        near = self.roads.query_nearest(q, max_distance=WALK, all_matches=False)
        for k in self.paths.query(q, predicate="dwithin", distance=40):
            line = self.paths.geometries[k]
            if len(near) and self.unblocked(p, np.asarray(line.interpolate(line.project(q)).coords[0])):
                line = self.roads.geometries[near[0]]
                return int(self.open_index[near[0]]), np.asarray(line.interpolate(line.project(q)).coords[0])
        return None

    def unblocked(self, a, b):
        g = shapely.LineString([a, b])
        hit = self.walls.query(g, predicate="intersects")
        if self.solid[hit].any() or len(self.barriers.query(g, predicate="intersects")) or len(self.rail.query(g, predicate="intersects")):
            return False
        n = max(2, int(g.length / 2))
        c = shapely.get_coordinates(shapely.line_interpolate_point(g, np.linspace(0, 1, n), normalized=True))
        return not raster.nearest(self.sea, c[:, 0], c[:, 1]).any()

    def clearance(self, p):
        """Distance to the nearest wall, trunk, post or barrier, up to 12 m."""
        q, best = shapely.Point(p), 12.0
        for tree, only in ((self.walls, self.solid), (self.barriers, None), (self.posts, None)):
            for k in tree.query(q, predicate="dwithin", distance=best):
                if only is None or only[k]:
                    best = min(best, tree.geometries[k].distance(q))
        for plot in self.placed:
            best = min(best, plot.distance(q))
        return best


# ---- anchors

def features(ctx, town, kind, p, r):
    """Public features of a meeting-point type near p, as one geometry; None = no feature needed."""
    area, near = shapely.Point(p).buffer(r), []
    inf = town.infra
    if kind == "carpark":
        for g, c, t in zip(inf["geometry"], inf["class"], inf["source_tags"]):
            t = dict(t or [])
            if c == "parking" and g.geom_type.endswith("Polygon") and g.area > 150 and g.intersects(area) and t.get("access") not in ("private", "customers", "no") \
                    and t.get("parking") not in ("underground", "multi-storey", "street_side", "lane"):
                near.append(shapely.make_valid(g).buffer(-1.5))
    elif kind == "square":
        near = [shapely.make_valid(g) for g in town.use["square"] if g.intersects(area) and 2 * g.area / g.length > 5]
        if not near:                                        # paved ground that is no path
            near = [g.buffer(-2.5).buffer(2.4) for k in town.area_tree.query(area) for g in [town.area[k]]
                    if town.cls[k] == "plaza" and g.area > 80]
    elif kind == "viewpoint":
        near = [g.centroid.buffer(18) for g, c in zip(inf["geometry"], inf["class"]) if c == "viewpoint" and g.intersects(area)]
    elif kind == "beach":
        near = [g.buffer(-2) for g in town.beach if g.intersects(area)]
    elif kind == "garden":
        near = [shapely.make_valid(g) for g in town.use["garden"] if g.intersects(area)]
    elif kind == "forecourt":
        near = [town.prints[k].buffer(40) for k in town.walls.query(area, predicate="intersects") if town.kind[k] == "station"]
    elif kind == "layby":                                   # the verge of a street, beside the carriageway
        for k in town.roads.query(area, predicate="intersects"):
            i = town.open_index[k]
            if town.e["cls"][i] in ("primary", "secondary", "tertiary") and not town.e["covered"][i]:
                h = town.half[i]
                near.append(shapely.difference(town.e["geom"][i].buffer(h + 5.0, cap_style="flat"), town.e["geom"][i].buffer(h + 2.4)))
    elif kind in ("quay", "pavement"):
        return area
    else:
        check(False, f"unknown type of public ground {kind!r}")
    near = [g for g in near if not g.is_empty]
    return shapely.intersection(shapely.union_all(near), area) if near else shapely.Polygon()


RIM_CELLS = 2.3                  # cells of 1 m between an anchor and ground of another sort
GROUND = {"carpark": ("parking", "gravel", "dirt", "bare", "ground", "concrete", "lawn", "asphalt", "meadow"), "square": ("plaza", "pavement", "concrete", "cobble", "gravel"),
          "viewpoint": STAND, "beach": ("sand",), "garden": ("lawn", "plaza", "gravel", "concrete", "meadow", "ground", "forest"),
          "forecourt": ("plaza", "pavement", "concrete", "parking", "cobble", "gravel", "ground", "bare", "lawn"),
          "layby": ("pavement", "parking", "ground", "bare", "dirt", "gravel", "concrete", "meadow", "scrub", "plaza", "lawn"),
          "quay": ("concrete", "plaza", "parking", "pavement", "ground", "bare", "rock"), "pavement": ("pavement", "plaza")}


def spot(ctx, town, h, taken):
    """The best place for a meeting point: (point, note)."""
    p, r, kind = local(h), float(h["radius"]), h.get("on") or h.get("type")
    g, ground = town.ground(*p, r + 4)
    public = raster.rasterize([features(ctx, town, kind, p, r)], g)
    ok = town.mask(ground, GROUND[kind])
    box = shapely.box(g.x0, g.z0, g.x0 + g.w * g.step, g.z0 + g.h * g.step)
    lane = town.area_tree.query(box)
    lane = [k for k in lane if town.is_street[k] and town.cls[k] in ("asphalt", "cobble", "dirt", "gravel", "track")]
    ok &= ~ndi.binary_dilation(raster.rasterize(town.area[lane], g), iterations=1)
    for what in ("roundabout", "median")[:1 if kind == "carpark" else 2]:    # the rows of a car park count as medians
        ok &= ~raster.rasterize(town.islands[what].geometries[town.islands[what].query(box)], g)
    walls = town.walls.query(box)
    ok &= ~raster.rasterize(shapely.buffer(town.prints[walls][town.solid[walls]], CLEAR, quad_segs=2), g)
    for tree in (town.barriers, town.posts):
        ok &= ~raster.rasterize(shapely.buffer(tree.geometries[tree.query(box)], CLEAR, quad_segs=2), g)
    ok &= ~raster.rasterize(shapely.buffer(town.rail.geometries[town.rail.query(box)], 5.0, quad_segs=2), g)
    if town.placed or taken:
        ok &= ~raster.rasterize([q.buffer(CLEAR) for q in town.placed] + [shapely.Point(q).buffer(6) for q in taken], g)
    xx, zz = np.meshgrid(g.xs(), g.zs())
    if kind == "quay":
        ok &= raster.nearest(town.coast, xx, zz) < DRY_SIGHT
    # room around, on ground of the same sort, is worth a detour
    room = np.minimum(ndi.distance_transform_edt(ok if kind == "layby" else ok & public), 5.0)
    ok &= public
    far = np.hypot(xx - p[0], zz - p[1])
    # not on the rim: a metre to spare on every side, and the game reads the surface at the middle of 1 m cells.
    # Other public ground beside it does no harm, a private garden does
    garden = ndi.binary_dilation(town.mask(ground, ("garden",)), np.ones((5, 5), bool))
    cost = np.where(ok & ((room > RIM_CELLS) | ~garden) & (far <= r), far - 3.0 * room, np.inf)
    if kind == "layby":
        cost[room < 3] = np.inf                             # a van fits
    order = np.argsort(cost, axis=None, kind="stable")
    count = int(np.isfinite(cost).sum())
    halls = [town.prints[k] for k in town.walls.query(shapely.Point(p).buffer(r + 40)) if town.kind[k] == "station"] if kind == "forecourt" else []
    for k in order[:min(count, 6000)]:
        q = np.array([xx.flat[k], zz.flat[k]])
        out = town.way_out(q) or (town.footway_out(q) if kind in ("viewpoint", "beach") else None)
        if out is None or (h.get("street") and town.e["name"][out[0]] != h["street"]):
            continue
        if halls and all(len(town.streets.query(shapely.shortest_line(shapely.Point(q), b), predicate="intersects")) for b in halls):
            continue                                        # the forecourt is on the station's side of the street
        around = [raster.height_at(town.height, q[0] + 2.5 * a, q[1] + 2.5 * b) for a, b in ((1, 0), (0, 1), (-1, 0), (0, -1))]
        if max(around) - min(around) > 1.5:
            continue
        if town.clearance(q) < CLEAR or town.paths.query_nearest(shapely.Point(q), max_distance=40).size == 0:
            continue
        return q, out, count
    check(False, f"anchor {h['id']}: no public ground of type {kind} within {r:g} m of ({p[0]:.0f}, {p[1]:.0f}) "
                 f"({count} candidate square metres, none reachable)")


def rectangle(c, f, w, d):
    """Corners of a w × d rectangle around c whose depth runs along the unit vector f (front = +f)."""
    s = np.array([-f[1], f[0]])                             # the right-hand side, looking along f
    return np.array([c - s * w / 2 - f * d / 2, c + s * w / 2 - f * d / 2, c + s * w / 2 + f * d / 2, c - s * w / 2 + f * d / 2])


def plot_site(town, h):
    """Vacant ground for a venue: (centre, front direction, w, d) of the whole plot."""
    p, r = local(h), float(h["radius"])
    if "plot" in h:
        w, d = h["plot"]
    elif "terrace" in h:
        w, d = h["footprint"][0] + h["terrace"][0] + 0.5, max(h["footprint"][1], h["terrace"][1])   # side by side along the walk
    else:
        w, d = h["footprint"]
    g, ground = town.ground(*p, r + 45)
    free = town.mask(ground, VACANT)
    box = shapely.box(g.x0, g.z0, g.x0 + g.w, g.z0 + g.h)
    wall_i = town.walls.query(box)
    near_wall = raster.rasterize(shapely.buffer(town.prints[wall_i], FROM_BUILDINGS + min(w, d) / 2, quad_segs=3), g)
    free &= ~raster.rasterize(town.all_roads.geometries[town.all_roads.query(box)], g)
    slope, thin = town.height, min(w, d) / 2
    for tree, room in ((town.paths, thin + 0.8), (town.barriers, thin + APRON)):
        free_of = tree.geometries[tree.query(box)]
        near_wall |= raster.rasterize(shapely.buffer(free_of, room, quad_segs=2), g)
    near_wall |= ~raster.rasterize(shapely.buffer(town.roads.geometries[town.roads.query(box)], TO_ROAD + math.hypot(w, d) / 2, quad_segs=2), g)
    xx, zz = np.meshgrid(g.xs(), g.zs())
    inner = ndi.distance_transform_edt(free) >= min(w, d) / 2 + APRON - 0.8
    far = np.hypot(xx - p[0], zz - p[1])
    order = np.argsort(np.where(inner & ~near_wall & (far <= r), far, np.inf), axis=None, kind="stable")
    best, seen = None, 0
    for k in order[:int((inner & ~near_wall & (far <= r)).sum())]:
        c = np.array([xx.flat[k], zz.flat[k]])
        if best is not None and far.flat[k] > best[0]:
            break
        if int(xx.flat[k]) % 2 or int(zz.flat[k]) % 2:
            continue
        q = shapely.Point(c)
        reach = TO_ROAD + math.hypot(w, d) / 2
        near = town.roads.query(q, predicate="dwithin", distance=reach)
        if not len(near):
            continue
        j = min(near, key=lambda j: (round(town.roads.geometries[j].distance(q), 2), j))
        line = town.roads.geometries[j]
        t = np.asarray(line.interpolate(line.project(q)).coords[0])
        f = (t - c) / max(np.hypot(*(t - c)), 1e-6)
        square = f
        for turn in [v * k for k in range(0, 91, 6) for v in (1, -1)] if "terrace" in h else (0,):   # a kiosk may stand askew
            a = math.radians(turn)
            f = np.array([square[0] * math.cos(a) - square[1] * math.sin(a), square[0] * math.sin(a) + square[1] * math.cos(a)])
            rect = shapely.Polygon(rectangle(c, f, w, d))
            apron = shapely.Polygon(rectangle(c, f, w + 2 * APRON, d + 2 * APRON))
            if free[raster.rasterize([apron], g)].all() and not (
                    len(town.walls.query(rect, predicate="dwithin", distance=FROM_BUILDINGS)) or len(town.paths.query(rect.buffer(0.8), predicate="intersects"))
                    or len(town.barriers.query(apron, predicate="intersects")) or len(town.all_roads.query(apron, predicate="intersects"))
                    or len(town.rail.query(rect, predicate="dwithin", distance=12))):
                break
        else:
            continue
        if rect.distance(line) > TO_ROAD or any(rect.distance(o) < 8 for o in town.placed):
            continue
        if not town.unblocked(c + square * (d / 2 + 0.5), t) and not ("terrace" in h and town.footway_out(c)):
            continue                                        # guests come on foot, everything else needs a car at the door
        y = raster.height_at(slope, *np.vstack([rectangle(c, f, w, d), c[None]]).T)
        rise = float(np.ptp(y))
        if rise > max(3.0, 0.12 * max(w, d)):
            continue
        seen += 1
        cost = far.flat[k] + 25 * rise
        if best is None or cost < best[0]:
            best = (cost, c, f, w, d, rise)
    check(best is not None, f"anchor {h['id']}: no vacant ground for {w:g} × {d:g} m within {r:g} m")
    return best[1:], seen


def berth(town, h):
    """A place alongside a pontoon that is joined to the land: (boat centre, bow direction, point on the pontoon, y)."""
    p, r, (w, d) = local(h), float(h["radius"]), h["footprint"]
    t, best = town.decks, None
    piers = np.flatnonzero(t["kind"] == "pier")
    slabs = [t["geom"][k].buffer(t["width"][k] / 2, cap_style="flat") for k in piers]
    for k in piers:
        if "abutment" not in (t["end_a"][k], t["end_b"][k]):
            continue
        line = t["geom"][k]
        xy = np.asarray(line.coords)
        for s in np.arange(d, line.length - d / 2, 2.0):
            u, q = geom.direction_at(xy, s), geom.point_at(xy, s)
            for side in (-1, 1):
                n = side * np.array([-u[1], u[0]])
                c = q + n * (t["width"][k] / 2 + w / 2 + 0.4)
                hull = shapely.Polygon(rectangle(c, u, w + 0.4, d + 1))
                pts = np.vstack([shapely.get_coordinates(hull.buffer(2)), c[None]])
                if any(hull.intersects(b) for b in slabs) or not raster.nearest(town.sea, pts[:, 0], pts[:, 1]).all():
                    continue
                cost = np.hypot(*(c - p))
                if cost <= r and (best is None or cost < best[0]):
                    best = (cost, c, u, q + n * 0.3, float(t["y"][k][0]))
    check(best is not None, f"anchor {h['id']}: no free berth within {r:g} m")
    return best[1:]


def anchors(ctx, town, stats):
    hints, failed = override(ctx, "anchors.json")["anchors"], []
    check(len({h["id"] for h in hints}) == len(hints), "anchors.json: an id occurs twice")
    bld, fences, props, out, notes = collections.defaultdict(list), [], [], {}, {}
    for h in hints:                                         # structures first: people keep clear of them
        if h["kind"] != "venue":
            continue
        i = h["id"]
        if i == "venue.nigel_boat":
            c, u, q, y = berth(town, h)
            props.append(("venueBoat", c[0], c[1], compass(u), 0.0, i))
            out[i] = (q, compass(c - q), None, y)
            notes[i] = {"berth": [round(float(v), 1) for v in c]}
            continue
        try:
            (c, f, w, d, rise), seen = plot_site(town, h)
        except StageError as err:                           # report all failures together
            failed.append(str(err))
            continue
        town.placed.append(shapely.Polygon(rectangle(c, f, w, d)))
        fw, fd = h["footprint"]
        if "terrace" in h:
            c0 = c - np.array([-f[1], f[0]]) * (w / 2 - fw / 2) - f * (d / 2 - fd / 2)
        elif "plot" in h:                                   # set back, with a yard in front
            c0 = c - f * (d / 2 - fd / 2 - 3.0)
        else:
            c0 = c
        kind, floors, high, roof, palette, style = VENUES[i]
        body = shapely.Polygon(rectangle(c0, f, fw, fd))
        for col, v in (("key", f"places:{i}"), ("mass", f"places:{i}"), ("geom", body), ("kind", kind), ("floors", floors), ("height", high),
                       ("roof", roof), ("palette", palette), ("style", style), ("flags", ""), ("party", [False] * 4), ("venue", i)):
            bld[col].append(v)
        if "terrace" in h:
            tw, td = h["terrace"]
            s = np.array([-f[1], f[0]])
            mid = c + s * (w / 2 - tw / 2) + f * (d / 2 - td / 2)
            for a, b in ((-0.33, -0.2), (0.33, -0.2), (0.0, 0.05), (-0.33, 0.33), (0.33, 0.33)):
                q = mid + s * a * tw + f * b * td
                props.append(("table", q[0], q[1], compass(f), None, i))
        if i in FENCES:
            what, tall, gate = FENCES[i]
            a, b, e, g = rectangle(c, f, w, d)
            s = (e - g) / np.hypot(*(e - g))
            m = (e + g) / 2
            fences.append((shapely.LineString([m + s * gate / 2, e, b, a, g, m - s * gate / 2]), what, tall))
        out[i] = (c0, compass(f), None, None)
        notes[i] = {"plot": [w, d], "rise": round(rise, 2), "sites": seen, "from hint": round(float(np.hypot(*(c - local(h))))),
                    "nearest building": round(float(min(town.walls.geometries[k].distance(town.placed[-1]) for k in town.walls.query_nearest(town.placed[-1]))), 1)}
    start = override(ctx, "autodromo.json")["start"]
    taken = []
    for h in hints:
        i = h["id"]
        if h["kind"] == "venue":
            continue
        if i == "activity.circuit_grid":
            out[i] = (local(start), float(start["heading"]), None, None)
            continue
        try:
            q, (edge, road), count = spot(ctx, town, h, taken)
        except StageError as err:
            failed.append(str(err))
            continue
        taken.append(q)
        kind = h.get("on") or h["type"]
        if "look" in h:
            v = local({"lat": h["look"][0], "lon": h["look"][1]}) - q
        elif kind in ("viewpoint", "beach", "quay") or h.get("type") == "viewpoint":        # towards the open sea, or downhill inland
            v = downhill(town, q)
        else:
            v = road - q
        out[i] = (q, compass(v), h.get("type") if h["kind"] == "meet" else None, None)
        notes[i] = {"from hint": round(float(np.hypot(*(q - local(h))))), "clear": round(float(town.clearance(q)), 1),
                    "street": round(float(np.hypot(*(road - q))), 1), "street name": town.e["name"][edge], "candidates": count}
    check(not failed, "\n".join(failed))
    ids = sorted(out)
    records.write(ctx, "anchors", {
        "id": ids, "type": [out[i][2] for i in ids], "x": [float(out[i][0][0]) for i in ids], "z": [float(out[i][0][1]) for i in ids],
        "heading": [out[i][1] for i in ids], "y": [math.nan if out[i][3] is None else out[i][3] for i in ids]})
    records.write(ctx, "bld", dict(bld))
    records.write(ctx, "barriers", {"geom": np.array([f[0] for f in fences], object), "type": [f[1] for f in fences], "height": [f[2] for f in fences]})
    records.write(ctx, "props", {"type": [p[0] for p in props], "x": [float(p[1]) for p in props], "z": [float(p[2]) for p in props],
                                 "heading": [p[3] for p in props], "y": [math.nan if p[4] is None else p[4] for p in props], "anchor": [p[5] for p in props]})
    table.save(ctx.out / "plots.parquet", {"id": [h["id"] for h in hints if h["kind"] == "venue" and h["id"] != "venue.nigel_boat"], "geom": np.array(town.placed, object)})
    for i in notes:
        notes[i]["at"] = [round(float(v), 1) for v in out[i][0]]
    stats["anchors"] = notes
    stats["anchor count"] = dict(sorted(collections.Counter(i.split(".")[0] for i in ids).items()))
    asked = set(re.findall(r"`((?:venue|meet|spawn|respawn|activity)\.[a-z0-9_]+)`", _story(ctx)))
    check(asked <= set(ids), f"anchors of GAME_DESIGN section 9 without a hint: {sorted(asked - set(ids))}")


def _story(ctx):
    text = (ctx.overrides.parents[2] / "docs" / "GAME_DESIGN.md")
    return text.read_text(encoding="utf-8").split("## 9.")[1] if text.exists() else ""


def downhill(town, q):
    """Direction of the widest view: the sea within 1 km, else the fall of the ground."""
    a = np.arange(0, 2 * np.pi, np.pi / 36)
    d = np.arange(30, 1000, 20)
    x, z = q[0] + np.outer(np.cos(a), d), q[1] + np.outer(np.sin(a), d)
    sea = raster.nearest(town.sea, x, z)
    if sea.sum() > 40:
        w = sea.sum(axis=1).astype(float)
    else:
        w = np.maximum(raster.height_at(town.height, *q) - raster.height_at(town.height, x, z)[:, :15].mean(axis=1), 0)
    v = np.array([(w * np.cos(a)).sum(), (w * np.sin(a)).sum()])
    return v if np.hypot(*v) > 1e-6 else np.array([0.0, 1.0])


# ---- facilities

PLACES = {"hospital": ("hospital", 0.9), "police_station": ("police", 0.45), "fire_station": ("fireStation", 0.6), "gas_station": ("fuel", 0.5),
          "fueling_station": ("fuel", 0.5), "automotive_service": ("garage", 0.6), "vehicle_service": ("garage", 0.6),
          "pharmacy_and_drug_store": ("pharmacy", 0.5), "hotel": ("hotel", 0.7)}
APART = {"hospital": 250, "police": 60, "fireStation": 250, "fuel": 70, "garage": 60, "supermarket": 80, "hotel": 40, "cafe": 60, "school": 60,
         "church": 40, "pharmacy": 40, "beach": 60, "viewpoint": 30, "taxiRank": 60, "trainStation": 150, "square": 40, "carPark": 30}
EAT = ("restaurant", "cafe", "coffee_shop", "bar", "casual_eatery", "fast_food_restaurant")


def facilities(ctx, town, stats):
    t = geom.load_raw(ctx.raw("places_place"), ["basic_category", "confidence", "operating_status", "taxonomy"])
    want, eat = [], []                                      # (kind, target point)
    live = [k for k in np.argsort(t["id"].astype(str), kind="stable") if "closed" not in (t["operating_status"][k] or "")]
    for k in live:
        c, p = t["basic_category"][k], t["geometry"][k]
        hit = PLACES.get(c)
        if hit and t["confidence"][k] >= hit[1]:
            want.append((hit[0], p, -t["confidence"][k]))
        tax = (t["taxonomy"][k] or {}).get("primary") or ""
        if c in ("superstore", "warehouse_club_store") or (c == "food_and_beverage_store" and tax in ("supermarket", "grocery_store")):
            want.append(("supermarket", p, -t["confidence"][k]))
        if c in EAT and t["confidence"][k] >= 0.5:
            eat.append((p.x, p.y))
    eat = np.array(eat)
    near = np.hypot(*(eat[:, None] - eat[None]).transpose(2, 0, 1)) < 45
    left = np.ones(len(eat), bool)
    while True:                                             # clusters of three and more, densest first
        n = (near & left & left[:, None]).sum(axis=1)
        k = int(n.argmax())
        if n[k] < 3:
            break
        m = near[k] & left
        want.append(("cafe", shapely.Point(eat[m].mean(axis=0)), -float(n[k])))
        left &= ~m
    want += [("school", g, 0) for g in town.use["school"]]
    masses = table.load(ctx.dep("buildings") / "masses.parquet")
    want += [("church", g, 0) for g, k in zip(masses["geom"], masses["kind"]) if k == "church"]
    want += [("beach", g, 0) for g in town.beach if g.area > 300]
    inf = town.infra
    for g, c, tags in zip(inf["geometry"], inf["class"], inf["source_tags"]):
        tags = dict(tags or [])
        if c == "viewpoint":
            want.append(("viewpoint", g.centroid, 0))
        if c == "parking" and g.geom_type.endswith("Polygon") and g.area > 300 and tags.get("access") not in ("private", "customers", "no") \
                and tags.get("parking") not in ("street_side", "lane"):
            want.append(("carPark", g, -g.area))
    want += [("square", g, -g.area) for g in town.use["square"] if g.area > 250 and 2 * g.area / g.length > 5]
    for r in override(ctx, "landmarks.json")["landmarks"]:
        if r["kind"] == "station":
            want.append(("trainStation", shapely.Point(local(r)), 0))
    a = records.read(ctx.out, "anchors")
    direct = [("taxiRank", x, z, h) for i, x, z, h in zip(a["id"], a["x"], a["z"], a["heading"]) if i.startswith("activity.taxi_")]
    for k in np.flatnonzero(town.decks["kind"] == "pier"):  # a berth at the head of every pontoon joined to land
        if "abutment" in (town.decks["end_a"][k], town.decks["end_b"][k]) and town.coast.size:
            c = np.asarray(town.decks["geom"][k].coords)
            c = c if town.decks["end_a"][k] == "abutment" else c[::-1]
            direct.append(("marinaBerth", *geom.point_at(c, geom.cumlen(c)[-1] - 1.0), compass(c[-1] - c[-2])))
    stops = records.read(ctx.dep("graph_roads"), "road_bus_stops")
    row = {k: i for i, k in enumerate(town.e["key"])}
    for k, s, f in zip(stops["edge"], stops["s"], stops["flags"]):
        i = row[k]
        c = np.asarray(town.e["geom"][i].coords)
        d = geom.direction_at(c, s) * (-1 if "left" in (f or "") else 1)
        n = np.array([-d[1], d[0]])
        direct.append(("busStop", *(geom.point_at(c, s) + n * (town.half[i] + 0.9)), compass(n)))
    walk = [k for k, v in enumerate(town.path_kind) if v not in ("crossing", "underpass", "steps")]
    tree = shapely.STRtree(town.paths.geometries[walk])
    rows, kept, lost = [], collections.defaultdict(list), collections.Counter()
    for kind, g, rank in sorted(want, key=lambda w: (w[0], w[2], w[1].bounds)):
        c = g if g.geom_type == "Point" else g.centroid if g.contains(g.centroid) else g.representative_point()
        if not world.rect(0).contains(c):
            continue
        if any(math.hypot(c.x - x, c.y - z) < APART[kind] for x, z in kept[kind]):
            lost["double"] += 1
            continue
        host = town.walls.query(c, predicate="intersects")  # the building it is in: stand before its door, not behind it
        body = g if g.geom_type != "Point" else town.prints[host[0]] if len(host) else c
        near = tree.query_nearest(body, max_distance=80, all_matches=False)
        if not len(near):
            lost["no footway within 80 m"] += 1
            continue
        line = tree.geometries[near[0]]
        q = shapely.shortest_line(line, body).coords[0] if body.distance(line) > 0 else shapely.shortest_line(line, c).coords[0]
        v = np.array([c.x - q[0], c.y - q[1]])
        rows.append((kind, q[0], q[1], compass(v) if np.hypot(*v) > 0.01 else 0.0))
        kept[kind].append((c.x, c.y))
    rows += direct
    records.write(ctx, "facilities", dict(zip(("kind", "x", "z", "heading"), ([r[0] for r in rows], *(np.array([float(r[j]) for r in rows]) for j in (1, 2, 3))))))
    stats["facilities"] = dict(sorted(collections.Counter(r[0] for r in rows).items()))
    stats["facilities left out"] = dict(sorted(lost.items()))

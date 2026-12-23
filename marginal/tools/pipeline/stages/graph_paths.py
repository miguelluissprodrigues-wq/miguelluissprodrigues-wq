"""The pedestrian graph of paths.json: pavements, crossings, footways, bridges, beaches. Outputs: graph_paths.md."""
import collections
import json

import numpy as np
import scipy.sparse as sparse
import shapely
from scipy.sparse import csgraph
from scipy.spatial import cKDTree

from common import geom, raster, records, table, world
from common.stage import check

NAME = "graph_paths"
DEPS = ["fetch", "roads", "streets", "grade", "graph_roads", "buildings", "terrain_base"]
OPTIONAL = []
OVERRIDES = []

STREET = ("primary", "secondary", "tertiary", "unclassified", "residential", "livingStreet")
FAST = ("motorway", "motorwayLink", "circuit")
MOUTH = 20.0             # m: longest gap in a pavement at a drive or service road that is walked across
REACH = 4.5              # m: a cut footway joins a pavement or crossing this close
ROADSIDE = ("primary", "secondary", "tertiary", "unclassified", "residential", "livingStreet", "service", "alley")   # walked along where unpaved
BUILT_UP = 45.0          # m: a building this close makes a street without pavement part of the town
SEAFRONT = 150.0         # m: service roads this close to the sea are walked (quays, beach car parks)
KEEP = 60.0              # m: smaller separate pieces of the network are left out
RISER, TREAD = 0.17, 0.30     # DESIGN 5.4: flights at footbridges
WIDTH = {"footway": 1.8, "path": 1.5, "steps": 2.0, "pedestrian": 5.0, "cycleway": 2.5, "track": 2.5, "bridleway": 1.5, "unknown": 1.5}


class Lines:
    """Growing set of polylines with the positions at which they must be split."""

    def __init__(self):
        self.xy, self.kind, self.width, self.y, self.ref, self.cuts, self.tag = [], [], [], [], [], [], []

    def add(self, xy, kind, width, y=None, ref=None, tag=""):
        xy = np.asarray(xy, dtype=float)
        keep = np.concatenate([[True], np.hypot(*np.diff(xy, axis=0).T) > 1e-6])
        xy, y = xy[keep], None if y is None else np.asarray(y, dtype=float)[keep]
        if len(xy) < 2:
            return -1
        self.xy.append(xy)
        self.kind.append(kind)
        self.width.append(float(width))
        self.y.append(y)
        self.ref.append(ref)
        self.cuts.append([])
        self.tag.append(tag)
        return len(self.xy) - 1

    def geoms(self, index=None):
        return np.array([shapely.LineString(self.xy[i]) for i in (range(len(self.xy)) if index is None else index)], dtype=object)

    def split_at(self, i, s):
        """Mark a node at arc length s; returns its position."""
        cum = geom.cumlen(self.xy[i])
        s = float(np.clip(s, 0, cum[-1]))
        s = 0.0 if s < 0.4 else float(cum[-1]) if s > cum[-1] - 0.4 else s
        if 0 < s < cum[-1]:
            self.cuts[i].append(s)
        return geom.point_at(self.xy[i], s, cum)


class World:
    """What a path must not run into."""

    def __init__(self, ctx):
        self.e = e = table.load(ctx.dep("roads") / "edges.parquet")
        self.half = table.load(ctx.dep("streets") / "edges.parquet")["half"]
        fp = table.load(ctx.dep("buildings") / "footprints.parquet")
        solid = fp["kind"] != "canopy"
        self.solid = fp["geom"][solid]
        self.core = shapely.STRtree(shapely.buffer(self.solid, -0.12))
        self.walls = shapely.STRtree(self.solid)
        self.clear = shapely.STRtree(shapely.buffer(self.solid, 0.15, quad_segs=1))
        self.mass = fp["mass"][solid]
        self.street = np.array([c in STREET + FAST for c in e["cls"]]) & (e["deck"] < 0)
        self.drive = shapely.STRtree(e["geom"][self.street])
        self.fast = shapely.STRtree(e["geom"][np.array([c in FAST for c in e["cls"]]) & (e["deck"] < 0)])
        big = np.array([c in ("primary", "secondary") for c in e["cls"]]) & (e["deck"] < 0)
        self.big = shapely.STRtree(e["geom"][big])
        rail = table.load(ctx.dep("grade") / "rail.parquet")
        self.rail = shapely.STRtree(rail["geom"][~rail["deck"].astype(bool)])
        self.sea = np.load(ctx.dep("terrain_base") / "sea.npy")
        self.coast = np.load(ctx.dep("terrain_base") / "coast_dist.npy")
        self.height = np.load(ctx.dep("grade") / "height.npy")

    def hits_building(self, g):
        return len(self.core.query(g, predicate="intersects")) > 0

    def free(self, a, b, streets=True, rail=True):
        """Whether the straight walk from a to b meets no building, street centreline or track.
        streets=False allows the quiet streets, never a main road."""
        g = shapely.LineString([a, b])
        if g.length < 0.05:
            return True
        return not (len(self.clear.query(g, predicate="intersects")) or (streets and len(self.drive.query(g, predicate="intersects")))
                    or (rail and len(self.rail.query(g, predicate="intersects")))
                    or len(self.fast.query(g, predicate="intersects")) or len(self.big.query(g, predicate="intersects")))

    def ground(self, p):
        return float(raster.height_at(self.height, p[0], p[1]))

    def wet(self, p):
        return bool(raster.nearest(self.sea, p[0], p[1]))


def run(ctx):
    w, net, stats = World(ctx), Lines(), {}
    with ctx.timer("pavements"):
        walk, tips = pavements(ctx, w, net, stats)
    with ctx.timer("crossings"):
        ends = crossings(ctx, w, net, walk, stats)
    with ctx.timer("mapped ways"):
        loose = tips + ways(ctx, w, net, walk, stats)
    with ctx.timer("streets without pavement"):
        loose += roadsides(ctx, w, net, stats)
    with ctx.timer("bridges and piers"):
        loose += bridges(ctx, w, net, stats)
        loose += piers(ctx, w, net, stats)
    with ctx.timer("joining"):
        join(w, net, ends, loose, stats)
    with ctx.timer("beaches and squares"):
        beaches(ctx, w, net, stats)
        squares(ctx, w, net, stats)
    with ctx.timer("graph"):
        build(ctx, w, net, stats)
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    ctx.log(json.dumps(stats, ensure_ascii=False, sort_keys=True))


# ---- pavements

def pavements(ctx, w, net, stats):
    """Walking lines in the middle of the raised pavements, linked across drives. Returns their line numbers
    and the ends that lead nowhere yet: [(point, line)]."""
    k = table.load(ctx.dep("streets") / "kerbs.parquet")
    side = np.flatnonzero(k["island"] < 0)
    order = sorted(side, key=lambda i: (tuple(k["geom"][i].coords[0]), k["geom"][i].length))
    kerb, walk = [], []
    for i in order:
        line = k["geom"][i]
        off = shapely.offset_curve(line, -k["width"][i] / 2, quad_segs=2, join_style="mitre", mitre_limit=1.5)
        parts = [p for p in shapely.get_parts(off) if p.length > 0.3]
        if not parts:
            continue
        g = np.asarray(shapely.simplify(max(parts, key=lambda p: p.length), 0.25).coords)
        c = np.asarray(line.coords)
        if np.hypot(*(g[0] - c[0])) > np.hypot(*(g[-1] - c[0])) and not line.is_closed:
            g = g[::-1]
        n = net.add(g, "pavement", k["width"][i], tag="pavement")
        if n >= 0:
            kerb.append((c[0], c[-1]))
            walk.append(n)
            if line.is_closed:                              # a block of its own: two edges
                net.cuts[n].append(shapely.LineString(g).length / 2)
    # pieces that only change width share the kerb point: one node
    P = np.array([p for pair in kerb for p in pair])
    tree, joined = cKDTree(P), np.zeros(len(P), bool)
    for a, b in sorted(tree.query_pairs(0.12)):
        if a // 2 == b // 2 or joined[a] or joined[b]:
            continue
        joined[a] = joined[b] = True
        la, lb = walk[a // 2], walk[b // 2]
        ea, eb = -(a % 2), -(b % 2)
        if np.hypot(*(net.xy[la][ea] - net.xy[lb][eb])) < 1.6:
            net.xy[la][ea] = net.xy[lb][eb] = (net.xy[la][ea] + net.xy[lb][eb]) / 2
        else:
            joined[a] = joined[b] = False
    # gaps at drives and service roads
    free = np.flatnonzero(~joined)
    at = np.array([net.xy[walk[f // 2]][-(f % 2)] for f in free])
    out = []
    for f in free:
        c = net.xy[walk[f // 2]]
        d = c[0] - c[1] if f % 2 == 0 else c[-1] - c[-2]
        out.append(d / np.hypot(*d))
    cand = []
    for a, b in cKDTree(at).query_pairs(MOUTH):
        v = at[b] - at[a]
        L = np.hypot(*v)
        # only forwards out of both ends, except for ends that almost touch
        if L > 2.5 and (v @ out[a] < 0.35 * L or v @ out[b] > -0.35 * L):
            continue
        cand.append((round(L, 3), a, b))
    used, links = np.zeros(len(free), int), 0
    for L, a, b in sorted(cand):
        if used[a] or used[b]:
            continue
        if L < 0.05 or w.free(at[a], at[b], rail=False):
            used[a] = used[b] = 1
            links += 1
            if L >= 0.05:
                net.add([at[a], at[b]], "pavement", 1.8, tag="mouth")
    stats["pavement lines"], stats["links across drives"] = len(walk), links
    return walk, [(at[j], walk[f // 2]) for j, f in enumerate(free) if not used[j]]


# ---- crossings

def crossings(ctx, w, net, walk, stats):
    """One edge per crossing record. Returns the ends that stand on no pavement: [(point, line)]."""
    c = table.load(ctx.dep("graph_roads") / "crossings.parquet")
    e, tree = w.e, shapely.STRtree(net.geoms(walk))
    lines, ends, count = tree.geometries, [], collections.Counter()
    for r in range(len(c["key"])):
        i, s = int(c["edge"][r]), float(c["s"][r])
        if e["deck"][i] >= 0:
            count["on a bridge: no path"] += 1
            continue
        xy = np.asarray(e["geom"][i].coords)
        p, d = geom.point_at(xy, s), geom.direction_at(xy, s)
        n, h = np.array([-d[1], d[0]]), float(w.half[i])
        pts, open_end = [], []
        for sign in (-1, 1):
            q = p + sign * n * (h + 1.0)
            near = [int(k) for k in tree.query(shapely.Point(q), predicate="dwithin", distance=1.9)]
            near = [(lines[k].distance(shapely.Point(q)), k) for k in near]
            if near:
                k = min(near)[1]
                pts.append(net.split_at(walk[k], lines[k].project(shapely.Point(q))))
                open_end.append(False)
            else:
                pts.append(p + sign * n * (h + 0.6))
                open_end.append(True)
        if w.hits_building(shapely.LineString(pts)):
            for k in (0, 1):                                # a wall stands at the kerb: end at the kerb
                if open_end[k]:
                    pts[k] = p + (2 * k - 1) * n * max(h - 0.4, 0.6)
            if w.hits_building(shapely.LineString(pts)):
                count["blocked by a building: no path"] += 1
                continue
        kind = "underpass" if c["source"][r] == "underpass" else "crossing"
        m = net.add([pts[0], pts[1]], kind, 3.0, ref=c["key"][r], tag="crossing")
        ends += [(pts[k], m) for k in (0, 1) if open_end[k]]
        count[f"{c['source'][r]}, pavement on {2 - sum(open_end)} sides"] += 1
    stats["crossings"] = {k: int(v) for k, v in sorted(count.items())}
    return ends


# ---- mapped footways, paths, steps

def ways(ctx, w, net, walk, stats):
    """Mapped ways outside carriageways, pavements and buildings. Returns loose ends [(point, line)]."""
    e, t = w.e, table.load(ctx.dep("roads") / "ways.parquet")
    x = table.load(ctx.dep("graph_roads") / "crossings.parquet")
    street = [e["geom"][i].buffer(w.half[i] + 0.3, cap_style="flat") for i in np.flatnonzero(w.street)]
    minor = []
    for i, s in zip(x["edge"], x["s"]):                     # a drive is cut only where it is crossed
        if e["cls"][i] not in STREET and e["deck"][i] < 0:
            c = np.asarray(e["geom"][i].coords)
            a, b = max(0.0, s - 4), min(e["length"][i], s + 4)
            if b - a > 0.5:
                minor.append(shapely.LineString(geom.substring(c, a, b)).buffer(w.half[i] + 0.3, cap_style="flat"))
    ribbon = [shapely.LineString(net.xy[i]).buffer(net.width[i] / 2 + 0.3, cap_style="flat") for i in walk]
    rail = [g.buffer(2.0) for g in w.rail.geometries]
    cut = np.array(street + minor + ribbon, dtype=object)
    cut_tree, rail_tree = shapely.STRtree(cut), shapely.STRtree(rail)
    beside = shapely.STRtree(shapely.buffer(net.geoms(walk), 3.6, quad_segs=2))
    paredao = geom.load_raw(ctx.raw("base_land_use"), ["class", "names"], classes=["pedestrian"])
    sea_walk = shapely.union_all([g for g, n in zip(paredao["geometry"], paredao["names"])
                                  if n and (n["primary"] or "").startswith("Paredão")]).buffer(3)
    shared = collections.Counter(c for cs in t["connectors"] for c in cs)
    loose, count, length = [], collections.Counter(), collections.Counter()
    for i in range(len(t["key"])):
        if t["deck"][i] >= 0 or t["length"][i] < 0.5:
            continue
        g, cls = t["geom"][i], t["cls"][i]
        if t["sub"][i] in ("sidewalk", "crosswalk"):
            near = beside.query(g, predicate="intersects")
            if len(near) and shapely.length(shapely.intersection(g, shapely.union_all(beside.geometries[near]))) > 0.6 * g.length:
                count["sidewalk beside a derived pavement: left out"] += 1
                continue
        under = bool(t["underpass"][i])
        if len(w.fast.query(g, predicate="intersects")) and under:
            count["under the motorway or circuit: left out"] += 1
            continue
        mid = raster.nearest(w.coast, *shapely.get_coordinates(shapely.line_interpolate_point(g, np.linspace(0.1, 0.9, 7), normalized=True)).T)
        kind = "steps" if cls == "steps" else "plaza" if cls == "pedestrian" else "pavement" if t["sub"][i] == "sidewalk" else "path"
        if cls in ("footway", "pedestrian", "cycleway") and (shapely.length(shapely.intersection(g, sea_walk)) > 0.5 * g.length
                                                            or (t["name"][i] or "").startswith("Paredão")
                                                            or (np.median(mid) < 30 and g.length > 40)):
            kind = "promenade"
        width = {"promenade": 4.0}.get(kind, WIDTH[cls])
        if under:
            kind = "underpass"
        hit = list(cut[cut_tree.query(g, predicate="intersects")])
        if not under:
            hit += list(rail_tree.geometries[rail_tree.query(g, predicate="intersects")])
        rest = shapely.difference(g, shapely.union_all(hit)) if hit else g
        walls = w.core.query(rest, predicate="intersects")
        if len(walls):
            rest = shapely.difference(rest, shapely.union_all(shapely.buffer(w.solid[walls], 0.25, join_style="mitre")))
        parts = [p for p in shapely.get_parts(shapely.line_merge(rest) if rest.geom_type != "LineString" else rest)
                 if p.geom_type == "LineString" and p.length > 0.6]
        parts = sorted(((g.project(shapely.Point(p.coords[0])), p) for p in parts), key=lambda v: v[0])
        total, tips = g.length, []
        for s0, p in parts:
            c = np.asarray(p.coords)
            n = net.add(c, kind, width, tag="way")
            if n < 0:
                continue
            length[kind] += p.length
            for q, s in zip(t["connectors"][i], t["connector_s"][i]):
                if shared[q] > 1 and s0 + 0.4 < s < s0 + p.length - 0.4:
                    net.split_at(n, s - s0)
            s1 = s0 + p.length
            loose += [(c[0], n), (c[-1], n)]
            tips.append((s0, s1, n))
        for (_, a, na), (b, _, nb) in zip(tips, tips[1:]):    # round a building that stands in the way
            gap = shapely.LineString([net.xy[na][-1], net.xy[nb][0]])
            if len(walls) and 0.2 < gap.length < 60 and w.hits_building(gap):
                r = around(w, net.xy[na][-1], net.xy[nb][0])
                if r is not None:
                    net.add(r, kind, 1.2, tag="around")
                    count["led round a building"] += 1
                else:
                    count["ends at a building"] += 1
    stats["ways"] = {k: int(v) for k, v in sorted(count.items())}
    stats["ways km"] = {k: round(v / 1000, 1) for k, v in sorted(length.items())}
    return loose


def around(w, a, b):
    """The shorter way round the building between a and b, 0.8 m off its walls, or None."""
    g = shapely.LineString([a, b])
    mass = set(w.mass[w.core.query(g, predicate="intersects")])
    body = shapely.union_all(shapely.buffer(w.solid[np.isin(w.mass, list(mass))], 0.8, join_style="mitre", mitre_limit=2))
    body = max(geom.polygons([body]), key=lambda p: shapely.intersection(p, g).length)
    ring = shapely.LineString(body.exterior.coords)
    s0, s1 = ring.project(shapely.Point(a)), ring.project(shapely.Point(b))
    c = np.asarray(ring.coords)
    lo, hi = sorted((s0, s1))
    if hi - lo < 0.1:
        return None
    one = geom.substring(c, lo, hi)
    two = np.vstack([geom.substring(c, hi, ring.length), geom.substring(c, 0, lo)[1:]])[::-1] if hi < ring.length and lo > 0 else None
    for r in sorted([r for r in (one, two) if r is not None], key=lambda r: geom.cumlen(r)[-1]):
        r = r if (s0 <= s1) else r[::-1]
        r = np.vstack([a, r, b])
        if geom.cumlen(r)[-1] < max(60, 4 * g.length) and not w.hits_building(shapely.LineString(r)) \
                and not len(w.drive.query(shapely.LineString(r), predicate="intersects")):
            return r
    return None


# ---- streets that have no pavement

def roadsides(ctx, w, net, stats):
    """A walking line at the edge of streets without pavement, in towns and where a footway needs it."""
    e = w.e
    t, s_e = table.load(ctx.dep("streets") / "sides.parquet"), table.load(ctx.dep("streets") / "edges.parquet")
    have = collections.defaultdict(list)
    for i, a, b in zip(t["edge"], t["s0"], t["s1"]):
        have[int(i)].append((a, b))
    want = [i for i in range(len(e["key"])) if e["cls"][i] in ROADSIDE and e["deck"][i] < 0
            and not {"private", "roundabout"} & set(e["flags"][i].split())]
    g = e["geom"][want]
    near = np.zeros(len(want), bool)
    q = w.walls.query(g, predicate="dwithin", distance=BUILT_UP)[0]
    near[np.unique(q)] = True
    shore = raster.nearest(w.coast, *shapely.get_coordinates(shapely.line_interpolate_point(g, 0.5, normalized=True)).T)
    # a footway that ends at or touches the street makes it part of the network, buildings or not
    c, ws = table.load(ctx.dep("roads") / "connectors.parquet"), table.load(ctx.dep("roads") / "ways.parquet")
    foot = {k for ks in ws["connectors"] for k in ks}
    touched = {int(i) for k, i in zip(c["connector"], c["edge"]) if k in foot}
    loose, total = [], 0.0
    for k, i in enumerate(want):
        cls = e["cls"][i]
        if cls in ("service", "alley") and not (i in touched or (near[k] and (cls != "service" or shore[k] < SEAFRONT))):
            continue
        L = float(e["length"][i])
        lo, hi = min(float(s_e["clear0"][i]), L / 2), max(L - float(s_e["clear1"][i]), L / 2)
        gaps, at = [], lo
        for a, b in sorted(have[i]):
            if a - at > 0:
                gaps.append((at, a))
            at = max(at, b)
        gaps.append((at, hi))
        xy = np.asarray(e["geom"][i].coords)
        for a, b in gaps:
            if b - a < (6.0 if have[i] else 2.0):
                continue
            part = shapely.LineString(geom.substring(xy, a, b))
            best = None
            for d in (w.half[i] + 0.4, -w.half[i] - 0.4, max(w.half[i] - 0.5, 0.5), -max(w.half[i] - 0.5, 0.5)):
                o = shapely.offset_curve(part, d, quad_segs=2, join_style="mitre", mitre_limit=2)
                if o.geom_type != "LineString" or o.length < 0.6 * part.length \
                        or len(w.clear.query(o, predicate="intersects")):
                    continue
                best = o
                break
            if best is None:
                continue
            n = net.add(np.asarray(shapely.simplify(best, 0.3).coords), "path", 1.0, tag="roadside")
            if n >= 0:
                total += part.length
                loose += [(net.xy[n][0], n), (net.xy[n][-1], n)]
    stats["roadside km"] = round(total / 1000, 1)
    return loose


# ---- bridges and piers

def bridges(ctx, w, net, stats):
    d, loose, high, inside = table.load(ctx.dep("grade") / "decks.parquet"), [], 0, []
    walled = []
    for k in np.flatnonzero(d["kind"] == "foot"):
        xy, y = np.asarray(d["geom"][k].coords), np.asarray(d["y"][k], float)
        if w.hits_building(d["geom"][k]):                   # it leads from house to house: not a public way
            inside.append([int(v) for v in np.round(d["geom"][k].centroid.coords[0])])
            continue
        n = net.add(xy, "path", max(0.8, float(d["width"][k]) - 0.6), y=y, tag="bridge")
        for end in (0, 1):
            p, q, top = (xy[0], xy[1], y[0]) if end == 0 else (xy[-1], xy[-2], y[-1])
            if d["end_a" if end == 0 else "end_b"][k] != "stairs":
                loose.append((p, n))
                continue
            u = (p - q) / np.hypot(*(p - q))
            run_ = 0.0
            for _ in range(12):
                run_ = max(0.0, (top - w.ground(p + u * run_)) / RISER * TREAD)
            if run_ < 0.4:
                loose.append((p, n))
                continue
            foot = p + u * run_
            if w.hits_building(shapely.LineString([p, foot])):
                walled.append([int(v) for v in np.round(p)])
                continue
            m = net.add([p, foot], "steps", 2.0, y=[top, w.ground(foot)], tag="flight")
            loose.append((foot, m))
            high += 1
    stats["flights at footbridges"] = high
    stats["footbridges inside buildings: left out"], stats["flights into buildings: left out"] = inside, walled
    return loose


def piers(ctx, w, net, stats):
    d = table.load(ctx.dep("grade") / "decks.parquet")
    index = [int(k) for k in np.flatnonzero(d["kind"] == "pier")]
    made = {k: net.add(np.asarray(d["geom"][k].coords), "path", 1.8, y=list(d["y"][k]), tag="pier") for k in index}
    loose, links = [], 0
    for k in index:
        for end in (0, -1):
            p = np.asarray(d["geom"][k].coords)[end]
            if d["end_a" if end == 0 else "end_b"][k] == "abutment":
                loose.append((p, made[k]))
                continue
            near = [(d["geom"][j].distance(shapely.Point(p)), j) for j in index if j != k]
            dist, j = min(near)
            if dist < 3.5:                                  # a finger starts at the edge of its pontoon
                q = net.split_at(made[j], d["geom"][j].project(shapely.Point(p)))
                net.add([p, q], "path", 1.8, y=[d["y"][k][0], d["y"][j][0]], tag="pier")
                links += 1
    stats["piers"], stats["piers joined to piers"] = len(index), links
    return loose


# ---- joining

def join(w, net, ends, loose, stats):
    """Ties loose ends to what is close: other ends, crossings, pavements, ways."""
    count = collections.Counter()
    P = np.array([p for p, _ in loose] + [p for p, _ in ends])
    own = np.array([n for _, n in loose] + [n for _, n in ends])
    is_cross = np.arange(len(P)) >= len(loose)
    tree, group = cKDTree(P), np.arange(len(P))

    def root(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i
    for a, b in sorted(tree.query_pairs(0.4)):              # the same point already
        ra, rb = sorted((root(a), root(b)))
        group[rb] = ra
    members = collections.defaultdict(list)
    for i in range(len(P)):
        members[root(i)].append(i)
    target = [i for i, t in enumerate(net.tag) if t not in ("crossing", "flight", "bridge", "pier", "mouth")]
    lines = net.geoms(target)
    lt = shapely.STRtree(lines)
    pairs = []
    for a, b in tree.query_pairs(16.0):
        L = float(np.hypot(*(P[a] - P[b])))
        cross = int(is_cross[a]) + int(is_cross[b])
        tag = {net.tag[own[a]], net.tag[own[b]]}
        # refuge between two carriageways; ways to crossings; corners of streets without pavement
        limit = 16.0 if cross == 2 else 9.0 if cross == 1 else 14.0 if "roadside" in tag else REACH
        if own[a] != own[b] and L <= limit and root(a) != root(b):
            pairs.append((L, a, b))
    for L, a, b in sorted(pairs):
        ra, rb = sorted((root(a), root(b)))
        if ra == rb:
            continue
        corner = "roadside" in (net.tag[own[a]], net.tag[own[b]])
        if not w.free(P[a], P[b], streets=not corner):
            continue
        group[rb] = ra
        net.add([P[a], P[b]], "path", 1.5, tag="link")
        count["end to end"] += 1
    for r, m in sorted(members.items()):                    # each cluster of ends to the nearest line
        i = m[0]
        tags = {net.tag[own[j]] for j in m}
        far = 45.0 if tags & {"flight", "bridge", "pier"} else 12.0 if "roadside" in tags else 9.0 if tags & {"crossing"} else REACH
        p = shapely.Point(P[i])
        near = []
        for k in lt.query(p, predicate="dwithin", distance=far):
            if target[k] in own[m]:
                continue
            near.append((lines[k].distance(p), int(k)))
        done, side = 0, []
        for dist, k in sorted(near)[:14]:
            q = np.asarray(lines[k].interpolate(lines[k].project(p)).coords[0])
            corner = "roadside" in tags or net.tag[target[k]] == "roadside"
            if done >= (3 if "roadside" in tags else 1):
                break
            if any(np.hypot(*(q - v)) < 6 for v in side) or (dist > 0.02 and not w.free(P[i], q, streets=not corner)):
                continue
            q = net.split_at(target[k], lines[k].project(p))
            if np.hypot(*(q - P[i])) > 0.02:
                y = None
                if tags & {"pier", "bridge"} and net.y[own[i]] is not None:
                    e = own[i]
                    y = [net.y[e][0 if np.hypot(*(net.xy[e][0] - P[i])) < 0.1 else -1], w.ground(q)]
                net.add([P[i], q], "path", 1.5, y=y, tag="link")
            side.append(q)
            done += 1
        count["to a line" if done else "nothing near"] += 1
    stats["joins"] = {k: int(v) for k, v in sorted(count.items())}


# ---- beaches and squares

def beaches(ctx, w, net, stats):
    t = geom.load_raw(ctx.raw("base_land"), ["class"], classes=["beach"])
    sand = geom.polygons(shapely.make_valid(t["geometry"]))
    sand = sorted((g for g in sand if g.area > 300), key=lambda g: g.bounds)
    index = [i for i, k in enumerate(net.tag) if k in ("way", "pavement", "roadside", "link", "around") and net.y[i] is None]
    lines = net.geoms(index)
    tree, km, linked = shapely.STRtree(lines), 0.0, 0
    for g in sand:
        r = np.asarray(shapely.minimum_rotated_rectangle(g).exterior.coords)
        u, v = r[1] - r[0], r[2] - r[1]
        if np.hypot(*u) < np.hypot(*v):
            u, v, r = v, u, r[1:]
        L, W = np.hypot(*u), np.hypot(*v)
        n = max(2, int(round(L / 25)))
        pts = []
        for f in (np.arange(n) + 0.5) / n:
            o = r[0] + u * f
            cut = [p for p in shapely.get_parts(shapely.intersection(g, shapely.LineString([o - v * 0.05, o + v * 1.05]))) if p.length > 3]
            s = [q for p in cut for q in shapely.get_coordinates(shapely.line_interpolate_point(p, np.linspace(0.15, 0.85, 8), normalized=True))
                 if not w.wet(q) and not w.hits_building(shapely.Point(q).buffer(1))]
            if s:                                           # the middle of the dry sand
                pts.append(np.mean(s, axis=0) if len(s) > 1 and g.buffer(1).contains(shapely.Point(np.mean(s, axis=0))) else s[len(s) // 2])
        chain = [[]]
        for p in pts:
            if chain[-1] and (not w.free(chain[-1][-1], p) or not g.buffer(4).contains(shapely.LineString([chain[-1][-1], p]))):
                chain.append([])
            chain[-1].append(p)
        for c in filter(None, chain):
            if len(c) == 1:
                c = [c[0], c[0] + u / L * 4]
                if not w.free(*c):
                    continue
            m = net.add(c, "beach", 6.0, tag="beach")
            if m < 0:
                continue
            me = shapely.LineString(net.xy[m])
            km += me.length
            last = None
            for s in np.arange(0, me.length + 1, max(12.5, me.length / max(1, round(me.length / 25)))):
                p = me.interpolate(min(s, me.length))
                if last is not None and s - last < 70:
                    continue
                near = sorted((lines[k].distance(p), int(k)) for k in tree.query(p, predicate="dwithin", distance=70))
                for dist, k in near[:12]:
                    q = np.asarray(lines[k].interpolate(lines[k].project(p)).coords[0])
                    if w.free(np.asarray(p.coords[0]), q) and not w.wet((q + np.asarray(p.coords[0])) / 2):
                        q = net.split_at(index[k], lines[k].project(p))
                        a = net.split_at(m, s)
                        net.add([a, q], "beach", 3.0, tag="link")
                        last, linked = s, linked + 1
                        break
    stats["beach km"], stats["ways onto beaches"] = round(km / 1000, 2), linked


def squares(ctx, w, net, stats):
    """A star of walks over squares whose inside no mapped way crosses."""
    t = geom.load_raw(ctx.raw("base_land_use"), ["class"], classes=["plaza", "pedestrian"])
    index = [i for i, k in enumerate(net.tag) if k in ("way", "pavement") and net.y[i] is None]
    lines = net.geoms(index)
    tree, stars = shapely.STRtree(lines), 0
    for g in sorted(geom.polygons(shapely.make_valid(t["geometry"])), key=lambda g: g.bounds):
        if g.area < 150 or 2 * g.area / g.length < 5:
            continue
        near = tree.query(g, predicate="dwithin", distance=3.0)
        body = shapely.difference(g, shapely.union_all(shapely.buffer(w.solid[w.walls.query(g, predicate="intersects")], 1.0)))
        if body.is_empty or shapely.length(shapely.intersection(shapely.union_all(lines[near]), g.buffer(-4))) > np.sqrt(g.area):
            continue
        big = max(geom.polygons([body]), key=lambda p: p.area)
        c = np.asarray(shapely.maximum_inscribed_circle(big, 0.5).coords[0])
        got = []
        for dist, k in sorted((lines[k].distance(shapely.Point(c)), int(k)) for k in near):
            s = lines[k].project(shapely.Point(c))
            q = np.asarray(lines[k].interpolate(s).coords[0])
            if len(got) >= 6 or any(np.hypot(*(q - v)) < 8 for v in got) or not w.free(c, q) \
                    or not g.buffer(4).contains(shapely.LineString([c, q])):
                continue
            net.add([c, net.split_at(index[k], s)], "plaza", 4.0, tag="plaza")
            got.append(q)
        stars += len(got) > 0
    stats["squares crossed"] = stars


# ---- the graph

def build(ctx, w, net, stats):
    """Splits the lines, merges nodes, drops specks and walks through buildings, writes the records."""
    xy, y, kind, width, ref, tag = [], [], [], [], [], []
    for i, c in enumerate(net.xy):
        cum = geom.cumlen(c)
        at = [0.0]
        for s in sorted(net.cuts[i]):
            if s - at[-1] > 0.3 and cum[-1] - s > 0.3:
                at.append(s)
        at.append(cum[-1])
        for a, b in zip(at, at[1:]):
            p = geom.substring(c, a, b, cum) if len(at) > 2 else c
            xy.append(p)
            y.append(None if net.y[i] is None else np.interp(geom.cumlen(p) + a, cum, net.y[i]))
            kind.append(net.kind[i])
            width.append(net.width[i])
            ref.append(net.ref[i])
            tag.append(net.tag[i])
    E = len(xy)
    ends = np.array([p for c in xy for p in (c[0], c[-1])])
    lift = np.array([v for q in y for v in ((np.nan, np.nan) if q is None else (q[0], q[-1]))])
    pairs = np.array(sorted(cKDTree(ends).query_pairs(0.35))).reshape(-1, 2)
    if len(pairs):                                          # a bridge does not meet what passes under it
        gy = np.where(np.isnan(lift), raster.height_at(w.height, ends[:, 0], ends[:, 1]), lift)
        pairs = pairs[np.abs(gy[pairs[:, 0]] - gy[pairs[:, 1]]) < 1.5]
    _, node = csgraph.connected_components(sparse.coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(2 * E, 2 * E)), directed=False)
    n = node.max() + 1
    at = np.column_stack([np.bincount(node, ends[:, k]) / np.bincount(node) for k in (0, 1)])
    a, b = node[0::2], node[1::2]
    keep, seen, wall = np.ones(E, bool), {}, 0
    for i in range(E):
        xy[i] = xy[i].copy()
        xy[i][0], xy[i][-1] = at[a[i]], at[b[i]]
        g = shapely.LineString(xy[i])
        if a[i] == b[i] and (len(xy[i]) < 4 or g.length < 8):
            keep[i] = False
        elif a[i] != b[i]:
            k = (min(a[i], b[i]), max(a[i], b[i]), round(g.length))
            if k in seen and shapely.hausdorff_distance(shapely.LineString(xy[seen[k]]), g) < 1.0 and ref[i] is None:
                keep[i] = False                             # the same walk twice
            else:
                seen.setdefault(k, i)
        if keep[i] and w.hits_building(g) and y[i] is None:
            inside = shapely.length(shapely.intersection(g, shapely.union_all(w.solid[w.walls.query(g, predicate="intersects")])))
            if inside > 0.5:
                keep[i], wall = False, wall + 1
    a, b, n = _loops(xy, y, kind, width, ref, tag, a, b, n, keep)
    keep = np.concatenate([keep, np.ones(len(xy) - len(keep), bool)])
    at = np.vstack([at, np.array([xy[i][0] for i in range(E, len(xy))]).reshape(-1, 2)])
    length = np.array([geom.cumlen(c)[-1] for c in xy])
    # leave out specks
    def parts():
        m = sparse.coo_matrix((np.ones(keep.sum()), (a[keep], b[keep])), shape=(n, n))
        _, lab = csgraph.connected_components(m, directed=False)
        return lab, np.bincount(lab[a[keep]], length[keep], minlength=lab.max() + 1)
    lab, size = parts()
    speck = keep & (size[lab[a]] < KEEP)
    keep &= ~speck
    # stubs of a few metres that lead nowhere
    for _ in range(3):
        deg = np.bincount(np.concatenate([a[keep], b[keep]]), minlength=n)
        stub = keep & (length < 3.0) & ((deg[a] == 1) | (deg[b] == 1)) & np.array([r is None for r in ref])
        keep &= ~stub
    lab, size = parts()
    keep = _outside(xy, keep)
    idx = np.flatnonzero(keep)
    q = world.qk(at, 10)
    first = {}
    for v in sorted(set(a[idx]) | set(b[idx])):             # two nodes on one decimetre: step aside
        while tuple(q[v]) in first:
            q[v][0] += 1
        first[tuple(q[v])] = v
    at = q / 10
    used = sorted(set(a[idx]) | set(b[idx]))
    records.write(ctx, "path_nodes", {"key": [f"p{v}" for v in used], "x": at[used, 0], "z": at[used, 1]})
    lines, yy = [], []
    for i in idx:
        c = xy[i].copy()
        c[0], c[-1] = at[a[i]], at[b[i]]
        lines.append(shapely.LineString(c))
        yy.append(None if y[i] is None else [float(v) for v in y[i]])
    stats["edges over a slab along the water"] = on_quays(ctx, w, lines, yy, [kind[i] for i in idx])
    records.write(ctx, "path_edges", {
        "a": [f"p{a[i]}" for i in idx], "b": [f"p{b[i]}" for i in idx], "geom": np.array(lines, object), "kind": [kind[i] for i in idx],
        "width": [float(np.clip(width[i], 0.8, 12)) for i in idx], "crossing": [ref[i] for i in idx], "y": yy})
    table.save(ctx.out / "edges.parquet", {
        "geom": np.array(lines, object), "kind": [kind[i] for i in idx], "width": np.array([width[i] for i in idx]),
        "source": [tag[i] for i in idx], "component": lab[a[idx]].astype(np.int64), "a": a[idx].astype(np.int64), "b": b[idx].astype(np.int64)})
    report(w, stats, lines, [kind[i] for i in idx], [tag[i] for i in idx], lab[a[idx]], length[idx], wall, ctx)


def on_quays(ctx, w, lines, yy, kind):
    """Walks along a quay road that `grade` has put on a slab: the ground under the slab falls to the water,
    so they get heights of their own, those of the slab. Changes the lists; returns how many."""
    d = table.load(ctx.dep("grade") / "decks.parquet")
    pick = np.flatnonzero((d["kind"] == "road") & (np.asarray(d["row"]) < 0))
    slabs = shapely.buffer(d["geom"][pick], np.asarray(d["width"], float)[pick] / 2 + 0.3, cap_style="flat")
    count = 0
    for i in np.unique(shapely.STRtree(slabs).query(np.array(lines, object), predicate="intersects")[0]):
        if yy[i] is not None or kind[i] == "crossing":
            continue
        c = np.asarray(shapely.segmentize(lines[i], 1.5).coords)
        ground = raster.height_at(w.height, c[:, 0], c[:, 1]) + (0.12 if kind[i] == "pavement" else 0.0)
        top = ground.copy()
        for k, slab in zip(pick, slabs):
            on = np.flatnonzero(shapely.intersects(slab, shapely.points(c)))
            line = d["geom"][k]
            along = geom.cumlen(np.asarray(line.coords))
            top[on] = np.maximum(top[on], np.interp(shapely.line_locate_point(line, shapely.points(c[on])), along, np.asarray(d["y"][k], float)))
        if (top - ground).max(initial=0.0) > 0.3:
            lines[i], yy[i] = shapely.LineString(c), top.tolist()
            count += 1
    return count


def _loops(xy, y, kind, width, ref, tag, a, b, n, keep):
    """An edge may not start and end in one node: cut loops in the middle."""
    a, b = list(a), list(b)
    for i in np.flatnonzero(keep):
        if a[i] != b[i]:
            continue
        cum = geom.cumlen(xy[i])
        half, whole = cum[-1] / 2, xy[i]
        for col, v in ((kind, kind[i]), (width, width[i]), (ref, ref[i]), (tag, tag[i])):
            col.append(v)
        xy.append(geom.substring(whole, half, cum[-1], cum))
        y.append(None if y[i] is None else np.interp(geom.cumlen(xy[-1]) + half, cum, y[i]))
        xy[i] = geom.substring(whole, 0, half, cum)
        y[i] = None if y[i] is None else np.interp(geom.cumlen(xy[i]), cum, y[i])
        a.append(n)
        b.append(b[i])
        b[i] = n
        n += 1
    return np.array(a), np.array(b), n


def _outside(xy, keep):
    for i in np.flatnonzero(keep):
        c = xy[i]
        if c[:, 0].min() < world.X_MIN or c[:, 0].max() > world.X_MAX or c[:, 1].min() < world.Z_MIN or c[:, 1].max() > world.Z_MAX:
            keep[i] = False
    return keep


def report(w, stats, lines, kind, tag, lab, length, wall, ctx):
    km = collections.Counter()
    for k, L in zip(kind, length):
        km[k] += L
    size = collections.Counter()
    for c, L in zip(lab, length):
        size[int(c)] += L
    top = size.most_common(8)
    mid = shapely.get_coordinates(shapely.line_interpolate_point(np.array(lines, object), 0.5, normalized=True))
    stats["edges"], stats["dropped for a building"] = len(lines), wall
    stats["km"] = {k: round(v / 1000, 1) for k, v in sorted(km.items())}
    stats["components"] = {"count": len(size), "largest share": round(top[0][1] / sum(size.values()), 4),
                           "next": [{"km": round(v / 1000, 2), "at": [int(x) for x in np.round(mid[np.flatnonzero(lab == c)[0]])]} for c, v in top[1:]]}
    towns = {"Cascais": (-100, 100, 1500), "Estoril": (1700, -600, 1000), "São João": (2950, -250, 700), "São Pedro": (4200, 300, 700),
             "Parede": (5500, 900, 900), "Alcabideche": (953, -3700, 700), "Birre": (-2336, -1721, 800), "Tires": (6000, -1600, 700)}
    stats["towns"] = {}
    for name, (x, z, r) in towns.items():
        m = np.hypot(mid[:, 0] - x, mid[:, 1] - z) < r
        c = collections.Counter()
        for q, L in zip(lab[m], length[m]):
            c[int(q)] += L
        stats["towns"][name] = {"km": round(length[m].sum() / 1000, 1), "largest component": round(c.most_common(1)[0][1] / length[m].sum(), 4)}
    # pavements where the streets stage has them
    t = table.load(ctx.dep("streets") / "sides.parquet")
    pave = shapely.STRtree(np.array([g for g, k in zip(lines, kind) if k in ("pavement", "crossing")], object))
    got = total = 0.0
    for i, side, s0, s1 in zip(t["edge"], t["side"], t["s0"], t["s1"]):
        c = np.asarray(w.e["geom"][int(i)].coords)
        cum = geom.cumlen(c)
        s = np.arange(s0 + min(1.0, (s1 - s0) / 2), s1, 4.0)
        d = np.array([geom.direction_at(c, v, cum) for v in s])
        p = geom.point_at(c, s, cum) + np.column_stack([-d[:, 1], d[:, 0]]) * (w.half[int(i)] + 1) * (1 if side == "right" else -1)
        hit = np.unique(pave.query(shapely.points(p), predicate="dwithin", distance=2.0)[0])
        total += s1 - s0
        got += (s1 - s0) * len(hit) / len(s)
    stats["pavement sides walked"] = round(got / total, 4)
    solid = [i for i, g in enumerate(lines) if w.hits_building(g)]
    # the lines are rounded to 0.1 m at every node: one that brushes a wall (0.15 m, as in qa.py) does not run through it
    bad = [i for i in solid if shapely.length(shapely.intersection(lines[i], shapely.buffer(
        shapely.union_all(w.solid[w.walls.query(lines[i], predicate="intersects")]), -0.15))) > 0.8]
    check(not bad, f"{len(bad)} path edges run through buildings, first at {mid[bad[:3]].tolist() if bad else ''}")
    check(stats["pavement sides walked"] > 0.97, f"only {stats['pavement sides walked']:.3f} of the pavement sides have a path")

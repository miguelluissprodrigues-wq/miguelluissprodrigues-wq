"""Shared by the stages parking, props, barriers and trees: spatial tests, the street frame, the graph records.

Not a stage. World metres, coordinates (x, z). Right of a direction (dx, dz) is (-dz, dx).
"""
import numpy as np
import shapely

from common import geom, rng, table

URBAN = ("primary", "secondary", "tertiary", "unclassified", "residential", "livingStreet")


# ---------------------------------------------------------------- geometry sets

def split(geoms, size=48.0, max_vertices=60):
    """Cut large geometries at grid lines until each piece is small. Returns an array of pieces."""
    todo = shapely.get_parts(np.asarray(geoms, dtype=object))
    todo = todo[~shapely.is_empty(todo)]
    done = []
    while len(todo):
        b = shapely.bounds(todo)
        w, h = b[:, 2] - b[:, 0], b[:, 3] - b[:, 1]
        big = (np.maximum(w, h) > size) & (shapely.get_num_coordinates(todo) > max_vertices)
        done.append(todo[~big])
        todo, b, w, h = todo[big], b[big], w[big], h[big]
        if not len(todo):
            break
        mx, mz = (b[:, 0] + b[:, 2]) / 2, (b[:, 1] + b[:, 3]) / 2
        wide = w >= h
        one = shapely.box(b[:, 0], b[:, 1], np.where(wide, mx, b[:, 2]), np.where(wide, b[:, 3], mz))
        two = shapely.box(np.where(wide, mx, b[:, 0]), np.where(wide, b[:, 1], mz), b[:, 2], b[:, 3])
        parts = shapely.get_parts(np.concatenate([shapely.intersection(todo, one), shapely.intersection(todo, two)]))
        dim = shapely.get_dimensions(todo).max()
        todo = parts[(shapely.get_dimensions(parts) == dim) & ~shapely.is_empty(parts)]
    return np.concatenate(done) if done else np.empty(0, dtype=object)


class Field:
    """A set of geometries for fast tests of many points or shapes."""

    def __init__(self, geoms, cut=True):
        g = np.asarray(geoms, dtype=object)
        self.g = split(g) if cut and len(g) else g
        self.tree = shapely.STRtree(self.g)

    def near(self, shapes, d=0.0):
        """Which shapes come within d (scalar or per shape) of the set."""
        shapes = np.asarray(shapes, dtype=object)
        out = np.zeros(len(shapes), bool)
        if len(self.g) and len(shapes):
            if np.ndim(d) == 0 and d <= 0:
                hit = self.tree.query(shapes, "intersects")[0]
            else:
                hit = self.tree.query(shapes, "dwithin", distance=np.broadcast_to(np.asarray(d, float), len(shapes)))[0]
            out[hit] = True
        return out

    def nearest(self, shapes, limit):
        """(index into self.g or -1, distance or inf) of the nearest member within limit."""
        shapes = np.asarray(shapes, dtype=object)
        idx, dist = np.full(len(shapes), -1), np.full(len(shapes), np.inf)
        if len(self.g) and len(shapes):
            (i, j), d = self.tree.query_nearest(shapes, max_distance=limit, return_distance=True, all_matches=False)
            idx[i], dist[i] = j, d
        return idx, dist


def pts(xz):
    xz = np.asarray(xz, dtype=float).reshape(-1, 2)
    return shapely.points(xz) if len(xz) else np.empty(0, dtype=object)


def forward(h):
    h = np.radians(h)
    return np.stack([np.sin(h), -np.cos(h)], axis=-1)


def right(h):
    h = np.radians(h)
    return np.stack([np.cos(h), np.sin(h)], axis=-1)


def heading(d):
    """Compass bearing in degrees of direction vectors (..., 2)."""
    d = np.asarray(d, dtype=float)
    return np.degrees(np.arctan2(d[..., 0], -d[..., 1])) % 360


def rects(xz, h, length, width):
    """Rectangles centred at xz, `length` along heading h, `width` across."""
    xz = np.asarray(xz, dtype=float).reshape(-1, 2)
    f = forward(np.asarray(h, float)) * (np.broadcast_to(length, len(xz)) / 2)[:, None]
    r = right(np.asarray(h, float)) * (np.broadcast_to(width, len(xz)) / 2)[:, None]
    c = np.stack([xz + f + r, xz + f - r, xz - f - r, xz - f + r, xz + f + r], axis=1)
    return shapely.polygons(c) if len(xz) else np.empty(0, dtype=object)


def keep_apart(shapes, order=None, gap=0.0):
    """Greedy choice: mask of shapes that do not come within gap of one kept before (in `order`)."""
    shapes = np.asarray(shapes, dtype=object)
    n = len(shapes)
    rank = np.empty(n, dtype=np.int64)
    rank[np.arange(n) if order is None else order] = np.arange(n)
    if not n:
        return np.zeros(0, bool)
    tree = shapely.STRtree(shapes)
    a, b = tree.query(shapes, "dwithin", distance=gap) if gap > 0 else tree.query(shapes, "intersects")
    m = rank[b] < rank[a]
    a, b = a[m], b[m]
    k = np.lexsort((b, a))
    a, b = a[k], b[k]
    start = np.searchsorted(a, np.arange(n + 1))
    keep = np.zeros(n, bool)
    for i in np.argsort(rank, kind="stable"):
        keep[i] = not keep[b[start[i]:start[i + 1]]].any()
    return keep


def dm(xz):
    """Integer decimetre columns of positions, the key of every hashed choice."""
    q = np.floor(np.asarray(xz, dtype=float).reshape(-1, 2) * 10 + 0.5).astype(np.int64)
    return q[:, 0], q[:, 1]


def dice(xz, salt):
    """Uniform 0...1 per position."""
    a, b = dm(xz)
    return rng.unit(a, b, np.full(len(a), salt))


def text_dice(texts, salt):
    """Uniform 0...1 per text."""
    return np.array([rng.hash32(rng.hash_string(t), salt) / 4294967296.0 for t in texts])


def cut_out(spans, holes):
    """Intervals minus intervals; lists of (s0, s1)."""
    for h0, h1 in holes:
        nxt = []
        for a, b in spans:
            if h1 <= a or h0 >= b:
                nxt.append((a, b))
                continue
            if h0 > a:
                nxt.append((a, h0))
            if h1 < b:
                nxt.append((h1, b))
        spans = nxt
    return spans


def group(keys, n):
    """Row lists per key 0...n-1."""
    order = np.argsort(keys, kind="stable")
    start = np.searchsorted(np.asarray(keys)[order], np.arange(n + 1))
    return [order[start[i]:start[i + 1]] for i in range(n)]


# ---------------------------------------------------------------- streets

class Net:
    """Road edges with their street sections. An edge is a row of roads/edges.parquet."""

    def __init__(self, ctx):
        e = table.load(ctx.dep("roads") / "edges.parquet")
        s = table.load(ctx.dep("streets") / "edges.parquet")
        self.e, self.n = e, len(e["key"])
        self.key, self.geom, self.cls, self.length = e["key"], e["geom"], e["cls"], np.asarray(e["length"], float)
        self.half, self.raised = np.asarray(s["half"], float), np.asarray(s["raised"], bool)
        self.width = np.asarray(e["width"], float)
        self.clear0, self.clear1 = np.asarray(s["clear0"], float), np.asarray(s["clear1"], float)
        self.flags = np.array([set(f.split()) for f in e["flags"]], dtype=object)
        self.oneway = self.flag("oneway")
        self.row = {k: i for i, k in enumerate(self.key)}
        self.sides = table.load(ctx.dep("streets") / "sides.parquet")
        # pavement width per edge and side, 0 = none
        self.by_side = {}
        for i, (g, sd) in enumerate(zip(self.sides["edge"], self.sides["side"])):
            self.by_side.setdefault((int(g), 1 if sd == "right" else -1), []).append(
                (float(self.sides["s0"][i]), float(self.sides["s1"][i]), float(self.sides["width"][i])))

    def flag(self, name):
        return np.array([name in f for f in self.flags])

    def is_class(self, names):
        return np.isin(self.cls.astype(str), list(names))

    def frame(self, edge, s):
        """(points, unit directions a->b) at arc lengths s of edges; arrays."""
        g, s = self.geom[edge], np.asarray(s, dtype=float)
        ln = self.length[edge]
        s = np.clip(s, 0, ln)
        d = np.minimum(0.5, ln / 2)
        p0 = shapely.get_coordinates(shapely.line_interpolate_point(g, np.maximum(s - d, 0)))
        p1 = shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(s + d, ln)))
        v = p1 - p0
        v /= np.maximum(np.hypot(*v.T), 1e-9)[:, None]
        return shapely.get_coordinates(shapely.line_interpolate_point(g, s)), v

    def at(self, edge, s, o):
        """Position at lateral offset o (positive right of a->b), and the direction a->b."""
        p, d = self.frame(edge, s)
        return p + np.asarray(o, float)[:, None] * np.column_stack([-d[:, 1], d[:, 0]]), d

    def pavement(self, edge, side, s):
        """Pavement width beside (edge, side) at s; 0 where there is none."""
        for a, b, w in self.by_side.get((int(edge), int(side)), ()):
            if a <= s <= b:
                return w
        return 0.0

    def walk_lines(self):
        """Middle lines of the raised pavements (used until graph_paths has output)."""
        t, out = self.sides, []
        for i in range(len(t["edge"])):
            e, s0, s1 = int(t["edge"][i]), float(t["s0"][i]), float(t["s1"][i])
            if s1 - s0 < 1:
                continue
            o = (self.half[e] + t["width"][i] / 2) * (1 if t["side"][i] == "right" else -1)
            s = np.linspace(s0, s1, max(2, int((s1 - s0) / 4) + 1))
            c = shapely.get_coordinates(self.geom[e])
            cum = geom.cumlen(c)
            p = geom.point_at(c, s, cum)
            d = np.array([geom.direction_at(c, v, cum) for v in s])
            out.append(shapely.linestrings(p + o * np.column_stack([-d[:, 1], d[:, 0]])))
        return np.array(out, dtype=object)


def strokes(net, use):
    """Chains of edges that go on straight: lists of (edge, forward)."""
    ai, bi = net.e["ai"], net.e["bi"]
    ends = {}
    ds = np.minimum(6.0, net.length)
    p0 = shapely.get_coordinates(shapely.line_interpolate_point(net.geom, 0))
    pa = shapely.get_coordinates(shapely.line_interpolate_point(net.geom, ds)) - p0
    p1 = shapely.get_coordinates(shapely.line_interpolate_point(net.geom, net.length))
    pb = shapely.get_coordinates(shapely.line_interpolate_point(net.geom, net.length - ds)) - p1
    for e in use:
        ends.setdefault(int(ai[e]), []).append((int(e), 0, pa[e] / max(np.hypot(*pa[e]), 1e-9)))
        ends.setdefault(int(bi[e]), []).append((int(e), 1, pb[e] / max(np.hypot(*pb[e]), 1e-9)))
    link = {}
    for node in sorted(ends):
        arm = ends[node]
        pairs = []
        for i in range(len(arm)):
            for j in range(i + 1, len(arm)):
                (e, a, u), (f, b, v) = arm[i], arm[j]
                if e == f:
                    continue
                turn = float(u @ v)                       # -1 = straight on
                same = net.e["name"][e] is not None and net.e["name"][e] == net.e["name"][f]
                if turn < (0.0 if same else -0.7) or len(arm) == 2:
                    pairs.append((turn - 0.6 * same, e, a, f, b))
        used = set()
        for _, e, a, f, b in sorted(pairs):
            if (e, a) not in used and (f, b) not in used:
                used |= {(e, a), (f, b)}
                link[e, a], link[f, b] = (f, b), (e, a)
    out, seen = [], set()

    def walk(e, a):
        """Leave e through end 1-a, following links."""
        chain = []
        while e not in seen:
            seen.add(e)
            chain.append((e, a == 0))
            nxt = link.get((e, 1 - a))
            if nxt is None:
                break
            e, a = nxt
        return chain
    for e in use:
        e = int(e)
        for a in (0, 1):
            if e not in seen and (e, a) not in link:
                out.append(walk(e, a))
    for e in use:
        if int(e) not in seen:
            out.append(walk(int(e), 0))
    return out


def carriageway(ctx):
    """Every surface that vehicles drive on (all of streets/areas except the pavement)."""
    t = table.load(ctx.dep("streets") / "areas.parquet")
    pave = t["cls"].astype(str) == "pavement"
    return t["geom"][~pave], t["geom"][pave]


def footprints(ctx):
    t = table.load(ctx.dep("buildings") / "footprints.parquet")
    t["solid"] = t["kind"].astype(str) != "canopy"
    return t


def deck_areas(ctx):
    """Slabs of all decks (grade/decks.parquet) as polygons, with the table."""
    t = table.load(ctx.dep("grade") / "decks.parquet")
    return shapely.buffer(t["geom"], np.asarray(t["width"], float) / 2, cap_style="flat"), t


def walks(ctx, net):
    """Centre lines people walk on: path edges when graph_paths has output, else ways and pavements."""
    from common import records
    if ctx.has("graph_paths") and records.has(ctx.dep("graph_paths"), "path_edges"):
        t = records.read(ctx.dep("graph_paths"), "path_edges")
        return t["geom"], t["kind"].astype(str), True
    w = table.load(ctx.dep("roads") / "ways.parquet")
    ok = np.array([a >= 0 and not b for a, b in zip(w["level"], w["underpass"])])
    pv = net.walk_lines()
    return (np.concatenate([w["geom"][ok], pv]),
            np.concatenate([w["cls"][ok].astype(str), np.full(len(pv), "pavement")]), False)


# ---------------------------------------------------------------- raw map features

def tags(row):
    return dict(row or ())


def raw(ctx, key, classes, extra=()):
    """Raw features of the given classes on the ground, with `tag` = dict of source tags."""
    t = geom.load_raw(ctx.raw(key), ("class", "level", "source_tags", *extra), 0, classes=classes)
    t["tag"] = np.empty(len(t["id"]), dtype=object)
    for i, v in enumerate(t["source_tags"]):
        t["tag"][i] = tags(v)
    ok = np.array([(v or 0) == 0 for v in t["level"]], bool)
    t = table.take(t, ok)
    return table.take(t, np.argsort(t["id"].astype(str), kind="stable"))


def water(ctx):
    """Fresh water, pools and streams as polygons (the sea is the raster and `sea_area`)."""
    t = geom.load_raw(ctx.raw("base_water"), ("class", "subtype"), 0)
    ty, cls = shapely.get_type_id(t["geometry"]), t["class"].astype(str)
    area = np.isin(ty, (3, 6)) & (cls != "ocean")
    line = np.isin(ty, (1, 5)) & np.isin(cls, ("stream", "river", "canal", "ditch", "drain"))
    return np.concatenate([t["geometry"][area], shapely.buffer(t["geometry"][line], 1.0)])


def sea_area(ctx):
    t = geom.load_raw(ctx.raw("base_water"), ("class",), 0, classes=["ocean"])
    return t["geometry"]


def anchors(ctx):
    """Polygons to keep free for `places`: round its anchors, its venues with their whole plots, its props.

    Empty until `places` has output.
    """
    from common import records
    out = []
    if ctx.has("places"):
        d = ctx.dep("places")
        if records.has(d, "anchors"):
            t = records.read(d, "anchors")
            keep = np.array([i.split(".")[0] in ("spawn", "respawn", "meet", "activity") for i in t["id"]], bool)
            out.append(shapely.buffer(pts(np.column_stack([t["x"], t["z"]])[keep]), 2.3))
        if records.has(d, "bld"):
            out.append(shapely.buffer(records.read(d, "bld")["geom"], 2.0))
        if records.has(d, "barriers"):
            out.append(shapely.buffer(records.read(d, "barriers")["geom"], 0.8))
        if (d / "plots.parquet").exists():
            out.append(shapely.buffer(table.load(d / "plots.parquet")["geom"], 0.5))
        if records.has(d, "props"):
            t = records.read(d, "props")
            out.append(shapely.buffer(pts(np.column_stack([t["x"], t["z"]])), 1.2))
    return np.concatenate(out) if out else np.empty(0, dtype=object)


# ---------------------------------------------------------------- the road graph's records

def graph(ctx, net):
    """Controls, signals, crossings and bus stops as tables with `edge` = row of roads/edges.parquet.

    From graph_roads when it has output; otherwise crossings, stops and controls are derived from
    the map with the same snapping rules, and there are no signals.
    """
    from common import records
    if ctx.has("graph_roads"):
        d = ctx.dep("graph_roads")

        def read(name):
            t = records.read(d, name) if records.has(d, name) else None
            if t is not None and "edge" in t:
                t["edge"] = np.array([net.row[k] for k in t["edge"]], dtype=np.int64)
            if t is not None and "flags" in t:
                t["flags"] = np.array([set((f if isinstance(f, str) else " ".join(f)).split()) if f is not None else set()
                                       for f in t["flags"]], dtype=object)
            return t
        out = {k: read("road_" + k) for k in ("controls", "signals", "signal_approaches", "crossings", "bus_stops", "nodes")}
        out["from"] = "graph_roads"
        for k, need in (("crossings", "flags"), ("bus_stops", "flags")):
            if out[k] is not None and need not in out[k]:
                out[k][need] = np.array([set() for _ in out[k]["edge"]], dtype=object)
        return out
    c = table.load(ctx.dep("roads") / "crossings.parquet")
    flags = np.empty(len(c["edge"]), dtype=object)
    for i, (f, x) in enumerate(zip(c["flags"], c["crosses"])):
        flags[i] = set((f or "").split())
    use = np.asarray(c["crosses"], bool)
    crossings = {"key": np.arange(len(use)).astype(str)[use], "edge": np.asarray(c["edge"])[use],
                 "s": np.asarray(c["s"], float)[use], "flags": flags[use]}
    drive = np.flatnonzero(~net.flag("circuit") & ~net.raised)
    tree = shapely.STRtree(net.geom[drive])

    def snap(t, limit):
        (i, j), _ = tree.query_nearest(t["geometry"], max_distance=limit, return_distance=True, all_matches=False)
        e = drive[j]
        return i, e, shapely.line_locate_point(net.geom[e], t["geometry"][i])
    b = raw(ctx, "base_infrastructure", ["bus_stop"])
    i, e, s = snap(b, 15)
    p, d = net.frame(e, s)
    v = shapely.get_coordinates(b["geometry"][i]) - p
    left = v[:, 0] * -d[:, 1] + v[:, 1] * d[:, 0] < 0
    fl = np.empty(len(i), dtype=object)
    for k in range(len(i)):
        fl[k] = ({"left"} if left[k] and not net.oneway[e[k]] else set()) | (
            {"shelter"} if b["tag"][i[k]].get("shelter") == "yes" else set())
    stops = {"edge": e, "s": s, "flags": fl}
    g = raw(ctx, "base_infrastructure", ["give_way", "stop"])
    i, e, s = snap(g, 3)
    dr = []
    for k in range(len(i)):
        way = g["tag"][i[k]].get("direction")
        dr.append(0 if net.oneway[e[k]] else {"forward": 0, "backward": 1}.get(way, int(s[k] < net.length[e[k]] / 2)))
    controls = {"edge": e, "s": s, "dir": np.array(dr), "kind": np.where(g["class"][i] == "stop", "stop", "giveWay")}
    return {"from": "roads", "controls": controls, "signals": None, "signal_approaches": None, "crossings": crossings,
            "bus_stops": stops, "nodes": None}

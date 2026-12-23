"""Road and rail profiles, graded terrain, decks: DESIGN §5.8 and §5.2 step 4. Outputs: grade.md."""
import dataclasses
import heapq
import json

import numpy as np
import scipy.ndimage as ndi
import scipy.sparse as sp
import scipy.sparse.linalg as spla
import shapely
from scipy.spatial import cKDTree

from common import classes, geom, raster, records, table, world
from common.separation import CLEAR_FOOTBRIDGE
from common.stage import check

NAME = "grade"
DEPS = ["fetch", "roads", "terrain_base", "streets"]
OVERRIDES = []

# --- profiles
STEP = 5.0                       # m between profile points
WEIGHT = {"motorway": 10.0, "rail": 10.0, "circuit": 10.0, "primary": 3.0}      # others 1
GRADE = {"rail": 0.04, "walk": 0.12}      # roads: classes.roadClass[].gradeMax
SMOOTH = 10.0 ** 4               # m4: curvature of offsets counts like an offset over 10 m
KINK = 2500.0                    # m4: the same for the bend where an approach meets a deck
LEVEL = 60.0                     # weight of "equal height" between carriageways side by side
YIELD_GRADE = 1500.0             # price per metre of height beyond the grade limit ...
YIELD_RISE = 60000.0             # ... rising by this per unit of excess grade, so that excess spreads out
ROUNDS = 7
CLEAR_MARGIN = 0.2              # m on top of every required clearance
WALK_REACH = 60.0                # m of a footway graded on each side of a bridge over it
APART = 60.0                     # m along the approach that are not levelled with the way below
TWIN = 15.0                      # m of a deck from its abutment that are levelled with a deck beside it
# --- terrain
FLAT = 3.0                       # m beside a carriageway at its height
CLOSE, ROOM = 4.0, 10.0          # m from an abutment to the way below: too close; what it is brought to
END_WEIGHT = 200.0               # m of road that the free end of a slab on a quay counts for: it stays at the quay's height
WET, WET_PAD = 0.3, 8.0          # share of sea nodes in the height of a carriageway that asks for a deck; m added
BLEND_MIN, BLEND_MAX, BLEND_SLOPE = 12.0, 32.0, 2.0
FOOT, FOOT_DEPTH = 7.1, 2.5      # m: sea nodes this near the coast get as steep as the land beside them, down to this
STILL_WATER = ("swimming_pool", "reflecting_pool", "lake", "pond", "basin", "reservoir", "water")
SHORE_KEPT = 12.0                # m from the coast where a pool does not move the ground round it
POOL_BANK = 0.1                  # slope at which the ground round a levelled pool returns to its own height
POOL_SHIFT = 1.0                 # m a pool moves to the height of a street that shares its triangles
QUAY_RISE = 4.0                  # m that a slab along the water may lie above the ground it replaces
SHORT_SLAB, SHORT_GRADE = 15.0, 5.0   # a deck on the arm of a junction is a few metres long: metres, percent
DECK_GRADE = 2.0                 # percent by which a short slab may exceed the grade limit of its class
SLAB_TOLERANCE = 0.15            # m of terrain above the surface of a deck: the check at the end
ACROSS = (-1.0, -0.5, 0.0, 0.5, 1.0)
SLAB_STEP, CAP_RHO = 1.25, 2.0   # m between the places where the terrain is held under a slab; its solver's step
HOLD, HOLD_LOWER = 2.0, 4.4      # weight of ways within 20 m of an abutment; of the way below, whose level goes before the bank's
CARRIES = 4.5                    # from this weight a sample is one that a deck rests on
PRIOR = 0.02                     # pull of a node to the blended target, against 1 per sample
MIN_LAND = 0.02                  # m: as in terrain_base, so that the waterline stays on the coast
ABUTMENT = 5.0                   # classes / manifest constant deckAbutment
PIER_HEIGHT, PIER_WIDTH = 1.2, 2.5


@dataclasses.dataclass
class Way:
    """One line with a height profile. a, b: keys of its end nodes."""
    kind: str                    # road | rail | walk
    cls: str                     # road class, or the kind
    row: int                     # edge id, rail row or -1
    xz: np.ndarray
    half: float
    rank: float
    a: object
    b: object
    deck: int = -1               # structure id
    s: np.ndarray = None

    @property
    def weight(self):
        return WEIGHT.get(self.cls, 1.0)

    @property
    def grade(self):
        return GRADE[self.cls] if self.cls in GRADE else classes.entry("roadClass", self.cls)["gradeMax"]


def run(ctx):
    base = np.load(ctx.dep("terrain_base") / "height.npy")
    sea = np.load(ctx.dep("terrain_base") / "sea.npy")
    e = table.load(ctx.dep("roads") / "edges.parquet")
    raised = table.load(ctx.dep("streets") / "edges.parquet")["raised"]
    d = table.load(ctx.dep("roads") / "decks.parquet")
    sep = table.load(ctx.dep("roads") / "separation.parquet")
    rail = table.load(ctx.dep("roads") / "rail.parquet")

    e, raised, pieces, quay = _cut_edges(ctx, e, raised, d, sep, sea)
    with ctx.timer("profile network"):
        ways, structures = _ways(ctx, e, raised, d, sep, rail, quay)
        net = _Network(ways, structures, _dry(base, sea, np.load(ctx.dep("terrain_base") / "shelf.npy")))
        clear = _clearances(net, ways, structures, d, sep, e)
    with ctx.timer("terrain preparation"):
        ground = _Ground(ctx, net, ways, structures, base, sea, sorted({c["lower"] for c in clear}))
    # an abutment close to the way below sinks a little in a 5 m grid: ask for that much more and repeat
    for c in clear:
        c["extra"] = 0.0
    start = None
    for turn in range(ROUNDS):
        with ctx.timer(f"round {turn + 1}"):
            h, start = _solve(ctx, net, ways, clear, start)
            height = ground.fit(ctx, h)
            _abutments(ctx, net, ways, structures, h, height)
        short = [max(0.0, c["need"] - CLEAR_MARGIN + 0.02 - _clearance(net, h, height, c)) for c in clear]
        ctx.log(f"round {turn + 1}: {sum(v > 0 for v in short)} crossings short, by {max(short):.2f} m at most")
        if not any(short):
            break
        for c, v in zip(clear, short):
            c["extra"] += 1.6 * v + 0.03 * (v > 0)
    with ctx.timer("decks"):
        decks = _deck_records(net, ways, structures, h, height, d, e)
        feet, foot_sites = _footbridges(ctx, d, sep, net, ways, h, height, structures)
        piers = _piers(ctx, sea)
        for k in decks:
            decks[k] = decks[k] + feet[k] + piers[k]
    _write(ctx, net, ways, h, height, decks, e, rail, pieces)
    _report(ctx, net, ways, structures, h, height, base, sea, clear, foot_sites, e, d, sep, decks)


def _clearance(net, h, height, c):
    """Least height of the upper way over the lower one and over the ground at the crossing."""
    def y(q):
        return sum(w * h[p] for p, w in zip(*q))
    got = min(y(up) - y(low) for up, low in c["rows"])
    return min(got, y(c["rows"][0][0]) - float(raster.height_at(height, c["x"], c["z"])))


def _dry(base, sea, shelf):
    """Base heights for ways along the shore: the sea replaced by the nearest land, and nothing
    below the shelf of `terrain_base` (the ground itself slopes into the water)."""
    j, i = ndi.distance_transform_edt(sea, return_distances=False, return_indices=True)
    return np.maximum(base[j, i], shelf[j, i]).astype(np.float64)


# ------------------------------------------------------------------ ways

def _cut_edges(ctx, e, raised, d, sep, sea):
    """Edges that need a deck on a part of their length only, cut into pieces.

    Two reasons: the road runs along a quay so narrow that its triangles have corners in the
    sea; or a bridge ends at a junction too close to the way below for a 5 m grid to hold both
    heights, and the slab goes on into the arms of the junction.
    Returns the edge table with the pieces (the first piece on the ground keeps the id, others
    are appended), the raised flags, {edge: [(piece id, s0, s1)]} for the edges cut, and the ids of
    the pieces on a slab along the water."""
    want = {}
    ground = np.flatnonzero(~raised & (e["cls"] != "circuit"))
    near = shapely.STRtree(e["geom"][ground]).query(shapely.points(raster.NODES.points(sea)), predicate="dwithin", distance=7.0)[1]
    for i in np.unique(ground[near]):
        xz = shapely.get_coordinates(e["geom"][i])
        s = np.arange(0.0, e["length"][i], 1.0)
        c = geom.point_at(xz, s)
        t = np.array([geom.direction_at(xz, v) for v in s])
        nrm = np.column_stack([-t[:, 1], t[:, 0]]) * e["width"][i] / 2
        wet = np.max([raster.height_at(sea.astype(np.float64), *(c + f * nrm).T) for f in (-1, 0, 1)], axis=0) > WET
        for v in s[wet]:
            lo, hi = max(0.0, v - WET_PAD), min(e["length"][i], v + WET_PAD)
            spans = want.setdefault(int(i), [])
            if spans and lo - spans[-1][1] < 15:
                spans[-1][1] = hi
            else:
                spans.append([lo, hi])
        if int(i) in want:
            ctx.log(f"deck along the water: {e['key'][i]} {np.round(want[int(i)], 1).tolist()}")
    on_quay = list(want)
    for k in np.flatnonzero(d["kind"] == "road"):
        first, last = int(d["edges"][k][0]), int(d["edges"][k][-1])
        nodes = (e["bi" if d["reversed"][k][0] else "ai"][first], e["ai" if d["reversed"][k][-1] else "bi"][last])
        lower = [int(v) for v in sep["lower_edge"][list(d["crossings"][k])] if v >= 0]
        for state, node, c in zip((d["end_a"][k], d["end_b"][k]), nodes, shapely.get_coordinates(d["geom"][k])[[0, -1]]):
            if state != "abutment" or not lower:
                continue
            p = shapely.Point(c)
            room = min(e["geom"][v].distance(p) - e["width"][v] / 2 for v in lower)
            if room >= CLOSE:
                continue
            for i in np.flatnonzero(((e["ai"] == node) | (e["bi"] == node)) & ~raised):
                L, go = e["length"][i], ROOM - room
                if i in lower or i in want:
                    continue
                span = [0.0, L] if L < go + 8 else [0.0, go] if e["ai"][i] == node else [L - go, L]
                want[int(i)] = [span]
                ctx.log(f"deck {k} goes on into {e['key'][i]}: {span[0]:.1f}-{span[1]:.1f} of {L:.1f} m ({room:.1f} m from the way below)")
    e = {k: list(v) for k, v in e.items()}
    raised, wet_edges = raised.tolist(), set(on_quay)
    quay, pieces, node = set(), {}, 1 + max(max(e["ai"]), max(e["bi"]))
    for i in sorted(want):
        L, spans = e["length"][i], []
        at = 0.0
        for lo, hi in want[i]:
            if lo - at > 0.5:
                spans.append((at, lo, False))
            spans.append((lo if lo - at > 0.5 else at, hi, True))
            at = hi
        if L - at > 0.5:
            spans.append((at, L, False))
        xz, start, end = shapely.get_coordinates(e["geom"][i]), e["ai"][i], e["bi"][i]
        keep = next((k for k, q in enumerate(spans) if not q[2]), 0)
        out, a = [], start
        for k, (lo, hi, up) in enumerate(spans):
            b = end if k == len(spans) - 1 else node
            node += b == node
            j = i if k == keep else len(e["key"])
            row = {"geom": shapely.LineString(geom.substring(xz, lo, hi)), "length": hi - lo, "ai": a, "bi": b}
            if j != i:
                for c in e:
                    e[c].append(e[c][i])
                raised.append(up)
            for c, v in row.items():
                e[c][j] = v
            raised[j] = up
            if up and i in wet_edges:
                quay.add(j)
            out.append((j, lo, hi))
            a = b
        pieces[i] = out
    e = {k: np.array(v, dtype=object if isinstance(v[0], (str, shapely.Geometry)) or k in ("name", "geom") else None) for k, v in e.items()}
    return e, np.array(raised), pieces, quay


def _dense(xz):
    return shapely.get_coordinates(shapely.segmentize(shapely.LineString(xz), STEP))


def _ways(ctx, e, raised, d, sep, rail, quay):
    """All graded ways and the structures (decks) that carry some of them.

    structures: list of {"kind", "ways": [way index in deck order], "rev": [...], "roads_deck"}."""
    ways, structures = [], []
    for i in range(len(e["key"])):
        c = e["cls"][i]
        ways.append(Way("road", c, i, _dense(shapely.get_coordinates(e["geom"][i])), e["width"][i] / 2,
                        classes.entry("roadClass", c)["rank"] if c != "circuit" else 0, ("n", int(e["ai"][i])), ("n", int(e["bi"][i]))))
    first_rail = len(ways)
    row_of = {}
    for i in np.flatnonzero(~rail["abandoned"]):
        c = shapely.get_coordinates(rail["geom"][i])
        ends = [("r", *np.round(c[k], 1).tolist()) for k in (0, -1)]
        row_of[int(i)] = len(ways)
        ways.append(Way("rail", "rail", int(i), _dense(c), 2.0, 0.5, *ends))
    for k in range(len(d["kind"])):
        if d["kind"][k] == "road":
            w, rev = [int(v) for v in d["edges"][k]], [bool(v) for v in d["reversed"][k]]
        elif d["kind"][k] == "rail":
            w = [row_of[i] for i in sorted(row_of) if rail["deck"][i] == k]
            along = [shapely.line_locate_point(d["geom"][k], shapely.LineString(ways[i].xz).interpolate(0.5, normalized=True)) for i in w]
            w = [w[j] for j in np.argsort(along)]
            rev = [shapely.line_locate_point(d["geom"][k], shapely.Point(ways[i].xz[0]))
                   > shapely.line_locate_point(d["geom"][k], shapely.Point(ways[i].xz[-1])) for i in w]
        else:
            continue
        for i in w:
            ways[i].deck = len(structures)
        structures.append({"kind": d["kind"][k], "ways": w, "rev": rev, "row": k, "ends": (d["end_a"][k], d["end_b"][k])})
    for i in np.flatnonzero(raised & (e["deck"] < 0)):         # over the sea
        ways[i].deck = len(structures)
        structures.append({"kind": "road", "ways": [int(i)], "rev": [False], "row": -1, "ends": ("abutment", "abutment")})
    for st in structures:                      # nothing passes under a slab along a quay: it lies where the road on the ground would
        st["shore"] = st["row"] < 0 and st["ways"][0] in quay
    check(len(ways) > first_rail, "no railway")

    # open footways under bridges: graded so that the bridge clears them
    t = table.load(ctx.dep("roads") / "ways.parquet")
    spans = {}
    for k in np.flatnonzero((sep["case"] == "over_walk") & (sep["deck"] >= 0)):
        spans.setdefault(sep["lower_seg"][k], []).append(float(sep["lower_s"][k]))
    for seg in sorted(spans):
        rows = sorted(np.flatnonzero(t["seg"] == seg).tolist(), key=lambda i: t["s0"][i])
        lo, hi = min(spans[seg]) - WALK_REACH, max(spans[seg]) + WALK_REACH
        line = np.vstack([shapely.get_coordinates(t["geom"][i])[0 if j == 0 else 1:] for j, i in enumerate(rows)])
        s0 = t["s0"][rows[0]]
        L = geom.cumlen(line)[-1]
        part = geom.substring(line, max(0.0, lo - s0), min(L, hi - s0))
        ways.append(Way("walk", "walk", -1, _dense(part), 1.25, 20, ("w", seg, 0), ("w", seg, 1)))
    for w in ways:
        w.s = geom.cumlen(w.xz)
    return ways, structures


class _Network:
    """Profile points of all ways. Points are 'raw'; `P` maps the free heights to them:
    points of one node share a height, points inside a deck lie on its straight chord."""

    def __init__(self, ways, structures, dry):
        self.structures = structures
        self.start = np.r_[0, np.cumsum([len(w.xz) for w in ways])]
        self.xz = np.vstack([w.xz for w in ways])
        self.way = np.repeat(np.arange(len(ways)), np.diff(self.start))
        self.s = np.concatenate([w.s for w in ways])
        self.base = raster.height_at(dry, self.xz[:, 0], self.xz[:, 1])
        self.half = np.array([w.half for w in ways])
        self.deck = np.array([w.deck for w in ways])
        shore = [i for st in structures if st["shore"] for i in st["ways"]]
        self.lies = (self.deck < 0) | np.isin(np.arange(len(ways)), shore)          # ways drawn to the base height
        self.rank = np.array([w.rank for w in ways], float)
        self.kind = np.array([w.kind for w in ways], object)
        n = len(self.xz)
        var = np.arange(n)
        ends = {}
        for k, w in enumerate(ways):
            for key, p in ((w.a, self.start[k]), (w.b, self.start[k + 1] - 1)):
                var[p] = ends.setdefault(key, p)
        self.ends = ends
        self.node_ways = {}
        for k, w in enumerate(ways):
            self.node_ways.setdefault(w.a, []).append((k, False))
            self.node_ways.setdefault(w.b, []).append((k, True))
        # a deck that ends at a building or in the air has no ground to meet
        for st in structures:
            if st["kind"] == "road":
                st["ends"] = tuple(state if state != "abutment" or any(ways[w].deck < 0 for w, _ in self.node_ways[key])
                                   else "cut" if len(self.node_ways[key]) > 1 else "free"
                                   for state, key in zip(st["ends"], _end_nodes(ways, st)))
        rows, cols, vals = [np.arange(n)], [var], [np.ones(n)]
        chord = np.zeros(n, bool)
        for st in structures:
            cum = np.r_[0, np.cumsum([ways[i].s[-1] for i in st["ways"]])]
            st["cum"] = cum
            i, r = st["ways"][0], st["rev"][0]
            pa = var[self.start[i + 1] - 1 if r else self.start[i]]
            i, r = st["ways"][-1], st["rev"][-1]
            pb = var[self.start[i] if r else self.start[i + 1] - 1]
            st["va"], st["vb"] = int(pa), int(pb)
            for j, (i, r) in enumerate(zip(st["ways"], st["rev"])):
                p = np.arange(self.start[i], self.start[i + 1])
                along = cum[j] + (ways[i].s[-1] - ways[i].s if r else ways[i].s)
                t = along / cum[-1]
                chord[p] = True
                rows += [p, p]
                cols += [np.full(len(p), pa), np.full(len(p), pb)]
                vals += [1 - t, t]
        keep = ~chord[rows[0]]
        rows[0], cols[0], vals[0] = rows[0][keep], cols[0][keep], vals[0][keep]
        used, inv = np.unique(np.concatenate(cols), return_inverse=True)
        self.P = sp.csr_matrix((np.concatenate(vals), (np.concatenate(rows), inv)), shape=(n, len(used)))
        self.var_point = used
        a = np.flatnonzero(self.way[1:] == self.way[:-1])
        self.seg = np.column_stack([a, a + 1])
        self.ds = np.hypot(*(self.xz[a + 1] - self.xz[a]).T)

    def at(self, way, s):
        """(two points, two weights) of a position on a way."""
        a, b = self.start[way], self.start[way + 1]
        k = int(np.clip(np.searchsorted(self.s[a:b], s, side="right") - 1, 0, b - a - 2)) + a
        t = float(np.clip((s - self.s[k]) / max(self.s[k + 1] - self.s[k], 1e-9), 0, 1))
        return (k, k + 1), (1 - t, t)


def _clearances(net, ways, structures, d, sep, e):
    """Rows (structure, separation row, required, upper points, lower points)."""
    of_row = {st["row"]: k for k, st in enumerate(structures) if st["row"] >= 0}
    rails = [k for k in range(len(ways)) if ways[k].kind == "rail"]
    walks = [k for k in range(len(ways)) if ways[k].kind == "walk"]
    out = []
    for r in np.flatnonzero(np.isin(sep["case"], ("over", "over_walk")) & (sep["deck"] >= 0)):
        st = of_row[int(sep["deck"][r])]
        p = shapely.Point(sep["x"][r], sep["z"][r])

        def nearest(ids):
            return min(ids, key=lambda k: (shapely.LineString(ways[k].xz).distance(p), k))
        up = nearest(structures[st]["ways"])
        low = {"road": lambda: int(sep["lower_edge"][r]), "rail": lambda: nearest(rails), "walk": lambda: nearest(walks)}[sep["lower_kind"][r]]()
        up_line, low_line = shapely.LineString(ways[up].xz), shapely.LineString(ways[low].xz)
        check(low_line.distance(p) < 0.6 and up_line.distance(p) < 0.6, f"crossing at ({p.x:.0f}, {p.y:.0f}) not on its ways")
        need = float(sep["clearance"][r]) + CLEAR_MARGIN
        at = shapely.line_locate_point(low_line, p)
        rows = [(net.at(up, shapely.line_locate_point(up_line, p)), net.at(low, at))]
        # the lower way may climb: also where it enters and leaves the shadow of the slab
        shadow = up_line.buffer(net.half[up], cap_style="flat").intersection(low_line)
        for q in shapely.get_coordinates(shadow):
            q = shapely.Point(q)
            s = shapely.line_locate_point(low_line, q)
            if 1.0 < abs(s - at) < 30:
                rows.append((net.at(up, shapely.line_locate_point(up_line, q)), net.at(low, s)))
        out.append({"structure": st, "row": int(r), "need": need, "lower": low, "upper": up, "rows": rows,
                    "x": p.x, "z": p.y})
    return out


# ------------------------------------------------------------------ profile solution

def _node_distance(net, ways, sources, limit):
    """Distance along at-grade ways from a set of node keys, per way end; missing = beyond."""
    dist = {k: 0.0 for k in sources}
    heap = [(0.0, str(k), k) for k in sorted(sources, key=str)]
    while heap:
        q, _, k = heapq.heappop(heap)
        if q > dist[k]:
            continue
        for w, at_b in net.node_ways[k]:
            if ways[w].deck >= 0:
                continue
            o, v = ways[w].a if at_b else ways[w].b, q + ways[w].s[-1]
            if v < min(limit, dist.get(o, np.inf)):
                dist[o] = v
                heapq.heappush(heap, (v, str(o), o))
    return dist


def _beside(net, ways, structures, clear):
    """Pairs (point, way point pair, weights, strength) of ways that touch or run side by side."""
    # on the ground; and decks next to their abutments with each other: a grid of 5 m cannot hold a step between twin bridges
    ground = net.deck[net.way] < 0
    for st in structures:
        for j, (i, r) in enumerate(zip(st["ways"], st["rev"])):
            along = st["cum"][j] + (ways[i].s[-1] - ways[i].s if r else ways[i].s)
            away = np.minimum(along if st["ends"][0] == "abutment" else np.inf, st["cum"][-1] - along if st["ends"][1] == "abutment" else np.inf)
            ground[net.start[i]:net.start[i + 1]] = away < TWIN
    pts = np.flatnonzero(ground)
    a, b = net.seg[ground[net.seg].all(1)].T
    lines = shapely.linestrings(np.stack([net.xz[a], net.xz[b]], axis=1))
    reach = net.half[net.way[pts]] + 6.5
    p, k = shapely.STRtree(lines).query(shapely.points(net.xz[pts]), predicate="dwithin", distance=reach + 5.0)
    p = pts[p]
    ok = (net.way[p] != net.way[a[k]]) & ((net.deck[net.way[p]] >= 0) == (net.deck[net.way[a[k]]] >= 0))
    p, k = p[ok], k[ok]
    A, B = net.xz[a[k]], net.xz[b[k]]
    ab = B - A
    t = ((net.xz[p] - A) * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-9)
    ok = (t > -1e-6) & (t < 1 + 1e-6)
    p, k, t, A, ab = p[ok], k[ok], np.clip(t[ok], 0, 1), A[ok], ab[ok]
    dist = np.hypot(*(net.xz[p] - A - t[:, None] * ab).T)
    i0, i1 = np.maximum(p - 1, net.start[net.way[p]]), np.minimum(p + 1, net.start[net.way[p] + 1] - 1)
    da = net.xz[i1] - net.xz[i0]
    cos = np.abs((da * ab).sum(1)) / np.maximum(np.hypot(*da.T) * np.hypot(*ab.T), 1e-9)
    gap = dist - net.half[net.way[a[k]]] - net.half[net.way[p]] * cos
    strength = np.clip(1 - (gap - 0.5) / 5.0, 0, 1)
    ok = (strength > 0) & ((net.deck[net.way[p]] < 0) | (cos > 0.9))
    p, k, t, dist, strength = p[ok], k[ok], t[ok], dist[ok], strength[ok]
    # an approach is not level with the way its bridge crosses
    up = _node_distance(net, ways, {key for st in structures for key in _end_nodes(ways, st)}, APART)
    away = np.full(len(net.xz), np.inf)
    for q, w in enumerate(ways):
        if w.deck < 0 and (w.a in up or w.b in up):
            r = slice(net.start[q], net.start[q + 1])
            away[r] = np.minimum(up.get(w.a, np.inf) + w.s, up.get(w.b, np.inf) + w.s[-1] - w.s)
        elif w.deck >= 0:
            away[net.start[q]:net.start[q + 1]] = 0.0
    below, spots = np.zeros(len(net.xz), bool), {}
    for c in clear:
        spots.setdefault(c["lower"], []).append(c["rows"][0][0][0][0])
    for w, at in spots.items():
        r = np.arange(net.start[w], net.start[w + 1])
        dd = np.min([np.hypot(*(net.xz[r] - net.xz[q]).T) for q in at], axis=0)
        below[r] = dd < 45.0
    other = a[k]
    apart = ((away[p] < APART) & below[other]) | ((away[other] < APART) & below[p])
    p, k, t, dist, strength = p[~apart], k[~apart], t[~apart], dist[~apart], strength[~apart]
    o = np.lexsort((k, dist, net.way[a[k]], p))                    # nearest place per point and way
    p, k, t, strength = p[o], k[o], t[o], strength[o]
    first = np.r_[True, (p[1:] != p[:-1]) | (net.way[a[k]][1:] != net.way[a[k]][:-1])]
    return p[first], a[k][first], b[k][first], t[first], strength[first]


def _end_nodes(ways, st):
    i, r = st["ways"][0], st["rev"][0]
    j, q = st["ways"][-1], st["rev"][-1]
    return (ways[i].b if r else ways[i].a, ways[j].a if q else ways[j].b)


def _solve(ctx, net, ways, clear, start=None):
    """Heights minimising weighted squared offsets, with grade limits and clearances.

    A quadratic programme solved with ADMM: grade limits carry a finite price (they give way
    where the ground is too steep to pay for the cut), clearances an unlimited one."""
    n = len(net.xz)
    wp = np.array([w.weight for w in ways])[net.way]
    seg, ds = net.seg, net.ds
    length = np.zeros(n)
    np.add.at(length, seg[:, 0], ds / 2)
    np.add.at(length, seg[:, 1], ds / 2)
    w0 = wp * length * net.lies[net.way]
    for st in net.structures:
        if st["shore"]:
            i = st["ways"][0]
            for end, p in enumerate((net.start[i], net.start[i + 1] - 1)):
                if st["ends"][end] == "free":
                    w0[p] += END_WEIGHT
    H = [sp.diags(w0)]
    g = w0 * net.base
    # curvature of the offset, inside ways and through plain joins and straight junctions
    tri = _triples(net, ways)
    d1 = np.hypot(*(net.xz[tri[:, 1]] - net.xz[tri[:, 0]]).T)
    d2 = np.hypot(*(net.xz[tri[:, 2]] - net.xz[tri[:, 1]]).T)
    d1, d2 = np.maximum(d1, 1.0), np.maximum(d2, 1.0)
    m = (d1 + d2) / 2
    D = sp.csr_matrix((np.concatenate([1 / d1 / m, -(1 / d1 + 1 / d2) / m, 1 / d2 / m]),
                       (np.tile(np.arange(len(tri)), 3), tri.T.ravel())), shape=(len(tri), n))
    ground = net.deck[net.way] < 0
    deck = ~ground[tri].all(1)
    lam = np.where(deck, KINK, SMOOTH) * wp[tri[:, 1]] * m
    target = np.where(deck, 0.0, D @ net.base)
    H.append(D.T @ sp.diags(lam) @ D)
    g = g + D.T @ (lam * target)
    # side by side
    p, a, b, t, strength = _beside(net, ways, net.structures, clear)
    ctx.log(f"{len(p)} places where ways touch or run side by side")
    C = sp.csr_matrix((np.concatenate([np.ones(len(p)), -(1 - t), -t]), (np.tile(np.arange(len(p)), 3), np.concatenate([p, a, b]))),
                      shape=(len(p), n))
    H.append(C.T @ sp.diags(LEVEL * strength * STEP * np.maximum(wp[p], wp[a])) @ C)
    Q = (net.P.T @ sum(H) @ net.P).tocsc()
    q = net.P.T @ g

    grade = np.array([w.grade for w in ways])[net.way[seg[:, 0]]] * ds * 0.985
    G = sp.csr_matrix((np.concatenate([np.ones(len(seg)), -np.ones(len(seg))]),
                       (np.tile(np.arange(len(seg)), 2), np.concatenate([seg[:, 1], seg[:, 0]]))), shape=(len(seg), n)) @ net.P
    rows, cols, vals, need = [], [], [], []
    for c in clear:
        for (pu, wu), (pl, wl) in c["rows"]:
            r = len(need)
            rows += [r] * 4
            cols += [*pu, *pl]
            vals += [*wu, -wl[0], -wl[1]]
            need.append(c["need"] + c["extra"])
    K = sp.csr_matrix((vals, (rows, cols)), shape=(len(need), n)) @ net.P
    need = np.array(need)
    A = sp.vstack([G, K]).tocsr()
    price = np.r_[YIELD_GRADE * np.maximum(1, wp[seg[:, 0]] / 3), np.full(len(need), np.inf)]
    rise = np.r_[YIELD_RISE * np.maximum(1, wp[seg[:, 0]] / 3) / np.maximum(ds, 0.5), np.zeros(len(need))]
    lo, hi = np.r_[-grade, need], np.r_[grade, np.full(len(need), np.inf)]

    x = start if start is not None else net.P.T @ net.base / np.maximum(np.asarray(net.P.sum(0)).ravel(), 1e-9)
    rho = np.r_[np.full(len(seg), 300.0), np.full(len(need), 300.0)]
    z, y = np.clip(A @ x, lo, hi), np.zeros(len(lo))
    for it in range(4000):
        if it in (0, 100, 300, 700, 1500):
            if it:                                       # balance the two residuals
                f = np.clip(np.sqrt(primal / max(dual, 1e-9)), 0.2, 5.0)
                rho, y = rho * f, y
            lu = spla.splu((Q + A.T @ sp.diags(rho) @ A + 1e-6 * sp.eye(Q.shape[0])).tocsc(),
                           permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0.0, options={"SymmetricMode": True})
        x = lu.solve(q + A.T @ (rho * z - y))
        ax = A @ x
        v = 1.6 * ax + (1 - 1.6) * z + y / rho
        inside = np.clip(v, lo, hi)
        excess = v - inside
        z_new = inside + np.sign(excess) * np.maximum(np.abs(excess) - price / rho, 0) * rho / (rho + rise)
        y = rho * (v - z_new)
        if it % 20 == 19 or it in (99, 299, 699, 1499):
            primal = float(np.abs(ax - z_new).max())
            dual = float(np.abs(rho * (z_new - z)).max()) / 100.0
            if primal < 0.004 and dual < 0.02:
                z = z_new
                break
        z = z_new
    ctx.log(f"solver: {len(x)} heights, {len(lo)} limits, {it + 1} iterations, primal {primal:.4f} m, dual {dual:.4f}")
    h = net.P @ x
    over = np.abs(G @ x) > grade / 0.985 + 0.01
    ctx.log(f"grade limit exceeded on {ds[over].sum():.0f} m; largest offset {np.abs(h - net.base)[ground].max():.1f} m")
    return h, x


def _triples(net, ways):
    """Consecutive points (p, q, r) inside ways and through nodes."""
    a = net.seg[:-1][net.seg[:-1, 1] == net.seg[1:, 0]]
    b = net.seg[1:][net.seg[:-1, 1] == net.seg[1:, 0]]
    out = [np.column_stack([a[:, 0], a[:, 1], b[:, 1]])]
    extra = []
    for key in net.node_ways:
        inc = net.node_ways[key]
        if len(inc) < 2:
            continue
        arms = []
        for w, at_b in inc:
            p = net.start[w + 1] - 1 if at_b else net.start[w]
            q = p - 1 if at_b else p + 1
            v = net.xz[q] - net.xz[p]
            arms.append((w, p, q, v / max(np.hypot(*v), 1e-9)))
        done = set()
        pairs = sorted(((arms[i][3] @ arms[j][3], i, j) for i in range(len(arms)) for j in range(i + 1, len(arms))))
        for c, i, j in pairs:
            if c > -0.8 or i in done or j in done:
                continue
            done |= {i, j}
            extra.append((arms[i][2], arms[i][1], arms[j][2]))
    out.append(np.array(extra, dtype=np.int64).reshape(-1, 3))
    return np.vstack(out)


# ------------------------------------------------------------------ terrain

class _Ground:
    """The graded grid. Everything that does not depend on the heights is worked out once."""

    def __init__(self, ctx, net, ways, structures, base, sea, lower):
        self.net, self.ways, self.structures, self.base, self.sea = net, ways, structures, base.astype(np.float64), sea
        self.dist = np.load(ctx.dep("terrain_base") / "coast_dist.npy")
        self.ground = ground = np.flatnonzero(net.deck < 0)
        lines = _lines(ways, ground)
        body = shapely.buffer(lines, net.half[ground], cap_style="flat", quad_segs=4)
        # all pairs of a node and a carriageway in reach of it
        self.reach = FLAT + BLEND_MAX
        nodes = raster.NODES.points()
        near = cKDTree(net.xz[net.deck[net.way] < 0]).query(nodes, distance_upper_bound=self.reach + net.half.max() + STEP, workers=2)[0]
        self.ids = np.flatnonzero(np.isfinite(near))
        pts = shapely.points(nodes[self.ids])
        n, k = shapely.STRtree(body).query(pts, predicate="dwithin", distance=self.reach)
        self.n, self.k = n, k
        self.gap = np.maximum(shapely.distance(pts[n], body[k]) - FLAT, 0)
        self.s = shapely.line_locate_point(lines[k], pts[n])
        self.under = _under_decks(net, ways, [st for st in structures if not st["shore"]], nodes[self.ids])
        self.share = np.where(net.kind[ground[k]] == "walk", 0.3, 1.0) / (self.gap + 0.5) ** 2
        ctx.log(f"terrain: {len(np.unique(n))} nodes in reach of {len(ground)} ways, {len(n)} pairs")
        A, self.at, weight = _samples(net, ways, structures, ground, body, lines, lower)
        self.weight = weight
        # nodes that carry an abutment, and the sea, are not cut down below a neighbouring slab
        self.pools = _still_water(ctx, sea)
        self.kept = sea.copy()
        self.kept.ravel()[np.unique(A[np.flatnonzero(weight >= CARRIES)].indices)] = True
        # nodes in the sea keep their depth
        fixed = sea.ravel()
        used = np.unique(A.indices)
        self.free, self.held = used[~fixed[used]], used[fixed[used]]
        self.B, self.F = A[:, self.free], A[:, self.held]
        self.N = (self.B.T @ sp.diags(weight) @ self.B + PRIOR * sp.eye(len(self.free))).tocsr()
        # the slabs, as places the terrain must stay under, and the nodes that may move for it
        U, self.slab_ends, self.slab_gap = _slab_rows(net, ways, structures)
        near = np.unique(U.tocoo().col)
        near = near[~fixed[near]]
        at = np.full(len(fixed), -1)
        at[self.free] = np.arange(len(self.free))
        hop = np.zeros(len(self.free), bool)
        hop[at[near][at[near] >= 0]] = True
        for _ in range(3):                                # as far as the fit of the carriageways ties them
            hop = (abs(self.N) @ hop.astype(float)) > 0
        rest = near[at[near] < 0]                         # nodes no carriageway rests on
        self.local = np.concatenate([self.free[hop], rest])
        self.U, self.slab = U, U[:, self.local]
        # nodes that a carriageway or a deck rests on do not move for a pool
        self.taken = fixed.copy()
        firm = A[np.flatnonzero(weight >= 0.5)].tocoo()
        self.taken[firm.col[firm.data > 0.1]] = True
        self.taken[near] = True
        near_N = sp.block_diag([self.N[hop][:, hop], PRIOR * sp.eye(len(rest))])
        self.cap_lu = spla.splu((near_N + CAP_RHO * self.slab.T @ self.slab).tocsc())
        ctx.log(f"terrain under decks: {U.shape[0]} places, {len(self.local)} nodes")

    def fit(self, ctx, h):
        net, n, ids = self.net, self.n, self.ids
        y = _profile_at(net, h, self.ground[self.k], self.s)
        b = self.base.ravel()[ids]
        span = np.clip(BLEND_SLOPE * np.abs(y - b[n]), BLEND_MIN, BLEND_MAX)
        ramp = np.where(self.under[n], np.clip(1 - self.gap / self.reach, 0.05, 1), np.clip(1 - self.gap / span, 0, 1))
        u = ramp * self.share
        top = np.zeros(len(ids))
        np.maximum.at(top, n, ramp)
        top[self.under & (top > 0)] = 1.0
        total = np.bincount(n, u, len(ids))
        mean = np.bincount(n, u * y, len(ids)) / np.maximum(total, 1e-12)
        height = self.base.copy()
        flat = height.ravel()
        land = ~self.sea.ravel()[ids]
        flat[ids[land]] = np.maximum(top * mean + (1 - top) * b, MIN_LAND)[land]
        # then move the nodes so that the triangles carry the carriageways level
        way, s = self.at
        want = _profile_at(net, h, way, s)
        r = want - self.B @ flat[self.free] - self.F @ flat[self.held]
        dx, info = spla.cg(self.N, self.B.T @ (self.weight * r), rtol=1e-6, maxiter=1500, M=sp.diags(1 / self.N.diagonal()))
        check(info == 0, f"terrain fit did not converge ({info})")
        flat[self.free] = np.maximum(flat[self.free] + dx, MIN_LAND)
        self._keep_under_slabs(ctx, h, flat)
        _clip_under_decks(net, self.ways, self.structures, h, height, self.kept)
        # a quay raised to its road: the sea bed at its foot gets as steep, as in `terrain_base`, or the
        # waterline would move off the coast. Not where a carriageway rests on the sea node
        steep = ndi.maximum_filter(np.where(self.sea, 0.0, height / np.maximum(self.dist, 0.5)), 3, mode="nearest")
        foot = self.sea & (self.dist <= FOOT)
        foot.ravel()[self.held] = False
        height[foot] = np.minimum(height, -np.minimum(FOOT_DEPTH, steep * self.dist))[foot]
        self._level_pools(ctx, flat)
        ctx.log(f"terrain fit: {len(self.free)} nodes, {len(want)} samples, "
                f"rms {np.sqrt(np.average((r - self.B @ dx) ** 2, weights=self.weight)):.3f} m")
        return height.astype(np.float32)

    def _keep_under_slabs(self, ctx, h, flat):
        """The least change of the fit that leaves no terrain above a slab: also at the abutments, where
        the nodes that carry the end of a deck or the street beside it would stand out of its edge."""
        room = self.slab_ends @ h - self.slab_gap - self.U @ flat
        before = float(-room.min())
        z, u = np.minimum(0.0, room), np.zeros(len(room))
        for it in range(3000):
            d = self.cap_lu.solve(CAP_RHO * (self.slab.T @ (z - u)))
            up = self.slab @ d
            z = np.minimum(up + u, room)
            u += up - z
            if it % 25 == 24 and float((up - room).max()) < 0.005:
                break
        flat[self.local] = np.maximum(flat[self.local] + d, MIN_LAND)
        ctx.log(f"terrain under decks: {before:.2f} m through a slab before, {float((up - room).max()):.3f} m after {it + 1} iterations")

    def _level_pools(self, ctx, flat):
        """Level ground under every pool and pond: one height for the corners of all triangles it touches."""
        land = ~self.sea.ravel()
        moved, pool = np.zeros(len(flat)), np.zeros(len(flat), bool)
        for nodes in self.pools:
            nodes = nodes[land[nodes]]
            firm = self.taken[nodes]
            if not len(nodes) or firm.all():
                continue
            level = flat[nodes].mean()
            if firm.any():                                # level with the street beside it, if that is near its own height
                level = np.clip(flat[nodes[firm]].mean(), level - POOL_SHIFT, level + POOL_SHIFT)
            moved[nodes[~firm]] = max(level, MIN_LAND) - flat[nodes[~firm]]
            pool[nodes] = True
        # the ground round it follows, less with every metre, so that a long pond in a sloping garden has gentle banks
        shape = self.sea.shape
        away, (j, i) = ndi.distance_transform_edt(~pool.reshape(shape), sampling=raster.NODES.step, return_indices=True)
        near = moved.reshape(shape)[j, i]
        change = (np.sign(near) * np.maximum(np.abs(near) - POOL_BANK * away, 0.0)).ravel()
        inland = self.dist.ravel() > SHORE_KEPT               # the shore keeps the shape that puts the waterline on the coast
        go = land & ((~self.taken & ~pool & inland) | (moved != 0))
        flat[go] = np.maximum(flat[go] + change[go], MIN_LAND)


def _still_water(ctx, sea):
    """The grid nodes under each pool, pond and fountain of the map; those that share a node together."""
    t = geom.load_raw(ctx.raw("base_water"), classes=list(STILL_WATER))
    f = geom.load_raw(ctx.raw("base_infrastructure"), classes=["fountain"])
    g = shapely.make_valid(np.concatenate([t["geometry"], f["geometry"]]))
    g = geom.polygons(g[shapely.get_dimensions(g) == 2])
    g = g[np.lexsort((*shapely.bounds(g).T, -shapely.area(g)))]
    xs, zs = raster.NODES.xs(), raster.NODES.zs()
    group, sets = {}, []
    for q in g:
        x0, z0, x1, z1 = q.bounds
        if x0 < xs[0] or z0 < zs[0] or x1 > xs[-1] or z1 > zs[-1]:
            continue
        rim = shapely.get_coordinates(shapely.segmentize(shapely.boundary(q.buffer(0.3)), 0.5))
        x, z = (v.ravel() for v in np.meshgrid(np.arange(x0, x1, 2.0), np.arange(z0, z1, 2.0)))
        inside = shapely.contains_xy(q, x, z)
        M = _interpolation(np.vstack([rim, np.column_stack([x, z])[inside]])).tocoo()
        nodes = set(np.unique(M.col[M.data > 1e-9]).tolist())
        if sea.ravel()[sorted(nodes)].mean() > 0.3:       # an arm of the sea
            continue
        for k in sorted({group[n] for n in nodes if n in group}):
            nodes |= sets[k]
            sets[k] = set()
        sets.append(nodes)
        group |= dict.fromkeys(nodes, len(sets) - 1)
    out = [np.array(sorted(v)) for v in sets if v]
    ctx.log(f"{len(g)} pools and ponds on {len(out)} level places, {sum(map(len, out))} nodes")
    return out


def _slab_rows(net, ways, structures):
    """Places on every slab where the terrain must stay under the surface. A slab hangs between the
    terrain at its abutments, and in the metres past them it lies on the terrain of the centreline, so
    the surface depends on the nodes too: `U @ nodes <= E @ h - gap`, with E the ends that are no abutments."""
    X, R, F, G = [], [], [], []              # places; (place whose terrain is the surface, share); ends in h; gap
    count = 0

    def add(c, u, half, gap):
        nonlocal count
        n = np.column_stack([-u[:, 1], u[:, 0]])
        X.extend(c + f * half * n for f in ACROSS)
        G.extend([gap] * len(ACROSS))
        at = count + np.arange(len(ACROSS) * len(c))
        count += len(at)
        return at
    for st in structures:
        ends = []
        for end, state in enumerate(st["ends"]):
            p = st["va"] if end == 0 else st["vb"]
            ends.append((state == "abutment", p))
            if state == "abutment":
                X.append(_decimetres(net.xz[p])[None]), G.append(np.array([np.inf]))
                ends[-1] = (True, count)
                count += 1
        for j, (i, r) in enumerate(zip(st["ways"], st["rev"])):
            L = ways[i].s[-1]
            s = np.linspace(0.0, L, max(2, int(np.ceil(L / SLAB_STEP)) + 1))
            along = st["cum"][j] + (L - s if r else s)
            away = np.minimum(along if ends[0][0] else np.inf, st["cum"][-1] - along if ends[1][0] else np.inf)
            u = np.array([geom.direction_at(ways[i].xz, v, ways[i].s) for v in s])
            at = add(geom.point_at(ways[i].xz, s, ways[i].s), u, ways[i].half + 0.5, np.broadcast_to(np.clip(0.03 * away, 0.0, 0.15), len(s)))
            t = np.tile(along / st["cum"][-1], len(ACROSS))
            for (ground, p), share in zip(ends, (1 - t, t)):
                (R if ground else F).append((at, np.full(len(at), p), share))
        for end, state in enumerate(st["ends"]):
            if state == "abutment":
                c, _ = _extension(net, ways, st, end)
                u = np.diff(c, axis=0, append=c[-1:] * 2 - c[-2:-1])
                u /= np.maximum(np.hypot(*u.T), 1e-9)[:, None]
                at = add(c, u, ways[st["ways"][0 if end == 0 else -1]].half, np.zeros(len(c)))
                middle = at.reshape(len(ACROSS), -1)[ACROSS.index(0.0)]
                R.append((at, np.tile(middle, len(ACROSS)), np.ones(len(at))))
    X, G = np.vstack(X), np.concatenate(G)
    r, c, v = (np.concatenate(a) for a in zip(*R))
    A = _interpolation(X)
    U = A - sp.csr_matrix((v, (r, c)), shape=(count, count)) @ A
    r, c, v = (np.concatenate(a) for a in zip(*F)) if F else (np.zeros(0, int), np.zeros(0, int), np.zeros(0))
    E = sp.csr_matrix((v, (r, c)), shape=(count, len(net.xz)))
    g = raster.NODES
    ok = np.isfinite(G) & (X[:, 0] >= g.x0) & (X[:, 0] <= g.xs()[-1]) & (X[:, 1] >= g.z0) & (X[:, 1] <= g.zs()[-1])
    U = U[ok]
    U.eliminate_zeros()
    return U, E[ok], G[ok]


def _lines(ways, ids):
    return np.array([shapely.LineString(ways[w].xz) for w in ids], dtype=object)


def _profile_at(net, h, way, s):
    """Profile height at arc length s of ways (vectorised)."""
    big = 1e5
    key = net.way * big + net.s
    return np.interp(way * big + np.clip(s, 0, net.s[net.start[way + 1] - 1]), key, h)


def _deck_shapes(net, ways, structures, grow=0.0):
    out = []
    for st in structures:
        out.append(shapely.union_all([shapely.LineString(ways[i].xz).buffer(ways[i].half + grow, cap_style="flat") for i in st["ways"]]))
    return np.array(out, dtype=object)


def _under_decks(net, ways, structures, xz):
    out = np.zeros(len(xz), bool)
    out[shapely.STRtree(shapely.points(xz)).query(_deck_shapes(net, ways, structures, 3.0), predicate="intersects")[1]] = True
    return out


def _samples(net, ways, structures, ground, body, lines, lower):
    """Rows 'terrain at this place = profile of (way, s)' across every carriageway on the ground."""
    L = shapely.length(lines)
    count = np.maximum(2, np.ceil(L / 2.5).astype(int) + 1)
    k = np.repeat(np.arange(len(ground)), count)
    step = np.arange(count.sum()) - np.repeat(np.cumsum(count) - count, count)
    s = step * np.repeat(L / (count - 1), count)
    # within the metres that a deck shares with the ground, the ground follows the deck
    strong = np.ones(len(s))
    for st in structures:
        for end, state in enumerate(st["ends"]):
            if state == "abutment":
                for w, at_b in net.node_ways[_end_nodes(ways, st)[end]]:
                    if ways[w].deck < 0:
                        q = np.searchsorted(ground, w)
                        m = slice(np.searchsorted(k, q), np.searchsorted(k, q + 1))
                        strong[m][(L[q] - s[m] if at_b else s[m]) < ABUTMENT + 1.5] = 8.0
    c = shapely.get_coordinates(shapely.line_interpolate_point(lines[k], s))
    # so does the way below, for as long as it is close to an abutment
    ends = np.array([net.xz[st["va"] if end == 0 else st["vb"]] for st in structures
                     for end, state in enumerate(st["ends"]) if state == "abutment"])
    near = cKDTree(ends).query(c, distance_upper_bound=20.0)[0] < 20.0
    strong[near] = np.where(np.isin(ground[k[near]], lower), HOLD_LOWER, HOLD)
    a = shapely.get_coordinates(shapely.line_interpolate_point(lines[k], np.maximum(s - 0.5, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(lines[k], np.minimum(s + 0.5, L[k])))
    t = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
    nrm = np.column_stack([-t[:, 1], t[:, 0]])
    H = net.half[ground[k]]
    X, W, O, S = [], [], [], []
    for f, extra, w in ((-1, 0, 1), (-.5, 0, .6), (0, 0, 1), (.5, 0, .6), (1, 0, 1), (-1, 1.5, .1), (1, 1.5, .1)):
        X.append(c + nrm * (f * H + np.sign(f) * extra)[:, None]), W.append(w * strong), O.append(k), S.append(s)
    X, W, O, S = np.vstack(X), np.concatenate(W), np.concatenate(O), np.concatenate(S)
    # inside a better-ranked carriageway that one alone decides
    order = net.rank[ground] - 1e-3 * net.half[ground] + 1e-9 * np.arange(len(ground))
    q, p = shapely.STRtree(shapely.points(X)).query(body, predicate="intersects")
    lose = np.zeros(len(X), bool)
    lose[p[order[q] < order[O[p]] - 1e-3]] = True
    W = np.where(lose, 0.03 * W, W) * np.where(net.kind[ground[O]] == "walk", 0.3, 1.0)
    way = ground[O]
    for st in structures:                             # the centreline of those metres, densely
        for end, state in enumerate(st["ends"]):
            if state == "abutment":
                x, at = _extension(net, ways, st, end)
                X, W = np.vstack([X, x]), np.concatenate([W, np.full(len(x), 25.0)])
                way, S = np.concatenate([way, at[0]]), np.concatenate([S, at[1]])
                # and a metre inwards, so that the ground does not break away right at the wall
                w, rev = (st["ways"][0], st["rev"][0]) if end == 0 else (st["ways"][-1], st["rev"][-1])
                at_b = rev if end == 0 else not rev
                back = np.array([0.0, 0.5, 1.0])
                inner = ways[w].s[-1] - back if at_b else back
                c0 = geom.point_at(ways[w].xz, inner, ways[w].s)
                u = geom.direction_at(ways[w].xz, inner[1], ways[w].s)
                for f, v in ((-1, 6.0), (0, 25.0), (1, 6.0)):
                    X = np.vstack([X, c0 + f * ways[w].half * np.array([-u[1], u[0]])])
                    W, way, S = np.concatenate([W, np.full(3, v)]), np.concatenate([way, np.full(3, w)]), np.concatenate([S, inner])
    g = raster.NODES
    ok = (X[:, 0] >= g.x0) & (X[:, 0] <= g.xs()[-1]) & (X[:, 1] >= g.z0) & (X[:, 1] <= g.zs()[-1])
    return _interpolation(X[ok]), (way[ok], S[ok]), W[ok]


def _interpolation(X):
    """Matrix of the triangulated terrain (raster.height_at) over grid nodes."""
    g = raster.NODES
    fx, fz = (X[:, 0] - g.x0) / g.step, (X[:, 1] - g.z0) / g.step
    i, j = np.clip(np.floor(fx), 0, g.w - 2).astype(np.int64), np.clip(np.floor(fz), 0, g.h - 2).astype(np.int64)
    u, v = fx - i, fz - j
    low = u + v <= 1
    n00, n10, n01, n11 = j * g.w + i, j * g.w + i + 1, (j + 1) * g.w + i, (j + 1) * g.w + i + 1
    cols = np.stack([np.where(low, n00, n11), np.where(low, n10, n01), np.where(low, n01, n10)])
    vals = np.stack([np.where(low, 1 - u - v, u + v - 1), np.where(low, u, 1 - u), np.where(low, v, 1 - v)])
    r = np.arange(len(X))
    return sp.csr_matrix((vals.ravel(), (np.tile(r, 3), cols.ravel())), shape=(len(X), g.w * g.h))


def _clip_under_decks(net, ways, structures, h, height, kept):
    """No terrain through a slab: at most 1.3 m below its top, rising to it at an abutment."""
    g = raster.NODES
    for st in structures:
        for i in st["ways"]:
            line = shapely.LineString(ways[i].xz)
            shape = line.buffer(ways[i].half + 1.0, cap_style="flat")
            x0, z0, x1, z1 = shape.bounds
            ii = np.arange(max(0, int((x0 - g.x0) // g.step)), min(g.w, int((x1 - g.x0) // g.step) + 2))
            jj = np.arange(max(0, int((z0 - g.z0) // g.step)), min(g.h, int((z1 - g.z0) // g.step) + 2))
            if not len(ii) or not len(jj):
                continue
            I, J = (v.ravel() for v in np.meshgrid(ii, jj))
            p = shapely.points(g.x0 + g.step * I, g.z0 + g.step * J)
            m = shapely.intersects(shape, p) & ~kept[J, I]
            I, J, p = I[m], J[m], p[m]
            s = shapely.line_locate_point(line, p)
            top = _profile_at(net, h, np.full(len(s), i), s)
            j = st["ways"].index(i)
            along = st["cum"][j] + (ways[i].s[-1] - s if st["rev"][j] else s)
            away = np.minimum(along if st["ends"][0] == "abutment" else np.inf, st["cum"][-1] - along if st["ends"][1] == "abutment" else np.inf)
            height[J, I] = np.maximum(np.minimum(height[J, I], top - np.clip((away - 6.0) * 0.65, 0, 1.3)), MIN_LAND)


# ------------------------------------------------------------------ decks

def _extension(net, ways, st, end):
    """The 5 m that a deck reaches past its first (0) or last (1) end, outward from the end:
    points, and the (way, s) whose profile they lie on."""
    key = _end_nodes(ways, st)[end]
    w, rev = (st["ways"][0], st["rev"][0]) if end == 0 else (st["ways"][-1], st["rev"][-1])
    out_at_b = rev if end == 0 else not rev                         # the deck's outer end is at b of its way
    xz = ways[w].xz if out_at_b else ways[w].xz[::-1]
    d = xz[-1] - xz[max(0, len(xz) - 3)]
    d = d / max(np.hypot(*d), 1e-9)
    path, left, used = [xz[-1]], ABUTMENT, {w}
    at = [(w, ways[w].s[-1] if out_at_b else 0.0)]
    while left > 1e-6:
        arms = []
        for v, at_b in net.node_ways[key]:
            if v in used or ways[v].deck >= 0:
                continue
            c = ways[v].xz[::-1] if at_b else ways[v].xz
            q = geom.point_at(c, min(ABUTMENT, ways[v].s[-1])) - c[0]
            arms.append((-(q @ d) / max(np.hypot(*q), 1e-9), v, at_b, c))
        arms.sort(key=lambda a: (a[0], a[1]))
        if not arms or arms[0][0] > -0.8:
            path.append(path[-1] + d * left), at.append(at[-1])
            break
        _, v, at_b, c = arms[0]
        used.add(v)
        reach = min(left, ways[v].s[-1])
        part = shapely.get_coordinates(shapely.segmentize(shapely.LineString(geom.substring(c, 0.0, reach)), 0.4))
        path += list(part[1:])
        at += [(v, ways[v].s[-1] - q if at_b else q) for q in geom.cumlen(part)[1:]]
        left -= reach
        d = part[-1] - part[-2]
        d = d / max(np.hypot(*d), 1e-9)
        key = ways[v].a if at_b else ways[v].b
    # straight pieces past the last way: subdivide, at the height of their start
    out, where = [path[0]], [at[0]]
    for p, q in zip(path[1:], at[1:]):
        n = max(1, int(np.ceil(np.hypot(*(p - out[-1])) / 0.41)))
        a = out[-1]
        for i in range(1, n + 1):
            out.append(a + (p - a) * i / n), where.append(q)
    return np.array(out), (np.array([q[0] for q in where]), np.array([q[1] for q in where]))


def _abutments(ctx, net, ways, structures, h, height):
    """Set the deck ends to the terrain that came out, and the decks to straight chords."""
    move = []
    for st in structures:
        y = [0.0, 0.0]
        for end, state in enumerate(st["ends"]):
            p = st["va"] if end == 0 else st["vb"]
            y[end] = float(h[p])
            if state == "abutment":
                t = float(raster.height_at(height, *_decimetres(net.xz[p])))
                move.append(t - y[end])
                if abs(move[-1]) > 0.25:
                    ctx.log(f"  deck {st['row']} ends {move[-1]:+.2f} m off its profile at ({net.xz[p][0]:.0f}, {net.xz[p][1]:.0f})")
                y[end] = t
        st["y"] = y
        for j, (i, r) in enumerate(zip(st["ways"], st["rev"])):
            along = st["cum"][j] + (ways[i].s[-1] - ways[i].s if r else ways[i].s)
            h[net.start[i]:net.start[i + 1]] = y[0] + (y[1] - y[0]) * along / st["cum"][-1]
    move = np.abs(np.array(move))
    ctx.log(f"abutments: terrain against profile mean {move.mean():.3f}, largest {move.max():.3f} m")


def _decimetres(xz):
    """Positions as they will be stored, so that a height is taken where it will be compared."""
    out = world.qk(xz, 10) / 10
    return out if out.ndim == 1 else out[np.r_[True, np.any(np.diff(out, axis=0) != 0, axis=1)]]


def _on_facets(xz):
    """A line with a vertex wherever it crosses an edge of the terrain's triangles."""
    g = raster.NODES
    xz = xz[np.r_[True, _bends(xz), True]]
    out = [xz[0]]
    for a, b in zip(xz[:-1], xz[1:]):
        f = [((p[0] - g.x0) / g.step, (p[1] - g.z0) / g.step) for p in (a, b)]
        t = []
        for u, v in ((f[0][0], f[1][0]), (f[0][1], f[1][1]), (sum(f[0]), sum(f[1]))):
            k = np.arange(np.ceil(min(u, v)), np.floor(max(u, v)) + 1)
            t += ((k - u) / (v - u)).tolist() if abs(v - u) > 1e-9 else []
        for q in [*sorted(t), 1.0]:
            p = a + (b - a) * q
            if 0 < q and np.hypot(*(p - out[-1])) > 0.06:
                out.append(p)
    if np.hypot(*(out[-1] - xz[-1])) > 1e-9:
        out[-1] = xz[-1]
    return np.array(out)


def _deck_records(net, ways, structures, h, height, d, e):
    out = {k: [] for k in ("geom", "y", "kind", "width", "end_a", "end_b", "edge", "row", "structure")}
    shapes = _deck_shapes(net, ways, structures, 0.5)
    for q, st in enumerate(structures):
        crowded = [o for o in shapely.STRtree(shapes).query(shapes[q], predicate="intersects")
                   if o != q and not set(_end_nodes(ways, st)) & set(_end_nodes(ways, structures[o]))]
        for j, (i, r) in enumerate(zip(st["ways"], st["rev"])):
            if st["kind"] == "road":
                xz = shapely.get_coordinates(e["geom"][ways[i].row])
                y = _profile_at(net, h, np.full(len(xz), i), geom.cumlen(xz))
            else:
                xz, y = ways[i].xz, h[net.start[i]:net.start[i + 1]].copy()
                keep = np.r_[True, _bends(xz), True]
                xz, y = xz[keep], y[keep]
            if r:
                xz, y = xz[::-1], y[::-1]
            ends = [st["ends"][0] if j == 0 else "cut", st["ends"][1] if j == len(st["ways"]) - 1 else "cut"]
            if ends[0] == "abutment":
                x = _decimetres(_on_facets(_extension(net, ways, st, 0)[0]))[1:]
                xz, y = np.vstack([x[::-1], xz]), np.concatenate([raster.height_at(height, *x[::-1].T), y])
            if ends[1] == "abutment":
                x = _decimetres(_on_facets(_extension(net, ways, st, 1)[0]))[1:]
                xz, y = np.vstack([xz, x]), np.concatenate([y, raster.height_at(height, *x.T)])
            if st["kind"] == "rail":                  # one record per track deck: pieces are not nodes
                if j and out["structure"][-1] == q:
                    k = -1
                    out["geom"][k] = shapely.LineString(np.vstack([shapely.get_coordinates(out["geom"][k]), xz[1:]]))
                    out["y"][k] = out["y"][k] + y[1:].tolist()
                    out["end_b"][k] = ends[1]
                    continue
            out["geom"].append(shapely.LineString(xz)), out["y"].append(y.tolist())
            out["kind"].append(st["kind"])
            out["width"].append(float(2 * ways[i].half + (1.0 if st["kind"] == "road" and not crowded else 0.0)))
            out["end_a"].append(ends[0]), out["end_b"].append(ends[1])
            out["edge"].append(e["key"][ways[i].row] if st["kind"] == "road" else None)
            out["row"].append(st["row"]), out["structure"].append(q)
    return out


def _bends(xz):
    a, b = xz[1:-1] - xz[:-2], xz[2:] - xz[1:-1]
    return np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) > 1e-6 * np.maximum(np.hypot(*a.T) * np.hypot(*b.T), 1e-9)


def _footbridges(ctx, d, sep, net, ways, h, height, structures):
    """Straight foot decks: as low as the clearances over the ways below and the ground allow."""
    out = {k: [] for k in ("geom", "y", "kind", "width", "end_a", "end_b", "edge", "row", "structure")}
    sites = []
    shapes = [shapely.LineString(w.xz) for w in ways]
    tree = shapely.STRtree(shapes)
    for k in np.flatnonzero(d["kind"] == "foot"):
        line = d["geom"][k]
        L = line.length
        s, need, what = [], [], []
        for i in tree.query(line, predicate="intersects"):
            for p in shapely.get_parts(shapely.intersection(line, shapes[i])):
                if p.geom_type != "Point":
                    p = p.interpolate(0.5, normalized=True)
                y = float(_profile_at(net, h, np.array([i]), np.array([shapely.line_locate_point(shapes[i], p)]))[0])
                s.append(shapely.line_locate_point(line, p)), need.append(y), what.append(int(i))
        s, need = np.array(s), np.array(need)
        t = np.linspace(0, 1, max(3, int(L / 2) + 1))
        c = shapely.get_coordinates(shapely.line_interpolate_point(line, t * L))
        ground = raster.height_at(height, c[:, 0], c[:, 1])
        # minimise the sum of the end heights; slab clear of the ground, at most 8 % steep
        ya, yb = _lowest_chord(np.concatenate([s / L, t]), np.concatenate([need + CLEAR_FOOTBRIDGE + 0.05, ground + 0.2]), 0.08 * L)
        xz = shapely.get_coordinates(line)
        y = ya + (yb - ya) * geom.cumlen(xz) / L
        out["geom"].append(line), out["y"].append(y.tolist()), out["kind"].append("foot"), out["width"].append(float(d["width"][k]))
        out["end_a"].append("stairs"), out["end_b"].append("stairs"), out["edge"].append(None), out["row"].append(int(k)), out["structure"].append(-1)
        gap = (y[0] + (y[-1] - y[0]) * s / L - need) if len(s) else np.array([])
        sites.append({"site": int(d["site"][k]), "deck": int(k), "x": round(float(c[len(c) // 2, 0]), 1), "z": round(float(c[len(c) // 2, 1]), 1),
                      "clearance": round(float(gap.min()), 2) if len(gap) else None, "crosses": len(gap),
                      "stairs_m": [round(float(y[0] - ground[0]), 1), round(float(y[-1] - ground[-1]), 1)]})
    return out, sites


def _lowest_chord(t, y, rise):
    """End heights (a, b) with a (1 - t) + b t >= y everywhere, |a - b| <= rise, a + b least."""
    best = None
    for slope in np.linspace(-rise, rise, 161):
        a = float(np.max(y - slope * t))
        if best is None or 2 * a + slope < best[0] - 1e-9:
            best = (2 * a + slope, a, a + slope)
    return best[1:]


def _piers(ctx, sea):
    """Mapped piers over the water: centreline and width at a fixed height."""
    out = {k: [] for k in ("geom", "y", "kind", "width", "end_a", "end_b", "edge", "row", "structure")}
    t = geom.load_raw(ctx.raw("base_infrastructure"), classes=["pier"])
    order = np.lexsort((shapely.bounds(t["geometry"])[:, 0], shapely.bounds(t["geometry"])[:, 1]))
    land = shapely.union_all(table.load(ctx.dep("terrain_base") / "land.parquet")["geometry"])
    items = []
    for i in order:
        g = t["geometry"][i]
        if g.geom_type == "LineString" and not g.is_closed:
            items.append((g, PIER_WIDTH))
        else:
            poly = g if "Polygon" in g.geom_type else shapely.Polygon(g)
            items += _centreline(poly, land)
    # fingers start at the edge of the pier they branch from, not on its centreline
    lines = [g for g, _ in items]
    for i, (g, w) in enumerate(items):
        c = shapely.get_coordinates(g)
        ends = ["free", "free"]
        for q, p in ((0, c[0]), (1, c[-1])):
            for j, o in enumerate(lines):
                at = shapely.line_locate_point(o, shapely.Point(p))
                if j != i and o.distance(shapely.Point(p)) < 0.6 and 1.0 < at < o.length - 1.0:
                    lines[i] = _shorten(lines[i], q, items[j][1] / 2)
                    break
        water = shapely.difference(lines[i], shapely.buffer(land, -1.5))        # 1.5 m of landing
        for part in shapely.get_parts(shapely.line_merge(water) if water.geom_type == "MultiLineString" else water):
            if part.length < 2.0:
                continue
            pc = shapely.get_coordinates(part)
            ends = ["abutment" if shapely.dwithin(land, shapely.Point(p), 0.5) else "free" for p in (pc[0], pc[-1])]
            out["geom"].append(part), out["y"].append([PIER_HEIGHT] * len(pc)), out["kind"].append("pier"), out["width"].append(w)
            out["end_a"].append(ends[0]), out["end_b"].append(ends[1]), out["edge"].append(None), out["row"].append(-1), out["structure"].append(-1)
    return out


def _shorten(line, end, by):
    if line.length <= by + 1:
        return line
    c = shapely.get_coordinates(line)
    return shapely.LineString(geom.substring(c, by if end == 0 else 0.0, line.length - (by if end else 0.0)))


def _centreline(poly, land):
    """(line, width) of an elongated polygon: along its longest direction, mean width."""
    box = shapely.get_coordinates(shapely.minimum_rotated_rectangle(poly))
    a, b = box[1] - box[0], box[2] - box[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    long, u = np.hypot(*a), a / np.hypot(*a)
    v = np.array([-u[1], u[0]])
    o = box[:4].mean(0)
    pts, widths = [], []
    for s in np.linspace(-long / 2, long / 2, max(3, int(long / 5) + 1)):
        s = np.clip(s, -long / 2 + 0.3, long / 2 - 0.3)
        cut = shapely.intersection(poly, shapely.LineString([o + u * s - v * 500, o + u * s + v * 500]))
        if cut.is_empty:
            continue
        pts.append(np.array(cut.centroid.coords[0])), widths.append(cut.length)
    if len(pts) < 2:
        return []
    line = shapely.simplify(shapely.LineString(pts), 0.8)
    return [(line, float(np.clip(poly.area / line.length, 1.0, 40.0)))]


# ------------------------------------------------------------------ output

def _write(ctx, net, ways, h, height, decks, e, rail, pieces):
    np.save(ctx.out / "height.npy", height)
    records.write(ctx, "decks", {k: decks[k] for k in ("geom", "y", "kind", "width", "end_a", "end_b", "edge")})
    table.save(ctx.out / "decks.parquet", {k: (np.array(v, dtype=object) if k == "geom" else v) for k, v in decks.items()})
    # back to the edges of `roads`: pieces joined, heights along each
    count = len(e["key"]) - sum(len(p) - 1 for p in pieces.values())
    raised = net.deck[:len(e["key"])] >= 0
    prof_s, prof_y = [], []
    heights = {"edge": [], "key": [], "bridge": [], "geom": [], "y": []}
    for i in range(count):
        parts = pieces.get(i, [(i, 0.0, None)])
        ss = np.concatenate([net.s[net.start[j]:net.start[j + 1]][k > 0:] + lo for k, (j, lo, _) in enumerate(parts)])
        yy = np.concatenate([h[net.start[j]:net.start[j + 1]][k > 0:] for k, (j, _, _) in enumerate(parts)])
        prof_s.append(ss.tolist()), prof_y.append(yy.tolist())
        up = any(raised[j] for j, _, _ in parts)
        if not up and e["level"][i] == 0:
            continue
        if len(parts) > 1:
            # partly on a deck: more vertices, so that straight lines between them follow the ground
            xz, y = [], []
            for k, (j, _, _) in enumerate(parts):
                q, v = ways[j].xz, h[net.start[j]:net.start[j + 1]]
                if not raised[j]:
                    v = raster.height_at(height, *q.T)
                elif k:                                   # at the seam the slab decides
                    y[-1][-1] = v[0]
                xz.append(q[k > 0:]), y.append(np.array(v[k > 0:]))
            xz, y = np.vstack(xz), np.concatenate(y)
        else:
            xz = shapely.get_coordinates(e["geom"][i])
            if not up:                                    # it lies on the ground: vertices close enough to follow it
                xz = shapely.get_coordinates(shapely.segmentize(e["geom"][i], 2.0))
            y = _profile_at(net, h, np.full(len(xz), i), geom.cumlen(xz)) if up else raster.height_at(height, *xz.T)
        heights["edge"].append(i), heights["key"].append(e["key"][i]), heights["bridge"].append(bool(up))
        heights["geom"].append(shapely.LineString(xz)), heights["y"].append(np.asarray(y, float).tolist())
    heights["geom"] = np.array(heights["geom"], dtype=object)
    table.save(ctx.out / "edge_heights.parquet", heights)
    table.save(ctx.out / "profiles.parquet", {"edge": np.arange(count), "s": prof_s, "y": prof_y})
    _check_decks(decks, height, heights)
    r = [k for k in range(len(ways)) if ways[k].kind == "rail"]
    table.save(ctx.out / "rail.parquet", {
        "row": [ways[k].row for k in r], "key": [rail["key"][ways[k].row] for k in r],
        "deck": [bool(ways[k].deck >= 0) for k in r],
        "geom": np.array([shapely.LineString(ways[k].xz) for k in r], dtype=object),
        "y": [h[net.start[k]:net.start[k + 1]].tolist() for k in r]})


def _report(ctx, net, ways, structures, h, height, base, sea, clear, foot, e, d, sep, decks):
    """Everything the brief asks to be measured, on the final grid; and the invariants."""
    check(((height > 0) == ~sea).all() and np.isfinite(height).all(), "a land node at or below 0 or a sea node at or above 0")
    rows = {}
    for c in clear:
        rows.setdefault(c["structure"], []).append((_clearance(net, h, height, c), c["need"] - CLEAR_MARGIN, c["x"], c["z"], sep["case"][c["row"]]))
    sites = []
    for q, st in enumerate(structures):
        rr = rows.get(q, [])
        worst = min(rr, key=lambda r: r[0] - r[1], default=None)
        x, z = (worst[2], worst[3]) if worst else ways[st["ways"][0]].xz.mean(0)
        slopes = []
        for end in (0, 1):
            key = _end_nodes(ways, st)[end]
            v = [0.0]
            for w, at_b in net.node_ways[key]:
                if ways[w].deck < 0:
                    s = net.s[net.start[w]:net.start[w + 1]]
                    y = h[net.start[w]:net.start[w + 1]]
                    m = (s[-1] - s if at_b else s) <= 60
                    m[-1 if at_b else 0] = True
                    ss, yy = s[m], y[m]
                    if len(ss) > 1:
                        v.append(float(np.abs(np.diff(yy) / np.maximum(np.diff(ss), 0.5)).max()))
            slopes.append(round(100 * max(v), 1))
        sites.append({"site": int(d["site"][st["row"]]) if st["row"] >= 0 else -1, "deck": st["row"], "kind": st["kind"],
                      "x": round(float(x), 1), "z": round(float(z), 1), "clearance": round(float(worst[0]), 2) if worst else None,
                      "required": worst[1] if worst else 0, "length": round(float(st["cum"][-1]), 1),
                      "deck_grade": round(100 * abs(st["y"][1] - st["y"][0]) / float(st["cum"][-1]), 1),
                      "approach_grades": slopes, "shortfall": round(float(d["shortfall"][st["row"]]), 1) if st["row"] >= 0 else 0})
    steep = []
    for q, st in enumerate(structures):            # a slab along the water lies on the quay, not in the air
        if st["shore"]:
            r = slice(net.start[st["ways"][0]], net.start[st["ways"][0] + 1])
            up = float((h[r] - net.base[r]).max())
            check(up < QUAY_RISE, f"the slab along the water at ({sites[q]['x']}, {sites[q]['z']}) stands {up:.1f} m over the quay")
        limit = max(ways[i].grade for i in st["ways"])
        if sites[q]["deck_grade"] > 100 * limit + (SHORT_GRADE if st["cum"][-1] < SHORT_SLAB else DECK_GRADE):
            steep.append(f"({sites[q]['x']}, {sites[q]['z']}) {st['cum'][-1]:.0f} m, {sites[q]['deck_grade']} %, limit {100 * limit:.0f} %")
        check("free" not in st["ends"] or st["shore"], f"the deck at ({sites[q]['x']}, {sites[q]['z']}) ends in the air; drop it in overrides/roads.json")
    check(not steep, f"decks steeper than their class allows: {steep}")
    stands = _through_slabs(net, ways, structures, h, height)
    ctx.log(f"terrain above the surface of a deck: {stands}")
    check(stands["most_m"] < SLAB_TOLERANCE, f"terrain through a deck: {stands}")
    low = [s for s in sites if s["clearance"] is not None and s["clearance"] < s["required"] - 0.005]

    # longitudinal grade of the profile, at grade
    seg, ds = net.seg, net.ds
    road = (net.kind[net.way[seg[:, 0]]] == "road") & (net.deck[net.way[seg[:, 0]]] < 0)
    limit = np.array([w.grade for w in ways])[net.way[seg[:, 0]]]
    slope = np.abs(h[seg[:, 1]] - h[seg[:, 0]]) / np.maximum(ds, 1e-6)
    # on the ground itself, between profile points
    ty = raster.height_at(height, net.xz[:, 0], net.xz[:, 1])
    real = np.abs(ty[seg[:, 1]] - ty[seg[:, 0]]) / np.maximum(ds, 1e-6)
    grade = {"profile_within": round(float(ds[road & (slope <= limit + 0.002)].sum() / ds[road].sum()), 5),
             "terrain_within": round(float(ds[road & (real <= limit + 0.005)].sum() / ds[road].sum()), 5)}
    over = np.where(road, (slope - limit), -1)
    worst, seen = [], []
    for k in np.argsort(-over, kind="stable"):
        if over[k] <= 0.002 or len(worst) == 20:
            break
        p = net.xz[seg[k, 0]]
        if any(np.hypot(*(p - q)) < 80 for q in seen):
            continue
        seen.append(p)
        i = ways[net.way[seg[k, 0]]].row
        worst.append({"x": round(float(p[0])), "z": round(float(p[1])), "class": e["cls"][i], "name": e["name"][i],
                      "grade": round(100 * float(slope[k]), 1), "limit": round(100 * float(limit[k]), 1)})

    flat = _flatness(ctx, net, ways, height, e)
    off = np.abs(h - net.base)
    g = net.deck[net.way] < 0
    cut = height - base
    stats = {
        "flatness": flat, "grade": grade, "grade_worst": worst, "sites": sites, "footbridges": foot, "below_clearance": low,
        "offset_m": {"p50": round(float(np.median(off[g])), 2), "p95": round(float(np.percentile(off[g], 95)), 2), "max": round(float(off[g].max()), 2)},
        "terrain_change_m": {"nodes_over_0.5": int((np.abs(cut) > 0.5).sum()), "max_fill": round(float(cut.max()), 2), "max_cut": round(float(-cut.min()), 2)},
        "profile_against_terrain_m": {"p99": round(float(np.percentile(np.abs(ty - h)[g], 99)), 3), "max": round(float(np.abs(ty - h)[g].max()), 2)},
        "low_points": _low_points(net, ways, height),
        "decks": {k: int(sum(v == k for v in decks["kind"])) for k in ("road", "rail", "foot", "pier")},
    }
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1) + "\n")
    short = {k: v for k, v in stats.items() if k not in ("sites", "footbridges", "grade_worst")}
    ctx.log(json.dumps(short))
    for s in sites:
        ctx.log("  " + json.dumps(s))
    check(not low, f"{len(low)} decks below their clearance: {low[:4]}")


def _through_slabs(net, ways, structures, h, height):
    """How far the terrain rises over the surface of the decks, their metres in the abutments included."""
    U, E, _ = _slab_rows(net, ways, structures)
    up = U @ height.ravel().astype(np.float64) - E @ h
    return {"most_m": round(float(up.max()), 3), "places": len(up), "over_0.1": int((up > 0.1).sum())}


def _low_points(net, ways, height):
    """Places where a road or track on the ground lies at or below 0.2 m."""
    y = raster.height_at(height, net.xz[:, 0], net.xz[:, 1])
    k = np.flatnonzero((net.deck[net.way] < 0) & (y < 0.2))
    return [{"way": ways[net.way[i]].kind, "row": ways[net.way[i]].row, "x": round(float(net.xz[i, 0])), "z": round(float(net.xz[i, 1])),
             "y": round(float(y[i]), 2)} for i in k[:40]]


def _flatness(ctx, net, ways, height, e):
    """Height difference between the two carriageway edges at random places."""
    st = table.load(ctx.dep("streets") / "edges.parquet")
    rng = np.random.default_rng(20261216)
    ids = np.flatnonzero(net.deck[:len(e["key"])] < 0)
    L = np.array([ways[i].s[-1] for i in ids])
    pick = np.searchsorted(np.cumsum(L), rng.random(20000) * L.sum())
    way = ids[np.minimum(pick, len(ids) - 1)]
    s = rng.random(20000) * np.array([ways[i].s[-1] for i in way])
    out = np.empty((len(s), 2))
    c = np.empty((len(s), 2))
    for k, (w, q) in enumerate(zip(way, s)):
        c[k] = geom.point_at(ways[w].xz, q, ways[w].s)
        out[k] = geom.direction_at(ways[w].xz, q, ways[w].s)
    nrm = np.column_stack([-out[:, 1], out[:, 0]]) * net.half[way][:, None]
    diff = np.abs(raster.height_at(height, *(c + nrm).T) - raster.height_at(height, *(c - nrm).T))
    length = np.array([ways[i].s[-1] for i in way])
    mouth = (s < st["clear0"][way] + 3) | (s > length - st["clear1"][way] - 3)
    bad = np.flatnonzero(diff > 0.4)
    bad = bad[np.argsort(-diff[bad], kind="stable")]
    return {"points": len(s), "within_0.15": round(float((diff <= 0.15).mean()), 4), "within_0.4": round(float((diff <= 0.4).mean()), 5),
            "clear_of_junctions_within_0.15": round(float((diff[~mouth] <= 0.15).mean()), 4),
            "clear_of_junctions_within_0.4": round(float((diff[~mouth] <= 0.4).mean()), 5),
            "p50": round(float(np.median(diff)), 3), "p99": round(float(np.percentile(diff, 99)), 3),
            "over_0.4": [{"x": round(float(c[k, 0])), "z": round(float(c[k, 1])), "diff": round(float(diff[k]), 2), "class": e["cls"][way[k]],
                          "junction": bool(mouth[k])} for k in bad[:60]], "count_over_0.4": len(bad),
            "count_over_0.4_clear_of_junctions": int((diff[~mouth] > 0.4).sum())}


def _check_decks(decks, height, edges):
    """What the validators can only see once `graph_roads` exists, and the abutment rule."""
    at = {k: i for i, k in enumerate(edges["key"])}
    ends = {}
    for k in range(len(decks["kind"])):
        xz, y = shapely.get_coordinates(decks["geom"][k]), np.array(decks["y"][k])
        check(len(y) == len(xz), "deck heights do not match the vertices")
        for state, p, q in ((decks["end_a"][k], xz[0], y[0]), (decks["end_b"][k], xz[-1], y[-1])):
            if state == "cut":
                ends.setdefault(tuple(np.round(p, 1).tolist()), []).append(float(q))
        cum = geom.cumlen(xz)
        if decks["kind"][k] in ("road", "rail"):
            for state, near in ((decks["end_a"][k], True), (decks["end_b"][k], False)):
                if state == "abutment":
                    s = np.linspace(0, ABUTMENT, 21)
                    s = s if near else cum[-1] - s
                    p = geom.point_at(xz, s, cum)
                    off = np.abs(raster.height_at(height, *p.T) - np.interp(s, cum, y)).max()
                    check(off <= 0.035, f"deck {k} is {off:.3f} m off the terrain at an abutment near ({xz[0][0]:.0f}, {xz[0][1]:.0f})")
        if decks["kind"][k] == "road":
            i = at[decks["edge"][k]]
            line, ys = edges["geom"][i], edges["y"][i]
            a = ABUTMENT if decks["end_a"][k] == "abutment" else 0
            b = cum[-1] - (ABUTMENT if decks["end_b"][k] == "abutment" else 0)
            p = shapely.points(geom.point_at(xz, np.linspace(a, b, 9), cum))
            check(shapely.distance(line, p).max() < 0.1, f"deck {k} is not on edge {decks['edge'][k]}")
            yy = np.interp(shapely.line_locate_point(line, p), geom.cumlen(shapely.get_coordinates(line)), ys)
            off = np.abs(yy - np.interp(np.linspace(a, b, 9), cum, y))
            check(off.max() < 0.03, f"deck {k} differs from the heights of its edge {decks['edge'][k]} by {off.max():.3f} m; at nine places: "
                  f"{np.round(off, 3).tolist()}, from ({xz[0][0]:.0f}, {xz[0][1]:.0f}) to ({xz[-1][0]:.0f}, {xz[-1][1]:.0f}), {cum[-1]:.1f} m")
    for p, ys in ends.items():
        check(len(ys) >= 2 and max(ys) - min(ys) < 0.01, f"cut deck end at {p} without a matching piece")

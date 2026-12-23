"""The road network: DESIGN §5.6 (edges, nodes, classes, widths, roundabouts) and §5.8
(grade-separation cases, decks), plus the non-drivable ways, the railway and the circuit.

Outputs, columns and rules: roads.md. Heights are not solved here (stage `grade`).
"""
import collections
import json

import numpy as np
import shapely

from common import classes, geom, network, separation, table, world
from common.stage import check

NAME = "roads"
DEPS = ["fetch"]
OVERRIDES = ["roads.json", "autodromo.json"]

MIN_HALF, WALL_GAP = 1.4, 0.3            # corridor fit, m
NARROW_BELOW = 4.8                       # two-way carriageway narrower than this: one shared lane
MIN_LANE = 2.5                           # lanes are dropped until each is at least this wide
MAPPED_WIDTH_MIN = 4.5                   # width_rules below this are ignored
MIN_EDGE = 0.5                           # m; shorter edges are contracted into one node
SPEED_STEP = 10                          # km/h; larger speed changes split an edge
CANOPY = {"roof", "carport", "shelter"}  # building classes that never narrow a road
UNPAVED = {"unpaved", "gravel", "dirt"}
COBBLE = {"paving_stones", "cobblestone", "sett"}


def run(ctx):
    with ctx.timer("segments"):
        segments = network.load(ctx.raw("transportation_segment"))
        track = ctx.overrides / "autodromo.json"
        if track.exists():
            segments += network.circuit(json.loads(track.read_text(encoding="utf-8")))
        else:
            ctx.log("no overrides/autodromo.json: the circuit is not in the network")
        overrides = _Overrides(json.loads((ctx.overrides / "roads.json").read_text(encoding="utf-8")))
        segments = overrides.without_dropped(segments)
        roads = [s for s in segments if s.kind == "road"]

    with ctx.timer("crossings and decks"):
        crossings = separation.find_crossings(segments, _kept, _corridor_width)
        junctions = _connector_index(roads)
        decks = separation.build_decks(crossings, segments, _kept, _corridor_width, junctions)
        for d, deck in enumerate(decks):
            for k in deck.crossings:
                crossings[k].deck = d

    with ctx.timer("graph"):
        net = _Graph(roads, junctions, crossings, decks, overrides)
        rings = _find_rings(net)
        net.finish(rings)

    with ctx.timer("corridor fit"):
        blocks = _footprints(ctx)
        fit = _fit_widths(net, blocks)

    net.number()

    with ctx.timer("records"):
        t = _edge_tables(net, rings, blocks)
        t |= _separation_tables(net, crossings, decks, blocks)
        t["ways"], t["rail"] = _way_tables(segments, decks, crossings)
        t["crossings"] = _crossing_records(ctx, net, segments)
        for name, columns in t.items():
            table.save(ctx.out / f"{name}.parquet", columns)

    stats = _check_and_count(net, t, rings, fit, blocks)
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    (ctx.out / "sites.json").write_text(json.dumps(_site_list(crossings, t), indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    ctx.log(json.dumps({k: stats[k] for k in ("edges", "nodes", "drivable_km", "roundabouts", "largest_component", "cases")}))


# ------------------------------------------------------------------ attributes

def _garage(a, cls):
    """Case 1: service parts below ground are not built."""
    return cls == "service" and (a["level"] < 0 or a["tunnel"])


def _kept(seg, s):
    return not (seg.kind == "road" and _garage(seg.at(s), seg.cls))


def _class_of(seg, a):
    return network.road_class(seg.cls, a["sub"], a["link"])


def _table_width(cls, oneway):
    e = classes.entry("roadClass", cls)
    return float(e["widthOneWay"] if oneway else e["width"])


def _corridor_width(seg, s):
    """Unfitted corridor width, used for crossings and deck lengths."""
    if seg.kind == "rail":
        return separation.RAIL_WIDTH
    if seg.kind == "walk":
        return separation.WALK_WIDTH
    a = seg.at(s)
    w = _table_width(_class_of(seg, a), a["oneway"])
    return max(w, a["width"]) if a["width"] and a["width"] >= MAPPED_WIDTH_MIN else w


def _surface(a, cls):
    """Surface class name of a carriageway."""
    if a["surface"] in UNPAVED:
        return "gravel" if a["surface"] == "gravel" else "dirt"
    if a["surface"] in COBBLE:
        return "cobble"
    return {"parkingAisle": "parking", "circuit": "track"}.get(cls, "asphalt")


class _Overrides:
    """overrides/roads.json: every rule that matches an edge applies, later ones last."""

    KEYS = {"name", "classes", "oneway", "segment", "width", "lanesF", "lanesB", "speed", "fit", "optional", "why"}

    def __init__(self, data):
        self.rules, self.used = data["rules"], collections.Counter()
        for r in self.rules:
            check(set(r) <= self.KEYS and "why" in r and ("name" in r or "segment" in r),
                  f"overrides/roads.json: bad rule {r}")
        self.drop = data.get("drop", [])
        check(all(set(r) == {"segment", "why"} for r in self.drop), "overrides/roads.json: a dropped segment needs `segment` and `why` only")

    def without_dropped(self, segments):
        gone = {r["segment"] for r in self.drop}
        missing = gone - {s.id for s in segments}
        check(not missing, f"overrides/roads.json: dropped segments that do not exist: {sorted(missing)}")
        return [s for s in segments if s.id not in gone]

    def find(self, e):
        found = {}
        for k, r in enumerate(self.rules):
            if r.get("name", e.name) == e.name and r.get("segment", e.seg.id) == e.seg.id \
                    and e.cls in r.get("classes", [e.cls]) and r.get("oneway", e.oneway) == e.oneway:
                self.used[k] += 1
                found |= r
        return found


# ------------------------------------------------------------------ graph

def _connector_index(roads):
    """{connector id: [(segment, s)]} over the kept parts of the drivable segments."""
    out = collections.defaultdict(list)
    for seg in roads:
        for s, cid in seg.connectors:
            near = [min(max(s + d, 0.0), seg.length) for d in (-0.1, 0.1)]
            if network.inside(seg.point(s)) and any(_kept(seg, x) for x in near):
                out[cid].append((seg, s))
    return dict(out)


class _Edge:
    """One directed-by-digitisation stretch of a segment between two nodes."""

    def __init__(self, seg, s0, s1, a, cls):
        self.seg, self.s0, self.s1, self.a, self.cls = seg, s0, s1, a, cls
        self.t0 = s0 / seg.length
        self.key = f"{seg.id}@{self.t0:.6f}"
        self.coords = seg.part(s0, s1)
        self.name, self.oneway = a["name"], a["oneway"]
        self.level, self.flags, self.deck, self.ring = 0, set(), -1, -1
        self.nodes = [None, None]

    @property
    def line(self):
        return shapely.linestrings(self.coords)


class _Graph:
    def __init__(self, roads, junctions, crossings, decks, overrides):
        self.overrides = overrides
        self.edges, self.garages = [], []
        self.node_xz, self.node_flags = {}, collections.defaultdict(set)
        self.connector_edges = []                       # (connector id, edge, s on the edge)
        deck_of = collections.defaultdict(list)
        for d, deck in enumerate(decks):
            for seg, s0, s1, _ in deck.parts:
                deck_of[seg.id].append((s0, s1, d))
        under = collections.defaultdict(list)           # segment id -> positions that lie under a deck
        for c in crossings:
            if c.case == "over":
                under[c.lower.id].append(c.s_lower)
        for seg in roads:
            self._cut(seg, junctions, deck_of[seg.id], under[seg.id])
        self._contract()

    # ---- construction

    def _cut(self, seg, junctions, decks, under):
        cuts = {0.0: None, seg.length: None}
        for s, cid in seg.connectors:
            if s in cuts or len(junctions.get(cid, [])) > 1:
                cuts[s] = cid
        fixed = sorted(cuts)

        def add(s):
            near = min(fixed, key=lambda c: abs(c - s))
            s = near if abs(near - s) <= network.SNAP else s
            if not any(abs(c - s) < 0.05 for c in cuts):
                cuts[s] = None

        for s0, s1, _ in decks:
            add(s0)
            add(s1)
        for s in self._attribute_cuts(seg):
            add(s)
        stations = sorted(cuts)
        node = {}
        for s in stations:
            xz = seg.point(s)
            key = cuts[s] or f"{seg.id}#{s / seg.length:.6f}"
            node[s] = (key, xz)
        for s0, s1 in zip(stations, stations[1:]):
            mid = (s0 + s1) / 2
            if not network.inside(seg.point(mid)):
                continue
            a = seg.at(mid)
            if _garage(a, seg.cls):
                self.garages.append((seg, s0, s1, node[s0][0], node[s1][0]))
                continue
            e = _Edge(seg, s0, s1, a, _class_of(seg, a))
            e.nodes = [node[s0][0], node[s1][0]]
            for s in (s0, s1):
                self.node_xz.setdefault(node[s][0], node[s][1])
                if _on_border(node[s][1]):
                    self.node_flags[node[s][0]].add("worldEdge")
            e.deck = next((d for d0, d1, d in decks if d0 - 0.06 <= mid <= d1 + 0.06), -1)
            below = any(s0 - 0.5 <= s <= s1 + 0.5 for s in under)
            e.level = max(1, a["level"]) if e.deck >= 0 else a["level"] if a["level"] < 0 and below else 0
            e.flags = {f for f, on in (
                ("circuit", e.cls == "circuit"),
                ("bridge", e.deck >= 0), ("tunnel", a["tunnel"]), ("link", a["link"]), ("unpaved", a["surface"] in UNPAVED),
                ("private", a["private"] or a["closed"])) if on}
            self.edges.append(e)
            for s, cid in seg.connectors:
                if s0 - 0.01 <= s <= s1 + 0.01:
                    self.connector_edges.append((cid, e, s - s0))

    @staticmethod
    def _attribute_cuts(seg):
        """Boundaries at which an edge has to end although no road joins there."""
        cuts = [0.0, *[c for c in seg.cuts if 0 < c < seg.length], seg.length]
        state = [seg.at((a + b) / 2) for a, b in zip(cuts, cuts[1:])]
        out = []
        for s, a, b in zip(cuts[1:], state, state[1:]):
            keys = ("level", "bridge", "tunnel", "covered", "oneway", "private", "closed")
            limits = [x["speed"] or classes.entry("roadClass", _class_of(seg, x))["speed"] for x in (a, b)]
            if any(a[k] != b[k] for k in keys) or _class_of(seg, a) != _class_of(seg, b) or a["link"] != b["link"] \
                    or (a["surface"] in UNPAVED) != (b["surface"] in UNPAVED) or abs(limits[0] - limits[1]) > SPEED_STEP \
                    or network.inside(seg.point(s - 0.01)) != network.inside(seg.point(s + 0.01)):
                out.append(s)
        return out

    def _contract(self):
        """Merge the ends of edges shorter than MIN_EDGE (duplicate map nodes)."""
        parent = {}

        def find(k):
            while parent.get(k, k) != k:
                k = parent[k]
            return k

        self.contracted = 0
        for e in self.edges:
            if geom.cumlen(e.coords)[-1] < MIN_EDGE:
                a, b = sorted(map(find, e.nodes), key=lambda k: ("worldEdge" not in self.node_flags[k], k))
                if a != b:
                    parent[b] = a
                e.cls = None
                self.contracted += 1
        dropped = {id(e): e for e in self.edges if e.cls is None}
        self.edges = [e for e in self.edges if e.cls is not None]
        for e in self.edges:
            e.nodes = [find(k) for k in e.nodes]
            for i, k in ((0, e.nodes[0]), (-1, e.nodes[1])):
                e.coords[i] = self.node_xz[k]
            e.coords = _tidy(e.coords)
        self.garages = [(g, s0, s1, find(a), find(b)) for g, s0, s1, a, b in self.garages]
        self.connector_edges = [c for c in self.connector_edges if id(c[1]) not in dropped]
        self.edges = [p for e in self.edges for p in self._split_loop(e)]
        self.node_xz = {k: self.node_xz[k] for e in self.edges for k in e.nodes}

    def _split_loop(self, e):
        """An edge that returns to its own start gets a node of degree 2 halfway."""
        if e.nodes[0] != e.nodes[1]:
            return [e]
        cum = geom.cumlen(e.coords)
        i = int(np.clip(np.argmin(np.abs(cum - cum[-1] / 2)), 1, len(cum) - 2))
        s = e.s0 + float(cum[i])
        half = _Edge(e.seg, s, e.s1, e.a, e.cls)
        half.coords, e.coords = e.coords[i:].copy(), e.coords[:i + 1].copy()
        key = f"{e.seg.id}#{s / e.seg.length:.6f}"
        self.node_xz[key] = e.coords[-1].copy()
        half.level, half.flags, half.deck = e.level, set(e.flags), e.deck
        half.nodes, e.nodes, e.s1 = [key, e.nodes[1]], [e.nodes[0], key], s
        moved = [c for c in self.connector_edges if c[1] is e and c[2] > cum[i]]
        self.connector_edges = [c for c in self.connector_edges if not (c[1] is e and c[2] > cum[i])] + \
            [(cid, half, at - float(cum[i])) for cid, _, at in moved]
        return [e, half]

    # ---- attributes that need the whole graph

    def finish(self, rings):
        for r, ring in enumerate(rings):
            for e in ring["edges"]:
                e.ring, e.oneway = r, True
                e.flags.add("roundabout")
                for k in e.nodes:
                    self.node_flags[k].add("ring")
        degree = collections.Counter(k for e in self.edges for k in e.nodes)
        portals = {k for *_, a, b in self.garages for k in (a, b)}
        for k in self.node_xz:
            if degree[k] == 1 and k in portals and "worldEdge" not in self.node_flags[k]:
                self.node_flags[k].add("garage")
        for e in self.edges:
            ends = [self.node_flags[k] for k in e.nodes]
            for flag in ("worldEdge", "garage"):
                if any(flag in f for f in ends):
                    e.flags.add(flag)
            if any(degree[k] == 1 and not f & {"worldEdge", "garage"} for k, f in zip(e.nodes, ends)):
                e.flags.add("deadEnd")
            row, rule = classes.entry("roadClass", e.cls), self.overrides.find(e)
            e.fit = rule.get("fit", True)
            e.class_width = _table_width(e.cls, e.oneway)
            e.lanes = [row["lanesOneWay"], 0] if e.oneway else [row["lanes"], row["lanes"]]
            if e.a["width"] and e.a["width"] >= MAPPED_WIDTH_MIN:
                e.class_width = float(e.a["width"])
                if e.cls == "motorway":                 # extra lanes only where a mapped width shows them
                    e.lanes[0] = min(4, max(e.lanes[0], int(e.class_width // 3.5)))
            e.class_width = float(rule.get("width", e.class_width))
            e.lanes = [rule.get("lanesF", e.lanes[0]), 0 if e.oneway else rule.get("lanesB", e.lanes[1])]
            e.speed = int(rule.get("speed", e.a["speed"] or row["speed"]))
            e.surface = _surface(e.a, e.cls)
            e.width = e.class_width

    def at_node(self, key):
        """Edges that end at a node."""
        if not hasattr(self, "_at"):
            self._at = collections.defaultdict(list)
            for e in self.edges:
                for k in e.nodes:
                    self._at[k].append(e)
        return self._at[key]

    def number(self):
        """Final order: edges by (segment id, start), circuit last; nodes by (z, x)."""
        self.edges.sort(key=lambda e: (e.cls == "circuit", e.seg.id, e.t0))
        self.node_keys = sorted(self.node_xz, key=lambda k: (self.node_xz[k][1], self.node_xz[k][0], k))
        self.node_id = {k: i for i, k in enumerate(self.node_keys)}
        self.edge_id = {id(e): i for i, e in enumerate(self.edges)}


def _tidy(coords):
    """Drop interior vertices closer than 0.15 m to the vertex before them or to the end.

    The data format stores decimetres and forbids equal consecutive vertices.
    """
    keep = [0]
    for i in range(1, len(coords) - 1):
        if np.hypot(*(coords[i] - coords[keep[-1]])) >= 0.15 and np.hypot(*(coords[i] - coords[-1])) >= 0.15:
            keep.append(i)
    return coords[[*keep, len(coords) - 1]]


def _on_border(p, eps=1e-6):
    return min(abs(p[0] - world.X_MIN), abs(p[0] - world.X_MAX), abs(p[1] - world.Z_MIN), abs(p[1] - world.Z_MAX)) < eps


# ------------------------------------------------------------------ roundabouts

def _find_rings(net):
    """Faces of the drivable network that are round and digitised anticlockwise."""
    lines = np.array([e.line for e in net.edges], dtype=object)
    faces = geom.polygons([shapely.polygonize(lines)])
    area, perimeter = shapely.area(faces), shapely.length(shapely.get_exterior_ring(faces))
    round_ = (4 * np.pi * area / perimeter ** 2 >= 0.85) & (area >= 12) & (area <= 12000)
    faces, area = faces[round_], area[round_]
    outline = shapely.get_exterior_ring(faces)
    near = shapely.STRtree(lines).query(outline, predicate="dwithin", distance=1e-3)
    members = collections.defaultdict(list)
    mids = shapely.line_interpolate_point(lines, 0.37, normalized=True)
    for f, k in near.T:
        if shapely.distance(outline[f], mids[k]) < 2e-3:
            members[int(f)].append(int(k))
    rings = []
    for f in range(len(faces)):
        c = np.array(shapely.centroid(faces[f]).coords[0])
        edges = [net.edges[k] for k in members[f]]
        if not edges or not all(geom.signed_area_xz(np.vstack([c, e.coords])) < 0 for e in edges):
            continue
        total = sum(shapely.length(e.line) for e in edges)
        check(abs(total - shapely.length(outline[f])) < 0.05, f"roundabout at {c.round()} is not covered by its edges")
        by_start = {e.nodes[0]: e for e in edges}
        first = min(edges, key=lambda e: e.key)
        chain = [first]
        while (e := by_start.get(chain[-1].nodes[1])) is not first:
            check(e is not None and len(chain) < 100, f"roundabout at {c.round()} is not a closed chain")
            chain.append(e)
        rings.append({"edges": chain, "x": c[0], "z": c[1], "area": float(area[f]), "perimeter": float(total),
                      "radius": float(np.sqrt(area[f] / np.pi))})
    rings.sort(key=lambda r: (r["z"], r["x"]))
    seen = collections.Counter(id(e) for r in rings for e in r["edges"])
    check(not seen or max(seen.values()) == 1, "an edge belongs to two roundabouts")
    return rings


# ------------------------------------------------------------------ corridor fit

def _footprints(ctx):
    """Footprints that limit carriageways: ground-level, no canopies, at least 6 m2."""
    t = geom.load_raw(ctx.raw("buildings_building"), ["class", "is_underground"])
    solid = np.array([c not in CANOPY and not u for c, u in zip(t["class"], t["is_underground"])])
    solid &= shapely.area(t["geometry"]) >= 6.0
    return {"id": t["id"][solid], "geometry": t["geometry"][solid]}


def _fit_widths(net, blocks):
    """half-width = clamp(clear distance - 0.3, 1.4, class half-width) for every edge."""
    # on decks and in covered stretches the building is above, below or cut open
    fitted = [e for e in net.edges if e.fit and e.cls != "circuit" and e.deck < 0 and not e.a["covered"] and not e.a["tunnel"]]
    lines = np.array([e.line for e in fitted], dtype=object)
    reach = np.array([e.class_width / 2 + WALL_GAP for e in fitted])
    i, j = shapely.STRtree(blocks["geometry"]).query(lines, predicate="dwithin", distance=reach)
    clear = np.full(len(fitted), np.inf)
    np.minimum.at(clear, i, shapely.distance(lines[i], blocks["geometry"][j]))
    through = 0
    for e, d in zip(fitted, clear):
        half = min(max(d - WALL_GAP, MIN_HALF), e.class_width / 2)
        through += d < MIN_HALF
        e.width, e.clear = 2 * half, float(d)
        while max(e.lanes) > 1 and e.width / sum(e.lanes) < MIN_LANE:
            e.lanes = [max(1, n - 1) if n else 0 for n in e.lanes]
    for e in net.edges:
        if not e.oneway and e.width < NARROW_BELOW:
            e.flags.add("narrow")
            e.lanes = [1, 1]
    return {"edges_fitted": len(fitted), "narrowed": int(sum(e.width < e.class_width - 0.01 for e in fitted)),
            "building_inside_core": int(through)}


# ------------------------------------------------------------------ output tables

def _flag_string(e):
    names = set(e.flags) | ({"oneway"} if e.oneway else set())
    return " ".join(n for n in classes.names("edgeFlag") if n in names)


def _edge_tables(net, rings, blocks):
    E, nid = net.edges, net.node_id
    degree = collections.Counter(k for e in E for k in e.nodes)
    edges = {
        "key": [e.key for e in E], "seg": [e.seg.id for e in E],
        "t0": np.array([e.t0 for e in E]), "t1": np.array([e.s1 / e.seg.length for e in E]),
        "a": [e.nodes[0] for e in E], "b": [e.nodes[1] for e in E],
        "ai": np.array([nid[e.nodes[0]] for e in E]), "bi": np.array([nid[e.nodes[1]] for e in E]),
        "cls": [e.cls for e in E], "name": [e.name for e in E],
        "lanes_f": np.array([e.lanes[0] for e in E]), "lanes_b": np.array([e.lanes[1] for e in E]),
        "speed": np.array([e.speed for e in E]),
        "width": np.array([e.width for e in E]), "class_width": np.array([e.class_width for e in E]),
        "flags": [_flag_string(e) for e in E], "level": np.array([e.level for e in E]),
        "surface": [e.surface for e in E], "covered": np.array([e.a["covered"] for e in E]),
        "deck": np.array([e.deck for e in E]), "ring": np.array([e.ring for e in E]),
        "length": np.array([geom.cumlen(e.coords)[-1] for e in E]),
        "geom": np.array([e.line for e in E], dtype=object),
    }
    K = net.node_keys
    nodes = {
        "key": K, "x": np.array([net.node_xz[k][0] for k in K]), "z": np.array([net.node_xz[k][1] for k in K]),
        "flags": [" ".join(n for n in classes.names("nodeFlag") if n in net.node_flags[k]) for k in K],
        "degree": np.array([degree[k] for k in K]),
    }
    ids = net.edge_id
    faces = np.array([shapely.polygons(np.vstack([x.coords[:-1] for x in r["edges"]])) for r in rings], dtype=object)
    big = shapely.area(blocks["geometry"]) >= 20.0
    inner = np.unique(shapely.STRtree(faces).query(shapely.centroid(blocks["geometry"][big]), predicate="within")[1])
    ring_rows = {
        "x": np.array([r["x"] for r in rings]), "z": np.array([r["z"] for r in rings]),
        "radius": np.array([r["radius"] for r in rings]), "area": np.array([r["area"] for r in rings]),
        "perimeter": np.array([r["perimeter"] for r in rings]),
        "width": np.array([max(e.width for e in r["edges"]) for r in rings]),
        "name": [next((e.name for e in r["edges"] if e.name), None) for r in rings],
        "cls": [min((e.cls for e in r["edges"]), key=lambda c: classes.entry("roadClass", c)["rank"]) for r in rings],
        "built": np.isin(np.arange(len(rings)), inner),
        "edges": [[ids[id(e)] for e in r["edges"]] for r in rings],
    }
    approach = [(i, d, nid[k], e_ring) for i, e in enumerate(E) if e.ring < 0
                for d, k in ((0, e.nodes[1]), (1, e.nodes[0]))
                if "ring" in net.node_flags[k] and (d == 0 or not e.oneway)
                for e_ring in [next(o.ring for o in net.at_node(k) if o.ring >= 0)]]
    approaches = {n: np.array([a[c] for a in approach], dtype=np.int64) for c, n in enumerate(("edge", "dir", "node", "ring"))}
    seen, rows = set(), []
    for cid, e, s in net.connector_edges:
        i = ids[id(e)]
        s = float(np.clip(s, 0, edges["length"][i]))
        if (cid, i) not in seen:
            seen.add((cid, i))
            rows.append((cid, i, s))
    rows.sort()
    connectors = {"connector": [r[0] for r in rows], "edge": np.array([r[1] for r in rows]), "s": np.array([r[2] for r in rows])}
    return {"edges": edges, "nodes": nodes, "roundabouts": ring_rows, "ring_approaches": approaches, "connectors": connectors}


def _separation_tables(net, crossings, decks, blocks):
    sites = separation.cluster_sites([(c.x, c.z) for c in crossings])
    way_edges = collections.defaultdict(list)
    for i, e in enumerate(net.edges):
        way_edges[e.seg.id].append((e.s0, e.s1, i))

    def edge_at(seg, s):
        return next((i for s0, s1, i in way_edges[seg.id] if s0 - 0.01 <= s <= s1 + 0.01), -1)

    cross = {
        "case": [c.case for c in crossings], "site": np.array(sites, dtype=np.int64),
        "x": np.array([c.x for c in crossings]), "z": np.array([c.z for c in crossings]),
        "upper_kind": [c.upper.kind for c in crossings], "upper_seg": [c.upper.id for c in crossings],
        "upper_s": np.array([c.s_upper for c in crossings]), "upper_edge": np.array([edge_at(c.upper, c.s_upper) for c in crossings]),
        "lower_kind": [c.lower.kind for c in crossings], "lower_seg": [c.lower.id for c in crossings],
        "lower_s": np.array([c.s_lower for c in crossings]), "lower_edge": np.array([edge_at(c.lower, c.s_lower) for c in crossings]),
        "lower_width": np.array([c.lower_width for c in crossings]), "angle": np.array([c.angle for c in crossings]),
        "clearance": np.array([c.clearance for c in crossings]), "deck": np.array([c.deck for c in crossings], dtype=np.int64),
    }
    deck_edges = collections.defaultdict(list)
    for i, e in enumerate(net.edges):
        if e.deck >= 0:
            deck_edges[e.deck].append(i)
    rows = collections.defaultdict(list)
    for d, deck in enumerate(decks):
        order, rev = [], []
        for seg, s0, s1, r in deck.parts:
            mine = [i for i in deck_edges[d] if net.edges[i].seg is seg and s0 - 0.6 <= (net.edges[i].s0 + net.edges[i].s1) / 2 <= s1 + 0.6]
            mine.sort(key=lambda i: net.edges[i].s0, reverse=r)
            order += mine
            rev += [r] * len(mine)
        if deck.kind == "road":
            check(order, f"deck {d} at {separation.deck_line(deck)[0].round()} carries no edge")
            lines = [net.edges[i].coords[::-1] if r else net.edges[i].coords for i, r in zip(order, rev)]
            check(all(np.hypot(*(q[0] - p[-1])) < 1e-6 for p, q in zip(lines, lines[1:])),
                  f"the edges of the deck at {lines[0][0].round()} do not follow each other")
            line = np.vstack([lines[0], *[c[1:] for c in lines[1:]]])
            width = max(net.edges[i].width for i in order)
        else:
            line = separation.deck_line(deck)
            width = separation.RAIL_WIDTH if deck.kind == "rail" else separation.WALK_WIDTH
        mine = [crossings[k] for k in deck.crossings]
        rows["kind"].append(deck.kind)
        rows["site"].append(sites[deck.anchor])
        rows["width"].append(float(width))
        rows["length"].append(float(geom.cumlen(line)[-1]))
        rows["clearance"].append(max((c.clearance for c in mine), default=crossings[deck.anchor].clearance))
        rows["edges"].append(order)
        rows["reversed"].append([bool(r) for r in rev])
        rows["segs"].append([seg.id for seg, *_ in deck.parts])
        rows["seg_s0"].append([float(s0) for _, s0, _, _ in deck.parts])
        rows["seg_s1"].append([float(s1) for _, _, s1, _ in deck.parts])
        rows["crossings"].append([int(k) for k in deck.crossings])
        rows["shortfall"].append(float(deck.shortfall))
        rows["geom"].append(shapely.linestrings(line))
    # two decks that share a node go on into each other there
    ends = collections.Counter()
    for g in rows["geom"]:
        ends.update({_mm(g.coords[0]), _mm(g.coords[-1])})
    for k, name in ((0, "end_a"), (-1, "end_b")):
        rows[name] = ["cut" if ends[_mm(g.coords[k])] > 1 else "stairs" if kind == "foot" else "abutment"
                      for g, kind in zip(rows["geom"], rows["kind"])]
    order = ("kind", "site", "width", "length", "clearance", "edges", "reversed", "segs", "seg_s0", "seg_s1", "crossings",
             "end_a", "end_b", "shortfall", "geom")
    deck_table = {k: np.array(rows[k]) if k in ("site", "width", "length", "clearance", "shortfall") else rows[k] for k in order}

    garage = sorted(net.garages, key=lambda g: (g[0].id, g[1]))
    garages = {
        "seg": [g[0].id for g in garage], "s0": np.array([g[1] for g in garage], dtype=float), "s1": np.array([g[2] for g in garage], dtype=float),
        "node_a": np.array([net.node_id.get(g[3], -1) for g in garage], dtype=np.int64),
        "node_b": np.array([net.node_id.get(g[4], -1) for g in garage], dtype=np.int64),
        "geom": np.array([shapely.linestrings(g[0].part(g[1], g[2])) for g in garage], dtype=object),
    }
    return {"separation": cross, "decks": deck_table, "garages": garages,
            "passages": _passages(net, blocks, set(cross["lower_edge"][[c == "over" for c in cross["case"]]].tolist())),
            "plain_bridges": _plain_bridges(net)}


def _site_list(crossings, t):
    """Readable list of the separation sites, for reports and previews."""
    out = []
    number = t["separation"]["site"]
    for site in range(int(number.max(initial=-1)) + 1):
        mine = [c for c, n in zip(crossings, number) if n == site]

        def names(side):
            return sorted({getattr(c, side).at(getattr(c, "s_" + side))["name"] or getattr(c, side).cls for c in mine})
        out.append({"site": site, "x": round(float(np.mean([c.x for c in mine]))), "z": round(float(np.mean([c.z for c in mine]))),
                    "cases": dict(sorted(collections.Counter(c.case for c in mine).items())), "upper": names("upper"), "lower": names("lower")})
    return out


def _mm(p):
    return round(p[0] * 1000), round(p[1] * 1000)


def _passages(net, blocks, crossed):
    """Case 2: covered or tunnel edges under nothing but a building."""
    rows = [(i, e) for i, e in enumerate(net.edges) if (e.a["covered"] or e.a["tunnel"]) and i not in crossed and e.deck < 0]
    tree = shapely.STRtree(blocks["geometry"])
    out = collections.defaultdict(list)
    for i, e in rows:
        hits = tree.query(e.line, predicate="intersects")
        inside = [float(shapely.length(shapely.intersection(e.line, blocks["geometry"][h]))) for h in hits]
        keep = sorted((blocks["id"][h], n) for h, n in zip(hits, inside) if n > 0.5)
        if keep:
            out["edge"].append(i)
            out["width"].append(e.width)
            out["inside"].append(sum(n for _, n in keep))
            out["buildings"].append([b for b, _ in keep])
            out["geom"].append(e.line)
    return {"edge": np.array(out["edge"], dtype=np.int64), "width": np.array(out["width"], dtype=float),
            "inside": np.array(out["inside"], dtype=float), "buildings": out["buildings"], "geom": out["geom"]}


def _plain_bridges(net):
    """Case 4: mapped bridge spans that cross nothing we know; plain graded terrain."""
    rows = [(i, e) for i, e in enumerate(net.edges) if e.a["bridge"] and e.deck < 0]
    return {"edge": np.array([i for i, _ in rows], dtype=np.int64), "geom": [e.line for _, e in rows]}


def _way_tables(segments, decks, crossings):
    """Non-drivable ways and railway, clipped and split where level or structure changes."""
    on_deck = collections.defaultdict(list)
    for d, deck in enumerate(decks):
        for seg, s0, s1, _ in deck.parts:
            on_deck[seg.id].append((s0, s1, d))
    under = collections.defaultdict(list)
    for c in crossings:
        if c.case == "underpass":
            under[c.lower.id].append(c.s_lower)
    out = {"walk": collections.defaultdict(list), "rail": collections.defaultdict(list)}
    for seg in segments:
        if seg.kind == "road":
            continue
        cuts = {0.0, seg.length, *[seg.snap(s) for d in on_deck[seg.id] for s in d[:2]]}
        inner = [c for c in seg.cuts if 0 < c < seg.length]
        cuts |= {seg.snap(c) if network.inside(seg.point(c - 0.01)) == network.inside(seg.point(c + 0.01)) else c for c in inner}
        cuts = sorted(cuts)
        t = out[seg.kind]
        for s0, s1 in zip(cuts, cuts[1:]):
            mid = (s0 + s1) / 2
            if s1 - s0 < 0.05 or not network.inside(seg.point(mid)):
                continue
            a = seg.at(mid)
            t["key"].append(f"{seg.id}@{s0 / seg.length:.6f}")
            t["seg"].append(seg.id)
            t["s0"].append(s0)
            t["s1"].append(s1)
            t["cls"].append(seg.cls)
            t["sub"].append(a["sub"])
            t["name"].append(a["name"])
            t["surface"].append(a["surface"])
            t["level"].append(int(a["level"]))
            t["bridge"].append(a["bridge"])
            t["tunnel"].append(a["tunnel"])
            t["covered"].append(a["covered"])
            t["abandoned"].append(a["abandoned"])
            t["underpass"].append(any(s0 - 0.5 <= s <= s1 + 0.5 for s in under[seg.id]))
            t["deck"].append(next((d for d0, d1, d in on_deck[seg.id] if d0 - 0.6 <= mid <= d1 + 0.6), -1))
            at = [(cid, s - s0) for s, cid in seg.connectors if s0 - 0.01 <= s <= s1 + 0.01]
            t["connectors"].append([c for c, _ in at])
            t["connector_s"].append([float(max(0.0, s)) for _, s in at])
            t["length"].append(s1 - s0)
            t["geom"].append(shapely.linestrings(seg.part(s0, s1)))
    result = []
    for kind, drop in (("walk", ("abandoned",)), ("rail", ("covered", "underpass", "surface", "sub"))):
        t = {k: v for k, v in out[kind].items() if k not in drop}
        for k, v in t.items():
            if k in ("s0", "s1", "length"):
                t[k] = np.array(v, dtype=float)
            elif k in ("level", "deck"):
                t[k] = np.array(v, dtype=np.int64)
            elif k in ("bridge", "tunnel", "covered", "abandoned", "underpass"):
                t[k] = np.array(v, dtype=bool)
        result.append(t)
    return result


def _crossing_records(ctx, net, segments):
    """Places where people cross a carriageway: connectors shared with ways, mapped points."""
    E = net.edges
    ids = net.edge_id
    arms = collections.defaultdict(list)                 # connector -> direction of every walking arm
    for seg in segments:
        if seg.kind == "walk":
            for s, cid in seg.connectors:
                for d in (-2.0, 2.0):
                    if 0 <= s + d / 2 <= seg.length:
                        arms[cid].append((seg.point(min(max(s + d, 0), seg.length)) - seg.point(s), seg.cls))
    rows = []
    for cid, e, s in net.connector_edges:
        length = geom.cumlen(e.coords)[-1]
        if cid not in arms or s < 0.3 or s > length - 0.3:
            continue
        d = geom.direction_at(e.coords, s)
        side = [np.sign(d[0] * v[1] - d[1] * v[0]) for v, _ in arms[cid]]
        rows.append([ids[id(e)], float(s), cid, "", set(), 1 in side and -1 in side])
    points = geom.load_raw(ctx.raw("base_infrastructure"), ["source_tags"], classes=["crossing", "traffic_signals"])
    tags = [dict(t or []) for t in points["source_tags"]]
    pick = [k for k, t in enumerate(tags) if t.get("highway") == "crossing" or t.get("crossing")]
    lines = np.array([e.line for e in E if e.cls != "circuit"], dtype=object)
    (pi, li), dist = shapely.STRtree(lines).query_nearest(points["geometry"][pick], max_distance=4.0, return_distance=True)
    best = {}
    for p, l in zip(pi, li):                             # at a node: the best-ranked edge, then the lowest id
        rank = (classes.entry("roadClass", E[l].cls)["rank"], int(l))
        if p not in best or rank < best[p]:
            best[p] = rank
    by_edge = collections.defaultdict(list)
    for r in rows:
        by_edge[r[0]].append(r)
    unmatched = len(pick) - len(best)
    for p in sorted(best):
        i, k = best[p][1], pick[p]
        t, g = tags[k], points["geometry"][k]
        s = float(shapely.line_locate_point(lines[i], g))
        style = t.get("crossing", "")
        marked = style != "unmarked" and t.get("crossing:markings") != "no"
        flags = {f for f, on in (("marked", marked), ("signal", style == "traffic_signals" or t.get("highway") == "traffic_signals"),
                                 ("island", t.get("crossing:island") == "yes")) if on}
        near = [r for r in by_edge[i] if abs(r[1] - s) <= 3.0]
        if near:
            r = min(near, key=lambda r: abs(r[1] - s))
            r[3], r[4] = points["id"][k], r[4] | flags
        else:
            r = [i, s, "", points["id"][k], flags, True]
            by_edge[i].append(r)
            rows.append(r)
    rows.sort(key=lambda r: (r[0], r[1], r[2], r[3]))
    net.crossing_points = {"mapped": len(pick), "not_on_a_road": unmatched}
    xz = [geom.point_at(E[r[0]].coords, r[1]) for r in rows]
    return {"edge": np.array([r[0] for r in rows]), "s": np.array([r[1] for r in rows]),
            "x": np.array([p[0] for p in xz]), "z": np.array([p[1] for p in xz]),
            "connector": [r[2] or None for r in rows], "point": [r[3] or None for r in rows],
            "flags": [" ".join(n for n in classes.names("crossingFlag") if n in r[4]) for r in rows],
            "crosses": np.array([bool(r[5]) for r in rows])}


# ------------------------------------------------------------------ checks

def _check_and_count(net, t, rings, fit, blocks):
    e, n = t["edges"], t["nodes"]
    length, cls = e["length"], np.array(e["cls"])
    flags = [set(f.split()) for f in e["flags"]]
    drivable = cls != "circuit"
    names = e["key"]

    def fail(bad, what):
        bad = np.flatnonzero(bad)
        check(len(bad) == 0, f"{len(bad)} edges {what}, first {[names[i] for i in bad[:3]]}")

    check(len(set(names)) == len(names), "edge keys are not unique")
    c, k = shapely.get_coordinates(e["geom"], return_index=True)
    check(np.isfinite(c).all() and all(np.isfinite(e[x]).all() for x in ("width", "length", "t0")), "NaN in the edge table")
    out = (c[:, 0] < world.X_MIN) | (c[:, 0] > world.X_MAX) | (c[:, 1] < world.Z_MIN) | (c[:, 1] > world.Z_MAX)
    fail(np.isin(np.arange(len(names)), k[out]), "leave the world rectangle")
    fail(e["ai"] == e["bi"], "start and end at the same node")
    ends = np.array([[g[0], g[-1]] for g in (x.coords for x in e["geom"])])
    for col, side in (("ai", 0), ("bi", 1)):
        fail(np.hypot(ends[:, side, 0] - n["x"][e[col]], ends[:, side, 1] - n["z"][e[col]]) > 1e-6, f"do not end at node {col}")
    fail(drivable & ((e["width"] < 2 * MIN_HALF - 1e-9) | (e["width"] > e["class_width"] + 1e-9)), "have a fitted width out of bounds")
    fail((e["width"] < 2.8 - 1e-9) | (e["width"] > 20), "have a width the data format cannot hold")
    fail([("oneway" in f) != (b == 0) for f, b in zip(flags, e["lanes_b"])], "disagree on one-way and lanes")
    fail([("narrow" in f) and (a, b) != (1, 1) for f, a, b in zip(flags, e["lanes_f"], e["lanes_b"])], "are narrow with several lanes")
    fail([("bridge" in f) != (d >= 0) for f, d in zip(flags, e["deck"])], "disagree on deck and bridge flag")
    dm = world.qk(np.column_stack([n["x"], n["z"]]), 10)
    check(len(np.unique(dm, axis=0)) == len(dm), "two nodes fall on the same decimetre")
    check(len(rings) >= 170, f"only {len(rings)} roundabouts, expected at least 170")
    fail([("roundabout" in f) and not ("oneway" in f and b == 0) for f, b in zip(flags, e["lanes_b"])], "are two-way roundabout edges")
    check(all(0 <= s <= length[i] + 1e-6 for s, i in zip(t["crossings"]["s"], t["crossings"]["edge"])), "a crossing lies off its edge")

    # connectivity of the drivable network, directions ignored
    import scipy.sparse as sp
    m = len(n["x"])
    a, b = e["ai"][drivable], e["bi"][drivable]
    _, comp = sp.csgraph.connected_components(sp.coo_matrix((np.ones(len(a)), (a, b)), shape=(m, m)), directed=False)
    per = np.bincount(comp[a], weights=length[drivable])
    order = np.argsort(-per, kind="stable")
    share = per[order[0]] / per.sum()
    check(share >= 0.97, f"the largest drivable component carries only {share:.2%} of the length")
    rest = []
    for r in order[1:11]:
        mine = np.flatnonzero(drivable)[comp[a] == r]
        if per[r] > 0:
            p = shapely.centroid(shapely.union_all(e["geom"][mine]))
            rest.append({"km": round(per[r] / 1000, 2), "x": round(p.x), "z": round(p.y), "edges": int(len(mine)),
                         "classes": sorted(set(cls[mine]))})

    sep = t["separation"]
    case = np.array(sep["case"])
    circuit = None
    if not drivable.all():
        near = shapely.STRtree(blocks["geometry"]).query(e["geom"][~drivable], predicate="dwithin", distance=e["width"][~drivable] / 2)
        circuit = {"edges": int((~drivable).sum()), "lap_km": round(float(length[[s == "circuit" for s in e["seg"]]].sum()) / 1000, 3),
                   "pit_km": round(float(length[[s == "circuit_pit" for s in e["seg"]]].sum()) / 1000, 3),
                   "buildings_on_track": sorted({str(blocks["id"][k]) for k in near[1]}),
                   "crossed_at_grade": int(((case == "at_grade") & np.array([s.startswith("circuit") for s in sep["upper_seg"]]))
                                           .sum() + ((case == "at_grade") & np.array([s.startswith("circuit") for s in sep["lower_seg"]])).sum())}
    by_case = {c: {"points": int((case == c).sum()), "sites": int(len(set(sep["site"][case == c])))} for c in separation.CASES}
    cases = by_case | {"garage": len(t["garages"]["seg"]), "passage": len(t["passages"]["edge"]), "plain_bridge": len(t["plain_bridges"]["edge"])}
    count = {c: {"edges": int((cls == c).sum()), "km": round(float(length[cls == c].sum()) / 1000, 2),
                 "mean_width": round(float(e["width"][cls == c].mean()), 2) if (cls == c).any() else None}
             for c in classes.names("roadClass")}
    unused = [r for k, r in enumerate(net.overrides.rules) if not net.overrides.used[k] and not r.get("optional")]
    check(not unused, f"overrides/roads.json: rules that match no edge: {unused}")
    return {
        "edges": len(names), "nodes": m, "junction_nodes": int((n["degree"] >= 3).sum()),
        "drivable_km": round(float(length[drivable].sum()) / 1000, 2), "by_class": count,
        "flags": {f: int(sum(f in x for x in flags)) for f in classes.names("edgeFlag")},
        "node_flags": {f: int(sum(f in x.split() for x in n["flags"])) for f in classes.names("nodeFlag")},
        "surface": dict(sorted(collections.Counter(e["surface"]).items())),
        "contracted_edges": net.contracted, "fit": fit,
        "roundabouts": len(rings), "roundabouts_by_class": dict(sorted(collections.Counter(t["roundabouts"]["cls"]).items())),
        "roundabouts_around_buildings": int(t["roundabouts"]["built"].sum()),
        "roundabout_radius": [round(float(x), 1) for x in np.percentile(t["roundabouts"]["radius"], [0, 25, 50, 75, 100])],
        "ring_approaches": len(t["ring_approaches"]["edge"]),
        "largest_component": round(float(share), 5), "components": int((per > 0).sum()), "largest_others": rest,
        "cases": cases, "decks": dict(sorted(collections.Counter(t["decks"]["kind"]).items())),
        "crossings": {"records": len(t["crossings"]["edge"]), "crosses": int(t["crossings"]["crosses"].sum()),
                      "marked": int(sum("marked" in f.split() for f in t["crossings"]["flags"])), "points": net.crossing_points},
        "ways": dict(sorted(collections.Counter(t["ways"]["cls"]).items())),
        "rail_km": round(float(t["rail"]["length"].sum()) / 1000, 2),
        "overrides_used": [net.overrides.used[k] for k in range(len(net.overrides.rules))],
        "circuit": circuit,
    }

"""roads.json and paths.json, and the edge geometry other sections refer to."""
import math

import numpy as np
import shapely

from common import classes, encode
from common.encode import q10

from .geometry import cumlen
from .inputs import AssembleError, first

STRAIGHT = math.radians(45)     # approaches within 45° of head-on are one road going through


class Edge:
    """Stored geometry of one edge. pts: int dm with both ends; cum: metres at each vertex."""
    __slots__ = ("key", "pts", "cum", "y", "_sf", "_sr")

    def __init__(self, key, geom, a, b, y, sec):
        self.key = key
        c = shapely.get_coordinates(geom)
        q = q10(c)
        for end, node, what in ((0, a, "a"), (-1, b, "b")):
            if np.max(np.abs(q[end] - node)) > 2:
                raise AssembleError(f"section {sec}: edge {key!r} ends {np.abs(q[end] - node).max() / 10:.1f} m "
                                    f"from its node {what}")
            q[end] = node
        self._sf, self._sr = cumlen(c), cumlen(q / 10)
        self.pts, idx = encode.drop_repeats(q, False)
        idx = idx.copy()
        idx[-1] = len(q) - 1
        self.cum = cumlen(self.pts / 10)
        self.y = None if y is None else q10(np.asarray(y)[idx])

    @property
    def length(self):
        return float(self.cum[-1])

    def s_dm(self, s, what):
        """Arc length on the stage's polyline (m) → dm on the stored one, 0…length."""
        if not -0.5 <= s <= self._sf[-1] + 0.5:
            raise AssembleError(f"{what}: s = {s:.2f} m is outside edge {self.key!r} "
                                f"(length {self._sf[-1]:.2f} m)")
        return min(q10(np.interp(s, self._sf, self._sr)), int(math.floor(self.length * 10 + 1e-6)))

    def at(self, s):
        """Point (dm, float) at arc length s in metres."""
        return np.interp(s, self.cum, self.pts[:, 0]), np.interp(s, self.cum, self.pts[:, 1])


def _nodes(inp, sec):
    t = inp[sec]
    xz = q10(np.column_stack([t["x"], t["z"]])).reshape(-1, 2)
    spec_order = np.lexsort((xz[:, 0], xz[:, 1]))
    xz = xz[spec_order]
    same = np.nonzero(np.all(xz[1:] == xz[:-1], axis=1))[0]
    if len(same):
        raise AssembleError(f"section {sec}: nodes on the same decimetre: "
                            + first(t["key"][spec_order[i]] for i in same))
    return xz, {t["key"][o]: i for i, o in enumerate(spec_order)}, spec_order


def _inside(spec, pts, sec, keys):
    bad = ~spec.inside_dm(pts[:, 0], pts[:, 1])
    if bad.any():
        raise AssembleError(f"section {sec}: outside the world rectangle: "
                            + first(k for k, b in zip(keys, bad) if b))


def _edge_columns(edges):
    n, xz, y_edge, y = [], [], [], []
    for i, e in enumerate(edges):
        n.append(len(e.pts) - 2)
        xz += (e.pts[1:-1] - e.pts[:-2]).reshape(-1).tolist()
        if e.y is not None:
            y_edge.append(i)
            y += encode.encode_runs([e.y])
    return n, xz, y_edge, y


def _bearing_in(edge, d):
    """Direction (angle) of travel on arrival, taken over the last 10 m."""
    p, L = edge.pts, edge.length
    near, far = (L, max(0.0, L - 10)) if d == 0 else (0.0, min(L, 10.0))
    x1, z1 = edge.at(near)
    x0, z0 = edge.at(far)
    if (x1, z1) == (x0, z0):
        x0, z0 = p[-2] if d == 0 else p[1]
    return math.atan2(z1 - z0, x1 - x0)


class Roads:
    """json: the roads.json object. edge_id / crossing_id / signal_id: key → index."""

    def __init__(self, inp, spec, log):
        self.spec = spec
        t = inp["road_edges"]
        N, node_id, node_order = _nodes(inp, "road_nodes")
        _inside(spec, N, "road_nodes", inp["road_nodes"]["key"][node_order])
        circuit = np.array(["circuit" in f.split() for f in t["flags"]], bool)
        order = sorted(range(inp.count("road_edges")),
                       key=lambda i: (bool(circuit[i]), t["seg"][i], float(t["t0"][i]), t["key"][i]))
        self.edge_id = {t["key"][o]: i for i, o in enumerate(order)}
        for sec in ("road_edges",):
            for col in ("a", "b"):
                miss = [k for k in t[col] if k not in node_id]
                if miss:
                    raise AssembleError(f"section {sec}: {col} names nodes road_nodes does not have: {first(miss)}")
        a = np.array([node_id[t["a"][o]] for o in order], np.int64)
        b = np.array([node_id[t["b"][o]] for o in order], np.int64)
        self.edges = [Edge(t["key"][o], t["geom"][o], N[a[i]], N[b[i]], t["y"][o], "road_edges")
                      for i, o in enumerate(order)]
        for e in self.edges:
            _inside(spec, e.pts, "road_edges", [e.key] * len(e.pts))
        E = len(order)
        EF, NF = classes.ids("edgeFlag"), classes.ids("nodeFlag")
        cls = inp.ids("road_edges", "cls", "roadClass")[order] if E else np.empty(0, np.int64)
        lf = t["lanes_f"][order].astype(np.int64)
        lb = t["lanes_b"][order].astype(np.int64)
        border = (N[:, 0] == 10 * spec.x_min) | (N[:, 0] == 10 * spec.x_max) | \
                 (N[:, 1] == 10 * spec.z_min) | (N[:, 1] == 10 * spec.z_max)
        drop = ~((1 << EF["oneway"]) | (1 << EF["worldEdge"]))
        fl = (inp.masks("road_edges", "flags", "edgeFlag")[order] & drop) if E else np.empty(0, np.int64)
        fl = fl | (lb == 0).astype(np.int64) << EF["oneway"]
        if E:
            fl = fl | (border[a] | border[b]).astype(np.int64) << EF["worldEdge"]
        ring = (fl >> EF["roundabout"] & 1).astype(bool)
        self.flags, self.width = fl, q10(t["width"][order]) if E else np.empty(0, np.int64)
        self.lanes_b, self.a, self.b, self.node_xz = lb, a, b, N

        # names: 0 = "", then in order of first use by edges, then by stations
        names, name_id = [""], {"": 0}

        def name(v):
            v = v or ""
            if v not in name_id:
                name_id[v] = len(names)
                names.append(v)
            return name_id[v]
        edge_name = [name(t["name"][o]) for o in order]

        # node flags
        nf = np.zeros(len(N), np.int64)
        garage = np.array(["garage" in f.split() for f in inp["road_nodes"]["flags"][node_order]], bool)
        nf |= border.astype(np.int64) << NF["worldEdge"] | garage.astype(np.int64) << NF["garage"]
        ring_node = np.zeros(len(N), bool)
        ring_node[a[ring]] = ring_node[b[ring]] = True
        nf |= ring_node.astype(np.int64) << NF["ring"]

        # crossings, bus stops
        tc = inp["road_crossings"]
        ce = inp.resolve("road_crossings", "edge", "road_edges", self.edge_id)
        cs = [self.edges[e].s_dm(s, f"road_crossings {k!r}") for e, s, k in zip(ce, tc["s"], tc["key"])]
        cf = inp.masks("road_crossings", "flags", "crossingFlag")
        co = sorted(range(len(cs)), key=lambda i: (ce[i], cs[i], int(cf[i]), tc["key"][i]))
        self.crossing_id = {tc["key"][o]: i for i, o in enumerate(co)}
        self.crossing_edge = [int(ce[o]) for o in co]
        cross_flags = [int(cf[o]) & ~(1 << classes.id("crossingFlag", "signal")) for o in co]
        tb = inp["road_bus_stops"]
        be = inp.resolve("road_bus_stops", "edge", "road_edges", self.edge_id)
        bf = inp.masks("road_bus_stops", "flags", "busStopFlag")
        stops = sorted((int(e), self.edges[e].s_dm(s, "road_bus_stops"), int(f)) for e, s, f in zip(be, tb["s"], bf))

        # signals: junction by node id, then crossing by crossing index
        ts, ta = inp["road_signals"], inp["road_signal_approaches"]
        sig = []
        for k, kind, n, c in zip(ts["key"], ts["kind"], ts["node"], ts["crossing"]):
            index, v, target = (node_id, n, "road_nodes") if kind == "junction" else \
                (self.crossing_id, c, "road_crossings")
            if v not in index:
                raise AssembleError(f"section road_signals: {k!r} names {v!r}, which {target} does not have")
            sig.append((classes.id("signalKind", kind), index[v], k))
        sig.sort()
        self.signal_id = {k: i for i, (_, _, k) in enumerate(sig)}
        if len({s[:2] for s in sig}) != len(sig):
            raise AssembleError("section road_signals: two signals at one node or crossing")
        app = [[] for _ in sig]
        ai = inp.resolve("road_signal_approaches", "signal", "road_signals", self.signal_id)
        ae = inp.resolve("road_signal_approaches", "edge", "road_edges", self.edge_id)
        for s, e, d, g in zip(ai, ae, ta["dir"], ta["group"]):
            app[s].append((2 * int(e) + int(d), int(g)))
        into = [[] for _ in N]                                  # permitted directed edges arriving
        degree = np.zeros(len(N), np.int64)
        for i in range(E):
            into[b[i]].append(2 * i)
            degree[a[i]] += 1
            degree[b[i]] += 1
            if lb[i] > 0:
                into[a[i]].append(2 * i + 1)
        for i, (kind, ref, k) in enumerate(sig):
            if kind == 0:
                nf[ref] |= 1 << NF["signal"]
                app[i].sort()
                have, want = [d for d, _ in app[i]], sorted(into[ref])
                if have != want:
                    raise AssembleError(f"section road_signal_approaches: signal {k!r} must list every permitted "
                                        f"approach of its node once; missing "
                                        f"{[self.dname(d) for d in want if d not in have]}, not allowed or double "
                                        f"{[self.dname(d) for j, d in enumerate(have) if d not in want or d in have[:j]]}")
            else:
                if app[i]:
                    raise AssembleError(f"section road_signal_approaches: {k!r} is a crossing signal; give no rows")
                e = self.crossing_edge[ref]
                app[i] = [(2 * e, 0)] + ([(2 * e + 1, 0)] if lb[e] > 0 else [])
                cross_flags[ref] |= 1 << classes.id("crossingFlag", "signal")

        # give-way and stop records
        tk = inp["road_controls"]
        ke = inp.resolve("road_controls", "edge", "road_edges", self.edge_id)
        CT = classes.ids("control")
        controls = sorted((2 * int(e) + int(d), self.edges[e].s_dm(s, "road_controls"), CT[k])
                          for e, d, s, k in zip(ke, tk["dir"], tk["s"], tk["kind"]))
        ctl = self._controls(controls, into, degree, nf, ring, cls, lb)

        # turns
        tt = inp["road_turns"]
        fe = inp.resolve("road_turns", "from_edge", "road_edges", self.edge_id)
        te = inp.resolve("road_turns", "to_edge", "road_edges", self.edge_id)
        turns = sorted({(2 * int(x) + int(d), 2 * int(y) + int(g))
                        for x, d, y, g in zip(fe, tt["from_dir"], te, tt["to_dir"])})
        for f, g in turns:
            at = b[f >> 1] if f & 1 == 0 else a[f >> 1]
            leaves = a[g >> 1] if g & 1 == 0 else b[g >> 1]
            if at != leaves or (f & 1 and lb[f >> 1] == 0) or (g & 1 and lb[g >> 1] == 0):
                raise AssembleError(f"section road_turns: {self.dname(f)} → {self.dname(g)}: not consecutive, "
                                    "or against a one-way edge (that is always forbidden: do not list it)")

        self._rail(inp, spec)
        ti = inp["rail_stations"]
        st = inp.resolve("rail_stations", "track", "rail_tracks", self.track_id)
        stations = sorted((int(k), self.tracks[k].s_dm(s, f"rail_stations {n!r}"), n)
                          for k, s, n in zip(st, ti["s"], ti["name"]))
        rn, rxz = encode.encode_lines([k.pts for k in self.tracks])
        n, xz, y_edge, y = _edge_columns(self.edges)
        self.json = {
            "v": 1,
            "nodes": {"xz": N.reshape(-1), "flags": nf},
            "edges": {"a": a, "b": b, "n": n, "xz": xz, "cls": cls, "name": edge_name, "lanesF": lf, "lanesB": lb,
                      "speed": t["speed"][order].astype(np.int64), "width": self.width, "flags": fl,
                      "level": t["level"][order].astype(np.int64), "ctlF": ctl[0::2], "ctlR": ctl[1::2],
                      "yEdge": y_edge, "y": y},
            "names": names,
            "turns": [v for p in turns for v in p],
            "controls": {"de": [c[0] for c in controls], "s": [c[1] for c in controls], "kind": [c[2] for c in controls]},
            "signals": {"kind": [s[0] for s in sig], "ref": [s[1] for s in sig], "n": [len(x) for x in app],
                        "de": [d for x in app for d, _ in x], "group": [g for x in app for _, g in x]},
            "crossings": {"edge": self.crossing_edge, "s": [cs[o] for o in co], "flags": cross_flags},
            "busStops": {"edge": [s[0] for s in stops], "s": [s[1] for s in stops], "flags": [s[2] for s in stops]},
            "rail": {"n": rn, "xz": rxz, "y": encode.encode_runs([k.y for k in self.tracks]),
                     "stations": {"track": [s[0] for s in stations], "s": [s[1] for s in stations],
                                  "name": [name(s[2]) for s in stations]}},
        }

    def dname(self, de):
        return f"{self.edges[de >> 1].key} {'a→b' if de & 1 == 0 else 'b→a'}"

    def _controls(self, controls, into, degree, nf, ring, cls, lb):
        """ctl per directed edge, [D 13]. Precedence: noEntry, end, signal, ring edge,
        entry of a ring, stop / give-way record, rank."""
        CT, NF = classes.ids("control"), classes.ids("nodeFlag")
        rank = [e["rank"] for e in classes.table()["roadClass"]]
        rec = {}
        for de, _, kind in controls:
            if rec.setdefault(de, kind) != kind:
                raise AssembleError(f"section road_controls: {self.dname(de)} has a give-way and a stop record")
        E = len(self.edges)
        ctl = np.full(2 * E, CT["noEntry"], np.int64)
        for n, arr in enumerate(into):
            f = int(nf[n])
            for de in arr:
                e = de >> 1
                if degree[n] == 1 or f >> NF["worldEdge"] & 1 or f >> NF["garage"] & 1:
                    c = "end"
                elif f >> NF["signal"] & 1:
                    c = "signal"
                elif ring[e]:
                    c = "free"
                elif f >> NF["ring"] & 1:
                    c = "roundabout"
                elif de in rec:
                    c = classes.name("control", rec[de])
                elif degree[n] == 2:
                    c = "free"
                else:
                    r, others = rank[cls[e]], [o for o in arr if o != de]
                    best = min((rank[cls[o >> 1]] for o in others), default=99)
                    c = "free"
                    if best < r:
                        c = "giveWay"
                    elif best == r:
                        h = _bearing_in(self.edges[e], de & 1)
                        for o in others:
                            if rank[cls[o >> 1]] == r:
                                d = _bearing_in(self.edges[o >> 1], o & 1) - h
                                off = abs(math.pi - abs(math.atan2(math.sin(d), math.cos(d))))
                                if off > STRAIGHT:
                                    c = "yieldRight"
                                    break
                ctl[de] = CT[c]
        for de, kind in rec.items():
            if ctl[de] != kind and not (kind == CT["giveWay"] and ctl[de] == CT["roundabout"]):
                raise AssembleError(f"section road_controls: {self.dname(de)} has a {classes.name('control', kind)} "
                                    f"record but the rule of the road there is '{classes.name('control', ctl[de])}' "
                                    "(one-way, dead end, signal or ring edge): the stage must drop the record")
        return ctl

    def _rail(self, inp, spec):
        t = inp["rail_tracks"]
        tr = []
        for k, g, y in zip(t["key"], t["geom"], t["y"]):
            q = q10(shapely.get_coordinates(g)[[0, -1]])
            e = Edge(k, g, q[0], q[1], y, "rail_tracks")
            _inside(spec, e.pts, "rail_tracks", [k] * len(e.pts))
            tr.append(e)
        tr.sort(key=lambda e: (e.pts[0, 1], e.pts[0, 0], len(e.pts), e.pts.tolist(), e.key))
        self.tracks = tr
        self.track_id = {e.key: i for i, e in enumerate(tr)}


def paths_json(inp, roads, spec):
    """The paths.json object. An edge is stored from its lower to its higher node id."""
    t = inp["path_edges"]
    N, node_id, node_order = _nodes(inp, "path_nodes")
    _inside(spec, N, "path_nodes", inp["path_nodes"]["key"][node_order])
    cross = inp.resolve("path_edges", "crossing", "road_crossings", roads.crossing_id)
    kinds, width = inp.ids("path_edges", "kind", "pathKind"), q10(t["width"]).reshape(-1)
    crossing_kind = classes.id("pathKind", "crossing")
    rows, lost = [], 0
    for i in range(inp.count("path_edges")):
        for col in ("a", "b"):
            if t[col][i] not in node_id:
                raise AssembleError(f"section path_edges: row {i}: {col} = {t[col][i]!r} is not in path_nodes")
        a, b, g, y = node_id[t["a"][i]], node_id[t["b"][i]], t["geom"][i], t["y"][i]
        if a > b:
            a, b, g, y = b, a, shapely.reverse(g), None if y is None else y[::-1]
        kind = int(kinds[i])
        if kind == crossing_kind and cross[i] < 0:
            lost += 1                                   # partial run without road_crossings
            kind = classes.id("pathKind", "path")
        e = Edge(f"{t['a'][i]}–{t['b'][i]}", g, N[a], N[b], y, "path_edges")
        _inside(spec, e.pts, "path_edges", [e.key] * len(e.pts))
        rows.append((a, b, e, kind, int(width[i]), int(cross[i])))
    if lost:
        inp.log(f"PARTIAL RUN: {lost} path crossings stored as kind path")

    def key(r):
        e = r[2]
        f = e.pts[1] if len(e.pts) > 2 else e.pts[-1]
        return (r[0], r[1], int(f[1]), int(f[0]), len(e.pts), e.pts.tolist(), r[3:], [] if e.y is None else e.y.tolist())
    rows.sort(key=key)
    n, xz, y_edge, y = _edge_columns([r[2] for r in rows])
    return {"v": 1, "nodes": {"xz": N.reshape(-1)},
            "edges": {"a": [r[0] for r in rows], "b": [r[1] for r in rows], "n": n, "xz": xz,
                      "kind": [r[3] for r in rows], "width": [r[4] for r in rows],
                      "ref": encode.sparse([r[5] for r in rows], -1), "yEdge": y_edge, "y": y}}

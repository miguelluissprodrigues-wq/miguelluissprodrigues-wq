"""The content of roads.json: nodes, edges, turns, controls, signals, crossings, bus stops. Outputs: graph_roads.md."""
import collections
import json
import math

import numpy as np
import scipy.cluster.hierarchy as hierarchy
import shapely

from common import classes, geom, network, records, table
from common.stage import check

NAME = "graph_roads"
DEPS = ["fetch", "roads", "streets", "grade"]
OPTIONAL = []
OVERRIDES = ["names.json"]

STREET = ("primary", "secondary", "tertiary", "unclassified", "residential", "livingStreet")   # may have pavements
MINOR = ("service", "driveway", "parkingAisle", "alley")
RANK = {c["name"]: c["rank"] for c in classes.table()["roadClass"]}

POINT_SNAP = 3.0          # m: a stop, give-way or signal point belongs to a street this close
CONTROL_AHEAD = 60.0      # m: a control point further than this from the junction ahead is not about it
CONTROL_GAP = 1.0         # m: a stop or give-way line stays this far outside the junction area
CROSS_GAP = 3.8           # m: centre of a crossing from the junction area: a line of 0.6 m, then a zebra 4 m deep
ZEBRA, LINE = 2.0, 0.6    # m: half depth of a zebra; depth of a give-way line
LINE_BACK = 20.0          # m from the end of an edge within which its line must find a place
THROUGH = 0.7             # cosine: a street that goes on this straight, past the mouth of a branch, does not stop for it
CROSS_MERGE = 4.0         # m: crossings of one edge closer than this are one
CROSS_SHIFT = 9.0         # m: an unmarked crossing is not moved further than this out of a junction
SIGNAL_CLUSTER = 45.0     # DESIGN 5.6
SIGNAL_NODE = 30.0
SIGNAL_ARM = 25.0         # m: a crossing this close to a signalled node is governed by the junction
BUS_SNAP = 15.0
DIAGONAL = math.cos(math.radians(45))
MOUTH = 8.0               # m: a pavement starting this close to the junction area belongs to its corner
QUIET = {"livingStreet": 40.0, "residential": 40.0, "unclassified": 60.0, "tertiary": 80.0, "secondary": 150.0,
         "primary": 250.0}   # m: a through street gets a crossing of its own only when none is this close


def corrected(ctx, names):
    """Street names as they ship: misspellings of the map repaired, names of businesses left out."""
    table_ = json.loads((ctx.overrides / "names.json").read_text(encoding="utf-8"))["streets"]
    unused = sorted(set(table_) - {n for n in names if n})
    check(not unused, f"names.json: no street is called {unused}")
    return np.array([table_.get(n, n) if n else None for n in names], dtype=object)


class Net:
    """Edges and nodes with the lookups every step needs. A directed edge is (edge, dir)."""

    def __init__(self, ctx):
        self.e, self.n = table.load(ctx.dep("roads") / "edges.parquet"), table.load(ctx.dep("roads") / "nodes.parquet")
        e = self.e
        self.E = len(e["key"])
        self.flags = [set(f.split()) for f in e["flags"]]
        self.node_flags = [set(f.split()) for f in self.n["flags"]]
        self.geom, self.y = e["geom"].copy(), np.full(self.E, None, object)
        h = table.load(ctx.dep("grade") / "edge_heights.parquet")
        for i, b, g, y in zip(h["edge"], h["bridge"], h["geom"], h["y"]):
            self.geom[i], self.y[i] = g, [float(v) for v in y]
            if b:
                self.flags[i].add("bridge")
        self.xy = [np.asarray(g.coords) for g in self.geom]
        self.cum = [geom.cumlen(c) for c in self.xy]
        self.length = np.array([c[-1] for c in self.cum])
        self.arms = [[] for _ in self.n["key"]]             # (edge, end): end 0 = the edge starts here
        for i, (a, b) in enumerate(zip(e["ai"], e["bi"])):
            self.arms[a].append((i, 0))
            self.arms[b].append((i, 1))
        s = table.load(ctx.dep("streets") / "edges.parquet")
        self.clear = np.column_stack([s["clear0"], s["clear1"]])
        self.half = s["half"]
        self.tree = shapely.STRtree(self.geom)

    def permitted(self, i, d):
        return d == 0 or self.e["lanes_b"][i] > 0

    def head(self, i, d):
        """Node a directed edge arrives at."""
        return int(self.e["bi"][i] if d == 0 else self.e["ai"][i])

    def tail(self, i, d):
        return self.head(i, 1 - d)

    def arriving(self, node):
        """Permitted directed edges arriving at a node."""
        return [(i, end ^ 1) for i, end in self.arms[node] if self.permitted(i, end ^ 1)]

    def inward(self, i, d):
        """Unit direction of travel over the last 10 m before the head of a directed edge."""
        L = self.length[i]
        s = (max(0.0, L - 10), L) if d == 0 else (min(L, 10.0), 0.0)
        p = geom.point_at(self.xy[i], np.array(s), self.cum[i])
        v = p[1] - p[0]
        return v / max(np.hypot(*v), 1e-9)

    def at(self, i, s):
        return geom.point_at(self.xy[i], s, self.cum[i])

    def next_plain(self, i, d):
        """The directed edge that goes on through a plain join, or None at a real node."""
        node = self.head(i, d)
        if len(self.arms[node]) != 2 or self.node_flags[node] & {"garage", "worldEdge"}:
            return None
        (j, end), = [a for a in self.arms[node] if a != (i, 1 - d)] or [(None, None)]
        return (j, end) if j is not None and self.permitted(j, end) else None

    def middle(self, i, gap):
        """Range of s outside the junction areas of both ends, grown by gap where there is one."""
        c0, c1 = self.clear[i]
        lo = c0 + gap if c0 > 0 else 0.0
        hi = self.length[i] - (c1 + gap if c1 > 0 else 0.0)
        return lo, hi


def run(ctx):
    net = Net(ctx)
    e = net.e
    for i in range(net.E):
        need = "bridge" in net.flags[i] or e["level"][i] != 0
        check(need == (net.y[i] is not None), f"edge {e['key'][i]}: heights and bridge flag or level disagree")
    e["name"] = corrected(ctx, e["name"])
    records.write(ctx, "road_nodes", {
        "key": net.n["key"], "x": net.n["x"], "z": net.n["z"],
        "flags": ["garage" if "garage" in f else "" for f in net.node_flags]})
    records.write(ctx, "road_edges", {
        **{k: e[k] for k in ("key", "seg", "t0", "a", "b", "cls", "name", "lanes_f", "lanes_b", "speed", "width", "level")},
        "geom": net.geom, "y": net.y,
        "flags": [" ".join(sorted(f - {"oneway", "worldEdge"})) for f in net.flags]})

    stats = {}
    turns(ctx, net, stats)
    infra = geom.load_raw(ctx.raw("base_infrastructure"), ["class", "source_tags"],
                          classes=["give_way", "stop", "traffic_signals", "bus_stop"])
    order = np.argsort(infra["id"].astype(str), kind="stable")
    infra = {k: v[order] for k, v in infra.items()}
    with ctx.timer("crossings"):
        cross = crossings(ctx, net, stats)
    with ctx.timer("signals"):
        nodes = signals(ctx, net, infra, cross, stats)
    write_crossings(ctx, net, cross)
    with ctx.timer("controls"):
        ctl = controls(ctx, net, infra, nodes, cross, stats)
    bus_stops(ctx, net, infra, stats)
    verify(ctx, net, nodes, ctl, stats)
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    ctx.log(json.dumps({k: v for k, v in stats.items() if not isinstance(v, list)}, ensure_ascii=False, sort_keys=True))


# ---- turn restrictions

def turns(ctx, net, stats):
    t = geom.load_raw(ctx.raw("transportation_segment"), ["prohibited_transitions"])
    c = table.load(ctx.dep("roads") / "connectors.parquet")
    at = collections.defaultdict(list)                      # (segment, connector) → [(edge, s)]
    for k, i, s in zip(c["connector"], c["edge"], c["s"]):
        at[net.e["seg"][i], k].append((int(i), float(s)))

    def arriving(seg, conn, heading):
        """Directed edge of a segment that arrives at a connector travelling in `heading`."""
        for i, s in at[seg, conn]:
            if heading == "forward" and s > net.length[i] - 0.6:
                return i, 0
            if heading == "backward" and s < 0.6:
                return i, 1
        return None

    def heading_between(seg, c0, c1):
        """Heading of travel on a segment from one connector to another."""
        pos = {k: min(net.e["t0"][i] * 1e4 + s for i, s in at[seg, k]) if at[seg, k] else None for k in (c0, c1)}
        return None if None in pos.values() else "forward" if pos[c1] > pos[c0] else "backward"

    out, lost, void = set(), 0, 0
    for seg, rules in zip(t["id"], t["prohibited_transitions"]):
        for r in rules or []:
            w = r["when"] or {}
            if any(w.get(k) for k in ("mode", "using", "vehicle", "during", "recognized")):
                continue                                    # only for some vehicles or hours
            seq = r["sequence"]
            src = (seg, w.get("heading") or "forward")
            if len(seq) > 1:
                src = (seq[-2]["segment_id"], heading_between(seq[-2]["segment_id"], seq[-2]["connector_id"], seq[-1]["connector_id"]))
            conn, dst = seq[-1]["connector_id"], seq[-1]["segment_id"]
            f = arriving(*src[:1], conn, src[1])
            g = arriving(dst, conn, "backward" if r["final_heading"] == "forward" else "forward")
            if f is None or g is None:
                lost += 1
                continue
            g = (g[0], 1 - g[1])                            # the edge that leaves
            if not net.permitted(*f) or not net.permitted(*g):
                void += 1                                   # a one-way rule forbids it already
                continue
            check(net.head(*f) == net.tail(*g), f"turn restriction of {seg} does not meet in one node")
            out.add((*f, *g))
    out = sorted(out)
    key = net.e["key"]
    records.write(ctx, "road_turns", {
        "from_edge": [key[r[0]] for r in out], "from_dir": [r[1] for r in out],
        "to_edge": [key[r[2]] for r in out], "to_dir": [r[3] for r in out]})
    stats["turns"], stats["turns not in the network"], stats["turns against one-way"] = len(out), lost, void


# ---- crossings

def crossings(ctx, net, stats):
    """Rows {edge, s, flags:set, connectors, source} in final order."""
    e, r = net.e, table.load(ctx.dep("roads") / "crossings.parquet")
    rows, count = collections.defaultdict(list), collections.Counter()
    for i, s, conn, f, crosses in zip(r["edge"], r["s"], r["connector"], r["flags"], r["crosses"]):
        i, f = int(i), set(f.split())
        if not crosses and not f & {"marked", "signal"}:
            count["ends at the street"] += 1
            continue
        if e["cls"][i] in ("circuit", "motorway"):
            count["on motorway or circuit"] += 1
            continue
        s = float(np.clip(s, 0, net.length[i]))
        lo, hi = net.middle(i, CROSS_GAP)
        t = float(np.clip(s, lo, hi)) if lo <= hi else (lo + hi) / 2
        if (lo > hi and (e["cls"][i] in MINOR or not f)) or (not f and abs(t - s) > CROSS_SHIFT):
            count["inside a junction"] += 1
            continue
        t = float(np.clip(t, 0, net.length[i]))
        count["moved out of a junction"] += abs(t - s) > 0.05
        rows[i].append({"edge": i, "s": t, "flags": f, "connectors": [conn] if conn else [], "source": "mapped"})
    sep = table.load(ctx.dep("roads") / "separation.parquet")
    for k in np.flatnonzero((sep["case"] == "underpass") & (sep["upper_edge"] >= 0)):
        i = int(sep["upper_edge"][k])
        if e["cls"][i] in ("circuit", "motorway"):
            continue                                        # nobody walks over those: no at-grade version
        s = float(net.geom[i].project(shapely.Point(sep["x"][k], sep["z"][k])))
        lo, hi = net.middle(i, CROSS_GAP)
        s = float(np.clip(s, lo, hi)) if lo <= hi else s
        rows[i].append({"edge": i, "s": s, "flags": {"marked"}, "connectors": [], "source": "underpass"})
    for i in rows:                                          # merge what is one crossing
        out = []
        for c in sorted(rows[i], key=lambda c: (c["s"], c["source"], sorted(c["connectors"]))):
            if out and c["s"] - out[-1]["s"] < CROSS_MERGE:
                p = out[-1]
                if c["flags"] and not p["flags"]:
                    p["s"] = c["s"]
                p["flags"] |= c["flags"]
                p["connectors"] += c["connectors"]
                if c["source"] == "underpass":
                    p["source"] = "underpass"
                count["merged"] += 1
            else:
                out.append(c)
        rows[i] = out
    synthetic(ctx, net, rows, count)
    out = [c for i in sorted(rows) for c in sorted(rows[i], key=lambda c: c["s"])]
    for c in out:
        c["key"] = f"{e['key'][c['edge']]}/x{c['s']:.2f}"
    stats["crossings"] = {**{k: int(v) for k, v in sorted(count.items())}, "records": len(out),
                          "marked": sum("marked" in c["flags"] for c in out)}
    return out


def synthetic(ctx, net, rows, count):
    """Crossings at junctions whose corners have pavements and where nothing is mapped."""
    e = net.e
    side = collections.defaultdict(list)
    t = table.load(ctx.dep("streets") / "sides.parquet")
    for i, d, s0, s1 in zip(t["edge"], t["side"], t["s0"], t["s1"]):
        side[int(i), d].append((float(s0), float(s1)))

    def spot(i, end):
        """Where to cross an arm next to its junction, or None: needs a pavement on one side at least."""
        if e["cls"][i] not in STREET or "bridge" in net.flags[i] or e["covered"][i]:
            return None
        lo, hi = net.middle(i, CROSS_GAP)
        if lo > hi:
            return None
        s0, s1 = (lo, min(hi, lo + MOUTH)) if end == 0 else (max(lo, hi - MOUTH), hi)
        both = [(max(a, c, s0), min(b, d, s1)) for a, b in side[i, "left"] for c, d in side[i, "right"]]
        both = [r for r in both if r[1] - r[0] >= 1.0 or (r[1] - r[0] >= 0 and s1 - s0 < 1.0)]
        if not both:                                        # the other corner is reached beside the street
            one = [(max(a, s0), min(b, s1)) for d in ("left", "right") for a, b in side[i, d]]
            both = [r for r in one if r[1] >= r[0]]
        if not both:
            return None
        return min(r[0] for r in both) if end == 0 else max(r[1] for r in both)

    def nearest(i, end, reach):
        """Whether an arm has a crossing within reach of the node, following plain joins."""
        d, gone = end, 0.0                                  # leave the node: end 0 → direction 0
        for _ in range(20):
            for c in rows.get(i, []):
                if gone + (c["s"] if d == 0 else net.length[i] - c["s"]) <= reach:
                    return True
            gone += net.length[i]
            step = net.next_plain(i, d) if gone < reach else None
            if step is None:
                return False
            i, d = step
        return False

    def add(i, s):
        if any(abs(c["s"] - s) < CROSS_MERGE for c in rows.get(i, [])):
            return
        rows[i].append({"edge": i, "s": float(s), "flags": {"synthetic"}, "connectors": [], "source": "synthetic"})
        rows[i].sort(key=lambda c: c["s"])

    through_arms = []
    for node, arms in enumerate(net.arms):
        real = [(i, end) for i, end in arms if e["cls"][i] in STREET]
        if len(real) < 3 or any(e["cls"][i] in ("motorway", "motorwayLink") for i, _ in arms):
            continue
        ring = "ring" in net.node_flags[node]
        # the street that runs through: the best-ranked pair of arms that leave in opposite directions
        out = {(i, end): -net.inward(i, end ^ 1) for i, end in real}
        pairs = [(RANK[e["cls"][a[0]]] + RANK[e["cls"][b[0]]], float(out[a] @ out[b]), a, b)
                 for k, a in enumerate(real) for b in real[k + 1:] if out[a] @ out[b] < -0.7]
        through = set(min(pairs)[2:]) if pairs else set()
        for a in real:
            if a in through or e["ring"][a[0]] >= 0:
                continue
            s = spot(*a)
            if s is not None and not nearest(*a, 22.0):
                add(a[0], s)
                count["synthetic, side street"] += 1
        if through and not ring:
            through_arms.append(sorted(through))
    for pair in through_arms:                               # quieter streets are crossed at every junction
        reach = min(QUIET[e["cls"][i]] for i, _ in pair)
        if any(nearest(*a, reach) for a in pair):
            continue
        spots = [(s, a) for a in pair for s in [spot(*a)] if s is not None]
        if spots:
            s, a = min(spots, key=lambda x: (net.half[x[1][0]], x[1]))
            add(a[0], s)
            count["synthetic, through street"] += 1


def write_crossings(ctx, net, cross):
    key = net.e["key"]
    records.write(ctx, "road_crossings", {
        "key": [c["key"] for c in cross], "edge": [key[c["edge"]] for c in cross], "s": [c["s"] for c in cross],
        "flags": [" ".join(sorted(c["flags"] - {"signal"})) for c in cross]})
    p = np.array([net.at(c["edge"], c["s"]) for c in cross]).reshape(-1, 2)
    table.save(ctx.out / "crossings.parquet", {
        "key": [c["key"] for c in cross], "edge": np.array([c["edge"] for c in cross]), "s": np.array([c["s"] for c in cross]),
        "x": p[:, 0], "z": p[:, 1], "connectors": [c["connectors"] for c in cross], "source": [c["source"] for c in cross],
        "signal": [c.get("signal") for c in cross], "flags": [" ".join(sorted(c["flags"])) for c in cross]})


# ---- signals

def signals(ctx, net, infra, cross, stats):
    """Writes the signals; returns the set of junction nodes that have one."""
    e = net.e
    sel = [k for k in np.flatnonzero(infra["class"] == "traffic_signals")
           if dict(infra["source_tags"][k] or []).get("railway") != "crossing"]
    tags = [dict(infra["source_tags"][k] or []) for k in sel]
    xz = shapely.get_coordinates(infra["geometry"][sel])
    walk = np.array([t.get("crossing") == "traffic_signals" or t.get("traffic_signals") == "pedestrian_crossing" for t in tags])
    cluster = hierarchy.fcluster(hierarchy.linkage(xz, "single"), SIGNAL_CLUSTER, "distance")
    # junctions a signal can govern: three arms or more of real streets, no ring
    cand = np.array([n for n, arms in enumerate(net.arms)
                     if sum(e["cls"][i] in STREET for i, _ in arms) >= 3 and len(net.arriving(n)) >= 2
                     and not net.node_flags[n] & {"ring", "garage", "worldEdge"}])
    cxz = np.column_stack([net.n["x"][cand], net.n["z"][cand]])
    nodes, listing = {}, []
    left = []                                               # points that are no junction signal
    ring_xz = np.column_stack([net.n["x"], net.n["z"]])[[("ring" in f) for f in net.node_flags]]
    P = np.array([net.at(c["edge"], c["s"]) for c in cross]).reshape(-1, 2)
    mapped = np.array([c["source"] == "mapped" for c in cross])
    for c in range(1, cluster.max() + 1):
        for k in np.flatnonzero((cluster == c) & ~walk):
            d = np.hypot(*(cxz - xz[k]).T)
            j = int(d.argmin())
            on = np.hypot(*(P[mapped] - xz[k]).T).min()
            if (on < 1 and d[j] > 10) or (on < 6 and d[j] > 20):    # it stands on a crossing, away from the junction
                left.append(k)
                continue
            if np.hypot(*(ring_xz - xz[k]).T).min() < min(d[j], SIGNAL_NODE):
                listing.append({"x": round(xz[k][0], 1), "z": round(xz[k][1], 1), "result": "at a roundabout: ignored, its entries give way"})
            elif d[j] <= SIGNAL_NODE:
                nodes.setdefault(int(cand[j]), c)
            else:
                left.append(k)
    # the other node of the same junction: a dual carriageway or a staggered arm
    for n, c in sorted(nodes.items()):
        for i, end in net.arms[n]:
            m = net.head(i, end)
            if net.length[i] <= 22 and m in cand and m not in nodes and RANK[e["cls"][i]] <= RANK["residential"] \
                    and len(net.arriving(m)) >= 2:
                nodes[m] = c
    group_of = junction_groups(net, nodes)
    key, rows, app = net.e["key"], [], []
    axis = {}
    for g, members in group_of.items():                     # one axis for all nodes of a junction
        arr = [(RANK[e["cls"][i]], -e["lanes_f"][i] - e["lanes_b"][i], -net.length[i], i, d) for n in members for i, d in net.arriving(n)]
        axis[g] = net.inward(*min(arr)[3:])
    for g, members in sorted(group_of.items()):
        for n in members:
            sig = f"junction/{net.n['key'][n]}"
            rows.append((sig, "junction", net.n["key"][n], None))
            best = min(RANK[e["cls"][i]] for i, _ in net.arriving(n))
            along = {(i, d): abs(float(net.inward(i, d) @ axis[g])) for i, d in net.arriving(n)}
            lead = [a for a in along if along[a] > DIAGONAL] or [a for a in along if RANK[e["cls"][a[0]]] == best]
            green = []                                      # group 0: only traffic that meets head-on
            for a in sorted(lead, key=lambda a: (RANK[e["cls"][a[0]]], -round(along[a], 3), a)):
                if all(float(net.inward(*a) @ net.inward(*b)) < -DIAGONAL for b in green):
                    green.append(a)
            phases = [(i, d, 0 if (i, d) in green else 1) for i, d in along]
            app += [(sig, i, d, q) for i, d, q in phases]
            listing.append({"x": round(float(net.n["x"][n]), 1), "z": round(float(net.n["z"][n]), 1), "result": "junction", "junction": g,
                            "groups": [f"{q}: {e['name'][i] or e['cls'][i]} heading {round(math.degrees(math.atan2(net.inward(i, d)[0], -net.inward(i, d)[1])) % 360)}"
                                       for i, d, q in sorted(phases, key=lambda p: (p[2], p[0], p[1]))]})

    # pedestrian signals: a crossing with a signal, unless it lies on an arm of a signalled junction
    J = np.column_stack([net.n["x"], net.n["z"]])[sorted(nodes)]
    for k, p in [(k, xz[k]) for k in np.flatnonzero(walk)] + [(k, xz[k]) for k in left]:
        d = np.hypot(*(P - p).T)
        near = [j for j in np.flatnonzero(d <= SIGNAL_NODE) if cross[j]["source"] != "synthetic"]
        if not near:
            listing.append({"x": round(p[0], 1), "z": round(p[1], 1), "result": "no crossing within 30 m: ignored"})
            continue
        j = min(near, key=lambda j: (d[j], j))
        cross[j]["flags"] |= {"signal", "marked"}
        for q in near:                                      # the same crossing over the other carriageway
            if q != j and "marked" in cross[q]["flags"] and np.hypot(*(P[q] - P[j])) < 16 and cross[q]["edge"] != cross[j]["edge"] \
                    and RANK[e["cls"][cross[q]["edge"]]] == RANK[e["cls"][cross[j]["edge"]]] and e["lanes_b"][cross[q]["edge"]] == 0:
                if abs(float(net.inward(cross[q]["edge"], 0) @ net.inward(cross[j]["edge"], 0))) > 0.8 and same_line(net, cross[j], P[q]):
                    cross[q]["flags"].add("signal")
    for c in cross:
        if "signal" not in c["flags"]:
            continue
        i, s = c["edge"], c["s"]
        if e["cls"][i] in MINOR or np.hypot(*(J - net.at(i, s)).T).min() < SIGNAL_ARM:
            c["flags"].discard("signal")
            c["signal"] = "junction" if e["cls"][i] not in MINOR else None
            continue
        c["signal"] = "crossing"
        rows.append((f"crossing/{c['key']}", "crossing", None, c["key"]))
        p = net.at(i, s)
        listing.append({"x": round(float(p[0]), 1), "z": round(float(p[1]), 1), "result": "pedestrian crossing", "street": e["name"][i] or e["cls"][i]})
    records.write(ctx, "road_signals", {"key": [r[0] for r in rows], "kind": [r[1] for r in rows],
                                        "node": [r[2] for r in rows], "crossing": [r[3] for r in rows]})
    records.write(ctx, "road_signal_approaches", {
        "signal": [a[0] for a in app], "edge": [key[a[1]] for a in app], "dir": [a[2] for a in app], "group": [a[3] for a in app]})
    of = {n: g for g, m in group_of.items() for n in m}
    ns = sorted(nodes)
    table.save(ctx.out / "signal_junctions.parquet", {
        "node": np.array(ns, np.int64), "signal": [f"junction/{net.n['key'][n]}" for n in ns], "junction": np.array([of[n] for n in ns], np.int64),
        "x": net.n["x"][ns], "z": net.n["z"][ns]})
    stats["signals"] = {"junction nodes": len(nodes), "junctions": len(group_of), "crossing signals": sum(r[1] == "crossing" for r in rows)}
    stats["signal list"] = listing
    return set(nodes)


def same_line(net, c, p):
    """Whether p lies roughly straight across the street from crossing c."""
    d = geom.direction_at(net.xy[c["edge"]], c["s"], net.cum[c["edge"]])
    return abs(float((p - net.at(c["edge"], c["s"])) @ d)) < 7


def junction_groups(net, nodes):
    """Signal nodes linked by an edge of up to 30 m form one junction: {number: [nodes]}."""
    group = {n: n for n in nodes}

    def root(n):
        while group[n] != n:
            n = group[n]
        return n
    for n in sorted(nodes):
        for i, end in net.arms[n]:
            m = net.head(i, end)
            if m in group and net.length[i] <= 30:
                a, b = sorted((root(n), root(m)))
                group[b] = a
    out = collections.defaultdict(list)
    for n in sorted(nodes):
        out[root(n)].append(n)
    return {k: v for k, v in enumerate(out[r] for r in sorted(out))}


# ---- give way and stop

def controls(ctx, net, infra, signal_nodes, cross, stats):
    """Writes the control records; returns {(edge, dir): kind}."""
    e, count, found = net.e, collections.Counter(), {}
    rings = table.load(ctx.dep("roads") / "ring_approaches.parquet")
    ring_in = {(int(i), int(d)) for i, d in zip(rings["edge"], rings["dir"])}
    for k in np.flatnonzero((infra["class"] == "stop") | (infra["class"] == "give_way")):
        kind = "stop" if infra["class"][k] == "stop" else "giveWay"
        p = infra["geometry"][k]
        way = dict(infra["source_tags"][k] or []).get("direction")
        want = {"forward": (0,), "backward": (1,)}.get(way, (0, 1))
        best = None
        for i in sorted(int(v) for v in net.tree.query(p, predicate="dwithin", distance=POINT_SNAP)):
            off, s = net.geom[i].distance(p), net.geom[i].project(p)
            for d in want:
                if not net.permitted(i, d) or e["cls"][i] == "circuit":
                    continue
                j, dj, gone, at_s = i, d, net.length[i] - s if d == 0 else s, s
                while (step := net.next_plain(j, dj)) and gone < CONTROL_AHEAD:   # the junction may lie behind a plain join
                    j, dj = step
                    gone += net.length[j]
                    at_s = 0.0 if dj == 0 else net.length[j]
                node = net.head(j, dj)
                if len(net.arms[node]) < 3 or e["ring"][j] >= 0:
                    continue
                score = (round(off, 2) > 0.5, gone > CONTROL_AHEAD, -RANK[e["cls"][j]] if gone < 1 else 0, round(gone, 2), j, dj)
                if best is None or score < best[0]:
                    best = (score, j, dj, at_s, gone, node)
        if best is None:
            count["not before a junction"] += 1
            continue
        _, i, d, s, gone, node = best
        if gone > CONTROL_AHEAD:
            count["too far from a junction"] += 1
        elif node in signal_nodes:
            count["at a signal"] += 1
        elif net.node_flags[node] & {"garage", "worldEdge"}:
            count["at the border"] += 1
        else:
            if (i, d) in ring_in and kind == "stop":
                kind = "giveWay"
                count["stop at a roundabout: give way"] += 1
            old = found.get((i, d))
            if old and old[0] != kind:
                count["stop wins over give way"] += 1
            if not old or (kind == "stop" and old[0] != "stop") or (kind == old[0] and (s > old[1]) == (d == 0)):
                found[i, d] = (kind, s, "mapped")
            else:
                count["double"] += 1
    for r in sorted(ring_in):
        if r not in found and net.head(*r) not in signal_nodes:
            found[r] = ("giveWay", net.length[r[0]] if r[1] == 0 else 0.0, "roundabout")
    zebras = collections.defaultdict(list)
    for x in cross:
        if "marked" in x["flags"]:
            zebras[x["edge"]].append(x["s"])
    found = out_of_junctions(ctx, net, found, signal_nodes, zebras, count, stats)
    rows = []
    for (i, d), (kind, s, source) in sorted(found.items()):
        L, mapped = net.length[i], s
        at = line_place(net, i, d, zebras, L - s if d == 0 else s)
        if at is None:                                      # no line; the driver stops where the edge begins
            at = L / 2
        s = L - at if d == 0 else at
        count["moved out of a junction or off a zebra"] += source == "mapped" and abs(s - mapped) > 0.05
        rows.append((i, d, float(np.clip(s, 0, L)), kind, source))
    records.write(ctx, "road_controls", {"edge": [e["key"][r[0]] for r in rows], "dir": [r[1] for r in rows],
                                         "s": [r[2] for r in rows], "kind": [r[3] for r in rows]})
    p = np.array([net.at(r[0], r[2]) for r in rows])
    table.save(ctx.out / "controls.parquet", {
        "edge": np.array([r[0] for r in rows]), "dir": np.array([r[1] for r in rows]), "s": np.array([r[2] for r in rows]),
        "kind": [r[3] for r in rows], "source": [r[4] for r in rows], "x": p[:, 0], "z": p[:, 1]})
    for r in rows:
        count[f"{r[3]}, {r[4]}"] += 1
    stats["controls"] = {k: int(v) for k, v in sorted(count.items())}
    return {(r[0], r[1]): r[3] for r in rows}


def junction_spans(ctx, net):
    """Intervals of every edge that lie in a junction area: its own two, and those of nodes it passes by."""
    L = net.length
    core = [[(0.0, c0)] * (c0 > 0) + [(L[i] - c1, L[i])] * (c1 > 0) for i, (c0, c1) in enumerate(net.clear.tolist())]
    t = table.load(ctx.dep("streets") / "junctions.parquet")
    a, b = shapely.STRtree(t["geom"]).query(net.geom, predicate="intersects")
    for i, k in sorted(zip(a.tolist(), b.tolist())):
        if net.e["level"][i] == 0 and int(t["node"][k]) not in (int(net.e["ai"][i]), int(net.e["bi"][i])):
            for part in shapely.get_parts(shapely.intersection(net.geom[i], t["geom"][k])):
                if part.length > 0.1:
                    at = shapely.line_locate_point(net.geom[i], shapely.points(shapely.get_coordinates(part)))
                    core[i].append((float(at.min()), float(at.max())))
    return core


def line_place(net, i, d, zebras, least=0.0):
    """Distance from the head of (i, d) to the near edge of its line: free of junction areas and zebras,
    1 m clear of the junction where there is room, not nearer than a mapped point; None without a place."""
    L = net.length[i]
    back = (lambda a, b: (L - b, L - a)) if d == 0 else (lambda a, b: (a, b))
    core = [back(*v) for v in net.core[i]]
    cross = [back(x - ZEBRA - 0.05, x + ZEBRA + 0.05) for x in zebras.get(i, ())]

    def first(gap, start):
        t = start
        for _ in range(20):
            hit = [b + gap for a, b in core if t < b + gap - 1e-9 and t + LINE > a + 1e-9] + \
                  [b for a, b in cross if t < b - 1e-9 and t + LINE > a + 1e-9]
            if not hit:
                return t if t + LINE <= L - 0.02 and t <= max(LINE_BACK, start) else None
            t = max(hit)
        return None
    own = net.clear[i][1 if d == 0 else 0]
    for start in ([least] if 0 < least - own < CONTROL_AHEAD else []) + [0.0]:
        wide, tight = first(CONTROL_GAP, start), first(0.0, start)
        if tight is not None:
            return wide if wide is not None and wide - tight < 1.5 else tight
    return None


def out_of_junctions(ctx, net, found, signal_nodes, zebras, count, stats):
    """A control whose edge has no place for a line outside junction areas goes to the street before it, so
    that sign, line and rule are in one place. Only onto a street that leads into this edge: one that runs on
    past it, or whose other branches are not controlled, keeps its right of way."""
    e, net.core = net.e, junction_spans(ctx, net)
    paved = np.array(["unpaved" not in f for f in net.flags])
    forbidden = set(zip(*(records.read(ctx.out, "road_turns")[k] for k in ("from_edge", "from_dir", "to_edge", "to_dir"))))
    key, left, cache = e["key"], [], {}

    def heading(i, d, arriving):
        return net.inward(i, d) if arriving else -net.inward(i, 1 - d)

    def before(i, d):
        node = net.tail(i, d)
        if node in signal_nodes or net.node_flags[node] & {"garage", "worldEdge", "ring"}:
            return None, "the edge before it ends at a roundabout, a signal or the border"
        best, why = None, "no street leads into it"
        for f in net.arriving(node):
            if f[0] == i or e["ring"][f[0]] >= 0 or (key[f[0]], f[1], key[i], d) in forbidden or not paved[f[0]]:
                continue
            into = heading(*f, True)
            dot = float(into @ heading(i, d, False))
            if dot <= 0.0:
                continue
            on = [(j, end) for j, end in net.arms[node] if net.permitted(j, end) and j not in (i, f[0]) and (j, end) not in found]
            if any(float(into @ heading(*o, False)) > THROUGH and e["cls"][o[0]] not in MINOR for o in on):
                why = "it branches off a street that runs on"
                continue
            if best is None or (dot, f) > best:
                best = (dot, f)
        return (best[1], None) if best else (None, why)

    def target(i, d, depth=0):
        """(edge, dir) that can hold the line, or (None, reason)."""
        if (i, d) not in cache:
            if not paved[i]:
                cache[i, d] = (None, "the street is not paved")
            elif line_place(net, i, d, zebras) is not None:
                cache[i, d] = ((i, d), None)
            elif depth == 3:
                cache[i, d] = (None, "three edges in a row inside junction areas")
            else:
                f, why = before(i, d)
                cache[i, d] = target(*f, depth + 1) if f else (None, why)
        return cache[i, d]
    out = {}
    order = sorted(found, key=lambda k: (target(*k)[0] != k, k))        # those that stay come first
    for k in order:
        kind, s, source = found[k]
        to, why = target(*k)
        if to is None:
            p = net.at(k[0], net.length[k[0]] / 2)
            left.append({"x": round(float(p[0])), "z": round(float(p[1])), "kind": kind, "source": source, "why": why})
            to = k
        elif to != k:
            count["moved to the street before the junction area"] += 1
            s = net.length[to[0]] if to[1] == 0 else 0.0
        if to in out:                                       # one line serves both; stop wins
            count["moved onto a street that has a control"] += 1
            if out[to][0] == "stop" or kind != "stop":
                continue
            s = out[to][1]
        out[to] = (kind, s, source)
    stats["controls without a place for a line"] = left
    return out


# ---- bus stops

def bus_stops(ctx, net, infra, stats):
    e, rows, lost, double = net.e, [], 0, 0
    ok = np.array([c in STREET + ("service",) and e["ring"][i] < 0 for i, c in enumerate(e["cls"])])
    for k in np.flatnonzero(infra["class"] == "bus_stop"):
        p, tags = infra["geometry"][k], dict(infra["source_tags"][k] or [])
        near = [int(i) for i in net.tree.query(p, predicate="dwithin", distance=BUS_SNAP) if ok[i]]
        if not near:
            lost += 1
            continue
        # distance to the kerb; a service road only when nothing else is near
        i = min(near, key=lambda i: (max(net.geom[i].distance(p) - net.half[i], 0) + (6 if e["cls"][i] == "service" else 0), i))
        s = float(net.geom[i].project(p))
        q, d = net.at(i, s), geom.direction_at(net.xy[i], s, net.cum[i])
        v = np.array([p.x, p.y]) - q
        left = float(v @ (-d[1], d[0])) < 0                 # right of the direction is (-dz, dx)
        lo, hi = net.middle(i, 1.0)
        s = float(np.clip(s, lo, hi)) if lo <= hi else (lo + hi) / 2
        rows.append((i, float(np.clip(s, 0, net.length[i])), left, tags.get("shelter") == "yes"))
    rows.sort()
    out = []
    for r in rows:
        twin = next((o for o in reversed(out) if o[0] == r[0] and o[2] == r[2] and r[1] - o[1] < 6), None)
        if twin:
            double += 1
            twin[3] |= r[3]
        else:
            out.append(list(r))
    records.write(ctx, "road_bus_stops", {
        "edge": [e["key"][r[0]] for r in out], "s": [r[1] for r in out],
        "flags": [" ".join(n for n, on in (("left", r[2]), ("shelter", r[3])) if on) for r in out]})
    stats["bus stops"] = {"records": len(out), "with shelter": sum(r[3] for r in out), "left": sum(r[2] for r in out),
                          "no street within 15 m": lost, "double": double}


# ---- checks

def verify(ctx, net, signal_nodes, ctl, stats):
    """The resolved control of every directed edge, by the rule `assemble` uses (DATA_FORMAT 8.2)."""
    e, out = net.e, np.full((net.E, 2), "noEntry", object)
    for i in range(net.E):
        check("roundabout" not in net.flags[i] or e["lanes_b"][i] == 0, f"two-way roundabout edge {e['key'][i]}")
    for n, arms in enumerate(net.arms):
        arr = net.arriving(n)
        for i, d in arr:
            if len(arms) == 1 or net.node_flags[n] & {"worldEdge", "garage"}:
                c = "end"
            elif n in signal_nodes:
                c = "signal"
            elif e["ring"][i] >= 0:
                c = "free"
            elif "ring" in net.node_flags[n]:
                c = "roundabout"
            elif (i, d) in ctl:
                c = ctl[i, d]
            elif len(arms) == 2:
                c = "free"
            else:
                r, others = RANK[e["cls"][i]], [a for a in arr if a != (i, d)]
                best = min((RANK[e["cls"][a[0]]] for a in others), default=99)
                c = "giveWay" if best < r else "free"
                if best == r and any(RANK[e["cls"][a[0]]] == r and float(net.inward(*a) @ net.inward(i, d)) > -DIAGONAL
                                     for a in others):
                    c = "yieldRight"
            out[i, d] = c
    table.save(ctx.out / "control.parquet", {"edge": np.arange(net.E), "f": out[:, 0], "r": out[:, 1]})
    stats["control"] = {k: int(v) for k, v in sorted(collections.Counter(out.ravel()).items())}
    rings = table.load(ctx.dep("roads") / "ring_approaches.parquet")
    bad = [e["key"][i] for i, d in zip(rings["edge"], rings["dir"]) if out[i, d] != "roundabout"]
    check(not bad, f"entries of a roundabout without control roundabout: {bad[:5]}")
    # a junction where everybody must give way or stop would deadlock
    stuck = [n for n, arms in enumerate(net.arms) if len(arms) >= 3 and net.arriving(n)
             and len(net.arriving(n)) > 1 and all(out[i, d] in ("giveWay", "stop") for i, d in net.arriving(n))]
    stats["junctions where every approach has a sign"] = [
        {"x": round(float(net.n["x"][n])), "z": round(float(net.n["z"][n])), "signs": sum(a in ctl for a in net.arriving(n)),
         "approaches": len(net.arriving(n))} for n in stuck]

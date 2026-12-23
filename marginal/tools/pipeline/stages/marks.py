"""Road markings as regions in the coordinates of a road edge. Outputs: marks.md."""
import collections
import json
import math

import numpy as np
import shapely

from common import geom, records, table
from common.stage import check

NAME = "marks"
DEPS = ["roads", "streets", "graph_roads"]
OPTIONAL = []
OVERRIDES = []

MAIN = ("motorway", "motorwayLink", "primary")
LINED = MAIN + ("secondary", "tertiary", "unclassified")         # streets with a centre line
STREETS = LINED + ("residential",)
QUIET = ("livingStreet", "driveway", "parkingAisle", "alley", "service")   # shared surface: no lines along them
STOP, GIVE_WAY = 0.5, 0.6          # m: depth of the lines
ZEBRA = 2.0                        # m: half depth of a zebra
SET_BACK = 2.0                     # m between a pedestrian signal's crossing and its stop line
EDGE_IN = 0.3                      # m: edge line from the carriageway edge
KEEP = 0.4                         # m kept free between a line and a band
SHORTEST = 3.0                     # m: no line shorter than a dash
SOLID_AHEAD = 20.0                 # m: the centre line is solid before a stop, give-way or signal line
BEND = math.radians(28)            # turning within 40 m from which the centre line is solid
BUS_BOX = (12.0, 2.8)              # m: length, width
ARROW_AT = (9.0, 27.0)             # m from the stop line to the middle of the arrows
GRID_ROWS, GRID_STEP, GRID_SIDE = 20, 8.0, 3.0


def minus(spans, cuts):
    """Intervals less other intervals."""
    for c0, c1 in cuts:
        out = []
        for a, b in spans:
            if c1 <= a or c0 >= b:
                out.append((a, b))
                continue
            if c0 > a:
                out.append((a, c0))
            if c1 < b:
                out.append((c1, b))
        spans = out
    return spans


def overlaps(a, b, spans, slack=0.01):
    return any(min(b, d) - max(a, c) > slack for c, d in spans)


class Marks:
    def __init__(self, edges, half):
        self.key, self.length, self.half = edges["key"], edges["length"], half
        self.rows, self.count = [], collections.Counter()

    def add(self, kind, e, s0, s1, o0, o1, d=0):
        L = float(self.length[e])
        s0, s1 = max(0.0, float(s0)), min(L, float(s1))
        self.rows.append((kind, int(e), s0, s1, float(o0), float(o1), int(d)))
        self.count[kind] += 1


def lanes_of(e, i):
    """(lane width, divider offset, lanes f, lanes b) by the lane model of DATA_FORMAT 2.10."""
    f, b, w = int(e["lanes_f"][i]), int(e["lanes_b"][i]), float(e["width"][i])
    lw = w / (f + b)
    return lw, (b - f) * lw / 2, f, b


def side_range(e, i, d, narrow):
    """Lateral range of the lanes that travel in direction d."""
    half = float(e["width"][i]) / 2
    if narrow or e["lanes_b"][i] == 0:
        return -half, half
    od = lanes_of(e, i)[1]
    return (od, half) if d == 0 else (-half, od)


def bends(line):
    """Intervals of a centreline that turn more than BEND within 40 m."""
    c = np.asarray(line.coords)
    cum = geom.cumlen(c)
    if len(c) < 3:
        return []
    a = np.unwrap(np.arctan2(np.diff(c[:, 1]), np.diff(c[:, 0])))
    s = np.arange(0, cum[-1] + 5, 5.0)
    mid = (cum[1:] + cum[:-1]) / 2
    turn = np.interp(s + 20, mid, a) - np.interp(s - 20, mid, a)
    hot = np.abs(turn) > BEND
    out = []
    for k in np.flatnonzero(hot):
        lo, hi = s[k] - 10, s[k] + 10
        if out and lo <= out[-1][1]:
            out[-1][1] = hi
        else:
            out.append([lo, hi])
    return [tuple(v) for v in out]


def movements(net, i, d, internal):
    """Which of straight / left / right a driver arriving on (i, d) may take at a signalled junction."""
    e, arms, forbidden, junction = net["e"], net["arms"], net["turns"], net["junction"]
    inward = net["heading"](i, d, arriving=True)
    start = int(e["bi"][i] if d == 0 else e["ai"][i])
    found, seen, todo = set(), {start}, [(start, i, d)]
    while todo:
        n, fi, fd = todo.pop()
        for j, dj in arms[n]:
            if (j, dj) == (fi, 1 - fd) or (dj == 1 and e["lanes_b"][j] == 0) or (fi, fd, j, dj) in forbidden:
                continue
            head = int(e["bi"][j] if dj == 0 else e["ai"][j])
            if j in internal and junction.get(head) == junction.get(start):
                if head not in seen:
                    seen.add(head)
                    todo.append((head, j, dj))
                continue
            out = net["heading"](j, dj, arriving=False)
            turn = math.degrees(math.atan2(inward[0] * out[1] - inward[1] * out[0], float(inward @ out)))   # + = right (z south)
            if abs(turn) <= 35:
                found.add("S")
            elif 35 < turn < 150:
                found.add("R")
            elif -150 < turn < -35:
                found.add("L")
    return found


ARROW = {"S": "arrowStraight", "L": "arrowLeft", "R": "arrowRight", "LS": "arrowStraightLeft", "RS": "arrowStraightRight"}


def lane_arrows(moves, n):
    """Arrow of each lane from the divider to the kerb; None where no symbol says it."""
    m = "".join(sorted(moves))
    if n == 1:
        return [ARROW.get(m)] if m != "S" else [None]
    if not m:
        return [None] * n
    lanes = ["S" if "S" in moves else m[0]] * n
    if "L" in moves:
        lanes[0] = "L" if n > 2 or "S" not in moves else "LS"
    if "R" in moves:
        lanes[-1] = "RS" if "S" in moves else "R"
    return [ARROW[x] for x in lanes]


def run(ctx):
    e = table.load(ctx.dep("roads") / "edges.parquet")
    st = table.load(ctx.dep("streets") / "edges.parquet")
    G = ctx.dep("graph_roads")
    index = {k: i for i, k in enumerate(e["key"])}
    n = len(e["key"])
    half = e["width"].astype(float) / 2
    L = e["length"].astype(float)
    ring = e["ring"]
    flags = [set(f.split()) for f in e["flags"]]
    narrow = np.array(["narrow" in f for f in flags])
    paved = np.isin(e["surface"].astype(str), ("asphalt", "cobble", "parking", "track")) & np.array(["unpaved" not in f for f in flags])
    cls = e["cls"].astype(str)
    M = Marks(e, half)
    skipped = collections.Counter()

    blocked = collections.defaultdict(list)
    t = table.load(ctx.dep("streets") / "blocked.parquet")
    for i, a, b in zip(t["edge"], t["s0"], t["s1"]):
        blocked[int(i)].append((float(a), float(b)))
    core = {}                                                    # the junction areas themselves at the two ends
    for i in range(n):
        c0, c1 = float(st["clear0"][i]), float(st["clear1"][i])
        core[i] = [(0.0, c0)] * (c0 > 0) + [(L[i] - c1, L[i])] * (c1 > 0)

    jn = table.load(ctx.dep("streets") / "junctions.parquet")    # and those of other nodes the edge runs through
    a, b = shapely.STRtree(jn["geom"]).query(e["geom"], predicate="intersects")
    for i, k in sorted(zip(a.tolist(), b.tolist())):
        if e["level"][i] == 0 and int(jn["node"][k]) not in (int(e["ai"][i]), int(e["bi"][i])):
            for part in shapely.get_parts(shapely.intersection(e["geom"][i], jn["geom"][k])):
                if part.length > 0.1:
                    at = shapely.line_locate_point(e["geom"][i], shapely.points(shapely.get_coordinates(part)))
                    core[i].append((float(at.min()), float(at.max())))

    arms = collections.defaultdict(list)                         # node -> directed edges that leave it
    for i in range(n):
        arms[int(e["ai"][i])].append((i, 0))
        arms[int(e["bi"][i])].append((i, 1))

    def heading(i, d, arriving):
        xy = shapely.get_coordinates(e["geom"][i])
        xy = xy if d == 0 else xy[::-1]
        cum = geom.cumlen(xy)
        a, b = (max(0, cum[-1] - 12), cum[-1]) if arriving else (0, min(cum[-1], 12))
        p, q = geom.point_at(xy, np.array([a, b]), cum)
        return (q - p) / max(np.hypot(*(q - p)), 1e-9)

    def before(i, d):
        """The street that leads straight on into (i, d), as (edge, dir), or None."""
        into, best = heading(i, d, False), None
        for j, dj in arms[int(e["ai"][i] if d == 0 else e["bi"][i])]:
            if j == i or (dj == 0 and e["lanes_b"][j] == 0) or not paved[j] or ring[j] >= 0:
                continue                                         # (j, dj) leaves the node; its reverse arrives
            v = float(heading(j, 1 - dj, True) @ into)
            if v > 0.8 and (best is None or v > best[0]):
                best = (v, j, 1 - dj)
        return best and best[1:]

    # ---- bands: zebras first, then the lines drivers stop at
    bands = collections.defaultdict(list)                        # edge -> intervals taken across the carriageway
    halts = {}                                                   # (edge, dir) -> s of the line on the driver's side
    crossings = records.read(G, "road_crossings")
    cross_at, mapped, signalled = {}, 0, []
    for k, key in enumerate(crossings["key"]):
        i, s, f = index[crossings["edge"][k]], float(crossings["s"][k]), (crossings["flags"][k] or "")
        f = set(f.split() if isinstance(f, str) else f)
        cross_at[key] = (i, s)
        if "marked" not in f:
            continue
        mapped += 1
        if not paved[i]:
            skipped["zebra: street not paved"] += 1
            continue
        a, b = s - ZEBRA, s + ZEBRA
        if a < 0 or b > L[i] or overlaps(a, b, core[i], 0.05):       # into the free part of the edge, at most 6 m
            free = [v for v in minus([(0.0, L[i])], core[i]) if v[1] - v[0] >= 2 * ZEBRA]
            best = min(((abs(np.clip(s, u + ZEBRA, v - ZEBRA) - s), float(np.clip(s, u + ZEBRA, v - ZEBRA))) for u, v in free), default=None)
            if best is None or best[0] > 6:
                skipped["zebra: no room outside the junction area"] += 1
                continue
            a, b = best[1] - ZEBRA, best[1] + ZEBRA
        if overlaps(a, b, bands[i]):
            skipped["zebra: overlaps another"] += 1
            continue
        g = min(0.25, half[i] * 0.1)
        M.add("zebra", i, a, b, -half[i] + g, half[i] - g)
        bands[i].append((a, b))
        cross_at[key] = (i, (a + b) / 2)

    def line(kind, i, d, s, why, back=0):
        """A stop or give-way line whose front, the side nearer to the junction, is at s."""
        if (i, d) in halts and abs(halts[i, d] - s) < 12:                          # the street before already stops here
            M.count[f"{why} with a line"] += 1
            M.count[f"{why}: shares the line of the edge before"] += 1
            return
        depth = STOP if kind == "stopLine" else GIVE_WAY
        if not paved[i]:
            skipped[f"{why}: street not paved"] += 1
            return
        step = -1.0 if d == 0 else 1.0                           # away from the junction
        for shift in np.arange(0, 8.01, 0.1):
            f = s + step * shift
            a, b = (f - depth, f) if d == 0 else (f, f + depth)
            if a < 0 or b > L[i]:
                break
            if not overlaps(a, b, core[i], 0.02) and not overlaps(a, b, bands[i], 0.02):
                o0, o1 = side_range(e, i, d, narrow[i])
                M.add(kind, i, a, b, o0 + (0.1 if o0 < 0 and o0 == -half[i] else 0.15), o1 - (0.1 if o1 == half[i] else 0.15), d)
                halts[i, d] = b if d == 1 else a
                lines[i].append((a, b, d))
                M.count[f"{why} with a line"] += 1
                if shift > 0:
                    M.count[f"{why}: line moved back"] += 1
                return
        # (a control that could move to the street before it has been moved by `graph_roads`)
        prev = before(i, d) if back < 3 and why != "control" else None
        if prev:                                                 # a signalled stub inside the junction: the line is on the street before it
            M.count[f"{why}: line on the edge before"] += back == 0
            line(kind, *prev, L[prev[0]] - 0.1 if prev[1] == 0 else 0.1, why, back + 1)
            return
        skipped[f"{why}: edge has no room outside the junction area"] += 1

    lines = collections.defaultdict(list)
    c = records.read(G, "road_controls")
    order = sorted(range(len(c["edge"])), key=lambda k: (index[c["edge"][k]], c["dir"][k], c["s"][k]))
    for k in order:
        line("stopLine" if c["kind"][k] == "stop" else "giveWayLine", index[c["edge"][k]], int(c["dir"][k]), float(c["s"][k]), "control")
    ap = records.read(G, "road_signal_approaches")
    approach = []
    junction = {}
    sj = table.load(G / "signal_junctions.parquet")
    for node, j in zip(sj["node"], sj["junction"]):
        junction[int(node)] = int(j)
    internal = {i for i in range(n) if L[i] <= 30 and int(e["ai"][i]) in junction
                and junction.get(int(e["ai"][i])) == junction.get(int(e["bi"][i]))}
    for ek, d in sorted({(index[a], int(b)) for a, b in zip(ap["edge"], ap["dir"])}):
        if ek in internal:
            skipped["signal: inside its junction"] += 1
            continue
        c0, c1 = float(st["clear0"][ek]), float(st["clear1"][ek])
        s = L[ek] - max(c1, 0.5) - 1.0 if d == 0 else max(c0, 0.5) + 1.0
        near = [z for z in bands[ek] if (L[ek] - z[1] if d == 0 else z[0]) < max(c1 if d == 0 else c0, 0) + 9]
        if near:                                                 # the zebra lies between the line and the junction
            s = min(z[0] for z in near) - 1.0 if d == 0 else max(z[1] for z in near) + 1.0
        line("stopLine", ek, d, s, "signal")
        approach.append((ek, d))
    sig = records.read(G, "road_signals")
    for k in np.flatnonzero(sig["kind"] == "crossing"):
        i, s = cross_at[sig["crossing"][k]]
        for d in (0, 1):
            if d == 1 and e["lanes_b"][i] == 0:
                continue
            line("stopLine", i, d, s - ZEBRA - SET_BACK if d == 0 else s + ZEBRA + SET_BACK, "pedestrian signal")

    # ---- lines along the street
    sides = collections.defaultdict(list)
    t = table.load(ctx.dep("streets") / "sides.parquet")
    for i, side, a, b in zip(t["edge"], t["side"], t["s0"], t["s1"]):
        sides[int(i), side].append((float(a), float(b)))
    for i in range(n):
        if not paved[i] or cls[i] not in STREETS or narrow[i] or e["surface"][i] == "cobble" or e["covered"][i]:
            continue
        cuts = blocked[i] + core[i] + [(a - KEEP, b + KEEP) for a, b in bands[i]]
        free = minus([(0.0, L[i])], cuts)
        lw, od, nf, nb = lanes_of(e, i)
        half_i = half[i]
        if nb and ring[i] < 0:
            stop = [(a - KEEP, L[i]) if d == 0 else (0.0, b + KEEP) for a, b, d in lines[i]
                    if (L[i] - b if d == 0 else a) < 25]              # nothing between the line and the junction
            room = minus(free, stop)
            solid = [(halts[i, d] - SOLID_AHEAD, L[i]) if d == 0 else (0.0, halts[i, d] + SOLID_AHEAD) for d in (0, 1) if (i, d) in halts]
            if cls[i] in LINED:
                kind = "doubleSolid" if nf + nb >= 4 else None
                hard = [(0.0, L[i])] if kind else solid + bends(e["geom"][i]) + [(a - 12, b + 12) for a, b in bands[i]]
                hard = [(a, b) for a, b in hard if b > a]
                for a, b in room:
                    if b - a < SHORTEST:
                        continue
                    soft = [v for v in minus([(a, b)], hard) if v[1] - v[0] >= 6]
                    for u, v in soft:
                        M.add("centreDashed", i, u, v, od, od)
                    for u, v in minus([(a, b)], soft):
                        if v - u >= 1.0:
                            M.add(kind or "centreSolid", i, u, v, od, od)
            else:                                                 # residential: only a short line at a halt
                for a, b in room:
                    for h0, h1 in solid:
                        u, v = max(a, h0 + SOLID_AHEAD / 2 if h0 > 0 else h0), min(b, h1 - SOLID_AHEAD / 2 if h1 < L[i] else h1)
                        if v - u >= SHORTEST:
                            M.add("centreSolid", i, u, v, od, od)
        if ring[i] < 0 and cls[i] in LINED:
            for d, count in ((0, nf), (1, nb)):
                stop = [(a - KEEP, L[i]) if dd == 0 else (0.0, b + KEEP) for a, b, dd in lines[i] if dd == d and (L[i] - b if d == 0 else a) < 25]
                for k in range(1, count):
                    o = od + k * lw if d == 0 else od - k * lw
                    for a, b in minus(free, stop):
                        if b - a >= SHORTEST:
                            M.add("laneDashed", i, a, b, o, o)
        if cls[i] in LINED:
            across = [(a - KEEP, b + KEEP) for a, b, _ in lines[i]]
            for side, sign in (("left", -1), ("right", 1)):
                taken = [] if cls[i] in MAIN else sides[i, side]
                for a, b in minus(minus(free, across), taken):
                    if b - a >= SHORTEST:
                        M.add("edgeLine", i, a, b, sign * (half_i - EDGE_IN), sign * (half_i - EDGE_IN))

    # ---- arrows before signals
    turns = records.read(G, "road_turns")
    forbidden = {(index[a], int(b), index[c_], int(d)) for a, b, c_, d in zip(turns["from_edge"], turns["from_dir"], turns["to_edge"], turns["to_dir"])}

    net = {"e": e, "arms": arms, "turns": forbidden, "junction": junction, "heading": heading}
    for i, d in approach:
        if narrow[i] or (i, d) not in halts or cls[i] not in STREETS:
            continue
        lw, od, nf, nb = lanes_of(e, i)
        count = nf if d == 0 else nb
        symbols = lane_arrows(movements(net, i, d, internal), count)
        for at in ARROW_AT:
            s = halts[i, d] - at if d == 0 else halts[i, d] + at
            if s < 4 or s > L[i] - 4 or overlaps(s - 3, s + 3, blocked[i] + core[i] + bands[i]):
                continue
            for k, symbol in enumerate(symbols):
                if symbol:
                    o = od + (k + 0.5) * lw if d == 0 else od - (k + 0.5) * lw
                    M.add(symbol, i, s, s, o, o, d)

    # ---- bus boxes
    b = records.read(G, "road_bus_stops")
    for k in range(len(b["edge"])):
        i, s = index[b["edge"][k]], float(b["s"][k])
        f = b["flags"][k] or ""
        left = "left" in (f.split() if isinstance(f, str) else list(f))
        lw, od, nf, nb = lanes_of(e, i)
        if not paved[i] or narrow[i] or cls[i] not in STREETS or lw < 2.9:
            skipped["bus box: carriageway too narrow"] += 1
            continue
        d = 1 if left and nb else 0
        size, wide = BUS_BOX[0], min(BUS_BOX[1], lw - 0.2)
        a = s - size + 2.0 if d == 0 else s - 2.0                 # the pole stands at the front door
        used = blocked[i] + core[i] + [(x - 1, y + 1) for x, y in bands[i]] + [(x - 1, y + 1) for x, y, _ in lines[i]] + boxes(M, i, left)
        spot = next((a + v for v in (0, 2, -2, 4, -4, 6, -6) if a + v >= 0 and a + v + size <= L[i] and not overlaps(a + v, a + v + size, used)), None)
        if spot is None:
            skipped["bus box: no 12 m free of junctions and crossings"] += 1
            continue
        edge = half[i] - 0.15
        M.add("busBox", i, spot, spot + size, *((-edge, -edge + wide) if left else (edge - wide, edge)), d)

    circuit(e, cls, L, half, blocked, core, M)
    write(ctx, e, L, half, core, M, skipped, mapped, len(order), len(approach))


def boxes(M, i, left):
    return [(r[2], r[3]) for r in M.rows if r[0] == "busBox" and r[1] == i and (r[4] < 0) == left]


def circuit(e, cls, L, half, blocked, core, M):
    """Edge lines, the start line and a staggered grid of 20 places before it."""
    lap = [i for i in np.flatnonzero(cls == "circuit")]
    for i in lap:
        for a, b in minus([(0.0, L[i])], blocked[i] + core[i]):
            if b - a >= SHORTEST:
                for sign in (-1, 1):
                    M.add("edgeLine", i, a, b, sign * (half[i] - EDGE_IN), sign * (half[i] - EDGE_IN))
    start = [i for i in lap if e["key"][i] == "circuit@0.000000"]
    if not start:
        return
    i = start[0]
    before = [j for j in lap if e["bi"][j] == e["ai"][i] and half[j] == half[i]]
    check(len(before) == 1, "no single lap edge ends at the start line")
    j = before[0]
    M.add("stopLine", j, L[j] - 0.5, L[j], -half[j] + 0.5, half[j] - 0.5)
    for k in range(GRID_ROWS):
        s = L[j] - 6.0 - k * GRID_STEP
        o = GRID_SIDE * (1 if k % 2 == 0 else -1)                  # pole on the right, the inside of the first bend
        if s < 1:
            break
        M.add("stopLine", j, s - 0.2, s, o - 1.3, o + 1.3)
        for x in (o - 1.3, o + 1.3):
            M.add("edgeLine", j, s - 1.8, s - 0.2, x, x)
        M.count["grid places"] += 1


def out_of_junctions(ctx, e, L, M):
    """Cut edge lines where the side of the street, but not its middle, lies in the junction area
    of a carriageway beside it. The other lines run near the middle, which `blocked` covers."""
    t = table.load(ctx.dep("streets") / "junctions.parquet")
    tree = shapely.STRtree(shapely.buffer(t["geom"][t["degree"] >= 3], -0.2))
    pick = [k for k, r in enumerate(M.rows) if r[0] == "edgeLine" and e["level"][r[1]] == 0]
    s, own = [], []
    for k in pick:
        n = max(2, int(np.ceil((M.rows[k][3] - M.rows[k][2]) / 0.5)) + 1)
        s.append(np.linspace(M.rows[k][2], M.rows[k][3], n)), own.append(np.full(n, k))
    pts = []
    for k, v in zip(pick, s):
        c = shapely.get_coordinates(e["geom"][M.rows[k][1]])
        cum = geom.cumlen(c)
        a, b = geom.point_at(c, np.maximum(v - 0.5, 0), cum), geom.point_at(c, np.minimum(v + 0.5, cum[-1]), cum)
        d = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
        pts.append(geom.point_at(c, v, cum) + M.rows[k][4] * np.column_stack([-d[:, 1], d[:, 0]]))
    s, own, pts = np.concatenate(s), np.concatenate(own), np.vstack(pts)
    hit = np.zeros(len(pts), bool)
    hit[tree.query(shapely.points(pts), predicate="within")[0]] = True
    cut = collections.defaultdict(list)
    for k, v in zip(own[hit], s[hit]):
        cut[int(k)].append((v - 0.5, v + 0.5))
    rows = []
    for k, row in enumerate(M.rows):
        for a, b in minus([(row[2], row[3])], cut[k]) if k in cut else [row[2:4]]:
            if k not in cut or b - a >= SHORTEST:
                rows.append((*row[:2], a, b, *row[4:]))
    ctx.log(f"{len(cut)} edge lines cut at the junction area of a carriageway beside them")
    M.rows, M.count["edgeLine"] = rows, sum(q[0] == "edgeLine" for q in rows)


def write(ctx, e, L, half, core, M, skipped, mapped, controls, approaches):
    out_of_junctions(ctx, e, L, M)
    R = M.rows
    for kind, i, s0, s1, o0, o1, d in R:
        check(-1e-6 <= s0 <= s1 <= L[i] + 1e-6, f"{kind} on {e['key'][i]}: {s0:.2f} … {s1:.2f} of {L[i]:.2f} m")
        check(max(abs(o0), abs(o1)) <= half[i] + 0.01, f"{kind} on {e['key'][i]} is wider than the carriageway")
        check(not overlaps(s0, s1, core[i], 0.06), f"{kind} on {e['key'][i]} at {s0:.1f} m lies in a junction area")
    records.write(ctx, "marks", {"type": [r[0] for r in R], "edge": [e["key"][r[1]] for r in R], "s0": [r[2] for r in R], "s1": [r[3] for r in R],
                                 "o0": [r[4] for r in R], "o1": [r[5] for r in R], "dir": [r[6] for r in R]})

    # by position: bands and symbols against the junction areas as polygons
    j = table.load(ctx.dep("streets") / "junctions.parquet")
    tree, inside = shapely.STRtree(j["geom"]), collections.Counter()
    own = collections.defaultdict(set)
    for r in R:
        i, s = r[1], (r[2] + r[3]) / 2
        p = shapely.line_interpolate_point(e["geom"][i], s)
        for k in tree.query(p, predicate="within"):
            if e["level"][i] == 0:
                inside[r[0]] += 1
                own[r[0]].add((round(p.x), round(p.y)))
    metres = collections.Counter()
    for r in R:
        metres[r[0]] += r[3] - r[2]
    stats = {"marks": {k: v for k, v in sorted(M.count.items())}, "skipped": dict(sorted(skipped.items())), "km": {k: round(v / 1000, 1) for k, v in sorted(metres.items())},
             "records": len(R), "marked crossings": mapped, "control records": controls, "signal approaches": approaches,
             "centres inside a junction polygon": dict(sorted(inside.items())), "where": {k: sorted(v)[:20] for k, v in sorted(own.items())}}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1), encoding="utf-8")
    ctx.log(f"{len(R)} marks; {M.count['zebra']} zebras for {mapped} marked crossings; "
            f"{M.count['control with a line']} lines for {controls} controls")

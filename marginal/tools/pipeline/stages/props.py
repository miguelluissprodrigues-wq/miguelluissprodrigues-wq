"""Street furniture: signs, signal heads, bus stops, lamps, benches, bins, bollards, boats. Outputs: props.md."""
import json

import numpy as np
import scipy.ndimage as ndi
import shapely

from common import classes, geom, raster, records, rng, table, world
from common.stage import check
from stages import _furniture as fu

NAME = "props"
DEPS = ["fetch", "terrain_base", "roads", "streets", "grade", "buildings", "parking"]
OPTIONAL = ["graph_roads", "graph_paths", "places"]
OVERRIDES = []

WALK_GAP = 0.6            # m from a walking line to the axis of a post, or to the face of a box
KERB_POST = 0.38          # m from the kerb to a post on a raised pavement of full width
VERGE_POST = 0.6          # m from the carriageway where there is no pavement
ZEBRA = 2.0               # m: half depth of a crossing
LAMP_STEP = {"unclassified": 40.0}
LAMP_DEFAULT, LAMP_MAIN, LAMP_MOTORWAY, LAMP_WALK = 30.0, 35.0, 50.0, 28.0
LAMP_MAPPED = 15.0        # m: a mapped lamp this close suppresses a synthetic one
LAMP_APART = 13.0         # m between synthetic lamps of different streets
MAIN = ("primary", "secondary")
RANK = {c["name"]: c["rank"] for c in classes.table()["roadClass"]}
TALL = ("lamp", "lampDouble", "powerPole")
# moorings of the bay: circle in the sea off the fishing beach (x, z, radius), spacing in m
BAY = (430.0, 330.0, 230.0)
BAY_STEP, BAY_SHORE = 32.0, 70.0
BERTH, BOAT = 4.6, (8.5, 3.0)


class Placer:
    """Finds free places for props and remembers what stands where."""

    def __init__(self, ctx, net):
        self.ctx, self.net = ctx, net
        drive, pave = fu.carriageway(ctx)
        self.drive = fu.Field(drive)
        b = fu.footprints(ctx)
        self.solid, self.roofs = fu.Field(b["geom"][b["solid"]]), fu.Field(b["geom"])
        lines, kinds, self.final_walks = fu.walks(ctx, net)
        self.walk = fu.Field(lines)
        self.walk_lines, self.walk_kind = lines, kinds
        self.water, self.sea = fu.Field(fu.water(ctx)), fu.Field(fu.sea_area(ctx))
        f = fu.raw(ctx, "base_infrastructure", ["wall", "fence", "hedge", "retaining_wall", "guard_rail", "city_wall"])
        self.fence = fu.Field(shapely.force_2d(f["geometry"]))
        slots = table.load(ctx.dep("parking") / "slots.parquet")
        off = slots["kind"].astype(str) != "kerb"
        self.slots = fu.Field(slots["geom"][off], cut=False)
        fr = table.load(ctx.dep("parking") / "frontages.parquet")
        g = np.flatnonzero(np.isfinite(fr["gap0"]))
        doors = shapely.line_interpolate_point(fr["geom"][g], (fr["gap0"][g] + fr["gap1"][g]) / 2)
        gates = fu.raw(ctx, "base_infrastructure", ["gate", "lift_gate"])
        self.doors = fu.Field(np.concatenate([shapely.buffer(doors, 2.7), shapely.buffer(shapely.centroid(gates["geometry"]), 1.8)]), cut=False)
        self.rail = fu.Field(table.load(ctx.dep("roads") / "rail.parquet")["geom"])
        self.deck, self.deck_table = fu.deck_areas(ctx)
        self.decks = fu.Field(self.deck[self.deck_table["kind"].astype(str) != "pier"])
        self.piers = fu.Field(self.deck[self.deck_table["kind"].astype(str) == "pier"])
        self.keep = fu.Field(fu.anchors(ctx))
        self.rows, self.shapes = [], []

    def shape(self, kind, xz, h):
        """Collider outline of props of one type."""
        e = classes.entry("propType", kind)
        if e["shape"] == "box":
            return fu.rects(xz, h, 2 * e["hz"], 2 * e["hx"])
        return shapely.buffer(fu.pts(xz), max(e["r"], 0.03), quad_segs=2)

    def free(self, kind, xz, h, road=0.25, walk=WALK_GAP, others=0.35, doors=True, decks=True):
        """Which positions are allowed for a type."""
        xz = np.asarray(xz, float).reshape(-1, 2)
        out = shapely.intersects(fu.pts(xz), world.rect(-1)) if len(xz) else np.zeros(0, bool)
        box = classes.entry("propType", kind)["shape"] == "box"
        full = self.shape(kind, xz, h)
        tests = [(self.drive, road), (self.solid, 0.05), (self.walk, walk), (self.water, 0.3), (self.sea, 0.6),
                 (self.fence, 0.15), (self.slots, 0.1), (self.rail, 2.6), (self.keep, 0.0), (self.piers, 0.3)]
        if doors:
            tests.append((self.doors, 0.0))
        if decks:
            tests.append((self.decks, 0.6))
        if kind in TALL:
            tests.append((self.roofs, 0.3))
        if self.shapes:
            tests.append((fu.Field(np.concatenate(self.shapes), cut=False), others))
        for f, gap in tests:
            i = np.flatnonzero(out)
            # the walking line is measured to the axis of a post, everything else to its surface
            s = fu.pts(xz[i]) if f is self.walk and not box else full[i]
            out[i] = ~f.near(s, gap)
        return out

    def add(self, kind, xz, h, y=None, signal=None, group=None):
        n = len(xz)
        if not n:
            return
        self.rows.append({"type": np.full(n, kind, object), "xz": np.asarray(xz, float).reshape(-1, 2),
                          "heading": np.broadcast_to(np.asarray(h, float), n) % 360,
                          "y": np.full(n, np.nan) if y is None else np.broadcast_to(np.asarray(y, float), n),
                          "signal": np.full(n, None, object) if signal is None else np.asarray(signal, object),
                          "group": np.full(n, np.nan) if group is None else np.asarray(group, float)})
        if kind != "boat":
            self.shapes.append(self.shape(kind, xz, h))

    def choose(self, kind, req, xz, h, **test):
        """For candidates listed by request (best first) the first free one: (request ids, rows)."""
        k = np.flatnonzero(self.free(kind, xz, h, **test))
        r, first = np.unique(req[k], return_index=True)
        k = k[first]
        own = fu.keep_apart(self.shape(kind, xz[k], h[k]), gap=0.35)
        return r[own], k[own]

    def beside(self, e, side, s, w=None):
        """Offsets from the centreline for a post beside a street, best first."""
        w = self.net.pavement(e, side, s) if w is None else w
        half = self.net.half[e]
        if w >= 1.95:
            o = [KERB_POST, w / 2 + WALK_GAP + 0.02]
        elif w > 0:
            o = [w / 2 + WALK_GAP + 0.02, w + 0.2]
        else:
            o = [VERGE_POST, 0.45, 0.9, 1.3, 1.8]
        return [half + v for v in o]

    def roadside(self, kind, wants, turn, **test):
        """Posts beside streets. wants: (edge, side, [s, ...]) in order of preference.

        turn(direction a->b, side) gives the heading. Returns (request ids, positions, headings, s).
        """
        R, E, S, O, D = [], [], [], [], []
        for q, (e, side, ss) in enumerate(wants):
            for s in ss:
                if not 0 <= s <= self.net.length[e]:
                    continue
                for o in self.beside(e, side, s):
                    R.append(q), E.append(e), S.append(s), O.append(o * side), D.append(side)
        if not R:
            return np.zeros(0, int), np.zeros((0, 2)), np.zeros(0), np.zeros(0)
        R, E, S, O, D = map(np.array, (R, E, S, O, D))
        xz, d = self.net.at(E, S, O)
        h = turn(d, D)
        r, k = self.choose(kind, R, xz, h, **test)
        return r, xz[k], h[k], S[k]

    def nudge(self, kind, xz, h, limit=3.0, **test):
        """Mapped points: the position itself or the nearest free one around it: (row ids, positions)."""
        xz = np.asarray(xz, float).reshape(-1, 2)
        ring = [(0.0, 0.0)] + [(r * np.sin(a), r * np.cos(a)) for r in np.arange(0.25, limit + 0.01, 0.25)
                               for a in np.arange(16) * np.pi / 8]
        ring = np.array(ring)
        c = (xz[:, None] + ring[None]).reshape(-1, 2)
        req = np.repeat(np.arange(len(xz)), len(ring))
        hh = np.repeat(np.broadcast_to(np.asarray(h, float), len(xz)), len(ring))
        r, k = self.choose(kind, req, c, hh, **test)
        return r, c[k]


def facing(d, side):
    """Heading of a prop that looks at the street it stands beside."""
    return fu.heading(np.column_stack([d[:, 1], -d[:, 0]]) * side[:, None])


def along(net, e, d):
    """Direction names: side on the driver's right and the sign of travel for direction d."""
    return (1, 1) if d == 0 else (-1, -1)


# ---------------------------------------------------------------- signs and signals

def signs(ctx, net, pl, gr, stats):
    c = gr["controls"]
    marked = [i for i, f in enumerate(gr["crossings"]["flags"]) if "marked" in f]
    zebra = {}
    for i in marked:
        zebra.setdefault(int(gr["crossings"]["edge"][i]), []).append(float(gr["crossings"]["s"][i]))

    def approach(e, d, start, reach):
        """Arc lengths from the junction backwards, clear of zebras."""
        L = net.length[e]
        t = np.arange(start, start + reach, 0.75)                  # distance back from the head node
        s = L - t if d == 0 else t
        s = s[(s >= 0.2) & (s <= L - 0.2)]
        for z in zebra.get(int(e), ()):
            s = s[np.abs(s - z) > ZEBRA + 0.3]
        return list(s)

    # signal heads: junctions
    if gr["signals"] is not None:
        a, sg = gr["signal_approaches"], gr["signals"]
        wants, ref = [], []
        for i in range(len(a["edge"])):
            e, d = int(a["edge"][i]), int(a["dir"][i])
            clear = net.clear1[e] if d == 0 else net.clear0[e]
            if clear >= net.length[e] - 1:
                clear = 0.0
            z = [v for v in zebra.get(e, ()) if (net.length[e] - v if d == 0 else v) < clear + 12]
            start = max([clear + 0.6] + [(net.length[e] - v if d == 0 else v) + ZEBRA + 0.5 for v in z])
            ss = approach(e, d, start, 14.0) + approach(e, d, clear + 0.3, 6.0)
            wants.append((e, along(net, e, d)[0], ss))
            ref.append((a["signal"][i], int(a["group"][i])))
        side = lambda v, s: fu.heading(-v * s[:, None])            # noqa: E731  faces oncoming drivers of its side
        r, xz, h, _ = pl.roadside("signal", wants, side)
        # what found no place on its kerb stands at the nearest corner
        miss = sorted(set(range(len(wants))) - set(r.tolist()))
        pl.add("signal", xz, h, signal=[ref[q][0] for q in r], group=[ref[q][1] for q in r])
        if miss:
            e = np.array([wants[q][0] for q in miss])
            sd = np.array([wants[q][1] for q in miss])
            s = np.array([wants[q][2][0] if wants[q][2] else net.length[wants[q][0]] / 2 for q in miss])
            p, d = net.at(e, s, sd * (net.half[e] + VERGE_POST))
            hh = fu.heading(-d * sd[:, None])
            k, q = pl.nudge("signal", p, hh, limit=10.0)
            pl.add("signal", q, hh[k], signal=[ref[miss[i]][0] for i in k], group=[ref[miss[i]][1] for i in k])
            stats["signal heads at a corner"] = len(k)
            stats["signal heads without place"] = [ref[miss[i]][0] for i in sorted(set(range(len(miss))) - set(k.tolist()))]
        # crossings with a signal of their own
        row = {k: i for i, k in enumerate(gr["crossings"]["key"])}
        wants, ref, ped, pref = [], [], [], []
        for i in np.flatnonzero(sg["kind"] == "crossing"):
            q = row[sg["crossing"][i]]
            e, s = int(gr["crossings"]["edge"][q]), float(gr["crossings"]["s"][q])
            for d in (0, 1)[:1 if net.oneway[e] else 2]:
                sd = 1 if d == 0 else -1
                wants.append((e, sd, [s - sd * v for v in np.arange(ZEBRA + 1.6, 12, 0.5)]))
                ref.append(sg["key"][i])
            for sd in (1, -1):
                # not on the side of the approaching driver's own post
                ped.append((e, sd, [s + sd * v for v in np.arange(ZEBRA + 0.3, 5, 0.3)] + [s - sd * v for v in np.arange(ZEBRA + 0.9, 5, 0.3)]))
                pref.append(sg["key"][i])

        def heads(kind, wants, ref, turn, group):
            r, xz, h, _ = pl.roadside(kind, wants, turn, road=0.2)
            pl.add(kind, xz, h, signal=[ref[q] for q in r], group=np.full(len(r), group))
            miss = sorted(set(range(len(wants))) - set(r.tolist()))
            done = 0
            for step in range(3):                                    # a refuge is narrow: closer to the path
                if step and kind == "signalPed":                   # the far side of a dual carriageway serves both halves
                    got = {r for v in pl.rows if v["type"][0] == kind for r in v["signal"]}
                    miss = [q for q in miss if ref[q] not in got]
                if not miss:
                    break
                e, sd = np.array([wants[q][0] for q in miss]), np.array([wants[q][1] for q in miss])
                s = np.array([np.clip(wants[q][2][0], 0, net.length[wants[q][0]]) for q in miss])
                p, d = net.at(e, s, sd * (net.half[e] + (VERGE_POST if step == 0 else 0.4)))
                hh = turn(d, sd)
                k, q = pl.nudge(kind, p, hh, limit=(1.5 if kind == "signalPed" else 4.0, 6.0, 14.0)[step], road=0.12, doors=False, others=0.2, decks=False)
                pl.add(kind, q, hh[k], signal=[ref[miss[i]] for i in k], group=np.full(len(k), group))
                done += len(k)
                miss = [v for i, v in enumerate(miss) if i not in set(k.tolist())]
            placed = {r for v in pl.rows if v["type"][0] == kind for r, g in zip(v["signal"], v["group"]) if g == group}
            check(kind == "signalPed" or not miss, f"signal heads without place: {[ref[q] for q in miss]}")
            check(not set(ref) - placed, f"signals without any {kind}: {sorted(set(ref) - placed)}")
            stats[f"crossing signals: {kind} heads"] = f"{len(r) + done} of {len(wants)}"
        heads("signal", wants, ref, side, 0)
        heads("signalPed", ped, pref, facing, 2)

    # stop and give-way signs, beside the approach and clear of every other street
    for kind, name in (("stop", "signStop"), ("giveWay", "signGiveWay")):
        k = np.flatnonzero(c["kind"] == kind)
        wants = []
        for i in k:
            e, d, s = int(c["edge"][i]), int(c["dir"][i]), float(c["s"][i])
            clear = net.clear1[e] if d == 0 else net.clear0[e]
            back = net.length[e] - s if d == 0 else s
            ss = approach(e, d, max(clear if clear < net.length[e] - 1 else 0, min(back, 40.0)) + 0.1, 25.0)
            if back < 40:
                ss += approach(e, d, 0.5, back)[::-1]
            wants.append((e, 1 if d == 0 else -1, ss))
        r, xz, h, _ = pl.roadside(name, wants, lambda v, s: fu.heading(-v * s[:, None]))
        pl.add(name, xz, h)
        miss = sorted(set(range(len(wants))) - set(r.tolist()))
        if miss:
            e = np.array([wants[q][0] for q in miss])
            sd = np.array([wants[q][1] for q in miss])
            s = np.clip([float(c["s"][k[q]]) for q in miss], 0.2, net.length[e] - 0.2)
            p, d = net.at(e, s, sd * (net.half[e] + VERGE_POST + 0.2))
            hh = fu.heading(-d * sd[:, None])
            j, q = pl.nudge(name, p, hh, limit=5.0, road=0.15, doors=False)
            # still on the right-hand side of its own street
            ee, ss2 = e[j], shapely.line_locate_point(net.geom[e[j]], fu.pts(q))
            p, d = net.frame(ee, ss2)
            o = np.einsum("ij,ij->i", q - p, np.column_stack([-d[:, 1], d[:, 0]])) * sd[j]
            ok = (o > net.half[ee]) & (o < net.half[ee] + 4.5)
            pl.add(name, q[ok], hh[j][ok])
            stats[f"{name}: moved beside the approach"] = int(ok.sum())
            stats[f"{name}: no place"] = len(miss) - int(ok.sum())

    # crossing signs: before marked crossings that no signal governs, for every arriving direction
    wants = []
    where, _ = net.at(gr["crossings"]["edge"], gr["crossings"]["s"], np.zeros(len(gr["crossings"]["s"])))
    lit = np.concatenate([r["xz"] for r in pl.rows if r["type"][0] == "signal"] or [np.zeros((0, 2))])
    lit = fu.Field(fu.pts(lit), cut=False).near(fu.pts(where), 14.0)
    for i in marked:
        if lit[i]:
            continue
        e, s = int(gr["crossings"]["edge"][i]), float(gr["crossings"]["s"][i])
        if net.raised[e] or net.cls[e] in ("driveway", "alley"):
            continue
        for sd in (1, -1):
            if sd == -1 and net.oneway[e]:
                continue
            wants.append((e, sd, [s - sd * v for v in np.arange(ZEBRA + 0.4, ZEBRA + 7, 0.5)]))
    r, xz, h, _ = pl.roadside("signCrossing", wants, lambda v, s: fu.heading(-v * s[:, None]))
    pl.add("signCrossing", xz, h)
    stats["crossing signs"] = f"{len(r)} of {len(wants)} approaches"


def bus_stops(ctx, net, pl, gr, stats):
    b = gr["bus_stops"]
    n = len(b["edge"])
    side = np.array([-1 if "left" in f else 1 for f in b["flags"]])
    wants = [(int(b["edge"][i]), int(side[i]), [b["s"][i] + v for v in (0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 8, -8)])
             for i in range(n)]
    r, xz, h, sp = pl.roadside("busStopPole", wants, facing)
    pl.add("busStopPole", xz, h)
    at = np.array([float(v) for v in b["s"]])
    at[r] = sp
    miss = np.setdiff1d(np.arange(n), r)
    if len(miss):
        e = np.asarray(b["edge"])[miss]
        p, d = net.at(e, at[miss], side[miss] * (net.half[e] + VERGE_POST))
        hh = facing(d, side[miss])
        k, q = pl.nudge("busStopPole", p, hh, limit=4.0, road=0.15, others=0.2, doors=False)
        pl.add("busStopPole", q, hh[k])
        r = np.concatenate([r, miss[k]])
    # shelters stand behind the walking line, open to the street
    R, E, S, O, D = [], [], [], [], []
    has = [i for i in range(n) if "shelter" in b["flags"][i]]
    bench_only = [i for i in range(n) if "shelter" not in b["flags"][i]]
    depth = 2 * classes.entry("propType", "busShelter")["hz"]

    def behind(rows, half_deep, ds, extra):
        out = [[], [], [], [], []]
        for i in rows:
            e, sd = int(b["edge"][i]), int(side[i])
            for v in ds:
                s = at[i] + v
                if not 1 <= s <= net.length[e] - 1:
                    continue
                w = net.pavement(e, sd, s)
                base = net.half[e] + (w / 2 + WALK_GAP + 0.03 if w else 0.7) + half_deep
                for x in extra:
                    for q, val in enumerate((i, e, s, (base + x) * sd, sd)):
                        out[q].append(val)
        return [np.array(v) for v in out]
    R, E, S, O, D = behind(has, depth / 2, (-3, 3, -4.5, 4.5, -6, 6, -8, 8, -11, 11, 0), (0, 0.3, 0.7, 1.2))
    xz, d = net.at(E, S, O)
    h = facing(d, D)
    q, k = pl.choose("busShelter", R, xz, h, road=0.5)
    pl.add("busShelter", xz[k], h[k])
    stats["bus stops"] = {"poles": len(r), "of": n, "shelters": len(q), "mapped with shelter": len(has)}
    # a bin at the end of every shelter, a bench at half of the other stops
    f, rt = fu.forward(h[k]), fu.right(h[k])
    cand = np.concatenate([xz[k] + rt * 2.5, xz[k] - rt * 2.5, xz[k] + rt * 2.5 - f * 0.4, xz[k] - rt * 2.5 - f * 0.4])
    req = np.tile(np.arange(len(k)), 4)
    order = np.argsort(req, kind="stable")
    req, cand, hh = req[order], cand[order], np.tile(h[k], 4)[order]
    _, j = pl.choose("bin", req, cand, hh, others=0.1)
    pl.add("bin", cand[j], hh[j])
    some = [i for i in bench_only if rng.hash32(int(b["edge"][i]), int(b["s"][i] * 10), 5) % 2]
    R, E, S, O, D = behind(some, 0.3, (-2, 2, -3, 3, -4.5, 4.5, -6, 6), (0, 0.3))
    if len(R):
        xz, d = net.at(E, S, O)
        h = facing(d, D)
        _, k = pl.choose("bench", R, xz, h)
        pl.add("bench", xz[k], h[k])


# ---------------------------------------------------------------- lamps

def lamps(ctx, net, pl, stats, sea_dir):
    # mapped
    m = fu.raw(ctx, "base_infrastructure", ["street_lamp"])
    ok = np.array([t.get("man_made") != "mast" and "tower:type" not in t for t in m["tag"]])
    p = shapely.get_coordinates(m["geometry"][ok])
    h = toward_road(net, p)
    r, q = pl.nudge("lamp", p, h, limit=4.0, doors=False)
    pl.add("lamp", q, h[r])
    mapped = fu.Field(fu.pts(q), cut=False)
    stats["mapped lamps"] = f"{len(r)} of {int(ok.sum())}"

    big = table.load(ctx.dep("buildings") / "masses.parquet")
    near_town = fu.Field(big["geom"][np.asarray(big["area"]) >= 30], cut=False).near(net.geom, 70.0)
    paved = np.zeros(net.n, bool)
    paved[np.unique(net.sides["edge"])] = True
    main = net.is_class(MAIN)
    use = net.is_class(fu.URBAN) & (paved | net.raised | (main & near_town)) & ~net.flag("garage")
    hts = table.load(ctx.dep("grade") / "edge_heights.parquet")
    hrow = {int(e): i for i, e in enumerate(hts["edge"])}

    order = sorted(fu.strokes(net, np.flatnonzero(use)), key=lambda c: (min(RANK[net.cls[e]] for e, _ in c), -sum(net.length[e] for e, _ in c), c[0]))
    want, meta, on_deck = [], [], []
    for sid, chain in enumerate(order):
        at, side = 0.0, 1 if rng.hash32(rng.hash_string(net.key[chain[0][0]]), 3) % 2 else -1
        total = sum(net.length[e] for e, _ in chain)
        nxt = min(12.0, total / 2)
        for e, fwd in chain:
            L = net.length[e]
            while nxt < at + L:
                t = nxt - at
                s = t if fwd else L - t
                step = LAMP_STEP.get(net.cls[e], LAMP_DEFAULT)
                if net.raised[e]:
                    on_deck.append((e, s, side if fwd else -side))
                else:
                    has = {k: net.pavement(e, k, s) > 0 or any(net.pavement(e, k, s + v) > 0 for v in (-6, 6)) for k in (1, -1)}
                    first = side if fwd else -side
                    if net.cls[e] == "unclassified" or (main[e] and not paved[e]):
                        first = 1
                    if not paved[e]:
                        step = LAMP_MAIN
                    c = []
                    for k in (first, -first):
                        if has[k] or (main[e] and not any(has.values())):
                            c.append((e, k, [s + v for v in (0, 1.5, -1.5, 3, -3, 4.5, -4.5, 6, -6, 8, -8, 10, -10)]))
                    if c:
                        want.append(c)
                        meta.append((sid, nxt))
                side = -side
                nxt += step
            at += L
    # a request may be served on either side: flatten with the request number kept
    flat, owner = [], []
    for q, c in enumerate(want):
        for w in c:
            flat.append(w)
            owner.append(q)
    r, xz, h, s = pl.roadside("lamp", flat, facing, road=0.2)
    owner = np.array(owner)[r]
    _, first = np.unique(owner, return_index=True)
    r, xz, h, owner = r[first], xz[first], h[first], owner[first]
    k = ~mapped.near(fu.pts(xz), LAMP_MAPPED)
    suppressed = int((~k).sum())
    xz, h, owner = xz[k], h[k], owner[k]
    k = fu.keep_apart(fu.pts(xz), order=owner.argsort(kind="stable"), gap=LAMP_APART)
    xz, h, owner = xz[k], h[k], owner[k]
    pl.add("lamp", xz, h)
    stats["street lamps"] = {"asked for": len(want), "placed": len(xz), "suppressed by mapped lamps": suppressed}
    sid = np.array([meta[q][0] for q in owner])
    pos = np.array([meta[q][1] for q in owner])
    o = np.lexsort((pos, sid))
    gap = np.diff(pos[o])[sid[o][1:] == sid[o][:-1]]
    edges = [0, 15, 25, 35, 45, 65, 95, 1e9]
    stats["lamp spacing along a street, m"] = {f"{a:g}-{b:g}" if b < 1e9 else f"over {a:g}": int(v)
                                               for a, b, v in zip(edges, edges[1:], np.histogram(gap, edges)[0])}
    stats["lit street km"] = round(float(net.length[use].sum()) / 1000, 1)

    # on bridges, on the edge beam of the slab
    if on_deck:
        e, s, sd = (np.array(v) for v in zip(*on_deck))
        out = []
        for i in range(len(e)):
            if int(e[i]) not in hrow or net.length[e[i]] < 16:
                continue
            for k in (sd[i], -sd[i]):
                xz, d = net.at(e[i:i + 1], s[i:i + 1], np.array([k * (net.half[e[i]] + 0.3)]))
                j = hrow[int(e[i])]
                c = shapely.get_coordinates(hts["geom"][j])
                y = float(np.interp(s[i], geom.cumlen(c), np.asarray(hts["y"][j], float)))
                own = pl.deck_table["edge"] == net.key[e[i]]
                dot = fu.pts(xz)[0]
                if not shapely.contains(pl.deck[own], shapely.buffer(dot, 0.12)).any() or pl.solid.near([dot], 0.5)[0]:
                    continue
                if any(np.hypot(*(xz[0] - q[0])) < LAMP_APART for q in out) or pl.keep.near([dot], 0.1)[0]:
                    continue
                other = pl.deck[~own & (pl.deck_table["kind"].astype(str) != "pier")]
                if shapely.dwithin(other, dot, 0.35).any():
                    continue
                out.append((xz[0], float(facing(d, np.array([k]))[0]), y))
                break
        if out:
            pl.add("lamp", np.array([v[0] for v in out]), np.array([v[1] for v in out]), y=np.array([v[2] for v in out]))
        stats["lamps on bridges"] = len(out)

    # central reserve of the motorway
    mw = np.flatnonzero((net.cls == "motorway") & ~net.raised)
    p0 = shapely.get_coordinates(shapely.get_point(net.geom[mw], 0))
    p1 = shapely.get_coordinates(shapely.get_point(net.geom[mw], -1))
    east, west = mw[(p1 - p0)[:, 0] >= 0], mw[(p1 - p0)[:, 0] < 0]
    pts, hd = [], []
    if len(east) and len(west):
        wt = shapely.STRtree(net.geom[west])
        for chain in fu.strokes(net, east):
            at, nxt = 0.0, 25.0
            for e, fwd in chain:
                while nxt < at + net.length[e]:
                    s = nxt - at if fwd else net.length[e] - (nxt - at)
                    nxt += LAMP_MOTORWAY
                    a, d = net.frame(np.array([e]), np.array([s]))
                    j = wt.query_nearest(fu.pts(a)[0], max_distance=45.0, all_matches=False)
                    if not len(j):
                        continue
                    f = west[int(j[0])]
                    q = shapely.get_coordinates(shapely.line_interpolate_point(net.geom[f], shapely.line_locate_point(net.geom[f], fu.pts(a)[0])))[0]
                    v = q - a[0]
                    w = np.hypot(*v)
                    lo, hi = net.half[e], w - net.half[f]
                    if hi - lo < 0.5 or v @ np.array([d[0, 1], -d[0, 0]]) < 0.8 * w:   # the other carriageway is on the left
                        continue
                    pts.append(a[0] + v / w * (lo + hi) / 2)
                    hd.append(float(fu.heading(v)))
                at += net.length[e]
    pts, hd = np.array(pts).reshape(-1, 2), np.array(hd)
    k = pl.free("lampDouble", pts, hd, road=0.1)
    pl.add("lampDouble", pts[k], hd[k])
    stats["motorway lamps"] = f"{int(k.sum())} of {len(k)}"

    # pedestrian streets and the seafront promenade
    w = table.load(ctx.dep("roads") / "ways.parquet")
    pick = [i for i in range(len(w["key"])) if w["level"][i] == 0 and not w["tunnel"][i] and not w["covered"][i]
            and (w["cls"][i] == "pedestrian" or promenade(w["name"][i]))]
    R, P, H = [], [], []
    for i in pick:
        n = int(w["length"][i] // LAMP_WALK)
        if w["length"][i] > 14:
            n = max(n, 1)
        g = w["geom"][i]
        for j in range(n):
            s = (j + 0.5) * w["length"][i] / n
            c = shapely.get_coordinates(g)
            for ds in (0, 2, -2, 4, -4, 6, -6):
                if not 0 < s + ds < w["length"][i]:
                    continue
                p = geom.point_at(c, s + ds)
                d = geom.direction_at(c, s + ds)
                nrm = np.array([-d[1], d[0]]) * (1 if j % 2 else -1)
                for o in (1.7, -1.7, 1.1, -1.1, 2.5, -2.5):
                    R.append(len(R) and (i * 1000 + j) or (i * 1000 + j)), P.append(p + nrm * o), H.append(fu.heading(-nrm * o))
    if R:
        P, H = np.array(P), np.array(H, float)
        _, k = pl.choose("lamp", np.array(R), P, H, road=0.4)
        lampsets = np.concatenate([r["xz"] for r in pl.rows if r["type"][0] == "lamp"])
        k = k[~fu.Field(fu.pts(lampsets), cut=False).near(fu.pts(P[k]), LAMP_MAPPED)]
        k = k[fu.keep_apart(fu.pts(P[k]), gap=LAMP_APART)]
        pl.add("lamp", P[k], H[k])
        stats["lamps on pedestrian streets and the promenade"] = len(k)


def promenade(name):
    return bool(name) and "Pared" in name


def toward_road(net, xz):
    """Bearing towards the nearest carriageway centreline."""
    p = fu.pts(xz)
    if not len(p):
        return np.zeros(0)
    drive = np.flatnonzero(~net.raised)
    (_, j), _ = shapely.STRtree(net.geom[drive]).query_nearest(p, return_distance=True, all_matches=False)
    g = net.geom[drive[j]]
    foot = shapely.get_coordinates(shapely.line_interpolate_point(g, shapely.line_locate_point(g, p)))
    return fu.heading(foot - xz)


# ---------------------------------------------------------------- mapped points, squares, parks, promenade

def points(ctx, net, pl, stats, sea_dir):
    def take(cls):
        t = fu.raw(ctx, "base_infrastructure", cls)
        return shapely.get_coordinates(shapely.centroid(t["geometry"])), t

    def put(kind, xz, h, name, limit=3.0, **kw):
        r, q = pl.nudge(kind, xz, h, limit=limit, **kw)
        pl.add(kind, q, h[r])
        stats[name] = f"{len(r)} of {len(xz)}"

    xz, _ = take(["fire_hydrant"])
    put("hydrant", xz, toward_road(net, xz), "mapped hydrants")
    xz, t = take(["recycling"])
    ok = np.array([v.get("recycling_type") != "reverse_vending_machine" for v in t["tag"]])
    k = np.flatnonzero(ok)
    k = k[fu.keep_apart(fu.pts(xz[k]), gap=4.0)]              # one prop per group of containers
    put("recycling", xz[k], toward_road(net, xz[k]), "mapped recycling points", limit=4.0)
    xz, _ = take(["power_pole"])
    ln = fu.raw(ctx, "base_infrastructure", ["minor_line", "power_line"])["geometry"]
    h = toward_road(net, xz)
    idx, dist = fu.Field(ln, cut=False).nearest(fu.pts(xz), 3.0)
    for i in np.flatnonzero(idx >= 0):
        c = shapely.get_coordinates(ln[idx[i]])
        h[i] = fu.heading(geom.direction_at(c, float(shapely.line_locate_point(ln[idx[i]], shapely.Point(xz[i])))))
    put("powerPole", xz, h, "mapped power poles")
    xz, t = take(["viewpoint"])
    h, dist = sea_dir(xz)
    given = [v.get("direction") for v in t["tag"]]
    h = np.array([float(g) if g and g.replace(".", "").isdigit() else v for g, v in zip(given, h)])
    put("viewpoint", xz, h, "mapped viewpoints", limit=5.0)

    # benches look at the sea where it is close, else at the path
    def look(xz):
        h, d = sea_dir(xz)
        g = pl.walk_lines
        idx, _ = fu.Field(g, cut=False).nearest(fu.pts(xz), 25.0)
        for i in np.flatnonzero((d > 130) & (idx >= 0)):
            q = shapely.get_coordinates(shapely.line_interpolate_point(g[idx[i]], shapely.line_locate_point(g[idx[i]], shapely.Point(xz[i]))))[0]
            if np.hypot(*(q - xz[i])) > 0.2:
                h[i] = fu.heading(q - xz[i])
        return h
    xz, _ = take(["bench"])
    put("bench", xz, look(xz), "mapped benches")
    xz, _ = take(["waste_basket"])
    put("bin", xz, toward_road(net, xz), "mapped bins")

    # synthetic benches with a bin at every second one: paths in parks, pedestrian streets, the promenade
    lu = geom.load_raw(ctx.raw("base_land_use"), ("class",), 0,
                       classes=["park", "plaza", "pedestrian", "village_green", "garden"])
    poly = (shapely.get_dimensions(lu["geometry"]) == 2) & ((lu["class"] != "garden") | (shapely.area(lu["geometry"]) > 3000))
    green = fu.Field(lu["geometry"][poly])
    w = table.load(ctx.dep("roads") / "ways.parquet")
    R, P, H, isprom = [], [], [], []
    q = 0
    for i in np.argsort(w["key"].astype(str), kind="stable"):
        if w["level"][i] != 0 or w["tunnel"][i] or w["cls"][i] not in ("footway", "path", "pedestrian") or w["length"][i] < 12:
            continue
        prom = promenade(w["name"][i])
        step = 34.0 if prom else 48.0
        c = shapely.get_coordinates(w["geom"][i])
        cum = geom.cumlen(c)
        for s in np.arange(step * (0.2 + 0.5 * rng.hash32(rng.hash_string(w["key"][i]), 9) / 2**32), cum[-1] - 3, step):
            p, d = geom.point_at(c, s, cum), geom.direction_at(c, s, cum)
            nrm = np.array([-d[1], d[0]])
            q += 1
            for o in (1.35, -1.35, 1.8, -1.8, 2.6, -2.6):
                R.append(q), P.append(p + nrm * o), H.append(fu.heading(-nrm * o)), isprom.append(prom or w["cls"][i] == "pedestrian")
    R, P, H, isprom = np.array(R), np.array(P), np.array(H, float), np.array(isprom)
    k = isprom | green.near(fu.pts(P))
    R, P, H, isprom = R[k], P[k], H[k], isprom[k]
    sh, sd = sea_dir(P)
    H = np.where(sd < 90, sh, H)
    _, k = pl.choose("bench", R, P, H, road=0.6)
    old = np.concatenate([r["xz"] for r in pl.rows if r["type"][0] == "bench"])
    k = k[~fu.Field(fu.pts(old), cut=False).near(fu.pts(P[k]), 12.0)]
    k = k[fu.keep_apart(fu.pts(P[k]), gap=12.0)]
    pl.add("bench", P[k], H[k])
    stats["benches along paths, pedestrian streets and the promenade"] = len(k)
    # squares: around the edge, looking inwards
    R, SP, SH = [], [], []
    sq = np.flatnonzero(np.isin(lu["class"].astype(str), ("plaza", "pedestrian")) & (shapely.area(lu["geometry"]) > 250))
    for i in sq:
        inner = shapely.buffer(lu["geometry"][i], -2.0)
        for g in shapely.get_parts(inner):
            if g.is_empty or g.area < 60:
                continue
            for s in np.arange(6.0, g.exterior.length, 14.0):
                p = shapely.get_coordinates(g.exterior.interpolate(s))[0]
                a = shapely.get_coordinates(g.exterior.interpolate(max(0, s - 0.5)))[0]
                b = shapely.get_coordinates(g.exterior.interpolate(min(g.exterior.length, s + 0.5)))[0]
                v = b - a
                nrm = np.array([v[1], -v[0]])
                if not g.contains(shapely.Point(p + nrm / max(np.hypot(*nrm), 1e-9))):
                    nrm = -nrm
                R.append(len(R)), SP.append(p), SH.append(float(fu.heading(nrm)))
    if R:
        SP, SH = np.array(SP), np.array(SH)
        sh, sd = sea_dir(SP)
        SH = np.where(sd < 60, sh, SH)
        _, j = pl.choose("bench", np.array(R), SP, SH, road=0.6)
        j = j[fu.keep_apart(fu.pts(SP[j]), gap=8.0)]
        pl.add("bench", SP[j], SH[j])
        stats["benches on squares"] = len(j)
    # bins
    allb = np.concatenate([r["xz"] for r in pl.rows if r["type"][0] == "bench"])
    allh = np.concatenate([r["heading"] for r in pl.rows if r["type"][0] == "bench"])
    pick = np.flatnonzero(fu.dice(allb, 17) < 0.5)
    rt = fu.right(allh[pick])
    c = np.stack([allb[pick] + rt * 1.6, allb[pick] - rt * 1.6], 1).reshape(-1, 2)
    hh = np.repeat(allh[pick], 2)
    _, k = pl.choose("bin", np.repeat(np.arange(len(pick)), 2), c, hh, road=0.5)
    old = np.concatenate([r["xz"] for r in pl.rows if r["type"][0] == "bin"])
    k = k[~fu.Field(fu.pts(old), cut=False).near(fu.pts(c[k]), 20.0)]
    k = k[fu.keep_apart(fu.pts(c[k]), gap=20.0)]
    pl.add("bin", c[k], hh[k])
    stats["bins beside benches"] = len(k)


def bollards(ctx, net, pl, stats):
    """A row across every pedestrian street where it opens onto a street; two posts at mapped bollards."""
    w = table.load(ctx.dep("roads") / "ways.parquet")
    drive = np.flatnonzero(~net.raised & ~net.flag("circuit"))
    tree = shapely.STRtree(net.geom[drive])
    P, H, mouths = [], [], 0
    for i in np.flatnonzero((w["cls"] == "pedestrian") & (w["level"] == 0)):
        c = shapely.get_coordinates(w["geom"][i])
        for line in (c, c[::-1]):
            end = shapely.Point(line[0])
            j = tree.query(end, "dwithin", distance=0.6)
            if not len(j) or w["length"][i] < 8:
                continue
            e = int(drive[j].min())
            cum = geom.cumlen(line)
            # the first point clear of the carriageway and the pavement
            t = np.arange(1.0, min(12.0, cum[-1] - 1), 0.25)
            q = geom.point_at(line, t, cum)
            free = ~(pl.drive.near(fu.pts(q), 0.5) | pl.pave.near(fu.pts(q), 0.2))
            if not free.any():
                continue
            s = float(t[np.argmax(free)])
            p, d = geom.point_at(line, s, cum), geom.direction_at(line, s, cum)
            nrm = np.array([-d[1], d[0]])
            mouths += 1
            for o in (0.75, 2.25, 3.75):
                for sg in (1, -1):
                    P.append(p + nrm * o * sg), H.append(float(fu.heading(-d)))
    m = fu.raw(ctx, "base_infrastructure", ["bollard", "block"])
    mp = shapely.get_coordinates(shapely.centroid(m["geometry"]))
    g = pl.walk_lines
    idx, dist = fu.Field(g, cut=False).nearest(fu.pts(mp), 2.0)
    for i in range(len(mp)):
        if idx[i] < 0:
            P.append(mp[i]), H.append(0.0)
            continue
        c = shapely.get_coordinates(g[idx[i]])
        d = geom.direction_at(c, float(shapely.line_locate_point(g[idx[i]], shapely.Point(mp[i]))))
        for sg in (0.75, -0.75):
            P.append(mp[i] + np.array([-d[1], d[0]]) * sg), H.append(float(fu.heading(d)))
    P, H = np.array(P), np.array(H)
    k = np.flatnonzero(pl.free("bollard", P, H, road=0.3))
    k = k[fu.keep_apart(fu.pts(P[k]), gap=1.1)]
    pl.add("bollard", P[k], H[k])
    stats["bollards"] = {"placed": len(k), "mouths of pedestrian streets": mouths, "mapped": len(mp)}


# ---------------------------------------------------------------- boats

def boats(ctx, pl, coast, sea, height, stats):
    t = pl.deck_table
    pier = np.flatnonzero((t["kind"].astype(str) == "pier") & (shapely.length(t["geom"]) >= 28))
    P, H = [], []
    for i in pier:
        c = shapely.get_coordinates(t["geom"][i])
        cum = geom.cumlen(c)
        for s in np.arange(BERTH, cum[-1] - BERTH / 2, BERTH):
            p, d = geom.point_at(c, s, cum), geom.direction_at(c, s, cum)
            nrm = np.array([-d[1], d[0]])
            for sg in (1, -1):
                P.append(p + nrm * sg * (t["width"][i] / 2 + 0.7 + BOAT[0] / 2))
                H.append(float(fu.heading(-nrm * sg)))
    P, H = np.array(P).reshape(-1, 2), np.array(H)
    P_key = fu.dice(P, 51)
    H = np.where(fu.dice(P, 52) < 0.35, (H + 180) % 360, H)
    box = fu.rects(P, H, *BOAT)
    land = np.asarray(coast)
    ok = (P_key < 0.8) & ~pl.piers.near(box, 0.35)
    ok &= in_sea(pl, box)
    ok &= afloat(height, box)
    k = np.flatnonzero(ok)
    k = k[fu.keep_apart(box[k], gap=0.5)]
    n_marina = len(k)
    pl.add("boat", P[k], H[k], y=0.0)
    berths = box[k]
    # swinging moorings in the bay, all bows into the same north-westerly
    x, z, r = BAY
    gx, gz = np.meshgrid(np.arange(x - r, x + r, BAY_STEP), np.arange(z - r, z + r, BAY_STEP))
    q = np.column_stack([gx.ravel(), gz.ravel()])
    q = q + (np.column_stack([fu.dice(q, 61), fu.dice(q, 62)]) - 0.5) * BAY_STEP * 0.7
    k = (np.hypot(q[:, 0] - x, q[:, 1] - z) < r) & (fu.dice(q, 63) < 0.4)
    i, j = np.round((q[:, 0] - world.X_MIN) / world.STEP).astype(int), np.round((q[:, 1] - world.Z_MIN) / world.STEP).astype(int)
    k &= sea[j, i] & (land[j, i] > BAY_SHORE)
    q = q[k]
    h = 315 + (fu.dice(q, 64) - 0.5) * 24
    box = fu.rects(q, h, *BOAT)
    ok = in_sea(pl, box) & afloat(height, box) & ~pl.piers.near(box, 12.0) & ~fu.Field(berths, cut=False).near(box, 10.0)
    pl.add("boat", q[ok], h[ok], y=0.0)
    stats["boats"] = {"marina": n_marina, "bay": int(ok.sum())}


def afloat(height, box):
    """Whether the graded sea bed lies under water at the middle and at the corners."""
    c = np.concatenate([shapely.get_coordinates(box).reshape(-1, 5, 2)[:, :4], shapely.get_coordinates(shapely.centroid(box))[:, None]], axis=1)
    return (raster.height_at(height, c[..., 0], c[..., 1]) < -0.25).all(axis=1)


def in_sea(pl, box):
    """Whether whole shapes lie in the sea polygon."""
    i, j = pl.sea.tree.query(box, "intersects")
    part = np.zeros(len(box))
    np.add.at(part, i, shapely.area(shapely.intersection(box[i], pl.sea.g[j])))
    return part > shapely.area(box) * 0.999


def run(ctx):
    net = fu.Net(ctx)
    gr = fu.graph(ctx, net)
    stats = {"records of the road graph from": gr["from"]}
    with ctx.timer("obstacles"):
        pl = Placer(ctx, net)
        pl.pave = fu.Field(fu.carriageway(ctx)[1])
    stats["walking lines from"] = "graph_paths" if pl.final_walks else "roads and streets"
    coast, sea = np.load(ctx.dep("terrain_base") / "coast_dist.npy"), np.load(ctx.dep("terrain_base") / "sea.npy")
    jj, ii = ndi.distance_transform_edt(~sea, return_distances=False, return_indices=True)

    def sea_dir(xz):
        """(bearing to the nearest open water, distance)."""
        i = np.clip(np.round((xz[:, 0] - world.X_MIN) / world.STEP).astype(int), 0, world.GRID_W - 1)
        j = np.clip(np.round((xz[:, 1] - world.Z_MIN) / world.STEP).astype(int), 0, world.GRID_H - 1)
        v = np.column_stack([world.X_MIN + world.STEP * ii[j, i], world.Z_MIN + world.STEP * jj[j, i]]) - xz
        return fu.heading(v), np.hypot(*v.T)

    for label, f, args in (("signs and signals", signs, (gr, stats)), ("bus stops", bus_stops, (gr, stats)),
                           ("lamps", lamps, (stats, sea_dir)), ("bollards", bollards, (stats,)),
                           ("points", points, (stats, sea_dir))):
        with ctx.timer(label):
            f(ctx, net, pl, *args)
    with ctx.timer("boats"):
        boats(ctx, pl, coast, sea, np.load(ctx.dep("grade") / "height.npy"), stats)

    t = {k: np.concatenate([r[k] for r in pl.rows]) for k in pl.rows[0]}
    records.write(ctx, "props", {"type": t["type"], "x": t["xz"][:, 0], "z": t["xz"][:, 1], "heading": t["heading"],
                                 "y": t["y"], "signal": t["signal"], "group": t["group"]})
    ground = t["type"] != "boat"
    shapes = np.concatenate(pl.shapes)
    table.save(ctx.out / "footprints.parquet", {"type": t["type"][ground], "geom": shapes,
                                                "deck": np.isfinite(t["y"][ground])})

    low = ~np.isfinite(t["y"])
    tell = lambda m, xz: [(str(a), *np.round(b, 1).tolist()) for a, b in zip(t["type"][low][m][:5], xz[m][:5])]   # noqa: E731
    sh, xz = np.concatenate(pl.shapes)[low[ground]], t["xz"][low]
    for name, field in (("on a carriageway", pl.drive), ("in a building", pl.solid), ("in the sea", pl.sea)):
        bad = np.flatnonzero(field.near(sh))
        check(not len(bad), f"{len(bad)} props {name}: {tell(bad, xz)}")
    post = np.array([classes.entry("propType", v)["shape"] != "box" for v in t["type"][low]])
    bad = np.flatnonzero(pl.walk.near(np.where(post, fu.pts(xz), sh), WALK_GAP - 0.02))
    check(not len(bad), f"{len(bad)} props on a walking line: {tell(bad, xz)}")
    names, n = np.unique(t["type"].astype(str), return_counts=True)
    stats["props"] = dict(zip(names.tolist(), n.tolist()))
    qx, qz = np.floor(t["xz"][:, 0] / 250).astype(int), np.floor(t["xz"][:, 1] / 250).astype(int)
    stats["most in one 250 m quadrant"] = {k: int(np.unique(np.column_stack([qx, qz])[t["type"] == k], axis=0, return_counts=True)[1].max())
                                           for k in names.tolist()}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False), encoding="utf-8")
    ctx.log(json.dumps(stats, ensure_ascii=False))

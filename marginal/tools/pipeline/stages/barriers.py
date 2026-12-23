"""Walls, fences, hedges, guard rails and garden walls as polylines with a height. Outputs: barriers.md."""
import json

import numpy as np
import shapely

from common import classes, geom, records, table
from common.stage import check
from stages import _furniture as fu

NAME = "barriers"
DEPS = ["fetch", "terrain_base", "roads", "streets", "grade", "buildings", "parking", "props"]
OPTIONAL = ["graph_roads", "graph_paths", "places"]
OVERRIDES = []

KIND = {"wall": "wall", "city_wall": "wall", "retaining_wall": "retainingWall", "fence": "fence", "hedge": "hedge",
        "guard_rail": "guardRail", "handrail": "fence"}
SNAP = 2.6                # m: a mapped line this far inside the pavement moves to its back edge
GATE_CAR, GATE_FOOT, PATH_GAP = 3.6, 1.4, 1.1      # gap widths; half gap at a path that crosses
SHORT = 0.8               # m: shorter leftovers are dropped
# garden walls by hash of the mass: share, type, lowest and highest
GARDEN = ((0.74, "gardenWall", 1.2, 1.8), (0.88, "hedge", 1.2, 1.8), (1.01, "fence", 1.2, 1.6))


def number(v):
    try:
        return float(str(v).replace(",", ".").split()[0].rstrip("m"))
    except (TypeError, ValueError, IndexError):
        return None


def mapped(ctx):
    """Lines, types and heights of the mapped barriers; outlines of mapped areas."""
    t = fu.raw(ctx, "base_infrastructure", list(KIND), ("height",))
    lines, kind, high = [], [], []
    for g, c, tag, h in zip(t["geometry"], t["class"], t["tag"], t["height"]):
        if "indoor" in tag or tag.get("room"):
            continue
        v = h or number(tag.get("height"))
        if v is None:
            v = {"noise_barrier": 3.5, "dry_stone": 1.2, "gabion": 1.5}.get(tag.get("wall")) or classes.entry("barrierType", KIND[c])["height"]
            if tag.get("amenity") == "prison":
                v = 5.0
            if c == "city_wall":
                v = 5.0
        for p in shapely.get_parts(shapely.force_2d(g)):
            if p.geom_type == "Polygon":
                if c == "hedge":                       # an area of hedge: its long middle line
                    b = shapely.get_coordinates(shapely.oriented_envelope(p))[:4]
                    m = (b + np.roll(b, -1, axis=0)) / 2
                    k = 0 if np.hypot(*(m[2] - m[0])) > np.hypot(*(m[3] - m[1])) else 1
                    p = shapely.LineString([m[k], m[k + 2]])
                else:
                    p = shapely.LineString(p.exterior.coords)
            if p.geom_type in ("LineString", "LinearRing") and p.length > 0.5:
                lines.append(shapely.LineString(p.coords)), kind.append(KIND[c]), high.append(min(max(v, 0.4), 12.0))
    return np.array(lines, dtype=object), np.array(kind), np.array(high)


def run(ctx):
    net = fu.Net(ctx)
    with ctx.timer("obstacles"):
        drive, pave = fu.carriageway(ctx)
        F_drive = fu.Field(drive)
        band = shapely.buffer(shapely.unary_union(np.concatenate([drive, pave])), 0.2, quad_segs=2, join_style="mitre")
        F_band = fu.Field([band])
        F_edge = fu.Field(shapely.boundary(geom.polygons([band])))
        b = fu.footprints(ctx)
        F_solid = fu.Field(shapely.buffer(b["geom"][b["solid"]], -0.25))
        F_wall = fu.Field(b["geom"][b["solid"]])
        slots = table.load(ctx.dep("parking") / "slots.parquet")
        F_slot = fu.Field(slots["geom"], cut=False)
        pr = table.load(ctx.dep("props") / "footprints.parquet")
        F_prop = fu.Field(pr["geom"][~np.asarray(pr["deck"], bool)], cut=False)
        lines, wkind, final = fu.walks(ctx, net)
        F_walk = fu.Field(lines)
        F_rail = fu.Field(table.load(ctx.dep("roads") / "rail.parquet")["geom"])
        F_sea = fu.Field(fu.sea_area(ctx))
        F_keep = fu.Field(fu.anchors(ctx))
        deck, dt = fu.deck_areas(ctx)
        F_deck = fu.Field(deck[dt["kind"].astype(str) != "pier"])
        gate = fu.raw(ctx, "base_infrastructure", ["gate", "lift_gate", "bump_gate", "sally_port", "entrance", "toll_booth"])
        gp = shapely.centroid(gate["geometry"])
        by_car = fu.Field(net.geom).near(gp, 2.5)
        gates = shapely.buffer(gp, np.where(by_car, GATE_CAR, GATE_FOOT) / 2)

    with ctx.timer("mapped lines"):
        line, kind, high = mapped(ctx)
        ctx.log(f"{len(line)} mapped lines, {shapely.length(line).sum() / 1000:.1f} km")
        before = float(shapely.length(line).sum())
        # vertices at most 1.5 m apart; those on the pavement move to its back edge
        dense = shapely.segmentize(line, 1.5)
        c, own = shapely.get_coordinates(dense, return_index=True)
        p = shapely.points(c)
        inside = F_band.near(p)
        k = np.flatnonzero(inside)
        j, dist = F_edge.nearest(p[k], SNAP)
        ok = j >= 0
        moved = shapely.get_coordinates(shapely.get_point(shapely.shortest_line(p[k[ok]], F_edge.g[j[ok]]), 1))
        c = c.copy()
        c[k[ok]] = moved
        lost = np.zeros(len(c), bool)
        lost[k[~ok]] = True
        dense = shapely.linestrings(c, indices=own)
        # what is still in the way is cut out, segment by segment
        a = np.flatnonzero((own[1:] == own[:-1]))
        seg = shapely.linestrings(np.stack([c[a], c[a + 1]], axis=1))
        half = np.array([classes.entry("barrierType", v)["thickness"] / 2 for v in kind])[own[a]]
        bad = lost[a] | lost[a + 1] | F_drive.near(seg, 0.05 + np.minimum(half, 0.15)) | F_solid.near(seg)
        bad |= F_slot.near(seg, half) | F_prop.near(seg, half) | F_rail.near(seg, 1.9) | F_keep.near(seg, half) | F_deck.near(seg, 0.2)
        # a path that crosses the line needs a gap; one that runs along it does not
        i, w = F_walk.tree.query(seg, "intersects")
        x = shapely.intersection(seg[i], F_walk.g[w])
        cross = fu.Field(shapely.buffer(x[~shapely.is_empty(x)], PATH_GAP), cut=False)
        holes = np.concatenate([cross.g, gates])
        F_hole = fu.Field(holes, cut=False)
        keep = ~bad & (shapely.length(seg) > 1e-6)
        out = rejoin(c, own, a, keep)
        geoms, src = out
        near = F_hole.near(geoms)
        cut, idx = [geoms[~near]], [src[~near]]
        for g, s in zip(geoms[near], src[near]):
            h = shapely.union_all(F_hole.g[np.sort(F_hole.tree.query(g, "intersects"))])
            part = shapely.get_parts(shapely.difference(g, h))
            cut.append(part), idx.append(np.full(len(part), s))
        geoms, src = np.concatenate(cut), np.concatenate(idx)
        ok = shapely.get_type_id(geoms) == 1
        geoms, src = shapely.simplify(geoms[ok], 0.08), src[ok]
        ok = (shapely.length(geoms) >= SHORT) & ~F_drive.near(geoms, 0.03) & ~F_solid.near(geoms) & ~F_slot.near(geoms)
        geoms, src = geoms[ok], src[ok]
        M = {"geom": geoms, "type": kind[src], "height": high[src]}
        ctx.log(f"mapped: {len(geoms)} pieces, {shapely.length(geoms).sum() / 1000:.1f} km kept")

    with ctx.timer("garden walls"):
        fr = table.load(ctx.dep("parking") / "frontages.parquet")
        masses = table.load(ctx.dep("buildings") / "masses.parquet")
        key = masses["key"].astype(str)[fr["mass"]]
        toss, tall, door = fu.text_dice(key, 71), fu.text_dice(key, 72), fu.text_dice(key, 73)
        ln = shapely.length(fr["geom"])
        has_drive = set(fr["mass"][np.isfinite(fr["gap0"])].tolist())
        longest = {}
        for i in np.lexsort((np.arange(len(ln)), ln)):
            longest[int(fr["mass"][i])] = int(i)
        G, T, H = [], [], []
        for i in range(len(ln)):
            m = int(fr["mass"][i])
            spans = [(0.0, float(ln[i]))]
            if np.isfinite(fr["gap0"][i]):
                spans = fu.cut_out(spans, [(float(fr["gap0"][i]), float(fr["gap1"][i]))])
                # the garden gate, beside the drive
                if ln[i] > 9:
                    s = float(fr["gap1"][i]) + 1.6 if fr["gap1"][i] + 3.5 < ln[i] else float(fr["gap0"][i]) - 1.6
                    spans = fu.cut_out(spans, [(s - 0.55, s + 0.55)])
            elif longest[m] == i and m not in has_drive and ln[i] > 5:
                s = (0.25 + 0.5 * door[i]) * ln[i]
                spans = fu.cut_out(spans, [(s - 0.55, s + 0.55)])
            _, t, lo, hi = next(g for g in GARDEN if toss[i] < g[0])
            c = shapely.get_coordinates(fr["geom"][i])
            for a, z in spans:
                if z - a < SHORT:
                    continue
                G.append(geom.substring(c, a, z)), T.append(t), H.append(round(lo + (hi - lo) * tall[i], 1))
        g = shapely.linestrings(np.vstack(G), indices=np.repeat(np.arange(len(G)), [len(v) for v in G]))
        T, H = np.array(T), np.array(H)
        hedge = T == "hedge"                             # a hedge is 0.8 m deep: further into the garden
        g[hedge] = shapely.offset_curve(g[hedge], -0.35, join_style="mitre", mitre_limit=2.0)
        g = shapely.simplify(g, 0.08)
        ok = np.isin(shapely.get_type_id(g), (1, 5)) & ~shapely.is_empty(g)
        g, back = shapely.get_parts(g[ok], return_index=True)
        T, H = T[ok][back], H[ok][back]
        half = np.array([classes.entry("barrierType", t)["thickness"] / 2 for t in T])
        # room for posts and shelters: cut round them
        block = fu.Field(np.concatenate([F_prop.g, F_slot.g, F_keep.g]), cut=False)
        F_m = fu.Field(M["geom"])
        gp2, gt, gh = [], [], []
        hit = block.near(g, half + 0.05)
        for q, t, h, r, x in zip(g, T, H, half, hit):
            parts = [q]
            if x:
                n = block.tree.query(q, "dwithin", distance=r + 0.05)
                parts = shapely.get_parts(shapely.difference(q, shapely.buffer(shapely.union_all(block.g[np.sort(n)]), r + 0.08)))
            for v in parts:
                gp2.append(v), gt.append(t), gh.append(h)
        g, T, H = np.array(gp2, dtype=object), np.array(gt), np.array(gh)
        half = np.array([classes.entry("barrierType", t)["thickness"] / 2 for t in T])
        ok = (shapely.get_type_id(g) == 1) & (shapely.length(g) >= SHORT)
        ok &= ~F_drive.near(g, 0.05) & ~F_wall.near(g, half) & ~F_sea.near(g, 0.5) & ~F_m.near(g, 0.3)
        S = {"geom": g[ok], "type": T[ok], "height": H[ok]}
        ctx.log(f"garden walls: {int(ok.sum())} pieces, {shapely.length(g[ok]).sum() / 1000:.1f} km; {int((~ok).sum())} dropped")

    t = {k: np.concatenate([M[k], S[k]]) for k in M}
    records.write(ctx, "barriers", t)
    with ctx.timer("checks"):
        for name, f in (("carriageway", F_drive), ("solid building", F_solid)):
            bad = np.flatnonzero(f.near(t["geom"]))
            where = [np.round(shapely.get_coordinates(t["geom"][i])[0], 1).tolist() for i in bad[:5]]
            check(not len(bad), f"{len(bad)} barriers cross a {name}: {where}")
        drives = np.flatnonzero(np.isin(net.cls.astype(str), ("driveway", "service", "alley", "parkingAisle")) & ~net.raised)
        i, _ = shapely.STRtree(net.geom[drives]).query(t["geom"], "intersects")
        check(not len(i), f"{len(i)} barriers across a drive")
        i, _ = F_slot.tree.query(t["geom"], "intersects")
        check(not len(i), f"{len(i)} barriers through a parking slot")
    size = shapely.length(t["geom"])
    stats = {"km": {}, "pieces": {}, "mapped km before cutting": round(before / 1000, 1),
             "mapped km kept": round(float(shapely.length(M["geom"]).sum()) / 1000, 1),
             "vertices": int(shapely.get_num_coordinates(t["geom"]).sum()),
             "pavement vertices moved back": int(len(moved)), "walking lines from": "graph_paths" if final else "roads and streets"}
    for k in sorted(set(t["type"])):
        stats["km"][k] = round(float(size[t["type"] == k].sum()) / 1000, 1)
        stats["pieces"][k] = int((t["type"] == k).sum())
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1), encoding="utf-8")
    ctx.log(json.dumps(stats))


def rejoin(c, own, a, keep):
    """Polylines from the kept segments (a, a+1) of dense lines; loops that stay whole stay closed."""
    seg = a[keep]
    if not len(seg):
        return np.empty(0, object), np.empty(0, int)
    new = np.append(True, np.diff(seg) != 1)
    start = np.flatnonzero(new)
    stop = np.append(start[1:], len(seg)) - 1
    lines = [c[seg[i]:seg[j] + 2] for i, j in zip(start, stop)]
    src = own[seg[start]]
    # a loop cut somewhere else than at its first vertex: join the last piece to the first
    by, out, idx = {}, [], []
    for q, (ln, s) in enumerate(zip(lines, src)):
        by.setdefault(int(s), []).append(ln)
    for s in sorted(by):
        v = by[s]
        if len(v) > 1 and np.allclose(v[0][0], v[-1][-1]):
            v = [np.vstack([v[-1], v[0][1:]])] + v[1:-1]
        for ln in v:
            keep_v = np.append(True, np.hypot(*np.diff(ln, axis=0).T) > 0.02)
            if keep_v.sum() >= 2:
                out.append(shapely.LineString(ln[keep_v])), idx.append(s)
    return np.array(out, dtype=object), np.array(idx)

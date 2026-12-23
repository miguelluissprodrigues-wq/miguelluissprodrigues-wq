"""Parked-car slots along kerbs, in car parks, at taxi ranks and on villa plots. Outputs: parking.md."""
import json

import numpy as np
import shapely

from common import geom, raster, records, table, world
from common.stage import check
from stages import _furniture as fu

NAME = "parking"
DEPS = ["fetch", "terrain_base", "roads", "streets", "grade", "buildings", "surfaces"]
OPTIONAL = ["graph_roads", "graph_paths", "places"]
OVERRIDES = []

KERB = (5.5, 2.0)
BAY = (5.0, 2.4)
TAXI = (5.5, 2.2)
MOTO = (2.2, 1.0)
STEEP = 0.15                      # off the street no slot stands on steeper ground
PITCH = 6.0                       # kerb slots, centre to centre
FREE_TWO_WAY, FREE_ONE_WAY = 3.5, 3.0
KERB_CLASSES = ("residential", "unclassified", "livingStreet")
WALK_UP = ("primary", "secondary", "tertiary", "unclassified", "residential", "livingStreet")
CLEAR_JUNCTION, CLEAR_CROSSING, CLEAR_STOP, CLEAR_DRIVE = 5.0, 5.0, 13.0, 2.2
# share of the eligible kerb that is lined with slots, by district type (groups of four)
LINED = {"old": 0.95, "apartments": 0.95, "village": 0.7, "suburb": 0.7, "villa": 0.4, "rural": 0.25}
# share of masses that get a driveway with a slot
PLOTS = {"villa": 0.8, "house": 0.45}
NOT_OPEN = ("underground", "multi-storey", "rooftop", "garage", "garage_boxes", "carports", "sheds")


def frontages(ctx, net, masses, drive, pave, obstacles):
    """The street frontage of every villa and detached house, as runs along the back of the pavement."""
    band = shapely.unary_union(np.concatenate([drive, pave]))
    band = shapely.buffer(band, 0.25, quad_segs=3)
    rings = shapely.get_rings(shapely.orient_polygons(geom.polygons([band])))
    ring_len = shapely.length(rings)
    rings, ring_len = rings[ring_len > 12], ring_len[ring_len > 12]
    n = np.maximum(3, np.round(ring_len / 2.0)).astype(int)
    rid = np.repeat(np.arange(len(rings)), n)
    k = np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)
    s = (k + 0.5) * (ring_len / n)[rid]
    coords = [shapely.get_coordinates(r) for r in rings]
    cums = [geom.cumlen(c) for c in coords]
    of_ring = np.split(np.arange(len(s)), np.cumsum(n)[:-1])
    P, A, B = (np.vstack([geom.point_at(c, np.clip(s[i] + v, 0, cum[-1]), cum) for c, cum, i in zip(coords, cums, of_ring)])
               for v in (0.0, -0.4, 0.4))
    d = B - A
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    out = np.column_stack([d[:, 1], -d[:, 0]])
    ctx.log(f"{len(rings)} frontage rings, {len(P)} samples")

    street = np.flatnonzero(net.is_class(WALK_UP) & ~net.raised)
    tree = shapely.STRtree(net.geom)
    pp = shapely.points(P)
    (i, j), _ = tree.query_nearest(pp, max_distance=16, return_distance=True, all_matches=False)
    edge = np.full(len(P), -1)
    edge[i] = j
    ok = np.isin(edge, street)

    own = np.flatnonzero((np.asarray(masses["area"]) >= 30) & (masses["kind"].astype(str) != "canopy"))
    mt = shapely.STRtree(masses["geom"][own])
    owner = np.full(len(P), -1)
    idx = np.flatnonzero(ok)
    inner = shapely.points(P[idx] + 6 * out[idx])
    free = ~fu.Field([band]).near(inner)
    idx, inner = idx[free], inner[free]
    (i, j), _ = mt.query_nearest(inner, max_distance=16, return_distance=True, all_matches=False)
    owner[idx[i]] = own[j]
    kind, dist = masses["kind"].astype(str), masses["district"].astype(str)
    fits = (kind == "villa") | ((kind == "house") & np.isin(dist, ("villa", "suburb", "village", "rural")))
    ok = owner >= 0
    ok[ok] &= fits[owner[ok]]
    idx = np.flatnonzero(ok)
    near = shapely.distance(pp[idx], masses["geom"][owner[idx]])
    ok[idx[near < np.where(kind[owner[idx]] == "villa", 1.5, 2.5)]] = False
    idx = np.flatnonzero(ok)
    for name, field, gap in obstacles:
        hit = field.near(pp[idx], gap)
        idx = idx[~hit]
    ok[:] = False
    ok[idx] = True

    # runs of neighbouring samples with one owner
    brk = np.ones(len(idx), bool)
    brk[1:] = (np.diff(idx) != 1) | (rid[idx][1:] != rid[idx][:-1]) | (owner[idx][1:] != owner[idx][:-1])
    first = np.flatnonzero(brk)
    last = np.append(first[1:], len(idx)) - 1
    step = (ring_len / n)[rid]
    lines, row, run_of, samples = [], [], np.full(len(P), -1), []
    for a, b in zip(first, last):
        i0, i1 = idx[a], idx[b]
        s0, s1 = s[i0] - step[i0] / 2, s[i1] + step[i1] / 2
        if s1 - s0 < 3.9:
            continue
        c, cum = coords[rid[i0]], cums[rid[i0]]
        lo, hi = np.searchsorted(cum, s0 + 0.05), np.searchsorted(cum, s1 - 0.05)
        line = np.vstack([geom.point_at(c, np.array([s0]), cum), c[lo:hi], geom.point_at(c, np.array([s1]), cum)])
        run_of[i0:i1 + 1] = len(lines)
        lines.append(line)
        row.append((owner[i0], s0, edge[(i0 + i1) // 2]))
        samples.append((i0, i1))
    return {"P": P, "out": out, "s": s, "edge": edge, "run": run_of, "samples": samples,
            "geom": shapely.linestrings(np.vstack(lines), indices=np.repeat(np.arange(len(lines)), [len(v) for v in lines])),
            "mass": np.array([r[0] for r in row]), "start": np.array([r[1] for r in row])}


def slope(height, xz, h):
    """Steepest of the grades along and across a slot, measured over 4 m and 2 m of the terrain."""
    xz = np.asarray(xz, float).reshape(-1, 2)
    out = np.zeros(len(xz))
    for v, r in ((fu.forward(h), 2.0), (fu.right(h), 1.0)):
        a, b = xz + v * r, xz - v * r
        out = np.maximum(out, np.abs(raster.height_at(height, a[:, 0], a[:, 1]) - raster.height_at(height, b[:, 0], b[:, 1])) / (2 * r))
    return out


def private_slots(ctx, masses, fr, solid, others, mapped_drive, quiet, height):
    """One slot behind the frontage of a share of the villas and houses, and the gap in the wall for it."""
    kind = masses["kind"].astype(str)
    keys = masses["key"].astype(str)
    want = fu.text_dice(keys, 41) < np.array([PLOTS.get(k, 0) for k in kind])
    want &= ~mapped_drive.near(masses["geom"], 10.0)
    run = fr["run"]
    c = np.flatnonzero(run >= 0)
    c = c[want[fr["mass"][run[c]]]]
    # a full opening must fit into the run
    r = run[c]
    pos = fr["s"][c] - fr["start"][r]
    ln = shapely.length(fr["geom"][r])
    c = c[(pos > 2.0) & (pos < ln - 2.0)]
    P, n = fr["P"][c], fr["out"][c]
    h = fu.heading(n)
    ctr = P + n * 3.1
    slot = fu.rects(ctr, h, BAY[0] + 0.3, BAY[1] + 0.3)
    bad = solid.near(slot, 0.15) | quiet.near(shapely.points(P)) | (slope(height, ctr, h) > STEEP)
    for f, gap in others:
        bad |= f.near(slot, gap)
    c, ctr, h, slot = c[~bad], ctr[~bad], h[~bad], slot[~bad]
    # the preferred place: hashed, but towards the ends of the plot
    m = fr["mass"][run[c]]
    order = np.lexsort((fu.dice(ctr, 7), m))
    keep = order[np.append(True, m[order][1:] != m[order][:-1])] if len(m) else order
    keep = keep[fu.keep_apart(slot[keep], gap=0.4)]
    nose_out = fu.dice(ctr[keep], 8) < 0.3
    pad = fu.rects(fr["P"][c[keep]] + fr["out"][c[keep]] * 2.85, h[keep], 6.0, 2.9)
    return {"xz": ctr[keep], "heading": (h[keep] + 180 * nose_out) % 360, "sample": c[keep], "pad": pad,
            "mass": m[keep]}


def kerb_slots(ctx, net, gr, doors, lined):
    """Parallel slots on the right-hand kerb of streets that keep a lane free beside them."""
    bl = table.load(ctx.dep("streets") / "blocked.parquet")
    blocked = fu.group(bl["edge"], net.n)
    cross = fu.group(gr["crossings"]["edge"], net.n)
    stops = fu.group(gr["bus_stops"]["edge"], net.n)
    door = {}
    for e, side, s in doors:
        door.setdefault((e, side), []).append(s)
    free = net.width - KERB[1]
    fit = net.is_class(KERB_CLASSES) & ~net.raised & ~net.flag("narrow") & ~net.flag("roundabout") & ~net.flag("garage")
    fit &= free >= np.where(net.oneway, FREE_ONE_WAY, FREE_TWO_WAY)
    fit &= ~np.array([bool(c) for c in net.e["covered"]])
    # wide streets keep room for slots on both sides
    both = fit & ~net.oneway & (net.width - 2 * KERB[1] >= FREE_TWO_WAY)
    names = np.array([n or k for n, k in zip(net.e["name"], net.key)])
    toss = fu.text_dice(names, 11)
    E, S, D, G = [], [], [], []
    eligible = 0.0
    for e in np.flatnonzero(fit):
        common = [(bl["s0"][i] - CLEAR_JUNCTION, bl["s1"][i] + CLEAR_JUNCTION) for i in blocked[e]]
        common += [(gr["crossings"]["s"][i] - CLEAR_CROSSING, gr["crossings"]["s"][i] + CLEAR_CROSSING) for i in cross[e]]
        got = {}
        for side in (1,) if net.oneway[e] else (1, -1):
            spans = [(a, b) for a, b, _ in net.by_side.get((int(e), side), ())]
            holes = list(common)
            for i in stops[e]:
                if (-1 if "left" in gr["bus_stops"]["flags"][i] else 1) == side:
                    holes.append((gr["bus_stops"]["s"][i] - CLEAR_STOP, gr["bus_stops"]["s"][i] + CLEAR_STOP))
            holes += [(s - CLEAR_DRIVE, s + CLEAR_DRIVE) for s in door.get((int(e), side), ())]
            got[side] = [(a, b) for a, b in fu.cut_out(spans, holes) if b - a >= KERB[0] + 0.1]
        room = {k: sum(int((b - a + 0.5) / PITCH) for a, b in v) for k, v in got.items()}
        if not sum(room.values()):
            continue
        if both[e] or len(got) == 1:
            sides = [k for k in got if room[k]]
        else:
            best = max(room, key=lambda k: (room[k], k))
            p, d = net.frame(np.array([e]), np.array([net.length[e] / 2]))
            axis = d[0] @ np.array([0.8, 0.6])
            pref = (1 if axis > 0 else -1) * (1 if toss[e] < 0.5 else -1)
            sides = [pref if room[pref] >= 0.7 * room[best] else best]
        for side in sides:
            for a, b in got[side]:
                eligible += b - a
                n = int((b - a + PITCH - KERB[0]) / PITCH)
                off = (b - a - (n * PITCH - (PITCH - KERB[0]))) / 2
                for i in range(n):
                    E.append(e)
                    S.append(a + off + KERB[0] / 2 + i * PITCH)
                    D.append(side)
                    G.append(i // 4)
    E, S, D, G = np.array(E), np.array(S), np.array(D), np.array(G)
    o = D * (net.half[E] - KERB[1] / 2 - 0.05)
    xz, d = net.at(E, S, o)
    h = fu.heading(d * D[:, None])
    keep = lined(xz) > fu.text_dice([f"{net.key[e]}/{s}/{int(a) // 30}/{g}" for e, s, a, g in zip(E, D, S, G)], 13)
    # on bends a rectangle can reach too far into the street
    box = fu.rects(xz, h, KERB[0] - 0.2, KERB[1])
    keep &= shapely.distance(box, net.geom[E]) >= net.half[E] - KERB[1] - 0.3
    corner = shapely.get_coordinates(box).reshape(-1, 5, 2)[:, :4]
    reach = np.max([shapely.distance(shapely.points(corner[:, i]), net.geom[E]) for i in range(4)], axis=0)
    keep &= reach <= net.half[E] + 0.25
    i = np.flatnonzero(keep)
    i = i[fu.keep_apart(box[i], gap=0.2)]
    return {"xz": xz[i], "heading": h[i], "edge": E[i], "s": S[i], "side": D[i]}, eligible


def lots(ctx, net):
    """Open-air car-park polygons of the map."""
    t = fu.raw(ctx, "base_infrastructure", ["parking"])
    ok = (shapely.get_dimensions(t["geometry"]) == 2) & np.array([g.get("parking") not in NOT_OPEN for g in t["tag"]])
    t = table.take(t, ok)
    parts, idx = shapely.get_parts(t["geometry"], return_index=True)
    return parts, [t["tag"][i] for i in idx]


def aisle_bays(net, polys):
    """Candidate bays on both sides of parking aisles, and of service roads inside car parks."""
    ptree = shapely.STRtree(polys)
    mid = shapely.line_interpolate_point(net.geom, 0.5, normalized=True)
    inside = np.zeros(net.n, bool)
    inside[ptree.query(mid, "intersects")[0]] = True
    use = np.flatnonzero(((net.cls == "parkingAisle") | (np.isin(net.cls.astype(str), ("service", "driveway")) & inside))
                         & ~net.raised)
    E, S, D = [], [], []
    for e in use:
        n = int((net.length[e] - 1.0) / BAY[1])
        s = (net.length[e] - n * BAY[1]) / 2 + (np.arange(n) + 0.5) * BAY[1]
        for side in (1, -1):
            E += [e] * n
            S += list(s)
            D += [side] * n
    E, S, D = np.array(E), np.array(S), np.array(D)
    xz, d = net.at(E, S, D * (net.half[E] + 0.1 + BAY[0] / 2))
    rt = np.column_stack([-d[:, 1], d[:, 0]])
    return xz, fu.heading(rt * D[:, None]), net.cls[E] == "parkingAisle"


def strip_bays(net, poly, tag):
    """Bays in a strip beside a street: across the strip where it is deep enough, else along it."""
    tree = net.tree_drive
    c = shapely.centroid(poly)
    cand = tree.query(shapely.buffer(poly, 6))
    if not len(cand):
        return []
    e = net.drive[cand[np.argmin(shapely.distance(net.geom[net.drive[cand]], c))]]
    s = shapely.line_locate_point(net.geom[e], shapely.points(shapely.get_coordinates(poly)))
    lo, hi = s.min(), s.max()
    if hi - lo < 2.2:
        return []
    p, d = net.frame(np.array([e]), np.array([(lo + hi) / 2]))
    v = np.array([c.x, c.y]) - p[0]
    side = 1 if v @ np.array([-d[0, 1], d[0, 0]]) > 0 else -1

    def chord(ss):
        ee = np.full(len(ss), e)
        a, _ = net.at(ee, ss, np.full(len(ss), side * 0.5))
        b, dd = net.at(ee, ss, np.full(len(ss), side * 16.0))
        cut = shapely.intersection(shapely.linestrings(np.stack([a, b], 1)), poly)
        return cut, dd
    cut, _ = chord(np.linspace(lo, hi, 9)[1:-1])
    depth = np.median(shapely.length(cut))
    how = tag.get("orientation")
    across = how in ("perpendicular", "diagonal") if how else depth >= 4.2
    if across and depth < 3.8:
        across = False
    pitch = BAY[1] if across else PITCH
    n = int((hi - lo + 0.3) / pitch)
    if n < 1:
        return []
    ss = lo + (hi - lo - n * pitch) / 2 + (np.arange(n) + 0.5) * pitch
    cut, dd = chord(ss)
    ok = shapely.length(cut) > 1.5
    ctr = shapely.get_coordinates(shapely.centroid(cut[ok]))
    dd = dd[ok]
    f = np.column_stack([-dd[:, 1], dd[:, 0]]) if across else dd
    return list(zip(ctr[:, 0], ctr[:, 1], fu.heading(f * side), [across] * len(ctr)))


def grid_bays(poly):
    """Rows of bays in an open car park without mapped aisles, along its long side."""
    box = shapely.get_coordinates(shapely.oriented_envelope(poly))
    if len(box) < 5:
        return []
    a, b = box[1] - box[0], box[2] - box[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b, box = b, -a, np.roll(box[:4], -1, axis=0)
    L, V = np.hypot(*a), np.hypot(*b)
    if V < 4.4 or L < 4.8:
        return []
    u, v = a / L, b / V
    o = box[0]
    rows = []                                     # (centre across, nose direction along v)
    if V < 10.5:
        rows = [(2.5, -1)]
    else:
        k = int(V / 15.5)
        rest = V - 15.5 * k
        extra = rest >= 10.5
        at = 0.0 if extra else rest / 2
        for _ in range(k):
            rows += [(at + 2.5, -1), (at + 13.0, 1)]
            at += 15.5
        if extra:
            rows.append((at + 2.5, -1))
    n = int(L / BAY[1])
    t = (L - n * BAY[1]) / 2 + (np.arange(n) + 0.5) * BAY[1]
    out = []
    for w, sgn in rows:
        c = o + t[:, None] * u + w * v
        out += [(x, z, float(fu.heading(v * sgn)), True) for x, z in c]
    return out


def bays(ctx, net, polys, ptags, blocked_by, height):
    """Marked bays: mapped spaces, rows along aisles, strips beside streets, filled car parks."""
    xz, h, src = [], [], []

    def free(p, hd):
        r = fu.rects(p, hd, BAY[0] - 0.2, BAY[1] - 0.1)
        bad = slope(height, p, hd) > STEEP
        for f, gap in blocked_by:
            i = np.flatnonzero(~bad)
            bad[i] = f.near(r[i], gap)
        return ~bad

    # 1. mapped spaces
    t = fu.raw(ctx, "base_infrastructure", ["parking_space"])
    g = shapely.get_parts(t["geometry"][shapely.get_dimensions(t["geometry"]) == 2])
    p1, h1 = [], []
    for q in g:
        c = shapely.get_coordinates(shapely.oriented_envelope(q))
        a, b = c[1] - c[0], c[2] - c[1]
        la, lb = np.hypot(*a), np.hypot(*b)
        ctr = c[:4].mean(axis=0)
        long, across, ll, w = (a / la, b / lb, la, lb) if la >= lb else (b / lb, a / la, lb, la)
        if ll > 7.5 and w >= 3.5:                 # one polygon for a row of spaces
            n = max(1, int(ll / BAY[1] + 0.2))
            for i in range(n):
                p1.append(ctr + long * ((i + 0.5) / n - 0.5) * ll)
                h1.append(float(fu.heading(across)))
        elif w > 1.6 and ll > 3.5:
            p1.append(ctr)
            h1.append(float(fu.heading(long)))
    p1, h1 = np.array(p1).reshape(-1, 2), np.array(h1)
    h1 = nose_in(net, p1, h1)
    k = free(p1, h1)
    xz.append(p1[k]), h.append(h1[k]), src.append(np.full(k.sum(), 0))
    ctx.log(f"mapped spaces: {len(p1)} candidates, {k.sum()} free")

    # 2. rows along aisles
    pf = fu.Field(polys, cut=False)
    ap, ah, _ = aisle_bays(net, polys)
    r = fu.rects(ap, ah, BAY[0] - 0.4, BAY[1] - 0.2)
    k = free(ap, ah)
    within = np.zeros(len(r), bool)
    i, j = pf.tree.query(r, "intersects")
    share = shapely.area(shapely.intersection(r[i], pf.g[j])) / shapely.area(r[i])
    np.logical_or.at(within, i, share > 0.9)
    # outside every mapped car park a row needs a run of at least three free places
    touching = np.zeros(len(r), bool)
    touching[i] = True
    k_in = k & within
    k_out = k & ~touching
    run = np.zeros(len(r), bool)
    m = k_out.astype(int)
    trip = np.flatnonzero((m[:-2] + m[1:-1] + m[2:] == 3) & (np.hypot(*(ap[2:] - ap[:-2]).T) < 5.5)) if len(m) > 2 else []
    for q in (0, 1, 2):
        run[np.asarray(trip, int) + q] = True
    k = k_in | (k_out & run)
    outside = k & ~k_in
    xz.append(ap[k]), h.append(ah[k]), src.append(np.where(outside[k], 2, 1))
    ctx.log(f"along aisles: {len(ap)} candidates, {k_in.sum()} in mapped car parks, {outside.sum()} outside")

    # 3. and 4. car parks that got nothing so far
    have = fu.Field(fu.rects(np.concatenate(xz), np.concatenate(h), 4.0, 2.0), cut=False)
    count = np.bincount(have.tree.query(polys, "intersects")[0], minlength=len(polys))
    area = shapely.area(polys)
    c3, c4 = [], []
    for q in np.flatnonzero(count * 45.0 < 0.35 * np.maximum(area, 1)):
        kind = ptags[q].get("parking")
        env = shapely.get_coordinates(shapely.oriented_envelope(polys[q]))
        side = min(np.hypot(*(env[1] - env[0])), np.hypot(*(env[2] - env[1]))) if len(env) > 2 else 0
        strip = kind in ("street_side", "lane", "on_kerb", "half_on_kerb") or side < 6.5 or 2 * area[q] / shapely.length(polys[q]) < 4.5
        (c3 if strip else c4).extend(
            (x, z, a, w, q) for x, z, a, w in (strip_bays(net, polys[q], ptags[q]) if strip else grid_bays(polys[q])))
    for tag, c in ((3, c3), (4, c4)):
        if not c:
            continue
        p = np.array([v[:2] for v in c])
        hd = np.array([v[2] for v in c])
        q = np.array([v[4] for v in c])
        rr = fu.rects(p, hd, BAY[0], BAY[1])
        part = shapely.area(shapely.intersection(rr, polys[q])) / (BAY[0] * BAY[1])
        k = free(p, hd) & (part > (0.72 if tag == 3 else 0.93))
        xz.append(p[k]), h.append(hd[k]), src.append(np.full(k.sum(), tag))
        ctx.log(f"{'strips' if tag == 3 else 'filled car parks'}: {len(p)} candidates, {k.sum()} free")
    xz, h, src = np.concatenate(xz), np.concatenate(h), np.concatenate(src)
    keep = fu.keep_apart(fu.rects(xz, h, BAY[0] - 0.15, BAY[1] - 0.1))
    xz, h, src = xz[keep], h[keep], src[keep]
    # some drivers reverse in
    h = (h + 180 * (fu.dice(xz, 21) < 0.2)) % 360
    return xz, h, src


def nose_in(net, xz, h):
    """Turn headings by 180 degrees where needed so that the nose points away from the nearest carriageway."""
    if not len(xz):
        return h
    (_, j), _ = net.tree_drive.query_nearest(shapely.points(xz), return_distance=True, all_matches=False)
    g = net.geom[net.drive[j]]
    foot = shapely.get_coordinates(shapely.line_interpolate_point(g, shapely.line_locate_point(g, shapely.points(xz))))
    away = np.einsum("ij,ij->i", fu.forward(h), xz - foot) >= 0
    return np.where(away, h, (h + 180) % 360)


def run(ctx):
    net = fu.Net(ctx)
    net.drive = np.flatnonzero(~net.flag("circuit") & ~net.raised)
    net.tree_drive = shapely.STRtree(net.geom[net.drive])
    gr = fu.graph(ctx, net)
    ctx.log(f"crossings and stops from {gr['from']}")
    masses = table.load(ctx.dep("buildings") / "masses.parquet")
    bld = fu.footprints(ctx)
    height = np.load(ctx.dep("grade") / "height.npy")
    with ctx.timer("obstacles"):
        drive, pave = fu.carriageway(ctx)
        F_drive, F_pave = fu.Field(drive), fu.Field(pave)
        F_solid = fu.Field(bld["geom"][bld["solid"]])
        F_any = fu.Field(bld["geom"])
        F_water = fu.Field(fu.water(ctx))
        F_sea = fu.Field(fu.sea_area(ctx))
        b = fu.raw(ctx, "base_infrastructure", ["wall", "fence", "hedge", "retaining_wall", "guard_rail", "city_wall"])
        F_fence = fu.Field(shapely.force_2d(b["geometry"]))
        gate = fu.raw(ctx, "base_infrastructure", ["gate", "lift_gate"])
        F_gate = fu.Field(gate["geometry"])
        walk, wkind, _ = fu.walks(ctx, net)
        F_walk = fu.Field(walk[wkind != "pavement"])
        rl = table.load(ctx.dep("roads") / "rail.parquet")
        F_rail = fu.Field(rl["geom"])
        tr = fu.raw(ctx, "base_land", ["tree"])
        F_tree = fu.Field(tr["geometry"])
        lu = geom.load_raw(ctx.raw("base_land_use"), ("class",), 0,
                           classes=["pitch", "park", "playground", "plaza", "pedestrian", "cemetery", "farmland",
                                    "golf_course", "school", "track", "village_green"])
        F_public = fu.Field(lu["geometry"][shapely.get_dimensions(lu["geometry"]) == 2])
        deck, _ = fu.deck_areas(ctx)
        F_deck = fu.Field(deck)
        F_keep = fu.Field(fu.anchors(ctx))
        polys, ptags = lots(ctx, net)
        F_lot = fu.Field(polys)
        isl = table.load(ctx.dep("streets") / "islands.parquet")
        F_isl = fu.Field(isl["geom"])
        # the rows between the aisles of a car park are holes in the carriageway too, but for bays
        ring = isl["kind"].astype(str) == "roundabout"
        rest = shapely.difference(isl["geom"][~ring], shapely.union_all(polys))
        F_isl_street = fu.Field(np.concatenate([isl["geom"][ring], geom.polygons(rest)]))
        beds = table.load(ctx.dep("surfaces") / "beds.parquet")["geom"]

    with ctx.timer("frontages"):
        fr = frontages(ctx, net, masses, drive, pave, [
            ("building", F_solid, 0.45), ("fence", F_fence, 2.5), ("gate", F_gate, 2.0), ("path", F_walk, 0.9),
            ("lot", F_lot, 0.4), ("public", F_public, 0.3), ("water", F_water, 0.5), ("sea", F_sea, 1.0),
            ("rail", F_rail, 4.0), ("deck", F_deck, 1.0), ("island", F_isl, 0.6), ("anchor", F_keep, 0.5)])
    with ctx.timer("private slots"):
        c_xz, _ = net.at(gr["crossings"]["edge"], gr["crossings"]["s"], np.zeros(len(gr["crossings"]["s"])))
        s_xz, _ = net.at(gr["bus_stops"]["edge"], gr["bus_stops"]["s"], np.zeros(len(gr["bus_stops"]["s"])))
        quiet = fu.Field(np.concatenate([shapely.buffer(fu.pts(c_xz), 7.0), shapely.buffer(fu.pts(s_xz), 12.0)]), cut=False)
        mapped = np.flatnonzero(np.isin(net.cls.astype(str), ("driveway", "service", "alley")))
        pr = private_slots(ctx, masses, fr, F_solid, [
            (F_fence, 0.3), (F_drive, 0.1), (F_pave, 0.0), (F_water, 0.6), (F_walk, 0.8), (F_tree, 0.8), (F_keep, 0.2),
            (F_rail, 3.0), (F_sea, 1.0)], fu.Field(net.geom[mapped]), quiet, height)
        # the end of a mapped private drive: a slot beside it
        end = np.flatnonzero((net.cls == "driveway") & net.flag("deadEnd") & ~net.raised & (net.length > 9))
        deg = np.asarray(table.load(ctx.dep("roads") / "nodes.parquet")["degree"])
        at_b = deg[net.e["bi"][end]] == 1
        cand_xz, cand_h, cand_e = [], [], []
        for side in (1, -1):
            s = np.where(at_b, net.length[end] - 3.0, 3.0)
            p, d = net.at(end, s, side * (net.half[end] + 0.15 + BAY[1] / 2))
            cand_xz.append(p), cand_h.append(fu.heading(d * np.where(at_b, 1, -1)[:, None])), cand_e.append(end)
        cx, ch, ce = np.concatenate(cand_xz), np.concatenate(cand_h), np.concatenate(cand_e)
        r = fu.rects(cx, ch, BAY[0], BAY[1])
        good = slope(height, cx, ch) <= STEEP
        for f, gap in ((F_solid, 0.15), (F_fence, 0.3), (F_drive, 0.02), (F_pave, 0.0), (F_water, 0.5), (F_walk, 0.8),
                       (F_tree, 0.8), (F_keep, 0.2), (F_rail, 3.0), (F_sea, 1.0), (F_lot, 0.0), (F_public, 0.0)):
            good &= ~f.near(r, gap)
        near_home = fu.Field(masses["geom"][np.isin(masses["kind"].astype(str), ("villa", "house"))])
        good &= near_home.near(r, 15.0)
        i = np.flatnonzero(good)
        i = i[np.unique(ce[i], return_index=True)[1]]
        i = i[~fu.Field(fu.rects(pr["xz"], pr["heading"], *BAY), cut=False).near(r[i], 0.3)] if len(pr["xz"]) else i
        i = i[fu.keep_apart(r[i], gap=0.2)]
        end_xz, end_h, end_pad = cx[i], ch[i], fu.rects(cx[i], ch[i], BAY[0] + 0.4, BAY[1] + 0.4)
        ctx.log(f"private: {len(pr['xz'])} behind frontages, {len(end_xz)} beside mapped drives")

    with ctx.timer("kerb slots"):
        se = fr["edge"][pr["sample"]]
        pt = shapely.points(fr["P"][pr["sample"]])
        ss = shapely.line_locate_point(net.geom[se], pt)
        p, d = net.frame(se, ss)
        side = np.where(np.einsum("ij,ij->i", fr["P"][pr["sample"]] - p, np.column_stack([-d[:, 1], d[:, 0]])) > 0, 1, -1)
        doors = [(int(a), int(b), float(c)) for a, b, c in zip(se, side, ss)]
        g = fu.raw(ctx, "base_infrastructure", ["gate", "lift_gate", "parking_entrance"])
        gp = shapely.centroid(g["geometry"])
        (i, j), _ = net.tree_drive.query_nearest(gp, max_distance=7, return_distance=True, all_matches=False)
        ge = net.drive[j]
        gs = shapely.line_locate_point(net.geom[ge], gp[i])
        p, d = net.frame(ge, gs)
        gd = np.einsum("ij,ij->i", shapely.get_coordinates(gp[i]) - p, np.column_stack([-d[:, 1], d[:, 0]])) > 0
        doors += [(int(a), 1 if b else -1, float(c)) for a, b, c in zip(ge, gd, gs)]
        big = np.flatnonzero(np.asarray(masses["area"]) >= 30)
        mt = shapely.STRtree(shapely.points(np.column_stack([masses["x"], masses["z"]])[big]))
        dist = masses["district"].astype(str)[big]

        def lined(xz):
            (_, j), _ = mt.query_nearest(shapely.points(xz), return_distance=True, all_matches=False)
            return np.array([LINED[v] for v in dist[j]])
        kb, eligible = kerb_slots(ctx, net, gr, doors, lined)
        k = ~(F_deck.near(fu.rects(kb["xz"], kb["heading"], *KERB), 0.5) | F_keep.near(fu.rects(kb["xz"], kb["heading"], *KERB)))
        k &= ~F_rail.near(fu.rects(kb["xz"], kb["heading"], *KERB), 5.0)
        kb = {a: v[k] for a, v in kb.items()}
        ctx.log(f"kerb: {len(kb['s'])} slots on {eligible / 1000:.1f} km of eligible kerb")

    with ctx.timer("bays"):
        kbox = fu.rects(kb["xz"], kb["heading"], *KERB)
        prv = np.concatenate([fu.rects(pr["xz"], pr["heading"], BAY[0] + 0.4, BAY[1] + 0.4), end_pad])
        b_xz, b_h, b_src = bays(ctx, net, polys, ptags, [
            (F_drive, 0.0), (F_solid, 0.1), (F_pave, 0.0), (F_water, 0.3), (F_sea, 1.0), (F_fence, 0.0), (F_walk, 0.6),
            (F_rail, 3.0), (F_deck, 0.3), (F_keep, 0.0), (F_isl_street, 0.0), (fu.Field(beds), 0.0), (fu.Field(prv, cut=False), 0.0), (F_tree, 0.35)], height)

    # taxi ranks: the slots nearest to every rank of `places` and every station
    st = fu.raw(ctx, "base_infrastructure", ["railway_station", "railway_halt"])
    taxi = shapely.get_coordinates(st["geometry"])
    if ctx.has("places") and records.has(ctx.dep("places"), "anchors"):
        t = records.read(ctx.dep("places"), "anchors")
        k = np.array([v.startswith("activity.taxi") for v in t["id"]])
        if k.any():                                                  # the ranks of the game come first
            own = np.column_stack([t["x"], t["z"]])[k]
            far = np.array([np.hypot(*(own - v).T).min() > 250 for v in taxi])
            taxi = np.vstack([own, taxi[far]])
    kind = np.concatenate([np.full(len(kb["s"]), "kerb", object), np.full(len(b_h), "bay", object),
                           np.full(len(pr["xz"]) + len(end_xz), "private", object)])
    xz = np.concatenate([kb["xz"], b_xz, pr["xz"], end_xz])
    h = np.concatenate([kb["heading"], b_h, pr["heading"], end_h])
    ranks = []
    for p in taxi:
        d = np.hypot(*(xz - p).T)
        d[(kind != "kerb") & (kind != "bay")] = 1e9
        pick = []
        for first in np.argsort(d, kind="stable")[:400]:           # the nearest place with at least three slots in a row
            if d[first] > 260:
                break
            away = np.hypot(*(xz - xz[first]).T)
            near = np.argsort(away, kind="stable")[:12]
            turn = np.abs((h[near] - h[first] + 90) % 180 - 90)
            lim = 13.0 if kind[first] == "kerb" else 7.5
            pick = [int(i) for i, a in zip(near, turn) if kind[i] == kind[first] and a < 25 and away[i] < lim][:4]
            if len(pick) >= 3:
                break
        if len(pick) < 3:
            continue
        kind[pick] = "taxi"
        ranks.append([round(float(v)) for v in xz[first]] + [len(pick), round(float(d[first]))])

    # motorcycle bays: in the dense town some runs of kerb slots end with four of them, nose to the kerb
    dens = lined(xz[:len(kb["s"])]) > 0.9
    pick = np.flatnonzero(dens & (kind[:len(kb["s"])] == "kerb")
                          & (net.half[kb["edge"]] * 2 - MOTO[0] >= 3.7)
                          & (fu.dice(xz[:len(kb["s"])], 31) < 0.05))
    m_xz, m_h = [], []
    for i in pick:
        f, r = fu.forward(h[i]), fu.right(h[i])
        for q in range(4):
            m_xz.append(xz[i] + f * (q - 1.5) * 1.15 - r * (MOTO[0] - KERB[1]) / 2)
            m_h.append((h[i] + 90) % 360)
    mp = fu.raw(ctx, "base_infrastructure", ["motorcycle_parking"])
    keep = np.ones(len(kind), bool)
    keep[pick] = False
    xz = np.concatenate([xz[keep], np.array(m_xz).reshape(-1, 2)])
    h = np.concatenate([h[keep], np.array(m_h)]) % 360
    kind = np.concatenate([kind[keep], np.full(len(m_xz), "moto", object)])
    ctx.log(f"{len(mp['id'])} mapped motorcycle parking, {len(pick)} synthesised groups of four; taxi ranks {ranks}")

    size = {"kerb": KERB, "bay": BAY, "taxi": TAXI, "private": BAY, "moto": MOTO}
    ln, wd = np.array([size[k][0] for k in kind]), np.array([size[k][1] for k in kind])
    inside = shapely.intersects(shapely.points(xz), world.rect(-3))
    xz, h, kind, ln, wd = xz[inside], h[inside], kind[inside], ln[inside], wd[inside]

    records.write(ctx, "parking", {"kind": kind, "x": xz[:, 0], "z": xz[:, 1], "heading": h})
    # paved ground under private slots, and under the rows outside every mapped car park
    out_row = np.flatnonzero(b_src == 2)
    rows = shapely.get_parts(shapely.buffer(shapely.buffer(shapely.union_all(
        fu.rects(b_xz[out_row], b_h[out_row], BAY[0] + 0.5, BAY[1] + 0.3)), 0.2, join_style="mitre"), -0.2, join_style="mitre")) \
        if len(out_row) else np.empty(0, object)
    pads = np.concatenate([pr["pad"], end_pad])
    records.write(ctx, "surf", {"geom": np.concatenate([pads, rows]),
                                "cls": np.array(["concrete"] * len(pads) + ["parking"] * len(rows), dtype=object)})

    # for barriers: frontage runs with the driveway gap
    gap = np.full((len(fr["mass"]), 2), np.nan)
    for q in pr["sample"]:
        r = fr["run"][q]
        t = fr["s"][q] - fr["start"][r]
        gap[r] = t - 1.6, t + 1.6
    table.save(ctx.out / "frontages.parquet", {"mass": fr["mass"], "geom": fr["geom"], "gap0": gap[:, 0], "gap1": gap[:, 1]})
    box = fu.rects(xz, h, ln, wd)
    table.save(ctx.out / "slots.parquet", {"kind": kind, "heading": h, "geom": box})

    with ctx.timer("checks"):
        off = np.flatnonzero((kind == "bay") | (kind == "private"))
        shrunk = fu.rects(xz, h, ln - 0.3, wd - 0.3)
        tell = lambda m: [tuple(np.round(v, 1)) for v in xz[m][:5]]   # noqa: E731
        bad = off[F_drive.near(shrunk[off])]
        check(not len(bad), f"{len(bad)} bays or private slots on a carriageway: {tell(bad)}")
        bad = np.flatnonzero(F_solid.near(shrunk))
        check(not len(bad), f"{len(bad)} slots in buildings: {tell(bad)}")
        bad = np.flatnonzero(F_sea.near(shrunk))
        check(not len(bad), f"{len(bad)} slots in the sea: {tell(bad)}")
        a, b = shapely.STRtree(shrunk).query(shrunk, "intersects")
        check((a == b).all(), f"overlapping slots: {tell(a[a != b])}")
        # the lane that must stay free: from the slot's inner side to the far edge of the street
        e, w = kb["edge"], net.half[kb["edge"]]
        inner = shapely.distance(fu.rects(kb["xz"], kb["heading"], *KERB), net.geom[e])
        lane = w + inner
        need = np.where(net.oneway[e], FREE_ONE_WAY, FREE_TWO_WAY) - 0.35
        check((lane >= need).all(), f"kerb slots leave too little room: {tell(np.flatnonzero(lane < need))}")
    grade = slope(height, xz, h)
    names, count = np.unique(kind.astype(str), return_counts=True)
    stats = {"slots": dict(zip(names.tolist(), count.tolist())),
             "bays_from": {n: int((b_src == i).sum()) for i, n in enumerate(
                 ("mapped spaces", "aisles in car parks", "aisles elsewhere", "strips", "filled car parks"))},
             "eligible_kerb_km": round(eligible / 1000, 1),
             "kerb_slots_per_eligible_km": round(len(kb["s"]) / max(eligible / 1000, 1e-9), 1),
             "free_width_beside_kerb_slots_m": [round(float(v), 2) for v in np.percentile(lane, [0, 5, 50, 100])],
             "car_park_polygons": len(polys), "taxi_ranks": ranks,
             "steeper_than_12_percent": {k: int((grade[kind == k] > 0.12).sum()) for k in names.tolist()},
             "frontage_runs": len(fr["mass"]), "frontage_km": round(float(shapely.length(fr["geom"]).sum()) / 1000, 1)}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1), encoding="utf-8")
    ctx.log(json.dumps(stats))

"""Consistency between the sections of a data root, over the whole world, on the stored files.

    .venv/bin/python tools/pipeline/qa.py [data root] [--stage-dir DIR] [--all]

What the validator does not look at because the format does not demand it: buildings, trees,
props, barriers, parking slots, marks and kerbs against the carriageways, the sea and each
other; the road graph against the painted surface; roads and rails against sea level; the
waterline against the mapped coast. One line per check: name, limit, value, `ok` or `FAIL`,
and the worst places as (x, z). Exit code 1 when a check fails. The junction areas and the
exact coastline are not in the data: those two checks read the stage directory.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import paths, raster, table  # noqa: E402
from common.validate import Validator  # noqa: E402

ROAD = ("asphalt", "cobble", "parking", "track")          # classes a carriageway is painted in, and of unpaved edges:
UNPAVED = ("dirt", "gravel")
DRIVEN = ("asphalt", "cobble", "track")                    # of these, the ones nothing may stand on
THROUGH = 0.15                   # m of terrain above the surface of a deck: heights are stored in 0.1 m
IN_AIR = 3.0                     # m between a road that ends on a deck and what lies below
STEEPER = 0.02                   # grade by which a deck may exceed the limit of its class
RIM = 0.6                        # m between the lowest and highest point of the rim of still water
HOLD = 0.15                      # m that something may reach into a carriageway: rounding and simplification


class Reader(Validator):
    """The validator, keeping two sections it only looks at in passing."""

    def __init__(self, root):
        super().__init__(root)
        self.kerbLines, self.markCols = {}, []

    def kerbs(self, L, width, w, pavement):
        self.kerbLines[tuple(int(k) for k in w.split(".json")[0].split("t_")[-1].split("_"))] = L
        super().kerbs(L, width, w, pavement)

    def marks(self, w, c, q, ix, iz):
        self.markCols.append(c)
        super().marks(w, c, q, ix, iz)


class World:
    """The decoded sections in metres."""

    def __init__(self, root):
        v = self.v = Reader(root)
        rep = v.run()
        if rep.errors:
            print(f"{len(rep.errors)} validation errors, first: {rep.errors[0]}")
        self.valid = not rep.errors
        self.K = v.m["classes"]
        R = v.R
        self.edges = np.array([shapely.LineString(R.P[a:b] / 10) for a, b in zip(R.vs[:-1], R.vs[1:])], dtype=object)
        self.width = R.e["width"] / 10
        flag = lambda n: (R.e["flags"] >> v.id["edgeFlag"][n] & 1).astype(bool)
        self.ground = ~np.isin(np.arange(R.E), R.e["yEdge"])
        self.bridge, self.cls, self.level = flag("bridge"), R.e["cls"], R.e["level"]
        self.polys = v.bldTree.geometries if v.bldTree is not None else np.zeros(0, object)
        self.polys = shapely.transform(self.polys, lambda c: c / 10)
        self.solid = np.array(v.bldSolid) if v.bldTree is not None else np.zeros(0, bool)
        self.road_id = [v.id["surface"][n] for n in ROAD]
        self.unpaved_id = [v.id["surface"][n] for n in UNPAVED]
        self.unpaved = flag("unpaved")
        driven = [v.id["surface"][n] for n in DRIVEN]
        self.driven = _metres(np.concatenate([polys[np.isin(cls, driven)] for cls, polys in (v.S[k] for k in sorted(v.S)) if len(polys)]))
        self.points, self.lines = {}, []
        for w, s, c, P in v.around:
            if s == "barriers":
                self.lines.append((shapely.linestrings(P.p / 10, indices=P.owner), c["type"], c["height"]))
                continue
            y = np.full(len(P), np.nan)
            if "y" in c:
                i, val = v.sparse(w, c["y"], len(P))
                y[i] = val / 10
            self.points.setdefault(s, []).append((P / 10, {k: c[k] for k in ("species", "scale", "type", "heading", "kind") if k in c}, y))

    def all(self, s):
        got = self.points.get(s)
        if not got:
            return np.zeros((0, 2)), {}, np.zeros(0)
        return (np.vstack([g[0] for g in got]), {k: np.concatenate([g[1][k] for g in got]) for k in got[0][1]},
                np.concatenate([g[2] for g in got]))

    def h(self, p):
        return self.v.heights(p[:, 0], p[:, 1])

    def column(self, enum, key, ids):
        return np.array([e.get(key) or 0 for e in self.K[enum]], float)[ids]


def _metres(polys):
    return shapely.transform(polys, lambda c: c / 10)


def boxes(p, hx, hz, heading):
    """Rectangles whose z axis points along the heading (degrees)."""
    t = np.radians(heading)
    u, f = np.column_stack([np.cos(t), np.sin(t)]), np.column_stack([np.sin(t), -np.cos(t)])
    hx, hz = np.broadcast_to(hx, len(p))[:, None], np.broadcast_to(hz, len(p))[:, None]
    return shapely.polygons(np.stack([p + a * u * hx + b * f * hz for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], axis=1))


class Checks:
    def __init__(self, everything):
        self.failed, self.everything, self.out = [], everything, {}

    def add(self, name, value, limit, places=(), low=False):
        ok = value >= limit if low else value <= limit
        self.out[name] = {"value": value, "limit": limit, "ok": bool(ok)}
        print(f"{'ok  ' if ok else 'FAIL'} {name}: {value} ({'at least' if low else 'at most'} {limit})")
        if not ok:
            self.failed.append(name)
        places = list(places)
        if places:
            shown = places if self.everything else places[:12]
            print("       " + " ".join(f"({x:.0f},{z:.0f})" for x, z in shown) + (f" … {len(places)}" if len(shown) < len(places) else ""))


def overlapping(geoms, others, area):
    """Rows of `geoms` that share more than `area` with one of `others`, and the shares."""
    a, b = shapely.STRtree(others).query(geoms, predicate="intersects")
    size = shapely.area(shapely.intersection(geoms[a], others[b]))
    return a[size > area], b[size > area], size[size > area]


def centre(geoms):
    c = shapely.centroid(geoms)
    return np.column_stack([shapely.get_x(c), shapely.get_y(c)])


def run(root, stage, everything=False):
    w, out = World(root), Checks(everything)
    v, R = w.v, w.v.R
    out.add("validation errors", len(v.r.errors), 0)

    # ---- things on the ground against the carriageways of the graph (at grade)
    g = np.flatnonzero(w.ground)
    half = w.width[g] / 2
    road = shapely.buffer(w.edges[g], half - HOLD, cap_style="flat")
    core = shapely.buffer(w.edges[g], 1.4 - HOLD, cap_style="flat")
    painted_road = shapely.STRtree(shapely.buffer(w.driven, -HOLD))        # fillets and roundabouts too
    solid = w.polys[w.solid]
    a, b, size = overlapping(core, solid, 0.05)
    out.add("solid buildings in the 2.8 m core of a street", len(np.unique(b)), 0, centre(solid[np.unique(b)]))

    def against(name, shapes, xz, ground=None):
        ok = np.ones(len(shapes), bool) if ground is None else ground
        s, p = shapes[ok], xz[ok]
        hit = np.unique(shapely.STRtree(road).query(s, predicate="intersects")[0])
        out.add(f"{name} on a carriageway", len(hit), 0, p[hit])
        hit = np.unique(painted_road.query(s, predicate="intersects")[0])
        out.add(f"{name} on asphalt, cobble or the track", len(hit), 0, p[hit])
        inside = shapely.buffer(solid, -HOLD)
        hit = np.unique(shapely.STRtree(inside).query(s, predicate="intersects")[0])
        out.add(f"{name} in a building", len(hit), 0, p[hit])
        wet = np.flatnonzero(w.h(p) <= 0)
        out.add(f"{name} in the sea", len(wet), 0, p[wet])

    p, c, y = w.all("trees")
    trunk = w.column("treeSpecies", "trunkR", c["species"]) * c["scale"] / 100
    trees = shapely.buffer(shapely.points(p), np.maximum(trunk, 0.05), quad_segs=2)
    against("trees", trees, p)
    p, c, y = w.all("props")
    k = c["type"]
    boxed = np.array([e.get("shape") == "box" for e in w.K["propType"]])[k]
    r = np.maximum(w.column("propType", "r", k), 0.05)
    props = np.where(boxed, boxes(p, np.maximum(w.column("propType", "hx", k), 0.05), np.maximum(w.column("propType", "hz", k), 0.05), c["heading"]),
                     shapely.buffer(shapely.points(p), r, quad_segs=2))
    against("props without a height of their own", props, p, np.isnan(y))
    p, c, y = w.all("parking")
    size = [w.column("parkingKind", s, c["kind"]) / 2 - HOLD for s in ("width", "length")]
    slots = boxes(p, *size, c["heading"])
    kerb = c["kind"] == v.id["parkingKind"]["kerb"]
    moto = c["kind"] == v.id["parkingKind"]["moto"]
    aisle = np.isin(w.cls[g], [v.id["roadClass"][n] for n in ("parkingAisle", "driveway")])
    hit = np.unique(shapely.STRtree(shapely.buffer(w.edges[g[~aisle]], half[~aisle] - 0.3, cap_style="flat")).query(slots, predicate="intersects")[0])
    hit = hit[~(kerb | moto | (c["kind"] == v.id["parkingKind"]["taxi"]))[hit]]
    out.add("marked and private slots on a street", len(hit), 0, p[hit])
    hit = np.unique(shapely.STRtree(shapely.buffer(solid, -HOLD)).query(slots, predicate="intersects")[0])
    out.add("parking slots in a building", len(hit), 0, p[hit])
    wet = np.flatnonzero(w.h(p) <= 0)
    out.add("parking slots in the sea", len(wet), 0, p[wet])
    lines = np.concatenate([x[0] for x in w.lines])
    hit = np.unique(shapely.STRtree(road).query(lines, predicate="intersects")[0])
    out.add("barriers on a carriageway", len(hit), 0, centre(lines[hit]))
    hit = np.unique(painted_road.query(lines, predicate="intersects")[0])
    out.add("barriers on asphalt, cobble or the track", len(hit), 0, centre(lines[hit]))
    ia, ib = shapely.STRtree(shapely.buffer(solid, -0.4)).query(lines, predicate="intersects")
    out.add("barriers in a building", len(np.unique(ia)), 0, centre(lines[np.unique(ia)]))
    mid = shapely.line_interpolate_point(lines, 0.5, normalized=True)
    mid = np.column_stack([shapely.get_x(mid), shapely.get_y(mid)])
    top = w.h(mid) + np.concatenate([x[2] for x in w.lines]) / 10         # the walls of tidal pools stand in the water
    out.add("barriers with their top under water", int((top <= 0).sum()), 0, mid[top <= 0])
    print(f"       barriers that stand in water: {int((w.h(mid) <= 0).sum())}, all sea walls or walls of tidal pools")
    solids = np.concatenate([trees, props[np.isnan(w.all("props")[2])]])
    a, b = shapely.STRtree(solids).query(slots, predicate="intersects")
    out.add("trees or props in a parking slot", len(np.unique(a)), 0, p[np.unique(a)])

    # ---- the graph against the painted surface
    s = [np.arange(1.0, max(L, 1.1), 5.0) for L in R.length[g]]
    e = np.repeat(g, [len(x) for x in s])
    q = R.at(e, np.concatenate(s)) / 10
    got = painted(v, q, cover=False)
    # dirt and gravel belong to unpaved streets, and to the stub of a paved one inside the mouth of such a street
    dirt = shapely.STRtree(shapely.buffer(w.edges[g[w.unpaved[g]]], w.width[g[w.unpaved[g]]] / 2 + 1.0))
    loose = w.unpaved[e]
    loose[np.unique(dirt.query(shapely.points(q), predicate="intersects")[0])] = True
    good = np.isin(got, w.road_id) | (np.isin(got, w.unpaved_id) & loose)
    out.add("share of street centreline on a carriageway polygon of its own sort", round(float(good.mean()), 5), 0.99, q[~good][::max(1, int((~good).sum() // 40))], low=True)
    off = np.bincount(e, ~good, R.E) / np.maximum(np.bincount(e, minlength=R.E), 1)
    out.add("streets with less than half of their centreline on it", int((off > 0.5).sum()), 0, [q[np.flatnonzero(e == i)[0]] for i in np.flatnonzero(off > 0.5)])

    # ---- sea level
    low = []
    nodes = np.concatenate([np.arange(0.0, L, 1.0) for L in R.length[g]])
    e = np.repeat(g, [len(np.arange(0.0, L, 1.0)) for L in R.length[g]])
    q = R.at(e, nodes) / 10
    d = R.at(e, np.minimum(nodes + 0.5, R.length[e])) / 10 - R.at(e, np.maximum(nodes - 0.5, 0)) / 10
    n = np.column_stack([-d[:, 1], d[:, 0]]) / np.maximum(np.hypot(*d.T), 1e-6)[:, None] * w.width[e][:, None] / 2
    least = np.min([w.h(q + f * n) for f in (-1, 0, 1)], axis=0)
    out.add("road surface at or below the sea (points 1 m apart, both edges)", int((least <= 0).sum()), 0, q[least <= 0])
    print(f"       lowest road point {least.min():.2f} m at ({q[least.argmin()][0]:.0f},{q[least.argmin()][1]:.0f}); below 1 m: {(least < 1).sum()} of {len(least)}")
    for i, (P, cum) in enumerate(v.R.tracks):
        t = np.arange(0, cum[-1], 1.0)
        low += [(x, z) for x, z in np.column_stack([np.interp(t, cum, P[:, 0]), np.interp(t, cum, P[:, 1])]) if v.heights(x, z) <= 0]
    decks = [shapely.buffer(shapely.LineString(x[6] / 10), x[3] / 20) for x in v.D]
    low = [q for q in low if not any(d.contains(shapely.Point(q)) for d in decks)]
    out.add("rail points at or below the sea, off decks", len(low), 0, low)

    decks_and_terrain(w, out)
    still_water(w, out)

    # ---- kerbs on the edge of the carriageway
    worst, count, far, spots = 0.0, 0, 0, []
    for (P, name) in kerb_points(v):
        cls, polys = v.S[name]
        near = polys[np.isin(cls, w.road_id + w.unpaved_id)]
        if not len(near):
            far += len(P)
            continue
        ring = shapely.get_parts(shapely.boundary(near))
        dist = shapely.STRtree(ring).query_nearest(shapely.points(P), return_distance=True, all_matches=False)[1] / 10
        count, worst = count + len(P), max(worst, float(dist.max()))
        far += int((dist > 0.3).sum())
        spots += (P[dist > 0.3] / 10).tolist()
    # not 1: the raised edges of the railway platforms (Cascais station, São João) are kerbs beside no carriageway
    out.add("share of kerb vertices on the edge of a carriageway", round(1 - far / max(count, 1), 5), 0.999, spots, low=True)

    # ---- stage tables: junction areas, coast
    t = stage / "streets" / "junctions.parquet"
    if t.exists():
        tab = table.load(t)
        area = shapely.buffer(tab["geom"][tab["degree"] >= 3], -0.4)
        spots = []
        for (M, X) in marks(v):                                     # marks of a bridge lie over the junctions below
            X = X[w.ground[M["edge"]]]
            a, b = shapely.STRtree(area).query(X, predicate="intersects")
            hit = np.unique(a[shapely.length(shapely.intersection(X[a], area[b])) > 0.3])
            spots += [tuple(c) for c in centre(X[hit])]
        out.add("marks in a junction area", len(spots), 0, spots)
    t = stage / "terrain_base" / "coastline.parquet"
    if t.exists():
        shore = table.load(t)["geometry"]
        seg = shapely.linestrings(raster.zero_contour(v.H))
        pts = np.concatenate([shapely.line_interpolate_point(x, np.arange(0.0, x.length, 5.0)) for x in shore])
        d = shapely.STRtree(seg).query_nearest(pts, return_distance=True, all_matches=False)[1]
        xy = np.column_stack([shapely.get_x(pts), shapely.get_y(pts)])
        out.add("waterline to the mapped coast, mean m", round(float(d.mean()), 3), 1.0)
        far = d > 4
        out.add("waterline to the mapped coast, 95th percentile m", round(float(np.percentile(d, 95)), 3), 3.0, xy[far][::max(1, int(far.sum() // 30))])
        soft = np.isin(painted(v, xy), [v.id["surface"][n] for n in ("sand", "dune")])
        if soft.any():
            out.add("the same on sand, mean m", round(float(d[soft].mean()), 3), 0.5)
            out.add("the same on sand, 95th percentile m", round(float(np.percentile(d[soft], 95)), 3), 1.0, xy[soft & (d > 2)])
    return out


def decks_and_terrain(w, out):
    """Road and rail decks over their whole length: ground through the surface, ends in the air, grades."""
    v, K = w.v, w.K
    kinds, ends = [e["name"] for e in K["deckKind"]], [e["name"] for e in K["deckEnd"]]
    limit = np.array([e.get("gradeMax") or 0.04 for e in K["roadClass"]])
    through, metres, most, air, steep = [], 0, 0.0, [], []
    for _, _, kind, width, end, edge, P, y in v.D:
        if kinds[kind] not in ("road", "rail"):
            continue
        P, y = P / 10, np.asarray(y, float) / 10
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
        s = np.arange(0.0, cum[-1], 1.0)
        at = lambda s: np.column_stack([np.interp(s, cum, P[:, k]) for k in (0, 1)])
        d = at(s + 0.5) - at(np.maximum(s - 0.5, 0))
        n = np.column_stack([-d[:, 1], d[:, 0]]) / np.maximum(np.hypot(*d.T), 1e-6)[:, None] * (width / 20 - 0.3)
        c, top = at(s), np.interp(s, cum, y)
        up = np.max([w.h(c + f * n) for f in (-1, 0, 1)], axis=0) - top
        metres, most = metres + len(s), max(most, float(up.max()))
        through += c[up > THROUGH].tolist()
        for state, k in ((end & 3, 0), (end >> 2 & 3, -1)):
            if ends[state] == "free":
                rise = y[k] - max(0.0, float(w.h(P[[k]])[0]))
                if rise > IN_AIR:
                    air.append(P[k])
        grade = abs(y[-1] - y[0]) / cum[-1]
        if cum[-1] > 15 and grade > (limit[w.cls[edge]] if kinds[kind] == "road" else 0.04) + STEEPER:
            steep.append(c[len(c) // 2])
    out.add(f"metres of deck with terrain more than {THROUGH} m above the surface", len(through), 0, through)
    print(f"       {metres} m of road and rail deck looked at, the terrain stands {most:.2f} m above the surface at most")
    out.add(f"road or rail decks that end more than {IN_AIR:g} m above the ground or the sea", len(air), 0, air)
    out.add("road or rail decks steeper than their class allows", len(steep), 0, steep)


def still_water(w, out):
    """Pools and ponds are basins with one level: the ground along the rim has to be level too."""
    v, tilt, at = w.v, [], []
    want = [v.id["surface"][n] for n in ("water", "pool")]
    for k in sorted(v.S):
        cls, polys = v.S[k]
        for g in _metres(polys[np.isin(cls, want)]) if len(polys) else ():
            h = w.h(shapely.get_coordinates(shapely.segmentize(g, 1.0)))
            tilt.append(float(np.ptp(h))), at.append(shapely.get_coordinates(g.centroid)[0])
    tilt, at = np.array(tilt), np.array(at)
    out.add(f"pools and ponds whose rim falls more than {RIM} m", int((tilt > RIM).sum()), 0, at[tilt > RIM])
    print(f"       {len(tilt)} pools and ponds, {(tilt > 0.2).sum()} of them fall more than 0.2 m, {tilt.max():.2f} m at most")


def painted(v, q, cover=True):
    """Class of the topmost polygon at points (m); where there is none the cover class, or -1."""
    P = np.round(q * 10, 3)
    ix, iz, _ = v.cell(P[:, 0], P[:, 1])
    G, W = v.m["grid"], v.m["world"]
    j = np.clip(np.floor((q[:, 1] - W["zMin"]) / G["step"] + 0.5), 0, G["h"] - 1).astype(int)
    i = np.clip(np.floor((q[:, 0] - W["xMin"]) / G["step"] + 0.5), 0, G["w"] - 1).astype(int)
    got = v.cover[j, i].astype(int) if cover else np.full(len(q), -1)
    key = ix * 1000 + iz
    for k in np.unique(key):
        cls, polys = v.S.get((int(k // 1000), int(k % 1000)), ((), ()))
        if not len(polys):
            continue
        at = np.flatnonzero(key == k)
        a, b = shapely.STRtree(polys).query(shapely.points(P[at]), predicate="intersects")
        top = np.full(len(at), -1)
        np.maximum.at(top, a, b)
        got[at[top >= 0]] = np.asarray(cls)[top[top >= 0]]
    return got


def kerb_points(v):
    for name, L in v.kerbLines.items():
        yield L.p.astype(float), name


def marks(v):
    """Marks as lines or bands, shrunk a little, in metres."""
    R = v.R
    for c in v.markCols:
        e, s0, s1, o0, o1 = c["edge"], c["s0"] / 10, c["s1"] / 10, c["o0"] / 10, c["o1"] / 10
        n = np.maximum(5, np.ceil((s1 - s0) / 3).astype(int) + 1)               # points per mark, at most 3 m apart
        E = np.repeat(np.arange(len(e)), n)
        t = (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)) / (n[E] - 1)
        band = np.array([k["shape"] for k in v.m["classes"]["markType"]])[c["type"]] == "band"
        o = np.where(band[E], ((o0 + o1) / 2)[E], o0[E] + (o1 - o0)[E] * t)
        f = s0[E] + (s1 - s0)[E] * t
        own, E = E, e[E]
        P = R.at(E, f) / 10
        d = R.at(E, np.minimum(f + 0.5, R.length[E])) / 10 - R.at(E, np.maximum(f - 0.5, 0)) / 10
        n = np.column_stack([-d[:, 1], d[:, 0]]) / np.maximum(np.hypot(*d.T), 1e-6)[:, None]
        yield c, shapely.linestrings(P + n * o[:, None], indices=own)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("root", nargs="?", default=str(paths.DATA))
    ap.add_argument("--stage-dir", default=str(paths.STAGE_OUT))
    ap.add_argument("--all", action="store_true", help="list every place")
    ap.add_argument("--json", help="write the figures to this file")
    a = ap.parse_args()
    out = run(a.root, Path(a.stage_dir), a.all)
    if a.json:
        Path(a.json).write_text(json.dumps(out.out, indent=1) + "\n")
    print(f"{len(out.failed)} of {len(out.out)} checks failed" if out.failed else f"all {len(out.out)} checks passed")
    return 1 if out.failed else 0


if __name__ == "__main__":
    sys.exit(main())

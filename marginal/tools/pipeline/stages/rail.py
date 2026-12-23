"""The railway: whole tracks with heights, stations, ballast, platforms. Outputs: rail.md."""
import json

import numpy as np
import shapely

from common import geom, records, table, world
from common.stage import check

NAME = "rail"
DEPS = ["fetch", "roads", "grade", "buildings"]
OPTIONAL = []
OVERRIDES = []

MAIN = "Linha de Cascais"
HALF_BALLAST = 2.4                 # m from the centreline; gaps under 3 m between tracks are filled
CLEAR = 1.65                       # m from a centreline to the platform edge
NEAR = 3.4                         # m: a platform side this close to a centreline is where trains stop
EDGE_WIDTHS = (3.0, 2.4, 1.8, 1.2, 0.8)   # raised strip along the platform edge
FENCE = 1.4                        # m


def joined(rows, geoms, heights):
    """Join pieces end to end into lines with heights. Pieces share end points exactly."""
    left = {i: np.column_stack([shapely.get_coordinates(geoms[i]), heights[i]]) for i in rows}
    out = []
    while left:
        i = min(left)
        line, used = left.pop(i), [i]
        grown = True
        while grown:
            grown = False
            for j in sorted(left):
                p = left[j]
                for q in (p, p[::-1]):
                    if np.hypot(*(q[0, :2] - line[-1, :2])) < 0.05:
                        line = np.vstack([line, q[1:]])
                    elif np.hypot(*(q[-1, :2] - line[0, :2])) < 0.05:
                        line = np.vstack([q[:-1], line])
                    else:
                        continue
                    used.append(j)
                    del left[j]
                    grown = True
                    break
                if grown:
                    break
        out.append((min(used), line))
    return out


def tracks(ctx):
    r, g = table.load(ctx.dep("roads") / "rail.parquet"), table.load(ctx.dep("grade") / "rail.parquet")
    names = [r["name"][i] or "" for i in g["row"]]
    out = []
    for group in sorted({n for n in names if n.startswith(MAIN)}):
        lines = joined([k for k, n in enumerate(names) if n == group], g["geom"], g["y"])
        lines.sort(key=lambda t: -len(t[1]))
        check(len(lines) == 1 or geom.cumlen(lines[1][1][:, :2])[-1] < 300, f"{group} is not one line")
        for k, (_, line) in enumerate(lines):
            out.append((f"main/{group.split(' - ')[-1]}" + (f"/{k}" if k else ""), line))
    for k, (first, line) in enumerate(joined([k for k, n in enumerate(names) if not n.startswith(MAIN)], g["geom"], g["y"])):
        out.append((f"siding/{g['key'][first]}", line))
    decks = g["geom"][g["deck"].astype(bool)]
    return out, decks


def platforms(ctx, lines):
    inf = geom.load_raw(ctx.raw("base_infrastructure"), ["class", "names"])
    area = shapely.get_dimensions(inf["geometry"]) == 2
    p = shapely.make_valid(inf["geometry"][(inf["class"] == "platform") & area])
    p = p[shapely.distance(p, lines) < 6]
    space = shapely.buffer(lines, CLEAR, quad_segs=4)
    p = geom.polygons([shapely.union_all(shapely.set_precision(shapely.difference(p, space), 0.1), grid_size=0.1)])
    p = p[shapely.area(p) > 15]
    s = np.isin(inf["class"].astype(str), ("railway_station", "railway_halt"))
    stops = [((inf["names"][i] or {}).get("primary"), inf["geometry"][i]) for i in np.flatnonzero(s)]
    check(all(n for n, _ in stops), "a station without a name")
    return p, sorted(stops, key=lambda t: t[1].x)


def edges_of(platform, lines):
    """The parts of the outline along a track as (line with the platform on its left, width)."""
    ring = shapely.LineString(shapely.orient_polygons(platform).exterior.coords)       # x, z frame: interior on one fixed side
    part = shapely.intersection(ring, shapely.buffer(lines, NEAR, cap_style="flat"))
    part = shapely.line_merge(part) if part.geom_type == "MultiLineString" else part
    out = []
    for line in shapely.get_parts(part):
        if line.geom_type != "LineString" or line.length < 12:
            continue
        line = line.simplify(0.15)
        mid = geom.cumlen(np.asarray(line.coords))[-1] / 2
        q, d = geom.point_at(np.asarray(line.coords), mid), geom.direction_at(np.asarray(line.coords), mid)
        left = np.array([d[1], -d[0]])                                     # left of travel is (dz, -dx)
        if not platform.buffer(0.05).contains(shapely.Point(q + 0.4 * left)):
            line = line.reverse()
        for w in EDGE_WIDTHS:
            # the left in the world frame is the right hand of shapely's x, y frame
            strip = shapely.buffer(line, -w, single_sided=True, join_style="mitre")
            if shapely.intersection(strip, platform).area > 0.94 * strip.area:
                out.append((line, w, strip))
                break
    return out


def run(ctx):
    rows, decks = tracks(ctx)
    geoms = np.array([shapely.LineString(c[:, :2]) for _, c in rows], dtype=object)
    records.write(ctx, "rail_tracks", {"key": [k for k, _ in rows], "geom": geoms, "y": [c[:, 2].tolist() for _, c in rows]})
    lines = shapely.union_all(geoms)
    plats, stops = platforms(ctx, lines)

    st = {"track": [], "s": [], "name": []}
    for name, p in stops:
        at = [q for q in plats if q.distance(p) < 160]
        centre = shapely.union_all(at).centroid if at else p
        check(bool(at), f"station {name} has no platform")
        for (key, _), g in zip(rows, geoms):
            if key.startswith("main/") and g.distance(centre) < 40:
                st["track"].append(key)
                st["s"].append(float(g.project(centre)))
                st["name"].append(name)
    records.write(ctx, "rail_stations", st)

    ground = shapely.difference(lines, shapely.buffer(shapely.union_all(decks), 0.05, cap_style="flat"))
    bed = shapely.buffer(ground, HALF_BALLAST, cap_style="flat", quad_segs=3)
    bed = bed.buffer(1.5, quad_segs=2).buffer(-1.5, quad_segs=2)
    whole = shapely.union_all(plats)
    bed = shapely.intersection(shapely.difference(bed, whole), world.rect(8))
    bed = geom.polygons(shapely.set_precision(shapely.simplify(bed, 0.1), 0.1))
    kerb, width, strips = [], [], []
    for p in plats:
        done = shapely.Polygon()
        for line, w, strip in edges_of(p, lines):
            while w > 1.2 and shapely.intersection(strip, done).area > 1:   # an island platform: two strips side by side
                w = round(w - 0.6, 1)
                strip = shapely.buffer(line, -w, single_sided=True, join_style="mitre")
            if shapely.intersection(strip, done).area > 1:
                continue
            done = done.union(strip)
            kerb.append(line)
            width.append(w)
            strips.append(strip)
    strips = geom.polygons(shapely.make_valid(np.array(strips, dtype=object)))
    polys = np.concatenate([bed, plats, strips])
    cls = ["ballast"] * len(bed) + ["concrete"] * len(plats) + ["pavement"] * len(strips)
    records.write(ctx, "surf", {"geom": polys, "cls": cls})
    records.write(ctx, "kerbs", {"geom": kerb, "width": width})

    # a fence behind each platform, open wherever a way, a street or a building meets it
    ways = table.load(ctx.dep("roads") / "ways.parquet")["geom"]
    streets = table.load(ctx.dep("roads") / "edges.parquet")
    houses = table.load(ctx.dep("buildings") / "footprints.parquet")["geom"]
    fences = []
    for p in plats:
        near = ways[shapely.distance(ways, p) < 1.0]
        if not len(near):
            continue                                                       # no known access: leave it open
        k = shapely.distance(streets["geom"], p) < 8
        block = [shapely.buffer(near, 2.5), shapely.buffer(houses[shapely.distance(houses, p) < 2], 1.0),
                 shapely.buffer(streets["geom"][k], streets["width"][k] / 2 + 0.5), shapely.buffer(plats[plats != p], 2.0)]
        back = shapely.LineString(p.buffer(-0.15, join_style="mitre").exterior.coords) if p.buffer(-0.15).geom_type == "Polygon" else p.exterior
        back = shapely.difference(back, shapely.union_all(np.concatenate(block)))
        back = shapely.difference(back, shapely.buffer(lines, NEAR + 1.6))
        back = shapely.line_merge(back) if back.geom_type == "MultiLineString" else back
        fences += [g for g in shapely.get_parts(back) if g.geom_type == "LineString" and g.length > 5]
    records.write(ctx, "barriers", {"geom": fences, "type": ["fence"] * len(fences), "height": [FENCE] * len(fences)})

    main = [g.length for (k, _), g in zip(rows, geoms) if k.startswith("main/")]
    check(len(main) == 2, f"{len(main)} main tracks instead of 2")
    check(len(set(st["name"])) == len(stops) and len(st["name"]) == 2 * len(stops), "a station is not on both tracks")
    stats = {"tracks": {k: round(float(g.length), 1) for (k, _), g in zip(rows, geoms)}, "platforms": len(plats),
             "platform_edges_m": round(float(sum(g.length for g in kerb)), 1), "fences_m": round(float(sum(g.length for g in fences)), 1),
             "ballast_m2": round(float(shapely.area(bed).sum())),
             "stations": [f"{n} {t} {s:.1f}" for n, t, s in zip(st["name"], st["track"], st["s"])]}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False), encoding="utf-8")
    ctx.log(f"{len(rows)} tracks, {len(stops)} stations, {len(plats)} platforms, {len(kerb)} platform edges, {len(fences)} fences")

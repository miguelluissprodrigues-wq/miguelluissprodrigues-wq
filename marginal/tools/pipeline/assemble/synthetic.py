"""A small invented world that exercises every section: 3000 × 1000 m, 6 × 2 tiles, two
far chunks. `write_stages(root)` writes the stage outputs a real run would have; the
self-test assembles them. Tile borders x = −1000 + 500k, z = 0; quadrant lines every 250 m.
"""
import math

import numpy as np
from shapely import LineString, MultiPolygon, Point, Polygon, box

from common import classes, records

from .spec import Spec

SPEC = Spec(name="synthetic", x_min=-1000, x_max=2000, z_min=-500, z_max=500, backdrop=(64, -3500, -4000, 8000))
SHORE = 302.5


def terrain():
    g = SPEC.grid
    X, Z = np.meshgrid(g.xs(), g.zs())
    d, e = np.abs(X - 300), np.abs(Z + 200)
    rx = np.interp(d, [0, 10, 15, 20, 110], [0, 0, 1, 1, 0])
    rz = np.interp(e, [0, 7.5, 22.5], [1, 1, 0])
    land = Z < SHORE
    h = np.where(land, 1 + 0.02 * (SHORE - Z) + 7 * rx * rz, -np.minimum(15, 0.4 + 0.04 * (Z - SHORE)))
    return h.astype(np.float32), ~land


def ground(z):
    return 1 + 0.02 * (SHORE - z)


def table(cols, rows):
    names = cols.split()
    return {n: [r[i] for r in rows] for i, n in enumerate(names)}


def stage_tables():
    """{stage: {section: table}}."""
    s = {}
    # ---- roads: a main road (z = −200) over a street (x = 300), a ring, a circuit
    top = ground(-200) + 7                                   # 18.05 m at the bridge ends + embankment
    ring = [(-300 + 15 * math.sin(math.radians(a)), 100 - 15 * math.cos(math.radians(a))) for a in range(0, 360, 30)]
    north, west, south, east = ring[0], ring[9], ring[6], ring[3]
    N = {"W": (-1000, -200), "A": (-300, -200), "B": (285, -200), "C": (315, -200), "D": (800, -200), "E": (2000, -200),
         "F": (800, 100), "G": (300, -450), "H": (300, 50), "Rn": north, "Rw": west, "Rs": south, "Re": east,
         "S": (-300, 200), "T": (1100, 100), "K1": (1500, -400), "K2": (1700, -400), "P": (900, 250)}
    edges = [   # key a b via cls name lf lb speed width flags level y
        ("m1", "W", "A", [], "primary", "Avenida Um", 2, 1, 50, 10.5, "", 0, None),
        ("m2", "A", "B", [], "primary", "Avenida Um", 1, 1, 50, 7, "", 0, None),
        ("m3", "B", "C", [], "primary", "Avenida Um", 1, 1, 50, 7, "bridge", 1, [top, top]),
        ("m4", "C", "D", [(500, -198.04)], "primary", "Avenida Um", 1, 1, 50, 7, "", 0, None),
        ("m5", "D", "E", [], "primary", "Avenida Um", 1, 1, 50, 7, "", 0, None),
        ("s1", "A", "Rn", [(-310, -100), (-309.96, -99.98), (-312.34, -7.77), (-303, 40)], "residential", "Rua Dois", 1, 1, 40,
         6, "", 0, None),
        ("s2", "G", "H", [], "residential", "Rua Três", 1, 1, 40, 6, "deadEnd", 0, None),
        ("s3", "D", "F", [], "residential", "Rua Quatro", 1, 1, 40, 6, "", 0, None),
        ("s4", "F", "T", [], "residential", None, 1, 0, 30, 4, "deadEnd", 0, None),
        ("s5", "S", "Rs", [], "residential", "Rua Dois", 1, 1, 40, 4.5, "narrow deadEnd", 0, None),
        ("s6", "F", "P", [(850, 180)], "service", None, 1, 1, 20, 4, "private garage", 0, None),
        ("a_c1", "K1", "K2", [(1600, -450)], "circuit", None, 2, 0, 0, 12, "circuit", 0, None),
        ("a_c2", "K2", "K1", [(1600, -350)], "circuit", None, 2, 0, 0, 12, "circuit", 0, None),
    ]
    for i, (a, b) in enumerate((("Rn", "Rw"), ("Rw", "Rs"), ("Rs", "Re"), ("Re", "Rn"))):   # anticlockwise from above
        k = [0, 9, 6, 3][i]
        edges.append((f"r{i}", a, b, [ring[(k - 1) % 12], ring[(k - 2) % 12]], "residential", "Rotunda", 1, 0, 30, 6,
                      "roundabout", 0, None))
    geom = {e[0]: LineString([N[e[1]], *e[3], N[e[2]]]) for e in edges}
    g = {"road_nodes": table("key x z flags", [(k, *v, "garage" if k == "P" else "") for k, v in N.items()]),
         "road_edges": {"key": [e[0] for e in edges], "seg": [e[0] for e in edges], "t0": [0.0] * len(edges),
                        "a": [e[1] for e in edges], "b": [e[2] for e in edges], "geom": [geom[e[0]] for e in edges],
                        **{c: [e[4 + i] for e in edges] for i, c in enumerate(
                            "cls name lanes_f lanes_b speed width flags level y".split())}},
         "road_turns": table("from_edge from_dir to_edge to_dir", [("m4", 0, "s3", 0)]),
         "road_controls": table("edge dir s kind", [
             ("s1", 0, geom["s1"].length - 2, "giveWay"), ("s5", 0, 82.0, "giveWay"), ("s1", 1, 5.0, "stop")]),
         "road_signals": table("key kind node crossing", [("j", "junction", "D", None), ("x", "crossing", None, "c2")]),
         "road_signal_approaches": table("signal edge dir group", [("j", "m4", 0, 0), ("j", "m5", 1, 0), ("j", "s3", 1, 1)]),
         "road_crossings": table("key edge s flags", [("c1", "m2", 100.0, "marked"), ("c2", "m2", 300.0, "marked"),
                                                      ("c3", "s1", 50.0, "synthetic")]),
         "road_bus_stops": table("edge s flags", [("m2", 150.0, "shelter"), ("m5", 20.0, "left")])}
    s["graph_roads"] = g
    # ---- paths
    p = {"n1": (-200, -205), "n2": (-200, -195), "n3": (-100, -205), "n4": (230, -100), "n5": (270, -100), "n6": (226, -100),
         "n7": (600, 303), "n8": (600, 380)}
    line = lambda a, b, *via: LineString([p[a], *via, p[b]])
    s["graph_paths"] = {
        "path_nodes": table("key x z", [(k, *v) for k, v in p.items()]),
        "path_edges": table("a b geom kind width crossing y", [
            ("n2", "n1", line("n2", "n1"), "crossing", 3.0, "c1", None),
            ("n1", "n3", line("n1", "n3", (-150, -204.4)), "pavement", 1.8, None, None),
            ("n5", "n4", line("n5", "n4"), "path", 3.0, None, [20.0, 21.0]),
            ("n6", "n4", line("n6", "n4"), "steps", 2.0, None, [9.05, 21.0]),
            ("n7", "n8", line("n7", "n8"), "path", 2.5, None, [1.2, 1.2])])}
    # ---- streets: strips, a kerb over a tile border and a quadrant line, an island loop
    strip = lambda k: geom[k].buffer(next(e[9] for e in edges if e[0] == k) / 2, cap_style="flat")
    kerbs = [(LineString([(-290, -203.5), (-10, -203.5), (90.06, -203.44)]), 2.0),
             (LineString([(-140, 206), (-140, 210), (-128, 210), (-128, 206), (-140, 206)]), 1.6)]

    def ribbon(k, w):
        c = list(k.coords)
        if k.is_ring:
            return Polygon(c)                                   # a small island: pavement all over
        return Polygon(c + [(x, z - w) for x, z in c[::-1]])
    s["streets"] = {"surf": table("geom cls exact", [*[(strip(k), "asphalt", False) for k in geom if k[0] in "msr"],
                                                     *[(strip(k), "track", False) for k in ("a_c1", "a_c2")],
                                                     *[(ribbon(k, w), "pavement", True) for k, w in kerbs]]),
                    "kerbs": table("geom width", kerbs)}
    # ---- surfaces: a hole, a multipolygon over many tiles, a sliver, a hole that touches its shell
    plaza = Polygon([(-120, 20), (-60, 20), (-60, 80), (-90, 95), (-120, 80)], [[(-100, 40), (-96, 40), (-96, 44), (-100, 44)]])
    touching = Polygon([(100, 100), (160, 100), (160, 140), (100, 140)], [[(100.02, 110), (120, 110), (120, 130), (100.02, 130)]])
    s["surfaces"] = {"surf": table("geom cls", [
        (plaza, "plaza"), (touching, "lawn"),
        (MultiPolygon([box(-1000, 270, 700, SHORE), box(750, 260, 2000, SHORE)]), "sand"),
        (Point(500, 0).buffer(12), "garden"),                      # around a tile corner
        (box(504, -60, 530, -40), "meadow"),                      # in the margin of tile 2_0 only from outside
        (Polygon([(10, 10), (30, 10.02), (10, 10.04)]), "dirt")])}       # vanishes on the grid
    # ---- buildings
    def b(key, mass, geom_, kind, floors, height, roof, palette, style, flags="", party=None):
        n = len(geom_.exterior.coords) - 1 + sum(len(r.coords) - 1 for r in geom_.interiors)
        f = [False] * n if party is None else party
        assert len(f) == n
        return key, mass, geom_, kind, floors, height, roof, palette, style, flags, f
    # shapely.box starts at (xmax, zmin) and runs (xmax, zmax), (xmin, zmax), (xmin, zmin): edges east, south, west, north
    EAST, WEST = [True, False, False, False], [False, False, True, False]
    round_ = Point(150, 200).buffer(14, quad_segs=10)             # 40 vertices: a second party word
    half = Polygon([(x, z) for x, z in round_.exterior.coords[:-1]])
    rows = [
        b("b:1", "b:m1", box(-12, 60, -2, 72), "terrace", 2, 6.0, "gable", "yellow", "traditional", "shop", EAST),
        b("b:2", "b:m1", box(-2, 60, 8, 72), "terrace", 2, 6.0, "gable", "yellow", "traditional", "",
          [True, False, True, False]),
        b("b:3", "b:m1", box(8, 60, 11, 72), "terrace", 1, 2.6, "flat", "yellow", "blank", "annex", WEST),
        b("b:4", "b:m2", Polygon(box(-700, -420, -660, -380).exterior, [box(-690, -410, -670, -390).exterior]),
          "civic", 2, 7.8, "hip", "stone", "stone"),
        b("b:5", "b:m3", box(960, -60, 1580, -30), "industrial", 1, 7.0, "shed", "metal", "industrial"),     # 620 m long
        b("b:6", "b:m4", half, "apartments", 5, 15.0, "parapet", "salmon", "balconies", "",
          [i == 39 for i in range(40)]),
        b("b:8", "b:m5", box(420, -330, 426, -318), "canopy", 0, 3.5, "flat", "concrete", "blank"),
    ]
    a, c = np.array(half.exterior.coords)[39], np.array(half.exterior.coords)[0]
    out = np.array([c[1] - a[1], a[0] - c[0]])
    mid = (a + c) / 2 - np.array([150, 200])
    out = out / np.hypot(*out) * (1 if out @ mid > 0 else -1) * 6
    rows.append(b("b:7", "b:m4", Polygon([a, c, c + out, a + out]), "apartments", 5, 15.0, "parapet", "salmon", "balconies",
                  "", [True, False, False, False]))
    cols = "key mass geom kind floors height roof palette style flags party"
    s["buildings"] = {"bld": table(cols, rows)}
    s["buildings_heights"] = {"bld_base": table("key base height", [("b:1", 5.55, None), ("b:4", 14.0, 8.2)])}
    s["landmark_link"] = {"bld_link": table("mass landmark", [("b:m2", "casa")])}
    s["far_buildings"] = {"far": table("mass geom base height tone area", [
        ("b:m1", box(-12, 60, 11, 72), 5.55, 7.0, "yellow", 276.0), ("b:m2", box(-700, -420, -660, -380), 14.0, 9.5, "stone", 1200.0),
        ("b:m3", box(960, -60, 1580, -30), 6.9, 7.5, "metal", 18600.0),
        ("b:m5", Polygon([(420.4, -330.4), (421.3, -330.4), (421.3, -300.3)]), 11.0, 3.5, "concrete", 72.0),
        ("b:m4", half.simplify(4), 3.0, 15.0, "salmon", 610.0)])}
    # ---- places
    s["places"] = {
        "bld": table("key mass geom kind floors height roof palette style venue", [
            ("p:kiosk", "p:kiosk", box(-80, 30, -76, 36), "kiosk", 1, 2.8, "flat", "white", "plain", "venue.kiosk")]),
        "props": table("type x z heading anchor", [("table", -74, 32, 0, "venue.kiosk"), ("table", -74, 35, -90, "venue.kiosk")]),
        "zones": table("name kind x z geom", [
            ("Concelho", "county", 0, 0, box(-9000, -9000, 9000, 9000)),
            ("Vila", "locality", -300, 0, box(-900, -400, 400, 290)),
            ("Alto", "neighbourhood", -600, -300, MultiPolygon([
                Polygon(box(-800, -450, -500, -250).exterior, [box(-700, -300, -650, -280).exterior]), box(-450, -450, -400, -400)])),
            ("Baía", "neighbourhood", 1500, 200, None)]),
        "landmarks": table("id kind name x z radius", [("praia", "beach", "Praia da Vila", 0, 285, 150),
                                                       ("casa", "hospital", "", -680, -400, 30)]),
        "facilities": table("kind x z heading", [("beach", 0, 268, 180), ("carPark", 900, 10, 359.7), ("beach", 40, 268, 180)]),
        "anchors": table("id type x z heading y", [
            ("venue.kiosk", None, -78, 33, 0, None), ("spawn.default", None, -90, 60, 215.4, None),
            ("meet.square", "square", -110, 70, 0, None), ("activity.bridge", None, 300, -200, 90, top),
            ("respawn.police", None, 1500, 100, 10, None), ("meet.dunes", "carpark", 1990, 480, 0, None)])}
    # ---- decks
    s["grade"] = {"decks": table("geom y kind width end_a end_b edge", [
        (LineString([(280, -200), (320, -200)]), [top, top], "road", 9.0, "abutment", "abutment", "m3"),
        (LineString([(230, -100), (270, -100)]), [21.0, 20.0], "foot", 3.0, "stairs", "stairs", None),
        (LineString([(600, 303), (600, 380)]), [1.2, 1.2], "pier", 2.5, "abutment", "free", None)])}
    # ---- rail
    track = LineString([(1200, -500), (1210.07, -260.03), (1260, -120), (1400, 140)])
    s["rail"] = {"rail_tracks": table("key geom y", [("t", track, [17.0, 12.2, 9.4, 4.25])]),
                 "rail_stations": table("track s name", [("t", 300.0, "Alto")]),
                 "surf": table("geom cls", [(track.buffer(2.5, cap_style="flat"), "ballast")])}
    # ---- marks: every type
    M = [("centreDashed", "m2", 10, 90, 0, 0, 0), ("centreDashed", "m2", 110, 575, 0, 0, 0), ("centreSolid", "m3", 0, 30, 0, 0, 0),
         ("doubleSolid", "m1", 600, 690, -1.75, -1.75, 0), ("laneDashed", "m1", 0, 690, 1.75, 1.75, 0),
         ("edgeLine", "m1", 0, 690, 5.1, 5.1, 0), ("edgeLine", "m4", 20, 400, 3.3, 3.0, 0),
         ("stopLine", "m4", 470, 470.5, 0, 3.5, 0), ("giveWayLine", "s5", 81.4, 82, 0, 2.2, 0),
         ("zebra", "m2", 98, 102, -3.5, 3.5, 0), ("busBox", "m2", 144, 156, 0.5, 3.5, 0),
         ("arrowStraight", "m4", 440, 440, 1.75, 1.75, 0), ("arrowLeft", "m5", 40, 40, -1.75, -1.75, 1),
         ("arrowRight", "s3", 20, 20, -1.5, -1.5, 1), ("arrowStraightLeft", "m2", 550, 550, 1.75, 1.75, 0),
         ("arrowStraightRight", "m1", 650, 650, 3.5, 3.5, 0)]
    s["marks"] = {"marks": table("type edge s0 s1 o0 o1 dir", M)}
    # ---- points
    species, rng = classes.names("treeSpecies"), np.random.default_rng(7)
    s["trees"] = {"trees": {"x": np.round(rng.uniform(-990, 1990, 300), 3), "z": np.round(rng.uniform(-490, 250, 300), 3),
                            "species": [species[i % len(species)] for i in range(300)],
                            "scale": rng.uniform(0.6, 1.4, 300)}}
    s["props"] = {"props": table("type x z heading y signal group", [
        ("lamp", 300, -204, 180, top, None, None), ("lamp", 0, -206, 180, None, None, None),
        ("lamp", 249.97, 0, 359.6, None, None, None),              # rounds onto a quadrant line and onto 0°
        ("signal", 794, -194, 270, None, "j", 0), ("signal", 806, -190, 0, None, "j", 1),
        ("signalPed", 0, -195, 0, None, "x", 2), ("signStop", -304, -190, 0, None, None, None),
        ("boat", 604, 340, 180, 0.0, None, None), ("bench", 2000, 500, 0, None, None, None)])}
    s["barriers"] = {"barriers": table("geom type height", [
        (LineString([(-600, -50), (-400, 50), (-380, 260)]), "wall", 1.8),
        (LineString([(-20, -20), (20, -20), (20, 20), (-20, 20), (-20, -20)]), "fence", 1.6),        # loop around a corner
        (LineString([(100, 5), (130, 5), (130, 25), (100, 25), (100, 5)]), "hedge", 1.2),             # loop left whole
        (LineString([(250, -40), (250, -20), (260, -20)]), "guardRail", 0.8),                        # runs on the line
        (LineString([(249.9, 20), (260, 20)]), "gardenWall", 1.5),                                    # 0.1 m piece dropped
        (LineString([(1900, 0.5), (2100, 0.5)]), "retainingWall", 2.5)])}                             # leaves the world
    s["parking"] = {"parking": table("kind x z heading y", [
        ("bay", 880, 20, 0, None), ("bay", 882.4, 20, 180, None), ("kerb", 296, -198.0, 90, top), ("taxi", 0, 0, 45, None),
        ("private", -500, 0, 45, None), ("moto", 10, 40, 720, None)])}
    return s


def write_stages(root, tables=None):
    """Write all stage directories under root; returns {stage: path}."""
    dirs = {}

    def out(name):
        dirs[name] = root / name
        dirs[name].mkdir(parents=True, exist_ok=True)
        return dirs[name]
    h, sea = terrain()
    np.save(out("terrain_base") / "height.npy", h)
    np.save(out("terrain_base") / "sea.npy", sea)
    S = classes.ids("surface")
    cover = np.where(sea, S["sea"], S["ground"])
    cover[:60, :100] = np.where(sea[:60, :100], S["sea"], S["forest"])
    np.save(out("cover") / "cover.npy", cover.astype(np.uint8))
    n = SPEC.backdrop[0]
    b = np.linspace(-200, 500, n * n).reshape(n, n)[::-1].astype(np.float32)
    np.save(out("backdrop") / "height.npy", b)
    np.save(out("backdrop") / "land.npy", b > 0)
    for stage, sections in (tables or stage_tables()).items():
        for sec, t in sections.items():
            records.write(out(stage), sec, t)
    return dirs

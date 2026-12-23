"""Record tables: what a pipeline stage hands to `assemble`.

The contract is tools/pipeline/RECORDS.md; the schemas below are its source (the
column tables of that file are printed by `python -m tools.pipeline.common.records`).

    from common import records
    records.write(ctx, "trees", {"x": xs, "z": zs, "species": names, "scale": s})
    t = records.read(ctx.dep("graph_roads"), "road_edges")      # dict of columns

A table is a dict {column: sequence}, all sequences equally long. `write` checks every
column (name, type, range, class names, no NaN, geometry type) and raises RecordError
naming the section, the column and the first bad rows. One file per section and stage:
`<stage out>/records/<section>.parquet`, byte-identical for identical input.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import shapely

from . import classes, world


class RecordError(ValueError):
    """A stage handed over a table that breaks RECORDS.md."""


def class_names(enum):
    """Names of an enumeration of overrides/classes.json, in id order."""
    return classes.names(enum)


# ---------------------------------------------------------------- schema

@dataclass(frozen=True)
class Col:
    name: str
    type: str           # polygon line str enum flags float int bool floats bools
    doc: str
    unit: str = ""
    opt: bool = False   # the column may be omitted
    null: bool = False  # single values may be None / NaN (implied by opt)
    enum: str = ""      # for enum and flags: the enumeration of classes.json
    lo: float | None = None
    hi: float | None = None

    @property
    def nullable(self):
        return self.opt or self.null


@dataclass(frozen=True)
class Section:
    name: str
    title: str
    supplier: str
    cols: tuple
    key: str = ""               # unique column, across all stages
    check: object = None        # extra whole-table check(table, n) → list of messages
    merge: str = "all tables are concatenated"
    notes: str = ""

    def col(self, name):
        for c in self.cols:
            if c.name == name:
                return c
        return None


def _bad(mask, msg, table, section):
    rows = np.nonzero(mask)[0]
    if len(rows) == 0:
        return []
    key = section.key or next((c.name for c in section.cols if c.type == "str"), "")
    name = lambda i: f"row {i}" + (f" ({key}={table[key][i]!r})" if key and key in table else "")
    return [f"{msg}: {len(rows)} rows, first: " + ", ".join(name(int(i)) for i in rows[:5])]


def _y_len(table, sec):
    if "y" not in table:
        return []
    n = shapely.get_num_coordinates(table["geom"])
    return _bad([y is not None and len(y) != k for y, k in zip(table["y"], n)],
                "y needs one value per vertex of geom", table, sec)


def _check_bld(t, sec):
    out = []
    g = t["geom"]
    kind = t["kind"]
    out += _bad((np.asarray(t["floors"]) == 0) != (kind == "canopy"),
                "floors is 0 exactly for kind canopy", t, sec)
    out += _bad(shapely.get_type_id(g) != 3, "a footprint is one Polygon, not a MultiPolygon", t, sec)
    annex = np.array(["annex" in f.split() for f in t.get("flags", [""] * len(g))], bool)
    out += _bad(annex & ~((np.asarray(t["floors"]) == 1) & (t["roof"] == "flat") & (t["style"] == "blank")),
                "an annex has floors 1, roof flat, style blank", t, sec)
    first = {}
    bad = np.zeros(len(g), bool)
    for i, m in enumerate(t["mass"]):
        a = (kind[i], t["palette"][i])
        b = None if annex[i] else (t["floors"][i], t["roof"][i], t["style"][i])
        a0, b0 = first.setdefault(m, (a, b))
        if a0 != a or (b is not None and b0 is not None and b0 != b):
            bad[i] = True
        if b0 is None and b is not None:
            first[m] = (a0, b)
    out += _bad(bad, "records of one mass must agree in kind and palette and (annexes aside) "
                     "in floors, roof and style", t, sec)
    if "party" in t:
        nv = shapely.get_num_coordinates(g) - 1 - shapely.get_num_interior_rings(g)
        out += _bad([p is not None and len(p) != n for p, n in zip(t["party"], nv)],
                    "party needs one value per distinct vertex: exterior, then interiors, "
                    "without the closing repeats", t, sec)
    else:
        seen = {}
        for m in t["mass"]:
            seen[m] = seen.get(m, 0) + 1
        out += _bad([seen[m] > 1 for m in t["mass"]],
                    "party may only be omitted when every mass has a single footprint", t, sec)
    if "landmark" in t and "venue" in t:
        out += _bad([a is not None and b is not None for a, b in zip(t["landmark"], t["venue"])],
                    "landmark and venue exclude each other", t, sec)
    return out


def _check_marks(t, sec):
    shapes = {e["name"]: e["shape"] for e in classes.table()["markType"]}
    sh = np.array([shapes[x] for x in t["type"]], object)
    s0, s1, o0, o1 = (t[c] for c in ("s0", "s1", "o0", "o1"))
    d = t.get("dir", np.zeros(len(s0)))
    return (_bad((sh == "line") & ~((s0 < s1) & (d == 0)), "a line mark needs s0 < s1 and dir 0", t, sec)
            + _bad((sh == "band") & ~((s0 < s1) & (o0 < o1)), "a band mark needs s0 < s1 and o0 < o1", t, sec)
            + _bad((sh == "symbol") & ~((s0 == s1) & (o0 == o1)),
                   "a symbol mark needs s1 = s0 and o1 = o0", t, sec))


def _check_nodes(t, sec):
    k = world.qk(np.column_stack([t["x"], t["z"]]), 10)
    _, inv, cnt = np.unique(k, axis=0, return_inverse=True, return_counts=True)
    return _bad(cnt[inv.reshape(-1)] > 1, "nodes that fall on the same decimetre: merge them", t, sec)


def _check_road_edges(t, sec):
    out = _y_len(t, sec) + _bad(t["a"] == t["b"], "a and b must differ: split loops with a node", t, sec)
    fl = [set(f.split()) for f in t["flags"]]
    lb = np.asarray(t["lanes_b"])
    out += _bad([("roundabout" in f) and b > 0 for f, b in zip(fl, lb)],
                "a roundabout edge has lanes_b 0", t, sec)
    out += _bad([("oneway" in f) and b > 0 for f, b in zip(fl, lb)],
                "flag oneway needs lanes_b 0", t, sec)
    out += _bad([("narrow" in f) and (a, b) != (1, 1) for f, a, b in zip(fl, t["lanes_f"], lb)],
                "flag narrow needs lanes_f = lanes_b = 1", t, sec)
    ys = t.get("y", [None] * len(fl))
    out += _bad([(("bridge" in f) or lv != 0) != (y is not None) for f, lv, y in zip(fl, t["level"], ys)],
                "y is given exactly for edges with flag bridge or level != 0", t, sec)
    return out


def _check_path_edges(t, sec):
    out = _y_len(t, sec) + _bad(t["a"] == t["b"], "a and b must differ: split loops with a node", t, sec)
    cr = t.get("crossing", [None] * len(t["a"]))
    out += _bad([k == "crossing" and c is None for k, c in zip(t["kind"], cr)],
                "an edge of kind crossing names its road_crossings key", t, sec)
    out += _bad([k not in ("crossing", "underpass") and c is not None for k, c in zip(t["kind"], cr)],
                "only crossing and underpass edges name a crossing", t, sec)
    return out


def _check_signals(t, sec):
    k = t["kind"]
    a, b = t.get("node", [None] * len(k)), t.get("crossing", [None] * len(k))
    return _bad([(x is None) != (kk != "junction") or (y is None) != (kk != "crossing")
                 for kk, x, y in zip(k, a, b)],
                "a junction signal names a node, a crossing signal names a crossing", t, sec)


def _check_props(t, sec):
    ref = {e["name"]: e["ref"] for e in classes.table()["propType"]}
    n = len(t["type"])
    s, a = t.get("signal", [None] * n), t.get("anchor", [None] * n)
    g = t.get("group", [None] * n)
    out = _bad([x is not None and ref[ty] != "signal" for ty, x in zip(t["type"], s)],
               "only signal and signalPed refer to a signal", t, sec)
    out += _bad([x is not None and ref[ty] != "anchor" for ty, x in zip(t["type"], a)],
                "only table and venueBoat refer to an anchor", t, sec)
    nog = [v is None or (isinstance(v, float) and math.isnan(v)) for v in g]
    out += _bad([(x is None) != q for x, q in zip(s, nog)], "signal and group go together", t, sec)
    return out


def _check_far(t, sec):
    g = t["geom"]
    n = shapely.get_num_coordinates(g) - 1
    return _bad((shapely.get_type_id(g) != 3) | (shapely.get_num_interior_rings(g) > 0) | (n > 8),
                "a far outline is one Polygon of at most 8 vertices without holes", t, sec)


def _check_landmarks(t, sec):
    gen = {e["name"]: e["generic"] for e in classes.table()["landmarkKind"]}
    return (_bad([gen[k] != (n == "") for k, n in zip(t["kind"], t["name"])],
                 "name is '' exactly when the kind is generic", t, sec)
            + _bad([not i or not set(i) <= set("abcdefghijklmnopqrstuvwxyz0123456789_") for i in t["id"]],
                   "ids match [a-z0-9_]+", t, sec))


def _check_anchors(t, sec):
    kinds = class_names("anchorKind")
    out = _bad([i.split(".")[0] not in kinds or len(i.split(".")) < 2
                or not set(i) <= set("abcdefghijklmnopqrstuvwxyz0123456789_.") for i in t["id"]],
               "an anchor id is <anchorKind>.<name>, [a-z0-9_.]+", t, sec)
    ty = t.get("type", ["none"] * len(t["id"]))
    return out + _bad([i.startswith("meet.") != (x not in (None, "none")) for i, x in zip(t["id"], ty)],
                      "type is given exactly for meet anchors", t, sec)


_X = (Col("x", "float", "position, east", "world m"), Col("z", "float", "position, south", "world m"))
_HEAD = Col("heading", "float", "compass bearing, clockwise from north; any range", "degrees")
_DIR = "travel direction: 0 = a→b, 1 = b→a"

SECTIONS = {s.name: s for s in (
    # ------------------------------------------------------------ tiles
    Section("surf", "surface polygons", "`streets` (carriageway, pavement), `surfaces`, `rail`, any other", (
        Col("geom", "polygon", "Polygon or MultiPolygon, holes allowed", "world m"),
        Col("cls", "enum", "surface class; never `sea`", enum="surface"),
        Col("exact", "bool", "true = already simplified, keep the vertices; default false = `assemble` "
            "simplifies to 0.15 m", opt=True),
    ), check=lambda t, s: _bad(t["cls"] == "sea", "the sea is never a polygon", t, s)),
    Section("kerbs", "raised-pavement edges", "`streets`", (
        Col("geom", "line", "the asphalt edge, **pavement on the left** of its direction `(dz, −dx)`; a kerb "
            "around an island is a closed line, counter-clockwise seen from above", "world m"),
        Col("width", "float", "pavement width", "m", lo=0.8, hi=4.0),
    ), notes="The pavement ribbon itself is handed over too, as `surf` of class `pavement`."),
    Section("marks", "road markings", "`marks`", (
        Col("type", "enum", "", enum="markType"),
        Col("edge", "str", "`road_edges.key`"),
        Col("s0", "float", "start, arc length from node a", "m", lo=0),
        Col("s1", "float", "end; equal to `s0` for a symbol", "m", lo=0),
        Col("o0", "float", "lateral offset, positive right of a→b. line: offset at `s0`; band: left edge", "m",
            lo=-20, hi=20),
        Col("o1", "float", "line: offset at `s1`; band: right edge; symbol: equal to `o0`", "m", lo=-20, hi=20),
        Col("dir", "int", _DIR + "; default 0; always 0 for lines", opt=True, lo=0, hi=1),
    ), check=_check_marks),
    Section("bld", "building footprints", "`buildings` or `buildings_heights`; venue structures from `places`", (
        Col("key", "str", "unique id of the footprint, `<stage>:<anything stable>`"),
        Col("mass", "str", "id of the mass it belongs to, `<stage>:<anything stable>`; a mass comes from one stage"),
        Col("geom", "polygon", "one Polygon, holes allowed, not cut, not clipped", "world m"),
        Col("kind", "enum", "", enum="buildingKind"),
        Col("floors", "int", "storeys above ground; 0 exactly for `canopy`", lo=0, hi=40),
        Col("height", "float", "base to eave (canopy: to the underside of the slab)", "m", lo=2, hi=150),
        Col("roof", "enum", "", enum="roofType"),
        Col("palette", "enum", "", enum="palette"),
        Col("style", "enum", "", enum="style"),
        Col("flags", "flags", "`shop annex blank`; `landmark` and `venue` follow from the two columns below",
            opt=True, enum="bldFlag"),
        Col("party", "bools", "one per distinct vertex, exterior then interiors in the order of `geom`: "
            "the edge STARTING there is a party wall. May be omitted only when no mass has two footprints", opt=True),
        Col("base", "float", "ground height; default: `bld_base`, else the lowest graded terrain under "
            "the footprint, computed by `assemble`", "m above sea", opt=True, lo=-10, hi=1200),
        Col("landmark", "str", "`landmarks.id`", opt=True),
        Col("venue", "str", "`anchors.id`", opt=True),
    ), key="key", check=_check_bld),
    Section("bld_base", "heights of footprints, once the graded terrain exists", "`buildings_heights`", (
        Col("key", "str", "`bld.key`"),
        Col("base", "float", "ground height", "m above sea", lo=-10, hi=1200),
        Col("height", "float", "replaces `bld.height`", "m", opt=True, lo=2, hi=150),
    ), key="key", merge="joined to `bld` by `key`; wins over the columns of `bld`"),
    Section("bld_link", "masses that belong to a landmark", "`landmark_link`", (
        Col("mass", "str", "`bld.mass`"),
        Col("landmark", "str", "`landmarks.id`"),
    ), key="mass", merge="joined to `bld` by `mass`: every footprint of the mass gets flag and reference"),
    Section("trees", "placed trees", "`trees`", (
        *_X, Col("species", "enum", "", enum="treeSpecies"),
        Col("scale", "float", "size relative to the species' table, 1 = 100 %", "ratio", lo=0.4, hi=2.5),
    )),
    Section("props", "point props", "`props`; venue tables and boats from `places`", (
        Col("type", "enum", "", enum="propType"), *_X, _HEAD,
        Col("y", "float", "only for props on a deck or afloat (boats: 0)", "m above sea", opt=True, lo=-10, hi=1200),
        Col("signal", "str", "`road_signals.key`, for `signal` and `signalPed`", opt=True),
        Col("group", "int", "phase group shown: 0 or 1 vehicles, 2 pedestrians", opt=True, lo=0, hi=2),
        Col("anchor", "str", "`anchors.id` of the venue, for `table` and `venueBoat`", opt=True),
    ), check=_check_props),
    Section("barriers", "walls, fences, hedges, rails", "`barriers`", (
        Col("geom", "line", "centre line; a closed line stays closed", "world m"),
        Col("type", "enum", "", enum="barrierType"),
        Col("height", "float", "above the terrain", "m", lo=0.3, hi=12),
    )),
    Section("parking", "parked-car slots", "`parking`", (
        Col("kind", "enum", "", enum="parkingKind"), *_X,
        Col("heading", "float", "where the nose points; compass bearing", "degrees"),
        Col("y", "float", "only for slots on a deck", "m above sea", opt=True, lo=-10, hi=1200),
    )),
    Section("decks", "bridge slabs, footbridges, piers", "`grade`", (
        Col("geom", "line", "centreline, abutment extensions included; one road edge per `road` deck", "world m"),
        Col("y", "floats", "top surface, one per vertex", "m above sea"),
        Col("kind", "enum", "", enum="deckKind"),
        Col("width", "float", "full width", "m", lo=1, hi=40),
        Col("end_a", "enum", "state of the first vertex's end. `cut` only where the deck goes on in another "
            "record (at a road node)", enum="deckEnd"),
        Col("end_b", "enum", "state of the last vertex's end", enum="deckEnd"),
        Col("edge", "str", "`road_edges.key`, for every `road` deck", opt=True),
    ), check=lambda t, s: _y_len(t, s)
        + _bad([(k == "road") != (e is not None) for k, e in
                zip(t["kind"], t.get("edge", [None] * len(t["kind"])))],
               "exactly the road decks name an edge", t, s)),
    # ------------------------------------------------------------ roads.json
    Section("road_nodes", "nodes of the road graph", "`graph_roads`", (
        Col("key", "str", "unique id"), *_X,
        Col("flags", "flags", "only `garage` matters; `worldEdge`, `ring`, `signal` are derived", opt=True,
            enum="nodeFlag"),
    ), key="key", check=_check_nodes),
    Section("road_edges", "edges of the road graph", "`graph_roads`", (
        Col("key", "str", "the edge key of the `roads` stage; every other section refers to it"),
        Col("seg", "str", "source segment id; first sort key of the edge order"),
        Col("t0", "float", "start fraction on the segment; second sort key", "0…1", lo=0, hi=1),
        Col("a", "str", "`road_nodes.key`"), Col("b", "str", "`road_nodes.key`"),
        Col("geom", "line", "from a to b, both ends included (within 0.1 m of the nodes)", "world m"),
        Col("cls", "enum", "", enum="roadClass"),
        Col("name", "str", "street name, or None", null=True),
        Col("lanes_f", "int", "lanes a→b", lo=1, hi=4),
        Col("lanes_b", "int", "lanes b→a; 0 = one-way", lo=0, hi=4),
        Col("speed", "int", "limit; 0 = none", "km/h", lo=0, hi=120),
        Col("width", "float", "fitted carriageway width", "m", lo=2.8, hi=20),
        Col("flags", "flags", "`bridge tunnel link roundabout unpaved private deadEnd narrow garage circuit`; "
            "`oneway` and `worldEdge` are derived", enum="edgeFlag"),
        Col("level", "int", "0 = ground", lo=-3, hi=3),
        Col("y", "floats", "road surface, one per vertex of `geom`; exactly for edges with flag `bridge` or "
            "level ≠ 0", "m above sea", opt=True),
    ), key="key", check=_check_road_edges),
    Section("road_turns", "forbidden transitions", "`graph_roads`", (
        Col("from_edge", "str", "`road_edges.key`"), Col("from_dir", "int", _DIR, lo=0, hi=1),
        Col("to_edge", "str", "`road_edges.key`"), Col("to_dir", "int", _DIR, lo=0, hi=1),
    )),
    Section("road_controls", "give-way and stop points", "`graph_roads`", (
        Col("edge", "str", "`road_edges.key`"), Col("dir", "int", "direction that must obey; " + _DIR, lo=0, hi=1),
        Col("s", "float", "position of the line, from node a in both directions", "m", lo=0),
        Col("kind", "enum", "`giveWay` or `stop`", enum="control"),
    ), check=lambda t, s: _bad([k not in ("giveWay", "stop") for k in t["kind"]],
                               "kind is giveWay or stop", t, s)),
    Section("road_signals", "traffic signals", "`graph_roads`", (
        Col("key", "str", "unique id; signal props refer to it"),
        Col("kind", "enum", "", enum="signalKind"),
        Col("node", "str", "`road_nodes.key`, for `junction`", opt=True),
        Col("crossing", "str", "`road_crossings.key`, for `crossing`", opt=True),
    ), key="key", check=_check_signals),
    Section("road_signal_approaches", "phase groups of junction signals", "`graph_roads`", (
        Col("signal", "str", "`road_signals.key` of a junction signal"),
        Col("edge", "str", "`road_edges.key`"), Col("dir", "int", _DIR, lo=0, hi=1),
        Col("group", "int", "phase group", lo=0, hi=1),
    ), notes="Exactly every permitted directed edge arriving at the node, once. Crossing signals need no rows."),
    Section("road_crossings", "pedestrian crossings of a road", "`graph_roads`", (
        Col("key", "str", "unique id; path edges and signals refer to it"),
        Col("edge", "str", "`road_edges.key`"), Col("s", "float", "from node a", "m", lo=0),
        Col("flags", "flags", "`marked island synthetic`; `signal` is derived", opt=True, enum="crossingFlag"),
    ), key="key"),
    Section("road_bus_stops", "bus stops", "`graph_roads`", (
        Col("edge", "str", "`road_edges.key`"), Col("s", "float", "from node a", "m", lo=0),
        Col("flags", "flags", "`left` of a→b (default right), `shelter`", opt=True, enum="busStopFlag"),
    )),
    Section("rail_tracks", "whole railway tracks", "`rail` (heights from `grade`)", (
        Col("key", "str", "unique id"),
        Col("geom", "line", "whole track inside the world rectangle", "world m"),
        Col("y", "floats", "formation level, one per vertex", "m above sea"),
    ), key="key", check=_y_len, notes="`assemble` cuts the tile section `rail` from these; nothing else to hand over."),
    Section("rail_stations", "stopping points", "`rail`", (
        Col("track", "str", "`rail_tracks.key`"), Col("s", "float", "platform centre, along the track", "m", lo=0),
        Col("name", "str", "station name by locality"),
    )),
    # ------------------------------------------------------------ paths.json
    Section("path_nodes", "nodes of the pedestrian graph", "`graph_paths`", (
        Col("key", "str", "unique id"), *_X), key="key", check=_check_nodes),
    Section("path_edges", "edges of the pedestrian graph", "`graph_paths`", (
        Col("a", "str", "`path_nodes.key`"), Col("b", "str", "`path_nodes.key`"),
        Col("geom", "line", "from a to b, both ends included", "world m"),
        Col("kind", "enum", "", enum="pathKind"),
        Col("width", "float", "walkable width", "m", lo=0.8, hi=12),
        Col("crossing", "str", "`road_crossings.key`; required for kind `crossing`, allowed for `underpass`", opt=True),
        Col("y", "floats", "walking height, one per vertex; only for edges on a deck or leading up to one",
            "m above sea", opt=True),
    ), check=_check_path_edges),
    # ------------------------------------------------------------ far
    Section("far", "one simplified outline per mass", "`far_buildings`", (
        Col("mass", "str", "`bld.mass`"),
        Col("geom", "polygon", "outline, 3…8 vertices, no holes", "world m"),
        Col("base", "float", "ground height (rounded down)", "m above sea", lo=-10, hi=1200),
        Col("height", "float", "base to the top of the prism: eave plus half the roof rise", "m", lo=0, hi=255),
        Col("tone", "enum", "palette of the mass", enum="palette"),
        Col("area", "float", "footprint area of the mass; under 20 m² the record is not written", "m²", lo=0),
    ), key="mass", check=_check_far),
    # ------------------------------------------------------------ places.json
    Section("zones", "named areas", "`places`", (
        Col("name", "str", "shown on the HUD"), Col("kind", "enum", "", enum="zoneKind"),
        Col("x", "float", "label point, east", "world m"), Col("z", "float", "label point, south", "world m"),
        Col("geom", "polygon", "the FULL division polygon, neither clipped nor simplified; None = point zone",
            "world m", null=True),
    )),
    Section("landmarks", "curated landmarks", "`places`", (
        Col("id", "str", "stable content id, `[a-z0-9_]+`"), Col("kind", "enum", "", enum="landmarkKind"),
        Col("name", "str", "public place name; `''` exactly for generic kinds"), *_X,
        Col("radius", "float", "extent", "m", lo=1, hi=65535),
    ), key="id", check=_check_landmarks),
    Section("facilities", "typed public points", "`places`", (
        Col("kind", "enum", "", enum="facilityKind"), *_X,
        Col("heading", "float", "from the access point towards the facility; compass bearing", "degrees"),
    )),
    Section("anchors", "gameplay positions", "`places`", (
        Col("id", "str", "`<anchorKind>.<name>`"),
        Col("type", "enum", "for `meet` anchors", opt=True, enum="meetType"), *_X, _HEAD,
        Col("y", "float", "only for anchors on a deck", "m above sea", opt=True, lo=-10, hi=1200),
    ), key="id", check=_check_anchors),
    # ------------------------------------------------------------ chart.json (all optional)
    Section("chart_land", "land polygons of the map", "`chart` (optional); default: `land.parquet` of `terrain_base`, else derived from the height grid", (
        Col("geom", "polygon", "mainland and islets", "world m"),)),
    Section("chart_beach", "beach polygons of the map", "`chart` (optional); default: `sand` and `dune` of `surf` "
            "within 40 m of the sea", (Col("geom", "polygon", "", "world m"),)),
    Section("chart_depth", "depth contours", "`chart` (optional); default: contours of the height grid", (
        Col("geom", "line", "a closed contour is a closed line", "world m"),
        Col("level", "int", "−2, −5 or −10", "m", lo=-10, hi=-2),
    ), check=lambda t, s: _bad([v not in (-2, -5, -10) for v in t["level"]], "level is -2, -5 or -10", t, s)),
)}


# ---------------------------------------------------------------- normalisation and checks

def _is_null(v):
    return v is None or (isinstance(v, (float, np.floating)) and math.isnan(v))


def _object(values):
    a = np.empty(len(values), dtype=object)
    for i, v in enumerate(values):
        a[i] = v
    return a


def _norm(sec, col, values, table, err):
    n = len(values)
    fail = lambda mask, msg: err.extend(_bad(mask, f"column {col.name}: {msg}", table, sec))
    if col.type in ("polygon", "line"):
        g = _object([None if _is_null(v) else v for v in values])
        none = np.array([v is None for v in g], bool)
        if not col.nullable:
            fail(none, "missing geometry")
        notgeom = np.array([v is not None and not isinstance(v, shapely.Geometry) for v in g], bool)
        if notgeom.any():
            fail(notgeom, "not a shapely geometry")
            return g
        tid = shapely.get_type_id(g)
        want = (3, 6) if col.type == "polygon" else (1, 2)
        fail(~none & ~np.isin(tid, want), "must be " + ("Polygon or MultiPolygon" if col.type == "polygon"
                                                        else "a LineString"))
        fail(~none & shapely.is_empty(g), "empty geometry")
        ok = ~none
        b = shapely.bounds(g)
        fail(ok & ~np.all(np.isfinite(b), axis=1) & ~shapely.is_empty(g), "NaN or infinite coordinates")
        if col.type == "polygon":
            inv = ok & ~shapely.is_valid(g)
            if inv.any():
                i = int(np.nonzero(inv)[0][0])
                fail(inv, f"invalid polygon ({shapely.is_valid_reason(g[i])})")
        else:
            fail(ok & ~(shapely.length(g) > 0), "zero length")
        return _object([None if v is None else shapely.force_2d(v) for v in g])
    if col.type in ("str", "enum"):
        out = _object([None if _is_null(v) else v for v in values])
        if not col.nullable:
            fail([v is None for v in out], "missing value")
        fail([v is not None and not isinstance(v, str) for v in out], "must be a string")
        if col.type == "enum":
            names = set(class_names(col.enum))
            bad = np.array([v is not None and v not in names for v in out], bool)
            if bad.any():
                fail(bad, f"{sorted({str(v) for v in out[bad]})[:5]} not in classes.{col.enum}")
        return _object([None if v is None else str(v) for v in out])
    if col.type == "flags":
        names = class_names(col.enum)
        out, bad = [], []
        for v in values:
            f = [] if _is_null(v) else v.split() if isinstance(v, str) else list(v)
            bad.append(not set(f) <= set(names))
            out.append(" ".join(x for x in names if x in f))
        fail(bad, f"unknown flag; classes.{col.enum} has {names}")
        return _object(out)
    if col.type == "bool":
        return np.array([False if _is_null(v) else bool(v) for v in values], bool)
    if col.type in ("floats", "bools"):
        out = _object([None if _is_null(v) else np.asarray(v, dtype=float if col.type == "floats" else bool)
                       for v in values])
        if not col.nullable:
            fail([v is None for v in out], "missing value")
        if col.type == "floats":
            fail([v is not None and not np.all(np.isfinite(v)) for v in out], "NaN or infinite value")
        return out
    # float, int
    try:
        a = np.array([math.nan if v is None else v for v in values], dtype=np.float64)
    except (TypeError, ValueError):
        err.append(f"column {col.name}: must be numbers")
        return np.zeros(n)
    nul = np.isnan(a)
    if not col.nullable:
        fail(nul, "missing value or NaN")
    fail(np.isinf(a), "infinite value")
    if col.type == "int":
        fail(~nul & (a != np.floor(a)), "must be an integer")
    if col.lo is not None:
        fail(~nul & (a < col.lo - 1e-9), f"below {col.lo:g} {col.unit}")
    if col.hi is not None:
        fail(~nul & (a > col.hi + 1e-9), f"above {col.hi:g} {col.unit}")
    if col.type == "int" and not nul.any():
        return a.astype(np.int64)
    return a


def check(section, table):
    """Validate and normalise a table; returns a new dict of columns or raises RecordError."""
    if section not in SECTIONS:
        raise RecordError(f"unknown section {section!r}; RECORDS.md has {', '.join(SECTIONS)}")
    sec = SECTIONS[section]
    err = []
    names = [c.name for c in sec.cols]
    unknown = [k for k in table if k not in names]
    if unknown:
        err.append(f"unknown columns {unknown}; allowed: {names}")
    missing = [c.name for c in sec.cols if not c.opt and c.name not in table]
    if missing:
        err.append(f"missing columns {missing}")
    lens = {k: len(v) for k, v in table.items()}
    if len(set(lens.values())) > 1:
        err.append(f"columns of different length: {lens}")
    if err:
        raise RecordError(f"section {section}: " + "; ".join(err))
    out = {}
    raw = {k: (v.tolist() if isinstance(v, np.ndarray) and v.dtype != object else list(v)) for k, v in table.items()}
    for c in sec.cols:
        if c.name in raw:
            out[c.name] = _norm(sec, c, raw[c.name], raw, err)
    if not err and sec.key:
        seen, dup = set(), []
        for v in out[sec.key]:
            dup.append(v in seen)
            seen.add(v)
        err += _bad(dup, f"duplicate {sec.key}", out, sec)
    if not err and sec.check and next(iter(lens.values()), 0):
        err += sec.check(out, sec)
    if err:
        raise RecordError(f"section {section}: " + "; ".join(err))
    return out


# ---------------------------------------------------------------- files

def _dir(where):
    return Path(getattr(where, "out", where)) / "records"


def path(where, section):
    """File of a section in a stage directory (Path or ctx)."""
    return _dir(where) / f"{section}.parquet"


def write(where, section, table):
    """Check `table` and write it for `assemble`. `where`: the stage's ctx (or a directory).

    A stage writes each section once; an empty table is fine."""
    t = check(section, table)
    p = path(where, section)
    if p.exists():
        raise RecordError(f"section {section}: already written by this stage; concatenate first")
    arrays, fields = [], []
    for c in SECTIONS[section].cols:
        if c.name not in t:
            continue
        v = t[c.name]
        if c.type in ("polygon", "line"):
            a = pa.array([None if g is None else shapely.to_wkb(g) for g in v], pa.binary())
        elif c.type in ("str", "enum", "flags"):
            a = pa.array(list(v), pa.string())
        elif c.type == "floats":
            a = pa.array([None if x is None else x.tolist() for x in v], pa.list_(pa.float64()))
        elif c.type == "bools":
            a = pa.array([None if x is None else x.tolist() for x in v], pa.list_(pa.bool_()))
        elif c.type == "bool":
            a = pa.array(v, pa.bool_())
        else:
            a = pa.array(v)
        arrays.append(a)
        fields.append(pa.field(c.name, a.type))
    p.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_arrays(arrays, schema=pa.schema(fields)), p, compression="zstd")
    return len(next(iter(t.values()))) if t else 0


def has(where, section):
    return path(where, section).exists()


def sections(where):
    """Names of the sections a stage directory holds, in RECORDS.md order."""
    return [s for s in SECTIONS if has(where, s)]


def read(where, section):
    """Columns of a section as written: geometry as shapely arrays, missing values as None
    (text, lists) or NaN (numbers); optional columns the stage omitted are absent."""
    sec = SECTIONS[section]
    tab = pq.read_table(path(where, section))
    out = {}
    for name in tab.column_names:
        c = sec.col(name)
        col = tab.column(name)
        if c.type in ("polygon", "line"):
            v = _object(col.to_pylist())
            out[name] = np.asarray(shapely.from_wkb(v), dtype=object).reshape(-1)
        elif c.type in ("floats", "bools"):
            dt = float if c.type == "floats" else bool
            out[name] = _object([None if x is None else np.array(x, dtype=dt) for x in col.to_pylist()])
        elif c.type in ("str", "enum", "flags"):
            out[name] = _object(col.to_pylist())
        else:
            out[name] = col.to_numpy()
    return out


def count(table):
    return len(next(iter(table.values()))) if table else 0


def empty(section):
    """A table of the section without rows, every column present."""
    t = {}
    for c in SECTIONS[section].cols:
        t[c.name] = np.empty(0, dtype={"float": float, "int": np.int64, "bool": bool}.get(c.type, object))
    return t


def concat(section, tables):
    """Stack tables of one section; columns a table omits are filled with None / NaN / False.
    The result has every column of the schema."""
    if not tables:
        return empty(section)
    out = {}
    for c in SECTIONS[section].cols:
        parts = []
        for t in tables:
            n = count(t)
            if c.name in t:
                parts.append(t[c.name])
            elif c.type == "bool":
                parts.append(np.zeros(n, bool))
            elif c.type in ("float", "int"):
                parts.append(np.full(n, np.nan))
            elif c.type == "flags":
                parts.append(_object([""] * n))
            else:
                parts.append(_object([None] * n))
        out[c.name] = np.concatenate(parts)
    return out


# ---------------------------------------------------------------- documentation

def doc_tables():
    """Markdown column table of every section: the generated part of RECORDS.md."""
    out = {}
    for s in SECTIONS.values():
        rows = ["| column | type | unit | meaning |", "|---|---|---|---|"]
        for c in s.cols:
            ty = {"polygon": "Polygon", "line": "LineString", "str": "text", "floats": "list of numbers",
                  "bools": "list of booleans", "float": "number", "int": "integer", "bool": "boolean"}.get(c.type, "")
            if c.type == "enum":
                ty = f"name in `{c.enum}`"
            if c.type == "flags":
                ty = f"names in `{c.enum}`"
            rng = ""
            if c.lo is not None or c.hi is not None:
                rng = f" ({'' if c.lo is None else format(c.lo, 'g')}…{'' if c.hi is None else format(c.hi, 'g')})"
            name = f"`{c.name}`" + (" *optional*" if c.opt else " *may be None*" if c.null else "")
            rows.append(f"| {name} | {ty}{rng} | {c.unit} | {c.doc or 'class'} |")
        tail = f"Key: `{s.key}`, unique over all stages. " if s.key else ""
        out[s.name] = "\n".join([f"Supplied by: {s.supplier}. {tail}Merge: {s.merge}."
                                 + (f" {s.notes}" if s.notes else ""), "", *rows])
    return out


def update_doc(md):
    """Replace every `<!-- table:NAME -->…<!-- end -->` block of RECORDS.md text."""
    import re
    tabs = doc_tables()
    seen = []

    def sub(m):
        seen.append(m.group(1))
        return f"<!-- table:{m.group(1)} -->\n{tabs[m.group(1)]}\n<!-- end -->"
    md = re.sub(r"<!-- table:(\w+) -->.*?<!-- end -->", sub, md, flags=re.S)
    missing = [s for s in tabs if s not in seen]
    if missing:
        raise SystemExit(f"RECORDS.md lacks a table block for {missing}")
    return md


if __name__ == "__main__":
    import sys
    f = Path(__file__).resolve().parents[1] / "RECORDS.md"
    old = f.read_text(encoding="utf-8")
    new = update_doc(old)
    if "--check" in sys.argv:
        sys.exit(0 if new == old else "RECORDS.md is out of date: run python -m tools.pipeline.common.records")
    f.write_text(new, encoding="utf-8")

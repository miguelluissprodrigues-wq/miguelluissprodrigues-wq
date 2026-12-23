"""Self-test of the assemble stage, one named case at a time:

    .venv/bin/python tools/pipeline/assemble/selftest.py [case …]      (default: all)

Prints one JSON line {case: null | "failure"} per case; exit code 1 when any fails.
tests/unit/pipeline.assemble.test.mjs runs every case as its own Node test. `roundtrip`
leaves the assembled synthetic world in .cache/out_pa/.
"""
import collections
import json
import math
import pathlib
import shutil
import sys
import tempfile
import traceback

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
import shapely  # noqa: E402

from assemble import build, geometry, synthetic, tiles  # noqa: E402
from assemble.chart import chart_json  # noqa: E402
from assemble.graphs import Edge, _edge_columns  # noqa: E402
from assemble.inputs import AssembleError, Inputs  # noqa: E402
from assemble.places import Places, far_chunks  # noqa: E402
from assemble.spec import Spec  # noqa: E402
from common import classes, encode, paths, records, validate  # noqa: E402
from common.encode import q10  # noqa: E402

OUT = paths.CACHE / "out_pa"
SPEC = synthetic.SPEC
CASES = {}
quiet = lambda *_: None


def case(f):
    CASES[f.__name__] = f
    return f


def same(a, b, what):
    if a != b:
        raise AssertionError(f"{what}: got {str(a)[:600]}, expected {str(b)[:600]}")


def true(ok, what):
    if not ok:
        raise AssertionError(what)


def work():
    return pathlib.Path(tempfile.mkdtemp(prefix="marginal-pa-"))


def assembled(tables=None, spec=SPEC):
    """(files, tables) of the synthetic world, nothing written to the data root."""
    w = work()
    try:
        t = tables or synthetic.stage_tables()
        return build.build(synthetic.write_stages(w, t), spec, quiet), t
    finally:
        shutil.rmtree(w)


def tile_objects(files):
    return {tuple(map(int, k[8:-5].split("_"))): json.loads(v) for k, v in files.items() if k.startswith("tiles/")}


def decode_lines(sec, ix, iz):
    ox, oz = SPEC.origin_dm(ix, iz)
    return validate.Lines(np.array(sec["n"], int), np.array(sec["xz"], int), ox, oz)


# ---------------------------------------------------------------- the synthetic world

@case
def roundtrip():
    """Assemble into .cache/out_pa through the publishing path, validate, decode, compare."""
    w = work()
    try:
        t = synthetic.stage_tables()
        files, rep = build.assemble(synthetic.write_stages(w / "stage", t), w / "root", OUT, SPEC, quiet)
    finally:
        shutil.rmtree(w)
    same(rep.errors, [], "validation")
    disk = {p.relative_to(OUT).as_posix(): p.read_bytes() for p in OUT.rglob("*") if p.is_file()}
    true(disk == files, "published files differ from the built ones")
    T = tile_objects(disk)
    merged = lambda sec: [r for s in t.values() if sec in s for r in _rows(s[sec])]

    # points: exact
    ids = {k: classes.ids(k) for k in ("treeSpecies", "propType", "parkingKind")}
    sig = {"j": 0, "x": 1}
    anchors = json.loads(disk["places.json"])["anchors"]["id"]
    want = {"trees": [(q10(r["x"]), q10(r["z"]), ids["treeSpecies"][r["species"]], encode.qk(r["scale"], 100)) for r in merged("trees")],
            "parking": [(q10(r["x"]), q10(r["z"]), ids["parkingKind"][r["kind"]], encode.qk(r["heading"], 1) % 360,
                         None if r["y"] is None else q10(r["y"])) for r in merged("parking")],
            "props": [(q10(r["x"]), q10(r["z"]), ids["propType"][r["type"]], encode.qk(r["heading"], 1) % 360,
                       None if r.get("y") is None else q10(r["y"]),
                       4 * sig[r["signal"]] + r["group"] if r.get("signal") else anchors.index(r["anchor"]) if r.get("anchor") else -1)
                      for r in merged("props")]}
    got = {k: [] for k in want}
    for (ix, iz), o in T.items():
        for sec, col in (("trees", "species"), ("parking", "kind"), ("props", "type")):
            s, (ox, oz) = o[sec], SPEC.origin_dm(ix, iz)
            sparse = {c: dict(zip(s[c][0::2], s[c][1::2])) for c in ("y", "ref") if c in s}
            for i, c in enumerate(s[col]):
                row = [s["xz"][2 * i] + ox, s["xz"][2 * i + 1] + oz, c]
                row += [s["scale"][i]] if sec == "trees" else [s["heading"][i], sparse["y"].get(i)]
                got[sec].append(tuple(row + ([sparse["ref"].get(i, -1)] if sec == "props" else [])))
    key = lambda r: tuple((v is not None, v or 0) for v in r)
    for sec in want:
        same(sorted(got[sec], key=key), sorted(want[sec], key=key), sec)

    # polylines: every input vertex is stored, nothing else but vertices on quadrant lines, same length
    for sec, cls, enum in (("kerbs", None, None), ("barriers", "type", "barrierType"), ("decks", "kind", "deckKind")):
        have, length = collections.Counter(), collections.Counter()
        for (ix, iz), o in T.items():
            L = decode_lines(o[sec], ix, iz)
            for i in range(len(L.n)):
                c = o[sec][cls][i] if cls else 0
                have.update({(c, *p) for p in L.pts(i).tolist()})
                length[c] += geometry.cumlen(L.pts(i) / 10)[-1]
        ref, vertices = collections.Counter(), set()
        for r in merged(sec):
            c = classes.id(enum, r[cls]) if cls else 0
            g = shapely.intersection(r["geom"], shapely.box(SPEC.x_min, SPEC.z_min, SPEC.x_max, SPEC.z_max))
            vertices |= {(c, *p) for p in q10(shapely.get_coordinates(g)).tolist()}
            ref[c] += g.length
        lost = {v for v in vertices if v not in have} - {(classes.id("barrierType", "gardenWall"), 2499, 200)}
        same(lost, set(), f"{sec}: vertices lost")
        extra = [v for v in have if v not in vertices and v[1] % 2500 and v[2] % 2500]
        same(extra, [], f"{sec}: vertices invented")
        for c in ref:
            true(abs(ref[c] - length[c]) < 0.35, f"{sec} class {c}: length {length[c]:.2f}, input {ref[c]:.2f}")

    # surf: per class, stored and input shapes differ only within 0.3 m of the input's outline
    # (0.15 m simplification, 0.07 m rounding, a touching hole pulled back)
    world = shapely.box(SPEC.x_min, SPEC.z_min, SPEC.x_max, SPEC.z_max)
    stored, source = collections.defaultdict(list), collections.defaultdict(list)
    for (ix, iz), o in T.items():
        n = np.array(o["surf"]["n"])
        L = decode_lines({"n": np.abs(n), "xz": o["surf"]["xz"]}, ix, iz)
        x0, z0 = SPEC.origin_dm(ix, iz)
        rect = shapely.box(x0 / 10, z0 / 10, x0 / 10 + 500, z0 / 10 + 500)
        first = [*np.nonzero(n > 0)[0], len(n)]
        for i, c in enumerate(o["surf"]["cls"]):
            rings = [L.pts(k) / 10 for k in range(first[i], first[i + 1])]
            stored[c].append(shapely.Polygon(rings[0], rings[1:]).intersection(rect))
    for r in merged("surf"):
        source[classes.id("surface", r["cls"])].append(r["geom"].intersection(world))
    true(classes.id("surface", "dirt") not in stored, "a 4 cm sliver was stored")
    for c, g in source.items():
        ref = shapely.union_all(g)
        diff = ref.symmetric_difference(shapely.union_all(stored[c])).difference(ref.boundary.buffer(0.3))
        true(diff.area < 1e-6, f"surf {classes.name('surface', c)}: {diff.area:.2f} m² wrong near {diff.bounds}")

    # buildings: every edge with its party flag, attributes, references
    lm = json.loads(disk["places.json"])["landmarks"]["id"]
    recs = _buildings(T)
    base = {r["key"]: r for r in merged("bld_base")}
    for r in merged("bld"):
        g = r["geom"]
        if g.length > 1000:
            parts = [b for b in recs if b["kind"] == classes.id("buildingKind", "industrial")]
            # cut at the quadrant lines x = 1000, 1250, 1500; the two 250 m pieces again in the middle
            true(len(parts) == 6, f"the 620 m building has {len(parts)} fragments")
            true(abs(sum(b["area"] for b in parts) - g.area) < 1e-6, "area of the cut building")
            same(sorted(sum(b["party"].values()) for b in parts), [1, 1, 2, 2, 2, 2], "party edges of the fragments")
            same(len({b["mass"] for b in parts}), 1, "mass of the fragments")
            continue
        e = [tuple(sorted(map(tuple, q10(x).tolist()))) for x in geometry.footprint_edges(g)]
        party = r.get("party") or [False] * len(e)
        match = [b for b in recs if set(b["party"]) == set(e)]
        true(len(match) == 1, f"footprint {r['key']}: {len(match)} records with its edges")
        b = match[0]
        same(b["party"], {k: bool(v) for k, v in zip(e, party)}, f"party of {r['key']}")
        for c, enum in (("kind", "buildingKind"), ("roof", "roofType"), ("palette", "palette"), ("style", "style")):
            same(b[c], classes.id(enum, r[c]), f"{c} of {r['key']}")
        h = base.get(r["key"], {})
        same(b["height"], q10(h.get("height") or r["height"]), f"height of {r['key']}")
        if h:
            same(b["base"], q10(h["base"]), f"base of {r['key']}")
        else:                                                    # the lowest ground is on the south side
            true(abs(b["base"] / 10 - synthetic.ground(g.bounds[3])) < 0.12, f"default base of {r['key']}: {b['base']}")
        ref = anchors.index("venue.kiosk") if r["key"] == "p:kiosk" else lm.index("casa") if r["key"] == "b:4" else -1
        same(b["ref"], ref, f"ref of {r['key']}")
    same(sum(len(b["words"]) == 2 for b in recs), 1, "records with a second party word")
    span = {b["tile"] for b in recs if b["palette"] == classes.id("palette", "yellow")}
    same(span, {(1, 1), (2, 1)}, "tiles of the terrace")

    # decks: ends and heights
    D = sorted((o["decks"]["kind"][i], ix, i, o["decks"]["ends"][i]) for (ix, iz), o in T.items() for i in range(len(o["decks"]["kind"])))
    E = classes.ids("deckEnd")
    same([d[3] for d in D], [E["abutment"] * 5, E["stairs"] + 4 * E["cut"], E["cut"] + 4 * E["stairs"], E["abutment"] + 4 * E["free"]],
         "deck ends")

    # graphs
    R, g = json.loads(disk["roads.json"]), t["graph_roads"]
    order = sorted(range(len(g["road_edges"]["key"])), key=lambda i: ("circuit" in g["road_edges"]["flags"][i], g["road_edges"]["key"][i]))
    names = [g["road_edges"]["key"][i] for i in order]
    nodes = {k: q10([x, z]).tolist() for k, x, z in zip(*(g["road_nodes"][c] for c in ("key", "x", "z")))}
    e, at = R["edges"], 0
    for i, k in enumerate(order):
        A, B = (R["nodes"]["xz"][2 * e[c][i]:2 * e[c][i] + 2] for c in "ab")
        same([A, B], [nodes[g["road_edges"]["a"][k]], nodes[g["road_edges"]["b"][k]]], f"ends of {names[i]}")
        inner = np.cumsum([A, *np.reshape(e["xz"][at:at + 2 * e["n"][i]], (-1, 2)).tolist()], axis=0)[1:].astype(int).tolist()
        at += 2 * e["n"][i]
        ref = q10(shapely.get_coordinates(g["road_edges"]["geom"][k])[1:-1]).reshape(-1, 2).tolist()
        same(inner, [p for j, p in enumerate(ref) if j == 0 or p != ref[j - 1]], f"interior vertices of {names[i]}")
        same(R["names"][e["name"][i]], g["road_edges"]["name"][k] or "", f"name of {names[i]}")
        same(e["width"][i], q10(g["road_edges"]["width"][k]), f"width of {names[i]}")
    same([names[i] for i in e["yEdge"]], ["m3"], "edges with heights")
    top = q10(g["road_edges"]["y"][2][0])
    same(e["y"], [top, 0], "heights of the bridge edge")
    ctl = lambda k, d: classes.name("control", e["ctlR" if d else "ctlF"][names.index(k)])
    same({(k, d): ctl(k, d) for k, d in (("m1", 0), ("m1", 1), ("m2", 1), ("s1", 0), ("s1", 1), ("m4", 0), ("m5", 1), ("s3", 1), ("s4", 0),
                                         ("s4", 1), ("s5", 0), ("r0", 0), ("r0", 1), ("s6", 0), ("s3", 0), ("s6", 1), ("s2", 0))},
         {("m1", 0): "free", ("m1", 1): "end", ("m2", 1): "free", ("s1", 0): "roundabout", ("s1", 1): "stop", ("m4", 0): "signal",
          ("m5", 1): "signal", ("s3", 1): "signal", ("s4", 0): "end", ("s4", 1): "noEntry", ("s5", 0): "roundabout", ("r0", 0): "free",
          ("r0", 1): "noEntry", ("s6", 0): "end", ("s3", 0): "free", ("s6", 1): "giveWay", ("s2", 0): "end"}, "controls")
    same(R["turns"], [2 * names.index("m4"), 2 * names.index("s3")], "turns")
    same(R["signals"]["kind"], [0, 1], "signal kinds")
    same(R["signals"]["group"], [0, 0, 1, 0, 0], "signal groups")
    P = json.loads(disk["paths.json"])
    same(len(P["edges"]["a"]), 5, "path edges")
    same(sorted(P["edges"]["y"][0::2]), [12, 91, 210], "first heights of path edges (the footbridge is stored reversed)")
    same(json.loads(disk["places.json"])["anchors"]["zone"], _expected_zones(anchors), "zones of the anchors")


def _rows(table):
    names = list(table)
    for v in zip(*(table[n] for n in names)):
        yield {n: None if isinstance(x, float) and math.isnan(x) else x for n, x in zip(names, v)}


def _expected_zones(ids):
    # zones sorted by kind, name: 0 Concelho, 1 Vila, 2 Alto, 3 Baía (point)
    want = {"venue.kiosk": 1, "spawn.default": 1, "meet.square": 1, "activity.bridge": 1, "respawn.police": 3, "meet.dunes": 3}
    return [want[i] for i in ids]


def _buildings(T):
    out = []
    for (ix, iz), o in T.items():
        b = o["bld"]
        L = decode_lines({"n": np.abs(b["n"]).tolist(), "xz": b["xz"]}, ix, iz)
        first = [i for i, n in enumerate(b["n"]) if n > 0] + [len(b["n"])]
        ref, w = dict(zip(b["ref"][0::2], b["ref"][1::2])), 0
        for i in range(len(first) - 1):
            rings = [L.pts(k) for k in range(first[i], first[i + 1])]
            edges = [tuple(sorted((tuple(p), tuple(q)))) for r in rings for p, q in zip(r.tolist(), np.roll(r, -1, axis=0).tolist())]
            words = b["party"][w:w + (len(edges) + 31) // 32]
            w += len(words)
            out.append({"tile": (ix, iz), "party": {e: bool(words[k >> 5] >> (k & 31) & 1) for k, e in enumerate(edges)}, "words": words,
                        "ref": ref.get(i, -1), "area": shapely.Polygon(rings[0], rings[1:]).area / 100,
                        **{c: b[c][i] for c in "base height floors kind roof palette style mass flags".split()}})
    return out


@case
def determinism():
    """Two runs, and one with every input table in reversed row order, give the same bytes."""
    a, t = assembled()
    b, _ = assembled()
    true(a == b, "two runs differ")
    rev = {s: {sec: {c: list(v)[::-1] for c, v in tab.items()} for sec, tab in secs.items()} for s, secs in t.items()}
    c, _ = assembled(rev)
    same([k for k in a if a[k] != c.get(k)], [], "files that depend on the row order of the input")
    w = work()
    try:
        x = synthetic.write_stages(w / "a", t)
        y = synthetic.write_stages(w / "b", t)
        for s in x:
            for p in sorted(x[s].rglob("*")):
                if p.is_file():
                    same(p.read_bytes() == (y[s] / p.relative_to(x[s])).read_bytes(), True, f"record file {p.name}")
    finally:
        shutil.rmtree(w)


@case
def partial_runs():
    """Any subset of the stages assembles and validates; unresolvable references are logged."""
    full = synthetic.stage_tables()
    w = work()
    try:
        dirs = synthetic.write_stages(w / "stage", full)
        subsets = [[], ["terrain_base"], *[[s] for s in full], ["streets", "grade", "terrain_base"],
                   *[[x for x in dirs if x != s] for s in dirs if s not in ("buildings", "terrain_base")]]
        for k, sub in enumerate(subsets):
            if sub in (["buildings_heights"], ["landmark_link"]):
                continue                                       # overlays without their table: checked below
            log = []
            files = build.build({s: dirs[s] for s in sub}, SPEC, log.append)
            build.write_root(files, w / str(k))
            rep = validate.validate(w / str(k))
            # without the terrain or the decks, records that stand on them hang in the air
            allowed = [e for e in rep.errors if "terrain_base" not in sub and "abutment" in e
                       or not {"terrain_base", "grade"} <= set(sub) and "neither on a deck" in e]
            same(sorted(set(rep.errors) - set(allowed)), [], f"stages {sub}")
        for s in ("buildings_heights", "landmark_link"):
            _raises(AssembleError, "does not have", lambda: build.build({s: dirs[s]}, SPEC, quiet))
        log = []
        build.build({s: dirs[s] for s in ("terrain_base", "marks", "grade")}, SPEC, log.append)
        true(any("no stage wrote road_edges" in m and "marks" in m for m in log), "dropped references are not logged")
    finally:
        shutil.rmtree(w)


@case
def deck_cut_in_abutment():
    """A quadrant line that crosses a deck between the end of its edge and the end of its
    abutment: both pieces are valid, and a wrong height on either is still found."""
    def tables(sink):
        t = synthetic.stage_tables()
        at = lambda x: synthetic.ground(-200) + 7 * (110 - abs(x - 300)) / 90
        top, xs = synthetic.ground(-200) + 7, (248, 253, 315, 320)
        g = t["graph_roads"]
        n = g["road_nodes"]
        n["x"][n["key"].index("B")] = 253
        e = g["road_edges"]
        for key, line, y in (("m2", [(-300, -200), (253, -200)], None), ("m3", [(253, -200), (315, -200)], [at(253), top])):
            i = e["key"].index(key)
            e["geom"][i], e["y"][i] = shapely.LineString(line), y
        d = t["grade"]["decks"]
        i = d["edge"].index("m3")
        d["geom"][i] = shapely.LineString([(x, -200) for x in xs])
        d["y"][i] = [at(248) + sink, at(253), top, top]
        m = t["marks"]["marks"]
        keep = [k for k in range(len(m["edge"])) if m["edge"][k] != "m2" or m["s1"][k] <= 553]
        t["marks"]["marks"] = {c: [v[k] for k in keep] for c, v in m.items()}
        return t
    w = work()
    try:
        for sink in (0, 1.5):
            files, _ = assembled(tables(sink))
            build.write_root(files, w / str(sink))
            errors = validate.validate(w / str(sink)).errors
            if sink:
                true(any("abutment" in x and "t_2_0" in x for x in errors), f"a deck above its abutment passes: {errors}")
            else:
                same(errors, [], "deck cut inside its abutment")
    finally:
        shutil.rmtree(w)


# ---------------------------------------------------------------- rejection

def _raises(kind, text, f):
    try:
        f()
    except kind as e:
        true(text in str(e), f"message {str(e)[:300]!r} does not mention {text!r}")
        return
    raise AssertionError(f"nothing raised; expected {kind.__name__} with {text!r}")


@case
def records_reject():
    """A wrong table fails in the stage that writes it, naming section, column and row."""
    B = lambda **k: {"key": ["b:1"], "mass": ["b:1"], "geom": [shapely.box(0, 0, 9, 9)], "kind": ["house"], "floors": [2], "height": [6.0],
                     "roof": ["hip"], "palette": ["white"], "style": ["plain"], **k}
    T = lambda **k: {"x": [1.0], "z": [2.0], "species": ["olive"], "scale": [1.0], **k}
    line = shapely.LineString([(0, 0), (9, 0)])
    bow = shapely.Polygon([(0, 0), (5, 5), (5, 0), (0, 5)])
    M = lambda **k: {"type": ["centreDashed"], "edge": ["e"], "s0": [0.0], "s1": [5.0], "o0": [0.0], "o1": [0.0], **k}
    for sec, tab, text in (
            ("tree", {}, "unknown section"), ("trees", T(colour=[1]), "unknown columns ['colour']"),
            ("trees", {"x": [1.0]}, "missing columns"), ("trees", T(x=[1.0, 2.0]), "different length"),
            ("trees", T(species=["oke"]), "['oke'] not in classes.treeSpecies"), ("trees", T(x=[math.nan]), "column x"),
            ("trees", T(scale=[9.0]), "above 2.5"), ("surf", {"geom": [bow], "cls": ["lawn"]}, "invalid polygon"),
            ("surf", {"geom": [line], "cls": ["lawn"]}, "must be Polygon"), ("surf", {"geom": [bow.envelope], "cls": ["sea"]}, "never a polygon"),
            ("bld", B(floors=[0]), "canopy"), ("bld", B(party=[[True] * 5]), "party needs one value"),
            ("bld", B(flags=["annex"]), "an annex has"), ("bld", B(landmark=["a"], venue=["venue.b"]), "exclude"),
            ("bld", {k: v * 2 for k, v in B().items()}, "duplicate key 'key'"[:9]),
            ("bld", {**{k: v * 2 for k, v in B().items()}, "key": ["b:1", "b:2"]}, "party may only be omitted"),
            ("bld", {**{k: v * 2 for k, v in B(party=[[False] * 4]).items()}, "key": ["b:1", "b:2"], "palette": ["white", "pink"]}, "agree in kind"),
            ("marks", M(s1=[0.0]), "line mark"), ("marks", M(type=["zebra"]), "band mark"), ("marks", M(type=["arrowLeft"]), "symbol mark"),
            ("decks", {"geom": [line], "y": [[1.0]], "kind": ["foot"], "width": [3.0], "end_a": ["free"], "end_b": ["free"]}, "one value per vertex"),
            ("decks", {"geom": [line], "y": [[1.0, 1.0]], "kind": ["road"], "width": [8.0], "end_a": ["free"], "end_b": ["free"]}, "road decks"),
            ("road_nodes", {"key": ["a", "b"], "x": [0.0, 0.04], "z": [0.0, 0.0]}, "same decimetre"),
            ("props", {"type": ["lamp"], "x": [0.0], "z": [0.0], "heading": [0.0], "signal": ["s"], "group": [0]}, "refer to a signal"),
            ("landmarks", {"id": ["a"], "kind": ["casino"], "name": ["Gold"], "x": [0.0], "z": [0.0], "radius": [9.0]}, "generic"),
            ("anchors", {"id": ["place.x"], "x": [0.0], "z": [0.0], "heading": [0.0]}, "anchorKind"),
            ("zones", {"name": ["A"], "kind": ["county"], "x": [0.0], "z": [0.0], "geom": [line]}, "must be Polygon")):
        _raises(records.RecordError, text, lambda: records.check(sec, tab))
    w = work()
    try:
        records.write(w, "trees", T())
        _raises(records.RecordError, "already written", lambda: records.write(w, "trees", T()))
        got = records.read(w, "trees")
        same((got["x"].tolist(), got["species"].tolist()), ([1.0], ["olive"]), "read back")
        records.write(w, "kerbs", {"geom": [], "width": []})
        same(records.count(records.read(w, "kerbs")), 0, "empty table")
    finally:
        shutil.rmtree(w)


@case
def assemble_rejects():
    """Contradictions between stages fail with the keys of the records."""
    def broken(change):
        t = synthetic.stage_tables()
        change(t)
        return lambda: assembled(t)

    def set_(stage, sec, col, i, v):
        return lambda t: t[stage][sec][col].__setitem__(i, v)

    def drop(stage, sec, i):
        return lambda t: [c.pop(i) for c in t[stage][sec].values()]
    for change, text in (
            (set_("marks", "marks", "edge", 0, "nope"), "road_edges does not have: nope"),
            (set_("marks", "marks", "s1", 1, 900.0), "outside edge 'm2'"),
            (set_("marks", "marks", "o0", 5, 9.0), "carriageway"),
            (set_("graph_roads", "road_nodes", "x", 0, -1003.0), "outside the world"),
            (set_("graph_roads", "road_nodes", "x", 1, -302.0), "from its node"),
            (set_("graph_roads", "road_controls", "edge", 0, "s4"), "must drop the record"),
            (set_("graph_roads", "road_turns", "to_edge", 0, "s1"), "not consecutive"),
            (drop("graph_roads", "road_signal_approaches", 1), "missing ['m5 b→a']"),
            (set_("buildings_heights", "bld_base", "key", 0, "b:99"), "b:99"),
            (set_("landmark_link", "bld_link", "landmark", 0, "nowhere"), "nowhere"),
            (set_("buildings", "bld", "party", 0, [False, True, False, False]), "party edges without a footprint"),
            (set_("places", "bld", "key", 0, "b:1"), "comes from buildings and places"),
            (set_("places", "bld", "mass", 0, "b:m1"), "used by stages buildings and places")):
        _raises(AssembleError, text, broken(change))


@case
def validator_rejects():
    """Each deliberate corruption of a valid data root is found and named."""
    files, _ = assembled()
    T = tile_objects(files)
    big = lambda sec: next(f"tiles/t_{x}_{z}.json" for (x, z), o in T.items() if len(o[sec].get("n", o[sec].get("type", o[sec].get("kind", ())))))

    def js(name, f):
        def go(fs):
            o = json.loads(fs[name])
            f(o)
            fs[name] = encode.json_bytes(o)
        return go

    def swap(c, i, j):
        c[i], c[j] = c[j], c[i]

    def pixel(name, f):
        def go(fs):
            a, _ = validate.read_png(fs[name])
            a = a.copy()
            f(a)
            fs[name] = encode.png_bytes(a)
        return go
    wide = next(f"tiles/t_{x}_{z}.json" for (x, z), o in T.items() if len(o["trees"]["scale"]) > 20)
    signal = next(f"tiles/t_{x}_{z}.json" for (x, z), o in T.items() if 2 in o["props"]["type"])
    terrace = "tiles/t_1_1.json"

    def spawn_at(x, z):                                             # world metres
        def f(o):
            i = 2 * o["anchors"]["id"].index("spawn.default")
            o["anchors"]["xz"][i:i + 2] = [round(10 * x), round(10 * z)]
        return js("places.json", f)
    m = json.loads(files["manifest.json"])
    o = json.loads(files[signal])
    k = o["props"]["type"].index(2)
    post = [m["world"][w] + m["tileSize"] * o[i] + v / 10 for w, i, v in zip(("xMin", "zMin"), ("ix", "iz"), o["props"]["xz"][2 * k:])]
    tests = [
        (spawn_at(-75, 33), "a building stands 1.00 m from spawn.default"),
        (spawn_at(post[0] + 1, post[1]), "a prop stands"),
        (js(terrace, lambda o: o["bld"]["party"].__setitem__(0, o["bld"]["party"][0] ^ 1)), "party edge without another footprint"),
        (js(terrace, lambda o: o["bld"]["party"].__setitem__(0, 1 << 30)), "bit beyond the last vertex"),
        (js(terrace, lambda o: o["bld"]["palette"].__setitem__(o["bld"]["palette"].index(2), 5)), "differ in kind and palette"),
        (js(terrace, lambda o: o["bld"]["ref"].clear()), "must exist exactly for landmark and venue"),
        (js(big("surf"), lambda o: o["surf"]["cls"].__setitem__(0, 1)), "class sea"),
        (js(big("surf"), lambda o: o["surf"]["xz"].__setitem__(0, 9000)), "vertex outside"),
        (js(big("surf"), lambda o: o["surf"]["n"].__setitem__(0, -4)), "values, expected"),
        (js(big("surf"), lambda o: o["surf"]["n"].append(-3)), "n asks for"),
        (js(big("surf"), lambda o: o.pop("rail")), "keys"),
        (js(wide, lambda o: swap(o["trees"]["scale"], 0, 1)), None),         # a legal change: only the hash differs
        (js(wide, lambda o: o["trees"]["xz"].__setitem__(0, 4990)), "another tile or quadrant"),
        (js(wide, lambda o: o["trees"]["q"].__setitem__(0, 0)), "trees.q"),
        (js(wide, lambda o: o["trees"]["scale"].__setitem__(0, 1.5)), "flat array of integers"),
        (js(wide, lambda o: o["trees"]["species"].__setitem__(0, 99)), "class id"),
        (js(signal, lambda o: o["props"]["ref"].__setitem__(1, 99)), "target does not exist"),
        (js(big("kerbs"), lambda o: o["surf"].update(cls=[], n=[], xz=[])), "no pavement polygon on the left"),
        (js(big("marks"), lambda o: o["marks"]["s1"].__setitem__(0, 60000)), "s1 beyond the edge"),
        (js("tiles/t_2_0.json", lambda o: o["decks"]["y"].__setitem__(2, 500)), "abutment"),
        (js("tiles/t_2_0.json", lambda o: o["decks"]["ends"].__setitem__(0, 0)), "without a matching piece"),
        (js(big("rail"), lambda o: o["rail"]["s0"].__setitem__(0, o["rail"]["s0"][0] + 40)), "does not lie on the track"),
        (js("roads.json", lambda o: o["edges"]["ctlR"].__setitem__(0, 2)), "end must mark exactly"),
        (js("roads.json", lambda o: o["edges"]["yEdge"].__setitem__(0, 0)), "exactly the edges with flag bridge"),
        (js("roads.json", lambda o: o["edges"]["lanesB"].__setitem__(0, 0)), "flag oneway"),
        (js("roads.json", lambda o: swap(o["nodes"]["xz"], 1, 5)), "not sorted by z, x"),
        (js("roads.json", lambda o: o["crossings"]["s"].__setitem__(0, 60000)), "s beyond the edge"),
        (js("roads.json", lambda o: o["signals"]["de"].__setitem__(0, 0)), "every permitted approach"),
        (js("roads.json", lambda o: o["turns"].__setitem__(1, 0)), "does not leave the node"),
        (js("paths.json", lambda o: o["edges"]["ref"].clear()), "kind crossing without ref"),
        (js("places.json", lambda o: o["anchors"]["zone"].__setitem__(0, 0)), "zone differs from zoneAt"),
        (js("places.json", lambda o: o["landmarks"]["name"].__setitem__(0, "X")), "generic"),
        (js("far/f_0_0.json", lambda o: o["area"].__setitem__(0, 5)), "outside 20"),
        (js("far/f_0_0.json", lambda o: swap(o["tiles"], 0, 4)), "sort order"),
        (js("far/f_0_0.json", lambda o: o["tiles"].__setitem__(3, 9)), "ranges do not cover"),
        (js("chart.json", lambda o: o["depth"]["level"].__setitem__(0, -30)), "level is not"),
        (js("manifest.json", lambda o: o["counts"].__setitem__("trees", 1)), "counts.trees = 1"),
        (js("manifest.json", lambda o: o["max"]["quad"].__setitem__("bld", 1)), "max.quad differs"),
        (js("manifest.json", lambda o: o.__setitem__("build", "0" * 16)), "the files hash to"),
        (pixel("terrain/height.png", lambda a: a.__setitem__((0, 0, 2), 1)), "class sea and negative height"),
        (pixel("terrain/height.png", lambda a: a.__setitem__((0, 0), (19, 136, 0))), "height 0 at pixel"),
        (pixel("terrain/backdrop.png", lambda a: a.__setitem__((0, 0, 3), 254)), "alpha below 255"),
        (lambda fs: fs.__setitem__("terrain/height.png", fs["terrain/height.png"][:60] + b"\0" + fs["terrain/height.png"][61:]), "CRC"),
        (lambda fs: fs.__setitem__("notes.txt", b"x"), "not a file of the format"),
        (lambda fs: fs.pop(wide), "missing"),
        (lambda fs: fs.__setitem__("roads.json", fs["roads.json"] + b"\n"), "canonical byte form"),
        (lambda fs: fs.__setitem__("chart.json", b" " * 400_001 + fs["chart.json"]), "at most 400 KB")]
    for k, (change, text) in enumerate(tests):
        fs = dict(files)
        change(fs)
        if text != "the files hash to" and k != len(tests) and b'"build":"' in fs["manifest.json"]:     # keep the hash right
            m = json.loads(fs["manifest.json"])
            m["build"] = encode.build_hash(fs)
            fs["manifest.json"] = encode.json_bytes(m)
        w = work()
        try:
            build.write_root(fs, w)
            rep = validate.validate(w)
        except Exception as e:
            raise AssertionError(f"corruption {k} ({text}): the validator crashed: {type(e).__name__}: {e}")
        finally:
            shutil.rmtree(w)
        if text is None:
            same([e for e in rep.errors if "sort" not in e], [], f"corruption {k}")
        else:
            true(any(text in e for e in rep.errors), f"corruption {k}: {text!r} not reported; got {rep.errors[:4]}")


# ---------------------------------------------------------------- pieces

@case
def rounding_and_rings():
    same(encode.q10([0.05, -0.05, 0.049, -0.051]).tolist(), [1, 0, 0, -1], "round half up")
    ring = np.array([[10, 10], [10, 0], [0, 0], [0, 10]])
    want = [[0, 0], [0, 10], [10, 10], [10, 0]]
    for r in (ring, ring[::-1], np.roll(ring, 2, axis=0)):
        same(encode.canonical_ring(r).tolist(), want, "outer ring")
    same(encode.canonical_ring(ring, hole=True).tolist(), [[0, 0], [10, 0], [10, 10], [0, 10]], "hole")
    # flags follow their edges through reversal, rotation and a collapsed edge
    r = np.array([[10, 10], [10, 0], [10, 0], [0, 0], [0, 10]])
    c, f = encode.canonical_ring(r, edge_flags=[True, True, False, False, False])      # east side; the collapsed edge
    e = {tuple(sorted((tuple(a), tuple(b)))): bool(k) for a, b, k in zip(c.tolist(), np.roll(c, -1, axis=0).tolist(), f)}
    same([k for k, v in e.items() if v], [((10, 0), (10, 10))], "flag of the east side")
    same(encode.canonical_ring(np.array([[0, 0], [5, 5], [5, 5], [0, 0]])), None, "degenerate ring")
    same(encode.party_words([k in (0, 4, 33) for k in range(40)]), [17, 2], "party words")


@case
def png():
    """All five filters are written and read back; the minimum rule holds; both colour types."""
    rng = np.random.default_rng(3)
    y, x = np.mgrid[0:64, 0:90]
    img = np.dstack([x * 2 + y, (x * y) >> 3, rng.integers(0, 9, x.shape)]).astype(np.uint8)
    img[10:14] = 7
    img[20:30] = rng.integers(0, 255, img[20:30].shape)
    img[40:50] = np.cumsum(rng.integers(0, 3, img[40:50].shape), axis=0)
    for a in (img, np.dstack([img, np.full(x.shape, 255, np.uint8)])):
        b, bad = validate.read_png(encode.png_bytes(a))
        same((bad, bool((a == b).all())), ([], True), "PNG round trip")
    from PIL import Image
    import io
    true((np.asarray(Image.open(io.BytesIO(encode.png_bytes(img)))) == img).all(), "Pillow reads other pixels")


@case
def cutting():
    s = Spec(name="t", x_min=0, x_max=1000, z_min=0, z_max=1000)
    pieces = geometry.cut_line([(100, 100), (400, 100), (400, 700)], [[0.0], [30.0], [90.0]], s)
    same([(p.ix, p.iz, p.q) for p in pieces], [(0, 0, 0), (0, 0, 1), (0, 0, 3), (0, 1, 1)], "cells")
    same([p.pts.tolist() for p in pieces][:2], [[[1000, 1000], [2500, 1000]], [[2500, 1000], [4000, 1000], [4000, 2500]]], "pieces")
    same([round(float(p.extra[-1, 0]), 6) for p in pieces], [15.0, 45.0, 70.0, 90.0], "interpolated values")
    same([(p.first, p.last) for p in pieces], [(True, False), (False, False), (False, False), (False, True)], "ends")
    # through a corner: one vertex on both lines; and a run along a line belongs to the south or east
    same([p.pts.tolist() for p in geometry.cut_line([(240, 240), (260, 260)], None, s)], [[[2400, 2400], [2500, 2500]], [[2500, 2500], [2600, 2600]]], "corner")
    same([(p.ix, p.q) for p in geometry.cut_line([(250, 10), (250, 90)], None, s)], [(0, 1)], "on a line")
    # touching a line without crossing it does not cut
    same(len(geometry.cut_line([(200, 100), (250, 150), (200, 200)], None, s)), 1, "touch")
    # leaving the world and coming back
    same([p.pts.tolist() for p in geometry.cut_line([(990, 10), (1010, 10), (1010, 30), (990, 30)], None, s)],
         [[[9900, 100], [10000, 100]], [[10000, 300], [9900, 300]]], "world border")
    # a figure of eight is split where it meets itself
    p = geometry.cut_line([(10, 10), (30, 10), (30, 30), (20, 10), (20, 5)], None, s, True)
    same(len(p), 1, "no repeated vertex")
    p = geometry.cut_line([(10, 10), (20, 10), (30, 10), (30, 30), (20, 10), (20, 5)], None, s, True)
    true(len(p) > 1 and all(len({tuple(v) for v in q.pts.tolist()}) >= len(q.pts) - 1 for q in p), "repeated vertex")
    # random polylines: pieces chain up, stay in their cell and keep the length
    rng = np.random.default_rng(5)
    for _ in range(300):
        line = np.cumsum(rng.uniform(-90, 90, (12, 2)), axis=0) + 500
        line = line[np.concatenate([[True], np.hypot(*np.diff(line, axis=0).T) > 0])]
        got = geometry.cut_line(line, None, s)
        inside = shapely.LineString(line).intersection(shapely.box(0, 0, 1000, 1000)).length
        true(abs(sum(geometry.cumlen(p.pts / 10)[-1] for p in got) - inside) < 0.15 * (len(got) + len(line)), "length")
        for p in got:
            lo = np.array(s.origin_dm(p.ix, p.iz)) + 2500 * np.array([p.q & 1, p.q >> 1])
            true(((p.pts >= lo) & (p.pts <= lo + 2500)).all(), "piece leaves its quadrant")


@case
def polygon_cells():
    """Random polygons with holes: the tile pieces tile the plane, stay simple and strict."""
    s = Spec(name="t", x_min=0, x_max=2000, z_min=0, z_max=1500)
    rng = np.random.default_rng(11)
    circles = shapely.buffer(shapely.points(rng.uniform(100, 1900, 300), rng.uniform(100, 1400, 300)), rng.uniform(4, 60, 300))
    g = shapely.difference(shapely.union_all(circles), shapely.union_all(shapely.buffer(shapely.centroid(circles), 2.5)))
    parts, src, ix, iz = geometry.clip_to_cells([g], s, s.tile, 8)
    total = 0
    for k, polys in enumerate(geometry.round_polygons(parts)):
        x0, z0 = s.origin_dm(int(ix[k]), int(iz[k]))
        for rings in polys:
            p = geometry.rings_polygon(rings)
            true(p.is_valid and (not p.interiors or geometry._strict(p)), "ring rules")
            total += p.intersection(shapely.box(x0, z0, x0 + 5000, z0 + 5000)).area / 100
    true(abs(total - g.area) < 2e-4 * g.area, f"area {total:.1f}, input {g.area:.1f}")


# ---------------------------------------------------------------- worked examples of DATA_FORMAT

class _Stub:
    def __init__(self, **k):
        self.__dict__.update(k)


def _doc_block(start):
    """The JSON object of DATA_FORMAT.md that begins with `start`, without its line breaks."""
    text = (paths.PROJECT / "docs" / "DATA_FORMAT.md").read_text(encoding="utf-8")
    block = text[text.index(start):]
    block = block[:block.index("```")]
    return "".join(l.strip() for l in block.splitlines()).encode()


@case
def example_tile():
    """7.1: the tile 12_13 of the document, from the world coordinates of 7.2–7.11, byte for byte.

    Left out of the input because the document shows one record per section: the other
    footprints of mass 18344 (so the neighbour test of the party walls is not run)."""
    L, P = shapely.LineString, shapely.Polygon
    w = work()
    try:
        W = lambda sec, t: records.write(w / "s", sec, t)
        W("surf", {"geom": [P([(-412, -391.5), (-412, -377), (-404, -372.5), (-396.4, -377), (-396.4, -391.5)],
                              [[(-406, -386), (-402, -386), (-402, -382), (-406, -382)]])], "cls": ["plaza"]})
        W("kerbs", {"geom": [L([(-431.2, -402.5), (-418.7, -402.6), (-409.9, -403.4), (-404.3, -406.8)])], "width": [1.8]})
        W("marks", {"type": ["zebra", "centreDashed", "arrowStraightRight"], "edge": ["A"] * 3, "s0": [88.0, 15.0, 70.0],
                    "s1": [92.0, 81.2, 70.0], "o0": [-3.0, 0.0, 1.5], "o1": [3.0, 0.0, 1.5]})
        W("bld", {"key": ["b"], "mass": ["b"], "geom": [P([(-388.4, -412), (-388.4, -398.3), (-381.2, -398.3), (-381.2, -405.5),
                                                          (-376.9, -405.5), (-376.9, -412)])],
                  "kind": ["townhouse"], "floors": [3], "height": [9.6], "base": [14.3], "roof": ["hip"], "palette": ["yellow"],
                  "style": ["azulejo"], "flags": ["shop"], "party": [[True, False, False, False, True, False]]})
        W("trees", {"x": [-398.8], "z": [-383.4], "species": ["plane"], "scale": [1.15]})
        W("props", {"type": ["signal"], "x": [-368.8], "z": [-399.1], "heading": [232.0], "signal": ["g"], "group": [1]})
        W("barriers", {"type": ["wall"], "height": [1.8], "geom": [L([(-371.5, -398.3), (-371.5, -412.4), (-360.2, -412.9)])]})
        W("parking", {"kind": ["bay"], "x": [-275.9], "z": [-453.2], "heading": [99.0], "y": [18.5]})
        W("decks", {"kind": ["road"], "width": [9.0], "end_a": ["abutment"], "end_b": ["cut"], "edge": ["B"], "y": [[18.6, 18.4, 18.2]],
                    "geom": [L([(-290, -455), (-270.4, -451.8), (-250, -455)])]})
        inp = Inputs({"s": w / "s"}, quiet)
    finally:
        shutil.rmtree(w)
    line = np.array([(-452.3, -402.9), (-431.0, -405.1), (-409.6, -411.8), (-390.2, -426.7), (-371.8, -446.0)])
    edge = Edge("A", L(line), q10(line[0]), q10(line[-1]), None, "x")
    # track 0 reaches the tile's west border 3120.4 m from its beginning
    track = np.array([(-3620.4, -143.6), (-500, -143.6), (-441.3, -139.2), (-375, -131)])
    tr = Edge("t", L(track), q10(track[0]), q10(track[-1]), [4.1, 4.1, 4.1, 4.2], "x")
    roads = _Stub(edge_id={"A": 9051, "B": 9120}, edges={9051: edge}, width={9051: 60}, signal_id={"g": 17}, tracks=[tr])
    for r in ("road_edges", "road_signals"):
        inp.present.add(r)
    t = tiles.Tiles(inp, Spec(), roads, _Stub(landmark_id={}, anchor_id={}), None, quiet)
    t._party = lambda *_: None
    t.surf(), t.lines(), t.marks(), t.points(), t.bld()
    obj = t.files()[12, 13]
    same(obj["bld"]["mass"], [0], "the only mass is number 0")
    obj["bld"]["mass"] = [18344]                                 # its number in the document's world
    same(encode.json_bytes(obj).decode(), _doc_block('{"v":1,"ix":12,"iz":13,').decode(), "tile 12_13")
    same([round(edge.length, 3), [round(v, 3) for v in edge.cum[1:4]]], [94.965, [21.413, 43.838, 68.299]], "lengths of edge 9051")


@case
def example_files():
    """The worked examples of sections 4, 6, 8–12 whose input and encoding are both given."""
    # 4: height values; 6: backdrop
    same([divmod(encode.qk(h + 100, 50), 256) for h in (13.0, -3.26, 400.0, -5.0)], [(22, 18), (18, 229), (97, 168), (18, 142)], "heights")
    # 8.2: edge 9051 and the heights of edge 9120
    L = shapely.LineString
    m = np.array([(-452.3, -402.9), (-431.0, -405.1), (-409.6, -411.8), (-390.2, -426.7), (-371.8, -446.0)])
    e = Edge("e", L(m), [-4523, -4029], [-3718, -4460], None, "x")
    b = np.array([(-290, -455), (-270.4, -451.8), (-250, -455)])
    n, xz, y_edge, y = _edge_columns([e, Edge("b", L(b), q10(b[0]), q10(b[-1]), [18.6, 18.4, 18.2], "x")])
    same((n, xz[:6], y_edge, y), ([3, 1], [213, -22, 214, -67, 194, -149], [1], [186, -2, -2]), "edges")
    same(np.round(e.at(50.0), 1).tolist(), [-4047.1, -4155.5], "point at s = 50 m")
    # 8.8: a track
    same(encode.encode_lines([q10([(5978, -821), (5236, -658), (4241, -414)])]), ([3], [59780, -8210, -7420, 1630, -9950, 2440]), "track")
    same(encode.encode_runs([q10([6.2, 5.3, 4.1])]), [62, -9, -12], "track heights")
    # 9: a path edge
    p = np.array([(-430.1, -401.2), (-421.7, -400.9), (-413.0, -401.0)])
    e = Edge("p", L(p), q10(p[0]), q10(p[-1]), None, "x")
    same((_edge_columns([e])[:2], round(e.length, 2)), (([1], [84, 3]), 17.11), "path edge")

    # 10, 11: whole objects from tables
    w = work()
    try:
        monte = [(2199, -753), (1622, -694), (1591, -296), (1953, -9), (2394, -235)]
        records.write(w / "s", "zones", {"name": ["Monte Estoril"], "kind": ["neighbourhood"], "x": [2051.0], "z": [-332.0], "geom": [shapely.Polygon(monte)]})
        records.write(w / "s", "landmarks", {"id": ["boca_do_inferno", "casino"], "kind": ["cape", "casino"], "name": ["Boca do Inferno", ""],
                                             "x": [-887.0, 1.0], "z": [955.0, 2.0], "radius": [60.0, 80.0]})
        records.write(w / "s", "facilities", {"kind": ["fuel"], "x": [1042.0], "z": [-1593.0], "heading": [270.0]})
        records.write(w / "s", "anchors", {"id": ["spawn.default"], "x": [185.0], "z": [-64.0], "heading": [215.0]})
        records.write(w / "s", "far", {"mass": ["m"], "geom": [shapely.box(-388, -412, -377, -398)], "base": [14.3], "height": [10.6], "tone": ["yellow"], "area": [154.0]})
        inp = Inputs({"s": w / "s"}, quiet)
    finally:
        shutil.rmtree(w)
    p = Places(inp, Spec(), None, quiet).json
    z = p["zones"]
    same((z["name"], z["kind"], z["label"], z["rings"], z["n"], z["xz"]),
         (["Monte Estoril"], [3], [20510, -3320], [1], [5], [21990, -7530, -5770, 590, -310, 3980, 3620, 2870, 4410, -2260]), "zone")
    # the document's area 4201 belongs to the full division polygon, which it does not give
    same(z["area"], [encode.qk(shapely.Polygon(monte).area, 0.01)], "area of the polygon given")
    lm, f, a = p["landmarks"], p["facilities"], p["anchors"]
    same((lm["id"][0], lm["kind"][0], lm["name"][0], lm["xz"][:2], lm["radius"][0]), ("boca_do_inferno", 0, "Boca do Inferno", [-8870, 9550], 60), "landmark")
    same((f["kind"], f["xz"], f["heading"]), ([3], [10420, -15930], [270]), "facility")
    same((a["id"], a["kind"], a["type"], a["xz"], a["heading"], a["y"]), (["spawn.default"], [0], [0], [1850, -640], [215], []), "anchor")
    chunk = far_chunks(inp, Spec(), _Stub(mass_id={}, mass_centroid={}), quiet)[2, 2]
    same({k: chunk[k] for k in ("tiles", "n", "xz", "base", "height", "tone", "area")},
         {"tiles": [12, 13, 0, 1], "n": [4], "xz": [1112, 1588, 0, 14, 11, 0, 0, -14], "base": [14], "height": [11], "tone": [2], "area": [154]}, "far record")
    # 12: chart, from explicit tables
    w = work()
    try:
        records.write(w / "s", "chart_land", {"geom": [shapely.Polygon([(-3125, 1482), (-3131, 1491), (-3120, 1495), (-3117, 1483)])]})
        records.write(w / "s", "chart_beach", {"geom": []})
        records.write(w / "s", "chart_depth", {"geom": [L([(-2150, 1900), (-1750, 1960), (-1360, 1870)])], "level": [-5]})
        inp = Inputs({"s": w / "s"}, quiet)
    finally:
        shutil.rmtree(w)
    from common.raster import NODES
    c = chart_json(inp, Spec(), _Stub(grid=NODES, h=np.ones(NODES.shape), sea=np.zeros(NODES.shape, bool)), {})
    same(c["land"], {"n": [4], "xz": [-31250, 14820, -60, 90, 110, 40, 30, -120]}, "islet")
    same(c["depth"], {"level": [-50], "n": [3], "xz": [-21500, 19000, 4000, 600, 3900, -900]}, "contour")


@case
def manifest_form():
    """3.1: keys, constants and numbers as the document prints them for the real world."""
    w = work()
    try:
        m = json.loads(build.build({}, Spec(), quiet)["manifest.json"])
    finally:
        shutil.rmtree(w)
    doc = _doc_block('{"format":1,"name":"costa-do-sol"').decode()
    head = doc[doc.index('"attribution"'):doc.index('"tiles":[')]
    mine = encode.json_bytes({k: m[k] for k in list(m)[3:list(m).index("tiles")]}).decode()[1:-1] + ","
    same(mine, head.replace("} ", "}"), "manifest up to the tile list")
    raw = json.loads((paths.OVERRIDES / "classes.json").read_text(encoding="utf-8"))
    true(m["classes"] == raw and list(m["classes"]) == list(raw), "classes are not verbatim")


@case
def fixture_world():
    """The validator accepts the hand-made fixture world, written by an independent encoder."""
    root = paths.PROJECT / "tests" / "fixtures" / "world"
    if not (root / "manifest.json").exists():
        return "skip: no fixture world"
    same(validate.validate(root).errors, [], "fixture")


@case
def documentation():
    """RECORDS.md shows the schemas as they are in common/records.py."""
    text = (paths.PIPELINE / "RECORDS.md").read_text(encoding="utf-8")
    true(records.update_doc(text) == text, "RECORDS.md is out of date: run python -m tools.pipeline.common.records")


def main(argv):
    if argv == ["--list"]:
        print(json.dumps(list(CASES)))
        return 0
    bad = 0
    for name in argv or CASES:
        try:
            res = CASES[name]()
        except Exception as e:
            bad += 1
            res = f"{type(e).__name__}: {e}"
            if not isinstance(e, AssertionError):
                res += "\n" + traceback.format_exc()
        print(json.dumps({name: res}), flush=True)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

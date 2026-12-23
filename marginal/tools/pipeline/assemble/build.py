"""Runs the assembly: stage directories in, a validated data root out."""
import contextlib
import re

import numpy as np

from common import classes, encode, validate, world

from .chart import chart_json
from .graphs import Roads, paths_json
from .inputs import AssembleError, Inputs
from .places import Places, far_chunks
from .rasters import HeightField, backdrop_png, overview
from .spec import ATTRIBUTION, SOURCE, Spec
from .tiles import ORDER, QUAD, Tiles


DATA_FILE = re.compile(r"manifest\.json|(roads|paths|places|chart)\.json|terrain/(height\.png|backdrop\.png|overview\."
                       r"(webp|jpg|png))|tiles/t_\d+_\d+\.json|far/f_\d+_\d+\.json")
_RINGS = {"surf", "bld"}
_VERTS = {"surf": "surfVerts", "kerbs": "kerbVerts", "bld": "bldVerts", "barriers": "barrierVerts",
          "decks": "deckVerts", "rail": "railVerts"}
_LEAD = {"surf": "cls", "kerbs": "width", "marks": "type", "bld": "base", "trees": "species", "props": "type",
         "barriers": "type", "parking": "kind", "decks": "kind", "rail": "track"}


def _maxima(tiles, far):
    """The `max` object of the manifest (3.1)."""
    keys = []
    for s in ORDER:
        keys += [s] + ([s + "Rings"] if s in _RINGS else []) + ([_VERTS[s]] if s in _VERTS else [])
    tile, quad = dict.fromkeys(keys, 0), dict.fromkeys(keys[3:], 0)
    qp, qt = [0] * len(classes.names("propType")), [0] * len(classes.names("treeSpecies"))
    for t in tiles.values():
        for s in ORDER:
            c = t[s]
            count = len(c[_LEAD[s]])
            n = c.get("n", [])
            tile[s] = max(tile[s], count)
            if s in _RINGS:
                tile[s + "Rings"] = max(tile[s + "Rings"], len(n))
            if s in _VERTS:
                tile[_VERTS[s]] = max(tile[_VERTS[s]], sum(map(abs, n)))
            if s == "surf":
                continue
            starts = np.concatenate([[0], np.cumsum(c["q"])])
            ring0 = [i for i, v in enumerate(n) if v > 0] + [len(n)] if n else []
            for q in range(4):
                a, b = int(starts[q]), int(starts[q + 1])
                quad[s] = max(quad[s], b - a)
                if a == b:
                    continue
                if n:
                    part = n[ring0[a]:ring0[b]]
                    if s in _RINGS:
                        quad[s + "Rings"] = max(quad[s + "Rings"], len(part))
                    quad[_VERTS[s]] = max(quad[_VERTS[s]], sum(map(abs, part)))
                if s in ("props", "trees"):
                    into, col = (qp, c["type"]) if s == "props" else (qt, c["species"])
                    for k, m in zip(*np.unique(col[a:b], return_counts=True)):
                        into[k] = max(into[k], int(m))
    chunk = {"far": max((len(f["n"]) for f in far.values()), default=0),
             "farVerts": max((sum(f["n"]) for f in far.values()), default=0)}
    return {"tile": tile, "quad": quad, "quadProps": qp, "quadTrees": qt, "chunk": chunk}


def _flat(keys):
    return [int(v) for k in keys for v in k]


def build(stage_dirs, spec=None, log=print, timer=None):
    """{relative path: bytes} of the complete data root. stage_dirs: {stage name: Path}."""
    spec = spec or Spec()
    timer = timer or (lambda label: contextlib.nullcontext())
    with timer("read records"):
        inp = Inputs(stage_dirs, log)
    files = {}
    with timer("height field"):
        hf = HeightField(stage_dirs, spec, log)
        files["terrain/height.png"] = hf.png()
    with timer("backdrop and overview"):
        files["terrain/backdrop.png"] = backdrop_png(stage_dirs, spec, hf, log)
        ov_name, files_ov, ow, oh = overview(stage_dirs, spec, hf, log)
        files[ov_name] = files_ov
    with timer("graphs"):
        roads = Roads(inp, spec, log)
        paths = paths_json(inp, roads, spec)
    with timer("places"):
        places = Places(inp, spec, hf, log)
    t = Tiles(inp, spec, roads, places, hf, log)
    t.run(timer)
    with timer("tile files"):
        tiles = t.files()
        for (ix, iz), obj in tiles.items():
            files[f"tiles/t_{ix}_{iz}.json"] = encode.json_bytes(obj)
    with timer("far chunks and chart"):
        far = far_chunks(inp, spec, t, log)
        for (cx, cz), obj in far.items():
            files[f"far/f_{cx}_{cz}.json"] = encode.json_bytes(obj)
        chart = chart_json(inp, spec, hf, stage_dirs)
    for name, obj in (("roads", roads.json), ("paths", paths), ("places", places.json), ("chart", chart)):
        files[f"{name}.json"] = encode.json_bytes(obj)

    total = lambda s: sum(len(x[s][_LEAD[s]]) for x in tiles.values())
    counts = {"tiles": len(tiles), "farChunks": len(far), "masses": len(t.mass_id), **{s: total(s) for s in ORDER},
              "farBuildings": sum(len(f["n"]) for f in far.values()), "roadNodes": len(roads.json["nodes"]["flags"]),
              "roadEdges": len(roads.edges), "pathNodes": len(paths["nodes"]["xz"]) // 2,
              "pathEdges": len(paths["edges"]["a"]), "zones": len(places.json["zones"]["name"]),
              "landmarks": len(places.json["landmarks"]["id"]), "facilities": len(places.json["facilities"]["kind"]),
              "anchors": len(places.json["anchors"]["id"])}
    n, bx, bz, size = spec.backdrop
    g = spec.grid
    files["manifest.json"] = encode.json_bytes({
        "format": 1, "name": spec.name, "build": encode.build_hash(files), "attribution": ATTRIBUTION,
        "source": SOURCE,
        "projection": {"lat0": world.LAT0, "lon0": world.LON0, "kx": world.KX, "kz": world.KZ},
        "world": {"xMin": spec.x_min, "xMax": spec.x_max, "zMin": spec.z_min, "zMax": spec.z_max},
        "tileSize": spec.tile, "tilesX": spec.tiles_x, "tilesZ": spec.tiles_z, "chunkTiles": spec.chunk_tiles,
        "chunksX": spec.chunks_x, "chunksZ": spec.chunks_z,
        "grid": {"step": spec.step, "w": g.w, "h": g.h, "scale": spec.scale, "offset": spec.offset},
        "terrain": {"height": {"file": "terrain/height.png"}, "overview": {"file": ov_name, "w": ow, "h": oh},
                    "backdrop": {"file": "terrain/backdrop.png", "w": n, "h": n, "xMin": bx, "zMin": bz, "size": size}},
        "constants": spec.constants(classes.table()),
        "tiles": _flat(tiles), "far": _flat(far), "counts": counts, "max": _maxima(tiles, far),
        "classes": classes.table()})
    return files


def write_root(files, root):
    """Write the files into an empty or absent directory."""
    for name in sorted(files):
        p = root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(files[name])


def publish(files, root):
    """Replace the data root: old data files go first (manifest before all others), the new
    manifest comes last, so an interrupted run never leaves a root that loads."""
    root.mkdir(parents=True, exist_ok=True)
    old = [p for p in sorted(root.rglob("*")) if not p.is_dir()]
    alien = [p for p in old if not DATA_FILE.fullmatch(p.relative_to(root).as_posix())]
    if alien:
        raise AssembleError(f"{root} holds files that are not world data ({alien[0].relative_to(root)}, "
                            f"{len(alien)} in all); refusing to touch it")
    (root / "manifest.json").unlink(missing_ok=True)
    for p in old:
        p.unlink(missing_ok=True)
    for d in ("tiles", "far", "terrain"):
        (root / d).mkdir(exist_ok=True)
    for name in sorted(files, key=lambda f: (f == "manifest.json", f)):
        (root / name).write_bytes(files[name])


def assemble(stage_dirs, work, root, spec=None, log=print, timer=None):
    """Build into `work`, validate the files read back from there, then publish to `root`."""
    timer = timer or (lambda label: contextlib.nullcontext())
    files = build(stage_dirs, spec, log, timer)
    write_root(files, work)
    with timer("validation"):
        rep = validate.validate(work)
    for w in rep.warnings:
        log(f"WARNING {w}")
    if rep.errors:
        for e in rep.errors[:40]:
            log(f"INVALID {e}")
        raise AssembleError(f"{len(rep.errors)} validation errors; {root} was not touched, the rejected files are "
                            f"in {work}. First: {rep.errors[0]}")
    publish(files, root)
    return files, rep

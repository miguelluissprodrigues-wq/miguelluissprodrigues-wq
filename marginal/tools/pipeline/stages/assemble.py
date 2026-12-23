"""The only writer of the data root (see assemble.md; code in tools/pipeline/assemble/)."""
from assemble import build
from common import records
from common.stage import StageError

NAME = "assemble"
DEPS = []
# Every stage that may hand over records or rasters. All optional: any subset assembles.
OPTIONAL = ["terrain_base", "roads", "streets", "grade", "buildings", "buildings_heights", "far_buildings",
            "graph_roads", "graph_paths", "places", "landmark_link", "surfaces", "marks", "cover", "overview",
            "backdrop", "chart", "rail", "trees", "props", "barriers", "parking"]


def run(ctx):
    dirs = {name: ctx.dep(name) for name in OPTIONAL if ctx.has(name)}
    for d in sorted(ctx.out.parent.iterdir()):
        if d.name not in dirs and d.is_dir() and records.sections(d):
            if d.name not in OPTIONAL:
                raise StageError(f"stage {d.name!r} wrote records but is not listed in OPTIONAL of stages/assemble.py "
                                 "(if that stage no longer exists, delete its output directory)")
            ctx.log(f"WARNING: {d.name} has no stage file, or its output is incomplete or was modified; ignored")
    for name, d in dirs.items():
        sec = records.sections(d)
        if sec:
            ctx.log(f"{name}: {', '.join(sec)}")
    files, _ = build.assemble(dirs, ctx.out / "root", ctx.data_out, log=ctx.log, timer=ctx.timer)
    total = sum(map(len, files.values()))
    ctx.log(f"{len(files)} files, {total / 1e6:.2f} MB → {ctx.data_out}")
    tiles = sorted(((len(v), k) for k, v in files.items() if k.startswith("tiles/")), reverse=True)
    for size, name in tiles[:5]:
        ctx.log(f"  {name}: {size / 1000:.1f} KB")

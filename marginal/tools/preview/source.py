"""Where preview layers read from: stage outputs, raw map data, an assembled data root."""
import functools
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "pipeline"))
from common import classes, geom, paths, table  # noqa: E402


class Source:
    """src.stage(name) -> Path; src.table(stage, file); src.raw(key, ...); src.data -> Path | None."""

    def __init__(self, stage_dir=None, data=None, options=()):
        self.stage_dir = pathlib.Path(stage_dir or paths.STAGE_OUT)
        self.data = pathlib.Path(data) if data else None
        self.options = set(options)             # free words from --opt, for layers to test

    def has(self, stage):
        """Whether the stage has output (complete or not)."""
        return (self.stage_dir / stage).is_dir()

    def stage(self, name):
        """Output directory of a stage."""
        if not self.has(name):
            raise FileNotFoundError(f"stage {name!r} has no output in {self.stage_dir}")
        return self.stage_dir / name

    @functools.lru_cache(maxsize=None)
    def table(self, stage, file):
        """A table (common.table) written by a stage."""
        return table.load(self.stage(stage) / file)

    @functools.lru_cache(maxsize=None)
    def array(self, stage, file):
        """A .npy raster written by a stage (memory-mapped)."""
        import numpy as np
        return np.load(self.stage(stage) / file, mmap_mode="r")

    @functools.lru_cache(maxsize=None)
    def raw(self, key, columns=(), subtypes=None, classes=None):
        """Raw map data in world metres (common.geom.load_raw)."""
        return geom.load_raw(paths.RAW / f"raw_{key}.parquet", columns, subtypes=subtypes, classes=classes)

    @functools.lru_cache(maxsize=None)
    def json(self, relative):
        """A JSON file of the assembled data root given with --data."""
        if self.data is None:
            raise FileNotFoundError("this layer needs --data DIR")
        return json.loads((self.data / relative).read_text(encoding="utf-8"))

    def color(self, enum, name):
        """`color` of a class of the class table."""
        return classes.entry(enum, name)["color"]

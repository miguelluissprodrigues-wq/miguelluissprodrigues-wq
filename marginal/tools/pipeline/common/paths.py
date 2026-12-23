"""Fixed locations of the project tree. No other module builds these paths itself."""
import pathlib

PIPELINE = pathlib.Path(__file__).resolve().parents[1]      # tools/pipeline
PROJECT = PIPELINE.parents[1]                               # marginal/
OVERRIDES = PIPELINE / "overrides"
STAGES = PIPELINE / "stages"
CACHE = PROJECT / ".cache"
RAW = CACHE / "raw"
DEM = CACHE / "dem"
STAGE_OUT = CACHE / "stage"
GEOM_CACHE = CACHE / "geom"
DATA = PROJECT / "data"

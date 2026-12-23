"""World geometry and the fixed manifest values. Every other module takes sizes from a Spec."""
import dataclasses
import math

import numpy as np

from common import world
from common.raster import Grid
from fetch_overture import RELEASE

ATTRIBUTION = ("Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. Elevation: "
               "Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).")
SOURCE = {"overture": RELEASE, "dem": "terrarium-z14"}
MAX_BLD = 240.0          # m, [D 6]
SIMPLIFY_SURF = 0.15     # m, DESIGN 5.4
SIMPLIFY_MAP = 2.0       # m, chart and zones
MIN_PIECE = 3            # dm, 2.7
MIN_RING = 0.05          # m², 13.4


@dataclasses.dataclass(frozen=True)
class Spec:
    """All sizes in metres. The defaults are the real world (common.world)."""
    name: str = "costa-do-sol"
    x_min: int = int(world.X_MIN)
    x_max: int = int(world.X_MAX)
    z_min: int = int(world.Z_MIN)
    z_max: int = int(world.Z_MAX)
    tile: int = int(world.TILE)
    chunk_tiles: int = world.CHUNK_TILES
    step: int = int(world.STEP)
    scale: float = world.HEIGHT_SCALE
    offset: float = world.HEIGHT_OFFSET
    backdrop: tuple = (1024, -40000, -40000, 80000)      # pixels, xMin, zMin, size

    tiles_x = property(lambda s: (s.x_max - s.x_min) // s.tile)
    tiles_z = property(lambda s: (s.z_max - s.z_min) // s.tile)
    chunks_x = property(lambda s: math.ceil(s.tiles_x / s.chunk_tiles))
    chunks_z = property(lambda s: math.ceil(s.tiles_z / s.chunk_tiles))
    grid = property(lambda s: Grid(s.x_min, s.z_min, s.step, (s.x_max - s.x_min) // s.step + 1,
                                   (s.z_max - s.z_min) // s.step + 1))
    half = property(lambda s: s.tile // 2)

    def constants(self, classes):
        raise_ = next(e["raise"] for e in classes["surface"] if e["name"] == "pavement")
        return {"surfMargin": 8, "kerbHeight": raise_, "deckAbutment": 5, "pierHeight": 1.2,
                "zonePointRadius": 800, "farMinArea": 20, "railGauge": 1.668}

    # -- integer decimetre frame ------------------------------------------------
    def origin_dm(self, ix, iz):
        return 10 * (self.x_min + self.tile * ix), 10 * (self.z_min + self.tile * iz)

    def cell_of_dm(self, x, z):
        """(ix, iz, q) of points in world decimetres (ints or floats, arrays), 2.1."""
        x, z = np.asarray(x, dtype=np.float64), np.asarray(z, dtype=np.float64)
        t = 10 * self.tile
        ix = np.clip(np.floor((x - 10 * self.x_min) / t), 0, self.tiles_x - 1).astype(np.int64)
        iz = np.clip(np.floor((z - 10 * self.z_min) / t), 0, self.tiles_z - 1).astype(np.int64)
        x0, z0 = self.origin_dm(ix, iz)
        q = (x >= x0 + t // 2).astype(np.int64) + 2 * (z >= z0 + t // 2).astype(np.int64)
        return ix, iz, q

    def inside_dm(self, x, z):
        x, z = np.asarray(x), np.asarray(z)
        return (x >= 10 * self.x_min) & (x <= 10 * self.x_max) & (z >= 10 * self.z_min) & (z <= 10 * self.z_max)

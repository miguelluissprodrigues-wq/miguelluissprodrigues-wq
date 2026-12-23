"""The whole world as one colour picture, the ground seen from far away. Outputs: overview.md."""
import json

import cv2
import numpy as np
import scipy.ndimage as ndi
import shapely
from PIL import Image

from common import classes, rng, table, world
from common.stage import check

NAME = "overview"
DEPS = ["terrain_base", "surfaces", "streets", "cover", "grade", "buildings", "roads"]
OPTIONAL = []
OVERRIDES = []

SUB = 2                            # classes.npy has 2 x 2 cells per pixel
LIMIT = 1_200_000

# Muted colours for the distance: class -> (sRGB, strength of the mottling). Grass is dry, woods are dark.
COLOR = {
    "ground": ("#A89A78", 0.10), "sand": ("#DCCB9E", 0.04), "rock": ("#8F8876", 0.14), "lawn": ("#7C8E57", 0.10),
    "meadow": ("#A09A68", 0.13), "scrub": ("#737A53", 0.18), "forest": ("#526244", 0.20), "farmland": ("#A99B6B", 0.10),
    "dirt": ("#A08A68", 0.06), "asphalt": ("#6C6C6B", 0.03), "pavement": ("#B4AFA4", 0.03), "plaza": ("#BDB7AA", 0.04),
    "concrete": ("#A6A298", 0.05), "ballast": ("#7D766C", 0.04), "garden": ("#808C5E", 0.17), "golf": ("#778E57", 0.07),
    "pitch": ("#5F8A62", 0.04), "water": ("#55798A", 0.03), "dune": ("#CFBF92", 0.09), "parking": ("#7A7B7C", 0.05),
    "track": ("#5A5A5C", 0.02), "bare": ("#AD9C82", 0.09), "pool": ("#6FB4C2", 0.02), "gravel": ("#AFA48E", 0.05),
    "cobble": ("#8B867D", 0.03),
}
ROOF = {"tile": "#AC7459", "flat": "#B7B1A6", "shed": "#A3A5A4"}
TILED = ("hip", "gable", "pyramid")


def linear(c):
    c = np.asarray(c, dtype=np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055) * 255


def hexed(h):
    return linear([int(h[k:k + 2], 16) for k in (1, 3, 5)])


def mottle(shape):
    """Smooth random field, about -1 … 1, of several sizes; the same in every run."""
    r = np.random.Generator(np.random.PCG64(rng.hash_string("overview")))
    out = np.zeros(shape, np.float32)
    for sigma, weight in ((1.2, 0.45), (4, 0.35), (16, 0.35)):
        a = ndi.gaussian_filter(r.standard_normal(shape).astype(np.float32), sigma)
        out += weight * a / a.std()
    return np.clip(out / 1.4, -1.5, 1.5)


def run(ctx):
    k = np.load(ctx.dep("surfaces") / "classes.npy")
    h, w = k.shape
    cover = np.load(ctx.dep("cover") / "cover.npy")
    sea_id = classes.id("surface", "sea")
    j, i = np.arange(h), np.arange(w)
    # the nearest height node of every cell
    near = cover[np.minimum((j + 1) // SUB, cover.shape[0] - 1)[:, None], np.minimum((i + 1) // SUB, cover.shape[1] - 1)[None, :]]
    near = np.where(near == sea_id, classes.id("surface", "sand"), near)
    dry = np.load(ctx.dep("surfaces") / "land.npy")
    k = np.where(k == 255, near, k)

    lut, rough = np.zeros((256, 3), np.float32), np.zeros(256, np.float32)
    for name, (color, m) in COLOR.items():
        lut[classes.id("surface", name)], rough[classes.id("surface", name)] = hexed(color), m
    pic = lut[k]
    noise = mottle((h // SUB, w // SUB)).repeat(SUB, 0).repeat(SUB, 1)
    pic *= (1 + noise * rough[k])[..., None]
    del noise

    # roofs, with the shade they throw to the south-east on the ground beside them
    f = table.load(ctx.dep("buildings") / "footprints.parquet")
    tone = np.full((h, w), 0, np.uint8)
    names = list(ROOF)
    kind = np.where(np.isin(f["roof"].astype(str), TILED), 1, np.where(np.isin(f["kind"].astype(str), ("industrial", "canopy")), 3, 2))
    step = world.STEP / SUB
    for v in (3, 2, 1):
        rings = []
        for p in f["geom"][kind == v]:
            for r in (p.exterior, *p.interiors):
                rings.append(np.round(((np.asarray(r.coords) - (world.X_MIN, world.Z_MIN)) / step - 0.5) * 16).astype(np.int32))
        for r in rings:                                          # one by one: overlapping rings would cancel out
            cv2.fillPoly(tone, [r], v, cv2.LINE_8, 4)
    roof = tone > 0
    shade = ndi.shift(roof.astype(np.uint8), (1, 1), order=0).astype(bool) & ~roof
    pic[shade] *= 0.72
    for v, name in enumerate(names, 1):
        pic[tone == v] = hexed(ROOF[name])

    # trees over gardens and woods: darker specks, denser in the woods
    r = np.random.Generator(np.random.PCG64(rng.hash_string("overview trees")))
    speck = r.random((h, w), dtype=np.float32)
    for name, share in (("garden", 0.16), ("forest", 0.35), ("scrub", 0.16), ("lawn", 0.10)):
        pic[(k == classes.id("surface", name)) & ~roof & (speck < share)] *= 0.72

    # everything on decks: roads the ground does not show
    e = table.load(ctx.dep("roads") / "edges.parquet")
    raised = table.load(ctx.dep("streets") / "edges.parquet")["raised"].astype(bool)
    deck = np.zeros((h, w), np.uint8)
    for g, width in zip(e["geom"][raised], e["width"][raised]):
        p = np.round(((np.asarray(shapely.get_coordinates(g)) - (world.X_MIN, world.Z_MIN)) / step - 0.5) * 16).astype(np.int32)
        cv2.polylines(deck, [p], False, 1, max(1, round(float(width) / step)), cv2.LINE_8, 4)
    pic[(deck > 0) & dry] = hexed(COLOR["asphalt"][0])

    # to pixels: mean of the dry cells; the sea takes the rest
    wet = hexed(classes.entry("surface", "sea")["color"])
    pic[~dry] = 0

    def shrink(a):
        return a.reshape(h // SUB, SUB, w // SUB, SUB, -1).mean((1, 3))
    small, share = shrink(pic), shrink(dry[..., None].astype(np.float32))
    del pic

    height = np.load(ctx.dep("grade") / "height.npy").astype(np.float32)
    height = ndi.gaussian_filter(np.maximum(height, 0), 1.0)
    dx = (height[:-1, 1:] - height[:-1, :-1] + height[1:, 1:] - height[1:, :-1]) / (2 * world.STEP)
    dz = (height[1:, :-1] - height[:-1, :-1] + height[1:, 1:] - height[:-1, 1:]) / (2 * world.STEP)
    n = 1 / np.sqrt(1 + dx * dx + dz * dz)
    sun = np.array([-0.45, 0.78, -0.45]) / np.linalg.norm([-0.45, 0.78, -0.45])      # north-west
    light = (-dx * sun[0] + sun[1] - dz * sun[2]) * n / sun[1]
    small *= np.clip(0.35 + 0.65 * light, 0.55, 1.35)[..., None]
    small += (1 - share) * wet
    out = np.floor(srgb(small) + 0.5).astype(np.uint8)
    check(out.shape == (world.GRID_H - 1, world.GRID_W - 1, 3), f"picture size {out.shape}")
    path = ctx.out / "overview.webp"
    Image.fromarray(out, "RGB").save(path, "WEBP", quality=80, method=6)
    size = path.stat().st_size
    check(size <= LIMIT, f"overview.webp has {size} bytes")
    (ctx.out / "stats.json").write_text(json.dumps({"bytes": size}), encoding="utf-8")
    ctx.log(f"{size / 1e6:.2f} MB")

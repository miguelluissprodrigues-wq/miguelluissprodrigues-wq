"""Oblique massing view (from the south-east, 30 degrees up) of `buildings_heights`; replaces the picture below it."""
import cv2
import numpy as np
import shapely

from common import classes, raster, records, world

ORDER = 90
YAW, PITCH = np.radians(25), np.radians(32)
LIGHT = np.array([-0.45, 0.75, 0.5])                 # towards the sun: west, up, south
PITCHED = {"hip": 1, "gable": 1, "pyramid": 1}


def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)


def draw(cv, src):
    t = records.read(src.stage("buildings_heights"), "bld")
    stage = "grade" if src.has("grade") and (src.stage("grade") / "height.npy").exists() else "terrain_base"
    h = np.asarray(src.array(stage, "height.npy"))
    x1, z1, x2, z2 = cv.bounds
    cx, cz = (x1 + x2) / 2, (z1 + z2) / 2
    y0 = float(raster.height_at(h, cx, cz))
    cs, sn, sp, cp = np.cos(YAW), np.sin(YAW), np.sin(PITCH), np.cos(PITCH)

    def project(p):                                  # (n, 3) x, y, z -> pixels and depth (larger = nearer)
        dx, dy, dz = p[:, 0] - cx, p[:, 1] - y0, p[:, 2] - cz
        r, f = dx * cs + dz * -sn, dx * sn + dz * cs
        return np.column_stack([cv.w / 2 + r / cv.mpp, cv.h * 0.55 + (f * sp - dy * cp) / cv.mpp]), f * cp + dy * sp

    cv.image[:] = (205, 220, 232)
    faces = []

    def face(p, color, bias=0.0):
        q, d = project(p)
        if q[:, 0].max() < 0 or q[:, 0].min() > cv.w or q[:, 1].max() < 0 or q[:, 1].min() > cv.h:
            return
        faces.append((d.mean() + bias, q, color))

    # ground: 10 m quads, sea blue, streets grey
    reach = 1.7
    gx = np.arange(max(world.X_MIN, cx - (cx - x1) * reach), min(world.X_MAX, cx + (x2 - cx) * reach), 10.0)
    gz = np.arange(max(world.Z_MIN, cz - (cz - z1) * 2.4), min(world.Z_MAX, cz + (z2 - cz) * 2.0), 10.0)
    X, Z = np.meshgrid(gx, gz)
    Y = raster.height_at(h, X, Z)
    for j in range(len(gz) - 1):
        for i in range(len(gx) - 1):
            c = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            p = np.array([[gx[a], max(Y[b, a], 0), gz[b]] for a, b in c])
            sea = Y[j, i] < 0 and Y[j + 1, i + 1] < 0
            slope = np.clip(1 + (Y[j, i + 1] - Y[j, i]) * 0.04, 0.8, 1.15)
            face(p, np.array([120, 160, 185.]) if sea else np.array([176, 180, 150.]) * slope, -1e4)
    e = src.table("roads", "edges.parquet")
    view = shapely.box(gx[0], gz[0], gx[-1], gz[-1])
    keep = np.flatnonzero(shapely.intersects(e["geom"], view))
    for g in shapely.buffer(shapely.segmentize(e["geom"][keep], 8), e["width"][keep] / 2, cap_style="flat"):
        for part in shapely.get_parts(shapely.intersection(g, view)):
            if part.geom_type == "Polygon":
                c = shapely.get_coordinates(part.exterior)
                face(np.column_stack([c[:, 0], np.maximum(raster.height_at(h, c[:, 0], c[:, 1]), 0) + 0.1, c[:, 1]]), np.array([140, 140, 143.]), -5e3)

    wall_c = {c["name"]: rgb(c["wall"]) for c in classes.table()["palette"]}
    roof_c = {c["name"]: rgb(c["roof"]) for c in classes.table()["palette"]}
    flat_c = np.array([196, 192, 184.])
    for i in np.flatnonzero(shapely.intersects(t["geom"], view)):
        g, base = t["geom"][i], t["base"][i]
        top, canopy = base + t["height"][i], t["kind"][i] == "canopy"
        pal = t["palette"][i]
        for ring in (g.exterior, *g.interiors):
            c = np.asarray(ring.coords)
            for a, b in zip(c[:-1], c[1:]):
                n = np.array([-(b[1] - a[1]), 0, b[0] - a[0]])
                n = n / max(np.linalg.norm(n), 1e-9)
                if canopy or n[0] * sn + n[2] * cs <= 0:          # facing away
                    continue
                shade = 0.62 + 0.38 * max(0.0, float(n @ LIGHT))
                face(np.array([[a[0], base, a[1]], [b[0], base, b[1]], [b[0], top, b[1]], [a[0], top, a[1]]]), wall_c[pal] * shade)
                if "annex" not in t["flags"][i] and np.hypot(*(b - a)) > 3 and t["floors"][i] > 0 and t["style"][i] != "blank":
                    fh = (top - base) / t["floors"][i]            # window bands
                    m = (b - a) / np.hypot(*(b - a)) * 0.8
                    for k in range(t["floors"][i]):
                        lo, hi = base + fh * (k + 0.38), base + fh * (k + 0.78)
                        p, q = a + m, b - m
                        face(np.array([[p[0], lo, p[1]], [q[0], lo, q[1]], [q[0], hi, q[1]], [p[0], hi, p[1]]]), wall_c[pal] * shade * 0.72, 0.4)
        if t["roof"][i] in PITCHED:
            c = np.asarray(g.exterior.coords)
            face(np.column_stack([c[:, 0], np.full(len(c), top), c[:, 1]]), roof_c[pal] * 0.8, 0.5)
            for k in range(1, 12):                                # a hip as a stack of shrinking slices
                s = shapely.buffer(g, -0.8 * k, join_style="mitre")
                if s.is_empty:
                    break
                for part in shapely.get_parts(s):
                    c = np.asarray(part.exterior.coords)
                    face(np.column_stack([c[:, 0], np.full(len(c), top + 0.8 * k * 0.404), c[:, 1]]), roof_c[pal] * (0.8 + 0.035 * k), 0.5 + 0.1 * k)
        else:
            c = np.asarray(g.exterior.coords)
            face(np.column_stack([c[:, 0], np.full(len(c), top), c[:, 1]]), (roof_c[pal] if pal in ("metal", "concrete", "glass") else flat_c) * (1.0 if not canopy else 0.9), 0.5)

    faces.sort(key=lambda f: f[0])
    for _, q, color in faces:
        cv2.fillPoly(cv.image, [np.round(q * 16).astype(np.int32)], tuple(int(v) for v in np.clip(color, 0, 255)), cv2.LINE_AA, 4)

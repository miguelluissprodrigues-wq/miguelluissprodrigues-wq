"""Everything in an assembled data root (--data DIR), decoded from the stored files and drawn as one picture.

Relief, surfaces, kerbs, marks, buildings by kind, trees, props, barriers, parking, decks, road graph and anchors.
The coastline of the map is a thin red line, the stored waterline (height 0) a blue one. Options: `nograph`,
`noanchors`, `notrees`, `nobuildings`, `roofs` (buildings by palette), `names` (streets), `heights` (contours of
the ground every 1 m; decks coloured by their height above it, blue 0 m to red 10 m, magenta where the ground
stands through; labels: height of the deck / of the ground below).
"""
import numpy as np
import shapely

from common import raster

ORDER = 95
KIND = {"villa": "#E8A33D", "house": "#E9C46A", "terrace": "#F4A261", "townhouse": "#D98C5F", "apartments": "#C8553D", "industrial": "#8E8E9C",
        "commercial": "#7A5CC0", "hotel": "#C2185B", "church": "#5D4037", "civic": "#5C7AEA", "annex": "#CDBE9A", "canopy": "#B8E0D2",
        "kiosk": "#00897B", "farm": "#A98467", "station": "#3949AB", "grandstand": "#455A64"}
CONTROL = {"stop": "#D50000", "giveWay": "#FF9100", "signal": "#AA00FF", "roundabout": "#00B8D4", "noEntry": "#90A4AE", "end": "#000000",
           "yieldRight": "#FFFFFF", "free": "#00C853"}
MARK = {"zebra": "#FFFFFF", "stopLine": "#FFFFFF", "giveWayLine": "#FFFFFF", "busBox": "#FFD54F"}
_cache = {}


def _load(src):
    if src.data not in _cache:
        import qa                                    # tools/pipeline/qa.py: the decoder of the validator
        w = qa.World(src.data)
        w.markShapes = [(c, x) for c, x in qa.marks(w.v)]
        w.shore = raster.zero_contour(w.v.H)
        _cache[src.data] = w
    return _cache[src.data]


def draw(cv, src):
    import qa
    w, o = _load(src), src.options
    v, K = w.v, w.K
    name = lambda enum: [e["name"] for e in K[enum]]
    colour = [e["color"] for e in K["surface"]]
    x, z = cv.pixel_centres()
    gx, gz = np.meshgrid(x, z)
    h = raster.height_at(v.H, gx, gz)
    cover = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in colour], np.uint8)
    shade = np.clip(1 + 1.2 * (np.gradient(h, cv.mpp, axis=1) + np.gradient(h, cv.mpp, axis=0)), 0.55, 1.35)
    base = cover[raster.nearest(v.cover, gx, gz)].astype(float)
    cv.raster(np.clip(base * shade[..., None], 0, 255).astype(np.uint8))
    x0, z0, x1, z1 = cv.bounds
    W, T = v.m["world"], v.m["tileSize"]
    tiles = [(i, j) for i, j in sorted(v.S) if x1 > W["xMin"] + T * i - 10 and x0 < W["xMin"] + T * (i + 1) + 10
             and z1 > W["zMin"] + T * j - 10 and z0 < W["zMin"] + T * (j + 1) + 10]
    small = cv.mpp > 1.5
    layer = np.array([e["layer"] for e in K["surface"]])
    rows = [(layer[c], c, g) for t in tiles for c, g in zip(v.S[t][0].tolist(), _metres(v.S[t][1]))]
    rows.sort(key=lambda r: r[:2])
    if rows:
        cv.polygons(np.array([r[2] for r in rows], object), fill=[colour[r[1]] for r in rows])
    # the sea over what runs on below the water, then the relief over everything
    img = cv.image.astype(float)
    sea = np.array([int(colour[1][i:i + 2], 16) for i in (1, 3, 5)], float)
    a = np.where(h < 0, 0.75, 0.0)[..., None]
    img = img * (1 - a) + sea * a
    cv.raster(np.clip(img * np.where(h < 0, 1.0, np.clip(shade, 0.7, 1.25))[..., None], 0, 255).astype(np.uint8))
    # decks, then what is painted on them and on the streets
    for d in v.D:
        line = shapely.LineString(d[6] / 10)
        if len(cv.visible([line], 20)):
            cv.lines([line], {"road": "#5B5B66", "rail": "#7B5B45", "foot": "#C9B79C", "pier": "#B08D57"}[K["deckKind"][d[2]]["name"]], d[3] / 10, 1)
            cv.points([d[6][0] / 10, d[6][-1] / 10], "#FFEB3B", 2)
    if "heights" in o:
        _heights(cv, w, h, K)
    if not small:
        for t in tiles:
            L = v.kerbLines.get(t)
            if L is not None:
                cv.lines(shapely.linestrings(L.p / 10, indices=L.owner), "#4A4A4A", 0.15, 1)
        marks = name("markType")
        for c, shapes in w.markShapes:
            k = cv.visible(shapes, 3)
            for i in k:
                m = marks[c["type"][i]]
                if m == "zebra":
                    cv.lines([shapes[i]], "#FFFFFF", (c["o1"][i] - c["o0"][i]) / 10, 1, alpha=0.75)
                elif m in MARK:
                    cv.lines([shapes[i]], MARK[m], (c["o1"][i] - c["o0"][i]) / 10, 1.5, alpha=0.6 if m == "busBox" else 1.0)
                elif not m.startswith("arrow"):
                    cv.lines([shapes[i]], "#FFFFFF", 0.12, 1)
                else:
                    cv.points(shapely.get_coordinates(shapes[i])[:1], "#FFFFFF", 3)
    # buildings, furniture
    if "nobuildings" not in o:
        k = cv.visible(w.polys)
        kind = name("buildingKind")
        ident = v.bldKind[k]
        fill = [K["palette"][p]["roof"] for p in v.bldPalette[k]] if "roofs" in o else [KIND.get(kind[i], "#FF00FF") for i in ident]
        cv.polygons(w.polys[k], fill=fill, outline=None if small else "#4E342E")
    if not small:
        for lines, t, _ in w.lines:
            k = cv.visible(lines, 1)
            if len(k):
                colours = {"hedge": "#1B5E20", "fence": "#8D6E63", "guardRail": "#7B1FA2"}
                kinds = name("barrierType")
                cv.lines(lines[k], [colours.get(kinds[i], "#6D3B1F") for i in t[k]], 0.25, 1.2)
        p, c, _ = w.all("parking")
        k = _in(cv, p)
        if len(k):
            size = [w.column("parkingKind", s, c["kind"][k]) / 2 for s in ("width", "length")]
            cv.polygons(qa.boxes(p[k], *size, c["heading"][k]), fill="#90CAF9", outline="#1565C0")
        p, c, _ = w.all("props")
        k = _in(cv, p)
        kinds = name("propType")
        for i in k:
            n = kinds[c["type"][i]]
            if n in ("boat", "venueBoat", "busShelter"):
                s = (1.5, 4.25) if n != "busShelter" else (2, 0.8)
                cv.polygons(qa.boxes(p[i:i + 1], *s, c["heading"][i:i + 1]), fill="#FAFAFA", outline="#37474F")
            else:
                cv.points([p[i]], {"lamp": "#FFEA00", "lampDouble": "#FFEA00", "signal": "#D500F9", "signalPed": "#E040FB", "signStop": "#D50000",
                                   "signGiveWay": "#FF6D00", "signCrossing": "#2962FF", "busStopPole": "#00B0FF"}.get(n, "#4E342E"), 3)
    if "notrees" not in o:
        p, c, _ = w.all("trees")
        k = _in(cv, p)
        if len(k):
            r = w.column("treeSpecies", "crownR", c["species"][k]) * c["scale"][k] / 100
            cv.polygons(shapely.buffer(shapely.points(p[k]), r, quad_segs=3), fill="#2E7D32", alpha=0.45)
    if "nograph" not in o:
        k = cv.visible(w.edges, 5)
        cv.lines(w.edges[k], "#00695C" if small else "#00E5FF", 0.0, 1)
        if cv.mpp <= 0.35:
            CT = name("control")
            E = v.R.e
            for i in k:
                L = w.edges[i].length
                for d, col in ((0, "ctlF"), (1, "ctlR")):
                    n = CT[E[col][i]]
                    if n in ("noEntry", "end", "free", "yieldRight"):
                        continue
                    at = w.edges[i].interpolate(max(0.6 * L, L - 5) if d == 0 else min(0.4 * L, 5))
                    cv.points([(at.x, at.y)], CONTROL[n], 4)
        if "names" in o:
            seen, items = set(), []
            for i in sorted(k, key=lambda i: -w.edges[i].length):
                n = v.R.names[v.R.e["name"][i]]
                q = w.edges[i].interpolate(0.5, normalized=True)
                if n and n not in seen and x0 < q.x < x1 and z0 < q.y < z1:
                    seen.add(n), items.append((q.x, q.y, n))
            cv.text(items, size=11)
    seg = w.shore
    k = np.flatnonzero((seg[:, 0, 0] > x0 - 9) & (seg[:, 0, 0] < x1 + 9) & (seg[:, 0, 1] > z0 - 9) & (seg[:, 0, 1] < z1 + 9))
    if len(k):
        cv.lines(shapely.linestrings(seg[k]), "#0D47A1", 0.0, 1.6)
    if src.has("terrain_base"):
        cv.lines(src.table("terrain_base", "coastline.parquet")["geometry"], "#FF1744", 0.0, 1)
    if "noanchors" not in o:
        P = v.A["xz"].reshape(-1, 2) / 10
        k = _in(cv, P)
        if len(k):
            cv.points(P[k], "#FF4081", 7)
            cv.text([(P[i][0], P[i][1], v.A["id"][i]) for i in k], size=13, bold=True, offset=(0, -14))


def _heights(cv, w, h, K):
    if cv.mpp <= 1:
        line = np.zeros(h.shape, bool)
        f = np.floor(h)
        line[:, 1:] |= f[:, 1:] != f[:, :-1]
        line[1:] |= f[1:] != f[:-1]
        img = cv.image.copy()
        img[line] = img[line] // 2
        cv.raster(img)
    labels = []
    for d in w.v.D:
        P, y = d[6] / 10, np.asarray(d[7], float) / 10
        if not len(cv.visible([shapely.LineString(P)], 10)):
            continue
        cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
        s = np.linspace(0, cum[-1], max(2, int(cum[-1] / 2) + 1))
        c = np.column_stack([np.interp(s, cum, P[:, k]) for k in (0, 1)])
        top, ground = np.interp(s, cum, y), w.h(c)
        air = top - np.maximum(ground, 0.0)
        for k in range(len(s) - 1):
            a = min(air[k], air[k + 1])
            t = float(np.clip(a / 10, 0, 1))
            colour = "#FF00FF" if a < -0.15 else "#%02X%02X%02X" % (int(255 * t), int(170 * (1 - abs(2 * t - 1))), int(255 * (1 - t)))
            cv.lines([shapely.LineString(c[k:k + 2])], colour, d[3] / 10, 3)
        if K["deckKind"][d[2]]["name"] != "pier" and cv.mpp <= 1:
            for k in sorted({0, len(s) // 2, len(s) - 1}):
                labels.append((c[k][0], c[k][1], f"{top[k]:.1f}/{ground[k]:.1f}"))
    cv.text(labels, size=11)


def _metres(polys):
    return shapely.transform(polys, lambda c: c / 10)


def _in(cv, p):
    x0, z0, x1, z1 = cv.bounds
    return np.flatnonzero((p[:, 0] > x0 - 6) & (p[:, 0] < x1 + 6) & (p[:, 1] > z0 - 6) & (p[:, 1] < z1 + 6))

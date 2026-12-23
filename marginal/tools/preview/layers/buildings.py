"""Buildings of the `buildings` stage, coloured by kind; options: floors, roof, palette, district, party, shops, labels."""
import numpy as np

ORDER = 45
KIND = {"house": "#E8C77A", "villa": "#9CCB86", "terrace": "#E59A5C", "townhouse": "#D9685B", "apartments": "#6F8FD8",
        "commercial": "#B77FD0", "hotel": "#E85FA8", "industrial": "#8C8C9A", "civic": "#4FB7B0", "church": "#2B2B2B",
        "station": "#7A4A20", "farm": "#B7A65A", "annex": "#D5D5CF", "canopy": "#F6EFD9", "grandstand": "#50607A", "kiosk": "#FF3030"}
ROOF = {"flat": "#C9CDD2", "parapet": "#7F9CC0", "hip": "#C4573A", "gable": "#E08A3C", "shed": "#7D7D55",
        "pyramid": "#8E2F3F", "sawtooth": "#5B3F8C"}
DISTRICT = {"old": "#D9685B", "village": "#E59A5C", "apartments": "#6F8FD8", "villa": "#9CCB86", "suburb": "#E8C77A", "rural": "#C9C2A5"}
FLOORS = ["#F6EFD9", "#DDE7C7", "#B5D59A", "#F2D16B", "#F2A541", "#E8743B", "#D8433B", "#B32454", "#7C1D6F"]


def legend(cv, items):
    """Colour key in the lower right corner."""
    y0 = cv.h - 18 * len(items) - 8
    x = cv.x0 + (cv.w - 120) * cv.mpp
    cv.image[y0 - 4:, cv.w - 132:] = 255
    for i, (name, color) in enumerate(items):
        y = y0 + 18 * i
        cv.image[y:y + 13, cv.w - 126:cv.w - 110] = [int(color[k:k + 2], 16) for k in (1, 3, 5)]
        cv.text([(x + 42 * cv.mpp, cv.z0 + (y + 7) * cv.mpp, name)], size=11)


def draw(cv, src):
    t = src.table("buildings", "footprints.parquet")
    o = src.options
    if "district" in o:
        d = src.table("buildings", "masses.parquet")["district"][t["mass"]]
        fill, key = [DISTRICT[v] for v in d], DISTRICT.items()
    elif "floors" in o:
        fill = [FLOORS[min(v, 8)] for v in t["floors"]]
        key = [("canopy" if i == 0 else f"{i}{'+' if i == 8 else ''}", c) for i, c in enumerate(FLOORS)]
    elif "roof" in o:
        fill, key = [ROOF[v] for v in t["roof"]], ROOF.items()
    elif "palette" in o:
        from common import classes
        fill, key = [classes.entry("palette", v)["wall"] for v in t["palette"]], []
    else:
        fill, key = [KIND[v] for v in t["kind"]], KIND.items()
    cv.polygons(t["geom"], fill=fill, outline="#6B625C" if cv.mpp < 0.6 else None)
    if "shops" in o:
        k = [i for i in cv.visible(t["geom"]) if "shop" in t["flags"][i]]
        cv.points([t["geom"][i].centroid.coords[0] for i in k], "#D01020", 3)
    if "party" in o:
        import shapely
        for i in cv.visible(t["geom"]):
            c = [np.asarray(r.coords) for r in (t["geom"][i].exterior, *t["geom"][i].interiors)]
            seg = np.concatenate([np.stack([r[:-1], r[1:]], axis=1) for r in c])
            for line in seg[np.asarray(t["party"][i], bool)]:
                cv.lines([shapely.LineString(line)], "#FF00C0", min_px=1.5)
    if "labels" in o:
        m = src.table("buildings", "masses.parquet")
        k = cv.visible(m["geom"])
        cv.text([(m["x"][i], m["z"][i], f"{m['floors'][i]}") for i in k if m["area"][i] > 60], size=11, bold=True)
    if key:
        legend(cv, list(key))

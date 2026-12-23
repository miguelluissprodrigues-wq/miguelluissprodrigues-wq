"""Raw building footprints as grey context (no stage needed)."""
ORDER = 20


def draw(cv, src):
    if cv.mpp > 3:
        return
    t = src.raw("buildings_building", columns=("class",))
    canopy = [c in ("roof", "carport", "shelter") for c in t["class"]]
    cv.polygons(t["geometry"], fill=["#E4D9C6" if c else "#B9A79A" for c in canopy],
                outline="#8D7C70" if cv.mpp < 0.6 else None)

"""Non-drivable ways (footways, paths, steps, tracks) and the railway from the roads stage."""
ORDER = 35
COLOR = {"footway": "#4C7FBF", "path": "#6C8F4E", "steps": "#C0392B", "pedestrian": "#7FB2E5", "cycleway": "#39A0A0",
         "track": "#9B7B4F", "bridleway": "#9B7B4F", "unknown": "#A0A0A0"}


def draw(cv, src):
    rail = src.table("roads", "rail.parquet")
    if cv.mpp <= 3:
        w = src.table("roads", "ways.parquet")
        cv.lines(w["geom"], [COLOR[c] for c in w["cls"]], 0, 1.8)
    live = ~rail["abandoned"]
    cv.lines(rail["geom"][live], "#2A2A2A", 1.7, 1.6)

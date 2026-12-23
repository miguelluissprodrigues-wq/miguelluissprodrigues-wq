"""Pedestrian graph by kind. Options: `parts` colours by component; `pnodes` shows nodes."""
import numpy as np

ORDER = 60
COLOR = {"pavement": "#C2185B", "crossing": "#FFFFFF", "promenade": "#0077C2", "path": "#2E9E3F", "steps": "#E53935",
         "beach": "#FF9800", "plaza": "#8E24AA", "underpass": "#00B8D4"}


def draw(cv, src):
    t = src.table("graph_paths", "edges.parquet")
    order = cv.visible(t["geom"], 5)
    if "parts" in src.options:
        big = np.bincount(t["component"]).argmax()
        color = ["#2E6BD6" if t["component"][i] == big else "#E01E1E" for i in order]
    else:
        color = ["#7CB342" if t["source"][i] == "roadside" else COLOR[t["kind"][i]] for i in order]
    cv.lines(t["geom"][order], color, 0, 1.4 if cv.mpp > 1 else 2.2)
    if "pnodes" in src.options:
        p = np.array([c for i in order for c in (t["geom"][i].coords[0], t["geom"][i].coords[-1])])
        if len(p):
            cv.points(p, "#FFEB3B", 2.2)

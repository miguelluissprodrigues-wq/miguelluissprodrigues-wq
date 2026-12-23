"""Transportation segments as polylines with attributes along their arc length.

`load(path)` returns every road, path and railway segment that meets the world rectangle
as `Segment` objects sorted by id. Positions `s` are metres of projected length from the
segment's first vertex; `Segment.at(s)` gives the attributes valid there.
"""
import bisect

import numpy as np
import shapely

from . import geom, world
from .stage import check

DRIVABLE = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
            "residential", "living_street", "service")
WALK = ("footway", "path", "steps", "pedestrian", "cycleway", "track", "bridleway", "unknown")
SNAP = 0.5                       # m: attribute boundaries this close to a connector move onto it
_SERVICE = {"driveway": "driveway", "parking_aisle": "parkingAisle", "alley": "alley"}
_PLAIN = {"trunk": "primary", "living_street": "livingStreet"}


class Segment:
    """One segment. kind: "road" (drivable, the circuit included), "walk" (other ways) or "rail"."""

    __slots__ = ("id", "kind", "cls", "coords", "cum", "length", "connectors", "names", "rules", "cuts")

    def __init__(self, row):
        self.id, self.cls = row["id"], row["class"]
        self.kind = "rail" if row["subtype"] == "rail" else "road" if self.cls in DRIVABLE or self.cls == "circuit" else "walk"
        self.coords = np.asarray(row["geometry"].coords)
        self.cum = geom.cumlen(self.coords)
        self.length = float(self.cum[-1])
        self.names = row["names"]
        self.rules = _rules(row, self.length)
        # connectors sit on vertices; `at` is a fraction of geodesic length, so snap it
        self.connectors = []
        for c in row["connectors"] or []:
            s = c["at"] * self.length
            i = int(np.argmin(np.abs(self.cum - s)))
            self.connectors.append((float(self.cum[i]) if abs(self.cum[i] - s) < 1.0 else s, c["connector_id"]))
        self.connectors.sort()
        self.cuts = sorted({s for r in self.rules.values() for a, b, _ in r for s in (a, b)}
                           | set(_border_crossings(self.coords, self.cum)))

    def at(self, s):
        """Attributes at arc length s, as a dict:
        level, bridge, tunnel, covered, link (bool), sub, surface, speed (km/h or None),
        width (m or None), oneway, private, closed (bool), name, abandoned."""
        get = {k: _value(v, s) for k, v in self.rules.items()}
        flags = {f for a, b, vals in self.rules["flags"] if a <= s <= b for f in vals}
        return {
            "level": get["level"] or 0, "bridge": "is_bridge" in flags, "tunnel": "is_tunnel" in flags,
            "covered": "is_covered" in flags, "link": "is_link" in flags or get["sub"] == "link",
            "building": "is_under_construction" in flags, "abandoned": "is_abandoned" in flags,
            "sub": get["sub"], "surface": get["surface"], "speed": get["speed"], "width": get["width"],
            "oneway": bool(get["oneway"]), "private": bool(get["private"]), "closed": bool(get["closed"]),
            "name": get["name"] or (self.names or {}).get("primary"),
        }

    def point(self, s):
        """World (x, z) at arc length s."""
        return geom.point_at(self.coords, s, self.cum)

    def part(self, s0, s1):
        """Coordinates between two arc lengths."""
        return geom.substring(self.coords, s0, s1, self.cum)

    def direction(self, s):
        """Unit direction at arc length s."""
        return geom.direction_at(self.coords, s, self.cum)

    def snap(self, s):
        """s moved onto an end or a connector within SNAP metres."""
        best = min([(abs(s - c), c) for c, _ in self.connectors] + [(s, 0.0), (self.length - s, self.length)])
        return best[1] if best[0] <= SNAP else s

    def interval(self, s, predicate):
        """The contiguous stretch around s where predicate(attributes) holds, or None."""
        cuts = [0.0, *[c for c in self.cuts if 0 < c < self.length], self.length]
        i = min(max(bisect.bisect_right(cuts, s) - 1, 0), len(cuts) - 2)
        ok = [predicate(self.at((a + b) / 2)) for a, b in zip(cuts, cuts[1:])]
        if not ok[i]:
            near = [j for j in (i - 1, i + 1) if 0 <= j < len(ok) and ok[j] and min(abs(cuts[j] - s), abs(cuts[j + 1] - s)) < 2]
            if not near:
                return None
            i = near[0]
        lo = hi = i
        while lo > 0 and ok[lo - 1]:
            lo -= 1
        while hi < len(ok) - 1 and ok[hi + 1]:
            hi += 1
        return cuts[lo], cuts[hi + 1]


def road_class(cls, sub, link):
    """Overture class, subclass and link state to a `roadClass` name (13 classes)."""
    if cls == "motorway":
        return "motorwayLink" if link else "motorway"
    if cls == "service":
        return _SERVICE.get(sub, "service")
    return _PLAIN.get(cls, cls)


def load(path):
    """All segments meeting the world rectangle, sorted by id."""
    cols = ["subtype", "class", "subclass", "names", "connectors", "road_surface", "road_flags", "rail_flags",
            "width_rules", "level_rules", "access_restrictions", "speed_limits", "subclass_rules"]
    t = geom.load_raw(path, cols)
    out = [Segment({k: t[k][i] for k in t}) for i in np.argsort(t["id"].astype(str), kind="stable")]
    unknown = sorted({s.cls for s in out if s.kind == "walk" and s.cls not in WALK})
    check(not unknown, f"segment classes this pipeline does not know: {unknown}")
    return out


def circuit(data):
    """The authored racing circuit (overrides/autodromo.json) as two segments.

    `circuit` is the closed lap from the start line, `circuit_pit` the pit lane; both are
    one-way in the direction of travel and share connectors where the pit lane joins.
    """
    def local(points):
        lat, lon = np.asarray(points, dtype=np.float64).T
        return np.column_stack(world.to_local(lon, lat))

    lap, pit = local(data["centreline"]), data["pitLane"]
    if np.hypot(*(lap[0] - lap[-1])) > 1e-6:
        lap = np.vstack([lap, lap[:1]])
    lane = local(pit["centreline"])
    entry, leave = pit["entryVertex"], pit["exitVertex"]
    for i, end in ((entry, 0), (leave, -1)):
        check(np.hypot(*(lap[i] - lane[end])) < 1.0, "autodromo.json: the pit lane does not start and end on its circuit vertices")
        lane[end] = lap[i]
    cum = geom.cumlen(lap)

    def segment(name, line, connectors, width):
        return Segment({
            "id": name, "subtype": "road", "class": "circuit", "subclass": None, "names": None, "geometry": shapely.linestrings(line),
            "connectors": [{"at": float(a), "connector_id": c} for a, c in connectors], "road_surface": None, "road_flags": None,
            "rail_flags": None, "level_rules": None, "speed_limits": None, "subclass_rules": None,
            "width_rules": [{"value": float(width), "between": None}],
            "access_restrictions": [{"access_type": "denied", "when": {"heading": "backward"}, "between": None}]})
    return [
        segment("circuit", lap, [(0, "circuit_start"), (cum[leave] / cum[-1], "circuit_pit_exit"),
                                 (cum[entry] / cum[-1], "circuit_pit_entry"), (1, "circuit_start")], data["width"]),
        segment("circuit_pit", lane, [(0, "circuit_pit_entry"), (1, "circuit_pit_exit")], pit["width"])]


def _value(rules, s):
    return next((v for a, b, v in rules if a <= s <= b), None)


def _rules(row, length):
    """Every attribute as a list of (s0, s1, value), unbounded rules last."""
    def spans(items, value):
        out = []
        for r in items or []:
            v = value(r)
            if v is not None:
                a, b = r["between"] or (0.0, 1.0)
                out.append((a * length, b * length, v))
        return sorted(out, key=lambda x: x[1] - x[0])

    def when(r):
        return r["when"] or {}

    def qualified(r):
        return any(when(r).get(k) for k in ("mode", "using", "vehicle", "during", "recognized"))

    access = row["access_restrictions"]
    check(not any(r["access_type"] == "denied" and when(r).get("heading") == "forward" and not qualified(r) for r in access or []),
          f"segment {row['id']} is one-way against its digitisation; the edge rules do not cover that")
    vehicles = {"vehicle", "motor_vehicle", "car"}
    names = [r for r in (row["names"] or {}).get("rules") or [] if r["variant"] == "common" and not r["side"]
             and not r["language"]]
    return {
        "level": spans(row["level_rules"], lambda r: r["value"]),
        "flags": spans([*(row["road_flags"] or []), *(row["rail_flags"] or [])], lambda r: tuple(r["values"])),
        "sub": spans(row["subclass_rules"], lambda r: r["value"]) or ([(0.0, length, row["subclass"])] if row["subclass"] else []),
        "surface": spans(row["road_surface"], lambda r: None if r["value"] == "unknown" else r["value"]),
        "speed": spans(row["speed_limits"], lambda r: r["max_speed"]["value"] if r["max_speed"] and not r["when"] else None),
        "width": spans(row["width_rules"], lambda r: r["value"]),
        "oneway": spans(access, lambda r: True if r["access_type"] == "denied" and when(r).get("heading") == "backward"
                        and not qualified(r) else None),
        "private": spans(access, lambda r: True if r["access_type"] == "allowed"
                         and "as_private" in (when(r).get("recognized") or []) else None),
        "closed": spans(access, lambda r: True if r["access_type"] == "denied" and not when(r).get("heading")
                        and not any(when(r).get(k) for k in ("using", "vehicle", "during", "recognized"))
                        and (not when(r).get("mode") or vehicles & set(when(r)["mode"])) else None),
        "name": spans([r for r in names if r["between"]], lambda r: r["value"]),
    }


def _border_crossings(coords, cum):
    """Arc lengths at which a polyline crosses the border lines of the world rectangle."""
    out = []
    d = np.diff(coords, axis=0)
    for axis, limit in ((0, world.X_MIN), (0, world.X_MAX), (1, world.Z_MIN), (1, world.Z_MAX)):
        a, b = coords[:-1, axis] - limit, coords[1:, axis] - limit
        for i in np.flatnonzero(a * b < 0):
            t = a[i] / (a[i] - b[i])
            p = coords[i] + t * d[i]
            if world.X_MIN - 1e-6 <= p[0] <= world.X_MAX + 1e-6 and world.Z_MIN - 1e-6 <= p[1] <= world.Z_MAX + 1e-6:
                out.append(float(cum[i] + t * (cum[i + 1] - cum[i])))
    return out


def inside(p):
    """Whether a point lies in the closed world rectangle."""
    return world.X_MIN <= p[0] <= world.X_MAX and world.Z_MIN <= p[1] <= world.Z_MAX

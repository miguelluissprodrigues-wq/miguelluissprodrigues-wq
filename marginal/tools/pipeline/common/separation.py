"""Grade separation (DESIGN §5.8): crossings without a shared connector, and the decks.

Works on `network.Segment` objects before the road graph exists, because the graph is
split at the deck ends found here. All positions are (segment, arc length).
"""
import dataclasses

import numpy as np
import shapely

from . import geom, network

ABUTMENT, ROOM = 11.0, 8.0       # m added along the deck on each side of the lower corridor (case 6), and at least at right
                                 # angles to it: the abutment wall of the game stands up to 10 m in from the end of the
                                 # span, and the 5 m grid needs 7 to 8 m from the height of the deck to a level street
CLEAR_ROAD, CLEAR_FOOT, CLEAR_FOOTBRIDGE = 6.5, 3.5, 5.0
RAIL_WIDTH, WALK_WIDTH = 4.0, 2.5
PAVEMENTS = 4.0                  # m on top of the carriageway of a street below: a raised pavement on both sides
STREETS = ("primary", "secondary", "tertiary", "unclassified", "residential", "living_street")
ARM_FROM, ARM_LEAST = 0.4, 6.0     # m: length that has to be missing for decks on the arms of a junction, and their least length
BESIDE, BESIDE_MOST = 9.0, 25.0    # m from a footway on a bridge to the middle of the road deck it goes with; m it is lengthened by
MERGE_GAP = 10.0                 # m: decks of one way closer than this become one


@dataclasses.dataclass
class Crossing:
    """One crossing point. case: see CASES; upper/lower are segments, s_* positions."""
    case: str
    x: float
    z: float
    upper: network.Segment
    s_upper: float
    lower: network.Segment
    s_lower: float
    angle: float                 # crossing angle in degrees, 90 = square
    lower_width: float
    clearance: float             # required z_upper - z_lower in metres, 0 when none
    deck: int = -1


CASES = {
    "over": "drivable way or railway on a deck over a drivable way or railway (case 6)",
    "over_walk": "drivable way or railway on a deck over an open footway (case 6, 3.5 m clear)",
    "footbridge": "footbridge over a drivable way or railway (case 5)",
    "underpass": "pedestrian tunnel under a drivable way or railway (case 3)",
    "at_grade": "ways of equal level that cross without a connector",
}


def find_crossings(segments, kept, width_of):
    """All crossing points of ways with no shared connector there.

    kept(segment, s) tells whether a way exists at s (service tunnels are dropped);
    width_of(segment, s) is the corridor width in metres. Crossings between two
    non-drivable ways, and of the pit lane with the lap, are left out.
    """
    lines = np.array([shapely.linestrings(s.coords) for s in segments], dtype=object)
    i, j = shapely.STRtree(lines).query(lines, predicate="intersects")
    walk = np.array([s.kind == "walk" for s in segments])
    track = np.array([s.cls == "circuit" for s in segments])       # the pit lane hugs the lap where they join
    pick = (i < j) & ~(walk[i] & walk[j]) & ~(track[i] & track[j])
    i, j = i[pick], j[pick]
    out = []
    for a, b, hit in zip(i, j, shapely.intersection(lines[i], lines[j])):
        for part in shapely.get_parts(hit):
            c = part if part.geom_type == "Point" else shapely.line_interpolate_point(part, 0.5, normalized=True)
            if not network.inside((c.x, c.y)):
                continue
            ends = [(segments[k], float(shapely.line_locate_point(lines[k], c))) for k in (a, b)]
            ids = [{cid for s, cid in seg.connectors if abs(s - at) < 0.6} for seg, at in ends]
            if ids[0] & ids[1] or not all(kept(seg, s) for seg, s in ends):
                continue
            ranks = [_height_rank(seg.at(s)) for seg, s in ends]
            if ranks[1] > ranks[0]:
                ends.reverse()
                ranks.reverse()
            out.append(_classify(c.x, c.y, *ends[0], *ends[1], ranks, width_of))
    out.sort(key=lambda c: (c.upper.id, c.s_upper, c.lower.id, c.s_lower))
    return out


def _height_rank(a):
    return a["level"] + 0.5 * a["bridge"] - 0.5 * a["tunnel"]


def _classify(x, z, upper, su, lower, sl, ranks, width_of):
    au, al = upper.at(su), lower.at(sl)
    if ranks[0] == ranks[1]:
        case, clearance = "at_grade", 0.0
    elif upper.kind == "walk":
        case, clearance = "footbridge", CLEAR_FOOTBRIDGE
    elif lower.kind == "walk":
        raised = au["bridge"] or au["level"] > 0
        case, clearance = ("over_walk", CLEAR_FOOT) if raised else ("underpass", 0.0)
    else:
        case, clearance = "over", CLEAR_ROAD
    du, dl = upper.direction(su), lower.direction(sl)
    angle = float(np.degrees(np.arcsin(min(1.0, abs(du[0] * dl[1] - du[1] * dl[0])))))
    return Crossing(case, x, z, upper, su, lower, sl, angle, width_of(lower, sl), clearance)


@dataclasses.dataclass
class Deck:
    """A deck as stretches of consecutive segments, in driving order of the first."""
    kind: str                    # road | rail | foot
    parts: list                  # [(segment, s0, s1, reversed)]
    crossings: list              # indices into the crossing list
    shortfall: float             # m of the wanted length lost because a junction is closer
    anchor: int                  # a crossing of the structure this deck belongs to


def build_decks(crossings, segments, kept, width_of, junctions):
    """Decks of all `over`, `over_walk` and `footbridge` crossings.

    junctions: {connector id: [(segment, s), ...]} of the kept drivable segments.
    A deck is the bridge stretch of the upper way joined with the lower corridor plus
    ABUTMENT on both sides; it may run on into the next segment at a plain segment join.
    At a real junction the deck ends, and every other arm of the junction starts with a
    deck of its own over what is left of that length: an abutment at the junction would
    put its wall, or the foot of its bank, on the lower way.
    """
    spans = {}                   # segment id -> [[s0, s1, {crossings}, shortfall, anchor]]
    by_id = {s.id: s for s in segments}

    def add(seg, s0, s1, k, shortfall=0.0, arm=False):
        spans.setdefault(seg.id, []).append([s0, s1, set() if arm else {k}, shortfall, k])

    for k, c in enumerate(crossings):
        if c.case not in ("over", "over_walk", "footbridge"):
            continue
        seg, s = c.upper, c.s_upper
        bridge = seg.interval(s, lambda a: a["bridge"]) or (s, s)
        if c.case == "footbridge":
            half = (c.lower_width / 2 + 1.0) / max(np.sin(np.radians(c.angle)), 0.35)
            if bridge == (s, s):
                bridge = (max(0.0, s - half), min(seg.length, s + half))
            add(seg, *bridge, k)
            continue
        sin, cos = max(np.sin(np.radians(c.angle)), 0.35), np.cos(np.radians(c.angle))
        lower = c.lower_width + (PAVEMENTS if c.lower.kind == "road" and c.lower.cls in STREETS else 0.0)
        core = (lower + width_of(seg, s) * cos) / sin / 2
        lo, hi = min(bridge[0], s - core), max(bridge[1], s + core)
        beyond = core + max(ABUTMENT, ROOM / sin)
        want_lo, want_hi = min(bridge[0], s - beyond), max(bridge[1], s + beyond)
        for sign, inner, outer in ((-1, lo, want_lo), (1, hi, want_hi)):
            _extend(seg, s, inner, outer, sign, k, junctions, kept, add)

    merged = {}
    for sid, items in spans.items():
        items.sort(key=lambda x: (x[0], x[1]))
        out = []
        for it in items:
            if out and it[0] <= out[-1][1] + MERGE_GAP and not _junction_between(by_id[sid], out[-1][1], it[0], junctions):
                out[-1][1] = max(out[-1][1], it[1])
                out[-1][2] |= it[2]
                out[-1][3] = max(out[-1][3], it[3])
            else:
                out.append([it[0], it[1], set(it[2]), it[3], it[4]])
        merged[sid] = out
    _join_bridges(merged, by_id, kept)
    _beside_roads(merged, by_id, kept)
    return _chain(merged, by_id, junctions)


def _is_junction(cid, junctions):
    """A connector where more than two arms of drivable ways meet."""
    arms = sum(1 if s < 0.01 or s > seg.length - 0.01 else 2 for seg, s in junctions.get(cid, []))
    return arms > 2


def _junction_between(seg, s0, s1, junctions):
    return any(s0 <= s <= s1 and _is_junction(cid, junctions) for s, cid in seg.connectors)


def _extend(seg, s, inner, outer, sign, k, junctions, kept, add, arm=False):
    """Add the stretch from s to `outer`. At a junction beyond `inner` it goes on into every arm."""
    a, reach, walls = s, abs(outer - s), abs(inner - s)
    travelled = 0.0
    seen = set()
    while True:
        seen.add(seg.id)
        end = 0.0 if sign < 0 else seg.length
        target = a + sign * (reach - travelled)
        stop = target if (target > 0 if sign < 0 else target < seg.length) else end
        # junctions strictly beyond the part that has to be on the deck
        blocked = sorted((abs(c - a), cid) for c, cid in seg.connectors
                         if (c - a) * sign > 0.01 and (stop - c) * sign >= -0.01
                         and travelled + abs(c - a) >= walls - 0.5 and _is_junction(cid, junctions))
        if blocked:
            stop = a + sign * blocked[0][0]
        travelled += abs(stop - a)
        short = max(0.0, reach - travelled)
        cid = blocked[0][1] if blocked else next((cid for c, cid in seg.connectors if abs(c - end) < 0.01), None)
        others = [(o, so) for o, so in junctions.get(cid, []) if o.id != seg.id]
        plain = not blocked and len(others) == 1 and (others[0][1] < 0.01 or others[0][1] > others[0][0].length - 0.01) \
            and others[0][0].id not in seen and kept(others[0][0], min(max(others[0][1], 0.1), others[0][0].length - 0.1))
        add(seg, min(a, stop), max(a, stop), k, 0.0 if plain else short, arm)
        if short < (0.05 if plain else ARM_FROM):
            return
        if not plain:
            # a junction: every arm starts on a deck
            if arm and short < ARM_LEAST / 2:
                return
            short = max(short, 0.0 if arm else ARM_LEAST)
            arms = [(o, so, d) for o, so in others for d in (-1, 1)] + ([(seg, stop, sign)] if blocked else [])
            for other, so, d in arms:
                room = so if d < 0 else other.length - so
                if room > 0.5 and kept(other, so + d * min(room, short) / 2):
                    _extend(other, so, so, so + d * short, d, k, junctions, kept, add, arm=True)
            return
        # the segment ended first: go on into the only other way there
        seg, a = others[0]
        sign = 1 if a < 0.01 else -1


def _join_bridges(merged, by_id, kept):
    """Bridge stretches that continue a deck across a segment end belong to it too.

    A mapped bridge may be several segments (ramps of a footbridge, a viaduct with an
    exit); crossing points lie on some of them only.
    """
    ends = {}
    for seg in by_id.values():
        for s, cid in seg.connectors:
            if s < 0.01 or s > seg.length - 0.01:
                ends.setdefault(cid, []).append((seg, s))
    todo = [(sid, k) for sid, items in sorted(merged.items()) for k in range(len(items))]
    while todo:
        sid, k = todo.pop()
        seg, (s0, s1, _, _, anchor) = by_id[sid], merged[sid][k]
        for s, cid in seg.connectors:
            if not (s0 - 0.01 <= s <= s1 + 0.01) or not (s < 0.01 or s > seg.length - 0.01):
                continue
            inner = min(max(s, 0.05), seg.length - 0.05)
            if not seg.at(inner)["bridge"]:
                continue
            for other, so in ends.get(cid, []):
                near = min(max(so, 0.05), other.length - 0.05)
                if other.id == sid or other.kind != seg.kind or not other.at(near)["bridge"] or not kept(other, near):
                    continue
                span = other.interval(near, lambda a: a["bridge"])
                items = merged.setdefault(other.id, [])
                if any(a <= span[0] + 0.01 and b >= span[1] - 0.01 for a, b, *_ in items):
                    continue
                overlapping = [it for it in items if it[0] <= span[1] and it[1] >= span[0]]
                new = [min([span[0], *[i[0] for i in overlapping]]), max([span[1], *[i[1] for i in overlapping]]),
                       set().union(*[i[2] for i in overlapping]), max([0.0, *[i[3] for i in overlapping]]), anchor]
                merged[other.id] = sorted([it for it in items if it not in overlapping] + [new], key=lambda x: x[0])
                todo.append((other.id, merged[other.id].index(new)))


def _beside_roads(merged, by_id, kept):
    """A footbridge right beside a road deck is the pavement of that bridge: it is as long, or it would end
    in the air over the bank of the abutment."""
    roads = [shapely.linestrings(by_id[sid].part(it[0], it[1])) for sid in sorted(merged) if by_id[sid].kind == "road" for it in merged[sid]]
    tree = shapely.STRtree(roads)
    for sid in sorted(merged):
        seg = by_id[sid]
        if seg.kind != "walk":
            continue
        line = shapely.linestrings(seg.coords)
        for it in merged[sid]:
            mine = shapely.linestrings(seg.part(it[0], it[1]))
            for r in sorted(tree.query(mine, predicate="dwithin", distance=BESIDE)):
                for c in shapely.get_coordinates(roads[r])[[0, -1]]:
                    p = shapely.Point(c)
                    s = float(shapely.line_locate_point(line, p))
                    if line.distance(p) > BESIDE or not kept(seg, s):
                        continue
                    if it[0] - BESIDE_MOST < s < it[0]:
                        it[0] = s
                    elif it[1] < s < it[1] + BESIDE_MOST:
                        it[1] = s


def _chain(merged, by_id, junctions):
    """Join spans that meet at a plain segment join into decks."""
    items = [(sid, k) for sid in sorted(merged) for k in range(len(merged[sid]))]
    touch = {}
    for key in items:
        seg, (s0, s1, *_) = by_id[key[0]], merged[key[0]][key[1]]
        for s, cid in seg.connectors:
            if (abs(s) < 0.01 and s0 < 0.01) or (abs(s - seg.length) < 0.01 and s1 > seg.length - 0.01):
                touch.setdefault(cid, []).append((key, s < 0.01))
    links = {}
    for cid, who in touch.items():
        if len(who) == 2 and who[0][0] != who[1][0] and not _is_junction(cid, junctions) \
                and by_id[who[0][0][0]].kind == by_id[who[1][0][0]].kind:
            (ka, at_start_a), (kb, at_start_b) = who
            links.setdefault(ka, {})["start" if at_start_a else "end"] = (kb, at_start_b)
            links.setdefault(kb, {})["start" if at_start_b else "end"] = (ka, at_start_a)
    used, decks = set(), []
    for key in items:
        if key in used:
            continue
        # walk back to the first span of the chain, then forward
        k, rev, seen = key, False, {key}
        while (n := links.get(k, {}).get("end" if rev else "start")) and n[0] not in seen:
            k, rev = n[0], n[1]
            seen.add(k)
        parts, ids, short, anchor = [], set(), 0.0, merged[k[0]][k[1]][4]
        while True:
            used.add(k)
            s0, s1, crossing_ids, sf, _ = merged[k[0]][k[1]]
            parts.append((by_id[k[0]], s0, s1, rev))
            ids |= crossing_ids
            short = max(short, sf)
            n = links.get(k, {}).get("start" if rev else "end")
            if not n or n[0] in used:
                break
            k, rev = n[0], not n[1]
        kind = {"road": "road", "rail": "rail", "walk": "foot"}[parts[0][0].kind]
        decks.append(Deck(kind, parts, sorted(ids), short, min(ids, default=anchor)))
    return decks


def cluster_sites(points, radius=40.0):
    """Site number per point: single-link clusters within `radius`, numbered by (z, x)."""
    n = len(points)
    parent = list(range(n))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    if n:
        tree = shapely.STRtree(shapely.points(points))
        for a, b in tree.query(shapely.points(points), predicate="dwithin", distance=radius).T:
            ra, rb = find(int(a)), find(int(b))
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)
    roots = sorted({find(k) for k in range(n)}, key=lambda r: (points[r][1], points[r][0]))
    number = {r: k for k, r in enumerate(roots)}
    return [number[find(k)] for k in range(n)]


def deck_line(deck):
    """Coordinates of a deck's centreline in its own direction."""
    out = []
    for seg, s0, s1, rev in deck.parts:
        c = seg.part(s0, s1)
        out.append(c[::-1] if rev else c)
    line = np.vstack([out[0], *[c[1:] if np.hypot(*(c[0] - out[k][-1])) < 0.05 else c for k, c in enumerate(out[1:])]])
    keep = np.r_[True, np.hypot(*np.diff(line, axis=0).T) > 1e-6]
    return line[keep]


def length(deck):
    return float(geom.cumlen(deck_line(deck))[-1])

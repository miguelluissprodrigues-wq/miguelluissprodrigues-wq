"""Building footprints, masses, party walls and everything inferred about them. Outputs: buildings.md.

Order of work: read and clean the footprints, cut them by the streets, make neighbours share
exact vertices and edges, group them into masses, measure each mass and its surroundings,
infer floors, kind, roof, palette and style with the rule tables below.
"""
import json

import numpy as np
import scipy.ndimage as ndi
import scipy.sparse as sp
import shapely
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from common import classes, geom, raster, rng, table, world
from common.stage import check

NAME = "buildings"
DEPS = ["roads", "terrain_base"]
OPTIONAL = []
OVERRIDES = ["buildings.json"]
SHORE_ROCK = 45.0                # m from the sea: a machine-detected footprint on bare rock there is a boulder

# ---------------------------------------------------------------- numbers of the clean-up, metres
CORE = 1.4                 # half width of the carriageway core strip (DESIGN §5.4)
CORE_CUT = 1.6             # half width really cut, so that welding cannot bring a wall back in
WELD = 0.2                 # vertices closer than this become one
SEW = 0.25                 # a vertex this close to a neighbour's wall is inserted into it
STRAIGHT = 0.12            # a vertex this close to the line of its neighbours is left out
SHARED = 0.5               # shared boundary that makes two footprints one mass
DUPLICATE = 0.8            # overlap that makes the smaller footprint a duplicate
SLIVER = 3.0               # m2: an attached fragment below this is merged into its neighbour
ANNEX = 12.0               # m2: an attached fragment below this is an annex
ALONE = 6.0                # m2: a standalone mass below this is dropped
REST = 12.0                # m2: a footprint cut by a core strip must keep this much
HOLE = 4.0                 # m2: smaller courtyards are filled

CANOPY = {"roof", "shelter", "carport"}


# ================================================================ inference tables
#
# A district is a circle of overrides/buildings.json with a character; outside all of them the
# type is `rural` (little built around) or `suburb`. Reading order of a mass: curated entry >
# mapped class > places inside > land use > shape and surroundings.

SHOP_PLACES = set("""restaurant casual_eatery fast_food_restaurant bar cafe coffee_shop food_and_beverage_store
    fashion_and_apparel_store personal_or_beauty_service real_estate_service hardware_home_and_garden_store
    pharmacy_and_drug_store bank_or_credit_union laundry_service personal_care_and_beauty_store electronics_store
    sporting_goods_store flowers_and_gifts_store books_music_and_video_store specialty_store arts_crafts_and_hobby_store
    animal_and_pet_store art_gallery travel_service shopping vision_or_eye_care_clinic second_hand_store lounge
    smoothie_juice_bar convenience_store toys_and_games_store food_and_drink printing_service office_supply_store
    discount_store vehicle_parts_store non_alcoholic_beverage_venue alcoholic_beverage_venue atm""".split())
STAY_PLACES = {"hotel", "resort"}
SCHOOL_PLACES = {"elementary_school", "high_school", "middle_school", "college_university", "preschool"}

INDUSTRIAL = {"industrial", "warehouse", "hangar", "storage_tank"}
OUTHOUSE = {"garage", "garages", "shed", "hut", "toilets", "service", "greenhouse", "transformer_tower", "guardhouse",
            "farm_auxiliary", "allotment_house", "stable"}
CIVIC = {"school", "kindergarten", "hospital", "fire_station", "library", "civic", "public", "post_office",
         "government", "university", "sports_centre"}
HOUSES = {"house", "detached", "semidetached_house"}

# kind: the first rule that holds decides. Columns of `f` are described in `measure`.
KIND_RULES = [
    ("mapped canopy", "canopy", lambda f: f["canopy"]),
    ("mapped church", "church", lambda f: is_in(f["cls"], {"church", "chapel"}) | (f["subtype"] == "religious")),
    ("mapped station", "station", lambda f: f["cls"] == "train_station"),
    ("mapped grandstand", "grandstand", lambda f: f["cls"] == "grandstand"),
    ("mapped hotel", "hotel", lambda f: f["cls"] == "hotel"),
    ("mapped kiosk", "kiosk", lambda f: f["cls"] == "kiosk"),
    ("small outhouse", "annex", lambda f: is_in(f["cls"], OUTHOUSE) & (f["area"] < 60)),
    ("mapped civic", "civic", lambda f: is_in(f["cls"], CIVIC) & (f["area"] >= 40) & (f["share"] >= 0.25)),
    ("industrial estate", "industrial", lambda f: is_in(f["cls"], INDUSTRIAL) & (f["area"] >= 60)
        & ((f["share"] >= 0.25) | (f["use"] == "industrial"))
        & ~((f["pitch"] < 16) & (f["use"] != "industrial") & (f["cls"] == "industrial"))),
    ("mapped retail or office", "commercial", lambda f: is_in(f["cls"], {"retail", "commercial", "office"}) & (f["area"] >= 60)
        & ((f["share"] >= 0.45) | is_in(f["use"], {"retail", "commercial"}))),
    ("mapped flats", "apartments", lambda f: (f["cls"] == "apartments") & (f["unit"] >= 110)),
    ("beach or square kiosk", "kiosk", lambda f: (f["area"] < 45) & (f["count"] <= 2) & (f["shops"] > 0) & (f["house_near"] > 12)),
    ("hotel inside", "hotel", lambda f: (f["stays"] > 0) & (f["unit"] >= 420) & (f["share"] >= 0.35) & (f["unit"] < 4500) & ~is_in(f["cls"], HOUSES)),
    ("shed or garage", "annex", lambda f: (f["area"] < 32) | ((f["area"] < 48) & (f["house_near"] < 15) & ~is_in(f["cls"], HOUSES)
        & ~is_in(f["district"], {"old", "village"}))),
    ("industrial land", "industrial", lambda f: (f["use"] == "industrial") & (f["unit"] >= 150)),
    ("school land", "civic", lambda f: is_in(f["use"], {"school", "hospital"}) & (f["area"] >= 80)),
    ("farm land", "farm", lambda f: (f["use"] == "farmyard") & (f["area"] < 1500)),
    ("greenhouse or barn in the fields", "farm", lambda f: (f["district"] == "rural") & (f["unit"] >= 500) & (f["depth"] >= 9) & (f["pools"] == 0)),
    ("retail land", "commercial", lambda f: is_in(f["use"], {"retail", "commercial"}) & (f["unit"] >= 250) & (f["cls"] != "apartments")),
    ("too deep for flats", "commercial", lambda f: (((f["depth"] >= 25) & (f["unit"] >= 600)) | (f["unit"] >= 3000)) & ~is_in(f["cls"], HOUSES)
        & (f["cls"] != "apartments")),
    ("old centre, big", "apartments", lambda f: (f["district"] == "old") & (f["unit"] >= 420)),
    ("old centre", "townhouse", lambda f: f["district"] == "old"),
    ("village row", "terrace", lambda f: (f["district"] == "village") & (f["units"] >= 3) & (f["unit"] < 220)),
    ("villa district, very big", "apartments", lambda f: (f["district"] == "villa") & (f["unit"] >= 850)),
    ("villa district, long row", "terrace", lambda f: (f["district"] == "villa") & ((f["units"] >= 5) | (f["length"] > 65))),
    ("town house", "townhouse", lambda f: (f["district"] == "apartments") & is_in(f["cls"], HOUSES) & (f["count"] >= 4)),
    ("pool or garden", "villa", lambda f: (f["unit"] >= 80) & (f["unit"] < 480) & (f["units"] <= 3) & (f["area"] < 900)
        & ((f["pools"] > 0) | f["garden"]) & (f["district"] != "apartments")),
    ("villa district", "villa", lambda f: (f["district"] == "villa") & (f["area"] >= 105)),
    ("mapped house", "house", lambda f: is_in(f["cls"], HOUSES) & (f["unit"] < 260)),
    ("mapped house, large", "villa", lambda f: is_in(f["cls"], HOUSES)),
    ("flats: block district", "apartments", lambda f: (f["district"] == "apartments") & (f["unit"] >= 165)
        & ((f["unit"] >= 240) | (f["units"] >= 2) | (f["repeat"] >= 4) | (f["built"] >= 0.32))),
    ("flats: row of big units", "apartments", lambda f: (f["unit"] >= 180) & (f["units"] >= 2) & (f["built"] >= 0.12)),
    ("flats: repeated block", "apartments", lambda f: (f["unit"] >= 230) & (f["repeat"] >= 4) & (f["built"] >= 0.12)),
    ("flats: big block", "apartments", lambda f: (f["unit"] >= 480) & (f["built"] >= 0.12)),
    ("row houses", "terrace", lambda f: (f["units"] >= 3) & (f["unit"] >= 40)),
    ("small flats in a block district", "townhouse", lambda f: (f["district"] == "apartments") & (f["unit"] >= 120) & (f["built"] >= 0.3)),
    ("large detached", "villa", lambda f: f["unit"] >= 210),
    ("house", "house", lambda f: np.ones(len(f["area"]), bool)),
]

# floors: weights of 1, 2, 3 ... storeys, by kind and district (`*` = any other), before the
# mapped storeys and the limits in `storeys` are applied
FLOORS = {
    ("house", "village"): (45, 50, 5), ("house", "rural"): (50, 47, 3), ("house", "apartments"): (12, 66, 22), ("house", "*"): (28, 66, 6),
    ("villa", "villa"): (13, 82, 5), ("villa", "*"): (12, 78, 10),
    ("terrace", "village"): (30, 62, 8), ("terrace", "villa"): (4, 84, 12), ("terrace", "apartments"): (3, 50, 47), ("terrace", "*"): (10, 72, 18),
    ("townhouse", "old"): (3, 37, 43, 17), ("townhouse", "*"): (0, 30, 52, 18),
    ("apartments", "old"): (0, 0, 30, 50, 20), ("apartments", "villa"): (0, 25, 65, 10),
    ("apartments", "village"): (0, 10, 60, 30), ("apartments", "*"): (0, 6, 38, 40, 16),
    ("commercial", "*"): (42, 34, 16, 8), ("hotel", "*"): (0, 5, 25, 35, 25, 10),
    ("industrial", "*"): (72, 28), ("civic", "*"): (38, 46, 16), ("church", "*"): (1,), ("station", "*"): (1,),
    ("farm", "*"): (78, 22), ("annex", "*"): (1,), ("grandstand", "*"): (0, 1), ("kiosk", "*"): (1,),
}

ROOFS = {
    "house": {"hip": 58, "gable": 24, "parapet": 18}, "villa": {"hip": 76, "gable": 10, "parapet": 14},
    "terrace": {"gable": 62, "hip": 20, "parapet": 18}, "townhouse": {"hip": 46, "gable": 34, "parapet": 20},
    "apartments": {"parapet": 100}, "commercial": {"parapet": 80, "flat": 20},
    "hotel": {"parapet": 80, "hip": 20}, "industrial": {"parapet": 60, "gable": 22, "shed": 18},
    "civic": {"parapet": 62, "hip": 38}, "church": {"gable": 100}, "station": {"hip": 100},
    "farm": {"gable": 70, "shed": 30}, "annex": {"flat": 100}, "canopy": {"flat": 100},
    "grandstand": {"shed": 100}, "kiosk": {"flat": 100},
}

PALETTES = {
    "villa": {"white": 58, "cream": 15, "yellow": 6, "pink": 5, "salmon": 5, "ochre": 4, "terracotta": 3, "stone": 2, "sage": 2},
    "house": {"white": 60, "cream": 16, "yellow": 8, "pink": 5, "salmon": 5, "ochre": 3, "skyBlue": 2, "sage": 1},
    "terrace": {"white": 58, "cream": 16, "yellow": 9, "pink": 6, "salmon": 5, "skyBlue": 3, "ochre": 3},
    "townhouse": {"white": 40, "cream": 14, "yellow": 13, "pink": 11, "salmon": 6, "skyBlue": 5, "ochre": 4, "azulejo": 5, "sage": 2},
    "apartments": {"white": 47, "cream": 20, "yellow": 6, "salmon": 7, "pink": 5, "ochre": 4, "concrete": 6, "terracotta": 3, "stone": 2},
    "commercial": {"white": 40, "concrete": 25, "cream": 12, "glass": 13, "metal": 10},
    "hotel": {"white": 55, "cream": 25, "yellow": 10, "pink": 10}, "industrial": {"metal": 45, "concrete": 30, "white": 25},
    "civic": {"white": 55, "cream": 20, "yellow": 12, "concrete": 8, "stone": 5}, "church": {"white": 100},
    "station": {"white": 100}, "farm": {"white": 70, "cream": 15, "stone": 15}, "canopy": {"metal": 60, "white": 40},
    "grandstand": {"concrete": 100}, "kiosk": {"white": 60, "sage": 20, "skyBlue": 20}, "annex": {"white": 80, "cream": 20},
}

STYLES = {
    "villa": {"villa": 78, "modern": 8, "traditional": 14}, "house": {"traditional": 45, "plain": 45, "villa": 10},
    "terrace": {"traditional": 50, "plain": 35, "balconies": 15}, "townhouse": {"traditional": 78, "azulejo": 12, "plain": 10},
    "apartments": {"balconies": 70, "modern": 16, "plain": 14}, "commercial": {"plain": 45, "modern": 35, "glass": 20},
    "hotel": {"balconies": 65, "modern": 35}, "industrial": {"industrial": 100}, "civic": {"plain": 75, "modern": 25},
    "church": {"stone": 100}, "station": {"traditional": 100}, "farm": {"plain": 100}, "annex": {"blank": 100},
    "canopy": {"blank": 100}, "grandstand": {"blank": 100}, "kiosk": {"plain": 100},
}


def is_in(column, names):
    """Element-wise membership of an object column in a set."""
    return np.array([v in names for v in column], bool)


def pick(weights, u):
    """Index chosen by each u in 0...1 from a list of weights."""
    c = np.cumsum(weights) / np.sum(weights)
    return np.minimum(np.searchsorted(c, u, side="right"), len(c) - 1)


def pick_by(kinds, options, u):
    """One name per mass from {kind: {name: weight}}."""
    out = np.empty(len(kinds), dtype=object)
    for k in sorted(set(kinds)):
        m = kinds == k
        names = list(options[k])
        out[m] = np.array(names, dtype=object)[pick(list(options[k].values()), u[m])]
    return out


# ================================================================ geometry

def biggest(g):
    """The largest polygon of anything polygonal, or None."""
    p = geom.polygons([g])
    return p[np.argmax(shapely.area(p))] if len(p) else None


def flatten(polys):
    """Polygons as (coordinates, ring of each vertex, polygon of each ring), closing vertices left out."""
    rings, owner = shapely.get_rings(polys, return_index=True)
    xy, r = shapely.get_coordinates(rings, return_index=True)
    last = np.append(r[1:] != r[:-1], True)
    return xy[~last], r[~last], owner


def _next(r):
    """Index of the next slot in the same ring, for a sorted ring-index array."""
    n = len(r)
    end = np.append(r[1:] != r[:-1], True)
    start = np.append(True, end[:-1])
    nx = np.arange(1, n + 1)
    nx[end] = np.flatnonzero(start)
    return nx


def _tidy(v, r):
    """Drop repeated vertices and spikes (a-b-a) from rings of vertex ids."""
    while len(v):
        nx = _next(r)
        pv = np.empty_like(nx)
        pv[nx] = np.arange(len(v))
        bad = (v == v[nx]) | (v[pv] == v[nx])
        # of two neighbours that are both bad only the first goes, then look again
        bad &= ~(bad[pv] & (pv < np.arange(len(v))))
        if not bad.any():
            break
        v, r = v[~bad], r[~bad]
    return v, r


def _sew(p, v, r):
    """Insert every used vertex that lies on (within SEW of) a wall into that wall."""
    for _ in range(4):
        nx = _next(r)
        a, b = v, v[nx]
        e, inv = np.unique(np.column_stack([np.minimum(a, b), np.maximum(a, b)]), axis=0, return_inverse=True)
        inv = inv.ravel()
        used = np.unique(v)
        lines = shapely.linestrings(np.stack([p[e[:, 0]], p[e[:, 1]]], axis=1))
        q, k = shapely.STRtree(lines).query(shapely.points(p[used]), predicate="dwithin", distance=SEW)
        w = used[q]
        keep = (w != e[k, 0]) & (w != e[k, 1])
        w, k = w[keep], k[keep]
        d = p[e[k, 1]] - p[e[k, 0]]
        t = np.einsum("ij,ij->i", p[w] - p[e[k, 0]], d) / np.maximum(np.einsum("ij,ij->i", d, d), 1e-12)
        keep = (t > 0) & (t < 1)
        w, k, t = w[keep], k[keep], t[keep]
        if not len(w):
            break
        o = np.lexsort((w, t, k))
        w, k = w[o], k[o]
        cnt = np.bincount(k, minlength=len(e))
        first = np.cumsum(cnt) - cnt
        c = cnt[inv]
        pos = np.arange(len(v)) + np.cumsum(c) - c                 # new place of every old slot
        nv = np.empty(len(v) + c.sum(), dtype=v.dtype)
        nr = np.repeat(r, c + 1)
        nv[pos] = v
        s = np.repeat(np.arange(len(v)), c)
        j = np.arange(len(s)) - np.repeat(np.cumsum(c) - c, c)
        fwd = a[s] < b[s]
        nv[pos[s] + 1 + j] = w[first[inv[s]] + np.where(fwd, j, c[s] - 1 - j)]
        v, r = _tidy(nv, nr)
    return v, r


def _straighten(p, v, r):
    """Remove vertices that bend no wall of any footprint by more than STRAIGHT."""
    for _ in range(4):
        nx = _next(r)
        pv = np.empty_like(nx)
        pv[nx] = np.arange(len(v))
        lo, hi = np.minimum(v[pv], v[nx]), np.maximum(v[pv], v[nx])
        u, inv = np.unique(v, return_inverse=True)
        same = np.ones(len(u), bool)
        for c in (lo, hi):
            mn, mx = np.full(len(u), len(p)), np.full(len(u), -1)
            np.minimum.at(mn, inv, c)
            np.maximum.at(mx, inv, c)
            same &= mn == mx
        a, d = p[lo], p[hi] - p[lo]
        dev = np.abs(d[:, 0] * (p[v] - a)[:, 1] - d[:, 1] * (p[v] - a)[:, 0]) / np.maximum(np.hypot(*d.T), 1e-9)
        size = np.bincount(r)[r]
        ok = same[inv] & (dev < STRAIGHT) & (size > 4)
        # never two neighbours at once; the straighter one goes first
        rank = np.empty(len(v))
        rank[np.lexsort((v, dev))] = np.arange(len(v))
        rank[~ok] = np.inf
        vr = np.full(len(u), np.inf)
        np.minimum.at(vr, inv, rank)
        k = vr[inv]
        go = ok & (k < k[pv]) & (k < k[nx])
        # a vertex must go from all its footprints or from none
        n_all, n_go = np.bincount(inv), np.bincount(inv, weights=go)
        go &= (n_go == n_all)[inv]
        if not go.any():
            break
        v, r = _tidy(v[~go], r[~go])
    return v, r


def _build(p, v, r, owner, n):
    """Rings of vertex ids back to polygons; None where nothing is left."""
    out = np.full(n, None, dtype=object)
    size = np.bincount(r, minlength=len(owner))
    ok = np.flatnonzero(size >= 3)
    keep = np.isin(r, ok)
    v, r = v[keep], r[keep]
    ring = shapely.linearrings(p[v], indices=np.searchsorted(ok, r))
    own = owner[ok]
    shell = np.append(True, owner[1:] != owner[:-1])[ok]           # the exterior of each polygon comes first
    has = set(own[shell].tolist())
    use = np.array([o in has for o in own], bool) if len(own) else np.zeros(0, bool)
    pid = np.unique(own[use])
    if len(pid):
        polys = shapely.polygons(ring[use & shell])
        hole = np.flatnonzero(use & ~shell)
        where = np.searchsorted(pid, own[hole])
        for q in np.unique(where):
            polys[q] = shapely.polygons(shapely.get_exterior_ring(polys[q]), ring[hole[where == q]])
        out[pid] = polys
    return out


def conform(polys, changed=None):
    """Make touching footprints share exact vertices and walls. Returns polygons (None = vanished).

    With `changed` (indices) only these footprints and their neighbours are looked at; the rest
    must have been through here before.
    """
    polys = np.asarray(polys, dtype=object).copy()
    for _ in range(5):
        alive = np.flatnonzero([p is not None for p in polys])
        if changed is not None:                                    # later rounds are local
            near = shapely.STRtree(polys[alive]).query(polys[changed], predicate="dwithin", distance=1.0)[1]
            alive = alive[np.unique(near)]
        xy, r, owner = flatten(polys[alive])
        p, inv, cnt = np.unique(xy, axis=0, return_inverse=True, return_counts=True)
        inv = inv.ravel()
        pairs = cKDTree(p).query_pairs(WELD, output_type="ndarray")
        g = sp.coo_matrix((np.ones(len(pairs), bool), (pairs[:, 0], pairs[:, 1])), shape=(len(p), len(p)))
        _, lab = connected_components(g, directed=False)
        o = np.lexsort((np.arange(len(p)), -cnt, lab))             # most used position of a cluster wins
        head = o[np.append(True, lab[o][1:] != lab[o][:-1])]
        v, r = _tidy(head[lab][inv], r)
        v, r = _sew(p, v, r)
        if changed is None:
            v, r = _straighten(p, v, r)
        new = _build(p, v, r, owner, len(alive))
        bad = np.array([q is not None and not q.is_valid for q in new], bool)
        for i in np.flatnonzero(bad):
            new[i] = biggest(shapely.make_valid(new[i]))
        polys[alive] = new
        changed = np.array([i for i in alive[bad] if polys[i] is not None], dtype=int)
        if not len(changed):
            break
    # a handful of footprints with a neck narrower than SEW pinch again every time; the repaired
    # polygon of the last pass is valid and is used as it is
    return polys


def orient(polys):
    """Exterior rings anticlockwise seen from above (clockwise for shapely, z points south)."""
    return shapely.orient_polygons(polys, exterior_cw=True)


def walls(polys):
    """Directed walls (vertex ids) of oriented polygons that share exact vertices, and which are shared.

    Returns polygon of each wall, neighbour polygon (-1 = free), length.
    """
    xy, r, owner = flatten(polys)
    p, v = np.unique(xy, axis=0, return_inverse=True)
    v = v.ravel()
    b = v[_next(r)]
    n = np.int64(len(p))
    key, rev = v * n + b, b * n + v
    o = np.argsort(key, kind="stable")
    at = np.searchsorted(key[o], rev)
    at[at == len(o)] = 0
    hit = key[o][at] == rev
    own = owner[r]
    nb = np.where(hit, own[o][at], -1)
    nb[nb == own] = -1
    return own, nb, np.hypot(*(p[b] - p[v]).T)


def neighbours(polys, canopy):
    """(own, nb, length, pairs i<j that share SHARED metres or more, their shared length)."""
    own, nb, ln = walls(polys)
    nb = np.where((nb >= 0) & (canopy[own] | canopy[nb]), -1, nb)
    s = nb > own
    n = len(polys)
    k, inv = np.unique(own[s].astype(np.int64) * n + nb[s], return_inverse=True)
    tot = np.bincount(inv, weights=ln[s], minlength=len(k))
    k, tot = k[tot >= SHARED], tot[tot >= SHARED]
    nb = np.where((nb >= 0) & ~np.isin(np.minimum(own, nb).astype(np.int64) * n + np.maximum(own, nb), k), -1, nb)
    return own, nb, ln, np.column_stack([k // n, k % n]), tot


def difference(polys, i, cutters):
    """polys[i] minus the union of its cutters, for index lists i and cutter geometries."""
    out = {}
    for k in np.unique(i):
        out[int(k)] = shapely.difference(polys[k], shapely.union_all(cutters[i == k]))
    return out


def false_detections(ctx, b):
    """Machine-detected footprints that lie mostly on a mapped beach, pool, pond, sea or sports pitch,
    or on bare rock at the water: the boulders of Cabo Raso and the cliffs look like roofs from above."""
    land = geom.load_raw(ctx.raw("base_land"), ["class"], classes=["beach", "sand", "dune"])
    wet = geom.load_raw(ctx.raw("base_water"), ["subtype"],
                        subtypes=["ocean", "water", "pond", "reservoir", "human_made", "lake"])
    pitch = geom.load_raw(ctx.raw("base_land_use"), ["class"], classes=["pitch"])
    open_ = np.concatenate([geom.polygons(t["geometry"]) for t in (land, wet, pitch)])
    machine = np.flatnonzero([s[0]["dataset"] != "OpenStreetMap" for s in b["sources"]])
    g = b["geometry"][machine]
    i, j = shapely.STRtree(open_).query(g, predicate="intersects")
    share = np.zeros(len(g))
    np.maximum.at(share, i, shapely.area(shapely.intersection(g[i], open_[j])) / shapely.area(g)[i])
    rock = geom.load_raw(ctx.raw("base_land"), ["class"], classes=["bare_rock", "rock", "shingle", "stone", "cliff"])["geometry"]
    rock = geom.polygons(rock[shapely.get_dimensions(rock) == 2])
    c = shapely.get_coordinates(shapely.centroid(g))
    near = raster.nearest(np.load(ctx.dep("terrain_base") / "coast_dist.npy"), c[:, 0], c[:, 1]) < SHORE_ROCK
    i, j = shapely.STRtree(rock).query(g, predicate="intersects")
    on = np.zeros(len(g))
    np.add.at(on, i, shapely.area(shapely.intersection(g[i], rock[j])) / shapely.area(g)[i])
    share = np.where(near & (on + share > 0.6), 1.0, share)
    out = np.zeros(len(b["id"]), bool)
    out[machine[share > 0.4]] = True
    return out


def footprints(ctx, stats, drop):
    """Raw buildings to clean, cut, mutually conforming footprints: dict of columns."""
    b = geom.load_raw(ctx.raw("buildings_building"),
                      ["subtype", "class", "height", "num_floors", "roof_shape", "is_underground", "level", "sources"])
    n0 = len(b["id"])
    cen = shapely.get_coordinates(shapely.centroid(b["geometry"]))
    inside = ((cen[:, 0] >= world.X_MIN) & (cen[:, 0] < world.X_MAX) & (cen[:, 1] >= world.Z_MIN) & (cen[:, 1] < world.Z_MAX))
    below = np.array([bool(u) or (lv is not None and lv < 0) for u, lv in zip(b["is_underground"], b["level"])], bool)
    order = np.argsort(b["id"], kind="stable")
    b = table.take(b, order[(inside & ~below)[order]])
    ghost = false_detections(ctx, b)
    b = table.take(b, ~ghost)
    for e in drop:
        x, z = e["x"], e["z"]
        hit = np.flatnonzero(shapely.dwithin(b["geometry"], shapely.Point(x, z), 3.0))
        check(len(hit) == 1, f"overrides/buildings.json: drop at ({x}, {z}) matches {len(hit)} footprints")
        b = table.take(b, np.delete(np.arange(len(b["id"])), hit))
    polys = np.array([biggest(g) for g in shapely.make_valid(b["geometry"])], dtype=object)
    canopy = np.array([c in CANOPY for c in b["class"]], bool)
    stats |= {"raw": n0, "outside_or_underground": int((~(inside & ~below)).sum()), "override_drops": len(drop),
              "false_detections": int(ghost.sum())}

    # canopies named by coordinate (the toll plaza) count as canopies from here on
    for e in curated(ctx)["masses"]:
        if e.get("kind") == "canopy":
            canopy |= shapely.contains_xy(polys, e["x"], e["z"])

    # small courtyards are filled unless a footprint stands in them
    tree = shapely.STRtree(polys)
    for i in np.flatnonzero(shapely.get_num_interior_rings(polys) > 0):
        holes = [h for h in polys[i].interiors
                 if shapely.Polygon(h).area >= HOLE or
                 (np.setdiff1d(tree.query(shapely.Polygon(h).representative_point(), predicate="within"), [i])).size]
        polys[i] = shapely.Polygon(polys[i].exterior, holes)

    # overlaps: duplicates go, partial ones are taken off the smaller footprint (a canopy always yields)
    area = shapely.area(polys)
    i, j = tree.query(polys, predicate="intersects")
    i, j = i[i < j], j[i < j]
    ov = shapely.area(shapely.intersection(polys[i], polys[j]))
    i, j, ov = i[ov > 0.02], j[ov > 0.02], ov[ov > 0.02]
    small = np.where(canopy[i] != canopy[j], np.where(canopy[i], i, j), np.where((area[i] < area[j]), i, j))
    big = i + j - small
    dup = ov > DUPLICATE * area[small]
    keep = np.ones(len(polys), bool)
    keep[small[dup]] = False
    for s, g in zip(small[dup], big[dup]):                          # the survivor inherits what the duplicate knew
        for c in ("class", "subtype", "height", "num_floors"):
            if b[c][g] is None and not canopy[s]:
                b[c][g] = b[c][s]
    part = ~dup & keep[small] & keep[big]
    for k, g in difference(polys, small[part], polys[big[part]]).items():
        polys[k] = biggest(g)
    stats |= {"duplicates_dropped": int((~keep).sum()), "overlaps_trimmed": int(part.sum())}

    # streets: passages first, then the core strip of every drivable centreline
    edges = table.load(ctx.dep("roads") / "edges.parquet", ["geom", "cls"])
    psg = table.load(ctx.dep("roads") / "passages.parquet")
    strips = np.concatenate([shapely.buffer(edges["geom"], CORE_CUT, cap_style="flat", join_style="mitre"),
                             shapely.buffer(edges["geom"], CORE_CUT, quad_segs=2),
                             shapely.buffer(psg["geom"], np.asarray(psg["width"], float) / 2, cap_style="square")])
    k, s = tree.query(strips, predicate="intersects")
    k, s = k[keep[s] & ~canopy[s]], s[keep[s] & ~canopy[s]]
    part_of, piece, geoms = np.arange(len(polys)), np.zeros(len(polys), int), polys.copy()
    extra, cut, dropped = [], 0, 0
    lost_by = {}
    for q, g in difference(polys, s, strips[k]).items():
        parts = [x for x in geom.polygons([g]) if x.area >= ALONE]
        parts.sort(key=lambda x: (-x.area, x.bounds))
        if g.area < min(REST, area[q] * 0.999) or not parts:
            keep[q], dropped = False, dropped + 1
            e = int(k[s == q].min())
            c = edges["cls"][e % len(edges["cls"])] if e < 2 * len(edges["cls"]) else "passage"
            lost_by[c] = lost_by.get(c, 0) + 1
            continue
        cut += 1
        geoms[q] = parts[0]
        extra += [(q, m, x) for m, x in enumerate(parts[1:], 1)]
    stats |= {"cut_by_streets": cut, "pieces_added": len(extra), "dropped_in_streets": dropped,
              "dropped_by_class": dict(sorted(lost_by.items()))}
    part_of = np.concatenate([part_of[keep], [e[0] for e in extra]]).astype(int)
    piece = np.concatenate([piece[keep], [e[1] for e in extra]]).astype(int)
    geoms = np.concatenate([geoms[keep], np.array([e[2] for e in extra], dtype=object)])

    # weld, sew, merge slivers into their neighbours, weld again
    canopy = canopy[part_of]
    source_area = shapely.area(geoms).sum()
    fixed = np.array([None] * len(geoms), dtype=object)
    fixed[canopy] = geoms[canopy]                                   # canopies stand apart from everything
    fixed[~canopy] = conform(geoms[~canopy])
    merged = 0
    for _ in range(3):
        ok = np.array([g is not None for g in fixed], bool)
        part_of, piece, canopy, fixed = part_of[ok], piece[ok], canopy[ok], orient(fixed[ok])
        a = shapely.area(fixed)
        own, nb, ln, pairs, tot = neighbours(fixed, canopy)
        todo = 0
        gone, touched = np.zeros((2, len(fixed)), bool)
        for f in np.flatnonzero((a < SLIVER) & ~canopy):
            m = (pairs == f).any(axis=1)
            if not m.any() or gone[f]:
                continue
            host = int(pairs[m].sum(axis=1)[np.argmax(tot[m])] - f)
            if gone[host]:
                continue
            u = shapely.union(fixed[host], fixed[f])
            if u.geom_type == "Polygon":
                fixed[host] = u
                touched[host] = True
            gone[f] = True
            todo += 1
        merged += todo
        if not todo:
            break
        fixed[gone] = None
        if (touched & ~gone).any():
            fixed[~canopy] = conform(fixed[~canopy], np.flatnonzero((touched & ~gone)[~canopy]))
    stats |= {"slivers_merged": merged, "area_change": round(float(shapely.area(fixed).sum() / source_area - 1), 5)}

    # masses
    own, nb, ln, pairs, tot = neighbours(fixed, canopy)
    m = _components(len(fixed), pairs)
    a = shapely.area(fixed)
    alive = np.bincount(m, weights=a)[m] >= ALONE
    stats["alone_dropped"] = int((~alive).sum())
    part_of, piece, fixed, a, canopy = part_of[alive], piece[alive], fixed[alive], a[alive], canopy[alive]
    out = {c: b[c][part_of] for c in ("subtype", "class", "height", "num_floors", "roof_shape")}
    out["id"] = np.array([f"buildings:{b['id'][q]}" + (f"~{k}" if k else "") for q, k in zip(part_of, piece)], dtype=object)
    out["geom"], out["area"], out["canopy"] = fixed, a, canopy
    return out


def _components(n, pairs):
    g = sp.coo_matrix((np.ones(len(pairs), bool), (pairs[:, 0], pairs[:, 1])), shape=(n, n))
    return connected_components(g, directed=False)[1]


def curated(ctx):
    return json.loads((ctx.overrides / "buildings.json").read_text(encoding="utf-8"))


# ================================================================ measuring a mass

def mass_ids(ctx, f):
    """Mass number of every footprint, member lists, mass keys, party flags. Curated `own` masses stay apart."""
    own, nb, ln, pairs, tot = neighbours(f["geom"], f["canopy"] | f["alone"])
    m = _components(len(f["geom"]), pairs)
    # number the masses by their key: the id of the largest member
    order = np.lexsort((f["id"], -f["area"], m))
    first = order[np.append(True, m[order][1:] != m[order][:-1])]
    rank = np.empty(len(first), int)
    rank[np.argsort(f["id"][first], kind="stable")] = np.arange(len(first))
    new = np.empty(m.max() + 1, int)
    new[m[first]] = rank
    m = new[m]
    order = np.lexsort((f["id"], -f["area"], m))
    members = np.split(order, np.flatnonzero(np.diff(m[order])) + 1)
    key = np.array([f["id"][x[0]] for x in members], dtype=object)
    count = np.bincount(own, minlength=len(m))
    party = np.empty(len(m), dtype=object)
    # inside a mass every shared wall is a party wall, also one shorter than SHARED
    _, touch, _ = walls(f["geom"])
    party[:] = np.split((touch >= 0) & (m[own] == m[touch]), np.cumsum(count)[:-1])
    return m, members, key, party


def districts(ctx, x, z):
    """(type, floors low, floors high, name) of the curated district that holds each point."""
    best = np.full(len(x), 1.0)
    kind, name = np.full(len(x), "", dtype=object), np.full(len(x), "", dtype=object)
    lo, hi = np.zeros(len(x), int), np.zeros(len(x), int)
    for d in curated(ctx)["districts"]:
        r = np.hypot(x - d["x"], z - d["z"]) / d["radius"]
        m = r < best
        best[m], kind[m], name[m] = r[m], d["type"], d["area"]
        lo[m], hi[m] = d.get("floors", (0, 0))
    return kind, lo, hi, name


def measure(ctx, f, m, members):
    """Everything the rules look at, one value per mass."""
    a = f["area"]
    out = {}
    outline = np.array([f["geom"][x[0]] if len(x) == 1 else shapely.union_all(f["geom"][x]) for x in members], dtype=object)
    main = np.array([x[0] for x in members])                       # members are sorted by area
    area = np.bincount(m, weights=a)
    cen = shapely.get_coordinates(shapely.centroid(outline))
    x, z = cen.T
    box = shapely.get_coordinates(shapely.oriented_envelope(outline)).reshape(-1, 5, 2)
    s1, s2 = np.hypot(*(box[:, 1] - box[:, 0]).T), np.hypot(*(box[:, 2] - box[:, 1]).T)
    out |= {"outline": outline, "main": main, "area": area, "x": x, "z": z, "count": np.bincount(m)}
    out |= {"length": np.maximum(s1, s2), "width": np.minimum(s1, s2)}
    unit = a[main]                                                 # largest footprint, m2
    big = (a >= 0.4 * unit[m]) & (a >= 35)
    out |= {"unit": unit, "share": unit / area, "units": np.maximum(np.bincount(m, weights=big), 1).astype(int)}
    # depth of the rectangle with the same area and perimeter as the largest footprint
    half = shapely.length(shapely.get_exterior_ring(f["geom"][main])) / 2
    out["depth"] = (half - np.sqrt(np.maximum(half * half - 4 * unit, 0))) / 2
    ub = shapely.get_coordinates(shapely.oriented_envelope(f["geom"][main])).reshape(-1, 5, 2)
    out["pitch"] = np.minimum(np.hypot(*(ub[:, 1] - ub[:, 0]).T), np.hypot(*(ub[:, 2] - ub[:, 1]).T))   # width of that footprint

    # mapped attributes: of the largest footprint, or of any that covers most of the mass
    for c in ("class", "subtype"):
        v = f[c][main].copy()
        for i in np.flatnonzero(v == None):                         # noqa: E711  (element-wise)
            for q in members[i][1:]:
                if f[c][q] is not None and a[q] > 0.3 * area[i]:
                    v[i] = f[c][q]
                    break
        out["cls" if c == "class" else c] = v
    for c in ("num_floors", "height"):
        v = np.array([np.nan if q is None else float(q) for q in f[c]])
        w = np.full(len(members), np.nan)
        for q in np.lexsort((f["id"], a)):                          # the largest that has a value comes last
            if not np.isnan(v[q]) and a[q] >= 0.25 * unit[m[q]]:
                w[m[q]] = v[q]
        out["mapped_" + c] = w

    # land use: the smallest polygon at the centroid
    lu = geom.load_raw(ctx.raw("base_land_use"), ["class"], classes=[
        "industrial", "school", "college", "kindergarten", "hospital", "clinic", "commercial", "retail", "farmyard"])
    pts = shapely.points(cen)
    p, q = shapely.STRtree(lu["geometry"]).query(pts, predicate="within")
    order = np.argsort(-shapely.area(lu["geometry"])[q], kind="stable")
    out["use"] = np.full(len(pts), "", dtype=object)
    same = {"college": "school", "kindergarten": "school", "clinic": "hospital"}
    for i, u in zip(p[order], lu["class"][q[order]]):
        out["use"][i] = same.get(u, u)

    # pools and gardens within 25 m
    w = geom.load_raw(ctx.raw("base_water"), ["class"], classes=["swimming_pool"])
    gd = geom.load_raw(ctx.raw("base_land_use"), ["class"], classes=["garden"])
    out["pools"] = np.bincount(shapely.STRtree(w["geometry"]).query(outline, predicate="dwithin", distance=25)[0], minlength=len(pts))
    small = gd["geometry"][shapely.area(gd["geometry"]) < 4000]
    out["garden"] = np.bincount(shapely.STRtree(small).query(outline, predicate="dwithin", distance=25)[0], minlength=len(pts)) > 0

    # built share of the ground around (Gaussian, sigma 40 m), distance to the sea
    cover = raster.rasterize(f["geom"]).astype(np.float32)
    out["built"] = raster.nearest(ndi.gaussian_filter(cover, 40 / world.STEP), x, z)
    out["coast"] = raster.nearest(np.load(ctx.dep("terrain_base") / "coast_dist.npy"), x, z)
    kind, lo, hi, name = districts(ctx, x, z)
    out["district"] = np.where(kind == "", np.where(out["built"] < 0.07, "rural", "suburb"), kind)
    out |= {"floors_lo": lo, "floors_hi": hi, "area_name": name}

    # nearest dwelling-size mass
    house = np.flatnonzero((area >= 60) & ~f["canopy"][main])
    d = np.full(len(pts), np.inf)
    near = np.full(len(pts), -1)
    little = np.flatnonzero(area < 60)
    (i, j), dist = shapely.STRtree(outline[house]).query_nearest(outline[little], return_distance=True, all_matches=False)
    d[little[i]], near[little[i]] = dist, house[j]
    out |= {"house_near": d, "house_id": near}

    out["family"], out["repeat"] = families(cen, out["length"], out["width"], area)

    # places: each goes to the nearest footprint within 6 m; only its category is read
    pl = geom.load_raw(ctx.raw("places_place"), ["basic_category", "confidence", "operating_status"])
    ok = np.array([(c or 0) >= 0.4 and s != "permanently_closed" for c, s in zip(pl["confidence"], pl["operating_status"])], bool)
    pl = table.take(pl, ok)
    solid = np.flatnonzero(~f["canopy"])
    i, j = shapely.STRtree(f["geom"][solid]).query_nearest(pl["geometry"], max_distance=6.0, all_matches=False)
    cat, j = pl["basic_category"][i], solid[j]
    out["shop_front"] = np.bincount(j[is_in(cat, SHOP_PLACES)], minlength=len(a)) > 0      # per footprint
    for c, names in (("shops", SHOP_PLACES), ("stays", STAY_PLACES)):
        out[c] = np.bincount(m[j[is_in(cat, names)]], minlength=len(pts))
    return out


def families(cen, length, width, area):
    """Masses of the same size standing together (estates). Returns the family of each mass (its
    lowest member) and the number of members."""
    pr = cKDTree(cen).query_pairs(75.0, output_type="ndarray")
    i, j = pr.T
    ok = ((np.abs(length[i] - length[j]) < 0.05 * length[i] + 0.4) & (np.abs(width[i] - width[j]) < 0.05 * width[i] + 0.4)
          & (np.abs(area[i] - area[j]) < 0.08 * area[i]) & (area[i] >= 60))
    g = _components(len(cen), pr[ok])
    lowest = np.full(g.max() + 1, len(cen))
    np.minimum.at(lowest, g, np.arange(len(cen)))
    return lowest[g], np.bincount(g)[g]


# ================================================================ deciding

def infer(ctx, f, key, members):
    """Kind, floors, eave height above ground, roof, palette, style of every mass, and the rule that decided."""
    n = len(key)
    # estates share their dice, everybody else rolls by the mass id
    seed = np.array([rng.hash_string(k) for k in key], dtype=np.int64)
    lead = np.where(f["repeat"] >= 3, f["family"], np.arange(n))
    u = lambda salt: rng.unit(seed[lead], salt)                     # noqa: E731

    kind, rule = np.full(n, "", dtype=object), np.full(n, "", dtype=object)
    for name, k, test in KIND_RULES:
        m = (rule == "") & test(f)
        kind[m], rule[m] = k, name

    dist = f["district"]
    floors = np.ones(n, int)
    r = u(1)
    for k in sorted(set(kind)):
        if k == "canopy":
            continue
        for d in sorted(set(dist[kind == k])):
            m = (kind == k) & (dist == d)
            floors[m] = 1 + pick(FLOORS.get((k, d)) or FLOORS[(k, "*")], r[m])
    floors = storeys(f, kind, floors, r)
    how = np.where(np.isnan(f["mapped_num_floors"]), "table", "map").astype(object)

    roof = pick_by(kind, ROOFS, u(2))
    palette = pick_by(kind, PALETTES, u(3))
    style = pick_by(kind, STYLES, u(4))
    roof = roofs(f, kind, floors, roof, u(5))
    modern = np.isin(kind, ["villa", "house"]) & (style == "modern")
    roof[modern] = "parapet"
    palette[modern] = "white"
    # a flat-roofed villa is a modern one
    m = (kind == "villa") & (roof == "parapet")
    style[m], palette[m] = "modern", "white"
    palette[(kind == "commercial") & (style == "glass")] = "glass"
    style[(palette == "azulejo") & (kind == "townhouse")] = "azulejo"
    m = (kind == "apartments") & (floors <= 4) & (dist == "old")
    style[m] = "traditional"
    glass = f["cls"] == "greenhouse"
    palette[glass] = "glass"
    # an outhouse takes the colour of its house
    m = (kind == "annex") & (f["house_near"] < 25) & ~glass
    palette[m] = palette[f["house_id"][m]]
    m &= np.isin(palette, ["glass", "metal", "azulejo"])
    palette[m] = "white"

    height = np.zeros(n)
    for k in sorted(set(kind)):
        e, m = classes.entry("buildingKind", k), kind == k
        height[m] = e["groundH"] + (floors[m] - 1) * e["floorH"]
    canopy = kind == "canopy"
    floors[canopy] = 0
    height[canopy] = np.select([f["area"] >= 90, f["area"] >= 25], [4.8, 2.9], 2.5)[canopy]
    m = (kind == "church") & (f["area"] < 160)
    height[m] = 5.0
    # storeys differ a little from house to house
    height = np.where(canopy | (kind == "annex"), height, height * (0.97 + 0.08 * u(6)))
    m = ~np.isnan(f["mapped_height"]) & (f["mapped_height"] >= 2.5) & (f["mapped_height"] >= 0.6 * height)
    height[m] = f["mapped_height"][m]
    out = {"kind": kind, "floors": floors, "height": height, "roof": roof, "palette": palette, "style": style,
           "rule": rule, "floors_from": how}
    how[f["curated"] >= 0] = "curated"
    entries = curated(ctx)["masses"]
    for i in np.flatnonzero(f["curated"] >= 0):
        e = entries[f["curated"][i]]
        k = classes.entry("buildingKind", e["kind"])
        out["kind"][i], out["rule"][i], out["floors"][i] = e["kind"], "curated", e["floors"]
        out["height"][i] = e.get("height") or k["groundH"] + (e["floors"] - 1) * k["floorH"]
        for c, options in (("roof", ROOFS), ("palette", PALETTES), ("style", STYLES)):
            out[c][i] = e.get(c) or max(options[e["kind"]], key=options[e["kind"]].get)
    return out


def storeys(f, kind, floors, r):
    """Limits by size, the range of the block districts, neighbours with mapped storeys, the map itself."""
    flats = kind == "apartments"
    m = flats & (f["district"] == "apartments")
    span = f["floors_hi"] - f["floors_lo"] + 1
    floors[m] = (f["floors_lo"] + np.minimum((r ** 1.15 * span).astype(int), span - 1))[m]
    # small or thin buildings stay low, wide sheds have one storey
    m = (kind == "townhouse") & (f["unit"] < 40)
    floors[m] = np.minimum(floors, 2)[m]
    small = np.isin(kind, ["house", "terrace"])
    floors[small & (f["unit"] < 38)] = 1
    floors[small & (f["unit"] < 60)] = np.minimum(floors, 2)[small & (f["unit"] < 60)]
    floors[flats & (f["unit"] < 200)] = np.minimum(floors, 5)[flats & (f["unit"] < 200)]
    m = (kind == "commercial") & (f["area"] > 1500)
    floors[m] = np.minimum(floors, 2)[m]
    m = (kind == "commercial") & (f["area"] < 200)
    floors[m] = np.minimum(floors, 2)[m]
    m = np.isin(kind, ["industrial", "farm"]) & ((f["area"] > 2500) | (f["unit"] < 150) | is_in(f["cls"], {"hangar", "storage_tank"}))
    floors[m] = 1
    m = (kind == "civic") & (f["area"] < 250)
    floors[m] = np.minimum(floors, 2)[m]
    m = (kind == "civic") & (f["area"] > 900)
    floors[m] = np.maximum(floors, 2)[m]
    # an unmapped block of flats near a mapped one of similar size copies it
    known = np.flatnonzero(~np.isnan(f["mapped_num_floors"]) & flats)
    todo = np.flatnonzero(np.isnan(f["mapped_num_floors"]) & flats)
    xy = np.column_stack([f["x"], f["z"]])
    d, j = cKDTree(xy[known]).query(xy[todo], k=min(6, len(known)), distance_upper_bound=110.0)
    done = np.zeros(len(todo), bool)
    for c in range(d.shape[1]):
        ok = np.isfinite(d[:, c]) & ~done
        t, s = todo[ok], known[j[ok, c]]
        q = f["unit"][t] / f["unit"][s]
        fit = (q > 0.75) & (q < 1.35) & (f["mapped_num_floors"][s] <= 9)
        floors[t[fit]] = f["mapped_num_floors"][s[fit]].astype(int)
        done[np.flatnonzero(ok)[fit]] = True
    m = ~np.isnan(f["mapped_num_floors"]) & (f["mapped_num_floors"] >= 1) & ~np.isin(kind, ["canopy", "annex", "church"])
    floors[m] = f["mapped_num_floors"][m].astype(int)
    return floors


def roofs(f, kind, floors, roof, r):
    """Corrections of the drawn roof type by size and height."""
    flats = kind == "apartments"
    chance = np.select([floors <= 3, floors == 4, floors == 5], [0.6, 0.45, 0.2], 0.0) + 0.2 * (f["district"] == "old")
    roof[flats] = np.where(r < 0.85, "parapet", "flat")[flats]
    roof[flats & (r < chance) & (floors <= 5)] = "hip"             # the lower blocks often have tiled roofs
    # a pitched roof over a deep plan would be higher than the house
    deep = np.isin(roof, ["hip", "gable"]) & (f["pitch"] > np.where(kind == "villa", 28, 22)) & ~np.isin(kind, ["church", "station"])
    roof[deep] = "parapet"
    shed = np.isin(kind, ["industrial", "farm"])
    roof[shed & (f["pitch"] >= 24) & (f["pitch"] < 70) & (r < 0.12)] = "sawtooth"
    roof[shed & (roof == "shed") & (f["pitch"] > 20)] = "parapet"
    # a compact square house gets a pyramid instead of a short ridge
    square = (roof == "hip") & (f["length"] < 1.12 * f["width"]) & (f["count"] == 1) & (f["area"] > 0.9 * f["length"] * f["width"])
    roof[square] = "pyramid"
    m = f["mapped_roof"] != ""
    roof[m] = f["mapped_roof"][m]
    return roof


# ================================================================ the stage

def match_curated(ctx, f):
    """Row of every curated mass entry among the footprints; fails on an entry that fits none."""
    entries = curated(ctx)["masses"]
    tree = shapely.STRtree(f["geom"])
    row, bad = np.zeros(len(entries), int), []
    for k, e in enumerate(entries):
        q = tree.query(shapely.Point(e["x"], e["z"]), predicate="dwithin", distance=1.0)
        q = q[np.argsort(-f["area"][q], kind="stable")]
        if not len(q) or not 0.5 < f["area"][q[0]] / e["area"] < 1.5:
            bad.append((e["x"], e["z"], e["what"], f["area"][q].round().tolist()))
        else:
            row[k] = q[0]
    check(not bad, f"overrides/buildings.json: entries without a matching footprint: {bad}")
    check(len(set(row)) == len(row), "overrides/buildings.json: two entries for one footprint")
    return row


def run(ctx):
    stats = {}
    with ctx.timer("footprints: clean, cut, weld"):
        f = footprints(ctx, stats, curated(ctx)["drop"])
    row = match_curated(ctx, f)
    f["alone"] = np.zeros(len(f["id"]), bool)
    f["alone"][[r for r, e in zip(row, curated(ctx)["masses"]) if e.get("own")]] = True
    m, members, key, party = mass_ids(ctx, f)
    with ctx.timer("measure"):
        q = measure(ctx, f, m, members)
    q["canopy"] = f["canopy"][q["main"]]
    q["curated"] = np.full(len(key), -1)
    twice = [curated(ctx)["masses"][k]["what"] for k in range(len(row)) if (m[row] == m[row[k]]).sum() > 1]
    check(not twice, f"overrides/buildings.json: several entries for one mass: {twice}")
    q["curated"][m[row]] = np.arange(len(row))
    shapes = {"gabled": "gable", "flat": "flat", "hipped": "hip"}
    q["mapped_roof"] = np.array([shapes.get(v, "") for v in f["roof_shape"][q["main"]]], dtype=object)
    with ctx.timer("infer"):
        r = infer(ctx, q, key, members)

    # what a single footprint adds: annexes, shop fronts, a little variety of the eave in rows
    n = len(m)
    main = np.zeros(n, bool)
    main[q["main"]] = True
    dwelling = np.isin(r["kind"], ["house", "villa", "terrace"])
    lean_to = (f["area"] < 24) & (f["area"] < 0.22 * q["unit"][m]) & dwelling[m] & (rng.unit([rng.hash_string(i) for i in f["id"]], 11) < 0.6)
    annex = ~main & ~f["canopy"] & ((f["area"] < ANNEX) | lean_to | (is_in(f["class"], {"garage", "garages", "shed"}) & (f["area"] < 60)))
    shop = q["shop_front"] & ~annex & np.isin(r["kind"], ["house", "terrace", "townhouse", "apartments", "commercial", "hotel", "civic", "kiosk", "villa"])[m]
    blank = (r["style"] == "blank")[m] & ~annex
    flags = np.array([" ".join(w for w, on in (("shop", s), ("annex", x), ("blank", b)) if on) for s, x, b in zip(shop, annex, blank)], dtype=object)
    row_house = np.isin(r["kind"], ["terrace", "townhouse"])[m] & (q["count"][m] >= 3) & (f["area"] >= 35)
    lift = np.where(row_house, np.round(rng.unit([rng.hash_string(i) for i in f["id"]], 12) * 4) * 0.25 - 0.5, 0.0)
    a_h = classes.entry("buildingKind", "annex")["groundH"]
    fp = {"key": f["id"], "mass": m, "geom": f["geom"], "area": f["area"],
          "kind": r["kind"][m], "floors": np.where(annex, 1, r["floors"][m]),
          "height": np.where(annex, a_h, r["height"][m]), "lift": lift,
          "roof": np.where(annex, "flat", r["roof"][m]), "palette": r["palette"][m],
          "style": np.where(annex, "blank", r["style"][m]), "flags": flags, "party": party}
    table.save(ctx.out / "footprints.parquet", fp)
    table.save(ctx.out / "masses.parquet", {
        "key": key, "geom": q["outline"], **{c: q[c] for c in ("x", "z", "area", "count", "unit", "units", "length", "width", "pitch")},
        **{c: r[c] for c in ("kind", "floors", "height", "roof", "palette", "style", "rule", "floors_from")},
        "district": q["district"], "area_name": q["area_name"], "built": q["built"], "repeat": q["repeat"],
        "curated": q["curated"]})
    verify(ctx, fp, r, stats)
    report(q, r, fp, stats)
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1) + "\n", encoding="utf-8")
    ctx.log(f"{n} footprints in {len(key)} masses; {stats['cut_by_streets']} cut and {stats['dropped_in_streets']} dropped at streets")


def verify(ctx, fp, r, stats):
    """The invariants other stages rely on."""
    g, canopy = fp["geom"], fp["kind"] == "canopy"
    bad = np.flatnonzero(~shapely.is_valid(g) | (shapely.get_type_id(g) != 3))
    check(not len(bad), f"invalid footprints: {fp['key'][bad][:5].tolist()}")
    check(len(set(fp["key"])) == len(g), "footprint keys are not unique")
    # carriageway cores
    edges = table.load(ctx.dep("roads") / "edges.parquet", ["geom"])
    core = shapely.buffer(edges["geom"], CORE, quad_segs=4)
    solid = np.flatnonzero(~canopy)
    e, i = shapely.STRtree(g[solid]).query(core, predicate="intersects")
    hit = shapely.area(shapely.intersection(core[e], g[solid[i]])) > 1e-6
    check(not hit.any(), f"footprints inside a carriageway core: {fp['key'][solid[i[hit]]][:5].tolist()}")
    # party walls, measured on the geometry and not on vertex ids
    xy, ring, owner = flatten(g)
    b = xy[_next(ring)]
    flag = np.concatenate(list(fp["party"]))
    check(len(flag) == len(xy), "party flags do not match the vertices")
    own = owner[ring]
    k = np.arange(len(xy))
    line = shapely.linestrings(np.stack([xy[k], b[k]], axis=1))
    p, i = shapely.STRtree(g).query(line, predicate="dwithin", distance=0.02)
    ok = (fp["mass"][i] == fp["mass"][own[k[p]]]) & (i != own[k[p]])
    p, i = p[ok], i[ok]
    share = shapely.length(shapely.intersection(line[p], shapely.buffer(g[i], 0.02)))
    best = np.zeros(len(k))
    np.maximum.at(best, p, share)
    part = best / shapely.length(line)
    wrong = flag[k] & (part < 0.99)
    half = ~flag[k] & (best > 0.3) & (shapely.length(line) > 0.3)
    stats |= {"walls": len(xy), "party_walls": int(flag.sum()), "party_without_neighbour": int(wrong.sum()),
              "free_but_touching": int(half.sum())}
    if half.any():
        ctx.log(f"{half.sum()} free walls touch a neighbour for up to {best[half].max():.1f} m")
    check(not wrong.any(), f"party walls without a neighbour: {fp['key'][own[k[wrong]]][:5].tolist()}")
    check(half.sum() < 0.0005 * len(k), f"{half.sum()} free walls touch a neighbour, e.g. {fp['key'][own[k[half]]][:5].tolist()}")


def report(q, r, fp, stats):
    """Distributions, for the eye and for the documentation."""
    def hist(v):
        u, c = np.unique(np.asarray(v).astype(str), return_counts=True)
        return {a: int(b) for a, b in sorted(zip(u, c), key=lambda t: (len(t[0]) if t[0].isdigit() else 0, t[0]))}
    stats |= {"footprints": len(fp["key"]), "masses": len(r["kind"]), "vertices": int(sum(map(len, fp["party"]))),
              "kind": hist(r["kind"]), "roof": hist(r["roof"]), "palette": hist(r["palette"]), "style": hist(r["style"]),
              "floors": hist(r["floors"]), "rule": hist(r["rule"]), "floors_from": hist(r["floors_from"]),
              "flags": {w: int(sum(w in x.split() for x in fp["flags"])) for w in ("shop", "annex", "blank")},
              "by_district": {}}
    for d in sorted(set(q["district"])):
        m = q["district"] == d
        big = m & (q["area"] >= 60)
        stats["by_district"][d] = {"masses": int(m.sum()), "kind": hist(r["kind"][m]), "floors_of_60m2_and_more": hist(r["floors"][big]),
                                   "roof_of_60m2_and_more": hist(r["roof"][big])}

"""Individually placed trees: mapped, street, square, park, garden, cemetery, golf. Outputs: trees.md."""
import json

import numpy as np
import scipy.ndimage as ndi
import shapely

from common import classes, geom, records, rng, table, world
from common.stage import check
from stages import _furniture as fu

NAME = "trees"
DEPS = ["fetch", "terrain_base", "roads", "streets", "grade", "buildings", "parking", "props", "barriers"]
OPTIONAL = ["graph_roads", "graph_paths", "places"]
OVERRIDES = []

SPEC = {c["name"]: c for c in classes.table()["treeSpecies"]}
WALK_GAP = 0.6
KERB_TREE = 0.38               # m from the kerb to the trunk axis on a pavement of 2 m

# species weights by landscape. sea = within 150 m of the water, town, west = the pine country towards Guincho
# and Quinta da Marinha, suburb, hills = the northern slopes
STREET = {
    "sea": {"fanPalm": 6, "tamarisk": 3, "olive": 1},
    "town": {"jacaranda": 4, "plane": 4, "olive": 1, "citrus": 1, "fanPalm": 1},
    "west": {"umbrellaPine": 4, "olive": 2, "jacaranda": 2, "plane": 1},
    "suburb": {"jacaranda": 4, "plane": 3, "olive": 2, "citrus": 1},
    "hills": {"plane": 3, "oak": 2, "olive": 1},
}
GARDEN = {
    "sea": {"fanPalm": 4, "tamarisk": 3, "olive": 2, "datePalm": 2, "citrus": 1, "umbrellaPine": 1},
    "town": {"citrus": 3, "olive": 2, "datePalm": 2, "fanPalm": 1.5, "jacaranda": 2, "cypress": 1.5, "umbrellaPine": 1,
             "araucaria": 0.12},
    "west": {"umbrellaPine": 5, "maritimePine": 1.5, "olive": 2.5, "datePalm": 1, "fanPalm": 1, "cypress": 1.5, "citrus": 1.5,
             "araucaria": 0.06},
    "suburb": {"citrus": 4, "olive": 3, "cypress": 1.5, "umbrellaPine": 1.5, "datePalm": 1, "fanPalm": 1, "jacaranda": 1.5,
               "oak": 0.7, "araucaria": 0.05},
    "hills": {"oak": 2.5, "maritimePine": 3, "eucalyptus": 1.5, "olive": 2, "citrus": 2, "cypress": 1, "umbrellaPine": 1},
}
PARK = {
    "sea": {"tamarisk": 3, "fanPalm": 3, "olive": 2, "umbrellaPine": 2, "datePalm": 1},
    "town": {"plane": 3, "jacaranda": 2, "umbrellaPine": 2, "oak": 2, "datePalm": 1.5, "fanPalm": 1, "cypress": 1, "olive": 1,
             "araucaria": 0.25},
    "west": {"umbrellaPine": 6, "maritimePine": 3, "olive": 1, "oak": 1},
    "suburb": {"umbrellaPine": 3, "plane": 2, "olive": 2, "oak": 2, "jacaranda": 1.5, "cypress": 0.7, "eucalyptus": 0.4},
    "hills": {"maritimePine": 3, "eucalyptus": 2.5, "oak": 3, "plane": 1, "umbrellaPine": 1},
}
# land use that is planted by scattering: metres between trees, share of the places used, species table
SCATTER = {
    "park": (10.0, 0.62, PARK), "garden": (9.0, 0.5, GARDEN), "village_green": (12.0, 0.5, PARK), "dog_park": (13.0, 0.5, PARK),
    "grass": (12.0, 0.36, PARK), "school": (14.0, 0.3, PARK), "college": (14.0, 0.3, PARK), "hospital": (14.0, 0.3, PARK),
    "golf_course": (22.0, 0.4, {k: {"umbrellaPine": 7, "maritimePine": 2, "olive": 1} for k in PARK}),
    "cemetery": (9.0, 0.5, {k: {"cypress": 9, "olive": 1} for k in PARK}),
    "orchard": (7.0, 0.95, {k: {"citrus": 3, "olive": 2} for k in PARK}),
    "farmyard": (14.0, 0.3, {k: {"olive": 3, "citrus": 2, "oak": 1} for k in PARK}),
}
# (street trees on this share of the streets) by district type; main streets take the higher one
STREETS = {"old": 0.08, "apartments": 0.5, "village": 0.15, "suburb": 0.25, "villa": 0.35, "rural": 0.05}
MAIN = ("primary", "secondary", "tertiary")
SPACING = {"plane": 11.0, "jacaranda": 9.5, "umbrellaPine": 14.0, "fanPalm": 9.0, "olive": 8.0, "citrus": 6.5, "tamarisk": 8.0,
           "cypress": 7.0, "oak": 11.0}
SIZE = {"street": (0.6, 0.82), "garden": (0.6, 1.05), "park": (0.75, 1.2), "median": (0.55, 0.8), "mapped": (0.7, 1.1)}
# mean number of trees around a house, by kind
PER_HOUSE = {"villa": 3.0, "house": 1.3, "farm": 2.0}
CASINO_GARDEN = (1911.0, -565.0)      # the formal garden of Estoril: rows of palms round open lawns

SPECIES_TAG = (("eucalyptus", "eucalyptus"), ("cupressus", "cypress"), ("cedrus", "maritimePine"), ("araucaria", "araucaria"),
               ("ficus", "oak"), ("platanus", "plane"), ("tilia", "plane"), ("fraxinus", "plane"), ("celtis", "plane"),
               ("jacaranda", "jacaranda"), ("tipuana", "jacaranda"), ("ceiba", "jacaranda"), ("citrus", "citrus"),
               ("olea", "olive"), ("phoenix", "datePalm"), ("washingtonia", "fanPalm"), ("pinus pinea", "umbrellaPine"),
               ("pinus", "maritimePine"), ("casuarina", "maritimePine"), ("tamarix", "tamarisk"), ("quercus", "oak"),
               ("pittosporum", "olive"), ("salix", "plane"))


class Planter:
    def __init__(self, ctx, net):
        self.net = net
        drive, pave = fu.carriageway(ctx)
        self.drive, self.pave = fu.Field(drive), fu.Field(pave)
        b = fu.footprints(ctx)
        self.solid, self.roofs = fu.Field(b["geom"][b["solid"]]), fu.Field(b["geom"])
        lines, self.kind, self.final = fu.walks(ctx, net)
        self.walk, self.cross = fu.Field(lines), fu.Field(lines[self.kind == "crossing"])
        self.water, self.sea = fu.Field(fu.water(ctx)), fu.Field(fu.sea_area(ctx))
        self.slots = fu.Field(table.load(ctx.dep("parking") / "slots.parquet")["geom"], cut=False)
        fr = table.load(ctx.dep("parking") / "frontages.parquet")
        g = np.flatnonzero(np.isfinite(fr["gap0"]))
        self.doors = fu.Field(shapely.line_interpolate_point(fr["geom"][g], (fr["gap0"][g] + fr["gap1"][g]) / 2), cut=False)
        pr = table.load(ctx.dep("props") / "footprints.parquet")
        ty = pr["type"].astype(str)
        self.props = fu.Field(pr["geom"], cut=False)
        self.lamps = fu.Field(pr["geom"][np.isin(ty, ("lamp", "lampDouble", "powerPole"))], cut=False)
        self.heads = fu.Field(pr["geom"][np.char.startswith(ty, "sign")], cut=False)
        self.bars = fu.Field(records.read(ctx.dep("barriers"), "barriers")["geom"])
        self.rail = fu.Field(table.load(ctx.dep("roads") / "rail.parquet")["geom"])
        deck, dt = fu.deck_areas(ctx)
        self.decks = fu.Field(deck)
        self.keep = fu.Field(fu.anchors(ctx))
        lu = geom.load_raw(ctx.raw("base_land_use"), ("class",), 0,
                           classes=["pitch", "track", "bunker", "fairway", "green", "tee", "construction", "greenhouse_horticulture",
                                    "playground", "lateral_water_hazard"])
        air = geom.load_raw(ctx.raw("base_infrastructure"), ("class",), 0, classes=["runway", "taxiway", "apron", "helipad"])
        strip = np.where(air["class"] == "runway", 30.0, 14.0)
        self.open = fu.Field(np.concatenate([lu["geometry"][shapely.get_dimensions(lu["geometry"]) == 2],
                                             shapely.buffer(air["geometry"], strip)]))
        ld = geom.load_raw(ctx.raw("base_land"), ("class",), 0, classes=["sand", "beach", "bare_rock", "scree", "shingle", "islet"])
        self.bare = fu.Field(ld["geometry"][shapely.get_dimensions(ld["geometry"]) == 2])
        self.xz, self.sp, self.sc, self.src = [], [], [], []
        # landscape
        sea = np.load(ctx.dep("terrain_base") / "sea.npy")
        self.sea_dist = ndi.distance_transform_edt(~sea) * world.STEP
        m = table.load(ctx.dep("buildings") / "masses.parquet")
        self.masses = m
        big = np.flatnonzero(np.asarray(m["area"]) >= 30)
        self.town_tree = shapely.STRtree(shapely.points(np.column_stack([m["x"], m["z"]])[big]))
        self.town_type = m["district"].astype(str)[big]

    def district(self, xz):
        (_, j), d = self.town_tree.query_nearest(fu.pts(xz), return_distance=True, all_matches=False)
        return np.where(d < 250, self.town_type[j], "rural")

    def coast(self, xz):
        i = np.clip(np.round((xz[:, 0] - world.X_MIN) / world.STEP).astype(int), 0, world.GRID_W - 1)
        j = np.clip(np.round((xz[:, 1] - world.Z_MIN) / world.STEP).astype(int), 0, world.GRID_H - 1)
        return self.sea_dist[j, i]

    def land(self, xz):
        """Landscape name per position."""
        xz = np.asarray(xz, float).reshape(-1, 2)
        if not len(xz):
            return np.empty(0, "<U6")
        x, z = xz.T
        d = self.district(xz)
        out = np.full(len(xz), "suburb", "<U6")
        out[np.isin(d, ("old", "apartments"))] = "town"
        out[(x < -1700) & (z > -4400)] = "west"
        out[(z < -4700) & (x < 1500)] = "hills"
        out[self.coast(xz) < 150] = "sea"
        return out

    def pick(self, xz, tab, salt=1):
        """Species drawn from the table of the landscape."""
        land, u = self.land(xz), fu.dice(xz, 100 + salt)
        out = np.full(len(xz), "", "<U16")
        for k in tab:
            i = np.flatnonzero(land == k)
            names = list(tab[k])
            w = np.cumsum([tab[k][n] for n in names])
            out[i] = np.array(names)[np.searchsorted(w / w[-1], u[i], side="right").clip(0, len(names) - 1)]
        return out

    def size(self, xz, place, salt=2):
        lo, hi = SIZE[place]
        return lo + (hi - lo) * fu.dice(xz, 200 + salt)

    def free(self, xz, sp, sc, road=0.9, wall=0.3, walk=0.45, bars=0.45):
        """Allowed positions; wall = share of the crown radius that must clear solid buildings."""
        xz = np.asarray(xz, float).reshape(-1, 2)
        p = fu.pts(xz)
        r = np.array([SPEC[s]["trunkR"] for s in sp]) * sc
        cr = np.array([SPEC[s]["crownR"] for s in sp]) * sc
        out = shapely.intersects(p, world.rect(-2)) if len(p) else np.zeros(0, bool)
        for f, gap in ((self.drive, r + road), (self.solid, np.maximum(r + 0.6, wall * cr)), (self.roofs, r + 0.4),
                       (self.walk, np.maximum(r + walk, WALK_GAP)), (self.water, r + 0.6), (self.sea, 2.0 + r), (self.slots, r + 0.35),
                       (self.doors, 2.4), (self.props, r + 0.9), (self.lamps, r + 1.8), (self.bars, r + bars), (self.rail, 4.5),
                       (self.decks, 1.5 + 0.3 * cr), (self.keep, r), (self.open, r + 0.8), (self.bare, r), (self.pave, r + 0.05)):
            if f is self.pave and road < 0.5:
                continue
            i = np.flatnonzero(out)
            out[i] = ~f.near(p[i], np.broadcast_to(gap, len(p))[i])
        return out

    def plant(self, xz, sp, sc, src, apart=None, **test):
        """Keeps what is allowed and not too close to a tree planted before."""
        xz, sp, sc = np.asarray(xz, float).reshape(-1, 2), np.asarray(sp), np.asarray(sc, float)
        if not len(xz):
            return 0
        k = np.flatnonzero(self.free(xz, sp, sc, **test))
        cr = np.array([SPEC[s]["crownR"] for s in sp[k]]) * sc[k]
        gap = 0.85 * cr + 0.6 if apart is None else np.full(len(k), float(apart))
        if self.xz and len(k):
            ok = ~fu.Field(fu.pts(np.concatenate(self.xz)), cut=False).near(fu.pts(xz[k]), gap)
            k, gap = k[ok], gap[ok]
        if len(k):
            k = k[fu.keep_apart(shapely.buffer(fu.pts(xz[k]), gap / 2, quad_segs=2))]
        self.xz.append(xz[k]), self.sp.append(sp[k]), self.sc.append(sc[k]), self.src.append(np.full(len(k), src))
        return len(k)


def tagged_species(tag):
    text = " ".join(str(v).lower() for k, v in tag.items() if k.split(":")[0] in ("species", "genus", "taxon", "note"))
    return next((s for word, s in SPECIES_TAG if word in text), None)


def mapped(ctx, pl, stats):
    t = fu.raw(ctx, "base_land", ["tree"])
    xz = shapely.get_coordinates(t["geometry"])
    sp = pl.pick(xz, PARK)
    leaf = [g.get("leaf_type") for g in t["tag"]]
    ever = [g.get("leaf_cycle") for g in t["tag"]]
    land = pl.land(xz)
    palms = ("fanPalm", "datePalm")
    for i, g in enumerate(t["tag"]):
        s = tagged_species(g)
        if s:
            sp[i] = s
        elif leaf[i] == "needleleaved" and sp[i] not in ("umbrellaPine", "maritimePine", "cypress", "araucaria"):
            sp[i] = "umbrellaPine"
        elif leaf[i] == "broadleaved" and sp[i] in ("umbrellaPine", "maritimePine", "cypress", "araucaria") + palms:
            sp[i] = "olive" if ever[i] == "evergreen" or land[i] == "sea" else "plane"
    sc = pl.size(xz, "mapped")
    # beside the mapped position when that is taken, up to 2.4 m away; smaller beside a wall
    done = np.zeros(len(xz), bool)
    ring = [(0, 0)] + [(r * np.sin(a), r * np.cos(a)) for r in (0.4, 0.8, 1.2, 1.8, 2.4) for a in np.arange(8) * np.pi / 4]
    n = 0
    for shrink, road in ((1.0, 0.5), (0.7, 0.2)):
        for dx, dz in ring:
            i = np.flatnonzero(~done)
            k = i[pl.free(xz[i] + (dx, dz), sp[i], sc[i] * shrink, road=road, wall=0.15)]
            n += pl.plant(xz[k] + (dx, dz), sp[k], sc[k] * shrink, "mapped", apart=1.5, road=road, wall=0.15)
            done[k] = True
    stats["mapped trees"] = f"{n} of {len(xz)}"
    t = fu.raw(ctx, "base_land", ["tree_row"])
    P, S = [], []
    for g, tag in zip(t["geometry"], t["tag"]):
        c = shapely.get_coordinates(g)
        cum = geom.cumlen(c)
        mid = geom.point_at(c, np.array([cum[-1] / 2]), cum)
        s = tagged_species(tag) or pl.pick(mid, STREET)[0]
        k = max(1, int(cum[-1] / SPACING.get(s, 9.0)))
        P.append(geom.point_at(c, np.linspace(0, cum[-1], k + 1), cum))
        S += [s] * (k + 1)
    P = np.vstack(P)
    stats["trees in mapped rows"] = f"{pl.plant(P, np.array(S), pl.size(P, 'street') + 0.1, 'row', apart=3.0, road=0.2, wall=0.15)} of {len(P)}"


def streets(ctx, pl, stats):
    """One species per street, on the kerb side of full-width pavements."""
    net = pl.net
    use = np.zeros(net.n, bool)
    wide = np.asarray(net.sides["width"], float) >= 1.95
    use[np.unique(np.asarray(net.sides["edge"])[wide])] = True
    use &= net.is_class(fu.URBAN) & ~net.raised & ~net.flag("roundabout")
    E, S, D, Q, SP = [], [], [], [], []
    km = 0.0
    for chain in fu.strokes(net, np.flatnonzero(use)):
        e0 = max(chain, key=lambda c: net.length[c[0]])[0]
        name = net.e["name"][e0]
        mid, _ = net.frame(np.array([e0]), np.array([net.length[e0] / 2]))
        dist, land = pl.district(mid)[0], pl.land(mid)[0]
        # a named street has one answer everywhere in a landscape
        h = fu.text_dice([f"{name or net.key[e0]}/{land}"], 81)[0]
        share = STREETS[dist] + (0.25 if net.cls[e0] in MAIN and dist != "rural" else 0)
        if name and "Marginal" in name:
            share, land = 0.8, "sea"
        if h >= share or sum(net.length[e] for e, _ in chain) < 40:
            continue
        w = STREET[land]
        u = fu.text_dice([f"{name or net.key[e0]}/{land}"], 82)[0] * sum(w.values())
        for sp, v in w.items():
            u -= v
            if u < 0:
                break
        step = SPACING[sp]
        sides = (1, -1) if fu.text_dice([name or net.key[e0]], 83)[0] < 0.5 or net.cls[e0] in MAIN else (1,)
        for side in sides:
            at, nxt = 0.0, step / 2 if side == 1 else step
            for e, fwd in chain:
                L = net.length[e]
                while nxt < at + L:
                    s = nxt - at if fwd else L - (nxt - at)
                    for v in (0, 1.2, -1.2, 2.4, -2.4):
                        E.append(e), S.append(s + v), D.append(side if fwd else -side), SP.append(sp), Q.append(len(Q) if v == 0 else Q[-1])
                    nxt += step
                at += L
        km += sum(net.length[e] for e, _ in chain) / 1000
    E, S, D, Q, SP = map(np.array, (E, S, D, Q, SP))
    w = np.array([net.pavement(e, d, s) for e, d, s in zip(E, D, S)])
    clear = (S > np.where(net.clear0[E] > 0, net.clear0[E] + 5, 1)) & (S < net.length[E] - np.where(net.clear1[E] > 0, net.clear1[E] + 5, 1))
    k = np.flatnonzero((w >= 1.95) & clear)
    xz, _ = net.at(E[k], S[k], D[k] * (net.half[E[k]] + KERB_TREE))
    sp, sc = SP[k], pl.size(xz, "street")
    sc = np.minimum(sc, 0.25 / np.maximum([SPEC[s]["trunkR"] for s in sp], 0.05))
    ok = pl.free(xz, sp, sc, road=0.1 - 0.001, wall=0.4, walk=0.3)
    ok &= ~pl.cross.near(fu.pts(xz), 4.5) & ~pl.heads.near(fu.pts(xz), 3.5)
    k, xz, sp, sc = k[ok], xz[ok], sp[ok], sc[ok]
    _, first = np.unique(Q[k], return_index=True)
    n = pl.plant(xz[first], sp[first], sc[first], "street", apart=4.5, road=0.099, wall=0.4, walk=0.3)
    stats["street trees"] = {"planted": n, "streets km": round(km, 1)}


def islands(ctx, pl, stats):
    t = table.load(ctx.dep("streets") / "islands.parquet")
    fast = fu.Field(pl.net.geom[pl.net.is_class(("motorway", "motorwayLink"))]).near(t["geom"], 7.0)
    P, S, C = [], [], []
    for i in range(len(t["kind"])):
        g = t["geom"][i]
        if t["kind"][i] == "roundabout":
            c = np.array([g.centroid.x, g.centroid.y])
            r = float(np.sqrt(g.area / np.pi))
            land = pl.land(c[None])[0]
            u = fu.dice(c[None], 91)[0]
            if r < 2.2:
                continue
            solo = {"sea": "datePalm", "town": "datePalm" if u < 0.6 else "olive", "west": "umbrellaPine" if u < 0.5 else "olive",
                    "suburb": "olive" if u < 0.6 else "datePalm", "hills": "oak" if u < 0.5 else "olive"}[land]
            if r < 6:
                P.append(c), S.append(solo), C.append(0.75)
                continue
            if u < 0.75:
                P.append(c), S.append(solo), C.append(1.0)
            around = "olive" if solo != "olive" else "cypress"
            n = int(np.clip(2 * np.pi * r * 0.6 / 6.5, 4, 14))
            for a in np.arange(n) * 2 * np.pi / n:
                P.append(c + 0.6 * r * np.array([np.sin(a), np.cos(a)])), S.append(around), C.append(0.7)
        else:
            if 2 * t["area"][i] / g.length < 1.9 or t["area"][i] < 40 or fast[i]:
                continue
            box = shapely.get_coordinates(shapely.oriented_envelope(g))[:4]
            m = (box + np.roll(box, -1, axis=0)) / 2
            k = 0 if np.hypot(*(m[2] - m[0])) > np.hypot(*(m[3] - m[1])) else 1
            a, b = m[k], m[k + 2]
            L = np.hypot(*(b - a))
            d = (b - a) / L
            nrm = np.array([-d[1], d[0]])
            c = np.array([g.centroid.x, g.centroid.y])
            land, u = pl.land(c[None])[0], fu.dice(c[None], 92)[0]
            sp = {"sea": "fanPalm" if u < 0.7 else "tamarisk", "town": "fanPalm" if u < 0.4 else "jacaranda",
                  "west": "umbrellaPine" if u < 0.6 else "olive", "suburb": "olive" if u < 0.6 else "jacaranda",
                  "hills": "olive" if u < 0.5 else "plane"}[land]
            if u > 0.93:
                continue
            for s in np.arange(SPACING[sp] * 0.6, L, SPACING[sp] * 1.1):
                q = a + d * s
                cut = shapely.intersection(shapely.LineString([q - nrm * 60, q + nrm * 60]), g)
                for piece in shapely.get_parts(cut):
                    if piece.length > 2.4:
                        x = np.array([piece.centroid.x, piece.centroid.y])
                        P.append(x), S.append(sp), C.append(0.7)
    P, S, C = np.array(P), np.array(S), np.array(C)
    stats["trees on islands and medians"] = pl.plant(P, S, C * (0.9 + 0.2 * fu.dice(P, 93)), "island", apart=4.0, road=0.75, wall=0.2)


def scatter(ctx, pl, stats):
    """Parks, gardens, greens, cemeteries, golf: a jittered grid inside the polygons."""
    lu = geom.load_raw(ctx.raw("base_land_use"), ("class",), 0, classes=list(SCATTER))
    wood = geom.load_raw(ctx.raw("base_land"), ("class",), 0, classes=["wood", "forest"])
    F_wood = fu.Field(wood["geometry"][shapely.get_dimensions(wood["geometry"]) == 2])
    poly = shapely.get_dimensions(lu["geometry"]) == 2
    cls, g = lu["class"].astype(str), lu["geometry"]
    formal = shapely.contains_xy(g, *CASINO_GARDEN) & (cls == "park")
    count = {}
    # rows of palms round the lawns of the formal garden
    P = []
    for q in g[formal]:
        for inset, step in ((5.0, 9.0), (13.0, 9.0)):
            for part in shapely.get_parts(shapely.buffer(shapely.simplify(q, 2.0), -inset)):
                if part.is_empty:
                    continue
                r = part.exterior
                P += [shapely.get_coordinates(r.interpolate(s))[0] for s in np.arange(0, r.length, step)]
    if P:
        P = np.array(P)
        sp = np.where(fu.dice(P, 94) < 0.6, "datePalm", "fanPalm")
        count["formal garden"] = pl.plant(P, sp, pl.size(P, "park"), "park", apart=5.0)
    formal_F = fu.Field(g[formal])
    for salt, (name, (step, share, tab)) in enumerate(SCATTER.items()):
        sel = poly & (cls == name)
        if not sel.any():
            continue
        f = fu.Field(g[sel])
        x, z = np.meshgrid(np.arange(world.X_MIN + step / 2, world.X_MAX, step), np.arange(world.Z_MIN + step / 2, world.Z_MAX, step))
        q = np.column_stack([x.ravel(), z.ravel()])
        q = q[f.near(shapely.points(q), step)]
        amount = 0.12 if name == "orchard" else 0.85
        q = q + (np.column_stack([fu.dice(q, 300 + salt), fu.dice(q, 330 + salt)]) - 0.5) * step * amount
        p = fu.pts(q)
        inside = f.near(p) & ~F_wood.near(p, 2.0) & ~formal_F.near(p)
        q = q[inside & (fu.dice(q, 360 + salt) < share)]
        sp = pl.pick(q, tab, salt)
        count[name] = pl.plant(q, sp, pl.size(q, "park" if tab is PARK else "garden", salt), name)
    stats["scattered in"] = count
    # squares: along the edge, one species each
    t = geom.load_raw(ctx.raw("base_land_use"), ("class", "names"), 0, classes=["plaza", "pedestrian"])
    P, S = [], []
    for i in range(len(t["id"])):
        a = t["geometry"][i]
        c = shapely.get_coordinates(shapely.centroid(a))
        far = pl.coast(c)[0]
        if shapely.get_dimensions(a) != 2 or a.area < 500 or (far < 60 and t["class"][i] != "plaza"):
            continue
        sp = "fanPalm" if far < 180 else ("jacaranda" if fu.dice(c, 95)[0] < 0.6 else "plane")
        for part in shapely.get_parts(shapely.buffer(a, -3.2)):
            if not part.is_empty and part.area > 100:
                q = [shapely.get_coordinates(part.exterior.interpolate(s))[0] for s in np.arange(4, part.exterior.length, 11.0)]
                P += q
                S += [sp] * len(q)
    P = np.array(P)
    stats["trees on squares"] = pl.plant(P, np.array(S), pl.size(P, "street"), "square", apart=6.0, wall=0.5)
    return F_wood


def houses(ctx, pl, stats, F_wood):
    m = pl.masses
    kind, area = m["kind"].astype(str), np.asarray(m["area"], float)
    dist = m["district"].astype(str)
    ctr = np.column_stack([m["x"], m["z"]])
    who = np.flatnonzero(np.isin(kind, list(PER_HOUSE)) & (dist != "old"))
    tries = 8
    mean = np.array([PER_HOUSE[kind[i]] for i in who]) * np.clip(area[who] / 160, 0.6, 1.7)
    I = np.repeat(who, tries)
    t = np.tile(np.arange(tries), len(who))
    a, b = fu.dm(ctr[I])
    ang = 2 * np.pi * rng.unit(a, b, t, np.full(len(t), 401))
    out = np.stack([np.sin(ang), np.cos(ang)], 1)
    reach = np.asarray(m["length"], float)[I] / 2
    q = ctr[I] + out * (reach * 0.75 + 2.0 + 8.0 * rng.unit(a, b, t, np.full(len(t), 402)))[:, None]
    prob = np.repeat(np.minimum(mean * 1.9 / tries, 0.95), tries)
    k = (rng.unit(a, b, t, np.full(len(t), 403)) < prob) & ~F_wood.near(fu.pts(q), 1.0)
    q = q[k]
    sp = pl.pick(q, GARDEN, 7)
    sc = pl.size(q, "garden", 7)
    stats["garden trees"] = pl.plant(q, sp, sc, "house", wall=0.45)
    # cypresses beside churches
    P = []
    for i in np.flatnonzero(kind == "church"):
        ring = shapely.buffer(shapely.simplify(m["geom"][i], 1.0), 3.0)
        r = shapely.get_exterior_ring(shapely.get_parts(ring)[0])
        P += [shapely.get_coordinates(r.interpolate(s))[0] for s in np.linspace(0, r.length, 7)[:-1]]
    P = np.array(P)
    stats["cypresses by churches"] = pl.plant(P, np.full(len(P), "cypress"), pl.size(P, "garden"), "church", apart=4.0)
    # bougainvillea over garden walls
    w = records.read(ctx.dep("barriers"), "barriers")
    g = w["geom"][(w["type"] == "gardenWall") & (shapely.length(w["geom"]) > 4)]
    L = shapely.length(g)
    mid = shapely.get_coordinates(shapely.line_interpolate_point(g, 0.5, normalized=True))
    k = np.flatnonzero(fu.dice(mid, 411) < 0.2)
    s = L[k] * (0.2 + 0.6 * fu.dice(mid[k], 412))
    p = shapely.get_coordinates(shapely.line_interpolate_point(g[k], s))
    d = shapely.get_coordinates(shapely.line_interpolate_point(g[k], np.minimum(s + 0.4, L[k]))) - \
        shapely.get_coordinates(shapely.line_interpolate_point(g[k], np.maximum(s - 0.4, 0)))
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    nrm = np.column_stack([d[:, 1], -d[:, 0]])                 # frontages run with the garden on this side
    q = p + nrm * 0.55
    q = q[~pl.pave.near(fu.pts(q), 0.1)]
    sc = 0.45 + 0.35 * fu.dice(q, 413)
    stats["bougainvilleas"] = pl.plant(q, np.full(len(q), "bougainvillea"), sc, "wall", apart=2.0, wall=0.0, bars=0.2, walk=0.6)


def run(ctx):
    net = fu.Net(ctx)
    stats = {}
    with ctx.timer("obstacles"):
        pl = Planter(ctx, net)
    stats["walking lines from"] = "graph_paths" if pl.final else "roads and streets"
    with ctx.timer("mapped"):
        mapped(ctx, pl, stats)
    with ctx.timer("islands"):
        islands(ctx, pl, stats)
    with ctx.timer("streets"):
        streets(ctx, pl, stats)
    with ctx.timer("scatter"):
        F_wood = scatter(ctx, pl, stats)
    with ctx.timer("houses"):
        houses(ctx, pl, stats, F_wood)
    xz, sp, sc, src = (np.concatenate(v) for v in (pl.xz, pl.sp, pl.sc, pl.src))
    records.write(ctx, "trees", {"x": xz[:, 0], "z": xz[:, 1], "species": sp.astype(object), "scale": sc})
    table.save(ctx.out / "sources.parquet", {"x": xz[:, 0], "z": xz[:, 1], "species": sp.astype(object), "scale": sc, "source": src.astype(object)})

    r = np.array([SPEC[s]["trunkR"] for s in sp]) * sc
    p = fu.pts(xz)
    for name, f, gap in (("on a carriageway", pl.drive, r + 0.09), ("in a building", pl.solid, r), ("in the sea", pl.sea, r),
                         ("in fresh water or a pool", pl.water, r), ("on a walking line", pl.walk, np.full(len(p), WALK_GAP - 0.02)),
                         ("in a parking slot", pl.slots, r), ("in a prop", pl.props, r)):
        bad = np.flatnonzero(f.near(p, gap))
        check(not len(bad), f"{len(bad)} trees {name}: {[(sp[i], *np.round(xz[i], 1).tolist()) for i in bad[:5]]}")
    names, n = np.unique(sp, return_counts=True)
    stats["trees"], stats["species"] = len(xz), dict(zip(names.tolist(), n.tolist()))
    quad = np.floor(xz / 250).astype(int)
    stats["most in one 250 m quadrant"] = {k: int(np.unique(quad[sp == k], axis=0, return_counts=True)[1].max()) for k in names.tolist()}
    stats["most trees in one quadrant"] = int(np.unique(quad, axis=0, return_counts=True)[1].max())
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1), encoding="utf-8")
    ctx.log(json.dumps(stats))

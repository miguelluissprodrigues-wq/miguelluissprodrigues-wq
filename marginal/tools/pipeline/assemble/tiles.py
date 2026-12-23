"""tiles/t_{ix}_{iz}.json: every tile section of DATA_FORMAT 7."""
import math

import numpy as np
import shapely

from common import classes, encode
from common.encode import q10

from . import geometry
from .inputs import AssembleError, first
from .spec import MAX_BLD, MIN_PIECE, SIMPLIFY_SURF

ORDER = ("surf", "kerbs", "marks", "bld", "trees", "props", "barriers", "parking", "decks", "rail")
QUAD = ORDER[1:]


class Tiles:
    """rows[section][(ix, iz)] = list of (sort key …, record …) tuples. Sort keys start with
    the quadrant and hold every stored integer, so ties do not exist."""

    def __init__(self, inp, spec, roads, places, height, log):
        self.inp, self.spec, self.roads, self.places, self.height, self.log = inp, spec, roads, places, height, log
        self.rows = {s: {} for s in ORDER}
        self.mass_id, self.mass_centroid = {}, {}
        self.lost = {}

    def add(self, sec, ix, iz, row):
        self.rows[sec].setdefault((int(ix), int(iz)), []).append(row)

    # ------------------------------------------------------------ surf
    def surf(self):
        t, spec = self.inp["surf"], self.spec
        if not len(t["geom"]):
            return
        g, src = geometry.explode(t["geom"])
        cls = self.inp.ids("surf", "cls", "surface")[src]
        loose = ~t["exact"][src]
        g = g.copy()
        g[loose] = geometry.simplify(g[loose], SIMPLIFY_SURF)
        parts, s, ix, iz = geometry.clip_to_cells(g, spec, spec.tile, 8)
        layer = [e["layer"] for e in classes.table()["surface"]]
        # a part that lies wholly in the margin is not written [D 18]
        x0, z0 = spec.x_min + spec.tile * ix, spec.z_min + spec.tile * iz
        b = shapely.bounds(parts)
        core = (b[:, 2] > x0 + .05) & (b[:, 0] < x0 + spec.tile - .05) & \
               (b[:, 3] > z0 + .05) & (b[:, 1] < z0 + spec.tile - .05) if len(parts) else np.empty(0, bool)
        parts, s, ix, iz = parts[core], s[core], ix[core], iz[core]
        for k, polys in enumerate(geometry.round_polygons(parts)):
            ox, oz = spec.origin_dm(int(ix[k]), int(iz[k]))
            c = int(cls[s[k]])
            for rings in polys:
                rings = [r - (ox, oz) for r in rings]
                lo, hi = rings[0].min(0), rings[0].max(0)
                T = 10 * spec.tile
                if (lo < 0).any() or (hi > T).any():
                    if shapely.box(0, 0, T, T).intersection(geometry.rings_polygon(rings)).area <= 0.5:
                        continue
                n, xz = encode.encode_rings([rings])
                self.add("surf", ix[k], iz[k], (layer[c], c, xz[1], xz[0], sum(map(abs, n)), n, xz))

    # ------------------------------------------------------------ polylines
    def _cut(self, sec, i, p, extra=None, split=True):
        pieces = geometry.cut_line(p, extra, self.spec, split)
        if not pieces:
            self.lost[sec] = self.lost.get(sec, 0) + 1
        return pieces

    def lines(self):
        inp, spec = self.inp, self.spec
        t = inp["kerbs"]
        w = q10(t["width"]).reshape(-1)
        for i, g in enumerate(t["geom"]):
            for p in self._cut("kerbs", i, shapely.get_coordinates(g)):
                xz = self._local(p)
                self.add("kerbs", p.ix, p.iz, (p.q, xz[1], xz[0], len(p.pts), int(w[i]), xz))
        t = inp["barriers"]
        ty, h = inp.ids("barriers", "type", "barrierType"), q10(t["height"]).reshape(-1)
        for i, g in enumerate(t["geom"]):
            for p in self._cut("barriers", i, shapely.get_coordinates(g)):
                xz = self._local(p)
                self.add("barriers", p.ix, p.iz, (p.q, int(ty[i]), xz[1], xz[0], len(p.pts), int(h[i]), xz))
        # decks
        t = inp["decks"]
        edge = inp.resolve("decks", "edge", "road_edges", self.roads.edge_id)
        kind, w = inp.ids("decks", "kind", "deckKind"), q10(t["width"]).reshape(-1)
        ea, eb = inp.ids("decks", "end_a", "deckEnd"), inp.ids("decks", "end_b", "deckEnd")
        cut = classes.id("deckEnd", "cut")
        for i, g in enumerate(t["geom"]):
            for p in self._cut("decks", i, shapely.get_coordinates(g), t["y"][i][:, None], False):
                xz = self._local(p)
                ends = (int(ea[i]) if p.first else cut) + 4 * (int(eb[i]) if p.last else cut)
                self.add("decks", p.ix, p.iz, (p.q, int(kind[i]), xz[1], xz[0], len(p.pts), int(w[i]), ends,
                                               int(edge[i]), xz, encode.encode_runs([q10(p.extra[:, 0])])))
        # rail, from the whole tracks: s0 is measured on the stored track
        for k, tr in enumerate(self.roads.tracks):
            for p in geometry.cut_line(tr.pts / 10, tr.y / 10, spec):
                xz = self._local(p)
                self.add("rail", p.ix, p.iz, (p.q, k, q10(p.s[0]), xz[1], xz[0], len(p.pts), xz,
                                              encode.encode_runs([q10(p.extra[:, 0])])))
        for sec, n in sorted(self.lost.items()):
            self.log(f"{sec}: {n} records dropped (outside the world or shorter than 0.3 m)")

    def _local(self, p):
        return encode.delta(p.pts - np.array(self.spec.origin_dm(p.ix, p.iz)))

    # ------------------------------------------------------------ marks
    def marks(self):
        inp, spec = self.inp, self.spec
        t = inp["marks"]
        n = inp.count("marks")
        edge = inp.resolve("marks", "edge", "road_edges", self.roads.edge_id)
        ty = inp.ids("marks", "type", "markType")
        shape = [e["shape"] for e in classes.table()["markType"]]
        d = np.nan_to_num(t["dir"].astype(float)).astype(np.int64)
        breaks, dropped = {}, 0
        for i in range(n):
            e = int(edge[i])
            if e < 0:
                continue
            E = self.roads.edges[e]
            what = f"marks row {i} ({t['type'][i]})"
            o0, o1 = q10(t["o0"][i]), q10(t["o1"][i])
            limit = int(self.roads.width[e]) / 2 + 10
            if max(abs(o0), abs(o1)) > limit:
                raise AssembleError(f"section marks: {what} on edge {E.key!r} lies {max(abs(o0), abs(o1)) / 10} m "
                                    f"from the centreline; the carriageway is {self.roads.width[e] / 10} m wide")
            s0, s1 = E.s_dm(t["s0"][i], what), E.s_dm(t["s1"][i], what)
            sh = shape[ty[i]]
            if sh != "line":
                if sh == "band" and s1 <= s0:
                    dropped += 1
                    continue
                ix, iz, q = spec.cell_of_dm(*E.at((s0 + s1) / 20))
                self.add("marks", ix, iz, (int(q), e, s0, int(ty[i]), o0, s1, o1, int(d[i])))
                continue
            if e not in breaks:
                breaks[e] = geometry.line_breaks(E.pts / 10, spec)
            a, b = s0 / 10, s1 / 10
            cuts = [a] + [s for s in breaks[e] if a < s < b] + [b]
            runs = []
            for u, v in zip(cuts[:-1], cuts[1:]):
                c = tuple(int(k) for k in spec.cell_of_dm(*E.at((u + v) / 2)))
                if runs and runs[-1][2] == c:
                    runs[-1][1] = v
                else:
                    runs.append([u, v, c])
            f0, f1 = float(t["o0"][i]), float(t["o1"][i])
            for u, v, (ix, iz, q) in runs:
                k0, k1 = q10(u), q10(v)
                if k1 - k0 < MIN_PIECE:
                    dropped += 1
                    continue
                p0, p1 = (q10(f0 + (f1 - f0) * (w - a) / (b - a)) for w in (u, v))
                self.add("marks", ix, iz, (q, e, k0, int(ty[i]), p0, k1, p1, 0))
        if dropped:
            self.log(f"marks: {dropped} pieces shorter than 0.3 m dropped")

    # ------------------------------------------------------------ points
    def _points(self, sec):
        """Rounded positions, cells, and the mask of points inside the world."""
        t = self.inp[sec]
        xz = q10(np.column_stack([t["x"], t["z"]])).reshape(-1, 2)
        ok = self.spec.inside_dm(xz[:, 0], xz[:, 1])
        if (~ok).any():
            self.log(f"{sec}: {int((~ok).sum())} points outside the world rectangle dropped")
        ix, iz, q = self.spec.cell_of_dm(xz[:, 0], xz[:, 1])
        ox, oz = self.spec.origin_dm(ix, iz)
        return ok, ix, iz, q.tolist(), (xz[:, 0] - ox).tolist(), (xz[:, 1] - oz).tolist()

    @staticmethod
    def _opt_y(col):
        return [None if math.isnan(v) else q10(v) for v in col.astype(float)]

    def points(self):
        inp = self.inp
        t = inp["trees"]
        ok, ix, iz, q, lx, lz = self._points("trees")
        sp, sc = inp.ids("trees", "species", "treeSpecies").tolist(), encode.qk(t["scale"], 100).reshape(-1).tolist()
        for i in np.nonzero(ok)[0]:
            self.add("trees", ix[i], iz[i], (q[i], sp[i], lz[i], lx[i], sc[i]))
        t = inp["parking"]
        ok, ix, iz, q, lx, lz = self._points("parking")
        k, h, y = inp.ids("parking", "kind", "parkingKind").tolist(), encode.heading_deg(t["heading"]).reshape(-1).tolist(), \
            self._opt_y(t["y"])
        for i in np.nonzero(ok)[0]:
            self.add("parking", ix[i], iz[i], (q[i], k[i], lz[i], lx[i], h[i], y[i] is not None, y[i] or 0))
        t = inp["props"]
        ok, ix, iz, q, lx, lz = self._points("props")
        k, h, y = inp.ids("props", "type", "propType").tolist(), encode.heading_deg(t["heading"]).reshape(-1).tolist(), \
            self._opt_y(t["y"])
        sig = inp.resolve("props", "signal", "road_signals", self.roads.signal_id)
        anc = inp.resolve("props", "anchor", "anchors", self.places.anchor_id)
        for i in np.nonzero(ok)[0]:
            ref = 4 * int(sig[i]) + int(t["group"][i]) if sig[i] >= 0 else int(anc[i])
            self.add("props", ix[i], iz[i], (q[i], k[i], lz[i], lx[i], h[i], y[i] is not None, y[i] or 0, ref))

    # ------------------------------------------------------------ buildings
    def bld(self):
        inp, spec = self.inp, self.spec
        t = inp["bld"]
        n = inp.count("bld")
        row = {k: i for i, k in enumerate(t["key"])}
        base, height = t["base"].astype(float).copy(), t["height"].astype(float).copy()
        tb = inp["bld_base"]
        miss = [k for k in tb["key"] if k not in row]
        if miss:
            raise AssembleError(f"section bld_base: keys that bld does not have: {first(miss)}")
        for k, b, h in zip(tb["key"], tb["base"], tb["height"].astype(float)):
            base[row[k]] = b
            if not math.isnan(h):
                height[row[k]] = h
        link = dict(zip(inp["bld_link"]["mass"], inp["bld_link"]["landmark"]))
        miss = sorted(set(link) - set(t["mass"]))
        if miss:
            raise AssembleError(f"section bld_link: masses that bld does not have: {first(miss)}")
        land = t["landmark"].copy()
        for i, m in enumerate(t["mass"]):
            if m in link:
                if t["venue"][i] is not None:
                    raise AssembleError(f"section bld_link: mass {m!r} is a venue")
                land[i] = link[m]
        t["landmark"] = land
        ref_l = inp.resolve("bld", "landmark", "landmarks", self.places.landmark_id)
        ref_v = inp.resolve("bld", "venue", "anchors", self.places.anchor_id)
        BF = classes.ids("bldFlag")
        fl = inp.masks("bld", "flags", "bldFlag") & ~((1 << BF["landmark"]) | (1 << BF["venue"]))
        fl = fl | (ref_l >= 0).astype(np.int64) << BF["landmark"] | (ref_v >= 0).astype(np.int64) << BF["venue"]
        ref = np.maximum(ref_l, ref_v)
        ids = {c: inp.ids("bld", c, e) for c, e in
               (("kind", "buildingKind"), ("roof", "roofType"), ("palette", "palette"), ("style", "style"))}

        b = shapely.bounds(t["geom"]).reshape(-1, 4)
        wide = np.maximum(b[:, 2] - b[:, 0], b[:, 3] - b[:, 1]) > MAX_BLD - 0.1
        frags, cuts = [], 0                                       # (source row, polygon, party)
        for i in range(n):
            if wide[i]:
                frags += [(i, f, p) for f, p in geometry.cut_footprint(t["geom"][i], t["party"][i], spec, MAX_BLD - 0.1)]
                cuts += 1
            else:
                frags.append((i, t["geom"][i], t["party"][i]))
        rounded = geometry.round_footprints([f[1] for f in frags], [f[2] for f in frags])
        unset = [k for k, (i, _, _) in enumerate(frags) if math.isnan(base[i])]
        low = dict(zip(unset, self.height.lowest([frags[k][1] for k in unset]))) if unset else {}
        recs, lost = [], []                                       # (source row, rings, flags, base)
        for k, ((i, _, _), r) in enumerate(zip(frags, rounded)):
            if r is None:
                lost.append(i)
            else:
                recs.append((i, r[0], r[1], q10(low.get(k, base[i]))))
        cen = [encode.ring_centroid(r[1][0]) for r in recs]
        inside = [bool(spec.inside_dm(*c)) for c in cen]
        if not all(inside):
            self.log(f"bld: {inside.count(False)} footprints with their centroid outside the world dropped")
            recs, cen = [r for r, k in zip(recs, inside) if k], [c for c, k in zip(cen, inside) if k]
        if lost:
            self.log(f"bld: {len(lost)} footprints vanish on the decimetre grid: {first(t['key'][i] for i in lost)}")
        if cuts:
            self.log(f"bld: {cuts} footprints wider than {MAX_BLD:g} m cut into fragments")
        self._party(recs, t, {t["mass"][i] for i in lost})
        # mass numbers: by tile and position of the area-weighted centroid of the mass
        acc = {}
        for i, rings, _, _ in recs:
            a = acc.setdefault(t["mass"][i], [0.0, 0.0, 0.0])
            for r in rings:
                s = -encode.area2(r) / 2
                x, z = encode.ring_centroid(r)
                a[0] += s
                a[1] += s * x
                a[2] += s * z
        order = []
        for m, (s, x, z) in acc.items():
            X, Z = encode.q1(x / s), encode.q1(z / s)
            ix, iz, _ = spec.cell_of_dm(X, Z)
            order.append((int(iz), int(ix), Z, X, m))
        order.sort()
        self.mass_id = {o[4]: i for i, o in enumerate(order)}
        self.mass_centroid = {o[4]: (o[3], o[2]) for o in order}
        for (i, rings, party, gb), c in zip(recs, cen):
            ix, iz, q = spec.cell_of_dm(*c)
            ox, oz = spec.origin_dm(int(ix), int(iz))
            nn, xz = encode.encode_rings([rings], ox, oz)
            V = len(party)
            if V > 512:
                raise AssembleError(f"section bld: footprint {t['key'][i]!r} has {V} vertices; at most 512")
            self.add("bld", ix, iz, (
                int(q), self.mass_id[t["mass"][i]], xz[1], xz[0], V, nn, xz, gb, q10(height[i]), int(t["floors"][i]),
                int(ids["kind"][i]), int(ids["roof"][i]), int(ids["palette"][i]), int(ids["style"][i]), int(fl[i]),
                encode.party_words(party), int(ref[i])))

    def _party(self, recs, t, broken):
        """Clear party flags that rounding (or a vanished neighbour) left without a wall
        within 0.3 m; a flag that never had one is an error of the stage."""
        if not recs:
            return
        polys = np.array([geometry.rings_polygon(r[1]) for r in recs], dtype=object)
        ix = {}
        mass = np.array([ix.setdefault(t["mass"][r[0]], len(ix)) for r in recs])
        mid, own, at = [], [], []
        for k, (_, rings, party, _) in enumerate(recs):
            if party.any():
                m = np.concatenate([(r + np.roll(r, -1, axis=0)) / 2 for r in rings])
                j = np.nonzero(party)[0]
                mid.append(m[j]), own.append(np.full(len(j), k)), at.append(j)
        if not mid:
            return
        mid, own, at = np.concatenate(mid), np.concatenate(own), np.concatenate(at)
        pts = shapely.points(mid)
        p, r = shapely.STRtree(polys).query(pts, predicate="dwithin", distance=5.0)
        ok = (mass[r] == mass[own[p]]) & (r != own[p])
        p, r = p[ok], r[ok]
        best = np.full(len(pts), np.inf)
        np.minimum.at(best, p, shapely.distance(pts[p], polys[r]))
        bad = [i for i in np.nonzero(best > 4.5)[0] if t["mass"][recs[own[i]][0]] not in broken]
        if bad:
            names = sorted({t["key"][recs[own[i]][0]] for i in bad})
            raise AssembleError(f"section bld: {len(bad)} party edges without a footprint of the same mass within "
                                f"0.3 m of their midpoint: {first(names)}")
        clear = np.nonzero(best > 3.0)[0]
        for i in clear:
            recs[own[i]][2][at[i]] = False
        if len(clear):
            self.log(f"bld: {len(clear)} of {len(pts)} party edges lost their neighbour to rounding, now free")

    # ------------------------------------------------------------ files
    def run(self, timer):
        for f in (self.surf, self.lines, self.marks, self.points, self.bld):
            with timer(f"tiles: {f.__name__}"):
                f()

    def files(self):
        """{(ix, iz): tile object}, ordered by iz, ix. Sorts every section (14.4)."""
        keys = sorted({k for s in ORDER for k in self.rows[s]}, key=lambda k: (k[1], k[0]))
        out = {}
        for ix, iz in keys:
            rows = {s: sorted(self.rows[s].get((ix, iz), [])) for s in ORDER}
            t = {"v": 1, "ix": ix, "iz": iz}
            for s in ORDER:
                r = rows[s]
                cols = _COLUMNS[s](r)
                t[s] = cols if s == "surf" else {"q": [sum(1 for x in r if x[0] == q) for q in range(4)], **cols}
            out[ix, iz] = t
        return out


def _cat(rows, i):
    return [v for r in rows for v in r[i]]


def _pick(rows, i):
    return [r[i] for r in rows]


def _pairs(rows, ix, iz):
    return [v for r in rows for v in (r[ix], r[iz])]


_COLUMNS = {
    "surf": lambda r: {"cls": _pick(r, 1), "n": _cat(r, 5), "xz": _cat(r, 6)},
    "kerbs": lambda r: {"width": _pick(r, 4), "n": _pick(r, 3), "xz": _cat(r, 5)},
    "marks": lambda r: {"type": _pick(r, 3), "edge": _pick(r, 1), "s0": _pick(r, 2), "s1": _pick(r, 5),
                        "o0": _pick(r, 4), "o1": _pick(r, 6), "dir": _pick(r, 7)},
    "bld": lambda r: {"n": _cat(r, 5), "xz": _cat(r, 6), "base": _pick(r, 7), "height": _pick(r, 8),
                      "floors": _pick(r, 9), "kind": _pick(r, 10), "roof": _pick(r, 11), "palette": _pick(r, 12),
                      "style": _pick(r, 13), "mass": _pick(r, 1), "flags": _pick(r, 14), "party": _cat(r, 15),
                      "ref": encode.sparse(_pick(r, 16), -1)},
    "trees": lambda r: {"xz": _pairs(r, 3, 2), "species": _pick(r, 1), "scale": _pick(r, 4)},
    "props": lambda r: {"type": _pick(r, 1), "xz": _pairs(r, 3, 2), "heading": _pick(r, 4),
                        "y": encode.sparse([x[6] if x[5] else None for x in r]),
                        "ref": encode.sparse(_pick(r, 7), -1)},
    "barriers": lambda r: {"type": _pick(r, 1), "height": _pick(r, 5), "n": _pick(r, 4), "xz": _cat(r, 6)},
    "parking": lambda r: {"kind": _pick(r, 1), "xz": _pairs(r, 3, 2), "heading": _pick(r, 4),
                          "y": encode.sparse([x[6] if x[5] else None for x in r])},
    "decks": lambda r: {"kind": _pick(r, 1), "width": _pick(r, 5), "ends": _pick(r, 6), "edge": _pick(r, 7),
                        "n": _pick(r, 4), "xz": _cat(r, 8), "y": _cat(r, 9)},
    "rail": lambda r: {"track": _pick(r, 1), "s0": _pick(r, 2), "n": _pick(r, 5), "xz": _cat(r, 6), "y": _cat(r, 7)},
}

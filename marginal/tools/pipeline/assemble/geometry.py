"""Clipping, cutting and quantising. The only place where geometry becomes integers.

Polygons and lines come in world metres and leave as canonical integer rings / vertex
arrays in WORLD decimetres; the tile writer only subtracts the tile origin. Rounding in
the world frame gives two tiles the same integers for a shared vertex.
"""
import numpy as np
import shapely

from common import encode
from common.encode import q10

from .spec import MIN_PIECE


# ---------------------------------------------------------------- polygons

def explode(geoms):
    """Polygon parts of an array of (multi)polygons → (parts, source index); others dropped."""
    parts, src = shapely.get_parts(np.asarray(geoms, dtype=object), return_index=True)
    while np.any(shapely.get_type_id(parts) > 3):               # collections
        parts, s2 = shapely.get_parts(parts, return_index=True)
        src = src[s2]
    ok = (shapely.get_type_id(parts) == 3) & ~shapely.is_empty(parts)
    return parts[ok], src[ok]


def simplify(geoms, tolerance):
    """The one simplification helper: topology-preserving, applied to whole polygons before
    any cut, so that both sides of a cut see the same vertices."""
    out = shapely.simplify(np.asarray(geoms, dtype=object), tolerance, preserve_topology=True)
    bad = ~shapely.is_valid(out)
    if bad.any():
        out[bad] = shapely.make_valid(out[bad], method="structure", keep_collapsed=False)
    return out


def clip_to_cells(geoms, spec, size, margin):
    """Intersect polygons with every size×size cell (grown by margin) of the world they touch.

    Returns (parts, source index, cell i, cell j). Large polygons are halved recursively."""
    geoms = np.asarray(geoms, dtype=object)
    nx, nz = (spec.x_max - spec.x_min) // size, (spec.z_max - spec.z_min) // size
    out_g, out_s, out_i, out_j = [], [], [], []

    def cells(lo, hi, base, n):
        # half-open: a cell counts only when the polygon enters its margin rectangle
        a = np.floor((lo - margin - base) / size).astype(np.int64)
        b = np.ceil((hi + margin - base) / size).astype(np.int64) - 1
        return np.clip(a, 0, n), np.clip(b, -1, n - 1)

    b = shapely.bounds(geoms)
    i0, i1 = cells(b[:, 0], b[:, 2], spec.x_min, nx)
    j0, j1 = cells(b[:, 1], b[:, 3], spec.z_min, nz)
    work = [(geoms, np.arange(len(geoms)), i0, i1, j0, j1)]
    while work:
        g, s, i0, i1, j0, j1 = work.pop()
        ok = (i1 >= i0) & (j1 >= j0) & ~shapely.is_empty(g)
        g, s, i0, i1, j0, j1 = (a[ok] for a in (g, s, i0, i1, j0, j1))
        if len(g) == 0:
            continue
        one = (i0 == i1) & (j0 == j1)
        if one.any():
            gg, ii, jj = g[one], i0[one], j0[one]
            x0, z0 = spec.x_min + size * ii, spec.z_min + size * jj
            box = shapely.box(x0 - margin, z0 - margin, x0 + size + margin, z0 + size + margin)
            bb = shapely.bounds(gg)
            cut = (bb[:, 0] < x0 - margin) | (bb[:, 1] < z0 - margin) | \
                  (bb[:, 2] > x0 + size + margin) | (bb[:, 3] > z0 + size + margin)
            gg = gg.copy()
            gg[cut] = shapely.intersection(gg[cut], box[cut])
            out_g.append(gg), out_s.append(s[one]), out_i.append(ii), out_j.append(jj)
        g, s, i0, i1, j0, j1 = (a[~one] for a in (g, s, i0, i1, j0, j1))
        if len(g) == 0:
            continue
        wide = (i1 - i0) >= (j1 - j0)
        im, jm = (i0 + i1) // 2, (j0 + j1) // 2
        big = 1e7
        for second in (False, True):
            a0, a1 = np.where(wide & second, im + 1, i0), np.where(wide & (not second), im, i1)
            c0, c1 = np.where(~wide & second, jm + 1, j0), np.where(~wide & (not second), jm, j1)
            box = shapely.box(
                np.where(wide & second, spec.x_min + size * a0 - margin, -big),
                np.where(~wide & second, spec.z_min + size * c0 - margin, -big),
                np.where(wide & (not second), spec.x_min + size * (a1 + 1) + margin, big),
                np.where(~wide & (not second), spec.z_min + size * (c1 + 1) + margin, big))
            work.append((shapely.intersection(g, box), s, a0, a1, c0, c1))
    if not out_g:
        e = np.empty(0, np.int64)
        return np.empty(0, object), e, e, e
    g, s = np.concatenate(out_g), np.concatenate(out_s)
    i, j = np.concatenate(out_i), np.concatenate(out_j)
    parts, src = explode(g)
    order = np.lexsort((np.arange(len(src)), i[src], j[src], s[src]))
    return parts[order], s[src][order], i[src][order], j[src][order]


def _strict(poly):
    """True when no hole touches the shell or another hole (2.4)."""
    shell = shapely.polygons(shapely.get_exterior_ring(poly))
    holes = shapely.polygons(shapely.get_rings(poly)[1:])
    shapely.prepare(shell)
    if not np.all(shapely.contains_properly(shell, holes)):
        return False
    return len(holes) < 2 or len(shapely.STRtree(holes).query(holes, predicate="intersects")[0]) == len(holes)


def _shrink_holes(poly):
    """Pull holes that touch something back until they do not; integer grid."""
    shell = shapely.polygons(shapely.get_exterior_ring(poly))
    shapely.prepare(shell)
    done = []
    holes = sorted(shapely.polygons(shapely.get_rings(poly)[1:]).tolist(),
                   key=lambda h: (-h.area, h.bounds))
    for h in holes:
        for d in (0, 1.2, 2, 3, 5):
            parts = [h] if d == 0 else [p for p in shapely.get_parts(shapely.set_precision(
                h.buffer(-d, join_style="mitre"), 1.0)).tolist() if p.geom_type == "Polygon" and p.area > 5
                and not shapely.get_num_interior_rings(p)]
            tree = shapely.STRtree(done) if done else None
            if all(shapely.contains_properly(shell, p) and
                   (tree is None or not len(tree.query(p, predicate="intersects"))) for p in parts) \
                    and not any(a.intersects(b) for i, a in enumerate(parts) for b in parts[:i]):
                done += parts
                break
    return shapely.Polygon(shapely.get_exterior_ring(shell).coords,
                           [shapely.get_exterior_ring(h).coords for h in done])


def round_polygons(geoms, k=10):
    """Polygons in metres → list per input of polygons, each a list of canonical integer
    rings [outer, hole, …] in units of 1/k m, simple and with holes strictly inside.

    Vertices are rounded with qk. Where that breaks the polygon (slivers, touching
    holes) it is snap-rounded on the same integer grid instead, which may split it or
    move a vertex by up to 1.5 units. Rings under 0.05 m² vanish."""
    geoms = np.asarray(geoms, dtype=object)
    min2 = 2 * 0.05 * k * k
    r = shapely.transform(geoms, lambda c: encode.qk(c, k).astype(float)) if len(geoms) else geoms
    ok = shapely.is_valid(r)
    nh = shapely.get_num_interior_rings(r)
    for i in np.nonzero(ok & (nh > 0))[0]:
        ok[i] = _strict(r[i])
    out = []
    for i in range(len(geoms)):
        if ok[i]:
            polys = [r[i]]
        else:
            g = shapely.transform(geoms[i], lambda c: c * k)
            if not shapely.is_valid(g):
                g = shapely.make_valid(g, method="structure", keep_collapsed=False)
            polys = [p for p in shapely.get_parts(shapely.set_precision(g, 1.0)).tolist()
                     if p.geom_type == "Polygon" and not p.is_empty]
            polys = [p if not shapely.get_num_interior_rings(p) or _strict(p) else _shrink_holes(p) for p in polys]
        res = []
        for p in polys:
            rings = []
            for j, ring in enumerate(shapely.get_rings(p)):
                c = np.rint(shapely.get_coordinates(ring)[:-1]).astype(np.int64)
                c = encode.canonical_ring(c, hole=j > 0)
                if c is None or abs(encode.area2(c)) < min2:
                    if j == 0:
                        rings = None
                        break
                    continue
                rings.append(c)
            if rings:
                rings[1:] = sorted(rings[1:], key=lambda h: (h[0, 1], h[0, 0], len(h), h.tolist()))
                res.append(rings)
        out.append(res)
    return out


def rings_polygon(rings):
    """Integer rings → shapely polygon in the same units."""
    return shapely.Polygon(rings[0], rings[1:])


# ---------------------------------------------------------------- lines

def cumlen(p):
    return np.concatenate([[0.0], np.cumsum(np.hypot(*(p[1:] - p[:-1]).T))])


def _lines_between(a, b, base, half):
    """Multiples of `half` (from base) strictly between a and b."""
    lo, hi = min(a, b), max(a, b)
    k = np.arange(np.floor((lo - base) / half) + 1, np.ceil((hi - base) / half))
    return base + half * k


def line_breaks(p, spec):
    """Arc lengths at which a polyline crosses, touches or leaves a quadrant line."""
    half, cum, out = spec.half, cumlen(p), set()
    for i in range(len(p) - 1):
        for ax, base in ((0, spec.x_min), (1, spec.z_min)):
            a, b = p[i, ax], p[i + 1, ax]
            for v in _lines_between(a, b, base, half):
                out.add(float(cum[i] + (v - a) / (b - a) * (cum[i + 1] - cum[i])))
            for v, s in ((a, cum[i]), (b, cum[i + 1])):
                if (v - base) % half == 0:
                    out.add(float(s))
    return sorted(out)


class Piece:
    """Part of a polyline inside one quadrant. pts: int dm (n, 2); extra: float (n, c);
    s: arc length on the input of each vertex; first / last: the piece holds that end of
    the input line."""
    __slots__ = ("ix", "iz", "q", "pts", "extra", "s", "first", "last")

    def __init__(self, cell, pts, extra, s, first, last):
        self.ix, self.iz, self.q = cell
        self.pts, self.extra, self.s, self.first, self.last = pts, extra, s, first, last


def cut_line(p, extra, spec, split_repeats=False):
    """Cut a polyline (metres) at quadrant lines, tile borders and the world border.

    `extra`: optional (n, c) values interpolated in arc length at the cuts. Cut vertices
    lie exactly on the line and are rounded once. Pieces outside the world and pieces
    shorter than 0.3 m are dropped (a dropped end piece passes its `first` / `last` on).
    With `split_repeats` a piece that visits a vertex twice is split there (2.5)."""
    p = np.asarray(p, dtype=np.float64)
    extra = np.zeros((len(p), 0)) if extra is None else np.asarray(extra, dtype=np.float64).reshape(len(p), -1)
    half = spec.half
    cum = cumlen(p)
    closed = len(p) > 3 and np.array_equal(p[0], p[-1])
    # 1. all vertices plus the crossings
    P, E, S = [p[0]], [extra[0]], [0.0]
    cell = np.floor(np.column_stack([(p[:, 0] - spec.x_min) / half, (p[:, 1] - spec.z_min) / half]))
    onl = (np.abs(p[:, 0] - spec.x_min - half * np.rint((p[:, 0] - spec.x_min) / half)) < 1e-9) | \
          (np.abs(p[:, 1] - spec.z_min - half * np.rint((p[:, 1] - spec.z_min) / half)) < 1e-9)
    on = [bool(onl[0])]
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        if np.any(cell[i] != cell[i + 1]):
            ts = {}
            for ax, base in ((0, spec.x_min), (1, spec.z_min)):
                for v in _lines_between(a[ax], b[ax], base, half):
                    t = (v - a[ax]) / (b[ax] - a[ax])
                    if t <= 0 or t >= 1:
                        continue
                    pt = a + t * (b - a)
                    pt[ax] = v
                    near = [u for u in ts if abs(u - t) * (cum[i + 1] - cum[i]) < 1e-6]
                    if near:                         # through a corner: one vertex on both lines
                        ts[near[0]][ax] = v
                    else:
                        ts[t] = pt
            for t in sorted(ts):
                P.append(ts[t]), E.append(extra[i] + t * (extra[i + 1] - extra[i]))
                S.append(cum[i] + t * (cum[i + 1] - cum[i])), on.append(True)
        P.append(b), E.append(extra[i + 1]), S.append(cum[i + 1]), on.append(bool(onl[i + 1]))
    P, E, S = np.array(P), np.array(E), np.array(S)
    # 2. runs between vertices on a line, merged while they stay in the same cell
    marks = [0] + [i for i in range(1, len(P) - 1) if on[i]] + [len(P) - 1]
    runs = []
    for a, b in zip(marks[:-1], marks[1:]):
        if S[b] - S[a] <= 0:
            continue
        m = (S[a] + S[b]) / 2
        mx, mz = np.interp(m, S, P[:, 0]), np.interp(m, S, P[:, 1])
        inside = spec.x_min <= mx <= spec.x_max and spec.z_min <= mz <= spec.z_max
        c = tuple(int(v) for v in spec.cell_of_dm(mx * 10, mz * 10)) if inside else None
        if runs and runs[-1][2] == c:
            runs[-1][1] = b
        else:
            runs.append([a, b, c])
    if closed and len(runs) > 1 and runs[0][2] == runs[-1][2]:   # rejoin across the start vertex
        a, b = runs[-1][0], runs[0][1]
        L = S[-1]
        P = np.concatenate([P, P[1:]])
        E = np.concatenate([E, E[1:]])
        S = np.concatenate([S, S[1:] + L])
        runs = runs[1:-1] + [[a, len(on) - 1 + b, runs[0][2]]]
    # 3. rounding
    Q = q10(P)
    out, carry = [], False
    for a, b, c in runs:
        first, last = a == 0, b == len(on) - 1
        if c is None:
            carry = False
            continue
        pts, idx = encode.drop_repeats(Q[a:b + 1], False)
        idx = idx + a
        if len(idx) > 1:
            idx[-1] = b                                  # keep the values of the true end
        if len(pts) < 2 or cumlen(pts.astype(float))[-1] < MIN_PIECE:
            if first:
                carry = True
            if last and out:
                out[-1].last = True
            continue
        out.append(Piece(c, pts, E[idx], S[idx], first or carry, last))
        carry = False
    if split_repeats:
        out = [q for pc in out for q in split_repeats_of(pc)]
    return out


def split_repeats_of(pc):
    """Split where a vertex is visited twice, except as the closing vertex of a loop."""
    n = len(pc.pts)
    keys = [tuple(v) for v in pc.pts.tolist()]
    if len(set(keys)) == n or (len(set(keys)) == n - 1 and keys[0] == keys[-1] and n > 3):
        return [pc]
    cuts, start, seen = [], 0, {keys[0]}
    i = 1
    while i < n:
        if keys[i] in seen:
            if keys[i] == keys[start] and i - start > 2:
                cuts.append((start, i))
                start, seen = i, {keys[i]}
                i += 1
            else:
                cuts.append((start, i - 1))
                start, seen = i - 1, {keys[i - 1]}
        else:
            seen.add(keys[i])
            i += 1
    if start < n - 1:
        cuts.append((start, n - 1))
    out = []
    for a, b in cuts:
        if b > a and cumlen(pc.pts[a:b + 1].astype(float))[-1] >= MIN_PIECE:
            out.append(Piece((pc.ix, pc.iz, pc.q), pc.pts[a:b + 1], pc.extra[a:b + 1], pc.s[a:b + 1],
                             pc.first and a == 0, pc.last and b == n - 1))
    return out


# ---------------------------------------------------------------- buildings

def footprint_edges(poly):
    """(n, 2, 2) edges of a polygon in the vertex order of RECORDS.md `party`."""
    e = []
    for ring in shapely.get_rings(poly):
        c = shapely.get_coordinates(ring)
        e.append(np.stack([c[:-1], c[1:]], axis=1))
    return np.concatenate(e)


def _transfer(rings_m, edges, flags, cut_lines):
    """Party flags of new rings (metres) from the edges they came from: the flag of the
    parent edge nearest to each new edge's midpoint; an edge made by a cut is party."""
    out = []
    a, d = edges[:, 0], edges[:, 1] - edges[:, 0]
    dd = np.maximum((d * d).sum(1), 1e-12)
    for r in rings_m:
        m = (r + np.roll(r, -1, axis=0)) / 2
        v = np.roll(r, -1, axis=0) - r
        t = np.clip(((m[:, None] - a[None]) * d[None]).sum(2) / dd[None], 0, 1)
        dist = np.hypot(*np.moveaxis(m[:, None] - a[None] - t[..., None] * d[None], 2, 0))
        # prefer the parent edge that runs the same way when several are equally near
        cosv = np.abs((v[:, None] * d[None]).sum(2)) / np.maximum(np.hypot(v[:, 0], v[:, 1])[:, None]
                                                                  * np.sqrt(dd)[None], 1e-12)
        j = np.argmin(dist + 0.05 * (1 - np.minimum(cosv, 1)), axis=1)
        f = flags[j].copy()
        near = dist[np.arange(len(m)), j]
        for ax, val in cut_lines:
            on = (np.abs(r[:, ax] - val) < 1e-6) & (np.abs(np.roll(r[:, ax], -1) - val) < 1e-6)
            f[on & (near > 0.06)] = True
        out.append(f)
    return out


def round_footprints(polys, parties):
    """Footprints (metres) → per input (rings, flags per vertex) in canonical dm, or None if
    degenerate. When plain rounding breaks a ring the largest snap-rounded part is kept."""
    polys = np.asarray(polys, dtype=object)
    if not len(polys):
        return []
    r = shapely.transform(polys, lambda c: q10(c).astype(float))
    ok, holed = shapely.is_valid(r), shapely.get_num_interior_rings(r) > 0
    ring_of, poly_of = shapely.get_rings(r, return_index=True)
    coords, owner = shapely.get_coordinates(ring_of, return_index=True)
    coords = coords.astype(np.int64)
    at = np.concatenate([[0], np.cumsum(np.bincount(owner, minlength=len(ring_of)))])
    first = np.searchsorted(poly_of, np.arange(len(polys) + 1))
    return [_round_footprint(polys[i], parties[i], [coords[at[k]:at[k + 1] - 1] for k in range(first[i], first[i + 1])]
                             if ok[i] and (not holed[i] or _strict(r[i])) else None) for i in range(len(polys))]


def _round_footprint(poly, party, plain):
    if plain is not None:
        n = sum(map(len, plain))
        party = np.zeros(n, bool) if party is None else np.asarray(party, bool)
        rings, flags, k = [], [], 0
        for j, c in enumerate(plain):
            n = len(c)
            c, f = encode.canonical_ring(c, hole=j > 0, edge_flags=party[k:k + n])
            k += n
            if c is None or abs(encode.area2(c)) < 10:
                if j == 0:
                    return None
                continue
            rings.append(c), flags.append(f)
        holes = sorted(range(1, len(rings)), key=lambda i: (rings[i][0, 1], rings[i][0, 0], len(rings[i])))
        o = [0, *holes]
        return [rings[i] for i in o], np.concatenate([flags[i] for i in o])
    party = np.zeros(len(footprint_edges(poly)), bool) if party is None else np.asarray(party, bool)
    parts = round_polygons([poly])[0]
    if not parts:
        return None
    rings = max(parts, key=lambda p: (-encode.area2(p[0]), -p[0][0, 1], -p[0][0, 0]))
    return rings, np.concatenate(_transfer([c / 10 for c in rings], footprint_edges(poly), party, ()))


def cut_footprint(poly, party, spec, limit):
    """[D 6]: a footprint over `limit` in x or z → fragments cut along the quadrant lines;
    a fragment that still exceeds it is cut again half way between them. Cut edges are party."""
    party = np.zeros(len(footprint_edges(poly)), bool) if party is None else np.asarray(party, bool)
    todo, done, cell = [(poly, party)], [], spec.half
    while todo:
        nxt = []
        for g, f in todo:
            x0, z0, x1, z1 = g.bounds
            if x1 - x0 <= limit and z1 - z0 <= limit:
                done.append((g, f))
                continue
            parts, _, _, _ = clip_to_cells([g], _Unbounded(spec, g.bounds, cell), cell, 0)
            ed = footprint_edges(g)
            lines = [(0, spec.x_min + cell * k) for k in range(int((x0 - spec.x_min) // cell), int((x1 - spec.x_min) // cell) + 2)]
            lines += [(1, spec.z_min + cell * k) for k in range(int((z0 - spec.z_min) // cell), int((z1 - spec.z_min) // cell) + 2)]
            for part in parts:
                if part.area < 0.5:
                    continue
                rings = [shapely.get_coordinates(r)[:-1] for r in shapely.get_rings(part)]
                nxt.append((part, np.concatenate(_transfer(rings, ed, f, lines))))
        todo, cell = nxt, cell // 2
    return done


class _Unbounded:
    """Cell grid with the phase of the world's but covering any bounds."""

    def __init__(self, spec, b, cell):
        self.x_min = spec.x_min + cell * int((b[0] - spec.x_min) // cell)
        self.z_min = spec.z_min + cell * int((b[1] - spec.z_min) // cell)
        self.x_max = self.x_min + cell * (int((b[2] - self.x_min) // cell) + 1)
        self.z_max = self.z_min + cell * (int((b[3] - self.z_min) // cell) + 1)

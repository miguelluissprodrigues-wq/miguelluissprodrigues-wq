/**
 * The body generator: one smooth, closed shell lofted from profile, plan and section curves,
 * with wheel wells, greenhouse and open beds. Three-free.
 *
 * Lengths along the car are given as `n`, metres behind the nose; the car frame has
 * z = n − (wheelbase / 2 + overhangF). A section is a half ring of points from the middle of the
 * floor, round the side, to the middle of the top; it is mirrored for the left half.
 *
 * Body parameters (all metres; a curve is a list of [n, value], or a number):
 *   top      height of the centreline: bonnet, screen, roof, tail
 *   belt     height of the shoulder, where the side ends and the greenhouse starts
 *   sill     height of the lower edge
 *   plan     half width at the widest line, without the rounding of the ends
 *   front, rear   rounding of the ends: { depth, tip, p } in plan (`tip` = half width at the very
 *                 end, `p` = squareness), { topDepth, topTip }, { botDepth, botTip } in profile
 *   side     section of the side: [h, share of the half width], h = 0 sill … 1 shoulder
 *   ledge    how far the greenhouse stands inside the shoulder
 *   roof     half width of the roof; roofY the height at which it is reached
 *   crown    how much the top is lower at its edges than in the middle
 *   corner   radius between side windows and roof
 *   cavities [{ from, to, floor, inset }] open spaces: load bed, cockpit
 *   crease   share of the side's height where a line runs along it (`side` has the step there); rows of points follow it.
 *            `crease2`: a second, softer one above the sill
 *   dome     how much the middle of the bonnet stands above its edges: two lines run from the screen to the nose
 *   arch     gap between tyre and wheel arch; `arches: [front, rear]` switches them off
 */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

/** Monotone cubic through [x, y] points (no overshoot), sampled into a table. */
export function curve(points, length = 1) {
  if (typeof points === 'number') return () => points;
  const n = points.length;
  const d = [];
  const m = new Array(n).fill(0);
  for (let i = 0; i + 1 < n; i++) d.push((points[i + 1][1] - points[i][1]) / Math.max(points[i + 1][0] - points[i][0], 1e-6));
  for (let i = 1; i + 1 < n; i++) {
    const h0 = points[i][0] - points[i - 1][0]; const h1 = points[i + 1][0] - points[i][0];
    if (d[i - 1] * d[i] > 0) m[i] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]);
  }
  if (n > 1) { m[0] = d[0]; m[n - 1] = d[n - 2]; }
  return (x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0]; const t = (x - points[i][0]) / h;
    const t2 = t * t; const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * points[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * points[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/**
 * Sampling of the shell per level of detail. `step`: distance of the sections where the body curves,
 * `max` where it is straight to within `tol`.
 */
export const SHELL_DETAIL = {
  hero: {
    step: 0.075, max: 0.18, tol: 0.0003, ends: 12, arch: 22, side: [0, 0.05, 0.1, 0.18, 0.28, 0.4, 0.52, 0.62, 0.71, 0.78, 0.84, 0.89, 0.93, 0.965, 0.985, 1],
    glass: 4, corner: 6, top: [1, 0.92, 0.84, 0.8, 0.76, 0.72, 0.68, 0.64, 0.5, 0.33, 0.16, 0], wells: true, lines: true,
  },
  near: { step: 0.18, max: 0.45, tol: 0.0018, ends: 6, arch: 10, side: [0, 0.1, 0.3, 0.52, 0.72, 0.86, 0.95, 1], glass: 2, corner: 3, top: [1, 0.81, 0.74, 0.67, 0.34, 0], wells: true, lines: true },
  mid: { step: 0.36, max: 0.9, tol: 0.005, ends: 4, arch: 7, side: [0, 0.25, 0.6, 0.9, 1], glass: 1, corner: 1, top: [1, 0.5, 0], wells: true },
  far: { step: 1.2, ends: 2, arch: 0, side: null, glass: 1, corner: 0, top: [1, 0], wells: false },
};

const round = (d, depth, p) => {
  if (!depth || d >= depth) return 1;
  const u = 1 - d / depth;
  return (1 - u ** p) ** (1 / p);
};

/** Metres by which the edge of a part that opens may move to a row of corners that is there. */
const SNAP = 0.055;
const snapOf = (detail) => (detail === SHELL_DETAIL.mid ? 0.09 : SNAP);

export class Shell {
  /** @param {object} dims catalogue dimensions @param {object} body parameters above */
  constructor(dims, body) {
    this.dims = dims;
    this.body = body;
    this.z0 = -(dims.wheelbase / 2 + dims.overhangF);
    this.length = body.length ?? dims.length;
    this.c = {
      top: curve(body.top), belt: curve(body.belt), sill: curve(body.sill), plan: curve(body.plan ?? dims.width / 2),
      side: curve(body.side), ledge: curve(body.ledge ?? 0.05), crown: curve(body.crown ?? 0.04),
    };
    this.roofY = body.roofY ?? dims.height;
    this.archR = dims.wheelRadius + (body.arch ?? 0.046);
    const on = body.arches ?? [true, true];
    this.arches = [dims.overhangF, dims.overhangF + dims.wheelbase].filter((_, i) => on[i]);
    this._cache = new Map();
  }

  /** Curves of the section at `n`; `cav` = the cavity it cuts, if any. */
  section(n, cav = null) {
    const key = cav ? n + 1000 : n;
    let s = this._cache.get(key);
    if (s) return s;
    const { body, c } = this;
    const F = body.front; const R = body.rear; const L = this.length;
    const e = L - n;
    let P = c.plan(n);
    P = F.tip + (P - F.tip) * round(n, F.depth, F.p ?? 2.2);
    P = R.tip + (P - R.tip) * round(e, R.depth, R.p ?? 2.2);
    let yt = c.top(n);
    yt = F.topTip + (yt - F.topTip) * round(n, F.topDepth, F.topP ?? 2);
    yt = R.topTip + (yt - R.topTip) * round(e, R.topDepth, R.topP ?? 2);
    let yb = c.sill(n);
    yb = F.botTip + (yb - F.botTip) * round(n, F.botDepth, 2);
    yb = R.botTip + (yb - R.botTip) * round(e, R.botDepth, 2);
    const ys = clamp(c.belt(n), yb + 0.05, Math.max(yb + 0.06, yt - Math.min(c.crown(n), 0) - 0.02));   // a negative crown: raised wings
    const scale = P / (this.dims.width / 2);
    s = { n, P, yb, ys, yt, cav };
    s.xs = P * c.side(1);
    s.xB = Math.max(0.02, s.xs - c.ledge(n) * Math.min(1, scale));
    s.yB = ys + 0.012;
    s.xRoof = Math.min(s.xB, (body.roof ?? 0.6) * scale);
    if (cav) {
      s.xB = s.xs - cav.inset;
      s.yB = ys + 0.004;
      s.yt = cav.floor;
      s.crown = 0;
      s.xr = s.xB - 0.015;
      s.yr = cav.floor;
    } else {
      s.crown = Math.min(c.crown(n), 0.65 * Math.max(yt - ys, 0));
      s.yr = Math.max(yt - s.crown, s.yB + 0.003);
      if (s.crown >= 0 && s.yr > s.yt - s.crown) { s.yt = Math.max(yt, s.yr); s.crown = s.yt - s.yr; }   // no fold where top and shoulder meet
      s.xr = this.greenhouse(s, s.yr);
    }
    this._cache.set(key, s);
    return s;
  }

  /** Half width of the greenhouse at height `y`. */
  greenhouse(s, y) {
    const t = clamp((y - s.yB) / Math.max(this.roofY - s.yB, 0.05), 0, 1.05);
    return s.xB - (s.xB - s.xRoof) * t ** (this.body.tumble ?? 1.25);
  }

  /** Half width of the body side at height `y`. */
  side(s, y) {
    return s.P * this.c.side(clamp((y - s.yb) / (s.ys - s.yb), 0, 1));
  }

  /** Outer half width at (n, y), side or greenhouse; the place of anything fixed to the flank. */
  sideX(n, y) {
    const s = this.section(n);
    return y <= s.ys ? this.side(s, y) : this.greenhouse(s, Math.min(y, s.yr));
  }

  /** Height of the bonnet's middle above its edges at `n`. */
  dome(n) {
    const { screen, dome = 0 } = this.body;
    if (!dome || !screen || n < 0.12 || n > screen[0] - 0.02) return 0;
    const ease = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
    return dome * ease((n - 0.12) / 0.5) * ease((screen[0] - 0.02 - n) / 0.16);
  }

  /** Height of the upper surface of section `s` at half width `a`, up to its edge. */
  crownY(s, a) {
    const t = a / s.xr;
    const y = s.yt - s.crown * t * t;
    if (t > 0.7) return y;
    const h = s.cav ? 0 : (s.dome ??= this.dome(s.n));
    const u = clamp((0.7 - t) / 0.08, 0, 1);
    return h ? y + h * u * u * (3 - 2 * u) : y;
  }

  /** Height of the upper surface at (x, n). */
  topY(x, n) {
    const s = this.section(n);
    const a = Math.abs(x);
    return a <= s.xr ? this.crownY(s, a) : lerp(s.yr, s.ys, clamp((a - s.xr) / Math.max(s.xs - s.xr, 1e-3), 0, 1));
  }

  inside(x, y, n) {
    if (n < 0 || n > this.length) return false;
    const s = this.section(n);
    const a = Math.abs(x);
    if (y < s.yb) return false;
    if (y <= s.ys) return a <= this.side(s, y);
    return y <= s.yr ? a <= this.greenhouse(s, y) : a <= s.xr && y <= this.crownY(s, a);
  }

  /** From an inside point along a unit direction in (x, y, n) to the surface. */
  cast(x, y, n, dx, dy, dn, max = 2.4) {
    let a = 0;
    let b = max;                                              // the body is convex along such a line
    for (let i = 0; i < 14; i++) {                            // to a twentieth of a millimetre: less shows in what a bumper mirrors
      const m = (a + b) / 2;
      if (this.inside(x + dx * m, y + dy * m, n + dn * m)) a = m;
      else b = m;
    }
    return a;
  }

  /**
   * The outline of an end seen from above at height `y`: from the centreline out to the right and
   * round the corner. `at(a)` → [x, n, outward x, outward n] at arc length `a` ≥ 0.
   */
  outline(end, y) {
    const key = end + y.toFixed(3);
    this._outlines ??= new Map();
    let o = this._outlines.get(key);
    if (o) return o;
    const f = end === 'front';
    const back = Math.min(0.9, this.length * 0.3);
    const cn = f ? back : this.length - back;
    const pts = [];
    for (let i = 0; i <= 56; i++) {
      const t = (i / 56) * 1.75;
      const dx = Math.sin(t); const dn = f ? -Math.cos(t) : Math.cos(t);
      const r = this.cast(0, y, cn, dx, 0, dn);
      pts.push([dx * r, cn + dn * r]);
    }
    const len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    o = (a) => {
      let i = 0;
      while (i < pts.length - 2 && a > len[i + 1]) i++;
      const t = clamp((a - len[i]) / Math.max(len[i + 1] - len[i], 1e-6), 0, 1);
      // The direction of the outline, blended from point to point: steps in it would show in what a bumper mirrors.
      const [a0, a1, b0, b1] = [pts[Math.max(i - 1, 0)], pts[i + 1], pts[i], pts[Math.min(i + 2, pts.length - 1)]];
      const tx = lerp(a1[0] - a0[0], b1[0] - b0[0], t); const tn = lerp(a1[1] - a0[1], b1[1] - b0[1], t);
      const l = Math.hypot(tx, tn) || 1;
      const s = f ? 1 : -1;
      return [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t), (s * tn) / l, (-s * tx) / l];
    };
    this._outlines.set(key, o);
    return o;
  }

  /** Point on an end at arc length `a` (right positive) and height `y`, pushed out by `off`. */
  endPoint(end, yRef, a, y, off) {
    const [px, pn, ox, on] = this.outline(end, yRef)(Math.abs(a));
    const back = 0.35;
    const cx = Math.max(px - ox * back, 0);
    const k = ox > 1e-4 ? Math.min(back, (px - cx) / ox) : back;
    const r = this.cast(px - ox * k, y, pn - on * k, ox, 0, on, 0.9) + off;
    const x = px - ox * k + ox * r; const n = pn - on * k + on * r;
    return [a < 0 ? -x : x, y, n + this.z0];
  }

  /** Point of a flank (right side) at (n, y), pushed out by `off`. */
  sidePoint(n, y, off) {
    return [this.sideX(n, y) + off, y, n + this.z0];
  }

  topPoint(x, n, off) {
    return [x, this.topY(x, n) + off, n + this.z0];
  }

  // --- mesh ----------------------------------------------------------------------------

  /** Where the sections are taken. */
  stations(detail) {
    const { body, length: L, archR } = this;
    const list = [];
    const add = (n, o = {}) => { if (n >= 0 && n <= L) list.push({ n, fixed: true, cav: null, arch: 0, ...o }); };
    add(0); add(L);
    const ends = (depth, at, s) => {
      for (let i = 1; i <= detail.ends; i++) add(at + s * depth * (i / detail.ends) ** 2, { fixed: false });
    };
    ends(Math.max(body.front.depth, body.front.topDepth, 0.1), 0, 1);
    ends(Math.max(body.rear.depth, body.rear.topDepth, 0.1), L, -1);
    if (detail.wells) for (const n of body.cuts ?? []) add(n);
    if (!detail.wells) {                                      // the highest point of the roof
      let high = 0;
      for (let i = 1; i < 60; i++) if (this.c.top((L * i) / 60) > this.c.top((L * high) / 60) + 1e-6) high = i;
      add((L * high) / 60);
    }
    const w = body.windows ?? [];
    const side = detail.wells || w.length < 2 ? w : [[w[0][0], w[w.length - 1][1]]];   // far: one band of glass
    for (const r of [body.screen, body.backlight, ...side]) if (r) { add(r[0]); add(r[1]); }
    if (detail.arch) {
      for (const cn of this.arches) {
        add(cn - archR, { order: -1 });
        for (let i = 0; i <= detail.arch; i++) {
          const t = (i / detail.arch) * Math.PI;
          add(cn - archR * Math.cos(t), { arch: this.dims.wheelRadius + archR * Math.sin(t), order: 0 });
        }
        add(cn + archR, { order: 1 });
      }
    }
    for (const cav of body.cavities ?? []) {
      add(cav.from, { order: -2 }); add(cav.from, { cav, order: 2 });
      add(cav.to, { cav, order: -2 }); add(cav.to, { order: 2 });
    }
    list.sort((a, b) => a.n - b.n || (a.order ?? 0) - (b.order ?? 0));
    // Everything between the ends of an arch or a cavity belongs to it.
    const out = [];
    for (const s of list) {
      if (detail.arch && !s.arch) {
        const cn = this.arches.find((c) => Math.abs(s.n - c) < archR - 1e-6);
        if (cn !== undefined) s.arch = this.dims.wheelRadius + Math.sqrt(archR ** 2 - (s.n - cn) ** 2);
      }
      if (!s.cav) s.cav = (body.cavities ?? []).find((c) => s.n > c.from + 1e-6 && s.n < c.to - 1e-6) ?? null;
      const last = out[out.length - 1];
      const near = last && s.n - last.n < (detail.step > 1 ? 0.12 : 0.016);
      if (near && !s.fixed) continue;
      if (near && last.fixed === false) out.pop();
      const prev = out[out.length - 1];
      if (prev && s.n - prev.n > detail.step * 1.3) {
        const k = this._spans(prev.n, s.n, prev.cav && s.cav ? s.cav : null, detail);
        for (let i = 1; i < k; i++) {
          const n = lerp(prev.n, s.n, i / k);
          out.push({ n, arch: prev.arch && s.arch ? this._archY(n) : 0, cav: (body.cavities ?? []).find((c) => n > c.from && n < c.to) ?? null, fixed: false });
        }
      }
      out.push(s);
    }
    // The front door is a part of its own: a row of corners that stands anywhere near its edges is moved on to them.
    if (detail.wells && body.doors?.[0] && !body.bus) for (const e of [body.doors[0].n0, body.doors[0].n1]) {
      if (out.some((o) => Math.abs(o.n - e) < 0.004)) continue;
      const free = (o, j) => !o.fixed && !o.arch && !o.cav && out[j - 1]?.n < e - 0.012 && out[j + 1]?.n > e + 0.012; let best = -1;
      out.forEach((o, j) => { if (free(o, j) && (best < 0 || Math.abs(o.n - e) < Math.abs(out[best].n - e))) best = j; });
      if (best >= 0 && Math.abs(out[best].n - e) < 0.2) out[best].n = e;
      else if (!out.some((o) => Math.abs(o.n - e) < snapOf(detail))) out.splice(out.findIndex((o) => o.n > e), 0, { n: e, fixed: true, cav: null, arch: 0 });     // else the edge goes to the row that is there: `snap`
    }
    return out;
  }

  /** Into how many parts the stretch from `a` to `b` is cut: fewer where the body hardly bends. */
  _spans(a, b, cav, { step, max = 0, tol }) {
    const most = Math.round((b - a) / step);
    if (!max) return most;
    const keys = ['P', 'yb', 'ys', 'yt', 'xB', 'xr', 'yr'];
    for (let k = Math.max(1, Math.ceil((b - a) / max - 0.01)); k < most; k++) {
      let error = 0;
      for (let i = 0; i < k && error <= tol; i++) {
        const n0 = lerp(a, b, i / k); const n1 = lerp(a, b, (i + 1) / k);
        const [p, q, m] = [n0, n1, (n0 + n1) / 2].map((n) => this.section(n, cav));
        for (const key of keys) error = Math.max(error, Math.abs(m[key] - (p[key] + q[key]) / 2));
      }
      if (error <= tol) return k;
    }
    return most;
  }

  _archY(n) {
    const cn = this.arches.find((c) => Math.abs(n - c) < this.archR);
    return cn === undefined ? 0 : this.dims.wheelRadius + Math.sqrt(this.archR ** 2 - (n - cn) ** 2);
  }

  /** Heights 0…1 of the rows of the side: those of the level, and two close ones along the crease. */
  _sideRows(detail) {
    const { crease: c, crease2: d } = this.body;
    if (!c) return detail.side;
    const key = c + 10 * (d ?? 0);
    const known = (detail.rows ??= new Map()).get(key);
    if (known) return known;
    let rows;
    if (detail.lines) {
      rows = [...detail.side.filter((h) => Math.abs(h - c) > 0.045), c - 0.02, c + 0.02];
      if (d) rows = [...rows.filter((h) => Math.abs(h - d) > 0.09), ...(detail.step < 0.1 ? [d - 0.045, d, d + 0.045] : [d, d + 0.045])];
    } else {                                                  // a coarse side still reaches its widest line
      const wide = c + 0.02;
      const near = detail.side.slice(1, -1).reduce((a, h) => (Math.abs(h - wide) < Math.abs(a - wide) ? h : a));
      rows = detail.side.map((h) => (h === near ? wide : h));
    }
    rows.sort((a, b) => a - b);
    detail.rows.set(key, rows);
    return rows;
  }

  /** Points [x, y] of the half ring, with the row names in `this.rows`. */
  ring(st, detail) {
    const s = this.section(st.n, st.cav);
    const pts = [];
    const rows = [];
    const put = (x, y, row) => { pts.push([Math.max(x, 0), y]); rows.push(row); };
    const yl = Math.min(Math.max(s.yb, st.arch || 0), s.ys - 0.04);
    const xl = this.side(s, yl);
    const rear = st.n > this.length / 2;
    const track = rear ? this.dims.trackR : this.dims.trackF;
    const xin = Math.min(track / 2 - this.dims.wheelWidth / 2 - (rear ? 0.05 : 0.13), xl * 0.8);
    put(0, s.yb, 'floor');
    if (detail.wells) {
      put(xin, s.yb, 'well');
      put(xin, yl, 'well');
      put(Math.max(xl - 0.02, xin), yl, 'lip');
    }
    if (!detail.wells) this.widest ??= Math.max(0.2, [...Array(20).keys()].reduce((a, i) => (this.c.side(i / 20) > this.c.side(a) + 1e-9 ? i / 20 : a), 0));
    const sides = detail.wells ? this._sideRows(detail) : [0, this.widest, 1];
    const edge = detail.wells ? this.body.clad ?? 0 : 0;                         // the second row follows the edge of the cladding
    for (const h of sides) {
      const even = h === sides[1] && edge > s.yb ? edge : lerp(s.yb, s.ys, h);
      const y = h === 0 ? yl : Math.max(yl, h > sides[1] ? Math.max(even, edge) : even);
      put(this.side(s, y), y, 'side');
    }
    rows[rows.length - 1] = 'ledge';
    put(s.xB, s.yB, 'seal');
    // Up the greenhouse (or down into the cavity).
    const down = Boolean(s.cav);
    const height = s.yr - s.yB;
    const rc = Math.min(this.body.corner ?? 0.07, 0.45 * Math.abs(height));
    const y1 = down ? s.yr + rc : s.yr - rc;
    const gx = (y) => (down ? lerp(s.xB, s.xr, (y - s.yB) / height) : this.greenhouse(s, y));
    const margin = Math.min(0.018, 0.2 * Math.abs(y1 - s.yB)) * Math.sign(y1 - s.yB);
    const cap = this.body.glassTop;                           // windows end below the roof: a row at that height
    const cells = cap ? Math.max(detail.glass, 2) : detail.glass;
    for (let i = 0; i <= cells; i++) {
      const y = cap && i < cells ? lerp(s.yB + margin, Math.max(Math.min(cap, y1 - 2 * margin), s.yB + margin), i / (cells - 1)) : lerp(s.yB + margin, y1 - margin, i / cells);
      put(gx(y), y, i < cells ? 'glass' : 'frame');
    }
    const x2 = Math.max(s.xr - rc * 1.15, s.xr * 0.5);
    const topAt = (x) => this.crownY(s, x);
    if (detail.corner) {
      const a = [gx(y1), y1]; const m = [s.xr, s.yr]; const b = [x2, topAt(x2)];
      for (let i = 0; i <= detail.corner; i++) {
        const t = i / detail.corner; const u = 1 - t;
        put(u * u * a[0] + 2 * u * t * m[0] + t * t * b[0], u * u * a[1] + 2 * u * t * m[1] + t * t * b[1], i < detail.corner ? 'corner' : 'edge');
      }
    } else put(x2, topAt(x2), 'edge');
    const x3 = Math.max(x2 - 0.02, x2 * 0.9);
    for (const t of detail.top) put(x3 * t, topAt(x3 * t), 'top');
    this.rows = rows;
    return pts;
  }

  /**
   * The row of corners nearest to `n` at a level: an edge that opens has to lie on one. @param {string} level @param {number} n metres from the nose
   */
  snap(level, n) {
    let best = n; let least = snapOf(SHELL_DETAIL[level]);
    for (const s of this.stations(SHELL_DETAIL[level])) { const d = Math.abs(s.n - n); if (!s.cav && !s.arch && d < least) { least = d; best = s.n; } }
    return best;
  }

  /**
   * Build the shell into a builder; a generator that yields now and then.
   * @param {import('./mesh.js').Builder} b
   * @param {'near'|'mid'|'far'} level
   * @param {(row: string, n0: number, n1: number, y: number, cav: boolean) => object} pick style of a cell
   */
  * buildSteps(b, level, pick) {
    const detail = SHELL_DETAIL[level];
    const st = this.stations(detail);
    const chunk = b.chunk(level === 'far' ? 50 : detail.lines ? 66 : 46);   // close by, the creases have rows of their own: smoothed over them
    chunk.skin = true;
    const rings = [];
    for (const s of st) { rings.push(this.ring(s, detail)); if (rings.length % 12 === 0) yield; }
    const rows = this.rows;
    const m = rows.length;
    // Place on a pane, for the shader: across and up a screen, or up a side window.
    const panes = [this.body.screen, this.body.backlight].filter(Boolean);
    const first = rows.indexOf('top');
    for (const side of [1, -1]) {
      yield;
      const ids = rings.map((r, j) => {
        const { n } = st[j]; const { yB, yr } = this.section(n, st[j].cav);
        const pane = panes.find((p) => n > p[0] - 1e-6 && n < p[1] + 1e-6);
        const t = pane && (n - pane[0]) / (pane[1] - pane[0]);
        const lower = pane === this.body.backlight ? 1 - t : t;
        return r.map(([x, y]) => (pane ? chunk.v(side * x, y, n + this.z0, x / r[first][0], lower, 1) : chunk.v(side * x, y, n + this.z0, 0, clamp((y - yB) / Math.max(yr - yB, 0.01), 0, 1), 0)));
      });
      const quad = (p, q, r, t, s) => (side > 0 ? chunk.quad(p, q, r, t, s) : chunk.quad(p, t, r, q, s));
      yield;
      for (let j = 0; j + 1 < st.length; j++) {
        if (j % 16 === 15) yield;
        const cav = Boolean(st[j].cav && st[j + 1].cav) || (st[j].n === st[j + 1].n && Boolean(st[j].cav || st[j + 1].cav));
        for (let i = 0; i + 1 < m; i++) {
          const s = pick(rows[i], st[j].n, st[j + 1].n, (rings[j][i][1] + rings[j][i + 1][1] + rings[j + 1][i][1] + rings[j + 1][i + 1][1]) / 4, cav, side);
          quad(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i], s);
        }
      }
      for (const j of [0, st.length - 1]) {             // flat ends, bridged to the centreline
        const front = j === 0;
        const flat = rows.findIndex((r) => r === 'corner' || r === 'edge');
        const mid = rings[j].map(([, y]) => chunk.v(0, y, st[j].n + this.z0));
        for (let i = 0; i + 1 < m; i++) {
          const s = pick('cap', st[j].n, st[j].n, (rings[j][i][1] + rings[j][i + 1][1]) / 2, false);
          if (i >= flat) {                              // the last strips below the edge would be slivers: a fan instead
            const [p, q] = front ? [ids[j][i + 1], ids[j][i]] : [ids[j][i], ids[j][i + 1]];
            if (side > 0) chunk.tri(mid[flat], p, q, s); else chunk.tri(mid[flat], q, p, s);
          } else if (front) quad(mid[i], mid[i + 1], ids[j][i + 1], ids[j][i], s);
          else quad(ids[j][i], ids[j][i + 1], mid[i + 1], mid[i], s);
        }
      }
    }
  }
}

/**
 * Stations, market, casino, hotels, hospitals, the shopping centre and the circuit. Generic buildings of their kind: the lettering
 * says what they are and nothing else (DESIGN 0).
 */
import { C, KIND, L, look } from './looks.js';
import { area, edge, frontEdge, inside, on, outlineDistance, rect, safeInset, simplify } from './shape.js';
import { door, doubleDoor, facades, lantern, parapetRoof, pot, quiet, railing, storeys, tiledRoof } from './parts.js';
import { SIGNS } from './signs.js';

/** Turn of a frame whose −z looks out of an edge. */
const facing = (e) => Math.atan2(e.nx, -e.nz);

/** Floor level at an edge: the ground before it, never under the base. */
const levelAt = (s, e, out = 1) => Math.max(s.ground.at(...on(e, e.l / 2, out)), 0);

/** Flat canopy on slim posts over an entrance; the present frame stands on the wall, front to −z. */
function porch(k, w, d, h, { roof = L.paintWhite, posts = true, light = true } = {}) {
  k.box(roof, 0, h, -d / 2, w, 0.22, d, { base: look(KIND.PLAIN, '#e9e5da') });
  if (posts) for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) k.tube(L.zinc, x, -0.3, -d + 0.25, 0.09, 0.09, h + 0.3, 8, { cap: null });
  if (light && k.detail) {
    const n = Math.max(1, Math.round(w / 5));
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * w;
      quiet(k, () => k.box(L.lamp, x, h - 0.04, -d / 2, 0.5, 0.05, 0.5, { base: L.lamp }));
      k.glow(x, h - 0.25, -d / 2, { size: 1.8, strength: 1.6 });
    }
  }
}

/** Letters standing on a roof or canopy: bare letters both ways on a slim frame. */
function skySign(k, sign, y, h, light = 200) {
  const w = h * sign.ratio;
  k.board(sign, 0, y + h / 2 + 0.25, 0, w, h, { light });
  quiet(k, () => {
    k.box(L.iron, 0, y + 0.12, 0.1, w, 0.08, 0.08);
    k.box(L.iron, 0, y + h * 0.95, 0.1, w, 0.06, 0.06);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 4) k.rod(L.iron, [x, y - 0.2, 0.55], [x, y + h, 0.1], 0.07);
  });
}

/** A stretch of an edge from a to b metres along it, as an edge. */
const stretch = (e, a, b) => ({ ...e, p: on(e, a), q: on(e, b), l: b - a });

/** Station hall: one storey, arched openings, stone trims, a hipped tile roof, a clock gable over the entrance and the name boards. */
export const station = (name) => function* (k, s) {
  const { H } = s;
  const ring = s.rings[0];
  const wall = look(KIND.PLAIN, '#f4efe2', { seed: s.seed });
  const f = frontEdge(ring, 10);
  const e = edge(ring, f);
  s.enter(e);
  const y0 = Math.max(Math.min(s.ground.max, H - 4), 0);
  // The long side towards the platforms has its name and a door too.
  let far = -1;
  ring.forEach((_, i) => { const d = edge(ring, i); if (i !== f && d.nz > 0.7 && !s.party[0][i] && (far < 0 || d.l > edge(ring, far).l)) far = i; });
  /** Size of the door in the middle of an edge, or null where the ground leaves no room for one. */
  const doorway = (i) => {
    const d = edge(ring, i);
    const y = levelAt(s, d, 0.6);
    const h = Math.min(2.7, H - y - 0.55);
    return (i === f || i === far) && d.l > 3 && h > 1.95 ? { y, w: Math.min(2.1, d.l - 1.2), h } : null;
  };
  /** An edge without its doorway: one stretch, or one on each side. */
  const beside = (i) => {
    const d = edge(ring, i);
    const way = doorway(i);
    return way ? [stretch(d, 0, d.l / 2 - way.w / 2 - 0.5), stretch(d, d.l / 2 + way.w / 2 + 0.5, d.l)] : [d];
  };
  const windows = { y0, n: 1, h: Math.min(H - y0 - 0.5, 4.2), top: H, pattern: 'arched', bay: 3.3, margin: 0.8, wall };
  for (let i = 0; i < ring.length; i++) {
    const d = edge(ring, i);
    if (s.party[0][i] && i !== f) { k.wall(wall, d.p, d.q, -0.6, H); continue; }
    beside(i).forEach((b, j) => storeys(k, b, { ...windows, seed: s.seed + i * 7 + j * 3 }));
    const way = doorway(i);
    if (!way) continue;
    const half = way.w / 2 + 0.5;
    k.wall(wall, on(d, d.l / 2 - half), on(d, d.l / 2 + half), -0.6, H);
    const p = on(d, d.l / 2, 0.02);
    k.pushFrame(p[0], way.y, p[1], facing(d));
    doubleDoor(k, 0, 0, way.w, way.h);
    k.popFrame();
  }
  yield;
  if (k.detail) {
    quiet(k, () => {
      k.band(L.trim, ring, H - 0.35, H, 0.14);
      const dado = look(KIND.AZULEJO, '#eef0ec');
      for (let i = 0; i < ring.length; i++) {
        if (s.party[0][i]) continue;
        for (const d of beside(i)) {                 // a dado of tiles between the openings
          if (d.l < 0.6) continue;
          const n = Math.round((d.l - 1.6) / 3.3);
          const w = (d.l - 1.6) / Math.max(n, 1);
          for (let j = 0; j <= n; j++) {
            const at = 0.8 + j * w;
            const a = n ? Math.max(0, at - w / 2 + 0.95) : 0;
            const b = n ? Math.min(d.l, at + w / 2 - 0.95) : d.l;
            if (b - a > 0.25) k.wall(dado, on(d, a, 0.03), on(d, b, 0.03), y0 - 0.2, y0 + 1.25, [0, 0, b - a, 1.45]);
          }
        }
      }
    });
  }
  yield;
  tiledRoof(k, s.rings, H, { pitch: 0.46, over: 0.7, maxRise: 4.2, still: s.party, wall });
  yield;
  const m = on(e, e.l / 2, 0.03);
  k.pushFrame(m[0], 0, m[1], facing(e));
  const w = Math.min(e.l * 0.5, name === 'cascais' ? 9 : 5.2);
  if (e.l > 9) {
    k.prism(wall, rect(0, 0.3, w, 0.8), H - 0.6, H + 1.5, { cap: L.trim });
    k.gable(L.tile, 0, H + 1.5, 0.3, w, 0.8, w * 0.2, { over: 0.25, wall });
    k.board(SIGNS.clock, 0, H + 1.5 + w * 0.045, -0.16, Math.min(1.3, w * 0.2), Math.min(1.3, w * 0.2), { light: 60 });
  }
  const sign = SIGNS[name];
  const bw = Math.min(w * 0.94, 5.6);
  const g = levelAt(s, e);
  const canopy = g < H - 3.4;
  const onIt = e.l <= 9 && canopy;                   // a small front has its name on the edge of the canopy, clear of the eaves
  k.board(sign, 0, e.l > 9 ? H + 0.55 : onIt ? g + Math.min(3.1, H - g - 0.9) + 0.11 : H - 0.75, onIt ? -2.02 : -0.2, bw, bw / sign.ratio, { light: 55, back: L.iron });
  if (canopy) {
    k.pushFrame(0, g, 0, 0);
    porch(k, Math.min(e.l * 0.6, 8), 1.9, Math.min(3.1, H - g - 0.9), { roof: look(KIND.PAINT, '#e9e6dc') });
    k.popFrame();
  }
  k.popFrame();
  if (far >= 0) {
    const d = edge(ring, far);
    const p = on(d, d.l / 2, 0.06);
    const b = Math.min(d.l * 0.6, 4.2);
    k.board(sign, p[0], H - 0.8, p[1], b, b / sign.ratio, { turn: facing(d), light: 50, back: L.iron });
  }
};

/** Market hall: white arcades, tiled hips round a glazed lantern roof. */
export function* market(k, s) {
  const { H } = s;
  const wall = look(KIND.PLAIN, '#f6f2e7', { seed: 4 });
  const ring = simplify(s.rings[0], 0.3, 0.02);
  const eave = Math.max(H - 2.6, s.ground.max + 3);
  facades(k, ring, null, { y0: Math.max(eave - 4.3, 0), n: 1, h: 4.0, top: eave, pattern: 'arched', bay: 4.1, margin: 1.2, wall, seed: 8 });
  yield;
  if (k.detail) quiet(k, () => k.band(L.trim, ring, eave - 0.35, eave, 0.16));
  const inner = safeInset(ring, 9);
  const rise = 2.6;
  // A ring of tiled slopes, then the raised hall with its strip of windows.
  for (let i = 0; i < ring.length; i++) {
    const [a, b, c, d] = [ring[i], ring[(i + 1) % ring.length], inner[(i + 1) % ring.length], inner[i]];
    k.face(L.tile, [[a[0], eave, a[1]], [b[0], eave, b[1]], [c[0], eave + rise, c[1]]]);
    if (Math.hypot(c[0] - d[0], c[1] - d[1]) > 0.05) k.face(L.tile, [[a[0], eave, a[1]], [c[0], eave + rise, c[1]], [d[0], eave + rise, d[1]]]);
    const e = edge(ring, i);
    const [o, q] = [on(e, 0, 0.45), on(e, e.l, 0.45)];
    k.sheet(L.tile, [[o[0], eave - 0.14, o[1]], [q[0], eave - 0.14, q[1]], [b[0], eave, b[1]], [a[0], eave, a[1]]]);
  }
  yield;
  const strip = safeInset(inner, 0.4);
  const top = eave + rise + 1.7;
  for (let i = 0; i < strip.length; i++) storeys(k, edge(strip, i), { foot: eave + rise - 0.4, y0: eave + rise, n: 1, h: 1.6, top, pattern: 'ribbon', bay: 3, margin: 0.4, wall, seed: i });
  tiledRoof(k, [strip], top, { pitch: 0.3, over: 0.6, maxRise: 3, wall });
  yield;
  const e = edge(ring, frontEdge(ring));
  s.enter(e);
  const p = on(e, e.l / 2, 0.02);
  const g = levelAt(s, e);
  k.pushFrame(p[0], 0, p[1], facing(e));
  k.prism(wall, rect(0, 0.4, 11, 1), g - 0.6, eave + 1.6, { cap: L.trim });
  k.gable(L.tile, 0, eave + 1.6, 0.4, 11, 1, 1.8, { over: 0.3, wall });
  k.pushFrame(0, 0, -0.1, 0);                        // on the face of the front, not in it
  for (const x of [-3.4, 0, 3.4]) door(k, x, g, 2.4, 3.7, { arch: true, leaf: L.glass, f: 0.28, out: 0.16 });
  k.popFrame();
  k.board(SIGNS.market, 0, Math.min(eave + 0.55, g + 5.3), -0.2, 6.6, 6.6 / SIGNS.market.ratio, { light: 30 });
  if (k.detail) for (const x of [-1.7, 1.7]) lantern(k, x, g + 2.7, -0.42);
  k.popFrame();
}

/**
 * Slab building with a flat roof: rows of windows, floor bands, a set-back top, a glazed ground floor and an entrance.
 * The base of hotels and hospitals.
 */
export const slab = ({
  storey = 3.2, pattern = 'balcony', bay = 3.6, wall = '#f2efe8', balconies = false, bands = false, sign = null, second = null, signHeight = 1.8,
  roof = 'flat', ground = 'curtain', signAt = 'roof', awnings = null,
} = {}) => function* (k, s) {
  const { H } = s;
  const paint = look(KIND.PLAIN, wall, { seed: s.seed });
  const outer = simplify(s.rings[0], 0.3, 0.02);
  const rings = [outer, ...s.rings.slice(1)];
  const f = frontEdge(outer, 25);
  const top = H - (roof === 'flat' ? 0.9 : 0.4);
  const n = Math.max(1, Math.floor((top - Math.min(levelAt(s, edge(outer, f)), H * 0.5) - 3.9) / storey));
  const y0 = top - n * storey;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const e = edge(ring, i);
      const g = levelAt(s, e, 0.6);
      const low = Math.max(0, Math.ceil((g - y0 + 0.4) / storey));                 // storeys behind the hill
      storeys(k, e, { foot: y0 + low * storey - 0.01, y0: y0 + low * storey, n: Math.max(0, n - low), h: storey, top, pattern, bay, margin: 0.5, wall: paint, seed: s.seed + i * 5 });
      if (!low) storeys(k, e, { foot: -0.8, y0: Math.min(g, y0 - 2.6), n: 1, h: Math.max(2.4, y0 - 0.35 - Math.min(g, y0 - 2.6)), top: y0, pattern: ground, bay: bay * 0.8, margin: 0.4, wall: paint, seed: i });
      else if (y0 + low * storey > 0) k.wall(paint, e.p, e.q, -0.8, y0 + low * storey - 0.01);
      if (e.l > 5 && (balconies || bands)) {
        const slab_ = look(KIND.PAINT, balconies ? '#f4f2ec' : '#e8e6df');
        const out = balconies ? 1.15 : 0.18;
        const [a, b] = balconies ? yield* clearRun(s, e, out + 0.25) : [0, e.l];
        const was = k.cast;
        k.cast = balconies && k.detail > 0;
        for (let j = low; j <= n - (balconies ? 1 : 0) && b - a > 2; j++) {
          const y = y0 + j * storey;
          const t = balconies ? 0.16 : 0.34;
          const [p, q] = [on(e, a, out), on(e, b, out)];
          k.wall(slab_, p, q, y - t, y);
          k.face(slab_, [[p[0], y, p[1]], [q[0], y, q[1]], [on(e, b)[0], y, on(e, b)[1]], [on(e, a)[0], y, on(e, a)[1]]]);
          k.face(slab_, [[q[0], y - t, q[1]], [p[0], y - t, p[1]], [on(e, a)[0], y - t, on(e, a)[1]], [on(e, b)[0], y - t, on(e, b)[1]]]);
          if (balconies) {
            const rail = look(KIND.GLASS, '#9fb8bd');
            k.wall(rail, on(e, a, out - 0.03), on(e, b, out - 0.03), y, y + 0.95);
            quiet(k, () => {
              if (k.detail) k.wall(L.zinc, on(e, a, out), on(e, b, out), y + 0.95, y + 1.02);
              for (const [u, v] of [[on(e, a), p], [q, on(e, b)]]) k.wall(slab_, u, v, y - t, y + 0.95);
              if (k.detail > 1) {
                const m = Math.max(1, Math.round((b - a) / (bay * 2)));
                for (let i2 = 1; i2 < m; i2++) {         // screens between the balconies
                  const u = a + ((b - a) * i2) / m;
                  const [v, w] = [on(e, u), on(e, u, out - 0.05)];
                  k.sheet(paint, [[v[0], y, v[1]], [w[0], y, w[1]], [w[0], y + storey - 0.3, w[1]], [v[0], y + storey - 0.3, v[1]]]);
                }
              }
            });
          }
        }
        k.cast = was;
      }
      if (awnings && k.detail > 1 && e.l > 6) {
        const cloth = look(KIND.PLAIN, awnings);
        const m = Math.round((e.l - 1) / bay);
        const w = (e.l - 1) / m;
        quiet(k, () => {
          for (let j = low; j < n; j++) {
            for (let c = 0; c < m; c++) {
              const [u, v] = [0.5 + (c + 0.5) * w - 0.8, 0.5 + (c + 0.5) * w + 0.8];
              const y = y0 + (j + 1) * storey - 0.35;
              const [a, b, c2, d] = [on(e, u, 0.75), on(e, v, 0.75), on(e, v, 0.03), on(e, u, 0.03)];
              k.sheet(cloth, [[a[0], y - 0.55, a[1]], [b[0], y - 0.55, b[1]], [c2[0], y, c2[1]], [d[0], y, d[1]]]);
            }
          }
        });
      }
      yield;
    }
  }
  if (roof === 'hip') tiledRoof(k, rings, top, { pitch: 0.42, over: 0.6, maxRise: 4, wall: paint });
  else {
    parapetRoof(k, rings, top, 0.9, { wall: paint, coping: L.paintWhite, t: 0.35 });
    yield;
    // Plant rooms and lift heads.
    let done = 0;
    for (let i = 0; i < 40 && done < (k.detail ? 7 : 2); i++) {
      const x = (((s.seed * 31 + i * 47) % 100) / 100 - 0.5) * s.w * 0.9;
      const z = (((s.seed * 17 + i * 71) % 100) / 100 - 0.5) * s.d * 0.9;
      const w = done < 2 ? 5.5 : 2.2 + (i % 3);
      const box = rect(x, z, w, w * 0.7);
      if (!box.every((p) => inside(outer, p[0], p[1]) && outlineDistance(outer, p[0], p[1]) > 2 && rings.slice(1).every((h) => !inside(h, p[0], p[1])))) continue;
      k.prism(done < 2 ? paint : L.zinc, box, top, top + (done < 2 ? 2.9 : 1.4), { cap: L.gravel });
      done++;
    }
  }
  yield;
  const e = edge(outer, f);
  s.enter(e);
  const m = on(e, e.l / 2, 0.02);
  const g = levelAt(s, e);
  k.pushFrame(m[0], 0, m[1], facing(e));
  k.pushFrame(0, g, 0, 0);
  const ph = Math.min(3.4, Math.max(2.8, y0 - g - 0.4));
  const pw = Math.min(e.l * 0.6, 12);
  const pd = room(s, e, pw, 4);
  porch(k, pw, pd, ph);
  k.box(look(KIND.GLASS, C.glass, { a: 60 }), 0, 0, 0.02, Math.min(e.l * 0.5, 6), ph - 0.2, 0.1);
  k.pushFrame(0, 0, -0.04, 0);
  doubleDoor(k, 0, 0, 2.2, 2.35, { leaf: L.zinc, frame: L.iron, f: 0.09 });
  k.popFrame();
  if (second) k.board(second, 0, ph + 0.7, -pd - 0.05, second.ratio * 0.9, 0.9, { light: 90, back: L.iron });
  if (k.detail > 1) for (const x of [-1, 1]) pot(k, x * Math.min(e.l * 0.28, 3.6), 0, -0.7, { r: 0.36, h: 0.6 });
  k.popFrame();
  if (sign) {
    if (signAt === 'roof') {
      k.pushFrame(0, 0, 0.7, 0);
      skySign(k, sign, H, signHeight);
      k.popFrame();
    } else k.board(sign, 0, top - signHeight * 0.75, -0.24, signHeight * sign.ratio, signHeight, { light: 110, back: L.zinc });
  }
  k.popFrame();
};

/** The casino: broad low slabs one above the other, a glazed front to the gardens, lit eaves. */
export function* casino(k, s) {
  const { H } = s;
  const ring = simplify(s.rings[0], 0.4, 0.02);
  const f = frontEdge(ring, 25);
  const white = look(KIND.PLAIN, '#eeece5', { seed: 2 });
  const dark = look(KIND.PLAIN, '#5b5a56', { seed: 2 });
  const e = edge(ring, f);
  s.enter(e);
  const g = levelAt(s, e);
  const n = 2;
  const deck = Math.max(H - 3.6, g + 7.6);
  const h = (deck - g - 0.6) / n;
  for (let i = 0; i < ring.length; i++) {
    const d = edge(ring, i);
    const glazed = -d.nz > 0.55;
    const low = Math.max(g, Math.min(levelAt(s, d, 0.6), deck - 3));
    if (glazed) storeys(k, d, { foot: -0.8, y0: g, n, h, top: deck, pattern: 'curtain', bay: 2.1, margin: 0.3, wall: dark, seed: i });
    else storeys(k, d, { foot: -0.8, y0: low, n: Math.max(1, Math.floor((deck - low) / h + 0.15)), h: Math.min(h, deck - low), top: deck, pattern: i % 2 ? 'ribbon' : 'strip', bay: 5.2, margin: 1.2, wall: white, seed: i });
    yield;
  }
  // Two white slabs with deep eaves; the lower one runs over the front only.
  quiet(k, () => k.band(white, ring, deck - 0.5, deck + 0.35, 0.9));
  parapetRoof(k, [ring], deck, 0.35, { wall: white, coping: L.paintWhite });
  yield;
  const upper = safeInset(ring, 13);
  yield;
  for (let i = 0; i < upper.length; i++) {
    storeys(k, edge(upper, i), { foot: deck - 0.1, y0: deck, n: 1, h: H - deck, top: H, pattern: 'curtain', bay: 2.6, margin: 0.4, wall: dark, seed: i + 30 });
    yield;
  }
  k.band(white, upper, H, H + 0.7, 1.4);
  yield;
  parapetRoof(k, [upper], H, 0.7, { wall: white, coping: L.paintWhite });
  yield;
  if (Math.abs(area(upper)) > 900) {
    const hall = safeInset(upper, 16);
    k.prism(white, hall, H, H + 3.2, { cap: L.gravel });
  }
  yield;
  const m = on(e, e.l / 2, 0);
  k.pushFrame(m[0], g, m[1], facing(e));
  const w = Math.min(e.l * 0.72, 34);
  k.box(white, 0, 4.4, -3.4, w, 0.55, 7.4, { base: look(KIND.GLOW, '#ffdf9f', { a: 13 }) });
  for (let x = -w / 2 + 1; x <= w / 2 - 0.9; x += (w - 2) / 5) k.tube(L.paintWhite, x, -0.6, -6.4, 0.16, 0.16, 5, 10, { cap: null });
  k.pushFrame(0, 0, -0.04, 0);                       // three pairs of doors with brass rails in the glass front
  for (const x of [-3, 0, 3]) doubleDoor(k, x, 0, 2.4, 2.7, { leaf: look(KIND.PAINT, '#8a6a34'), frame: look(KIND.PAINT, '#b08a45'), f: 0.12 });
  k.popFrame();
  k.pushFrame(0, 4.95, -6.4, 0);
  skySign(k, SIGNS.casino, 0, 2.1, 250);
  k.popFrame();
  if (k.detail) {
    for (let x = -w / 2 + 3; x < w / 2; x += 5.5) k.glow(x, 4.1, -3.4, { size: 2.6, strength: 1.7 });
    quiet(k, () => {
      const strip = look(KIND.GLOW, '#ffd48a', { a: 60 });
      k.box(strip, 0, 4.36, -7.14, w, 0.08, 0.06);
      k.box(look(KIND.PLAIN, '#8f2f2a'), 0, 0.02, -4.2, 5, 0.02, 8);
      for (const x of [-1, 1]) for (let i = 0; i < 3 && 5 + i * 3.4 < w / 2; i++) pot(k, x * (5 + i * 3.4), 0, -7.6, { r: 0.5, h: 0.7, kind: i % 2 ? 'ball' : 'cone', clay: '#e6e2d6' });
    });
  }
  k.popFrame();
}

/** How deep a porch `w` wide may be before the middle of an edge: up to `deep` metres, less where a street or a house is in the way. */
function room(s, e, w, deep) {
  let d = deep;
  while (d > 1.2 && ![-0.5, 0, 0.5].every((t) => s.free(...on(e, e.l / 2 + t * w, d + 0.4)))) d -= 0.4;
  return d;
}

/** The longest part of an edge that has nothing standing `out` metres before it: `[from, to]` along the edge, 0.7 m short of its ends. */
function* clearRun(s, e, out) {
  const n = Math.max(2, Math.ceil((e.l - 1.4) / 2));
  const at = (i) => 0.7 + ((e.l - 1.4) * i) / n;
  let [best, from] = [[0, 0], -1];
  for (let i = 0; i <= n; i++) {
    const ok = s.free(...on(e, at(i), out));
    if (i % 6 === 5) yield;
    if (ok && from < 0) from = i;
    if (ok && at(i) - at(from) > best[1] - best[0]) best = [at(from), at(i)];
    if (!ok) from = -1;
  }
  return best;
}

/** Shopping centre: big blank panels, a glazed corner entrance, plant on the roof. Its record comes in pieces joined by party walls. */
export function* shopping(k, s) {
  const { H } = s;
  const ring = simplify(s.rings[0], 0, 0.004);
  const party = s.rings[0].length === ring.length ? s.party[0] : null;
  const pale = look(KIND.PLAIN, '#dcd8cd', { seed: 3 });
  const base = look(KIND.PLAIN, '#8e8a82', { seed: 3 });
  const share = (i) => {
    if (party) return party[i];
    const e = edge(ring, i);
    return s.rings[0].some((_, j) => s.party[0][j] && Math.abs(edge(s.rings[0], j).dx * e.nx + edge(s.rings[0], j).dz * e.nz) < 0.01
      && Math.abs((edge(s.rings[0], j).p[0] - e.p[0]) * e.nx + (edge(s.rings[0], j).p[1] - e.p[1]) * e.nz) < 0.2 && edge(s.rings[0], j).l > e.l * 0.5);
  };
  let best = -1;
  for (let i = 0; i < ring.length; i++) {
    const e = edge(ring, i);
    if (share(i)) continue;
    const g = Math.min(levelAt(s, e, 0.6), H - 4);
    k.wall(base, e.p, e.q, -0.8, g + 1.1);
    storeys(k, e, { foot: g + 1.1, y0: g + 1.1, n: 1, h: H - g - 3.4, top: H, pattern: 'strip', bay: 7.5, margin: 1.5, wall: pale, seed: i });
    if (e.l > 8) {
      const stripe = look(KIND.PLAIN, i % 3 ? '#b9b4a8' : '#a9583c', { seed: 5 });
      quiet(k, () => k.wall(stripe, on(e, 0, 0.05), on(e, e.l, 0.05), H - 1.9, H - 0.7));
      if (e.l > 25 && g < H - 6 && room(s, e, 16, 4.5) > 4 && (best < 0 || e.l > edge(ring, best).l)) best = i;
    }
    yield;
  }
  k.flat(L.gravel, [ring], H - 0.5);
  yield;
  if (best >= 0) {
    const e = edge(ring, best);
    s.enter(e, 3);
    s.gate = true;
    const m = on(e, e.l / 2, 0.03);
    k.pushFrame(m[0], levelAt(s, e), m[1], facing(e));
    k.box(look(KIND.GLASS, '#8fa9b0', { a: 60 }), 0, 0, 0, 14, 7.2, 1.4);
    porch(k, 16, 4.5, 4.4);
    k.pushFrame(0, 0, -0.72, 0);
    for (const x of [-1.6, 1.6]) doubleDoor(k, x, 0, 2.6, 2.5, { leaf: L.zinc, frame: L.iron, f: 0.09 });
    k.popFrame();
    k.board(SIGNS.shopping, 0, Math.min(8.2, H - 1.6), -0.72, 11, 11 / SIGNS.shopping.ratio, { light: 60 });
    k.popFrame();
  }
  if (!k.detail) return;
  yield;
  const c = [0, 0];
  for (let i = 0; i < 26; i++) {
    if (i % 5 === 4) yield;
    c[0] = (((i * 37 + s.seed) % 100) / 100 - 0.5) * s.w;
    c[1] = (((i * 61 + s.seed * 3) % 100) / 100 - 0.5) * s.d;
    if (!inside(ring, c[0], c[1]) || outlineDistance(ring, c[0], c[1]) < 5) continue;
    k.box(i % 4 ? L.zinc : pale, c[0], H - 0.5, c[1], 3 + (i % 3), 1.7 + (i % 2), 2.4);
  }
}

/** Grandstand: rows of seats rising from the front edge to a back wall, stairs, on larger ones a cantilevered roof. */
export function* grandstand(k, s) {
  const { H, w, d } = s;
  if (w < 9) {                                       // stair towers and links between the blocks
    k.prism(L.concrete, s.rings[0], -1, H, { cap: L.gravel });
    return;
  }
  const g = Math.max(Math.min(s.ground.max, H - 5), 0);
  const front = g + 1.5;
  const back = Math.max(H - (d > 20 ? 4.6 : 1), front + 2.5);
  const [x0, x1] = [-w / 2, w / 2];
  // Banks of seats follow the real outline: a strip of the ring for every slice of 12 m.
  const n = Math.max(1, Math.round(w / 12));
  const ring = s.rings[0];
  const spanAt = (x) => {
    const hits = [];
    for (let i = 0; i < ring.length; i++) {
      const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
      if ((p[0] > x) !== (q[0] > x)) hits.push(p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1]));
    }
    hits.sort((a, b) => a - b);
    let best = null;                                 // the deepest part where the outline comes twice
    for (let i = 0; i + 1 < hits.length; i += 2) if (!best || hits[i + 1] - hits[i] > best[1] - best[0]) best = [hits[i], hits[i + 1]];
    return best;
  };
  const seats = look(KIND.SEATS, '#24568f', { seed: s.seed });
  const cuts = [x0, x1, ...ring.map((p) => p[0])];
  for (let i = 1; i < n; i++) cuts.push(x0 + (w * i) / n);
  cuts.sort((a, b) => a - b);
  const slices = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [xa, xb] = [cuts[i], cuts[i + 1]];
    if (xb - xa < 0.05) continue;
    const e = Math.min(0.01, (xb - xa) / 4);
    const [a, b] = [spanAt(xa + e), spanAt(xb - e)];
    if (a && b) slices.push({ xa, xb, a0: a[0], a1: a[1], b0: b[0], b1: b[1] });
  }
  const top = back;
  for (const { xa, xb, a0, a1, b0, b1 } of slices) {
    k.wall(L.concrete, [xb, b0], [xa, a0], Math.min(g - 1.5, -1), front);   // down to the lowest ground: a long stand falls 4 m
    const rows = Math.max(3, Math.round(((a1 - a0 + b1 - b0) / 2 - 1) / 0.85));
    const m = k.detail > 1 ? Math.min(12, rows) : k.detail ? 4 : 1;
    const r = rows / m;
    for (let j = 0; j < m; j++) {                    // real steps: the silhouette of the stand from the side
      const [f0, f1] = [j / m, (j + 1) / m];
      const [ya, yb] = [front + (top - front) * f0, front + (top - front) * f1];
      const z = (e0, e1, f) => e0 + (e1 - e0) * f;
      const [u0, u1] = [xa - x0, xb - x0];
      k.face(seats, [[xb, ya, z(b0, b1, f0)], [xa, ya, z(a0, a1, f0)], [xa, yb, z(a0, a1, f1)], [xb, yb, z(b0, b1, f1)]], [[u1, j * r], [u0, j * r], [u0, (j + 1) * r], [u1, (j + 1) * r]]);
    }
    k.wall(L.concrete, [xa, a1], [xb, b1], -1, top + 1.1);
    k.face(L.concrete, [[xb, top + 1.1, b1 - 0.25], [xa, top + 1.1, a1 - 0.25], [xa, top + 1.1, a1], [xb, top + 1.1, b1]]);
    k.wall(L.concrete, [xb, b1 - 0.25], [xa, a1 - 0.25], top, top + 1.1);
    yield;
  }
  // Side walls at both ends and wherever the outline jumps.
  const cheek = (x, z0, z1, sign) => {
    const side = [[x, -1, z0], [x, -1, z1], [x, back + 1.1, z1], [x, front + 0.9, z0]];
    k.face(L.concrete, sign < 0 ? side : side.reverse());
  };
  slices.forEach((c, i) => {
    const [p, q] = [slices[i - 1], slices[i + 1]];
    if (!p || Math.abs(p.b0 - c.a0) + Math.abs(p.b1 - c.a1) > 0.3) { cheek(c.xa, c.a0, c.a1, -1); cheek(c.xa + 0.2, c.a0, c.a1, 1); }
    if (!q || Math.abs(q.a0 - c.b0) + Math.abs(q.a1 - c.b1) > 0.3) { cheek(c.xb, c.b0, c.b1, 1); cheek(c.xb - 0.2, c.b0, c.b1, -1); }
    if (k.detail && c.xb - c.xa > 1) railing(k, [[c.xb, c.b0 + 0.1], [c.xa, c.a0 + 0.1]], front, 1.0, { l: '#d9d9d4', pitch: 0.2 });
  });
  yield;
  if (d <= 20) return;
  // Main stand: trusses from the back carry a roof over two thirds of the seats.
  const [yb, yf] = [H + 0.6, H + 2.2];
  const roof = look(KIND.RIBBED, '#e8e9e6', { a: 0 });
  let wide = slices[0];
  for (const c of slices) {
    const lip = (z0, z1) => z0 + (z1 - z0) * 0.24;
    const [af, bf] = [lip(c.a0, c.a1), lip(c.b0, c.b1)];
    k.face(roof, [[c.xb, yf, bf], [c.xa, yf, af], [c.xa, yb, c.a1], [c.xb, yb, c.b1]]);
    k.face(roof, [[c.xa, yf - 0.3, af], [c.xb, yf - 0.3, bf], [c.xb, yb - 0.3, c.b1], [c.xa, yb - 0.3, c.a1]]);
    k.wall(look(KIND.PAINT, '#24568f'), [c.xb, bf], [c.xa, af], yf - 0.9, yf + 0.25);
    if (c.xb - c.xa > wide.xb - wide.xa) wide = c;
    const m = Math.max(1, Math.round((c.xb - c.xa) / 16));
    for (let i = 0; i <= m; i++) {
      const f = i / m;
      const x = c.xa + 0.4 + (c.xb - c.xa - 0.8) * f;
      const [zb, zf] = [c.a1 + (c.b1 - c.a1) * f - 0.5, af + (bf - af) * f];
      k.rod(L.paintWhite, [x, g, zb], [x, yb, zb], 0.45);
      if (k.detail) quiet(k, () => {
        k.rod(L.paintWhite, [x, yb - 0.5, zb], [x, yf - 0.5, zf + 0.5], 0.3);
        k.rod(L.paintWhite, [x, back + 1.1, zb - 0.3], [x, yb + (yf - yb) * 0.45 - 0.5, zb + (zf - zb) * 0.45], 0.24);
      });
    }
    yield;
  }
  const at = [(wide.xa + wide.xb) / 2, (wide.a0 + wide.b0) / 2 + 0.12 * (wide.a1 - wide.a0 + wide.b1 - wide.b0)];
  const lean = Math.atan2((wide.b0 - wide.a0) + 0.24 * (wide.b1 - wide.b0 - wide.a1 + wide.a0), wide.xb - wide.xa);
  k.board(SIGNS.circuit, at[0], yf - 0.32, at[1] - 0.04, 1.05 * SIGNS.circuit.ratio, 1.05, { turn: lean, light: 60 });
}

/** Pit building: a row of garages, a glazed gallery above, the control tower at one end. */
export function* pits(k, s) {
  const { H, w, d } = s;
  const ring = simplify(s.rings[0], 0.3, 0.02);
  const white = look(KIND.PLAIN, '#f1f1ec', { seed: 3 });
  const f = frontEdge(ring, 3);
  const g = Math.max(Math.min(s.ground.at(0, -d / 2 - 1), H - 8), 0);
  const deck = g + 4.6;
  for (let i = 0; i < ring.length; i++) {
    const e = edge(ring, i);
    const front = -e.nz > 0.8;
    const low = Math.max(levelAt(s, e, 0.6), g);
    storeys(k, e, { foot: -1, y0: g, n: 1, h: 4.4, top: deck, pattern: front ? 'garage' : 'strip', bay: front ? 5.6 : 6, margin: 0.8, wall: white, seed: i });
    storeys(k, e, { foot: deck, y0: Math.max(deck + 0.3, Math.min(low, H - 3)), n: 1, h: H - deck - 1.2, top: H, pattern: front ? 'curtain' : 'ribbon', bay: 3.2, margin: 0.6, wall: white, seed: i + 9 });
    yield;
  }
  parapetRoof(k, [ring], H, 0.6, { wall: white, coping: look(KIND.PAINT, '#24568f') });
  const e = edge(ring, f);
  const strip = look(KIND.PAINT, '#24568f');
  k.wall(strip, on(e, 0, 0.08), on(e, e.l, 0.08), deck - 0.1, deck + 0.5);
  if (k.detail) {
    // Gallery over the garages.
    const [a, b] = [on(e, 1, 1.0), on(e, e.l - 1, 1.0)];
    k.prism(L.concrete, [on(e, 1), a, b, on(e, e.l - 1)], deck, deck + 0.18, { base: L.concrete });
    railing(k, [a, b], deck + 0.18, 1.0, { l: '#e4e4de', pitch: 0.2 });
    for (let i = 0; i < 4; i++) {
      const p = on(e, e.l * (0.14 + 0.22 * i), 0.12);
      k.board(SIGNS.exits, p[0], g + 4.12, p[1], 1.5, 0.5, { turn: facing(e), light: 30 });
    }
  }
  yield;
  // Control tower: glass all round, leaning out, on a white shaft.
  const x = w / 2 - Math.min(d * 0.5, 9);
  const t = Math.min(d * 0.42, 8.5);
  const base = rect(x, 0, t, t);
  if (base.every((p) => inside(ring, p[0], p[1]))) {
    k.prism(white, base, H - 0.2, H + 8.5, { cap: null });
    const [lo, hi] = [rect(x, 0, t + 1.0, t + 1.0), rect(x, 0, t + 2.2, t + 2.2)];
    k.prism(white, lo, H + 8.3, H + 8.9, { base: white });
    k.prism(look(KIND.GLASS, '#8fa9b0', { a: 45 }), lo, H + 8.9, H + 11.8, { top: hi, cap: null });
    k.prism(white, rect(x, 0, t + 3, t + 3), H + 11.8, H + 12.5, { base: white });
    k.wall(strip, base[3], base[0], H + 5.6, H + 6.6);
    quiet(k, () => {
      if (k.detail) railing(k, rect(x, 0, t + 2.4, t + 2.4), H + 12.5, 1.0, { l: '#e4e4de', pitch: 0.25, closed: true });
      k.rod(L.zinc, [x, H + 12.5, 0], [x, H + 16.4, 0], 0.12);
    });
    k.glow(x, H + 16.4, 0, { color: [1, 0.1, 0.05], size: 0.9, strength: 3 });
  }
}

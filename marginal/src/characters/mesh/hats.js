/**
 * Glasses and headgear, from a cap to the helmet of the intervention unit. Three-free. Local frame: see `head.js`.
 */
import { B } from '../skeleton.js';
import { clamp, curve, lerp, mixHex, smooth } from './builder.js';
import { ball } from './head.js';

const RAD = Math.PI / 180; const HEAD = [B.head, 1];
const RING = [16, 20, 34].map((n) => Array.from({ length: n }, (_, i) => i * 2 * Math.PI / n));
let HCOLS = RING[1];                                          // set by `buildHat` for the detail wanted

/** Glasses: `{ kind: 'sun' | 'clear', color }`. */
export function buildGlasses(b, h, g) {
  const frame = { color: g.color ?? 0x1A1715, rough: 0.35 };
  const y = 0.073; const z = -h.radii(y)[1] - 0.0125;
  const W = 0.0215; const H = g.kind === 'sun' ? 0.0175 : 0.0145;
  const flat = (pts, mat, off, shade = 1) => {
    b.crease();
    const v = pts.map(([x, yy]) => b.vertex(h.place(x, yy, z + Math.abs(x) * 0.22 + off), mat, HEAD, 0, 0, shade));
    for (let i = 1; i < v.length - 1; i++) b.tri(v[0], v[i], v[i + 1]);
  };
  for (const s of [1, -1]) {
    const cx = s * 0.0305;
    // clockwise in x/y as seen from +Z is anticlockwise from the front
    const oval = (k, n = 10) => Array.from({ length: n }, (_, i) => { const a = -i / n * 2 * Math.PI; const c = Math.cos(a); const q = Math.sin(a); return [cx + Math.sign(c) * Math.abs(c) ** 0.7 * W * k, y - 0.001 + Math.sign(q) * Math.abs(q) ** 0.75 * H * k - 0.002 * (q < 0 ? 0 : 0)]; });
    if (g.kind === 'sun') { flat(oval(1.08), frame, 0); flat(oval(0.93), { color: g.lens ?? 0x15181C, rough: 0.08 }, -0.0012); } else {
      b.crease();
      const o = oval(1.08).map(([x, yy]) => b.vertex(h.place(x, yy, z + Math.abs(x) * 0.22), frame, HEAD)); const i = oval(0.88).map(([x, yy]) => b.vertex(h.place(x, yy, z + Math.abs(x) * 0.22), frame, HEAD));
      for (let k = 0; k < o.length; k++) { const j = (k + 1) % o.length; b.quad(o[k], o[j], i[j], i[k]); }
    }
    // temple arm
    b.crease();
    const [w] = h.radii(0.07); const x0 = s * (0.0305 + W * 1.05); const z0 = z + Math.abs(x0) * 0.22; const x1 = s * (w + 0.004);
    const q = [[x0, y + 0.006, z0], [x1, y + 0.004, -0.02], [x1, y + 0.002, 0.012]];
    const u = q.map((p) => b.vertex(h.place(...p), frame, HEAD)); const l = q.map((p) => b.vertex(h.place(p[0], p[1] - 0.0045, p[2]), frame, HEAD));
    if (s > 0) b.strip([...l].reverse(), [...u].reverse(), false); else b.strip(l, u, false);
  }
  flat([[0.011, y + 0.005], [0.011, y + 0.001], [-0.011, y + 0.001], [-0.011, y + 0.005]], frame, -0.0005);
}

/** Dome over the skull from `y0` up: base of caps, helmets and hats. Returns the lowest row. */
function dome(b, h, y0, off, mat, { lift = 0, rows = b.low ? 3 : b.fine ? 6 : 4, forward = 0, flat = 0, shade = 0.9 } = {}) {
  b.crease();
  let prev = null; let first = null;
  for (let r = 0; r <= rows; r++) {
    const u = r / rows; const y = lerp(y0, 0.186, 1 - Math.cos(u * Math.PI / 2) ** 1.2);
    const row = HCOLS.map((a) => {
      const p = h.at(a, y, off * (1 - 0.15 * u), false);
      p[1] += lift * h.k * u * (1 - flat * u); p[2] -= forward * h.k * u;
      return b.vertex(p, mat, HEAD, a * 0.09, y, r === 0 ? shade : 1);
    });
    if (prev) b.strip(prev, row); else first = row;
    prev = row;
  }
  b.cap(prev, h.place(0, 0.19 + off * 0.8 + lift * (1 - flat), 0.002 - forward), mat, HEAD);
  return first;
}

/** Flat ring or peak: from the head at height `y0` outwards by `width(angle)`, sinking by `droop`. */
function brim(b, h, y0, off, width, droop, mat, from = 0, to = 360, thick = 0.004) {
  const closed = to - from >= 360; const n = closed ? (b.low ? 12 : b.fine ? 32 : 18) : b.low ? 6 : b.fine ? 16 : 9;
  const make = (dy, shade) => (b.fine ? [0, 0.5, 1] : [0, 1]).map((t) => Array.from({ length: closed ? n : n + 1 }, (_, i) => {
    const d = from + (to - from) * i / n; const a = d * RAD; const q = h.at(a, y0, off, false);
    const c = Math.cos(a); const s = Math.sin(a); const k = width(d) * t * h.k;
    const x = q[0] + c * k; const z = q[2] - s * k;
    return b.vertex([x, q[1] + (dy - droop(d) * t * t) * h.k, z], mat, HEAD, a * 0.12, t * 0.1, shade * (t === 0 ? 0.8 : 1));
  }));
  b.crease(); const top = make(thick, 1); b.crease(); const low = make(0, 0.55);
  for (let r = 0; r < top.length - 1; r++) { b.strip(top[r + 1], top[r], closed); b.strip(low[r], low[r + 1], closed); }
  b.strip(low[low.length - 1], top[top.length - 1], closed);
}

/** Headgear. Returns the height above which hair must stay flat, or null. */
export function hatCover(hat) {
  if (!hat) return null;
  return { cap: 0.1, visor: null, straw: 0.105, bucket: 0.09, police: 0.108, flatcap: 0.11, hardhat: 0.1, scarf: -0.1, chef: 0.11, helmet: -1, tactical: 0.07, beret: 0.12 }[hat.kind] ?? null;
}

export function buildHat(b, h, hat) {
  HCOLS = RING[b.detail];
  const mat = { color: hat.color, rough: hat.rough ?? 0.8, pattern: hat.pattern || 0, tint: hat.trim, scale: 0.02 };
  const trim = { color: hat.trim ?? mixHex(hat.color, 0x000000, 0.35), rough: 0.7 };
  const stripOver = (y0, y1, off, m) => { b.crease(); const lo = HCOLS.map((a) => b.vertex(h.at(a, y0, off, false), m, HEAD)); const up = HCOLS.map((a) => b.vertex(h.at(a, y1, off, false), m, HEAD)); b.strip(lo, up); };
  switch (hat.kind) {
    case 'cap':
      dome(b, h, 0.105, 0.0095, mat, { lift: 0.003 }); if (!b.low) ball(b, h.place(0, 0.2015, 0.002), [0.007, 0.003, 0.007], trim, HEAD, 6, 3);
      if (hat.back) brim(b, h, 0.108, 0.01, (d) => 0.062 * Math.sin((d - 220) / 100 * Math.PI) ** 0.6, () => 0.02, mat, 220, 320);
      else brim(b, h, 0.108, 0.01, (d) => 0.07 * Math.sin(clamp((d - 38) / 104) * Math.PI) ** 0.6, () => 0.016, trim, 38, 142);
      break;
    case 'visor':
      stripOver(0.112, 0.135, 0.014, mat);
      brim(b, h, 0.114, 0.012, (d) => 0.072 * Math.sin(clamp((d - 36) / 108) * Math.PI) ** 0.6, () => 0.014, mat, 36, 144);
      break;
    case 'straw':
      dome(b, h, 0.112, 0.014, mat, { lift: 0.03, flat: 0.5 });
      stripOver(0.114, 0.136, 0.0185, trim);
      brim(b, h, 0.113, 0.013, (d) => (hat.wide ? 0.115 : 0.07) + 0.006 * Math.sin(d * RAD * 3), (d) => (hat.wide ? 0.03 : 0.012) + 0.012 * Math.abs(Math.sin(d * RAD)), mat);
      break;
    case 'bucket':
      dome(b, h, 0.105, 0.013, mat, { lift: 0.016, flat: 0.6 });
      brim(b, h, 0.108, 0.012, () => 0.045, () => 0.032, mat);
      break;
    case 'flatcap':
      dome(b, h, 0.115, 0.017, mat, { lift: 0.004, forward: 0.018 });
      brim(b, h, 0.118, 0.016, (d) => 0.045 * Math.sin(clamp((d - 35) / 110) * Math.PI) ** 0.7, () => 0.01, mat, 35, 145);
      break;
    case 'police': {
      // Our own design: band, soft flared crown, short peak, plain shield.
      stripOver(0.108, 0.135, 0.012, trim);
      b.crease();
      const rows = [[0.134, 0.0125, 0], [0.142, 0.03, 0.012], [0.144, 0.04, 0.022], [0.146, 0.034, 0.032]];
      let prev = null;
      for (const [y, off, up] of rows) {
        const row = HCOLS.map((a) => { const p = h.at(a, Math.min(y, 0.136), off, false); p[1] += (up + 0.012 * Math.max(0, Math.sin(a))) * h.k; return b.vertex(p, mat, HEAD); });
        if (prev) b.strip(prev, row); prev = row;
      }
      b.cap(prev, h.place(0, 0.176, 0), mat, HEAD);
      brim(b, h, 0.112, 0.011, (d) => 0.05 * Math.sin(clamp((d - 34) / 112) * Math.PI) ** 0.6, () => 0.02, { color: 0x121417, rough: 0.25 }, 34, 146);
      b.crease();
      const g = [[0, 0.158], [0.013, 0.152], [0.01, 0.136], [0, 0.128], [-0.01, 0.136], [-0.013, 0.152]].map(([x, y]) => b.vertex(h.place(x, y, -0.0935 - 0.022 - (y - 0.128) * 0.35), { color: 0xD8C27A, rough: 0.3 }, HEAD));
      for (let i = 1; i < 5; i++) b.tri(g[0], g[i + 1], g[i]);
      for (let i = 1; i < 5; i++) b.tri(g[0], g[i], g[i + 1]);
      break;
    }
    case 'hardhat':
      dome(b, h, 0.1, 0.02, { ...mat, rough: 0.35 }, { lift: 0.018 });
      brim(b, h, 0.102, 0.019, (d) => 0.012 + 0.032 * Math.max(0, Math.sin(d * RAD)) ** 3, () => 0.01, { ...mat, rough: 0.35 });
      break;
    case 'chef': stripOver(0.112, 0.14, 0.012, mat); dome(b, h, 0.138, 0.013, mat, { lift: 0.02 }); break;
    case 'scarf': scarf(b, h, mat); break;
    case 'band': stripOver(0.118, 0.137, 0.0122, mat); break;
    case 'helmet': helmet(b, h, mat, trim); break;
    case 'beret': {
      stripOver(0.121, 0.13, 0.0095, trim); b.crease(); let prev = null;
      // Soft crown, pulled down over his right ear.
      for (const [y, off, up] of [[0.13, 0.011, 0], [0.138, 0.028, 0.004], [0.15, 0.03, 0.014], [0.165, 0.018, 0.018], [0.18, 0.012, 0.014]]) {
        const row = HCOLS.map((a) => { const p = h.at(a, y, off * (1 + 0.5 * Math.max(0, Math.cos(a))), false); p[1] += (up - 0.05 * Math.max(0, Math.cos(a)) * smooth(0.13, 0.145, y) * smooth(0.185, 0.14, y)) * h.k; return b.vertex(p, mat, HEAD, a * 0.09, y); });
        if (prev) b.strip(prev, row); prev = row;
      }
      b.cap(prev, h.place(0, 0.2, 0.002), mat, HEAD); break;
    }
    case 'tactical': tactical(b, h, mat, trim); break;
    default: throw new Error('unknown hat ' + hat.kind);
  }
}

/** Protective helmet with an open face, cut out over the ears, goggles pushed up. */
function tactical(b, h, mat, trim) {
  const m = { ...mat, rough: 0.7, packed: null, layer: 'nylon' }; const dark = { color: 0x101214, rough: 0.5 }; b.crease();
  const low = (a) => { const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); return lerp(0.108, 0.03, smooth(38, 62, d)) + 0.045 * Math.exp(-(((d - 88) / 20) ** 2)) - 0.02 * smooth(110, 150, d); };
  let prev = null; let first = null;
  for (const u of b.low ? [0, 0.4, 0.8] : [0, 0.12, 0.35, 0.6, 0.82, 1]) {
    const row = HCOLS.map((a) => { const y = lerp(low(a), 0.183, 1 - Math.cos(u * Math.PI / 2) ** 1.15); const p = h.at(a, y, 0.026 - 0.004 * u, false); p[1] += 0.006 * u * h.k; return b.vertex(p, m, HEAD, a * 0.09, y, 1); });
    if (prev) b.strip(prev, row); else first = row; prev = row;
  }
  b.cap(prev, h.place(0, 0.222, 0.002), m, HEAD); b.crease();
  const inn = HCOLS.map((a) => b.vertex(h.at(a, low(a) + 0.006, 0.008, false), dark, HEAD, 0, 0, 0.4)); b.strip(inn, first.map((v) => b.again(v, dark, 0.8)));
  // Goggles on the front, their strap round it
  const band = (y0, y1, off, mt, from = 0, to = 360) => { b.crease(); const n = Math.max(4, Math.round(HCOLS.length * (to - from) / 360)); const cols = Array.from({ length: n + 1 }, (_, i) => (from + (to - from) * i / n) * RAD); b.strip(cols.map((a) => b.vertex(h.at(a, y0, off, false), mt, HEAD)), cols.map((a) => b.vertex(h.at(a, y1, off, false), mt, HEAD)), false); };
  band(0.13, 0.148, 0.0272, dark);
  if (!b.low) { band(0.118, 0.158, 0.036, { color: 0x1B2226, rough: 0.08 }, 48, 132); band(0.112, 0.118, 0.034, trim, 46, 134); band(0.158, 0.164, 0.033, trim, 46, 134); }
  // Chin strap
  for (const s of [1, -1]) { b.crease(); const pts = [[78, 0.06, 0.012], [70, 0.02, 0.006], [55, -0.022, 0.004], [20, -0.046, 0.004]].map(([d, y, o]) => [h.at((90 - s * d) * RAD, y, o), h.at((90 - s * d) * RAD, y - 0.012, o)]); const u = pts.map((p) => b.vertex(p[0], dark, HEAD)); const l = pts.map((p) => b.vertex(p[1], dark, HEAD)); if (s > 0) b.strip(l, u, false); else b.strip([...l].reverse(), [...u].reverse(), false); }
}

/** Headscarf tied under the chin. */
function scarf(b, h, mat) {
  b.crease();
  const line = curve([[0, 0.142], [30, 0.138], [55, 0.105], [72, 0.04], [85, -0.02], [100, -0.045], [180, -0.06]]);
  let prev = null;
  for (const u of [0, 0.2, 0.4, 0.6, 0.8, 0.94, 1]) {
    const row = HCOLS.map((a) => {
      const d = Math.abs(((a / RAD - 90 + 540) % 360) - 180); const y1 = line(d)[0];
      const y = 0.19 - (0.19 - y1) * (1 - Math.cos(u * Math.PI / 2));
      const p = h.at(a, clamp(y, -0.05, 0.187), u === 1 ? 0.004 : 0.018, false);
      if (d > 120) p[1] -= 0.05 * h.k * smooth(0.6, 1, u) * smooth(120, 180, d);
      return b.vertex(p, mat, HEAD, a * 0.09, y, u === 1 ? 0.75 : 1);
    });
    if (prev) b.strip(row, prev); else b.cap(row, h.place(0, 0.207, 0.002), mat, HEAD);
    prev = row;
  }
  ball(b, h.place(0, -0.052, -0.07), [0.016, 0.02, 0.012], mat, HEAD, 6, 4);
}

/** Closed helmet with a dark visor; hides the head. */
function helmet(b, h, mat, trim) {
  const paint = { ...mat, rough: 0.22 }; const glass = { color: 0x0C1116, rough: 0.05 }; const edge = { color: 0x15171A, rough: 0.6 };
  const C = [0, 0.066, 0.002]; const R = [0.123, 0.137, 0.145];
  const N = 24; const M2 = 12;
  const P = (e, a, k = 1) => { const c = Math.cos(e) * k; const chin = smooth(0.1, -0.9, e) * 0.022 * Math.max(0, Math.sin(a)); return h.place(C[0] + Math.cos(a) * c * R[0], C[1] + Math.sin(e) * R[1] * k, C[2] - Math.sin(a) * c * R[2] - chin); };
  const base = b.group + 1;
  const E0 = -62 * RAD; const visor = (e, d) => e > -13 * RAD && e < 29 * RAD && Math.abs(d - 90) < 66;
  const stripe = (d) => Math.abs(((d + 360) % 360) - 90) < 14 || Math.abs(d - 270) < 14;
  for (let r = 0; r < M2; r++) {
    const e0 = lerp(E0, Math.PI / 2, r / M2); const e1 = lerp(E0, Math.PI / 2, (r + 1) / M2);
    for (let i = 0; i < N; i++) {
      const d0 = i * 15 - 7.5 + 7.5; const d1 = d0 + 15; const mid = (d0 + d1) / 2; const em = (e0 + e1) / 2;
      const g = visor(em, mid); const m = g ? glass : stripe(mid) && em > 0.4 ? trim : paint;
      b.group = g ? base + 1 : base;
      const k = g ? 0.985 : 1;
      const v = [[e0, d0], [e0, d1], [e1, d1], [e1, d0]].map(([e, d]) => b.vertex(P(e, d * RAD, k), m, HEAD));
      if (r === M2 - 1) b.tri(v[0], v[1], v[2]); else b.quad(...v);
    }
  }
  b.group = base + 2;
  const low = Array.from({ length: N }, (_, i) => b.vertex(P(E0, i * 15 * RAD), edge, HEAD));
  const inn = Array.from({ length: N }, (_, i) => { const p = P(E0, i * 15 * RAD, 0.8); p[1] += 0.03; return b.vertex(p, edge, HEAD, 0, 0, 0.4); });
  b.strip(inn, low);
  b.group = base + 3;
}

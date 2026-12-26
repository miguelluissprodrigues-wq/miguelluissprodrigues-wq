/**
 * What the weapons are made of: plates cut from an outline with broken edges, turned parts, and the finish of each. Generic shapes of our own (`models.js`).
 * Every vertex carries colour, roughness, metal and grain, so that one material draws steel, polymer and wood, without a picture. Barrel along −Z, up +Y; metres.
 */
import { BufferAttribute, BufferGeometry, Color, ShapeUtils, Vector2 } from 'three';

/** colour, colour of a worn edge, roughness, metal, grain. The steels are light because metal shows only what it mirrors. */
export const FINISH = {
  blued: [0x4a515c, 0x747b84, 0.34, 0.85, 0], dark: [0x3a3e44, 0x5c6269, 0.46, 0.8, 0], parked: [0x44484b, 0x666b6f, 0.6, 0.6, 0], bright: [0xa3a8ac, 0xd0d3d5, 0.27, 0.95, 0],
  polymer: [0x1a1b1d, 0x2f3134, 0.6, 0, 0], olive: [0x3d4431, 0x545c44, 0.66, 0, 0], bakelite: [0x2c1812, 0x45291d, 0.42, 0, 0.15], walnut: [0x5a321c, 0x754a2c, 0.44, 0, 1], rubber: [0x191614, 0x262220, 0.88, 0, 0],
  hole: [0x040405, 0x040405, 1, 0, 0], brass: [0xc89a45, 0xe2bd72, 0.3, 0.9, 0], copper: [0xa8623c, 0xc58058, 0.35, 0.9, 0], shell: [0x8c2820, 0xa0382c, 0.5, 0, 0], ivory: [0xd8d0b8, 0xe4dfce, 0.6, 0, 0],
};
const PAINT = new Map();
function paintOf(name, edge) {
  const key = edge ? name + '|' : name; let p = PAINT.get(key); if (p) return p;
  const f = FINISH[name] ?? [name, name, 0.6, 0, 0]; const c = new Color(f[edge ? 1 : 0]);
  PAINT.set(key, p = [c.r, c.g, c.b, edge ? f[2] * 0.8 : f[2], f[3], f[4]].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255))); return p;
}
const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x, y] = p[i]; const [u, v] = p[(i + 1) % p.length]; a += x * v - u * y; } return a / 2; };

/** An outline moved inwards by `c` (a hole: outwards, into the solid). Counter-clockwise in, the same number of points out. */
function inset(p, c) {
  const n = p.length;
  return p.map(([x, y], i) => {
    const [ax, ay] = p[(i + n - 1) % n]; const [bx, by] = p[(i + 1) % n]; let ux = x - ax; let uy = y - ay; let vx = bx - x; let vy = by - y; const ul = Math.hypot(ux, uy) || 1; const vl = Math.hypot(vx, vy) || 1; ux /= ul; uy /= ul; vx /= vl; vy /= vl;
    const mx = -uy - vy; const my = ux + vx; const k = c / Math.max(0.35, 1 + ux * vx + uy * vy); return [x + mx * k, y + my * k];
  });
}

export class Forge {
  /** @param {boolean} [fine] with broken edges, small parts and more sides */
  constructor(fine = true) { this.fine = fine; this.p = []; this.n = []; this.c = []; this.f = []; this.i = []; }

  /** A flat face of three or four corners that faces the way `n`. `soft`: a normal for each corner, for a rounded edge */
  face(q, n, paint, soft = null) {
    const [a, b, d] = q; const x = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]); const y = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]); const z = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const back = x * n[0] + y * n[1] + z * n[2] < 0; const l = Math.hypot(x, y, z) || 1; const s = (back ? -1 : 1) / l; const o = this.p.length / 3;
    for (let j = 0; j < q.length; j++) { const v = q[j]; const m = soft?.[j]; this.p.push(v[0], v[1], v[2]); if (m) this.n.push(m[0], m[1], m[2]); else this.n.push(x * s, y * s, z * s); this.c.push(paint[0], paint[1], paint[2]); this.f.push(paint[3], paint[4], paint[5]); }
    for (const t of q.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) this.i.push(o + t);
    if (back) { const m = this.i; const k = m.length; for (let j = k - (q.length === 4 ? 6 : 3); j < k; j += 3) { const w = m[j + 1]; m[j + 1] = m[j + 2]; m[j + 2] = w; } }
  }

  /**
   * A plate: the outline `pts` ([z, y] each), as wide as from `x0` to `x1`. `edge` m: its edges are broken by that much and worn bright; `sides` which of the two (−1 left, 1 right, 0 both); `holes` outlines cut through.
   */
  plate(pts, x0, x1, finish, { edge = 0, holes = [], sides = 0, worn = true } = {}) {
    const main = paintOf(finish); const rim = paintOf(finish, worn); const c = this.fine ? edge : 0; const cl = sides <= 0 ? c : 0; const cr = sides >= 0 ? c : 0;
    const rings = [pts, ...holes].map((r, k) => { const ccw = area(r) > 0; return (k === 0) === ccw ? r : [...r].reverse(); });
    for (const [x, way, cut] of [[x0, -1, cl], [x1, 1, cr]]) {
      const cap = rings.map((r) => (cut ? inset(r, cut) : r)); const flat = cap.flat(); const tri = ShapeUtils.triangulateShape(cap[0].map(([z, y]) => new Vector2(z, y)), cap.slice(1).map((r) => r.map(([z, y]) => new Vector2(z, y))));
      for (const t of tri) this.face(t.map((j) => [x, flat[j][1], flat[j][0]]), [way, 0, 0], main);
      if (cut) for (let r = 0; r < rings.length; r++) for (let j = 0; j < rings[r].length; j++) { const k = (j + 1) % rings[r].length; const [a, b] = [rings[r][j], rings[r][k]]; const [d, e] = [cap[r][k], cap[r][j]]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; const out = [0.3 * way, (-0.95 * (b[0] - a[0])) / l, (0.95 * (b[1] - a[1])) / l]; const flat2 = [0.97 * way, out[1] * 0.25, out[2] * 0.25]; this.face([[x - way * cut, a[1], a[0]], [x - way * cut, b[1], b[0]], [x, d[1], d[0]], [x, e[1], e[0]]], [way, -(b[0] - a[0]) * 9, (b[1] - a[1]) * 9], rim, [out, out, flat2, flat2]); }
    }
    for (const r of rings) for (let j = 0; j < r.length; j++) { const a = r[j]; const b = r[(j + 1) % r.length]; this.face([[x0 + cl, a[1], a[0]], [x0 + cl, b[1], b[0]], [x1 - cr, b[1], b[0]], [x1 - cr, a[1], a[0]]], [0, -(b[0] - a[0]), b[1] - a[1]], main); }
    return this;
  }

  /** A block between two corners, `pitch` rad about its middle (+: the lower end goes back). */
  box(x0, x1, y0, y1, z0, z1, finish, { edge = 0, pitch = 0 } = {}) {
    let p = [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]; if (pitch) { const cz = (z0 + z1) / 2; const cy = (y0 + y1) / 2; const s = Math.sin(pitch); const k = Math.cos(pitch); p = p.map(([z, y]) => [cz + (z - cz) * k - (y - cy) * s, cy + (z - cz) * s + (y - cy) * k]); }
    return this.plate(p, x0, x1, finish, { edge });
  }

  /**
   * A plate with an opening in its right side, through which a dark inside is seen: `hole` [z0, z1, y0, y1], `deep` x of its bottom.
   */
  shell(pts, half, finish, hole, deep, o = {}) {
    const [z0, z1, y0, y1] = hole; this.plate(pts, -half, deep, finish, { ...o, sides: -1 }); this.plate(pts, deep, half, finish, { ...o, sides: 1, holes: [[[z0, y0], [z1, y0], [z1, y1], [z0, y1]]] });
    return this.box(deep - 0.001, deep + 0.0004, y0, y1, z0, z1, 'hole');
  }

  /**
   * A turned part along Z about (x, y): `prof` [z, radius] from front to back; `flutes` a function (angle, z, radius) → radius. `ring`: a fourth value in a row of the profile is the finish of what follows it.
   */
  turn(prof, y, finish, { x = 0, sides = 0, flutes = null, squash = 1 } = {}) {
    const n = sides || (this.fine ? 14 : 8); const main = paintOf(finish); const rows = [];
    for (let k = 0; k < prof.length - 1; k++) {
      const [z0, r0, own] = prof[k]; const [z1, r1] = prof[k + 1]; const paint = own ? paintOf(own) : main; const l = Math.hypot(z1 - z0, r1 - r0); if (l < 1e-6) continue; const nr = (z1 - z0) / l; const nz = -(r1 - r0) / l; rows.length = 0; const o = this.p.length / 3;
      for (const [z, r] of [[z0, r0], [z1, r1]]) for (let j = 0; j <= n; j++) {
        const a = (j / n) * 2 * Math.PI; const q = flutes ? flutes(a, z, r) : r; let nx = Math.cos(a); let ny = Math.sin(a);
        if (flutes && r > 0) { const e = 0.03; const d = (flutes(a + e, z, r) - flutes(a - e, z, r)) / (2 * e); const m = Math.hypot(q, d) || 1; [nx, ny] = [(nx * q + ny * d) / m, (ny * q - nx * d) / m]; }
        this.p.push(x + Math.cos(a) * q, y + Math.sin(a) * q * squash, z); this.n.push(nx * nr, ny * nr, nz); this.c.push(paint[0], paint[1], paint[2]); this.f.push(paint[3], paint[4], paint[5]);
      }
      for (let j = 0; j < n; j++) { const a = o + j; const b = a + n + 1; if (r0 > 0) this.i.push(a, a + 1, b); if (r1 > 0) this.i.push(a + 1, b + 1, b); }
    }
    return this;
  }

  /** A pin across, from `x0` to `x1`. */
  pin(x0, x1, y, z, r, finish) {
    const paint = paintOf(finish); const n = this.fine ? 8 : 5; const at = (j, x) => [x, y + r * Math.sin((j / n) * 6.2832), z + r * Math.cos((j / n) * 6.2832)];
    for (let j = 0; j < n; j++) this.face([at(j, x0), at(j + 1, x0), at(j + 1, x1), at(j, x1)], [0, Math.sin(((j + 0.5) / n) * 6.2832), Math.cos(((j + 0.5) / n) * 6.2832)], paint);
    for (const [x, w] of [[x0, -1], [x1, 1]]) for (let j = 1; j < n - 1; j++) this.face([at(0, x), at(j, x), at(j + 1, x)], [w, 0, 0], paint);
    return this;
  }

  /** @returns {BufferGeometry} position, normal, `aPaint` (colour, roughness), `aFinish` (metal, grain): 24 bytes a corner */
  geometry() {
    const g = new BufferGeometry(); const count = this.p.length / 3; const n = new Int8Array(4 * count); const c = new Uint8Array(4 * count); const f = new Uint8Array(4 * count);
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { n[4 * i + k] = Math.round(Math.max(-1, Math.min(1, this.n[3 * i + k])) * 127); c[4 * i + k] = this.c[3 * i + k]; if (k === 0) c[4 * i + 3] = this.f[3 * i]; else f[4 * i + k - 1] = this.f[3 * i + k]; }
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(n, 4, true)); g.setAttribute('aPaint', new BufferAttribute(c, 4, true)); g.setAttribute('aFinish', new BufferAttribute(f, 4, true)); g.setIndex(new BufferAttribute(new Uint16Array(this.i), 1)); return g;
  }
}

/**
 * The one material of all weapons, cases and rounds: the finish of each corner; wood has its grain by arithmetic, long along the weapon. No picture is read.
 * @param {object} gfx `ctx.gfx`
 */
export function gunMaterial(gfx) {
  return gfx.registerMaterial(gfx.extendMaterial(gfx.litMaterial({ color: 0xffffff, roughness: 1, metalness: 1 }), {
    key: 'combat.finish', vertexHead: 'attribute vec4 aPaint; attribute vec4 aFinish; varying vec4 vPaint; varying vec2 vFinish; varying vec3 vGrain;', vertexTransform: 'vPaint = aPaint; vFinish = aFinish.xy; vGrain = position;',
    fragmentHead: 'varying vec4 vPaint; varying vec2 vFinish; varying vec3 vGrain;',
    fragmentColor: `
  diffuseColor.rgb = vPaint.rgb;
  if (vFinish.y > 0.02) {
    float ring = vGrain.y * 420.0 + vGrain.x * 160.0 + 5.0 * sin(vGrain.z * 21.0) + 2.0 * sin(vGrain.z * 57.0 + vGrain.y * 90.0);
    diffuseColor.rgb *= 1.0 + vFinish.y * (0.15 * sin(ring) + 0.09 * sin(ring * 2.7 + 1.0));
  }
  #ifdef STANDARD
    roughnessFactor = vPaint.a; metalnessFactor = vFinish.x;
  #else
    diffuseColor.rgb *= 1.0 - 0.45 * vFinish.x;
  #endif`,
  }));
}

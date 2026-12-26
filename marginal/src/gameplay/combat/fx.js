/**
 * What a shot looks like: flash, smoke, the trace of the round, cases that fly and ring, what a hit throws up, and the marks it leaves (`marks.js`); flames and smoke of vehicles; the burst of
 * blood. Everything that floats is one instanced draw call; cases one. Nothing here makes an object for a shot. Until a system `fx` offers the same (docs/systems/combat.md, "Needs from others").
 */
import {
  BufferAttribute, Color, CustomBlending, CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import { CASES, HITS, STAY } from '../../content/weapons.js';
import { Marks } from './marks.js';

/** Particles, casings and marks at once; vehicles that carry marks, and how many each; `heat`: the air shivers over a hot barrel. */
export const TIERS = {
  low: { bits: 130, drops: 12, casings: 10, marks: 16, skins: 2, onskin: 10, light: false, heat: false }, medium: { bits: 220, drops: 15, casings: 24, marks: 48, skins: 3, onskin: 16, light: true, heat: false },
  high: { bits: 320, drops: 16, casings: 40, marks: 90, skins: 4, onskin: 24, light: true, heat: true }, ultra: { bits: 420, drops: 20, casings: 56, marks: 140, skins: 5, onskin: 32, light: true, heat: true },
};

const SOFT = 0; const STAR = 1; const PUFF = 2; const CHIP = 3; const TONGUE = 4; const AIR = 5; const SHARD = 6;
const m4 = new Matrix4(); const q = new Quaternion(); const v = new Vector3(); const s = new Vector3();
const GONE = new Matrix4().makeScale(0, 0, 0);
/** A particle at rest: every field that one can have. */
export const BIT = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, life: 0, r: 0, g: 0, b: 0, a: 0, kind: SOFT, stretch: 0, drag: 0, fall: 0, turn: 0, t: 0, shown: false };

export class Effects {
  constructor(ctx, root) {
    this.ctx = ctx; this.root = root; this.bits = []; this.count = 0; this.next = 0; this.shells = []; this.shell = 0; this.seed = 1; this.light = null; this.lit = 0; this.falling = false; this.lying = 0;
    /** What the ground is at a place, by name (`HITS`), and what is told when a case strikes it: `(case, hard)`. */
    this.ground = null; this.rings = null; this.thinned = 1;
    this._build(TIERS[ctx.config.quality] ?? TIERS.medium);
  }

  _random() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  _build(tier) {
    const { gfx } = this.ctx; const n = tier.bits; this.tier = tier; this.bits = Array.from({ length: n }, () => ({ ...BIT }));         // made once: `count` of them are in the air, the first ones
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name, size) => { const a = new InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a.array; };
    this.at = attr('aAt', 4); this.look = attr('aLook', 4); this.way = attr('aWay', 4);
    g.instanceCount = 0;
    const u = gfx.uniforms;
    const material = new ShaderMaterial({
      uniforms: { uFogColor: u.uFogColor, uFogDensity: u.uFogDensity, uCamPos: u.uCamPos, uNight: u.uNight, uTime: u.uTime }, transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      vertexShader: `
attribute vec4 aAt; attribute vec4 aLook; attribute vec4 aWay;
varying vec2 vUv; varying vec4 vLook; varying float vKind; varying vec3 vPos;
void main() {
  vUv = position.xy; vLook = aLook; vKind = floor(aWay.w); float turn = fract(aWay.w) * 6.2832;
  vec3 at = aAt.xyz; vec4 mv = viewMatrix * vec4(at, 1.0);
  float reach = length(aWay.xyz);
  if (reach > 0.0001) {                                     // drawn out along a way: tracers and sparks
    vec4 end = viewMatrix * vec4(at + aWay.xyz, 1.0);
    vec3 along = end.xyz - mv.xyz; vec3 mid = mv.xyz + along * (position.x * 0.5 + 0.5);
    vec3 side = normalize(cross(along, mid)); mv = vec4(mid + side * position.y * aAt.w, 1.0);
    vPos = at + aWay.xyz * (position.x * 0.5 + 0.5);
  } else {
    float c = cos(turn); float k = sin(turn); mv.xy += vec2(c * position.x - k * position.y, k * position.x + c * position.y) * aAt.w; vPos = at;
    if (vKind > 1.5 && vKind < 2.5) mv.xyz *= 1.0 - min(0.3, 0.35 / max(length(mv.xyz), 0.01));      // clouds a little nearer to the eye, in the same place of the picture: a body that leans into one does not hide it
  }
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `${gfx.glsl.fogPars}
uniform float uNight; uniform float uTime;
varying vec2 vUv; varying vec4 vLook; varying float vKind; varying vec3 vPos;
void main() {
  float r = length(vUv); float a;
  if (vKind < 0.5) a = pow(clamp(1.0 - r, 0.0, 1.0), 1.6);
  else if (vKind < 1.5) { float t = atan(vUv.y, vUv.x); float ray = 0.5 + 0.28 * sin(t * 3.0 + 0.7) + 0.2 * sin(t * 7.0 + 2.1) + 0.1 * sin(t * 13.0); a = pow(clamp(1.0 - r / max(0.2, ray), 0.0, 1.0), 0.8); }
  else if (vKind < 2.5) { float w = sin(vUv.x * 5.1 + 1.3) * sin(vUv.y * 4.3 + 0.4) * 0.16; a = smoothstep(1.0, 0.25, r + w); }
  else if (vKind < 3.5) a = clamp(1.0 - abs(vUv.y), 0.0, 1.0) * clamp((1.0 - abs(vUv.x)) * 3.0, 0.0, 1.0);
  else if (vKind < 4.5) { float x = vUv.x * 0.5 + 0.5; float w = (0.25 + 1.5 * x) * (1.0 - x) * 1.5; a = pow(clamp(1.0 - abs(vUv.y) / max(w, 0.01), 0.0, 1.0), 0.9) * (1.0 - x * 0.7); }      // fire out of a muzzle: a leaf that ends in a point
  else if (vKind < 5.5) a = pow(clamp(1.0 - r, 0.0, 1.0), 1.3) * (0.5 + 0.5 * sin(vUv.y * 15.0 - uTime * 24.0 + 1.6 * sin(vUv.x * 6.0 + uTime * 9.0)));
  else a = step(vUv.y, 0.9 - 1.5 * abs(vUv.x)) * (0.45 + 0.55 * step(0.0, vUv.x));      // a splinter of glass or wood, one side in the light
  if (a <= 0.004) discard;
  vec3 color = vLook.rgb; vec3 worldPos = vPos; float glow = step(vLook.a, 0.0);
  if (glow < 0.5) { color *= 1.0 - 0.78 * uNight; ${gfx.glsl.fog} }
  float k = glow > 0.5 ? a : a * vLook.a;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * k, glow > 0.5 ? 0.0 : k);
}`,
    });
    this.cloud = new Mesh(g, material); this.cloud.frustumCulled = false; this.cloud.renderOrder = gfx.layers.FX; this.cloud.name = 'combat.fx'; this.cloud.visible = false;
    const metal = gfx.litMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.55 }); const shape = new CylinderGeometry(1, 1, 1, 7); shape.deleteAttribute('uv');
    this.casings = new InstancedMesh(shape, metal, tier.casings); this.casings.name = 'combat.casings'; this.casings.frustumCulled = false; for (let i = 0; i < tier.casings; i++) { this.casings.setMatrixAt(i, GONE); this.casings.setColorAt(i, WHITE); } this.casings.visible = false;
    this.marks = new Marks(gfx, this.root, tier, () => this._random());
    this.root.add(this.cloud, this.casings);
    this.shells = Array.from({ length: tier.casings }, () => ({ t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, a: 0, yaw: 0, floor: 0, hits: 0, hard: true, r: 0, l: 0, size: 'small' }));
  }

  /** One bit. `o`: x y z, vx vy vz, size, grow, life, r g b, a (0: light, else it covers), kind, stretch (s of its way that it is long), drag, fall */
  bit(o) {
    const { bits } = this; let b; if (this.count < bits.length) b = bits[this.count++]; else { b = bits[this.next]; this.next = (this.next + 1) % bits.length; }
    Object.assign(b, BIT); b.turn = this._random(); return Object.assign(b, o);
  }

  /** The same without an object: a bit at rest at a place, to be filled in. */
  one(x, y, z, kind, size, life) {
    const { bits } = this; let b; if (this.count < bits.length) b = bits[this.count++]; else { b = bits[this.next]; this.next = (this.next + 1) % bits.length; }
    b.x = x; b.y = y; b.z = z; b.vx = b.vy = b.vz = b.grow = b.r = b.g = b.b = b.a = b.stretch = b.drag = b.fall = b.t = 0; b.shown = false; b.kind = kind; b.size = size; b.life = life; b.turn = this._random(); return b;
  }

  /** 0 by day … 1 when it is dark; at dusk already most of it. */
  get dark() { return Math.min(1, 1.7 * (this.ctx.gfx.uniforms.uNight?.value ?? 0)); }

  /** 1 near the eye, up to `most` far off: what happens across a street still shows on a phone. */
  far(p, most = 2.2, from = 6) { const c = this.ctx.camera?.position; return c ? Math.min(most, Math.max(1, Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) / from)) : 1; }

  /**
   * Fire and smoke at a muzzle. `look`: `WEAPONS[id].flash`. By day it is short, small and mostly smoke; in the dark it is as long as it is and lights what stands about.
   */
  flash(p, d, look) {
    const { dark } = this; const k = (0.62 + 0.5 * dark) * (0.85 + 0.3 * this._random()) * this.far(p, 1.8, 9); const f = (1.5 + 2.4 * dark) * (this.tier.light ? 1 : 0.5); let b;        // Low has no picture behind the picture to soften what is too bright
    b = this.one(p.x + d.x * 0.02, p.y + d.y * 0.02, p.z + d.z * 0.02, STAR, look.size * k, 0.042); b.r = f; b.g = f * 0.6; b.b = f * 0.22;
    b = this.one(p.x, p.y, p.z, TONGUE, look.size * 0.42 * k, 0.05); const long = look.long * k * (0.8 + 0.4 * this._random()); b.vx = d.x * long * 20; b.vy = d.y * long * 20; b.vz = d.z * long * 20; b.stretch = 0.05; b.r = f * 1.1; b.g = f * 0.72; b.b = f * 0.3;
    b = this.one(p.x + d.x * 0.03, p.y + d.y * 0.03, p.z + d.z * 0.03, SOFT, look.size * (0.45 + 0.75 * dark) * k, 0.05); b.r = f * 0.55; b.g = f * 0.27; b.b = f * 0.08;
    if (look.side) for (const w of SIDES) { const l = Math.hypot(d.x, d.z) || 1; const back = look.gap ?? 0; b = this.one(p.x - d.x * back, p.y - d.y * back, p.z - d.z * back, TONGUE, look.size * 0.22 * k, 0.04); b.vx = ((-d.z / l) * w + d.x * 0.3) * look.side * k * 20; b.vy = 1.5 * look.side; b.vz = ((d.x / l) * w + d.z * 0.3) * look.side * k * 20; b.stretch = 0.05; b.r = f; b.g = f * 0.6; b.b = f * 0.22; }
    const puffs = Math.max(1, Math.round(look.smoke * this.thinned));
    for (let i = 0; i < puffs; i++) { b = this.one(p.x + d.x * (0.06 + 0.12 * i), p.y + d.y * 0.1, p.z + d.z * (0.06 + 0.12 * i), PUFF, 0.03 + 0.02 * look.smoke, 0.55 + 0.35 * look.smoke * this._random()); b.vx = d.x * (1.6 + i) + this._random() * 0.4 - 0.2; b.vy = d.y * 1.6 + 0.25; b.vz = d.z * (1.6 + i) + this._random() * 0.4 - 0.2; b.grow = 0.42 + 0.12 * look.smoke; b.r = b.g = 0.5; b.b = 0.49; b.a = 0.2; b.drag = 3.4; }
    if (dark > 0.35 && this.thinned === 1) for (let i = 0; i < 3; i++) { b = this.one(p.x, p.y, p.z, CHIP, 0.004, 0.1 + 0.14 * this._random()); b.vx = d.x * 9 + (this._random() - 0.5) * 5; b.vy = d.y * 9 + this._random() * 2.5; b.vz = d.z * 9 + (this._random() - 0.5) * 5; b.stretch = 0.012; b.r = 2.6; b.g = 1.3; b.b = 0.35; b.fall = 9; }      // grains that still burn
    if (!this.tier.light) return;
    this.light ??= this.ctx.gfx.lights.request({ kind: 'point', priority: 6 });
    const night = this.ctx.gfx.uniforms.uNight?.value ?? 0;          // by day it is hardly seen on what stands about; and never close to his own arms
    LIT.intensity = (1 + 5.5 * night) * look.light; LIT.position.set(p.x + d.x * 0.7, p.y + 0.25, p.z + d.z * 0.7); this.light.set(LIT); this.lit = 0.05;
  }

  /** A thread of smoke from a hot barrel; `shiver`: the air over it, too, where the tier has it. */
  wisp(p, heat, shiver) {
    let b = this.one(p.x, p.y, p.z, PUFF, 0.012, 0.9 + 0.5 * this._random()); b.vx = 0.08 + (this._random() - 0.5) * 0.08; b.vy = 0.34; b.vz = (this._random() - 0.5) * 0.1; b.grow = 0.075; b.r = b.g = b.b = 0.56; b.a = 0.12 + 0.14 * heat;
    if (shiver && this.tier.heat) { b = this.one(p.x, p.y + 0.05, p.z, AIR, 0.07, 0.5); b.vy = 0.5; b.grow = 0.09; b.r = b.g = b.b = 0.75; b.a = 0.1 * heat; }
  }

  /** The way of a round: a thread of light in the dark, by day hardly more than a stir. `least`: never fainter, for those that are meant for him. */
  tracer(a, b, least = 0) {
    const dx = b.x - a.x; const dy = b.y - a.y; const dz = b.z - a.z; const l = Math.hypot(dx, dy, dz); if (l < 3) return;
    const k = Math.max(least, 0.1 + 0.9 * this.dark); const speed = 260; const long = Math.min(l * 0.5, 7); const o = this.one(a.x, a.y, a.z, CHIP, 0.008 + 0.0004 * l, Math.max(0.03, (l - long) / speed));
    o.vx = (dx / l) * speed; o.vy = (dy / l) * speed; o.vz = (dz / l) * speed; o.r = 2.6 * k; o.g = 1.75 * k; o.b = 0.75 * k; o.stretch = long / speed;
  }

  /** Where a round ends: dust, splinters, sparks, a spout, as `HITS` has them. `what`: a name of it. */
  impact(p, n, what, force = 1) {
    const h = HITS[what] ?? HITS.plaster; const far = this.far(p); const R = () => this._random() - 0.5; const [r, g, bl, a] = h.dust; const few = this.thinned; const dim = 1 - 0.45 * this.dark; const wide = 0.9 * h.big; let b;
    for (let i = 0; i < h.puffs; i++) { b = this.one(p.x + n.x * 0.03, p.y + n.y * 0.03, p.z + n.z * 0.03, PUFF, 0.035 * h.big * far, h.life * (0.75 + 0.5 * this._random())); const u = (1 + i * 0.9) * h.speed; b.vx = n.x * u + R() * wide; b.vy = n.y * u + 0.35 + R() * 0.4; b.vz = n.z * u + R() * wide; b.grow = 0.5 * h.big * Math.sqrt(far); b.r = r * dim; b.g = g * dim; b.b = bl * dim; b.a = a; b.drag = 2.6; }
    if (h.chips) { const [count, cr, cg, cb, size, quick] = h.chips; const m = Math.round(count * few * force); for (let i = 0; i < m; i++) { b = this.one(p.x + n.x * 0.02, p.y + n.y * 0.02, p.z + n.z * 0.02, h.sharp ? SHARD : CHIP, size * (0.5 + this._random()) * Math.sqrt(far), 0.35 + 0.4 * this._random()); const u = quick * (0.4 + this._random()); b.vx = n.x * u + R() * quick; b.vy = n.y * u + 0.9 + R() * quick * 0.8; b.vz = n.z * u + R() * quick; const t = 0.75 + 0.5 * this._random(); b.r = cr * t; b.g = cg * t; b.b = cb * t; b.a = 0.95; b.fall = 9.8; b.stretch = h.sharp ? 0 : 0.014; b.drag = 0.7; } }
    if (h.sparks) { const m = Math.round(h.sparks * few); for (let i = 0; i < m; i++) { b = this.one(p.x, p.y, p.z, CHIP, 0.0055 * Math.sqrt(far), 0.1 + 0.26 * this._random()); const u = 4 + 5 * this._random(); b.vx = n.x * u + R() * 9; b.vy = n.y * u + 1.2 + R() * 7; b.vz = n.z * u + R() * 9; b.r = 3.4; b.g = 2.1; b.b = 0.8; b.stretch = 0.022; b.fall = 11; b.drag = 1.5; } b = this.one(p.x + n.x * 0.02, p.y + n.y * 0.02, p.z + n.z * 0.02, STAR, 0.07 * far, 0.04); b.r = 3; b.g = 2.1; b.b = 1; }
    if (h.spout) for (let i = 0; i < 9; i++) { b = this.one(p.x + R() * 0.08, p.y, p.z + R() * 0.08, i < 2 ? PUFF : CHIP, (i < 2 ? 0.055 : 0.014) * far, 0.55 + 0.2 * this._random()); b.vx = R() * (i < 2 ? 0.4 : 1.1); b.vy = (2.4 + 2.4 * this._random()) * (i < 2 ? 0.6 : 1) * Math.sqrt(far); b.vz = R() * 0.5; b.grow = i < 2 ? 0.35 : 0.05; b.r = 0.8; b.g = 0.88; b.b = 0.92; b.a = i < 2 ? 0.4 : 0.7; b.stretch = i < 2 ? 0 : 0.07; b.fall = 9.8; }
  }

  /** A pane that falls: `p`, `n` in the world. */
  shards(p, n) {
    const far = Math.sqrt(this.far(p)); const m = Math.round(24 * this.thinned); for (let i = 0; i < m; i++) { const b = this.one(p.x + (this._random() - 0.5) * 0.5 * Math.abs(n.z || 0.3), p.y + (this._random() - 0.4) * 0.35, p.z + (this._random() - 0.5) * 0.5 * Math.abs(n.x || 0.3), SHARD, (0.012 + 0.02 * this._random()) * far, 0.55 + 0.35 * this._random()); b.vx = n.x * (0.4 + this._random()) + (this._random() - 0.5) * 0.9; b.vy = 0.2 - this._random() * 0.6; b.vz = n.z * (0.4 + this._random()) + (this._random() - 0.5) * 0.9; const t = 0.55 + 0.5 * this._random(); b.r = 0.7 * t; b.g = 0.85 * t; b.b = 0.88 * t; b.a = 0.85; b.fall = 9.8; }
  }

  /**
   * What a wound throws: a mist out of the front, towards whoever fired, where he sees it, wider than the mark of the sight; another out of the back with the shot; and drops both ways. `d` the way of the hit,
   * `energy` 0…1. From far off all of it is drawn larger, up to 2.6 times, or a shot across a street shows nothing on a phone.
   */
  blood(p, d, energy = 0.4) {
    const R = () => this._random() - 0.5; const n = Math.round(this.tier.drops * (this.sparing ?? 1) * (0.45 + 0.55 * energy)); const v0 = 1.2 + 3.6 * energy;
    const c = this.ctx.camera?.position; const far = c ? Math.min(2.6, Math.max(1, Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) / 4)) : 1;
    const mist = (way, k, a) => this.bit({ x: p.x + d.x * way * 0.14, y: p.y, z: p.z + d.z * way * 0.14, vx: d.x * way * 1.3, vy: 0.45, vz: d.z * way * 1.3, size: (0.12 + 0.01 * energy) * k * far, grow: (1.05 - 0.05 * energy) * k * far, life: 0.36 + 0.12 * energy, r: 0.32, g: 0.011, b: 0.014, a, kind: PUFF, drag: 4 });
    mist(1, 1, 0.55); mist(-1, 0.85, 0.75);
    for (let i = 0; i < n; i++) {
      const back = i % 3 === 0 ? -0.55 : 1; const k = v0 * (0.3 + this._random()) * back;
      this.bit({ x: p.x + d.x * back * 0.1, y: p.y, z: p.z + d.z * back * 0.1, vx: d.x * k + R() * 2.8, vy: d.y * k + 0.9 + R() * 2.2, vz: d.z * k + R() * 2.8, size: (0.012 + 0.013 * this._random()) * far, life: 0.42 + 0.3 * this._random(), r: 0.3, g: 0.009, b: 0.011, a: 0.95, kind: CHIP, stretch: 0.03, fall: 9.8, drag: 0.6 });
    }
  }

  /** A hole in what does not move: `what` as for `impact`; soft ground closes over it. */
  hole(p, n, what) { const kind = (HITS[what] ?? HITS.plaster).mark; if (kind && (this.thinned === 1 || this._random() < 0.6)) this.marks.hole(p, n, kind); }

  /** The windows and the bodywork are new. */
  mend(vehicle) { this.marks.mend(vehicle); }

  /** An empty case out of the weapon at `p`: `right`, `up`, `back` m/s of it along the way `w` (to the right, level) and `d` (ahead). @param {string} size of `CASES` */
  casing(p, w, d, size, right = 1.9, up = 1.7, back = 0.4) {
    if (this.thinned < 1 && size === 'small' && this._random() < 0.5) return; const c = CASES[size]; const k = this.shells[this.shell]; const R = this._random() - 0.5; k.size = size; k.t = STAY.casing; k.x = p.x; k.y = p.y; k.z = p.z; k.hits = 0; k.r = c.r; k.l = c.l; k.fly = true;
    k.vx = w.x * (right + R) - d.x * back; k.vy = up + this._random() * 0.8; k.vz = w.z * (right + R) - d.z * back; k.spin = 16 + 14 * this._random(); k.a = 6 * this._random(); k.yaw = 6 * this._random();
    k.floor = this.ctx.systems.physics?.groundAt?.(p.x + w.x * 0.8, p.z + w.z * 0.8, p.y) ?? 0; k.hard = !(HITS[this.ground?.(p.x + w.x * 0.8, p.z + w.z * 0.8) ?? 'stone']?.soft);
    this.casings.setColorAt(this.shell, TINT.setHex(c.color)); this.casings.instanceColor.needsUpdate = true; this.shell = (this.shell + 1) % this.shells.length; this.falling = true; this.lying = STAY.casing;
  }

  smoke(p, dark, big = 1) { const R = () => this._random() - 0.5; const c = dark ? 0.06 : 0.55; this.bit({ x: p.x + R() * 0.4, y: p.y, z: p.z + R() * 0.4, vx: R() * 0.4 + 0.3, vy: 1.3 + this._random() * 0.6, vz: R() * 0.4, size: 0.16 * big, grow: 0.62 * big, life: 1.9, r: c, g: c, b: c, a: dark ? 0.55 : 0.28, kind: PUFF, drag: 0.4 }); }

  flame(p) { const R = () => this._random() - 0.5; this.bit({ x: p.x + R() * 0.9, y: p.y + R() * 0.15, z: p.z + R() * 0.7, vx: R() * 0.3, vy: 1.5 + this._random(), vz: R() * 0.3, size: 0.24 + 0.14 * this._random(), grow: -0.3, life: 0.5, r: 2.6, g: 1.05 + 0.4 * this._random(), b: 0.22 }); }

  update(dt) {
    if (this.light && (this.lit -= dt) <= 0) { this.light.release(); this.light = null; }
    if (this.falling) this._fall(dt); else if (this.lying > 0 && (this.lying -= dt) <= 0) this.casings.visible = false;
    this.marks?.tick(dt, STAY.marks);
    if (!this.count) { this.cloud.visible = false; return; }
    const { at, look, way, bits } = this; let n = 0; let kept = 0;
    for (let i = 0; i < this.count; i++) {
      const b = bits[i]; b.t += dt; if (b.t > b.life && b.shown) continue;        // everything is drawn once, however short
      bits[i] = bits[kept]; bits[kept++] = b;                                     // the order stays, those that are over go to the end
      const k = Math.min(1, b.t / b.life);
      if (b.shown) { const d = Math.exp(-b.drag * dt); b.vx *= d; b.vz *= d; b.vy = b.vy * d - b.fall * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; }
      b.shown = true;
      const fade = b.a > 0 ? (1 - k) * Math.min(1, b.t * 14 + 0.3) : 1 - k * k; const j = 4 * n++;
      at[j] = b.x; at[j + 1] = b.y; at[j + 2] = b.z; at[j + 3] = Math.max(0.002, b.size + b.grow * b.t);
      const l = b.a > 0 ? 1 : fade; look[j] = b.r * l; look[j + 1] = b.g * l; look[j + 2] = b.b * l; look[j + 3] = b.a > 0 ? b.a * fade : 0;
      way[j] = b.vx * b.stretch; way[j + 1] = b.vy * b.stretch; way[j + 2] = b.vz * b.stretch; way[j + 3] = b.kind + Math.min(b.turn, 0.999);
    }
    this.count = kept; const g = this.cloud.geometry; g.instanceCount = n; this.cloud.visible = n > 0;
    if (n) for (const name of SENT) { const a = g.attributes[name]; a.clearUpdateRanges(); a.addUpdateRange(0, 4 * n); a.needsUpdate = true; }
  }

  /** Cases, while there are any in the air. Those that lie cost nothing but their draw call, and go together `STAY.casing` s after the last one. */
  _fall(dt) {
    let any = false;
    for (let i = 0; i < this.shells.length; i++) {
      const c = this.shells[i]; if (!c.fly) continue;
      c.vy -= 9.8 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.a += c.spin * dt;
      if (c.y < c.floor + c.r) {
        c.y = c.floor + c.r; c.hits++; const fast = -c.vy; if (c.hits < 4 && fast > 0.5) this.rings?.(c, c.hard, fast);
        if (c.hard && fast > 0.7 && c.hits < 5) { c.vy = fast * (0.34 + 0.16 * this._random()); c.vx = c.vx * 0.6 + (this._random() - 0.5) * 0.6; c.vz = c.vz * 0.6 + (this._random() - 0.5) * 0.6; c.spin *= 0.7; } else { c.fly = false; c.a = 0; }
      }
      any ||= c.fly; this.casings.setMatrixAt(i, m4.compose(v.set(c.x, c.y, c.z), q.setFromAxisAngle(s.set(Math.cos(c.yaw), 0, Math.sin(c.yaw)), Math.PI / 2 + Math.sin(c.a) * (c.fly ? 1.4 : 0)), s.set(c.r, c.l, c.r)));
    }
    this.falling = any; this.casings.visible = true; this.casings.instanceMatrix.needsUpdate = true;
  }

  /** For a phone that is short of time: fewer splinters, sparks and cases at once, every kind of them stays. */
  thin(on) { this.thinned = on ? 0.55 : 1; }

  /** Nothing in the air any more: after a teleport. */
  clear() { this.count = 0; this.lying = 0; this.falling = false; if (this.casings) { this.casings.visible = false; for (let i = 0; i < this.shells.length; i++) { this.shells[i].fly = false; this.casings.setMatrixAt(i, GONE); } } this.marks?.clear(); }

  dispose() {
    this.clear(); this.light?.release(); this.marks.dispose();
    for (const m of [this.cloud, this.casings]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); m.dispose?.(); }
  }
}
const LIT = { position: new Vector3(), color: new Color(1, 0.72, 0.36), intensity: 0, distance: 11 }; const SENT = ['aAt', 'aLook', 'aWay']; const SIDES = [-1, 1]; const WHITE = new Color(1, 1, 1); const TINT = new Color();

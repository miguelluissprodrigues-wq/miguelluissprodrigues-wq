/**
 * What a shot looks like: flash, tracer, dust, sparks, splinters, smoke, flames, casings, marks on walls, cracks in glass. Everything that floats is one
 * instanced draw call; casings and marks one each. Until a system `fx` offers the same (docs/systems/combat.md, "Needs from others").
 */
import {
  BufferAttribute, CanvasTexture, CircleGeometry, Color, CustomBlending, CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
} from 'three';

/** Particles, casings and marks at once. */
export const TIERS = { low: { bits: 130, drops: 12, casings: 8, marks: 14, light: false }, medium: { bits: 220, drops: 15, casings: 20, marks: 40, light: true }, high: { bits: 320, drops: 16, casings: 32, marks: 64, light: true }, ultra: { bits: 420, drops: 20, casings: 40, marks: 90, light: true } };

const SOFT = 0; const STAR = 1; const PUFF = 2; const CHIP = 3;
const m4 = new Matrix4(); const q = new Quaternion(); const v = new Vector3(); const s = new Vector3(); const Z = new Vector3(0, 0, 1);
const GONE = new Matrix4().makeScale(0, 0, 0);
/** A particle at rest: every field that one can have. */
export const BIT = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, life: 0, r: 0, g: 0, b: 0, a: 0, kind: SOFT, stretch: 0, drag: 0, fall: 0, turn: 0, t: 0, shown: false };

export class Effects {
  constructor(ctx, root) {
    this.ctx = ctx; this.root = root; this.bits = []; this.count = 0; this.next = 0; this.shells = []; this.cracks = []; this.shell = 0; this.mark = 0; this.seed = 1; this.light = null; this.lit = 0; this.falling = false;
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
      uniforms: { uFogColor: u.uFogColor, uFogDensity: u.uFogDensity, uCamPos: u.uCamPos, uNight: u.uNight }, transparent: true, depthWrite: false,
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
    if (vKind > 1.5) mv.xyz *= 1.0 - min(0.3, 0.35 / max(length(mv.xyz), 0.01));      // clouds a little nearer to the eye, in the same place of the picture: a body that leans into one does not hide it
  }
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: `${gfx.glsl.fogPars}
uniform float uNight;
varying vec2 vUv; varying vec4 vLook; varying float vKind; varying vec3 vPos;
void main() {
  float r = length(vUv); float a;
  if (vKind < 0.5) a = pow(clamp(1.0 - r, 0.0, 1.0), 1.6);
  else if (vKind < 1.5) { float t = atan(vUv.y, vUv.x); float ray = 0.5 + 0.28 * sin(t * 3.0 + 0.7) + 0.2 * sin(t * 7.0 + 2.1) + 0.1 * sin(t * 13.0); a = pow(clamp(1.0 - r / max(0.2, ray), 0.0, 1.0), 0.8); }
  else if (vKind < 2.5) { float w = sin(vUv.x * 5.1 + 1.3) * sin(vUv.y * 4.3 + 0.4) * 0.16; a = smoothstep(1.0, 0.25, r + w); }
  else a = clamp(1.0 - abs(vUv.y), 0.0, 1.0) * clamp((1.0 - abs(vUv.x)) * 3.0, 0.0, 1.0);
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
    const brass = gfx.litMaterial({ color: 0xb98a3a, roughness: 0.35, metalness: 0.7 });
    this.casings = new InstancedMesh(new CylinderGeometry(0.006, 0.006, 0.022, 6), brass, tier.casings); this.casings.name = 'combat.casings'; this.casings.frustumCulled = false;
    const dark = new MeshBasicMaterial({ color: 0x15130f, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.marks = new InstancedMesh(new CircleGeometry(0.032, 7), dark, tier.marks); this.marks.name = 'combat.marks'; this.marks.frustumCulled = false; this.marks.renderOrder = gfx.layers.DECAL;
    for (const mesh of [this.casings, this.marks]) { for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, GONE); mesh.visible = false; }
    this.star = new CanvasTexture(crack()); this.star.name = 'combat.crack';
    this.starGeometry = new PlaneGeometry(0.42, 0.42);
    this.starMaterial = new MeshBasicMaterial({ map: this.star, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.root.add(this.cloud, this.casings, this.marks);
    this.shells = Array.from({ length: tier.casings }, () => ({ t: 0 }));
  }

  /** One bit. `o`: x y z, vx vy vz, size, grow, life, r g b, a (0: light, else it covers), kind, stretch (s of its way that it is long), drag, fall */
  bit(o) {
    const { bits } = this; let b; if (this.count < bits.length) b = bits[this.count++]; else { b = bits[this.next]; this.next = (this.next + 1) % bits.length; }
    Object.assign(b, BIT); b.turn = this._random(); return Object.assign(b, o);
  }

  flash(p, d, big = 1) {
    const { bit } = this; const k = 0.85 + 0.3 * this._random();
    bit.call(this, { ...p, size: 0.17 * big * k, life: 0.045, r: 3.6, g: 2.3, b: 0.9, kind: STAR });
    bit.call(this, { x: p.x + d.x * 0.12 * big, y: p.y + d.y * 0.12 * big, z: p.z + d.z * 0.12 * big, size: 0.09 * big, life: 0.04, r: 3, g: 1.5, b: 0.5 });
    bit.call(this, { x: p.x + d.x * 0.1, y: p.y + d.y * 0.1, z: p.z + d.z * 0.1, vx: d.x * 1.2, vy: 0.3, vz: d.z * 1.2, size: 0.05 * big, grow: 0.5, life: 0.5, r: 0.5, g: 0.5, b: 0.5, a: 0.22, kind: PUFF, drag: 3 });
    if (!this.tier.light) return;
    this.light ??= this.ctx.gfx.lights.request({ kind: 'point', priority: 6 });
    const night = this.ctx.gfx.uniforms.uNight?.value ?? 0;          // by day it is hardly seen on what stands about; and never close to his own arms
    this.light.set({ position: v.set(p.x + d.x * 0.7, p.y + 0.25, p.z + d.z * 0.7), color: FLASH, intensity: (2 + 13 * night) * big, distance: 11 }); this.lit = 0.05;
  }

  tracer(a, b) {
    const dx = b.x - a.x; const dy = b.y - a.y; const dz = b.z - a.z; const l = Math.hypot(dx, dy, dz);
    if (l < 3) return;
    const speed = 260; const long = Math.min(l * 0.5, 7);
    this.bit({ x: a.x, y: a.y, z: a.z, vx: (dx / l) * speed, vy: (dy / l) * speed, vz: (dz / l) * speed, size: 0.012 + 0.0004 * l, life: Math.max(0.03, (l - long) / speed), r: 2.6, g: 1.9, b: 0.9, kind: CHIP, stretch: long / speed });
  }

  /** Where a round ends. `what`: 'wall' 'ground' 'metal' 'glass' 'cloth' 'water' */
  impact(p, n, what) {
    const R = () => this._random() - 0.5; const S = what === 'metal' || what === 'wall';
    const [r, g, b, a] = { wall: [0.62, 0.58, 0.5, 0.5], ground: [0.45, 0.4, 0.32, 0.45], metal: [0.3, 0.3, 0.3, 0.2], glass: [0.8, 0.9, 0.95, 0.35], cloth: [0.55, 0.53, 0.5, 0.4], water: [0.85, 0.92, 0.95, 0.5] }[what];
    for (let i = 0; i < (what === 'metal' ? 1 : 2); i++) this.bit({ x: p.x, y: p.y, z: p.z, vx: n.x * 1.3 + R(), vy: n.y * 1.3 + 0.4 + R() * 0.5, vz: n.z * 1.3 + R(), size: 0.05, grow: 0.55, life: 0.55 + 0.3 * this._random(), r, g, b, a, kind: PUFF, drag: 2.5 });
    if (S) for (let i = 0; i < (what === 'metal' ? 6 : 2); i++) this.bit({ x: p.x, y: p.y, z: p.z, vx: n.x * 3 + R() * 5, vy: n.y * 3 + 1.4 + R() * 4, vz: n.z * 3 + R() * 5, size: 0.006, life: 0.12 + 0.2 * this._random(), r: 3, g: 1.7, b: 0.5, kind: CHIP, stretch: 0.03, fall: 9 });
    if (what === 'glass') for (let i = 0; i < 9; i++) this.bit({ x: p.x, y: p.y, z: p.z, vx: n.x * 2 + R() * 3, vy: 1 + R() * 2, vz: n.z * 2 + R() * 3, size: 0.011 + 0.012 * this._random(), life: 0.5 + 0.3 * this._random(), r: 0.75, g: 0.9, b: 0.92, a: 0.85, kind: CHIP, stretch: 0.012, fall: 9.8 });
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

  /** A hole in what does not move. */
  hole(p, n) {
    const { marks } = this; v.set(p.x + n.x * 0.006, p.y + n.y * 0.006, p.z + n.z * 0.006);
    m4.compose(v, q.setFromUnitVectors(Z, s.set(n.x, n.y, n.z).normalize()), s.setScalar(0.8 + 0.5 * this._random()));
    marks.setMatrixAt(this.mark, m4); this.mark = (this.mark + 1) % marks.count; marks.instanceMatrix.needsUpdate = true; marks.visible = true;
  }

  /** A star in the window of a vehicle; `p`, `n` in its frame. */
  crack(vehicle, p, n) {
    if (!vehicle.object3D) return;
    while (this.cracks.length >= 10) this.cracks.shift().mesh.removeFromParent();
    const mesh = new Mesh(this.starGeometry, this.starMaterial); mesh.renderOrder = this.ctx.gfx.layers.TRANSPARENT + 2;
    mesh.position.set(p.x + n.x * 0.02, p.y + n.y * 0.02, p.z + n.z * 0.02); mesh.quaternion.setFromUnitVectors(Z, s.set(n.x, n.y, n.z).normalize()); mesh.rotateZ(this._random() * 6);
    vehicle.object3D.add(mesh); this.cracks.push({ vehicle, mesh });
  }

  /** The windows are new. */
  mend(vehicle) { this.cracks = this.cracks.filter((c) => { if (c.vehicle !== vehicle) return true; c.mesh.removeFromParent(); return false; }); }

  casing(p, right) {
    const k = this.shells[this.shell]; const { ctx } = this;
    Object.assign(k, { t: 2.4, x: p.x, y: p.y, z: p.z, vx: right.x * 1.7 + (this._random() - 0.5), vy: 1.9 + this._random(), vz: right.z * 1.7 + (this._random() - 0.5), spin: 14 + 10 * this._random(), a: 0, floor: ctx.systems.physics?.groundAt?.(p.x + right.x * 0.7, p.z + right.z * 0.7, p.y) ?? 0 });
    this.shell = (this.shell + 1) % this.shells.length; this.falling = true;
  }

  smoke(p, dark, big = 1) { const R = () => this._random() - 0.5; const c = dark ? 0.06 : 0.55; this.bit({ x: p.x + R() * 0.4, y: p.y, z: p.z + R() * 0.4, vx: R() * 0.4 + 0.3, vy: 1.3 + this._random() * 0.6, vz: R() * 0.4, size: 0.16 * big, grow: 0.62 * big, life: 1.9, r: c, g: c, b: c, a: dark ? 0.55 : 0.28, kind: PUFF, drag: 0.4 }); }

  flame(p) { const R = () => this._random() - 0.5; this.bit({ x: p.x + R() * 0.9, y: p.y + R() * 0.15, z: p.z + R() * 0.7, vx: R() * 0.3, vy: 1.5 + this._random(), vz: R() * 0.3, size: 0.24 + 0.14 * this._random(), grow: -0.3, life: 0.5, r: 2.6, g: 1.05 + 0.4 * this._random(), b: 0.22 }); }

  update(dt) {
    if (this.light && (this.lit -= dt) <= 0) { this.light.release(); this.light = null; }
    if (this.falling) this._fall(dt);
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

  /** Casings, while there are any in the air. */
  _fall(dt) {
    let any = false;
    for (let i = 0; i < this.shells.length; i++) {
      const c = this.shells[i]; if (!(c.t > 0)) continue;
      any = true; c.t -= dt; c.vy -= 9.8 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.a += c.spin * dt;
      if (c.y < c.floor + 0.008) { c.y = c.floor + 0.008; c.vy = Math.abs(c.vy) * 0.32; c.vx *= 0.5; c.vz *= 0.5; c.spin *= 0.4; }
      if (c.t <= 0) m4.copy(GONE); else m4.compose(v.set(c.x, c.y, c.z), q.setFromAxisAngle(s.set(0.6, 0.2, 0.77), c.a + 1.57), s.setScalar(1));
      this.casings.setMatrixAt(i, m4);
    }
    this.falling = any; this.casings.visible = any; if (any) this.casings.instanceMatrix.needsUpdate = true;
  }

  /** Nothing in the air any more: after a teleport. */
  clear() { this.count = 0; for (const c of this.shells) c.t = Math.min(c.t, 0.001); for (const c of this.cracks.splice(0)) c.mesh.removeFromParent(); }

  dispose() {
    this.clear(); this.light?.release();
    for (const m of [this.cloud, this.casings, this.marks]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); m.dispose?.(); }
    this.starGeometry.dispose(); this.starMaterial.dispose(); this.star.dispose();
  }
}
const FLASH = new Color(1, 0.72, 0.36); const SENT = ['aAt', 'aLook', 'aWay'];

/** A star of cracks, as light lines. */
function crack() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.translate(64, 64); g.strokeStyle = 'rgba(235,245,250,.9)'; g.lineCap = 'round';
  let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const ends = [];
  for (let i = 0; i < 13; i++) { const a = (i / 13) * 6.283 + R() * 0.3; const l = 28 + R() * 32; ends.push([a, l]); g.lineWidth = 1 + R() * 1.4; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a + 0.05) * l * 0.5, Math.sin(a + 0.05) * l * 0.5); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.stroke(); }
  for (const k of [0.3, 0.62]) { g.lineWidth = 0.9; g.beginPath(); ends.forEach(([a, l], i) => { const r = l * k; if (i % 4 === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r); else g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }); g.stroke(); }
  g.fillStyle = 'rgba(12,16,18,.95)'; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fill();
  return c;
}

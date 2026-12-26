/**
 * What rounds leave behind: craters in plaster and stone, splinters on wood, bright rings on steel, stars in glass and the gap when it falls. Drawn by arithmetic, no picture.
 * One draw call for all marks on what does not move, one for each vehicle that has some (it carries them, so they cost nothing as it drives). The oldest goes when the room is full.
 */
import { BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, Quaternion, ShaderMaterial, Vector3 } from 'three';

export const MARK = { plaster: 0, stone: 1, wood: 2, metal: 3, star: 4, gap: 5 };
/** Half the side of the picture of each, m. */
const SIZE = [0.085, 0.07, 0.09, 0.034, 0.27, 0.3];
const q = new Quaternion(); const Z = new Vector3(0, 0, 1); const n0 = new Vector3();
/** Windows of the front stay in their frame, however often they are hit: laminated. Way of the glass along the vehicle, −1 the nose. */
const FRONT = -0.35;
/** m a mark lies off a hull: what physics knows of a vehicle is not quite what is drawn. */
const OFF = 0.02;

class Sheet {
  constructor(material, room) {
    const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    const attr = (name) => { const a = new InstancedBufferAttribute(new Float32Array(room * 4), 4); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.at = attr('aAt'); this.turn = attr('aTurn'); this.sort = attr('aSort'); this.room = room; this.next = 0; this.vehicle = null; this.used = 0;
    this.mesh = new Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }

  /** @returns {number} where it is */
  put(x, y, z, n, kind, seed, size = 1, o = 0.006) {
    const i = this.next; this.next = (i + 1) % this.room; this.mesh.geometry.instanceCount = Math.max(this.mesh.geometry.instanceCount, i + 1); q.setFromUnitVectors(Z, n0.set(n.x, n.y, n.z).normalize()); const j = 4 * i;
    this.at.array[j] = x + n0.x * o; this.at.array[j + 1] = y + n0.y * o; this.at.array[j + 2] = z + n0.z * o; this.at.array[j + 3] = SIZE[kind] * size; q.toArray(this.turn.array, j); this.set(i, kind, seed, 1);
    this.at.needsUpdate = this.turn.needsUpdate = true; this.mesh.visible = true; return i;
  }
  /** `flat`: how much higher than wide, −1…: 0 as high */
  set(i, kind, seed, hits, flat = 0) { const a = this.sort.array; a[4 * i] = kind; a[4 * i + 1] = seed; a[4 * i + 2] = hits; a[4 * i + 3] = flat; this.sort.needsUpdate = true; }
  clear() { this.next = 0; this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; this.sort.array.fill(0); }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

export class Marks {
  /** @param {object} gfx @param {import('three').Object3D} root @param {{ marks: number, skins: number, onskin: number }} tier @param {() => number} random */
  constructor(gfx, root, tier, random) {
    const u = gfx.uniforms; this.random = random; this.idle = 0;
    this.material = new ShaderMaterial({
      uniforms: { uFogColor: u.uFogColor, uFogDensity: u.uFogDensity, uCamPos: u.uCamPos, uNight: u.uNight }, transparent: true, depthWrite: false, blending: NormalBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: `
attribute vec4 aAt; attribute vec4 aTurn; attribute vec4 aSort; varying vec2 vUv; varying vec3 vSort; varying vec3 vPos;
void main() {
  vUv = position.xy; vSort = aSort.xyz; vec3 p = position * aAt.w; p.y *= 1.0 + aSort.w; p += 2.0 * cross(aTurn.xyz, cross(aTurn.xyz, p) + aTurn.w * p);
  vec4 world = modelMatrix * vec4(p + aAt.xyz, 1.0); vPos = world.xyz; gl_Position = projectionMatrix * viewMatrix * world;
}`,
      fragmentShader: `${gfx.glsl.fogPars}
uniform float uNight; varying vec2 vUv; varying vec3 vSort; varying vec3 vPos;
float h1(float x) { return fract(sin(x * 91.7 + vSort.y * 17.3) * 4375.5); }
float edge(float a, float k) { float s = vSort.y * 6.28; return 0.5 + 0.22 * sin(a * k + s) + 0.16 * sin(a * (k * 2.0 + 1.0) + s * 2.3) + 0.12 * sin(a * (k * 4.0 + 1.0) + s * 3.7); }
float line(float d, float w) { float e = fwidth(d) * 0.8 + w * 0.35; return 1.0 - smoothstep(w, w + e, d); }
void main() {
  float r = length(vUv); float a = atan(vUv.y, vUv.x); vec3 color = vec3(0.0); float k = 0.0; float kind = vSort.x + 0.5;
  if (kind < 2.0) {                                          // plaster and stone: a crater, broken at its edge, with dust round it
    float stone = step(1.0, kind); float n = edge(a, 3.0); float rim = mix(0.4, 0.3, stone) + 0.26 * n; float hole = mix(0.15, 0.09, stone) + 0.05 * n;
    float in1 = 1.0 - smoothstep(rim - 0.05, rim, r); vec3 pale = mix(vec3(0.66, 0.58, 0.46), vec3(0.42, 0.4, 0.37), stone); float slope = 0.72 + 0.35 * clamp(vUv.y / max(r, 0.01), -1.0, 1.0) * -1.0;
    color = mix(vec3(0.5, 0.46, 0.4), pale * slope, in1); k = max(in1 * 0.95, 0.22 * pow(clamp(1.0 - r, 0.0, 1.0), 1.5));
    float deep = 1.0 - smoothstep(hole - 0.03, hole + 0.04, r); color = mix(color, vec3(0.018, 0.016, 0.014), deep); k = max(k, deep);
  } else if (kind < 3.0) {                                   // wood: torn along its fibres
    vec2 p = vec2(vUv.x * 2.3, vUv.y); float t = h1(floor(vUv.x * 13.0)); float len = 0.35 + 0.6 * t; float torn = (1.0 - smoothstep(len - 0.1, len, abs(vUv.y))) * (1.0 - smoothstep(0.3, 0.42, abs(vUv.x)));
    color = vec3(0.56, 0.38, 0.2) * (0.6 + 0.6 * t); k = torn * 0.95; float deep = 1.0 - smoothstep(0.17, 0.26, length(vec2(vUv.x * 1.5, vUv.y))); color = mix(color, vec3(0.02, 0.014, 0.01), deep); k = max(k, deep);
  } else if (kind < 4.0) {                                   // steel: a clean hole, bare metal pushed in, paint off round it
    float n = edge(a, 4.0); float bare = 1.0 - smoothstep(0.52 + 0.2 * n, 0.6 + 0.2 * n, r); float dent = 1.0 - smoothstep(0.7, 1.0, r); float light = 0.55 + 0.45 * clamp(-vUv.y / max(r, 0.01), -1.0, 1.0);
    color = mix(vec3(0.03), vec3(0.3, 0.31, 0.33) * (0.3 + light), bare); k = max(bare * 0.95, dent * 0.3); float deep = 1.0 - smoothstep(0.3, 0.38, r); color = mix(color, vec3(0.006), deep); k = max(k, deep);
  } else {
    float gone = step(5.0, kind); float rays = 13.0; float t = a / 6.2832 * rays + 0.4 * sin(a * 2.0 + vSort.y * 9.0) + 0.12 * sin(r * 14.0 + a * 3.0); float id = mod(floor(t + 0.5), rays); float far = 0.5 + 0.5 * h1(id);
    if (gone < 0.5) {                                        // a star: rays that end anywhere, two rings between them, crushed white round the hole
      float ray = line(abs(fract(t + 0.5) - 0.5) / rays * 6.2832 * r, 0.006) * step(r, far); float saw = abs(fract(t) - 0.5); float ring = line(abs(r - (0.27 + 0.07 * saw)), 0.006) + line(abs(r - (0.5 + 0.12 * saw)), 0.005) * step(0.35, h1(id + 7.0)) * vSort.z;
      float crush = 1.0 - smoothstep(0.05, 0.2, r); k = clamp(ray * 0.85 + ring * 0.6 + crush * 0.7, 0.0, 0.92); color = vec3(0.72, 0.8, 0.83); float deep = 1.0 - smoothstep(0.035, 0.06, r); color = mix(color, vec3(0.01), deep); k = max(k, deep);
    } else {                                                 // it has fallen: dark inside, teeth of glass at the edge
      vec2 e = abs(vUv); float m = pow(pow(e.x, 7.0) + pow(e.y, 7.0), 0.143); float w = (vUv.x + vUv.y) * 4.0 + 1.7 * sin(a * 3.0 + vSort.y * 9.0); float tooth = abs(fract(w) - 0.5) * 2.0; float rim = 0.97 - 0.2 * tooth * h1(floor(w)); k = (1.0 - smoothstep(rim - 0.012, rim + 0.012, m)) * 0.8;
      color = vec3(0.008, 0.009, 0.011); float cut = line(abs(m - rim), 0.004) * step(m, 0.985); color = mix(color, vec3(0.4, 0.5, 0.52), cut); k = max(k, cut * 0.35);
    }
  }
  if (k < 0.01) discard;
  color *= 1.0 - 0.82 * uNight; vec3 worldPos = vPos; ${gfx.glsl.fog}
  gl_FragColor = vec4(color, k);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.still = new Sheet(this.material, tier.marks); this.still.mesh.name = 'combat.marks'; this.still.mesh.renderOrder = gfx.layers.DECAL; root.add(this.still.mesh);
    this.skins = Array.from({ length: tier.skins }, () => { const s = new Sheet(this.material, tier.onskin); s.mesh.name = 'combat.skin'; s.mesh.renderOrder = gfx.layers.TRANSPARENT + 2; return s; }); this.uses = 0;
  }

  /** In what stands still, world space. @param {'plaster'|'stone'|'wood'|'metal'} kind */
  hole(p, n, kind) { this.still.put(p.x, p.y, p.z, n, MARK[kind], this.random(), 0.8 + 0.45 * this.random()); this.idle = 0; }

  _skin(vehicle, make = true) {
    let old = null; for (const s of this.skins) { if (s.vehicle === vehicle) { s.used = ++this.uses; return s; } if (!old || s.used < old.used) old = s; }
    if (!make || !vehicle.object3D) return null; old.clear(); old.vehicle = vehicle; old.used = ++this.uses; vehicle.object3D.add(old.mesh); return old;
  }

  /** In the bodywork of a vehicle; `p`, `n` in its frame. */
  body(vehicle, p, n) { this._skin(vehicle)?.put(p.x, p.y, p.z, n, MARK.metal, this.random(), 0.8 + 0.4 * this.random(), OFF); }

  /** In a window of it. `force`: 1 a round, 2 one that goes through anything; `pane`: the window it is in (`paneOf`), if it is known: that is what falls. @returns {'star'|'falls'|'gone'|null} what became of the glass there */
  glass(vehicle, p, n, force = 1, pane = null) {
    const s = this._skin(vehicle); if (!s) return null; const { array: at } = s.at; const { array: a } = s.sort; let near = -1; let least = 0.5;
    for (let i = 0; i < s.mesh.geometry.instanceCount; i++) { if (a[4 * i] < MARK.star) continue; q.fromArray(s.turn.array, 4 * i); n0.set(0, 0, 1).applyQuaternion(q); if (n0.x * n.x + n0.y * n.y + n0.z * n.z < 0.7) continue; const same = pane && a[4 * i] === MARK.gap; const d = same ? (Math.abs(p.z - pane.z) < pane.wide + 0.05 && Math.abs(at[4 * i + 2] - pane.z) < 0.02 ? 0 : 9) : Math.hypot(at[4 * i] - p.x, at[4 * i + 1] - p.y, at[4 * i + 2] - p.z); if (d < least) { least = d; near = i; } }
    if (near >= 0) {
      if (a[4 * near] === MARK.gap) return 'gone'; const hits = a[4 * near + 2] + force; a[4 * near + 2] = hits;
      if (hits >= 3 && n.z > FRONT) { if (pane) { at[4 * near + 1] = pane.y; at[4 * near + 2] = pane.z; } at[4 * near + 3] = pane?.wide ?? SIZE[MARK.gap]; s.set(near, MARK.gap, a[4 * near + 1], hits, pane ? pane.high / pane.wide - 1 : -0.4); s.at.needsUpdate = true; return 'falls'; }
      if (least < 0.12) return 'star';
    }
    s.put(p.x, p.y, p.z, n, MARK.star, this.random(), 0.75 + 0.5 * this.random(), OFF); return 'star';
  }

  /** The vehicle is whole again, or gone. */
  mend(vehicle) { const s = this._skin(vehicle, false); if (s) { s.vehicle = null; s.used = 0; s.clear(); s.mesh.removeFromParent(); } }
  /** Seconds without a new one: then they go, and with them the draw call. */
  tick(dt, stay) { if (this.still.mesh.visible && (this.idle += dt) > stay) this.still.clear(); }
  clear() { for (const s of this.skins) if (s.vehicle) this.mend(s.vehicle); }
  get count() { return this.still.mesh.geometry.instanceCount; }
  dispose() { this.still.dispose(); for (const s of this.skins) s.dispose(); this.material.dispose(); }
}

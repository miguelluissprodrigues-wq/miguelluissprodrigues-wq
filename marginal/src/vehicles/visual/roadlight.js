/**
 * The light of head and fog lamps on the road: one mesh, one draw call, for all vehicles whose lamps burn. Each vehicle has a
 * strip of it, 44 m long and as wide as its beam, that is laid on the ground: heights are taken at 23 places under it. The strip
 * is drawn nearer to the eye than it is (along the line of sight, so nothing moves in the picture): bumps that lie between those
 * places do not swallow it, and it still ends behind whatever stands two metres before it.
 *
 * It has no texture; a pixel of it costs a few exponentials. Where the strips of several lie over each other they brighten the ground one after the
 * other, so who drives in a bunch gives less: together they are little brighter than one (`crowd` in `add`). The next lit vehicle ahead throws
 * a shadow in it, nothing else does. The pool of real lamps lights walls, people and other
 * cars; this is what makes the road ahead readable from the chase camera, on every tier.
 */
import { CustomBlending, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Float32BufferAttribute, Mesh, OneFactor, OneMinusSrcColorFactor, ShaderMaterial, SrcAlphaFactor, ZeroFactor } from 'three';

/** Distances from the nose at which the ground is measured, metres; the last is where the light ends. */
export const REACH = [0, 8, 17, 28, 44];
/** Half the width of the strip at a distance. */
export const halfWidth = (d) => 2.8 + 0.45 * d;
const HALF = (d) => `(2.8 + 0.45 * ${d})`;
const ROWS = [0, 2, 4, 6, 8, 11, 14, 17, 22, 28, 35, 44];
/** Share of the half width at which the inner columns of measured places lie. */
export const INNER = 0.4;
const ACROSS = [-1, -INNER, 0, INNER, 1];
/** Frames for which the heights under a vehicle that is not the followed one serve. */
const KEEP = 4;
/** Metres along the road within which another lit vehicle counts as in the same bunch, less the farther it is; and within which a place of the frame before is one's own. */
const BUNCH = 32;
const MYSELF = 2.2;
/** Numbers per vehicle: place and nose; direction, lamps' half distance, fog lamps; left and right lamp, the car ahead: metres from the nose and aside; 23 heights of the ground. */
const PARTS = { iAt: 4, iWay: 4, iLamps: 4, iLeft: 4, iInnerL: 4, iMiddle: 4, iInnerR: 4, iRight: 4, iFoot: 3 };
const NAMES = Object.keys(PARTS);

const VERTEX = /* glsl */`
attribute vec2 aSpot;                                         // −1 … 1 across, metres ahead
attribute vec4 iAt; attribute vec4 iWay; attribute vec4 iLamps;
attribute vec4 iLeft; attribute vec4 iInnerL; attribute vec4 iMiddle; attribute vec4 iInnerR; attribute vec4 iRight; attribute vec3 iFoot;
varying vec4 vSpot;                                           // metres across, ahead; half the distance of the lamps, fog lamps
varying vec4 vLamps;
varying float vAir;
uniform float uFogDensity; uniform float uWetness;
void main() {
  float side = aSpot.x * ${HALF('aSpot.y')}; float d = aSpot.y;
  vec4 h = aSpot.x < -0.7 ? iLeft : aSpot.x < -0.2 ? iInnerL : aSpot.x < 0.2 ? iMiddle : aSpot.x < 0.7 ? iInnerR : iRight;
  float foot = mix(iFoot.y, aSpot.x < 0.0 ? iFoot.x : iFoot.z, abs(aSpot.x));
  float y = d < 8.0 ? mix(foot, h.x, d / 8.0) : d < 17.0 ? mix(h.x, h.y, (d - 8.0) / 9.0) : d < 28.0 ? mix(h.y, h.z, (d - 17.0) / 11.0) : mix(h.z, h.w, (d - 28.0) / 16.0);
  vec2 way = iWay.xy;
  vec3 p = vec3(iAt.x + way.x * (iAt.w + d) - way.y * side, iAt.y + y + 0.03, iAt.z + way.y * (iAt.w + d) + way.x * side);
  vec3 eye = cameraPosition - p; float far = length(eye);
  p += eye / far * min(min(far * 0.12, 2.2), 0.5 * d);
  vSpot = vec4(side, d, iWay.zw); vLamps = iLamps;
  vAir = exp(-uFogDensity * 1.6 * far) * (1.0 - 0.55 * uWetness);   // a wet road throws the light on, away from him
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = /* glsl */`
varying vec4 vSpot; varying vec4 vLamps; varying float vAir;
void main() {
  float d = vSpot.y;
  // A bright core and the wide spill round it, as angles from each lamp.
  vec2 a = (vec2(vSpot.x) + vec2(1.0, -1.0) * vSpot.z) / (d + 2.0);
  vec2 cone = 0.36 * exp(-16.0 * a * a) + 0.27 * exp(-3.6 * a * a);
  float along = smoothstep(0.0, 5.0, d) * (1.0 - smoothstep(26.0, 44.0, d)) / (1.0 + d * d * 0.0009);
  float f = vSpot.x / (d + 2.2);
  float low = exp(-3.0 * f * f) * smoothstep(0.0, 1.5, d) * exp(-d * 0.16) * vSpot.w;
  float edge = 1.0 - smoothstep(0.4, 1.0, abs(vSpot.x) / ${HALF('d')});
  float light = (dot(cone, vLamps.xy) * along + low * 0.7) * edge * vAir;
  // Behind the car ahead: as wide as it is there, and wider with the distance.
  float share = vLamps.z / max(d, vLamps.z);
  light *= mix(1.0, smoothstep(0.7, 1.3, abs(vSpot.x * share - vLamps.w)), smoothstep(0.0, 1.0, d - vLamps.z));
  #ifdef LOW
    gl_FragColor = vec4(vec3(0.72, 0.655, 0.52) * light, 1.0);   // on the finished picture
  #else
    gl_FragColor = vec4(vec3(1.0, 0.9, 0.74) * light * GLOW, 1.0 + light * GAIN);   // on linear light: some of its own, and more of what lies there
  #endif
}`;

export class RoadLight {
  /** @param {object} ctx @param {boolean} low */
  constructor(ctx, low) {
    this.ctx = ctx;
    this.material = new ShaderMaterial({
      name: 'vehicles.road', vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uFogDensity: ctx.gfx.uniforms.uFogDensity, uWetness: ctx.gfx.uniforms.uWetness },
      defines: low ? { LOW: '' } : { GLOW: '0.055', GAIN: '3.0' }, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, fog: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: low ? OneMinusSrcColorFactor : SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    });
    this.capacity = 0;
    this.count = 0;
    this._frame = -1;
    this._now = []; this._before = []; this._others = 0;       // places of the lit vehicles of this frame and of the one before: x, z
    this.mesh = null;
    this._ranges = NAMES.map(() => ({ start: 0, count: 0 }));
    this._make(16);
  }

  _make(capacity) {
    const g = new InstancedBufferGeometry();
    const spots = []; const index = [];
    for (const d of ROWS) for (const c of [-1, -INNER, 0, INNER, 1]) spots.push(c, d);
    for (let r = 0; r + 1 < ROWS.length; r++) for (let c = 0; c < 4; c++) { const a = 5 * r + c; index.push(a, a + 1, a + 6, a, a + 6, a + 5); }
    g.setAttribute('aSpot', new Float32BufferAttribute(spots, 2));
    g.setIndex(index);
    for (const [name, size] of Object.entries(PARTS)) {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(DynamicDrawUsage);
      const old = this.mesh?.geometry.attributes[name];
      if (old) a.array.set(old.array);
      g.setAttribute(name, a);
    }
    g.instanceCount = this.count;
    if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.geometry = g; }
    else {
      const mesh = this.mesh = new Mesh(g, this.material);
      const { DECAL, WATER } = this.ctx.gfx.layers;
      mesh.name = 'vehicles.light';
      mesh.renderOrder = (DECAL + WATER) / 2 + 1;             // on the road, its markings and what stands on it, under the sea
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.raycast = () => {};
      // Whoever lit the road in an earlier frame may be gone without a word.
      mesh.onBeforeRender = () => { if (this._frame !== this.ctx.time.frame) g.instanceCount = 0; };
      this.ctx.scene.add(mesh);
    }
    this.capacity = capacity;
  }

  /** Start afresh when a new frame has begun. Every vehicle calls it, lit or not. */
  begin() {
    const { frame } = this.ctx.time;
    if (frame === this._frame) return;
    this._frame = frame;
    const last = this._now; this._now = this._before; this._before = last;
    this._others = this.count;
    this.count = 0;
    this.mesh.visible = false;
  }

  /**
   * One vehicle whose lamps burn, in this frame. Said twice in one frame it counts once.
   * @param {object} who the vehicle; keeps `lightFrame`, `lightSlot` and `lightOn`, the heights of the ground
   * @param {number[]} m its `matrixWorld.elements` @param {{ wheelbase, overhangF, width }} dims
   * @param {number} left strength of the left head lamp, 0…1 @param {number} right @param {number} fog of the fog lamps
   * @param {(x: number, z: number, y: number) => number} ground height of what lies below a place at the height `y`
   */
  add(who, m, dims, left, right, fog, ground) {
    this.begin();
    const l = Math.hypot(m[8], m[10]);
    if (l < 0.3 || m[5] < 0.3 || !(left + right + fog > 0.004)) return;   // on its side or on its roof
    const again = who.lightFrame === this._frame;
    if (!again && this.count === this.capacity) this._make(this.capacity * 2);
    const i = again ? who.lightSlot : this.count++;
    who.lightFrame = this._frame; who.lightSlot = i;
    const { iAt, iWay, iLamps, iLeft, iInnerL, iMiddle, iInnerR, iRight, iFoot } = this.mesh.geometry.attributes;
    const fx = -m[8] / l; const fz = -m[10] / l; const nose = dims.wheelbase / 2 + dims.overhangF - 0.1;
    const x = m[12]; const y = m[13]; const z = m[14];
    iAt.setXYZW(i, x, y, z, nose);
    iWay.setXYZW(i, fx, fz, dims.trackR ? dims.width * 0.36 : 0.05, fog);
    this._now[2 * i] = x; this._now[2 * i + 1] = z;
    let ahead = 99; let aside = 0; let crowd = 0;
    for (let o = 0; o < this._others; o++) {
      const dx = this._before[2 * o] - x; const dz = this._before[2 * o + 1] - z;
      const far = dx * fx + dz * fz - nose - 2; const side = dz * fx - dx * fz;
      if (Math.abs(dx) + Math.abs(dz) > MYSELF && Math.abs(side) < 7) crowd += far < 0 ? Math.max(0, 1 + (far + nose + 2) / BUNCH) : Math.max(0, 1 - (far + nose + 2) / BUNCH);
      if (far > -1 && far < ahead && Math.abs(side) < 3) { ahead = Math.max(far, 0.3); aside = side; }
    }
    const share = (who.lightShare = (who.lightShare ?? 1) + ((who.followed ? 1 / (1 + 0.15 * crowd) : (1 + 0.9 * crowd) ** -1.8) - (who.lightShare ?? 1)) * 0.15);
    iLamps.setXYZW(i, left * share, right * share, ahead, aside);
    const h = this._heights(who, x, y, z, fx, fz, nose, ground);
    iFoot.setXYZ(i, h[0] - y, h[1] - y, h[2] - y);
    for (let r = 1; r < 5; r++) {
      const k = 4 * i + r - 1; const o = 5 * r - 2;
      iLeft.array[k] = h[o] - y; iInnerL.array[k] = h[o + 1] - y; iMiddle.array[k] = h[o + 2] - y; iInnerR.array[k] = h[o + 3] - y; iRight.array[k] = h[o + 4] - y;
    }
    for (let p = 0; p < NAMES.length; p++) {
      const a = this.mesh.geometry.attributes[NAMES[p]]; const range = this._ranges[p];
      range.count = this.count * a.itemSize;
      a.updateRanges.length = 0; a.updateRanges.push(range);
      a.needsUpdate = true;
    }
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = true;
  }

  /**
   * Heights of the world at the 23 places of a vehicle: at the nose left, middle, right, then five across at each further distance. The followed
   * one has them anew in every frame, the others in every fourth, or when they have gone or turned too far for the old ones.
   */
  _heights(who, x, y, z, fx, fz, nose, ground) {
    const old = who.lightOn ??= { h: new Float64Array(23), frame: -9, x: 0, z: 0, fx: 0, fz: 0 };
    const { h } = old; const frame = this._frame;
    if (!who.followed && frame - old.frame < KEEP && Math.abs(x - old.x) + Math.abs(z - old.z) < 1.5 && fx * old.fx + fz * old.fz > 0.9995) return h;
    old.frame = frame; old.x = x; old.z = z; old.fx = fx; old.fz = fz;
    let k = 0;
    for (let r = 0; r < 5; r++) {
      const d = nose + REACH[r]; const w = halfWidth(REACH[r]);
      for (let c = 0; c < 5; c++) if (r || c % 2 === 0) h[k++] = ground(x + fx * d - fz * w * ACROSS[c], z + fz * d + fx * w * ACROSS[c], y);
    }
    return h;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Metres above the terrain from which on something stands on a deck, or flies. */
const DECK = 0.5;
/**
 * Height of the ground below a place: the terrain, or the deck that physics knows of.
 * @param {object} ctx @param {number} x @param {number} z @param {number} y height of what is above it
 */
export function groundBelow(ctx, x, z, y) {
  const h = ctx.world.heightAt(x, z);
  if (y - h < DECK) return h;
  const { physics } = ctx.systems ?? {};
  return physics?.groundAt ? physics.groundAt(x, z, y + 1) : h;
}

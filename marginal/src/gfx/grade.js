/**
 * Colour grading in linear light, before tone mapping. All curves leave a grey of 0.18 (after exposure) exactly as it was.
 * One function of `resolve.js`; and the blur that menus ask for, two small draws while it shows.
 */
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import { passMaterial, wholeGlsl } from './quad.js';

/** `vec3 graded(vec3 c, vec2 uv)`: exposed colour in, exposed colour out. */
export const gradeGlsl = /* glsl */`
uniform float saturation;
uniform float contrast;
uniform float gain;
uniform float warmth;
uniform float vignette;
uniform vec4 tint;                       // colour of luminance 1, amount
const float GREY = 0.18;
const float WHITE = 1000.0;               // far past white; infinity would come out black

vec3 graded(vec3 c, vec2 uv) {
  c = clamp(c * gain, 0.0, WHITE);

  // Tone mapping turns strong blues towards violet: lean sea and sky to cyan first.
  float blue = max(0.0, c.b - max(c.r, c.g));
  c = max(c + vec3(-0.045, 0.02, 0.0) * blue, 0.0);

  float l = max(dot(c, LUMA), 1e-5);
  c = max(mix(vec3(l), c, saturation), 0.0);
  c *= pow(l / GREY, contrast - 1.0);
  // Sun side warm, shade a trace cool, middle grey untouched.
  c *= mix(vec3(1.0), vec3(1.025, 1.0, 0.95), smoothstep(0.3, 1.4, l));
  c *= mix(vec3(0.98, 1.0, 1.025), vec3(1.0), smoothstep(0.0, 0.12, l));
  c *= vec3(1.0 + 0.16 * warmth, 1.0, 1.0 - 0.2 * warmth);

  c = mix(c, (0.35 * c + 0.65 * dot(c, LUMA)) * tint.rgb, tint.a);
  vec2 q = uv * 2.0 - 1.0;
  return c * (1.0 - vignette * smoothstep(0.15, 1.0, dot(q, q) * 0.5));
}`;

const blurFragment = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 stride;
varying vec2 vUv;
${wholeGlsl}
void main() {
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-float(i * i) / 24.0);
    sum += min(whole(texture2D(tDiffuse, vUv + stride * float(i)).rgb), 20.0) * w;
    total += w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}`;

/** The look of the game itself, before anything `post.set` asks for. */
const LOOK = Object.freeze({ saturation: 1.06, contrast: 1.05 });

/** Luminance a tint colour is divided by, so that a tint changes the hue and not the brightness. */
export function tintLuminance(color) {
  return Math.max(0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b, 0.02);
}

/** Uniforms of `gradeGlsl`. */
export function gradeUniforms() {
  return { saturation: { value: 1 }, contrast: { value: 1 }, gain: { value: 1 }, warmth: { value: 0 }, vignette: { value: 0 }, tint: { value: new Float32Array([1, 1, 1, 0]) } };
}

/** The values of the frame into them. @param {object} u from `gradeUniforms` @param {object} now `PictureParams.now` */
export function gradeWith(u, now) {
  u.saturation.value = LOOK.saturation * now.saturation;
  u.contrast.value = LOOK.contrast * now.contrast;
  u.gain.value = now.exposure;
  u.warmth.value = now.warmth;
  u.vignette.value = now.vignette;
  const { color, amount } = now.tint;
  const l = tintLuminance(color);
  const t = u.tint.value;
  t[0] = color.r / l;
  t[1] = color.g / l;
  t[2] = color.b / l;
  t[3] = amount;
}

/** The picture blurred at a quarter of its size. Has targets only while somebody asks for it. */
export class Blur {
  /** @param {{ value: object }} scene uniform with the picture @param {(bytes: number) => void} onMemory told the size of the targets, 0 when they are gone */
  constructor(scene, onMemory) {
    this._scene = scene;
    this._size = new Vector2(1, 1);
    this._onMemory = onMemory;
    this._targets = null;
    this._u = { tDiffuse: { value: null }, stride: { value: new Vector2() } };
    this._material = passMaterial('post.blur', blurFragment, this._u);
  }

  get texture() {
    return this._targets && this._targets[1].texture;
  }

  /** @returns {[object, object][]} material, target (null: any with half floats) */
  materials() {
    return [[this._material, null]];
  }

  setSize(width, height) {
    this._size.set(width, height);
    this._drop();                                  // made again when a blur next asks for them
  }

  _make() {
    const w = Math.max(1, Math.round(this._size.x / 4));
    const h = Math.max(1, Math.round(this._size.y / 4));
    this._targets = [0, 1].map(() => new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false }));
    this._onMemory(w * h * 8 * 2);
  }

  _drop() {
    if (!this._targets) return;
    for (const rt of this._targets) rt.dispose();
    this._targets = null;
    this._onMemory(0);
  }

  /** @param {(material: object, target: object) => void} pass @param {number} amount above 0, at most 1 */
  render(pass, amount) {
    if (!this._targets) this._make();
    const [across, down] = this._targets;
    const { tDiffuse, stride } = this._u;
    // At 1 the blur is about 5 % of the picture height to either side.
    const reach = 0.05 / 8 * Math.min(1, 0.15 + amount);
    tDiffuse.value = this._scene.value;
    stride.value.set(reach * this._size.y / this._size.x, 0);
    pass(this._material, across);
    tDiffuse.value = across.texture;
    stride.value.set(0, reach);
    pass(this._material, down);
    tDiffuse.value = null;
  }

  dispose() {
    this._drop();
    this._material.dispose();
  }
}

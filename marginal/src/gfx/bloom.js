/**
 * Glow around light sources, two draws: what is brighter than a threshold goes into a small picture, whose mip levels are blurs of
 * it at every width; a second draw adds five of them up. The widths and their shares are those of three's `UnrealBloomPass`, which
 * takes thirteen draws for them.
 *
 * The bright pass is our own. The stock one has no upper limit (one pixel of sun fills the screen), passes the whole
 * colour of a pixel as soon as it crosses the threshold (a white wall in the sun flickers in and
 * out), compares scene values without the exposure, and reads one texel in four when the glow image
 * is small. And one strength cannot serve both the sun, a disc of nine pixels, and its reflection, a
 * tenth of the picture: the disc has a gain of its own, found by the depth nobody wrote.
 */
import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Vector2, WebGLRenderTarget } from 'three';
import { passMaterial, wholeGlsl } from './quad.js';
import { bloomSize } from './tiers.js';

const brightFragment = /* glsl */`
uniform sampler2D tDiffuse;
uniform highp sampler2D tDepth;
uniform float sun;
uniform float luminosityThreshold;
uniform float limit;
uniform float exposure;
uniform vec2 spread;
varying vec2 vUv;
${wholeGlsl}
// Exposed colour above the threshold, with a soft start.
vec3 bright(vec2 uv) {
  vec3 c = min(whole(texture2D(tDiffuse, uv).rgb) * exposure, limit);
  float level = max(c.r, max(c.g, c.b));                             // a red lamp counts like a white one
  float gain = 1.0;
  if (sun > 0.0 && level > luminosityThreshold) {
    #ifdef USE_REVERSED_DEPTH_BUFFER
      bool sky = texture2D(tDepth, uv).r == 0.0;
    #else
      bool sky = texture2D(tDepth, uv).r == 1.0;
    #endif
    if (sky) gain += sun * smoothstep(0.4 * limit, limit, level);
  }
  float knee = luminosityThreshold * 0.3;
  float soft = clamp(level - luminosityThreshold + knee, 0.0, 2.0 * knee);
  float over = max(soft * soft / (4.0 * knee), level - luminosityThreshold);
  return c * gain * over / max(level, 1e-4);
}

void main() {
  vec3 sum = bright(vUv + spread) + bright(vUv - spread)
    + bright(vUv + vec2(spread.x, -spread.y)) + bright(vUv + vec2(-spread.x, spread.y));
  gl_FragColor = vec4(sum * 0.25 / exposure, 1.0);
}`;

/**
 * A mip level read with a cubic B-spline, by four linear reads: the box means of the levels show as squares otherwise.
 * Together with the box it is as wide as a normal distribution of 0.65 texels of the level.
 */
const spreadFragment = /* glsl */`
uniform sampler2D tBright;
uniform float strength;
uniform int top;                          // the last level there is
varying vec2 vUv;

vec3 level(int asked) {
  int lod = min(asked, top);
  vec2 size = vec2(textureSize(tBright, lod));
  vec2 at = vUv * size - 0.5;
  vec2 f = fract(at);
  at -= f;
  vec2 g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0;
  vec2 w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f);
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 a = w0 + w1;
  vec2 b = w2 + w3;
  vec2 p = (at - 0.5 + w1 / a) / size;
  vec2 q = (at + 1.5 + w3 / b) / size;
  float l = float(lod);
  return a.y * (a.x * textureLod(tBright, p, l).rgb + b.x * textureLod(tBright, vec2(q.x, p.y), l).rgb)
    + b.y * (a.x * textureLod(tBright, vec2(p.x, q.y), l).rgb + b.x * textureLod(tBright, q, l).rgb);
}

void main() {
  vec3 sum = 0.28 * level(1) + 0.28 * level(2) + 0.58 * level(3) + 0.6 * level(5) + 0.62 * level(6) + 0.64 * level(7);
  gl_FragColor = vec4(sum * 3.0 * strength, 1.0);                  // 3: the stock pass has it, too
}`;

/** Exposed brightness (scene value × exposure) at which glow begins. Sunlit white walls reach about 1.2. */
const THRESHOLD = { day: 2.4, night: 1.1 };
/** No pixel counts as brighter than this, in the same units. */
const LIMIT = 10;
/** What the disc of the sun counts more than that, by day. */
const SUN = 20;

const mix = (a, b, t) => a + (b - a) * t;

export class Glow {
  /** @param {{ value: object }} scene uniform with the picture @param {{ value: object }} depth uniform with its depth, never written where the sky is */
  constructor(scene, depth) {
    const target = (name, minFilter) => {
      const rt = new WebGLRenderTarget(16, 16, { type: HalfFloatType, depthBuffer: false, magFilter: LinearFilter, minFilter, generateMipmaps: minFilter !== LinearFilter });
      rt.texture.name = 'post.' + name;
      return rt;
    };
    this.bright = target('bright', LinearMipmapLinearFilter);
    this.target = target('glow', LinearFilter);
    this.size = { w: 16, h: 16 };
    this._row = null;
    this._u = {
      tDiffuse: scene, tDepth: depth, luminosityThreshold: { value: 1 }, limit: { value: LIMIT }, exposure: { value: 1 },
      spread: { value: new Vector2() }, sun: { value: 0 },
    };
    this._brightMaterial = passMaterial('post.bright', brightFragment, this._u);
    this._strength = { value: 0 };
    this._top = { value: 0 };
    this._spreadMaterial = passMaterial('post.glow', spreadFragment, { tBright: { value: this.bright.texture }, strength: this._strength, top: this._top });
  }

  get texture() {
    return this.target.texture;
  }

  /** Bytes of both pictures. */
  get bytes() {
    return this.size.w * this.size.h * 8 * (1 + 4 / 3);
  }

  /** @returns {[object, object][]} material, target */
  materials() {
    return [[this._brightMaterial, this.bright], [this._spreadMaterial, this.target]];
  }

  /** Apply a row of the tier table; call `setSize` afterwards. */
  configure(row) {
    this._row = row;
  }

  /** Follow the light of the scene. @param {number} night 0…1 */
  light(night, exposure) {
    this._u.luminosityThreshold.value = mix(THRESHOLD.day, THRESHOLD.night, night);
    this._strength.value = mix(this._row.day, this._row.night, night);
    this._u.sun.value = SUN * Math.max(0, 1 - 4 * night);
    this._u.exposure.value = Math.max(exposure, 1e-3);
  }

  setSize(width, height) {
    if (!this._row) return;
    const size = bloomSize(width, height, this._row.lines);
    this.size = size;
    this.bright.setSize(size.w, size.h);
    this.target.setSize(size.w, size.h);
    this._top.value = Math.floor(Math.log2(Math.max(size.w, size.h)));
    // Four bilinear reads cover the block of picture pixels under one glow pixel evenly.
    this._u.spread.value.set(0.25 / size.w, 0.25 / size.h);
  }

  /** @param {(material: object, target: object) => void} pass */
  render(pass) {
    pass(this._brightMaterial, this.bright);         // three makes the mip levels when it leaves the target
    pass(this._spreadMaterial, this.target);
  }

  dispose() {
    this.bright.dispose();
    this.target.dispose();
    this._brightMaterial.dispose();
    this._spreadMaterial.dispose();
  }
}

/**
 * Glow around light sources: `UnrealBloomPass` with a bright pass of our own.
 *
 * The stock bright pass has no upper limit (one pixel of sun fills the screen), passes the whole
 * colour of a pixel as soon as it crosses the threshold (a white wall in the sun flickers in and
 * out), compares scene values without the exposure, and reads one texel in four when the glow image
 * is small. And one strength cannot serve both the sun, a disc of nine pixels, and its reflection, a
 * tenth of the picture: the disc has a gain of its own, found by the depth nobody wrote. The blur and the composition are the stock ones.
 */
import { NoBlending, ShaderMaterial, Vector2 } from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { quadVertex } from './ao.js';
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

// Exposed colour above the threshold, with a soft start.
vec3 bright(vec2 uv) {
  vec3 c = min(max(texture2D(tDiffuse, uv).rgb * exposure, 0.0), limit);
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

/** Exposed brightness (scene value × exposure) at which glow begins. Sunlit white walls reach about 1.2. */
const THRESHOLD = { day: 2.4, night: 1.1 };
/** No pixel counts as brighter than this, in the same units. */
const LIMIT = 10;
/** What the disc of the sun counts more than that, by day. */
const SUN = 20;

const mix = (a, b, t) => a + (b - a) * t;

/** Glow, thirteen draw calls. */
export class GlowPass extends UnrealBloomPass {
  constructor() {
    super(new Vector2(16, 16), 0, 0.55, 1);
    this._row = null;
    this.materialHighPassFilter.dispose();
    Object.assign(this.highPassUniforms, { limit: { value: LIMIT }, exposure: { value: 1 }, spread: { value: new Vector2() }, tDepth: { value: null }, sun: { value: 0 } });
    this.materialHighPassFilter = new ShaderMaterial({
      name: 'post.bright', uniforms: this.highPassUniforms, vertexShader: quadVertex, fragmentShader: brightFragment,
      blending: NoBlending, depthTest: false, depthWrite: false,
    });
  }

  /** Apply a row of the tier table; call `setSize` afterwards. */
  configure(row) {
    this._row = row;
  }

  /** @param {object} texture `ctx.gfx.sceneRT.depthTexture`, never written where the sky is */
  set depthTexture(texture) {
    this.highPassUniforms.tDepth.value = texture;
  }

  /** Follow the light of the scene. @param {number} night 0…1 */
  light(night, exposure) {
    this.threshold = mix(THRESHOLD.day, THRESHOLD.night, night);
    this.strength = mix(this._row.day, this._row.night, night);
    this.highPassUniforms.sun.value = SUN * Math.max(0, 1 - 4 * night);
    this.highPassUniforms.exposure.value = Math.max(exposure, 1e-3);
  }

  setSize(width, height) {
    if (!this._row) return;
    const size = bloomSize(width, height, this._row.lines);
    super.setSize(size.w * 2, size.h * 2);          // the stock pass halves what it is given
    // Four bilinear reads cover the block of picture pixels under one glow pixel evenly.
    this.highPassUniforms.spread.value.set(0.25 / size.w, 0.25 / size.h);
    this.size = size;
  }

  dispose() {
    super.dispose();
    this.materialHighPassFilter.dispose();          // the stock pass forgets it
  }
}

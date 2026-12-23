/**
 * Colour grading in linear light, before tone mapping, with the blur that menus ask for.
 * All curves leave a grey of 0.18 (after exposure) exactly as it was.
 */
import { HalfFloatType, NoBlending, ShaderMaterial, Vector2, WebGLRenderTarget } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { quadVertex } from './ao.js';

const gradeFragment = /* glsl */`
uniform sampler2D tDiffuse;
uniform sampler2D tBlur;
uniform float exposure;
uniform float saturation;
uniform float contrast;
uniform float gain;
uniform float warmth;
uniform float vignette;
uniform float blur;
uniform vec4 tint;                       // colour of luminance 1, amount
varying vec2 vUv;

const float GREY = 0.18;
const float WHITE = 1000.0;               // far past white; infinity would come out black

void main() {
  vec3 c = min(texture2D(tDiffuse, vUv).rgb, 60000.0);
  if (blur > 0.0) c = mix(c, texture2D(tBlur, vUv).rgb, min(1.0, blur * 4.0));
  c = clamp(c * exposure * gain, 0.0, WHITE);

  // Tone mapping turns strong blues towards violet: lean sea and sky to cyan first.
  float blue = max(0.0, c.b - max(c.r, c.g));
  c = max(c + vec3(-0.045, 0.02, 0.0) * blue, 0.0);

  float l = max(luminance(c), 1e-5);
  c = max(mix(vec3(l), c, saturation), 0.0);
  c *= pow(l / GREY, contrast - 1.0);
  // Sun side warm, shade a trace cool, middle grey untouched.
  c *= mix(vec3(1.0), vec3(1.025, 1.0, 0.95), smoothstep(0.3, 1.4, l));
  c *= mix(vec3(0.98, 1.0, 1.025), vec3(1.0), smoothstep(0.0, 0.12, l));
  c *= vec3(1.0 + 0.16 * warmth, 1.0, 1.0 - 0.2 * warmth);

  c = mix(c, (0.35 * c + 0.65 * luminance(c)) * tint.rgb, tint.a);
  vec2 q = vUv * 2.0 - 1.0;
  c *= 1.0 - vignette * smoothstep(0.15, 1.0, dot(q, q) * 0.5);
  gl_FragColor = vec4(min(c / exposure, 60000.0), 1.0);
}`;

const blurFragment = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 stride;
varying vec2 vUv;
void main() {
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-float(i * i) / 24.0);
    sum += min(max(texture2D(tDiffuse, vUv + stride * float(i)).rgb, 0.0), 20.0) * w;
    total += w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}`;

/** The look of the game itself, before anything `post.set` asks for. */
const LOOK = Object.freeze({ saturation: 1.06, contrast: 1.05 });

/** One draw call, three while `blur` is above zero. */
export class GradePass extends ShaderPass {
  /** @param {(bytes: number) => void} onBlurMemory told the size of the blur targets, 0 when they are gone */
  constructor(onBlurMemory) {
    super(new ShaderMaterial({
      name: 'post.grade', vertexShader: quadVertex, fragmentShader: gradeFragment,
      uniforms: {
        tDiffuse: { value: null }, tBlur: { value: null }, exposure: { value: 1 }, saturation: { value: 1 }, contrast: { value: 1 },
        gain: { value: 1 }, warmth: { value: 0 }, vignette: { value: 0 }, blur: { value: 0 }, tint: { value: null },
      },
      blending: NoBlending, depthTest: false, depthWrite: false,
    }));
    this.uniforms.tint.value = this._tint = [1, 1, 1, 0];
    this._size = new Vector2(1, 1);
    this._onBlurMemory = onBlurMemory;
    this._blurTargets = null;
    this._blurMaterial = new ShaderMaterial({
      name: 'post.blur', vertexShader: quadVertex, fragmentShader: blurFragment,
      uniforms: { tDiffuse: { value: null }, stride: { value: new Vector2() } },
      blending: NoBlending, depthTest: false, depthWrite: false,
    });
  }

  /** Take the values of the frame. @param {object} now `PictureParams.now` */
  apply(now, exposure) {
    const u = this.uniforms;
    u.exposure.value = Math.max(exposure, 1e-3);
    u.saturation.value = LOOK.saturation * now.saturation;
    u.contrast.value = LOOK.contrast * now.contrast;
    u.gain.value = now.exposure;
    u.warmth.value = now.warmth;
    u.vignette.value = now.vignette;
    u.blur.value = now.blur;
    const { color, amount } = now.tint;
    const l = tintLuminance(color);
    this._tint[0] = color.r / l;
    this._tint[1] = color.g / l;
    this._tint[2] = color.b / l;
    this._tint[3] = amount;
  }

  setSize(width, height) {
    this._size.set(width, height);
    this._dropBlur();                              // made again when a blur next asks for them
  }

  _makeBlur() {
    const w = Math.max(1, Math.round(this._size.x / 4));
    const h = Math.max(1, Math.round(this._size.y / 4));
    this._blurTargets = [0, 1].map(() => new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false }));
    this._onBlurMemory(w * h * 8 * 2);
  }

  _dropBlur() {
    if (!this._blurTargets) return;
    for (const rt of this._blurTargets) rt.dispose();
    this._blurTargets = null;
    this.uniforms.tBlur.value = null;
    this._onBlurMemory(0);
  }

  render(renderer, writeBuffer, readBuffer) {
    if (this.uniforms.blur.value > 0) this._blur(renderer, readBuffer);
    super.render(renderer, writeBuffer, readBuffer);
  }

  _blur(renderer, readBuffer) {
    if (!this._blurTargets) this._makeBlur();
    const [across, down] = this._blurTargets;
    const { tDiffuse, stride } = this._blurMaterial.uniforms;
    // At 1 the blur is about 5 % of the picture height to either side.
    const reach = 0.05 / 8 * Math.min(1, 0.15 + this.uniforms.blur.value);
    const quad = this._fsQuad;
    quad.material = this._blurMaterial;
    tDiffuse.value = readBuffer.texture;
    stride.value.set(reach * this._size.y / this._size.x, 0);
    renderer.setRenderTarget(across);
    quad.render(renderer);
    tDiffuse.value = across.texture;
    stride.value.set(0, reach);
    renderer.setRenderTarget(down);
    quad.render(renderer);
    this.uniforms.tBlur.value = down.texture;
    quad.material = this.material;
  }

  dispose() {
    super.dispose();
    this._blurMaterial.dispose();
    this._dropBlur();
  }
}

/** Luminance a tint colour is divided by, so that a tint changes the hue and not the brightness. */
export function tintLuminance(color) {
  return Math.max(0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b, 0.02);
}

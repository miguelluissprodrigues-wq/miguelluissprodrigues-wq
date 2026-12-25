/**
 * The last draw, and the only one that covers the whole canvas: it takes the scene as it was drawn and does everything that is left
 * for each pixel at once: smooth edges, sharpness, shade in corners, glow, blur, grading, tone mapping, sRGB, fade, and half a step of
 * noise, without which the 8 bits of the canvas show as bands in a clear sky. No picture in between is stored or read back.
 *
 * Two programs. *Full* mixes a pixel with the neighbour that the two passes of `EdgeFinder` (SMAA) name; *quick* finds edges itself, after
 * the well-known FXAA: where the brightness of the four neighbours differs, it looks along the edge for its ends, a few texels to
 * either side, and mixes the pixel with the one across by its place between them. Colours are compared as the screen will show them and
 * mixed with highlights compressed, or a sunlit pixel wins over a dark one and the steps stay.
 */
import { SRGBColorSpace } from 'three';
import { occlusionAt } from './ao.js';
import { gradeGlsl, gradeUniforms, gradeWith } from './grade.js';
import { passMaterial, wholeGlsl } from './quad.js';

const FULL = /* glsl */`
uniform sampler2D tWeights;

vec3 smoothed(ivec2 p, vec3 c, float e, vec2 texel) {
  vec4 a;
  a.xz = texelFetch(tWeights, p, 0).xz;
  a.y = texelFetchOffset(tWeights, p, 0, ivec2(0, -1)).g;
  a.w = texelFetchOffset(tWeights, p, 0, ivec2(1, 0)).a;
  if (a.x + a.y + a.z + a.w < 1e-5) return c;
  // One line at most is mixed across: the one with the greatest share.
  vec2 way = vec2(a.w > a.z ? a.w : -a.z, a.y > a.x ? -a.y : a.x);
  if (abs(way.x) > abs(way.y)) way.y = 0.0; else way.x = 0.0;
  return unsqueeze(mix(squeeze(c, e), squeeze(at(p + ivec2(sign(way))), e), max(abs(way.x), abs(way.y))), e);
}`;

const QUICK = /* glsl */`
float along(vec2 uv, float e) { return seen(whole(textureLod(tScene, uv, 0.0).rgb), e); }

vec3 smoothed(ivec2 p, vec3 c, float e, vec2 texel) {
  float m = seen(c, e);
  vec3 cn = at(p + ivec2(0, 1)); vec3 cs = at(p - ivec2(0, 1)); vec3 ce = at(p + ivec2(1, 0)); vec3 cw = at(p - ivec2(1, 0));
  float n = seen(cn, e); float s = seen(cs, e); float o = seen(ce, e); float w = seen(cw, e);
  float low = min(m, min(min(n, s), min(o, w)));
  float high = max(m, max(max(n, s), max(o, w)));
  float range = high - low;
  if (range < max(0.045, high * 0.11)) return c;
  float nw = seen(at(p + ivec2(-1, 1)), e); float no = seen(at(p + ivec2(1, 1)), e);
  float sw = seen(at(p + ivec2(-1, -1)), e); float so = seen(at(p + ivec2(1, -1)), e);
  // Single bright or dark pixels and thin lines.
  float sub = smoothstep(0.0, 1.0, clamp(abs((2.0 * (n + s + o + w) + nw + no + sw + so) / 12.0 - m) / range, 0.0, 1.0));
  sub *= 0.6 * sub;
  float flat1 = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(no + so - 2.0 * o);
  float upright = abs(nw + no - 2.0 * n) + 2.0 * abs(w + o - 2.0 * m) + abs(sw + so - 2.0 * s);
  bool level = flat1 >= upright;                      // the edge runs across the screen
  float l1 = level ? s : w;
  float l2 = level ? n : o;
  bool first = abs(l1 - m) >= abs(l2 - m);
  float slope = 0.25 * max(abs(l1 - m), abs(l2 - m));
  float mean = 0.5 * ((first ? l1 : l2) + m);
  vec2 across = (level ? vec2(0.0, texel.y) : vec2(texel.x, 0.0)) * (first ? -1.0 : 1.0);
  vec2 dir = level ? vec2(texel.x, 0.0) : vec2(0.0, texel.y);
  vec2 from = (vec2(p) + 0.5) * texel + 0.5 * across;
  float a = 0.0; float b = 0.0; float da = 0.0; float db = 0.0;
  bool endA = false; bool endB = false;
  for (int i = 0; i < 5; i++) {
    float step1 = i == 0 ? 1.0 : i == 4 ? 3.0 : 1.5;
    if (!endA) { a += step1; da = along(from - dir * a, e) - mean; endA = abs(da) >= slope; }
    if (!endB) { b += step1; db = along(from + dir * b, e) - mean; endB = abs(db) >= slope; }
    if (endA && endB) break;
  }
  float d = min(a, b);
  bool right = ((a < b ? da : db) < 0.0) != (m - mean < 0.0);
  float share = max(right && (endA || endB) ? 0.5 - d / (a + b) : 0.0, sub);
  if (!(share > 0.0)) return c;                         // also where infinity has made no number of it
  vec3 other = level ? (first ? cs : cn) : (first ? cw : ce);
  return unsqueeze(mix(squeeze(c, e), squeeze(other, e), share), e);
}`;

const fragment = (find) => /* glsl */`
#include <tonemapping_pars_fragment>
uniform sampler2D tScene;
uniform sampler2D tGlow;
uniform sampler2D tBlur;
uniform vec4 parts;                       // 1 or 0: smooth edges, occlusion, glow, grading
uniform float blur;
uniform float sharp;
uniform vec4 fade;
uniform float dither;
uniform bool show;
varying vec2 vUv;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
${wholeGlsl}
${occlusionAt}
${gradeGlsl}

vec3 at(ivec2 p) { return whole(texelFetch(tScene, clamp(p, ivec2(0), textureSize(tScene, 0) - 1), 0).rgb); }
// About what the screen will show of it.
float seen(vec3 c, float e) {
  float y = dot(c, vec3(0.3, 0.59, 0.11)) * e;
  return sqrt(y / (y + 0.8));
}
vec3 squeeze(vec3 c, float e) { return c / (1.0 + e * max(c.r, max(c.g, c.b))); }
vec3 unsqueeze(vec3 c, float e) { return c / max(1.0 - e * max(c.r, max(c.g, c.b)), 1e-3); }
${find}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float e = max(toneMappingExposure, 1e-3);
  vec2 texel = 1.0 / vec2(textureSize(tScene, 0));
  vec3 c = at(p);
  vec3 raw = c;
  if (parts.x > 0.0) c = smoothed(p, c, e, texel);
  if (sharp > 0.0) {                                    // the picture will be enlarged: give back what that blurs, never beyond the neighbours
    float n = seen(at(p + ivec2(0, 1)), e); float s = seen(at(p - ivec2(0, 1)), e);
    float o = seen(at(p + ivec2(1, 0)), e); float w = seen(at(p - ivec2(1, 0)), e);
    float was = seen(c, e);
    float want = clamp(was + sharp * (was - 0.25 * (n + s + o + w)), min(was, min(min(n, s), min(o, w))), max(was, max(max(n, s), max(o, w))));
    want *= want; was *= was;
    c *= clamp(want * (1.0 - was) / max(was * (1.0 - want), 1e-5), 0.5, 2.0);
  }
  if (parts.y > 0.0) {
    float ao = occlusionAt(p);
    // Lamps, the sun on water and other sources make their own light: nothing takes it away.
    c *= mix(ao, 1.0, smoothstep(1.0, 3.0, max(raw.r, max(raw.g, raw.b)) * e));
    if (show) c = vec3(ao * 0.6);
  }
  if (parts.z > 0.0) c += texture2D(tGlow, vUv).rgb;
  if (blur > 0.0) c = mix(c, texture2D(tBlur, vUv).rgb, min(1.0, blur * 4.0));
  if (parts.w > 0.0) c = graded(c * e, vUv) / e;
  gl_FragColor = sRGBTransferOETF(vec4(ACESFilmicToneMapping(min(c, 60000.0)), 1.0));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor.rgb = mix(gl_FragColor.rgb + dither * noise / 255.0, fade.rgb, fade.a);
}`;

/** Sharpness for a picture that is drawn at `scale` of its size: none at 1, all of it from 0.75 down. */
export const sharpFor = (scale) => 0.7 * Math.min(Math.max((1 - scale) / 0.25, 0), 1);

export class Resolve {
  /** @param {{ scene: object, depth: object, inverse: object }} shared uniforms */
  constructor({ scene, depth, inverse }) {
    this.uniforms = {
      tScene: scene, tDepth: depth, cameraProjectionMatrixInverse: inverse, tOcclusion: { value: null }, aoReach: { value: 1 }, tGlow: { value: null }, tBlur: { value: null },
      tWeights: { value: null }, parts: { value: new Float32Array(4) }, blur: { value: 0 }, sharp: { value: 0 }, fade: { value: new Float32Array(4) }, dither: { value: 1 }, show: { value: false },
      ...gradeUniforms(),
    };
    this.full = passMaterial('post.resolve', fragment(FULL), this.uniforms);
    this.quick = passMaterial('post.resolveQuick', fragment(QUICK), this.uniforms);
    this._scratch = { r: 0, g: 0, b: 0 };
  }

  /** @returns {[object, object][]} material, target (null: the canvas) */
  materials() {
    return [[this.full, null], [this.quick, null]];
  }

  /** The values of the frame. @param {object} now `PictureParams.now` @param {{ smaa: boolean, ao: boolean, bloom: boolean, grade: boolean }} on */
  apply(now, on) {
    const u = this.uniforms;
    gradeWith(u, now);
    u.blur.value = now.blur;
    const k = u.parts.value;
    k[0] = on.smaa ? 1 : 0;
    k[1] = on.ao ? 1 : 0;
    k[2] = on.bloom ? 1 : 0;
    k[3] = on.grade ? 1 : 0;
    const { color, amount } = now.fade;
    color.getRGB(this._scratch, SRGBColorSpace);
    const f = u.fade.value;
    f[0] = this._scratch.r;
    f[1] = this._scratch.g;
    f[2] = this._scratch.b;
    f[3] = amount;
  }

  dispose() {
    this.full.dispose();
    this.quick.dispose();
  }
}

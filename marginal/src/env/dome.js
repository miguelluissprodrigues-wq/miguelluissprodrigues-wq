/**
 * Everything drawn in the sky: one full-screen triangle on the far plane (air, haze, sun, moon,
 * clouds, fog banks) and the stars behind it. Two draw calls, no per-frame geometry work.
 *
 * The stars are drawn first and the sky over them, premultiplied: its alpha is what the clouds and
 * the moon let through.
 */
import {
  BufferAttribute, BufferGeometry, CustomBlending, Data3DTexture, DataUtils, DoubleSide, HalfFloatType,
  LinearFilter, Matrix3, Mesh, NoBlending, OneFactor, Points,
  RGBAFormat, ShaderMaterial, SrcAlphaFactor, Vector2, Vector3, ZeroFactor,
} from 'three';
import { NX, NY, NZ } from './atmosphere.js';
import { BASE, CLOUD_TILE, CRUMBS, DEPTH, PANORAMA_GLSL } from './clouds.js';
import { SIZE } from './noise.js';
import { starField } from './stars.js';

/** Directions of the skyline in the environment capture. */
export const SKYLINE = 32;

const VERTEX = (farPlane) => `
varying vec3 vRay;
void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
  // The view ray of this corner; the three corners interpolate exactly.
  vec3 ray = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
  vRay = transpose(mat3(viewMatrix)) * ray;
  ${farPlane}
}`;

const FRAGMENT = (haze) => `
precision highp sampler3D;
uniform sampler3D uAir, uHaze;
uniform sampler2D uNoise;
uniform vec3 uSunDir, uMoonDir, uSunColor, uFogColor, uCamPos;
uniform float uSunCoord, uLevel, uDisc, uMoonDisc, uGrey, uHazeTop, uPixel, uDither, uDepth;
uniform float uCumulus, uCirrus, uLid, uBank;
uniform vec3 uNightSky, uCloudLight, uCloudShade, uLidColor, uGround;
uniform vec2 uDrift, uHighDrift;
varying vec3 vRay;
${haze}
const float PI = 3.14159265;

/** Even noise in 0…1, fixed to the screen. */
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

/** Distance along a ray to a shell at height h over a slightly small earth: layers sink at the horizon. */
float shell(float up, float h) { return 2.0 * h / (up + sqrt(up * up + h * 0.0000028)); }

/** Noise at a ground position, blurred to the size of a pixel there, so that it never shimmers. */
vec4 noiseAt(vec2 p, float scale, float pixel) {
  float lod = log2(max(pixel / scale * ${SIZE}.0, 1.0));
  return textureLod(uNoise, p / scale, lod);
}

vec3 clearSky(vec3 d, float cosSun) {
  float az = acos(clamp(dot(normalize(d.xz + vec2(1e-6, 0.0)), normalize(uSunDir.xz + vec2(1e-6, 0.0))), -1.0, 1.0)) / PI;
  float el = sqrt(asin(clamp(d.y, 0.0, 1.0)) / (0.5 * PI));
  vec3 size = vec3(${NX}.0, ${NY}.0, ${NZ}.0);
  vec3 at = (vec3(az, el, uSunCoord) * (size - 1.0) + 0.5) / size;
  vec3 air = texture(uAir, at).rgb;
  vec3 haze = texture(uHaze, at).rgb;
  float g = 0.74;
  float phase = (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * cosSun, 1.5));
  phase = min(phase, 1.5) + 0.03;
  vec3 c = air + haze * phase;
  // Film tone mapping pales bright colours: give the sky its depth back, and hold the brightest parts.
  float l = luma(c);
  c = max(mix(vec3(l), c, uDepth), 0.0) / (1.0 + 0.09 * l);
  return c * uLevel + uNightSky * mix(1.7, 0.75, smoothstep(0.0, 0.5, d.y));
}

/** Size of the detail to read from a slice at distance t: a pixel, or the way to the next slice. */
float detail(vec3 d, float t, float gap) { return max(t * uPixel / sqrt(max(d.y, 0.05)), gap * 0.45); }

/** Where a ray crosses the slice at height hn (0…1), and in z the distance along it. */
vec3 slice(vec3 d, float hn) {
  float t = shell(d.y, 950.0 + 430.0 * hn);
  return vec3(uCamPos.xz + d.xz * t + uDrift, t);
}

/** Crumbs of the edge, and the height of the heap a little further towards the sun. */
vec2 inside(vec3 d, vec3 at, float hn, float gap, vec2 toSun) {
  float pixel = detail(d, at.z, gap);
  return vec2(noiseAt(at.xy + d.xz * 40.0 * hn, 2900.0, pixel).g, noiseAt(at.xy + toSun, ${CLOUD_TILE}.0, pixel).r);
}

#ifdef PANORAMA
uniform sampler2D uPanorama;
uniform sampler3D uSolid;
uniform vec2 uPanoramaAt;
${PANORAMA_GLSL}
/** The painted heaps, slid to where wind and camera have taken them, each at its own height. */
vec4 cumulus(vec3 d, float cosSun) {
  vec2 moved = uCamPos.xz + uDrift - uPanoramaAt;
  float t = shell(d.y, ${BASE + DEPTH * 0.4}.0);
  // The height of what is seen here, taken over a few texels: where it jumps, the crumbs below would be drawn out into lines.
  // Eight bits of a thin veil say little about it: it tends to 0.4 there.
  vec2 uv = panoramaAt(normalize(d * t + vec3(moved.x, 0.0, moved.y)));
  vec2 texel = 2.0 / vec2(textureSize(uPanorama, 0));
  vec2 seen = textureLod(uPanorama, uv + texel, 0.0).ba + textureLod(uPanorama, uv - texel, 0.0).ba
    + textureLod(uPanorama, uv + vec2(texel.x, -texel.y), 0.0).ba + textureLod(uPanorama, uv + vec2(-texel.x, texel.y), 0.0).ba;
  float high = ${BASE}.0 + ${DEPTH}.0 * min((seen.y + 0.032) / (seen.x + 0.08), 1.0);
  t = shell(d.y, high);
  // Metres that a pixel covers there, more where the surface runs away from the eye.
  float cover = max(t * uPixel, fwidth(t));
  vec4 heap = textureLod(uPanorama, panoramaAt(normalize(d * t + vec3(moved.x, 0.0, moved.y))), 0.0);
  if (heap.b < 0.004) return vec4(0.0, 0.0, 0.0, 1.0);
  // Pixels in a texel: 1.9 in a picture 720 high, 2.7 to 4 on the phone.
  float many = 6.2831853 / float(textureSize(uPanorama, 0).x) / uPixel;
  float firm = clamp((many - 1.95) / 1.4, 0.0, 1.0);
  // The picture is coarser than the screen. Solid crumbs that stay with the cloud make its edge firm and ragged and give the
  // sunlit flanks relief; where a pixel is too large to show them they fade, or they would sparkle, and
  // where a texel is no larger than a pixel nothing is sharpened.
  float show = firm * (1.0 - smoothstep(3.0, 14.0, cover));
  float crumb = 0.0; float relief = 0.0;
  if (show > 0.0) {
    vec3 at = vec3(uCamPos.x + uDrift.x + d.x * t, high, uCamPos.z + uDrift.y + d.z * t) / ${CRUMBS}.0;
    crumb = (textureLod(uSolid, at, 0.0).r - 0.48) * show;
    relief = crumb - (textureLod(uSolid, at + uSunDir * 0.06, 0.0).r - 0.48) * show;
  }
  float edge = min(heap.b * (1.0 - heap.b) * 5.0, 1.0);
  float a = clamp((heap.b + crumb * 1.2 * edge - 0.42) * (1.0 + 1.9 * firm) + 0.42 + 0.08 * firm, 0.0, 1.0);
  // The outermost texels hold too little to know their height.
  a *= mix(1.0, smoothstep(0.1, 0.36, heap.b), firm);
  float lit = heap.r / heap.b;
  float k = a / heap.b * (1.0 + (relief * 0.7 + crumb * 0.12) * (0.12 + 0.88 * smoothstep(0.1, 0.6, lit)));
  float silver = pow(max(cosSun, 0.0), 10.0) * (1.0 - a * 0.7);
  vec3 c = (uCloudLight * heap.r * (1.15 + 1.9 * silver) + uCloudShade * heap.g * 1.05) * k;
  // Air in front of the far ones.
  c = mix(c, uFogColor * a, 1.0 - exp(-t * 0.000022));
  return vec4(c, 1.0 - a);
}
#else
/**
 * Heaps with flat bases, marched from base to top. Returns light and what passes through.
 * The noise is read at a few slices and runs straight between them, where the density is worked out
 * at finer steps: no terraces, and no grain on the screen, which would crawl when the camera turns.
 */
vec4 cumulus(vec3 d, float cosSun) {
  vec3 light = vec3(0.0);
  float through = 1.0;
  float threshold = 1.0 - uCumulus * 0.86;
  vec2 toSun = uSunDir.xz * (190.0 / max(length(uSunDir.xz), 0.05));
  float silver = pow(max(cosSun, 0.0), 10.0);
  // Low rays cross the layer at a slant and need more slices.
  float count = floor(float(CLOUD_STEPS) * (1.0 + 1.6 * (1.0 - smoothstep(0.06, 0.45, d.y))));
  // Two slices meet the ground plan this far apart: finer detail than that would be missed by chance.
  float gap = 430.0 / count / max(d.y, 0.02);
  float h0 = 0.0;
  vec3 at0 = slice(d, 0.0);
  float n0 = noiseAt(at0.xy, ${CLOUD_TILE}.0, detail(d, at0.z, gap)).r;
  vec2 in0 = vec2(0.0);
  bool known = false;
  for (int i = 1; i < CLOUD_STEPS * 3; i++) {
    float h1 = float(i) / count;
    if (h1 > 1.001) break;
    vec3 at1 = slice(d, h1);
    float n1 = noiseAt(at1.xy, ${CLOUD_TILE}.0, detail(d, at1.z, gap)).r;
    vec2 in1 = vec2(0.0);
    bool some = max(n0, n1) > threshold;
    if (some) {
      if (!known) in0 = inside(d, at0, h0, gap, toSun);
      in1 = inside(d, at1, h1, gap, toSun);
      for (int k = 0; k < CLOUD_FINE; k++) {
        float f = (float(k) + 0.5) / float(CLOUD_FINE);
        float hn = mix(h0, h1, f);
        float n = mix(n0, n1, f);
        vec2 more = mix(in0, in1, f);
        float top = sqrt(clamp((n - threshold) / 0.34, 0.0, 1.0));
        float body = top - hn * 0.92 - (1.0 - more.x) * (0.14 + 0.2 * hn);
        float dens = smoothstep(0.0, 0.3, body);
        if (dens <= 0.0) continue;
        float a = 1.0 - exp(-dens * 11.0 / (count * float(CLOUD_FINE)));
        float shade = clamp(0.62 + 2.6 * (n - more.y) + 0.35 * hn - 0.45 * body, 0.0, 1.0);
        vec3 c = uCloudLight * shade * (0.55 + 0.45 * hn + silver * 1.6 * (1.0 - dens * 0.7))
          + uCloudShade * mix(0.62, 1.1, hn);
        light += c * a * through;
        through *= 1.0 - a;
      }
      if (through < 0.03) break;
    }
    h0 = h1;
    at0 = at1;
    n0 = n1;
    in0 = in1;
    known = some;
  }
  return vec4(light, through);
}
#endif

#ifdef CAPTURE
uniform float uSkyline[${SKYLINE}];
#endif

void main() {
  vec3 d = normalize(vRay);
  vec3 up = vec3(d.x, max(d.y, 0.0), d.z);
  float cosSun = dot(d, uSunDir);
  vec3 c = clearSky(up, cosSun);
  float through = 1.0;

#ifndef CAPTURE
  // --- sun: a disc with a darker rim, and the glare around it
  float sunAngle = acos(clamp(cosSun, -1.0, 1.0));
  vec3 sunTint = uSunColor * uDisc;
  c += sunTint * (1.1 * exp(-sunAngle * 30.0) + 0.2 * exp(-sunAngle * 7.5)) * (0.5 + uLevel);
  float rim = clamp(1.0 - sunAngle * sunAngle / 0.0000563, 0.0, 1.0);
  c += sunTint * 30.0 * smoothstep(0.0075, 0.0075 - max(uPixel, 0.0004), sunAngle) * (0.55 + 0.45 * sqrt(rim));

  // --- moon: a sphere lit by the same sun, so its phase and tilt are right
  float cosMoon = dot(d, uMoonDir);
  if (cosMoon > 0.998 && uMoonDir.y > -0.05) {
    vec3 side = (d - uMoonDir * cosMoon) / 0.0062;
    float r2 = dot(side, side);
    float disc = 1.0 - smoothstep(1.0 - uPixel * 230.0, 1.0, r2);
    if (disc > 0.0) {
      vec3 n = side - uMoonDir * sqrt(max(1.0 - r2, 0.0));
      float lit = smoothstep(-0.03, 0.22, dot(n, uSunDir));
      vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
      vec2 q = vec2(dot(side, e), dot(side, cross(uMoonDir, e)));
      float seas = textureLod(uNoise, q * 0.19 + 0.33, 1.0).a;
      vec3 face = vec3(1.0, 0.97, 0.9) * mix(0.42, 1.0, smoothstep(0.2, 0.62, seas));
      c += face * lit * disc * uMoonDisc;
      through *= 1.0 - disc;
    }
  }
  float moonAngle = acos(clamp(cosMoon, -1.0, 1.0));
  c += vec3(0.5, 0.62, 0.85) * uMoonDisc * uNightSky.b * (3.0 * exp(-moonAngle * 22.0) + 0.7 * exp(-moonAngle * 5.0));
#endif

  c = mix(c, vec3(luma(c)), uGrey);

  if (d.y > 0.006) {
    // --- cirrus, high and thin
    if (uCirrus > 0.0) {
      float t = shell(d.y, 8000.0);
      vec2 p = uCamPos.xz + d.xz * t + uHighDrift;
      float pixel = t * uPixel / sqrt(max(d.y, 0.05));
      float veil = noiseAt(p, 52000.0, pixel).b * 0.75 + noiseAt(p, 17000.0, pixel).b * 0.25;
      float a = smoothstep(0.58, 1.0, veil) * uCirrus * 0.62 * smoothstep(0.02, 0.2, d.y);
      float forward = 0.75 + 1.3 * pow(max(cosSun, 0.0), 6.0);
      c = mix(c, uCloudLight * forward * 0.8 + uCloudShade * 0.7, a);
      through *= 1.0 - a * 0.6;
    }
    // --- cumulus
    if (uCumulus > 0.004) {
      vec4 heap = cumulus(d, cosSun);
      float far = smoothstep(0.012, 0.09, d.y);
      heap.rgb = mix(vec3(0.0), heap.rgb, far);
      heap.a = mix(1.0, heap.a, far);
      c = c * heap.a + heap.rgb;
      through *= heap.a;
    }
    // --- the lid of an overcast day
    if (uLid > 0.0) {
      float t = shell(d.y, 1100.0);
      vec2 p = uCamPos.xz + d.xz * t + uDrift;
      float pixel = t * uPixel / sqrt(max(d.y, 0.05));
      float n = 0.62 * noiseAt(p, 9000.0, pixel).a + 0.38 * noiseAt(p + 700.0, 2600.0, pixel).a;
      float a = smoothstep(0.0, 0.35, uLid * 1.55 - 0.2 - (1.0 - n) * (1.0 - uLid) - 0.35 * (1.0 - uLid));
      vec3 lid = uLidColor * mix(0.66, 1.3, n) * (1.0 + 0.45 * uDisc * pow(max(cosSun, 0.0), 8.0));
      c = mix(c, lid, a);
      through *= 1.0 - a;
    }
  }

  // --- haze on the horizon, thicker over the sea to the south and west
  float sea = 0.5 + 0.5 * dot(normalize(d.xz + vec2(1e-6, 0.0)), vec2(-0.5, 0.866));
  float top = uHazeTop * mix(0.7, 1.5, sea);
  float h = max(d.y, 0.0) / top;
  float veil = exp(-h * h * 0.7 - h * 0.9);
  if (uBank > 0.0) {
    // Fog bank: solid at the bottom, torn at the top, thin overhead.
    vec2 q = vec2(atan(d.x, -d.z) / PI * 3.0, d.y * 1.2);
    float torn = textureLod(uNoise, q + uDrift / 60000.0, 1.0).a * 0.6 + textureLod(uNoise, q * 2.0 - uDrift / 45000.0, 1.0).a * 0.4;
    float bank = 1.0 - smoothstep(0.1, 0.75, d.y + (torn - 0.5) * 0.35);
    veil = max(veil, uBank * mix(0.72, 1.0, bank));
  }
  if (d.y <= 0.0) veil = 1.0;
  c = mix(c, uFogColor + gfxHazeSun(d), veil);
  through *= 1.0 - veil;

#ifdef CAPTURE
  // The skyline round the camera: hills, trees and roofs in the haze, over the ground.
  float turn = (atan(d.x, -d.z) / (2.0 * PI) + 1.0) * ${SKYLINE}.0;
  int one = int(turn) % ${SKYLINE};
  float line = mix(uSkyline[one], uSkyline[(one + 1) % ${SKYLINE}], fract(turn));
  float soft = uPixel * 0.75;
  c = mix(c, mix(uGround * 1.25, uFogColor, 0.3), step(0.0005, line) * (1.0 - smoothstep(line - soft, line + soft, d.y)));
  c = mix(c, uGround, 1.0 - smoothstep(-0.02 - soft, soft - 0.02, d.y));
  gl_FragColor = vec4(c, 1.0);
#else
  gl_FragColor = vec4(c, through);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Half a step of noise hides the bands of an 8-bit sky.
  gl_FragColor.rgb += (grain(gl_FragCoord.xy) - 0.5) * uDither * max(gl_FragColor.rgb, vec3(uDither));
#endif
}`;

const STAR_VERTEX = (farPlane) => `
attribute vec3 star;
uniform mat3 uSky;
uniform float uStars, uTime, uSize;
varying vec3 vColor;
void main() {
  vec3 d = uSky * position;
  float air = smoothstep(0.0, 0.35, d.y);
  float bright = pow(2.0, -star.x) * uStars * mix(0.15, 1.0, air);
  bright *= 1.0 + 0.22 * (1.0 - air) * sin(uTime * 7.0 + star.z);
  vec3 tint = mix(vec3(1.0), star.y > 0.0 ? vec3(1.0, 0.78, 0.55) : vec3(0.68, 0.8, 1.0), abs(star.y));
  vColor = tint * min(bright * 3.2 + uStars * 0.05 * air, 3.0);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
  gl_PointSize = uSize * mix(1.7, 3.4, clamp((2.6 - star.x) / 3.0, 0.0, 1.0));
  ${farPlane}
  if (d.y < 0.0 || uStars <= 0.0) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
}`;

const STAR_FRAGMENT = `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vColor * smoothstep(1.0, 0.1, r), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function table(data) {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = DataUtils.toHalfFloat(Math.min(data[i], 60000));
  const t = new Data3DTexture(half, NX, NY, NZ);
  t.format = RGBAFormat;
  t.type = HalfFloatType;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** The sky of the scene, and the same sky without discs for the environment capture. */
export class Dome {
  /**
   * @param {object} gfx `ctx.gfx` @param {import('./atmosphere.js').Atmosphere} atmosphere
   * @param {import('three').DataTexture} picture core's picture of the clouds, filled from `buildCloudNoise`
   * @param {{ steps: number }} knobs
   */
  constructor(gfx, atmosphere, picture, { steps }) {
    this._air = table(atmosphere.air);
    this._haze = table(atmosphere.haze);
    const u = (value) => ({ value });
    const shared = gfx.uniforms;
    this.uniforms = {
      uAir: u(this._air), uHaze: u(this._haze), uNoise: u(picture),
      uSunDir: shared.uSunDir, uMoonDir: shared.uMoonDir, uSunColor: shared.uSunColor,
      uFogColor: shared.uFogColor, uCamPos: shared.uCamPos,
      uSunCoord: u(0), uLevel: u(1), uDisc: u(1), uMoonDisc: u(0), uGrey: u(0), uHazeTop: u(0.03),
      uPixel: u(0.001), uDither: u(0), uDepth: u(1.3),
      uCumulus: u(0), uCirrus: u(0), uLid: u(0), uBank: u(0),
      uNightSky: u(new Vector3()), uCloudLight: u(new Vector3()),
      uCloudShade: u(new Vector3()), uLidColor: u(new Vector3()), uGround: u(new Vector3()),
      uDrift: u(new Vector2()), uHighDrift: u(new Vector2()),
    };
    this._triangle = new BufferGeometry();
    this._triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const { farPlane } = gfx.glsl;
    const vertexShader = VERTEX(farPlane);
    const common = { vertexShader, fragmentShader: FRAGMENT(gfx.glsl.haze), side: DoubleSide, depthWrite: false, fog: false };
    this.material = new ShaderMaterial({
      ...common, uniforms: this.uniforms, defines: { CLOUD_STEPS: steps, CLOUD_FINE: 4 }, transparent: true, blending: CustomBlending,
      blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      forceSinglePass: true,
    });
    /**
     * Its own values where the 64 px cube needs others: pixel size, the camera in its middle, and a haze
     * that does not follow the camera.
     */
    this._captureHaze = u(new Vector3());
    this._captureMaterial = new ShaderMaterial({
      ...common, defines: { CLOUD_STEPS: 5, CLOUD_FINE: 2, CAPTURE: 1 }, blending: NoBlending, depthTest: false, toneMapped: false,
      uniforms: { ...this.uniforms, uPixel: u(1 / 32), uCamPos: u(new Vector3()), uFogColor: this._captureHaze, uSkyline: u(new Float32Array(SKYLINE)) },
    });
    this._still = this._captureMaterial.uniforms.uCamPos;
    this._shared = shared;
    const { TERRAIN } = gfx.layers;
    this.sky = new Mesh(this._triangle, this.material);
    this.sky.name = 'environment.sky';
    this.sky.frustumCulled = false;
    this.sky.renderOrder = TERRAIN - 100;             // transparent list: after all solid things, before water
    this.capture = new Mesh(this._triangle, this._captureMaterial);
    this.capture.frustumCulled = false;

    const field = starField();
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(field.position, 3));
    g.setAttribute('star', new BufferAttribute(field.star, 3));
    this.starUniforms = { uSky: u(new Matrix3()), uStars: u(0), uTime: shared.uTime, uSize: u(1) };
    this.stars = new Points(g, new ShaderMaterial({
      uniforms: this.starUniforms, vertexShader: STAR_VERTEX(farPlane), fragmentShader: STAR_FRAGMENT,
      transparent: true, depthWrite: false, fog: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    }));
    this.stars.name = 'environment.stars';
    this.stars.frustumCulled = false;
    this.stars.renderOrder = TERRAIN - 101;
  }

  /**
   * Take the cumulus from a painted panorama, or march it (null). Recompiles when that changes.
   * @param {object|null} uniforms of `CloudPanorama`
   */
  setPanorama(uniforms) {
    for (const m of [this.material, this._captureMaterial]) {
      if ((m.defines.PANORAMA === 1) === !!uniforms) continue;
      if (uniforms) {
        m.defines.PANORAMA = 1;
        Object.assign(m.uniforms, uniforms);
      } else {
        delete m.defines.PANORAMA;
      }
      m.needsUpdate = true;
    }
    this._captureMaterial.uniforms.uCamPos = uniforms ? this._shared.uCamPos : this._still;
  }

  /** What the capture needs: size of its faces in pixels, and the skyline (sines of elevation, from north clockwise). */
  setCapture(size, skyline) {
    this._captureMaterial.uniforms.uPixel.value = 2 / size;
    this._captureMaterial.uniforms.uSkyline.value.set(skyline);
  }

  /** Number of cloud slices; recompiles when it changes. */
  setSteps(steps) {
    if (this.material.defines.CLOUD_STEPS === steps) return;
    this.material.defines.CLOUD_STEPS = steps;
    this.material.needsUpdate = true;
  }

  /** Copy the values of the hour. @param {object} s sky state of `light.js` @param {object} look `Weather.now` */
  set(s, look, drift, highDrift) {
    const u = this.uniforms;
    u.uSunCoord.value = s.sunCoord;
    u.uLevel.value = s.level;
    u.uDisc.value = s.disc;
    u.uDepth.value = 1.12 + 0.2 * Math.min(Math.max((s.sunDeg + 4) / 8, 0), 1);
    u.uMoonDisc.value = s.moonDisc;
    u.uGrey.value = look.grey;
    u.uHazeTop.value = look.haze;
    u.uCumulus.value = look.cumulus;
    u.uCirrus.value = look.cirrus;
    u.uLid.value = look.lid;
    u.uBank.value = look.bank;
    u.uNightSky.value.fromArray(s.nightSky);
    u.uCloudLight.value.fromArray(s.cloudLight);
    u.uCloudShade.value.fromArray(s.cloudShade);
    u.uLidColor.value.fromArray(s.lid);
    u.uGround.value.fromArray(s.ground);
    this._captureHaze.value.fromArray(s.haze);
    u.uDrift.value.copy(drift);
    u.uHighDrift.value.copy(highDrift);
    this.starUniforms.uStars.value = s.stars;
    this.stars.visible = s.stars > 0.002;
  }

  dispose() {
    this._air.dispose();
    this._haze.dispose();
    this._triangle.dispose();
    this.material.dispose();
    this._captureMaterial.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
  }
}

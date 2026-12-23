/**
 * Ambient occlusion from the depth buffer alone: `GTAOPass` with shaders of our own.
 *
 * What the stock pass of three 0.187 does wrong for this game, and what is done here instead
 * (longer in docs/systems/post.md):
 *  - at half resolution it reads depth at the corner between four texels but reconstructs the
 *    position from the pixel centre, which shades flat ground seen at a low angle: every position
 *    here is that of the centre of the texel it was read from;
 *  - it rejects occluders by a hard limit in depth (haloes, popping): here their weight falls to
 *    zero with the true distance;
 *  - its denoiser compares depth values directly and leaves grain on slanted ground: here the noise
 *    repeats every 5 × 5 pixels and a 5 × 5 mean along the depth plane removes exactly that;
 *  - it blends the small image over the large one linearly, bleeding across silhouettes: here the
 *    four nearest samples are weighted by depth;
 *  - leaves point everywhere and change from pixel to pixel, so the occlusion inside a tree crown is
 *    different in every frame of a moving camera: here depth that goes back and forth along the rays
 *    is recognised, and gets an even shade instead;
 *  - it knows neither fog nor distance nor bright light sources.
 */
import { HalfFloatType, Matrix4, NearestFilter, NoBlending, RGFormat, ShaderMaterial, Vector2, WebGLRenderTarget } from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

export const quadVertex = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** `inverseDistance` is linear in the depth buffer, reversed or not, and linear across a plane on the screen. */
const depthPars = /* glsl */`
uniform highp sampler2D tDepth;
uniform mat4 cameraProjectionMatrixInverse;
float inverseDistance(ivec2 p) {
  float depth = texelFetch(tDepth, clamp(p, ivec2(0), textureSize(tDepth, 0) - 1), 0).r;
  #ifdef USE_REVERSED_DEPTH_BUFFER
    float z = depth;
  #else
    float z = depth * 2.0 - 1.0;
  #endif
  return max(cameraProjectionMatrixInverse[2][3] * z + cameraProjectionMatrixInverse[3][3], 1e-6);
}`;

const occlusionFragment = /* glsl */`
${depthPars}
uniform float radius;
uniform float growth;
uniform float maxRadius;
uniform vec2 fade;
#include <common>

vec3 viewPosition(ivec2 p, float inverse) {
  vec2 ndc = (vec2(p) + 0.5) / vec2(textureSize(tDepth, 0)) * 2.0 - 1.0;
  return vec3(ndc.x * cameraProjectionMatrixInverse[0][0], ndc.y * cameraProjectionMatrixInverse[1][1], -1.0) / inverse;
}

// Step to the neighbour that continues the surface of this texel, not across an edge.
vec3 tangent(ivec2 p, ivec2 d, float c, vec3 centre) {
  float a1 = inverseDistance(p - d);
  float a2 = inverseDistance(p - 2 * d);
  float b1 = inverseDistance(p + d);
  float b2 = inverseDistance(p + 2 * d);
  return abs(2.0 * a1 - a2 - c) < abs(2.0 * b1 - b2 - c)
    ? centre - viewPosition(p - d, a1) : viewPosition(p + d, b1) - centre;
}

void main() {
  ivec2 size = textureSize(tDepth, 0);
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 p = min(cell * 2, size - 1);
  float inverse = inverseDistance(p);
  float distance = 1.0 / inverse;
  if (distance > fade.y) {
    gl_FragColor = vec4(1.0, distance, 0.0, 1.0);
    return;
  }
  vec3 position = viewPosition(p, inverse);
  vec3 view = normalize(-position);
  vec3 dx = tangent(p, ivec2(1, 0), inverse, position);
  vec3 dy = tangent(p, ivec2(0, 1), inverse, position);
  vec3 normal = cross(dx, dy);
  normal *= inversesqrt(max(dot(normal, normal), 1e-20));

  // Decals are lifted by polygonOffset (-2, -2), two depth steps of a pixel: that is not a kerb.
  float lift = 0.004 + 2.6 * max(abs(dx.z), abs(dy.z)) * abs(normal.z);

  float r = min(radius + growth * distance, maxRadius);
  float pixels = r * inverse / cameraProjectionMatrixInverse[1][1] * float(size.y) * 0.5;
  float limit = float(size.y) * 0.14;
  if (pixels > limit) {
    r *= limit / pixels;
    pixels = limit;
  }

  // Two orthogonal Latin squares: 25 different pairs in every 5 x 5 block.
  int a = (cell.x + 2 * cell.y) % 5;
  int b = (cell.x + 3 * cell.y) % 5;
  float turn = (float(a * 5 + b) + 0.5) / 25.0;
  float jitter = (float(b * 5 + a) + 0.5) / 25.0;

  // Along a ray over walls, ground or a kerb the depth turns round once or twice, in foliage at almost
  // every step. No single leaf gives a steady occlusion, but the share of turns is steady.
  float visible = 0.0;
  float turns = 0.0;
  float relief = 0.04 * r;                                          // smaller steps in depth count less
  for (int i = 0; i < DIRECTIONS; i++) {
    float angle = (float(i) + turn) * PI / float(DIRECTIONS);
    vec2 dir = vec2(cos(angle), sin(angle));
    vec3 across = vec3(dir, 0.0) - view * dot(vec3(dir, 0.0), view);
    vec3 axis = normalize(cross(across, view));
    vec3 inSlice = normal - axis * dot(normal, axis);
    float len = max(length(inSlice), 1e-4);
    float cosN = clamp(dot(inSlice, view) / len, 0.0, 1.0);
    float n = (dot(across, inSlice) < 0.0 ? -1.0 : 1.0) * acos(cosN);
    vec2 floorCos = vec2(cos(n + PI * 0.5), cos(n - PI * 0.5));   // the surface itself
    vec2 horizon = floorCos;
    vec2 last = vec2(distance);
    vec2 way = vec2(0.0);
    for (int j = 0; j < STEPS; j++) {
      float s = (float(j) + fract(jitter + 0.618 * float(i))) / float(STEPS);
      ivec2 offset = ivec2(round(dir * max(pixels * s * s, 1.0 + float(j))));
      for (int side = 0; side < 2; side++) {
        ivec2 q = side == 0 ? p + offset : p - offset;
        if (q.x < 0 || q.y < 0 || q.x >= size.x || q.y >= size.y) continue;
        float there = inverseDistance(q);
        float go = clamp((1.0 / there - last[side]) / relief, -1.0, 1.0);
        if (j > 0) turns += max(0.0, -go * way[side]);
        else if (side == 1) turns += max(0.0, go * way[0]);         // both sides are one ray
        last[side] = 1.0 / there;
        way[side] = go;
        vec3 delta = viewPosition(q, there) - position;
        float d = length(delta);
        float near = 1.0 - smoothstep(0.2, 1.0, d / r);
        near *= smoothstep(lift, 2.0 * lift, dot(delta, normal));
        float c = dot(delta / max(d, 1e-5), view) - 0.05;          // forgives facets and rounding
        if (side == 0) horizon.x = max(horizon.x, mix(floorCos.x, c, near));
        else horizon.y = max(horizon.y, mix(floorCos.y, c, near));
      }
    }
    vec2 h = vec2(-acos(clamp(horizon.y, -1.0, 1.0)), acos(clamp(horizon.x, -1.0, 1.0)));
    vec2 arc = (cosN + 2.0 * h * sin(n) - cos(2.0 * h - n)) * 0.25;
    visible += len * (arc.x + arc.y);
  }
  // One slice alone may see more than 1 (up to pi / 2); only the mean over the slices of a 5 x 5 block
  // is a visibility. So nothing is clamped or bent before the denoiser has taken that mean.
  float ragged = turns / float(DIRECTIONS * (2 * STEPS - 1));
  visible = mix(visible / float(DIRECTIONS), 1.0 - 0.3 * ragged, smoothstep(0.12, 0.35, ragged));
  gl_FragColor = vec4(visible, distance, 0.0, 1.0);
}`;

const denoiseFragment = /* glsl */`
${depthPars}
uniform sampler2D tDiffuse;
uniform vec2 fade;
uniform float power;
uniform float fogDensity;

float slope(ivec2 p, ivec2 d, float c) {
  float a = c - inverseDistance(p - d);
  float b = inverseDistance(p + d) - c;
  return abs(a) < abs(b) ? a : b;
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tDiffuse, 0) - 1;
  vec2 own = texelFetch(tDiffuse, cell, 0).rg;
  if (own.g > fade.y) {
    gl_FragColor = vec4(own, 0.0, 1.0);
    return;
  }
  ivec2 p = min(cell * 2, textureSize(tDepth, 0) - 1);
  float c = inverseDistance(p);
  vec2 g = vec2(slope(p, ivec2(2, 0), c), slope(p, ivec2(0, 2), c));
  float sum = 0.0;
  float total = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 s = texelFetch(tDiffuse, clamp(cell + ivec2(x, y), ivec2(0), last), 0).rg;
    float expected = c + dot(g, vec2(x, y));
    float w = max(0.0, 1.0 - abs(1.0 / s.g - expected) / (c * 0.04)) + 1e-4;
    sum += s.r * w;
    total += w;
  }
  float ao = pow(clamp(sum / total, 0.03, 1.0), power);
  float haze = exp(-pow(fogDensity * own.g, 2.0));                  // fog in front is not in the corner
  ao = mix(1.0, ao, haze * (1.0 - smoothstep(fade.x, fade.y, own.g)));
  gl_FragColor = vec4(ao, own.g, 0.0, 1.0);
}`;

const applyFragment = /* glsl */`
${depthPars}
uniform sampler2D tDiffuse;
uniform sampler2D tOcclusion;
uniform vec2 fade;
uniform float exposure;
uniform bool show;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 color = min(texelFetch(tDiffuse, p, 0).rgb, 60000.0);         // infinity would come out black
  float inverse = inverseDistance(p);
  float ao = 1.0;
  if (inverse * fade.y > 1.0) {
    ivec2 last = textureSize(tOcclusion, 0) - 1;
    ivec2 base = p / 2;
    vec2 f = vec2(p - base * 2) * 0.5;
    float sum = 0.0;
    float total = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1);
      vec2 s = texelFetch(tOcclusion, min(base + o, last), 0).rg;
      vec2 part = mix(1.0 - f, f, vec2(o));
      float w = part.x * part.y / (0.01 + abs(s.g * inverse - 1.0));
      sum += s.r * w;
      total += w;
    }
    ao = sum / max(total, 1e-6);
  }
  if (show) {
    gl_FragColor = vec4(vec3(ao * 0.6), 1.0);
    return;
  }
  // Lamps, the sun on water and other sources make their own light: nothing takes it away.
  float light = max(color.r, max(color.g, color.b)) * exposure;
  gl_FragColor = vec4(color * mix(ao, 1.0, smoothstep(1.0, 3.0, light)), 1.0);
}`;

/** Ambient occlusion at half resolution, drawn in three calls. */
export class AmbientOcclusionPass extends GTAOPass {
  /**
   * @param {object} camera the camera the depth was drawn with
   * @param {object} depthTexture `ctx.gfx.sceneRT.depthTexture`
   * @param {{ value: number }} fogDensity shared uniform
   */
  constructor(camera, depthTexture, fogDensity) {
    super(null, camera, 1, 1, { depthTexture });
    // Replace what the stock constructor made; nothing of it has reached the GPU yet.
    for (const o of [this.gtaoRenderTarget, this.pdRenderTarget, this.gtaoMaterial, this.pdMaterial, this.copyMaterial, this.blendMaterial]) o.dispose();
    const target = (name) => {
      const rt = new WebGLRenderTarget(1, 1, {
        type: HalfFloatType, format: RGFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false,
      });
      rt.texture.name = 'post.' + name;
      return rt;
    };
    this.gtaoRenderTarget = target('ao');
    this.pdRenderTarget = target('aoSmooth');

    const inverse = { value: new Matrix4() };
    const fade = { value: new Vector2(100, 200) };
    const depth = { value: depthTexture };
    const material = (name, fragmentShader, uniforms, defines = {}) => new ShaderMaterial({
      name, defines, fragmentShader, vertexShader: quadVertex,
      // `tNormal` and `resolution` only because the stock setGBuffer writes them.
      uniforms: { tDepth: depth, tNormal: { value: null }, cameraProjectionMatrixInverse: inverse, fade, ...uniforms },
      blending: NoBlending, depthTest: false, depthWrite: false,
    });
    this.gtaoMaterial = material('post.ao', occlusionFragment, {
      radius: { value: 1 }, growth: { value: 0 }, maxRadius: { value: 3 },
    }, { DIRECTIONS: 2, STEPS: 4 });
    this.pdMaterial = material('post.aoSmooth', denoiseFragment, {
      tDiffuse: { value: this.gtaoRenderTarget.texture }, power: { value: 1 }, fogDensity,
    });
    this.blendMaterial = material('post.aoApply', applyFragment, {
      tDiffuse: { value: null }, tOcclusion: { value: this.pdRenderTarget.texture }, exposure: { value: 1 }, show: { value: false },
    });
    this._inverse = inverse.value;
    this._fade = fade.value;
  }

  /** Show the occlusion instead of the picture. */
  set show(on) {
    this.blendMaterial.uniforms.show.value = on;
  }

  /** Apply a row of the tier table. */
  configure({ radius, growth, maxRadius, power, directions, steps, fade }) {
    const { uniforms, defines } = this.gtaoMaterial;
    uniforms.radius.value = radius;
    uniforms.growth.value = growth;
    uniforms.maxRadius.value = maxRadius;
    this.pdMaterial.uniforms.power.value = power;
    this._fade.fromArray(fade);
    if (defines.DIRECTIONS !== directions || defines.STEPS !== steps) {
      defines.DIRECTIONS = directions;
      defines.STEPS = steps;
      this.gtaoMaterial.needsUpdate = true;
    }
  }

  /** @param {number} width picture size in pixels; the occlusion image has half of it */
  setSize(width, height) {
    this.width = Math.ceil(width / 2);
    this.height = Math.ceil(height / 2);
    this.gtaoRenderTarget.setSize(this.width, this.height);
    this.pdRenderTarget.setSize(this.width, this.height);
  }

  render(renderer, writeBuffer, readBuffer) {
    this._inverse.copy(this.camera.projectionMatrixInverse);
    this._renderPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget);
    this._renderPass(renderer, this.pdMaterial, this.pdRenderTarget);
    const { uniforms } = this.blendMaterial;
    uniforms.tDiffuse.value = readBuffer.texture;
    uniforms.exposure.value = renderer.toneMappingExposure;
    this._renderPass(renderer, this.blendMaterial, this.renderToScreen ? null : writeBuffer);
  }

  dispose() {
    super.dispose();
    this.gtaoMaterial.dispose();                    // the stock pass forgets these two
    this.blendMaterial.dispose();
  }
}

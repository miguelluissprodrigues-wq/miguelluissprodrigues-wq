/**
 * Tileable detail textures of the ground, drawn once on the GPU into a texture array.
 * R = lightness around 0.5, G = accent mask, B and A = slope of the relief around 0.5. The last layer
 * holds four smooth noises instead (large, large, medium, fine).
 */
import {
  GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RepeatWrapping,
  Scene, ShaderMaterial, WebGLArrayRenderTarget,
} from 'three';
import { DETAIL } from './looks.js';

const VERTEX = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const FRAGMENT = `
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;
uniform int uLayer;
uniform float uTexel;

uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash(ivec2 c, int per, int seed) {
  c = ((c % per) + per) % per;
  return vec3(pcg(uvec3(uint(c.x), uint(c.y), uint(seed)))) / 4294967295.0;
}
// Value noise that repeats after per cells; p in cells.
float noise(vec2 p, int per, int seed) {
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(c, per, seed).x, hash(c + ivec2(1, 0), per, seed).x, f.x),
    mix(hash(c + ivec2(0, 1), per, seed).x, hash(c + ivec2(1, 1), per, seed).x, f.x), f.y);
}
// Noise with different cell counts along the two axes (blades, streaks).
float noise2(vec2 uv, ivec2 per, int seed) {
  vec2 p = uv * vec2(per);
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float v[4];
  for (int k = 0; k < 4; k++) {
    ivec2 g = (c + ivec2(k & 1, k >> 1)) % per;
    v[k] = hash(g, 65536, seed).x;
  }
  return mix(mix(v[0], v[1], f.x), mix(v[2], v[3], f.x), f.y);
}
float fbm(vec2 uv, int per, int octaves, int seed) {
  float s = 0.0;
  float a = 0.5;
  float t = 0.0;
  for (int o = 0; o < octaves; o++) {
    s += a * noise(uv * float(per), per, seed + o);
    t += a;
    a *= 0.5;
    per *= 2;
  }
  return s / t;
}
// Distance to the nearest and second nearest point of a jittered grid, random numbers of the nearest.
struct Cell { float f1; float f2; vec3 id; };
Cell cells(vec2 uv, int per, float jitter, int seed) {
  vec2 p = uv * float(per);
  ivec2 c = ivec2(floor(p));
  Cell r = Cell(9.0, 9.0, vec3(0.0));
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 g = c + ivec2(i, j);
    vec3 h = hash(g, per, seed);
    vec2 d = vec2(g) + 0.5 + (h.xy - 0.5) * jitter - p;
    float l = length(d);
    if (l < r.f1) { r.f2 = r.f1; r.f1 = l; r.id = hash(g, per, seed + 77); } else if (l < r.f2) r.f2 = l;
  }
  return r;
}

// x: height, y: lightness, z: accent.
vec3 surface(vec2 uv) {
  if (uLayer == 0) {                                // asphalt: stones in dark binder
    Cell a = cells(uv, 150, 0.9, 1);
    Cell b = cells(uv, 90, 1.0, 2);
    float stone = smoothstep(0.62, 0.3, a.f1);
    float big = smoothstep(0.42, 0.25, b.f1) * step(0.55, b.id.x);
    float h = stone * (0.5 + 0.5 * a.id.y) + 0.5 * big;
    float v = 0.35 + 0.3 * stone * a.id.x + 0.25 * big * b.id.y + 0.3 * (fbm(uv, 6, 4, 3) - 0.5);
    return vec3(h * 0.5, v, big * step(0.82, b.id.z) + stone * step(0.95, a.id.z));
  }
  if (uLayer == 1) {                                // calçada: small irregular limestone cubes
    vec2 w = uv + 0.0035 * vec2(noise(uv * 24.0, 24, 5) - 0.5, noise(uv * 24.0, 24, 6) - 0.5);
    Cell a = cells(w, 44, 0.42, 4);
    float gap = a.f2 - a.f1;
    float top = smoothstep(0.03, 0.2, gap);
    float v = mix(0.12, 0.5 + 0.34 * (a.id.x - 0.45), top) + 0.1 * (fbm(uv, 64, 2, 8) - 0.5);
    return vec3(top * (0.8 + 0.35 * a.id.y), v, top * step(0.93, a.id.z));
  }
  if (uLayer == 2) {                                // granite setts in rows
    float rows = 26.0;
    vec2 p = uv * vec2(20.0, rows);
    float row = floor(p.y);
    float shift = hash(ivec2(int(row), 3), 26, 9).x;
    p.x += shift;
    p += 0.12 * vec2(noise(uv * 40.0, 40, 10) - 0.5, noise(uv * 40.0, 40, 11) - 0.5);
    vec2 f = fract(p) - 0.5;
    ivec2 c = ivec2(floor(p.x), floor(p.y));
    c.x = ((c.x % 20) + 20) % 20;
    vec3 id = hash(c, 260, 12);
    vec2 e = smoothstep(vec2(0.5), vec2(0.33), abs(f));
    float top = min(e.x, e.y);
    float v = mix(0.1, 0.5 + 0.3 * (id.x - 0.5), sqrt(top)) + 0.16 * (fbm(uv, 90, 2, 13) - 0.5);
    return vec3(sqrt(top) * (0.85 + 0.3 * id.y), v, step(0.7, id.z) * top);
  }
  if (uLayer == 3 || uLayer == 10) {                // grass; closely cut turf
    bool cut = uLayer == 10;
    float s = 0.0;
    float m = 0.0;
    for (int k = 0; k < 4; k++) {
      ivec2 per = k == 0 ? ivec2(170, 38) : k == 1 ? ivec2(38, 170) : k == 2 ? ivec2(120, 60) : ivec2(64, 110);
      vec2 q = uv + vec2(0.01, -0.013) * sin(6.28318 * (uv.yx * float(2 + k)) + float(k));
      float n = noise2(fract(q), per, 20 + k);
      m = max(m, n * (0.75 + 0.25 * noise(uv * 30.0, 30, 30 + k)));
      s += n;
    }
    float clump = fbm(uv, cut ? 20 : 9, 4, 25);
    float v = mix(0.25 * s, m, 0.6);
    float h = m * (cut ? 0.5 : 0.4 + 1.2 * clump);
    float light = 0.5 + (v - 0.6) * 1.3 + (cut ? 0.2 : 0.75) * (clump - 0.5);
    float dry = smoothstep(0.52, 0.7, fbm(uv + 0.37, 7, 4, 26)) * smoothstep(0.5, 0.8, m);
    return vec3(h, light, dry);
  }
  if (uLayer == 4) {                                // earth with pebbles
    float n = fbm(uv, 5, 7, 40);
    Cell a = cells(uv, 34, 1.0, 41);
    Cell b = cells(uv, 90, 1.0, 42);
    float peb = smoothstep(0.34, 0.2, a.f1) * step(0.86, a.id.x);
    float small = smoothstep(0.36, 0.2, b.f1) * step(0.76, b.id.x);
    float tuft = smoothstep(0.55, 0.75, fbm(uv, 11, 4, 43));
    return vec3(n * 1.3 + 0.45 * peb + 0.2 * small, 0.5 + 1.1 * (n - 0.5) - 0.18 * tuft + 0.12 * small * (b.id.y - 0.3), max(peb, small * 0.6));
  }
  if (uLayer == 5) {                                // sand: wind ripples and footprints' worth of lumps
    float warp = fbm(uv, 4, 3, 50);
    float amp = smoothstep(0.35, 0.65, fbm(uv, 3, 3, 51));
    float r = sin(6.28318 * (uv.y * 34.0 + uv.x * 5.0 + 5.0 * warp));
    float lump = fbm(uv, 14, 4, 52);
    float grain = noise(uv * 250.0, 250, 53);
    return vec3(0.16 * r * amp + 0.9 * lump, 0.5 + 0.13 * r * amp + 0.5 * (lump - 0.5) + 0.3 * (grain - 0.5), step(0.96, noise(uv * 200.0, 200, 54)));
  }
  if (uLayer == 6) {                                // rock: broken blocks
    vec2 w = uv + 0.11 * vec2(fbm(uv, 7, 6, 60) - 0.5, fbm(uv, 7, 6, 61) - 0.5);
    Cell a = cells(w, 10, 1.0, 62);
    Cell b = cells(w, 27, 1.0, 63);
    float crack = smoothstep(0.0, 0.09, a.f2 - a.f1) * (0.55 + 0.45 * smoothstep(0.0, 0.12, b.f2 - b.f1));
    float n = fbm(uv, 12, 6, 64);
    return vec3(1.4 * crack * (0.6 + 0.5 * a.id.x) + 0.9 * n + 0.3 * b.id.y, 0.18 + 0.36 * crack + 0.6 * (n - 0.35) + 0.16 * (b.id.x - 0.5) + 0.34 * (fbm(uv, 90, 3, 66) - 0.5), smoothstep(0.55, 0.75, fbm(uv, 9, 4, 65)));
  }
  if (uLayer == 7) {                                // leaves, needles, low tufts
    float h = 0.0;
    float v = 0.42;
    float g = 0.0;
    for (int k = 0; k < 3; k++) {
      Cell a = cells(uv + float(k) * 0.31, 46 + 17 * k, 1.0, 70 + k);
      float leaf = smoothstep(0.42, 0.26, a.f1) * step(0.3, a.id.z);
      v = mix(v, 0.3 + 0.5 * a.id.x, leaf);
      g = mix(g, step(0.6, a.id.y), leaf);
      h = max(h, leaf * (0.4 + 0.25 * float(k)));
    }
    float tuft = smoothstep(0.42, 0.72, fbm(uv, 6, 5, 74));
    return vec3(h + 1.6 * tuft, v + 0.35 * (tuft - 0.4) * 0.8 + 0.3 * (noise(uv * 120.0, 120, 75) - 0.5) * tuft, g * (1.0 - 0.7 * tuft));
  }
  if (uLayer == 8) {                                // broken stone
    Cell a = cells(uv, 40, 1.0, 80);
    Cell b = cells(uv + 0.5, 62, 1.0, 81);
    float s = smoothstep(0.0, 0.3, a.f2 - a.f1);
    float t = smoothstep(0.0, 0.3, b.f2 - b.f1);
    float h = max(s * (0.55 + 0.6 * a.id.x), t * (0.3 + 0.6 * b.id.x));
    bool top = s * (0.55 + 0.6 * a.id.x) > t * (0.3 + 0.6 * b.id.x);
    vec3 id = top ? a.id : b.id;
    return vec3(h, 0.12 + 0.62 * h * (0.55 + 0.6 * id.y), step(0.75, id.z) * h);
  }
  if (uLayer == 9) {                                // concrete slab, one per repeat, with joints
    vec2 e = min(uv, 1.0 - uv);
    float joint = smoothstep(0.0045, 0.0015, min(e.x, e.y));
    float stain = fbm(uv, 4, 6, 90);
    Cell pore = cells(uv, 70, 1.0, 91);
    float hole = smoothstep(0.16, 0.08, pore.f1) * step(0.8, pore.id.x);
    float streak = smoothstep(0.55, 0.8, fbm(uv, 7, 4, 92));
    return vec3(1.0 - joint - 0.3 * hole + 0.12 * fbm(uv, 80, 2, 93), 0.52 + 0.9 * (stain - 0.5) - 0.4 * hole + 0.18 * (noise(uv * 220.0, 220, 94) - 0.5), max(joint, 0.5 * streak));
  }
  return vec3(0.0);
}

void main() {
  if (uLayer == ${DETAIL.length - 1}) {
    outColor = vec4(fbm(vUv, 4, 6, 100), fbm(vUv, 5, 5, 110), fbm(vUv, 16, 4, 120), fbm(vUv, 60, 3, 130));
    outColor = clamp((outColor - 0.5) * 1.45 + 0.5, 0.0, 1.0);
    return;
  }
  vec3 s = surface(vUv);
  vec2 slope = vec2(surface(fract(vUv + vec2(uTexel, 0.0))).x - s.x, surface(fract(vUv + vec2(0.0, uTexel))).x - s.x);
  outColor = vec4(clamp(s.yz, 0.0, 1.0), clamp(0.5 + 0.5 * slope, 0.0, 1.0));
}`;

/**
 * @param {object} ctx
 * @param {number} size texels a side
 * @returns {{ texture: object, bytes: number, layers: number, draw: () => Generator, dispose: () => void }} `draw` is a
 *   scheduler job that fills the layers
 */
export function createDetail(ctx, size) {
  const layers = DETAIL.length;
  const target = new WebGLArrayRenderTarget(size, size, layers, {
    depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: ctx.config.quality === 'low' ? 2 : 8,
  });
  target.texture.name = 'terrain.detail';
  const label = 'terrain.detail';
  const bytes = (size * size * 4 * layers * 4) / 3;
  ctx.gfx.track(label, bytes);
  return {
    texture: target.texture, bytes, layers,
    * draw() {
      const { renderer } = ctx;
      const material = new ShaderMaterial({
        glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, blending: NoBlending, depthTest: false, depthWrite: false,
        uniforms: { uLayer: { value: 0 }, uTexel: { value: 1 / size } },
      });
      const scene = new Scene();
      const quad = new Mesh(new PlaneGeometry(2, 2), material);
      quad.frustumCulled = false;
      scene.add(quad);
      const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
      try {
        for (let layer = 0; layer < layers; layer++) {
          material.uniforms.uLayer.value = layer;
          // The mip chain of all layers is made once, by the last draw.
          target.texture.mipmapsAutoUpdate = layer === layers - 1;
          const before = renderer.getRenderTarget();
          renderer.setRenderTarget(target, layer);
          renderer.render(scene, camera);
          renderer.setRenderTarget(before);
          yield;
        }
      } finally {
        quad.geometry.dispose();
        material.dispose();
      }
    },
    dispose() {
      ctx.gfx.untrack(label);
      target.dispose();
    },
  };
}

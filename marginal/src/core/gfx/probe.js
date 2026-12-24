/**
 * What the graphics device can do (docs/PHONE.md §6). `capabilities` reads limits and extensions; `missingFor` names what no
 * tier can do without; `probeTargets` draws a few pixels the way the tiers above Low do, and looks at the result.
 *
 * Why draw: an extension that is announced can still fail for one format, and the browsers of phones cannot be run where
 * this game is made. A wrong pixel here costs a tier; a wrong pixel in play is a black screen.
 */
import {
  AdditiveBlending, DepthTexture, FloatType, GLSL3, GreaterEqualCompare, HalfFloatType, LinearFilter, LinearMipmapLinearFilter,
  Mesh, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry, RedFormat, RGFormat, Scene, ShaderMaterial,
  UnsignedByteType, UnsignedShortType, WebGLRenderTarget,
} from 'three';

/** Extensions the build asks about, by the name used in `stats().extensions`. */
const EXTENSIONS = {
  multiDraw: 'WEBGL_multi_draw', clipControl: 'EXT_clip_control', colorBufferFloat: 'EXT_color_buffer_float',
  colorBufferHalfFloat: 'EXT_color_buffer_half_float', floatLinear: 'OES_texture_float_linear', floatBlend: 'EXT_float_blend',
  provokingVertex: 'WEBGL_provoking_vertex', anisotropy: 'EXT_texture_filter_anisotropic', parallelCompile: 'KHR_parallel_shader_compile',
};

/** `{ extensions: { [name]: boolean }, limits: { … } }` of a WebGL 2 context. */
export function capabilities(gl) {
  const extensions = {};
  for (const [name, id] of Object.entries(EXTENSIONS)) extensions[name] = gl.getExtension(id) !== null;
  const limits = {};
  for (const [name, id] of Object.entries({
    textureSize: gl.MAX_TEXTURE_SIZE, arrayLayers: gl.MAX_ARRAY_TEXTURE_LAYERS, texture3D: gl.MAX_3D_TEXTURE_SIZE,
    fragmentTextures: gl.MAX_TEXTURE_IMAGE_UNITS, vertexTextures: gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS, samples: gl.MAX_SAMPLES,
    attributes: gl.MAX_VERTEX_ATTRIBS, varyings: gl.MAX_VARYING_VECTORS,
    vertexUniforms: gl.MAX_VERTEX_UNIFORM_VECTORS, fragmentUniforms: gl.MAX_FRAGMENT_UNIFORM_VECTORS,
  })) limits[name] = gl.getParameter(id);
  return { extensions, limits };
}

/** Least limits of every tier: the height grid of the world is a texture 2501 texels wide; the rest is what WebGL 2 promises. */
const NEEDED = { textureSize: 4096, arrayLayers: 256, texture3D: 256, fragmentTextures: 16, vertexTextures: 16, attributes: 16, varyings: 15 };

/** What this browser lacks for any tier, in words for the log; `[]` when nothing is missing. */
export function missingFor({ limits }, scope = globalThis) {
  const missing = Object.keys(NEEDED).filter((k) => limits[k] < NEEDED[k]).map((k) => `${k} ${limits[k]}, needs ${NEEDED[k]}`);
  if (typeof scope.WebAssembly !== 'object') missing.push('WebAssembly');
  return missing;
}

const VERTEX = 'uniform float uZ; void main() { gl_Position = vec4(position.xy, uZ, 1.0); }';
const near = (a, b, slack) => Math.abs(a - b) <= slack;

/**
 * Draw with the formats of the post-processing chain, the scene target, the shadow map and the environment capture.
 * @param {import('three').WebGLRenderer} renderer
 * @returns {{ half: boolean, halfTwo: boolean, blend: boolean, depth: boolean, compare: boolean, samples: boolean }}
 *   `half` RGBA16F drawn, mipmapped and read with linear filtering; `halfTwo` the same for RG16F; `blend` adding into RGBA16F;
 *   `depth` a float depth texture written and fetched; `compare` a 16-bit one beside one byte of colour, compared with
 *   filtering: the formats of the shadow map (`shadows.js`); `samples` RGBA16F with 4 samples
 */
export function probeTargets(renderer) {
  const out = { half: false, halfTwo: false, blend: false, depth: false, compare: false, samples: false };
  const trash = [];
  const keep = (o) => { trash.push(o); return o; };
  const quad = new Mesh(keep(new PlaneGeometry(2, 2)));
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const target = (o, size = 4) => keep(new WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, ...o }));
  const material = (fragment, uniforms = {}, o = {}) => keep(new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: `out vec4 outColor;\n${fragment}`, uniforms: { uZ: { value: 0 }, ...uniforms },
    blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false, ...o,
  }));
  const before = renderer.getRenderTarget();
  const { autoClear } = renderer;
  const draw = (m, to, clear = true) => {
    quad.material = m;
    renderer.autoClear = clear;
    renderer.setRenderTarget(to);
    renderer.render(scene, camera);
  };
  const bytes = new Uint8Array(4);
  const read = target({});
  const pixel = (m) => {
    draw(m, read);
    renderer.readRenderTargetPixels(read, 1, 1, 1, 1, bytes);
    return bytes;
  };
  const attempt = (name, fn) => {
    try {
      out[name] = fn() === true;
    } catch {
      out[name] = false;
    }
  };
  // Left half 6, right half 2: the mean, 4, needs range, mipmaps and linear filtering.
  const halves = material('void main() { outColor = vec4(gl_FragCoord.x < 2.0 ? 6.0 : 2.0, 0.5, 0.0, 1.0); }');
  const mean = material('uniform sampler2D uMap; void main() { outColor = vec4(textureLod(uMap, vec2(0.5), 1.0).r / 8.0, textureLod(uMap, vec2(0.5), 0.0).r / 8.0, 0.0, 1.0); }', { uMap: { value: null } });
  const averages = (o) => {
    const t = target({ type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, ...o });
    draw(halves, t);
    mean.uniforms.uMap.value = t.texture;
    const p = pixel(mean);
    return near(p[0], 127, 3) && near(p[1], 127, 3);
  };
  const flat = material('uniform float uLevel; void main() { outColor = vec4(uLevel); }', { uLevel: { value: 1.5 } }, { blending: AdditiveBlending, transparent: true, premultipliedAlpha: true });
  const show = material('uniform sampler2D uMap; void main() { outColor = vec4(texelFetch(uMap, ivec2(1), 0).r / 4.0); }', { uMap: { value: null } });
  const depthTarget = (compare) => {
    const depthTexture = keep(new DepthTexture(4, 4, compare ? UnsignedShortType : FloatType));
    if (compare) {
      depthTexture.compareFunction = GreaterEqualCompare;
      depthTexture.minFilter = LinearFilter;
      depthTexture.magFilter = LinearFilter;
    }
    const t = target({ ...(compare ? { format: RedFormat, type: UnsignedByteType } : { type: HalfFloatType }), depthBuffer: true, depthTexture });
    const m = material('void main() { outColor = vec4(1.0); }', {}, { depthTest: true, depthWrite: true });
    m.uniforms.uZ.value = 0.25;
    draw(m, t);
    return depthTexture;
  };
  try {
    attempt('half', () => averages({}));
    attempt('halfTwo', () => averages({ format: RGFormat }));
    attempt('blend', () => {
      const t = target({ type: HalfFloatType });
      draw(flat, t);
      draw(flat, t, false);
      show.uniforms.uMap.value = t.texture;
      return near(pixel(show)[0], 191, 3);           // 3 of 4
    });
    attempt('depth', () => {
      const m = material('uniform highp sampler2D uMap; void main() { outColor = vec4(texelFetch(uMap, ivec2(1), 0).r); }', { uMap: { value: depthTarget(false) } });
      const v = pixel(m)[0] / 255;
      return near(v, 0.625, 0.02) || near(v, 0.25, 0.02);       // stock clip space, or 0…1 with EXT_clip_control
    });
    attempt('compare', () => {
      const m = material(`uniform highp sampler2DShadow uMap;
void main() { outColor = vec4(texture(uMap, vec3(0.5, 0.5, 0.95)), texture(uMap, vec3(0.5, 0.5, 0.05)), 0.0, 1.0); }`, { uMap: { value: depthTarget(true) } });
      const p = pixel(m);
      return p[0] > 250 && p[1] < 5;
    });
    attempt('samples', () => {
      const t = target({ type: HalfFloatType, samples: 4, depthBuffer: true });
      draw(halves, t);
      show.uniforms.uMap.value = t.texture;
      return near(pixel(show)[0], 255, 1);
    });
  } finally {
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
    for (const o of trash) o.dispose();
  }
  return out;
}

/** The highest tier up to `tier` that a device with these answers can draw. */
export function tierFor(tier, probe) {
  const { half, halfTwo, blend, depth, compare, samples } = probe;
  if (tier === 'low') return tier;
  if (!(half && halfTwo && blend && depth && compare)) return 'low';
  return tier === 'ultra' && !samples ? 'high' : tier;
}

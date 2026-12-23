/**
 * The overview picture on the GPU. In the file the sea is one blue. The coarse meshes of the distance stand above the
 * water over cells that are sea in the picture, so cliffs and beaches would turn blue: the colours of the
 * land are drawn out over the sea here, once, when the picture is loaded.
 */
import {
  DataTexture, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry,
  RedFormat, Scene, ShaderMaterial, SRGBColorSpace, UnsignedByteType, WebGLRenderTarget,
} from 'three';

const VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

const HEAD = `
precision highp float;
precision highp int;
uniform sampler2D uPicture;
uniform sampler2D uLand;         // picture × share of land; that share
uniform sampler2D uCover;        // cover class of the height nodes
uniform vec2 uNodes;             // cells of the height grid
out vec4 outColor;

// Share of land by colour: only water is blue. Shore texels are part sea, and the lossy file smears.
float landIn(vec3 c) {
  return 1.0 - smoothstep(-0.01, 0.03, c.b - c.r);
}`;

const MASK = `
void main() {
  vec3 c = texelFetch(uPicture, ivec2(gl_FragCoord.xy), 0).rgb;
  float land = landIn(c);
  outColor = vec4(c * land, land);
}`;

// Within two texels of a sea node, water gives way to the mean of the nearest land: the first mip level that has enough
// of it. Pools and streams further inland keep their colour.
const FILL = (sea) => `
bool bySea(ivec2 p) {
  vec2 cells = uNodes / vec2(textureSize(uPicture, 0));
  ivec2 last = textureSize(uCover, 0) - 1;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      ivec2 node = ivec2((vec2(p + ivec2(i, j)) + 0.5) * cells + 0.5);
      if (int(texelFetch(uCover, clamp(node, ivec2(0), last), 0).r * 255.0 + 0.5) == ${sea}) return true;
    }
  }
  return false;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = texelFetch(uPicture, p, 0).rgb;
  float land = landIn(c);
  if (land < 1.0 && bySea(p)) {
    vec2 uv = gl_FragCoord.xy / vec2(textureSize(uPicture, 0));
    for (float level = 1.0; level < 9.0; level++) {
      vec4 mean = textureLod(uLand, uv, level);
      if (mean.a < 0.12) continue;
      c = mix(mean.rgb / mean.a, c, land);
      break;
    }
  }
  outColor = vec4(c, 1.0);
}`;

function target(w, h) {
  return new WebGLRenderTarget(w, h, {
    depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, colorSpace: SRGBColorSpace,
  });
}

/**
 * Scheduler job: a render target with the picture in which land colours run on over the sea, some hundred metres far.
 * @param {object} ctx
 * @param {import('three').Texture} picture sRGB, `flipY` false; stays the caller's
 * @param {number} w @param {number} h its size in texels
 * @returns {Generator<void, WebGLRenderTarget>} the caller owns the target
 */
export function* landOverview(ctx, picture, w, h) {
  const { renderer, world } = ctx;
  const cover = new DataTexture(world.coverGrid, world.gridW, world.gridH, RedFormat, UnsignedByteType);
  cover.minFilter = NearestFilter;
  cover.magFilter = NearestFilter;
  cover.unpackAlignment = 1;
  cover.needsUpdate = true;
  const land = target(w, h);
  const out = target(w, h);
  out.texture.anisotropy = 4;
  out.texture.name = 'terrain.overview';
  const uniforms = {
    uPicture: { value: picture }, uLand: { value: null }, uCover: { value: cover }, uNodes: { value: [world.gridW - 1, world.gridH - 1] },
  };
  const materials = [MASK, FILL(world.ids.surface.sea)].map((main) => new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: HEAD + main, uniforms, blending: NoBlending, depthTest: false, depthWrite: false,
  }));
  const quad = new Mesh(new PlaneGeometry(2, 2), materials[0]);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (material, to) => {
    quad.material = material;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(to);
    renderer.render(scene, camera);
    renderer.setRenderTarget(before);
  };
  let done = false;
  try {
    renderer.initTexture(picture);
    yield;
    renderer.initTexture(cover);
    yield;
    pass(materials[0], land);
    yield;
    uniforms.uLand.value = land.texture;
    pass(materials[1], out);
    done = true;
    return out;
  } finally {
    if (!done) out.dispose();
    land.dispose();
    cover.dispose();
    quad.geometry.dispose();
    for (const m of materials) m.dispose();
  }
}

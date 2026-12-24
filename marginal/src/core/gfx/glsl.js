/**
 * Shared GLSL snippets (`ctx.gfx.glsl`) and the fog rewrite of three's own chunks.
 */
import { ShaderChunk } from 'three';
import { HAZE_GLSL, shareHaze } from './haze.js';
import { patchLightChunks } from './lightchunks.js';

export const glsl = {
  /**
   * Uniform declarations `fog` needs. Pass `uFogColor`, `uFogDensity`, `uCamPos` from `ctx.gfx.uniforms`. Also gives
   * `vec3 gfxAir(vec3 ray, float eyeY)`, what the air lets through: for lamps and sprites that fade without the haze's own light.
   */
  fogPars: `
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCamPos;
${HAZE_GLSL}`,
  /** The functions of the air alone (`haze.js`). */
  haze: HAZE_GLSL,
  /** Statement; expects `vec3 color` (linear) and `vec3 worldPos`. */
  fog: `
{
  vec3 gfxRay = worldPos - uCamPos;
  color = mix(uFogColor + gfxHazeSun(normalize(gfxRay)), color, gfxAir(gfxRay, uCamPos.y));
}
`,
  /** Last statement of a vertex shader: puts the vertex on the far plane. */
  farPlane: `
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = 0.0;
#else
  gl_Position.z = gl_Position.w;
#endif
`,
};

/**
 * three mixes fog after tone mapping and by view depth, so on Low (drawn straight to the
 * canvas) fogged geometry would not match the sky or our own shaders. This moves the mix
 * before tone mapping, in linear light, and uses true distance and height, which is the formula
 * of `glsl.fog` everywhere (`haze.js`). Must run before the first shader is compiled.
 */
export function patchFogChunks() {
  if (ShaderChunk.fog_vertex.includes('vFogView')) return;
  shareHaze();
  patchLightChunks();
  ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec4 vFogView;                 // from the eye, in its space; mean density of the air on the way
  ${HAZE_GLSL}
#endif
`;
  ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogView = vec4(mvPosition.xyz, gfxThin(dot(mvPosition.xyz, viewMatrix[1].xyz), cameraPosition.y));
#endif
  // Vertices within 2 cm of the camera's plane (w = 0): software rasterisers divide by w before they clip, and the
  // triangles there turn flat or jagged. It shows where the camera stands on a node line of the terrain, as at a tile
  // border, and looks along or across it. The shift stays behind the near plane.
  if (abs(gl_Position.w) < 0.02) gl_Position.w = 0.02;
`;
  ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  varying vec4 vFogView;
  ${HAZE_GLSL}
#endif
`;
  ShaderChunk.tonemapping_fragment = `
#ifdef USE_FOG
  float gfxWay = length(vFogView.xyz);
  gl_FragColor.rgb = mix(fogColor + gfxHazeSun((vFogView.xyz / gfxWay) * mat3(viewMatrix)), gl_FragColor.rgb, gfxThrough(gfxWay, vFogView.w));
#endif
` + ShaderChunk.tonemapping_fragment;
  ShaderChunk.fog_fragment = '';
}

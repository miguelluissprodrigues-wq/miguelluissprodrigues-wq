/**
 * Shared GLSL snippets (`ctx.gfx.glsl`) and the fog rewrite of three's own chunks.
 */
import { ShaderChunk } from 'three';

export const glsl = {
  /** Uniform declarations `fog` needs. Pass `uFogColor`, `uFogDensity`, `uCamPos` from `ctx.gfx.uniforms`. */
  fogPars: `
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCamPos;
`,
  /** Statement; expects `vec3 color` (linear) and `vec3 worldPos`. */
  fog: `
color = mix(color, uFogColor, 1.0 - exp(-pow(uFogDensity * distance(worldPos, uCamPos), 2.0)));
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
 * before tone mapping, in linear light, and measures true distance, which is the formula
 * of `glsl.fog` everywhere. Must run before the first shader is compiled.
 */
export function patchFogChunks() {
  if (ShaderChunk.fog_vertex.includes('vFogView')) return;
  ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vFogView;
#endif
`;
  ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogView = mvPosition.xyz;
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
  varying vec3 vFogView;
#endif
`;
  ShaderChunk.tonemapping_fragment = `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-fogDensity * fogDensity * dot(vFogView, vFogView)));
#endif
` + ShaderChunk.tonemapping_fragment;
  ShaderChunk.fog_fragment = '';
}

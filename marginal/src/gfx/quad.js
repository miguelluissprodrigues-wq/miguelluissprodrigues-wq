/** Full-screen passes: the vertex shader and the settings they share. */
import { NoBlending, ShaderMaterial } from 'three';

/** For the triangle of three's `FullScreenQuad`, whose corners are clip coordinates already: no camera, no matrix. */
export const quadVertex = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Material of a full-screen pass. Uniform objects are kept, not copied. */
export function passMaterial(name, fragmentShader, uniforms, defines = {}) {
  return new ShaderMaterial({
    name, defines, uniforms, fragmentShader, vertexShader: quadVertex, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
  });
}

/**
 * `vec3 whole(vec3 c)`, for whatever is read from the scene: light past the range of half floats is stored as infinity or as no number at all, and a
 * filter makes no number of infinity where its weight is 0. One such pixel would run through every blur and turn the picture black.
 */
export const wholeGlsl = /* glsl */`
vec3 whole(vec3 c) { return clamp(mix(c, vec3(60000.0), isnan(c)), 0.0, 60000.0); }
`;

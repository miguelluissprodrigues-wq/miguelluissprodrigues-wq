/**
 * Air between the camera and things: one closed formula for every shader. Light is lost along the ray in air that thins out
 * with height, more of the blue than of the red, and the light of the haze is added, stronger towards the sun.
 *
 * The values live in one array that all shaders share. three's own materials get it through `ShaderLib`, shader materials that
 * contain `glsl.fogPars` through `ShaderMaterial.onBeforeCompile`; nobody has to name it among his uniforms.
 */
import { ShaderLib, ShaderMaterial, UniformsLib } from 'three';
import { checkShared } from './sharednames.js';

/**
 * Three vec4: light of the haze towards the sun, 0; direction to the sun, 1 / height in which the air thins to 1/e; share lost
 * per metre at sea level in red, green, blue, and a small part that grows with the square of the distance and closes the horizon.
 */
export const hazeUniform = { value: new Float32Array(12) };

/** Declarations and functions; `ray` runs from the eye to the point, `eyeY` is the height of the eye. */
export const HAZE_GLSL = `
uniform vec4 uGfxHaze[3];
// Mean density of the air along a ray that rises by \`rise\` metres; smooth enough to be worked out at the vertices.
float gfxThin(float rise, float eyeY) {
  float a = max(eyeY, 0.0) * uGfxHaze[1].w;
  float b = max(rise * uGfxHaze[1].w, -a);
  return exp(-a) * (abs(b) < 0.01 ? 1.0 - 0.5 * b : (1.0 - exp(-b)) / b);
}
// What passes over \`d\` metres of it, by colour.
vec3 gfxThrough(float d, float thin) {
  return exp(-uGfxHaze[2].rgb * (d * thin) - uGfxHaze[2].w * d * d * min(1.0, 0.15 + thin));
}
// What the air lets through, by colour.
vec3 gfxAir(vec3 ray, float eyeY) { return gfxThrough(length(ray), gfxThin(ray.y, eyeY)); }
// Light the haze throws towards the eye besides the fog colour; \`dir\` is the unit view direction.
vec3 gfxHazeSun(vec3 dir) {
  float c = max(dot(dir, uGfxHaze[1].xyz), 0.0);
  c *= c; c *= c;
  return uGfxHaze[0].rgb * c * (0.35 + 0.65 * c * c * c);
}
`;

/** The same in JavaScript, for tests and for systems that need the number. @returns {number[]} what passes, r g b */
export function airAlong(values, dx, dy, dz, eyeY) {
  const d = Math.hypot(dx, dy, dz);
  const a = Math.max(eyeY, 0) * values[7];
  const b = Math.max(dy * values[7], -a);
  const thin = Math.exp(-a) * (Math.abs(b) < 0.01 ? 1 - 0.5 * b : (1 - Math.exp(-b)) / b);
  const square = values[11] * d * d * Math.min(1, 0.15 + thin);
  return [8, 9, 10].map((i) => Math.exp(-values[i] * d * thin - square));
}

/** Air of core's stand-in sky, from the plain `fogDensity`; an environment system writes finer values. */
export function plainHaze(density, sunDir) {
  hazeUniform.value.set([0, 0, 0, 0, sunDir.x, sunDir.y, sunDir.z, 1 / 350, 1.2 * density, 1.6 * density, 2.3 * density, density * density]);
}

/** Give a value to all of three's own materials. A texture is shared, not copied. Before the first program is compiled. */
export function shareUniform(name, uniform) {
  const { value } = uniform;
  if (value && value.isTexture) value.clone = () => value;     // three clones the uniforms of a material, and textures with them
  for (const key in ShaderLib) if (ShaderLib[key].uniforms.fogColor) ShaderLib[key].uniforms[name] = uniform;
  UniformsLib.fog[name] = uniform;
}

let shared = false;

/** Must run before the first material is compiled; see `patchFogChunks`. */
export function shareHaze() {
  if (shared) return;
  shared = true;
  shareUniform('uGfxHaze', hazeUniform);
  const base = ShaderMaterial.prototype.onBeforeCompile;
  ShaderMaterial.prototype.onBeforeCompile = function gfxHaze(shader, renderer) {
    if (!shader.uniforms.uGfxHaze && (shader.fragmentShader + shader.vertexShader).includes('uGfxHaze')) shader.uniforms.uGfxHaze = hazeUniform;
    checkShared(shader.uniforms, this.name || shader.shaderName);
    base.call(this, shader, renderer);
  };
}

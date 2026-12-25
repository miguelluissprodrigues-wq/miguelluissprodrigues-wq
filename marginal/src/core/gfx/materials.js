/**
 * Material factory and shader extension (DESIGN 4.4): `litMaterial`, `extendMaterial`,
 * `cloneMaterial`, `registerMaterial`.
 */
import {
  DoubleSide, MeshDepthMaterial, MeshLambertMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
} from 'three';
import { checkShared } from './sharednames.js';

/** Chunks `replace` may target: present in both the Lambert and the Standard shader. */
const REPLACEABLE = new Set([
  'begin_vertex', 'project_vertex', 'color_fragment', 'map_fragment', 'emissivemap_fragment',
  'lights_fragment_begin', 'opaque_fragment',
]);
const STANDARD_ONLY = new Set([
  'roughness', 'roughnessMap', 'metalness', 'metalnessMap', 'normalMap', 'normalScale', 'normalMapType',
  'bumpMap', 'bumpScale', 'envMapIntensity',
]);
const PHYSICAL_ONLY = /^(clearcoat|sheen|iridescence|transmission|thickness|attenuation|anisotropy|specularIntensity|specularColor|ior|dispersion|reflectivity|retroreflectivity)/;

/** Extensions by material, kept outside `userData` so that three's own copy cannot break them. */
const extensions = new WeakMap();

const WORLD_POS = `
  {
    vec4 gfxWorld = vec4(transformed, 1.0);
    #ifdef USE_BATCHING
      gfxWorld = batchingMatrix * gfxWorld;
    #endif
    #ifdef USE_INSTANCING
      gfxWorld = instanceMatrix * gfxWorld;
    #endif
    vGfxWorldPos = (modelMatrix * gfxWorld).xyz;
  }
`;

/** Insert `code` before `anchor`; throws when the shader does not contain it. */
function before(source, anchor, code) {
  const i = source.indexOf(anchor);
  if (i < 0) throw new Error('extendMaterial: shader has no ' + anchor);
  return source.slice(0, i) + code + source.slice(i);
}

function after(source, anchor, code) {
  const i = source.indexOf(anchor);
  if (i < 0) throw new Error('extendMaterial: shader has no ' + anchor);
  return source.slice(0, i + anchor.length) + '\n' + code + '\n' + source.slice(i + anchor.length);
}

/** Apply a list of extensions (sorted by key) to a `{ uniforms, vertexShader, fragmentShader }`. */
export function applyExtensions(shader, list, { depth = false } = {}) {
  let vs = shader.vertexShader;
  let fs = shader.fragmentShader;
  const join = (field) => list.map((e) => e[field]).filter(Boolean).join('\n');
  for (const e of list) if (e.uniforms) Object.assign(shader.uniforms, e.uniforms);
  checkShared(shader.uniforms, list.map((e) => e.key).join(' '));

  vs = before(vs, 'void main() {', 'varying vec3 vGfxWorldPos;\n' + join('vertexHead') + '\n');
  vs = after(vs, '#include <begin_vertex>', join('vertexTransform'));
  vs = before(vs, '#include <project_vertex>', WORLD_POS);

  if (!depth) {
    fs = before(fs, 'void main() {', 'varying vec3 vGfxWorldPos;\n' + join('fragmentHead') + '\n');
    fs = after(fs, '#include <color_fragment>', join('fragmentColor'));
    fs = after(fs, '#include <emissivemap_fragment>', join('fragmentEmissive'));
    if (fs.includes('#include <roughnessmap_fragment>')) {
      // Declared early so that `fragmentColor` may change them; the maps still multiply.
      fs = before(fs, '#include <map_fragment>', '#ifdef STANDARD\n  float roughnessFactor = roughness;\n  float metalnessFactor = metalness;\n#endif\n  ');
      fs = fs.replace('#include <roughnessmap_fragment>', `
  #ifdef USE_ROUGHNESSMAP
    roughnessFactor *= texture2D(roughnessMap, vRoughnessMapUv).g;
  #endif`).replace('#include <metalnessmap_fragment>', `
  #ifdef USE_METALNESSMAP
    metalnessFactor *= texture2D(metalnessMap, vMetalnessMapUv).b;
  #endif`);
    }
  }
  for (const e of list) {
    for (const [target, code] of e.replace || []) {
      const text = REPLACEABLE.has(target) ? `#include <${target}>` : target;
      if (vs.includes(text)) vs = vs.replace(text, () => code);
      else if (fs.includes(text)) fs = fs.replace(text, () => code);
      else if (!depth) throw new Error(`extendMaterial ${e.key}: nothing to replace: ${target}`);
    }
  }
  shader.vertexShader = vs;
  shader.fragmentShader = fs;
}

/**
 * Inject shader code into a built-in lit material. Chains with other extensions; they are
 * applied in the order of their keys.
 * @param {import('three').Material} material MeshLambert, MeshStandard or MeshPhysical
 * @param {object} ext see DESIGN 4.4: `key` (mandatory), `uniforms`, `vertexHead`,
 *   `vertexTransform`, `fragmentHead`, `fragmentColor`, `fragmentEmissive`, `replace`
 * @returns {import('three').Material} the same material
 */
export function extendMaterial(material, ext) {
  if (!ext || !ext.key) throw new Error('extendMaterial needs a key');
  if (!material.isMeshLambertMaterial && !material.isMeshStandardMaterial) {
    throw new Error('extendMaterial works on Lambert, Standard and Physical materials, not ' + material.type);
  }
  for (const [target] of ext.replace || []) {
    if (/^\w+$/.test(target) && !REPLACEABLE.has(target)) {
      throw new Error(`extendMaterial ${ext.key}: chunk ${target} may not be replaced`);
    }
  }
  const list = extensions.get(material) || [];
  if (list.some((e) => e.key === ext.key)) throw new Error('extendMaterial: key used twice on one material: ' + ext.key);
  const next = [...list, ext].sort((a, b) => (a.key < b.key ? -1 : 1));
  install(material, next);
  if (ext.vertexTransform) installDepth(material, next);
  return material;
}

function install(material, list) {
  extensions.set(material, list);
  const key = material.type + '|' + list.map((e) => e.key).join('|');
  material.onBeforeCompile = (shader) => applyExtensions(shader, list);
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

function installDepth(material, list) {
  const moving = list.filter((e) => e.vertexTransform).map(({ key, uniforms, vertexHead, vertexTransform }) => ({
    key, uniforms, vertexHead, vertexTransform,
  }));
  let depth = material.userData.depthMaterial;
  if (!depth) {
    depth = new MeshDepthMaterial();
    // Not enumerable: three copies userData through JSON.
    Object.defineProperty(material.userData, 'depthMaterial', { value: depth, configurable: true });
    material.addEventListener('dispose', () => depth.dispose());
  }
  const key = 'depth|' + moving.map((e) => e.key).join('|');
  depth.onBeforeCompile = (shader) => applyExtensions(shader, moving, { depth: true });
  depth.customProgramCacheKey = () => key;
  depth.needsUpdate = true;
}

/** Clone a material together with its extensions (uniform objects stay shared). */
export function cloneMaterial(material) {
  const copy = material.clone();
  if (material.defines) copy.defines = { ...material.defines };
  const list = extensions.get(material);
  if (list) {
    install(copy, list);
    if (list.some((e) => e.vertexTransform)) installDepth(copy, list);
  }
  return copy;
}

/** Keys of the extensions on a material, sorted. */
export function extensionKeys(material) {
  return (extensions.get(material) || []).map((e) => e.key);
}

/**
 * Lit material of the tier: Lambert on Low (without the parameters Lambert lacks and
 * without normal maps), Standard otherwise, Physical when a parameter needs it.
 */
export function litMaterial(low, params = {}) {
  // Both sides in one draw: three otherwise draws twice, and looks the program up anew for each.
  if (params.transparent && params.side === DoubleSide && params.forceSinglePass === undefined) params = { ...params, forceSinglePass: true };
  if (!low) {
    const physical = Object.keys(params).some((k) => PHYSICAL_ONLY.test(k));
    return physical ? new MeshPhysicalMaterial(params) : new MeshStandardMaterial(params);
  }
  const kept = {};
  for (const [k, v] of Object.entries(params)) {
    if (!STANDARD_ONLY.has(k) && !PHYSICAL_ONLY.test(k)) kept[k] = v;
  }
  return new MeshLambertMaterial(kept);
}

/** Weather response shared by all registered materials: wet surfaces darken and turn glossy. */
export function wetnessExtension(uniforms) {
  return {
    key: 'gfx.wet',
    uniforms: { uWetness: uniforms.uWetness },
    fragmentHead: 'uniform float uWetness;',
    fragmentColor: `
  if (uWetness > 0.0) {
    float gfxUp = abs(normalize(cross(dFdx(vGfxWorldPos), dFdy(vGfxWorldPos))).y);
    float gfxWet = uWetness * mix(0.35, 1.0, smoothstep(0.2, 0.8, gfxUp));
    diffuseColor.rgb *= mix(1.0, 0.62, gfxWet);
    #ifdef STANDARD
      roughnessFactor = mix(roughnessFactor, 0.22, gfxWet * 0.8);
    #endif
  }`,
  };
}

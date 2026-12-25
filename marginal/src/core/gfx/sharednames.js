/** Watches over the names whose values all shaders share (`frameblock.js`), at the first draw of every material. */
let names = null;
let shared = null;

/** @param {Set<string>} list names in the block @param {object} values name → the uniform that its value comes from, of those that have one */
export function claimNames(list, values) {
  names = list;
  shared = values;
}

const LIGHT = /^(ambientLightColor|(sun|hemisphere|spot|point)(Light|Shadow))/;
/** Does three write this uniform itself? What a material has there does not count without the block, either. */
const threes = (m, name) => (/^fog/.test(name) ? m.fog === true : LIGHT.test(name) && m.lights === true);
/** The same uniform, or three's copy of it, which holds the same vector or array. */
const same = (a, b) => a === b || (typeof b.value === 'object' && b.value !== null && a.value === b.value);

/**
 * Whoever has a value of his own under a shared name is drawn with that of the frame: say so.
 * @param {import('three').Material} m @param {object} uniforms those it was compiled with
 */
export function checkMaterial(m, uniforms) {
  if (!names || !uniforms) return;
  if (m.isRawShaderMaterial && m.glslVersion !== '300 es') return;       // the older language has no blocks: it gets its own
  for (const name in uniforms) {
    if (!names.has(name)) continue;
    if (shared[name]) {
      if (same(uniforms[name], shared[name])) continue;
    } else if (!m.isShaderMaterial || threes(m, name) || !new RegExp(`\\b${name}\\b`).test(m.vertexShader + m.fragmentShader)) continue;
    console.error(`${m.name || m.type}: ${name} is the value of the frame in every shader (frameblock.js); call your own differently`);
  }
}

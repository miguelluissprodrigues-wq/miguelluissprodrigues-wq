/** Watches over the names whose values all shaders share (`frameblock.js`). Apart from it because everybody who makes materials asks here. */
let names = null;
let shared = null;

/** @param {Set<string>} list names in the block @param {object} values `ctx.gfx.uniforms` */
export function claimNames(list, values) {
  names = list;
  shared = values;
}

/** Whoever has a value of his own under a shared name would be drawn with that of the frame: say so. @param {object} uniforms of a shader about to be compiled */
export function checkShared(uniforms, who) {
  if (!shared) return;
  for (const name in shared) {
    if (names.has(name) && uniforms[name] && uniforms[name] !== shared[name]) console.error(`${who || 'a material'}: ${name} is the value of the frame in every shader (frameblock.js); call your own differently`);
  }
}

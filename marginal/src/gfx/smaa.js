/**
 * Three's `SMAAPass` for a picture in linear light with no upper bound, without its last draw.
 *
 * SMAA is made for finished pictures. On linear HDR colours the stock shaders miss every edge in
 * the shade (their threshold is an absolute difference) and see edges everywhere in bright areas. Here edges are
 * found in an approximation of what the screen will show. The edge and weight images are 8 bit instead of half float (a third of the memory).
 */
import { NoBlending, RGFormat, UnsignedByteType, WebGLRenderTarget } from 'three';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

/** Replace every occurrence; a library whose text has changed must not pass silently. */
export function patch(source, from, to) {
  const parts = source.split(from);
  if (parts.length === 1) throw new Error('post: shader text not found: ' + from);
  return parts.join(to);
}

const seen = /* glsl */`
uniform float exposure;
vec3 seen(vec3 c) {
  c = clamp(c, 0.0, 60000.0) * exposure;  // infinity over infinity is no number
  return sqrt(c / (c + 0.8));
}
`;
/** Our version of the stock fragment shader. Exported for the unit test. */
export function patchEdges(source) {
  let found = 0;
  const patched = source.replace(/=\s*(texture2D\( colorTex, [^)]*? \)\.rgb);/g, (all, read) => {
    found++;
    return `= seen( ${read} );`;
  });
  if (found !== 7) throw new Error(`post: ${found} colour reads found in the SMAA edge shader, not 7`);
  return seen + patched;
}

const FLAT = 'projectionMatrix * modelViewMatrix * vec4( position, 1.0 )';

/** Antialiasing by shape: two draws that find for every pixel how much of which neighbour belongs into it. `resolve.js` mixes them. */
export class EdgeFinder extends SMAAPass {
  /** @param {{ value: object }} scene uniform with the picture @param {{ value: number }} exposure */
  constructor(scene, exposure) {
    super();
    this._materialBlend.dispose();                   // never drawn
    this._materialEdges.fragmentShader = patchEdges(this._materialEdges.fragmentShader);
    this._materialEdges.uniforms.tDiffuse = scene;
    this._materialEdges.uniforms.exposure = exposure;
    this._materialEdges.name = 'post.edges';
    this._materialWeights.name = 'post.weights';
    for (const m of [this._materialEdges, this._materialWeights]) {
      m.vertexShader = patch(m.vertexShader, FLAT, 'vec4( position.xy, 0.0, 1.0 )');
      m.depthTest = false;
      m.depthWrite = false;
      m.blending = NoBlending;
      m.toneMapped = false;
    }
    this._edgesRT.dispose();
    this._weightsRT.dispose();
    this._edgesRT = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, format: RGFormat, depthBuffer: false });
    this._weightsRT = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, depthBuffer: false });
    this._edgesRT.texture.name = 'post.edges';
    this._weightsRT.texture.name = 'post.weights';
    this._uniformsWeights.tDiffuse.value = this._edgesRT.texture;
  }

  /** Resolves when the two lookup pictures (data URLs inside three) are decoded. */
  async ready() {
    const textures = [this._areaTexture, this._searchTexture];
    await Promise.all(textures.map((t) => t.image.decode()));
    for (const t of textures) t.needsUpdate = true;
  }

  get texture() {
    return this._weightsRT.texture;
  }

  /** @returns {[object, object][]} material, target */
  materials() {
    return [[this._materialEdges, this._edgesRT], [this._materialWeights, this._weightsRT]];
  }

  /** Apply a row of the tier table, before the first use: the values are compiled in. */
  configure({ threshold, searchSteps }) {
    const set = (material, name, value) => {
      if (material.defines[name] === value) return;
      material.defines[name] = value;
      material.needsUpdate = true;
    };
    set(this._materialEdges, 'SMAA_THRESHOLD', threshold.toFixed(4));
    set(this._materialWeights, 'SMAA_MAX_SEARCH_STEPS', String(searchSteps));
  }

  /** @param {(material: object, target: object) => void} pass */
  render(pass) {
    pass(this._materialEdges, this._edgesRT);
    pass(this._materialWeights, this._weightsRT);
  }
}

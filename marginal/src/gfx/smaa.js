/**
 * `SMAAPass` for a picture in linear light with no upper bound.
 *
 * SMAA is made for finished pictures. On linear HDR colours the stock shaders miss every edge in
 * the shade (their threshold is an absolute difference), see edges everywhere in bright areas, and
 * mix a sunlit pixel with a dark one so that the bright one wins and the steps stay. Here edges are
 * found in an approximation of what the screen will show, and pixels are mixed with bright values
 * compressed. The edge and weight images are 8 bit instead of half float (a third of the memory).
 */
import { RGFormat, UnsignedByteType, WebGLRenderTarget } from 'three';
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
  c = max(c, 0.0) * exposure;
  return sqrt(c / (c + 0.8));
}
`;
const squeeze = /* glsl */`
uniform float exposure;
vec3 squeeze(vec3 c) {
  c = min(c, 60000.0);                    // infinity over infinity is black
  return c / (1.0 + exposure * max(c.r, max(c.g, c.b)));
}
vec3 unsqueeze(vec3 c) { return c / max(1.0 - exposure * max(c.r, max(c.g, c.b)), 1e-3); }
`;

/** Our versions of the stock fragment shaders. Exported for the unit test. */
export function patchEdges(source) {
  let found = 0;
  const patched = source.replace(/=\s*(texture2D\( colorTex, [^)]*? \)\.rgb);/g, (all, read) => {
    found++;
    return `= seen( ${read} );`;
  });
  if (found !== 7) throw new Error(`post: ${found} colour reads found in the SMAA edge shader, not 7`);
  return seen + patched;
}

export function patchBlend(source) {
  let s = patch(source, 'C.xyz = pow(C.xyz, vec3(2.2));', 'C.xyz = squeeze(C.xyz);');
  s = patch(s, 'Cop.xyz = pow(Cop.xyz, vec3(2.2));', 'Cop.xyz = squeeze(Cop.xyz);');
  s = patch(s, 'mixed.xyz = pow(mixed.xyz, vec3(1.0 / 2.2));', 'mixed.xyz = unsqueeze(mixed.xyz);');
  return squeeze + s;
}

/** Antialiasing by shape, three draw calls. */
export class AntialiasPass extends SMAAPass {
  constructor() {
    super();
    this._exposure = { value: 1 };
    this._materialEdges.fragmentShader = patchEdges(this._materialEdges.fragmentShader);
    this._materialBlend.fragmentShader = patchBlend(this._materialBlend.fragmentShader);
    for (const m of [this._materialEdges, this._materialWeights, this._materialBlend]) {
      m.uniforms.exposure = this._exposure;
      m.depthTest = false;
      m.depthWrite = false;
    }
    this._edgesRT.dispose();
    this._weightsRT.dispose();
    this._edgesRT = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, format: RGFormat, depthBuffer: false });
    this._weightsRT = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, depthBuffer: false });
    this._uniformsWeights.tDiffuse.value = this._edgesRT.texture;
    this._uniformsBlend.tDiffuse.value = this._weightsRT.texture;
  }

  /** Resolves when the two lookup pictures (data URLs inside three) are decoded. */
  async ready() {
    const textures = [this._areaTexture, this._searchTexture];
    await Promise.all(textures.map((t) => t.image.decode()));
    for (const t of textures) t.needsUpdate = true;
  }

  /** Apply a row of the tier table. */
  configure({ threshold, searchSteps }) {
    const set = (material, name, value) => {
      if (material.defines[name] === value) return;
      material.defines[name] = value;
      material.needsUpdate = true;
    };
    set(this._materialEdges, 'SMAA_THRESHOLD', threshold.toFixed(4));
    set(this._materialWeights, 'SMAA_MAX_SEARCH_STEPS', String(searchSteps));
  }

  render(renderer, writeBuffer, readBuffer) {
    this._exposure.value = Math.max(renderer.toneMappingExposure, 1e-3);
    super.render(renderer, writeBuffer, readBuffer);
  }
}

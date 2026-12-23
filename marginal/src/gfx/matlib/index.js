/**
 * matlib: tileable surface layers drawn once on the GPU into one texture array that terrain, buildings, streets and landmarks
 * share. Documentation: docs/systems/matlib.md.
 *
 *   const lib = acquireMatlib(ctx);      // in init(); the first caller has it drawn
 *   await lib.ready;                     // or not: until then the layers are black
 *   uniforms: { ...lib.uniforms, … }, fragmentHead: lib.glsl + '…matTex(MAT_PLASTER, uv)…'
 *   lib.release();                       // in dispose()
 */
import {
  GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry, RepeatWrapping,
  Scene, ShaderMaterial, WebGLArrayRenderTarget, WebGLRenderTarget,
} from 'three';
import { SETT_SPAN, SLOPE, SURFACE, VERTEX } from './draw.js';
import { LAYERS, bytes, layerSize, layout } from './layers.js';

export { LAYERS };

/** Largest anisotropy of the layers (8: roads and walls are seen at grazing angles). */
const ANISOTROPY = { low: 2, medium: 8, high: 8, ultra: 8 };

/** ctx → { low, lib, users } */
const libraries = new WeakMap();

const constant = (name) => 'MAT_' + name.toUpperCase();

/** Declarations and helpers for a fragment shader; `uMatlib` is the only sampler. */
function glslOf({ index }, size) {
  return `
#ifndef MATLIB
#define MATLIB
uniform highp sampler2DArray uMatlib;
${LAYERS.map((l) => `const float ${constant(l.name)} = ${index[l.name].toFixed(1)};`).join('\n')}
const float MAT_SIZE = ${size.toFixed(1)};
const float MAT_SETT = ${SETT_SPAN.toFixed(6)};
// One layer; uv in repeats. matTexGrad may stand inside a branch.
vec4 matTex(float layer, vec2 uv) { return texture(uMatlib, vec3(uv, layer)); }
vec4 matTexGrad(float layer, vec2 uv, vec2 dx, vec2 dy) { return textureGrad(uMatlib, vec3(uv, layer), dx, dy); }
// Slope of the relief from a read.
vec2 matSlope(vec4 t) { return (t.ba - 0.5) * 2.0; }
// Roughness for relief that the mip chain has smoothed away, so that it dulls instead of sparkling.
// bump: factor the slopes are used with; texels: texels of the layer across one pixel.
float matRough(float rough, float bump, float texels) {
  float lost = 0.09 * bump * bump * (1.0 - 1.0 / (1.0 + 0.35 * max(texels - 0.7, 0.0)));
  return min(1.0, sqrt(rough * rough + min(lost, 0.18)));
}
#endif
`;
}

function build(ctx, low) {
  const size = layerSize(low);
  const { index, drawn } = layout(low);
  const target = new WebGLArrayRenderTarget(size, size, drawn.length, {
    depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: ANISOTROPY[ctx.config.quality],
  });
  target.texture.name = 'matlib';
  ctx.gfx.track('matlib', bytes(low));
  let gone = false;

  function* draw() {
    const { renderer } = ctx;
    const scratch = new WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
    const make = (fragmentShader, uniforms) => new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader, blending: NoBlending, depthTest: false, depthWrite: false, uniforms,
    });
    const first = make(SURFACE, { uLayer: { value: 0 }, uSize: { value: size } });
    const second = make(SLOPE, { uFrom: { value: scratch.texture }, uRaw: { value: false }, uSize: { value: size } });
    const scene = new Scene();
    const quad = new Mesh(new PlaneGeometry(2, 2), first);
    quad.frustumCulled = false;
    scene.add(quad);
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pass = (material, to, layer) => {
      const before = renderer.getRenderTarget();
      quad.material = material;
      renderer.setRenderTarget(to, layer);
      renderer.render(scene, camera);
      renderer.setRenderTarget(before);
    };
    try {
      for (let i = 0; i < drawn.length; i++) {
        if (gone) return;
        const { name } = LAYERS[drawn[i]];
        first.uniforms.uLayer.value = drawn[i];
        pass(first, scratch, 0);
        yield;
        if (gone) return;
        second.uniforms.uRaw.value = name === 'noise' || name === 'stains' || name === 'setts';
        // The mip chain of all layers is made once, by the last draw.
        target.texture.mipmapsAutoUpdate = i === drawn.length - 1;
        pass(second, target, i);
        yield;
      }
    } finally {
      quad.geometry.dispose();
      first.dispose();
      second.dispose();
      scratch.dispose();
    }
  }

  const uniforms = { uMatlib: { value: target.texture } };
  return {
    texture: target.texture, size, layers: drawn.length, uniforms,
    glsl: glslOf({ index }, size),
    /** Number of a layer in the texture; on Low a wall layer is `stains`. */
    layer(name) {
      if (!(name in index)) throw new RangeError('matlib: no layer ' + name);
      return index[name];
    },
    ready: ctx.scheduler.add(draw, { priority: 3, label: 'matlib' }),
    dispose() {
      gone = true;
      ctx.gfx.untrack('matlib');
      target.dispose();
    },
  };
}

/**
 * The library of this context and tier. Every caller releases what it acquired; the last one frees the texture. It is the
 * same object on medium, high and ultra; when the tier crosses Low core re-creates the systems, which acquire again.
 * @param {object} ctx
 * @returns {{ texture, size: number, layers: number, uniforms: { uMatlib }, glsl: string, layer: (name: string) => number, ready: Promise<void>, release: () => void }}
 */
export function acquireMatlib(ctx) {
  const low = ctx.config.quality === 'low';
  let mine = libraries.get(ctx);
  if (!mine) libraries.set(ctx, mine = new Map());
  let entry = mine.get(low);
  if (!entry) mine.set(low, entry = { lib: build(ctx, low), users: 0 });
  entry.users++;
  let held = true;
  const { dispose, ...lib } = entry.lib;
  return {
    ...lib,
    release() {
      if (!held) return;
      held = false;
      if (--entry.users > 0) return;
      mine.delete(low);
      dispose();
    },
  };
}

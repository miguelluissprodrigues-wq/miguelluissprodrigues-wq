/**
 * The pictures of the buildings (tile designs, rooms: pictures.js), drawn on a canvas and copied on the GPU into the layers of one
 * texture array, so that nothing is read back from a canvas. Wall surfaces come from the shared material library (src/gfx/matlib).
 */
import {
  CanvasTexture, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, NoColorSpace, OrthographicCamera, PlaneGeometry,
  RepeatWrapping, Scene, ShaderMaterial, WebGLArrayRenderTarget,
} from 'three';

const VERTEX = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const COPY = `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uMap;
void main() { vec4 c = texture(uMap, vUv); outColor = vec4(c.rgb * c.a, c.a); }`;

function arrayTarget(ctx, name, size, layers, anisotropy) {
  const target = new WebGLArrayRenderTarget(size, size, layers, {
    depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy,
  });
  target.texture.name = name;
  ctx.gfx.track(name, (size * size * 4 * layers * 4) / 3);
  return target;
}

/** Draw into the layers of a target, a layer per step. `set(material, k)` prepares layer k. */
function* drawLayers(ctx, target, fragmentShader, uniforms, set) {
  const { renderer } = ctx;
  const material = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader, blending: NoBlending, depthTest: false, depthWrite: false, uniforms });
  const scene = new Scene();
  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const layers = target.depth;
  try {
    for (let k = 0; k < layers; k++) {
      const done = set(material, k);
      target.texture.mipmapsAutoUpdate = k === layers - 1;             // the chain is made once, by the last draw
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target, k);
      renderer.render(scene, camera);
      renderer.setRenderTarget(before);
      if (done) done();
      yield;
    }
  } finally {
    quad.geometry.dispose();
    material.dispose();
  }
}

/** @param {object} o `{ size, painters }`: functions `(g, size)` that draw on an empty 2D canvas */
export function createPictures(ctx, { size, painters, anisotropy = 4 }) {
  const name = 'buildings.pictures';
  const target = arrayTarget(ctx, name, size, painters.length, anisotropy);
  return {
    texture: target.texture,
    * draw() {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const g = canvas.getContext('2d');
      const map = new CanvasTexture(canvas);
      map.colorSpace = NoColorSpace;
      map.generateMipmaps = false;
      map.minFilter = LinearFilter;
      try {
        yield* drawLayers(ctx, target, COPY, { uMap: { value: map } }, (m, k) => {
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.clearRect(0, 0, size, size);
          g.save();
          painters[k](g, size);
          g.restore();
          map.needsUpdate = true;
        });
      } finally {
        map.dispose();
        canvas.width = 0;                           // Safari keeps the memory of a canvas until it is resized
      }
    },
    dispose() {
      ctx.gfx.untrack(name);
      target.dispose();
    },
  };
}

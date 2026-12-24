/**
 * Impostor atlas: every row of the table of variants rendered once, from two directions and two
 * elevations, into a colour and a normal texture. Nothing is read back.
 *
 * Colour is stored as its square root; normals in the frame of the view: right and up in two channels, the third follows.
 * The lower LOWER of a cell shows what is below `splitOf` of its row: bare stems leave most of the picture to the crown.
 */
import {
  Color, GLSL3, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, NoColorSpace, OrthographicCamera,
  DepthTexture, PlaneGeometry, RGBAFormat, RGFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector4, WebGLRenderTarget, DoubleSide,
} from 'three';
import { ATLAS_COLS, ATLAS_ROWS } from './atlas.js';
import { BAKE_ELEVATIONS, LOWER, PLANT_VERTEX, VIEWS, splitOf } from './materials.js';

const COLUMNS = 16;

/**
 * @param {object} ctx
 * @param {{ parts: { geometry, x, z, turn, scale }[], radius, mid, half }[]} rows
 * @param {import('three').Texture} leaf
 * @param {number} cell pixels of a cell's side
 * @returns {{ target: WebGLRenderTarget, colour, normal, grid: Vector2, cells: number, dispose() }}
 */
export function bakeImpostors(ctx, rows, leaf, cell) {
  const { renderer } = ctx;
  const cells = rows.length * VIEWS;
  const grid = new Vector2(COLUMNS, Math.ceil(cells / COLUMNS));
  const target = new WebGLRenderTarget(grid.x * cell, grid.y * cell, {
    count: 2, format: RGBAFormat, type: UnsignedByteType, colorSpace: NoColorSpace, generateMipmaps: false,
    minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: true,
    depthTexture: new DepthTexture(grid.x * cell, grid.y * cell),       // as a texture it can go once the cells are drawn
  });
  target.textures[0].name = 'flora.impostorColour';
  target.textures[1].name = 'flora.impostorNormal';
  target.textures[1].format = RGFormat;

  const head = 'precision highp float; layout(location = 0) out vec4 oColour; layout(location = 1) out vec4 oNormal;';
  const plant = new ShaderMaterial({
    glslVersion: GLSL3, side: DoubleSide, blending: NoBlending, uniforms: { uLeaf: { value: leaf } },
    vertexShader: `${PLANT_VERTEX}
      out vec3 vN; out vec3 vUv; out vec4 vC1; out vec4 vC2;
      void main() {
        vN = mat3(viewMatrix) * normalize(mat3(modelMatrix) * normal);
        vUv = vec3(floraUv, floraCell); vC1 = vec4(aC1.rgb * aC1.rgb, floraShade); vC2 = vec4(aC2.rgb * aC2.rgb, floraLayer > 0.5 ? 0.0 : floraFlutter);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `${head}
      uniform sampler2D uLeaf; in vec3 vN; in vec3 vUv; in vec4 vC1; in vec4 vC2;
      void main() {
        vec2 grid = vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
        float id = floor(vUv.z + 0.5);
        vec4 leaf = textureGrad(uLeaf, (vec2(mod(id, grid.x), floor(id / grid.x)) + fract(vUv.xy) * 0.992 + 0.004) / grid, dFdx(vUv.xy) / grid, dFdy(vUv.xy) / grid);
        if (leaf.a < 0.45 && vC2.w > 0.0) discard;
        vec3 c = mix(vC1.rgb, vC2.rgb, leaf.g) * (2.0 * leaf.r) * mix(0.3, 1.0, vC1.a);
        oColour = vec4(sqrt(clamp(c, 0.0, 1.0)), 1.0);
        oNormal = vec4(normalize(vN) * 0.5 + 0.5, 1.0);
      }`,
  });
  // Transparent texels get the plant's own colour, so that filtering brings in no dark rim.
  const wash = new ShaderMaterial({
    glslVersion: GLSL3, depthTest: false, depthWrite: false, blending: NoBlending, uniforms: { uMean: { value: new Color() } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${head} uniform vec3 uMean; void main() { oColour = vec4(sqrt(uMean), 0.0); oNormal = vec4(0.5, 0.7, 0.95, 0.0); }`,
  });

  const scene = new Scene();
  const back = new Mesh(new PlaneGeometry(2, 2), wash);
  back.frustumCulled = false;
  back.renderOrder = -1;
  const group = new Group();
  scene.add(back, group);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  const before = { target: renderer.getRenderTarget(), colour: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
  const viewport = renderer.getViewport(new Vector4());
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  target.scissorTest = true;
  try {
    rows.forEach((row, r) => {
      group.clear();
      for (const p of row.parts) {
        const m = new Mesh(p.geometry, plant);
        m.position.set(p.x, 0, p.z);
        m.rotation.y = p.turn;
        m.scale.setScalar(p.scale);
        m.frustumCulled = false;
        group.add(m);
      }
      wash.uniforms.uMean.value.copy(row.mean).multiplyScalar(0.8);
      for (let v = 0; v < VIEWS; v++) {
        const e = BAKE_ELEVATIONS[v >> 1];
        const flat = v & 1 ? [1, 0] : [0, 1];                       // side 1 looks from +X, side 0 from +Z
        camera.position.set(flat[0] * Math.cos(e) * 150, row.mid + Math.sin(e) * 150, flat[1] * Math.cos(e) * 150);
        camera.lookAt(0, row.mid, 0);
        camera.updateMatrixWorld();
        const id = r * VIEWS + v;
        const tall = row.half * Math.cos(e) + row.radius * Math.sin(e);
        const split = splitOf(row, e);
        const low = Math.round(cell * LOWER);
        for (const part of [0, 1]) {
          Object.assign(camera, { left: -row.radius, right: row.radius, bottom: part ? split * tall : -tall, top: part ? tall : split * tall });
          camera.updateProjectionMatrix();
          target.viewport.set((id % COLUMNS) * cell, Math.floor(id / COLUMNS) * cell + (part ? low : 0), cell, part ? cell - low : low);
          target.scissor.copy(target.viewport);
          // Mip levels are made once, after the last cell.
          if (id === cells - 1 && part) for (const t of target.textures) t.generateMipmaps = true;
          renderer.setRenderTarget(target);
          renderer.render(scene, camera);
        }
      }
    });
  } finally {
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.colour, before.alpha);
    renderer.autoClear = before.auto;
    renderer.setViewport(viewport);
    group.clear();
    back.geometry.dispose();
    plant.dispose();
    wash.dispose();
  }
  target.viewport.set(0, 0, target.width, target.height);
  target.scissor.copy(target.viewport);
  target.depthTexture.dispose();
  target.depthTexture = null;
  return {
    target, colour: target.textures[0], normal: target.textures[1], grid, cells,
    bytes: (6 * target.width * target.height * 4) / 3,
    dispose: () => target.dispose(),
  };
}

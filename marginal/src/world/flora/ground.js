/**
 * The colours of the ground around the camera, for the grass that stands on it: the materials of `terrain`, drawn from
 * above without sun or shade, one field per surface class. Whatever the terrain's shader does to a lawn, its blades follow.
 */
import {
  AmbientLight, BufferAttribute, BufferGeometry, LinearFilter, Mesh, OrthographicCamera, RGBAFormat, SRGBColorSpace, Scene, UnsignedByteType, Vector4, WebGLRenderTarget,
} from 'three';

const COLUMNS = 3;                                  // as the shader of the grass counts them
const FIELD = 128;                                  // pixels
const STEP = 5;                                     // metres of movement between two drawings

export class GroundColours {
  /**
   * @param {object} ctx
   * @param {string[]} classes surface classes, at most six
   * @param {number} radius metres around the camera that must be covered
   * @param {(name: string) => import('three').Color} fallback colour where there is no `terrain`
   */
  constructor(ctx, classes, radius, fallback) {
    this.ctx = ctx;
    this.size = 2 * (radius + STEP + 1);
    this.at = { x: NaN, z: NaN };
    this.target = new WebGLRenderTarget(COLUMNS * FIELD, 2 * FIELD, {
      format: RGBAFormat, type: UnsignedByteType, colorSpace: SRGBColorSpace, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false,
    });
    this.target.texture.name = 'flora.ground';
    this.target.scissorTest = true;
    this.bytes = COLUMNS * FIELD * 2 * FIELD * 4;
    this.scene = new Scene();
    this.scene.add(new AmbientLight(0xffffff, Math.PI));
    const g = new BufferGeometry();
    const s = this.size / 2;
    g.setAttribute('position', new BufferAttribute(new Float32Array([-s, 0, -s, -s, 0, s, s, 0, s, s, 0, -s]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry = g;
    const { terrain } = ctx.systems;
    this.fields = classes.map((name) => {
      const material = terrain?.surfaceMaterial ? terrain.surfaceMaterial(name) : ctx.gfx.litMaterial({ color: fallback(name) });
      material.fog = false;
      const m = new Mesh(g, material);
      m.frustumCulled = false;
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    // Looks straight down, north (-z) at the top.
    this.camera = new OrthographicCamera(-s, s, s, -s, 1, 100);
    this.camera.up.set(0, 0, -1);
    this.viewport = new Vector4();
  }

  /** Draw again when the camera has moved on. Returns true when it did. */
  update({ x, y, z }, at) {
    if (Math.hypot(x - this.at.x, z - this.at.z) < STEP) return false;
    this.at.x = x;
    this.at.z = z;
    const { ctx: { renderer, gfx }, camera, target, viewport } = this;
    const { uWetness, uRain } = gfx.uniforms;
    const before = [renderer.getRenderTarget(), renderer.autoClear, uWetness.value, uRain.value, renderer.shadowMap.needsUpdate];
    renderer.getViewport(viewport);
    renderer.autoClear = false;
    renderer.shadowMap.needsUpdate = false;
    uWetness.value = 0;                             // the grass gets wet by itself
    uRain.value = 0;
    camera.position.set(x, y + 50, z);
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld();
    try {
      this.fields.forEach((m, i) => {
        m.position.set(x, y, z);
        m.visible = true;
        target.viewport.set((i % COLUMNS) * FIELD, Math.floor(i / COLUMNS) * FIELD, FIELD, FIELD);
        target.scissor.copy(target.viewport);
        renderer.setRenderTarget(target);
        renderer.render(this.scene, camera);
        m.visible = false;
      });
    } finally {
      renderer.setRenderTarget(before[0]);
      [, renderer.autoClear, uWetness.value, uRain.value, renderer.shadowMap.needsUpdate] = before;
      renderer.setViewport(viewport);
    }
    at.set(x, z, 1 / this.size, at.w);
    return true;
  }

  dispose() {
    this.target.dispose();
    this.geometry.dispose();
    for (const m of this.fields) m.material.dispose();
  }
}

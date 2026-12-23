/**
 * The shared environment capture: a 64 px sky cube (`uEnvMap`, every tier) and, on medium
 * and above, its PMREM as `scene.environment`. Core fills it with a plain gradient sky; the
 * environment system calls `ctx.gfx.captureEnvironment(object)` with its own sky.
 */
import {
  BackSide, Color, CubeCamera, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, PMREMGenerator,
  Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLCubeRenderTarget,
} from 'three';
import { plainSkyLight } from './env.js';

const SIZE = 64;
const ZENITH = new Color(0.78, 0.83, 0.9);          // of the default sky, relative to its horizon

export class EnvironmentCube {
  constructor(renderer) {
    this.renderer = renderer;
    this.target = new WebGLCubeRenderTarget(SIZE, {
      type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    });
    this.target.texture.name = 'core.envCube';
    this.camera = new CubeCamera(0.1, 60000, this.target);
    this.stage = new Scene();
    this.pmrem = null;
    this.prefiltered = null;
    this.gradient = null;
  }

  /**
   * Render `object` (a sky dome or a group around the origin) into the cube.
   * @param {import('three').Object3D} object borrowed: it returns to its parent afterwards
   * @param {boolean} prefilter also refresh the PMREM
   * @returns {import('three').Texture|null} the PMREM texture
   */
  capture(object, prefilter) {
    const parent = object.parent;
    this.stage.add(object);
    this.camera.update(this.renderer, this.stage);
    this.stage.remove(object);
    if (parent) parent.add(object);
    if (!prefilter) return null;
    if (!this.pmrem) this.pmrem = new PMREMGenerator(this.renderer);
    this.prefiltered = this.pmrem.fromCubemap(this.target.texture, this.prefiltered);
    return this.prefiltered.texture;
  }

  /** The default sky: horizon colour, deeper zenith, ground below, a soft glow at the sun. */
  captureGradient(env, prefilter) {
    if (!this.gradient) {
      this.gradient = new Mesh(new SphereGeometry(100, 24, 16), new ShaderMaterial({
        side: BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
        uniforms: {
          horizon: { value: new Color() }, zenith: { value: new Color() }, ground: { value: new Color() },
          sunDir: { value: new Vector3() }, sunColor: { value: new Color() },
        },
        vertexShader: `varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: `uniform vec3 horizon, zenith, ground, sunDir, sunColor;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = d.y > 0.0 ? mix(horizon, zenith, pow(d.y, 0.6)) : mix(horizon, ground, smoothstep(0.0, 0.08, -d.y));
  c += sunColor * pow(max(dot(d, sunDir), 0.0), 64.0) * 2.0;
  gl_FragColor = vec4(c, 1.0);
}`,
      }));
      this.gradient.frustumCulled = false;
    }
    const u = this.gradient.material.uniforms;
    plainSkyLight(env.skyColor, u.horizon.value);
    u.zenith.value.copy(u.horizon.value).multiply(ZENITH);
    u.ground.value.copy(env.ambientColor).multiplyScalar(0.5);
    u.sunDir.value.copy(env.key.dir);
    u.sunColor.value.copy(env.key.color).multiplyScalar(Math.min(env.key.intensity, 4) * 0.5);
    return this.capture(this.gradient, prefilter);
  }

  dispose() {
    this.target.dispose();
    if (this.prefiltered) this.prefiltered.dispose();
    if (this.pmrem) this.pmrem.dispose();
    if (this.gradient) {
      this.gradient.geometry.dispose();
      this.gradient.material.dispose();
    }
  }
}

/**
 * The shared environment capture: a 64 px sky cube (`uEnvMap`, every tier) and, on medium
 * and above, its PMREM as `scene.environment`. Core fills it with a plain gradient sky; the
 * environment system calls `ctx.gfx.captureEnvironment(object)` with its own sky.
 */
import {
  BackSide, Color, CubeCamera, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, PMREMGenerator,
  Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, UnsignedByteType, Vector3, WebGLCubeRenderTarget,
} from 'three';
import { plainSkyLight } from './env.js';

const SIZE = 64;
const ZENITH = new Color(0.78, 0.83, 0.9);          // of the default sky, relative to its horizon

/** On Low 8 bits with the sRGB curve: phones may lack float targets (docs/PHONE.md §6). Light above 1 is cut off there. */
function cube(name, low) {
  const target = new WebGLCubeRenderTarget(SIZE, {
    ...(low ? { type: UnsignedByteType, colorSpace: SRGBColorSpace } : { type: HalfFloatType }), generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
  });
  target.texture.name = name;
  return target;
}

/** `target` and `prefiltered` are in use; a capture in steps goes into a second pair and changes places with them. */
export class EnvironmentCube {
  constructor(renderer) {
    this.renderer = renderer;
    this.low = false;
    this.target = cube('core.envCube', false);
    this.camera = new CubeCamera(0.1, 60000, this.target);
    this.stage = new Scene();
    this.pmrem = null;
    this.prefiltered = null;
    this.gradient = null;
    this._back = null;                 // { target, prefiltered }, made by the first capture in steps
    this._run = null;                  // { object, prefilter, face }
  }

  /** Before the first capture of a session or of a new tier: targets of the format of the tier. */
  setLow(low) {
    if (low === this.low) return;
    this.low = low;
    this._run = null;
    this.target.dispose();
    this.target = cube('core.envCube', low);
    if (this._back) this._back.target.dispose();
    if (this._back && this._back.prefiltered) this._back.prefiltered.dispose();
    this._back = null;
    if (low && this.prefiltered) {
      this.prefiltered.dispose();
      this.prefiltered = null;
    }
  }

  /** Start a capture that `step` carries out, one cube face or the prefilter a frame. The object stays borrowable. */
  begin(object, prefilter) {
    if (!this.camera.coordinateSystem) {               // the cameras are set up by a first capture
      this.capture(object, prefilter);
      return;
    }
    if (!this._back) this._back = { target: cube('core.envCube', this.low), prefiltered: null };
    this._run = { object, prefilter, face: 0 };
  }

  /** One step of a capture under way. @returns {boolean} true in the frame in which the new one is in use */
  step() {
    const run = this._run;
    if (!run) return false;
    const { renderer, _back: back } = this;
    if (run.face < 6) {
      const { texture } = back.target;
      const parent = run.object.parent;
      this.stage.add(run.object);
      const auto = texture.mipmapsAutoUpdate;
      texture.mipmapsAutoUpdate = auto && run.face === 5;
      renderer.setRenderTarget(back.target, run.face);
      renderer.render(this.stage, this.camera.children[run.face]);
      renderer.setRenderTarget(null);
      texture.mipmapsAutoUpdate = auto;
      this.stage.remove(run.object);
      if (parent) parent.add(run.object);
      run.face++;
      if (run.face < 6 || run.prefilter) return false;
    } else {
      back.prefiltered = this._prefilter(back.target, back.prefiltered);
      [this.prefiltered, back.prefiltered] = [back.prefiltered, this.prefiltered];
    }
    [this.target, back.target] = [back.target, this.target];
    this._run = null;
    return true;
  }

  _prefilter(target, into) {
    if (!this.pmrem) this.pmrem = new PMREMGenerator(this.renderer);
    return this.pmrem.fromCubemap(target.texture, into);
  }

  /**
   * Render `object` (a sky dome or a group around the origin) into the cube.
   * @param {import('three').Object3D} object borrowed: it returns to its parent afterwards
   * @param {boolean} prefilter also refresh the PMREM
   * @returns {import('three').Texture|null} the PMREM texture
   */
  capture(object, prefilter) {
    const parent = object.parent;
    this._run = null;
    this.camera.renderTarget = this.target;
    this.stage.add(object);
    this.camera.update(this.renderer, this.stage);
    this.stage.remove(object);
    if (parent) parent.add(object);
    if (!prefilter) return null;
    this.prefiltered = this._prefilter(this.target, this.prefiltered);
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
    if (this._back) {
      this._back.target.dispose();
      if (this._back.prefiltered) this._back.prefiltered.dispose();
    }
    if (this.prefiltered) this.prefiltered.dispose();
    if (this.pmrem) this.pmrem.dispose();
    if (this.gradient) {
      this.gradient.geometry.dispose();
      this.gradient.material.dispose();
    }
  }
}

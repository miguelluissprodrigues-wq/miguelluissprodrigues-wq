/**
 * The shared environment capture (`uEnvMap`, every tier; `scene.environment` on medium and above).
 *
 * Low: a cube of 64 px with 8 bits. Above: a cube of 256 px is painted, and three's prefilter makes the mip levels of a
 * second one for rising roughness (level 0 is the sharp picture). That second cube is both `scene.environment` and `uEnvMap`.
 * There are two of it, one in use and one being made, so that a capture may take its time: a face a frame, then the levels, the
 * largest filtered one face by face. No step reads more than 1.2 million texels.
 *
 * Core fills it with a plain gradient sky; the environment system calls `ctx.gfx.captureEnvironment(object)` with its own.
 */
import {
  BackSide, Color, CubeCamera, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, PMREMGenerator,
  Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, UnsignedByteType, Vector3, WebGLCubeRenderTarget,
} from 'three';
import { plainSkyLight } from './env.js';

/** Size of a face in pixels. Not a matter of medium, high or ultra: the number of levels is compiled into every lit program. */
export const cubeSize = (low) => (low ? 64 : 256);
const ZENITH = new Color(0.78, 0.83, 0.9);          // of the default sky, relative to its horizon

/** On Low 8 bits with the sRGB curve: phones may lack float targets (docs/PHONE.md §6). Light above 1 is cut off there. */
function cube(name, low) {
  const target = new WebGLCubeRenderTarget(cubeSize(low), {
    ...(low ? { type: UnsignedByteType, colorSpace: SRGBColorSpace } : { type: HalfFloatType }),
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false,
  });
  target.texture.name = name;
  return target;
}

/** Reads of the filter for one texel; three takes 256. The mip level it reads grows to match: `lodBias`. */
const SAMPLES = 48;
const FACES = [0, 1, 2, 3, 4, 5];

/** three's prefilter, reading the painted cube itself instead of a copy, with fewer reads, and able to make a single level or face. */
class Prefilter extends PMREMGenerator {
  constructor(renderer) {
    super(renderer);
    this._only = -1;
    this._face = -1;
  }

  _renderCube(target, lod, material) {
    if (this._only >= 0 && lod !== this._only) return;
    if (material === this._ggxMaterial) this._thin(material);
    if (this._face < 0) {
      super._renderCube(target, lod, material);
      return;
    }
    const { _renderer: renderer, _boxMesh: box, _cubeCamera: cameras } = this;
    const size = target.width >> lod;
    box.material = material;
    target.viewport.set(0, 0, size, size);
    renderer.setRenderTarget(target, this._face, lod);
    renderer.render(box, cameras.children[this._face]);
    renderer.setRenderTarget(null);
    target.viewport.set(0, 0, target.width, target.height);
  }

  _thin(material) {
    const many = '#define GGX_SAMPLES 256u';
    if (material.fragmentShader.includes(many)) {
      material.fragmentShader = material.fragmentShader.replace(many, `#define GGX_SAMPLES ${SAMPLES}u`);
      material.needsUpdate = true;
    } else if (!material.fragmentShader.includes(`GGX_SAMPLES ${SAMPLES}u`)) {
      throw new Error("three's prefilter has changed");
    }
    if (material.uniforms.roughness.value > 0) material.uniforms.lodBias.value += 0.5 * Math.log2(256 / SAMPLES);
  }

  allocate(size) {
    this._cubeSize = size;
    return this._allocateTarget();
  }

  /** Make level `lod` of `into`, all with -1; of it only `face`, if given. */
  level(source, into, lod, face = -1) {
    this._cubeSize = source.width;
    this._sourceTarget = source;
    this._only = lod;
    this._face = face;
    this._applyPMREM(into);
    this._sourceTarget = null;                         // ours: not disposed with the generator
  }
}

/** The levels of a stepped capture: `[level, face]`, all faces with -1. Levels 1 and 3 are most of the work. */
const LEVELS = [[0, -1], ...FACES.map((face) => [1, face]), [2, -1], ...FACES.map((face) => [3, face]), [4, -1], [5, -1]];

/** `texture` is in use; a capture in steps goes into a second cube and changes places with it. */
export class EnvironmentCube {
  constructor(renderer) {
    this.renderer = renderer;
    this.low = false;
    /** What the faces are painted into. On Low also what is in use. */
    this.target = cube('core.envCube', false);
    this.camera = new CubeCamera(0.1, 60000, this.target);
    this.stage = new Scene();
    this.pmrem = null;
    this.prefiltered = null;
    this.gradient = null;
    this._back = null;                 // on Low a second `target`, above a second `prefiltered`
    this._run = null;                  // { object, step }
  }

  /** What the shaders read. */
  get texture() {
    return this.low || !this.prefiltered ? this.target.texture : this.prefiltered.texture;
  }

  /** Bytes with both cubes of the exchange. */
  get bytes() {
    const size = cubeSize(this.low);
    return this.low ? 2 * size * size * 6 * 4 * 4 / 3 : 3 * size * size * 6 * 8 * 4 / 3;
  }

  /** Before the first capture of a session or of a new tier: targets of the format of the tier. */
  setLow(low) {
    if (low === this.low) return;
    this.low = low;
    this._run = null;
    this.target.dispose();
    this.target = cube('core.envCube', low);
    if (this._back) this._back.dispose();
    this._back = null;
    if (this.prefiltered) this.prefiltered.dispose();
    this.prefiltered = null;
  }

  /** Start a capture that `step` carries out, a cube face or a part of the levels a frame. The object stays borrowable. */
  begin(object) {
    if (!this.camera.coordinateSystem) {               // the cameras are set up by a first capture
      this.capture(object);
      return;
    }
    if (!this._back) this._back = this.low ? cube('core.envCube', true) : this._prefilter().allocate(cubeSize(false));
    this._run = { object, step: 0 };
  }

  /** One step of a capture under way. @returns {boolean} true in the frame in which the new one is in use */
  step() {
    const run = this._run;
    if (!run) return false;
    const { renderer, low } = this;
    const step = run.step++;
    if (step < 6) {
      const target = low ? this._back : this.target;
      const { texture } = target;
      const parent = run.object.parent;
      this.stage.add(run.object);
      const auto = texture.mipmapsAutoUpdate;
      texture.mipmapsAutoUpdate = auto && step === 5;
      renderer.setRenderTarget(target, step);
      renderer.render(this.stage, this.camera.children[step]);
      renderer.setRenderTarget(null);
      texture.mipmapsAutoUpdate = auto;
      this.stage.remove(run.object);
      if (parent) parent.add(run.object);
      if (!low || step < 5) return false;
      [this.target, this._back] = [this._back, this.target];
    } else {
      this._prefilter().level(this.target, this._back, ...LEVELS[step - 6]);
      if (step - 6 < LEVELS.length - 1) return false;
      [this.prefiltered, this._back] = [this._back, this.prefiltered];
    }
    this._run = null;
    return true;
  }

  _prefilter() {
    if (!this.pmrem) this.pmrem = new Prefilter(this.renderer);
    return this.pmrem;
  }

  /**
   * Render `object` (a sky dome or a group around the origin) into the cube, at once.
   * @param {import('three').Object3D} object borrowed: it returns to its parent afterwards
   * @returns {import('three').Texture} the texture in use
   */
  capture(object) {
    const parent = object.parent;
    this._run = null;
    this.camera.renderTarget = this.target;
    this.stage.add(object);
    this.camera.update(this.renderer, this.stage);
    this.stage.remove(object);
    if (parent) parent.add(object);
    if (!this.low) {
      if (!this.prefiltered) this.prefiltered = this._prefilter().allocate(cubeSize(false));
      this._prefilter().level(this.target, this.prefiltered, -1);
    }
    return this.texture;
  }

  /** The default sky: horizon colour, deeper zenith, ground below, a soft glow at the sun. */
  captureGradient(env) {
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
    return this.capture(this.gradient);
  }

  dispose() {
    this.target.dispose();
    if (this._back) this._back.dispose();
    if (this.prefiltered) this.prefiltered.dispose();
    if (this.pmrem) this.pmrem.dispose();
    if (this.gradient) {
      this.gradient.geometry.dispose();
      this.gradient.material.dispose();
    }
  }
}

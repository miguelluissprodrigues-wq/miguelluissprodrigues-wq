/**
 * Shadow of the one directional light: up to three cascades side by side in one 16-bit depth map, drawn in turns.
 *
 * three asks a sun light's shadow for a number of views, a camera and a matrix for each. This one answers with the cascades
 * that are due in this frame while the map is drawn, and with all of them when the lights are set up. The shader
 * (`lightchunks.js`) takes for each point the finest cascade that holds it, so one that was drawn some frames ago stays right
 * for everything that stands still.
 */
import {
  DepthFormat, DepthTexture, Frustum, GreaterEqualCompare, LessEqualCompare, LinearFilter, Matrix4, NearestFilter, OrthographicCamera,
  RedFormat, UnsignedByteType, UnsignedShortType, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';
import { CASCADES } from './lightchunks.js';

/**
 * Place of cascade i in the atlas, by number of cascades. The near one is drawn in every frame and lies between the others, so
 * that what is drawn together lies side by side: one rectangle to clear.
 */
const PLACES = [[0], [0], [0, 1], [1, 0, 2]];
/** A cascade that is held for some frames is this much larger, to hold the view as it moves. */
const SPARE = 0.07;
/**
 * A camera that opens with speed changes the size of the slices in every frame, and each new size of a cascade shifts all its
 * shadow edges. So a cascade that has become too small grows by this much more than it must, and one shrinks only when it is
 * larger than needed by `LOOSE`; it then keeps `SLACK`, so that the next small change is free.
 */
const GROWTH = 0.07;
const LOOSE = 0.16;
const SLACK = 0.03;
/** Frames for which the maps of a paused game are kept. */
const KEPT = 30;
/** Depths are measured from planes that move in steps of this many metres. */
const DEPTH_STEP = 32;

const lightTurn = new Matrix4();
const toLight = new Matrix4();
const direction = new Vector3();
const up = new Vector3();
const origin = new Vector3();
const near = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const far = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const corner = new Vector3();
const projected = new Matrix4();

/** Which cascades are due in frame `n`? Each `every[i]`-th; the ones that share a beat take turns. */
export function due(every, n, out = []) {
  for (let i = 0; i < every.length; i++) out[i] = (n + (i > 1 ? 1 : 0)) % every[i] === 0;
  return out;
}

export class CascadeShadow extends SunLightShadow {
  constructor() {
    super();
    while (this._cameras.length < CASCADES) {        // three has made two
      this._cameras.push(new OrthographicCamera());
      this._matrices.push(new Matrix4());
      this._frustums.push(new Frustum());
      this._cascadeData.push(new Vector4());
      this._viewports.push(new Vector4());
    }
    for (const d of this._cascadeData) d.set(0, 0, 0, 0);
    /** Ends of the cascades, metres from the camera. */
    this.splits = [];
    this.every = [];
    /** Metres: depth bias along the light; offset along the surface normal in texels of the cascade. */
    this.depthBias = 0.05;
    this.offsetTexels = 1.5;
    this._centers = [];
    for (let i = 0; i < CASCADES; i++) this._centers.push(new Vector3());
    /** Size of a texel, metres. */
    this.texels = [0, 0, 0];
    this._radii = [0, 0, 0];
    this._direction = new Vector3();
    this._drawing = false;
    /** Told the camera of a cascade before what it sees is drawn. */
    this.onFace = null;
    this._faces = [];
    this._beat = [];
    this._view = new Matrix4();
    this._lens = new Matrix4();
    this._kept = 0;
    this._frame = 0;
    this._stale = true;
  }

  /**
   * Set up the cascades of a tier.
   * @param {{ mapSize: number, splits: number[], every: number[], soft?: number }} o `mapSize` of one cascade; `every`: drawn each
   *   n-th frame; `soft`: how many cascades, from the near one on, are read with the filter instead of a single comparison
   * @param {number} maxTexture largest texture side of the device
   */
  configure({ mapSize, splits, every, soft = splits.length }, maxTexture = 8192) {
    const count = splits.length;
    const size = Math.min(mapSize, Math.floor(maxTexture / count));
    this.mapSize.set(size, size);
    this.splits = splits;
    this.every = every;
    this._frameExtents.set(count, 1);
    this.camera.far = splits[count - 1];
    this.radius = soft;                                // reaches the shader as `shadowRadius`
    this._radii.fill(0);
    for (let i = 0; i < CASCADES; i++) if (i >= count) this._cascadeData[i].set(0, 0, 0, 0);
    this._stale = true;
  }

  /** Draw all cascades in the next frame: the scene or the light has jumped. */
  refresh() {
    this._stale = true;
  }

  /** The depth atlas; `reversed`: larger depth is nearer. */
  createMap(reversed) {
    const w = this.mapSize.x * this._frameExtents.x;
    const h = this.mapSize.y;
    // One byte of colour a texel instead of three's four: nothing reads it, and WebGL wants an attachment.
    const map = new WebGLRenderTarget(w, h, { format: RedFormat, type: UnsignedByteType, minFilter: NearestFilter, magFilter: NearestFilter });
    const depth = new DepthTexture(w, h, UnsignedShortType);
    depth.name = 'core.shadowMap';
    depth.format = DepthFormat;
    depth.compareFunction = reversed ? GreaterEqualCompare : LessEqualCompare;
    depth.minFilter = LinearFilter;
    depth.magFilter = LinearFilter;
    map.depthTexture = depth;
    map.scissorTest = true;
    this.map = map;
    this._stale = true;
  }

  /** Bytes of the atlas. */
  get bytes() {
    return this.mapSize.x * this._frameExtents.x * this.mapSize.y * 3;
  }

  // --- what three asks -----------------------------------------------------------------------

  getViewportCount() {
    return this._drawing ? this._faces.length : CASCADES;
  }

  getCamera(i = 0) {
    return this._cameras[this._drawing ? this._faces[i] : i];
  }

  /** three asks for it once a view, right before it draws it. */
  getFrustum(i = 0) {
    if (this._drawing && this.onFace) this.onFace(this._cameras[this._faces[i]]);
    return this._frustums[this._drawing ? this._faces[i] : i];
  }

  getViewport(i = 0) {
    return this._viewports[this._drawing ? this._faces[i] : i];
  }

  /** All is done in `prepare`, before three counts the views. */
  updateMatrices() {}

  /** Around three's drawing of the map. */
  begin() {
    this._drawing = true;
  }

  end() {
    this._drawing = false;
  }

  // --- once a frame --------------------------------------------------------------------------

  /**
   * Choose what to draw in this frame and place it.
   * @param {Vector3} toSun unit vector to the light @param {import('three').PerspectiveCamera} view with current matrices
   * @param {boolean} reversed depth @param {boolean} [still] nothing in the scene moves, as in a pause: while the view stands, too, the maps are
   *   kept, but for one drawing in `KEPT` frames, for what is still being built
   */
  prepare(toSun, view, reversed, still = false) {
    const count = this.splits.length;
    if (!count || !this.map) return;
    const turned = this._direction.distanceToSquared(toSun) > 1e-12;
    const stands = this._view.equals(view.matrixWorld) && this._lens.equals(view.projectionMatrix);
    if (!stands) {
      this._view.copy(view.matrixWorld);
      this._lens.copy(view.projectionMatrix);
    }
    if (still && stands && !turned && !this._stale && ++this._kept < KEPT) {
      this._faces.length = 0;
      return;
    }
    if (this._kept >= KEPT) this._stale = true;
    this._kept = 0;
    this._direction.copy(toSun);
    direction.copy(toSun).negate();
    up.set(0, 1, 0);
    if (Math.abs(direction.y) > 0.99) up.set(0, 0, 1);
    lightTurn.lookAt(origin.set(0, 0, 0), direction, up);
    toLight.copy(lightTurn).transpose().multiply(view.matrixWorld);

    const end = Math.min(this.splits[count - 1], view.far);
    const zNear = view.reversedDepth ? 1 : -1;
    let top = -Infinity;
    let bottom = Infinity;
    for (let i = 0; i < 4; i++) {
      near[i].set(i < 2 ? 1 : -1, i % 3 ? -1 : 1, zNear).applyMatrix4(view.projectionMatrixInverse);
      far[i].copy(near[i]).multiplyScalar(end / view.near).applyMatrix4(toLight);
      near[i].applyMatrix4(toLight);
      top = Math.max(top, near[i].z, far[i].z);
      bottom = Math.min(bottom, near[i].z, far[i].z);
    }
    // One shadow range towards the light, for what stands outside the view and throws its shadow into it.
    top = Math.ceil((top + end) / DEPTH_STEP) * DEPTH_STEP;
    bottom = Math.floor(bottom / DEPTH_STEP) * DEPTH_STEP;

    const frame = this._frame++;
    const beat = due(this.every, frame, this._beat);
    const all = this._stale || turned;
    this._stale = false;
    this._faces.length = 0;
    let first = count;
    let last = 0;
    for (let i = 0; i < count; i++) {
      const centre = corner.set(0, 0, 0);
      const a = (Math.max(i ? this.splits[i - 1] * 0.9 : 0, view.near) - view.near) / (end - view.near);
      const b = (Math.min(this.splits[i], end) - view.near) / (end - view.near);
      const needed = this._sphere(a, b, centre);
      let radius = this._radii[i];
      const held = this._centers[i];
      const lost = Math.max(Math.abs(held.x - centre.x), Math.abs(held.y - centre.y)) + needed > radius * (1 + 1e-6);
      if (!(all || beat[i] || lost)) continue;
      const wanted = needed * (this.every[i] > 1 ? 1 + SPARE : 1);
      if (!radius) radius = wanted;
      else if (wanted > radius * (1 + 1e-4)) radius = wanted * (1 + GROWTH);
      else if (wanted * (1 + LOOSE) < radius) radius = wanted * (1 + SLACK);
      this._place(i, centre, radius, top, bottom, reversed);
      this._faces.push(i);
      const place = PLACES[count][i];
      first = Math.min(first, place);
      last = Math.max(last, place);
    }
    this.map.scissor.set(first * this.mapSize.x, 0, (last + 1 - first) * this.mapSize.x, this.mapSize.y);
  }

  /** Centre and radius of the ball round the slice a…b of the view, in light space. */
  _sphere(a, b, centre) {
    for (let j = 0; j < 4; j++) {
      const n = near[j];
      const f = far[j];
      centre.x += (n.x * 2 + (f.x - n.x) * (a + b)) / 8;
      centre.y += (n.y * 2 + (f.y - n.y) * (a + b)) / 8;
      centre.z += (n.z * 2 + (f.z - n.z) * (a + b)) / 8;
    }
    let square = 0;
    for (let j = 0; j < 4; j++) {
      const n = near[j];
      const f = far[j];
      for (let k = 0; k < 2; k++) {
        const t = k ? b : a;
        const x = n.x + (f.x - n.x) * t - centre.x;
        const y = n.y + (f.y - n.y) * t - centre.y;
        const z = n.z + (f.z - n.z) * t - centre.z;
        square = Math.max(square, x * x + y * y + z * z);
      }
    }
    return Math.sqrt(square);
  }

  _place(i, centre, radius, top, bottom, reversed) {
    const count = this.splits.length;
    this._centers[i].copy(centre);
    this._radii[i] = radius;
    const size = this.mapSize.x;
    const half = radius / (1 - 9 / size);                // the border the filter may not use, and the snap
    const texel = (2 * half) / size;
    this.texels[i] = texel;
    const c = this._cameras[i];
    c.position.set(Math.round(centre.x / texel) * texel, Math.round(centre.y / texel) * texel, top).applyMatrix4(lightTurn);
    c.quaternion.setFromRotationMatrix(lightTurn);
    c.left = c.bottom = -half;
    c.right = c.top = half;
    c.near = 0;
    c.far = top - bottom;
    c._reversedDepth = reversed;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();

    projected.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this._frustums[i].setFromProjectionMatrix(projected, c.coordinateSystem, c.reversedDepth);
    const bias = this.depthBias / (top - bottom);
    const m = this._matrices[i];
    // To 0…1 within the cascade; the shader finds its place in the atlas. The bias moves the point towards the light.
    if (reversed) m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 1, bias, 0, 0, 0, 1);
    else m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5 - bias, 0, 0, 0, 1);
    m.multiply(projected);
    const place = PLACES[count][i];
    this._viewports[i].set(place, 0, 1, 1);
    this._cascadeData[i].set(place, 1 / count, texel * this.offsetTexels, this.splits[count - 1]);
  }
}

/** three's sun light with these shadows. */
export function createSun() {
  const sun = new SunLight(0xffffff, 1);
  sun.shadow.dispose();
  sun.shadow = new CascadeShadow();
  return sun;
}

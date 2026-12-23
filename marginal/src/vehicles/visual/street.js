/**
 * What the followed car mirrors: a small cube of the street round it, one face a frame. Only the sky and the near ground,
 * paving, buildings and landmarks are in it; everything else is hidden while it is drawn. High and ultra only.
 */
import { CubeCamera, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Vector3, WebGLCubeRenderTarget } from 'three';

/**
 * What is drawn into the cube: children of the scene by name, with the names of their own children, or true for all of them.
 * Far terrain, far buildings and the sea are left out: they cost six times as much as the rest and are a thin line at the horizon.
 */
const SEEN = {
  environment: true, ground: true, terrain: new Set(['terrain.lod0', 'terrain.lod1']), streets: new Set(['streets.paved', 'streets.mark', 'streets.mid']),
  buildings: new Set(['buildings.near.wall', 'buildings.near.solid', 'buildings.mid.wall', 'buildings.mid.solid']), landmarks: new Set(['landmarks.main']),
};
const HEIGHT = 0.95;
const FAR = 140;
/** Faces in the order in which they are drawn: the sides twice as often as sky and road. */
const ORDER = [0, 4, 1, 5, 2, 0, 4, 1, 5, 3];
const at = new Vector3();

export class StreetCube {
  /** @param {object} ctx @param {number} size pixels per face */
  constructor(ctx, size) {
    this.ctx = ctx;
    this.size = size;
    this.uniforms = { uVehCube: { value: null }, uVehCubeOn: { value: 0 }, uVehCubeAt: { value: new Vector3() } };
    this.target = null;
    this.rig = new CubeCamera(0.4, FAR, null);
    this.owner = null;
    this._step = 0;
    this._drawn = 0;                                          // bit i: face i shows this place
    this._still = 0;
    this._hidden = [];
    this._hide = () => {
      const hide = (o) => { if (o.visible) { o.visible = false; this._hidden.push(o); } };
      for (const o of this.ctx.scene.children) {
        if (o.name === 'core.lights' || o.isLight) continue;
        const seen = Object.hasOwn(SEEN, o.name) && SEEN[o.name];
        if (!seen) hide(o);
        else if (seen !== true) for (const part of o.children) if (!seen.has(part.name)) hide(part);
      }
    };
    this._show = () => {
      for (const o of this._hidden) o.visible = true;
      this._hidden.length = 0;
    };
    /** After a face, which is drawn behind the main picture. The cube counts once it is complete. */
    this._after = Array.from({ length: 6 }, (_, face) => () => {
      this._show();
      this._drawn |= 1 << face;
      this.uniforms.uVehCubeOn.value = this._drawn === 63 ? 1 : 0;
    });
    this._before = [false, true].map((mips) => () => { this.target.texture.mipmapsAutoUpdate = mips; this._hide(); });
  }

  /**
   * Keep the cube round a vehicle. Once a frame at most, before the scene is drawn.
   * @param {object} owner the vehicle @param {import('three').Object3D} object3D its place in the scene
   */
  follow(owner, object3D) {
    if (!this.target) this._make();
    const { uVehCubeAt, uVehCubeOn } = this.uniforms;
    object3D.updateWorldMatrix(true, false);
    at.setFromMatrixPosition(object3D.matrixWorld);
    at.y += HEIGHT;
    const moved = at.distanceTo(uVehCubeAt.value);
    if (this.owner !== owner || moved > 8 || this._drawn !== 63) {   // another place: all of it at once
      this.owner = owner;
      this._drawn = 0;
      uVehCubeOn.value = 0;
      this._place(at);
      for (let i = 0; i < 6; i++) this._face(i, i === 5);
      this._step = 0;
      this._still = 0;
      return;
    }
    if (moved < 0.02 && ++this._still > ORDER.length && this._still % 12) return;   // standing: now and then
    if (moved >= 0.02) this._still = 0;
    this._place(at);
    this._face(ORDER[this._step], true);
    this._step = (this._step + 1) % ORDER.length;
  }

  /** The vehicle is gone or far away. */
  leave(owner) {
    if (this.owner !== owner) return;
    this.owner = null;
    this._drawn = 0;
    this.uniforms.uVehCubeOn.value = 0;
  }

  _make() {
    const { size } = this;
    this.target = new WebGLCubeRenderTarget(size, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    this.target.texture.name = 'vehicles.street';
    this.uniforms.uVehCube.value = this.target.texture;
    this.ctx.gfx.track('vehicles.street', Math.round(size * size * 6 * (8 * 4 / 3 + 4)));
    this.rig.coordinateSystem = this.ctx.renderer.coordinateSystem;
    this.rig.updateCoordinateSystem();
  }

  _place(p) {
    this.uniforms.uVehCubeAt.value.copy(p);
    this.rig.position.copy(p);
    this.rig.updateMatrixWorld(true);
  }

  _face(face, mips) {
    this.ctx.gfx.requestSceneRender({
      camera: this.rig.children[face], target: this.target, face, label: 'vehicles.street',
      before: this._before[mips ? 1 : 0], after: this._after[face],
    });
  }

  dispose() {
    this.target?.dispose();
    this.target = null;
    this.uniforms.uVehCubeOn.value = 0;
    this.ctx.gfx.untrack('vehicles.street');
  }
}

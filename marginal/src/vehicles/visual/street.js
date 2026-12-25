/**
 * What the followed car mirrors: a small cube of the street round it, one face a frame. Only the sky and the near ground,
 * paving, buildings and landmarks are in it; everything else is hidden while it is drawn. High and ultra only. On a phone a face is drawn in
 * every third frame only: with six to seven per cent of the script of a frame it was the dearest single thing about a car.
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
/** Seconds in which the cube takes over from the made-up street, once it is complete. */
const FADE = 0.35;
/** Beyond so many metres in one frame the vehicle is somewhere else: what the cube shows is of no use any more. */
const JUMP = 8;
/** Frames from one face to the next on a phone; while the cube is not complete, every other frame has one. */
const PHONE = 3;
const at = new Vector3();
/** How far the houses on a side are said to be: metres before anybody has looked, least, most. */
const GUESS = 14;
const NEAREST = 4;
const FURTHEST = 45;
/** Unit vectors of the four upright faces, and the angles beside them at which it is measured in turn. */
const SIDES = { 0: [1, 0], 1: [-1, 0], 4: [0, 1], 5: [0, -1] };
const ASIDE = [0, 0.4, -0.4];
const ray = { x: 0, y: 0, z: 0 };
const ANSWER = { out: {} };

export class StreetCube {
  /** @param {object} ctx @param {number} size pixels per face */
  constructor(ctx, size) {
    this.ctx = ctx;
    this.size = size;
    /** `uVehCubeOn` 0 made-up street … 1 the cube; `uVehCubeAt`: where each face was drawn, set once it has been;
     *  `uVehCubeFar`: metres from there to the houses on that side, without which an old face shows them in another place than a new one. */
    this.uniforms = { uVehCube: { value: null }, uVehCubeOn: { value: 0 }, uVehCubeAt: { value: Array.from({ length: 6 }, () => new Vector3()) }, uVehCubeFar: { value: new Array(6).fill(GUESS) } };
    this._looks = 0;
    this._frames = 0;
    this.target = null;
    this.rig = new CubeCamera(0.4, FAR, null);
    this.owner = null;
    this._last = new Vector3();                               // place of the vehicle in the frame before
    this._now = 0;                                            // seconds, of that frame
    this._step = 0;
    this._drawn = 0;                                          // bit i: face i shows this place
    this._still = 0;
    this._hidden = [];
    const hide = (o) => { if (o.visible) { o.visible = false; this._hidden.push(o); } };
    this._hide = () => {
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
    // One request per face, used again every time.
    this._requests = Array.from({ length: 6 }, (_, face) => {
      const r = {
        camera: null, target: null, face, place: new Vector3(), label: 'vehicles.street', mips: false,
        before: () => { this.target.texture.mipmapsAutoUpdate = r.mips; this._hide(); },
        // The picture of the frame is drawn before the faces that it asked for: until then the old one is looked up at its old place.
        after: () => { this._show(); this.uniforms.uVehCubeAt.value[face].copy(r.place); this._drawn |= 1 << face; },
      };
      return r;
    });
  }

  /**
   * Keep the cube round a vehicle: one face a frame, two while it is not complete yet. Once a frame at most, before the scene is
   * drawn.
   * @param {object} owner the vehicle @param {import('three').Object3D} object3D its place in the scene
   */
  follow(owner, object3D) {
    if (!this.target) this._make();
    const { uVehCubeOn: on } = this.uniforms;
    object3D.updateWorldMatrix(true, false);
    at.setFromMatrixPosition(object3D.matrixWorld);
    at.y += HEIGHT;
    const moved = at.distanceTo(this._last);
    this._last.copy(at);
    const { now } = this.ctx.time;
    const dt = Math.min(Math.max(now - this._now, 0), 0.1);
    this._now = now;
    if (this.owner !== owner || moved > JUMP) {               // another place: start again, the made-up street stands in
      this.owner = owner;
      this._drawn = 0;
      this._step = this._still = 0;
      on.value = 0;
      for (const face in SIDES) this._measure(+face, 1);
    }
    const phone = Boolean(this.ctx.config?.phone); const turn = this._frames = (this._frames + 1) % 6;
    if (this._drawn !== 63) {                                 // three frames for the first round
      if (phone && turn % 2) return;
      let will = this._drawn;
      for (let n = 0, f = 0; f < 6 && n < (phone ? 1 : 2); f++) if (!(will & (1 << f))) { will |= 1 << f; this._face(f, will === 63); n++; }
      return;
    }
    if (on.value < 1) on.value = Math.min(on.value + dt / FADE, 1);
    if (phone && turn % PHONE) return;
    if (moved < 0.002 && ++this._still > ORDER.length && this._still % 12) return;   // standing: now and then
    if (moved >= 0.002) this._still = 0;
    this._face(ORDER[this._step], this._step % 2 === 1);      // the blurred levels every other time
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

  /** Look for the houses on a side with one ray of physics; `share` of what it finds counts, so that a gap between two does not. */
  _measure(face, share) {
    const { physics } = this.ctx.systems ?? {};
    if (!physics?.raycast) return;
    const [x, z] = SIDES[face]; const a = share === 1 ? 0 : ASIDE[this._looks++ % 3]; const c = Math.cos(a); const s = Math.sin(a);
    ray.x = x * c - z * s; ray.z = x * s + z * c;
    const hit = physics.raycast(at, ray, FURTHEST / c, physics.GROUPS.TERRAIN | physics.GROUPS.STATIC, ANSWER);
    const far = this.uniforms.uVehCubeFar.value;
    far[face] += (Math.min(Math.max(hit ? hit.distance * c : FURTHEST, NEAREST), FURTHEST) - far[face]) * share;
  }

  _face(face, mips) {
    this.rig.position.copy(at);
    this.rig.updateMatrixWorld(true);
    const r = this._requests[face];
    r.place.copy(at);
    if (face in SIDES) this._measure(face, 0.25);
    r.mips = mips;
    r.camera = this.rig.children[face];
    r.target = this.target;
    this.ctx.gfx.requestSceneRender(r);
  }

  dispose() {
    this.target?.dispose();
    this.target = null;
    this.uniforms.uVehCubeOn.value = 0;
    this.ctx.gfx.untrack('vehicles.street');
  }
}

/**
 * A bumper that has fallen off: a small mesh of its own that drops, bounces once or twice, slides and lies on the ground there, be
 * it a slope or a deck, for a while.
 * It is only a picture: nothing collides with it.
 */
import { BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { instanceBuffer } from './library.js';

const G = 9.81;
/** Seconds until it is taken away, metres from the eye beyond which it goes at once. */
const LIFE = 30;
const FAR = 90;
const q = new Quaternion();
const axis = new Vector3();
const still = new Quaternion();
const one = new Vector3(1, 1, 1);
const up = new Vector3();
const world = new Vector3();
/** Metres between the places at which the slope is measured. */
const STEP = 0.4;

/**
 * The triangles of `tag` of a model as a geometry of their own, around their middle.
 * @param {object} model of the library @param {Float32Array} position where they are now @param {number} tag
 * @returns {{ geometry: BufferGeometry, middle: number[], half: number }|null} `half`: half their thickness from top to bottom
 */
export function cutOut(model, position, tag) {
  const to = new Map(); const list = []; const index = [];
  for (let k = 0; k < model.split; k++) {                     // what is solid
    const i = model.index[k];
    if (model.tags[i] !== tag) continue;
    let n = to.get(i);
    if (n === undefined) { n = list.length; to.set(i, n); list.push(i); }
    index.push(n);
  }
  if (!index.length) return null;
  const lo = [9, 9, 9]; const hi = [-9, -9, -9];
  for (const i of list) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], position[3 * i + a]); hi[a] = Math.max(hi[a], position[3 * i + a]); }
  const middle = [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2);
  const g = new BufferGeometry();
  for (const [name, source, size] of [['position', position, 3], ['normal', model.normal, 4], ['aMat', model.mat, 4], ['aCol', model.col, 4], ['aExtra', model.extra, 3]]) {
    const array = new source.constructor(list.length * size);
    list.forEach((i, n) => { for (let a = 0; a < size; a++) array[n * size + a] = source[i * size + a] - (name === 'position' ? middle[a] : 0); });
    g.setAttribute(name, new BufferAttribute(array, size, name === 'normal' || name === 'aCol'));
  }
  g.setIndex(index);
  return { geometry: g, middle, half: (hi[1] - lo[1]) / 2 };
}

export class Shed {
  /**
   * @param {object} lib library @param {object} model @param {Float32Array} position @param {number} tag
   * @param {Float32Array} look instance data of the vehicle
   * @param {import('three').Object3D} from the vehicle, its matrices up to date @param {Vector3} velocity m/s, of the vehicle
   * @param {number} now seconds
   * @param {(x: number, z: number, y: number) => number} ground height of what is below a place of the world at the height `y`
   */
  constructor(lib, model, position, tag, look, from, velocity, now, ground) {
    const cut = cutOut(model, position, tag);
    /** False once it is gone. */
    this.alive = Boolean(cut);
    if (!cut) return;
    const data = instanceBuffer(1);
    data.buffer.array.set(look);
    data.buffer.array[5] = data.buffer.array[6] = data.buffer.array[7] = 0;   // its lamps have no current
    for (const name in data.attributes) cut.geometry.setAttribute(name, data.attributes[name]);
    const mesh = this.mesh = new InstancedMesh(cut.geometry, lib.dress[1]?.[0] ?? lib.dress[0][0], 1);
    mesh.name = 'vehicle.shed';
    mesh.setMatrixAt(0, new Matrix4());
    mesh.receiveShadow = mesh.castShadow = !lib.low;
    mesh.customDepthMaterial = lib.material.userData.depthMaterial;
    mesh.raycast = () => {};
    from.parent.add(mesh);
    from.updateMatrix();
    this.at = new Vector3(...cut.middle).applyMatrix4(from.matrix);
    this.ground = ground;
    this.rises = new Vector3(0, 1, 0);                         // the normal of the ground below it
    this.floor = this._floor();
    this.lies = Math.max(cut.half * 0.9, 0.05);                // on its lower or its upper edge, which gives a little
    this.turn = from.quaternion.clone();
    this.v = velocity.clone().multiplyScalar(0.75);
    this.v.y = 1.2;
    this.spin = new Vector3((Math.sign(cut.middle[2]) || 1) * 2.6, 0.9, 0.7);
    this.start = this.last = now;
  }

  /** Height of the ground below it, in the frame of its parent, whose axes are upright. */
  _floor() {
    world.copy(this.at).applyMatrix4(this.mesh.parent.matrixWorld);
    const { x, y, z } = world;
    const h = this.ground(x, z, y);
    // Near the ground the slope counts; a step (a kerb, the edge of a deck) is not one.
    const a = y - h < 1 ? this.ground(x + STEP, z, y) - h : 0; const b = y - h < 1 ? this.ground(x, z + STEP, y) - h : 0;
    this.rises.set(Math.abs(a) < STEP * 0.7 ? -a / STEP : 0, 1, Math.abs(b) < STEP * 0.7 ? -b / STEP : 0).normalize();
    return h + this.at.y - y;
  }

  /** Once a frame. @param {number} now seconds @param {Vector3} eye */
  update(now, eye) {
    if (!this.alive) return;
    if (!this.mesh.parent) { this.dispose(); return; }        // its scene is gone
    const dt = Math.min(now - this.last, 0.05);
    this.last = now;
    const { at, v, spin, turn, mesh } = this;
    if (now - this.start > LIFE || axis.copy(at).applyMatrix4(mesh.parent.matrixWorld).distanceToSquared(eye) > FAR * FAR) { this.dispose(); return; }
    if (v.lengthSq() > 0) {
      v.y -= G * dt;
      at.addScaledVector(v, dt);
      const angle = spin.length() * dt;
      if (angle > 0) turn.premultiply(q.setFromAxisAngle(axis.copy(spin).normalize(), angle));
      this.floor = this._floor();
      const { rises } = this;
      if (at.y < this.floor + this.lies) {
        at.y = this.floor + this.lies;
        const along = -(v.x * rises.x + v.z * rises.z) / rises.y;   // how fast the ground rises or falls under it
        const hits = v.y - along;
        const bounces = hits < -1.2;
        const grip = Math.max(1 - (bounces ? 0.4 : dt * 5), 0);
        v.x *= grip; v.z *= grip;
        v.y = along * grip + (bounces ? -hits * 0.28 : 0);
        spin.multiplyScalar(bounces ? 0.6 : Math.max(1 - dt * 9, 0));
        if (!bounces) {                                       // it comes to rest on whichever edge is lower, level with the ground
          up.set(0, 1, 0).applyQuaternion(turn);
          axis.copy(rises); if (up.dot(rises) < 0) axis.negate();
          turn.premultiply(q.setFromUnitVectors(up, axis).slerp(still, Math.exp(-dt * 7)));
          if (Math.hypot(v.x, v.z) < 0.08 && up.dot(axis) > 0.998) v.set(0, 0, 0);
        }
      }
    }
    mesh.matrixAutoUpdate = false;
    mesh.matrix.compose(at, turn, one);
    mesh.matrixWorldNeedsUpdate = true;
  }

  dispose() {
    if (!this.alive) return;
    this.alive = false;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

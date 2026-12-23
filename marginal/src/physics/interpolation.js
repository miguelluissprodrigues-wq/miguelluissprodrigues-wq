/**
 * Render interpolation (DESIGN 6.3 R12): objects follow bodies between fixed steps.
 */
import { Quaternion, Vector3 } from 'three';

export class Interpolation {
  constructor() {
    this._entries = new Map();         // body handle → entry
  }

  /** Bodies being followed. */
  get size() {
    return this._entries.size;
  }

  /** Let `object3D` follow `body`; it takes the body's pose at once. */
  add(body, object3D) {
    const entry = {
      body, object3D,
      p0: new Vector3(), q0: new Quaternion(), p1: new Vector3(), q1: new Quaternion(),
      moving: false,
    };
    this._entries.set(body.handle, entry);
    this._snap(entry);
  }

  /** Stop following. Unknown and removed bodies are fine. */
  remove(body) {
    this._entries.delete(body.handle);
  }

  /** The body was moved, not driven: previous pose = current pose, written to the object now. */
  snap(body) {
    const entry = this._entries.get(body.handle);
    if (entry) this._snap(entry);
  }

  /** After each fixed step. */
  record() {
    for (const [handle, e] of this._entries) {
      if (!e.body.isValid()) {
        this._entries.delete(handle);
        continue;
      }
      if (!e.moving && e.body.isSleeping()) continue;
      e.p0.copy(e.p1);
      e.q0.copy(e.q1);
      e.body.translation(e.p1);
      e.body.rotation(e.q1);
      e.moving = !(e.p0.equals(e.p1) && e.q0.equals(e.q1));
    }
  }

  /** Once per frame: pose between the last two fixed steps. */
  write(alpha) {
    for (const e of this._entries.values()) {
      e.object3D.position.lerpVectors(e.p0, e.p1, alpha);
      e.object3D.quaternion.slerpQuaternions(e.q0, e.q1, alpha);
    }
  }

  clear() {
    this._entries.clear();
  }

  _snap(e) {
    e.body.translation(e.p1);
    e.body.rotation(e.q1);
    e.p0.copy(e.p1);
    e.q0.copy(e.q1);
    e.moving = false;
    e.object3D.position.copy(e.p1);
    e.object3D.quaternion.copy(e.q1);
  }
}

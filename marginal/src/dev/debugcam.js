/**
 * The default camera owner, a core module (DESIGN 4.2): `ctx.debug.cam`.
 * Free-fly (move and look actions, sprint fast, jump up, crouch down) or a chase camera
 * behind an object: `follow(object3D | null)`; look input orbits it and it swings back.
 */
import { Quaternion, Vector3 } from 'three';

const PITCH_LIMIT = 1.55;
const SPEED = 14;                              // m/s; × 6 with sprint
const EYE = 2;                                 // m above ground after a teleport

const CLEAR = 0.45;                            // m between the chase camera and a wall

const forward = new Vector3();
const away = new Vector3();
const target = new Vector3();
const quat = new Quaternion();

/** Shortest signed angle from a to b. */
export function angleTo(a, b) {
  const d = (b - a) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
}

export class DebugCam {
  constructor(ctx) {
    this.ctx = ctx;
    /** Free-fly pose: `yaw` compass heading, `pitch` positive up, radians. */
    this.pose = { x: 0, y: 50, z: 0, yaw: 0, pitch: 0 };
    /** Chase settings: metres and radians. */
    this.chase = { distance: 7.5, height: 1.4, pitch: -0.2 };
    this._object = null;
    this._yaw = 0;
    this._reach = Infinity;                    // m from the chased object, walls respected
    this._cast = null;
    this._orbit = { yaw: 0, pitch: 0, idle: 0 };
    this._off = ctx.events.on('game:teleport', ({ x, y, z, heading }) => {
      if (!this._object) this.place(x, z, heading, y);
    });
  }

  /** Stand on the ground at a point, looking along a heading. */
  place(x, z, heading = 0, y = this.ctx.world.heightAt(x, z)) {
    this.set({ x, y: Math.max(y, 0) + EYE, z, yaw: heading, pitch: 0 });
  }

  /** Set any part of the free-fly pose; written to the camera at once when we own it. */
  set(pose) {
    Object.assign(this.pose, pose);
    this.pose.pitch = Math.min(Math.max(this.pose.pitch, -PITCH_LIMIT), PITCH_LIMIT);
    if (this.ctx.game.cameraOwner === 'debugcam') this._write();
  }

  /**
   * Chase an object whose forward is −Z, or return to free-fly with null.
   * @param {import('three').Object3D|null} object
   * @param {{ distance?: number, height?: number, pitch?: number }} [opts] metres, radians
   */
  follow(object, opts = {}) {
    Object.assign(this.chase, opts);
    this._object = object || null;
    this._orbit.yaw = 0;
    this._orbit.pitch = 0;
    if (object) {
      this._yaw = this._headingOf(object);
      this._chase(0);
    }
  }

  /** The object being chased, or null. */
  get following() {
    return this._object;
  }

  lateUpdate(dt) {
    if (this.ctx.game.cameraOwner !== 'debugcam') return;
    if (this._object) this._chase(dt);
    else this._fly(this.ctx.time.realDt);
  }

  dispose() {
    this._off();
  }

  _fly(rdt) {
    const { input } = this.ctx;
    const p = this.pose;
    p.yaw += input.look.dx;
    p.pitch = Math.min(Math.max(p.pitch + input.look.dy, -PITCH_LIMIT), PITCH_LIMIT);
    const v = SPEED * (input.down('sprint') ? 6 : 1) * rdt;
    const f = input.axis('moveY') * v;
    const r = input.axis('moveX') * v;
    const up = ((input.down('jump') ? 1 : 0) - (input.down('crouch') ? 1 : 0)) * v;
    p.x += Math.sin(p.yaw) * Math.cos(p.pitch) * f + Math.cos(p.yaw) * r;
    p.y += Math.sin(p.pitch) * f + up;
    p.z += -Math.cos(p.yaw) * Math.cos(p.pitch) * f + Math.sin(p.yaw) * r;
    this._write();
  }

  _write() {
    const { camera } = this.ctx;
    const p = this.pose;
    camera.position.set(p.x, p.y, p.z);
    camera.rotation.set(p.pitch, -p.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
  }

  _headingOf(object) {
    object.updateWorldMatrix(true, false);
    forward.set(0, 0, -1).applyQuaternion(object.getWorldQuaternion(quat));
    // Pointing straight up or down has no heading: keep the last one.
    return Math.hypot(forward.x, forward.z) < 0.05 ? this._yaw : Math.atan2(forward.x, -forward.z);
  }

  /** How far from the object the camera can go before something solid: walls, decks, not poles and trunks. */
  _room(from, dir, distance) {
    const { physics } = this.ctx.systems;
    if (!physics || !physics.world) return distance;
    this._cast ||= {
      out: {},
      filter: (collider) => {
        const { source } = physics.tagOf(collider);
        return source === 'building' || source === 'deck' || source === 'terrain';
      },
    };
    const hit = physics.raycast(from, dir, distance + CLEAR, physics.GROUPS.TERRAIN | physics.GROUPS.STATIC, this._cast);
    return hit ? Math.max(hit.distance - CLEAR, 1.2) : distance;
  }

  _chase(dt) {
    const { input, world } = this.ctx;
    const o = this._orbit;
    const heading = this._headingOf(this._object);
    this._yaw += angleTo(this._yaw, heading) * (1 - Math.exp(-5 * dt));
    if (dt > 0 && (input.look.dx || input.look.dy)) {
      o.yaw += input.look.dx;
      o.pitch += input.look.dy;
      o.idle = 0;
    } else {
      o.idle += dt;
      if (o.idle > 1.5) {
        const k = Math.exp(-2.5 * dt);
        o.yaw = angleTo(0, o.yaw) * k;
        o.pitch *= k;
      }
    }
    const back = input.context === 'vehicle' && input.down('lookBack') ? Math.PI : 0;
    const yaw = this._yaw + o.yaw + back;
    o.pitch = Math.min(Math.max(o.pitch, -1.1 - this.chase.pitch), 0.6 - this.chase.pitch);
    const pitch = this.chase.pitch + o.pitch;
    target.setFromMatrixPosition(this._object.matrixWorld);
    const p = this.pose;
    p.yaw = yaw;
    p.pitch = pitch;
    target.y += this.chase.height;
    away.set(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // At once in front of a wall, slowly back again behind it.
    const free = this._room(target, away, this.chase.distance);
    this._reach = dt === 0 || free < this._reach ? free : Math.min(free, this._reach + (free - this._reach) * (1 - Math.exp(-3 * dt)) + 0.01);
    p.x = target.x + away.x * this._reach;
    // With a wall close behind, from higher up and more from above, or the picture would be full of roof.
    const pressed = 1 - Math.min(this._reach / this.chase.distance, 1);
    p.y = target.y + away.y * this._reach + 1.6 * pressed;
    p.pitch -= 0.45 * pressed;
    p.z = target.z + away.z * this._reach;
    p.y = Math.max(p.y, world.heightAt(p.x, p.z) + 0.5);
    this._write();
  }
}

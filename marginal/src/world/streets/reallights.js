/**
 * Real lights for the lamps nearest the camera (DESIGN 4.4): the painted pool of such a lamp fades out by the share the
 * light takes over, so that nothing jumps when lights move on.
 */
import { Color } from 'three';
import { rectDistance } from '../stream.js';
import { LAMPS, SODIUM as SODIUM_HEX, WARM as WARM_HEX, candelaOf, lampOn, reachOf } from './lamps.js';
import { REAL } from './materials.js';

const REACH = 55;                                   // metres from the camera
const FADE = 0.5;                                   // seconds
const WARM = new Color(WARM_HEX);
const SODIUM = new Color(SODIUM_HEX);

export class RealLights {
  /** @param {object} ctx @param {number} count how many lights to ask for */
  constructor(ctx, uniform, count) {
    this.ctx = ctx;
    this.uniform = uniform;
    this.slots = Array.from({ length: Math.min(REAL, count) }, () => ({ handle: null, lamp: null, share: 0, wanted: false }));
    this.colour = new Color();
    this.at = { x: Infinity, z: Infinity, yaw: 0 };
    this.dirty = true;
  }

  /** The set of lamps has changed. */
  touch() {
    this.dirty = true;
  }

  _choose(records, cam, fx, fz) {
    const best = [];
    for (const rec of records) {
      if (!rec.lamps) continue;
      const { tile } = rec;
      if (rectDistance(cam.x, cam.z, tile.x0, tile.z0, tile.x1, tile.z1) > REACH) continue;
      for (const lamp of rec.lamps.list) {
        const dx = lamp.x - cam.x;
        const dz = lamp.z - cam.z;
        const d = Math.hypot(dx, dz, (lamp.foot - cam.y) * 0.5);
        if (d > REACH) continue;
        // Lamps ahead count as nearer; one that has a light keeps it a little longer.
        const score = d - (0.25 * (dx * fx + dz * fz)) - (this.slots.some((s) => s.lamp === lamp) ? 3 : 0);
        best.push([score, lamp]);
      }
    }
    best.sort((a, b) => a[0] - b[0]);
    const wanted = best.slice(0, this.slots.length).map((b) => b[1]);
    for (const s of this.slots) s.wanted = wanted.includes(s.lamp);
    this.queue = wanted.filter((l) => !this.slots.some((s) => s.lamp === l));
  }

  /** Once a frame. @param {Iterable<object>} records tiles with their `lamps` */
  update(records, night, rdt) {
    if (!this.slots.length) return;
    if (night <= 0.05) {
      if (this.lit) this.release();
      this.at.x = Infinity;
      return;
    }
    this.lit = true;
    const e = this.ctx.camera.matrixWorld.elements;
    const cam = { x: e[12], y: e[13], z: e[14] };
    const l = Math.hypot(e[8], e[10]) || 1;
    const [fx, fz] = [-e[8] / l, -e[10] / l];
    const far = Math.hypot(cam.x - this.at.x, cam.z - this.at.z);
    if (this.dirty || far > 1.5 || Math.abs(fx - this.at.fx) + Math.abs(fz - this.at.fz) > 0.2) {
      this._choose(records, cam, fx, fz);
      Object.assign(this.at, { x: cam.x, z: cam.z, fx, fz });
      this.dirty = false;
    }
    const step = far > 30 ? 1 : rdt / FADE;          // after a jump at once
    this.slots.forEach((s, i) => {
      if (!s.wanted) {
        s.share = Math.max(0, s.share - step);
        if (s.share === 0) {
          s.lamp = this.queue.shift() || null;
          s.wanted = !!s.lamp;
        }
      }
      if (s.wanted) s.share = Math.min(1, s.share + step);
      const u = this.uniform.value[i];
      if (!s.lamp) {
        if (s.handle) s.handle.set({ intensity: 0 });
        u.z = 0;
        return;
      }
      s.handle ??= this.ctx.gfx.lights.request({ kind: 'point', priority: 0 });
      const { lamp } = s;
      const { radius } = LAMPS[lamp.model];
      this.colour.copy(WARM).lerp(SODIUM, lamp.tint);
      s.handle.set({
        position: lamp, color: this.colour, distance: reachOf(lamp),
        intensity: candelaOf(lamp) * s.share * lampOn(lamp.seed, night) * this.gain,
      });
      u.set(lamp.x, lamp.z, s.handle.lit ? s.share : 0, radius);
    });
  }

  gain = 1;

  release() {
    this.lit = false;
    this.dirty = true;
    this.slots.forEach((s, i) => {
      if (s.handle) s.handle.release();
      s.handle = null;
      s.lamp = null;
      s.share = 0;
      s.wanted = false;
      this.uniform.value[i].set(1e6, 1e6, 0, 1);
    });
  }
}

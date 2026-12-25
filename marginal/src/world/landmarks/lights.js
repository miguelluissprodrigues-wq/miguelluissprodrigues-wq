/**
 * Everything of the landmarks that shines at night without being a light: glows round lamps, the turning beams of the
 * lighthouses. One instanced draw call; nothing by day.
 */
import { InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh } from 'three';
import { lightMaterial } from './material.js';

const TURN = 2 * Math.PI;

export class Shine {
  /** @param {object} ctx @param {number} room most glows shown at once */
  constructor(ctx, room) {
    this.ctx = ctx;
    this.room = room + 24;
    this.gain = ctx.config.quality === 'low' ? 0.55 : 1;                             // Low has no bloom and clips: a full glow is a white disc
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new InstancedBufferAttribute(new Float32Array(4 * this.room), 4);
    this.col = new InstancedBufferAttribute(new Float32Array(4 * this.room), 4);
    this.dir = new InstancedBufferAttribute(new Float32Array(4 * this.room), 4);
    g.setAttribute('aPos', this.pos);
    g.setAttribute('aCol', this.col);
    g.setAttribute('aDir', this.dir);
    g.instanceCount = 0;
    this.material = lightMaterial(ctx);
    this.mesh = new Mesh(g, this.material);
    this.mesh.name = 'landmarks.shine';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ctx.gfx.layers.FX;
    this.mesh.visible = false;
    this.lighthouses = [];
    this.lights = [];                               // places that ask for a real light
  }

  _put(i, x, y, z, size, color, strength, day, dir) {
    this.pos.array.set([x, y, z, size], 4 * i);
    this.col.array.set([color[0] * strength, color[1] * strength, color[2] * strength, day], 4 * i);
    this.dir.array.set(dir, 4 * i);
  }

  /** New contents. @param {{ x, y, z, color, reach, beams, period }[]} lighthouses @param {object[]} lamps from `Kit.glow` */
  set(lighthouses, lamps) {
    let i = 0;
    this.lighthouses = lighthouses;
    lighthouses.forEach((l, n) => {                  // `day` of these is −1 − the number of the lighthouse
      this._put(i++, l.x, l.y, l.z, 3.2, l.color, 6, -1 - n, [0, 2, l.beams, 0]);
      for (let k = 0; k < l.beams; k++) this._put(i++, l.x, l.y, l.z, l.reach, l.color, 0.42, -1 - n, [(k * TURN) / l.beams, 1, l.beams, 0.011]);
    });
    for (const p of lamps) {
      if (i >= this.room) break;
      this._put(i++, p.x, p.y, p.z, p.size, p.color, p.strength * this.gain, p.day, [0, 0, 1, 0]);
    }
    this.mesh.geometry.instanceCount = i;
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
    this.dir.needsUpdate = true;
  }

  /** Heading of the first beam of a lighthouse now, radians. */
  heading(lamp, now) {
    return ((now / lamp.period) % 1) * TURN;
  }

  update() {
    const { env, time } = this.ctx;
    this.mesh.visible = env.night > 0.03 && this.mesh.geometry.instanceCount > 0;
    if (!this.mesh.visible) return;
    this.material.uniforms.uHaze.value = Math.min(1, 0.12 + (env.weather.fog || 0) * 0.8 + (env.weather.rain || 0) * 0.3);
    const { value } = this.material.uniforms.uTurn;
    for (let n = 0; n < this.lighthouses.length; n++) value.setComponent(n, this.heading(this.lighthouses[n], time.now));
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

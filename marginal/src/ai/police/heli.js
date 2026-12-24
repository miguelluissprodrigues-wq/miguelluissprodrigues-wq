/**
 * The helicopter of levels 4 and 5: a kinematic thing without a body that hangs over the last place they know, turns its light on the
 * player and keeps him seen where nothing is above him. It never lands and never shoots.
 */
import { hyp } from './helm.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const HIGH = 46; const FAST = 38; const BEAM = 9;            // m over the ground, m/s, m: radius of the light within which it sees

const SOUND = { x: 0, y: 0, z: 0, vx: 0, vz: 0 };

export class Heli {
  constructor(sys, kit, root) {
    Object.assign(this, { sys, kit, root, active: false, sees: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, t: 0, model: null, sound: null, leaving: false, light: { x: 0, y: 0, z: 0 } });
  }

  _start(him) {
    const a = him.heading + 2.4;
    Object.assign(this, { active: true, leaving: false, x: him.x + Math.sin(a) * 420, z: him.z - Math.cos(a) * 420, y: him.y + 90, vx: 0, vz: 0, t: 0 });
    Object.assign(this.light, { x: him.x, y: him.y, z: him.z });
    this.model = this.kit?.helicopter() ?? null;
    if (this.model) this.root.add(this.model.object3D);
    this.sound = this.sys.ctx.systems.audio?.loop?.('rotor', { x: this.x, y: this.y, z: this.z }) ?? null;
  }

  _end() {
    this.active = false; this.sees = false;
    this.sound?.stop?.(0.4); this.sound = null;
    if (this.model) { this.root.remove(this.model.object3D); this.model.dispose(); this.model = null; }
  }

  /** @param {boolean} wanted @param {Function} free is the line between two points free? */
  tick(h, him, wanted, heat, free) {
    if (!this.active) { if (!wanted) return; this.wait = (this.wait ?? 6) - h; if (this.wait > 0) return; this._start(him); }
    if (!wanted && !this.leaving) this.leaving = true;
    if (wanted) this.leaving = false;
    this.t += h;
    const { world } = this.sys.ctx;
    const goal = heat.state === 'seen' ? him : heat.last;
    const turn = this.t * 0.12;
    const gx = this.leaving ? this.x + Math.sin(turn) * 300 : goal.x + Math.sin(turn) * 24 + (heat.state === 'seen' ? him.vx * 1.4 : 0); const gz = this.leaving ? this.z + 300 : goal.z - Math.cos(turn) * 24 + (heat.state === 'seen' ? him.vz * 1.4 : 0);
    let ax = (gx - this.x) * 0.5 - this.vx * 1.1; let az = (gz - this.z) * 0.5 - this.vz * 1.1;
    const l = hyp(ax, az); if (l > 9) { ax *= 9 / l; az *= 9 / l; }
    this.vx += ax * h; this.vz += az * h;
    const v = hyp(this.vx, this.vz); if (v > FAST) { this.vx *= FAST / v; this.vz *= FAST / v; }
    this.x += this.vx * h; this.z += this.vz * h;
    this.y += (Math.max(world.heightAt(this.x, this.z), world.heightAt(this.x + this.vx * 2, this.z + this.vz * 2), 0) + HIGH + (this.leaving ? 50 : 0) - this.y) * clamp(0.8 * h, 0, 1);
    this.heading += Math.atan2(Math.sin(Math.atan2(this.vx, -this.vz) - this.heading), Math.cos(Math.atan2(this.vx, -this.vz) - this.heading)) * clamp((v / 12) * h, 0, 1);
    // The light runs after him; he can get out of it by turning.
    const seen = heat.state === 'seen'; const k = clamp(2.4 * h, 0, 1);
    const lx = seen ? him.x : heat.last.x + Math.sin(this.t * 0.7) * 22; const lz = seen ? him.z : heat.last.z + Math.cos(this.t * 0.53) * 22;
    this.light.x += (lx - this.light.x) * k; this.light.z += (lz - this.light.z) * k; this.light.y = Math.max(0, world.heightAt(this.light.x, this.light.z));
    const d = hyp(him.x - this.x, him.z - this.z);
    if ((this.n = (this.n ?? 0) + 1) % 10 === 0) this.sees = !this.leaving && d < 130 && hyp(him.x - this.light.x, him.z - this.light.z) < BEAM + him.speed * 0.5 && free(this.x, this.y - 1.5, this.z, him.x, him.y + 1.7, him.z) && !roofed(this.sys, him);
    if (this.sound?.set) { SOUND.x = this.x; SOUND.y = this.y; SOUND.z = this.z; SOUND.vx = this.vx; SOUND.vz = this.vz; this.sound.set(SOUND); }
    if (this.leaving && d > 520) { this._end(); this.wait = 20; }
  }

  update(dt) { this.model?.pose(this, dt); }

  dispose() { if (this.active) this._end(); }
}

/** Is something over his head that the line from above does not know: a canopy, the crown of a tree? */
function roofed({ ctx }, him) {
  const t = ctx.world.tileAt(him.x, him.z); const tile = ctx.world.getTile(t.ix, t.iz);
  if (!tile) return false;
  const { trees } = tile; const { treeSpecies } = ctx.world.classes;
  for (let i = 0; i < trees.count; i++) {
    const r = treeSpecies[trees.species[i]].crownR * trees.scale[i] * 0.8;
    if (r > 2.2 && hyp(trees.xz[2 * i] - him.x, trees.xz[2 * i + 1] - him.z) < r) return true;
  }
  return false;
}

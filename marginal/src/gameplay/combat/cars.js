/** What rounds do to vehicles beyond their health: tyres without air that pull, smoke, fire. No models, no health of its own. */
import { CAR } from '../../content/weapons.js';

const at = { x: 0, y: 0, z: 0 }; const vel = { x: 0, y: 0, z: 0 }; const F = { x: 0, y: 0, z: 0 };

/** A point of the frame of a vehicle in the world, and back. `q` rotation. */
export function toWorld(o, q, x, y, z, out = {}) {
  const tx = 2 * (q.y * z - q.z * y); const ty = 2 * (q.z * x - q.x * z); const tz = 2 * (q.x * y - q.y * x);
  out.x = o.x + x + q.w * tx + q.y * tz - q.z * ty; out.y = o.y + y + q.w * ty + q.z * tx - q.x * tz; out.z = o.z + z + q.w * tz + q.x * ty - q.y * tx;
  return out;
}
const back = { x: 0, y: 0, z: 0, w: 1 }; const NONE = Object.freeze({ x: 0, y: 0, z: 0 });
export function toLocal(o, q, x, y, z, out = {}) { back.x = -q.x; back.y = -q.y; back.z = -q.z; back.w = q.w; return toWorld(NONE, back, x - o.x, y - o.y, z - o.z, out); }

export class Cars {
  constructor(sys) { this.sys = sys; this.flats = new Map(); this.fires = new Map(); this.t = 0; }

  /** Let the air out of a tyre. @returns {boolean} whether there was any */
  flatten(vehicle, i) {
    const w = vehicle.wheels?.[i];
    if (!w || !vehicle.alive) return false;
    let f = this.flats.get(vehicle);
    if (f?.wheels.has(i)) return false;
    const { tuning } = vehicle;
    if (!f) {
      const { grip, gripR, brakeG } = tuning; const springs = vehicle.wheels.map((o) => o.k); const { repair } = vehicle; const own = Object.hasOwn(vehicle, 'repair');
      f = { wheels: new Set() };
      f.mend = () => { Object.assign(tuning, { grip, gripR, brakeG }); vehicle.wheels.forEach((o, j) => { o.k = springs[j]; }); this.flats.delete(vehicle); vehicle.flat = null; if (own) vehicle.repair = repair; else delete vehicle.repair; };
      vehicle.repair = (...a) => { f.mend(); this.fires.delete(vehicle); this.sys.mended?.(vehicle); return repair.apply(vehicle, a); };
      this.flats.set(vehicle, f);
    }
    f.wheels.add(i); vehicle.flat = [...f.wheels];
    const n = vehicle.wheels.length < 4 ? 0.82 : 1;
    if (w.front) tuning.grip *= CAR.flat.grip * n; else tuning.gripR *= CAR.flat.grip * n;
    tuning.brakeG *= CAR.flat.brake; w.k *= CAR.flat.spring;
    if (vehicle.body?.isSleeping?.() && !vehicle.parked) vehicle.body.wakeUp();
    return true;
  }

  /** Set it alight: it burns until it is a wreck, and a while longer. */
  ignite(vehicle, by = null) { if (this.fires.has(vehicle) || !vehicle.alive) return false; this.fires.set(vehicle, { t: CAR.flames, by }); return true; }

  /** Before the step of physics. */
  tick(h) {
    const { physics } = this.sys;
    for (const [v, f] of this.flats) {
      if (!v.alive || !physics.isAlive(v.body)) { this.flats.delete(v); continue; }
      if (v.mode === 'rails' || v.body.isSleeping()) continue;
      v.body.linvel(vel); const speed = Math.hypot(vel.x, vel.z);
      if (speed < 0.4) continue;
      for (const i of f.wheels) {
        const w = v.wheels[i]; if (!w.on) continue;
        const k = (-CAR.flat.drag * w.load * Math.min(1, speed / 4)) / speed;
        F.x = vel.x * k; F.y = 0; F.z = vel.z * k; physics.pushForce(v.body, F, w.hit.point);
      }
    }
    for (const [v, f] of this.fires) {
      f.t -= h;
      if (!v.alive || f.t <= 0) { this.fires.delete(v); continue; }
      if (v.state.inWater) { this.fires.delete(v); continue; }
      if (!v.state.wrecked) v.damage(CAR.burnRate * h);
      this.sys.burning(v, h, f.by);
    }
  }

  /** Smoke and flames near the camera. */
  update(dt, vehicles, eye, fx) {
    this.t += dt; if (this.t < 0.11) return;
    this.t = 0;
    for (const v of vehicles) {
      if (!v.object3D || (v.state.health > CAR.smoke && !this.fires.has(v))) continue;
      const p = v.object3D.position; if (Math.abs(p.x - eye.x) + Math.abs(p.z - eye.z) > 130) continue;
      const fire = this.fires.has(v); if (v.state.wrecked && !fire && v.state.inWater) continue;
      const { dims } = v.spec; toWorld(p, v.object3D.quaternion, 0, dims.height * 0.62, -(dims.wheelbase / 2 + dims.overhangF * 0.3), at);
      if (fire) { fx.flame(at); fx.flame(at); fx.smoke({ x: at.x, y: at.y + 0.6, z: at.z }, true, 1.4); } else if (!this.sys.others?.()) fx.smoke(at, v.state.health < CAR.smoke / 2);
    }
  }

  clear() { for (const f of [...this.flats.values()]) f.mend(); this.fires.clear(); }
}

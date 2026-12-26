/** What rounds do to vehicles beyond their health: tyres without air that pull, smoke, fire. No models, no health of its own. */
import { CAR } from '../../content/weapons.js';
import { designOf } from '../../vehicles/visual/designs.js';

const at = { x: 0, y: 0, z: 0 }; const vel = { x: 0, y: 0, z: 0 }; const F = { x: 0, y: 0, z: 0 };

/** A point of the frame of a vehicle in the world, and back. `q` rotation. */
export function toWorld(o, q, x, y, z, out = {}) {
  const tx = 2 * (q.y * z - q.z * y); const ty = 2 * (q.z * x - q.x * z); const tz = 2 * (q.x * y - q.y * x);
  out.x = o.x + x + q.w * tx + q.y * tz - q.z * ty; out.y = o.y + y + q.w * ty + q.z * tx - q.x * tz; out.z = o.z + z + q.w * tz + q.x * ty - q.y * tx;
  return out;
}
const back = { x: 0, y: 0, z: 0, w: 1 }; const NONE = Object.freeze({ x: 0, y: 0, z: 0 });
export function toLocal(o, q, x, y, z, out = {}) { back.x = -q.x; back.y = -q.y; back.z = -q.z; back.w = q.w; return toWorld(NONE, back, x - o.x, y - o.y, z - o.z, out); }

const openings = new Map(); const LEAST = 0.44;
/** Height of a line [[n, y]…] at `n`, m from the nose. */
function lineAt(line, n) { let i = 0; while (i < line.length - 2 && n > line[i + 1][0]) i++; const a = line[i]; const b = line[i + 1]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (n - a[0]) / (b[0] - a[0]))); }
/**
 * The window beside the driver, as its body is drawn: `sill` its lower edge, m above the seat's own point (the hips); `front` and `rear` where it begins and ends, m behind that point (negative: before it).
 * A body without side windows has no pillars either. One object a type, kept: whoever asks every frame makes nothing. @param {{ y: number, z: number }} seat
 */
export function windowOf(type, dims, seat) {
  let w = openings.get(type); if (w) return w;
  const design = designOf(type); const n = seat.z + dims.wheelbase / 2 + dims.overhangF; const pane = design?.windows?.[0]; const belt = design?.belt;
  const sill = !belt ? LEAST : (pane ? Math.max(lineAt(belt, pane[0]), lineAt(belt, pane[1])) : lineAt(belt, n)) - seat.y;
  openings.set(type, w = Object.freeze({ sill, front: pane ? pane[0] - n : -Infinity, rear: pane ? pane[1] - n : Infinity })); return w;
}

const panes = new Map();
/** The side window that `z` (frame of the vehicle) lies in, as its body is drawn: middle `z`, `y` and half sizes `wide`, `high`, m; null where there is none. Kept like `windowOf`. */
export function paneOf(type, dims, z) {
  let list = panes.get(type);
  if (!list) {
    const design = designOf(type); const nose = dims.wheelbase / 2 + dims.overhangF; const top = dims.height * 0.93; list = [];
    for (const [i, [from, to]] of (design?.belt ? design.windows ?? [] : []).entries()) { const f = i ? from : Math.max(from, Math.min(design.screen?.[1] ?? from, to - 0.3)); const sill = Math.max(lineAt(design.belt, f), lineAt(design.belt, to)) + 0.02; if (top - sill > 0.15) list.push(Object.freeze({ from: from - nose, to: to - nose, z: (f + to) / 2 - nose, y: (sill + top) / 2, wide: ((to - f) / 2) * 0.92, high: ((top - sill) / 2) * 0.86 })); }
    panes.set(type, list);
  }
  for (const p of list) if (z >= p.from - 0.06 && z <= p.to + 0.06) return p; return null;
}

export class Cars {
  constructor(sys) { this.sys = sys; this.flats = new Map(); this.fires = new Map(); this.scars = new WeakMap(); this.t = 0; }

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

  /** It carries holes or stars: whoever has it repaired has them gone, too. */
  scar(vehicle) {
    if (typeof vehicle.repair !== 'function' || this.scars.get(vehicle) === vehicle.repair) return; const { repair } = vehicle; const own = Object.hasOwn(vehicle, 'repair');
    const mend = (...a) => { this.scars.delete(vehicle); if (vehicle.repair === mend) { if (own) vehicle.repair = repair; else delete vehicle.repair; } this.sys.mended?.(vehicle); return repair.apply(vehicle, a); };
    this.scars.set(vehicle, mend); vehicle.repair = mend;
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

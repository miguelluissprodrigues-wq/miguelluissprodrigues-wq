/**
 * The core-owned light set (DESIGN 4.4): one sun (also the moon), one hemisphere light and
 * a fixed pool of shadowless spot and point lights with its allocator.
 */
import { HemisphereLight, Object3D, PointLight, SpotLight, Vector3 } from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { sortInPlace } from '../sort.js';

const KINDS = ['spot', 'point'];
const scratch = new Vector3();

const cost = (r) => (r.slot >= 0 ? r.distance * 0.9 : r.distance);
const byRank = (a, b) => b.priority - a.priority || cost(a) - cost(b);

/**
 * Choose which requests get the slots of one kind: highest priority first, then nearest.
 * A request that already has a slot is favoured by 10 % of its distance, against flicker.
 * @param {{ priority: number, distance: number, slot: number }[]} requests lit requests
 * @param {number} slots
 * @param {object[]} [out] list to fill
 * @returns {object[]} out
 */
export function chooseRequests(requests, slots, out = []) {
  for (let i = 0; i < requests.length; i++) out[i] = requests[i];
  out.length = requests.length;
  sortInPlace(out, byRank);
  if (out.length > slots) out.length = slots;
  return out;
}

export class Lights {
  constructor() {
    this.group = new Object3D();
    this.group.name = 'core.lights';
    this.sun = new SunLight(0xffffff, 1);
    this.sun.name = 'sun';
    this.hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
    this.hemi.name = 'hemi';
    this.group.add(this.sun, this.hemi);
    /** `{ spot: SpotLight[], point: PointLight[] }`; read-only for systems. */
    this.pool = { spot: [], point: [] };
    this._requests = new Set();
    // Scratch lists of `_allocate`; `_used` is slot → taken.
    this._lit = [];
    this._chosen = [];
    this._used = [];
  }

  /** Build the pool. Boot and `ctx.game.reinit()` only: light counts are compiled into shaders. */
  setPool(spots, points) {
    for (const kind of KINDS) {
      for (const light of this.pool[kind]) {
        this.group.remove(light);
        if (light.target) this.group.remove(light.target);
        light.dispose();
      }
    }
    for (const r of this._requests) r.slot = -1;
    this.pool.spot = Array.from({ length: spots }, () => {
      const l = new SpotLight(0xffffff, 0, 40, 0.5, 0.5, 2);
      this.group.add(l, l.target);
      return l;
    });
    this.pool.point = Array.from({ length: points }, () => {
      const l = new PointLight(0xffffff, 0, 20, 2);
      this.group.add(l);
      return l;
    });
  }

  /**
   * Ask for a real light. Without a free slot the handle stays dark; it may get one later.
   * @param {{ kind: 'spot'|'point', priority?: number }} o higher priority wins
   * @returns {{ lit: boolean, set(o: object): void, release(): void }} `set` takes any of
   *   `position`, `direction` (Vector3, spot only), `color`, `intensity` (candela),
   *   `distance` (m), `angle` (rad, half cone)
   */
  request({ kind, priority = 0 }) {
    if (!KINDS.includes(kind)) throw new RangeError('unknown light kind: ' + kind);
    const r = {
      kind, priority, slot: -1, distance: 0,
      position: new Vector3(), direction: new Vector3(0, 0, -1), color: { r: 1, g: 1, b: 1 },
      intensity: 0, range: 30, angle: 0.5,
    };
    this._requests.add(r);
    return {
      get lit() {
        return r.slot >= 0;
      },
      set({ position, direction, color, intensity, distance, angle }) {
        if (position) r.position.copy(position);
        if (direction) r.direction.copy(direction).normalize();
        if (color) {
          r.color.r = color.r;
          r.color.g = color.g;
          r.color.b = color.b;
        }
        if (intensity !== undefined) r.intensity = intensity;
        if (distance !== undefined) r.range = distance;
        if (angle !== undefined) r.angle = angle;
      },
      release: () => { this._requests.delete(r); },
    };
  }

  /**
   * Drive sun and hemisphere from `ctx.env` and give out the pool. Core, once per frame.
   * @param {import('three').Color} [skyLight] colour of the hemisphere light instead of `env.skyColor`
   */
  update(env, cameraPosition, skyLight = env.skyColor) {
    const { sun, hemi } = this;
    sun.position.copy(env.key.dir);
    sun.color.copy(env.key.color);
    sun.intensity = env.key.intensity;
    hemi.color.copy(skyLight);
    hemi.groundColor.copy(env.ambientColor);
    hemi.intensity = env.ambientIntensity;
    if (this._requests.size === 0 && !this._poolLit) return;
    this._poolLit = this._requests.size > 0;
    for (const kind of KINDS) this._allocate(kind, cameraPosition);
  }

  _allocate(kind, eye) {
    const lights = this.pool[kind];
    if (!lights.length) return;
    const lit = this._lit;
    const used = this._used;
    let n = 0;
    for (const r of this._requests) {
      if (r.kind !== kind) continue;
      if (!(r.intensity > 0)) {
        r.slot = -1;
        continue;
      }
      r.distance = scratch.copy(r.position).distanceTo(eye);
      lit[n++] = r;
    }
    lit.length = n;
    const chosen = chooseRequests(lit, lights.length, this._chosen);
    for (let i = 0; i < lights.length; i++) used[i] = false;
    for (const r of lit) {
      if (!chosen.includes(r)) r.slot = -1;
      else if (r.slot >= 0) used[r.slot] = true;
    }
    for (const r of chosen) {
      if (r.slot < 0) {
        r.slot = 0;
        while (used[r.slot]) r.slot++;
        used[r.slot] = true;
      }
      const l = lights[r.slot];
      l.position.copy(r.position);
      l.color.setRGB(r.color.r, r.color.g, r.color.b);
      l.intensity = r.intensity;
      l.distance = r.range;
      if (kind === 'spot') {
        l.angle = r.angle;
        l.target.position.copy(r.position).add(r.direction);
      }
    }
    for (let i = 0; i < lights.length; i++) if (!used[i]) lights[i].intensity = 0;
  }
}

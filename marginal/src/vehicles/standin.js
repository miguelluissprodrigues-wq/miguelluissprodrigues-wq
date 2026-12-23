/**
 * Box stand-in with wheels for `src/vehicles/visual/` (DESIGN 6.1: same API), used when that
 * module is missing or throws. `Standins` owns the shared geometry and materials.
 */
import { BoxGeometry, CylinderGeometry, Group, Mesh } from 'three';
import { wheelPlaces } from './vehicle.js';

const SHADOW_RANGE = 60;               // m

export class Standins {
  constructor(ctx) {
    this.ctx = ctx;
    this.box = new BoxGeometry(1, 1, 1);
    this.tyre = new CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2);
    this.materials = new Map();
  }

  _material(key, params) {
    let m = this.materials.get(key);
    if (!m) {
      m = this.ctx.gfx.registerMaterial(this.ctx.gfx.litMaterial(params));
      this.materials.set(key, m);
    }
    return m;
  }

  /** @returns {object} a vehicle visual as `createVehicleVisual` returns it */
  create(spec, { color } = {}) {
    const { dims } = spec;
    const object3D = new Group();
    const body = new Group();
    object3D.add(body);
    const nose = -(dims.wheelbase / 2 + dims.overhangF);
    const mid = nose + dims.length / 2;
    const add = (parent, material, w, h, l, x, y, z) => {
      const m = new Mesh(this.box, material);
      m.scale.set(w, h, l);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    const tint = color ?? spec.colors?.[0] ?? 0x7F9A8C;
    const paint = this._material('paint' + tint, { color: tint, roughness: 0.4 });
    const glass = this._material('glass', { color: 0x1B2A33, roughness: 0.2 });
    const dark = this._material('dark', { color: 0x1E2023, roughness: 0.9 });
    const lamp = (key, c, on) => this._material(key + on, { color: c, emissive: c, emissiveIntensity: on ? 3 : 0.05 });
    const tall = ['van', 'minibus', 'bus', 'tuktuk'].includes(spec.class);
    const bike = spec.wheels === 2;
    const y0 = dims.groundClearance;
    if (bike) {
      add(body, paint, 0.24, 0.35, dims.length * 0.6, 0, dims.height * 0.5, mid);
      add(body, dark, 0.26, 0.1, dims.length * 0.4, 0, dims.height * 0.7, mid + 0.25);
      add(body, dark, dims.width, 0.05, 0.05, 0, dims.height * 0.92, -dims.wheelbase * 0.36);
    } else {
      const belt = tall ? dims.height * 0.55 : dims.height * 0.6;
      add(body, paint, dims.width, belt - y0, dims.length, 0, (belt + y0) / 2, mid);
      const l = dims.length * (tall ? 0.93 : 0.5);
      add(body, glass, dims.width * 0.86, dims.height - belt, l, 0, (belt + dims.height) / 2, nose + dims.length * (tall ? 0.52 : 0.56));
      add(body, paint, dims.width * 0.84, 0.05, l * 0.9, 0, dims.height, nose + dims.length * (tall ? 0.52 : 0.56));
    }
    const lamps = [];
    const side = bike ? 0 : dims.width * 0.36;
    const light = (key, c, x, y, z, w = 0.26) => {
      const m = add(body, lamp(key, c, 0), bike ? 0.1 : w, 0.11, 0.04, x, y, z);
      lamps.push({ m, key, off: lamp(key, c, 0), on: lamp(key, c, 1) });
    };
    const h = dims.height * (bike ? 0.75 : tall ? 0.3 : 0.45);
    const tail = nose + dims.length;
    for (const s of bike ? [0] : [-1, 1]) {
      light('head', 0xFFF3D0, s * side, h, nose);
      light('brake', 0xC01810, s * side, h, tail);
      if (!bike) light('reverse', 0xF2F2F2, s * side * 0.55, h, tail, 0.12);
    }
    for (const s of [-1, 1]) for (const z of [nose, tail]) {
      light(s < 0 ? 'indL' : 'indR', 0xE88A14, bike ? s * 0.18 : s * dims.width * 0.47, h, z, 0.1);
    }
    const wheels = wheelPlaces(spec).map(([x, z]) => {
      const hub = new Group();
      const spin = new Group();
      hub.position.set(x, dims.wheelRadius, z);
      hub.rotation.order = 'YXZ';
      const tyre = new Mesh(this.tyre, dark);
      tyre.scale.set(dims.wheelWidth, dims.wheelRadius, dims.wheelRadius);
      spin.add(tyre);
      add(spin, this._material('rim', { color: 0xB9BCC0, roughness: 0.4 }), dims.wheelWidth * 1.06, dims.wheelRadius * 1.3, 0.07, 0, 0, 0);
      hub.add(spin);
      object3D.add(hub);
      return hub;
    });
    let casts = false;
    return {
      object3D, wheels,
      bounds: { min: { x: -dims.width / 2, y: 0, z: nose }, max: { x: dims.width / 2, y: dims.height, z: tail } },
      setWheel(i, { steer, spin, travel }) {
        const hub = wheels[i];
        hub.rotation.y = -steer;
        hub.position.y = dims.wheelRadius + travel;
        hub.children[0].rotation.x = -spin;
      },
      setLights(on) { for (const l of lamps) l.m.material = on[l.key] ? l.on : l.off; },
      setDamage() {},
      deform() {},
      setOccupants() {},
      lod(distance) {
        const near = distance < SHADOW_RANGE;
        if (near === casts) return;
        casts = near;
        object3D.traverse((o) => { if (o.isMesh) o.castShadow = near; });
      },
      dispose() {},
    };
  }

  dispose() {
    this.box.dispose();
    this.tyre.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
  }
}

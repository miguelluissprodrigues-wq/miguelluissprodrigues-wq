/**
 * Debug overlay of one vehicle: a line of text per wheel (load, slip, force, travel, surface) and
 * the tyre and suspension forces as lines in the scene. Developer tool, English only.
 */
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';

const SCALE = 1 / 4000;                // m per N

export class Telemetry {
  constructor(ctx, root) {
    this.ctx = ctx;
    this.vehicle = null;
    this.lines = [];
    this.geometry = new BufferGeometry();
    this.positions = new BufferAttribute(new Float32Array(6 * 3 * 2 * 3), 3);
    const colors = new Float32Array(6 * 3 * 2 * 3);
    [[0.3, 0.9, 1], [1, 0.75, 0.2], [1, 0.3, 0.5]].forEach((c, k) => {
      for (let i = 0; i < 6; i++) for (let e = 0; e < 2; e++) colors.set(c, (i * 6 + k * 2 + e) * 3);
    });
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('color', new BufferAttribute(colors, 3));
    this.material = new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, fog: false, toneMapped: false });
    this.mesh = new LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ctx.gfx.layers.FX;
    this.mesh.visible = false;
    root.add(this.mesh);
    this.root = root;
  }

  /** Show a vehicle, or nothing with null. */
  watch(vehicle) {
    this.vehicle = vehicle;
    this.mesh.visible = Boolean(vehicle);
    for (const l of this.lines) l.remove();
    const { shell } = this.ctx.game;
    this.lines = vehicle ? Array.from({ length: vehicle.wheels.length + 1 }, (_, i) => shell.line('vehicles.' + i)) : [];
  }

  update() {
    const v = this.vehicle;
    if (!v) return;
    if (!v.alive) { this.watch(null); return; }
    const s = v.state;
    const n = (x, d = 0) => x.toFixed(d);
    this.lines[0].set(`${v.type} ${n(s.speed * 3.6, 1)} km/h  ${n(s.rpm)} rpm  gear ${s.gear}  steer ${n((s.steerAngle * 180) / Math.PI, 1)}°  health ${n(s.health, 2)}`);
    const { classes } = this.ctx.world;
    const a = this.positions.array;
    a.fill(0);
    v.wheels.forEach((w, i) => {
      this.lines[i + 1].set(`${i} N ${n(w.load)}  slip ${n(w.slip, 2)}  Fx ${n(w.fx)}  Fy ${n(w.fy)}  travel ${n(w.travel * 1000)} mm  ${w.on ? classes.surface[w.surface].name : 'air'}`);
      if (!w.on) return;
      const { point: p, normal: m } = w.hit;
      const h = Math.atan2(v.forward.x, -v.forward.z) + w.steer;
      const set = (k, dx, dy, dz) => {
        const o = (i * 6 + k * 2) * 3;
        a.set([p.x, p.y + 0.03, p.z, p.x + dx, p.y + 0.03 + dy, p.z + dz], o);
      };
      set(0, m.x * w.load * SCALE, m.y * w.load * SCALE, m.z * w.load * SCALE);
      set(1, Math.sin(h) * w.fx * SCALE, 0, -Math.cos(h) * w.fx * SCALE);
      set(2, Math.cos(h) * w.fy * SCALE, 0, Math.sin(h) * w.fy * SCALE);
    });
    this.positions.needsUpdate = true;
  }

  dispose() {
    this.watch(null);
    this.root.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}

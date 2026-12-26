/**
 * What the police add to the models of others: lamps, band and lettering on vehicles that have no livery of their own, lamps behind the grille
 * of plain cars, the spike strip, cones, the helicopter with its light. Shared geometry and materials; flashing lamps are two unlit colours.
 */
import { AdditiveBlending, BoxGeometry, BufferAttribute, CanvasTexture, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, SphereGeometry } from 'three';
import { POLICE } from '../../content/police.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const NAVY = 0x11244f; const CORAL = 0xe8603c;             // navy and coral
const ON = new Color(0x3f86ff); const OFF = new Color(0x12264d);

/** A box with a colour on every vertex. */
function box(w, h, d, x, y, z, color, turn = 0) {
  const g = new BoxGeometry(w, h, d); if (turn) g.rotateY(turn); g.translate(x, y, z);
  return paint(g, color);
}
function paint(g, color) {
  const c = new Color(color); const n = g.attributes.position.count; const a = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { a[3 * i] = c.r; a[3 * i + 1] = c.g; a[3 * i + 2] = c.b; }
  g.setAttribute('color', new BufferAttribute(a, 3)); return g;
}
const join = (list) => { const g = mergeGeometries(list.map((q) => (q.index ? q.toNonIndexed() : q))); for (const q of list) q.dispose(); return g; };

export class Kit {
  constructor(ctx, root) {
    this.ctx = ctx; this.root = root; this.sets = new Map(); this.parts = new Map(); this.keepers = new Set(); this.beacons = new Map(); this.bulb = null; this.shared = []; this.made = new Set();
    const lit = (o) => { const m = ctx.gfx.registerMaterial(ctx.gfx.litMaterial(o)); this.shared.push(m); return m; };
    this.solid = lit({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
    this.left = new MeshBasicMaterial({ color: OFF.clone() }); this.right = new MeshBasicMaterial({ color: OFF.clone() }); this.dark = new MeshBasicMaterial({ color: OFF });
    this.word = new CanvasTexture(lettering()); this.word.colorSpace = SRGBColorSpace; this.word.anisotropy = 4;
    this.sign = lit({ map: this.word, roughness: 0.5 });
    this.shared.push(this.left, this.right, this.dark, this.word);
    ctx.gfx.track?.('police.lettering', 512 * 128 * 4 * 1.33);
  }

  /** Geometry of what a type wears: `{ solid, left, right, sign }`, vehicle frame. */
  set(type, spec) {
    let s = this.sets.get(type);
    if (s) return s;
    const { width: w, height: h, length, wheelbase, overhangF } = spec.dims; const nose = -(wheelbase / 2 + overhangF); const tail = nose + length;
    const solid = []; const left = []; const right = []; const sign = [];
    if (spec.class === 'moto') {
      // Two lamps beside the headlight, one on a mast behind the rider, side cases with the word.
      left.push(ball(0.05, -0.2, 0.86, nose + 0.46)); right.push(ball(0.05, 0.2, 0.86, nose + 0.46));
      solid.push(box(0.03, 0.5, 0.03, 0, 1.02, tail - 0.2, 0x1b1c1e)); left.push(box(0.07, 0.07, 0.07, -0.035, 1.3, tail - 0.2, 0xffffff)); right.push(box(0.07, 0.07, 0.07, 0.035, 1.3, tail - 0.2, 0xffffff));
      for (const k of [-1, 1]) { solid.push(box(0.17, 0.3, 0.42, k * 0.29, 0.66, tail - 0.4, 0xecede6), box(0.175, 0.045, 0.425, k * 0.29, 0.56, tail - 0.4, CORAL)); sign.push(plate(0.4, 0.1, k, k * 0.38, 0.7, tail - 0.4)); }
      solid.push(box(0.34, 0.22, 0.26, 0, 0.98, tail - 0.36, 0xecede6), box(0.345, 0.05, 0.265, 0, 0.92, tail - 0.36, NAVY));
    } else if (spec.class === 'van') {
      const y = h * 0.47;
      for (const k of [-1, 1]) {
        const x = k * (w / 2 + 0.012);
        solid.push(box(0.012, 0.3, length * 0.62, x, y, tail - length * 0.36, NAVY), box(0.014, 0.05, length * 0.62, x, y - 0.2, tail - length * 0.36, CORAL));
        sign.push(plate(1.5, 0.27, k, x + k * 0.011, y, tail - length * 0.36));
      }
      const z = nose + length * 0.3;
      solid.push(box(1.3, 0.05, 0.26, 0, h + 0.02, z, 0x1b1c1e), box(0.3, 0.09, 0.24, 0, h + 0.08, z, 0xd9dad6));
      left.push(box(0.46, 0.1, 0.25, -0.4, h + 0.09, z, 0xffffff)); right.push(box(0.46, 0.1, 0.25, 0.4, h + 0.09, z, 0xffffff));
      solid.push(box(0.05, 0.4, 0.05, -w * 0.36, 0.62, nose - 0.03, 0x17191b), box(0.05, 0.4, 0.05, w * 0.36, 0.62, nose - 0.03, 0x17191b), box(w * 0.82, 0.07, 0.06, 0, 0.78, nose - 0.05, 0x17191b), box(w * 0.82, 0.07, 0.06, 0, 0.5, nose - 0.05, 0x17191b));
    } else {
      // Plain clothes: two small lamps behind the grille, and one that the passenger has put on the roof.
      left.push(box(0.16, 0.05, 0.03, -0.24, 0.52, nose + 0.0, 0xffffff), ball(0.085, -0.36, h + 0.03, 0.05, true)); right.push(box(0.16, 0.05, 0.03, 0.24, 0.52, nose + 0.0, 0xffffff));
    }
    s = { solid: solid.length ? join(solid) : null, left: join(left), right: join(right), sign: sign.length ? join(sign) : null };
    this.sets.set(type, s);
    return s;
  }

  /** @param {object} unit @param {boolean} own the model has a livery and lamps already */
  dress(unit, own) {
    const { vehicle } = unit;
    if (own || !vehicle.object3D) return;
    const s = this.set(vehicle.type, vehicle.spec);
    const g = new Group(); g.name = 'police.kit';
    const add = (geometry, material, order = 15) => { if (!geometry) return null; const m = new Mesh(geometry, material); m.renderOrder = order; g.add(m); return m; };
    add(s.solid, this.solid); add(s.sign, this.sign, 16);
    const lamps = [add(s.left, this.dark, 16), add(s.right, this.dark, 16)];
    if (unit.kind === 'detective') for (const m of lamps) m.visible = false;
    vehicle.object3D.add(g);
    this.parts.set(unit, { g, lamps, on: false, hide: unit.kind === 'detective' });
  }

  /**
   * A blue lamp on a vehicle without its siren: a patrol at a stop, and the magnetic lamp of whoever plays the badge on his plain car (`own`: at the edge of the roof on his side). Two boxes that flash.
   */
  beacon(vehicle, on, own = false) {
    const p = this.beacons.get(vehicle); if (!on) { if (p) { p.removeFromParent(); this.beacons.delete(vehicle); } return; }
    if (p || !vehicle.object3D) return; const { width: w, height: h } = vehicle.spec.dims; const moto = vehicle.spec.wheels === 2; const g = new Group(); g.name = 'police.beacon';
    this.bulb ??= [new BoxGeometry(1, 1, 1), new SphereGeometry(0.5, 8, 6)]; const put = (geometry, m, x, y, z, a, b, c) => { const q = new Mesh(geometry, m); q.position.set(x, y, z); q.scale.set(a, b, c); q.renderOrder = 16; g.add(q); };
    if (own) { put(this.bulb[1], this.left, -w * 0.3, h + 0.04, 0.1, 0.19, 0.17, 0.19); } else if (moto) { put(this.bulb[1], this.left, -0.2, 0.92, -0.62, 0.12, 0.12, 0.12); put(this.bulb[1], this.right, 0.2, 0.92, -0.62, 0.12, 0.12, 0.12); } else { put(this.bulb[0], this.left, -w * 0.19, h + 0.015, 0.05, w * 0.3, 0.05, 0.17); put(this.bulb[0], this.right, w * 0.19, h + 0.015, 0.05, w * 0.3, 0.05, 0.17); }
    vehicle.object3D.add(g); this.beacons.set(vehicle, g);
  }

  undress(unit) { this.beacon(unit.vehicle, false); const p = this.parts.get(unit); if (p) { p.g.removeFromParent(); this.parts.delete(unit); } }

  /** The player has taken it: it stays dressed. */
  keep(unit) { const p = this.parts.get(unit); if (p) { this.parts.delete(unit); this.keepers.add(p); } }

  update(dt, now) {
    for (const g of this.beacons.keys()) if (!g.alive || !g.object3D) this.beacon(g, false);
    const t = (now * 2.6) % 1;                              // left twice, right twice
    this.left.color.copy(t < 0.12 || (t > 0.2 && t < 0.32) ? ON : OFF); this.right.color.copy((t > 0.5 && t < 0.62) || (t > 0.7 && t < 0.82) ? ON : OFF);
    if (this.left.color.b > 0.5) this.left.color.multiplyScalar(2.4); if (this.right.color.b > 0.5) this.right.color.multiplyScalar(2.4);
    for (const [unit, p] of this.parts) {
      const on = (unit.siren || unit.beacon) && !unit.vehicle.state.wrecked;
      if (on === p.on) continue;
      p.on = on;
      p.lamps[0].material = on ? this.left : this.dark; p.lamps[1].material = on ? this.right : this.dark;
      if (p.hide) for (const m of p.lamps) m.visible = on;
    }
  }

  // ---- on the road ------------------------------------------------------------------------------

  _put(geometry, material, x, y, z, heading) {
    const m = new Mesh(geometry, material); m.position.set(x, y, z); m.rotation.y = -heading; this.root.add(m); this.made.add(m); return m;
  }

  /** Spikes over `2 · half` metres. */
  strip({ x, y, z, half }, heading) {
    const list = [box(half * 2, 0.03, 0.4, 0, 0.02, 0, 0x1a1b1d)];
    for (let i = 0; i < half * 6; i++) for (const k of [-0.1, 0.1]) { const c = new ConeGeometry(0.022, 0.09, 4); c.translate(-half + 0.1 + i / 3, 0.075, k); list.push(paint(c, 0xc9ccd0)); }
    list.push(box(0.1, 0.034, 0.42, -half + 0.05, 0.022, 0, CORAL), box(0.1, 0.034, 0.42, half - 0.05, 0.022, 0, CORAL));
    return this._put(join(list), this.solid, x, y, z, heading);
  }

  /** Cones that lead to the gap. */
  cones(block, physics) {
    const list = []; const { heading, width, gapSide, gap } = block; const c = Math.cos(heading); const s = Math.sin(heading);
    for (let i = 0; i < 5; i++) {
      const k = -gapSide * (width / 2 + 0.3) + gapSide * ((width - gap) * (0.35 + i * 0.16)); const a = -26 + i * 4.4;
      const wx = c * k + s * a; const wz = s * k - c * a; const y = physics.groundAt(block.x + wx, block.z + wz) - block.y;
      const cone = new ConeGeometry(0.15, 0.62, 8); cone.translate(k, y + 0.33, -a); list.push(paint(cone, 0xe0591f));
      const band = new CylinderGeometry(0.088, 0.11, 0.1, 8, 1, true); band.translate(k, y + 0.34, -a); list.push(paint(band, 0xf2f0e8));
      list.push(box(0.4, 0.04, 0.4, k, y + 0.02, -a, 0x2a2b2d));
    }
    return this._put(join(list), this.solid, block.x, block.y, block.z, heading);
  }

  drop(mesh) { this.root.remove(mesh); mesh.geometry.dispose(); this.made.delete(mesh); }

  /** @returns {{ object3D: Group, pose(heli, dt): void, dispose(): void }} */
  helicopter() {
    const g = new Group(); const body = new Group(); g.add(body);
    const cabin = new SphereGeometry(1.25, 14, 10); cabin.scale(0.92, 0.95, 1.75); cabin.translate(0, 0, -0.7);
    const glass = new SphereGeometry(1.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62); glass.rotateX(-0.95); glass.scale(0.9, 0.93, 1.5); glass.translate(0, 0.12, -1.35);
    const boom = new CylinderGeometry(0.42, 0.14, 5.2, 8); boom.rotateX(Math.PI / 2); boom.translate(0, 0.28, 3.6);
    const mast = new CylinderGeometry(0.14, 0.2, 0.7, 6); mast.translate(0, 1.45, 0);
    const legs = [-1, 1].flatMap((k) => [box(0.09, 0.09, 3.7, k * 1.05, -1.75, -0.4, 0x24282c), box(0.07, 0.75, 0.07, k * 0.95, -1.35, -1.4, 0x24282c, 0), box(0.07, 0.75, 0.07, k * 0.95, -1.35, 0.6, 0x24282c, 0)]);
    const hull = join([paint(cabin, 0xeef0ee), paint(glass, 0x1d2a33), paint(boom, 0xeef0ee), paint(mast, 0x2a2d30), box(1.0, 0.75, 1.5, 0, 1.0, 0.5, NAVY), box(2.34, 0.26, 2.2, 0, -0.1, 0.1, NAVY), box(2.36, 0.06, 2.2, 0, -0.27, 0.1, CORAL), box(0.1, 1.5, 0.75, 0, 0.75, 6.1, NAVY), box(1.7, 0.07, 0.5, 0, 0.35, 5.3, 0xeef0ee), box(0.36, 0.3, 0.36, 0.0, -1.2, -1.9, 0x24282c), ...legs]);
    const main = join([box(10.4, 0.05, 0.3, 0, 0, 0, 0x202326), box(0.3, 0.05, 10.4, 0, 0, 0, 0x202326)]);
    const tail = join([box(0.04, 1.7, 0.16, 0, 0, 0, 0x202326), box(0.04, 0.16, 1.7, 0, 0, 0, 0x202326)]);
    const beamG = new ConeGeometry(1, 1, 24, 1, true); beamG.translate(0, -0.5, 0);
    fadeDown(beamG);                                       // from the lamp down to nothing: whoever is in it is not blinded
    const beamM = new MeshBasicMaterial({ color: 0xdfeaff, transparent: true, opacity: 0.02, blending: AdditiveBlending, depthWrite: false, vertexColors: true, fog: false });
    const poolG = new PlaneGeometry(2, 2); poolG.rotateX(-Math.PI / 2);
    const poolT = new CanvasTexture(disc()); const poolM = new MeshBasicMaterial({ color: 0xdfeaff, map: poolT, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, fog: false });
    const a = new Mesh(hull, this.solid); const r = new Mesh(main, this.solid); r.position.y = 1.85; const t = new Mesh(tail, this.solid); t.position.set(0.16, 0.95, 6.3);
    const l = new Mesh(ballAt(0.14, -1.0, -0.2, 0.4), this.left); const q = new Mesh(ballAt(0.14, 1.0, -0.2, 0.4), this.right);
    body.add(a, r, t, l, q);
    const beam = new Mesh(beamG, beamM); beam.renderOrder = 40; const pool = new Mesh(poolG, poolM); pool.renderOrder = 39; g.add(beam, pool);
    const { ctx } = this; const lamp = ctx.gfx.lights?.request?.({ kind: 'spot', priority: 3 }); const down = { x: 0, y: -1, z: 0 };
    let turn = 0;
    return {
      object3D: g,
      pose(h, dt) {
        body.position.set(h.x, h.y, h.z); body.rotation.set(0, 0, 0); body.rotation.order = 'YXZ'; body.rotation.y = -h.heading;
        const f = h.vx * Math.sin(h.heading) - h.vz * Math.cos(h.heading); body.rotation.x = -clamp(f * 0.011, -0.2, 0.3);
        turn += dt * 26; r.rotation.y = turn; t.rotation.x = turn * 1.7;
        const dx = h.light.x - h.x; const dy = h.light.y - (h.y - 1.3); const dz = h.light.z - h.z; const len = Math.hypot(dx, dy, dz) || 1; const night = ctx.env?.night ?? 0;
        beam.visible = pool.visible = night > 0.05 && !h.leaving;
        beam.position.set(h.x, h.y - 1.3, h.z); down.x = dx / len; down.y = dy / len; down.z = dz / len;
        beam.quaternion.setFromUnitVectors(DOWN, TO.set(down.x, down.y, down.z)); beam.scale.set(8, len, 8); beamM.opacity = 0.035 * night;
        pool.position.set(h.light.x, h.light.y + 0.25, h.light.z); pool.scale.set(9, 1, 9); poolM.opacity = (lamp && ctx.config.quality !== 'low' ? 0.02 : 0.12) * night;
        lamp?.set({ position: beam.position, direction: down, color: LIGHT, intensity: h.leaving ? 0 : POLICE.searchlight * night, distance: 140, angle: 0.17 });
      },
      dispose() { for (const o of [hull, main, tail, beamG, beamM, poolG, poolT, poolM, l.geometry, q.geometry]) o.dispose(); lamp?.release(); },
    };
  }

  dispose() {
    for (const m of [...this.made]) this.drop(m);
    for (const p of [...this.parts.values(), ...this.keepers]) p.g.removeFromParent();
    for (const g of this.beacons.values()) g.removeFromParent(); this.beacons.clear(); for (const g of this.bulb ?? []) g.dispose();
    this.parts.clear(); this.keepers.clear();
    for (const s of this.sets.values()) for (const g of Object.values(s)) g?.dispose();
    for (const m of this.shared) m.dispose();
    this.ctx.gfx.untrack?.('police.lettering');
  }
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const LIGHT = new Color(0xe4edff); const TO = new Mesh().position; const DOWN = TO.clone().set(0, -1, 0);
function ball(r, x, y, z, flat = false) { const g = new SphereGeometry(r, 8, 6); if (flat) g.scale(1, 0.8, 1); g.translate(x, y, z); return paint(g, 0xffffff); }
const ballAt = ball;
/** Vertex colours: white at the tip of a cone, black at its foot. */
function fadeDown(g) { const p = g.attributes.position; const a = new Float32Array(3 * p.count); for (let i = 0; i < p.count; i++) a.fill(1 + p.getY(i), 3 * i, 3 * i + 3); g.setAttribute('color', new BufferAttribute(a, 3)); }
/** A board with the word on one side of the vehicle. */
function plate(w, h, side, x, y, z) { const g = new PlaneGeometry(w, h); g.rotateY((side * Math.PI) / 2); g.translate(x, y, z); return g; }

function lettering() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#11244f'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 104px "Arial Narrow", "Roboto Condensed", Arial, sans-serif';
  g.fillText('POLÍCIA', 256, 70, 470);
  return c;
}
function disc() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.72, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return c;
}

/** What a mission puts into the world to be seen: the ring at a goal, an arrow over a thing or a person, crates, a folder, the view of a guard. Four small meshes at most in the usual case. */
import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, Shape, ShapeGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { thingGeometry } from './things.js';

const TERRACOTTA = 0xD9693C; const CREAM = 0xF3EBD2;

/** An open wall that fades upwards: alpha in the colours of the corners. */
function curtain(segments = 40) {
  const g = new CylinderGeometry(1, 1, 1, segments, 1, true); g.translate(0, 0.5, 0);
  const p = g.attributes.position; const c = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) c.set([1, 1, 1, p.getY(i) > 0.5 ? 0 : 0.62], 4 * i);
  g.setAttribute('color', new BufferAttribute(c, 4));
  return g;
}

/** A fish box: slats, open, with ice and three backs of fish. Origin at the middle of its foot; 0.6 × 0.24 × 0.4 m. */
function crateGeometry() {
  const parts = []; const box = (w, h, d, x, y, z, hex) => {
    const g = new BoxGeometry(w, h, d); g.translate(x, y, z); const n = g.attributes.position.count; const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((v) => v ** 2.2), 3 * i);
    g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); parts.push(g);
  };
  const wood = 0xC79A5E; const dark = 0x9E7440;
  box(0.6, 0.03, 0.4, 0, 0.015, 0, dark);
  for (const y of [0.075, 0.165]) { for (const s of [-1, 1]) { box(0.6, 0.07, 0.018, 0, y, s * 0.191, wood); box(0.018, 0.07, 0.364, s * 0.291, y, 0, wood); } }
  for (const x of [-0.27, 0.27]) for (const z of [-0.17, 0.17]) box(0.03, 0.2, 0.03, x, 0.11, z, dark);
  box(0.55, 0.05, 0.35, 0, 0.15, 0, 0xE4EEF0);
  for (const [x, z, a] of [[-0.14, -0.05, 0x7F96A6], [0.02, 0.06, 0x5E7888], [0.17, -0.04, 0x8CA3AE]]) { box(0.09, 0.03, 0.26, x, 0.185, z, a); box(0.04, 0.02, 0.07, x, 0.185, z + 0.155, a); }
  const g = mergeGeometries(parts); for (const q of parts) q.dispose(); return g;
}

export class Marks {
  constructor(ctx) {
    this.ctx = ctx; this.root = new Group(); this.root.name = 'missions'; ctx.scene.add(this.root); this.t = 0;
    this.glow = new MeshBasicMaterial({ color: TERRACOTTA, transparent: true, vertexColors: true, depthWrite: false, side: DoubleSide }); this.flat = new MeshBasicMaterial({ color: TERRACOTTA, transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide });
    this.solid = new MeshBasicMaterial({ color: TERRACOTTA }); this.wood = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ vertexColors: true, roughness: 0.8 })); this.paper = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: CREAM, roughness: 0.9 }));
    this.view = new MeshBasicMaterial({ color: 0xF0C060, transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide });
    this.crate = crateGeometry(); this.folder = new BoxGeometry(0.24, 0.03, 0.32); this.folder.translate(0, 0.015, 0);
    this.ring = new Group(); const wall = new Mesh(curtain(), this.glow); wall.name = 'missions.ring'; const rim = new Mesh(new RingGeometry(0.93, 1, 48), this.flat); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.06; rim.name = 'missions.rim';
    wall.renderOrder = rim.renderOrder = 28; this.wall = wall; this.rim = rim; this.ring.add(wall, rim);
    const cone = new ConeGeometry(0.26, 0.5, 4); cone.rotateX(Math.PI); this.arrow = new Mesh(cone, this.solid); this.arrow.name = 'missions.arrow';
    this.root.add(this.ring, this.arrow); this.ring.visible = this.arrow.visible = false;
  }

  /** @param {{ x: number, z: number, y?: number, r?: number, over?: boolean }|null} goal `over`: a thing or a person, an arrow above it @param {number} top m above its foot */
  show(goal, top = 2.3) { this.goal = goal; this.top = top; }

  update(dt) {
    this.t += dt; const g = this.goal; const { camera, world, systems } = this.ctx;
    this.ring.visible = Boolean(g) && !g.over; this.arrow.visible = Boolean(g?.over);
    if (!g) return;
    let y = Number.isFinite(g.y) ? g.y : null;
    if (y === null || !g.over) { const at = Number.isFinite(g.y) ? g.y + 1.5 : world.heightAt(g.x, g.z) + 2; y = systems.vehicles?.solidAt(g.x, g.z) ? systems.physics.groundAt(g.x, g.z, at) : at - 1.8; }
    if (g.over) { this.arrow.position.set(g.x, y + this.top + 0.3 + Math.sin(this.t * 3) * 0.09, g.z); this.arrow.rotation.y = this.t * 1.4; return; }
    // Farther away it is higher, so that it can be found over a rise or a row of cars.
    const d = Math.hypot(camera.position.x - g.x, camera.position.z - g.z); const r = Math.max(g.r * (g.r > 6 ? 0.55 : 0.8), 0.9);
    this.ring.position.set(g.x, y, g.z); const pulse = 1 + Math.sin(this.t * 2.4) * 0.025; this.rim.scale.set(r * pulse, r * pulse, 1); this.wall.scale.set(r * pulse, Math.min(Math.max(1.1, d * 0.035), 9), r * pulse);
  }

  /** Things on a heap: `{ at, set(n), remove() }`. */
  pile(at, count, item = 'crate') {
    const { world, systems } = this.ctx; const group = new Group(); group.name = 'missions.pile'; this.root.add(group); const list = []; const crate = item === 'crate';
    const y = systems.vehicles?.solidAt(at.x, at.z) ? systems.physics.groundAt(at.x, at.z, (at.y ?? world.heightAt(at.x, at.z)) + 1.5) : world.heightAt(at.x, at.z);
    group.position.set(at.x, y, at.z); group.rotation.y = -(at.heading ?? 0); at = { ...at, y };
    const set = (n) => {
      while (list.length < n) { const i = list.length; const m = new Mesh(crate ? this.crate : this.folder, crate ? this.wood : this.paper); m.castShadow = true; m.position.set(crate ? (i % 2) * 0.66 - 0.33 : 0, crate ? Math.floor(i / 2) * 0.24 : 0.02, 0); m.rotation.y = i * 0.13 - 0.1; group.add(m); list.push(m); }
      list.forEach((m, i) => { m.visible = i < n; });
    };
    set(count);
    return { at, set, remove: () => group.removeFromParent() };
  }

  /** Something that lies there: `chairs coat hat letter tender tin`. One mesh, one call. @returns {{ remove(): void }} */
  thing(name, at) {
    const { world, systems } = this.ctx; const g = thingGeometry(name); const m = new Mesh(g, this.wood); m.name = 'missions.' + name; m.castShadow = true; const from = (at.y ?? world.heightAt(at.x, at.z)) + 1.5;
    m.position.set(at.x, systems.vehicles?.solidAt(at.x, at.z) ? systems.physics.groundAt(at.x, at.z, from) : from - 1.5, at.z); m.rotation.y = -(at.heading ?? 0); this.root.add(m);
    return { remove: () => { m.removeFromParent(); g.dispose(); } };
  }

  /** The head lamps of a vehicle flash at him: two bright discs before it while they burn. */
  flash(vehicle) {
    if (!vehicle) { this.beams?.removeFromParent(); return; }
    if (!this.beams) { const g = mergeGeometries([-0.6, 0.6].map((x) => { const d = new RingGeometry(0, 0.22, 16); d.rotateY(Math.PI); d.translate(x, 0, 0); return d; })); this.beams = new Mesh(g, new MeshBasicMaterial({ color: 0xFFF6D8, transparent: true, opacity: 0.95, depthWrite: false, side: DoubleSide })); this.beams.name = 'missions.flash'; }
    const { length, wheelbase, overhangF } = vehicle.spec.dims; void length; this.beams.position.set(0, 0.62, -(wheelbase / 2 + overhangF) - 0.04); vehicle.object3D.add(this.beams);
  }

  /** One of them in his arms. @returns {() => void} */
  carried(character) { const m = new Mesh(this.crate, this.wood); m.castShadow = true; m.position.set(0, -0.12, -0.44); character.attach(m, 'chest'); return () => m.removeFromParent(); }

  /** What a guard sees, on the ground before him. */
  cone(range, angle) {
    const s = new Shape(); s.moveTo(0, 0); for (let i = 0; i <= 16; i++) { const a = -angle + (i * angle) / 8; s.lineTo(Math.sin(a) * range, Math.cos(a) * range); } s.closePath();
    const g = new ShapeGeometry(s); g.rotateX(-Math.PI / 2); const m = new Mesh(g, this.view); m.renderOrder = 27; m.name = 'missions.view'; this.root.add(m);
    return { set: (x, y, z, h) => { m.position.set(x, y + 0.08, z); m.rotation.y = -h; }, remove: () => { m.removeFromParent(); g.dispose(); } };
  }

  /** Every place of a mission as a ring, for authors. */
  volumes(list) {
    this.vols?.removeFromParent(); this.vols = null; if (!list) return; this.vols = new Group(); this.root.add(this.vols);
    for (const q of list) { const m = new Mesh(this.wall.geometry, this.glow); m.position.set(q.x, q.y ?? this.ctx.world.heightAt(q.x, q.z), q.z); m.scale.set(q.r, 3, q.r); this.vols.add(m); }
  }

  dispose() { this.root.removeFromParent(); if (this.beams) { this.beams.removeFromParent(); this.beams.geometry.dispose(); this.beams.material.dispose(); } for (const m of [this.glow, this.flat, this.solid, this.wood, this.paper, this.view]) m.dispose(); for (const g of [this.crate, this.folder, this.wall.geometry, this.rim.geometry, this.arrow.geometry]) g.dispose(); }
}

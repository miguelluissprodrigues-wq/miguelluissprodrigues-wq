/** What the happenings and favours put into the world beside people and vehicles: small models built in code, one mesh and one draw call each; smoke, and fireworks over the bay. Made when first asked for. */
import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, Mesh, Points, PointsMaterial, CanvasTexture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const linear = (v) => (v / 255) ** 2.2;
class Kit {
  constructor() { this.parts = []; }
  put(g, hex) { const n = g.attributes.position.count; const c = new Float32Array(n * 3); const rgb = [linear((hex >> 16) & 255), linear((hex >> 8) & 255), linear(hex & 255)]; for (let i = 0; i < n; i++) c.set(rgb, 3 * i); g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); this.parts.push(g); return this; }
  box(w, h, d, x, y, z, hex, turn = null) { const g = new BoxGeometry(w, h, d); if (turn) g.rotateX(turn[0] ?? 0).rotateY(turn[1] ?? 0).rotateZ(turn[2] ?? 0); return this.put(g.translate(x, y, z), hex); }
  tube(r0, r1, h, x, y, z, hex, turn = null, n = 10) { const g = new CylinderGeometry(r1, r0, h, n); if (turn) g.rotateX(turn[0] ?? 0).rotateY(turn[1] ?? 0).rotateZ(turn[2] ?? 0); return this.put(g.translate(x, y, z), hex); }
  cone(r, h, x, y, z, hex, n = 10) { return this.put(new ConeGeometry(r, h, n).translate(x, y, z), hex); }
  /** A hull or an awning: quads between lines of points. */
  skin(rows, hex) { const p = []; for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k + 1 < rows[i].length; k++) { const [a, b, c, d] = [rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]]; p.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c); } const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.computeVertexNormals(); g.setAttribute('uv', new BufferAttribute(new Float32Array((p.length / 3) * 2), 2)); const n = p.length / 3; g.setIndex(Array.from({ length: n }, (_, i) => i)); return this.put(g, hex); }
  done() { const g = mergeGeometries(this.parts); for (const q of this.parts) q.dispose(); return g; }
}
const WOOD = 0xC79A5E; const DARK = 0x6E4E2C;

/** Origin at the middle of the foot, front to −Z, metres. */
const MODELS = {
  crate(k) { k.box(0.56, 0.03, 0.38, 0, 0.015, 0, DARK); for (const y of [0.075, 0.165]) for (const s of [-1, 1]) k.box(0.56, 0.07, 0.02, 0, y, s * 0.18, WOOD).box(0.02, 0.07, 0.34, s * 0.27, y, 0, WOOD); },
  fish(k) { MODELS.crate(k); k.box(0.51, 0.05, 0.33, 0, 0.14, 0, 0xE4EEF0); for (const [x, z, a] of [[-0.14, -0.04, 0x7F96A6], [0.02, 0.05, 0x5E7888], [0.17, -0.03, 0x8CA3AE]]) k.box(0.09, 0.03, 0.26, x, 0.175, z, a).box(0.05, 0.015, 0.07, x, 0.175, z + 0.15, a); },
  fruit(k) { MODELS.crate(k); const c = [0xE08A2C, 0xD96A3A, 0xE6B04A]; for (let i = 0; i < 15; i++) k.tube(0.03, 0.045, 0.07, -0.2 + (i % 5) * 0.1, 0.18, -0.11 + Math.floor(i / 5) * 0.11, c[i % 3], null, 6); },
  parcel(k) { k.box(0.34, 0.2, 0.24, 0, 0.1, 0, 0xB88B55).box(0.345, 0.205, 0.03, 0, 0.1, 0, 0xE9DFC4).box(0.03, 0.205, 0.245, 0, 0.1, 0, 0xE9DFC4); },
  box(k) { k.box(0.36, 0.13, 0.26, 0, 0.065, 0, 0xF3EBD2).box(0.37, 0.03, 0.27, 0, 0.135, 0, 0xC4683F); },
  bag(k) { k.box(0.32, 0.24, 0.13, 0, 0.12, 0, 0x8E2F2A).box(0.33, 0.1, 0.14, 0, 0.2, 0, 0x6E211E).tube(0.012, 0.012, 0.2, -0.1, 0.33, 0, 0x3A2420).tube(0.012, 0.012, 0.2, 0.1, 0.33, 0, 0x3A2420).box(0.22, 0.02, 0.02, 0, 0.43, 0, 0x3A2420); },
  sack(k) { k.box(0.42, 0.26, 0.3, 0, 0.13, 0, 0x2A2D30).box(0.3, 0.1, 0.2, 0.02, 0.3, 0, 0x1E2022, [0, 0.3, 0.1]).box(0.1, 0.02, 0.06, 0.05, 0.36, 0.02, 0x86A67A); },
  basket(k) { k.tube(0.15, 0.2, 0.2, 0, 0.1, 0, 0xB98A4A, null, 12).tube(0.2, 0.2, 0.02, 0, 0.2, 0, 0x8E6430, null, 12).box(0.02, 0.2, 0.02, -0.18, 0.3, 0, 0x8E6430).box(0.02, 0.2, 0.02, 0.18, 0.3, 0, 0x8E6430).box(0.38, 0.02, 0.03, 0, 0.4, 0, 0x8E6430).box(0.26, 0.03, 0.2, 0, 0.21, 0, 0xE9E4D4, [0, 0.4, 0]); },
  keys(k) { k.box(0.16, 0.035, 0.08, 0, 0.02, 0, 0xD9C15A).box(0.1, 0.03, 0.03, 0.12, 0.02, 0.03, 0xC8C8C8, [0, 0.6, 0]).box(0.1, 0.03, 0.03, 0.12, 0.02, -0.03, 0xB8B8B8, [0, -0.4, 0]); },
  umbrella(k) { k.tube(0.015, 0.015, 0.9, 0, 0.06, 0, 0x5A3A22, [Math.PI / 2]).tube(0.07, 0.02, 0.62, 0, 0.07, -0.1, 0xE3C64A, [Math.PI / 2]); },
  flowers(k) { k.tube(0.03, 0.1, 0.3, 0, 0.15, 0, 0xEFE6D0, null, 8); const c = [0xC2342C, 0xE0533F, 0xF0EDE4, 0xD94A6A]; for (let i = 0; i < 9; i++) { const a = i * 2.4; const r = 0.03 * Math.sqrt(i); k.tube(0.02, 0.035, 0.05, Math.sin(a) * r, 0.33 + 0.01 * (i % 3), Math.cos(a) * r, c[i % 4], null, 6); } },
  cone(k) { k.box(0.4, 0.04, 0.4, 0, 0.02, 0, 0x2A2A2A).cone(0.15, 0.62, 0, 0.35, 0, 0xE0622A).tube(0.1, 0.076, 0.1, 0, 0.33, 0, 0xF2F2EC); },
  camera(k) { for (let i = 0; i < 3; i++) { const a = (i * 2 * Math.PI) / 3; k.tube(0.02, 0.02, 1.36, Math.sin(a) * 0.26, 0.64, Math.cos(a) * 0.26, 0x2A2B2D, [-Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4], 6); } k.box(0.2, 0.24, 0.46, 0, 1.45, 0, 0x24262A).tube(0.08, 0.1, 0.24, 0, 1.46, -0.33, 0x15161A, [Math.PI / 2]).tube(0.12, 0.12, 0.06, 0, 1.68, -0.08, 0x303236, [0, 0, Math.PI / 2]).tube(0.12, 0.12, 0.06, 0, 1.68, 0.17, 0x303236, [0, 0, Math.PI / 2]).box(0.3, 0.02, 0.2, 0, 1.6, -0.38, 0x15161A); },
  guitar(k) { k.tube(0.17, 0.17, 0.09, -0.08, 0, 0, 0xB5702E, [Math.PI / 2], 14).tube(0.13, 0.13, 0.09, 0.14, 0.05, 0, 0xB5702E, [Math.PI / 2], 14).tube(0.05, 0.05, 0.092, 0.09, 0.035, 0, 0x20140C, [Math.PI / 2], 12).box(0.5, 0.05, 0.03, 0.46, 0.135, -0.03, 0x3A2416, [0, 0, 0.24]).box(0.13, 0.08, 0.03, 0.76, 0.21, -0.03, 0x20140C, [0, 0, 0.24]); },
  hat(k) { k.tube(0.2, 0.2, 0.015, 0, 0.01, 0, 0xC9B27A, null, 14).tube(0.12, 0.14, 0.1, 0, 0.06, 0, 0xC9B27A, null, 14).tube(0.05, 0.05, 0.012, 0.02, 0.115, 0.02, 0xD9C15A, null, 8).tube(0.04, 0.04, 0.012, -0.04, 0.115, -0.02, 0xC8C8C8, null, 8); },
  stall(k) {
    k.box(2.3, 0.06, 1, 0, 0.86, 0, WOOD).box(2.3, 0.5, 0.03, 0, 0.6, -0.49, 0x4F6048); for (const x of [-1.1, 1.1]) for (const z of [-0.46, 0.46]) k.box(0.06, z < 0 ? 2.3 : 2.05, 0.06, x, z < 0 ? 1.15 : 1.02, z, DARK);
    const y = (z) => 2.3 - (z + 0.55) * 0.2; for (let i = 0; i < 8; i++) { const a = -1.28 + i * 0.32; k.skin([[[a, y(-0.6), -0.6], [a + 0.32, y(-0.6), -0.6]], [[a, y(0.8), 0.8], [a + 0.32, y(0.8), 0.8]], [[a, y(0.8) - 0.2, 0.82], [a + 0.32, y(0.8) - 0.2, 0.82]]], i % 2 ? 0xF3EBD2 : 0xC4683F); }
    const c = [0xE08A2C, 0xB5342A, 0x6E9A3E, 0xE6C34A, 0x7A3E6A]; for (let b = 0; b < 5; b++) { const x = -0.9 + b * 0.45; k.box(0.4, 0.09, 0.8, x, 0.93, 0, 0x9E7440, [0.1, 0, 0]); for (let i = 0; i < 12; i++) k.tube(0.04, 0.055, 0.08, x - 0.12 + (i % 3) * 0.12, 1.02 - (Math.floor(i / 3) - 1.5) * 0.018, -0.27 + Math.floor(i / 3) * 0.18, c[b], null, 6); }
  },
  /** An open wooden boat on a trailer: the hitch at (0, 0.45, −3.2), the axle at z = 0.6. */
  boat(k) {
    const wide = [[-2.55, 0, 1.28], [-2.1, 0.42, 1.2], [-1.2, 0.78, 1.1], [0, 0.93, 1.05], [1.4, 0.88, 1.05], [2.2, 0.72, 1.1]];
    const line = (f, h) => wide.map(([z, w, y]) => [w * f, h === null ? y : 0.58 + (y - 0.58) * h, z]); const side = (s) => { k.skin([line(s, null), line(s * 0.9, 0.62)], s < 0 ? 0x1F4E8C : 0x1F4E8C); k.skin([line(s * 0.9, 0.62), line(s * 0.55, 0.16), line(0, 0)], 0xF2EEE2); k.skin([line(s, null), line(s * 0.93, null)], 0xD9A441); }; side(-1); side(1);
    k.skin([[[-0.72, 1.1, 2.2], [0.72, 1.1, 2.2]], [[-0.4, 0.66, 2.2], [0.4, 0.66, 2.2]]], 0xF2EEE2); for (const z of [-0.9, 0.3, 1.4]) k.box(1.5 - Math.abs(z) * 0.12, 0.04, 0.26, 0, 0.95, z, WOOD); k.box(1.1, 0.02, 3.2, 0, 0.7, 0.5, 0x9E7440);
    k.box(0.3, 0.5, 0.2, 0, 1.12, 2.32, 0x2A2D30).box(0.1, 0.6, 0.12, 0, 0.7, 2.36, 0x3A3D40);
    for (const s of [-1, 1]) k.box(0.07, 0.07, 3.6, s * 0.45, 0.42, 0.7, 0x8A8F92).box(0.07, 0.07, 1.9, s * 0.22, 0.42, -1.95, 0x8A8F92, [0, s * 0.25, 0]).tube(0.27, 0.27, 0.17, s * 0.98, 0.27, 0.6, 0x1C1D1E, [0, 0, Math.PI / 2], 14).tube(0.14, 0.14, 0.18, s * 0.98, 0.27, 0.6, 0xB8BCBE, [0, 0, Math.PI / 2], 10);
    k.box(1.9, 0.07, 0.07, 0, 0.3, 0.6, 0x8A8F92).box(0.12, 0.1, 0.5, 0, 0.42, -3.05, 0x8A8F92).tube(0.05, 0.05, 0.42, 0.12, 0.22, -2.7, 0x55595C);
  },
  mortar(k) { for (let i = 0; i < 6; i++) k.tube(0.06, 0.06, 0.55, -0.35 + (i % 3) * 0.35, 0.3, i < 3 ? -0.16 : 0.16, 0x3A3D40, null, 8); k.box(1, 0.08, 0.6, 0, 0.06, 0, DARK).box(1, 0.06, 0.05, 0, 0.42, -0.24, DARK).box(1, 0.06, 0.05, 0, 0.42, 0.24, DARK); },
  /** On the bonnet of the wedding car, in the vehicle's frame of a saloon. */
  ribbon(k) { for (const s of [-1, 1]) k.box(0.07, 0.02, 1.2, s * 0.3, 0.03, 0, 0xF7F1E4, [-0.13, s * -0.42, 0]).box(0.2, 0.13, 0.1, s * 0.13, 0.03, -0.55, 0xF3B9C4, [0, 0, s * 0.35]).box(0.08, 0.02, 0.3, s * 0.08, 0.0, -0.74, 0xF3B9C4, [-0.2, s * 0.3, 0]); k.box(0.1, 0.1, 0.11, 0, 0.02, -0.55, 0xF7F1E4); },
};
/** Things of favours and what they look like. */
export const LOOKS = { flowers: 'flowers', basket: 'basket', parcel: 'parcel', bag: 'bag', box: 'box', keys: 'keys', recorder: 'keys', crate: 'fruit', umbrella: 'umbrella' };
/** Half sizes and height of what one cannot walk or drive through: `[x, z, height]`. */
const SOLID = { stall: [1.15, 0.5, 1], boat: [1.05, 2.3, 1.1] };

const SHELL = 50; const FADE = 2.6; const COLOURS = [[1, 0.45, 0.2], [0.35, 0.75, 1], [1, 0.85, 0.4], [0.5, 1, 0.55], [1, 0.35, 0.6], [0.95, 0.95, 1]];

export class Things {
  constructor(ctx) { this.ctx = ctx; this.root = new Group(); this.root.name = 'activities'; this.geo = new Map(); this.list = new Set(); this.smoke = null; this.sky = null; this.t = 0; this.shown = false; }
  get material() { return (this._material ??= this.ctx.gfx.registerMaterial(this.ctx.gfx.litMaterial({ vertexColors: true, roughness: 0.75 }))); }
  geometry(kind) { let g = this.geo.get(kind); if (!g) { if (!MODELS[kind]) throw new RangeError('no thing: ' + kind); const k = new Kit(); MODELS[kind](k); g = k.done(); this.geo.set(kind, g); } return g; }
  mesh(kind) { const m = new Mesh(this.geometry(kind), this.material); m.castShadow = true; m.receiveShadow = true; m.name = 'activities.' + kind; return m; }

  /** Puts a thing on the ground. @returns {{ kind, x, y, z, heading, mesh, move(x, y, z, heading), soft(), remove(), alive }} `soft`: not solid any more */
  put(kind, { x, y, z, heading = 0 }) {
    if (!this.shown) { this.shown = true; this.ctx.scene.add(this.root); }
    const { systems } = this.ctx; const mesh = this.mesh(kind); const thing = { kind, x, y, z, heading, mesh, body: null, alive: true }; this.root.add(mesh); this.list.add(thing);
    thing.move = (px, py, pz, h) => { thing.x = px; thing.y = py; thing.z = pz; thing.heading = h; mesh.position.set(px, py, pz); mesh.rotation.y = -h; }; thing.move(x, y, z, heading);
    const s = SOLID[kind]; const { physics } = systems; if (s && physics?.createBody) thing.body = physics.createBody({ kind: 'prop', type: 'fixed', x, y: y + s[2] / 2, z, heading, colliders: physics.RAPIER.ColliderDesc.cuboid(s[0], s[2] / 2, s[1]), entity: thing });
    thing.soft = () => { if (thing.body) { physics.removeBody(thing.body); thing.body = null; } };
    thing.remove = () => { if (!thing.alive) return; thing.alive = false; thing.soft(); mesh.removeFromParent(); this.list.delete(thing); };
    return thing;
  }
  /** On a bone of somebody. @returns {() => void} takes it off */
  hang(character, kind, bone, [x, y, z], turn = null) { if (!character?.attach) return () => {}; const m = this.mesh(kind); m.position.set(x, y, z); if (turn) m.rotation.set(...turn); character.attach(m, bone); return () => m.removeFromParent(); }

  dot() { if (this._dot) return this._dot; const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext?.('2d'); if (!g) return null; const r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.3, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return (this._dot = new CanvasTexture(c)); }
  points(n, size, blend) {
    const g = new BufferGeometry(); for (const [k, w] of [['position', 3], ['color', 4]]) { const a = new BufferAttribute(new Float32Array(n * w), w); a.setUsage(DynamicDrawUsage); g.setAttribute(k, a); }
    const m = new Points(g, new PointsMaterial({ size, map: this.dot(), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true, fog: false, ...(blend ? { blending: AdditiveBlending } : {}) })); m.frustumCulled = false; m.name = 'activities.points'; if (!this.shown) { this.shown = true; this.ctx.scene.add(this.root); } this.root.add(m); return m;
  }

  /** Smoke from under a bonnet. `at()` → `{ x, y, z }` or null: none now. @returns {() => void} */
  fume(at) {
    const N = 26; const p = this.points(N, 1.1, false); const s = { at, p, age: Float32Array.from({ length: N }, (_, i) => -i * 0.11) }; this.smoke = s;
    return () => { if (s.gone) return; s.gone = true; p.removeFromParent(); p.geometry.dispose(); p.material.dispose(); if (this.smoke === s) this.smoke = null; };
  }
  fumeTick(dt) {
    const { at, p, age } = this.smoke; const o = at(); const xyz = p.geometry.attributes.position.array; const c = p.geometry.attributes.color.array; const wind = Math.sin(this.t * 0.7) * 0.2;
    for (let i = 0; i < age.length; i++) {
      const before = age[i]; age[i] += dt; if (age[i] > 2.8 || (before <= 0 && age[i] > 0)) { age[i] = age[i] > 2.8 ? age[i] - 2.8 : age[i]; const u = ((i * 7919) % 97) / 97; xyz[3 * i] = o ? o.x + (u - 0.5) * 0.7 : 0; xyz[3 * i + 1] = o ? o.y : -500; xyz[3 * i + 2] = o ? o.z + (((i * 31) % 13) / 13 - 0.5) * 0.5 : 0; }
      if (age[i] <= 0) { c[4 * i + 3] = 0; continue; } xyz[3 * i] += (0.35 + wind) * dt; xyz[3 * i + 1] += (1 - age[i] * 0.12) * dt; xyz[3 * i + 2] += 0.15 * dt; const l = 0.55 + (i % 4) * 0.07; c[4 * i] = c[4 * i + 1] = c[4 * i + 2] = l; c[4 * i + 3] = Math.min(age[i] * 2, 1) * (1 - age[i] / 2.8) * 0.5;
    }
    p.geometry.attributes.position.needsUpdate = true; p.geometry.attributes.color.needsUpdate = true;
  }

  /** Fireworks: `launch(x, y, z, big)`. One mesh of points, `most` in all. */
  fire(most) {
    if (this.sky) return this.sky; const n = Math.max(2, Math.floor(most / SHELL)); const p = this.points(n * SHELL, 5.5, true); const v = new Float32Array(n * SHELL * 3); const shells = Array.from({ length: n }, () => null); const { audio } = this.ctx.systems; let k = 0; p.renderOrder = 5;
    const sound = (name, s, o) => { const c = this.ctx.camera?.position; const d = c ? Math.hypot(s.x - c.x, s.y1 - c.y, s.z - c.z) : 0; audio?.play?.(name, { x: s.x, y: s.y1, z: s.z, delay: d / 340, ...o }); };
    this.sky = {
      launch: (x, y, z, big = false) => { const i = shells.indexOf(null); if (i < 0) return; k++; const u = (q) => { const f = Math.sin((k * 12.9898 + q * 78.233)) * 43758.5453; return f - Math.floor(f); }; shells[i] = { x, z, y0: y, y1: y + 58 + u(1) * 34 + (big ? 18 : 0), t: 0, rise: 1.3 + u(2) * 0.5, colour: COLOURS[Math.floor(u(3) * COLOURS.length)], second: COLOURS[Math.floor(u(4) * COLOURS.length)], burst: false, v: (big ? 62 : 40) + u(5) * 16, ring: u(6) < 0.25 }; sound('puff', { ...shells[i], y1: y }, { gain: 1.4, pitch: 0.6 }); },
      get alive() { return shells.some(Boolean); },
      tick: (dt) => {
        const xyz = p.geometry.attributes.position.array; const c = p.geometry.attributes.color.array;
        for (let i = 0; i < n; i++) {
          const s = shells[i]; const at = i * SHELL; if (!s) { if (c[4 * at + 3] !== 0 || c[4 * at + 7] !== 0) for (let q = 0; q < SHELL; q++) c[4 * (at + q) + 3] = 0; continue; } s.t += dt;
          if (s.t < s.rise) { const u = s.t / s.rise; for (let q = 0; q < SHELL; q++) { const j = at + q; const back = Math.max(0, u - q * 0.012); xyz[3 * j] = s.x + Math.sin(q * 9) * 0.3; xyz[3 * j + 1] = s.y0 + (s.y1 - s.y0) * (1 - (1 - back) ** 2); xyz[3 * j + 2] = s.z; c.set([1, 0.75, 0.4, q < 12 ? 0.9 - q * 0.07 : 0], 4 * j); } continue; }
          if (!s.burst) { s.burst = true; for (let q = 0; q < SHELL; q++) { const j = at + q; const y = s.ring ? Math.sin(q) * 0.12 : 1 - (2 * (q + 0.5)) / SHELL; const r = Math.sqrt(1 - y * y); const a = q * 2.39996; const f = s.v * (s.ring || q % 5 ? 1 : 0.55); v[3 * j] = Math.cos(a) * r * f; v[3 * j + 1] = y * f; v[3 * j + 2] = Math.sin(a) * r * f; xyz[3 * j] = s.x; xyz[3 * j + 1] = s.y1; xyz[3 * j + 2] = s.z; } sound('impact.heavy', s, { gain: 1.6, pitch: 0.55, wet: 0.5 }); }
          const age = (s.t - s.rise) / FADE; if (age >= 1) { shells[i] = null; for (let q = 0; q < SHELL; q++) c[4 * (at + q) + 3] = 0; continue; }
          const drag = Math.exp(-1.35 * dt); const l = (1 - age) ** 1.4; for (let q = 0; q < SHELL; q++) { const j = at + q; v[3 * j] *= drag; v[3 * j + 1] = v[3 * j + 1] * drag - 4.5 * dt; v[3 * j + 2] *= drag; for (let w = 0; w < 3; w++) xyz[3 * j + w] += v[3 * j + w] * dt; const h = q % 5 ? s.colour : s.second; const twinkle = age > 0.55 && (q + Math.floor(s.t * 14)) % 3 === 0 ? 0.25 : 1; c.set([h[0], h[1], h[2], l * twinkle], 4 * j); }
        }
        p.geometry.attributes.position.needsUpdate = true; p.geometry.attributes.color.needsUpdate = true;
      },
      remove: () => { p.removeFromParent(); p.geometry.dispose(); p.material.dispose(); this.sky = null; },
    };
    return this.sky;
  }

  update(dt) { this.t += dt; if (this.smoke) this.fumeTick(dt); this.sky?.tick(dt); }
  dispose() { for (const t of [...this.list]) t.remove(); this.sky?.remove(); if (this.smoke) { this.smoke.p.geometry.dispose(); this.smoke.p.material.dispose(); this.smoke = null; } this.root.removeFromParent(); for (const g of this.geo.values()) g.dispose(); this.geo.clear(); this._material?.dispose(); this._dot?.dispose(); }
}

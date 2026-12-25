/**
 * Blood and gore (GAME_DESIGN C10), drawn from `combat:hit`, `combat:down`, `ped:knockdown` and `vehicle:impact`: the burst, spatter on what is behind and below, pools that
 * spread, prints of soles and tyres that went through one, the mark on a vehicle; and the way of a limb that came off. Wounds and limbs themselves are drawn by `characters`.
 *
 * One draw call, instanced, `combat.blood`, besides one for each stained vehicle and each limb that lies about.
 * What: `level`, the setting `combat.gore`. `off` draws nothing here; `reduced` bursts and spatter only. How much: the tier, and the knob `combat.blood` of the pace keeper (`thin`).
 */
import {
  BufferAttribute, CanvasTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3,
} from 'three';
import { BLOOD, PEOPLE } from '../../content/weapons.js';
import { bodyOf, boneAt } from './anatomy.js';
import { toLocal } from './cars.js';
import { energyOf, goreLevel } from './rules.js';

/** Pools, other marks on the ground and walls, stained vehicles, bodies that lie at once. */
export const BLOOD_TIERS = {
  low: { pools: 5, marks: 44, stains: 2, bodies: 4 }, medium: { pools: 9, marks: 100, stains: 4, bodies: 7 },
  high: { pools: 14, marks: 180, stains: 6, bodies: 10 }, ultra: { pools: 18, marks: 240, stains: 8, bodies: 12 },
};
const CELLS = 7; const SPOT = 0; const SPRAY = 1; const POOL = 2; const SOLE = 3; const TREAD = 4; const DROPS = 5; const SMEAR = 6;

const m4 = new Matrix4(); const p0 = new Vector3(); const n0 = new Vector3(); const w0 = new Vector3(); const s0 = new Vector3(); const q0 = new Quaternion(); const q1 = new Quaternion(); const Z = new Vector3(0, 0, 1);
const GONE = new Matrix4().makeScale(0, 0, 0); const DOWN = { x: 0, y: -1, z: 0 }; const HIP = { x: 0, y: 0, z: 0 }; const FROM = { x: 0, y: 0, z: 0 }; const HIT = {}; const RAY = { out: HIT, exclude: null };

/** Ring buffer of marks. */
class Marks {
  constructor(name, material, room) {
    const g = new PlaneGeometry(1, 1); this.look = new InstancedBufferAttribute(new Float32Array(room * 4), 4); this.look.setUsage(DynamicDrawUsage); g.setAttribute('aGore', this.look);
    this.mesh = new InstancedMesh(g, material, room); this.mesh.name = name; this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(DynamicDrawUsage); this.mesh.count = 0; this.mesh.visible = false; this.room = room;
  }

  put(i, matrix, cell, alpha, born) {
    const { mesh, look } = this; mesh.setMatrixAt(i, matrix); look.array[4 * i] = cell; look.array[4 * i + 1] = alpha; look.array[4 * i + 2] = born; look.array[4 * i + 3] = 0;
    if (i >= mesh.count) { for (let j = mesh.count; j < i; j++) mesh.setMatrixAt(j, GONE); mesh.count = i + 1; }
    mesh.visible = true; mesh.instanceMatrix.needsUpdate = true; look.needsUpdate = true;
  }

  clear() { this.mesh.count = 0; this.mesh.visible = false; }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); }
}

export class Blood {
  /** @param {{ ctx, physics, root, fx, random(): number, clock(): number }} sys */
  constructor(sys) {
    const { ctx, root } = sys; const { gfx } = ctx; this.sys = sys; this.shed = false; this.offs = [];
    const tier = this.tier = BLOOD_TIERS[ctx.config.quality] ?? BLOOD_TIERS.medium; this.now = { value: 0 }; this.picture = picture(ctx.config.quality === 'low' ? 1 : 2);
    const make = (offset) => gfx.extendMaterial(gfx.litMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0, envMapIntensity: 0.3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset }), {
      key: 'combat.blood', uniforms: { uGoreMap: { value: this.picture }, uGoreNow: this.now },
      vertexHead: 'attribute vec4 aGore; varying vec2 vGoreUv; varying vec2 vGoreLook;',
      vertexTransform: `vGoreUv = vec2((aGore.x + uv.x) / ${CELLS}.0, uv.y); vGoreLook = aGore.yz;`,
      fragmentHead: 'uniform sampler2D uGoreMap; uniform float uGoreNow; varying vec2 vGoreUv; varying vec2 vGoreLook;',
      // Bright while it is wet, then brown and dull.
      fragmentColor: `
  vec4 gore = texture2D(uGoreMap, vGoreUv); float goreDry = smoothstep(2.0, ${BLOOD.dry}.0, uGoreNow - vGoreLook.y);
  diffuseColor.rgb = mix(vec3(0.165, 0.005, 0.002), vec3(0.046, 0.009, 0.004), goreDry * 0.85) * (0.65 + 0.35 * gore.r); diffuseColor.a = gore.a * vGoreLook.x;
  if (diffuseColor.a < 0.01) discard;
  #ifdef STANDARD
    roughnessFactor = mix(0.34, 0.8, goreDry);
  #endif`,
    });
    this.material = make(-3); this.near = make(-6);
    this.marks = new Marks('combat.blood', this.material, tier.pools + tier.marks); this.marks.mesh.renderOrder = gfx.layers.DECAL + 1;
    this.smear = new PlaneGeometry(1, 1); const cell = new Float32Array(16); for (let i = 0; i < 4; i++) { cell[4 * i] = SMEAR; cell[4 * i + 1] = 0.92; cell[4 * i + 2] = 1e6; } this.smear.setAttribute('aGore', new BufferAttribute(cell, 4));
    root.add(this.marks.mesh);
    this.pools = []; this.next = 0; this.pool = 0; this.parts = []; this.stains = []; this.coming = []; this.walkers = new WeakMap(); this.rolling = new WeakMap(); this.beat = 0; this.wetUntil = 0; this.walls = 0;          // marks thrown on walls so far
    const on = (type, fn) => this.offs.push(ctx.events.on(type, fn));
    on('combat:hit', (e) => this.hit(e)); on('combat:down', (e) => this.down(e));
    on('ped:knockdown', ({ ped, by, speed = 4 }) => { if (by?.spec) this.run(ped, by, speed); });
    on('vehicle:impact', ({ vehicle, other, impulse }) => { if (other?.kind === 'character' && other.entity && other.entity === ctx.systems.player) this.run(other.entity, vehicle, impulse / 75); });
    
  }

  get level() { return goreLevel(this.sys.ctx.config.get('combat.gore', 'full')); }

  // ---- what happens ----------------------------------------------------------------------------

  /** `combat:hit` on somebody. */
  hit({ target, amount, kind, dir, point, energy = energyOf(amount) }) {
    const { level } = this; if (level === 'off' || !point || !target || target.spec || (target.vehicle && target.vehicle.spec?.wheels > 3) || !(amount > 0) || kind === 'fire' || kind === 'debug') return;
    if (kind === 'blow' && amount < 20) return;                                  // a fist alone draws none; the third of a string does
    const d = dir ?? DOWN; this.sys.fx.blood(point, d, energy); if (energy > 0.14 || this.sys.random() < 0.5) this.spatter(point, d, energy);
  }

  /** `combat:down`: under who stays down a pool, a small one under who only lies there. */
  down({ target, kind, stay }) {
    if (this.level !== 'full' || target?.spec || target?.seated || kind === 'fall' || kind === 'water') return;
    if (stay) this.bleed(target, BLOOD.pool[0]); else if (kind === 'shot') this.bleed(target, BLOOD.pool[1]);
  }

  /** A vehicle has met somebody. */
  run(target, vehicle, speed) {
    const { level } = this; if (level === 'off' || speed < BLOOD.car) return;
    const who = bodyOf(target); const p = who ? boneAt(who, 'spine', p0) : target.position ?? target; const at = { x: p.x, y: (p.y ?? 0) + (who ? 0 : 1), z: p.z }; const { x, z } = vehicle.forward ?? DOWN; const e = Math.min(1, speed / 14);
    this.sys.fx.blood(at, { x, y: 0.15, z }, e); this.spatter(at, { x, y: 0, z }, e);
    this.stain(vehicle, at, e);
    if (level === 'full') { who?.hurt?.({ ...at, amount: 60 * e }); if (speed > 11 || !(target.health > 0)) this.bleed(target, BLOOD.pool[0]); }
  }

  /** What the wound threw: on whatever is behind, and on the ground below. */
  spatter(p, d, energy) {
    const { physics, random } = this.sys; const { STATIC, TERRAIN, KERB, VEHICLE } = physics.GROUPS; const flat = Math.hypot(d.x, d.z);
    if (flat > 0.2) {
      FROM.x = p.x + d.x * 0.25; FROM.y = p.y; FROM.z = p.z + d.z * 0.25; const h = physics.raycast(FROM, d, BLOOD.behind, STATIC | TERRAIN | VEHICLE, RAY);
      if (h && h.distance > 0.02) {
        const v = h.tag.kind === 'vehicle' ? h.tag.entity : null; const near = 1 - 0.5 * (h.distance / BLOOD.behind);
        if (v?.object3D) this.stain(v, h.point, energy * near, h.normal); else if (h.normal.y < 0.6 && h.tag.kind === 'static') this.mark(h.point, h.normal, random() < 0.6 ? SPOT : SPRAY, (0.42 + 0.7 * energy) * near, 0.9, null);
      }
    }
    const n = energy > 0.35 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const far = flat > 0.2 ? 0.25 + (0.4 + 1.3 * energy) * random() : 0.3 * random(); const a = (random() - 0.5) * 0.7; const c = Math.cos(a); const s = Math.sin(a); const x = p.x + (d.x * c - d.z * s) * far; const z = p.z + (d.z * c + d.x * s) * far;
      this.floor(x, p.y, z, i ? DROPS : flat > 0.2 && energy > 0.3 ? SPRAY : SPOT, 0.32 + 0.6 * energy, 0.92, Math.atan2(d.x, -d.z));
    }
  }

  /** A mark on the ground under a point. */
  floor(x, y, z, cell, size, alpha, heading, long = size) {
    const { physics } = this.sys; const { STATIC, TERRAIN, KERB } = physics.GROUPS; FROM.x = x; FROM.y = y + 0.2; FROM.z = z; const h = physics.raycast(FROM, DOWN, 3, STATIC | TERRAIN | KERB, RAY);
    if (h && h.normal.y > 0.5) this.mark(h.point, h.normal, cell, size, alpha, heading, long);
  }

  /** @param {number|null} heading of the top of the picture; null: any way round */
  mark(p, n, cell, size, alpha, heading, long = size) {
    if (n.y < 0.5) this.walls++;
    const { tier } = this; const i = tier.pools + this.next; this.next = (this.next + 1) % this.most('marks'); this.marks.put(i, this.lay(p, n, size, long, heading ?? this.sys.random() * 6.28), cell, alpha, this.now.value);
  }

  /** Flat on a surface. */
  lay(p, n, wide, long, heading) {
    n0.set(n.x, n.y, n.z).normalize(); q0.setFromUnitVectors(Z, n0);
    // On the ground the top of the picture looks north before it is turned: the shortest way from Z to up leaves +Y at −Z's place.
    q1.setFromAxisAngle(Z, -heading); q0.multiply(n0.y > 0.5 ? q1 : q1.setFromAxisAngle(Z, heading));
    return m4.compose(p0.set(p.x + n0.x * 0.006, p.y + n0.y * 0.006, p.z + n0.z * 0.006), q0, s0.set(wide, long, 1));
  }

  /** A pool begins under somebody. */
  bleed(target, radius) {
    if (this.coming.some((o) => o.target === target)) return;
    const near = this.pools.find((o) => o.target === target); if (near) { near.to = Math.max(near.to, radius); return; }
    this.coming.push({ target, radius, t: BLOOD.wait });
  }

  /** On a vehicle. Until it is repaired or gone. */
  stain(vehicle, p, energy, normal = null) {
    const { object3D, body, spec } = vehicle; if (!object3D || !body || !spec) return;
    const l = toLocal(body.translation(), body.rotation(), p.x, p.y, p.z, {}); const { dims } = spec; let nx = 0; let nz = -1; const nose = -(dims.wheelbase / 2 + dims.overhangF);
    if (normal) { const n = toLocal(DOWN0, body.rotation(), normal.x, normal.y, normal.z, {}); if (Math.abs(n.x) > Math.abs(n.z)) { nx = Math.sign(n.x); nz = 0; } else nz = Math.sign(n.z) || -1; } else if (l.z > nose + 0.9 && Math.abs(l.x) > dims.width / 2 - 0.15) { nx = Math.sign(l.x); nz = 0; }
    const mine = this.stains.filter((s) => s.vehicle === vehicle); if (mine.length >= 3 || (!mine.length && this.stains.length >= this.tier.stains)) { const old = mine[0] ?? this.stains[0]; old.mesh.removeFromParent(); this.stains.splice(this.stains.indexOf(old), 1); }
    const mesh = new Mesh(this.smear, this.near); mesh.name = 'combat.stain'; mesh.renderOrder = this.sys.ctx.gfx.layers.DECAL + 2; const size = 0.45 + 0.6 * energy; mesh.scale.set(size, size * 0.8, 1);
    // Just off the hull: the sides of bodies are curved, and the picture is flat.
    if (nx) mesh.position.set(nx * (dims.width / 2 + 0.015), Math.min(l.y, dims.height * 0.5), l.z); else mesh.position.set(Math.max(-dims.width / 2 + 0.3, Math.min(dims.width / 2 - 0.3, l.x)), Math.min(l.y, dims.height * 0.46), nz < 0 ? nose - 0.015 : nose + dims.length + 0.015);
    mesh.quaternion.setFromUnitVectors(Z, n0.set(nx, 0, nz)); if (nz < 0) mesh.quaternion.setFromAxisAngle(UP, Math.PI);
    object3D.add(mesh); this.stains.push({ vehicle, mesh });
  }

  clean(vehicle) { for (let i = this.stains.length - 1; i >= 0; i--) if (this.stains[i].vehicle === vehicle) { this.stains[i].mesh.removeFromParent(); this.stains.splice(i, 1); } }

  /**
   * A limb has come off: what flies away, and what the stump throws.
   * @param {object} piece of `character.sever`: `{ object3D, length, radius, dispose() }`, or null when there was none to see @param {string} limb its name, which is that of the joint
   */
  lose(who, limb, piece, dir, energy = 1) {
    const { fx, random, physics } = this.sys; const a = boneAt(who, limb, {}); fx.blood(a, dir, 1); this.spatter(a, dir, Math.max(energy, 0.7));
    const o = { who, limb, piece, t: 0, spurt: 0, still: !piece, x: a.x, y: a.y, z: a.z, vx: dir.x * 2.2 + random() - 0.5, vy: 1.6 + random(), vz: dir.z * 2.2 + random() - 0.5, spin: 6 + 5 * random(), floor: 0, half: 0 };
    if (piece) {                                                                 // moved by its middle
      const { position, quaternion } = piece.object3D; o.half = piece.length / 2; n0.copy(piece.axis ?? LIMB_WAY).multiplyScalar(o.half).applyQuaternion(quaternion); o.x = position.x + n0.x; o.y = position.y + n0.y; o.z = position.z + n0.z;
      o.floor = physics.groundAt(o.x + dir.x, o.z + dir.z, o.y + 0.5) + piece.radius * 0.8;
    }
    this.parts.push(o);
  }

  // ---- every frame -----------------------------------------------------------------------------

  update(dt) {
    this.now.value += dt; this.beat++;
    if (this.coming.length || this.pools.length) this.pooling(dt);
    if (this.parts.length) this.pieces(dt);
    if (this.now.value < this.wetUntil && this.level === 'full') { this.soles(); if (this.beat % 2 === 0) this.treads(); }
  }

  pooling(dt) {
    const { physics } = this.sys; const { STATIC, TERRAIN, KERB } = physics.GROUPS;
    for (let i = this.coming.length - 1; i >= 0; i--) {
      const o = this.coming[i]; if ((o.t -= dt) > 0) continue;
      this.coming.splice(i, 1); const who = bodyOf(o.target); let p; if (who?.alive) p = boneAt(who, 'spine', HIP); else { p = o.target.position ?? o.target; } if (!Number.isFinite(p?.x)) continue;
      FROM.x = p.x; FROM.y = (p.y ?? 0) + 0.5; FROM.z = p.z; const h = physics.raycast(FROM, DOWN, 2.5, STATIC | TERRAIN | KERB, RAY); if (!h || h.normal.y < 0.6 || this.sys.ctx.world.heightAt(p.x, p.z) < 0) continue;
      const slot = this.pool; this.pool = (this.pool + 1) % this.most('pools'); const old = this.pools.findIndex((q) => q.slot === slot); if (old >= 0) this.pools.splice(old, 1);
      this.pools.push({ slot, target: o.target, x: h.point.x, y: h.point.y, z: h.point.z, n: { ...h.normal }, r: 0.06, to: o.radius, turn: this.sys.random() * 6, born: this.now.value }); this.wetUntil = this.now.value + this.wet;
    }
    for (const o of this.pools) {
      if (o.r >= o.to - 0.002) continue;
      o.r += (o.to - o.r) * (1 - Math.exp((-3.2 * dt) / BLOOD.spread)) + 0.004 * dt;
      this.marks.put(o.slot, this.lay(o, o.n, 2.3 * o.r, 2.1 * o.r, o.turn), POOL, 0.96, this.now.value - Math.min(8, (this.now.value - o.born) * 0.3));
    }
  }

  /** Limbs that fly and lie about, and the stump in its first moments. */
  pieces(dt) {
    const { fx, random } = this.sys;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const o = this.parts[i]; o.t += dt; const { who, piece } = o; if (!who.alive || o.t > PEOPLE.gone + 10) { piece?.dispose(); this.parts.splice(i, 1); continue; }
      if (o.t < 1.6 && (o.spurt -= dt) <= 0) { o.spurt = 0.11; fx.blood(boneAt(who, o.limb, p0), n0.set(random() - 0.5, 0.3, random() - 0.5), 0.2); }
      if (o.still) continue;
      const { quaternion, position } = piece.object3D; o.vy -= 9.8 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      const l = Math.hypot(o.vx, o.vz) || 1; quaternion.premultiply(q0.setFromAxisAngle(n0.set(-o.vz / l, 0, o.vx / l), -o.spin * dt)); w0.copy(piece.axis ?? LIMB_WAY).applyQuaternion(quaternion);
      if (o.y < o.floor + Math.abs(w0.y) * o.half * 0.8) {                         // one end or its side is down: it falls over
        if (Math.abs(o.vy) > 1) this.floor(o.x, o.y + 0.3, o.z, SPOT, 0.3 + 0.2 * random(), 0.9, null);
        o.vx *= 0.55; o.vz *= 0.55; o.spin *= 0.5; o.vy = Math.abs(o.vy) * 0.22; o.y = o.floor + Math.abs(w0.y) * o.half * 0.8;
        if (o.vy < 0.35) { o.still = true; o.y = o.floor; p0.set(w0.x, 0, w0.z); if (p0.lengthSq() < 1e-4) p0.set(1, 0, 0); quaternion.premultiply(q0.setFromUnitVectors(w0, p0.normalize())); w0.copy(p0); this.floor(o.x, o.y + 0.3, o.z, SPOT, 0.35, 0.9, null); }
      }
      position.set(o.x - w0.x * o.half, o.y - w0.y * o.half, o.z - w0.z * o.half);
    }
  }

  /** @returns {object|null} the pool a point lies in */
  poolAt(x, y, z, more = 0) { for (const o of this.pools) if (o.r > 0.15 && this.now.value - o.born < this.wet && Math.abs(o.y - y) < 0.5 && (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r * 0.85 + more) ** 2) return o; return null; }

  /** Whoever goes through a pool leaves prints for a while. */
  soles() {
    const { ctx, fighters } = this.sys; const p = ctx.systems.player; if (p && !p.vehicle && p.state === 'foot' && p.phase === 'ground') this.sole(p, p.position, p.heading, p.speed);
    for (const f of fighters) if (f.alive && !f.down) this.sole(f, f, f.heading, f.speed);
    for (const o of ctx.systems.police?.officers ?? NOBODY) if (!o.down) this.sole(o, o, o.heading, o.speed);
  }

  sole(who, at, heading, speed) {
    let w = this.walkers.get(who); const wet = this.poolAt(at.x, at.y, at.z);
    if (!w) { if (!wet) return; this.walkers.set(who, w = { x: at.x, z: at.z, left: 0, side: 1 }); }
    if (wet) w.left = BLOOD.soles;
    if (w.left <= 0) { w.x = at.x; w.z = at.z; return; }
    const d = Math.hypot(at.x - w.x, at.z - w.z); if (d < BLOOD.step * (1 + Math.min(1, speed * 0.12))) return;
    w.x = at.x; w.z = at.z; w.left -= d; w.side = -w.side; if (wet || d > 3) return;
    this.floor(at.x + Math.cos(heading) * 0.1 * w.side, at.y + 0.3, at.z + Math.sin(heading) * 0.1 * w.side, SOLE, 0.13, 0.25 + 0.65 * Math.max(0, w.left / BLOOD.soles), heading, 0.3);
  }

  treads() {
    for (const v of this.sys.ctx.systems.vehicles?.list ?? NOBODY) {
      if (!v.body || !v.wheels || v.mode === 'rails' || !(Math.abs(v.state?.speed) > 0.5)) continue;
      const known = this.rolling.get(v); const p = v.object3D?.position; if (!p || (!known && !this.pools.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 64))) continue;
      let r = known; const f = v.forward; if (!f) continue; const heading = Math.atan2(f.x, -f.z); let any = false;
      for (let i = 0; i < v.wheels.length; i++) {
        const w = v.wheels[i]; if (!w.on || !w.hit?.point) continue;
        const { x, y, z } = w.hit.point; if (this.poolAt(x, y, z, 0.1)) { if (!r) this.rolling.set(v, r = v.wheels.map(() => ({ x, z, left: 0 }))); r[i].left = BLOOD.treads; r[i].x = x; r[i].z = z; }
        const o = r?.[i]; if (!o || o.left <= 0) continue;
        any = true; const d = Math.hypot(x - o.x, z - o.z); if (d < BLOOD.tread) continue;
        o.left -= d; o.x = x; o.z = z; if (d < 4) this.floor(x - f.x * d * 0.5, y + 0.3, z - f.z * d * 0.5, TREAD, 0.17, 0.2 + 0.7 * Math.max(0, o.left / BLOOD.treads), heading, Math.max(d, BLOOD.tread) * 1.04);
      }
      if (r && !any) this.rolling.delete(v);
    }
  }

  /** A phone is short of time: less of everything from now on (`BLOOD.thin`), but every kind of it. */
  thin(on) { this.shed = on; if (this.sys.fx) this.sys.fx.sparing = on ? BLOOD.thin.drops : 1; }

  /** How many of the tier's marks or pools are in use. */
  most(kind) { return this.shed ? Math.max(2, Math.round(this.tier[kind] * BLOOD.thin[kind])) : this.tier[kind]; }

  /** s that a pool stays wet. */
  get wet() { return BLOOD.dry * (this.shed ? BLOOD.thin.wet : 1); }

  /** Pools and limbs go at once: the level has changed. */
  bare() {
    this.lost(); this.coming.length = 0; for (const o of this.pools.splice(0)) this.marks.put(o.slot, GONE, 0, 0, 0);
    if (this.level === 'off') { this.marks.clear(); for (const s of this.stains.splice(0)) s.mesh.removeFromParent(); }
  }

  /** Limbs that lie about are cleared away; `whole`: and those they belong to have them again. */
  lost(whole = true) { for (const o of this.parts.splice(0)) { o.piece?.dispose(); if (whole && o.who.alive) o.who.heal?.(); } }

  /** After a teleport. */
  clear() { this.marks.clear(); this.next = this.pool = 0; this.pools.length = this.coming.length = 0; this.lost(false); this.wetUntil = 0; }

  dispose() {
    for (const off of this.offs.splice(0)) off(); this.lost(false); for (const s of this.stains.splice(0)) s.mesh.removeFromParent();
    this.marks.dispose(); this.smear.dispose(); this.material.dispose(); this.near.dispose(); this.picture.dispose();
  }
}
const LIMB_WAY = new Vector3(0, -1, 0); const NOBODY = []; const DOWN0 = Object.freeze({ x: 0, y: 0, z: 0 }); const UP = new Vector3(0, 1, 0);

/** The shapes, side by side: spot, spray, pool, sole, tread, drops, smear. The top of a cell is ahead. */
function picture(fine) {
  const S = 128; const c = document.createElement('canvas'); c.width = S * CELLS * fine; c.height = S * fine; const g = c.getContext('2d'); g.scale(fine, fine);
  let seed = 11; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const blot = (x, y, r, rough = 0.2, n = 18) => { g.beginPath(); const k = Array.from({ length: n }, () => 1 - rough + 2 * rough * R()); for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832; const b = ((i + 0.5) / n) * 6.2832; const p = r * k[i % n]; const q = r * (k[i % n] + k[(i + 1) % n]) * 0.52; if (!i) g.moveTo(x + Math.cos(a) * p, y + Math.sin(a) * p); else g.lineTo(x + Math.cos(a) * p, y + Math.sin(a) * p); if (i < n) g.lineTo(x + Math.cos(b) * q, y + Math.sin(b) * q); } g.fill(); };
  const cell = (i, fn) => { g.save(); g.beginPath(); g.rect(i * S + 2, 2, S - 4, S - 4); g.clip(); g.translate(i * S + S / 2, S / 2); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round'; fn(); g.restore(); };
  cell(SPOT, () => { blot(0, 0, 21, 0.28); for (let i = 0; i < 34; i++) { const a = R() * 6.283; const d = 18 + 42 * R() ** 1.4; blot(Math.cos(a) * d, Math.sin(a) * d, 1.2 + 5 * R() * (1 - d / 66), 0.15, 9); } for (let i = 0; i < 7; i++) { const a = R() * 6.283; g.lineWidth = 2 + 3 * R(); g.beginPath(); g.moveTo(Math.cos(a) * 14, Math.sin(a) * 14); g.lineTo(Math.cos(a) * (26 + 16 * R()), Math.sin(a) * (26 + 16 * R())); g.stroke(); } });
  cell(SPRAY, () => {                                                            // drops that landed at a slant: longer and thinner the further they went
    for (let i = 0; i < 52; i++) { const a = (R() - 0.5) * (0.5 + 0.5 * R()); const k = R() ** 0.8; const d = 8 + 100 * k; const wide = (1 + 3.6 * R()) * (1.1 - 0.6 * k); g.save(); g.translate(Math.sin(a) * d, 56 - Math.cos(a) * d); g.rotate(a); g.beginPath(); g.ellipse(0, 0, wide, wide * (1.2 + 2.6 * k * R()), 0, 0, 7); g.fill(); if (R() < 0.4) { g.beginPath(); g.arc(0, -wide * 4 - 3, wide * 0.4, 0, 7); g.fill(); } g.restore(); }
    blot(0, 46, 6, 0.3); blot(4, 34, 4, 0.3);
  });
  cell(POOL, () => { g.fillStyle = '#ddd'; blot(0, 0, 53, 0.09, 13); g.fillStyle = '#fff'; blot(-3, 2, 45, 0.08, 11); });
  cell(SOLE, () => { g.save(); g.scale(1, 1); g.beginPath(); g.ellipse(0, -22, 24, 34, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(-1, 40, 18, 17, 0, 0, 7); g.fill(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 4; for (let y = -50; y < 60; y += 12) { g.beginPath(); g.moveTo(-28, y + 3 * R()); g.lineTo(28, y + 5 * R()); g.stroke(); } g.restore(); });
  cell(TREAD, () => { g.globalAlpha = 0.85; for (const x of [-40, -14, 14, 40]) g.fillRect(x - 9, -62, 18, 124); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 5; for (let y = -70; y < 80; y += 16) { g.beginPath(); g.moveTo(-54, y); g.lineTo(0, y + 10); g.lineTo(54, y); g.stroke(); } });
  cell(DROPS, () => { for (let i = 0; i < 16; i++) blot((R() - 0.5) * 100, (R() - 0.5) * 100, 1.5 + 6 * R(), 0.15, 10); });
  cell(SMEAR, () => { blot(-6, -8, 24, 0.3); for (let i = 0; i < 40; i++) { const a = R() * 6.283; const d = 20 + 38 * R(); blot(Math.cos(a) * d, Math.sin(a) * d * 0.9, 1 + 5 * R(), 0.2, 9); } for (let i = 0; i < 9; i++) { const x = (R() - 0.5) * 62; g.lineWidth = 1.5 + 3 * R(); g.beginPath(); g.moveTo(x, -8); g.lineTo(x + 1, 14 + 38 * R()); g.stroke(); } });
  const t = new CanvasTexture(c); t.name = 'combat.blood'; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; return t;
}

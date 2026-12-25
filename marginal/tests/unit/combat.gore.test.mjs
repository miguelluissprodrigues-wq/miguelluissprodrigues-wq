/**
 * Being hit: what a zone does to somebody, when a limb goes, how much of it is drawn; the bones of the real skeleton of `characters`; the marks of `Blood` on a
 * stand-in for the world, without pictures.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Vector3 } from 'three';
import { LIMBS } from '../../src/characters/injury.js';
import { Animator } from '../../src/characters/animator.js';
import { makePerson } from '../../src/characters/person.js';
import { buildSkeleton } from '../../src/characters/skeleton.js';
import { WEAPONS, WOUND, ZONES } from '../../src/content/weapons.js';
import { bodyOf, boneAt, isLeg, isRight, limbAt, limbOf } from '../../src/gameplay/combat/anatomy.js';
import { damageAt, energyOf, goreLevel, reactionTo, severs } from '../../src/gameplay/combat/rules.js';

/** Somebody of `characters`, as far as it can be had without a picture: real bones, and a note of what is asked of the rest. */
function body(x = 0, z = 0, heading = 0, preset = 'casual') {
  const person = makePerson({ seed: 5, preset }); const skel = buildSkeleton(person.shape); const o = new Group(); o.position.set(x, 0, z); o.rotation.y = -heading;
  return { person, skel, height: skel.height, anim: new Animator(skel, person), object3D: o, alive: true, wounds: [], healed: 0, play() {}, hurt(e) { this.wounds.push(e); return { bone: 'chest', side: null }; }, heal() { this.healed++; } };
}

test('the level: what he chose, and nothing else', () => {
  assert.deepEqual([goreLevel('full'), goreLevel(undefined), goreLevel('reduced'), goreLevel('off')], ['full', 'full', 'reduced', 'off']);
});

test('a round in the head ends it, in a leg he goes down, an arm hangs; blows and spent rounds do none of it', () => {
  for (const def of Object.values(WEAPONS)) if (def.kind === 'gun') { const at = (zone) => damageAt(def, 5, zone); assert.equal(reactionTo('head', at('head'), true), 'dead'); if (!def.pellets) { assert.equal(reactionTo('leg', at('leg'), true), 'leg'); assert.equal(reactionTo('arm', at('arm'), true), 'arm'); } }
  assert.equal(reactionTo('torso', 90, true), null); assert.equal(reactionTo('head', 60, false), null); assert.equal(reactionTo('leg', 3, true), null); assert.equal(reactionTo(null, 50, true), null);
});

test('only a shotgun close by, or a blast, takes a limb', () => {
  const near = { zone: 'arm', amount: 4 * WEAPONS.shotgun.damage * ZONES.arm, distance: 3, pellets: 8 };
  assert.ok(severs(near, 0.9)); assert.ok(!severs({ ...near, distance: 12 }, 0)); assert.ok(!severs({ ...near, pellets: 1, amount: 60 }, 0)); assert.ok(!severs({ ...near, amount: 9 }, 0));
  assert.ok(severs({ ...near, zone: 'torso', kills: true }, 0.1)); assert.ok(!severs({ ...near, zone: 'torso', kills: false }, 0.1)); assert.ok(!severs({ ...near, zone: 'torso', kills: true }, 0.9)); assert.ok(!severs({ ...near, zone: 'head', kills: true }, 0));
  assert.ok(severs({ zone: null, amount: WOUND.limb.blast, kind: 'explosion' }, 0.1)); assert.ok(!severs({ zone: 'arm', amount: 90, kind: 'blow', pellets: 8 }, 0));
  assert.ok(energyOf(1) > 0 && energyOf(500) === 1 && energyOf(20) < energyOf(40));
});

test('who is behind a target, where his bones are, and the names of limbs', () => {
  const who = body(40, -7, 1.1); assert.equal(bodyOf({ who }), who); assert.equal(bodyOf({ character: who }), who); assert.equal(bodyOf(who), who); assert.equal(bodyOf({ x: 1 }), null); assert.equal(bodyOf(null), null); assert.equal(bodyOf({ who: { ...who, alive: false } }), null);
  const h = boneAt(who, 'handR'); assert.ok((h.x - 40) * Math.cos(1.1) + (h.z + 7) * Math.sin(1.1) > 0.12, 'his right hand'); assert.ok(boneAt(who, 'head').y > 1.3);
  assert.deepEqual(['armL', 'handR', 'foreL', 'thighR', 'shinL', 'footR'].map((bone) => limbOf({ bone, side: bone.at(-1) })), ['armL', 'foreR', 'foreL', 'thighR', 'shinL', 'shinR']); assert.equal(limbOf({ bone: 'chest', side: null }), null); assert.equal(limbOf(null), null);
  for (const l of ['armL', 'foreL', 'foreR', 'thighR', 'shinL', 'shinR']) assert.ok(Object.hasOwn(LIMBS, l), 'a name of `characters`: ' + l); assert.ok(isLeg('shinL') && !isLeg('armR') && isRight('armR') && !isRight(null));
});

// ---- what is drawn, with a floor and a wall for a world and no picture ------------------------------------------------

/** `Blood` on a level floor (y 0) with a wall at x = 6 that a ray meets. */
async function stage() {
  const nothing = new Proxy(function f() {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => nothing, set: () => true });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => nothing }) };
  const { Blood } = await import('../../src/gameplay/combat/blood.js'); const { EventBus } = await import('../../src/core/events.js').then((m) => ({ EventBus: m.EventBus ?? m.Events ?? m.default })); const { MeshStandardMaterial, PerspectiveCamera } = await import('three');
  const events = new EventBus(); const settings = {}; const GROUPS = { STATIC: 1, TERRAIN: 2, KERB: 4, VEHICLE: 8 };
  const physics = { GROUPS, groundAt: () => 0, raycast(o, d, max, mask, { out }) { const l = Math.hypot(d.x, d.y, d.z); if (d.y < -0.5 && o.y / (-d.y / l) <= max) { out.distance = o.y / (-d.y / l); out.point = { x: o.x, y: 0, z: o.z }; out.normal = { x: 0, y: 1, z: 0 }; out.tag = { kind: 'static', source: 'terrain' }; return out; } if (d.x > 0.5 && o.x < 6 && (6 - o.x) / (d.x / l) <= max) { const t = (6 - o.x) / d.x; out.distance = t; out.point = { x: 6, y: o.y + d.y * t, z: o.z + d.z * t }; out.normal = { x: -1, y: 0, z: 0 }; out.tag = { kind: 'static', source: 'buildings' }; return out; } return null; } };
  const ctx = { events, config: { quality: 'low', get: (k, d) => settings[k] ?? d }, gfx: { litMaterial: (o) => new MeshStandardMaterial(o), extendMaterial: (m) => m, layers: { DECAL: 10, TRANSPARENT: 30, FX: 40 } }, camera: new PerspectiveCamera(), world: { heightAt: () => 0 }, systems: { player: { position: { x: 50, y: 0, z: 50 }, heading: 0, speed: 1.5, state: 'foot', phase: 'ground', vehicle: null } } };
  const fx = { bursts: 0, blood() { this.bursts++; } }; const blood = new Blood({ ctx, physics, root: new Group(), fx, random: () => 0.5, fighters: [] });
  const man = body(3, 0); Object.assign(man, { alive: true, lod: 1, alpha: 1 }); const target = { who: man, x: 3, y: 0, z: 0, id: 'man' };
  const hit = (o = {}) => events.emit('combat:hit', { target, amount: 30, kind: 'shot', zone: 'torso', dir: { x: 1, y: 0, z: 0 }, point: { x: 2.85, y: 1.2, z: 0 }, energy: 0.4, ...o });
  return { blood, ctx, events, fx, hit, man, target, settings, run: (s) => { for (let i = 0; i < s * 60; i++) { events.flush?.(); blood.update(1 / 60); } } };
}

test('full: a burst, marks behind and below, a pool that spreads, prints of who goes through it', async () => {
  const s = await stage(); s.hit(); assert.equal(s.fx.bursts, 1); assert.ok(s.blood.marks.mesh.count > s.blood.tier.pools + 1, 'on the wall and on the ground'); s.events.emit('combat:down', { target: s.target, kind: 'shot', stay: true }); s.run(1.5);
  assert.equal(s.blood.pools.length, 1); const [pool] = s.blood.pools; const r = pool.r; s.run(6); assert.ok(pool.r > r + 0.15); s.run(20); assert.ok(pool.r > 0.5 && pool.r < 0.63);
  const him = s.ctx.systems.player; Object.assign(him.position, { x: pool.x, z: pool.z }); s.blood.update(0.01); const { next } = s.blood; for (let i = 0; i < 160; i++) { him.position.z -= 0.025; s.blood.update(1 / 60); } const n = s.blood.next - next; assert.ok(n >= 3 && n <= 6, `${n} prints in 4 m`); for (let i = 0; i < 400; i++) { him.position.z -= 0.05; s.blood.update(1 / 60); } const last = s.blood.next; for (let i = 0; i < 100; i++) { him.position.z -= 0.05; s.blood.update(1 / 60); } assert.equal(s.blood.next, last, 'they come to an end'); s.blood.dispose();
});

test('reduced and off; short of time; nothing grows without end', async () => {
  const s = await stage(); s.settings['combat.gore'] = 'reduced'; s.hit(); s.events.emit('combat:down', { target: s.target, kind: 'shot', stay: true }); s.run(2); assert.deepEqual([s.fx.bursts, s.blood.pools.length], [1, 0]); assert.ok(s.blood.marks.mesh.count > 0);
  s.settings['combat.gore'] = 'off'; s.blood.bare(); s.hit(); assert.equal(s.fx.bursts, 1); assert.equal(s.blood.marks.mesh.count, 0); s.settings['combat.gore'] = 'full';
  // Short of time: less of each kind, but all of them, as long as the setting says full.
  s.blood.thin(true); assert.equal(s.blood.level, 'full'); assert.ok(s.fx.sparing < 1); const before = s.fx.bursts; s.hit(); assert.equal(s.fx.bursts, before + 1); s.events.emit('combat:down', { target: s.target, kind: 'shot', stay: true }); s.run(16); assert.equal(s.blood.pools.length, 1); assert.ok(s.blood.pools[0].r > 0.45, 'it spreads as wide');
  const him = s.ctx.systems.player; const [pool] = s.blood.pools; Object.assign(him.position, { x: pool.x, z: pool.z }); s.blood.update(0.01); const { next } = s.blood; for (let i = 0; i < 160; i++) { him.position.z -= 0.025; s.blood.update(1 / 60); } assert.ok(s.blood.next !== next, 'prints'); him.position.z = 50;
  for (let i = 0; i < 60; i++) { s.events.emit('combat:down', { target: { ...s.target, id: 'n' + i }, kind: 'shot', stay: true }); s.hit(); if (i % 10 === 9) s.run(1.5); } assert.ok(s.blood.pools.length >= 2 && s.blood.pools.length < s.blood.tier.pools); s.blood.thin(false); assert.equal(s.fx.sparing, 1);
  for (let i = 0; i < 400; i++) { s.hit(); s.events.emit('combat:down', { target: { ...s.target, id: i }, kind: 'shot', stay: true }); if (i % 40 === 0) s.run(1.5); } const { tier } = s.blood; assert.ok(s.blood.marks.mesh.count <= tier.pools + tier.marks && s.blood.pools.length <= tier.pools); s.blood.dispose();
});

test('a limb flies, falls, comes to rest on its side, and goes with him', async () => {
  const s = await stage(); let gone = 0; const piece = { object3D: new Group(), length: 0.5, radius: 0.05, axis: new Vector3(0, -1, 0), dispose() { gone++; } }; const a = boneAt(s.man, 'foreR'); piece.object3D.position.set(a.x, a.y, a.z);
  s.blood.lose(s.man, 'foreR', piece, { x: 1, y: 0.2, z: 0 }); assert.ok(s.fx.bursts >= 1); s.run(3); const [o] = s.blood.parts; assert.ok(o.still); const q = piece.object3D.position; const end = new Vector3(0, -0.5, 0).applyQuaternion(piece.object3D.quaternion).add(q); assert.ok(Math.abs(end.y - q.y) < 0.02 && q.y > 0 && q.y < 0.1, `${q.y} ${end.y}`); assert.ok(q.x > a.x + 0.3, 'the way of the shot');
  s.man.alive = false; s.run(0.1); assert.equal(gone, 1); assert.equal(s.blood.parts.length, 0); s.blood.lose(body(), 'shinL', null, { x: 1, y: 0, z: 0 }); s.run(2); s.settings['combat.gore'] = 'reduced'; const [p] = s.blood.parts; s.blood.bare(); assert.equal(p.who.healed, 1, 'whole again when he does not want to see it'); s.blood.dispose();
});

test('a car that runs somebody down carries the mark until it is repaired', async () => {
  const s = await stage(); const car = { spec: { wheels: 4, dims: { width: 1.8, height: 1.45, length: 4, wheelbase: 2.5, overhangF: 0.8 } }, forward: { x: 0, y: 0, z: -1 }, object3D: new Group(), body: { translation: () => ({ x: 0, y: 0, z: 0 }), rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }) } };
  s.events.emit('ped:knockdown', { ped: { x: 0.3, y: 0, z: -2.2, health: 0 }, by: car, speed: 13 }); assert.equal(s.blood.stains.length, 1); const { position } = s.blood.stains[0].mesh; assert.ok(position.z < -2 && Math.abs(position.x) < 0.7 && position.y > 0.3 && position.y < 0.8, JSON.stringify(position)); s.events.emit('ped:knockdown', { ped: { x: 0, y: 0, z: 0 }, by: car, speed: 2 }); assert.equal(s.blood.stains.length, 1, 'not at a crawl'); s.blood.clean(car); assert.equal(car.object3D.children.length, 0); s.blood.dispose();
});

test('the limb that was met can be had without a wound on the body', () => {
  const who = body(12, 5, 0.7); for (const [bone, zone, limb] of [['handR', 'arm', 'foreR'], ['armL', 'arm', 'armL'], ['footL', 'leg', 'shinL'], ['thighR', 'leg', 'thighR']]) assert.equal(limbAt(who, boneAt(who, bone, {}), zone), limb, bone);
  assert.equal(limbAt(who, boneAt(who, 'chest', {}), 'torso'), null); assert.equal(limbAt(who, boneAt(who, 'chest', {}), null), null); assert.equal(who.wounds.length, 0);
});

test('particles: as many as the tier bears, made once, the short ones go first', async () => {
  const { Effects } = await import('../../src/gameplay/combat/fx.js'); const fx = Object.create(Effects.prototype); const { BufferGeometry, InstancedBufferAttribute } = await import('three'); const g = new BufferGeometry(); const n = 6;
  Object.assign(fx, { bits: [], count: 0, next: 0, seed: 3, cloud: { visible: false, geometry: g } }); const { BIT } = await import('../../src/gameplay/combat/fx.js'); fx.bits = Array.from({ length: n }, () => ({ ...BIT })); for (const [k, name] of [['at', 'aAt'], ['look', 'aLook'], ['way', 'aWay']]) { const a = new InstancedBufferAttribute(new Float32Array(4 * n), 4); g.setAttribute(name, a); fx[k] = a.array; }
  const same = new Set(fx.bits); for (let i = 0; i < 4; i++) fx.bit({ x: i, y: 0, z: 0, life: i % 2 ? 0.05 : 0.5, size: 1, r: 1, g: 1, b: 1 }); fx.update(0.016); assert.equal(fx.count, 4); fx.update(0.06); assert.equal(fx.count, 2); assert.deepEqual([fx.at[0], fx.at[4]], [0, 2], 'in their order');
  for (let i = 0; i < 20; i++) fx.bit({ x: 9, y: 0, z: 0, life: 1, size: 1, r: 1, g: 1, b: 1 }); assert.equal(fx.count, n); assert.ok(fx.bits.every((b) => same.has(b) && b.x === 9 && b.vx === 0), 'no new ones'); fx.update(2); fx.update(2); assert.equal(fx.count, 0); assert.equal(fx.cloud.visible === true && g.instanceCount > 0, false);
});

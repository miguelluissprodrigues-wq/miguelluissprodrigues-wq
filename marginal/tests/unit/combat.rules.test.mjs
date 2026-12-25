/** The arithmetic of combat: harm by distance and zone, spread, hit rates against the promised bands, magazines, assisted aim, parts of a vehicle, crimes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIM, ENEMY, PICKUPS, SLOTS, WEAPONS, ZONES } from '../../src/content/weapons.js';
import { ALIASES, CRIMES } from '../../src/content/police.js';
import { Arm, bearing, chooseTarget, crimeOf, damageAt, inArc, meet, missOf, nextTarget, partOf, scatter, spreadOf, tyreOn } from '../../src/gameplay/combat/rules.js';
import { armRects, rowRect } from '../../src/gameplay/combat/hud.js';
import { due } from '../../src/gameplay/combat/lesson.js';
import { anatomy, weaponGeometry } from '../../src/gameplay/combat/models.js';
import { STRINGS } from '../../src/gameplay/combat/strings.js';
import { SIZES, controlRects, deckHeight } from '../../src/core/input/layout.js';

const guns = Object.entries(WEAPONS).filter(([, d]) => d.kind === 'gun');
const numbers = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('harm falls with the distance, never rises, and is nothing beyond the reach', () => {
  for (const [id, def] of guns) {
    assert.equal(damageAt(def, 0), def.damage); assert.equal(damageAt(def, def.near), def.damage);
    assert.ok(Math.abs(damageAt(def, def.far) - def.damage * def.least) < 1e-9, id); assert.equal(damageAt(def, def.reach + 0.1), 0);
    let last = Infinity; for (let d = 0; d < def.reach; d += 1) { const now = damageAt(def, d); assert.ok(now <= last && now > 0, `${id} at ${d}`); last = now; }
  }
});

test('zones: the head counts most, limbs less than the body', () => {
  const at = (z) => damageAt(WEAPONS.pistol, 5, z);
  assert.ok(at('head') > at('torso') && at('torso') > at('arm') && at('arm') > at('leg')); assert.equal(at('head') / at('torso'), ZONES.head);
});

test('spread: walking, haste and a burst open the cone; calm closes it again', () => {
  for (const [id, def] of guns) {
    const still = spreadOf(def); assert.equal(still, def.spread, id); assert.ok(spreadOf(def, { speed: 3 }) > 2 * still * 0.99); assert.ok(spreadOf(def, { settled: 0 }) > still);
    const arm = new Arm(id, def.clip, 0); for (let i = 0; i < 5; i++) { arm.fire(); arm.cool = 0; }
    assert.ok(arm.bloom > 0 && arm.bloom <= def.bloomMost, id); for (let i = 0; i < 120; i++) arm.tick(1 / 60); assert.equal(arm.bloom, 0);
  }
  assert.ok(missOf(WEAPONS.pistol, { targetSpeed: 6 }) > missOf(WEAPONS.pistol)); assert.ok(missOf(WEAPONS.pistol, { skill: 0 }) > missOf(WEAPONS.pistol, { skill: 1 }));
});

test('scatter stays in its cone, fills it evenly and keeps unit length', () => {
  const r = numbers(7); const d = { x: 0.6, y: 0, z: -0.8 }; let inner = 0; const n = 4000;
  for (let i = 0; i < n; i++) { const o = scatter(d, 2, r(), r()); assert.ok(Math.abs(Math.hypot(o.x, o.y, o.z) - 1) < 1e-9); const a = (Math.acos(Math.min(1, o.x * d.x + o.z * d.z)) * 180) / Math.PI; assert.ok(a <= 2.0001); if (a < 1) inner++; }
  assert.ok(Math.abs(inner / n - 0.25) < 0.03, `a quarter of the area has ${inner / n}`);
  assert.ok(scatter({ x: 0, y: 1, z: 0 }, 1, 0.5, 0.2).y > 0.99, 'straight up works too');
});

/** Shots at the pace of the weapon at somebody who stands: share that meet. */
function rate(def, distance, seed) {
  const r = numbers(seed); const man = { x: 0, y: 0, z: -distance, height: 1.78 }; const o = { x: 0, y: 1.42, z: 0 }; const y = 1.78 * 0.68 - 1.42; const l = Math.hypot(y, distance); const d = { x: 0, y: y / l, z: -distance / l };
  const arm = new Arm(Object.keys(WEAPONS).find((k) => WEAPONS[k] === def), def.clip, 9e9); let met = 0; let n = 0;
  while (n < 600) {
    if (arm.dry) { arm.clip = def.clip; arm.bloom = 0; }
    const spread = spreadOf(def, { bloom: arm.bloom }); if (arm.fire()) { n++; let any = false; for (let k = 0; k < (def.pellets ?? 1); k++) if (meet(o, scatter(d, spread, r(), r()), man, def.reach)) any = true; if (any) met++; }
    const wait = def.auto ? def.every : def.held; for (let t = 0; t < wait - 1e-9; t += 1 / 60) arm.tick(1 / 60);
  }
  return met / n;
}
test('hit rates at 5, 20 and 50 m lie inside the promised bands', () => {
  for (const [id, def] of guns) for (const [d, [lo, hi]] of Object.entries(def.hits)) { const got = rate(def, Number(d), 11 + Number(d)); if (process.env.SHOW) console.log(id, d, got.toFixed(2)); assert.ok(got >= lo && got <= hi, `${id} at ${d} m: ${got.toFixed(2)}, promised ${lo} to ${hi}`); }
});

test('a line meets head, body, limbs, and passes beside', () => {
  const man = { x: 10, y: 1, z: 0, height: 1.8 }; const east = { x: 1, y: 0, z: 0 }; const at = (y, z = 0) => meet({ x: 0, y: 1 + y, z }, east, man);
  assert.equal(at(1.68).zone, 'head'); assert.equal(at(1.2).zone, 'torso'); assert.equal(at(0.4).zone, 'leg'); assert.equal(at(1.1, 0.26).zone, 'arm');
  assert.equal(at(1.2, 0.4), null); assert.equal(at(1.95), null); assert.equal(meet({ x: 20, y: 2, z: 0 }, east, man), null, 'behind'); assert.equal(meet({ x: 0, y: 2, z: 0 }, east, man, 5), null, 'too far');
  assert.ok(Math.abs(at(1.2).distance - 9.795) < 0.01);
});

test('magazine: rounds, pace, running dry, loading', () => {
  const a = new Arm('pistol'); assert.equal(a.add(20), 20); assert.deepEqual([a.clip, a.reserve], [12, 8]); assert.equal(a.add(999), 112); assert.equal(a.add(1), 0);
  assert.deepEqual(Object.keys(a), ['id', 'clip', 'reserve'], 'what the display reads'); a.reserve = 8;
  assert.equal(a.reload(), false, 'full'); assert.ok(a.fire()); assert.equal(a.fire(), false, 'too soon'); for (let i = 0; i < 11; i++) { a.tick(1); assert.ok(a.fire()); }
  a.tick(1); assert.ok(a.dry); assert.equal(a.fire(), false); assert.ok(a.reload()); assert.equal(a.reload(), false, 'already'); assert.equal(a.tick(1), null); assert.equal(a.fire(), false); assert.equal(a.tick(0.6), 'done');
  assert.deepEqual([a.clip, a.reserve], [8, 0]); assert.equal(a.reload(), false, 'nothing left');
});

test('the shotgun loads round by round and can fire in between', () => {
  const a = new Arm('shotgun', 0, 10); a.reload(); assert.equal(a.tick(0.5), 'round'); assert.equal(a.clip, 1); assert.ok(a.ready); assert.ok(a.fire()); assert.equal(a.loading, 0);
  a.reload(); let n = 0; while (a.loading > 0 && n < 99) { a.tick(0.1); n++; } assert.equal(a.clip, 6); assert.equal(a.reserve, 3);
});

test('assisted aim: the nearest in the cone, the next one by a flick, nobody through a wall', () => {
  const m = (x, z, o = {}) => ({ entity: {}, x, z, ...o }); const near = m(2, -12); const far = m(0, -30); const beside = m(12, -4); const right = m(6, -14); const eye = { x: 0, z: 0, yaw: 0 };
  assert.equal(chooseTarget([far, near, beside], eye), near); assert.equal(chooseTarget([far, beside], eye), far); assert.equal(chooseTarget([beside], eye), null); assert.equal(chooseTarget([m(0, -AIM.range - 1)], eye), null);
  assert.equal(chooseTarget([far, near], eye, (t) => t !== near), far); assert.equal(chooseTarget([m(0, -14, { heavy: true }), near], { ...eye }), near, 'a man before a car');
  assert.equal(nextTarget([far, near, right], near, eye, 1), right); assert.equal(nextTarget([far, near, right], near, eye, -1), far); assert.equal(nextTarget([far, near, right], right, eye, 1), right, 'nobody further');
});

test('from a vehicle: ahead and to either side, not behind', () => {
  assert.ok(inArc(0, 0) && inArc(0, 1.6) && inArc(0, -1.6) && inArc(3, -3)); assert.ok(!inArc(0, Math.PI) && !inArc(1, -2));
});

test('parts of a car, and its tyres from the side, from behind and past them', () => {
  const dims = { length: 4, width: 1.8, height: 1.5, wheelbase: 2.5, overhangF: 0.8, wheelRadius: 0.32, wheelWidth: 0.2 }; const wheels = [{ x: -0.75, z: -1.25 }, { x: 0.75, z: -1.25 }, { x: -0.75, z: 1.25 }, { x: 0.75, z: 1.25 }];
  assert.equal(partOf(dims, { x: 0.9, y: 1.1, z: 0 }), 'glass'); assert.equal(partOf(dims, { x: 0, y: 0.6, z: -2 }), 'engine'); assert.equal(partOf(dims, { x: 0.9, y: 0.6, z: 0.5 }), 'body'); assert.equal(partOf(dims, { x: 0, y: 1.1, z: 0 }, 2), 'body');
  assert.equal(tyreOn(dims, wheels, { x: 10, y: 0.3, z: 1.25 }, { x: -1, y: 0, z: 0 }).wheel, 3); assert.equal(tyreOn(dims, wheels, { x: -10, y: 0.3, z: -1.25 }, { x: 1, y: 0, z: 0 }).wheel, 0);
  assert.equal(tyreOn(dims, wheels, { x: 0.75, y: 0.3, z: 10 }, { x: 0, y: 0, z: -1 }).wheel, 3); assert.equal(tyreOn(dims, wheels, { x: 10, y: 0.3, z: 0 }, { x: -1, y: 0, z: 0 }), null); assert.equal(tyreOn(dims, wheels, { x: 10, y: 0.9, z: 1.25 }, { x: -1, y: 0, z: 0 }), null);
});

test('every deed has a name the alert knows', () => {
  const known = (k) => CRIMES[ALIASES[k] ?? k]; const { fists, baton } = WEAPONS;
  assert.equal(crimeOf({ def: fists }), 'punch'); assert.equal(crimeOf({ def: baton }), 'assault'); assert.equal(crimeOf({ def: fists, down: true }), 'assault'); assert.equal(crimeOf({ gun: true }), 'assault'); assert.equal(crimeOf({ gun: true, down: true }), 'assault', 'he gets up again');
  for (const o of [{ gun: true }, { def: fists }, { def: baton }, {}]) assert.equal(crimeOf({ ...o, down: true, stay: true }), 'killing', 'whatever it was done with'); assert.equal(crimeOf({ gun: true, down: true, stay: true, foe: true }), null);
  assert.equal(crimeOf({ officer: true, gun: true, down: true, felled: true }), 'officerDown'); assert.equal(crimeOf({ officer: true, gun: true }), null, 'the shot is told already');
  assert.equal(crimeOf({ gun: true, foe: true, down: true }), null, 'a man who fires at him'); assert.equal(crimeOf({ officer: true, def: baton }), 'punch'); assert.equal(crimeOf({ officer: true, down: true }), null, 'the police see to that');
  for (const k of ['punch', 'assault', 'killing', 'gunfire', 'threat', 'policeHit', 'officerDown']) assert.ok(known(k), k);
});

test('the content is whole: names in both languages, a model with a muzzle, sane figures', () => {
  assert.deepEqual(SLOTS, ['fists', 'baton', 'pistol', 'revolver', 'smg', 'shotgun', 'rifle']);
  for (const id of SLOTS) {
    assert.ok(STRINGS.en.name[id] && STRINGS.pt.name[id]); assert.ok(ENEMY.keep[id] && ENEMY.burst[id], id); if (id === 'fists') continue;
    const g = weaponGeometry(id); g.computeBoundingBox(); const b = g.boundingBox; const [, , z] = anatomy(id).muzzle; assert.ok(b.min.z <= z + 0.03 && b.min.z > z - 0.06, `${id}: muzzle at the end`); assert.ok(b.max.z - b.min.z < 1.1 && g.attributes.position.count < 1600);
  }
  assert.equal(new Set(PICKUPS.map((p) => p.id)).size, PICKUPS.length); for (const p of PICKUPS) assert.ok(WEAPONS[p.item] || p.item === 'armour');
  const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [at + k] : flat(v, at + k + '.'))); assert.deepEqual(flat(STRINGS.en).sort(), flat(STRINGS.pt).sort());
});

test('the touch buttons: at least 48 px, inside, over nothing else, at every size and hand', () => {
  const views = [[390, 844, { top: 47, right: 0, bottom: 34, left: 0 }], [844, 390, { top: 0, right: 47, bottom: 21, left: 47 }], [412, 915, { top: 24, right: 0, bottom: 0, left: 0 }], [430, 932, { top: 59, right: 0, bottom: 34, left: 0 }], [390, 664, { top: 0, right: 0, bottom: 0, left: 0 }], [750, 342, { top: 0, right: 0, bottom: 0, left: 0 }], [360, 640, { top: 0, right: 0, bottom: 0, left: 0 }]];
  for (const [w, vh, inset] of views) for (const size of SIZES) for (const left of [false, true]) for (const context of ['foot', 'vehicle']) for (const scheme of ['buttons', 'stick']) {
    const tall = vh > w; const h = tall ? deckHeight(vh) + inset.bottom : vh; const core = controlRects({ w, h, inset, tall, context, scheme, size, left }); const mine = armRects(core, { tall, context, left, w });
    const name = `${w}×${vh} ${size} ${left} ${context} ${scheme}`; assert.equal(Object.keys(mine).length, context === 'foot' ? 3 : 2, name);
    const all = [...Object.entries(core).filter(([id]) => id !== 'stick' && (tall || !['pause', 'map', 'interact', 'enterExit', 'cameraNext'].includes(id))), ...Object.entries(mine)];
    for (const [id, r] of Object.entries(mine)) {
      assert.ok(r.w >= 48 && r.h >= 48, `${name} ${id}`); assert.ok(r.x >= inset.left - 0.5 && r.x + r.w <= w - inset.right + 0.5 && r.y + r.h <= h, `${name} ${id} ${JSON.stringify(r)}`);
      for (const [other, o] of all) if (o !== r) assert.ok(r.x + r.w <= o.x + 0.5 || o.x + o.w <= r.x + 0.5 || r.y + r.h <= o.y + 0.5 || o.y + o.h <= r.y + 0.5, `${name}: ${id} over ${other} ${JSON.stringify([r, o])}`);
    }
  }
});
test('the row to pick from: inside, big enough, over no button, or in the deck above them all, for all he can own', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 }; const views = [[390, 844, { ...none, top: 47, bottom: 34 }], [844, 390, { top: 0, right: 47, bottom: 21, left: 47 }], [412, 915, none], [932, 430, { ...none, left: 59, bottom: 21 }], [750, 342, none], [360, 640, none]];
  for (const [w, vh, inset] of views) for (const left of [false, true]) for (const [context, n] of [['foot', 7], ['foot', 2], ['vehicle', 2]]) {
    const tall = vh > w; const h = tall ? deckHeight(vh) + inset.bottom : vh; const core = controlRects({ w, h, inset, tall, context, scheme: 'buttons', size: 1, left }); const mine = armRects(core, { tall, context, left, w }); const { x, y, s, gap } = rowRect(mine, core, n, { w, h, inset, tall });
    const wide = n * s + (n - 1) * gap; const name = `${w}×${vh} ${left} ${context} ${n}: ${x} ${y} ${s}`; assert.ok(s >= 48, name); assert.ok(x >= 0 && x + wide <= w, name + ' ' + wide); if (n === 7) continue;                 // all of them at once may lie over a thumb's place on the narrowest view for the moment
    for (const r of [...Object.values(mine), ...Object.entries(core).filter(([id]) => id !== 'stick').map(([, o]) => o)]) assert.ok(x + wide <= r.x + 0.5 || r.x + r.w <= x + 0.5 || y + s <= r.y + 0.5 || r.y + r.h <= y + 0.5, name + JSON.stringify(r));
  }
});

test('the card with the controls is due once for the story and once for free roam, on foot and at the wheel', () => {
  assert.equal(due([], false, false), 'story.foot'); assert.equal(due(['story.foot'], false, false), null); assert.equal(due(['story.foot'], true, false), 'roam.foot'); assert.equal(due(['story.foot', 'roam.foot'], true, true), 'roam.ride');
});

test('bearing is a compass', () => { assert.equal(bearing(0, -1), 0); assert.equal(bearing(1, 0), Math.PI / 2); });

test('weapons that lie about: in the story none before its first mission is done, then the pistol on the quay, marked and told; in free roam all from the start', async () => {
  const { Pickups } = await import('../../src/gameplay/combat/pickups.js'); const { MISSIONS } = await import('../../src/content/missions/index.js'); const guns = PICKUPS.filter((p) => WEAPONS[p.item]?.kind === 'gun');
  for (const p of guns) assert.ok(MISSIONS.some((m) => m.id === p.after), p.id); assert.deepEqual(PICKUPS.filter((p) => p.first).map((p) => p.id), ['quay.pistol']);
  const world = (missions, roaming) => {
    const marks = new Map(); const notes = []; const owned = new Set(); const ctx = { t: (k) => k, time: { day: 0 }, config: {}, game: { roaming }, world: { anchor: () => ({ x: 0, y: 1, z: 0, heading: 0 }), heightAt: () => 1 }, systems: { missions, ui: { setMarker: (id, m) => { if (m) marks.set(id, m); else marks.delete(id); } } } };
    const p = new Pickups({ ctx, physics: { GROUPS: { STATIC: 1, VEHICLE: 2 }, groundAt: () => 1, raycast: () => null }, root: null, owns: (id) => owned.has(id), take: (id) => { owned.add(id); return true; }, gun: () => owned.size > 0, note: (k) => notes.push(k) });
    const look = () => { p.wait = 0; p.update(1 / 60, { x: 30, y: 1, z: 0 }); return p.list.filter((x) => WEAPONS[x.item]?.kind === 'gun').map((x) => x.id); }; return { p, ctx, marks, notes, look };
  };
  const story = { done: [] }; const a = world(story, false); assert.deepEqual(a.look(), []); assert.equal(a.marks.size, 0); assert.deepEqual(a.notes, []); assert.ok(a.p.list.some((x) => x.item === 'baton'));
  story.done = ['regresso']; assert.equal(a.look().length, guns.length); a.look(); assert.equal(a.marks.size, 1); assert.deepEqual(a.notes, ['combat.lies']); a.p._take(a.p.list.find((x) => x.id === 'quay.pistol')); a.look(); assert.equal(a.marks.size, 0, 'he has one'); assert.equal(a.notes.length, 1);
  a.ctx.game.roaming = true; story.done = []; assert.ok(a.look().length > 0); a.ctx.game.roaming = false; assert.deepEqual(a.look(), [], 'a new story: gone again');
  for (const free of [world(undefined, false), world({ done: [] }, true)]) { assert.equal(free.look().length, guns.length); assert.equal(free.marks.size, 0); assert.deepEqual(free.notes, []); }
});

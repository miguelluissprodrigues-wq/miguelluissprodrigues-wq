/**
 * Combat on real physics, vehicles, traffic, player, alert and police, in Node on the fixture: aiming and firing by the controls, blows, crimes, tyres, an officer's
 * shots, guards who fight back and give up, gunmen in cars, the hospital, arrest and save. No pictures, no people of `characters`; pedestrians are stand-ins.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PerspectiveCamera } from 'three';
import createPlayer from '../../src/player/index.js';
import createHeat from '../../src/gameplay/heat.js';
import createPolice from '../../src/ai/police/index.js';
import createCombat from '../../src/gameplay/combat/index.js';
import { puncture } from '../../src/ai/police/block.js';
import { HEAT } from '../../src/content/police.js';
import { WEAPONS } from '../../src/content/weapons.js';
import { FakeInput } from '../lib/player-rig.mjs';
import { H, trafficRig } from '../lib/traffic-rig.mjs';

/** With the calls that combat makes on the real one. */
class Input extends FakeInput {
  push() { return () => {}; }
  press(code) { if (code.startsWith('Touch:')) this.held.add(code.slice(6)); }
  release(code) { if (code.startsWith('Touch:') && !this.own?.has(code.slice(6))) this.held.delete(code.slice(6)); }
  addLook(dx, dy) { this.look.dx += dx; this.look.dy += dy; }
}

const r = await trafficRig({ at: [0, 0] }); const { ctx } = r; const input = new Input(); const settings = {};
Object.assign(ctx, {
  input, camera: new PerspectiveCamera(58, 1.78, 0.1, 3000), t: (k) => k,
  game: { phase: 'play', start: { x: 0, z: 0, heading: 0 }, setSubject(fn) { this.subject = fn; }, setCameraOwner(id) { this.cameraOwner = id; }, async teleport(x, z, h, y) { await r.go(x, z); ctx.events.emit('game:teleport', { x, y, z, heading: h }); } },
});
const get0 = ctx.config.get?.bind(ctx.config); ctx.config.get = (k, d) => (k in settings ? settings[k] : get0 ? get0(k, d) : d);
ctx.config.set ??= (k, v) => { settings[k] = v; };
Object.assign(ctx.time, { realDt: H, scale: 1, day: 0 });
const make = async (id, create) => { const s = create(ctx); await s.init(); ctx.systems[id] = s; return s; };
const player = await make('player', createPlayer); const heat = await make('heat', createHeat); const police = await make('police', createPolice); const combat = await make('combat', createCombat);
const ui = { weapon: null, row: null, setWeapon(w) { this.weapon = w; }, setWeapons(l, now) { this.row = [l.map((w) => w.id), now]; } }; ctx.systems.ui = ui;
ctx.debug.cmd['traffic.force'](0);
const told = []; for (const type of ['combat:shot', 'combat:hit', 'combat:down', 'crime', 'heat:change', 'player:hurt', 'ui:notify']) ctx.events.on(type, (e) => told.push([type, e]));
ctx.events.emit('game:ready', {});
after(() => { combat.dispose(); police.dispose(); heat.dispose(); player.dispose(); r.end(); });
const heard = (type) => told.filter(([t]) => t === type).map(([, e]) => e);
const step = (seconds, each = () => {}) => {
  for (let i = 0; i < Math.round(seconds / H); i++) {
    const all = [r.vehicles, player, r.traffic, heat, police, combat];
    r.tick(1, () => { for (const s of all) s.fixedUpdate(H); }, () => r.vehicles.postPhysics(H));
    ctx.time.now += H; for (const s of [player, r.traffic, police, combat]) s.update(H);
    if (!player.vehicle) player.lateUpdate(H); combat.lateUpdate(H); input.edges.clear(); input.look.dx = input.look.dy = 0;
    if (each(i) === false) return true;
  }
  return false;
};
const { roads } = r.world;
const street = (() => { let best = null; for (let e = 0; e < roads.edges.count; e++) { const l = roads.edges.length[e]; if (roads.isPermitted(2 * e + 1) && !(roads.edges.flags[e] & roads.flagMask('circuit', 'bridge', 'private')) && (!best || l > best.l)) best = { e, l }; } return best; })();
const pose = (s) => { const p = roads.lanePoint(2 * street.e, 0, s); return { x: p[0], z: p[1], heading: p[2] }; };
const ahead = (p, d, side = 0) => ({ x: p.x + Math.sin(p.heading) * d + Math.cos(p.heading) * side, z: p.z - Math.cos(p.heading) * d + Math.sin(p.heading) * side });
const tap = (name) => { input.edges.add(name); };
const hold = (name, on = true) => { if (on) { input.edges.add(name); input.held.add(name); } else input.held.delete(name); };

/** On foot in the middle of a straight street, looking along it, nobody about. */
async function scene(s = 60) {
  heat.clear('arrest'); police.forget(); const release = police.suspend('test'); ctx.debug.cmd['police.clear'](); ctx.debug.cmd['combat.clear'](); combat.disarm(player, { all: true });
  input.held.clear(); input.axes = {}; input.device = 'kbm'; if (player.vehicle) { player.leave(); step(2); }
  for (const v of [...r.vehicles.list]) v.despawn(); step(0.1); const p = pose(s); await r.go(p.x, p.z); ctx.debug.cmd['player.place'](p.x, p.z, p.heading); if (player.health <= 0) await player.respawn(p); player.heal(100); heat.clear('arrest'); step(0.4);
  told.length = 0; return { p, release };
}
const dummy = (p, d, side = 0, o = {}) => { const q = ahead(p, d, side); const t = { position: { ...q, y: r.physics.groundAt(q.x, q.z) }, height: 1.78, taken: 0, hits: 0, hurt(n) { this.taken += n; this.hits++; return false; }, ...o }; combat.targets.add(t); return t; };
const settled = async (until) => { for (let i = 0; i < 100 && !until(); i++) { await new Promise((q) => setTimeout(q, 10)); step(H); } };

test('the row: nothing at first, given, chosen by keys, put away, as the display reads it', async () => {
  const { release } = await scene(); assert.equal(combat.armed(player), null); assert.deepEqual(combat.owned(player), []);
  assert.throws(() => combat.give(player, 'cannon'), RangeError); assert.ok(combat.give(player, 'pistol', 30)); assert.equal(combat.armed(player), null, 'into the pocket'); assert.ok(combat.give(player, 'smg')); combat.give(player, 'pistol', 5);
  tap('weaponNext'); step(H); assert.equal(player.armed.id, 'pistol'); assert.deepEqual({ ...player.armed }, { id: 'pistol', clip: 12, reserve: 23 }); assert.deepEqual(ui.row, [['fists', 'pistol', 'smg'], 'pistol']);
  tap('weaponNext'); step(H); assert.equal(combat.armed(player).id, 'smg'); tap('weaponNext'); step(H); assert.equal(player.armed, null); tap('weaponPrev'); step(H); assert.equal(player.armed.id, 'smg'); release();
});

test('aim and fire by the keys: it goes where the middle of the picture lies; a shot from the hip raises it first', async () => {
  const { p, release } = await scene(); const t = dummy(p, 14); combat.give(player, 'pistol', 60); combat.select(player, 'pistol'); step(0.5);
  hold('aim'); step(0.6); const a = player.aim(); ctx.debug.cmd['player.look'](Math.atan2(t.position.x - a.origin.x, a.origin.z - t.position.z), Math.atan2(t.position.y + 1.2 - a.origin.y, 14)); step(0.3);
  { const b = player.aim(); const d = Math.hypot(t.position.x - b.origin.x, t.position.z - b.origin.z); ctx.debug.cmd['player.look'](Math.atan2(t.position.x - b.origin.x, b.origin.z - t.position.z), Math.atan2(t.position.y + 1.2 - b.origin.y, d)); step(0.2); }
  tap('attack'); step(0.2); assert.equal(heard('combat:shot').length, 1); assert.equal(t.hits, 1, 'met'); assert.ok(t.taken > 15 && t.taken < 60); assert.equal(combat.armed(player).clip, 11);
  hold('aim', false); step(0.6); told.length = 0; tap('attack'); step(0.05); assert.equal(heard('combat:shot').length, 0, 'not from the pocket'); step(0.6); assert.equal(heard('combat:shot').length, 1); step(1.2); assert.equal(player.aiming, false, 'lowered again');
  const s = heard('combat:shot')[0]; assert.equal(s.by, player); assert.equal(s.loudness, WEAPONS.pistol.loud); release();
});

test('by touch the button takes the nearest threat, turns to it, fires; the empty clip loads itself', async () => {
  const { p, release } = await scene(); input.device = 'touch'; const near = dummy(p, 12, 4); const far = dummy(p, 25, -4); const friend = dummy(p, 8, 1, { threat: false }); combat.give(player, 'pistol', 40); combat.select(player, 'pistol'); step(0.5);
  hold('attack'); step(2.2); assert.ok(near.hits >= 4, `${near.hits} rounds met the nearest`); assert.equal(friend.hits, 0); assert.equal(far.hits, 0); assert.equal(ctx.debug.cmd['combat.state']().lock.kind, 'target');
  step(4.5); assert.ok(combat.armed(player).reserve < 28 && heard('combat:shot').length > 12, 'went on after loading'); hold('attack', false); step(1.5); assert.equal(player.aiming, false); assert.equal(ctx.debug.cmd['combat.state']().lock, null);
  settings['combat.assist'] = false; near.hits = 0; hold('attack'); step(1); assert.equal(ctx.debug.cmd['combat.state']().lock, null, 'free aim for who wants it'); hold('attack', false); delete settings['combat.assist']; step(1); release();
});

test('in public a shot is `gunfire`, a person hurt an assault, one who stays down worse; the alert hears of it; nobody pays', async () => {
  const { p, release } = await scene(); const q = ahead(p, 6); const ped = { alive: true, state: 'walk', x: q.x, y: r.physics.groundAt(q.x, q.z), z: q.z, height: 1.7, position: null, fled: 0, knock(o) { this.state = 'down'; this.o = o; return true; }, startFlee() { this.fled++; } };
  ped.position = ped; ctx.systems.peds = { list: [ped], threaten() {} }; combat.give(player, 'pistol', 60); combat.select(player, 'pistol'); step(0.5);
  const aimAt = () => { const o = { x: player.position.x, y: player.position.y + 1.42, z: player.position.z }; const d = { x: q.x - o.x, y: ped.y + 1.1 - o.y, z: q.z - o.z }; return d; };
  assert.equal(combat.fire(player, aimAt()).target, ped); assert.deepEqual(heard('crime').map((c) => c.kind), ['assault', 'gunfire']); assert.equal(ped.fled, 1); assert.equal(ped.state, 'walk');
  for (let i = 0; i < 5 && ped.state === 'walk'; i++) { step(0.4); combat.fire(player, aimAt()); }
  assert.equal(ped.state, 'down'); assert.ok(ped.o.stay); assert.ok(heard('crime').some((c) => c.kind === 'killing' && c.victim === ped)); assert.equal(heard('combat:down').length, 1); assert.ok(!told.some(([t]) => t === 'money:change'));
  heat.add('gunfire', { seen: true }); assert.equal(heat.level, 3); delete ctx.systems.peds; release();
});

test('fists: reach and facing decide; three blows are a string and the third fells him; held, the button shoves', async () => {
  const { p, release } = await scene(); const q = ahead(p, 1.1); const man = { alive: true, state: 'walk', x: q.x, y: r.physics.groundAt(q.x, q.z), z: q.z, height: 1.75, falls: [], character: { play() {} }, knock(o) { this.falls.push(o); this.state = 'down'; return true; } }; ctx.systems.peds = { list: [man] };
  const hit = () => { tap('attack'); step(0.5); };
  hit(); assert.equal(heard('combat:hit').length, 1); assert.deepEqual(heard('crime').map((c) => c.kind), ['punch']); hit(); assert.equal(man.falls.length, 0); hit(); assert.equal(man.falls.length, 1); assert.equal(man.falls[0].stay, false, 'he gets up again'); assert.deepEqual(heard('combat:hit').map((h) => h.amount), WEAPONS.fists.hits);
  step(1.5); man.state = 'walk'; told.length = 0; hold('attack'); step(0.9); hold('attack', false); step(0.4); assert.equal(man.falls.length, 2, 'pushed over'); assert.ok(heard('combat:hit').at(-1).amount < 6);
  man.state = 'walk'; const b = ahead(p, -1); Object.assign(man, b); told.length = 0; hit(); assert.equal(heard('combat:hit').length, 0, 'behind him'); Object.assign(man, ahead(p, 2.4)); hit(); assert.equal(heard('combat:hit').length, 0, 'out of reach'); delete ctx.systems.peds; release();
});

test('a tyre without air pulls the car to its side; repaired it runs straight, also after the police strip', async () => {
  const { release } = await scene(20); const drift = (i, also) => {
    const p = pose(15); const car = r.vehicles.spawn('hatch_a', p); r.physics.sync(); step(0.4); const { grip, gripR, brakeG } = car.tuning; const k = car.wheels.map((w) => w.k); if (i !== null) assert.ok(combat.flatten(car, i)); if (also) puncture(car); if (also) { car.repair(); assert.deepEqual([car.tuning.grip, car.tuning.gripR, car.tuning.brakeG, ...car.wheels.map((w) => w.k)], [grip, gripR, brakeG, ...k]); assert.equal(car.flat, null); }
    car.setSpeed(17); car.setInput({ throttle: 0.4, steer: 0, handbrake: 0, brake: 0 }); const h0 = Math.atan2(car.forward.x, -car.forward.z); step(1.6); const f = car.forward; const a = Math.atan2(f.x, -f.z) - h0; car.despawn(); step(0.1); return (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI;
  };
  const none = drift(null); const left = drift(0) - none; const right = drift(1) - none; const mended = drift(0, true) - none;
  assert.ok(left < -4 && right > 4, `left ${left.toFixed(1)}°, right ${right.toFixed(1)}°`); assert.ok(Math.abs(mended) < 1, `${mended}`); release();
});

test('rounds find the tyre they are aimed at, and the bonnet makes it smoke and burn', async () => {
  const { p, release } = await scene(); const q = ahead(p, 9); const car = r.vehicles.spawn('hatch_a', { ...q, heading: p.heading + Math.PI / 2, parked: true }); r.physics.sync(); step(0.3); combat.give(player, 'rifle', 200); combat.select(player, 'rifle'); step(0.5);
  const at = (x, y, z) => { const c = car.body.translation(); const s = Math.sin(p.heading + Math.PI / 2); const k = Math.cos(p.heading + Math.PI / 2); const o = player.position; return { x: c.x + k * x - s * z - o.x, y: c.y + y - (o.y + 1.42), z: c.z + s * x + k * z - o.z }; };
  const w = car.wheels.findIndex((o) => o.x > 0 && o.z < 0); const res = combat.fire(player, at(car.wheels[w].x, 0.28, car.wheels[w].z), { spread: 0 }); assert.equal(res.what, 'tyre', JSON.stringify([res.what, res.distance])); assert.deepEqual(car.flat, [w]);
  for (let i = 0; i < 40 && !ctx.debug.cmd['combat.state']().fires; i++) { step(0.2); if (combat.armed(player).dry) { combat.reload(player); step(2.4); } combat.fire(player, at(0.6, 0.6, -1.5), { spread: 0 }); }
  assert.ok(ctx.debug.cmd['combat.state']().fires === 1 && car.state.health < 0.2); step(6); assert.ok(car.state.wrecked, 'burnt out'); release();
});

test('an officer: given a pistol by the police task, he fires, now and then he meets; taken away at the arrest, the player stands with empty hands', async () => {
  const { p, release } = await scene(); const o = (await import('../../src/ai/police/officer.js')).Officer; const q = ahead(p, 14); const officer = new o({ ctx, physics: r.physics }, 'patrol', { ...q, y: r.physics.groundAt(q.x, q.z), heading: p.heading + Math.PI }); police.officers.push(officer); step(0.1);
  assert.ok(combat.give(officer, 'pistol', 60)); assert.equal(combat.armed(officer).id, 'pistol'); let shots = 0; let met = 0;
  for (let i = 0; i < 40; i++) { const f = combat.fire(officer, player); if (f) { shots++; if (f.target === player) met++; player.heal(100); } step(0.4); officer.shot = 9; if (player.health < 60) player.heal(100); }
  assert.ok(shots > 30 && met > shots * 0.12 && met < shots * 0.75, `${met} of ${shots}`); assert.ok(heard('crime').every((c) => c.by === officer && c.npc)); assert.equal(heat.level, 0, 'his shots are no crime of the player');
  told.length = 0; combat.give(player, 'pistol', 60); combat.select(player, 'pistol'); step(0.5); const d = { x: q.x - player.position.x, y: officer.y + 1.1 - player.position.y - 1.42, z: q.z - player.position.z }; for (let i = 0; i < 8 && !officer.down; i++) { combat.fire(player, d, { spread: 0 }); step(0.4); }
  assert.ok(officer.down); assert.ok(heat.level >= 3); assert.equal(heard('combat:down').length, 1); assert.equal(combat.disarm(player, { all: true }), true); assert.equal(player.armed, null); assert.equal(combat.disarm(player, { all: true }), false); police.officers.splice(police.officers.indexOf(officer), 1); officer.leave(0); release();
});

test('a guard notices, keeps his distance, meets, takes cover or gives up when he is hurt; what he held can be taken', async () => {
  const { p, release } = await scene(); const q = ahead(p, 20); const g = combat.enemies.spawn({ ...q, heading: p.heading + Math.PI, weapon: 'pistol', health: 80 }); const seen = new Set(); let least = 99;
  step(9, () => { seen.add(g.state); if (g.state === 'fight') least = Math.min(least, g.dist); if (player.health < 40) player.heal(100); });
  assert.ok(seen.has('notice') && seen.has('fight'), [...seen].join()); const shots = heard('combat:shot').filter((s) => s.by === g).length; assert.ok(shots >= 5, `${shots} shots`); assert.ok(heard('player:hurt').length >= 1, 'he meets now and then'); assert.ok(heard('player:hurt').length < shots); assert.ok(least > 8, `came to ${least} m`); assert.equal(heat.level, 0);
  combat.damage(g, 62, { source: player, kind: 'shot' }); assert.ok(!heard('crime').some((c) => c.by === player), 'he had begun it'); step(1.5); assert.equal(g.state, 'yield'); assert.equal(combat.armed(g), null); assert.equal(combat.stats().pickups.filter((x) => x.item === 'pistol').length, 1); assert.equal(g.threat, false);
  const w = combat.pickups.list.find((x) => x.item === 'pistol'); ctx.debug.cmd['player.place'](w.x, w.z, 0); step(0.3); assert.equal(player.prompt?.key, 'combat.take'); tap('interact'); step(0.1); assert.equal(combat.armed(player)?.id, 'pistol'); release();
});

test('one who is no guard of theirs is left alone until he strikes; eight at most', async () => {
  const { p, release } = await scene(); const g = combat.enemies.spawn({ ...ahead(p, 7), heading: p.heading + Math.PI, hostile: false }); step(2); assert.equal(g.state, 'guard'); combat.damage(g, 5, { source: player, kind: 'blow' }); step(1); assert.ok(g.threat); assert.ok(heard('crime').some((c) => c.kind === 'punch' && c.by === player));
  for (let i = 0; i < 9; i++) combat.enemies.spawn(ahead(p, 30 + i)); assert.equal(combat.enemies.list.filter((f) => f.alive).length, 8); release();
});

test('from the wheel to the side and ahead, never behind; a gunman in another car does the same', async () => {
  const { p, release } = await scene(); const car = r.vehicles.spawn('sedan_a', p); player.enter(car, { now: true }); step(0.3); input.device = 'touch'; combat.give(player, 'rifle'); combat.select(player, 'rifle'); combat.give(player, 'smg', 90);
  const side = dummy(p, 2, 12); const behind = dummy(p, -9, 1); hold('attack'); step(1.5); hold('attack', false); step(1.5); assert.ok(side.hits > 5, `${side.hits}`); assert.equal(behind.hits, 0); assert.equal(ui.weapon.id, 'smg'); assert.equal(combat.fire(player, { x: -Math.sin(p.heading), y: 0, z: Math.cos(p.heading) }), null);
  const other = r.vehicles.spawn('hatch_a', { ...ahead(p, 2, -9), heading: p.heading }); r.physics.sync(); step(0.2); told.length = 0; combat.gunner(other, { weapon: 'smg' }); step(6, () => { if (player.health < 50) player.heal(100); });
  assert.ok(heard('combat:shot').filter((s) => s.by === other).length > 8); assert.ok(heard('combat:hit').some((h) => h.target === car)); release();
});

test('knocked out: one bill, the hospital, whole again; while the police have him it is not our business', async () => {
  const { release } = await scene(); combat.give(player, 'pistol', 30); const owed = heat.owed; let papers = 0; const { paper } = heat; heat.paper = async (o, then) => { papers++; assert.equal(o.kind, 'hospital'); await then(); };
  combat.damage(player, 400, { kind: 'shot' }); assert.equal(player.health, 0); await settled(() => player.health > 0); assert.equal(papers, 1); assert.equal(heat.owed - owed, HEAT.hospital); assert.equal(player.health, 100); assert.deepEqual(combat.owned(player), ['pistol'], 'he keeps what he had');
  heat.paper = paper; release();
});

test('saved and restored; nonsense in a save is left out', async () => {
  const { release } = await scene(); combat.give(player, 'shotgun', 11); combat.give(player, 'baton'); combat.select(player, 'shotgun'); const data = JSON.parse(JSON.stringify(combat.serialize())); assert.equal(data.v, 1); combat.disarm(player, { all: true });
  combat.deserialize(data); assert.deepEqual(combat.owned(player), ['baton', 'shotgun']); assert.deepEqual({ ...combat.armed(player) }, { id: 'shotgun', clip: 6, reserve: 5 });
  combat.deserialize({ v: 1, weapons: { pistol: [999, -4], cannon: [1, 1], smg: 'x' }, now: 'cannon' }); assert.deepEqual(combat.owned(player), ['pistol']); assert.equal(player.armed, null); combat.select(player, 'pistol'); assert.deepEqual({ ...combat.armed(player) }, { id: 'pistol', clip: 12, reserve: 0 }); assert.throws(() => combat.deserialize({ v: 9 }), /version/); release();
});

test('where he is hit: a leg gives way and he limps, an arm spoils his aim, the head ends it; the events say it all', async () => {
  const { p, release } = await scene(); const make = (side) => combat.enemies.spawn({ ...ahead(p, 16, side), heading: p.heading, hostile: false, weapon: 'pistol' }); const [leg, arm, head] = [make(-3), make(0), make(3)]; step(0.2); told.length = 0;
  assert.equal(combat.damage(leg, 27, { source: player, kind: 'shot', zone: 'leg', dir: { x: 0, y: 0, z: -1 } }), false); assert.ok(leg.lame && leg.knee > 1 && !leg.dead); step(0.5); assert.equal(leg.speed, 0, 'on his knee');
  assert.equal(combat.damage(arm, 27, { source: player, kind: 'shot', zone: 'arm' }), false); assert.ok(arm.maimed && arm.alive);
  assert.equal(combat.damage(head, 27, { source: player, kind: 'shot', zone: 'head' }), true); assert.ok(head.dead); assert.equal(heard('combat:down').at(-1).stay, true);
  const h = heard('combat:hit').find((e) => e.target === leg); for (const k of ['point', 'normal', 'dir']) assert.ok(Number.isFinite(h[k].x + h[k].y + h[k].z), k); assert.ok(h.energy > 0 && h.energy <= 1); assert.equal(h.zone, 'leg'); assert.equal(h.kind, 'shot');
  assert.ok(!combat.stats().fighters.some((f) => f.state === 'gone')); step(20); assert.ok(head.alive, 'the dead lie for a while'); assert.ok(leg.knee <= 0, 'he has got up'); const q = ahead(p, 160); ctx.debug.cmd['player.place'](q.x, q.z, p.heading); step(2); assert.ok(!head.alive, 'far away the town has tidied up'); release();
});

test('the setting: three levels, stored, nothing else is taken', () => {
  combat.setGore('reduced'); assert.equal(ctx.config.get('combat.gore'), 'reduced'); assert.equal(combat.gore, 'reduced'); assert.throws(() => combat.setGore('more'), RangeError); combat.setGore('full');
});

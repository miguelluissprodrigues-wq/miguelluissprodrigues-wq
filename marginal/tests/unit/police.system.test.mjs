/**
 * The two systems on real physics, vehicles, traffic and player, in Node on the fixture: a stop at level 1, flight, an arrest in the car and on foot,
 * who sees what, crimes and witnesses, a taken patrol car, officers struck. No pictures, no people of `characters`.
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PerspectiveCamera } from 'three';
import createPlayer from '../../src/player/index.js';
import createHeat from '../../src/gameplay/heat.js';
import createPolice from '../../src/ai/police/index.js';
import { puncture } from '../../src/ai/police/block.js';
import { arrestMeter, grabMeter } from '../../src/ai/police/pursuit.js';
import { HEAT, POLICE, RESPONSE, TIERS } from '../../src/content/police.js';
import { FakeInput } from '../lib/player-rig.mjs';
import { H, trafficRig } from '../lib/traffic-rig.mjs';

/** Everything in the order of the registry. `econ`: a wallet of the test. */
async function rig({ at = [0, 0], cars = 0, systems = {} } = {}) {
  const r = await trafficRig({ at, systems }); const { ctx } = r;
  const input = new FakeInput(); input.push = () => () => {};
  Object.assign(ctx, {
    input, camera: new PerspectiveCamera(60, 1.78, 0.1, 3000), t: (k) => k,
    game: { phase: 'play', start: { x: at[0], z: at[1], heading: 0 }, setSubject(fn) { this.subject = fn; }, setCameraOwner(id) { this.cameraOwner = id; }, async teleport(x, z, h, y) { await r.go(x, z); ctx.events.emit('game:teleport', { x, y, z, heading: h }); } },
  });
  Object.assign(ctx.time, { realDt: H, scale: 1 });
  const make = async (id, create) => { const s = create(ctx); await s.init(); ctx.systems[id] = s; return s; };
  const player = await make('player', createPlayer); const heat = await make('heat', createHeat); const police = await make('police', createPolice);
  ctx.debug.cmd['traffic.force'](cars);
  const told = []; for (const type of ['heat:change', 'heat:crime', 'heat:report', 'police:order', 'police:arrest', 'police:spawn', 'player:hurt', 'crime']) ctx.events.on(type, (e) => told.push([type, e]));
  ctx.events.emit('game:ready', {});
  const step = (seconds, each = () => {}) => {
    for (let i = 0; i < Math.round(seconds / H); i++) {
      r.tick(1, () => { r.vehicles.fixedUpdate(H); player.fixedUpdate(H); r.traffic.fixedUpdate(H); heat.fixedUpdate(H); police.fixedUpdate(H); }, () => r.vehicles.postPhysics(H));
      ctx.time.now += H; player.update(H); r.traffic.update(H); police.update(H);
      const p = player.position; const h = player.heading; ctx.camera.position.set(p.x - Math.sin(h) * 8, p.y + 3, p.z + Math.cos(h) * 8); ctx.camera.rotation.set(0, -h, 0); ctx.camera.updateMatrixWorld(true);
      input.edges.clear();
      if (each(i) === false) return true;
    }
    return false;
  };
  const kinds = (type) => told.filter(([t]) => t === type).map(([, e]) => e.kind ?? e.level);
  return { ...r, ctx, player, heat, police, input, told, step, kinds, cmd: ctx.debug.cmd, end() { police.dispose(); heat.dispose(); player.dispose(); r.end(); } };
}

const r = await rig(); after(() => r.end());
const { roads } = r.world;
/** A long straight street with two directions, and a pose on it. */
const street = (() => { let best = null; for (let e = 0; e < roads.edges.count; e++) { const l = roads.edges.length[e]; if (roads.isPermitted(2 * e + 1) && !(roads.edges.flags[e] & roads.flagMask('circuit', 'bridge', 'private')) && (!best || l > best.l)) best = { e, l }; } return best; })();
const pose = (s) => { const p = roads.lanePoint(2 * street.e, 0, s); return { x: p[0], z: p[1], heading: p[2] }; };

async function scene({ units = [], s = 70, foot = false } = {}) {
  r.heat.clear('arrest'); r.cmd['police.clear'](); if (r.player.vehicle) { r.player.leave(); r.step(1.5); }
  for (const v of [...r.vehicles.list]) v.despawn();
  r.step(0.1);
  const p = pose(s); await r.go(p.x, p.z);
  let car = null;
  if (foot) r.cmd['player.place'](p.x, p.z, p.heading); else { car = r.vehicles.spawn('hatch_a', p); r.player.enter(car, { now: true }); }
  r.input.axes = {}; r.input.held.clear(); r.step(0.3);
  const list = units.map(([kind, back, turn = 0]) => { const q = pose(s - back); return r.police.spawnUnit(kind, { ...q, heading: q.heading + turn }); });
  r.told.length = 0;
  return { car, units: list, p };
}

/** Until an arrest has put him before the station. */
async function settled() { for (let i = 0; i < 100 && r.heat.level; i++) { await new Promise((q) => setTimeout(q, 20)); r.step(H); } for (let i = 0; i < 5; i++) await new Promise((q) => setTimeout(q, 5)); r.step(0.2); }

test('he stops for the patrol: an officer walks to the door; the first time a word, after that a small fine; never an arrest, and he keeps his weapons', async () => {
  for (const [i, cost] of [[0, 0], [1, HEAT.fines[1]]]) {
    await scene({ units: [['patrol', 15]] });
    let armed = true; r.ctx.systems.combat = { disarm() { armed = false; return true; } };
    const owed = r.heat.owed; const before = r.police.stats().stops; assert.equal(before, i);
    const { say } = r.heat; const lines = []; r.heat.say = (who, key, seconds, vars) => { lines.push([key, vars?.n]); say(who, key, seconds, vars); };
    r.heat.add('speeding', { seen: true });
    let near = Infinity; let bar = 0; let order = null;
    const over = r.step(26, () => { if (r.police.stop) r.police.stop.temper = 'book'; r.police.answer('papers'); for (const o of r.police.officers) near = Math.min(near, o.d); bar = Math.max(bar, r.police.holding); order ??= r.police.stats().order; return r.heat.level > 0; }); delete r.ctx.systems.combat; r.heat.say = say;
    assert.ok(lines.some(([key, n]) => (cost ? key === 'heat.fined' && n === cost : key === 'heat.warned')), 'the sum he reads is the sum he pays'); assert.ok(over, JSON.stringify(r.police.stats())); assert.ok(near < 2.6, `an officer came to ${near.toFixed(1)} m`); assert.ok(order, 'an order'); assert.equal(bar, 0); assert.equal(armed, true); assert.equal(r.told.filter(([t]) => t === 'police:arrest').length, 0);
    assert.equal(r.heat.owed - owed, cost); assert.deepEqual(r.kinds('heat:change'), [1, 0]); assert.equal(r.told.filter(([t]) => t === 'police:order').length, 1);
  }
});

/** He keeps his heading in the world, whatever the camera does. */
const head = (yaw, push = 1, sprint = false) => { const now = r.cmd['player.state']().yaw; r.input.axes.moveY = Math.cos(yaw - now) * push; r.input.axes.moveX = Math.sin(yaw - now) * push; if (sprint) r.input.held.add('sprint'); else r.input.held.delete('sprint'); };
const besides = (kind, x = 1.1, z = 0) => { const p = r.player.position; assert.equal(r.cmd['police.officer'](kind, p.x + x, p.z + z, 0), true); };

test('on foot, one officer: he runs for twenty seconds in the open and is free, running or sprinting', async () => {
  for (const sprint of [false, true]) {
    const { p } = await scene({ foot: true, s: 12 }); const release = r.police.suspend('test'); r.cmd['heat.set'](2, true); besides('foot', 0, 3); r.told.length = 0; let bar = 0; let fell = 0; let d = 0;
    r.step(20, (i) => { if (r.heat.level < 2) r.cmd['heat.set'](2, true); head(p.heading, 1, sprint); if (i > 60) bar = Math.max(bar, r.police.holding); if (r.player.state === 'down') fell++; if (r.police.officers.length) d = r.police.officers[0].d; });
    assert.equal(r.told.filter(([t]) => t === 'police:arrest').length, 0); assert.ok(bar < 0.35, `bar ${bar.toFixed(2)}`); assert.equal(fell, 0, 'one alone does not fell him'); assert.ok(d > 4, `he has shaken him off: ${d.toFixed(1)} m`); r.input.axes = {}; r.input.held.clear(); release();
  }
});

test('on foot: he stops, the bar fills for three seconds, then the arrest; away at two seconds it drains; a blow loosens the hand', async () => {
  await scene({ foot: true }); let release = r.police.suspend('test'); r.cmd['heat.set'](2, true); besides('foot', 1, 0); r.told.length = 0; let began = null; let at = null; let last = 0;
  r.step(9, (i) => { const b = r.police.holding; if (b > 0 && began === null) began = i * H; assert.ok(b - last < 0.02, 'it does not jump'); last = b; if (r.told.some(([t]) => t === 'police:arrest')) { at = i * H; return false; } return true; });
  assert.ok(at !== null && at - began > 2.8 && at - began < 3.4, `${began} ${at}`); release(); await settled();
  const { p } = await scene({ foot: true }); release = r.police.suspend('test'); r.cmd['heat.set'](2, true); besides('foot', 1, 0); r.told.length = 0;
  r.step(9, () => r.police.holding < 0.62); const top = r.police.holding; assert.ok(top > 0.6); r.step(0.9, () => { head(p.heading, 1, true); }); const mid = r.police.holding; assert.ok(mid < top - 0.2, `${top} ${mid}`); r.step(2, () => { head(p.heading, 1, true); }); assert.equal(r.police.holding, 0, 'empty again'); assert.equal(r.told.filter(([t]) => t === 'police:arrest').length, 0); r.input.axes = {}; r.input.held.clear();
  await scene({ foot: true }); r.cmd['heat.set'](2, true); besides('foot', 1, 0); r.step(9, () => r.police.holding < 0.6); const q = r.player.position; const [o] = r.police.officers; const was = o.d; r.ctx.events.emit('player:attack', { armed: false, x: q.x, y: q.y, z: q.z, heading: Math.atan2(o.x - q.x, q.z - o.z) }); assert.ok(r.police.holding < 0.15); r.step(0.5); assert.ok(o.d > was + 0.4, 'he reels'); release();
});

test('two officers hold one who runs into them, and a wall does it for one', () => {
  const G = POLICE.grab; const go = (now, s = 4) => { let m = 0; for (let t = 0; t < s && m < 1; t += H) m = grabMeter(m, now, G, H); return m; };
  assert.equal(go({ near: 1, speed: 3.8 }), 0); assert.equal(go({ near: 2, speed: 3.8 }), 1); assert.equal(go({ near: 2, speed: 6.4 }), 0); assert.equal(go({ near: 1, speed: 0.4 }), 1); assert.ok(Math.abs(go({ near: 2, speed: 0, down: true }, 20) - G.lying) < 1e-9, 'nobody is taken lying down'); assert.equal(go({ near: 2, speed: 0, rising: true }, 3), 0, 'nor while he gets up');
});

test('for a thief a stop is an arrest', async () => {
  const { p } = await scene({ units: [['patrol', 15]] });
  r.heat.add('carTheft', { ...p, seen: true });
  let done = null; r.ctx.events.once('police:arrest', (e) => { done = e; });
  r.step(18, () => !done); assert.deepEqual(done, { level: 1, fine: HEAT.fines[1] });
  await settled();
  assert.equal(r.heat.level, 0); assert.equal(r.player.vehicle, null); assert.ok(r.police.units.every((u) => u.mode === 'patrol'));
});

test('he drives on: level 2 after a while, and they stay with him', async () => {
  const { car, units: [u] } = await scene({ units: [['patrol', 14]], s: 12 });
  r.heat.add('speeding', { seen: true });
  const goal = roads.nearestEdge(...[pose(street.l - 5)].map((q) => [q.x, q.z])[0]);
  r.cmd['vehicles.driveTo'](car.id, goal.x, goal.z, { speed: 60, analogue: true });
  let far = 0;
  const grown = r.step(16, () => { far = Math.max(far, u.d); return r.heat.level < 2 && !(r.player.speed < 1 && r.ctx.time.now % 60 > 59); });
  assert.ok(grown && r.heat.level === 2, `level ${r.heat.level} after ${street.l.toFixed(0)} m of street`); assert.ok(r.kinds('heat:crime').includes('failToStop'));
  assert.ok(far < 45, `${far.toFixed(0)} m behind`);
});

test('at the wheel: boxed in by two, or with an officer at the door, six seconds; one vehicle alone nine; driving empties the bar', () => {
  const A = POLICE.arrest; const time = (now) => { let m = 0; let t = 0; while (m < 1 && t < 30) { m = arrestMeter(m, { speed: 0, units: 0, officers: 0, seen: true, ...now }, A, H); t += H; } return t; };
  for (const [now, seconds] of [[{ units: 2 }, A.seconds], [{ units: 1, officers: 1 }, A.seconds], [{ officers: 1 }, A.seconds], [{ units: 1 }, A.alone]]) assert.ok(Math.abs(time(now) - seconds) < 0.05, JSON.stringify(now));
  assert.ok(A.alone > A.seconds); for (const now of [{}, { units: 2, speed: A.still + 0.1 }, { units: 2, seen: false }]) assert.equal(arrestMeter(0, { speed: 0, units: 0, officers: 0, seen: true, ...now }, A, H), 0); assert.ok(arrestMeter(0.5, { speed: 9, units: 3, officers: 0, seen: true }, A, H) < 0.5);
});

test('at level 2 a car that stands among them is taken, never sooner than the bar says', async () => {
  for (const units of [[['patrol', 13], ['patrol', 22]], [['traffic', 13]]]) {
    await scene({ units }); r.cmd['heat.set'](2, true); let t = 0; let at = null; let began = null; r.ctx.events.once('police:arrest', () => { at = t; }); r.step(25, () => { t += H; if (began === null && r.police.holding > 0) began = t; return at === null; }); await settled();
    assert.ok(at !== null && at < 14, `${units.length}: ${at}`); assert.ok(at - began > POLICE.arrest.seconds - 0.1, `${at} - ${began}`);
  }
  assert.equal(r.heat.level, 0); const a = r.world.anchor('respawn.police'); assert.ok(Math.hypot(r.player.position.x - a.x, r.player.position.z - a.z) < 3);
});

test('knocked down in their hands he is not taken before he stands, and who runs then gets away; who stays is taken', async () => {
  for (const [n, pre] of [[1, 0], [1, 0.41], [2, 0.41], [2, 0.9]]) for (const runs of [true, false]) {
    const { p } = await scene({ foot: true, s: 30 }); const release = r.police.suspend('test'); r.cmd['heat.set'](2, true); besides('foot', 1, 0); if (n > 1) besides('foot', -1, 0); r.told.length = 0;
    r.step(6, () => r.police.holding < pre); r.player.knockDown({ x: Math.sin(p.heading), z: -Math.cos(p.heading) }, { speed: 2.6 }); let up = null; let bar = 0; let at = null; const what = `${n} officers, bar ${pre}, ${runs ? 'runs' : 'stays'}`;
    r.step(9, (i) => { if (runs) head(p.heading, 1, true); if (r.heat.level < 2) r.cmd['heat.set'](2, true); if (up === null && i > 5 && r.player.state === 'foot') { up = i * H; bar = r.police.holding; } if (r.told.some(([t]) => t === 'police:arrest')) { at = i * H; return false; } return true; });
    assert.ok(up !== null && bar <= POLICE.grab.lying + 0.02, `${what}: up ${up}, bar ${bar}`); if (runs) assert.equal(at, null, what); else assert.ok(at > up + 1, `${what}: ${up} ${at}`);
    r.input.axes = {}; r.input.held.clear(); release(); await settled();
  }
});

test('with a weapon in his hand he is told how to end it: from level 2, in sight, standing; not with empty hands, not for ever', async () => {
  await scene({ foot: true }); const release = r.police.suspend('test'); const notes = []; const { notice } = r.heat; r.heat.notice = (o) => { notes.push(o?.kind ?? ''); }; const armed = Object.getOwnPropertyDescriptor(r.player, 'armed');
  const told = (seconds) => { notes.length = 0; r.step(seconds, () => { r.player.heal(); r.cmd['heat.set'](2, true); }); return notes.filter((k) => k === 'armed').length * H; };
  try {
    besides('foot', 0, 14); Object.defineProperty(r.player, 'armed', { value: { id: 'pistol', clip: 12 }, configurable: true, writable: true }); r.cmd['heat.set'](2, true); r.police.officers[0].stand?.();
    assert.ok(told(1) > 0.5); assert.ok(told(14) < POLICE.urge); assert.equal(told(1), 0, 'he has read it'); r.heat.clear('t'); r.step(0.2); r.player.armed = null; assert.equal(told(1), 0);
  } finally { r.heat.notice = notice; if (armed) Object.defineProperty(r.player, 'armed', armed); else delete r.player.armed; release(); }
});

test('on foot: who gives up is not touched; who runs from a hand is struck, never below what leaves him standing', async () => {
  await scene({ foot: true, units: [['patrol', 18]] });
  r.cmd['heat.set'](2, true);
  let taken = false; r.ctx.events.once('police:arrest', () => { taken = true; });
  r.step(20, () => !taken); assert.ok(taken); assert.equal(r.told.filter(([t]) => t === 'player:hurt').length, 0);
  await settled();
  await scene({ foot: true }); r.cmd['heat.set'](2, true);
  const p = r.player.position; r.cmd['police.officer']('foot', p.x + 1.1, p.z, 0); r.player.heal(); r.player.hurt(80); r.told.length = 0;
  let caught = false; r.ctx.events.once('police:arrest', () => { caught = true; });
  let k = 0; r.step(14, (i) => { if (i % 40 === 0) k += 2.2; r.input.held.add('sprint'); const yaw = r.cmd['player.state']().yaw; r.input.axes.moveY = Math.cos(k - yaw); r.input.axes.moveX = Math.sin(k - yaw); return !caught; });
  const blows = r.told.filter(([t, e]) => t === 'player:hurt' && e.cause === 'baton');
  assert.ok(caught || blows.length > 0, 'something came of it'); assert.ok(r.player.health >= 12, JSON.stringify(r.told.filter(([t]) => t === 'player:hurt').map(([, e]) => [e.cause, +e.amount.toFixed(1), e.by?.type ?? e.by?.kind])));
  await settled(); r.input.axes = {}; r.input.held.clear();
});

test('sight: ahead far, behind near, not through houses; another car out of sight is not known', async () => {
  const { units: [u] } = await scene({ units: [['patrol', 60]] });
  u.mode = 'free'; u.stop(); r.step(0.3); assert.equal(r.police.sees, true);
  const q = pose(70 - 60); u.vehicle.setPose(q.x, undefined, q.z, q.heading + Math.PI); r.step(0.3); assert.equal(r.police.sees, false, 'he looks the other way');
  // A house between them: somewhere off the street behind one.
  let hidden = null; for (let a = 0; a < 6.28 && !hidden; a += 0.1) for (let d = 30; d < 70; d += 5) { const p = r.player.position; const x = p.x + Math.sin(a) * d; const z = p.z - Math.cos(a) * d; if (r.physics.raycast({ x: p.x, y: p.y + 1.2, z: p.z }, { x: x - p.x, y: 0.2, z: z - p.z }, d, r.physics.GROUPS.STATIC)?.tag.source === 'building' && r.vehicles.solidAt(x, z) && r.physics.groundAt(x, z, 60) < r.world.heightAt(x, z) + 0.5) { hidden = [x, z, a + Math.PI]; break; } }
  if (hidden) { u.vehicle.setPose(hidden[0], undefined, hidden[1], hidden[2]); r.step(0.3); assert.equal(r.police.sees, false, 'not through a house'); }
  // At level 2, unseen, into another car: at the same distance they do not know him.
  const back = pose(70 - 50); u.vehicle.setPose(back.x, undefined, back.z, back.heading); r.cmd['heat.set'](2, true); r.step(0.3); assert.equal(r.police.sees, true);
  u.vehicle.setPose(back.x, undefined, back.z, back.heading + Math.PI); r.step(0.3);
  const p = pose(74); const other = r.vehicles.spawn('van_a', p); r.player.enter(other, { now: true }); r.step(0.3);
  u.vehicle.setPose(back.x, undefined, back.z, back.heading); r.step(0.3); assert.equal(r.police.sees, false, 'a van nobody has seen him get into');
  const near = pose(74 - 25); u.vehicle.setPose(near.x, undefined, near.z, near.heading); r.step(0.3); assert.equal(r.police.sees, true, 'near enough they see who it is');
});

test('crimes: before a patrol at once; else somebody has to phone; without anybody nobody knows', async () => {
  const { p, units: [u] } = await scene({ units: [['patrol', 20]] });
  u.mode = 'free'; u.stop(); r.step(0.3);
  r.ctx.events.emit('crime', { kind: 'carTheft', severity: 1, x: p.x, z: p.z, witnessed: false }); assert.equal(r.heat.level, 1); assert.equal(r.heat.state, 'seen');
  r.heat.clear('t'); const release = r.police.suspend('test'); r.cmd['police.clear'](); r.step(7);
  r.ctx.events.emit('crime', { kind: 'carTheft', severity: 1, x: p.x, z: p.z, witnessed: false }); r.step(12); assert.equal(r.heat.level, 0, 'nobody saw it');
  r.ctx.events.emit('crime', { kind: 'carjack', severity: 2, x: p.x, z: p.z, witnessed: false }); assert.equal(r.heat.level, 0); r.step(7); assert.equal(r.heat.level, 2, 'the driver phones'); assert.equal(r.heat.state, 'search');
  r.heat.clear('t'); r.step(7);
  r.ctx.events.emit('crime', { kind: 'hitAndRun', severity: 2, x: p.x, z: p.z, witnessed: true, by: {} }); assert.equal(r.heat.level, 2, 'a pedestrian has phoned');
  r.heat.clear('t'); r.step(7);
  for (const [kind, d, level] of [['hitAndRun', 400, 0], ['hitAndRun', 100, 2], ['parkedCar', 60, 0], ['gunfire', 190, 3]]) { r.ctx.events.emit('crime', { kind, severity: 2, x: p.x + d, z: p.z, witnessed: true, by: {} }); assert.equal(r.heat.level, level, `${kind}, ${d} m away when the call is made`); r.heat.clear('t'); r.step(7); }
  r.ctx.events.emit('crime', { kind: 'something new', severity: 2, x: p.x, z: p.z, witnessed: true }); assert.equal(r.heat.level, 2, 'an unknown kind goes by its severity');
  r.heat.clear('t'); release();
});

test('a patrol car: ramming it is level 3, taking it too, and it stays his', async () => {
  const { car, units: [u] } = await scene({ units: [['patrol', -14, 0]] });
  u.mode = 'free'; u.stop(); r.step(0.5);
  for (let i = 0; i < 3; i++) {
    const q = pose(70 + 14 - 11); car.setPose(q.x, undefined, q.z, q.heading); const s = pose(84); u.vehicle.setPose(s.x, undefined, s.z, s.heading); r.step(0.1); car.setSpeed(9); r.step(1.2);
  }
  assert.ok(r.kinds('heat:crime').includes('policeHit'), JSON.stringify(r.kinds('heat:crime'))); assert.equal(r.kinds('heat:crime').at(-1), 'policeRammed'); assert.equal(r.heat.level, 3);
  assert.ok(r.told.some(([t, e]) => t === 'crime' && e.witnessed), 'the street hears of it');
  r.heat.clear('t'); r.player.enter(u.vehicle, { now: true }); r.step(0.5);
  assert.equal(r.police.unitOf(u.vehicle), null); assert.equal(u.vehicle.owner, 'player'); r.input.axes.throttle = 1; r.step(2); r.input.axes.throttle = 0; assert.ok(r.player.speed > 3, 'it obeys him');
});

test('an officer who is struck: punched he answers, run over he lies, and it counts', async () => {
  await scene({ foot: true }); const p = r.player.position;
  r.cmd['police.officer']('foot', p.x + Math.sin(r.player.heading) * 1.2, p.z - Math.cos(r.player.heading) * 1.2, 0); r.step(0.2);
  r.input.edges.add('attack'); r.step(0.1); assert.deepEqual(r.kinds('heat:crime'), ['officerPunch']); assert.equal(r.heat.level, 2);
  const { car } = await scene({}); const q = pose(82); r.cmd['police.officer']('patrol', q.x, q.z, 0); r.step(0.2); car.setSpeed(12); r.step(1.6);
  assert.ok(r.kinds('heat:crime').includes('officerDown')); assert.equal(r.heat.level, 3); assert.equal(r.police.officers[0].down, true);
});

test('knocked out in their hands: still one slip, and everything is given back', async () => {
  // A stand-in for `ui`: slips wait to be signed; the scale of time as the real one does it.
  const slips = []; const { time, systems } = r.ctx;
  systems.ui = { slip: (o) => new Promise((resolve) => { const before = time.scale; time.scale = 0.25; slips.push({ kind: o.kind, sign() { time.scale = before; resolve(() => {}); } }); }), subtitle() {} };
  const wait = async (until) => { for (let i = 0; i < 100 && !until(); i++) { await new Promise((q) => setTimeout(q, 5)); r.step(H); } assert.ok(until()); };
  try {
    await scene({ foot: true, units: [['patrol', 18]] }); r.cmd['heat.set'](2, true); r.player.heal();
    const { hurt } = r.player;                              // the real one: harm that comes past `player.hurt`
    const over = r.police.arrest(); await wait(() => slips.length === 1); assert.equal(r.police.arresting, true);
    // A van at 17 m/s, and blows.
    const p = r.player.position; const h = r.player.heading; const van = r.vehicles.spawn('van_a', { x: p.x - Math.sin(h) * 22, z: p.z + Math.cos(h) * 22, heading: h }); r.step(0.1); van.setSpeed(17); r.step(5);
    r.player.hurt(500); r.player.knockDown({ x: 1, z: 0 }); assert.equal(r.player.health, 100, 'nothing harms him'); assert.equal(r.player.state, 'busy');
    hurt(500); assert.equal(r.player.health, 0); r.step(8); await new Promise((q) => setTimeout(q, 20));
    assert.deepEqual(slips.map((s) => s.kind), ['arrest'], 'no second slip'); assert.equal(r.police.arresting, true);
    slips[0].sign(); await over; r.step(0.3);
    assert.equal(r.police.arresting, false); assert.equal(time.scale, 1); assert.equal(r.player.locked, false); assert.equal(r.player.state, 'foot'); assert.ok(r.player.health >= 60); assert.equal(r.heat.level, 0); assert.equal(r.player.autoRespawn, true); assert.equal(r.player.hurt, hurt);
    const a = r.world.anchor('respawn.police'); assert.ok(Math.hypot(r.player.position.x - a.x, r.player.position.z - a.z) < 3);
    r.cmd['heat.set'](2, true); assert.ok(r.step(12, () => !r.police.units.some((u) => u.mode === 'chase' || u.mode === 'search')), 'they come again'); r.heat.clear('t'); r.cmd['police.clear']();
    // Two slips asked for at once come one after the other.
    slips.length = 0; const done = []; const one = r.heat.paper({ kind: 'arrest', amount: 1, level: 1 }, async () => { done.push(1); }); const two = r.heat.paper({ kind: 'hospital', amount: 1 }, async () => { done.push(2); });
    await wait(() => slips.length === 1); await new Promise((q) => setTimeout(q, 20)); assert.equal(slips.length, 1); slips[0].sign(); await one; await wait(() => slips.length === 2); slips[1].sign(); await two; assert.deepEqual(done, [1, 2]); assert.equal(time.scale, 1);
  } finally { delete systems.ui; time.scale = 1; r.heat.clear('arrest'); }
});

test('with firearms: nobody fires at one who stands with empty hands, near or far; they walk up and take him. Who runs is chased between the shots', async () => {
  const shots = []; r.ctx.systems.combat = { give() {}, fire(by, target) { shots.push({ t: r.ctx.time.now, d: by.d, target }); } };
  try {
    for (const metres of [10, 20, 35]) {
      await scene({ foot: true, s: 60 }); r.cmd['heat.set'](3, true); const q = pose(60 + metres); r.cmd['police.officer']('patrol', q.x, q.z, q.heading + Math.PI); shots.length = 0;
      const release = r.police.suspend('test');
      let t = 0; let taken = null; r.ctx.events.once('police:arrest', () => { taken = t; });
      r.step(30, () => { t += H; return taken === null; }); assert.ok(taken !== null, `from ${metres} m: ${JSON.stringify(r.police.stats().officers)}`); assert.equal(shots.length, 0, `${metres} m`); assert.equal(r.told.filter(([k]) => k === 'player:hurt').length, 0);
      release(); await settled();
    }
    await scene({ foot: true, s: 40 }); r.cmd['heat.set'](3, true); const release = r.police.suspend('test'); const q = pose(12); r.cmd['police.officer']('patrol', q.x, q.z, q.heading); shots.length = 0;
    const yaw = r.cmd['player.state']().yaw; const k = r.player.heading - yaw; r.input.axes.moveY = Math.cos(k); r.input.axes.moveX = Math.sin(k); let far = 0; const from = { ...r.police.officers[0].position };
    r.step(7, () => { far = Math.max(far, r.police.officers[0]?.d ?? 0); }); const o = r.police.officers[0]; r.input.axes = {};
    assert.ok(shots.length >= 2 && shots.length <= 7, `${shots.length} shots at one who runs`); assert.ok(!o || Math.hypot(o.x - from.x, o.z - from.z) > 15, 'he runs after him'); assert.ok(far < 40);
    release();
  } finally { delete r.ctx.systems.combat; r.input.axes = {}; r.heat.clear('arrest'); await settled(); }
});

test('kept away by two: they stay away until both have let go', async () => {
  await scene({}); r.cmd['police.clear'](); const a = r.police.suspend(); const b = r.police.suspend(); r.cmd['heat.set'](2, true);
  b(); b(); r.step(12); assert.equal(r.told.filter(([t]) => t === 'police:spawn').length, 0, 'the first still holds');
  a(); r.cmd['heat.set'](2, true); r.step(12); assert.ok(r.told.some(([t]) => t === 'police:spawn')); r.heat.clear('arrest');
});

test('what is no number is refused', async () => {
  await scene({ foot: true }); const { owed } = r.heat;
  for (const no of [NaN, Infinity, -5, undefined]) assert.throws(() => r.heat.charge(no, 'x'), RangeError);
  assert.throws(() => r.heat.add('crash', { x: NaN, z: 1 }), RangeError); assert.throws(() => r.heat.add('policeHit', { x: 1, z: Infinity }), RangeError); assert.equal(r.heat.owed, owed); assert.equal(r.heat.level, 0);
});

test('spikes: half the grip, until the repair', async () => {
  const { car } = await scene({}); const { grip } = car.tuning;
  puncture(car); assert.ok(car.tuning.grip < grip * 0.7); puncture(car); assert.ok(car.tuning.grip > grip * 0.5, 'once is enough');
  car.repair(); assert.equal(car.tuning.grip, grip); assert.equal(car.punctured, null);
});

test('a unit that comes to a stand on rails is a real vehicle again: who runs into it is stopped, not flung away', async () => {
  const { car, units: [u] } = await scene({ units: [['patrol', -20]], s: 40 }); u.mode = 'free';
  u.vehicle.setRails(true); u.stop(); r.step(0.2); assert.equal(u.vehicle.mode, 'dynamic');
  car.setSpeed(9); let most = 0; r.step(3, () => { const v = car.body.linvel(); const w = u.vehicle.body.linvel(); most = Math.max(most, Math.hypot(v.x, v.y, v.z), Math.hypot(w.x, w.y, w.z)); });
  assert.ok(r.kinds('heat:crime').includes('policeHit'), 'they met'); assert.ok(most < 12, `${most.toFixed(0)} m/s`); r.heat.clear('arrest');
});

test('what they cost: who stands is moved three times a second, a road block comes one thing a tick', async () => {
  await scene({ foot: true, s: 60 }); const q = pose(75); r.cmd['police.officer']('foot', q.x, q.z, 0); const o = r.police.officers.at(-1); r.step(1);
  let moves = 0; const { moveCharacter } = r.physics; r.physics.moveCharacter = (body, ...a) => { if (body === o.body) moves++; return moveCharacter(body, ...a); };
  try {
    r.step(2); assert.ok(moves >= 5 && moves <= 8, `${moves} in two seconds`); assert.equal(o.state, 'stand');
    o.stand(o.heading + 1); r.step(0.8); assert.ok(moves > 12, 'turning he moves'); const { x, z } = o; r.cmd['heat.set'](2, true); r.step(2); assert.ok(Math.hypot(o.x - x, o.z - z) > 3, 'he runs when he is needed'); r.heat.clear('arrest');
  } finally { r.physics.moveCharacter = moveCharacter; }
  await scene({ s: 20 }); r.cmd['heat.set'](4, true); const release = r.police.suspend('test'); r.told.length = 0; const block = r.cmd['police.block'](45);
  if (block) { const b = r.police.blocks.at(-1); let before = b.units.length + b.officers.length; assert.equal(b.units.length, 1); let most = 0; r.step(0.4, () => { const n = b.units.length + b.officers.length; most = Math.max(most, n - before); before = n; }); assert.equal(most, 1, 'one a tick'); assert.ok(b.strip && b.officers.length && !b.todo.length); }
  assert.ok(block, 'a street for a block'); release(); r.heat.clear('arrest'); r.cmd['police.clear']();
});

test('at level 4 both of his likeliest ways out are closed, and the second block is paid for by those who drive after him', async () => {
  let two = 0; let most = 0; const cap = TIERS.high.units[4];
  for (let k = 0; k < 6; k++) {
    const { car } = await scene({ units: [['patrol', 25]], s: 20 }); r.cmd['heat.lock'](4); const driver = r.traffic.spawnScripted(car, { driver: car.driver }); let going = false; let n = k;
    r.step(25, (i) => {
      if (!going) { going = true; n++; const e = roads.nearestEdge(Math.sin(n * 2.4) * 260, Math.cos(n * 2.4) * 260, { connected: true }); driver.driveTo({ x: e.x, z: e.z }, { speed: 60, lawful: false }).then(() => { going = false; }); }
      if (i % 15 === 0) { r.heat.sight(true, r.player.position.x, r.player.position.z); const b = r.police.blocks.filter((q) => !q.exit); most = Math.max(most, b.length); if (b.length === 2) { two++; assert.ok(!b[0].edges.some((e) => b[1].edges.includes(e)), 'two streets, not one twice'); assert.ok(Math.hypot(b[0].x - b[1].x, b[0].z - b[1].z) >= 90); } const chase = r.police.units.filter((u) => u.fit && u.mode === 'chase').length; assert.ok(chase <= cap); }
      return r.police.holding < 0.9 && car.alive && !car.state.wrecked;
    });
    driver.release?.(); r.cmd['heat.lock'](null); await new Promise((q) => setTimeout(q, 0));
  }
  assert.equal(most, 2, `${most} at once`); assert.ok(two > 4, `${two}`); r.heat.clear('arrest'); r.cmd['police.clear']();
});

test('a minute at each level, he on the run: as many vehicles as the level and the tier allow, only the kinds of the level', async () => {
  const cap = TIERS.high.units; let taken = 0;
  for (const level of [1, 2, 3, 4, 5]) {
    let time = 0; let most = 0; let feet = 0; const kinds = new Set(); let ran = 0;
    while (time < 60 - H) {
      const { car } = await scene({ units: [['patrol', 25]], s: 20 }); r.cmd['heat.lock'](level); const { traffic } = r;
      const driver = traffic.spawnScripted(car, { driver: car.driver }); let k = Math.floor(time); let going = false; let still = 0;
      r.step(60 - time, (i) => {
        time += H; ran += r.player.speed * H; still = r.player.speed < 0.5 ? still + H : 0;
        if (!going) { going = true; k++; const a = k * 2.4; const e = roads.nearestEdge(Math.sin(a) * 260, Math.cos(a) * 260, { connected: true }); driver.driveTo({ x: e.x, z: e.z }, { speed: 80, lawful: false }).then(() => { going = false; }); }
        if (i % 15 === 0) { most = Math.max(most, r.police.units.filter((u) => u.fit && (u.mode === 'chase' || u.mode === 'search')).length); feet = Math.max(feet, r.police.officers.length); for (const u of r.police.units) if (u.mode === 'chase') kinds.add(u.kind); r.heat.sight(true, r.player.position.x, r.player.position.z); }
        return r.police.holding < 0.9 && still < 6 && car.alive && !car.state.wrecked;
      });
      if (r.police.holding >= 0.9) taken++;
      driver.release?.(); r.cmd['heat.lock'](null); await new Promise((q) => setTimeout(q, 0));
    }
    assert.ok(time > 59.9 && ran > 200, `${level}: ${ran.toFixed(0)} m`);
    assert.ok(most >= Math.min(level, 3) && most <= cap[level], `${level}: ${most} of ${cap[level]}`); assert.ok(feet <= TIERS.high.officers);
    for (const kind of kinds) assert.ok(RESPONSE[level].units[kind], `${kind} at ${level}`); assert.ok(level < 3 || kinds.size > 1, `${level}: ${[...kinds]}`);
  }
  r.heat.clear('arrest'); assert.ok(taken < 40);
});

/** What traffic gives away comes back to nobody and goes in the end; sirens; what the public calls refuse. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { simRig, trafficRig } from '../lib/traffic-rig.mjs';

const AT = [40, -250];
/** Player and camera to another place, without the tiles behind them going. */
function away(r, x) { r.ctx.stream.focus.x = x; r.ctx.camera.position.x = x; }
const real = (r) => r.sim.agents.filter((a) => a.phys);

test('wrecked, released, or taken and left: a vehicle of the traffic stays while somebody uses it or is near, then it goes', async () => {
  const r = await trafficRig({ at: AT }); const { traffic, vehicles } = r; r.run(8);
  const list = real(r).map((a) => a.phys.vehicle); assert.ok(list.length >= 4, `${list.length} real ones`);
  const [wreck, given, taken, owned] = list;
  wreck.damage(2); r.run(0.1); assert.equal(wreck.owner, null); assert.equal(wreck.driver, null, 'nobody at the wheel of a wreck');
  traffic.release(given); assert.equal(given.driver, null); assert.equal(traffic.agentOf(given), null);
  taken.driver = 'player'; r.ctx.events.emit('player:enterVehicle', { vehicle: taken }); assert.equal(taken.driver, 'player');
  traffic.release(owned); owned.owner = 'mission';
  r.run(2); for (const v of [wreck, given, taken, owned]) assert.ok(v.alive, 'not in front of the player');
  traffic.density(0); away(r, -400); r.run(20);
  assert.equal(wreck.alive, false, 'the wreck'); assert.equal(given.alive, false, 'the released one');
  assert.ok(taken.alive, 'the player sits in it'); assert.ok(owned.alive, 'a mission needs it');
  taken.driver = null; owned.owner = null; r.run(20);
  assert.equal(taken.alive, false, 'left behind'); assert.equal(owned.alive, false, 'no longer needed');
  assert.equal(traffic.stats().loose, 0); assert.equal(vehicles.list.filter((v) => !v.agent && !v.slot).length, 0);
  r.end();
});

test('clearArea twice around a tick, and after somebody else removed a vehicle', async () => {
  const r = await trafficRig({ at: AT }); const { traffic } = r; r.run(8);
  const [a, b, c] = real(r).map((q) => q.phys.vehicle); for (const v of [a, b, c]) traffic.release(v);
  a.despawn(); r.tick(1, () => r.vehicles.fixedUpdate(1 / 60), () => r.vehicles.postPhysics(1 / 60)); assert.equal(a.alive, false);      // without a tick of ours
  assert.ok(traffic.clearArea(...AT, 500) >= 2);
  r.run(1 / 60); assert.equal(traffic.clearArea(...AT, 500), 0);
  assert.ok(!b.alive && !c.alive); assert.equal(traffic.stats().loose, 0);
  r.run(1); const v = real(r)[0]?.phys.vehicle ?? r.vehicles.spawn('hatch_a', { x: 40, z: -248, heading: 1.57 }); traffic.release(v); v.driver = 'player'; traffic._parking.leave(v);
  traffic.clearArea(...AT, 500); assert.ok(v.alive, 'somebody drives it'); r.end();
});

test('a scripted driver keeps the siren, and the others make way for it', async () => {
  const r = await trafficRig({ at: AT }); const { traffic, sim, world } = r; r.run(6);
  const p = world.roads.lanePoint(22, 0, 20, [0, 0, 0]);
  const d = traffic.spawnScripted('police_a', { x: p[0], z: p[1], heading: p[2] }); const q = world.roads.lanePoint(26, 0, 60, [0, 0, 0]);
  d.vehicle.input.lights = { siren: true }; d.driveTo({ x: q[0], z: q[1] }, { speed: 60 });
  let on = 0; let n = 0; let way = 0;
  r.run(15, () => { n++; if (d.vehicle.input.lights?.siren) on++; if (sim.agents.some((a) => a.pull > 0)) way++; });
  assert.equal(on, n, 'on all the time'); assert.equal(d.siren, true); assert.ok(way > 30, `${way} ticks with somebody making way`);
  d.siren = false; way = 0; r.run(3); assert.ok(!d.vehicle.input.lights?.siren); r.run(5, () => { if (sim.agents.some((a) => a.pull > 0)) way++; }); assert.equal(way, 0);
  d.siren = true; d.stop(); r.run(1); assert.equal(d.vehicle.input.lights.siren, true, 'also while he stands');
  r.end();
});

test('after a fright a driver is himself again', async () => {
  const r = await trafficRig({ at: AT }); const { sim } = r; r.run(5);
  r.ctx.events.emit('crime', { kind: 'gunfire', x: AT[0], z: AT[1], severity: 2, witnessed: true });
  const list = sim.agents.filter((a) => a.panic > 0); assert.ok(list.length && list.every((a) => a.bias));
  r.run(24); for (const a of list) if (!a.gone) { assert.ok(a.panic <= 0); assert.equal(a.bias, null); } r.end();
});

test('nonsense is refused at the call', async () => {
  const r = await trafficRig({ at: AT }); const { traffic } = r; r.run(2); const { cars } = traffic.stats();
  assert.throws(() => traffic.clearArea(NaN, 0, 5), RangeError); assert.throws(() => traffic.density(NaN), RangeError); assert.throws(() => traffic.reserve({ x: NaN, r: 5 }), RangeError);
  assert.throws(() => traffic.signalRemaining(999, 0), RangeError); assert.throws(() => traffic.signalState(999, 0), RangeError);
  assert.throws(() => traffic.spawnScripted(null), TypeError); assert.throws(() => traffic.spawnScripted('hatch_a', { x: 1 }), RangeError);
  assert.equal(traffic.density(), 1); assert.equal(traffic.stats().cars, cars);
  const d = traffic.spawnScripted('hatch_a', { x: 60, z: -248, heading: 1.57 });
  for (const f of [() => d.follow(null), () => d.ram(undefined), () => d.driveTo(null)]) assert.throws(f, TypeError);
  assert.throws(() => d.driveTo({ x: 5 }), RangeError); assert.throws(() => d.follow({ x: 1, z: NaN }), RangeError); assert.throws(() => d.driveTo({ x: 0, z: 0 }, { speed: NaN }), RangeError);
  assert.equal(d.order, 'idle');
  const prey = traffic.spawnScripted('hatch_a', { x: 90, z: -248, heading: 1.57 }); const run = d.follow(prey.vehicle); r.run(0.5);
  prey.vehicle.despawn(); r.run(0.2); assert.equal(await run, false, 'his target is gone'); assert.equal(d.order, 'idle');
  d.release(); assert.equal(await d.driveTo({ x: 0, z: 0 }), false); r.end();
});

test('a scripted driver who keeps to the law goes round what stands in his lane, and sees parked cars', async () => {
  const r = await trafficRig({ at: AT }); const { traffic, vehicles, world } = r; traffic.density(0); traffic.clearArea(...AT, 600);
  const p = world.roads.lanePoint(22, 0, 20, [0, 0, 0]); const q = world.roads.lanePoint(22, 0, 100, [0, 0, 0]); const m = world.roads.lanePoint(22, 0, 58, [0, 0, 0]);
  const van = vehicles.spawn('van_a', { x: m[0], z: m[1], heading: m[2], parked: true }); van.owner = 'test';
  const d = traffic.spawnScripted('hatch_a', { x: p[0], z: p[1], heading: p[2] }); let there = null; d.driveTo({ x: q[0], z: q[1] }).then((ok) => { there = ok; });
  let hits = 0; r.ctx.events.on('vehicle:impact', () => { hits++; });
  for (let i = 0; i < 40 && there === null; i++) { r.run(1); await null; }
  assert.equal(there, true, 'he arrives'); assert.equal(hits, 0, 'without a scratch'); assert.ok(van.alive);
  const parked = traffic._parking.order.find((o) => o.full && o.item);
  if (parked) { const out = []; traffic._parking.boxes(parked.slot.x, parked.slot.z, 5, out); assert.ok(out.some((b) => b.x === parked.slot.x && b.hw > 0.3)); }
  r.end();
});

test('who is taken away while he changes lanes leaves no place behind in either', async () => {
  const r = await simRig(); const { sim, net } = r;
  const a = r.put('hatch_a', 18, 1, 60, 8); assert.ok(a);
  assert.ok(sim.change(a, 0), 'changes lanes'); assert.ok(a.ghost);
  const old = net.lane(18, 1); const now = net.lane(18, 0);
  assert.ok(old.occ.length && now.occ.length);
  const b = r.put('hatch_a', 18, 1, 30, 8); assert.ok(b);
  sim.remove(a);
  assert.deepEqual([...old.occ, ...now.occ].map((o) => o.agent), [b], 'only the other one is there');
  r.run(4); assert.ok(b.gone || b.v > 4, `drives on at ${b.v} m/s`);
});

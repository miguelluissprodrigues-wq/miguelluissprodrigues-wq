/** What traffic gives away comes back to nobody and goes in the end; sirens; what the public calls refuse. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { simRig, specOf, trafficRig } from '../lib/traffic-rig.mjs';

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

for (const [behind, passes] of [[1.2, false], [9, true]]) {
  test(`too close to a van to turn out, somebody ${behind} m behind him: he backs up as far as there is room and touches nobody`, async () => {
    const r = await trafficRig({ at: AT }); const { traffic, vehicles, world } = r; traffic.density(0); traffic.clearArea(...AT, 600);
    const on = (s) => { const p = world.roads.lanePoint(22, 0, s, [0, 0, 0]); return { x: p[0], z: p[1], heading: p[2] }; };
    const len = (t) => specOf(t).dims.length;
    const me = 50; const van = vehicles.spawn('van_a', { ...on(me + (len('van_a') + len('hatch_a')) / 2 + 1.5), parked: true }); van.owner = 'test';
    const other = vehicles.spawn('city_a', { ...on(me - (len('city_a') + len('hatch_a')) / 2 - behind), parked: true }); other.owner = 'test';
    const d = traffic.spawnScripted('hatch_a', on(me)); let there = null; const goal = on(100); d.driveTo(goal).then((ok) => { there = ok; });
    let hits = 0; let backed = 0; r.ctx.events.on('vehicle:impact', () => { hits++; });
    for (let i = 0; i < 60 && there === null; i++) { r.run(1, () => { if (d.backing > 0) backed++; }); await null; }
    assert.equal(hits, 0, 'nobody is touched');
    if (passes) { assert.ok(backed > 20, `backed for ${backed} ticks`); assert.equal(there, true, 'he gets past'); } else assert.equal(backed, 0, 'he stays where he is');
    r.end();
  });
}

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

test('nobody drives into a stretch for one while the player comes through it the other way', async () => {
  const run = async (kind) => {
    const r = await simRig(); const { sim, net } = r;
    const lane = net.lane(38, 0); const [z] = lane.zones; assert.ok(z, 'edge 19 has kerb parking');
    const a = r.put('hatch_a', 38, 0, Math.max(6, z.u0 - 20), 7); assert.ok(a);
    const p = lane.track.at(z.u0 + (z.u1 - z.u0) * 0.8, [0, 0, 0, 0]);
    const o = { x: p[0], z: p[1], heading: Math.atan2(p[2], -p[3]) + (kind === 'oncoming' ? Math.PI : 0), vx: 0, vz: 0, hl: 2.1, hw: 0.9, person: false, agent: null, still: true, since: 0, vehicle: { driver: 'player' } };
    if (kind !== 'none') sim.obstacles.push(o);
    const s = () => (a.segs[a.front].seg === lane ? a.X - a.segs[a.front].x0 : Infinity);
    r.run(6); const then = s() > z.u0 + 1; const why = a.gates.find((g) => g.kind === 'zone')?.deny;
    sim.obstacles.length = 0; r.run(10); return { then, why, after: s() > z.u0 + 1 };
  };
  const met = await run('oncoming'); assert.equal(met.then, false, 'he waits before it'); assert.equal(met.why, 'zone'); assert.ok(met.after, 'and goes when it is free');
  assert.equal((await run('none')).then, true); assert.equal((await run('along')).then, true, 'behind him he may');
});

test('a scooter that was spun round turns at walking pace: it does not ride at those who follow', async () => {
  const run = async (turn) => {
    const r = await trafficRig({ at: AT }); const { traffic, sim, vehicles, world } = r; traffic.density(0); traffic.clearArea(...AT, 600); r.run(0.5);
    const lane = sim.net.lane(22, 0); const b = sim.add(specOf('hatch_a'), lane, 24, 5); const a = sim.add(specOf('scooter_a'), lane, 46, 5); assert.ok(a && b);
    r.run(1); assert.ok(a.phys && b.phys, 'real ones'); assert.ok(vehicles && world);
    const { vehicle } = a.phys; const { x, y, z, heading } = a.body; vehicle.setPose(x, undefined, z, heading + turn); vehicle.setSpeed(0); assert.ok(Number.isFinite(y));
    let fast = 0; let hits = 0; r.ctx.events.on('vehicle:impact', ({ vehicle: v, other }) => { if (v.agent && other.entity?.agent) hits++; });
    r.run(20, () => { if (!a.gone && a.phys && Math.abs(a.yaw) > 1.4) fast = Math.max(fast, vehicle.state.speed); });
    const out = { fast, hits, straight: a.gone || Math.abs(a.yaw) < 0.4 }; r.end(); return out;
  };
  for (const turn of [Math.PI * 0.95, -2, 2.4]) { const o = await run(turn); assert.equal(o.hits, 0); assert.ok(o.fast < 2, `${o.fast} m/s the wrong way`); assert.ok(o.straight, 'he is on his way again'); }
});

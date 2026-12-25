/** Something stands in the street: drivers get past it wherever there is space, and nobody gets hurt. Directed edges are those of the fixture. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { boxesOverlap } from '../../src/ai/traffic/track.js';
import { backUp, latAt, profile, slopeAt } from '../../src/ai/traffic/passing.js';
import { H, simRig, specOf, trafficRig } from '../lib/traffic-rig.mjs';

/** A van that stands on lane k of `de`, `s` metres along it and `lat` beside its middle: an entry of `sim.obstacles`. */
function stand(r, de, k, s, lat = 0) {
  const p = [0, 0, 0, 0]; r.net.lane(de, k).track.at(s, p);
  const o = { x: p[0] - p[3] * lat, z: p[1] + p[2] * lat, heading: Math.atan2(p[2], -p[3]), vx: 0, vz: 0, hl: 2.4, hw: 0.95, person: false, agent: null, vehicle: null, still: true };
  r.sim.obstacles.push(o);
  return o;
}
/** How far the rear bumper is past the far end of it, m, along its own heading. */
function past(sim, a, o) { const b = sim._box(a, {}); return (b.x - o.x) * Math.sin(o.heading) - (b.z - o.z) * Math.cos(o.heading) - a.L / 2 - o.hl; }
const touches = (sim, a, o) => boxesOverlap(sim._box(a, {}), { x: o.x, z: o.z, s: Math.sin(o.heading), c: Math.cos(o.heading), hl: o.hl, hw: o.hw });
/** Run until he is past; s, or Infinity. Fails when he touches it. */
function pass(r, a, o, most = 60) {
  let t = Infinity;
  r.run(most, (_, i) => { assert.ok(!touches(r.sim, a, o), 'touched it'); assert.equal(r.sim.collisions(0).length, 0); if (past(r.sim, a, o) > 1) { t = i * H; return false; } return true; });
  return t;
}
/** A driver who has already come to a stand `gap` metres behind it. */
function behind(r, type, de, k, s, gap) { const a = r.put(type, de, k, s - 2.4 - gap, 0); assert.ok(a, 'room to put him'); return a; }

test('the line beside a lane has no step and no kink', () => {
  const p = Object.assign(profile(), { x0: 10, x1: 16, l0: 0, l1: -2.4, y0: 25, y1: 34, l2: 0 });
  let last = 0;
  for (let x = 5; x < 40; x += 0.05) {
    const l = latAt(p, x); assert.ok(Math.abs(l - last) < 0.05); last = l;
    assert.ok(Math.abs((latAt(p, x + 1e-4) - latAt(p, x - 1e-4)) / 2e-4 - slopeAt(p, x)) < 0.01, `slope at ${x}`);
  }
  assert.equal(latAt(p, 20), -2.4); assert.equal(latAt(p, 35), 0);
});

for (const [name, de, k] of [['two lanes each his way', 18, 0], ['two lanes, the right one', 18, 1], ['two-way road', 22, 0], ['narrow two-way street', 32, 0]]) {
  test(`${name}: past a standing van, from afar and from a stand close behind it`, async () => {
    let r = await simRig(); let o = stand(r, de, k, 90);
    const a = r.put('hatch_a', de, k, 40, 8); assert.ok(a);
    const t = pass(r, a, o); assert.ok(t < 30, `took ${t} s`);
    for (const gap of [5, 3.9, 2.6]) {
      r = await simRig(); o = stand(r, de, k, 90);
      const b = behind(r, 'hatch_a', de, k, 90, gap);
      const u = pass(r, b, o); assert.ok(u < 30, `${gap} m behind it: ${u} s`);
      r.run(15); assert.ok(b.gone || (b.lat === 0 && !b.bypass), 'back on his line'); assert.equal(b.blocks.length, 0);
    }
  });
}

test('too close to get out: he backs up first, but not into somebody', async () => {
  const r = await simRig(); const o = stand(r, 22, 0, 90); const a = behind(r, 'sedan_a', 22, 0, 90, 1.2);
  const from = a.X; let back = 0; let t = Infinity;
  r.run(40, (sim, i) => { back = Math.max(back, from - a.X); assert.ok(!touches(sim, a, o)); if (past(sim, a, o) > 1) { t = i * H; return false; } return true; });
  assert.ok(back > 1, `went back ${back} m`); assert.ok(t < 30, `${t} s`);
  const q = await simRig(); const van = stand(q, 22, 0, 90); const b = behind(q, 'sedan_a', 22, 0, 90, 1.2); const c = q.put('hatch_a', 22, 0, b.X - b.L - 2.1, 0); assert.ok(c);
  q.run(30, (sim) => { assert.equal(sim.collisions(0).length, 0); assert.ok(!touches(sim, b, van)); });
});

test('long vehicles get past as well', async () => {
  for (const type of ['minibus_a', 'bus_a']) {
    const r = await simRig(); const o = stand(r, 22, 0, 110); const a = r.put(type, 22, 0, 50, 8); assert.ok(a);
    const t = pass(r, a, o); assert.ok(t < 35, `${type}: ${t} s`);
    const q = await simRig(); const p = stand(q, 22, 0, 110); const b = behind(q, type, 22, 0, 110, 4);
    const u = pass(q, b, p); assert.ok(u < 45, `${type} from 4 m: ${u} s`);
  }
});

test('nobody overtakes into the lane where something stands', async () => {
  const r = await simRig(); const o = stand(r, 18, 0, 150); const slow = r.put('van_a', 18, 1, 60, 4); const a = r.put('hatch_a', 18, 1, 35, 9); assert.ok(slow && a);
  r.run(25, (sim) => { if (!slow.gone) slow.v = Math.min(slow.v, 4); for (const q of [a, slow]) if (!q.gone) assert.ok(!touches(sim, q, o)); if (!a.gone && a.segs[a.front].seg === r.net.lane(18, 0)) assert.ok(a.a > -6, 'saw it too late'); });
});

test('nobody pulls out in front of the player who comes up in the next lane', async () => {
  for (const [back, v, may] of [[3, 12, false], [8, 12, false], [14, 12, false], [25, 12, false], [55, 12, true], [8, 0, true], [-20, 12, true]]) {
    const r = await simRig(); const a = r.put('hatch_a', 18, 1, 90, 6); assert.ok(a);
    const p = [0, 0, 0, 0]; r.net.lane(18, 0).track.at(90 - a.L - back - 2.1, p);
    r.sim.obstacles.push({ x: p[0], z: p[1], heading: Math.atan2(p[2], -p[3]), vx: v * p[2], vz: v * p[3], hl: 2.1, hw: 0.9, person: false, agent: null, vehicle: null, still: false });
    assert.equal(r.sim.change(a, 0), may, `${back} m behind him at ${v} m/s`);
  }
});

test('one lane: past it where the street is wide enough beside it, else he waits', async () => {
  let r = await simRig(); let o = stand(r, 42, 0, 90, 1.35); let a = r.put('hatch_a', 42, 0, 40, 8);
  assert.ok(pass(r, a, o) < 30, 'half on the kerb leaves space');
  r = await simRig(); o = stand(r, 42, 0, 90); a = r.put('hatch_a', 42, 0, 40, 8);
  r.run(40, (sim) => { assert.ok(!touches(sim, a, o)); }); assert.ok(past(r.sim, a, o) < -5, 'no space, no miracle');
  assert.ok(r.sim.avoid.get(21) > r.sim.time, 'others are told to go another way');
  r.sim.obstacles.length = 0; r.run(15); assert.ok(a.v > 2 || a.X > 100, 'drives on when it is gone');
});

test('two-way road: he waits for those who come, and in the end somebody lets him through', async () => {
  const r = await simRig({ seed: 5 }); const o = stand(r, 22, 0, 110); const a = behind(r, 'hatch_a', 22, 0, 110, 4);
  const lane = r.net.lane(23, 0); let t = Infinity; let met = 0; let n = 0;
  r.run(90, (sim, i) => {
    if (sim.agents.length < 40 && i % 90 === 0 && r.put(i % 180 ? 'hatch_a' : 'suv_a', 23, 0, 6, 8)) n++;      // one every 1.5 s
    assert.equal(sim.collisions(0).length, 0); assert.ok(!touches(sim, a, o));
    for (const { agent: q, x0 } of lane.occ) if (Math.abs(lane.len - (q.X - x0) - 110) < 6) { met++; if (a.lat < -1.5) assert.ok(past(sim, a, o) > -2 || q.v < 1 || lane.len - (q.X - x0) < 106, 'two in one lane'); }
    if (past(sim, a, o) > 1) { t = i * H; return false; }
    return true;
  });
  assert.ok(n > 5 && met > 0, 'there was traffic'); assert.ok(t < 60, `${t} s`);
  r.run(20); assert.ok(r.sim.agents.every((q) => q.reason !== 'let'), 'and it flows again'); assert.equal(lane.blocks.length, 0);
});

test('behind a vehicle that waits at a red lamp he waits too', async () => {
  const r = await simRig(); const lane = r.net.lane(18, 1); const { sig } = r.net.movesOf(lane)[0]; assert.ok(sig >= 0);
  const lamp = () => r.signals.state(sig >> 2, sig & 3);
  r.run(80, () => lamp() !== 'red'); assert.equal(lamp(), 'red');
  stand(r, 18, 1, lane.len - 3); const a = behind(r, 'hatch_a', 18, 1, lane.len - 3, 4);
  r.run(60, () => { if (lamp() !== 'red') return false; assert.ok(a.lat === 0 && !a.bypass && !a.ghost, 'queue jumper'); return true; });
});

test('a queue behind a standing van dissolves', async () => {
  const r = await simRig(); const o = stand(r, 22, 0, 150); const list = [];
  for (let i = 0; i < 6; i++) { const a = r.put(i % 2 ? 'hatch_a' : 'van_a', 22, 0, 143 - i * 9, 0); assert.ok(a); list.push(a); }
  r.run(90, (sim) => { assert.equal(sim.collisions(0).length, 0); for (const a of list) if (!a.gone) assert.ok(!touches(sim, a, o)); });
  assert.ok(list.every((a) => a.gone || a.segs[a.front].seg !== r.net.lane(22, 0) || past(r.sim, a, o) > 0), 'all of them past');
});

test('with real vehicles: past a van that the player left in the street', async () => {
  for (const [de, k] of [[18, 1], [22, 0]]) {
    const at = de === 18 ? [-285, -250] : [167, -250];
    const r = await trafficRig({ at }); const { sim, traffic, vehicles } = r; const net = traffic._net;
    traffic.density(0); traffic.clearArea(0, 0, 3000);
    const lane = net.lane(de, k); const p = [0, 0, 0, 0]; lane.track.at(lane.len * 0.5, p);
    const van = vehicles.spawn('van_a', { x: p[0], z: p[1], heading: Math.atan2(p[2], -p[3]), parked: true }); r.run(1);
    const a = sim.add(specOf('hatch_a'), lane, lane.len * 0.5 - 45, 8); assert.ok(a); a.look = { seed: 1, color: '#ffffff', plate: 'CS·0001' };
    let t = Infinity; let real = false; r.heard.length = 0;
    r.run(45, (i) => { real ||= Boolean(a.phys); if (a.gone) return false; const b = sim._box(a, {}); if ((b.x - p[0]) * p[2] + (b.z - p[1]) * p[3] > 6) { t = i * H; return false; } return true; });
    assert.ok(real, 'was a real vehicle'); assert.ok(t < 30, `${t} s on ${de}`); assert.equal(van.state.health, 1);
    assert.equal(r.heard.filter(([e]) => e === 'vehicle:impact').length, 0); r.end();
  }
});

test('he does not back up into the way of somebody who is still coming', async () => {
  for (const [away, v, may] of [[7, 5, false], [9, 6, false], [30, 3, true]]) {
    const r = await simRig(); stand(r, 22, 0, 90); const a = behind(r, 'sedan_a', 22, 0, 90, 1.2);
    const b = r.put('hatch_a', 22, 0, a.X - a.L - away, 0); assert.ok(b); b.v = v;
    a.ahead = null;
    assert.equal(backUp(r.sim, a, 4), may, `somebody ${away} m behind him at ${v} m/s`);
  }
});

test('somebody whose vehicle stands beside its line, in the way of those who come: they see it where it is', async () => {
  const r = await trafficRig({ at: [167, -250] }); const { sim, traffic } = r;
  traffic.density(0); traffic.clearArea(0, 0, 3000);
  const net = traffic._net; const p = [0, 0, 0, 0];
  const put = (type, de, s, v) => { const lane = net.lane(de, 0); const a = sim.add(specOf(type), lane, s, v); assert.ok(a, `room on ${de}`); a.look = { color: 0xffffff, plate: 'CS·0000', seed: 1 }; return a; };
  const lane = net.lane(22, 0); const a = put('suv_a', 22, lane.len * 0.5, 0); a.halt = 1e3;
  r.run(1); assert.ok(a.phys, 'has a body');
  lane.track.at(lane.len * 0.5 - a.L / 2, p); const { vehicle } = a.phys; const at = vehicle.body.translation();
  vehicle.setPose(at.x + p[3] * 1.7, undefined, at.z - p[2] * 1.7, a.body.heading);            // to the left, over the middle of the street
  const b = put('hatch_a', 23, 12, 7); let touched = 0; let closest = Infinity;
  r.run(25, () => { if (a.gone || b.gone) return false; closest = Math.min(closest, Math.hypot(sim._box(a).x - sim._box(b).x, sim._box(a).z - sim._box(b).z)); touched += sim.collisions(0).length; return true; });
  assert.ok(Math.abs(a.gone ? 9 : a.off) > 1, `stands ${a.off} m beside his line`);
  assert.ok(closest < 12, `came within ${closest} m`); assert.equal(touched, 0);
  assert.equal(r.heard.filter(([t, e]) => t === 'vehicle:impact' && e.other.kind === 'vehicle').length, 0);
  r.end();
});

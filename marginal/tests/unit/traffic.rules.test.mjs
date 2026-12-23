/** The drivers at the fixture's junctions: every kind of control, queues, crossings, parked cars. Directed edges are those of the fixture. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { H, simRig } from '../lib/traffic-rig.mjs';

const people = new Map();
const fresh = (o) => simRig({ crossing: (i) => people.get(i) ?? 0, ...o });
/** Take a certain way on at the next junction. */
function send(r, agent, to) {
  agent.bias = (m) => (m.to.de === to ? 1 : 0);
  const { seg } = r.where(agent);
  if (r.net.movesOf(seg).some((m) => m.to.de === to) && !agent.segs.some((p) => p.seg.de === to)) for (let i = 0; i < 50 && agent.segs[agent.front + 1].seg.to.de !== to; i++) assert.ok(r.sim.reroute(agent));
  assert.equal(agent.segs[agent.front + 1].seg.to.de, to);
  agent.bias = null;
}
/** Metres of the front bumper past the waiting line at the end of the lane it started on; negative before it. */
function past(agent) { const g = agent.line ??= agent.gates.find((q) => q.kind === 'move'); return agent.X - g.d; }

test('a platoon behind a leader who brakes hard keeps its gaps', async () => {
  const r = await fresh(); const { sim } = r;
  const lane = r.net.lane(22, 0);
  const cars = ['bus_a', 'hatch_a', 'scooter_a', 'van_a', 'sedan_a', 'city_a', 'suv_a', 'minibus_a'];
  let s = lane.len - 20; const list = [];
  for (const type of cars) { const a = r.put(type, 22, 0, s, 8); assert.ok(a, type); list.push(a); s -= a.L + 14; }
  const [lead] = list; const brake = () => { if (sim.time % 14 > 8) { lead.a = -7; } };
  let least = Infinity;
  r.run(180, () => {
    brake();
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]; const b = list[i]; if (a.gone || b.gone) continue;
      const p = r.where(a); const q = r.where(b);
      if (p.seg === q.seg) least = Math.min(least, p.s - a.L - q.s);
    }
    assert.equal(sim.collisions(0).length, 0);
  });
  assert.ok(least > 0.5 && least < 12, `smallest gap ${least}`);
});

test('stop sign: a full stop at the line, then on', async () => {
  const r = await fresh(); const a = r.put('hatch_a', 32, 0, -45, 8);
  let stopped = Infinity;
  r.run(60, () => { if (a.v < 0.05) stopped = Math.min(stopped, Math.abs(past(a))); if (past(a) > 0.2) { assert.ok(stopped < 1.5, `stood ${stopped} m from the line`); return false; } return true; });
  assert.ok(past(a) > 0, 'went on');
});

test('give way: rolls through when it is free, waits for a gap when it is not', async () => {
  let r = await fresh(); let a = r.put('hatch_a', 31, 0, -45, 8); let slow = 99;
  r.run(60, () => { slow = Math.min(slow, a.v); return past(a) < 1; });
  assert.ok(slow > 1.5, `down to ${slow} m/s though nobody comes`);

  r = await fresh(); a = r.put('hatch_a', 31, 0, -25, 6); send(r, a, 3);        // left, across both directions
  for (let i = 0; i < 6; i++) { const b = r.put('sedan_a', 2, 0, -8 - 24 * i, 8); assert.ok(b); b.main = true; }
  let waited = 0; const braked = [];
  r.run(80, (sim) => {
    if (a.v < 0.1 && past(a) < 0) waited += H;
    if (past(a) > 2 && past(a) < 14) for (const o of sim.agents) if (o.main && r.where(o).seg.de === 2) braked.push(o.a);
    assert.equal(sim.collisions(0).length, 0);
  });
  assert.ok(waited > 2, `waited ${waited} s`);
  assert.ok(Math.min(0, ...braked) > -4, 'nobody on the main road had to brake hard for him');
});

test('without signs the vehicle from the right goes first', async () => {
  // Junction n2: 36 comes from the west, 41 from the north, 38 from the south. For 36 the south is on the right, for 41 the west.
  const order = async (first, second) => {
    const r = await fresh(); const a = r.put('hatch_a', first, 0, -40, 8); const b = r.put('hatch_a', second, 0, -40, 8); a.v = b.v = 8;
    const exit = (de) => r.net.movesOf(r.net.lane(de, 0)); // ways that cross each other
    let pair = null;
    let best = -1;
    for (const m of exit(first)) for (const o of exit(second)) { const k = m.through + o.through; if (k > best && r.net.conflict(m, o)) { best = k; pair = [m.to.de, o.to.de]; } }
    send(r, a, pair[0]); send(r, b, pair[1]);
    const went = [];
    r.run(40, (sim) => { assert.equal(sim.collisions(0).length, 0); for (const x of [a, b]) if (past(x) > 0.5 && !went.includes(x)) went.push(x); return went.length < 2; });
    return went[0] === a ? first : second;
  };
  assert.equal(await order(36, 38), 38);
  assert.equal(await order(38, 36), 38);
  assert.equal(await order(41, 36), 36);
});

test('roundabout: entered only when clear, driven anticlockwise, left with the right indicator', async () => {
  const r = await fresh({ seed: 9 }); const { sim, world } = r;
  const c = [-160, 160]; const P = [0, 0, 0, 0]; const inside = new Map();
  let entered = 0; let turned = 0; let lit = 0; let left = 0;
  r.run(420, (_, i) => {
    if (i % 60 === 0) for (const de of [0, 3, 13]) if (sim.agents.length < 16) r.put(i % 180 ? 'hatch_a' : 'van_a', de, 0, 30, 8);
    for (const a of sim.agents) {
      sim.point(a, a.X, P); const d = Math.hypot(P[0] - c[0], P[1] - c[1]); const { seg } = r.where(a);
      const angle = Math.atan2(P[0] - c[0], c[1] - P[1]);
      if (seg.kind === 'move' && seg.ring && !inside.has(a)) {
        entered++;
        if (seg.from.control === world.ids.control.roundabout) for (const h of seg.cluster.holders) if (h.agent !== a && h.gate.seg.from !== seg.from) {
          const k = r.net.conflict(seg, h.gate.seg); if (!k) continue;
          assert.ok(!(h.agent.X - h.gate.x0 > k[2] - 1 && h.agent.X - h.agent.L - h.gate.x0 < k[3] - 6 && k[0] < 1), 'drove in on somebody');
        }
      }
      if (seg.ring && d < 17) {
        const was = inside.get(a);
        if (was !== undefined && a.v > 1) { const turn = Math.atan2(Math.sin(angle - was), Math.cos(angle - was)); if (Math.abs(turn) > 1e-3) { assert.ok(turn < 0.02, 'clockwise'); turned++; } }
        inside.set(a, angle);
      } else inside.delete(a);
      if (seg.out && a.X - a.segs[a.front].x0 < 1 && a.v > 1) { left++; if (a.blinkR) lit++; }
    }
    assert.equal(sim.collisions(0).length, 0);
  });
  assert.ok(entered > 40 && turned > 1000, `${entered} ${turned}`);
  if (left) assert.ok(lit / left > 0.9, `${lit} of ${left} with the indicator`);
});

test('signals: nobody passes the line on red, on amber only who could not stop', async () => {
  const r = await fresh({ seed: 4 }); const { sim, signals } = r; const before = new Map(); let through = 0; let amber = 0; const since = new Map();
  r.run(600, (_, i) => {
    if (i % 90 === 0) for (const [de, k] of [[14, 0], [18, 0], [18, 1], [21, 0]]) r.put(['hatch_a', 'bus_a', 'moto_a', 'suv_a'][(i / 90) % 4], de, k, 25, 8);
    for (const a of sim.agents) {
      const g = a.gates.find((q) => q.kind === 'move' && q.seg.sig >= 0) ?? before.get(a)?.g; if (!g) continue;
      const lamp = signals.state(g.seg.sig >> 2, g.seg.sig & 3); const d = g.d - a.X;
      const was = before.get(a);
      if (was && was.g === g && was.d > 0 && d <= 0) {
        through++;
        assert.notEqual(lamp, 'red', `${a.type} at ${a.v.toFixed(1)} m/s`);
        if (lamp === 'amber') { amber++; const s = since.get(a); assert.ok((s.v * s.v) / 5.2 > s.d - 1.2, `could have stopped: ${s.v} m/s, ${s.d} m`); }
      }
      if (lamp !== 'amber') since.delete(a); else if (!since.has(a)) since.set(a, { v: a.v, d });
      before.set(a, { g, d });
    }
    assert.equal(sim.collisions(0).length, 0);
  });
  assert.ok(through > 100, `${through} through, ${amber} on amber`);
});

test('crossings: the driver waits for somebody on them and at a red lamp', async () => {
  const r = await fresh(); const lane = r.net.lane(2, 0);
  const zebra = lane.stops.find((s) => s.signal < 0); const lamp = lane.stops.find((s) => s.signal >= 0);
  assert.ok(zebra && lamp, 'the fixture has both');
  people.set(zebra.crossing, 1);
  const a = r.put('hatch_a', 2, 0, Math.max(6, zebra.at - 45), 10);
  let nose = -99;
  r.run(15, () => { const { seg, s } = r.where(a); if (seg === lane) nose = Math.max(nose, s); });
  assert.ok(nose < zebra.at - 2 && nose > zebra.at - 6, `stood ${zebra.at - nose} m before it`); assert.equal(a.v, 0);
  people.clear();
  let red = 0;
  r.run(120, (sim) => {
    const { seg, s } = r.where(a); if (seg !== lane) return false;
    if (sim.signals.state(lamp.signal, 0) === 'red' && s < lamp.at && a.v < 0.1) red++;
    if (sim.signals.state(lamp.signal, 0) === 'red' && a.v > 2) assert.ok(!(s > lamp.at - 2 && s < lamp.at), 'over a red crossing');
    return true;
  });
  assert.notEqual(r.where(a).seg, lane, 'went on');
});

test('a street with parked cars is one shared lane', async () => {
  const r = await fresh(); const { net, sim } = r; const lane = net.lane(38, 0);
  assert.ok(lane.zones.length, 'edge 19 has kerb parking');
  // Two at once from both ends, again and again; the fixture's other direction is a dead end, so its driver is put there by hand.
  const z = lane.zones[0]; const other = net.lane(39, 0); assert.ok(other); const back = other.zones.find((q) => q.zone === z.zone); assert.ok(back);
  const a = r.put('hatch_a', 38, 0, Math.max(6, z.u0 - 20), 7); const b = r.put('sedan_a', 39, 0, Math.max(6.5, back.u0 - 14), 7);
  assert.ok(a && b);
  let both = 0;
  r.run(90, () => {
    const inA = !a.gone && r.where(a).seg === lane && r.where(a).s > z.u0 && r.where(a).s - a.L < z.u1;
    const inB = !b.gone && r.where(b).seg === other && r.where(b).s > back.u0 && r.where(b).s - b.L < back.u1;
    if (inA && inB) both++;
    assert.equal(sim.collisions(0).length, 0);
  });
  assert.equal(both, 0);
});

test('a bus stops at its stops', async () => {
  const r = await fresh(); const lane = r.net.lane(2, 0); const [at] = lane.bus; assert.ok(at > 0);
  const a = r.put('bus_a', 2, 0, Math.max(12, at - 40), 8); let stood = 0;
  r.run(60, () => { if (a.v < 0.05 && a.dwell > 0) { stood += H; const { s } = r.where(a); assert.ok(Math.abs(s - a.L / 2 - at) < 4, 'beside the stop'); } });
  assert.ok(stood > 5 && stood < 20, `${stood} s`);
});

test('soak: 160 vehicles on the fixture for five minutes: no contact, no gridlock, nothing left behind', async () => {
  const r = await fresh({ seed: 11 }); const { sim, net } = r;
  const types = ['city_a', 'hatch_a', 'hatch_a', 'sedan_a', 'suv_a', 'van_a', 'scooter_a', 'estate_a', 'bus_a', 'minibus_a'];
  let hits = 0; let moved = 0; let last = 0; let still = 0;
  r.run(300, (_, i) => {
    if (i % 30 === 0) r.fill(160, types);
    if (i % 6 === 0) hits += sim.collisions(0.05).length;
    if (i % 1200 === 1199) { moved = sim.stats.distance - last; last = sim.stats.distance; assert.ok(moved > 1000, `only ${moved} m in 20 s: jam`); }
    for (const a of sim.agents) still = Math.max(still, a.still);
  });
  assert.equal(hits, 0); assert.ok(still < 120, `somebody stood for ${still} s`);
  for (const a of [...sim.agents]) sim.remove(a);
  for (const lane of net.lanes.values()) { assert.equal(lane.occ.length, 0); assert.equal(lane.used, 0); for (const m of lane.moves ?? []) { assert.equal(m.occ.length, 0); assert.equal(m.cluster.holders.length, 0); assert.equal(m.cluster.waiting.length, 0); } for (const z of lane.zones) assert.equal(z.zone.holders.length + z.zone.waiting.length, 0); }
});

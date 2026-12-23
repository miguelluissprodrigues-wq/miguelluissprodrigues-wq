/** The whole system with real physics and vehicles in Node: change between rails and bodies, parked cars, orders, the train, cleaning up. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { look, pickParked, pickType, rush, taken } from '../../src/ai/traffic/fleet.js';
import { KNOBS } from '../../src/ai/traffic/knobs.js';
import { TRAIN, Trains } from '../../src/ai/traffic/train.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { loadFromDisk } from '../lib/node-world.mjs';
import { H, trafficRig } from '../lib/traffic-rig.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const real = existsSync(DATA + 'manifest.json');

test('who drives where and when', () => {
  assert.equal(rush(8.7), 1); assert.equal(rush(18.5), 1); assert.ok(rush(3) < 0.12 && rush(13) > 0.5 && rush(13) < 0.8);
  const share = (o, is) => { let n = 0; for (let i = 0; i < 4000; i++) if (is(VEHICLES[pickType(i * 7919, { hour: 11, rank: 3, ...o })])) n++; return n / 4000; };
  const van = (v) => v.class === 'van' || v.class === 'pickup'; const taxi = (v) => v.service === 'taxi'; const bus = (v) => v.class === 'bus';
  assert.ok(share({ industry: true }, van) > 1.8 * share({}, van)); assert.ok(share({ station: true }, taxi) > 2.5 * share({}, taxi));
  assert.equal(share({}, bus), 0); assert.ok(share({ bus: true, wide: true }, bus) > 0.01);
  assert.ok(share({ coast: true }, (v) => v.class === 'super') > share({}, (v) => v.class === 'super'));
  assert.equal(share({ rank: 1 }, (v) => v.class === 'scooter' || v.class === 'tuktuk'), 0, 'not on the motorway');
  assert.equal(share({ station: true }, (v) => v.service === 'police' || v.service === 'ambulance'), 0);
  for (let i = 0; i < 300; i++) { const t = pickType(i, { hour: 11, rank: 3 }); assert.match(look(t, i).plate, /^CS·\d{4}$/); assert.ok(VEHICLES[t].colors.includes(look(t, i).color)); assert.equal(VEHICLES[pickParked(i, 'kerb', null)].wheels, 4); }
});

test('parking slots fill the same way all day, another way tomorrow, and by the hour', () => {
  const o = { day: 3, hour: 11, town: false, beach: false, fair: true };
  const row = (p) => Array.from({ length: 4000 }, (_, i) => taken(i * 104729, 0.6, p.kind ?? 'kerb', { ...o, ...p }));
  const share = (p) => row(p).filter(Boolean).length / 4000;
  assert.deepEqual(row({}), row({ hour: 12 })); assert.notDeepEqual(row({}), row({ day: 4 }));
  assert.ok(Math.abs(share({}) - 0.48) < 0.03); assert.ok(share({ hour: 23 }) > share({}) + 0.15, 'residents are home at night');
  const day = row({}); const night = row({ hour: 23 }); assert.ok(day.every((v, i) => !v || night[i]), 'who stands there by day still does at night');
  assert.ok(share({ kind: 'bay', beach: true }) > 0.88 && share({ kind: 'bay', beach: true, hour: 2 }) < 0.12 && share({ kind: 'bay', beach: true, fair: false }) < 0.3);
  assert.ok(share({ kind: 'bay', town: true }) > 2 * share({ kind: 'bay', town: true, hour: 23 }));
});

test('every tier has all knobs, and more on a better one', () => {
  const list = ['low', 'medium', 'high', 'ultra'].map((t) => KNOBS[t]);
  for (const k of Object.keys(list[0])) if (typeof list[0][k] === 'number') for (let i = 1; i < 4; i++) assert.ok(list[i][k] >= list[i - 1][k], k);
  assert.ok(list[2].dynamic <= 40 && list[2].bodies <= 80, 'DESIGN A.8');
});

test('from rails to a body and back: no jump in place or speed', async () => {
  const r = await trafficRig({ at: [0, -60] }); const { sim } = r;
  const seen = new Map(); let up = 0; let down = 0; let worst = 0; let kick = 0;
  r.run(100, (i) => {
    // the player drives up and down the town: what is near changes all the time
    if (i % 60 === 0) { const x = 220 * Math.sin(i / 700); r.ctx.stream.focus.x = x; }
    for (const a of sim.agents) {
      const p = a.body ?? sim.pose(a, a.X, {}); const was = seen.get(a);
      if (was) {
        const step = Math.hypot(p.x - was.x, p.z - was.z);
        if (Boolean(a.phys) !== was.phys) { if (a.phys) up++; else down++; worst = Math.max(worst, step - a.v * H); kick = Math.max(kick, Math.abs(a.v - was.v)); }
      }
      seen.set(a, { x: p.x, z: p.z, v: a.v, phys: Boolean(a.phys) });
    }
  });
  assert.ok(up >= 5 && down >= 3, `${up} up, ${down} down`);
  assert.ok(worst < 0.35, `jumped ${worst.toFixed(2)} m`); assert.ok(kick < 0.6, `${kick.toFixed(2)} m/s at once`);
  assert.equal(r.heard.filter(([t, e]) => t === 'vehicle:impact' && e.other.kind === 'vehicle').length, 0);
  assert.deepEqual(r.errors ?? [], []);
  r.end();
});

test('nothing is left behind', async () => {
  const r = await trafficRig({ at: [0, -60] }); const { traffic, vehicles, physics } = r;
  r.run(20); assert.ok(vehicles.list.length > 3); const n = traffic.stats().cars;
  assert.ok(n > 5);
  traffic.density(0); traffic.clearArea(0, 0, 3000); r.run(2);
  assert.equal(traffic.stats().cars, 0); assert.equal(vehicles.list.length, 0, 'vehicles'); assert.equal(traffic.stats().parkedBodies, 0);
  assert.equal(traffic.density(1), 1); r.run(3); assert.ok(traffic.stats().cars > 0, 'comes back');
  traffic.dispose(); r.run.length; r.tick(2, () => {}, () => {}); assert.equal(vehicles.list.filter((v) => v.alive).length, 0);
  assert.ok(physics.stats());
});

test('reserved streets are left alone', async () => {
  const r = await trafficRig({ at: [40, -250] }); const { traffic, sim, world } = r;
  const { edges } = world.roads; const free = 16;            // there is another way at both of its ends
  traffic.clearArea(0, 0, 3000);
  const release = traffic.reserve({ edges: [free] }); let on = 0;
  r.run(60, () => { for (const a of sim.agents) if (a.segs[a.front].seg.edge === free) on++; });
  assert.equal(on, 0); assert.ok(edges.count > free); release();
  r.run(90, () => { for (const a of sim.agents) if (a.segs[a.front].seg.edge === free) on++; return !on; });
  assert.ok(on > 0, 'used again'); r.end();
});

test('orders: drive there, follow, ram, flee', async () => {
  const r = await trafficRig({ at: [40, -250] }); const { traffic, vehicles } = r;
  traffic.density(0); traffic.clearArea(0, 0, 3000);
  const spot = (e, s, k) => { const p = r.world.roads.lanePoint(k, 0, s, [0, 0, 0]); return { x: p[0], z: p[1], heading: p[2], e }; };
  const d = traffic.spawnScripted('sedan_a', spot(11, 30, 22)); let done = null;
  const goal = spot(13, 60, 26); d.driveTo(goal).then((ok) => { done = ok; });
  r.run(60, () => !d.arrived); await null; await null;
  const here = () => d.vehicle.body.translation();
  assert.equal(done, true); assert.ok(Math.hypot(here().x - goal.x, here().z - goal.z) < 8, 'at the place');
  assert.equal(d.vehicle.state.health, 1);
  const other = traffic.spawnScripted('hatch_a', spot(11, 60, 22)); other.follow(d.vehicle);
  r.run(40); const at = () => Math.hypot(here().x - other.vehicle.body.translation().x, here().z - other.vehicle.body.translation().z);
  assert.ok(at() < 25 && at() > 4, `follows at ${at()} m`);
  const from = { ...here() }; d.flee(other.vehicle); r.run(12); assert.ok(Math.hypot(here().x - from.x, here().z - from.z) > 60, 'gets away');
  d.stop(); r.run(6); r.heard.length = 0; other.ram(d.vehicle); r.run(40, () => !r.heard.some(([t, e]) => t === 'vehicle:impact' && e.vehicle === d.vehicle));
  assert.ok(r.heard.some(([t, e]) => t === 'vehicle:impact' && e.vehicle === d.vehicle && e.other.kind === 'vehicle'), 'hit him');
  other.release(); assert.equal(other.alive, false); assert.equal(vehicles.list.includes(other.vehicle), true);
  r.end();
});

test('a parked car that is hit becomes a real one of the same looks', { skip: !real }, async () => {
  const r = await trafficRig({ root: DATA, at: [-1990, -2700] }); const { traffic, vehicles } = r;
  traffic.density(0); traffic.clearArea(-1990, -2700, 12); r.run(2);
  const park = traffic._parking; const target = park.order.find((q) => q.item && q.body && vehicles.solidAt(q.slot.x, q.slot.z)); assert.ok(target, 'one with a body');
  const type = target.type; const { plate, color } = target.look; const { x, z, heading } = target.pose ? { ...target.slot } : {};
  const s = Math.sin(heading); const c = Math.cos(heading);
  const car = vehicles.spawn('van_a', { x: x + s * 9, z: z - c * 9, heading: heading + Math.PI, speed: 9 }); car.driver = 'dummy';
  car.setInput({ throttle: 0.6 }); r.run(3);
  const v = vehicles.list.find((q) => q !== car && q.plate === plate);
  assert.ok(v, 'it is a vehicle now'); assert.equal(v.type, type); assert.equal(v.color, color);
  assert.ok(r.heard.some(([t, e]) => t === 'vehicle:impact' && e.vehicle === v), 'and it was hit');
  r.end();
});

test('hit by the player, a driver stops for a while and goes on', async () => {
  const r = await trafficRig({ at: [40, -250] }); const { sim, vehicles } = r; r.run(8);
  const a = sim.agents.find((q) => q.phys && q.v > 3 && !q.big); assert.ok(a);
  const { vehicle } = a.phys; r.ctx.events.emit('vehicle:impact', { vehicle, other: { kind: 'vehicle', entity: {} }, impulse: vehicle.mass * 2, point: null, normal: null });
  r.run(8, () => !(a.v < 0.2)); assert.ok(a.v < 0.2 && a.halt > 0 && a.hazard > 0, 'stands with the hazard lamps on'); assert.ok(r.heard.some(([t]) => t === 'traffic:horn'));
  let gone = false; r.run(60, () => { gone = a.gone || a.v > 2; return !gone; }); assert.ok(gone); assert.ok(vehicles); r.end();
});

test('shots make drivers hurry away', async () => {
  const r = await trafficRig({ at: [40, -250] }); const { sim } = r; r.run(5);
  r.ctx.events.emit('crime', { kind: 'gunfire', x: 40, z: -250, severity: 2, witnessed: true });
  const scared = sim.agents.filter((a) => a.panic > 0); assert.ok(scared.length > 0); r.run(12);
  assert.equal(sim.collisions(0.1).length, 0); r.end();
});

test('the train: a timetable of the clock alone, stops at the stations, never jumps', { skip: !real }, async () => {
  const world = await loadFromDisk(DATA); let now = 14 * 120; const t = new Trains(world, () => now); const again = new Trains(world, () => now);
  const last = new Map(); const stations = new Set(); let most = 0;
  for (let i = 0; i < 9000; i++) {
    now += 0.1; t.update();
    for (const o of t.list) {
      if (o.station) stations.add(o.station);
      for (const k of [0, TRAIN.cars - 1]) {
        const p = t.car(o, k, {}); if (!p.shown) continue;
        assert.ok(Math.abs(p.pitch) < 0.08, 'steep');
        most = Math.max(most, o.v);
      }
      const mid = [0, 1, 2, 3].map((k) => t.car(o, k, {})).filter((p) => p.shown);
      if (mid.length === 4) { const x = mid.reduce((s, p) => s + p.x, 0) / 4; const z = mid.reduce((s, p) => s + p.z, 0) / 4; const w = last.get(o.id); if (w && w.i === i - 1) assert.ok(Math.hypot(x - w.x, z - w.z) < 2.6, `jumped ${Math.hypot(x - w.x, z - w.z)}`); last.set(o.id, { x, z, i }); }
    }
  }
  again.update(); assert.deepEqual(again.list.map((o) => [o.id, o.s]), t.list.map((o) => [o.id, o.s]));
  assert.ok(stations.size >= 4, [...stations].join()); assert.ok(most > 15 && most <= 21.01);
});

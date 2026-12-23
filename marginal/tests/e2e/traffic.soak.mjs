/**
 * Long runs with the systems of the world: ten minutes of play on the fixture with four times the traffic, then five minutes
 * each in the centre of Cascais, at a signal junction of the Marginal and at a roundabout. No contact between two of ours, no jam, no
 * vehicle left over, no jump when a vehicle changes between rails and a body.
 * `TRAFFIC_SOAK=fixture|cascais|marginal|roundabout[,…]` takes only some, `TRAFFIC_MINUTES` another length.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const only = process.env.TRAFFIC_SOAK?.split(',');
const wanted = (name) => !only || only.includes(name);
const minutes = +process.env.TRAFFIC_MINUTES || 0;
const SYS = 'physics,environment,terrain,buildings,streets,vehicles,characters,traffic';

/** Runs in the page: `seconds` of play, looking at every vehicle every other tick. */
async function soak({ seconds, x, z }) {
  const { __game: g } = window; const { ctx, cmd } = g; const { traffic, vehicles } = ctx.systems; const sim = traffic._sim;
  const seen = new Map(); const pairs = new Set(); const impacts = [];
  const off = ctx.events.on('vehicle:impact', ({ vehicle, other, impulse }) => { if (vehicle.agent && other.entity?.agent) impacts.push([vehicle.type, other.entity.type, impulse / vehicle.mass]); });
  const out = { hits: 0, changes: 0, jump: 0, kick: 0, still: 0, slowest: Infinity, tick: 0, frame: 0, real: 0, cars: 0, pages: 0, longest: '' };
  const s0 = { ...sim.stats }; let last = sim.stats.distance; let time = sim.stats.seconds;
  const n = seconds * 30;
  for (let i = 0; i < n; i++) {
    await g.step(2);
    for (const a of sim.agents) {
      const p = a.body ?? sim.pose(a, a.X, {}); const was = seen.get(a);
      if (was && was.phys !== Boolean(a.phys)) { out.changes++; out.jump = Math.max(out.jump, Math.hypot(p.x - was.x, p.z - was.z) - Math.max(a.v, was.v) / 30); out.kick = Math.max(out.kick, Math.abs(a.v - was.v)); }
      seen.set(a, { x: p.x, z: p.z, v: a.v, phys: Boolean(a.phys) });
      if (a.still > out.still) { out.still = a.still; out.longest = `${a.type} ${a.reason} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`; }
    }
    if (i % 5 === 0) for (const [a, b] of cmd['traffic.collisions'](0.08)) if (!pairs.has(a + '-' + b)) { pairs.add(a + '-' + b); out.hits++; }
    if (i % 900 === 899) { const v = (sim.stats.distance - last) / (sim.stats.seconds - time); out.slowest = Math.min(out.slowest, v); last = sim.stats.distance; time = sim.stats.seconds; }
    if (i % 30 === 0) { const s = traffic.stats(); out.tick += s.tickMs; out.frame += s.frameMs; out.real += s.real; out.cars += s.cars; out.pages++; }
  }
  off();
  const end = traffic.stats(); for (const k of ['tick', 'frame', 'real', 'cars']) out[k] /= out.pages; delete out.pages;
  for (const k of ['spawned', 'removed', 'stuck', 'rerouted', 'vanished', 'horns']) out[k] = end[k] - s0[k];
  out.kmh = ((sim.stats.distance - s0.distance) / (sim.stats.seconds - s0.seconds)) * 3.6;
  out.impacts = impacts; out.orphans = vehicles.list.filter((v) => v.owner === 'traffic' && !v.agent).length; out.loose = end.loose;
  out.bodies = vehicles.list.length; out.agents = sim.agents.length; out.physicsMs = ctx.systems.physics.stats().stepMs; out.vehiclesMs = vehicles.stats().tickMs; out.at = [x, z];
  return out;
}

function judge(name, o) {
  console.log(name, JSON.stringify(o));
  assert.equal(o.hits, 0, `${name}: contacts`); assert.deepEqual(o.impacts, [], `${name}: impacts`);
  assert.equal(o.orphans, 0, 'vehicles nobody drives'); assert.ok(o.slowest > 1, `${name}: jam, ${o.slowest} m/s over 30 s`); assert.ok(o.still < 120, `${name}: stood ${o.still} s: ${o.longest}`);
  assert.ok(o.jump < 0.45, `${name}: jumped ${o.jump} m`); assert.ok(o.kick < 1, `${name}: ${o.kick} m/s at once`); assert.ok(o.cars > 5);
}

if (wanted('fixture')) {
  await run({ task: 'traffic.soak', sys: SYS, at: '0,-120', time: 18, quality: 'high' }, async ({ game }) => {
    await game.cmd('traffic.force', 160);                // 4 × the 40 driving cars of DESIGN A.8
    const before = await game.eval(() => window.__game.ctx.renderer.info.memory.geometries);
    judge('fixture', await game.eval(soak, { seconds: 60 * (minutes || 10), x: 0, z: -120 }));
    await game.cmd('traffic.force', 0); await game.cmd('traffic.clear', 0, 0, 4000); await game.step(20);
    const left = await game.eval(() => ({ vehicles: window.__game.ctx.systems.vehicles.list.length, cars: window.__game.ctx.systems.traffic.stats().cars, geometries: window.__game.ctx.renderer.info.memory.geometries }));
    assert.equal(left.vehicles, 0); assert.equal(left.cars, 0); console.log('geometries', before, '→', left.geometries);
  });
}
let data = true;
try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { data = false; console.log('SKIPPED: no data/manifest.json'); }
const PLACES = [['cascais', 100, -100], ['marginal', 1505, -486], ['roundabout', -1990, -2700]].filter(([n]) => wanted(n));
if (data && PLACES.length) {
  await run({ task: 'traffic.soak', sys: SYS, world: 'data', at: '100,-100', time: 18, quality: 'high' }, async ({ game }) => {
    for (const [name, x, z] of PLACES) {
      await game.setTime(18); await game.teleport(x, z, 0); await game.settle();
      judge(name, await game.eval(soak, { seconds: 60 * (minutes || 5), x, z }));
    }
  });
}

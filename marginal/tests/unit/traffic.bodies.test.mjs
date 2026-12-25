/** Who gets one of the few bodies a phone can afford: always whoever the player may touch, in the densest place of the map. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PHONE_KNOBS } from '../../src/ai/traffic/knobs.js';
import { boxesOverlap } from '../../src/ai/traffic/track.js';
import { trafficRig } from '../lib/traffic-rig.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const skip = existsSync(DATA + 'manifest.json') ? false : 'no data/';
const SIGNALS = [1505, -486];                          // Estoril, the Marginal: queues on every arm

// The first step of the pace keeper too (`traffic.bodies:1`): a phone that is short of time has the fewest.
for (const k of ['low', 'high']) PHONE_KNOBS[k] = { ...PHONE_KNOBS[k], dynamic: Math.round(PHONE_KNOBS[k].dynamic * 0.6), real: PHONE_KNOBS[k].real * 0.7 };

for (const quality of ['low', 'high']) {
  test(`${quality} on a phone, in the queues of a junction: nobody within reach of the player is without a body`, { skip }, async () => {
    const r = await trafficRig({ root: DATA, at: SIGNALS, quality, phone: true });
    const { sim } = r;
    const here = { x: SIGNALS[0], z: SIGNALS[1] };
    r.ctx.game = { cameraOwner: 'test', subject: () => here };
    r.run(5);
    let bare = 0; let nearest = Infinity; let most = 0; let real = 0; let swaps = 0; let ticks = 0;
    r.heard.length = 0;
    r.run(120, () => {
      ticks++;
      let n = 0; let near = Infinity;
      for (const a of sim.agents) {
        if (a.phys) { n++; continue; }
        const b = sim._box(a, a.box);
        near = Math.min(near, Math.hypot(b.x - here.x, b.z - here.z));
      }
      most = Math.max(most, n); real += n;
      nearest = Math.min(nearest, near);
      if (near < 14) bare++;
    });
    swaps = r.heard.filter(([t, e]) => t === 'traffic:spawn' && e.vehicle).length;
    console.log(`${quality}: ${(bare / 60).toFixed(1)} s with one without a body within 14 m, nearest ${nearest.toFixed(1)} m; bodies ${(real / ticks).toFixed(1)} on average, ${most} at most; ${swaps} got one`);
    assert.ok(bare <= 6, `${(bare / 60).toFixed(1)} s, nearest ${nearest.toFixed(1)} m`);
    assert.ok(real / ticks <= PHONE_KNOBS[quality].dynamic + 0.5 && most <= PHONE_KNOBS[quality].dynamic + 6, `${real / ticks}, ${most} bodies`);
    assert.ok(swaps < 240, `${swaps} changes`);
    r.end();
  });

  test(`${quality} on a phone: whom the player drives at has a body before he is there`, { skip }, async () => {
    const r = await trafficRig({ root: DATA, at: SIGNALS, quality, phone: true });
    const { sim, vehicles, traffic } = r;
    const car = vehicles.spawn('hatch_a', { x: SIGNALS[0], z: SIGNALS[1], heading: 0 });
    car.owner = 'test'; car.driver = 'dummy';
    const P = { x: 0, y: 0, z: 0 };
    r.ctx.game = { cameraOwner: 'test', subject: () => { car.body.translation(P); return P; } };
    r.ctx.debug.cmd['traffic.force'](45);                  // long queues
    const ME = { hl: car.spec.dims.length / 2, hw: car.spec.dims.width / 2 };
    let tries = 0; let through = 0;
    for (let round = 0; round < 60 && tries < 8; round++) {
      car.setPose(SIGNALS[0], undefined, SIGNALS[1], 0); car.setSpeed(0);
      r.run(4);
      const near = sim.agents.map((a) => ({ a, b: sim._box(a), d: Math.hypot(sim._box(a).x - SIGNALS[0], sim._box(a).z - SIGNALS[1]) })).filter(({ b, d }) => d < 30 && vehicles.solidAt(b.x, b.z)).sort((p, q) => p.d - q.d);
      const t = near.find(({ a }) => !a.phys) ?? near[0];
      if (!t) continue;
      let from = null;
      for (let k = 0; k < 16 && !from; k++) {               // 11 m away from it, where nobody stands
        const h = (k * Math.PI) / 8; const x = t.b.x - Math.sin(h) * 11; const z = t.b.z + Math.cos(h) * 11;
        const free = [0, 3, 6].every((d) => sim.agents.every((o) => o === t.a || Math.hypot(sim._box(o).x - x - Math.sin(h) * d, sim._box(o).z - z + Math.cos(h) * d) > 4.5));
        if (free && vehicles.solidAt(x, z) && Math.abs(r.physics.groundAt(x, z) - t.b.y) < 0.8) from = { x, z, h };
      }
      if (!from) continue;
      tries++;
      car.setPose(from.x, undefined, from.z, from.h); car.setSpeed(11);
      let inside = 0;
      r.run(1.5, () => {
        car.setInput({ throttle: 0.4, steer: 0, brake: 0 });
        car.body.translation(P); const f = car.forward;
        Object.assign(ME, { x: P.x, z: P.z, s: f.x, c: -f.z });
        for (const a of sim.agents) if (!a.phys && boxesOverlap(ME, sim._box(a, a.box), 0.05)) inside++;
      });
      if (inside) through++;
    }
    console.log(`${quality}: ${through} of ${tries} driven through`);
    assert.ok(tries >= 4, `${tries} tries`);
    assert.equal(through, 0);
    assert.ok(traffic.stats().cars > 0);
    r.end();
  });
}

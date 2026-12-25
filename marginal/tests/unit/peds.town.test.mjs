/** The real map with its real traffic, in Node: next to nobody is run over, and people are where the player is. Skipped without `data/`. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { townRig } from '../lib/peds-rig.mjs';

const root = fileURLToPath(new URL('../../data', import.meta.url)); const skip = !existsSync(root + '/manifest.json') && 'no data/';
const RAIN = { kind: 'rain', rain: 0.8 };

/** @returns what happened in `seconds`; the first half minute does not count for the numbers */
async function watch(o, seconds) {
  const r = await townRig({ root, ...o }); const { peds, world, ctx } = r; const { asphalt } = world.ids.surface; const n = { near: 0, wide: 0, all: 0, looks: 0, hits: [], jumped: 0 }; const pavement = new Map();
  ctx.events.on('ped:knockdown', ({ ped, by, speed }) => { n.hits.push(`${by?.type} ${speed.toFixed(1)} m/s ${ped.x.toFixed(0)},${ped.z.toFixed(0)}`); });
  r.run(seconds, (i) => {
    for (const p of peds.list) if (p.state === 'dodge') { if (!pavement.has(p)) pavement.set(p, world.surfaceAt(p.x, p.z) !== asphalt); } else if (pavement.has(p)) { if (pavement.get(p) && p.state === 'walk' && !p.onto && world.surfaceAt(p.x, p.z) === asphalt) n.jumped++; pavement.delete(p); }
    if (i < 1800 || i % 60) return; n.looks++; n.all += peds.list.length; for (const p of peds.list) { const d = Math.hypot(p.x - o.at[0], p.z - o.at[1]); if (d < 20) n.near++; if (d < 30) n.wide++; }
  });
  for (const k of ['near', 'wide', 'all']) n[k] /= Math.max(1, n.looks); r.end(); console.log(JSON.stringify(o), JSON.stringify(n)); return n;
}

test('five minutes at the bay and at the station: drivers and people get on with each other', { skip, timeout: 600000 }, async () => {
  for (const [at, hour] of [[[100, 200], 20], [[134, -57], 8.5]]) {
    const n = await watch({ at, hour }, 300); assert.ok(n.hits.length <= 2, `${at}: ${n.hits.join('; ')}`); assert.ok(n.jumped <= 3, 'jumped off the pavement into the street: ' + n.jumped);
  }
});

test('the square is full in the evening, on a phone too, and empty in the rain', { skip, timeout: 600000 }, async () => {
  const at = [-46.2, 229.7]; const dry = await watch({ at, hour: 21 }, 120); assert.ok(dry.all <= 90); assert.ok(dry.near >= 3 && dry.wide >= 8, 'desktop');
  const phone = await watch({ at, hour: 21, quality: 'medium', phone: true }, 120); assert.ok(phone.all <= 42); assert.ok(phone.near >= 2 && phone.wide >= 5, 'phone');
  const wet = await watch({ at, hour: 21, weather: RAIN }, 60); assert.ok(wet.all <= 0.12 * dry.all, `rain: ${wet.all} of ${dry.all}`);
});

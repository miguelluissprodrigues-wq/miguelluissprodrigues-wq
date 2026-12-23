/**
 * All 19 vehicles on a plain floor: from the front, the rear and the side by day, and with every
 * lamp on at night; the coarser levels; every wheel by itself. Pictures: tests/out/vehiclevisual/day-*.png,
 * mid-*.png, far.png, wheels.png, night.png. `STAGE` serves the
 * stage of src/vehicles/visual/turntable.js under a registered system id.
 */
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { run } from './lib/browser.mjs';

const STAGE = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
const SHEETS = {
  small: ['city_a', 'hatch_a', 'sedan_a'], cars: ['estate_a', 'suv_a', 'coupe_a'], fast: ['super_a', 'classic_a', 'pickup_a'],
  light: ['tuk_a', 'scooter_a', 'moto_a'], service: ['taxi_a', 'police_a', 'police_b'], vans: ['van_a', 'ambulance_a', 'minibus_a'], bus: ['bus_a'],
};
const ANGLES = [0.65, 2.5, 1.57];                             // front, rear, left side

/** Rows of angles, columns of types, seen from above the front row. */
function sheet(types, extra = () => ({})) {
  const size = Math.max(...types.map((t) => VEHICLES[t].dims.length)) * 1.12;
  const vehicles = types.flatMap((type, i) => ANGLES.map((h, j) => ({
    type, x: (i - (types.length - 1) / 2) * size, z: (j - 1) * size * 0.9, heading: Math.PI + h, distance: 5, seed: i * 3 + j + 1, steer: j === 0 ? 0.3 : 0,
    occupants: j === 0 ? 1 : 0, ...extra(j),
  })));
  const w = Math.max(types.length, 2.4) * size;
  return { vehicles, camera: { from: [0, w * 0.7, w * 1.72], to: [0, 0.2, w * 0.03], fov: 22 } };
}

assert.deepEqual(Object.values(SHEETS).flat().sort(), Object.keys(VEHICLES).sort(), 'every vehicle is on a sheet');

await run({ task: 'vehiclevisual.turntable', sys: 'fx', at: '445,-296', quality: 'high', viewport: { width: 1280, height: 720 }, files: STAGE }, async ({ game, shot }) => {
  await game.eval(() => { window.__game.ctx.env.key.dir.set(-0.5, 0.6, 0.62).normalize(); });
  for (const [name, types] of Object.entries(SHEETS)) {
    await game.cmd('vehiclevisual.show', sheet(types));
    await game.step(1);
    await game.render();
    await shot('day-' + name);
    const s = await game.stats();
    const glass = types.filter((t) => VEHICLES[t].wheels > 2).length;
    assert.equal(s.calls.main, 1 + (types.length + glass) * 3, 'the floor, one call per vehicle and one for its glass');
  }
  // The coarser levels, in white: a patch that sinks into the shell shows as a notch in the black trim.
  const ids = Object.values(SHEETS).flat();                   // the bus last
  const white = { color: 0xe9e9e4, dirt: 0 };
  for (const [name, types] of [['mid-a', ids.slice(0, 6)], ['mid-b', ids.slice(6, 12)], ['mid-c', ids.slice(12, 18)], ['mid-d', ids.slice(18)]]) {
    const wide = types[0] === 'bus_a';
    const vehicles = types.flatMap((type, i) => [0.6, 2.55].map((h, j) => ({ type, ...white, x: wide ? (j - 0.5) * 13 : (i % 4 - 1.5) * 6.2, z: wide ? 0 : (j + 2 * Math.floor(i / 4) - 1.5) * 6.4, heading: Math.PI + h, distance: 30, seed: i })));
    await game.cmd('vehiclevisual.show', { vehicles, camera: { from: [0, 15, 36], to: [0, 0.3, 0.6], fov: 26 } });
    await game.step(1);
    await game.render();
    await shot(name);
  }
  await game.cmd('vehiclevisual.show', { vehicles: ids.map((type, i) => ({ type, ...white, x: (i % 7 - 3) * 6, z: (Math.floor(i / 7) - 1) * 8, heading: Math.PI + 0.6, distance: 100, seed: i })), camera: { from: [0, 16, 48], to: [0, 0.3, 0], fov: 26 } });
  await game.step(1);
  await game.render();
  await shot('far');

  // Each wheel by itself, seen from its side: posing it changes the picture there and nowhere else.
  const changed = () => game.eval(() => {
    window.__game.render();
    const c = window.__game.ctx.renderer.domElement;
    const d = document.createElement('canvas');
    d.width = c.width; d.height = c.height;
    const g = d.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0);
    const now = g.getImageData(0, 0, d.width, d.height).data;
    const last = window.__last; window.__last = now;
    let n = 0; let x0 = 1; let x1 = 0;
    for (let i = 0; last && i < now.length; i += 4) {
      if (Math.abs(now[i] - last[i]) + Math.abs(now[i + 1] - last[i + 1]) + Math.abs(now[i + 2] - last[i + 2]) < 30) continue;
      n++;
      const x = ((i / 4) % d.width) / d.width;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    }
    return { n, x0, x1 };
  });
  const seen = [];
  for (const [type, side, wheels] of [['hatch_a', -1, [0, 2]], ['hatch_a', 1, [1, 3]], ['tuk_a', -1, [0, 1]], ['tuk_a', 1, [0, 2]]]) {
    await game.cmd('vehiclevisual.show', { vehicles: [{ type, ...white, x: 0, z: 0, heading: 0, distance: 5, seed: 1 }], camera: { from: [side * 12, 1.2, 0], to: [0, 0.6, 0], fov: 20 } });
    await game.step(1);
    for (const i of wheels) {
      for (const pose of i === 0 || (i === 1 && type === 'hatch_a') ? [{ spin: 0.6 }, { steer: 0.35 }] : [{ spin: 0.6 }]) {
        await changed();
        await game.eval(([k, o]) => window.__game.ctx.systems.fx.visuals[0].setWheel(k, o), [i, pose]);
        const r = await changed();
        seen.push(`${type} ${i} ${Object.keys(pose)}: ${r.n} pixels, ${r.x0.toFixed(2)} to ${r.x1.toFixed(2)}`);
        const front = i === 0 || (i === 1 && type === 'hatch_a');
        const right = front === (side > 0);                   // of the picture
        assert.ok(r.n > 40 && (right ? r.x0 > 0.5 : r.x1 < 0.5), seen.at(-1));
      }
    }
  }
  console.log(seen.join('\n'));
  await shot('wheels');
  await game.eval(() => {
    const e = window.__game.ctx.env;
    e.night = 1;
    e.key.intensity = 0.15;
    e.ambientIntensity = 0.12;
    e.skyColor.setRGB(0.03, 0.05, 0.1);
    e.fogColor.setRGB(0.02, 0.03, 0.05);
  });
  await game.cmd('vehiclevisual.show', sheet(['hatch_a', 'police_b', 'moto_a'], (j) => ({ lights: { head: 1, brake: j === 1, reverse: j === 1, indL: 1, indR: 1, siren: 1 } })));
  await game.step(6);
  await game.render();
  await shot('night');
  const lit = await game.eval(() => window.__game.ctx.gfx.lights.pool.spot.filter((l) => l.intensity > 0).length);
  assert.ok(lit > 0, 'the nearest vehicles hold real headlamps');
});

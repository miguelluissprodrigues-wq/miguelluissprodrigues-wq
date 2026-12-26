/**
 * Night on the Marginal with four cars close behind the player and one coming towards him, all with their head lamps on, on every tier: the road must
 * not burn out to white. Counted is the share of the lower picture that is nearly white, and how bright the road is with the player's lamps alone.
 * Then the same place in rain: fog lamps are on, his and those of the traffic. And a driver who was hit lies over the wheel.
 * Pictures: tests/out/vehiclevisual/convoy-<tier>-*.png. CONVOY_TIER runs one tier, CONVOY_CODE serves src/vehicles/visual from another folder. Prints
 * SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

if (!(await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false))) { console.log('SKIPPED: data/manifest.json does not exist'); process.exit(0); }
const { CONVOY_TIER, CONVOY_CODE } = process.env; const files = {};
if (CONVOY_CODE) for (const name of await readdir(CONVOY_CODE)) files['src/vehicles/visual/' + name] = await readFile(`${CONVOY_CODE}/${name}`, 'utf8');

for (const quality of CONVOY_TIER ? [CONVOY_TIER] : ['low', 'medium', 'high', 'ultra']) {
  await run({ task: 'vehiclevisual.convoy', sys: 'physics,environment,post,terrain,streets,ocean,buildings,flora,vehicles,landmarks', world: 'data', at: '1050,-369', time: 23, quality, viewport: { width: 844, height: 390 }, touch: true, files }, async ({ game, shot }) => {
    await game.settle();
    await game.eval(async () => {
      const g = window.__game; const { world, systems, camera, gfx } = g.ctx; const { roads } = world; const hit = {}; roads.nearestEdge(1050, -369, 300, hit);
      const de = 2 * hit.edge + (roads.isPermitted(2 * hit.edge) ? 0 : 1); const [x, z, h] = roads.lanePoint(de, 0, hit.s); const f = [Math.sin(h), -Math.cos(h)]; const r = [-f[1], f[0]];
      const put = (along, aside, turn, type, seed) => { const px = x + f[0] * along + r[0] * aside; const pz = z + f[1] * along + r[1] * aside; const v = systems.vehicles.spawn(type, { x: px, z: pz, heading: h + turn, seed }); v.driver = 'dummy'; return v; };
      window.__own = put(0, 0, 0, 'hatch_a', 4); window.__own.followed = true;
      window.__others = [put(-8, -2.4, 0, 'suv_a', 5), put(-8.5, 1.4, 0, 'sedan_a', 6), put(-16, -1, 0, 'suv_a', 7), put(4, -3.4, 0, 'estate_a', 8), put(26, -5, Math.PI, 'van_a', 9)];
      g.step(30); const { chaseOf } = await import(new URL('src/player/cameras.js', new URL('../../', location.href)).href); const c = chaseOf(window.__own.spec.dims); const p = window.__own.object3D.position; const flat = Math.cos(c.pitch) * c.distance;
      g.view({ x: p.x - f[0] * flat, y: p.y + c.height - Math.sin(c.pitch) * c.distance, z: p.z - f[1] * flat, yaw: Math.atan2(f[0], -f[1]), pitch: c.pitch }); camera.fov = gfx.fovFor(60);
    });
    const look = async (own, others) => {
      if (own !== null) await game.eval(([a, b]) => { window.__own.setInput({ lights: a }); for (const v of window.__others) v.setInput({ lights: b }); }, [own, others]); await game.step(40); await game.eval(() => window.__game.ctx.scheduler.flush()); await game.step(30); await game.render();
      return game.eval(() => {
        const c = window.__game.ctx.renderer.domElement; window.__game.render(); const d = document.createElement('canvas'); d.width = 422; d.height = 195; const q = d.getContext('2d', { willReadFrequently: true }); q.drawImage(c, 0, 0, 422, 195);
        const im = q.getImageData(0, 90, 422, 105).data; let white = 0; let sum = 0; const n = im.length / 4; for (let i = 0; i < im.length; i += 4) { const v = (im[i] + im[i + 1] + im[i + 2]) / 3; sum += v; if (v > 225) white++; } return { white: (100 * white) / n, mean: sum / n };
      });
    };
    const alone = await look(true, false); await shot(`convoy-${quality}-alone${CONVOY_CODE ? '-before' : ''}`); const all = await look(true, true); await shot(`convoy-${quality}-all${CONVOY_CODE ? '-before' : ''}`);
    const cd = await game.eval(() => window.__game.ctx.gfx.lights.pool.spot.map((l) => Math.round(l.intensity)));
    console.log(`${quality}: his lamps alone: mean ${alone.mean.toFixed(1)}, ${alone.white.toFixed(2)} % white; all six: mean ${all.mean.toFixed(1)}, ${all.white.toFixed(2)} % white; spots ${JSON.stringify(cd)} cd`);
    if (CONVOY_CODE) return;
    assert.ok(cd.reduce((a, b) => a + b, 0) <= 420, `the spots have ${cd} cd together`); assert.ok(all.white < alone.white + 3, `${all.white} % of the road is white`); assert.ok(all.mean < alone.mean * 1.7 + 8 && all.mean > alone.mean * 0.95, `${alone.mean} → ${all.mean}`);
    // Rain: nobody has touched a switch.
    const fog = await game.eval(() => { const { cmd, step, render } = window.__game; cmd['environment.weather']('rain', { seconds: 0 }); for (const v of [window.__own, ...window.__others]) v.setInput({ lights: undefined }); step(30); const on = window.__own._lamps.fog; render(); return on; });
    assert.equal(fog, 1, 'fog lamps in heavy rain'); const rain = await look(null); await shot(`convoy-${quality}-rain`);
    console.log(`${quality}: all six in rain: mean ${rain.mean.toFixed(1)}, ${rain.white.toFixed(2)} % white`); assert.ok(rain.white < alone.white + 8, `${rain.white} % of the wet road is white`);
    // A driver who was hit.
    await game.eval(() => {
      const g = window.__game; g.cmd['environment.weather']('clear', { seconds: 0 }); const v = window.__others[3]; v.slump(); window.__own.slump(); g.step(6); const p = v.object3D.position; const f = v.forward; const r = [-f.z, f.x];
      g.cmd['environment.time'](13); g.view({ x: p.x + f.x * 2.6 - r[0] * 2.3, y: p.y + 1.55, z: p.z + f.z * 2.6 - r[1] * 2.3, yaw: Math.atan2(-f.x * 2.6 + r[0] * 2.0, f.z * 2.6 - r[1] * 2.0), pitch: -0.12 }); g.step(20);
    });
    await game.settle(); await game.step(4); await game.render(); await shot(`convoy-${quality}-slumped`);
  });
}

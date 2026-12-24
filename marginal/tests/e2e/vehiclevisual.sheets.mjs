/**
 * All 19 vehicles under the real sky at noon, in the late afternoon, at night with their lamps on and in rain, as large as a
 * strong phone draws them (2233 × 1030) and at 1280 × 720 (SHEETS_SMALL=1 the small ones alone, SHEETS_HOURS=noon,night some hours,
 * SHEETS_CODE serves src/vehicles/visual from another folder, SHEETS_PREFIX goes before the names); counts what the shaders need of the browser list (docs/PHONE.md §6).
 * Pictures: tests/out/vehiclevisual/sheet-<hour>.png (2233 × 1030), sheet-<hour>-720.png. SHEETS_QUALITY picks another tier.
 */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { VEHICLES } from '../../src/content/vehicles.js';
import { run } from './lib/browser.mjs';

const STAGE = { 'src/fx/index.js': "import stage from '../vehicles/visual/turntable.js'; export default (ctx) => stage(ctx, 'fx');" };
const { SHEETS_QUALITY: quality = 'high', SHEETS_SMALL, SHEETS_HOURS, SHEETS_CODE, SHEETS_PREFIX = '' } = process.env;
if (SHEETS_CODE) for (const name of await readdir(SHEETS_CODE)) STAGE['src/vehicles/visual/' + name] = await readFile(`${SHEETS_CODE}/${name}`, 'utf8');
const ROWS = [['scooter_a', 'moto_a', 'city_a', 'hatch_a', 'coupe_a', 'super_a', 'tuk_a'], ['classic_a', 'sedan_a', 'taxi_a', 'police_a', 'estate_a', 'suv_a'], ['pickup_a', 'police_b', 'van_a', 'ambulance_a', 'minibus_a', 'bus_a']];
assert.deepEqual(ROWS.flat().sort(), Object.keys(VEHICLES).sort(), 'every vehicle is on the sheet');
const vehicles = ROWS.flatMap((types, j) => types.map((type, i) => ({
  type, x: (i - (types.length - 1) / 2) * (2.9 + j * 0.65), z: -j * 6.4, heading: Math.PI + 0.55, seed: i * 5 + j * 11 + 2, distance: 12, occupants: 1, steer: 0.2,
})));
const camera = { from: [0, 3.6, 13.2], to: [0, 0.4, -3.2], fov: 38 };
const HOURS = {
  noon: { time: 13 }, afternoon: { time: 19 }, dusk: { time: 21.1, lights: { head: 1, brake: 1 } }, night: { time: 23, lights: { head: 1, brake: 1, indL: 1 } }, rain: { time: 15, weather: 'rain', lights: { head: 1 } },
};

for (const [suffix, viewport] of [['', { width: 2233, height: 1030 }], ['-720', { width: 1280, height: 720 }]].slice(SHEETS_SMALL ? 1 : 0)) {
  await run({ task: 'vehiclevisual.sheets', sys: 'environment,post,fx', at: '445,-296', quality, viewport, files: STAGE }, async ({ game, shot }) => {
    for (const [name, { time, weather = 'clear', lights }] of Object.entries(HOURS).filter(([h]) => !SHEETS_HOURS || SHEETS_HOURS.split(',').includes(h))) {
      await game.setTime(time);
      await game.setWeather(weather, { instant: true });
      await game.cmd('vehiclevisual.show', { vehicles: vehicles.map((v) => ({ ...v, lights: lights && { ...lights, siren: VEHICLES[v.type].service === 'taxi' ? 0 : VEHICLES[v.type].service ? 1 : 0 } })), camera });
      await game.step(4);
      await game.render();
      await game.render();
      await shot(`${SHEETS_PREFIX}sheet-${name}${quality === 'high' ? '' : '-' + quality}${suffix}`);
    }
    if (suffix) return;
    const list = await game.eval(() => {
      const { renderer } = window.__game.ctx; const gl = renderer.getContext();
      return renderer.info.programs.filter((p) => p.cacheKey.includes('vehicles') && !p.cacheKey.includes('depth|')).map((p) => {
        const { program } = p; let samplers = 0;
        for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
          const u = gl.getActiveUniform(program, i);
          if ([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_3D, gl.SAMPLER_CUBE_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW].includes(u.type)) samplers += u.size;
        }
        return { key: p.cacheKey.match(/vehicles[\w.]*/)[0], samplers, attributes: gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) };
      });
    });
    console.log(list.map((p) => JSON.stringify(p)).join('\n'));
    assert.ok(list.length > 0 && list.length <= 2, `${list.length} programs`);
    for (const p of list) assert.ok(p.samplers <= 16 && p.attributes <= 16, JSON.stringify(p));
    const s = await game.stats();
    assert.equal(s.calls.main <= 4 + 2 * vehicles.length, true, `${s.calls.main} draw calls`);
    console.log(`${s.calls.main} + ${s.calls.shadow} calls, ${s.triangles.main} + ${s.triangles.shadow} triangles, ${s.gpuMB} MB`);
  });
}

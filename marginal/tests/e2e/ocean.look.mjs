/**
 * Pictures for a person to judge, and the draw calls of sea and sky together. The fixture, then the
 * real coast when `data/` is there. `environment` and `terrain` take part when they exist.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { run } from './lib/browser.mjs';

const has = (path) => existsSync(new URL('../../src/' + path, import.meta.url));
const environment = has('env/index.js');
const ground = has('world/terrain/index.js') ? 'terrain' : 'debugworld';
const sys = ['physics', ground, environment && 'environment', 'ocean'].filter(Boolean).join(',');

const FIXTURE = [
  { name: 'fixture-beach-noon', time: 13, view: { x: -120, y: 2.6, z: 228, yaw: 2.75, pitch: -0.1 } },
  { name: 'fixture-pier-golden', time: 20, view: { x: -90, y: 14, z: 215, yaw: 2.4, pitch: -0.2 } },
];
const REAL = [
  { name: 'cascais-bay', time: 13, view: { x: 300, y: 300, z: -300, yaw: 3.1, pitch: -0.45 } },
  { name: 'guincho-golden', time: 19.8, view: { x: -4599, y: 1.9, z: -3899, yaw: 4.4, pitch: -0.11 } },
  { name: 'boca-do-inferno', time: 17, view: { x: -930, y: 28, z: 1010, yaw: 3.9, pitch: -0.28 } },
  { name: 'guincho-wind', time: 15, wind: [3, 14], view: { x: -4900, y: 40, z: -3200, yaw: 4.6, pitch: -0.2 } },
  { name: 'bay-night', time: 1, view: { x: 300, y: 60, z: -100, yaw: 3.1, pitch: -0.2 } },
  { name: 'conceicao-fog', time: 9, weather: 'fog', view: { x: 313, y: 2, z: 12, yaw: 2.6, pitch: -0.12 } },
];

async function look(world, views) {
  await run({ task: 'ocean.look', sys, world, quality: 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
    if (ground === 'debugworld') await game.cmd('debugworld.show', 'sea', false);
    for (const { name, time, weather = 'clear', wind = [], view } of views) {
      await game.setTime(time);
      await game.setWeather(weather);
      await game.cmd('ocean.wind', ...wind);
      await game.view(view);
      await game.settle();
      await game.step(12, 1 / 30);
      await game.render();
      await shot(name);
      const all = (await game.stats()).calls.main;
      // Without sea, sky and clouds: what is left belongs to the ground.
      const rest = await game.eval(() => {
        const { scene } = window.__game.ctx;
        const own = scene.children.filter((o) => /^(ocean|env)/.test(o.name) && o.visible);
        for (const o of own) o.visible = false;
        window.__game.render();
        const n = window.__game.stats().calls.main;
        for (const o of own) o.visible = true;
        return n;
      });
      console.log(`${name}: sea and sky ${all - rest} of ${all} draw calls`);
      assert.ok(all - rest >= 1 && all - rest <= 10, `${name}: ${all - rest}`);
    }
  });
}

await look('fixture', FIXTURE);
if (existsSync(new URL('../../data/manifest.json', import.meta.url))) await look('data', REAL);
else console.log('ocean.look: SKIPPED the real world, data/manifest.json is missing');

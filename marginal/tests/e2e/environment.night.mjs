/**
 * Nights are dark blue but playable with and without a moon: the brightness of asphalt as drawn, on
 * Low and High. Pictures in tests/out/environment/night-….png.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

const luma = (p, o) => 0.2126 * p.data[o] + 0.7152 * p.data[o + 1] + 0.0722 * p.data[o + 2];

for (const quality of ['low', 'high']) {
  await run({ task: 'environment.night', sys: 'physics,debugworld,environment', quality, at: '-60,330' }, async ({ game, shot }) => {
    const street = await game.eval(() => {
      const { world } = window.__game.ctx;
      const asphalt = (x, z) => world.classes.surface[world.surfaceAt(x, z)].name === 'asphalt';
      for (let r = 0; r < 400; r += 3) {
        for (let a = 0; a < 24; a++) {
          const x = -60 + r * Math.cos(a * Math.PI / 12);
          const z = 100 + r * Math.sin(a * Math.PI / 12);
          if ([[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([i, j]) => asphalt(x + i, z + j))) return { x, z, y: world.heightAt(x, z) + 1.5 };
        }
      }
      return null;
    });
    assert.ok(street, 'no asphalt found');
    const look = async (day, hour, kind, name) => {
      await game.eval((d) => { window.__game.ctx.time.day = d; }, day);
      await game.setTime(hour);
      await game.setWeather(kind);
      const picture = async (pose, file) => {
        await game.view(pose);
        await game.settle();
        await game.step(1);
        await game.render();
        return decodePng(await readFile(await shot(file)));
      };
      const down = await picture({ ...street, pitch: -1.5 }, 'night-asphalt');
      const asphalt = luma(down, (180 * down.width + 320) * down.channels);
      const p = await picture({ x: -60, y: 25, z: 330, yaw: 0, pitch: 0.12 }, `night-${quality}-${name}`);
      const land = [];
      for (let y = 220; y < p.height; y++) for (let x = 0; x < p.width; x++) land.push(luma(p, (y * p.width + x) * p.channels));
      land.sort((a, b) => a - b);
      const out = { asphalt: +asphalt.toFixed(1), median: +land[land.length >> 1].toFixed(1) };
      console.log(`${quality} ${name}: ${JSON.stringify(out)}`);
      return out;
    };
    const moon = await look(1, 1, 'clear', 'full-moon');
    assert.ok(moon.median < 90, 'the night is no day');
    const dark = [
      await look(18, 1, 'clear', 'new-moon'), await look(1, 5, 'clear', 'after-moonset'), await look(18, 1, 'cloudy', 'new-moon-cloudy'),
      await look(18, 1, 'overcast', 'new-moon-overcast'), await look(18, 1, 'fog', 'new-moon-fog'),
    ];
    for (const d of dark) {
      assert.ok(d.asphalt >= 0.5 * moon.asphalt && d.median >= 0.5 * moon.median, 'too dark without a moon: ' + JSON.stringify(d));
      assert.ok(d.median <= 1.05 * moon.median, 'brighter than a moonlit night: ' + JSON.stringify(d));
    }
    // Rain: wet asphalt is darker, the rest is not much.
    const rain = await look(18, 1, 'rain', 'new-moon-rain');
    assert.ok(rain.median >= 0.4 * moon.median, 'too dark in rain: ' + JSON.stringify(rain));
  });
}

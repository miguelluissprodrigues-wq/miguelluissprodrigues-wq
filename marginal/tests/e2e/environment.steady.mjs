/**
 * Clouds stay still on the screen while the camera moves: no shimmer. Sky pixels of neighbouring
 * frames are compared: a walk, a turn of a quarter pixel, and turns of whole pixels with the
 * pictures laid over each other, which show any pattern that is fixed to the screen.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

const TURNS = [1, 2, 3, 5];
const VIEWS = [[0.45, 5.6], [0.3, 2.4]];                // pitch, yaw: heaps overhead, and lower towards the sun

/** Mean and worst difference of two pictures in the green channel; `b` was turned to the right by `shift` pixels. */
function difference(a, b, shift = 0) {
  const { width, height, channels } = a;
  const f = height / 2 / Math.tan(Math.PI / 6);         // focal length in pixels, field of view 60°
  const t = shift / f;
  const margin = shift ? width / 8 : 0;
  let sum = 0;
  let worst = 0;
  let over = 0;
  let n = 0;
  for (let y = 0; y < (shift ? height * 0.6 : height * 0.9); y++) {
    for (let x = margin; x < width - margin; x++) {
      const o = (y * width + x) * channels + 1;
      let before = a.data[o];
      if (shift) {
        // Where this ray was before the turn; exactly `shift` pixels further in the middle column.
        const u = (x + 0.5 - width / 2) / f;
        const k = 1 / (1 - u * t);
        const px = (u + t) * k * f + width / 2 - 0.5;
        const py = (y + 0.5 - height / 2) * k * Math.sqrt(1 + t * t) + height / 2 - 0.5;
        const ix = Math.floor(px);
        const iy = Math.floor(py);
        if (iy < 0) continue;
        const fx = px - ix;
        const fy = py - iy;
        const at = (i, j) => a.data[(j * width + i) * channels + 1];
        before = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
      }
      const d = Math.abs(before - b.data[o]);
      sum += d;
      n++;
      if (d > 20) over++;
      worst = Math.max(worst, d);
    }
  }
  return { mean: +(sum / n).toFixed(3), worst: +worst.toFixed(1), over: +(100 * over / n).toFixed(3) };
}

for (const [quality, viewport] of [['low', [640, 360]], ['high', [640, 360]], ['high', [1280, 720]]]) {
  const [width, height] = viewport;
  await run({ task: 'environment.steady', sys: 'environment', quality, time: 14, weather: 'cloudy', viewport: { width, height } }, async ({ game, shot }) => {
    /** The camera moves, time stands still. `turn`: pixels to the right, about the camera's own upright axis. */
    const picture = async ({ x = 0, yaw, pitch, turn = 0 }) => {
      await game.view({ x, y: 20, z: 0, yaw, pitch });
      await game.settle();
      await game.eval((angle) => {
        const { ctx } = window.__game;
        const release = ctx.game.pause('photo');
        window.__game.step(1);
        ctx.camera.rotateY(-angle);
        ctx.camera.updateMatrixWorld(true);
        window.__game.render();
        release();
      }, Math.atan(turn / (height / 2 / Math.tan(Math.PI / 6))));
      return decodePng(await readFile(await shot(`steady-${quality}-${height}`)));
    };
    for (const [pitch, yaw] of VIEWS) {
      const still = await picture({ pitch, yaw });
      const walked = difference(still, await picture({ pitch, yaw, x: 0.5 }));     // a frame at 108 km/h
      const turned = difference(still, await picture({ pitch, yaw, turn: 0.25 }));
      const name = `${quality} ${width}×${height}, pitch ${pitch}`;
      console.log(`${name}: half a metre ${JSON.stringify(walked)}, a quarter pixel ${JSON.stringify(turned)}`);
      const whole = [];
      for (const turn of TURNS) {
        const d = difference(still, await picture({ pitch, yaw, turn }), turn);
        whole.push([turn, d]);
        console.log(`${name}: ${turn} px ${JSON.stringify(d)}`);
      }
      assert.ok(walked.mean < 0.3 && walked.worst <= 6, 'the sky flickers when driving');
      assert.ok(turned.mean < 0.8 && turned.worst <= 30, 'the sky flickers when turning');
      for (const [turn, d] of whole) assert.ok(d.mean < 0.8 && d.worst <= 30, `a pattern crawls over the clouds: ${turn} px, ${JSON.stringify(d)}`);
    }
  });
}

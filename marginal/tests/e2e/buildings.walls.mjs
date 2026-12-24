/**
 * A plastered wall never turns into bare paint on Medium: near by it has the grain of its plaster, further away its streaks, and where one
 * gives way to the other there is some of both. Looks at the same blank piece of wall of a block of flats from 6 to 32 m and holds the spread
 * of its brightness, at the size of the reference phone's picture.
 *   node tests/e2e/run.mjs buildings.walls     (TIERS=medium,high)
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const WALL = { x: 5879.4, z: 1062.8, y: 39.3, yaw: 2.786, w: 4, h: 1.5 };        // middle of the piece, and how to look at it; metres
const SIZE = { medium: { width: 1803, height: 832 }, high: { width: 2233, height: 1030 } };
const LEAST = 1.7;                                  // spread of brightness, of 255: below it the wall is bare paint

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  for (const quality of (process.env.TIERS || 'medium').split(',')) {
    await run({ task: 'buildings.walls', sys: 'environment,buildings', world: 'data', at: `${WALL.x},${WALL.z}`, time: 12, quality, viewport: SIZE[quality] }, async ({ game, shot }) => {
      const seen = [];
      for (const away of [6, 8, 10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32]) {
        const at = { x: WALL.x - Math.sin(WALL.yaw) * away, z: WALL.z + Math.cos(WALL.yaw) * away };
        await game.view({ x: at.x, y: WALL.y, z: at.z, yaw: WALL.yaw, pitch: 0 });
        await game.step(2);
        await game.settle();
        await game.step(2);
        await game.render();
        if (process.env.SHOTS) await shot(`walls-${away}-${quality}`);
        seen.push([away, await game.eval(([dist, w, h]) => {
          const g = window.__game;
          const { canvas, camera } = g.ctx;
          g.render();                               // in the same task as the copy: the canvas keeps nothing
          const px = (canvas.height / 2) * camera.projectionMatrix.elements[5] / dist;
          const c = document.createElement('canvas');
          [c.width, c.height] = [Math.round(w * px), Math.round(h * px)];
          const to = c.getContext('2d');
          to.drawImage(canvas, (canvas.width - c.width) / 2, (canvas.height - c.height) / 2, c.width, c.height, 0, 0, c.width, c.height);
          const { data } = to.getImageData(0, 0, c.width, c.height);
          let sum = 0;
          let square = 0;
          for (let i = 0; i < data.length; i += 4) {
            const v = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
            sum += v;
            square += v * v;
          }
          const n = data.length / 4;
          return Math.round(100 * Math.sqrt(Math.max(0, square / n - (sum / n) ** 2))) / 100;
        }, [away, WALL.w, WALL.h])]);
      }
      console.log(quality, 'spread of brightness by distance', seen.map(([m, v]) => `${m} m ${v}`).join(', '));
      for (const [m, v] of seen) assert.ok(v >= LEAST, `${quality}: a bare wall ${m} m away (${v})`);
    });
  }
}
console.log('buildings.walls ok');

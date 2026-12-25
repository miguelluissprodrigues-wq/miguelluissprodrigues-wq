/**
 * Faces, hair, hands and cloth close by: the player, four of the cast and eight seeded passers-by from 0.8, 1.5 and 3 m; front, three quarters and
 * profile; at noon, at dusk and at night under a lamp; as 1:1 crops of the phone's picture, on High and on Low. Output: tests/out/characters/close/.
 * Everything is 234 pictures a tier. Choose with the environment: `WHO=0,1,5` (rows of `PEOPLE`) or `WHO=preset:seed,…`, `DIST=0.8,3`, `TURN=0,0.7,1.57`, `HOUR=noon,dusk,night`,
 * `TIER=high,low`, `CLIP=aim` with `AT=0.5` (a pose), `LOOK=1.1` (height the camera looks at), `NAME=x` (prefix of the pictures, instead of `before`).
 * Without any of them: the check that runs with the others, a few pictures and the counts.
 * CHARACTERS_BEFORE=<folder with an older src/characters and characters.js>: the same with that.
 */
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { run } from './lib/browser.mjs';

const PEOPLE = ['tico:0', 'bia:0', 'mestreZe:0', 'iris:0', 'caixao:0', 'casual:3', 'casual:8', 'tourist:5', 'business:4', 'worker:7', 'oldLady:2', 'oldMan:6', 'evening:12'];
const HOURS = { noon: 12.5, dusk: 20.5, night: 23 }; const env = process.env;
const chosen = ['WHO', 'DIST', 'TURN', 'HOUR', 'TIER', 'CLIP', 'LOOK'].some((k) => env[k]);
const list = (k, all) => (env[k] ? env[k].split(',') : all);
const who = list('WHO', chosen ? PEOPLE : ['tico:0', 'casual:8', 'oldMan:6']).map((w) => (/^\d+$/.test(w) ? PEOPLE[w] : w));
const dist = list('DIST', chosen ? [0.8, 1.5, 3] : [0.8]).map(Number); const turns = list('TURN', chosen ? [0, 0.7, 1.57] : [0.5]).map(Number);
const hours = list('HOUR', chosen ? Object.keys(HOURS) : ['noon', 'night']); const tiers = list('TIER', ['high', 'low']);
const old = env.CHARACTERS_BEFORE; const files = {}; const pre = env.NAME ? env.NAME + '-' : old ? 'before-' : '';
if (old) { for (const f of await readdir(join(old, 'characters'), { recursive: true })) if (f.endsWith('.js')) files['src/characters/' + f] = await readFile(join(old, 'characters', f), 'utf8'); files['src/content/characters.js'] = await readFile(join(old, 'characters.js'), 'utf8'); }
await mkdir(new URL('../out/characters/close/', import.meta.url), { recursive: true });

// The phone draws 2233 × 1030 on High and 0.9 megapixels on Low: these are the middle of its picture, pixel for pixel.
for (const quality of tiers) await run({ task: 'characters.close', sys: 'physics,debugworld,environment,post,characters', at: '-160,-250', time: HOURS[hours[0]], quality, files, viewport: quality === 'low' ? { width: 400, height: 645 } : { width: 640, height: 1030 } }, async ({ game, shot }) => {
  await game.settle();
  const y = await game.eval(() => window.__game.ctx.systems.physics.groundAt(-160, -250));
  for (const hour of hours) {
    await game.setTime(HOURS[hour]);
    await game.eval(([night, y]) => {
      const { ctx } = window.__game; window.__lamp?.release?.(); window.__lamp = null; if (!night) return;
      const l = window.__lamp = ctx.gfx.lights.request({ kind: 'point', priority: 9 });   // as `streets` lights a lamp 7.8 m up; none on Low
      l?.set({ position: { x: -157.6, y: y + 7.8, z: -247.4 }, color: { r: 1, g: 0.72, b: 0.42 }, intensity: 115, distance: 40 });
    }, [hour === 'night', y]);
    for (const w of who) {
      const [preset, seed = '0'] = w.split(':');
      const top = await game.eval(([preset, seed, y, clip, at]) => {
        const C = window.__game.ctx.systems.characters; const c = window.__one = C.create({ preset, seed: +seed }); c.object3D.position.set(-160, y, -250); if (clip) c.play(clip, { fade: 0, time: at * C.clipInfo(clip).duration, speed: 0 }); return c.height;
      }, [preset, seed, y, env.CLIP || null, +(env.AT || 0.5)]);
      for (const turn of turns) {
        await game.eval((r) => { window.__one.object3D.rotation.y = r; }, Math.PI + turn);
        for (const d of dist) {
          const at = env.LOOK ? +env.LOOK : d < 1 ? top - 0.13 : d < 2 ? top - 0.3 : top - 0.75;
          await game.view({ x: -160, y: y + at, z: -250 + d + 0.09, yaw: 0, pitch: 0 }); await game.step(d === dist[0] ? 14 : 2); await game.render();
          await shot(`close/${pre}${quality}-${hour}-${preset}${seed}-${d}-${turn}`);
        }
      }
      if (!chosen) { const c = await game.cmd('characters.count'); assert.equal(c.near, 1, JSON.stringify(c)); }
      await game.eval(() => window.__one.dispose());
    }
  }
});

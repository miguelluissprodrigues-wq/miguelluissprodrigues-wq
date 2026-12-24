/**
 * The dearest frame of the shadow map (A.7: 350 000 triangles for everyone): all cascades drawn at once, as after a jump or a turn of
 * the light, with the environment, vegetation and streets in the picture, where the houses stand densest, by day and in the evening.
 *   node tests/e2e/run.mjs buildings.shadow     (TIERS=medium,ultra for the others)
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const PLACES = { parede: [5250, -250], paredeStreet: [5301, -200], paredeSouth: [5200, -300], oldTown: [-49, 215] };
const LIMIT = 350000;
const ROOM = 35000;                                 // of it for traffic and people, who are not in this picture

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  for (const quality of (process.env.TIERS || 'high').split(',')) {
    await run({
      task: 'buildings.shadow', sys: 'environment,post,terrain,ocean,buildings,flora,streets', world: 'data', at: '5250,-250', quality, viewport: { width: 640, height: 360 },
    }, async ({ game }) => {
      const peak = { all: 0 };
      for (const [name, [x, z]] of Object.entries(PLACES)) {
        await game.teleport(x, z);
        const y = 2.4 + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]);
        for (const hour of [17, 20]) {
          await game.setTime(hour);
          for (let h = 0; h < 4; h++) {
            await game.view({ x, y, z, yaw: (h * Math.PI) / 2, pitch: 0 });
            await game.step(2);
            await game.settle();
            await game.step(1);
            const s = await game.eval(() => {
              const g = window.__game;
              const { shadow } = g.ctx.gfx.lights.sun;
              const count = () => {
                shadow.refresh();                   // every cascade in this frame
                g.render();
                return g.stats().triangles.shadow;
              };
              const all = count();
              const own = g.ctx.scene.getObjectByName('buildings');
              own.visible = false;
              const others = count();
              own.visible = true;
              g.render();
              return { all, buildings: all - others, frame: g.stats().triangles.shadow };
            });
            if (s.all > peak.all) Object.assign(peak, s, { name, hour, yaw: h * 90 });
            assert.ok(s.frame <= s.all);
          }
        }
        console.log(quality, name, 'highest so far', JSON.stringify(peak));
      }
      assert.ok(peak.buildings > 50000, 'houses cast shadows');
      assert.ok(peak.all <= (quality === 'ultra' ? LIMIT : LIMIT - ROOM), `${quality}: ${JSON.stringify(peak)}`);
    });
  }
}
console.log('buildings.shadow ok');

/**
 * Pictures of the fixture masses with physics and debugworld (its own buildings hidden), and the draw
 * calls and triangles of the system on Low and High.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const VIEWS = {
  partywalls: { x: -128, z: -238, y: 1.7, yaw: 0, pitch: 0.18 },
  terrace: { x: -178, z: -90, y: 9, yaw: 1.2, pitch: -0.1 },
  courtyard: { x: -170, z: -205, y: 26, yaw: -0.75, pitch: -0.55 },
  canopy: { x: 436, z: -300, y: 1.7, yaw: 0.9, pitch: 0.12 },
  row: { x: -108, z: 170, y: 1.7, yaw: -0.25, pitch: 0.12 },
};

for (const quality of ['low', 'high']) {
  await run({
    task: 'buildings.look', sys: 'physics,debugworld,buildings', at: '-160,-250', time: 12, quality, viewport: { width: 1280, height: 720 },
  }, async ({ game, shot }) => {
    await game.cmd('debugworld.show', 'buildings', false);
    await game.eval(() => { window.__game.ctx.scene.getObjectByName('farBuildings').visible = false; });
    await game.cmd('buildings.landmarks', true);    // the courtyard and the station belong to `landmarks`
    for (const [name, v] of Object.entries(VIEWS)) {
      const y = v.y + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [v.x, v.z]);
      await game.view({ ...v, y });
      await game.settle();
      await game.step(1);
      await game.render();
      await shot(`${quality}-${name}`);
      assert.deepEqual(await game.cmd('buildings.check'), []);
    }
    // Draw calls of the system: all of them, minus those without it.
    const calls = await game.eval(() => {
      const { __game: g } = window;
      const root = g.ctx.scene.getObjectByName('buildings');
      const count = () => { g.render(); const s = g.stats(); return [s.calls.main, s.calls.shadow]; };
      const on = count();
      root.visible = false;
      const off = count();
      root.visible = true;
      return [on[0] - off[0], on[1] - off[1]];
    });
    console.log(quality, 'draw calls main, shadow:', calls.join(', '));
    // Four batches, rails and one far chunk; on High the three meshes of the kit too. Three casters (walls and
    // roofs, surrounds, shutters) for every shadow map the light keeps, at most three.
    assert.ok(calls[0] <= (quality === 'high' ? 9 : 6) && calls[1] <= 9, `${calls}`);
    assert.equal(calls[1] > 0, quality === 'high');
  });
}
console.log('buildings.look ok');

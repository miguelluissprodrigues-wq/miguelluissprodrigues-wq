/** `landmarks` on the fixture world: the kiosk, the API, tiles going and coming back, the knob, draws and uploads, night. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

for (const quality of ['low', 'high']) {
  await run({ task: 'landmarks.fixture', sys: 'environment,terrain,buildings,streets,landmarks', at: 'venue.kiosk', quality, time: 11 }, async ({ game, shot }) => {
    const v = await game.cmd('landmarks.venue', 'venue.kiosk');
    assert.ok(v.points.counter && v.entrance && v.exact);
    assert.equal(await game.cmd('landmarks.venue', 'venue.none'), null);
    assert.equal(await game.cmd('landmarks.get', 'none'), null);
    const look = async (back, side) => {
      const { x, y, z } = v.position;
      const [cx, cz] = [x + Math.sin(v.heading + side) * back, z - Math.cos(v.heading + side) * back];
      await game.view({ x: cx, y: y + 1.7, z: cz, yaw: v.heading + side + Math.PI, pitch: 0 });
      await game.settle();
      await game.step(2);
      await game.render();
    };
    await look(11, 0.5);
    await shot('fixture-kiosk-' + quality);
    const list = await game.cmd('landmarks.list');
    assert.ok(list.some((i) => i.id === 'venue.kiosk' && i.source === 'dedicated'));
    const first = await game.cmd('landmarks.count');
    assert.ok(first.main.triangles > 1000 && first.main.growths === 0);
    assert.equal(first.shadow === null, quality === 'low');
    assert.deepEqual(await game.cmd('landmarks.check'), []);

    // The knob: fewer triangles, never a hole, and all of it back again.
    const at = async (level) => {
      await game.eval((l) => window.__game.ctx.gfx.knobs.setHand('landmarks.detail', l), level);
      await game.step(1);
      assert.deepEqual(await game.cmd('landmarks.check'), []);
      return (await game.cmd('landmarks.count')).main.triangles;
    };
    await look(200, 0.5);
    const [full, least] = [await at(0), await at(2)];
    assert.ok(least <= full, `${least} of ${full} triangles`);
    assert.equal(await at(null), full);

    // Nothing goes to the GPU for a view that stands still, by day or night: only what the picture itself needs.
    await look(11, 0.5);
    await game.setTime(23);
    await game.step(2);
    await game.render();
    await shot('fixture-kiosk-night-' + quality);
    const versions = () => game.eval(() => {
      const root = window.__game.ctx.scene.getObjectByName('landmarks');
      return root.children.flatMap((m) => Object.values(m.geometry.attributes).map((a) => a.version ?? 0));
    });
    const before = await versions();
    await game.step(5);
    await game.render();
    assert.deepEqual(await versions(), before, 'no buffer was touched');
    const shine = await game.eval(() => window.__game.ctx.scene.getObjectByName('landmarks.shine').visible);
    assert.ok(shine);

    // Away and back: the same pieces, no more memory.
    await game.view({ x: 5000, y: 20, z: 5000, yaw: 0, pitch: 0 });
    await game.settle();
    assert.deepEqual(await game.cmd('landmarks.check'), []);
    await look(11, 0.5);
    const again = await game.cmd('landmarks.count');
    assert.equal(again.main.triangles, first.main.triangles);
    assert.equal(again.main.pieces, first.main.pieces);
    assert.equal(again.main.capacity, first.main.capacity);
    console.log(quality, JSON.stringify(again));
  });
}
console.log('landmarks.fixture ok');

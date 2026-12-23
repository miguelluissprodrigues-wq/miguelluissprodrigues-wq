/** Protocols seen by a system: hooks, tile events across a teleport (S2, S9), pause, input, reinit. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { recorderSource } from './lib/recorder.mjs';

await run({
  task: 'core.systems', sys: 'fx', at: '-300,-500', files: { 'src/fx/index.js': recorderSource('fx', 'serialize: () => ({ v: 1, n: 7 }), deserialize(d) { log.push("deserialize " + d.n); },') },
}, async ({ page, game }) => {
  const take = () => game.eval(() => window.__log.splice(0));
  const boot = await take();
  assert.equal(boot[0], 'init');
  assert.equal(boot[1], 'tile:enter 0_0');
  assert.deepEqual(boot.slice(-2), ['game:ready ', 'game:resume ']);
  assert.ok(boot.indexOf('quad:lod 0_0.0=0') > 1);

  await game.step(1);
  assert.deepEqual(await take(), ['fixedUpdate', 'postPhysics', 'update', 'lateUpdate true', 'frame', 'preRender']);
  await game.step(1, 1 / 30);
  assert.deepEqual(await take(), ['fixedUpdate', 'postPhysics', 'fixedUpdate', 'postPhysics', 'update', 'lateUpdate false', 'frame', 'preRender']);

  // Teleport across the fixture: 0_0 is 636 m away then, beyond 500 m + 40 m.
  await game.teleport(550, 350, 1);
  const trip = await take();
  assert.equal(trip[0], 'game:pause loading');
  assert.deepEqual(trip.slice(-2), ['game:teleport 550,6,350,1'.replace(/,6,/, `,${trip.at(-2).split(',')[1]},`), 'game:resume ']);
  assert.ok(!trip.some((l) => /Update|frame/.test(l)), 'the simulation stands still');
  checkTileProtocol([...boot, ...trip]);
  assert.ok(trip.indexOf('quad:lod 0_0.0=1') < trip.indexOf('tile:exit 0_0') && trip.includes('tile:exit 0_0'));
  assert.ok(trip.includes('quad:lod 1_1.3=0'), 'the tile without a file has quadrants too');
  // The focus stays pinned until the owner's next lateUpdate.
  assert.deepEqual(await game.eval(() => [window.__game.ctx.stream.pinned, window.__game.ctx.camera.position.x]), [true, 550]);
  await game.step(1);
  assert.equal(await game.eval(() => window.__game.ctx.stream.pinned), false);
  await take();

  // Far outside the world every tile leaves; coming back gives new tile objects.
  await game.eval(() => { window.__tile = [...window.__game.ctx.stream.active.values()][0]; });
  await game.view({ x: 5000, y: 50, z: 5000 });
  await game.settle();
  const away = await take();
  assert.equal(await game.eval(() => window.__game.ctx.stream.active.size), 0);
  assert.equal(away.filter((l) => l.startsWith('tile:exit')).length, 3);
  await game.view({ x: 0, y: 50, z: 0 });
  await game.settle();
  assert.deepEqual(await game.eval(() => {
    const t = window.__tile;
    return [t.alive, window.__game.ctx.stream.active.get(t.key) !== t];
  }), [false, true]);
  checkTileProtocol([...boot, ...trip, ...away, ...await take()]);

  // Pause: only frame and preRender run.
  const paused = await game.eval(() => {
    const { ctx, step } = window.__game;
    const a = ctx.game.pause('menu');
    const b = ctx.game.pause('map');
    step(2);
    a();
    b();
    step(1);
    return window.__log.splice(0);
  });
  assert.deepEqual(paused, ['game:pause menu', 'frame', 'preRender', 'frame', 'preRender', 'game:resume ',
    'fixedUpdate', 'postPhysics', 'update', 'lateUpdate false', 'frame', 'preRender']);

  // Context stack with real key events.
  await page.keyboard.down('KeyW');
  await game.step(1);
  const read = () => game.eval(() => {
    const { input } = window.__game.ctx;
    return [input.context, input.axis('moveY'), input.down('menuUp'), input.axis('throttle')];
  });
  assert.deepEqual(await read(), ['foot', 1, false, 0]);
  await game.eval(() => { window.__pop = window.__game.ctx.input.push('menu'); });
  await game.step(1);
  assert.deepEqual(await read(), ['menu', 0, false, 0]);
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyW');
  await game.step(1);
  assert.deepEqual(await read(), ['menu', 0, true, 0]);
  await page.keyboard.up('KeyW');
  await game.eval(() => { window.__pop(); window.__game.ctx.input.setBase('vehicle'); });
  await page.keyboard.down('KeyW');
  await game.step(1);
  assert.deepEqual(await read(), ['vehicle', 0, false, 1]);
  await page.keyboard.up('KeyW');
  await take();

  // Crossing the Low boundary re-initialises every system with its state.
  await game.setQuality('high');
  const cross = await take();
  const order = ['tile:exit', 'dispose', 'init', 'deserialize 7', 'tile:enter', 'game:ready'].map((k) => cross.findIndex((l) => l.startsWith(k)));
  assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), `${order} ${cross.join(' | ')}`);
  assert.deepEqual(await game.eval(() => [window.__game.ctx.scene.environment !== null, window.__game.ctx.time.paused, window.__game.ctx.stream.ready]), [true, false, true]);
  await game.setQuality('medium');
  assert.deepEqual((await take()).filter((l) => !/tile|quad/.test(l)), ['quality:change medium,high'], 'no reinit between the upper tiers');
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
});

/** Per tile: enter, then quad:lod changes that alternate, then exit with all quadrants at 1. */
function checkTileProtocol(log) {
  const tiles = new Map();
  for (const line of log) {
    const m = /^(tile:enter|tile:exit|quad:lod) (\d+_\d+)(?:\.(\d)=(\d))?$/.exec(line);
    if (!m) continue;
    const [, type, key, q, lod] = m;
    if (type === 'tile:enter') {
      assert.ok(!tiles.has(key), 'entered twice: ' + key);
      tiles.set(key, [1, 1, 1, 1]);
    } else if (type === 'quad:lod') {
      assert.ok(tiles.has(key), line);
      assert.notEqual(tiles.get(key)[q], Number(lod), line);
      tiles.get(key)[q] = Number(lod);
    } else {
      assert.deepEqual(tiles.get(key), [1, 1, 1, 1], line);
      tiles.delete(key);
    }
  }
}

/**
 * debugworld as a client of the tile protocol: S5 after every scheduler slice, no holes in
 * the picture at the borders between representations, no leaks after moving, disposal and
 * re-creation across the quality tiers.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

const HOME = [-160, -250, 0];
const AWAY = [470, -400, 1];

await run({ task: 'debugworld.stream', sys: 'debugworld', at: HOME.join(',') }, async ({ game, shot }) => {
  await game.cmd('debugworld.far');

  // --- nothing drawn twice or missing after any slice, also when the focus moves in mid-build
  const slices = await game.eval(async () => {
    const { __game: g } = window;
    const { ctx } = g;
    const { scheduler, stream } = ctx;
    const knobs = { ...ctx.config.knobs };
    Object.assign(ctx.config.knobs, { lod0Radius: 60, lod1Radius: 90 });        // the fixture is small: small rings
    scheduler.manual = false;
    const bad = [];
    const places = [[480, -500], [-300, -300], [80, -120], [80, 200], [-380, 380], [130, -330], [-160, 160]];
    let n = 0;
    let cut = 0;                                    // moves that interrupted unfinished work
    for (let move = 0; move < places.length * 6; move++) {
      const [x, z] = places[move % places.length];
      g.view({ x, z, y: 60 });
      // Every third stay is long enough to finish, the others are cut short.
      for (let k = 0; k < (move % 3 === 2 ? 100000 : 1 + 3 * (move % 4)); k++) {
        g.step(1);
        scheduler.run(0);
        n++;
        const check = g.cmd['debugworld.check']();
        if (check.length) bad.push(`move ${move} slice ${k}: ${check[0]}`);
        if (stream.ready) break;
        if (scheduler.pending === 0) {
          await new Promise((r) => { setTimeout(r, 0); });
        }
      }
      if (!stream.ready) cut++;
    }
    Object.assign(ctx.config.knobs, knobs);
    scheduler.manual = true;
    return { bad: bad.slice(0, 10), n, cut };
  });
  assert.deepEqual(slices.bad, []);
  assert.ok(slices.n > 100 && slices.cut > 5, JSON.stringify(slices));
  console.log(`S5 held through ${slices.n} slices, ${slices.cut} moves in mid-build`);

  // --- no background colour through the ground where tile, quadrant and far field meet
  await game.eval(() => {
    const { ctx } = window.__game;
    window.__knobs = { ...ctx.config.knobs };
    Object.assign(ctx.config.knobs, { lod0Radius: 0, lod1Radius: 0 });
    ctx.env.skyColor.setRGB(1, 0, 1);
    ctx.env.fogDensity = 0;
    window.__game.cmd['debugworld.show']('sea', false);
  });
  const holes = async (file) => {
    const { width, height, channels, data } = await decodePng(await readFile(file));
    let n = 0;
    for (let p = 0; p < width * height * channels; p += channels) if (data[p] > 170 && data[p + 1] < 90 && data[p + 2] > 150) n++;
    return n;
  };
  await game.view({ x: 0, z: -300, y: 100, yaw: 0, pitch: 1.4 });
  await game.settle();
  await game.step(1);
  await game.render();
  assert.equal(await holes(await shot('holes-sky')), 640 * 360, 'the marker colour is recognised');
  let seen = 0;
  for (const [x, z] of [[96, -350], [104, -350], [-154, -346], [-60, -360]]) {
    for (const yaw of [0.4, 1.7, 3.3, 5]) {
      const y = 55 + (await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]));
      await game.view({ x, z, y, yaw, pitch: -0.95 });
      await game.settle();
      await game.step(1);
      await game.render();
      const n = await holes(await shot('holes'));
      if (n) await shot(`holes-${x}_${z}_${yaw}`);
      assert.equal(n, 0, `${n} background pixels at ${x}, ${z}, yaw ${yaw}`);
      seen++;
    }
  }
  console.log(`no holes in ${seen} views`);
  await game.eval(() => {
    const { ctx } = window.__game;
    Object.assign(ctx.config.knobs, window.__knobs);
    window.__game.cmd['debugworld.show']('sea', true);
  });

  // --- across the world and back: the same number of geometries and textures every time
  const visit = async (place) => {
    await game.teleport(...place);
    await game.step(2);
    await game.settle();
    await game.render();
    assert.deepEqual(await game.cmd('debugworld.check'), []);
    const { geometries, textures } = await game.stats();
    return { gpuGeometries: geometries, gpuTextures: textures, ...(await game.cmd('debugworld.count')) };
  };
  await visit(HOME);
  await visit(AWAY);
  const [home, away] = [await visit(HOME), await visit(AWAY)];
  assert.notDeepEqual(home, away);
  for (let k = 0; k < 3; k++) {
    assert.deepEqual(await visit(HOME), home);
    assert.deepEqual(await visit(AWAY), away);
  }
  console.log('home', JSON.stringify(home), 'away', JSON.stringify(away));

  // --- tiers: medium and back re-creates the system, medium → high does not
  await visit(HOME);
  for (const tier of ['medium', 'high', 'low', 'medium', 'low']) {
    await game.setQuality(tier);
    await game.step(1);
    await game.settle();
    // `settle` alone brings the far field too: the system holds the stream while it loads.
    assert.deepEqual(await game.eval(() => {
      const { stream, scene } = window.__game.ctx;
      return [stream.holds, scene.getObjectByName('farBuildings').children.length > 0];
    }), [[], true], tier);
    await game.step(1);
    await game.render();
    assert.deepEqual(await game.cmd('debugworld.check'), [], tier);
    assert.equal(await game.eval(() => window.__game.ctx.scene.children.filter((o) => o.name === 'debugworld').length), 1);
  }
  await visit(AWAY);
  await visit(HOME);
  const { gpuGeometries, gpuTextures, ...scene } = home;       // the renderer's own counts depend on what was drawn before
  assert.deepEqual(await game.cmd('debugworld.count'), scene);

  // --- disposal leaves nothing behind
  const left = await game.eval(() => {
    const { ctx } = window.__game;
    ctx.systems.debugworld.dispose();
    return [ctx.scene.getObjectByName('debugworld') === undefined, ctx.gfx.tileMask.data.every((v) => v === 0),
      [...ctx.gfx._tracked.keys()].filter((k) => k.startsWith('debugworld'))];
  });
  assert.deepEqual(left, [true, true, []]);
});

/**
 * buildings as a client of the tile protocol: S5 after every scheduler slice, the hand-off far field ->
 * LOD1 -> LOD0 without a hole, no leaks after teleports, tier changes, re-creation and disposal.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodePng } from '../../src/world/data/index.js';
import { run } from './lib/browser.mjs';

await run({ task: 'buildings.stream', sys: 'buildings', at: '-160,-250,0', quality: 'medium' }, async ({ game, shot }) => {
  // --- nothing drawn twice or missing after any slice, also when the focus moves in mid-build
  const slices = await game.eval(async () => {
    const { __game: g } = window;
    const { scheduler, stream, config } = g.ctx;
    const knobs = { ...config.knobs };
    Object.assign(config.knobs, { lod0Radius: 60, lod1Radius: 90 });               // the fixture is small: small rings
    scheduler.manual = false;
    const bad = [];
    const places = [[480, -500], [-300, -300], [80, -120], [80, 200], [-380, 380], [130, -330], [-160, 160]];
    let n = 0;
    let cut = 0;
    for (let move = 0; move < places.length * 6; move++) {
      const [x, z] = places[move % places.length];
      g.view({ x, z, y: 60 });
      for (let k = 0; k < (move % 3 === 2 ? 100000 : 1 + (move % 4)); k++) {
        g.step(1);
        scheduler.run(0);
        n++;
        const check = g.cmd['buildings.check']();
        if (check.length) bad.push(`move ${move} slice ${k}: ${check[0]}`);
        if (stream.ready) break;
        if (scheduler.pending === 0) await new Promise((r) => { setTimeout(r, 0); });
      }
      if (!stream.ready) cut++;
    }
    Object.assign(config.knobs, knobs);
    scheduler.manual = true;
    return { bad: bad.slice(0, 10), n, cut };
  });
  assert.deepEqual(slices.bad, []);
  assert.ok(slices.n > 60 && slices.cut > 5, JSON.stringify(slices));
  console.log(`S5 held through ${slices.n} slices, ${slices.cut} moves in mid-build`);

  // --- the same buildings in all three representations, against a marker sky
  await game.eval(() => {
    const { ctx } = window.__game;
    window.__knobs = { ...ctx.config.knobs };
    ctx.env.skyColor.setRGB(1, 0, 1);
    ctx.env.fogDensity = 0;
  });
  const covered = async (name) => {
    await game.settle();
    await game.step(1);
    await game.render();
    const { width, height, channels, data } = await decodePng(await readFile(await shot(name)));
    let n = 0;
    for (let p = 0; p < width * height * channels; p += channels) if (!(data[p] > 170 && data[p + 1] < 90 && data[p + 2] > 150)) n++;
    return n;
  };
  const rings = (lod0Radius, lod1Radius) => game.eval((r) => { Object.assign(window.__game.ctx.config.knobs, r); }, { lod0Radius, lod1Radius });
  // The tile focus follows the camera: a terrace that spans two tiles, the row of six, the block with party walls.
  for (const [name, view] of Object.entries({
    terrace: { x: -190, z: -102, y: 14, yaw: Math.PI / 2, pitch: -0.12 },
    row: { x: -106, z: 185, y: 12, yaw: 0, pitch: -0.12 },
    block: { x: -134, z: -215, y: 18, yaw: 0, pitch: -0.05 },
  })) {
    const y = view.y + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [view.x, view.z]);
    await game.view({ ...view, y });
    const seen = {};
    for (const [lod, r0, r1] of [['far', -100, -100], ['lod1', -100, 200], ['lod0', 120, 200]]) {
      await rings(r0, r1);
      seen[lod] = await covered(`handoff-${name}-${lod}`);
      const c = await game.cmd('buildings.count');
      if (lod === 'far') assert.equal(c.tiles, 0, 'no near tile');
      if (lod === 'lod1') assert.ok(c.tiles > 0 && c.quads === 0);
      if (lod === 'lod0') assert.ok(c.quads > 0);
    }
    console.log(name, JSON.stringify(seen));
    assert.ok(seen.far > 3000, `${name}: far field shows the building`);
    for (const lod of ['far', 'lod0']) assert.ok(Math.abs(seen[lod] / seen.lod1 - 1) < 0.3, `${name}: ${lod} covers what LOD1 covers`);
  }
  await game.eval(() => { Object.assign(window.__game.ctx.config.knobs, window.__knobs); });

  // --- teleports: the same place gives the same scene and nothing piles up
  const state = async () => {
    await game.settle();
    await game.step(1);
    await game.render();
    const c = await game.cmd('buildings.count');
    const s = await game.stats();
    return {
      geometries: s.geometries, textures: s.textures, gpuMB: s.gpuMB,
      ...Object.fromEntries(['nearWall', 'nearSolid', 'nearShadow', 'midWall', 'midSolid'].map((k) => [k, [c[k].pieces, c[k].triangles, c[k].capacity]])),
    };
  };
  await rings(60, 90);
  const trip = async () => {
    await game.teleport(480, -500);
    await game.settle();
    await game.teleport(-160, -250);
    return state();
  };
  await trip();
  const first = await trip();
  for (let k = 0; k < 4; k++) await trip();
  assert.deepEqual(await trip(), first);
  await game.eval(() => { Object.assign(window.__game.ctx.config.knobs, window.__knobs); });

  // --- tiers: medium -> high in place, -> low re-creates; back again
  for (const tier of ['high', 'ultra', 'low', 'medium']) {
    await game.setQuality(tier);
    await game.settle();
    assert.deepEqual(await game.cmd('buildings.check'), [], tier);
    const c = await game.cmd('buildings.count');
    assert.equal(c.nearShadow === undefined, tier === 'low', `${tier}: casters`);
    assert.ok(c.nearWall.visible > 0 && c.far.records > 0, tier);
  }

  // --- commands
  const found = await game.cmd('buildings.pick', -140, -274);
  assert.equal(found.kind, 'apartments');
  assert.equal(found.floors, 5);
  assert.equal(await game.cmd('buildings.pick', 0, 0), null);
  for (const mode of ['kind', 'floors', 'mass', 'lod', null]) assert.equal(await game.cmd('buildings.colour', mode), mode);
  const before = (await game.cmd('buildings.count')).midWall.triangles + (await game.cmd('buildings.count')).nearWall.triangles;
  await game.cmd('buildings.landmarks', true);
  assert.ok((await game.cmd('buildings.count')).midWall.triangles + (await game.cmd('buildings.count')).nearWall.triangles > before, 'landmarks drawn on request only');

  // --- disposal
  const left = await game.eval(async () => {
    const { ctx } = window.__game;
    const { tileMask } = ctx.gfx;
    ctx.systems.buildings.dispose();
    let masked = 0;
    for (let iz = 0; iz < ctx.world.tilesZ; iz++) for (let ix = 0; ix < ctx.world.tilesX; ix++) if (tileMask.get('buildings', ix, iz)) masked++;
    return { root: !!ctx.scene.getObjectByName('buildings'), masked };
  });
  assert.deepEqual(left, { root: false, masked: 0 });
});
console.log('buildings.stream ok');

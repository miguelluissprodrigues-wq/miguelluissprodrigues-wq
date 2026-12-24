/**
 * flora on the fixture: trees where the data has them, the hand-over after every slice, no leaks
 * after teleports, tier changes and disposal, one bake of the impostors, commands.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const HOME = [-160, -250, 0];
const AWAY = [470, 200, 1];

await run({ task: 'flora.world', sys: 'physics,debugworld,flora', at: HOME.join(','), quality: 'high' }, async ({ game }) => {
  const programs = () => game.eval(() => window.__game.ctx.renderer.info.programs.map((p) => p.cacheKey).filter((k) => k.includes('flora')).sort());
  const compiled = await programs();
  assert.equal(compiled.length, 6, 'leaves, pictures, cover, grass and two kinds of shadow, all behind the loading screen');
  await game.cmd('debugworld.show', 'trees', false);
  await game.settle();
  await game.step(1);
  await game.render();

  // --- every tree of the data stands at its place
  const missing = await game.eval(() => {
    const { ctx } = window.__game;
    const { blocks } = ctx.scene.getObjectByName('flora.plants').userData;
    const seen = new Set();
    for (const { block: { a, n }, mode } of blocks) {
      // Wild plants share the mesh: mode 0 marks those of the data.
      if (mode === 0) for (let i = 0; i < n; i++) seen.add([0, 1, 2, 3].map((k) => a[4 * i + k].toFixed(2)).join() + 0);
    }
    let n = 0;
    const bad = [];
    for (const { data } of ctx.stream.active.values()) {
      for (let i = 0; i < data.trees.count; i++) {
        const x = data.trees.xz[2 * i];
        const z = data.trees.xz[2 * i + 1];
        const y = data.trees.y[i] + (ctx.world.classes.surface[ctx.world.surfaceAt(x, z)].raise || 0);
        n++;
        if (!seen.has([x, y, z, data.trees.scale[i]].map((v) => v.toFixed(2)).join() + 0)) bad.push([x, y, z]);
      }
    }
    return { n, bad, seen: seen.size };
  });
  assert.deepEqual(missing.bad, []);
  assert.equal(missing.n, 38);
  assert.equal(missing.seen, 38);

  // --- S5 after every slice, also when the focus moves in mid-build
  const slices = await game.eval(async () => {
    const { __game: g } = window;
    const { ctx } = g;
    const { scheduler, stream } = ctx;
    const knobs = { ...ctx.config.knobs };
    Object.assign(ctx.config.knobs, { lod0Radius: 60, lod1Radius: 90 });
    scheduler.manual = false;
    const bad = [];
    const places = [[480, -500], [-300, -300], [80, -120], [80, 200], [-380, 380], [130, -330]];
    let n = 0;
    let cut = 0;
    for (let move = 0; move < places.length * 4; move++) {
      const [x, z] = places[move % places.length];
      g.view({ x, z, y: 60 });
      for (let k = 0; k < (move % 3 === 2 ? 100000 : 1 + 7 * (move % 4)); k++) {
        g.step(1);
        scheduler.run(0);
        n++;
        const check = g.cmd['flora.check']();
        if (check.length) bad.push(`move ${move} slice ${k}: ${check[0]}`);
        if (stream.ready) break;
        if (scheduler.pending === 0) await new Promise((r) => { setTimeout(r, 0); });
      }
      if (!stream.ready) cut++;
    }
    Object.assign(ctx.config.knobs, knobs);
    scheduler.manual = true;
    return { bad: bad.slice(0, 5), n, cut };
  });
  assert.deepEqual(slices.bad, []);
  assert.ok(slices.n > 100 && slices.cut > 3, JSON.stringify(slices));
  console.log(`hand-over held through ${slices.n} slices, ${slices.cut} moves in mid-build`);

  // --- there and back: the same plants, geometries and textures
  const visit = async (place) => {
    await game.teleport(...place);
    await game.step(2);
    await game.settle();
    await game.render();
    assert.deepEqual(await game.cmd('flora.check'), []);
    const { geometries, textures } = await game.stats();
    const c = await game.cmd('flora.count');
    assert.equal(c.dropped, 0);
    return { geometries, textures, tiles: c.tiles, placed: c.placed, wild: c.wild, canopy: c.canopy, near: c.near, casters: c.casters, cover: c.cover, bakes: c.bakes };
  };
  for (const k of [0, 1]) await visit(k ? AWAY : HOME);
  const [home, away] = [await visit(HOME), await visit(AWAY)];
  for (let k = 0; k < 2; k++) {
    assert.deepEqual(await visit(HOME), home);
    assert.deepEqual(await visit(AWAY), away);
  }
  assert.equal(home.bakes, 1);
  assert.deepEqual(await programs(), compiled, 'nothing of flora is compiled at first sight');
  assert.ok(home.near > 0 && home.casters > 0 && home.cover > 0 && home.wild > 100);
  console.log('home', JSON.stringify(home), 'away', JSON.stringify(away));

  // --- commands
  await visit(HOME);
  const { wild } = await game.cmd('flora.count');
  await game.cmd('flora.density', 0.5);
  const thin = await game.cmd('flora.count');
  assert.ok(thin.wild < wild * 0.7 && thin.wild > wild * 0.3, `${wild} → ${thin.wild}`);
  await game.cmd('flora.density', 1);
  assert.equal((await game.cmd('flora.count')).wild, wild);
  assert.deepEqual(await game.cmd('flora.check'), []);
  const blown = await game.cmd('flora.wind', false);
  await game.step(5);
  assert.equal(await game.cmd('flora.wind', true), blown, 'the wind stands still');
  await game.step(5);
  assert.ok(await game.cmd('flora.wind') > blown);
  assert.ok(await game.cmd('flora.ids', true) > 5);
  await game.step(1);
  await game.render();
  assert.equal(await game.cmd('flora.ids', false), 0);
});

// --- tiers, without debugworld, whose own geometries differ after a change of tier: only crossing Low
// makes the system, and with it the bake, anew
await run({ task: 'flora.world', sys: 'physics,flora', at: HOME.join(','), quality: 'high' }, async ({ game }) => {
  const visit = async (place) => {
    await game.teleport(...place);
    await game.step(2);
    await game.settle();
    await game.render();
    assert.deepEqual(await game.cmd('flora.check'), []);
    const { geometries, textures } = await game.stats();
    const { species, ...c } = await game.cmd('flora.count');
    return { geometries, textures, ...c };
  };
  await visit(HOME);
  await visit(AWAY);
  const home = await visit(HOME);
  await game.eval(() => { window.__first = window.__game.ctx.systems.flora; });
  let crossed = false;
  for (const [tier, bakes] of [['ultra', 1], ['medium', 1], ['high', 1], ['low', 1], ['high', 1]]) {
    await game.setQuality(tier);
    await game.step(1);
    await game.settle();
    await game.step(1);
    await game.render();
    const c = await game.cmd('flora.count');
    assert.equal(c.bakes, bakes, tier);
    assert.equal(c.placed, 38, tier);
    assert.equal(c.casters > 0, tier !== 'low', tier);
    assert.ok(c.cover > 0, tier);
    assert.deepEqual(await game.cmd('flora.check'), [], tier);
    const anew = await game.eval(() => window.__first !== window.__game.ctx.systems.flora);
    assert.equal(anew, tier === 'low' || crossed, tier);
    crossed ||= tier === 'low';
  }
  await visit(HOME);
  await visit(AWAY);
  assert.deepEqual(await visit(HOME), home, 'nothing is left of the other tiers');
});

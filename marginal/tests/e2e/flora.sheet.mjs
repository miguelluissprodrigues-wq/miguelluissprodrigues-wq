/** Contact sheet: every plant alone against the sky, as a mesh and as its impostor, and the common trees from close by. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const ROWS = [
  ['trees', ['umbrellaPine', 'maritimePine', 'datePalm', 'fanPalm', 'plane', 'eucalyptus', 'araucaria'], 11, 36, 9],
  ['small', ['jacaranda', 'olive', 'cypress', 'oak', 'tamarisk', 'citrus'], 9, 26, 6],
  ['shrubs', ['bougainvillea', 'lentisk', 'broom', 'hedge', 'oleander', 'pittosporum', 'agave', 'pricklyPear'], 3.4, 13, 1.6],
  ['dress', ['lavender', 'aloe', 'bedWarm', 'bedCool', 'weed', 'litterDry', 'litterViolet', 'hedgeFace', 'hedgeEnd', 'creeperIvy', 'creeperMagenta'], 1.9, 10, 1.2],
];

await run({ task: 'flora.sheet', sys: 'flora', quality: 'high', params: { ground: '0' }, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  const names = await game.eval(() => window.__game.ctx.systems.flora.typeNames);
  const shown = ROWS.flatMap((r) => r[1]);
  assert.deepEqual(names.filter((n) => !n.startsWith('clump')).sort(), [...shown].sort(), 'every species is on the sheet');
  await game.settle();
  for (const [name, list, gap, away, height] of ROWS) {
    // High in the air, so that nothing else is in the picture.
    const row = list.map((type, i) => ({ type, x: (i - (list.length - 1) / 2) * gap, z: 0, y: 500, turn: 0.6 }));
    assert.equal(await game.cmd('flora.plant', row), list.length);
    for (const near of name === 'dress' ? [150] : [150, 0]) {
      await game.cmd('flora.lod', near);
      await game.view({ x: 0, y: 500 + height, z: away, yaw: 0, pitch: 0 });
      await game.step(1);
      await game.render();
      const c = await game.cmd('flora.count');
      if (name === 'dress') assert.equal(c.dress, list.length);
      else assert.ok(near ? c.near + c.close >= list.length : c.near + c.close === 0, 'mesh or impostor');
      await shot(`sheet-${name}${near ? '' : '-impostor'}`);
    }
  }
  const CLOSE = [['umbrellaPine', 11, 13], ['plane', 7, 9], ['datePalm', 10, 9.5], ['fanPalm', 14, 8], ['olive', 2.4, 6], ['jacaranda', 5.5, 8]];
  for (const [type, height, away] of CLOSE) {
    await game.cmd('flora.lod', 150);
    await game.cmd('flora.plant', [{ type, x: 0, z: 0, y: 500, turn: 0.6 }]);
    await game.view({ x: 0, y: 500 + height * 0.8, z: away, yaw: 0, pitch: 0.12 });
    await game.step(1);
    await game.render();
    assert.equal((await game.cmd('flora.count')).close, 1, type);
    await shot('close-' + type);
  }
  await assert.rejects(game.cmd('flora.plant', [{ type: 'baobab', x: 0, z: 0 }]), /unknown type/);
  await game.cmd('flora.plant', null);
  assert.deepEqual(await game.cmd('flora.check'), []);
});

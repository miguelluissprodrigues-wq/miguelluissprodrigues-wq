/**
 * The names by which the reflection cube of the driven car finds the street (`SEEN` in src/vehicles/visual/street.js; a contract
 * of docs/SYSTEMS.md): on High every one of them is in the scene at the spawn, as a mesh in the group of its system. A renamed
 * mesh would only show as an empty reflection. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';
import { needData, play } from '../lib/phoneperf.mjs';

await needData();
const source = await readFile(new URL('../../src/vehicles/visual/street.js', import.meta.url), 'utf8');
const list = source.slice(source.indexOf('const SEEN'), source.indexOf('};', source.indexOf('const SEEN')));
const names = [...list.matchAll(/'(\w+(?:\.\w+)+)'/g)].map((m) => m[1]);
assert.ok(names.length >= 9, `the list was not found: ${names}`);
const docs = await readFile(new URL('../../docs/SYSTEMS.md', import.meta.url), 'utf8');
for (const n of names) assert.ok(docs.includes('`' + n + '`'), `${n} is not in the contract of docs/SYSTEMS.md`);

await run({ task: 'game.names', page: 'index', world: 'data', quality: 'high' }, async (session) => {
  await play(session);
  await session.game.render();
  const missing = await session.game.eval((all) => {
    const { scene } = window.__game.ctx;
    return all.filter((name) => {
      const group = scene.children.find((o) => o.name === name.split('.')[0]);
      return !group?.children.some((o) => o.name === name && o.isMesh);
    });
  }, names.filter((n) => MANIFEST.includes(n.split('.')[0])));
  assert.deepEqual(missing, [], 'names that are no longer in the scene');
  console.log(`${names.length} names, in the scene: ${names.filter((n) => MANIFEST.includes(n.split('.')[0])).join(' ')}`);
  // The car the player drives has the cube, whatever else stands near.
  await session.game.cmd('freedrive.reset');
  await session.game.step(5);
  const followed = await session.game.eval(() => {
    const { player, vehicles } = window.__game.ctx.systems;
    return vehicles.list.filter((v) => v.followed).map((v) => v === player.vehicle);
  });
  assert.deepEqual(followed, [true]);
});
